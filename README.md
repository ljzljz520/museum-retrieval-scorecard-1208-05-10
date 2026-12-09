# 五馆检索服务评测看板

对五家馆（故宫博物院、上海博物馆、南京博物院、陕西历史博物馆、湖南博物院）的检索服务做跑分评测：导入固定试卷后既可逐条独查、也可混批评测；看板从各馆总成绩一路下钻到每一个原始问句，清楚标出**答对 / 无匹配 / 缺答**。

纯 Node.js 标准库实现，零依赖，`node >= 20` 即可运行。

## 快速开始

```bash
npm start        # 启动看板 http://localhost:8080
npm run demo     # 命令行端到端演示（含补交场景）
npm test         # 全部测试（含 200 万条重放性能测试）
npm run bench    # 双核 200 万条答项重放基准
npm run matrix   # 打印模型在试卷×各馆上的判定矩阵
```

看板操作顺序：**导入固定试卷 → 运行评测（混批实跑）→ 看数/下钻 → 签发成绩单**。页签含：看板、逐条独查、混批评测、成绩单、提交日志。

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
POST /api/reset              重置
```

## 性能

`npm run bench`：2 个 worker（双核）并行重放 200 万条答项事件（40 万题 × 5 版本，含乱序与重复回传），合并后构建完整分层图负载（5 馆弧 + 40 万题弧）。本机实测端到端约 0.9–1.4 秒，预算 2 秒。看板前端在数据量大时按馆聚合渲染、逐层下钻，固定试卷规模下完整渲染每题弧段。
