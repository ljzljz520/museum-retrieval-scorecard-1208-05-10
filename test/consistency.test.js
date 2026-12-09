import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../src/app.js';
import { consistencyCheck, buildMixedBatch } from '../src/consistency.js';
import { SCORE_TOLERANCE, infer, inferBatch } from '../src/model.js';

const DATA = new URL('../data', import.meta.url).pathname;

test('混批与独查逐问一致：候选藏号相同，最大分差 ≤ 0.0003', () => {
  const app = new App(DATA);
  const r = consistencyCheck(app.indexes, app.exam, app.institutions, 20261209);
  assert.equal(r.mismatchedIds, 0, '候选藏号序列必须完全一致');
  assert.ok(r.maxDiff <= SCORE_TOLERANCE, `最大分差 ${r.maxDiff} 超出容差`);
  assert.ok(r.pass);
  assert.equal(r.perQuestion.length, 100); // 20 题 × 5 馆
});

test('混批确实把同题号不同馆打乱塞进同一批', () => {
  const app = new App(DATA);
  const batch = buildMixedBatch(app.exam, app.institutions, 777);
  assert.equal(batch.length, 100);
  const seen = new Set(batch.map((b) => `${b.inst}|${b.qid}`));
  assert.equal(seen.size, 100);
  // 不是按馆/按题整齐分组：相邻元素应频繁换题换馆
  let switches = 0;
  for (let i = 1; i < batch.length; i++) {
    if (batch[i].qid !== batch[i - 1].qid && batch[i].inst !== batch[i - 1].inst) switches++;
  }
  assert.ok(switches > 60, `批次看起来没被打乱（相邻换题换馆仅 ${switches} 次）`);
});

test('多种子下混批一致性都成立', () => {
  const app = new App(DATA);
  for (const seed of [1, 42, 20261209, 987654321]) {
    const r = consistencyCheck(app.indexes, app.exam, app.institutions, seed);
    assert.ok(r.pass, `seed=${seed} 失败: maxDiff=${r.maxDiff}`);
  }
});

test('逐条比对：混批每项与独查的藏号序列逐项相同', () => {
  const app = new App(DATA);
  const items = [
    { inst: 'GUG', qid: 'Q11', text: '唐代陶俑与三彩釉陶' },
    { inst: 'SXB', qid: 'Q11', text: '唐代陶俑与三彩釉陶' },
    { inst: 'HNB', qid: 'Q11', text: '唐代陶俑与三彩釉陶' },
    { inst: 'SXB', qid: 'Q11', text: '唐代陶俑与三彩釉陶' }, // 同馆同题重复出现
  ];
  const mixed = inferBatch(app.indexes, items);
  for (let i = 0; i < items.length; i++) {
    const single = infer(app.indexes[items[i].inst], items[i].text);
    assert.deepEqual(
      mixed[i].candidates.map((c) => c.docId),
      single.map((c) => c.docId)
    );
    for (let k = 0; k < single.length; k++) {
      assert.ok(Math.abs(mixed[i].candidates[k].score - single[k].score) <= SCORE_TOLERANCE);
    }
  }
});
