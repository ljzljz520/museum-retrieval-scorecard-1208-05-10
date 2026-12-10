// 盲展出题助手门面：装载 data/blind 自带夹具，持有馆员审核台，
// 对 HTTP 路由、CLI 闸门脚本与测试提供同一个入口。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BlindDesk } from './desk.js';
import { generateDispatch } from './pipeline.js';
import { SealRegistry, assertSealRegistryComplete, scanCandidates } from './seals.js';
import { scoreThemesSerial, scoreThemesParallel } from './scanner.js';
import { compareScoreRows } from './scan_core.js';
import { renderThemeSvg } from './svg.js';
import { renderNarrationWav } from './audio.js';
import {
  DISPATCH_LIMIT, WORKER_COUNT, SCORE_TOLERANCE, SEALED_COUNT, HISTORY_TARGET,
} from './catalog.js';

const INST_CODES = ['GUG', 'SHG', 'NJB', 'SXB', 'HNB'];

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export class BlindAssistant {
  constructor(dataDir) {
    this.dataDir = dataDir; // .../data/blind
    this.dataRoot = join(dataDir, '..'); // .../data
    this.desk = new BlindDesk();
    this._data = null;
  }

  reset() {
    this.desk.reset();
  }

  load() {
    if (this._data) return this._data;
    const sealsDoc = readJson(join(this.dataDir, 'sealed_banned.json'));
    const themesDoc = readJson(join(this.dataDir, 'themes.json'));
    const materialsDoc = readJson(join(this.dataDir, 'materials.json'));
    const baselineDoc = readJson(join(this.dataDir, 'baseline_scores.json'));
    const historyText = readFileSync(join(this.dataDir, 'history.jsonl'), 'utf8');
    const records = historyText.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
    const collections = {};
    for (const code of INST_CODES) {
      collections[code] = readJson(join(this.dataRoot, 'collections', `${code}.json`));
    }
    this._data = {
      seals: sealsDoc.seals,
      themes: themesDoc.themes,
      materials: materialsDoc.materials,
      baseline: baselineDoc.scores || [],
      baselineMeta: { modelVersion: baselineDoc.modelVersion, seed: baselineDoc.seed, generatedAt: baselineDoc.generatedAt },
      records,
      collections,
    };
    return this._data;
  }

  isLoaded() {
    return this._data !== null;
  }

  overview() {
    const data = this.load();
    const sealCheck = assertSealRegistryComplete(new SealRegistry(data.seals), SEALED_COUNT);
    const deskView = this.desk.dispatchView();
    return {
      dataDir: this.dataDir,
      counts: {
        historyRecords: data.records.length,
        historyTarget: HISTORY_TARGET,
        materials: data.materials.length,
        seals: data.seals.length,
        themes: data.themes.length,
        publicThemes: data.themes.filter((t) => t.status !== 'closed').length,
        closedThemes: data.themes.filter((t) => t.status === 'closed').length,
        collections: INST_CODES.reduce((s, c) => s + data.collections[c].length, 0),
      },
      sealRegistryOk: sealCheck.ok,
      sealErrors: sealCheck.errors,
      tolerance: SCORE_TOLERANCE,
      dispatchLimit: DISPATCH_LIMIT,
      workers: WORKER_COUNT,
      baseline: data.baselineMeta,
      desk: deskView
        ? {
            dispatchId: deskView.dispatchId,
            generatedAt: deskView.generatedAt,
            candidateCount: deskView.candidates.length,
            reviewCounts: deskView.reviewCounts,
            tombstoneCount: deskView.tombstoneCount,
          }
        : null,
      releases: this.desk.listReleases(),
    };
  }

  // 重算并派出新名单；撤回墓碑由审核台强制带入。
  async generate(options = {}) {
    const data = this.load();
    const dispatchId = this.desk.newDispatchId();
    const out = await generateDispatch({
      records: data.records,
      themes: data.themes,
      materials: data.materials,
      seals: data.seals,
      collections: data.collections,
      baselineScores: data.baseline,
      dispatchId,
      limit: options.limit ?? DISPATCH_LIMIT,
      workers: options.workers ?? WORKER_COUNT,
      scanMode: options.scanMode ?? 'parallel',
      mergeOrder: options.mergeOrder ?? 'index',
      routeOrder: options.routeOrder,
      swapRouteOrder: options.swapRouteOrder ?? false,
      injectedQueues: options.injectedQueues ?? [],
      withdrawnEntryIds: options.withdrawnEntryIds ?? [],
      tombstoneIds: this.desk.tombstoneIds(),
      nowMs: options.nowMs,
    });
    out.dispatch.generatedAt = new Date().toISOString();
    const view = this.desk.commitDispatch(out.dispatch);
    return view;
  }

  // 串行基准 vs 当前并行分数 vs 落盘基准，三向比对（0.0003 闸门）。
  async verifyBaseline(options = {}) {
    const data = this.load();
    const ctx = { collections: data.collections };
    const serial = scoreThemesSerial(data.records, data.themes, ctx);
    const parallel = await scoreThemesParallel(data.records, data.themes, ctx, {
      workers: options.workers ?? WORKER_COUNT,
      mergeOrder: options.mergeOrder ?? 'index',
    });
    const serialVsParallel = compareScoreRows(serial.rows, parallel.rows);
    const frozen = compareScoreRows(parallel.rows, data.baseline);
    const maxDiff = Math.max(serialVsParallel.maxDiff, frozen.maxDiff);
    return {
      tolerance: SCORE_TOLERANCE,
      maxDiffSerialParallel: serialVsParallel.maxDiff,
      maxDiffFrozenBaseline: frozen.maxDiff,
      maxDiff,
      pass: maxDiff <= SCORE_TOLERANCE,
      serialWallMs: Math.round(serial.wallMs * 100) / 100,
      parallelWallMs: Math.round(parallel.wallMs * 100) / 100,
      serialScores: serial.rows.map((r) => ({ themeId: r.themeId, score: r.score })),
      parallelScores: parallel.rows.map((r) => ({ themeId: r.themeId, score: r.score })),
    };
  }

  currentDispatch() {
    return this.desk.dispatchView();
  }

  review(candidateId, decision, meta = {}) {
    return this.desk.decide(candidateId, decision, meta);
  }

  issue(meta = {}) {
    const data = this.load();
    const registry = new SealRegistry(data.seals);
    return this.desk.issue({ ...meta, registry });
  }

  listReleases() {
    return this.desk.listReleases();
  }

  getRelease(releaseId) {
    return this.desk.getRelease(releaseId);
  }

  audienceFeed(releaseId = null) {
    return this.desk.audienceFeed(releaseId);
  }

  leakCheck() {
    const data = this.load();
    const registry = new SealRegistry(data.seals);
    const dispatch = this.desk.dispatch;
    if (!dispatch) return { hasDispatch: false, pass: true, scannedCandidates: 0, hits: [] };
    const report = scanCandidates(dispatch.candidates, registry);
    return {
      hasDispatch: true,
      sealedCount: registry.size,
      pass: report.pass,
      scannedCandidates: report.scannedCandidates,
      hitCount: report.hitCount,
      hits: report.hits,
    };
  }

  imageSvg(themeId) {
    const data = this.load();
    const theme = data.themes.find((t) => t.themeId === themeId);
    if (!theme) return null;
    return renderThemeSvg(theme);
  }

  audioWav(candidateId) {
    return renderNarrationWav(candidateId);
  }

  // 一站式安全自检（CLI 闸门与看板“安全闸门”按钮共用）。
  async selfCheck(options = {}) {
    const data = this.load();
    const registry = new SealRegistry(data.seals);
    const sealCheck = assertSealRegistryComplete(registry, SEALED_COUNT);

    const baseline = await this.verifyBaseline(options);

    // 污染 + 对调顺序等价性：干净派单 vs 注入“另一家馆”污染队列且对调两路。
    const clean = await this.generate({ ...options, injectedQueues: [], swapRouteOrder: false });
    const polluted = await this.generate({
      ...options,
      swapRouteOrder: true,
      injectedQueues: [
        {
          inst: 'SHG',
          items: [
            ...Array.from({ length: 5 }, (_, i) => ({
              rid: `SELF-WD-${i + 1}`, inst: 'SHG', query: `已撤回条目 ${i + 1}`, withdrawn: true, status: 'withdrawn',
            })),
            ...Array.from({ length: 3 }, (_, i) => ({ rid: `SELF-EMPTY-${i + 1}`, inst: 'SHG', query: '   ' })),
          ],
        },
      ],
    });
    const sameIds = JSON.stringify(clean.candidates.map((c) => c.candidateId)) ===
      JSON.stringify(polluted.candidates.map((c) => c.candidateId));
    const sameScores = JSON.stringify(clean.scores.map((s) => [s.themeId, s.score])) ===
      JSON.stringify(polluted.scores.map((s) => [s.themeId, s.score]));
    const contamination = {
      equivalent: sameIds && sameScores && polluted.routeOrderIndependent,
      cleanIds: clean.candidates.map((c) => c.candidateId),
      pollutedIds: polluted.candidates.map((c) => c.candidateId),
      dropped: polluted.ingestion,
      routeOrder: polluted.routeOrder,
      routeOrderIndependent: polluted.routeOrderIndependent,
    };

    // 40 封签 × 当前派单三渠道泄漏扫描
    const leak = this.leakCheck();

    return {
      sealRegistry: sealCheck,
      baseline: { pass: baseline.pass, maxDiff: baseline.maxDiff, tolerance: baseline.tolerance },
      contamination,
      leak: { pass: leak.pass, hitCount: leak.hitCount, scannedCandidates: leak.scannedCandidates },
      pass: sealCheck.ok && baseline.pass && contamination.equivalent && leak.pass,
    };
  }
}

// 供脚本/测试直接从默认数据目录装载。
export function createDefaultAssistant() {
  return new BlindAssistant(new URL('../../data/blind', import.meta.url).pathname);
}

// 供数据生成脚本读取目录中的五馆馆藏。
export function loadCollections(dataRoot) {
  const collections = {};
  for (const code of INST_CODES) collections[code] = readJson(join(dataRoot, 'collections', `${code}.json`));
  return collections;
}
