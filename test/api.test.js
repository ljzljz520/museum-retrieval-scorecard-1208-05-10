import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { server } from '../src/server.js';

let base;
let srv;

before(async () => {
  srv = server.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});

after(() => srv.close());

const get = async (p) => {
  const res = await fetch(base + p, { cache: 'no-store' });
  return { res, body: await res.json() };
};
const post = async (p, body = {}) => {
  const res = await fetch(base + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { res, body: await res.json() };
};

test('API 全流程：导入试卷 -> 评测 -> 看板 -> 下钻 -> 签发 -> 回算 -> 取回原单', async () => {
  // 重置并导入固定试卷
  await post('/api/reset');
  const imp = await post('/api/exam/import');
  assert.equal(imp.body.questionCount, 20);
  assert.ok(imp.body.examHash);

  // 运行评测（混批实跑）
  const ev = await post('/api/evaluate');
  assert.ok(ev.body.stateSeq > 0);

  // 看板结果：禁缓存头 + 实算时间戳
  const r1 = await get('/api/results');
  assert.equal(r1.res.headers.get('cache-control'), 'no-store');
  assert.ok(r1.body.computedAt);
  assert.equal(r1.body.overall.total, 100);
  assert.ok(r1.body.reconcile.ok);

  // 分层图完整：5 馆 × 20 题
  const h = await get('/api/results/hierarchy');
  assert.equal(h.body.tree.children.length, 5);
  for (const c of h.body.tree.children) assert.equal(c.children.length, 20);

  // 分馆筛选关严（API 层）
  const d = await get('/api/results/detail?inst=SXB');
  assert.equal(d.body.rows.length, 20);
  assert.ok(d.body.rows.every((r) => r.inst === 'SXB'));
  assert.ok(d.body.rows.every((r) => (r.candidates || []).every((c) => c.docId.startsWith('SXB'))));

  // 签发成绩单（补交前）
  const rep1 = await post('/api/reports');
  const rep1Id = rep1.body.reportId;
  const hitBefore = rep1.body.summary.overall.hit;

  // 重演补交场景
  const rs = await post('/api/demo/resubmit');
  assert.equal(rs.body.retransmit.applied, 1);
  assert.ok(rs.body.retransmit.stale >= 1);

  // 看板立即反映新结果（当次实算，无缓存）
  const r2 = await get('/api/results');
  assert.ok(r2.body.overall.hit > hitBefore);

  // 签发第二份成绩单，分别回算核对
  const rep2 = await post('/api/reports');
  const recon1 = await post('/api/reconcile', { reportId: rep1Id });
  const recon2 = await post('/api/reconcile', { reportId: rep2.body.reportId });
  assert.ok(recon1.body.ok);
  assert.ok(recon2.body.ok);

  // 原成绩单仍可取回，内容未被污染
  const fetched = await get(`/api/reports/${rep1Id}`);
  assert.equal(fetched.body.summary.overall.hit, hitBefore);
  const csv = await fetch(`${base}/api/reports/${rep1Id}/export?format=csv`);
  assert.equal(csv.headers.get('cache-control'), 'no-store');
  const csvText = await csv.text();
  assert.ok(csvText.includes('SXB,Q11,nomatch'), '原成绩单 CSV 必须保留补交前判定');
});

test('独查与混批 API：混批一致性通过', async () => {
  await post('/api/reset');
  const q = await get('/api/query?inst=GUG&qid=Q03');
  assert.equal(q.body.candidates.length, 5);
  assert.equal(q.body.candidates[0].docId, 'GUG-0003');
  const b = await post('/api/batch', {
    items: [
      { inst: 'GUG', qid: 'Q03' },
      { inst: 'SHG', qid: 'Q03' },
    ],
  });
  assert.equal(b.body.results.length, 2);
  const c = await post('/api/consistency', { seed: 555 });
  assert.ok(c.body.pass, `maxDiff=${c.body.maxDiff}`);
});
