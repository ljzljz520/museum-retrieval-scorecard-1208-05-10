// 评分与对账。命中线：榜首候选（top-1）落在标准应答表内即答对。
// 缺答（未交或空答）永远占分母。
export const STATUS = { HIT: 'hit', NOMATCH: 'nomatch', MISSING: 'missing' };
export const STATUS_LABEL = { hit: '答对', nomatch: '无匹配', missing: '缺答' };

export function scoreCell(answer, keyDocs) {
  const keySet = new Set(keyDocs || []);
  if (!answer || !answer.candidates || answer.candidates.length === 0) {
    return {
      status: STATUS.MISSING,
      detail: answer ? 'empty' : 'absent', // empty=空答, absent=未交
      version: answer ? answer.version : null,
      top1: null,
      top1Score: null,
      inKey: false,
    };
  }
  const top1 = answer.candidates[0];
  const inKey = keySet.has(top1.docId);
  return {
    status: inKey ? STATUS.HIT : STATUS.NOMATCH,
    detail: null,
    version: answer.version,
    top1: top1.docId,
    top1Score: top1.score,
    inKey,
  };
}

// 全量评分：对每 (馆, 题) 打分。返回行、分馆汇总与总计。
export function scoreState(state, exam, answerKey, institutions) {
  const rows = [];
  const perInst = {};
  for (const inst of institutions) {
    perInst[inst.code] = { inst: inst.code, name: inst.name, total: 0, hit: 0, nomatch: 0, missing: 0 };
  }
  for (const q of exam.questions) {
    for (const inst of institutions) {
      const keyDocs = (answerKey[q.qid] && answerKey[q.qid][inst.code]) || [];
      const answer = state.get(`${inst.code}|${q.qid}`) || null;
      const cell = scoreCell(answer, keyDocs);
      const bucket = perInst[inst.code];
      bucket.total += 1; // 分母 = 试卷题数，空答/未交照样计入
      bucket[cell.status] += 1;
      rows.push({
        inst: inst.code,
        qid: q.qid,
        question: q.text,
        keyDocs,
        candidates: answer ? answer.candidates : null,
        batchId: answer ? answer.batchId : null,
        ...cell,
      });
    }
  }
  const overall = { total: 0, hit: 0, nomatch: 0, missing: 0 };
  for (const inst of institutions) {
    const b = perInst[inst.code];
    overall.total += b.total;
    overall.hit += b.hit;
    overall.nomatch += b.nomatch;
    overall.missing += b.missing;
  }
  for (const b of Object.values(perInst)) b.hitRate = b.total ? b.hit / b.total : 0;
  overall.hitRate = overall.total ? overall.hit / overall.total : 0;
  return { rows, perInst, overall };
}

// 对账：独立重数一遍原始答题 × 应答表，必须与汇总表完全吻合。
export function reconcileSummary(result) {
  const diffs = [];
  const recount = {};
  for (const row of result.rows) {
    recount[row.inst] = recount[row.inst] || { total: 0, hit: 0, nomatch: 0, missing: 0 };
    recount[row.inst].total += 1;
    recount[row.inst][row.status] += 1;
    // 独立复核判定本身
    const expect = row.status === 'hit' ? row.inKey && row.top1 && row.keyDocs.includes(row.top1) : true;
    if (!expect) diffs.push({ qid: row.qid, inst: row.inst, why: 'hit-but-not-in-key' });
  }
  for (const [inst, b] of Object.entries(result.perInst)) {
    const r = recount[inst];
    for (const f of ['total', 'hit', 'nomatch', 'missing']) {
      if (r[f] !== b[f]) diffs.push({ inst, field: f, summary: b[f], recount: r[f] });
    }
    if (b.hit + b.nomatch + b.missing !== b.total) diffs.push({ inst, why: 'partition-broken' });
  }
  const sumHit = Object.values(result.perInst).reduce((a, b) => a + b.hit, 0);
  if (sumHit !== result.overall.hit) diffs.push({ field: 'overall.hit', summary: result.overall.hit, recount: sumHit });
  return { ok: diffs.length === 0, diffs };
}

// 分层图数据：总卷 -> 馆 -> 每题（含状态），完整不截断。
export function buildHierarchy(result, examTitle) {
  const byInst = new Map();
  for (const row of result.rows) {
    if (!byInst.has(row.inst)) byInst.set(row.inst, []);
    byInst.get(row.inst).push({
      qid: row.qid,
      status: row.status,
      version: row.version,
      top1: row.top1,
      top1Score: row.top1Score,
    });
  }
  return {
    name: examTitle,
    total: result.overall.total,
    hit: result.overall.hit,
    children: Object.values(result.perInst).map((b) => ({
      name: b.inst,
      label: b.name,
      total: b.total,
      hit: b.hit,
      nomatch: b.nomatch,
      missing: b.missing,
      children: (byInst.get(b.inst) || []).sort((a, b2) => (a.qid < b2.qid ? -1 : 1)),
    })),
  };
}
