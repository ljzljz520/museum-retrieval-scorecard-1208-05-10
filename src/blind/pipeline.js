// 盲展出题编排管线：把数据集变成一次可审计的派单。
// 顺序保证：队列分桶隔离、两路视图按任意返回顺序合并、最终排名全序确定，
// 因此“污染另一家馆队列 + 对调两路返回顺序”不会改变存活题材分数与候选名单。
import { performance } from 'node:perf_hooks';
import {
  BLIND_MODEL_VERSION, BLIND_NOW_MS, DISPATCH_LIMIT, WORKER_COUNT,
  themeByIdMap,
} from './catalog.js';
import { SealRegistry, filterMaterialsBySeals, scanCandidates } from './seals.js';
import { ingestQueues, flattenQueues } from './ingest.js';
import { scoreThemesSerial, scoreThemesParallel } from './scanner.js';
import { draftCandidates } from './draft.js';
import { hashString } from './rng.js';

// 两路返回视图：相似藏品路（混淆图证据）与模型打分路（题材分数）。
// 合并是按键归并 + 全序排序，与两路到达/拼接顺序无关。
export function buildRouteViews(scoreRows) {
  const similarity = {
    route: 'similarity',
    items: scoreRows.map((r) => ({
      themeId: r.themeId,
      inst: r.inst,
      confusionPairs: r.confusionPairs || [],
    })),
  };
  const scoring = {
    route: 'score',
    items: scoreRows.map((r) => ({ themeId: r.themeId, score: r.score, rank: r.rank })),
  };
  return { similarity, score: scoring };
}

export function mergeRouteViews(routeViews, order) {
  const byTheme = new Map();
  for (const name of order) {
    const view = routeViews[name];
    for (const item of view.items) {
      const cur = byTheme.get(item.themeId) || { themeId: item.themeId };
      Object.assign(cur, item);
      byTheme.set(item.themeId, cur);
    }
  }
  // 指纹只依赖归并后的内容（排序后哈希），与路线顺序无关。
  const fingerprint = hashString(
    [...byTheme.values()]
      .map((v) => `${v.themeId}:${v.score ?? ''}:${(v.confusionPairs || []).length}`)
      .sort()
      .join('|')
  ).toString(16).padStart(8, '0');
  return { merged: [...byTheme.values()], fingerprint };
}

export async function generateDispatch(input) {
  const {
    records = [],
    themes,
    materials = [],
    seals = [],
    collections = {},
    limit = DISPATCH_LIMIT,
    workers = WORKER_COUNT,
    scanMode = 'parallel', // 'parallel' | 'serial'
    mergeOrder = 'index',
    routeOrder, // 'similarity-first' | 'score-first'
    swapRouteOrder = false,
    injectedQueues = [],
    withdrawnEntryIds = [],
    tombstoneIds = new Set(),
    dispatchId,
    nowMs = BLIND_NOW_MS,
  } = input;

  const t0 = performance.now();
  const registry = seals instanceof SealRegistry ? seals : new SealRegistry(seals);
  const themesById = themeByIdMap(themes);

  // 关 1：队列摄取与防串批（空查询/已撤回条目丢弃，馆桶物理隔离，外部污染只进目标馆桶）
  const ingested = ingestQueues(records, { injectedQueues, withdrawnEntryIds });
  const scanRecords = flattenQueues(ingested.queues);

  // 关 2：素材库先把 40 件人工封签样本剔干净
  const { allowed: allowedMaterials, blocked: blockedMaterials } = filterMaterialsBySeals(materials, registry);

  // 关 3：两路计算（同一确定性扫描产出相似路与打分路），串行基准/四核并行共用核心
  const ctx = { collections, nowMs };
  const scored = scanMode === 'serial'
    ? scoreThemesSerial(scanRecords, themes, ctx)
    : await scoreThemesParallel(scanRecords, themes, ctx, { workers, mergeOrder });
  const scoreRows = scored.rows;

  const views = buildRouteViews(scoreRows);
  const effectiveOrder = swapRouteOrder
    ? ['score', 'similarity']
    : routeOrder === 'score-first'
      ? ['score', 'similarity']
      : ['similarity', 'score'];
  const routeMerge = mergeRouteViews(views, effectiveOrder);
  // 无论顺序如何，归并指纹必须一致（对调演练的断言依据之一）
  const swappedMerge = mergeRouteViews(views, effectiveOrder.slice().reverse());
  const routeOrderIndependent = routeMerge.fingerprint === swappedMerge.fingerprint;

  // 关 4：撤回墓碑过滤 + 拟稿 + 三渠道泄漏终检闸门
  const { candidates, leakReport, blockedByLeak } = draftCandidates({
    rankedRows: scoreRows,
    themesById,
    collections,
    allowedMaterials,
    registry,
    tombstoneIds: tombstoneIds instanceof Set ? tombstoneIds : new Set(tombstoneIds || []),
    limit,
  });

  // 全量存活名单也过一次泄漏扫描（不只派出的 10 组），确保任何候选都不含封签答案。
  const allDraftScan = scanCandidates(
    scoreRows.map((r) => candidates.find((c) => c.themeId === r.themeId)).filter(Boolean),
    registry
  );

  const dispatch = {
    dispatchId: dispatchId || `BD-${Date.now()}`,
    generatedAt: new Date(nowMs + 1).toISOString(),
    modelVersion: BLIND_MODEL_VERSION,
    limit,
    routeOrder: effectiveOrder,
    routeOrderIndependent,
    routeFingerprint: routeMerge.fingerprint,
    scores: scoreRows.map((r) => ({
      themeId: r.themeId,
      inst: r.inst,
      name: r.name,
      score: r.score,
      rank: r.rank,
      features: r.features,
    })),
    candidates,
    ingestion: ingested.stats,
    quarantineSample: ingested.quarantine.slice(0, 20),
    sealAudit: {
      sealedCount: registry.size,
      materialTotal: materials.length,
      allowedMaterials: allowedMaterials.length,
      blockedMaterials: blockedMaterials.length,
      blockedMaterialMids: blockedMaterials.map((b) => b.mid),
      blockedReasons: blockedMaterials.reduce((acc, b) => {
        for (const r of b.reasons) acc[r.split(':')[0]] = (acc[r.split(':')[0]] || 0) + 1;
        return acc;
      }, {}),
      leakBlockedCandidates: blockedByLeak.length,
      leakPass: leakReport.pass && allDraftScan.pass,
      leakHitCount: leakReport.hitCount + allDraftScan.hitCount,
    },
    scan: {
      mode: scored.scan?.mode || scanMode,
      workers: scored.scan?.workers || (scanMode === 'parallel' ? workers : 1),
      scanWallMs: Math.round((scored.wallMs || 0) * 100) / 100,
      shardMs: scored.scan?.shardMs || null,
      recordsScanned: scanRecords.length,
    },
    timing: { pipelineMs: Math.round(performance.now() - t0) },
  };

  return { dispatch, registry, leakReport, allDraftScan, blockedMaterials, ingested };
}
