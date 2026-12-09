import { tokenize } from './tokenize.js';

// 确定性 BM25：每个 (查询, 馆藏) 独立打分，与批次组成、批次内顺序无关，
// 因此混批与独查结果一致（容差 0.0003 远大于 1e-6 的舍入误差）。
export const K1 = 1.2;
export const B = 0.75;
export const SCORE_TOLERANCE = 0.0003;
export const TOP_K = 5;

export function buildIndex(docs, version = 1) {
  const N = docs.length;
  const df = new Map();
  const docTokens = new Map();
  for (const d of docs) {
    const text = `${d.title} ${d.dynasty} ${d.category} ${d.material} ${d.desc}`;
    const toks = tokenize(text);
    const tf = new Map();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    docTokens.set(d.id, { tf, len: toks.length });
    for (const t of tf.keys()) df.set(t, (df.get(t) || 0) + 1);
  }
  let total = 0;
  for (const v of docTokens.values()) total += v.len;
  const avgdl = total / Math.max(1, N);
  const idf = new Map();
  for (const [t, n] of df) idf.set(t, Math.log(1 + (N - n + 0.5) / (n + 0.5)));
  return { version, N, docs, docTokens, idf, avgdl };
}

export function round6(x) {
  return Math.round(x * 1e6) / 1e6;
}

export function infer(index, queryText, k = TOP_K) {
  const q = tokenize(queryText);
  const scored = [];
  for (const [docId, { tf, len }] of index.docTokens) {
    let s = 0;
    for (const t of q) {
      const f = tf.get(t);
      if (!f) continue;
      const idf = index.idf.get(t) || 0;
      s += idf * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * len) / index.avgdl)));
    }
    scored.push([docId, s]);
  }
  // 分数降序，同分按藏号字典序，保证结果完全确定。
  scored.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return scored.slice(0, k).map(([docId, score]) => ({ docId, score: round6(score) }));
}

// 混批推断：逐项独立调用 infer，批次内顺序不影响任何一项的输出。
export function inferBatch(indexes, items, k = TOP_K) {
  return items.map((it) => ({
    inst: it.inst,
    qid: it.qid,
    candidates: infer(indexes[it.inst], it.text, k),
  }));
}
