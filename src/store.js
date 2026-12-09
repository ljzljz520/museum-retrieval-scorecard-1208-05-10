// 版本化答题存储：按 (馆, 题) 保存最高版本号的答项。
// 乱序/重复回传安全：只接受更高版本，其余记入日志并给出判定。
export class AnswerStore {
  constructor() {
    this.current = new Map(); // key -> {inst,qid,version,candidates,batchId,source,seq}
    this.log = []; // 每一次到达（含被拒）都有审计记录
    this.seq = 0;
  }

  static keyOf(inst, qid) {
    return `${inst}|${qid}`;
  }

  // 返回 {verdict: 'applied'|'duplicate'|'stale', seq}
  submit({ inst, qid, version, candidates, batchId = null, source = 'eval' }) {
    this.seq += 1;
    const key = AnswerStore.keyOf(inst, qid);
    const cur = this.current.get(key);
    let verdict;
    if (!cur || version > cur.version) {
      const entry = { inst, qid, version, candidates, batchId, source, seq: this.seq };
      this.current.set(key, entry);
      verdict = 'applied';
    } else if (version === cur.version) {
      verdict = 'duplicate';
    } else {
      verdict = 'stale';
    }
    this.log.push({ seq: this.seq, inst, qid, version, verdict, batchId, source, candidates });
    return { verdict, seq: this.seq };
  }

  submitBatch(answers, opts = {}) {
    const verdicts = { applied: 0, duplicate: 0, stale: 0 };
    for (const a of answers) verdicts[this.submit({ ...a, ...opts }).verdict]++;
    return verdicts;
  }

  // 重放到指定序号，得到该时刻的答题版本快照（全量回算的基础）。
  stateAt(upToSeq = this.seq) {
    const state = new Map();
    for (const e of this.log) {
      if (e.seq > upToSeq) break;
      if (e.verdict !== 'applied') continue;
      // 重放时按日志顺序应用；version 单调性在写入时已保证，
      // 但这里仍按版本号取最大，保证任何重放路径都收敛到同一状态。
      const key = AnswerStore.keyOf(e.inst, e.qid);
      const cur = state.get(key);
      if (!cur || e.version > cur.version) {
        state.set(key, { inst: e.inst, qid: e.qid, version: e.version, candidates: e.candidates, batchId: e.batchId, source: e.source, seq: e.seq });
      }
    }
    return state;
  }
}

// 供基准测试与恢复使用：把事件流重放进一个新存储。
export function replay(events) {
  const store = new AnswerStore();
  for (const e of events) store.submit(e);
  return store;
}
