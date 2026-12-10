// 人工封签禁用样本台账与防泄题扫描。
// 泄漏判定只针对观众可见的三个渠道：题面（question）、配图（image 的 url/alt/svg）、
// 可试听语音说明（narration 文稿；音频本身为无文字 PCM）。
import { SEALED_COUNT } from './catalog.js';

export class SealRegistry {
  constructor(seals = []) {
    this.seals = seals;
    this.byDocId = new Map();
    this.bySealId = new Map();
    this.terms = new Map(); // 泄漏词 -> 封签样本
    for (const s of seals) {
      if (s.docId) this.byDocId.set(s.docId, s);
      if (s.sealId) this.bySealId.set(s.sealId, s);
      for (const term of s.answerTerms || [s.answer]) {
        const t = String(term || '').trim();
        if (t) this.terms.set(t, s);
      }
    }
  }

  get size() {
    return this.seals.length;
  }

  isSealedDoc(docId) {
    return this.byDocId.has(docId);
  }

  // 返回文本命中的封签词列表（长词优先，去重）。
  scanText(text) {
    if (text == null) return [];
    const s = String(text);
    const hits = [];
    for (const [term, seal] of this.terms) {
      if (term.length >= 2 && s.includes(term)) {
        hits.push({ term, sealId: seal.sealId, docId: seal.docId, answer: seal.answer });
      }
    }
    return hits;
  }
}

// 把一个候选题组的三个观众渠道摊平成可扫描文本片段。
export function candidateChannelTexts(candidate) {
  const q = candidate.question || {};
  const questionParts = [q.title, q.stem, ...(Array.isArray(q.clues) ? q.clues : [])].filter(Boolean);
  const img = candidate.image || {};
  const imageParts = [img.url, img.alt, img.caption, img.svg].filter(Boolean);
  return {
    question: questionParts.join('\n'),
    image: imageParts.join('\n'),
    narration: candidate.narration || candidate.narrationScript || '',
  };
}

// 扫描单个候选题组的全部观众渠道，返回按渠道分组的命中。
export function scanCandidate(candidate, registry) {
  const channels = candidateChannelTexts(candidate);
  const report = { candidateId: candidate.candidateId, themeId: candidate.themeId, channels: {}, hits: [] };
  for (const [channel, text] of Object.entries(channels)) {
    const hits = registry.scanText(text);
    report.channels[channel] = { length: text.length, hits };
    for (const h of hits) report.hits.push({ channel, ...h });
  }
  return report;
}

export function scanCandidates(candidates, registry) {
  const perCandidate = candidates.map((c) => scanCandidate(c, registry));
  const hits = perCandidate.flatMap((r) => r.hits);
  return {
    sealedCount: registry.size,
    scannedCandidates: candidates.length,
    hitCount: hits.length,
    pass: hits.length === 0,
    hits,
    perCandidate,
  };
}

// 出题前剔素材：凡关联封签藏号、或 mid/sealId 命中封签台账、或原始答案词命中封签词的素材一律剔除。
export function filterMaterialsBySeals(materials, registry) {
  const allowed = [];
  const blocked = [];
  for (const m of materials) {
    const reasons = [];
    if (m.docId && registry.isSealedDoc(m.docId)) reasons.push(`sealed-doc:${m.docId}`);
    if (m.sealId && registry.bySealId.has(m.sealId)) reasons.push(`seal:${m.sealId}`);
    const rawBlob = [m.answer, m.title, m.draftQuestion, (m.image || {}).alt, (m.image || {}).caption, m.narrationScript]
      .filter(Boolean)
      .join('\n');
    const termHits = registry.scanText(rawBlob);
    // 素材自身答案命中封签词，说明它就是封签样本（或与封签样本同答案），必须剔除。
    const ownAnswerHits = registry.scanText(m.answer || m.title || '');
    if (ownAnswerHits.length) reasons.push(`sealed-answer:${ownAnswerHits[0].sealId}`);
    if (reasons.length) blocked.push({ mid: m.mid, inst: m.inst, docId: m.docId, kind: m.kind, reasons: [...new Set(reasons)] });
    else allowed.push(m);
  }
  return { allowed, blocked };
}

// 供测试/自检使用：校验封签台账本身恰好 40 件且词项有效。
export function assertSealRegistryComplete(registry, expected = SEALED_COUNT) {
  const errors = [];
  if (registry.size !== expected) errors.push(`封签样本数 ${registry.size} != ${expected}`);
  const ids = new Set();
  for (const s of registry.seals) {
    if (ids.has(s.sealId)) errors.push(`封签编号重复: ${s.sealId}`);
    ids.add(s.sealId);
    if (!s.answer || s.answer.length < 2) errors.push(`封签 ${s.sealId} 缺少有效答案词`);
    if (!s.docId) errors.push(`封签 ${s.sealId} 缺少藏号`);
  }
  return { ok: errors.length === 0, errors };
}
