// 开发工具：打印当前数据下模型在 试卷×各馆 上的判定矩阵，用于数据调优。
import { readFileSync } from 'node:fs';
import { buildIndex, infer } from '../src/model.js';

const root = new URL('..', import.meta.url).pathname;
const insts = JSON.parse(readFileSync(root + 'data/institutions.json', 'utf8')).institutions;
const exam = JSON.parse(readFileSync(root + 'data/questions.json', 'utf8'));
const key = JSON.parse(readFileSync(root + 'data/answer_key.json', 'utf8')).key;

const indexes = {};
for (const inst of insts) {
  const docs = JSON.parse(readFileSync(root + `data/collections/${inst.code}.json`, 'utf8'));
  indexes[inst.code] = buildIndex(docs);
}

const head = 'qid   ' + insts.map((i) => i.code.padEnd(10)).join('');
console.log(head);
const totals = Object.fromEntries(insts.map((i) => [i.code, 0]));
for (const q of exam.questions) {
  let row = q.qid.padEnd(6);
  for (const inst of insts) {
    const cands = infer(indexes[inst.code], q.text);
    const top1 = cands[0]?.docId;
    const hit = (key[q.qid][inst.code] || []).includes(top1);
    if (hit) totals[inst.code]++;
    row += `${hit ? '✓' : '✗'}${top1}`.padEnd(10);
  }
  console.log(row);
}
console.log('hits  ' + insts.map((i) => String(totals[i.code]).padEnd(10)).join(''));
console.log('total ' + Object.values(totals).reduce((a, b) => a + b, 0));
