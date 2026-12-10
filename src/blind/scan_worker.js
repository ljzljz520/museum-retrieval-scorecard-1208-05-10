// 盲展扫描工作线程：接收记录分片与五馆馆藏，构建 BM25 索引后逐记录累加，
// 回传纯数据分片聚合（Map 已展开为数组），不回传函数/索引。
import { parentPort, workerData } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';
import { buildIndex } from '../model.js';
import { createAccumulator } from './scan_core.js';

const t0 = performance.now();
const { records, collections, nowMs } = workerData;
const indexes = {};
for (const [inst, docs] of Object.entries(collections || {})) {
  indexes[inst] = buildIndex(docs);
}
const acc = createAccumulator(indexes, nowMs);
for (const r of records) acc.add(r);

parentPort.postMessage({
  themes: [...acc.themes.values()],
  recordCount: records.length,
  ms: performance.now() - t0,
});
