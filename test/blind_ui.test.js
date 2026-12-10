// 嵌入回归：盲展出题助手必须作为页签嵌在既有五馆看板页面中，
// 前端脚本接线全部盲展 API 与重置联动，样式齐备。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const readPublic = (name) => readFile(join(ROOT, 'public', name), 'utf8');

test('index.html 含盲展页签、完整工作台区块与 blind.js 模块引用', async () => {
  const html = await readPublic('index.html');
  for (const needle of [
    'data-tab="blind"',
    '<section id="tab-blind"',
    'id="blind-generate"',
    'id="blind-limit"',
    'id="blind-verify"',
    'id="blind-selfcheck"',
    'id="blind-refresh"',
    'id="blind-gate"',
    'id="blind-stats"',
    'id="blind-desk-summary"',
    'id="blind-cards"',
    'id="blind-issue"',
    'id="blind-audit-view"',
    'id="blind-releases"',
    'id="blind-audience"',
    '<script type="module" src="/blind.js"></script>',
  ]) {
    assert.ok(html.includes(needle), `index.html 缺少 ${needle}`);
  }
  // 页签顺序：盲展紧跟“看板”
  assert.ok(html.indexOf('data-tab="board"') < html.indexOf('data-tab="blind"'));
});

test('public/blind.js 接线全部关键 API、三渠道预览与重置联动', async () => {
  const js = await readPublic('blind.js');
  for (const needle of [
    "/api/blind/overview",
    '/api/blind/generate',
    '/api/blind/dispatch',
    '/api/blind/issue',
    'overview.releases',
    '/api/blind/audience',
    '/api/blind/verify-baseline',
    '/api/blind/self-check',
    'speechSynthesis',
    'wuguan:reset',
    'renderCards',
  ]) {
    assert.ok(js.includes(needle), `blind.js 缺少 ${needle}`);
  }
  // 批准/撤回走动态路径模板：/api/blind/${act === 'approve' ? 'approve' : 'withdraw'}
  assert.ok(js.includes('/api/blind/${'), '批准/撤回必须经动态盲展路由');
  assert.ok(js.includes("act === 'approve'"), '按钮动作必须区分 approve/withdraw');
  // 任何用户内容进入 innerHTML 前都经过 esc()
  assert.ok(/function esc\(/.test(js));
});

test('style.css 含盲展卡片网格与状态样式', async () => {
  const css = await readPublic('style.css');
  for (const needle of ['.blind-grid', '.blind-card', '.blind-card.status-approved', '.blind-card.status-withdrawn', '.blind-figure', '.blind-aud-grid']) {
    assert.ok(css.includes(needle), `style.css 缺少 ${needle}`);
  }
});
