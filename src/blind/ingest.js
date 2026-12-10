// 观众历史作答队列摄取。
// 防串批第一道关：每条记录按 inst 严格分桶；空查询、显式撤回条目在入队前丢弃并计数；
// 外部注入的“另一家馆队列”同样过这道归一化，任何馆的脏队列都不可能渗进别的馆。

export const QUEUE_DROP_REASONS = ['emptyQuery', 'withdrawnEntry', 'missingInst', 'foreignInst'];

function isWithdrawnItem(r, withdrawnEntryIds) {
  if (r && (r.withdrawn === true || r.status === 'withdrawn' || r.state === 'withdrawn')) return true;
  const id = r?.rid ?? r?.id ?? r?.entryId;
  if (id != null && withdrawnEntryIds.has(String(id))) return true;
  return false;
}

function queryTextOf(r) {
  return String(r.query ?? r.text ?? r.q ?? '').trim();
}

// records: 历史作答记录数组；injectedQueues: [{inst, items:[...]}] 外部队列（污染演练用）。
// 返回 { queues: Map<inst, QueueItem[]>, stats, quarantine }。
export function ingestQueues(records, options = {}) {
  const withdrawnEntryIds = new Set((options.withdrawnEntryIds || []).map(String));
  const strictInst = options.strictInst || null; // 若指定，只保留该馆（单馆流水线用）
  const queues = new Map();
  const stats = {
    total: 0,
    kept: 0,
    emptyQuery: 0,
    withdrawnEntry: 0,
    missingInst: 0,
    foreignInst: 0,
    injectedItems: 0,
  };
  const quarantine = [];

  const push = (r, source) => {
    stats.total += 1;
    if (source === 'injected') stats.injectedItems += 1;
    if (isWithdrawnItem(r, withdrawnEntryIds)) {
      stats.withdrawnEntry += 1;
      return;
    }
    const query = queryTextOf(r);
    if (!query) {
      stats.emptyQuery += 1;
      return;
    }
    const inst = r.inst ?? r.institution ?? r.museum;
    if (!inst) {
      stats.missingInst += 1;
      quarantine.push({ reason: 'missingInst', rid: r.rid ?? r.id ?? null });
      return;
    }
    if (strictInst && inst !== strictInst) {
      stats.foreignInst += 1;
      quarantine.push({ reason: 'foreignInst', rid: r.rid ?? r.id ?? null, inst });
      return;
    }
    if (!queues.has(inst)) queues.set(inst, []);
    queues.get(inst).push({
      rid: r.rid ?? r.id ?? null,
      ts: r.ts ?? null,
      inst,
      themeId: r.themeId ?? null,
      query,
      picked: r.picked ?? r.answered ?? null,
      key: r.key ?? r.keyDoc ?? r.correctDoc ?? null,
      correct: r.correct === undefined ? null : Number(r.correct),
      source,
    });
    stats.kept += 1;
  };

  for (const r of records || []) push(r, 'history');
  for (const q of options.injectedQueues || []) {
    for (const item of q.items || []) {
      // 注入队列自带馆标签；若条目内部 inst 与队列馆不一致，以队列馆为准并标记，
      // 但仍走同一套空查询/撤回过滤——跨馆串批由分桶 Map 物理隔离。
      push({ ...item, inst: q.inst ?? item.inst }, 'injected');
    }
  }

  return { queues, stats, quarantine };
}

// 把所有馆队列摊平成扫描记录（扫描器按记录自带 inst/themeId 聚合，分桶信息不丢失）。
export function flattenQueues(queues) {
  const out = [];
  for (const items of queues.values()) out.push(...items);
  return out;
}

// 构造防串批演练用的“另一家馆污染队列”：混入已撤回条目与空查询。
// targetInst 是被污染的“另一家馆”（与被测馆不同），例如被测 GUG 时注入 SHG。
export function buildContaminatedQueue(inst, { seed = 20261210, withdrawnIds = [], emptyCount = 3, withdrawnCount = 5 } = {}) {
  const items = [];
  for (let i = 0; i < withdrawnCount; i++) {
    const id = withdrawnIds[i] || `WD-${inst}-${i + 1}`;
    items.push({
      rid: id,
      inst,
      themeId: null,
      query: `已撤回条目 ${id} 的历史查询（不应进入任何候选）`,
      withdrawn: true,
      status: 'withdrawn',
      picked: `${inst}-DEAD-${i}`,
      key: `${inst}-DEAD-KEY`,
      correct: 0,
    });
  }
  for (let i = 0; i < emptyCount; i++) {
    items.push({ rid: `EMPTY-${inst}-${i + 1}`, inst, query: '   ', picked: null, key: null, correct: null });
  }
  // 再加若干正常条目，证明污染队列里的正常项也只留在本馆桶内
  for (let i = 0; i < 4; i++) {
    items.push({
      rid: `POLL-${inst}-${i + 1}`,
      inst,
      themeId: `TH-${inst}-POLL-${i}`,
      query: `${inst} 污染队列正常查询 ${seed}-${i} 青铜 瓷器`,
      picked: `${inst}-POLL-${i}`,
      key: `${inst}-POLL-KEY`,
      correct: 0,
    });
  }
  return { inst, items };
}
