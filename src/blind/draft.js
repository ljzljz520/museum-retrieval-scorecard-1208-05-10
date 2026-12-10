// 候选题组拟稿：把存活题材的模型排名落成馆员可审的候选题。
// 观众渠道（question / image / narration）只使用目录中人工编撰的安全线索与
// 藏品的朝代/品类等结构化字段，绝不复制素材库原始草稿（那里旧题与本轮答案混杂、
// 封签样本的答案直接可见）。拟稿后立即过封签泄漏闸门，命中即拦截、不进名单。
import { scanCandidates } from './seals.js';
import { INST_NAMES } from './catalog.js';

export function composeQuestion(theme) {
  return {
    title: theme.questionTitle || theme.name,
    stem: `盲展题组 · ${INST_NAMES[theme.inst] || theme.inst}：请根据线索、配图与语音说明，判断这是哪一件馆藏，并选出对应藏号。`,
    clues: [...(theme.clues || [])],
  };
}

export function composeNarration(theme, groupNo) {
  const clues = (theme.clues || []).join('；');
  return [
    `欢迎来到五馆联合盲展第 ${groupNo} 组。`,
    `我是语音导览，请听线索：${clues}。`,
    '配图是依据器形与纹饰绘制的抽象线描，没有标注名称。',
    '请你在观众席选出这件藏品；标准答案已由馆员审核签发，暂不公开。',
  ].join('');
}

function docById(collections, inst, docId) {
  const docs = collections?.[inst] || [];
  return docs.find((d) => d.id === docId) || null;
}

// 在“已剔除封签样本”的素材池里，为题材锚点藏品选择支撑素材（确定性：mid 最小者）。
export function selectBackingMaterials(theme, allowedMaterials) {
  return allowedMaterials
    .filter((m) => m.docId === theme.anchorDocId)
    .sort((a, b) => (a.mid < b.mid ? -1 : a.mid > b.mid ? 1 : 0))
    .slice(0, 2)
    .map((m) => ({ mid: m.mid, kind: m.kind, source: m.source }));
}

// rankedRows: scoreThemesFromAcc 的排序结果（含 score/rank/features/confusionPairs）
// tombstoneIds: 审核中手动撤回的稳定 candidateId（= BC-<themeId>），重跑也不得复活。
export function draftCandidates({
  rankedRows,
  themesById,
  collections,
  allowedMaterials,
  registry,
  tombstoneIds = new Set(),
  limit = 10,
}) {
  const blockedByLeak = [];
  const candidates = [];
  for (const row of rankedRows) {
    const candidateId = `BC-${row.themeId}`;
    if (tombstoneIds.has(candidateId)) continue; // 撤回记忆：硬过滤
    const theme = themesById.get(row.themeId);
    if (!theme) continue;
    const doc = docById(collections, row.inst, row.anchorDocId);
    const provisional = {
      candidateId,
      themeId: row.themeId,
      inst: row.inst,
      museumName: INST_NAMES[row.inst] || row.inst,
      themeName: row.name,
      score: row.score,
      modelFeatures: row.features,
      question: composeQuestion(theme),
      image: {
        url: `/api/blind/image/${row.themeId}.svg`,
        alt: `盲展配图·${row.name}（抽象线描，不含藏品名称）`,
        motif: theme.motif || 'default',
      },
      narration: '', // groupNo 确定后再填
      audioUrl: `/api/blind/audio/${candidateId}.wav`,
      backingMaterials: selectBackingMaterials(theme, allowedMaterials),
      review: {
        answerDocId: row.anchorDocId,
        answerTitle: doc?.title || row.anchorDocId,
        dynasty: doc?.dynasty || theme.dynasty || '',
        category: doc?.category || row.category || '',
        similarCollections: (row.confusionPairs || [])
          .map((p) => ({ docId: p.pickedDocId, confusedCount: p.count }))
          .filter((x, i, arr) => arr.findIndex((y) => y.docId === x.docId) === i)
          .slice(0, 5),
      },
    };
    // 泄漏闸门：观众三渠道命中任一封签答案 -> 该候选拦截，绝不派出。
    const report = scanCandidates([provisional], registry);
    if (!report.pass) {
      blockedByLeak.push({ candidateId, hits: report.hits });
      continue;
    }
    candidates.push(provisional);
    if (candidates.length >= limit) break;
  }
  candidates.forEach((c, i) => {
    c.groupNo = i + 1;
    c.narration = composeNarration(themesById.get(c.themeId), c.groupNo);
  });
  // 文案在 groupNo 落定后变化，再扫一次终稿。
  const finalReport = scanCandidates(candidates, registry);
  return { candidates, leakReport: finalReport, blockedByLeak };
}

// 签发前对已批准题组做同样的三渠道终检。
export function assertReleaseClean(groups, registry) {
  const report = scanCandidates(groups, registry);
  if (!report.pass) {
    const err = new Error(`签发被防泄题闸门拦截：${report.hits.length} 处封签答案泄漏`);
    err.leakReport = report;
    throw err;
  }
  return report;
}

// 观众席视图：剥除馆员审阅用答案与相似藏品证据，只留三个安全渠道。
export function toAudienceGroup(group) {
  return {
    groupNo: group.groupNo,
    candidateId: group.candidateId,
    themeId: group.themeId,
    inst: group.inst,
    museumName: group.museumName,
    themeName: group.themeName,
    question: group.question,
    image: group.image,
    narration: group.narration,
    audioUrl: group.audioUrl,
  };
}
