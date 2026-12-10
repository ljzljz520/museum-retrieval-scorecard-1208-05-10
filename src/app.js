import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { buildIndex, infer, inferBatch } from './model.js';
import { AnswerStore } from './store.js';
import { scoreState, reconcileSummary, buildHierarchy } from './score.js';
import { ReportBook } from './reports.js';
import { buildMixedBatch, shuffled } from './consistency.js';
import { BlindAssistant } from './blind/assistant.js';

// 内置场景脚本：模拟各馆服务的提交编排（缺答/空答/暂扣/补交），
// 候选内容永远来自当次实跑推断，脚本只决定"哪题交、哪题不交"。
export const SCENARIO = {
  initial: {
    skip: ['NJB|Q09'], // 南京馆该题未提交 -> 缺答
    empty: ['HNB|Q18'], // 湖南馆该题提交空候选 -> 空答(仍占分母)
    withhold: ['HNB|Q20'], // 湖南馆该题首批发送时被暂扣，随后才随乱序回传补到
  },
  resubmit: {
    withdraw: [{ inst: 'SXB', docId: 'SXB-0010' }], // 陕西馆注销现代仿品
    reInfer: ['SXB|Q11'], // 撤藏后对该题重新推断并补交
    retransmitSeed: 990731, // 早一批答案按此种子乱序回传
  },
};

export class App {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.blind = new BlindAssistant(join(dataDir, 'blind'));
    this.reset();
  }

  reset() {
    const d = this.dataDir;
    this.blind?.reset(); // 盲展审核台（派单/批准/撤回墓碑/签发）随看板重置
    this.institutions = JSON.parse(readFileSync(`${d}/institutions.json`, 'utf8')).institutions;
    this.exam = JSON.parse(readFileSync(`${d}/questions.json`, 'utf8'));
    this.answerKey = JSON.parse(readFileSync(`${d}/answer_key.json`, 'utf8')).key;
    this.collections = {};
    for (const inst of this.institutions) {
      this.collections[inst.code] = {
        version: 1,
        docs: JSON.parse(readFileSync(`${d}/collections/${inst.code}.json`, 'utf8')),
      };
    }
    this.rebuildIndexes();
    this.store = new AnswerStore();
    this.reports = new ReportBook();
    this.examHash = createHash('sha256')
      .update(JSON.stringify({ questions: this.exam.questions, key: this.answerKey }))
      .digest('hex')
      .slice(0, 16);
    this.lastBatch = null; // 最近一批原始提交（用于乱序回传场景）
    this.evalCount = 0;
  }

  rebuildIndexes() {
    this.indexes = {};
    for (const inst of this.institutions) {
      const c = this.collections[inst.code];
      this.indexes[inst.code] = buildIndex(c.docs, c.version);
    }
  }

  questionText(qid) {
    const q = this.exam.questions.find((x) => x.qid === qid);
    if (!q) throw new Error(`unknown qid: ${qid}`);
    return q.text;
  }

  // 逐条独查：当次实跑推断，不走缓存。
  querySingle(inst, text) {
    if (!this.indexes[inst]) throw new Error(`unknown institution: ${inst}`);
    return { inst, text, candidates: infer(this.indexes[inst], text), computedAt: new Date().toISOString() };
  }

  // 混批推断：当次实跑。
  queryBatch(items) {
    const withText = items.map((it) => ({ ...it, text: it.text || this.questionText(it.qid) }));
    return { results: inferBatch(this.indexes, withText), computedAt: new Date().toISOString() };
  }

  nextVersion(inst, qid) {
    const cur = this.store.current.get(AnswerStore.keyOf(inst, qid));
    return (cur ? cur.version : 0) + 1;
  }

  sameCandidates(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    return a.every((c, i) => c.docId === b[i].docId && c.score === b[i].score);
  }

  // 运行整卷评测：混批实跑推断 -> 按场景脚本提交 -> 版本化落库。
  evaluate({ seed = 20261209, scenario = SCENARIO.initial } = {}) {
    this.evalCount += 1;
    const batchId = `B-${String(this.evalCount).padStart(3, '0')}`;
    const mixed = buildMixedBatch(this.exam, this.institutions, seed);
    const inferred = inferBatch(this.indexes, mixed);
    const submitted = [];
    const withheld = [];
    for (let i = 0; i < mixed.length; i++) {
      const { inst, qid } = mixed[i];
      const tag = `${inst}|${qid}`;
      if (scenario.skip?.includes(tag)) continue; // 未交：不在发送批次里
      if (scenario.withhold?.includes(tag)) {
        withheld.push({ inst, qid, candidates: inferred[i].candidates }); // 暂扣：随后才回传
        continue;
      }
      const candidates = scenario.empty?.includes(tag) ? [] : inferred[i].candidates;
      const cur = this.store.current.get(AnswerStore.keyOf(inst, qid));
      if (cur && this.sameCandidates(cur.candidates, candidates)) continue; // 内容未变不重复占版本
      submitted.push({ inst, qid, version: this.nextVersion(inst, qid), candidates, batchId, source: 'evaluate' });
    }
    const verdicts = this.store.submitBatch(submitted);
    if (!this.lastBatch) {
      // 记录首批发送内容（含被暂扣项），供乱序回传场景使用
      this.lastBatch = [
        ...submitted,
        ...withheld.map((w) => ({ ...w, version: 1, batchId, source: 'evaluate' })),
      ];
    }
    return { batchId, stateSeq: this.store.seq, verdicts, submitted: submitted.length, withheld: withheld.map((w) => `${w.inst}|${w.qid}`) };
  }

  // 补交场景：注销仿品 -> 重新推断补交 -> 早一批答案乱序回传。
  runResubmitScenario(scenario = SCENARIO.resubmit) {
    const out = { withdrawn: [], resubmitted: [], retransmit: null };
    for (const w of scenario.withdraw) {
      const col = this.collections[w.inst];
      const before = col.docs.length;
      col.docs = col.docs.filter((d) => d.id !== w.docId);
      if (col.docs.length === before) throw new Error(`doc not found: ${w.docId}`);
      col.version += 1;
      out.withdrawn.push({ ...w, collectionVersion: col.version });
    }
    this.rebuildIndexes();
    for (const tag of scenario.reInfer) {
      const [inst, qid] = tag.split('|');
      const candidates = infer(this.indexes[inst], this.questionText(qid));
      const version = this.nextVersion(inst, qid);
      const r = this.store.submit({ inst, qid, version, candidates, batchId: `B-RS-${version}`, source: 'resubmit' });
      out.resubmitted.push({ inst, qid, version, verdict: r.verdict, top1: candidates[0] });
    }
    if (this.lastBatch) {
      // 早一批答案乱序回传：重复与过期版本必须被拒，暂扣件补位必须被接受
      const replayed = shuffled(this.lastBatch, scenario.retransmitSeed);
      out.retransmit = this.store.submitBatch(replayed.map((a) => ({ ...a, source: 'retransmit' })));
    }
    out.stateSeq = this.store.seq;
    return out;
  }

  // 每次调用都从事件日志全量回算，绝不走缓存。
  resultsAt(seq = this.store.seq) {
    const state = this.store.stateAt(seq);
    const result = scoreState(state, this.exam, this.answerKey, this.institutions);
    const recon = reconcileSummary(result);
    return {
      stateSeq: seq,
      computedAt: new Date().toISOString(),
      examHash: this.examHash,
      ...result,
      reconcile: recon,
    };
  }

  detailAt(seq = this.store.seq, { inst, qid, status } = {}) {
    const { rows, stateSeq, computedAt } = this.resultsAt(seq);
    let out = rows;
    if (inst) out = out.filter((r) => r.inst === inst); // 分馆筛选关严：只放行所选馆
    if (qid) out = out.filter((r) => r.qid === qid);
    if (status) out = out.filter((r) => r.status === status);
    return { stateSeq, computedAt, rows: out };
  }

  hierarchyAt(seq = this.store.seq) {
    const r = this.resultsAt(seq);
    return { stateSeq: r.stateSeq, computedAt: r.computedAt, tree: buildHierarchy(r, this.exam.title) };
  }

  issueReport(seq = this.store.seq) {
    const result = this.resultsAt(seq);
    return this.reports.issue({ stateSeq: seq, examHash: this.examHash, result });
  }

  // 全量回算核对：按成绩单钉住的 stateSeq 重放事件流，逐格比对。
  reconcileReport(reportId) {
    const report = this.reports.get(reportId);
    if (!report) throw new Error(`unknown report: ${reportId}`);
    const result = this.resultsAt(report.stateSeq);
    const diffs = [];
    const byCell = new Map(result.rows.map((r) => [`${r.inst}|${r.qid}`, r]));
    for (const row of report.rows) {
      const cur = byCell.get(`${row.inst}|${row.qid}`);
      if (!cur) {
        diffs.push({ inst: row.inst, qid: row.qid, why: 'cell-missing-in-recompute' });
        continue;
      }
      for (const f of ['status', 'version', 'top1', 'top1Score']) {
        const a = row[f] ?? null;
        const b = cur[f] ?? null;
        if (a !== b) diffs.push({ inst: row.inst, qid: row.qid, field: f, report: a, recomputed: b });
      }
    }
    for (const [inst, b] of Object.entries(report.summary.perInst)) {
      const cur = result.perInst[inst];
      for (const f of ['total', 'hit', 'nomatch', 'missing']) {
        if (b[f] !== cur[f]) diffs.push({ inst, field: f, report: b[f], recomputed: cur[f] });
      }
    }
    if (report.summary.overall.hit !== result.overall.hit) {
      diffs.push({ field: 'overall.hit', report: report.summary.overall.hit, recomputed: result.overall.hit });
    }
    return { reportId, stateSeq: report.stateSeq, checkedCells: report.rows.length, ok: diffs.length === 0, diffs };
  }
}
