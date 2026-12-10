// 性能硬指标：四核环境扫完 12 万份作答记录、重算 10 组候选，端到端不得超过 2 秒。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { BlindAssistant } from '../src/blind/assistant.js';

const BLIND_DIR = new URL('../data/blind', import.meta.url).pathname;

test('性能：120000 记录 -> 4 worker 扫描 -> 10 组候选，pipeline 与外层墙钟均 < 2000ms', { timeout: 60_000 }, async () => {
  const assistant = new BlindAssistant(BLIND_DIR);
  const tLoad0 = performance.now();
  assistant.load();
  const loadMs = Math.round(performance.now() - tLoad0);

  const measurements = [];
  for (let run = 0; run < 2; run += 1) {
    const t0 = performance.now();
    const view = await assistant.generate({ workers: 4 });
    const wallMs = Math.round(performance.now() - t0);

    assert.equal(view.candidates.length, 10, `第 ${run + 1} 次必须派出 10 组`);
    assert.equal(view.scan.mode, 'parallel');
    assert.equal(view.scan.workers, 4);
    assert.equal(view.scan.recordsScanned, 120_000);
    assert.ok(view.timing.pipelineMs < 2000, `pipelineMs=${view.timing.pipelineMs} 越过 2 秒预算`);
    assert.ok(wallMs < 2000, `outer wallMs=${wallMs} 越过 2 秒预算`);
    measurements.push({ run: run + 1, loadMs, wallMs, pipelineMs: view.timing.pipelineMs, scanWallMs: view.scan.scanWallMs });
  }
  console.log('[blind-perf]', JSON.stringify(measurements));
});
