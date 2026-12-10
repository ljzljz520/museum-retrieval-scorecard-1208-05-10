// 盲展出题助手核心闸门测试：
// 封签剔除与三渠道防泄题、串行/并行分数 0.0003 一致性、防串批与两路顺序无关、
// 放行 10 组按分数原样重排、撤回 5 项后重跑不复活。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BlindAssistant } from '../src/blind/assistant.js';
import { SealRegistry, scanCandidates } from '../src/blind/seals.js';
import { buildContaminatedQueue } from '../src/blind/ingest.js';
import { sortGroupsByScore, compareScoreRows } from '../src/blind/scan_core.js';
import { scoreThemesSerial, scoreThemesParallel } from '../src/blind/scanner.js';
import { renderThemeSvg } from '../src/blind/svg.js';
import { renderNarrationWav } from '../src/blind/audio.js';
import { SCORE_TOLERANCE, SEALED_COUNT } from '../src/blind/catalog.js';

const BLIND_DIR = new URL('../data/blind', import.meta.url).pathname;

function freshAssistant() {
  const a = new BlindAssistant(BLIND_DIR);
  a.load();
  return a;
}

test('台账：恰好 40 件人工封签禁用样本，且数据规模为 12 万作答 / 120 素材 / 20 存活题材', () => {
  const a = freshAssistant();
  const d = a._data;
  assert.equal(d.seals.length, SEALED_COUNT);
  assert.equal(d.seals.length, 40);
  assert.equal(new Set(d.seals.map((s) => s.sealId)).size, 40, '封签编号唯一');
  for (const s of d.seals) {
    assert.ok(s.answer && s.answer.length >= 2, `${s.sealId} 有答案词`);
    assert.match(s.docId, /^(GUG|SHG|NJB|SXB|HNB)-\d{4}$/);
  }
  assert.equal(d.records.length, 120_000);
  assert.equal(d.materials.length, 120);
  assert.equal(d.themes.filter((t) => t.status !== 'closed').length, 20);
  assert.equal(d.themes.filter((t) => t.status === 'closed').length, 2);
  const registry = new SealRegistry(d.seals);
  assert.equal(registry.size, 40);
});

test('模型分：四核并行与串行基准、落盘基准三者误差绝不越过 0.0003', async () => {
  const a = freshAssistant();
  const d = a._data;
  const ctx = { collections: d.collections };
  const serial = scoreThemesSerial(d.records, d.themes, ctx);
  const parallel = await scoreThemesParallel(d.records, d.themes, ctx, { workers: 4 });
  const cmp1 = compareScoreRows(serial.rows, parallel.rows);
  assert.ok(cmp1.maxDiff <= SCORE_TOLERANCE, `serial vs parallel maxDiff=${cmp1.maxDiff}`);
  const cmp2 = compareScoreRows(parallel.rows, d.baseline);
  assert.ok(cmp2.maxDiff <= SCORE_TOLERANCE, `parallel vs frozen baseline maxDiff=${cmp2.maxDiff}`);
  assert.equal(serial.rows.length, 20);
  // 分数全序且确定性
  const again = await scoreThemesParallel(d.records, d.themes, ctx, { workers: 4 });
  assert.deepEqual(again.rows.map((r) => [r.themeId, r.score]), parallel.rows.map((r) => [r.themeId, r.score]));
});

test('防串批：把已撤回条目与空查询掺进另一家馆(SHG)队列，并对调两路返回顺序，派单结果不变', async () => {
  const a = freshAssistant();
  const clean = await a.generate({ workers: 4, swapRouteOrder: false });

  const pollutedQueue = buildContaminatedQueue('SHG', {
    withdrawnIds: ['WD-GUG-1', 'WD-GUG-2', 'WD-GUG-3', 'WD-GUG-4', 'WD-GUG-5'],
    emptyCount: 3,
  });
  const polluted = await a.generate({ workers: 4, swapRouteOrder: true, injectedQueues: [pollutedQueue] });

  assert.deepEqual(
    polluted.candidates.map((c) => c.candidateId),
    clean.candidates.map((c) => c.candidateId),
    '污染与顺序对调不得改变派出名单'
  );
  assert.deepEqual(
    polluted.scores.map((s) => [s.themeId, s.score]),
    clean.scores.map((s) => [s.themeId, s.score]),
    '存活题材分数必须原样不变'
  );
  assert.equal(polluted.routeOrderIndependent, true);
  assert.deepEqual(polluted.routeOrder, ['score', 'similarity']);
  assert.ok(polluted.ingestion.emptyQuery >= 3, '空查询被计数丢弃');
  assert.ok(polluted.ingestion.withdrawnEntry >= 5, '已撤回条目被计数丢弃');
  assert.equal(polluted.ingestion.injectedItems, 12);
  // 每个候选严格属于其题材所在馆，物理分桶无串批
  const themeInst = new Map(a._data.themes.map((t) => [t.themeId, t.inst]));
  for (const c of polluted.candidates) assert.equal(c.inst, themeInst.get(c.themeId));
  // 封签素材剔除：40 封签 × 每馆 2 条素材 = 80
  assert.equal(polluted.sealAudit.blockedMaterials, 80);
  assert.equal(polluted.sealAudit.allowedMaterials, 40);
  assert.equal(polluted.sealAudit.leakHitCount, 0);
});

test('防泄题：40 件封签样本的答案不出现在任何候选题面、配图 SVG、语音文稿与 WAV 字节中', async () => {
  const a = freshAssistant();
  const d = a._data;
  const dispatch = await a.generate({ workers: 4 });
  assert.equal(dispatch.candidates.length, 10);
  const registry = new SealRegistry(d.seals);

  const report = scanCandidates(dispatch.candidates, registry);
  assert.equal(report.hitCount, 0, JSON.stringify(report.hits, null, 2));

  for (const c of dispatch.candidates) {
    const theme = d.themes.find((t) => t.themeId === c.themeId);
    const svg = renderThemeSvg(theme);
    assert.equal(registry.scanText(svg).length, 0, `SVG 配图泄漏: ${c.candidateId}`);
    const wav = renderNarrationWav(c.candidateId);
    assert.equal(registry.scanText(wav.toString('latin1')).length, 0, `WAV 音频泄漏: ${c.candidateId}`);
    // 观众渠道结构里不得出现任何藏号（藏号属于答案侧）
    const channelBlob = JSON.stringify(c.question) + c.image.url + c.image.alt + c.narration;
    assert.ok(!/[A-Z]{3}-\d{4}/.test(channelBlob), `观众渠道出现藏号: ${c.candidateId}`);
    // 候选自身锚点必须是未封签的公开藏品
    assert.equal(registry.isSealedDoc(c.review.answerDocId), false);
  }

  // 反证：扫描器对素材库里的污染原稿必须报警，否则闸门形同虚设
  const contaminated = d.materials.filter((m) => registry.isSealedDoc(m.docId));
  assert.equal(contaminated.length, 80);
  const sample = contaminated[0];
  assert.ok(registry.scanText(sample.narrationScript).length > 0);
  assert.ok(registry.scanText(sample.draftQuestion).length > 0);
  assert.ok(registry.scanText(sample.image.alt).length > 0);
});

test('签发：批准全部 10 组后，放行顺序可用模型分数原样重排复现', async () => {
  const a = freshAssistant();
  const dispatch = await a.generate({ workers: 4 });
  assert.equal(dispatch.candidates.length, 10);
  for (const c of dispatch.candidates) a.review(c.candidateId, 'approve', { by: '测试馆员' });
  const release = a.issue({ by: '测试馆员' });
  assert.equal(release.groupCount, 10);

  const issuedIds = release.groups.map((g) => g.candidateId);
  const reSortedIds = sortGroupsByScore(release.groups).map((g) => g.candidateId);
  assert.deepEqual(reSortedIds, issuedIds, '拿这组分数重排必须与签发顺序完全一致');
  for (let i = 1; i < release.groups.length; i++) {
    assert.ok(release.groups[i - 1].score >= release.groups[i].score);
  }
  // 分数与派单 scores 表逐一对得上
  const scoreById = new Map(dispatch.scores.map((s) => [s.themeId, s.score]));
  for (const g of release.groups) assert.equal(g.score, scoreById.get(g.themeId));

  // 观众席视图剥除答案
  const feed = a.audienceFeed(release.releaseId);
  assert.equal(feed.groups.length, 10);
  for (const g of feed.groups) {
    assert.equal('review' in g, false);
    assert.equal('answer' in g, false);
    assert.ok(g.narration && g.question.clues.length);
  }
});

test('撤回记忆：审核中途撤回 5 项后重跑，这 5 项不得回到新名单，且自动递补 5 个新题材', async () => {
  const a = freshAssistant();
  const first = await a.generate({ workers: 4 });
  const withdrawn = first.candidates.slice(0, 5);
  for (const c of withdrawn) a.review(c.candidateId, 'withdraw', { by: '馆员', reason: '中途撤回' });
  assert.equal(a.desk.tombstones.size, 5);

  const second = await a.generate({ workers: 4 });
  assert.equal(second.candidates.length, 10);
  const secondIds = new Set(second.candidates.map((c) => c.candidateId));
  for (const w of withdrawn) assert.equal(secondIds.has(w.candidateId), false, `${w.candidateId} 被撤回后复活`);
  const firstIds = new Set(first.candidates.map((c) => c.candidateId));
  const replacements = second.candidates.filter((c) => !firstIds.has(c.candidateId));
  assert.equal(replacements.length, 5);
  // 递补项正是排名 11–15 的存活题材
  const expectedNext = first.scores.slice(10, 15).map((s) => `BC-${s.themeId}`);
  assert.deepEqual(replacements.map((c) => c.candidateId).sort(), expectedNext.sort());
  // 墓碑在第三次重跑后依然有效
  const third = await a.generate({ workers: 4 });
  for (const w of withdrawn) assert.ok(!third.candidates.some((c) => c.candidateId === w.candidateId));
});

test('签发权限：零批准时拒绝签发；只批准部分时只放行批准项', async () => {
  const a = freshAssistant();
  await a.generate({ workers: 4 });
  assert.throws(() => a.issue(), /没有已批准的候选/);
  const ids = a.currentDispatch().candidates.map((c) => c.candidateId);
  a.review(ids[0], 'approve');
  a.review(ids[2], 'approve');
  const release = a.issue();
  assert.equal(release.groupCount, 2);
  assert.deepEqual(release.groups.map((g) => g.candidateId), [ids[0], ids[2]]);
});
