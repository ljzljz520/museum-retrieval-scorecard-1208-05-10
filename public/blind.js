// 盲展出题助手工作台：重算派单 → 预览题面/配图/试听说明 → 逐条批准/撤回 → 签发观众席。
const $ = (s) => document.querySelector(s);

const STATUS_LABEL = { pending: '待审', approved: '已批准', withdrawn: '已撤回' };
let overview = null;
let dispatch = null;

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

async function api(path, opts = {}) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${path}${sep}_=${Date.now()}${Math.random().toString(36).slice(2)}`, {
    cache: 'no-store',
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
}

function speakNarration(text, btn) {
  if (!('speechSynthesis' in window)) {
    alert('当前浏览器不支持语音朗读；可使用卡片中的试听音频。');
    return;
  }
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'zh-CN';
  u.rate = 0.95;
  const voices = window.speechSynthesis.getVoices();
  const zh = voices.find((v) => /zh|Chinese|中文/i.test(v.lang + v.name));
  if (zh) u.voice = zh;
  if (btn) {
    const old = btn.textContent;
    btn.textContent = '朗读中…';
    u.onend = u.onerror = () => { btn.textContent = old; };
  }
  window.speechSynthesis.speak(u);
}
if ('speechSynthesis' in window) window.speechSynthesis.onvoiceschanged = () => {};

async function refreshOverview() {
  overview = await api('/api/blind/overview');
  const c = overview.counts;
  $('#blind-stats').innerHTML = `
    <div class="card"><h3>历史作答记录</h3><div class="big">${c.historyRecords.toLocaleString()}</div><div class="sub">四核并行扫描 · 预算 2 秒</div></div>
    <div class="card"><h3>素材库条目</h3><div class="big">${c.materials}</div><div class="sub">旧题与本轮答案混杂</div></div>
    <div class="card"><h3>人工封签禁用样本</h3><div class="big">${c.seals}</div><div class="sub">${overview.sealRegistryOk ? '封签台账完整' : '台账异常'}</div></div>
    <div class="card"><h3>可公开存活题材</h3><div class="big">${c.publicThemes}</div><div class="sub">另有 ${c.closedThemes} 个闭馆题材剔除</div></div>
    <div class="card"><h3>审核台</h3><div class="big">${overview.desk ? overview.desk.reviewCounts.approved : 0}/${overview.desk ? overview.desk.candidateCount : 0}</div><div class="sub">已批准 / 当前派单 · 撤回墓碑 ${overview.desk ? overview.desk.tombstoneCount : 0}</div></div>`;
  renderReleases(overview.releases);
}

function renderDeskSummary() {
  const box = $('#blind-desk-summary');
  if (!dispatch) {
    box.innerHTML = '<p class="muted">尚未派单：点击“重算候选”，助手会扫描 12 万份作答、比对相似藏品并按盲展模型分数派出 10 组候选题。</p>';
    $('#blind-audit-view').textContent = '';
    return;
  }
  const rc = dispatch.reviewCounts;
  box.innerHTML = `<div class="blind-summary-line">
    派单 <span class="mono">${esc(dispatch.dispatchId)}</span> · ${esc(dispatch.generatedAt)}
    · 路线顺序 <span class="mono">${esc(dispatch.routeOrder.join(' → '))}</span>
    ${dispatch.routeOrderIndependent ? '<span class="ok">两路对调等价 ✓</span>' : '<span class="bad">路线顺序敏感 ✗</span>'}
    · 待审 <b>${rc.pending}</b> · 已批准 <b class="ok">${rc.approved}</b> · 已撤回 <b class="bad">${rc.withdrawn}</b>
    · 撤回记忆 <b>${dispatch.tombstoneCount}</b> 项（重跑不复活）
  </div>`;
  $('#blind-audit-view').textContent = JSON.stringify({
    scores: dispatch.scores.map((s) => ({ themeId: s.themeId, score: s.score, rank: s.rank })),
    ingestion: dispatch.ingestion,
    sealAudit: dispatch.sealAudit,
    scan: dispatch.scan,
    timing: dispatch.timing,
  }, null, 2);
}

function renderCards() {
  const grid = $('#blind-cards');
  if (!dispatch) { grid.innerHTML = ''; return; }
  grid.innerHTML = dispatch.candidates.map((c) => {
    const q = c.question || {};
    const status = c.decision || 'pending';
    const clues = (q.clues || []).map((cl) => `<li>${esc(cl)}</li>`).join('');
    const similar = (c.review?.similarCollections || [])
      .map((s) => `<span class="mono tag">${esc(s.docId)}×${s.confusedCount}</span>`).join(' ');
    return `
    <article class="blind-card status-${status}" data-id="${esc(c.candidateId)}">
      <header class="blind-card-head">
        <span class="blind-rank">#${c.groupNo}</span>
        <div class="blind-card-title">
          <h3>${esc(q.title || c.themeName)}</h3>
          <div class="muted">${esc(c.museumName)} · ${esc(c.themeName)} · 模型分 <span class="mono">${Number(c.score).toFixed(6)}</span></div>
        </div>
        <span class="badge ${status}">${STATUS_LABEL[status] || status}</span>
      </header>
      <div class="blind-card-body">
        <figure class="blind-figure">
          <img src="${esc(c.image.url)}?v=${encodeURIComponent(dispatch.dispatchId)}" alt="${esc(c.image.alt || '盲展配图')}" loading="lazy">
          <figcaption class="muted">配图（抽象线描，无答案文字）</figcaption>
        </figure>
        <div class="blind-channels">
          <p class="blind-stem">${esc(q.stem || '')}</p>
          <ul class="blind-clues">${clues}</ul>
          <div class="blind-audio-row">
            <audio controls preload="none" src="${esc(c.audioUrl)}?v=${encodeURIComponent(dispatch.dispatchId)}"></audio>
            <button type="button" class="blind-speak" data-act="speak" data-id="${esc(c.candidateId)}">朗读语音说明</button>
          </div>
          <details class="blind-narration">
            <summary>查看可试听说明文稿</summary>
            <p>${esc(c.narration)}</p>
          </details>
          <details class="blind-review">
            <summary>馆员预览：参考答案与相似藏品（不对观众公开）</summary>
            <p>参考答案：<b>${esc(c.review?.answerDocId)}</b> ${esc(c.review?.answerTitle)}（${esc(c.review?.dynasty)}·${esc(c.review?.category)}）</p>
            <p class="muted">历史混淆/相似藏品：${similar || '—'}</p>
            <p class="muted">支撑素材：${(c.backingMaterials || []).map((m) => `${esc(m.mid)}[${esc(m.kind)}]`).join('、') || '—'}</p>
          </details>
        </div>
      </div>
      <footer class="blind-card-actions">
        <button type="button" data-act="approve" data-id="${esc(c.candidateId)}" ${status === 'approved' ? 'disabled' : ''}>批准</button>
        <button type="button" class="blind-withdraw-btn" data-act="withdraw" data-id="${esc(c.candidateId)}" ${status === 'withdrawn' ? 'disabled' : ''}>撤回</button>
      </footer>
    </article>`;
  }).join('');

  grid.querySelectorAll('button[data-act]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const act = btn.dataset.act;
      if (act === 'speak') {
        const c = dispatch.candidates.find((x) => x.candidateId === id);
        if (c) speakNarration(c.narration, btn);
        return;
      }
      btn.disabled = true;
      try {
        await api(`/api/blind/${act === 'approve' ? 'approve' : 'withdraw'}`, {
          method: 'POST', body: JSON.stringify({ candidateId: id, by: '当前馆员' }),
        });
        await reloadDispatch();
        await refreshOverview();
      } catch (e) {
        alert(`操作失败：${e.message}`);
        btn.disabled = false;
      }
    });
  });
}

async function reloadDispatch() {
  dispatch = await api('/api/blind/dispatch');
  renderDeskSummary();
  renderCards();
}

function renderReleases(list) {
  const box = $('#blind-releases');
  if (!list.length) {
    box.innerHTML = '<p class="muted">尚未签发。只有当前派单中逐条点过“批准”的候选才能签发。</p>';
    return;
  }
  box.innerHTML = `<table><tr><th>签发单号</th><th>时刻</th><th>组数</th><th>操作</th></tr>` +
    list.map((r) => `<tr><td class="mono">${esc(r.releaseId)}</td><td class="mono">${esc(r.issuedAt)}</td>
      <td>${r.groupCount}</td>
      <td><button data-release="${esc(r.releaseId)}">查看观众席</button></td></tr>`).join('') + '</table>';
  box.querySelectorAll('button[data-release]').forEach((b) =>
    b.addEventListener('click', () => loadAudience(b.dataset.release))
  );
}

async function loadAudience(releaseId = null) {
  const feed = await api(`/api/blind/audience${releaseId ? `?releaseId=${encodeURIComponent(releaseId)}` : ''}`);
  const box = $('#blind-audience');
  if (!feed.groups.length) {
    box.innerHTML = '<p class="muted">观众席暂无已签发题组。</p>';
    return;
  }
  box.innerHTML = `<p class="muted">观众席单号 <span class="mono">${esc(feed.releaseId)}</span> · ${feed.groupCount} 组 · 已剥除参考答案</p>
    <div class="blind-aud-grid">${feed.groups.map((g) => `
      <div class="blind-aud-card">
        <h4>#${g.groupNo} ${esc(g.question.title)}</h4>
        <img src="${esc(g.image.url)}" alt="${esc(g.image.alt)}" loading="lazy">
        <ul>${(g.question.clues || []).map((cl) => `<li>${esc(cl)}</li>`).join('')}</ul>
        <div class="blind-audio-row"><audio controls preload="none" src="${esc(g.audioUrl)}"></audio>
        <button type="button" class="blind-speak" data-speak="${esc(g.candidateId)}">朗读</button></div>
      </div>`).join('')}</div>`;
  box.querySelectorAll('button[data-speak]').forEach((b) => b.addEventListener('click', () => {
    const g = feed.groups.find((x) => x.candidateId === b.dataset.speak);
    if (g) speakNarration(g.narration, b);
  }));
}

function gateBanner(kind, html) {
  $('#blind-gate').innerHTML = `<div class="verdict ${kind}">${html}</div>`;
}

$('#blind-generate').addEventListener('click', async () => {
  const limit = Math.max(1, Math.min(20, Number($('#blind-limit').value) || 10));
  const btn = $('#blind-generate');
  btn.disabled = true;
  gateBanner('', '正在扫描 12 万份作答记录、重算题材分数并拟稿…');
  const t0 = performance.now();
  try {
    dispatch = await api('/api/blind/generate', { method: 'POST', body: JSON.stringify({ limit, workers: 4 }) });
    renderDeskSummary();
    renderCards();
    await refreshOverview();
    gateBanner('ok', `✓ 已派出 ${dispatch.candidates.length} 组候选，端到端 ${(performance.now() - t0).toFixed(0)} ms；封签剔除 ${dispatch.sealAudit.blockedMaterials} 条素材，泄漏命中 ${dispatch.sealAudit.leakHitCount}`);
  } catch (e) {
    gateBanner('bad', `✗ 重算失败：${esc(e.message)}`);
  } finally {
    btn.disabled = false;
  }
});

$('#blind-refresh').addEventListener('click', async () => {
  await refreshOverview();
  await reloadDispatch().catch(() => { dispatch = null; renderDeskSummary(); renderCards(); });
  await loadAudience();
});

$('#blind-verify').addEventListener('click', async () => {
  const btn = $('#blind-verify');
  btn.disabled = true;
  try {
    const r = await api('/api/blind/verify-baseline', { method: 'POST', body: '{}' });
    gateBanner(r.pass ? 'ok' : 'bad',
      `${r.pass ? '✓' : '✗'} 串行基准比对：最大误差 ${r.maxDiff}（容差 ${r.tolerance}）` +
      `｜串行 ${r.serialWallMs}ms / 并行 ${r.parallelWallMs}ms` +
      `｜serial↔parallel ${r.maxDiffSerialParallel}，↔冻结基准 ${r.maxDiffFrozenBaseline}`);
  } catch (e) {
    gateBanner('bad', `✗ 基准比对失败：${esc(e.message)}`);
  } finally {
    btn.disabled = false;
  }
});

$('#blind-selfcheck').addEventListener('click', async () => {
  const btn = $('#blind-selfcheck');
  btn.disabled = true;
  gateBanner('', '正在执行防串批/防泄题/分数一致性全闸门自检…');
  try {
    const r = await api('/api/blind/self-check', { method: 'POST', body: '{}' });
    const lines = [
      `封签台账 40 件：${r.sealRegistry.ok ? '完整 ✓' : '异常 ✗'}`,
      `分数基准：maxDiff=${r.baseline.maxDiff} / 容差 ${r.baseline.tolerance}（${r.baseline.pass ? '通过' : '失败'}）`,
      `污染+对调等价：${r.contamination.equivalent ? '通过 ✓' : '失败 ✗'}（空查询丢弃 ${r.contamination.dropped.emptyQuery}、撤回条目丢弃 ${r.contamination.dropped.withdrawnEntry}）`,
      `三渠道泄漏扫描：${r.leak.pass ? '零泄漏 ✓' : `命中 ${r.leak.hitCount} ✗`}（扫描 ${r.leak.scannedCandidates} 组）`,
    ];
    gateBanner(r.pass ? 'ok' : 'bad', `安全闸门自检${r.pass ? '全部通过 ✓' : '存在失败 ✗'}<br>${lines.map(esc).join('<br>')}`);
    await reloadDispatch();
    await refreshOverview();
  } catch (e) {
    gateBanner('bad', `✗ 自检失败：${esc(e.message)}`);
  } finally {
    btn.disabled = false;
  }
});

$('#blind-issue').addEventListener('click', async () => {
  if (!dispatch) return alert('请先重算并审核候选。');
  const approved = dispatch.candidates.filter((c) => c.decision === 'approved');
  if (!approved.length) return alert('还没有任何候选被批准；签发只放行已批准项。');
  if (!confirm(`将签发 ${approved.length} 组已批准题到观众席，是否继续？`)) return;
  const btn = $('#blind-issue');
  btn.disabled = true;
  try {
    const release = await api('/api/blind/issue', { method: 'POST', body: JSON.stringify({ by: '当前馆员' }) });
    $('#blind-issue-result').textContent = `已签发 ${release.releaseId}，${release.groupCount} 组（仅含批准项，顺序与模型分数一致）`;
    await refreshOverview();
    await loadAudience(release.releaseId);
    gateBanner('ok', `✓ 签发完成：${release.releaseId} · ${release.groupCount} 组题已发到观众席`);
  } catch (e) {
    alert(`签发被拒绝：${e.message}`);
  } finally {
    btn.disabled = false;
  }
});

// 看板顶栏“重置/导入”会在服务端重置审核台，这里同步清空本地视图。
window.addEventListener('wuguan:reset', async () => {
  dispatch = null;
  renderDeskSummary();
  renderCards();
  await refreshOverview().catch(() => {});
  await loadAudience().catch(() => {});
});

// 首次进入页签时若尚未加载则自动拉取工作台状态。
document.querySelector('.tabs button[data-tab="blind"]')?.addEventListener('click', () => {
  refreshOverview().catch(() => {});
  if (!dispatch) reloadDispatch().catch(() => { dispatch = null; renderDeskSummary(); });
  loadAudience().catch(() => {});
});

(async function init() {
  try {
    await refreshOverview();
    await reloadDispatch().catch(() => { dispatch = null; renderDeskSummary(); renderCards(); });
    await loadAudience().catch(() => {});
    renderDeskSummary();
  } catch (e) {
    $('#blind-stats').innerHTML = `<div class="card"><h3 class="bad">盲展模块初始化失败</h3><div>${esc(e.message)}</div></div>`;
  }
})();
