// 生成盲展出题助手自带夹具（确定性，可随时重跑）：
//   data/blind/sealed_banned.json  40 件人工封签禁用样本
//   data/blind/themes.json         20 个公开题材 + 2 个闭馆题材
//   data/blind/materials.json      120 条旧题/本轮答案混杂素材
//   data/blind/history.jsonl       120,000 条观众历史作答记录
//   data/blind/baseline_scores.json 串行评测基准分数
// 用法: npm run blind:gen [历史记录数，默认 120000]
import { writeFileSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { buildBlindDataset, DATA_SEED } from '../src/blind/fixtures.js';
import { loadCollections } from '../src/blind/assistant.js';
import { scoreThemesSerial } from '../src/blind/scanner.js';
import { ALL_THEME_CATALOG, BLIND_MODEL_VERSION, HISTORY_TARGET, SEALED_COUNT } from '../src/blind/catalog.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_ROOT = join(ROOT, 'data');
const BLIND_DIR = join(DATA_ROOT, 'blind');
const count = Number(process.argv[2]) || HISTORY_TARGET;

mkdirSync(BLIND_DIR, { recursive: true });
const t0 = performance.now();
const collections = loadCollections(DATA_ROOT);
console.log(`加载五馆馆藏: ${Object.values(collections).reduce((s, d) => s + d.length, 0)} 件`);

const dataset = buildBlindDataset(collections, { count, seed: DATA_SEED, themes: ALL_THEME_CATALOG });
if (dataset.seals.length !== SEALED_COUNT) throw new Error(`封签样本必须恰好 ${SEALED_COUNT} 件`);
if (dataset.records.length !== count) throw new Error(`历史记录数 ${dataset.records.length} != ${count}`);

const generatedAt = new Date().toISOString();
writeFileSync(join(BLIND_DIR, 'sealed_banned.json'), JSON.stringify({
  modelVersion: BLIND_MODEL_VERSION,
  generatedAt,
  count: dataset.seals.length,
  seals: dataset.seals,
}, null, 2) + '\n');
writeFileSync(join(BLIND_DIR, 'themes.json'), JSON.stringify({
  modelVersion: BLIND_MODEL_VERSION,
  generatedAt,
  themes: ALL_THEME_CATALOG,
}, null, 2) + '\n');
writeFileSync(join(BLIND_DIR, 'materials.json'), JSON.stringify({
  modelVersion: BLIND_MODEL_VERSION,
  generatedAt,
  count: dataset.materials.length,
  note: '素材库：旧题草稿与本轮答案混杂；封签样本由 sealed_banned.json 权威剔除。',
  materials: dataset.materials,
}, null, 2) + '\n');
writeFileSync(join(BLIND_DIR, 'history.jsonl'), dataset.records.map((r) => JSON.stringify(r)).join('\n') + '\n');

const baseline = scoreThemesSerial(dataset.records, ALL_THEME_CATALOG, { collections });
writeFileSync(join(BLIND_DIR, 'baseline_scores.json'), JSON.stringify({
  modelVersion: BLIND_MODEL_VERSION,
  seed: DATA_SEED,
  generatedAt,
  recordCount: dataset.records.length,
  path: 'serial-scan-baseline',
  scores: baseline.rows.map((r) => ({
    themeId: r.themeId, inst: r.inst, name: r.name, score: r.score, rank: r.rank, features: r.features,
  })),
}, null, 2) + '\n');

const sizeOf = (p) => `${(statSync(p).size / 1024 / 1024).toFixed(2)} MB`;

console.log('已生成 data/blind/:');
for (const f of ['sealed_banned.json', 'themes.json', 'materials.json', 'history.jsonl', 'baseline_scores.json']) {
  console.log(`  ${f.padEnd(22)} ${sizeOf(join(BLIND_DIR, f))}`);
}
console.log(`封签样本 ${dataset.seals.length} 件 · 素材 ${dataset.materials.length} 条 · 历史记录 ${dataset.records.length.toLocaleString()} 条`);
console.log(`串行基准打分 ${baseline.rows.length} 个存活题材，串行扫描耗时 ${baseline.wallMs.toFixed(0)} ms`);
console.log(`端到端生成耗时 ${(performance.now() - t0).toFixed(0)} ms`);
