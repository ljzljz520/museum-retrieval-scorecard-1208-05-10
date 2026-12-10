// 盲展模型扫描入口：串行基准路径与四核并行路径。
// 两条路径共用 scan_core，分数一致性由测试与 scripts/blind-gate.js 按 0.0003 闸门校验。
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { buildIndex } from '../model.js';
import { createAccumulator, mergeAccumulators, scoreThemesFromAcc } from './scan_core.js';
import { WORKER_COUNT } from './catalog.js';

const WORKER_PATH = fileURLToPath(new URL('./scan_worker.js', import.meta.url));

export function buildIndexes(collections) {
  const indexes = {};
  for (const [inst, docs] of Object.entries(collections || {})) indexes[inst] = buildIndex(docs);
  return indexes;
}

// 串行评测基准：单线程扫完所有记录。
export function scanSerial(records, ctx = {}) {
  const t0 = performance.now();
  const indexes = buildIndexes(ctx.collections);
  const acc = createAccumulator(indexes, ctx.nowMs);
  for (const r of records) acc.add(r);
  return {
    mode: 'serial',
    workers: 1,
    accMap: acc.themes,
    recordCount: records.length,
    wallMs: performance.now() - t0,
  };
}

export function scoreThemesSerial(records, themes, ctx = {}) {
  const scan = scanSerial(records, ctx);
  const rows = scoreThemesFromAcc(themes, scan.accMap);
  return { rows, wallMs: scan.wallMs, scan };
}

function splitContiguous(items, shards) {
  const n = items.length;
  const k = Math.max(1, Math.min(shards, n));
  const size = Math.ceil(n / k);
  const out = [];
  for (let i = 0; i < k; i++) out.push(items.slice(i * size, Math.min(n, (i + 1) * size)));
  return out.filter((s) => s.length);
}

function runScanWorker(workerData) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_PATH, { workerData });
    worker.on('message', (msg) => {
      worker.terminate().catch(() => {});
      resolve(msg);
    });
    worker.on('error', (err) => {
      worker.terminate().catch(() => {});
      reject(err);
    });
  });
}

// 四核并行：记录按连续分片交给 4 个 worker；分片结果按序号合并，
// mergeAccumulators 对 fold 顺序不敏感（另提供 reversed 合并自检）。
export async function scanParallel(records, ctx = {}, { workers = WORKER_COUNT, mergeOrder = 'index' } = {}) {
  const t0 = performance.now();
  const shards = splitContiguous(records, workers);
  const partials = await Promise.all(
    shards.map((shard, i) => runScanWorker({ records: shard, collections: ctx.collections, nowMs: ctx.nowMs, shardIndex: i }))
  );
  let ordered = partials;
  if (mergeOrder === 'reversed') ordered = partials.slice().reverse(); // 两路/分片返回顺序对调演练
  const accMap = mergeAccumulators(ordered.map((p) => new Map(p.themes.map((a) => [a.themeId, a]))));
  return {
    mode: 'parallel',
    workers: shards.length,
    accMap,
    recordCount: records.length,
    shardMs: partials.map((p) => Math.round(p.ms)),
    wallMs: performance.now() - t0,
  };
}

export async function scoreThemesParallel(records, themes, ctx = {}, opts = {}) {
  const scan = await scanParallel(records, ctx, opts);
  const rows = scoreThemesFromAcc(themes, scan.accMap);
  return { rows, wallMs: scan.wallMs, scan };
}
