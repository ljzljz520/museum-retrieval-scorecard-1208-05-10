import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../src/app.js';

const DATA = new URL('../data', import.meta.url).pathname;

test('分馆筛选关严：选了哪家馆就只返回哪家馆的行与候选', () => {
  const app = new App(DATA);
  app.evaluate();
  for (const inst of ['GUG', 'SHG', 'NJB', 'SXB', 'HNB']) {
    const d = app.detailAt(undefined, { inst });
    assert.equal(d.rows.length, 20, '筛选后应恰好是该馆 20 题');
    for (const row of d.rows) {
      assert.equal(row.inst, inst, '行必须属于所选馆');
      for (const c of row.candidates || []) {
        assert.ok(c.docId.startsWith(inst), `候选藏号 ${c.docId} 不属于 ${inst}`);
      }
    }
  }
});

test('独查只检索所选馆的馆藏', () => {
  const app = new App(DATA);
  const r = app.querySingle('SXB', '唐代陶俑与三彩釉陶');
  for (const c of r.candidates) assert.ok(c.docId.startsWith('SXB'));
  assert.throws(() => app.querySingle('XXX', 'anything'), /unknown institution/);
});

test('状态与题号筛选可叠加在分馆筛选上', () => {
  const app = new App(DATA);
  app.evaluate();
  const d = app.detailAt(undefined, { inst: 'SXB', status: 'nomatch' });
  assert.ok(d.rows.length > 0);
  for (const row of d.rows) {
    assert.equal(row.inst, 'SXB');
    assert.equal(row.status, 'nomatch');
  }
  const one = app.detailAt(undefined, { inst: 'SXB', qid: 'Q11' });
  assert.equal(one.rows.length, 1);
});
