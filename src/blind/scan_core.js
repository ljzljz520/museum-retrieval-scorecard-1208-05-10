// 盲展模型 v1 的扫描核心：每条作答记录只做确定性累加。
// 串行路径与 4 worker 并行分片路径共用本模块的 accumulate/merge/score，
// 因此两路分数在 round6 下严格一致（远严于 0.0003 容差）。
//
// 打分（题材级，分数域 [0,1]，保留 6 位小数）：
//   score = 0.40 * 作答规模归一   log1p(n)/log1p(maxN)
//         + 0.30 * 历史混淆率     wrong/n（观众越容易把它和相似藏品弄混，越值得出盲题）
//         + 0.20 * 相似密度       0.6*BM25 榜首检索吻合度 + 0.4*混淆对多样性
//         + 0.10 * 近期新鲜度     最近 90 天作答占比
import { infer } from '../model.js';
import { round6 } from './rng.js';
import { BLIND_NOW_MS, RECENCY_WINDOW_MS } from './catalog.js';

export function createAccumulator(indexes = {}, nowMs = BLIND_NOW_MS) {
  const themes = new Map();

  function themeAcc(themeId, inst) {
    let a = themes.get(themeId);
    if (!a) {
      a = { themeId, inst, n: 0, correct: 0, wrong: 0, rankWeightSum: 0, recent: 0, pairCounts: {} };
      themes.set(themeId, a);
    }
    return a;
  }

  return {
    themes,
    add(r) {
      if (!r || !r.themeId) return;
      const a = themeAcc(r.themeId, r.inst);
      a.n += 1;
      const isCorrect = r.correct === true || r.correct === 1;
      if (isCorrect) a.correct += 1;
      else {
        a.wrong += 1;
        if (r.picked && r.key) {
          const pair = `${r.picked}->${r.key}`;
          a.pairCounts[pair] = (a.pairCounts[pair] || 0) + 1;
        }
      }
      if (r.ts) {
        const t = Date.parse(r.ts);
        if (Number.isFinite(t) && t >= nowMs - RECENCY_WINDOW_MS) a.recent += 1;
      }
      // 从观众历史查询里找相似藏品：复用五馆评测看板的确定性 BM25 索引，
      // 以标准答案藏号在 top5 中的名次给出检索吻合权重。
      const idx = indexes[r.inst];
      if (idx && r.query) {
        const top = infer(idx, r.query, 5);
        const rank = top.findIndex((c) => c.docId === r.key);
        if (rank >= 0) a.rankWeightSum += (5 - rank) / 5;
      }
    },
  };
}

// 合并多个分片累加器。加法与对象计数满足交换/结合，分片返回顺序对结果无影响。
export function mergeAccumulators(parts) {
  const merged = new Map();
  for (const part of parts) {
    const entries = part instanceof Map ? part : part.themes instanceof Map ? part.themes : new Map(part.themes || []);
    for (const [themeId, a] of entries) {
      let o = merged.get(themeId);
      if (!o) {
        o = { themeId: a.themeId, inst: a.inst, n: 0, correct: 0, wrong: 0, rankWeightSum: 0, recent: 0, pairCounts: {} };
        merged.set(themeId, o);
      }
      o.n += a.n || 0;
      o.correct += a.correct || 0;
      o.wrong += a.wrong || 0;
      o.rankWeightSum += a.rankWeightSum || 0;
      o.recent += a.recent || 0;
      for (const [pair, c] of Object.entries(a.pairCounts || {})) {
        o.pairCounts[pair] = (o.pairCounts[pair] || 0) + c;
      }
    }
  }
  return merged;
}

export function scoreThemesFromAcc(themeList, accMap) {
  const publicThemes = themeList.filter((t) => t.status !== 'closed');
  let maxN = 0;
  for (const t of publicThemes) maxN = Math.max(maxN, accMap.get(t.themeId)?.n || 0);
  const rows = [];
  for (const t of publicThemes) {
    const a = accMap.get(t.themeId);
    if (!a || a.n === 0) continue; // 没有历史作答支撑的题材不进入存活名单
    const volume = Math.log1p(a.n) / Math.log1p(maxN || 1);
    const confusionRate = a.wrong / a.n;
    const retrievalAgreement = a.rankWeightSum / a.n;
    const pairKinds = Object.keys(a.pairCounts).length;
    const confusionDiversity = Math.min(1, pairKinds / Math.max(1, a.n * 0.02));
    const similarityDensity = 0.6 * retrievalAgreement + 0.4 * confusionDiversity;
    const freshness = a.recent / a.n;
    const raw = 0.4 * volume + 0.3 * confusionRate + 0.2 * similarityDensity + 0.1 * freshness;
    rows.push({
      themeId: t.themeId,
      inst: t.inst,
      name: t.name,
      category: t.category,
      anchorDocId: t.anchorDocId,
      score: round6(raw),
      features: {
        n: a.n,
        volumeNorm: round6(volume),
        confusionRate: round6(confusionRate),
        retrievalAgreement: round6(retrievalAgreement),
        confusionPairKinds: pairKinds,
        similarityDensity: round6(similarityDensity),
        freshness: round6(freshness),
      },
      // 相似藏品证据（馆员审阅用，仅藏号与频次；不含封签答案文案）
      confusionPairs: Object.entries(a.pairCounts)
        .map(([pair, count]) => {
          const [pickedDocId, keyDocId] = pair.split('->');
          return { pickedDocId, keyDocId, count };
        })
        .sort((x, y) => y.count - x.count || (x.pickedDocId < y.pickedDocId ? -1 : 1))
        .slice(0, 8),
    });
  }
  // 总分降序；同分按题材号字典序，保证重排结果唯一可复现。
  rows.sort((a, b) => b.score - a.score || (a.themeId < b.themeId ? -1 : 1));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

// 两路分数比对：按 themeId 对齐的最大绝对误差。
export function compareScoreRows(aRows, bRows) {
  const b = new Map(bRows.map((r) => [r.themeId, r]));
  let maxDiff = 0;
  const diffs = [];
  for (const a of aRows) {
    const other = b.get(a.themeId);
    if (!other) {
      diffs.push({ themeId: a.themeId, missing: 'baseline' });
      continue;
    }
    const d = Math.abs(a.score - other.score);
    if (d > maxDiff) maxDiff = d;
    if (d > 0) diffs.push({ themeId: a.themeId, fast: a.score, baseline: other.score, diff: d });
  }
  return { maxDiff: round6(maxDiff), diffs, aligned: aRows.length === bRows.length };
}

// 用分数把已放行题组原样重排（分数降序 + themeId 兜底），返回重排后的 candidateId 序列。
export function sortGroupsByScore(groups) {
  return groups.slice().sort((a, b) => {
    const sa = Number(a.score ?? 0);
    const sb = Number(b.score ?? 0);
    return sb - sa || (String(a.themeId) < String(b.themeId) ? -1 : 1);
  });
}
