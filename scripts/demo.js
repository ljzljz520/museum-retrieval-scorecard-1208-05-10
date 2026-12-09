// 端到端演示：导入试卷 -> 混批评测 -> 一致性校验 -> 补交撤藏 -> 乱序回传 -> 双报告回算核对。
import { App } from '../src/app.js';
import { consistencyCheck } from '../src/consistency.js';
import { reportToCsv } from '../src/reports.js';

const app = new App(new URL('../data', import.meta.url).pathname);
const line = (s) => console.log(`\n=== ${s} ===`);
const table = (r) => {
  for (const b of Object.values(r.perInst)) {
    console.log(`  ${b.inst} ${b.name}: 答对 ${b.hit}/${b.total}（无匹配 ${b.nomatch}，缺答 ${b.missing}）`);
  }
  console.log(`  整卷总命中: ${r.overall.hit}/${r.overall.total}`);
};

line('1. 导入固定试卷');
console.log(`  ${app.exam.examId}《${app.exam.title}》 ${app.exam.questions.length} 题 × 5 馆，hash=${app.examHash}`);

line('2. 混批评测（同题号不同馆打乱同批，当次实跑推断）');
const ev = app.evaluate();
console.log(`  批次 ${ev.batchId}，提交 ${ev.submitted} 条，暂扣 ${ev.withheld.join(', ') || '无'}，stateSeq=${ev.stateSeq}`);
const r1 = app.resultsAt();
table(r1);
console.log(`  对账: ${r1.reconcile.ok ? '✓ 各馆命中与应答表吻合' : JSON.stringify(r1.reconcile.diffs)}`);

line('3. 混批 vs 独查一致性（容差 0.0003）');
const c = consistencyCheck(app.indexes, app.exam, app.institutions, 20261209);
console.log(`  ${c.batchSize} 条比对：藏号不一致 ${c.mismatchedIds} 条，最大分差 ${c.maxDiff} -> ${c.pass ? '✓ 通过' : '✗ 失败'}`);

line('4. 签发成绩单 R1（补交前）');
const rep1 = app.issueReport();
console.log(`  ${rep1.reportId} @ stateSeq=${rep1.stateSeq}，总命中 ${rep1.summary.overall.hit}`);
const sxBefore = r1.rows.find((x) => x.inst === 'SXB' && x.qid === 'Q11');
console.log(`  陕西馆 Q11：${sxBefore.status}（top1=${sxBefore.top1}@${sxBefore.top1Score}，正确藏号 SXB-0011 得分更低——低分版本）`);

line('5. 补交场景：注销仿品 -> 重新推断 -> 早一批乱序回传');
const rs = app.runResubmitScenario();
console.log(`  撤藏: ${rs.withdrawn.map((w) => `${w.docId}(馆藏v${w.collectionVersion})`).join(', ')}`);
console.log(`  补交: ${rs.resubmitted.map((x) => `${x.inst}|${x.qid} v${x.version} top1=${x.top1.docId}@${x.top1.score}`).join(', ')}`);
console.log(`  乱序回传判定: applied=${rs.retransmit.applied} duplicate=${rs.retransmit.duplicate} stale=${rs.retransmit.stale}`);

line('6. 补交后看板（当次实算）');
const r2 = app.resultsAt();
table(r2);
const sxAfter = r2.rows.find((x) => x.inst === 'SXB' && x.qid === 'Q11');
console.log(`  陕西馆 Q11：${sxBefore.status} -> ${sxAfter.status}（撤回一件候选，跨过命中线）`);

line('7. 签发成绩单 R2，并分别全量回算核对两套结果');
const rep2 = app.issueReport();
const recon1 = app.reconcileReport(rep1.reportId);
const recon2 = app.reconcileReport(rep2.reportId);
console.log(`  ${rep1.reportId}: 回算 ${recon1.checkedCells} 格 -> ${recon1.ok ? '✓ 一致' : JSON.stringify(recon1.diffs)}`);
console.log(`  ${rep2.reportId}: 回算 ${recon2.checkedCells} 格 -> ${recon2.ok ? '✓ 一致' : JSON.stringify(recon2.diffs)}`);

line('8. 已签发的原成绩单仍可取回');
const fetched = app.reports.get(rep1.reportId);
console.log(`  取回 ${fetched.reportId}：总命中 ${fetched.summary.overall.hit}（签发时原值，未被补交污染）`);
console.log(`  CSV 节选:\n${reportToCsv(fetched).split('\n').slice(6, 9).map((s) => '    ' + s).join('\n')}`);
