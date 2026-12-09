import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../src/app.js';

const DATA = new URL('../data', import.meta.url).pathname;

function freshEvaluated() {
  const app = new App(DATA);
  app.evaluate();
  return app;
}

test('分母完整：每馆 20 题、整卷 100 题，空答照样占分母', () => {
  const app = freshEvaluated();
  const r = app.resultsAt();
  assert.equal(r.overall.total, 100);
  for (const b of Object.values(r.perInst)) {
    assert.equal(b.total, 20, `${b.inst} 分母必须是整张试卷`);
    assert.equal(b.hit + b.nomatch + b.missing, 20, '三种状态必须恰好划分分母');
  }
  // 湖南馆 Q18 提交的是空候选 -> 缺答(空答)，仍占分母
  const empty = r.rows.find((x) => x.inst === 'HNB' && x.qid === 'Q18');
  assert.equal(empty.status, 'missing');
  assert.equal(empty.detail, 'empty');
  // 南京馆 Q09 未提交 -> 缺答(未交)，仍占分母
  const absent = r.rows.find((x) => x.inst === 'NJB' && x.qid === 'Q09');
  assert.equal(absent.status, 'missing');
  assert.equal(absent.detail, 'absent');
});

test('各馆命中数与总命中数跟应答表一一吻合（独立重数）', () => {
  const app = freshEvaluated();
  const r = app.resultsAt();
  // 不经过评分管线，直接从原始行 + 应答表重数
  const recount = {};
  for (const row of r.rows) {
    recount[row.inst] = recount[row.inst] || { hit: 0, total: 0 };
    recount[row.inst].total++;
    if (row.candidates && row.candidates.length && row.keyDocs.includes(row.candidates[0].docId)) {
      recount[row.inst].hit++;
    }
  }
  let totalHit = 0;
  for (const [inst, c] of Object.entries(recount)) {
    assert.equal(r.perInst[inst].hit, c.hit, `${inst} 命中数与应答表复核不符`);
    totalHit += c.hit;
  }
  assert.equal(r.overall.hit, totalHit, '整卷总命中必须等于各馆命中之和');
  assert.ok(r.reconcile.ok, JSON.stringify(r.reconcile.diffs));
});

test('无正确藏品的题：作答即无匹配，且不算缺答', () => {
  const app = freshEvaluated();
  const r = app.resultsAt();
  for (const [inst, qid] of [['SXB', 'Q09'], ['HNB', 'Q09'], ['SXB', 'Q10'], ['SHG', 'Q17']]) {
    const row = r.rows.find((x) => x.inst === inst && x.qid === qid);
    assert.equal(row.keyDocs.length, 0);
    assert.equal(row.status, 'nomatch', `${inst} ${qid} 应为无匹配`);
  }
});

test('看板分数当次实算：两次调用各自重算，补交后立即反映新结果', () => {
  const app = freshEvaluated();
  const before = app.resultsAt();
  const hitBefore = before.overall.hit;
  app.runResubmitScenario();
  const after = app.resultsAt();
  assert.notEqual(before.stateSeq, after.stateSeq);
  assert.ok(after.overall.hit > hitBefore, '补交后总命中应上升');
  // 同一 stateSeq 重算结果确定
  const again = app.resultsAt(after.stateSeq);
  assert.equal(again.overall.hit, after.overall.hit);
});
