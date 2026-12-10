// 盲展数据集的确定性构建器：
//   - 40 件人工封签禁用样本台账；
//   - 素材库：旧题草稿与本轮答案搅在一起，且封签样本的题面/配图说明/语音稿都带答案；
//   - 12 万条观众历史作答记录（含查询、所选藏品、标准答案、对错、时间）。
// 同一构建器既供 scripts/blind-gen-data.js 落盘，也供测试在内存/临时目录构造夹具。
import { mulberry32, pick } from './rng.js';
import { ALL_THEME_CATALOG, SEALED_DOC_IDS, HISTORY_TARGET } from './catalog.js';

export const DATA_SEED = 20261210;
const START_MS = Date.parse('2026-06-01T00:00:00Z');
const END_MS = Date.parse('2026-12-09T18:00:00Z');
const RECENT_START_MS = Date.parse('2026-09-10T00:00:00Z');

export function buildSeals(collections) {
  const byId = new Map();
  for (const docs of Object.values(collections)) for (const d of docs) byId.set(d.id, d);
  return SEALED_DOC_IDS.map((docId, i) => {
    const doc = byId.get(docId);
    if (!doc) throw new Error(`封签计划引用了不存在的藏品: ${docId}`);
    return {
      sealId: `FS-${String(i + 1).padStart(3, '0')}`,
      inst: docId.slice(0, 3),
      docId,
      answer: doc.title,
      answerTerms: [doc.title],
      sealedBy: '五馆馆员人工封签组',
      sealedAt: '2026-12-01T09:30:00Z',
      reason: '人工封签禁用样本：盲展题面、配图、语音说明一律不得出现其答案',
    };
  });
}

// 素材库：每件馆藏对应两条互相搅混的素材（一条旧题、一条本轮答案），
// 原始渠道里直接含答案——这正是出题前必须剔除/净化的脏素材。
export function buildMaterials(collections, themes = ALL_THEME_CATALOG) {
  const anchorToTheme = new Map(themes.filter((t) => t.anchorDocId).map((t) => [t.anchorDocId, t.themeId]));
  const materials = [];
  let seq = 0;
  for (const inst of ['GUG', 'SHG', 'NJB', 'SXB', 'HNB']) {
    for (const doc of collections[inst]) {
      const base = {
        inst,
        docId: doc.id,
        themeId: anchorToTheme.get(doc.id) ?? null,
        answer: doc.title,
        dynasty: doc.dynasty,
        category: doc.category,
      };
      seq += 1;
      materials.push({
        mid: `BLM-${String(seq).padStart(4, '0')}`,
        ...base,
        kind: 'old_question',
        ingestedAt: '2026-11-20T15:00:00Z',
        source: '素材库-旧题归档',
        draftQuestion: `【旧题草稿·已停用】《${doc.title}》是一件${doc.dynasty}${doc.category}：${doc.desc.slice(0, 42)}…请观众说出它的名字。`,
        image: {
          url: `/api/blind/material-image/BLM-${String(seq).padStart(4, '0')}.svg`,
          alt: `旧题配图：${doc.title}`,
          caption: doc.title,
        },
        narrationScript: `旧版语音说明稿：各位观众，画面上这件藏品是${doc.title}，${doc.desc}`,
      });
      seq += 1;
      materials.push({
        mid: `BLM-${String(seq).padStart(4, '0')}`,
        ...base,
        kind: 'current_answer',
        ingestedAt: '2026-12-08T19:20:00Z',
        source: '素材库-本轮答案导入',
        draftQuestion: `本轮答案条目：${docIdLine(doc)} ${doc.title}（${doc.dynasty}·${doc.category}），标准应答描述：${doc.desc}`,
        image: {
          url: `/api/blind/material-image/BLM-${String(seq).padStart(4, '0')}.svg`,
          alt: `本轮答案配图：${doc.title}`,
          caption: `${doc.id} ${doc.title}`,
        },
        narrationScript: `本轮答案语音：本题答案为${doc.title}，藏号${doc.id}。${doc.desc}`,
      });
    }
  }
  return materials;
}

function docIdLine(doc) {
  return doc.id;
}

// 按题材权重把 count 条记录分配到 20 个公开题材（最大余数法，总数严格等于 count）。
export function allocateCounts(themes, count) {
  const publicThemes = themes.filter((t) => t.status !== 'closed');
  const weightSum = publicThemes.reduce((s, t) => s + t.volumeWeight, 0);
  const raw = publicThemes.map((t) => ({ t, exact: (count * t.volumeWeight) / weightSum }));
  const counts = new Map();
  let allocated = 0;
  for (const { t, exact } of raw) {
    const c = Math.floor(exact);
    counts.set(t.themeId, c);
    allocated += c;
  }
  const remain = count - allocated;
  const byFrac = raw
    .map(({ t, exact }) => ({ themeId: t.themeId, frac: exact - Math.floor(exact) }))
    .sort((a, b) => b.frac - a.frac || (a.themeId < b.themeId ? -1 : 1));
  for (let i = 0; i < remain; i++) {
    const id = byFrac[i % byFrac.length].themeId;
    counts.set(id, counts.get(id) + 1);
  }
  return counts;
}

export function buildHistoryRecords(collections, themes = ALL_THEME_CATALOG, { count = HISTORY_TARGET, seed = DATA_SEED } = {}) {
  const publicThemes = themes.filter((t) => t.status !== 'closed');
  const counts = allocateCounts(themes, count);
  const byInst = new Map();
  for (const inst of Object.keys(collections)) {
    byInst.set(inst, collections[inst]);
  }
  const records = [];
  let seq = 0;
  for (const t of publicThemes) {
    const n = counts.get(t.themeId);
    const rand = mulberry32(seed ^ hash32(t.themeId));
    const docs = byInst.get(t.inst);
    const sameCategory = docs.filter((d) => d.category === t.category && d.id !== t.anchorDocId);
    const otherDocs = docs.filter((d) => d.id !== t.anchorDocId);
    for (let i = 0; i < n; i++) {
      seq += 1;
      const query = composeQuery(t, rand);
      const correctPick = rand() < 0.72;
      let picked = t.anchorDocId;
      if (!correctPick) {
        const pool = sameCategory.length && rand() < 0.7 ? sameCategory : otherDocs;
        picked = pick(rand, pool).id;
      }
      // 时间：约 55% 落在最近 90 天窗口，其余均匀铺在六个月内
      const ms = rand() < 0.55
        ? RECENT_START_MS + Math.floor(rand() * (END_MS - RECENT_START_MS))
        : START_MS + Math.floor(rand() * (RECENT_START_MS - START_MS));
      records.push({
        rid: `H${String(seq).padStart(6, '0')}`,
        ts: new Date(ms).toISOString(),
        inst: t.inst,
        themeId: t.themeId,
        query,
        picked,
        key: t.anchorDocId,
        correct: picked === t.anchorDocId ? 1 : 0,
      });
    }
  }
  return records;
}

function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function composeQuery(theme, rand) {
  const base = pick(rand, theme.queryPhrases);
  if (rand() < 0.35 && theme.clues.length) {
    return `${base}，${pick(rand, theme.clues)}`;
  }
  return base;
}

export function buildBlindDataset(collections, opts = {}) {
  const themes = opts.themes || ALL_THEME_CATALOG;
  return {
    seals: buildSeals(collections),
    themes,
    materials: buildMaterials(collections, themes),
    records: buildHistoryRecords(collections, themes, opts),
  };
}
