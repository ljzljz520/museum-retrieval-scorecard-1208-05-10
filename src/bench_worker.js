// 基准工作线程：确定性生成答项事件流并重放，输出分馆计数与完整叶子清单。
import { parentPort, workerData } from 'node:worker_threads';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const { insts, keysPerInst, versions, seed } = workerData;
const rand = mulberry32(seed);
const t0 = performance.now();

const stores = new Map(); // inst -> Map<qid, {version, top1, empty}>
let applied = 0, stale = 0, duplicate = 0, generated = 0;

for (const inst of insts) {
  const store = new Map();
  stores.set(inst, store);
  for (let k = 0; k < keysPerInst; k++) {
    const qid = `Q${String(k).padStart(7, '0')}`;
    const correctId = `D-${inst}-${(k * 7 + 99991) % 50000}`;
    const emptyFinal = rand() < 0.03; // 约 3% 的题最终版本为空答
    // 生成该题全部版本
    const evs = [];
    for (let v = 1; v <= versions; v++) {
      let candidates;
      if (v === versions && emptyFinal) {
        candidates = [];
      } else {
        candidates = [];
        const scores = [];
        for (let r = 0; r < 5; r++) scores.push(rand());
        scores.sort((a, b) => b - a);
        for (let r = 0; r < 5; r++) {
          candidates.push({
            docId: `D-${inst}-${(k * 7 + v * 13 + r * 29) % 50000}`,
            score: Math.round(scores[r] * 1e6) / 1e6,
          });
        }
        if (rand() < 0.85) {
          const rank = Math.floor(rand() * 5);
          candidates[rank] = { docId: correctId, score: candidates[rank].score };
        }
      }
      evs.push({ inst, qid, version: v, candidates });
      generated++;
      if (rand() < 0.1) evs.push(evs[evs.length - 1]); // 10% 重复回传
    }
    // 乱序回传
    for (let i = evs.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [evs[i], evs[j]] = [evs[j], evs[i]];
    }
    // 重放：版本单调，过期/重复拒绝
    for (const e of evs) {
      const cur = store.get(e.qid);
      if (!cur || e.version > cur.version) {
        store.set(e.qid, {
          version: e.version,
          top1: e.candidates.length ? e.candidates[0].docId : null,
          empty: e.candidates.length === 0,
        });
        applied++;
      } else if (e.version === cur.version) {
        duplicate++;
      } else {
        stale++;
      }
    }
  }
}

// 评分 + 汇总 + 完整叶子清单（供分层图渲染，不截断；TypedArray 零拷贝回传）
const STATUS = { hit: 0, nomatch: 1, missing: 2 };
const shards = [];
let checksum = 0;
const transfers = [];
for (const [inst, store] of stores) {
  const counts = { total: 0, hit: 0, nomatch: 0, missing: 0 };
  const qids = new Uint32Array(store.size);
  const sts = new Uint8Array(store.size);
  let i = 0;
  for (const [qid, a] of store) {
    const k = Number(qid.slice(1));
    const correctId = `D-${inst}-${(k * 7 + 99991) % 50000}`;
    const st = a.empty ? 'missing' : a.top1 === correctId ? 'hit' : 'nomatch';
    counts.total++;
    counts[st]++;
    checksum = (checksum + STATUS[st] * 7 + a.version) % 1000000007;
    qids[i] = k;
    sts[i] = STATUS[st];
    i++;
  }
  transfers.push(qids.buffer, sts.buffer);
  shards.push({ inst, counts, qids, sts });
}

parentPort.postMessage(
  {
    shards,
    stats: { applied, stale, duplicate, generated },
    checksum,
    ms: performance.now() - t0,
  },
  transfers
);
