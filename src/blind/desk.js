// 盲展馆员审核台：当前派单 + 逐条批准/撤回 + 撤回墓碑（跨重跑记忆）+ 签发冻结。
// 与主看板的 AnswerStore/ReportBook 同一思路：内存、版本化、可审计，签发即冻结。
import { randomUUID } from 'node:crypto';
import { assertReleaseClean, toAudienceGroup } from './draft.js';

export class BlindDesk {
  constructor() {
    this.dispatch = null; // 最近一次派出的候选题组
    this.dispatchHistory = []; // 历次派单摘要
    this.decisions = new Map(); // candidateId -> {decision, at, by}
    this.tombstones = new Map(); // candidateId -> {candidateId, themeId, at, by, dispatchId, reason}
    this.withdrawLog = [];
    this.releases = new Map();
    this.releaseSeq = 0;
  }

  reset() {
    this.dispatch = null;
    this.dispatchHistory = [];
    this.decisions.clear();
    this.tombstones.clear();
    this.withdrawLog = [];
    this.releases.clear();
    this.releaseSeq = 0;
  }

  tombstoneIds() {
    return new Set(this.tombstones.keys());
  }

  // 新派单落库：候选项状态以既有决定叠加（同一稳定 candidateId 的批准可延续）。
  commitDispatch(dispatch) {
    this.dispatch = dispatch;
    this.dispatchHistory.push({
      dispatchId: dispatch.dispatchId,
      generatedAt: dispatch.generatedAt,
      candidateIds: dispatch.candidates.map((c) => c.candidateId),
      wallMs: dispatch.timing?.totalMs ?? null,
    });
    if (this.dispatchHistory.length > 20) this.dispatchHistory.shift();
    return this.dispatchView();
  }

  candidateById(candidateId) {
    return this.dispatch?.candidates.find((c) => c.candidateId === candidateId) || null;
  }

  decisionOf(candidateId) {
    return this.decisions.get(candidateId)?.status || 'pending';
  }

  // 逐条审核：approve/approved 视为批准，withdraw/withdrawn 视为撤回。
  // 撤回立即写入墓碑，之后任何重跑都不得再派出该题。
  decide(candidateId, decision, { by = '馆员', reason = '' } = {}) {
    const candidate = this.candidateById(candidateId);
    if (!candidate) {
      const err = new Error(`当前派单中没有候选项: ${candidateId}`);
      err.code = 'CANDIDATE_NOT_FOUND';
      throw err;
    }
    const action = decision === 'approved' ? 'approve'
      : decision === 'withdrawn' ? 'withdraw'
      : decision;
    if (action !== 'approve' && action !== 'withdraw') {
      throw new Error(`未知审核决定: ${decision}`);
    }
    const status = action === 'approve' ? 'approved' : 'withdrawn';
    const at = new Date().toISOString();
    this.decisions.set(candidateId, { action, status, at, by });
    if (action === 'withdraw') {
      const tomb = {
        candidateId,
        themeId: candidate.themeId,
        at,
        by,
        reason: reason || '馆员手动撤回',
        dispatchId: this.dispatch.dispatchId,
      };
      this.tombstones.set(candidateId, tomb);
      this.withdrawLog.push(tomb);
    }
    return this.candidateView(candidate);
  }

  candidateView(c) {
    return { ...c, decision: this.decisionOf(c.candidateId), decisionAt: this.decisions.get(c.candidateId)?.at ?? null };
  }

  dispatchView() {
    if (!this.dispatch) return null;
    const candidates = this.dispatch.candidates.map((c) => this.candidateView(c));
    const counts = { pending: 0, approved: 0, withdrawn: 0 };
    for (const c of candidates) counts[c.decision] += 1;
    return {
      ...this.dispatch,
      candidates,
      reviewCounts: counts,
      tombstoneCount: this.tombstones.size,
      tombstones: [...this.tombstones.values()],
    };
  }

  // 签发：只有当前派单中 decision=approved 的候选能进入发布；顺序保持模型分数序。
  issue({ by = '馆员', registry } = {}) {
    if (!this.dispatch) {
      const err = new Error('尚未派出候选题，无法签发');
      err.code = 'NO_DISPATCH';
      throw err;
    }
    const approved = this.dispatch.candidates.filter((c) => this.decisionOf(c.candidateId) === 'approved');
    if (approved.length === 0) {
      const err = new Error('没有已批准的候选，禁止签发到观众席');
      err.code = 'NO_APPROVED';
      throw err;
    }
    if (registry) assertReleaseClean(approved, registry);
    this.releaseSeq += 1;
    const releaseId = `BR-${String(this.releaseSeq).padStart(4, '0')}`;
    const issuedAt = new Date().toISOString();
    const groups = approved.map((c) => ({
      ...c,
      issuedAt,
      decision: 'approved',
      // 签发时再钉一次分数与顺序，供“拿分数原样重排”核对
      releaseOrder: c.groupNo,
    }));
    const release = {
      releaseId,
      issuedAt,
      by,
      dispatchId: this.dispatch.dispatchId,
      modelVersion: this.dispatch.modelVersion,
      scoreBasis: this.dispatch.scores.map((s) => ({ themeId: s.themeId, score: s.score })),
      groupCount: groups.length,
      groups,
    };
    this.releases.set(releaseId, release);
    return release;
  }

  listReleases() {
    return [...this.releases.values()].map((r) => ({
      releaseId: r.releaseId,
      issuedAt: r.issuedAt,
      by: r.by,
      dispatchId: r.dispatchId,
      groupCount: r.groupCount,
    }));
  }

  getRelease(releaseId) {
    return this.releases.get(releaseId) || null;
  }

  latestRelease() {
    const list = [...this.releases.values()];
    return list.length ? list[list.length - 1] : null;
  }

  // 观众席：只返回安全三渠道，剥离答案与相似藏品证据。
  audienceFeed(releaseId = null) {
    const release = releaseId ? this.getRelease(releaseId) : this.latestRelease();
    if (!release) return { releaseId: null, groups: [] };
    return {
      releaseId: release.releaseId,
      issuedAt: release.issuedAt,
      groupCount: release.groupCount,
      groups: release.groups.map(toAudienceGroup),
    };
  }

  newDispatchId() {
    return `BD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 8)}`;
  }
}
