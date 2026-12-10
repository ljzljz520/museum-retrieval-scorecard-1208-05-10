// 盲展出题助手 · 防串批/防泄题/性能/撤回记忆 全闸门 CLI。
// 用法: npm run blind:gate
// 退出码 0 表示全部硬指标通过；任一闸门失败打印明细并以 1 退出。
import { performance } from 'node:perf_hooks';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BlindAssistant } from '../src/blind/assistant.js';
import { SealRegistry, scanCandidates } from '../src/blind/seals.js';
import { buildContaminatedQueue } from '../src/blind/ingest.js';
import { sortGroupsByScore } from '../src/blind/scan_core.js';
import { renderThemeSvg } from '../src/blind/svg.js';
import { renderNarrationWav } from '../src/blind/audio.js';
import { SCORE_TOLERANCE, SEALED_COUNT } from '../src/blind/catalog.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = join(ROOT, 'data', 'blind');
const failures = [];
const ok = (cond, msg, extra) => {
  console.log(`${cond ? '✓' : '✗'} ${msg}${extra !== undefined ? `  ${extra}` : ''}`);
  if (!cond) failures.push(msg);
};

const assistant = new BlindAssistant(DATA_DIR);
const data = assistant.load();
const registry = new SealRegistry(data.seals);

console.log('== 0. 台账与数据规模 ==');
ok(data.seals.length === SEALED_COUNT, `人工封签禁用样本恰好 ${SEALED_COUNT} 件`, `实际 ${data.seals.length}`);
ok(data.records.length === 120_000, '观众历史作答记录 120,000 份', `实际 ${data.records.length.toLocaleString()}`);
ok(data.materials.length === 120, '素材库条目 120 条（旧题+本轮答案混杂）', `实际 ${data.materials.length}`);
const sealCheck = registry.seals.every((s) => s.answer && s.answerTerms?.length && s.docId);
ok(sealCheck, '40 件封签样本均含答案词与藏号');

console.log('\n== 1. 串行基准 vs 四核并行分数（容差 0.0003）==');
const parity = await assistant.verifyBaseline({ workers: 4 });
ok(parity.pass, `存活题材模型分与串行基准最大误差 ≤ ${SCORE_TOLERANCE}`,
  `serial↔parallel maxDiff=${parity.maxDiffSerialParallel}，parallel↔冻结基准=${parity.maxDiffFrozenBaseline}，max=${parity.maxDiff}`);
ok(parity.serialScores.length === 20, '存活题材 20 个（2 个闭馆题材已剔除）', `实际 ${parity.serialScores.length}`);

console.log('\n== 2. 防串批：污染另一家馆队列 + 对调两路返回顺序 ==');
const clean = await assistant.generate({ workers: 4, swapRouteOrder: false });
const pollutedQueue = buildContaminatedQueue('SHG', { withdrawnIds: ['WD-GUG-1', 'WD-GUG-2', 'WD-GUG-3', 'WD-GUG-4', 'WD-GUG-5'] });
const polluted = await assistant.generate({
  workers: 4,
  swapRouteOrder: true,
  injectedQueues: [pollutedQueue],
});
const cleanIds = clean.candidates.map((c) => c.candidateId);
const pollutedIds = polluted.candidates.map((c) => c.candidateId);
ok(JSON.stringify(cleanIds) === JSON.stringify(pollutedIds), '注入 SHG 撤回条目+空查询并对调两路后，GUG 等五馆派单名单完全不变',
  `clean=${cleanIds.length} polluted=${pollutedIds.length}`);
ok(polluted.routeOrderIndependent === true, '两路返回顺序对调后归并指纹一致', `order=${polluted.routeOrder} fp=${polluted.routeFingerprint}`);
ok(polluted.ingestion.emptyQuery >= 3, '空查询被丢弃计数', `emptyQuery=${polluted.ingestion.emptyQuery}`);
ok(polluted.ingestion.withdrawnEntry >= 5, '已撤回条目被丢弃计数', `withdrawnEntry=${polluted.ingestion.withdrawnEntry}`);
ok(polluted.candidates.every((c) => c.inst && data.themes.some((t) => t.themeId === c.themeId && t.inst === c.inst)),
  '每个候选题组的馆标签与题材归属严格一致（无跨馆串批）');
ok(polluted.sealAudit.blockedMaterials === 80, '素材库中 40 件封签样本对应的 80 条素材被剔除',
  `blockedMaterials=${polluted.sealAudit.blockedMaterials}`);

console.log('\n== 3. 防泄题：40 件封签 × 题面/配图/语音说明 三渠道 ==');
const leak = scanCandidates(polluted.candidates, registry);
ok(leak.pass, `派出的 ${leak.scannedCandidates} 组候选三渠道零封签答案泄漏`, `hits=${leak.hitCount}`);
// 配图 SVG 实体内容扫描
let svgLeaks = 0;
for (const c of polluted.candidates) {
  const svg = renderThemeSvg(data.themes.find((t) => t.themeId === c.themeId));
  svgLeaks += registry.scanText(svg).length;
}
ok(svgLeaks === 0, '10 张生成配图 SVG 文本内容零封签答案', `svgHits=${svgLeaks}`);
// 音频 WAV 字节扫描（PCM 不应含答案字符串）
let wavLeaks = 0;
for (const c of polluted.candidates) {
  const wav = renderNarrationWav(c.candidateId);
  wavLeaks += registry.scanText(wav.toString('latin1')).length;
}
ok(wavLeaks === 0, '10 段试听 WAV 字节零封签答案文本', `wavHits=${wavLeaks}`);
// 反证：扫描器对污染素材必须能报警
const contaminated = data.materials.filter((m) => registry.isSealedDoc(m.docId))[0];
const caught = registry.scanText(contaminated.narrationScript).length > 0;
ok(caught, '反证有效：原始污染素材的语音稿确实能被封签扫描器命中');

console.log('\n== 4. 实际放行 10 组可用分数原样重排 ==');
const desk = assistant.desk;
// 干净流程：新助手实例，批准全部 10 组并签发
const flow = new BlindAssistant(DATA_DIR);
await flow.generate({ workers: 4 });
for (const c of flow.currentDispatch().candidates) flow.review(c.candidateId, 'approve', { by: '闸门脚本' });
const release = flow.issue({ by: '闸门脚本' });
ok(release.groupCount === 10, '签发放行恰好 10 组题', `groups=${release.groupCount}`);
const reordered = sortGroupsByScore(release.groups).map((g) => g.candidateId);
const issuedOrder = release.groups.map((g) => g.candidateId);
ok(JSON.stringify(reordered) === JSON.stringify(issuedOrder), '用模型分数对放行 10 组重排，顺序与签发顺序原样一致');
const scoresDesc = release.groups.every((g, i, arr) => i === 0 || arr[i - 1].score >= g.score);
ok(scoresDesc, '签发顺序即分数降序（同分按题材号兜底）');
const audience = flow.audienceFeed(release.releaseId);
ok(audience.groups.length === 10 && audience.groups.every((g) => !('review' in g) && !g.answer),
  '观众席只收到安全三渠道，不含馆员答案字段');

console.log('\n== 5. 撤回记忆：中途撤回 5 项后重跑，不得复活 ==');
const mem = new BlindAssistant(DATA_DIR);
const first = await mem.generate({ workers: 4 });
const withdrawn = first.candidates.slice(0, 5);
for (const c of withdrawn) mem.review(c.candidateId, 'withdraw', { by: '馆员', reason: '审核中途撤回' });
const second = await mem.generate({ workers: 4 });
const secondIds = new Set(second.candidates.map((c) => c.candidateId));
const revived = withdrawn.filter((c) => secondIds.has(c.candidateId));
ok(revived.length === 0, '手动撤回的 5 项在重跑新名单中全部缺席',
  `withdrawn=${withdrawn.map((c) => c.candidateId).join(',')}`);
ok(second.candidates.length === 10, '重跑后仍补齐 10 组候选（墓碑后顺延递补）', `count=${second.candidates.length}`);
const replacements = second.candidates.filter((c) => !first.candidates.some((f) => f.candidateId === c.candidateId));
ok(replacements.length === 5, '恰好由排名靠后的 5 个存活题材递补', `replacements=${replacements.length}`);
ok(mem.desk.tombstones.size === 5, '撤回墓碑持久保留 5 条', `tombstones=${mem.desk.tombstones.size}`);

console.log('\n== 6. 性能：四核扫 12 万记录 + 重算 10 组候选 ≤ 2 秒 ==');
const perfAssistant = new BlindAssistant(DATA_DIR);
perfAssistant.load();
const timings = [];
for (let run = 0; run < 3; run++) {
  const t = performance.now();
  const r = await perfAssistant.generate({ workers: 4 });
  const ms = performance.now() - t;
  timings.push(ms);
  ok(r.candidates.length === 10 && r.ingestion.total === 120_000, `第 ${run + 1} 次：12 万记录 → 10 组候选`,
    `wall=${ms.toFixed(0)}ms（管线 ${r.timing.pipelineMs}ms，扫描 ${r.scan.scanWallMs}ms，workers=${r.scan.workers}）`);
}
const minMs = Math.min(...timings);
ok(minMs < 2000, '最快一次端到端重算低于 2 秒预算', `min=${minMs.toFixed(0)}ms`);

console.log(`\n${failures.length === 0 ? '✅ 全部闸门通过' : `❌ ${failures.length} 项闸门失败`}`);
if (failures.length) {
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
