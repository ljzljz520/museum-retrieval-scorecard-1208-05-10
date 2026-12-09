// 双核基准：200 万条答项事件，2 个 worker 并行重放，合并后构建完整分层图数据。
// 用法: node scripts/bench.js [事件总数]   默认 2,000,000
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const WORKER_PATH = fileURLToPath(new URL('../src/bench_worker.js', import.meta.url));
const INSTS = ['GUG', 'SHG', 'NJB', 'SXB', 'HNB'];
const VERSIONS = 5;

export async function runBench(totalEvents = 2_000_000, workerCount = 2) {
  const keysTotal = Math.round(totalEvents / VERSIONS);
  const keysPerInst = Math.floor(keysTotal / INSTS.length);
  const shards = [];
  for (let w = 0; w < workerCount; w++) {
    shards.push(INSTS.filter((_, i) => i % workerCount === w));
  }

  const t0 = performance.now();
  const results = await Promise.all(
    shards.map(
      (insts, w) =>
        new Promise((resolve, reject) => {
          const worker = new Worker(WORKER_PATH, {
            workerData: { insts, keysPerInst, versions: VERSIONS, seed: 20261209 + w },
          });
          worker.on('message', resolve);
          worker.on('error', reject);
        })
    )
  );

  // 合并分片，构建完整分层图（总卷 -> 馆 -> 每题），与看板渲染同一数据结构
  const overall = { total: 0, hit: 0, nomatch: 0, missing: 0 };
  const stats = { applied: 0, stale: 0, duplicate: 0, generated: 0 };
  const tree = { name: '整卷', children: [] };
  let checksum = 0;
  for (const r of results) {
    checksum = (checksum + r.checksum) % 1000000007;
    for (const f of Object.keys(stats)) stats[f] += r.stats[f];
    for (const s of r.shards) {
      overall.total += s.counts.total;
      overall.hit += s.counts.hit;
      overall.nomatch += s.counts.nomatch;
      overall.missing += s.counts.missing;
      const children = new Array(s.qids.length);
      for (let i = 0; i < s.qids.length; i++) {
        children[i] = { qid: `Q${String(s.qids[i]).padStart(7, '0')}`, status: s.sts[i] };
      }
      tree.children.push({
        name: s.inst,
        total: s.counts.total,
        hit: s.counts.hit,
        children,
      });
    }
  }
  tree.total = overall.total;
  tree.hit = overall.hit;

  // 渲染准备：把整棵树展开成绘图指令（弧段清单），并序列化完整负载
  let arcs = 0;
  for (const inst of tree.children) arcs += 1 + inst.children.length;
  const payload = JSON.stringify(tree);

  const wall = performance.now() - t0;
  return {
    wallMs: wall,
    events: stats.generated,
    keys: overall.total,
    overall,
    stats,
    arcs,
    payloadBytes: payload.length,
    checksum,
    workerMs: results.map((r) => Math.round(r.ms)),
  };
}

if (process.argv[1] && process.argv[1].endsWith('bench.js')) {
  const total = Number(process.argv[2]) || 2_000_000;
  const r = await runBench(total, 2);
  console.log(`事件总数:        ${r.events.toLocaleString()}`);
  console.log(`落库答项(键):    ${r.keys.toLocaleString()}`);
  console.log(`重放判定:        applied=${r.stats.applied.toLocaleString()} stale=${r.stats.stale.toLocaleString()} duplicate=${r.stats.duplicate.toLocaleString()}`);
  console.log(`状态分布:        答对=${r.overall.hit.toLocaleString()} 无匹配=${r.overall.nomatch.toLocaleString()} 缺答=${r.overall.missing.toLocaleString()}`);
  console.log(`分层图:          ${r.arcs.toLocaleString()} 段弧，完整负载 ${(r.payloadBytes / 1e6).toFixed(1)} MB`);
  console.log(`worker 各自耗时: ${r.workerMs.join(' / ')} ms`);
  console.log(`端到端墙钟:      ${r.wallMs.toFixed(0)} ms（双核，含分层图构建）`);
  if (r.overall.hit + r.overall.nomatch + r.overall.missing !== r.overall.total) {
    console.error('状态划分不守恒!');
    process.exit(1);
  }
  if (r.wallMs >= 2000) {
    console.error(`超过 2 秒预算: ${r.wallMs.toFixed(0)} ms`);
    process.exit(1);
  }
  console.log('✓ 双核 2 秒预算内完成 200 万条答项重放 + 完整分层图构建');
}
