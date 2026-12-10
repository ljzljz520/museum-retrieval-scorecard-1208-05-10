import { renderSunburst } from './chart.js';

const $ = (s) => document.querySelector(s);
const STATUS_LABEL = { hit: '答对', nomatch: '无匹配', missing: '缺答' };
const DETAIL_LABEL = { empty: '空答', absent: '未交' };
let examMeta = null;
let instFilter = '';

async function api(path, opts = {}) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${path}${sep}_=${Date.now()}${Math.random()}`, {
    cache: 'no-store',
    ...opts,
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) throw new Error((await res.json()).error || res.statusText);
  return res.json();
}

async function boot() {
  examMeta = await api('/api/exam');
  $('#exam-meta').textContent =
    `试卷 ${examMeta.examId}（${examMeta.questionCount} 题，hash ${examMeta.examHash}）· 分数均为当次实跑推断，页面不取缓存`;
  const sel = $('#inst-filter');
  const singleSel = $('#single-inst');
  for (const inst of examMeta.institutions) {
    sel.insertAdjacentHTML('beforeend', `<option value="${inst.code}">${inst.name}</option>`);
    singleSel.insertAdjacentHTML('beforeend', `<option value="${inst.code}">${inst.name}</option>`);
  }
  const qsel = $('#single-qid');
  for (const q of examMeta.questions) {
    qsel.insertAdjacentHTML('beforeend', `<option value="${q.qid}">${q.qid} ${q.text.slice(0, 18)}…</option>`);
  }
  await refreshBoard();
  await refreshReports();
  await refreshLog();
}

// ---------- 看板 ----------
async function refreshBoard() {
  // 分馆筛选关严：选了馆就只向服务器要那家馆的行
  const data = instFilter
    ? await api(`/api/results/detail?inst=${instFilter}`)
    : await api('/api/results');
  const rows = data.rows;
  const perInst = {};
  for (const r of rows) {
    perInst[r.inst] = perInst[r.inst] || { total: 0, hit: 0, nomatch: 0, missing: 0 };
    perInst[r.inst].total++;
    perInst[r.inst][r.status]++;
  }
  const overall = { total: 0, hit: 0, nomatch: 0, missing: 0 };
  for (const b of Object.values(perInst)) {
    overall.total += b.total; overall.hit += b.hit; overall.nomatch += b.nomatch; overall.missing += b.missing;
  }
  renderCards(perInst, overall, data);
  renderMatrix(rows);
  const tree = buildTree(rows, overall);
  renderSunburst($('#sunburst'), tree, {
    onInst: (code) => { $('#inst-filter').value = code; instFilter = code; applyFilterLock(); refreshBoard(); },
    onQuestion: (inst, qid) => openDrawer(inst, qid),
  });
}

function renderCards(perInst, overall, data) {
  const names = Object.fromEntries(examMeta.institutions.map((i) => [i.code, i.name]));
  let html = `<div class="card"><h3>整卷总命中</h3><div class="big">${overall.hit}/${overall.total}</div>
    <div class="sub">无匹配 ${overall.nomatch} · 缺答 ${overall.missing}（均占分母）</div></div>`;
  for (const [code, b] of Object.entries(perInst)) {
    html += `<div class="card"><h3>${names[code] || code}</h3><div class="big">${b.hit}/${b.total}</div>
      <div class="sub">无匹配 ${b.nomatch} · 缺答 ${b.missing}</div></div>`;
  }
  html += `<div class="card"><h3>实算时刻</h3><div class="sub mono">${data.computedAt}<br>stateSeq=${data.stateSeq}</div></div>`;
  $('#cards').innerHTML = html;
}

function renderMatrix(rows) {
  const insts = [...new Set(rows.map((r) => r.inst))];
  const qids = [...new Set(rows.map((r) => r.qid))].sort();
  const byCell = {};
  for (const r of rows) byCell[`${r.inst}|${r.qid}`] = r;
  let html = '<table><tr><th>题号</th>' + insts.map((i) => `<th class="c">${i}</th>`).join('') + '</tr>';
  for (const qid of qids) {
    html += `<tr><td>${qid}</td>`;
    for (const inst of insts) {
      const c = byCell[`${inst}|${qid}`];
      const mark = c.status === 'hit' ? '对' : c.status === 'nomatch' ? '无' : '缺';
      html += `<td class="cell ${c.status}" data-inst="${inst}" data-qid="${qid}" title="${STATUS_LABEL[c.status]}">${mark}</td>`;
    }
    html += '</tr>';
  }
  html += '</table>';
  $('#matrix').innerHTML = html;
  $('#matrix').querySelectorAll('.cell').forEach((el) =>
    el.addEventListener('click', () => openDrawer(el.dataset.inst, el.dataset.qid))
  );
}

function buildTree(rows, overall) {
  const names = Object.fromEntries(examMeta.institutions.map((i) => [i.code, i.name]));
  const byInst = {};
  for (const r of rows) {
    byInst[r.inst] = byInst[r.inst] || [];
    byInst[r.inst].push({ qid: r.qid, status: r.status, top1: r.top1, version: r.version });
  }
  return {
    name: '整卷', total: overall.total, hit: overall.hit,
    children: Object.entries(byInst).map(([code, children]) => ({
      name: code, label: names[code],
      total: children.length, hit: children.filter((c) => c.status === 'hit').length,
      children: children.sort((a, b) => (a.qid < b.qid ? -1 : 1)),
    })),
  };
}

// ---------- 下钻 ----------
async function openDrawer(inst, qid) {
  const data = await api(`/api/results/detail?inst=${inst}&qid=${qid}`);
  const r = data.rows[0];
  if (!r) return;
  const names = Object.fromEntries(examMeta.institutions.map((i) => [i.code, i.name]));
  const q = examMeta.questions.find((x) => x.qid === qid);
  let html = `<h2>${names[inst]} · ${qid}</h2>
    <p><b>原始问句：</b>${q ? q.text : ''}</p>
    <p><b>判定：</b><span class="badge ${r.status}">${STATUS_LABEL[r.status]}${r.detail ? `（${DETAIL_LABEL[r.detail]}）` : ''}</span>
    <b>答题版本：</b>v${r.version ?? '—'} <b>批次：</b>${r.batchId || '—'}</p>
    <p><b>标准应答藏号：</b>${r.keyDocs.length ? r.keyDocs.join('、') : '（该馆此题无正确藏品）'}</p>`;
  if (r.candidates && r.candidates.length) {
    html += '<table><tr><th>#</th><th>候选藏号</th><th>得分</th><th>在应答表</th></tr>';
    r.candidates.forEach((c, i) => {
      const inKey = r.keyDocs.includes(c.docId);
      html += `<tr><td>${i + 1}</td><td class="mono">${c.docId}</td><td class="mono">${c.score.toFixed(6)}</td>
        <td>${inKey ? '<span class="ok">✓</span>' : ''}</td></tr>`;
    });
    html += '</table>';
  } else {
    html += '<p class="muted">该题无候选（缺答）。缺答照样计入分母。</p>';
  }
  $('#drawer-body').innerHTML = html;
  $('#drawer').classList.remove('hidden');
}
$('#drawer-close').addEventListener('click', () => $('#drawer').classList.add('hidden'));

// ---------- 独查 ----------
$('#btn-single').addEventListener('click', async () => {
  const inst = $('#single-inst').value;
  const text = $('#single-text').value.trim();
  const qid = $('#single-qid').value;
  const data = await api(text ? `/api/query?inst=${inst}&text=${encodeURIComponent(text)}` : `/api/query?inst=${inst}&qid=${qid}`);
  let html = `<p class="muted">实算时刻 ${data.computedAt}</p>
    <table><tr><th>#</th><th>候选藏号</th><th>得分</th></tr>`;
  data.candidates.forEach((c, i) => {
    html += `<tr><td>${i + 1}</td><td class="mono">${c.docId}</td><td class="mono">${c.score.toFixed(6)}</td></tr>`;
  });
  $('#single-result').innerHTML = html + '</table>';
});

// ---------- 混批 ----------
$('#btn-batch').addEventListener('click', async () => {
  const seed = Number($('#batch-seed').value) || 20261209;
  const data = await api('/api/consistency', { method: 'POST', body: JSON.stringify({ seed }) });
  const cls = data.pass ? 'ok' : 'bad';
  let html = `<div class="verdict ${cls}">${data.pass ? '✓ 一致性通过' : '✗ 一致性失败'}</div>
    <p>批次 ${data.batchSize} 条（同题号不同馆混排，种子 ${data.seed}）· 最大分差 <b>${data.maxDiff}</b>（容差 ${data.tolerance}）· 藏号序列不一致 ${data.mismatchedIds} 条</p>
    <details><summary>逐问明细</summary><table><tr><th>馆</th><th>题号</th><th>藏号一致</th><th>最大分差</th></tr>`;
  for (const p of data.perQuestion) {
    html += `<tr><td>${p.inst}</td><td>${p.qid}</td><td>${p.idsEqual ? '✓' : '✗'}</td><td class="mono">${p.maxDiff}</td></tr>`;
  }
  $('#batch-result').innerHTML = html + '</table></details>';
});

// ---------- 成绩单 ----------
async function refreshReports() {
  const list = await api('/api/reports');
  let html = '<table><tr><th>编号</th><th>签发时刻</th><th>stateSeq</th><th>总命中</th><th>操作</th></tr>';
  for (const r of list) {
    html += `<tr><td class="mono">${r.reportId}</td><td class="mono">${r.issuedAt}</td><td>${r.stateSeq}</td>
      <td>${r.overall.hit}/${r.overall.total}</td>
      <td><button data-act="view" data-id="${r.reportId}">查看</button>
      <button data-act="recon" data-id="${r.reportId}">全量回算核对</button>
      <a href="/api/reports/${r.reportId}/export?format=csv"><button>导出CSV</button></a>
      <a href="/api/reports/${r.reportId}/export?format=json"><button>导出JSON</button></a></td></tr>`;
  }
  $('#report-list').innerHTML = list.length ? html + '</table>' : '<p class="muted">尚未签发成绩单。</p>';
  $('#report-list').querySelectorAll('button[data-act]').forEach((b) =>
    b.addEventListener('click', () => (b.dataset.act === 'view' ? viewReport(b.dataset.id) : reconcile(b.dataset.id)))
  );
}

async function viewReport(id) {
  const r = await api(`/api/reports/${id}`);
  let html = `<h3>成绩单 ${r.reportId}（stateSeq=${r.stateSeq}，试卷hash=${r.examHash}）</h3>
    <table><tr><th>馆</th><th>题数</th><th>答对</th><th>无匹配</th><th>缺答</th></tr>`;
  for (const b of Object.values(r.summary.perInst)) {
    html += `<tr><td>${b.inst}</td><td>${b.total}</td><td>${b.hit}</td><td>${b.nomatch}</td><td>${b.missing}</td></tr>`;
  }
  const o = r.summary.overall;
  html += `<tr><th>合计</th><th>${o.total}</th><th>${o.hit}</th><th>${o.nomatch}</th><th>${o.missing}</th></tr></table>`;
  $('#report-view').innerHTML = html;
}

async function reconcile(id) {
  const r = await api('/api/reconcile', { method: 'POST', body: JSON.stringify({ reportId: id }) });
  $('#report-view').innerHTML = `<div class="verdict ${r.ok ? 'ok' : 'bad'}">
    ${r.ok ? '✓' : '✗'} 全量回算核对：${id} @ stateSeq=${r.stateSeq}，逐格比对 ${r.checkedCells} 格，
    ${r.ok ? '与签发时完全一致' : '存在差异：' + JSON.stringify(r.diffs)}</div>`;
}

$('#btn-issue').addEventListener('click', async () => {
  const r = await api('/api/reports', { method: 'POST', body: '{}' });
  await refreshReports();
  await viewReport(r.reportId);
});

// ---------- 日志 ----------
async function refreshLog() {
  const s = await api('/api/state');
  let html = `<p class="muted">当前 stateSeq=${s.seq} · 在库答项 ${s.currentAnswers} · 日志 ${s.logSize} 条（仅列最近 30 条）</p>
    <table><tr><th>seq</th><th>馆</th><th>题</th><th>版本</th><th>判定</th><th>来源</th></tr>`;
  for (const e of s.recentLog.slice().reverse()) {
    html += `<tr><td>${e.seq}</td><td>${e.inst}</td><td>${e.qid}</td><td>v${e.version}</td>
      <td><span class="badge ${e.verdict}">${e.verdict}</span></td><td>${e.source}</td></tr>`;
  }
  $('#log-view').innerHTML = html + '</table>';
}

// ---------- 顶栏动作 ----------
function applyFilterLock() {
  // 选了哪家馆，独查也锁定那家馆，页面上只出现那家馆的候选
  if (instFilter) $('#single-inst').value = instFilter;
  $('#single-inst').disabled = !!instFilter;
}
$('#inst-filter').addEventListener('change', (e) => {
  instFilter = e.target.value;
  applyFilterLock();
  refreshBoard();
});
$('#btn-import').addEventListener('click', async () => {
  const r = await api('/api/exam/import', { method: 'POST', body: '{}' });
  alert(`已导入固定试卷：${r.examId}（${r.questionCount} 题，hash ${r.examHash}）`);
  window.dispatchEvent(new Event('wuguan:reset'));
  await refreshBoard(); await refreshReports(); await refreshLog();
});
$('#btn-eval').addEventListener('click', async () => {
  const r = await api('/api/evaluate', { method: 'POST', body: '{}' });
  alert(`评测完成：批次 ${r.batchId}，提交 ${r.submitted} 条，stateSeq=${r.stateSeq}`);
  await refreshBoard(); await refreshLog();
});
$('#btn-resubmit').addEventListener('click', async () => {
  const r = await api('/api/demo/resubmit', { method: 'POST', body: '{}' });
  const t = r.retransmit || {};
  alert(`补交完成：注销 ${r.withdrawn.map((w) => w.docId).join('、')}；` +
    `重传判定 applied=${t.applied ?? 0} duplicate=${t.duplicate ?? 0} stale=${t.stale ?? 0}`);
  await refreshBoard(); await refreshLog();
});
$('#btn-reset').addEventListener('click', async () => {
  await api('/api/reset', { method: 'POST', body: '{}' });
  window.dispatchEvent(new Event('wuguan:reset'));
  await refreshBoard(); await refreshReports(); await refreshLog();
});

// ---------- 页签 ----------
document.querySelectorAll('.tabs button').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.remove('active'));
    document.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    $(`#tab-${b.dataset.tab}`).classList.add('active');
    if (b.dataset.tab === 'reports') refreshReports();
    if (b.dataset.tab === 'log') refreshLog();
  })
);

boot().catch((e) => alert('初始化失败: ' + e.message));
