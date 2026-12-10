// 盲展出题助手 HTTP 契约测试：经 src/server.js 起随机端口，
// 走真实路由覆盖 派单 -> 撤回 5 项 -> 重跑记忆 -> 批准 -> 签发 -> 观众席 -> 资产 -> 错误码 -> 自检。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { server, app } from '../src/server.js';
import { SealRegistry } from '../src/blind/seals.js';

let base;
let srv;

const EXPECTED_IDS = [
  'BC-TH-GUG-DOUCAI',
  'BC-TH-SHG-DING',
  'BC-TH-GUG-CELADON',
  'BC-TH-SXB-CAMEL',
  'BC-TH-GUG-PAINTING',
  'BC-TH-HNB-BOHA',
  'BC-TH-NJB-JIAN',
  'BC-TH-NJB-RAP',
  'BC-TH-SHG-GEYAO',
  'BC-TH-SXB-YAOZHOU',
];

before(async () => {
  srv = server.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});

after(() => srv.close());

const getJson = async (p) => {
  const res = await fetch(base + p, { cache: 'no-store' });
  return { res, body: await res.json() };
};
const postJson = async (p, body = {}) => {
  const res = await fetch(base + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { res, body: await res.json() };
};

test('HTTP 总览契约：12 万记录 / 120 素材 / 40 封签 / 20 存活题材，容差 0.0003', async () => {
  const { res, body } = await getJson('/api/blind/overview');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(body.counts, {
    historyRecords: 120_000,
    historyTarget: 120_000,
    materials: 120,
    seals: 40,
    themes: 22,
    publicThemes: 20,
    closedThemes: 2,
    collections: 60,
  });
  assert.equal(body.sealRegistryOk, true);
  assert.equal(body.tolerance, 0.0003);
  assert.equal(body.workers, 4);
  assert.ok(Array.isArray(body.releases));
});

test('HTTP 审核全链路：撤 5 项重跑不复活 -> 全批 -> 仅批准项签发 -> 观众席剥答案 -> 资产零泄漏', async () => {
  await postJson('/api/reset');

  // 1) 首次派单：10 组，顺序即确定性分数排名
  const gen1 = await postJson('/api/blind/generate', { limit: 10, workers: 4 });
  assert.equal(gen1.res.status, 200);
  const ids1 = gen1.body.candidates.map((c) => c.candidateId);
  assert.deepEqual(ids1, EXPECTED_IDS);
  assert.equal(gen1.body.ingestion.total, 120_000);
  assert.equal(gen1.body.sealAudit.blockedMaterials, 80);
  assert.equal(gen1.body.sealAudit.allowedMaterials, 40);
  assert.equal(gen1.body.sealAudit.leakHitCount, 0);
  assert.ok(gen1.body.timing.pipelineMs < 2000);

  const d0 = await getJson('/api/blind/dispatch');
  assert.equal(d0.body.reviewCounts.pending, 10);
  assert.equal(d0.body.tombstoneCount, 0);

  // 2) 撤回前 5 项：第 1 个走 /review 的状态词 withdrawn，其余走便捷 /withdraw
  const r0 = await postJson('/api/blind/review', { candidateId: ids1[0], decision: 'withdrawn', by: '馆员甲' });
  assert.equal(r0.res.status, 200);
  assert.equal(r0.body.decision, 'withdrawn');
  for (let i = 1; i < 5; i++) {
    const r = await postJson('/api/blind/withdraw', { candidateId: ids1[i], reason: '预览后认为题材过近' });
    assert.equal(r.res.status, 200);
    assert.equal(r.body.decision, 'withdrawn');
  }
  const d1 = await getJson('/api/blind/dispatch');
  assert.equal(d1.body.reviewCounts.withdrawn, 5);
  assert.equal(d1.body.reviewCounts.pending, 5);
  assert.equal(d1.body.tombstoneCount, 5);
  assert.deepEqual(d1.body.tombstones.map((t) => t.candidateId).sort(), ids1.slice(0, 5).sort());

  // 3) 重跑：5 个墓碑项绝不复活，名单仍是 10 组，递补的恰为排名 11–15
  const gen2 = await postJson('/api/blind/generate', { limit: 10, workers: 4 });
  const ids2 = gen2.body.candidates.map((c) => c.candidateId);
  assert.equal(ids2.length, 10);
  const idSet2 = new Set(ids2);
  for (const dead of ids1.slice(0, 5)) assert.equal(idSet2.has(dead), false);
  const firstSet = new Set(ids1);
  const replacements = ids2.filter((id) => !firstSet.has(id));
  assert.equal(replacements.length, 5);
  const expectedNext = gen1.body.scores.slice(10, 15).map((s) => `BC-${s.themeId}`);
  assert.deepEqual(replacements.sort(), expectedNext.sort());
  assert.equal(gen2.body.tombstoneCount, 5, 'generate 视图直接携带墓碑计数');
  const d2 = await getJson('/api/blind/dispatch');
  assert.equal(d2.body.tombstoneCount, 5, '墓碑跨派单持久');
  assert.equal(d2.body.reviewCounts.pending, 10);

  // 4) 错误码：未知候选 404；当前派单无批准项时签发 409
  const bad = await postJson('/api/blind/review', { candidateId: 'BC-TH-NO-SUCH', decision: 'approve' });
  assert.equal(bad.res.status, 404);
  assert.equal(bad.body.code, 'CANDIDATE_NOT_FOUND');
  const noApprove = await postJson('/api/blind/issue');
  assert.equal(noApprove.res.status, 409);
  assert.equal(noApprove.body.code, 'NO_APPROVED');

  // 5) 批量批准当前名单全部 10 项
  const bulk = await postJson('/api/blind/review/bulk', {
    actions: ids2.map((id) => ({ candidateId: id, decision: 'approve', by: '馆员乙' })),
  });
  assert.equal(bulk.res.status, 200);
  assert.equal(bulk.body.updated, 10);
  assert.equal(bulk.body.dispatch.reviewCounts.approved, 10);

  // 6) 签发：只有批准项放行；顺序与模型分数全序一致，可原样重排
  const issue = await postJson('/api/blind/issue', { by: '馆员乙' });
  assert.equal(issue.res.status, 200);
  const release = issue.body;
  assert.equal(release.releaseId, 'BR-0001');
  assert.equal(release.groupCount, 10);
  assert.deepEqual(release.groups.map((g) => g.candidateId), ids2);
  for (let i = 1; i < release.groups.length; i++) {
    assert.ok(release.groups[i - 1].score >= release.groups[i].score);
  }
  const basis = new Map(release.scoreBasis.map((s) => [s.themeId, s.score]));
  for (const g of release.groups) assert.equal(g.score, basis.get(g.themeId));

  const list = await getJson('/api/blind/releases');
  assert.equal(list.body.length, 1);
  assert.equal(list.body[0].releaseId, 'BR-0001');
  const fetched = await getJson('/api/blind/releases/BR-0001');
  assert.equal(fetched.res.status, 200);
  assert.equal(fetched.body.groupCount, 10);
  const missingRelease = await getJson('/api/blind/releases/BR-9999');
  assert.equal(missingRelease.res.status, 404);

  // 7) 观众席视图剥除答案侧字段
  const aud = await getJson('/api/blind/audience?releaseId=BR-0001');
  assert.equal(aud.res.status, 200);
  assert.equal(aud.body.releaseId, 'BR-0001');
  assert.equal(aud.body.groups.length, 10);
  for (const g of aud.body.groups) {
    assert.equal('review' in g, false);
    assert.equal('answerDocId' in g, false);
    assert.ok(g.question.title && g.question.clues.length === 4);
    assert.match(g.image.url, /^\/api\/blind\/image\/.+\.svg$/);
    assert.match(g.audioUrl, /^\/api\/blind\/audio\/BC-.+\.wav$/);
    assert.ok(g.narration.length > 20);
  }
  const audDefault = await getJson('/api/blind/audience');
  assert.equal(audDefault.body.releaseId, 'BR-0001');

  // 8) 配图 SVG：合法 XML、无任何文字节点、40 封签答案零命中
  const themeId0 = ids2[0].slice('BC-'.length);
  const svgRes = await fetch(`${base}/api/blind/image/${themeId0}.svg`, { cache: 'no-store' });
  assert.equal(svgRes.status, 200);
  assert.match(svgRes.headers.get('content-type'), /image\/svg\+xml/);
  const svg = await svgRes.text();
  assert.ok(svg.includes('<svg'));
  assert.ok(!/<text[\s>]/.test(svg), '配图 SVG 不得含文字节点');
  const registry = new SealRegistry(app.blind._data.seals);
  assert.equal(registry.scanText(svg).length, 0);

  // 9) 试听 WAV：16-bit PCM 头合法、字节数与时长相符
  const wavRes = await fetch(`${base}/api/blind/audio/${ids2[0]}.wav`, { cache: 'no-store' });
  assert.equal(wavRes.status, 200);
  assert.match(wavRes.headers.get('content-type'), /audio\/wav/);
  const wavBuf = Buffer.from(await wavRes.arrayBuffer());
  assert.equal(wavBuf.toString('latin1', 0, 4), 'RIFF');
  assert.equal(wavBuf.toString('latin1', 8, 12), 'WAVE');
  assert.ok(wavBuf.length > 44);
  assert.equal(registry.scanText(wavBuf.toString('latin1')).length, 0);

  // 10) 泄漏检查端点针对当前派单通过
  const leak = await getJson('/api/blind/leak-check');
  assert.equal(leak.body.pass, true);
  assert.equal(leak.body.hitCount, 0);
  assert.equal(leak.body.scannedCandidates, 10);
});

test('HTTP 基准比对与一站式自检：0.0003 闸门 + 污染对调等价 + 零泄漏', async () => {
  const base2 = await postJson('/api/blind/verify-baseline', { workers: 4 });
  assert.equal(base2.res.status, 200);
  assert.equal(base2.body.pass, true, `maxDiff=${base2.body.maxDiff}`);
  assert.ok(base2.body.maxDiff <= 0.0003);
  assert.equal(base2.body.tolerance, 0.0003);

  const sc = await postJson('/api/blind/self-check', {});
  assert.equal(sc.res.status, 200);
  assert.equal(sc.body.pass, true, JSON.stringify(sc.body, null, 2));
  assert.equal(sc.body.sealRegistry.ok, true);
  assert.equal(sc.body.baseline.pass, true);
  assert.equal(sc.body.contamination.equivalent, true);
  assert.equal(sc.body.contamination.routeOrderIndependent, true);
  assert.equal(sc.body.leak.pass, true);
  assert.equal(sc.body.leak.hitCount, 0);
});
