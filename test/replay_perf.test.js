import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBench } from '../scripts/bench.js';

test('双核 2 秒内重放 200 万条答项并构建完整分层图', { timeout: 60000 }, async () => {
  const r = await runBench(2_000_000, 2);
  assert.equal(r.events, 2_000_000);
  assert.equal(r.keys, 400_000);
  // 状态划分守恒：答对+无匹配+缺答 == 总题数（缺答占分母）
  assert.equal(r.overall.hit + r.overall.nomatch + r.overall.missing, r.overall.total);
  // 分层图完整：5 馆弧 + 40 万题弧
  assert.equal(r.arcs, 400_005);
  assert.ok(r.payloadBytes > 0);
  assert.ok(r.wallMs < 2000, `重放耗时 ${r.wallMs.toFixed(0)}ms 超出 2 秒预算`);
});
