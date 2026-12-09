// 成绩单：签发即冻结，永久可取回；内容来自指定 stateSeq 的全量实算。
export class ReportBook {
  constructor() {
    this.reports = new Map();
    this.counter = 0;
  }

  issue({ stateSeq, examHash, result }) {
    this.counter += 1;
    const reportId = `R-${String(this.counter).padStart(4, '0')}`;
    const report = {
      reportId,
      issuedAt: new Date().toISOString(),
      stateSeq,
      examHash,
      summary: { perInst: result.perInst, overall: result.overall },
      rows: result.rows.map((r) => ({
        inst: r.inst,
        qid: r.qid,
        status: r.status,
        detail: r.detail,
        version: r.version,
        top1: r.top1,
        top1Score: r.top1Score,
        keyDocs: r.keyDocs,
      })),
    };
    this.reports.set(reportId, Object.freeze(report));
    return report;
  }

  get(reportId) {
    return this.reports.get(reportId) || null;
  }

  list() {
    return [...this.reports.values()].map((r) => ({
      reportId: r.reportId,
      issuedAt: r.issuedAt,
      stateSeq: r.stateSeq,
      overall: r.summary.overall,
    }));
  }
}

export function reportToCsv(report) {
  const lines = [];
  lines.push(`report_id,${report.reportId}`);
  lines.push(`issued_at,${report.issuedAt}`);
  lines.push(`state_seq,${report.stateSeq}`);
  lines.push(`exam_hash,${report.examHash}`);
  lines.push('');
  lines.push('inst,total,hit,nomatch,missing,hit_rate');
  for (const b of Object.values(report.summary.perInst)) {
    lines.push(`${b.inst},${b.total},${b.hit},${b.nomatch},${b.missing},${b.hitRate.toFixed(4)}`);
  }
  const o = report.summary.overall;
  lines.push(`TOTAL,${o.total},${o.hit},${o.nomatch},${o.missing},${o.hitRate.toFixed(4)}`);
  lines.push('');
  lines.push('inst,qid,status,detail,version,top1_doc,top1_score,key_docs');
  for (const r of report.rows) {
    lines.push(`${r.inst},${r.qid},${r.status},${r.detail || ''},${r.version ?? ''},${r.top1 || ''},${r.top1Score ?? ''},"${(r.keyDocs || []).join('|')}"`);
  }
  return lines.join('\n');
}
