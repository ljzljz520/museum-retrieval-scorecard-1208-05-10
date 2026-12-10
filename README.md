# 五馆检索服务评测看板

对五家馆（故宫博物院、上海博物馆、南京博物院、陕西历史博物馆、湖南博物院）的检索服务做跑分评测：导入固定试卷后既可逐条独查、也可混批评测；看板从各馆总成绩一路下钻到每一个原始问句，清楚标出**答对 / 无匹配 / 缺答**。

纯 Node.js 标准库实现，零依赖，`node >= 20` 即可运行。

## 快速开始

```bash
npm start        # 启动看板 http://localhost:8080
npm run demo     # 命令行端到端演示（含补交场景）
npm test         # 全部测试（含 200 万条重放性能与盲展 14 个用例）
npm run bench    # 双核 200 万条答项重放基准
npm run matrix   # 打印模型在试卷×各馆上的判定矩阵
npm run blind:gen   # （重新）生成盲展确定性数据与串行基准到 data/blind
npm run blind:gate  # 盲展六段验收闸门（封签/0.0003/防串批/重排/撤回记忆/2 秒）
```

看板操作顺序：**导入固定试卷 → 运行评测（混批实跑）→ 看数/下钻 → 签发成绩单**。页签含：看板、**盲展出题**、逐条独查、混批评测、成绩单、提交日志。

“盲展出题”页签操作顺序：**重算候选（扫 12 万作答、出 10 组）→ 预览题面/配图/试听语音并逐条批准或撤回 → 签发（只有批准项进入观众席）→ 在观众席查看已发题组**；页内另有“串行基准比对”和“安全闸门自检”两个按钮。

## 项目自带

- **检索模型**：确定性 BM25（`src/model.js`），中文按单字+二元组切分，每 (查询, 馆) 独立打分，与批次组成无关。
- **固定试卷**：`data/questions.json`（20 题），`data/answer_key.json` 为人工核准的标准应答表（每 题×馆 给出正确藏号；空数组表示该馆无正确藏品）。
- **各馆馆藏**：`data/collections/*.json`，每馆 12 件藏品，共 60 件。

## 判定规则

- 命中线：**榜首候选（top-1）落在标准应答表内**即答对。
- 无匹配：已作答但榜首不在应答表（含该馆无正确藏品的题）。
- 缺答：未提交（absent）或提交空候选（empty）。**缺答照样占分母**，每馆分母恒为 20 题、整卷 100 题。

## 关键设计与需求对照

| 需求 | 实现 | 验证 |
| --- | --- | --- |
| 混批一致性 ≤0.0003 | 同一题号不同馆打乱同批（`src/consistency.js`），逐项独立打分，天然批次无关 | `test/consistency.test.js` |
| 分数当次实跑推断，不走缓存 | 每次请求都从事件日志全量回算；API 一律 `Cache-Control: no-store`，返回 `computedAt` | `test/scoring.test.js`、`test/api.test.js` |
| 命中数与应答表一一吻合 | `reconcileSummary` 独立重数逐格复核；空答/未交计入分母 | `test/scoring.test.js` |
| 补交/撤候选/乱序回传 | 版本化答题存储（`src/store.js`）：只接受更高版本，过期(stale)/重复(duplicate)回传入审计日志 | `test/resubmit.test.js` |
| 评分表/下钻/导出同一答题版本 | 三者均按 `stateSeq` 钉住同一版本快照；成绩单签发即冻结 | `test/resubmit.test.js` |
| 全量回算核对两套结果 | `reconcileReport` 按成绩单钉住的 stateSeq 重放事件流逐格比对 | `test/resubmit.test.js`、`scripts/demo.js` |
| 至少一题因候选撤回跨命中线 | 陕西馆 Q11：仿品 SXB-0010 居首(无匹配) → 注销撤藏 → 真品 SXB-0011 登顶(答对) | `test/resubmit.test.js` |
| 原成绩单仍可取回 | 成绩单不可变，`GET /api/reports/:id` 永久可取，CSV/JSON 可导出 | `test/api.test.js` |
| 双核 2 秒重放 200 万条 | 2 个 worker 分片重放 + 合并构建完整分层图（`scripts/bench.js`） | `test/replay_perf.test.js` |
| 分馆筛选关严 | 服务端按馆过滤，候选藏号只含所选馆；前端同步锁定 | `test/filter.test.js`、`test/api.test.js` |

## 补交场景（内置剧本）

`POST /api/demo/resubmit`（或 `npm run demo`）依次执行：

1. 陕西馆注销现代仿品 `SXB-0010`（馆藏版本 v1→v2）；
2. 对 Q11 重新实跑推断并补交 v2（候选中撤掉仿品）；
3. 早一批答案**乱序回传**：99 条重复 + 1 条过期（Q11 的 v1）被拒，被暂扣的 `HNB|Q20` 补位成功；
4. 补交前后两套结果分别全量回算核对，原成绩单 R-0001 仍可取回。

## 盲展出题助手

在五馆看板内嵌入“盲展出题”助手，闭环为：**从观众历史作答找相似藏品 → 盲展模型给当下仍可公开的题材打分 → 自动拟出 10 组候选题送审 → 馆员直接预览题面、配图与可试听说明，逐条“批准/撤回” → 签发时只有批过的候选才准发到观众席**。

- **确定性数据**（种子 `20261210`，`npm run blind:gen` 可复现）：`data/blind/history.jsonl`（12 万份作答，22.6MB）、`materials.json`（120 条素材，旧题与本轮答案故意混杂）、`sealed_banned.json`（**40 件人工封签禁用样本**，每馆 8 件）、`themes.json`（22 个题材：20 个存活 + 2 个闭馆剔除）、`baseline_scores.json`（串行评测基准）。
- **后端 `src/blind/`**：`catalog.js`（题材目录、封签藏号、常量）、`fixtures.js`/`rng.js`（确定性夹具与 PRNG）、`seals.js`（封签台账、三渠道文本扫描、出题前素材剔除）、`ingest.js`（按馆物理分桶、空查询/显式撤回丢弃、污染队列构造）、`scan_core.js`（累加与打分，串行/并行共用同一核心，`round6`）、`scanner.js`/`scan_worker.js`（4 worker 分片、顺序无关合并）、`draft.js`（只由人工安全线索组装题面、拟稿与签发两次硬扫描、观众视图剥答案）、`svg.js`（无任何文字节点的抽象配图）、`audio.js`（确定性五声音阶 16-bit PCM WAV，音频本身不含文本）、`desk.js`（审核状态机 + `BC-<themeId>` 稳定墓碑 + 签发冻结）、`pipeline.js`（编排、两路归并与顺序指纹）、`assistant.js`（HTTP/CLI/测试共用门面）。
- **前端 `public/blind.js`**（原生 ES module，无构建）：候选卡片含题面、线索、SVG 配图、`<audio>` 试听与 `speechSynthesis` 中文朗读、可展开文稿、馆员专用参考答案/相似藏品折叠区、批准/撤回按钮；签发记录与观众席两栏；监听主看板 `wuguan:reset` 事件同步清空。

### 验收闸门对照

| 硬性验收点 | 实现方式 | 验证证据 |
| --- | --- | --- |
| 存活题材分数与串行基准误差 ≤ 0.0003 | 串行基准与四核并行共用 `scan_core`；三向比对（串行 ↔ 并行 ↔ 落盘基准），全序排序 `score desc, themeId asc` | `npm run blind:gate` 第 1 段实测 maxDiff=0；`test/blind_gate.test.js`、`test/blind_api.test.js` |
| 实际放行 10 组能拿这组分数原样重排 | 签发冻结 `scoreBasis` 与 `releaseOrder`；签发序即分数序 | gate 第 4 段；`test/blind_gate.test.js`“签发…”用例 |
| 防串批：撤回条目+空查询掺进另一家馆队列、两路返回顺序对调 | 记录按 `inst` 严格物理分桶；相似路/打分路按键归并，归并指纹只依赖内容；污染演练注入 SHG 12 条并 `swapRouteOrder` | gate 第 2 段名单与分数 deep-equal、指纹一致；`test/blind_gate.test.js`“防串批” |
| 40 件封签样本在题面/配图/语音三处均不泄漏答案 | 出题前按封签藏号与答案词剔除 80 条脏素材（40 藏号 × 2 条）；候选三渠道仅由安全线索撰写；拟稿后与签发前各跑一次 `scanCandidates` 硬闸门；SVG 无文字、WAV 无文本元数据；另用污染原稿做阳性反证 | gate 第 3 段 hits=0、svgHits=0、wavHits=0 且反证命中；`test/blind_gate.test.js`“防泄题”、`test/blind_api.test.js` 资产扫描 |
| 四核扫 12 万记录 + 重算 10 组 ≤ 2 秒 | `worker_threads` 4 分片并行，实测端到端约 0.30 秒（含 worker 启动与 BM25） | gate 第 6 段连跑 3 次（min=299ms）；`test/blind_perf.test.js` 两次均 <2000ms |
| 审核中途撤回 5 项后重跑不得复活 | 稳定候选 ID `BC-<themeId>` 即墓碑键，重跑时硬过滤；10 组名额由排名池顺延递补 | gate 第 5 段：撤回前五名后新名单=原排名 6–15，恰好 5 个递补、墓碑持久；`test/blind_gate.test.js`、`test/blind_api.test.js` |
| 签发时只有批过的候选发到观众席 | `approve/withdraw` 归一为 `approved/withdrawn/pending`；`issue` 仅取 approved，零批准返回 409；观众席 `toAudienceGroup` 剥除全部 `review` 答案字段 | `test/blind_api.test.js` 全链路（含 404/409 错误码） |

### 盲展相关命令

```bash
npm run blind:gen     # 生成 data/blind 全部确定性数据 + baseline_scores.json
npm run blind:gate    # 六段闸门 CLI（台账/基准/防串批/防泄题/重排/撤回记忆/性能），失败退出码 1
node scripts/blind-gate.js
```

## API 一览

```
POST /api/exam/import        导入固定试卷（项目自带）
POST /api/evaluate           混批实跑整卷评测并落库
GET  /api/query?inst=&qid=   逐条独查（当次实跑）
POST /api/batch              混批推断
POST /api/consistency        混批 vs 独查一致性校验
GET  /api/results?at=seq     评分表（每次全量回算）
GET  /api/results/detail     下钻明细（inst/qid/status 过滤，分馆关严）
GET  /api/results/hierarchy  分层图数据（总卷→馆→题，完整不截断）
POST /api/demo/resubmit      重演补交场景
POST /api/reports            签发成绩单（冻结当前版本快照）
GET  /api/reports/:id        取回成绩单（永久可取）
GET  /api/reports/:id/export?format=csv|json
POST /api/reconcile          全量回算核对某份成绩单
GET  /api/state              提交日志（含 stale/duplicate 判定）
POST /api/reset              重置（同时清空盲展审核台）

# ---------- 盲展出题助手 ----------
GET  /api/blind/overview            计数/封签台账/审核台摘要/签发记录
POST /api/blind/generate             扫 12 万作答并派出 10 组候选（body 可带 limit/workers/
                                     swapRouteOrder/routeOrder/injectedQueues 等演练参数）
GET  /api/blind/dispatch            当前派单视图（每条 decision + reviewCounts + 墓碑）
POST /api/blind/review               {candidateId, decision: approve|withdraw}（兼容 approved|withdrawn）
POST /api/blind/approve              便捷批准 {candidateId,by?}
POST /api/blind/withdraw             便捷撤回 {candidateId,by?,reason?}（写入持久墓碑）
POST /api/blind/review/bulk          {actions:[{candidateId,decision}]} 批量审核
POST /api/blind/issue                签发：仅冻结已批准候选；零批准/无派单返回 409
GET  /api/blind/releases             签发记录列表
GET  /api/blind/releases/:id         签发单全文（含馆员参考答案）
GET  /api/blind/audience?releaseId=  观众席安全视图（剥除答案；缺省取最新签发）
POST /api/blind/verify-baseline      串行 vs 并行 vs 落盘基准三向比对（容差 0.0003）
GET  /api/blind/leak-check          当前派单三渠道封签泄漏扫描
POST /api/blind/self-check           一站式自检（台账+基准+污染对调等价+零泄漏）
GET  /api/blind/image/:themeId.svg   无文字抽象配图（image/svg+xml）
GET  /api/blind/audio/:candidateId.wav  确定性试听说明音频（audio/wav，16-bit PCM）
```

## 性能

`npm run bench`：2 个 worker（双核）并行重放 200 万条答项事件（40 万题 × 5 版本，含乱序与重复回传），合并后构建完整分层图负载（5 馆弧 + 40 万题弧）。本机实测端到端约 0.9–1.4 秒，预算 2 秒。看板前端在数据量大时按馆聚合渲染、逐层下钻，固定试卷规模下完整渲染每题弧段。
