import { infer, inferBatch, SCORE_TOLERANCE } from './model.js';

// 确定性伪随机（可复现的混批打乱）
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled(arr, seed) {
  const rand = mulberry32(seed);
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// 组装混批：同一题号、分属不同馆的查询放进同一批，再整体打乱。
export function buildMixedBatch(exam, institutions, seed = 20261209) {
  const items = [];
  for (const q of exam.questions) {
    for (const inst of institutions) {
      items.push({ inst: inst.code, qid: q.qid, text: q.text });
    }
  }
  return shuffled(items, seed);
}

// 混批一致性：逐问比对混批与独查吐出的候选藏号与得分。
export function consistencyCheck(indexes, exam, institutions, seed) {
  const batch = buildMixedBatch(exam, institutions, seed);
  const batchResults = inferBatch(indexes, batch);
  const perQuestion = [];
  let maxDiff = 0;
  let mismatchedIds = 0;
  for (let i = 0; i < batch.length; i++) {
    const item = batch[i];
    const single = infer(indexes[item.inst], item.text);
    const mixed = batchResults[i].candidates;
    const idsEqual =
      single.length === mixed.length && single.every((c, k) => c.docId === mixed[k].docId);
    if (!idsEqual) mismatchedIds++;
    let qMax = 0;
    for (let k = 0; k < Math.min(single.length, mixed.length); k++) {
      const d = Math.abs(single[k].score - mixed[k].score);
      if (d > qMax) qMax = d;
    }
    if (qMax > maxDiff) maxDiff = qMax;
    perQuestion.push({ inst: item.inst, qid: item.qid, idsEqual, maxDiff: qMax });
  }
  return {
    seed,
    batchSize: batch.length,
    tolerance: SCORE_TOLERANCE,
    maxDiff,
    mismatchedIds,
    pass: mismatchedIds === 0 && maxDiff <= SCORE_TOLERANCE,
    perQuestion,
  };
}
