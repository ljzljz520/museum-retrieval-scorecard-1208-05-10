import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../src/app.js';
import { reportToCsv } from '../src/reports.js';

const DATA = new URL('../data', import.meta.url).pathname;

function scenario() {
  const app = new App(DATA);
  app.evaluate(); // 首批评测：陕西馆 Q11 为低分版本（仿品居首）
  const r1 = app.resultsAt();
  const report1 = app.issueReport();
  const resubmit = app.runResubmitScenario();
  const r2 = app.resultsAt();
  const report2 = app.issueReport();
  return { app, r1, r2, report1, report2, resubmit };
}

test('陕西馆 Q11 先返回低分版本：仿品居首、判无匹配', () => {
  const { r1 } = scenario();
  const cell = r1.rows.find((x) => x.inst === 'SXB' && x.qid === 'Q11');
  assert.equal(cell.status, 'nomatch');
  assert.equal(cell.top1, 'SXB-0010'); // 现代仿品
  assert.equal(cell.version, 1);
  // 正确藏号在候选中但得分更低（低分版本）
  const correct = cell.candidates.find((c) => c.docId === 'SXB-0011');
  assert.ok(correct, '正确藏号应在候选列表里');
  assert.ok(correct.score < cell.candidates[0].score);
});

test('补交撤掉一件候选后，该题跨过命中线', () => {
  const { r1, r2 } = scenario();
  const before = r1.rows.find((x) => x.inst === 'SXB' && x.qid === 'Q11');
  const after = r2.rows.find((x) => x.inst === 'SXB' && x.qid === 'Q11');
  assert.equal(before.status, 'nomatch');
  assert.equal(after.status, 'hit'); // 跨过命中线
  assert.equal(after.version, 2);
  assert.equal(after.top1, 'SXB-0011');
  assert.ok(!after.candidates.some((c) => c.docId === 'SXB-0010'), '仿品候选已被撤掉');
});

test('早一批答案乱序回传：过期版本被拒、暂扣件补位、重复不占版本', () => {
  const { app, resubmit } = scenario();
  const t = resubmit.retransmit;
  assert.equal(t.applied, 1, '只有被暂扣的 HNB|Q20 应补位成功');
  assert.ok(t.stale >= 1, 'SXB|Q11 的 v1 已过期必须被拒');
  assert.ok(t.duplicate >= 90, '其余首件均为重复回传');
  // 过期判定落在日志里
  const staleEntry = app.store.log.find((e) => e.inst === 'SXB' && e.qid === 'Q11' && e.verdict === 'stale');
  assert.ok(staleEntry, '日志必须记录过期回传');
  // 补位的 HNB|Q20 现在是答对
  const r2 = app.resultsAt();
  const cell = r2.rows.find((x) => x.inst === 'HNB' && x.qid === 'Q20');
  assert.equal(cell.status, 'hit');
  assert.equal(cell.version, 1);
});

test('评分表、下钻明细、导出成绩单对同一答题版本', () => {
  const { app, report2 } = scenario();
  const seq = report2.stateSeq;
  const table = app.resultsAt(seq);
  const detail = app.detailAt(seq, { inst: 'SXB' });
  assert.equal(table.stateSeq, seq);
  assert.equal(detail.stateSeq, seq);
  // 下钻行与评分表行逐格一致
  for (const row of detail.rows) {
    const inTable = table.rows.find((x) => x.inst === row.inst && x.qid === row.qid);
    assert.deepEqual(
      { s: row.status, v: row.version, t: row.top1 },
      { s: inTable.status, v: inTable.version, t: inTable.top1 }
    );
  }
  // 导出内容与签发快照一致
  const csv = reportToCsv(app.reports.get(report2.reportId));
  assert.ok(csv.includes(`state_seq,${seq}`));
  const csvRow = csv.split('\n').find((l) => l.startsWith('SXB,Q11,'));
  assert.ok(csvRow.startsWith('SXB,Q11,hit,'), `导出应为补交后版本: ${csvRow}`);
});

test('全量回算分别核对补交前后两套结果，原成绩单仍可取回', () => {
  const { app, report1, report2, r1, r2 } = scenario();
  // 两套结果不同（至少一题跨过命中线）
  assert.ok(r2.overall.hit > r1.overall.hit);
  // 分别全量回算核对
  const recon1 = app.reconcileReport(report1.reportId);
  const recon2 = app.reconcileReport(report2.reportId);
  assert.ok(recon1.ok, JSON.stringify(recon1.diffs));
  assert.ok(recon2.ok, JSON.stringify(recon2.diffs));
  assert.equal(recon1.checkedCells, 100);
  assert.equal(recon2.checkedCells, 100);
  // 已签发的原成绩单仍可取回，且内容未被新结果污染
  const fetched = app.reports.get(report1.reportId);
  assert.equal(fetched.summary.overall.hit, r1.overall.hit);
  const cell = fetched.rows.find((x) => x.inst === 'SXB' && x.qid === 'Q11');
  assert.equal(cell.status, 'nomatch');
  assert.equal(cell.version, 1);
  // 新成绩单反映补交后
  const fetched2 = app.reports.get(report2.reportId);
  assert.ok(fetched2.summary.overall.hit > fetched.summary.overall.hit);
});
