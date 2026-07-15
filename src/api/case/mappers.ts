/**
 * CaseRun → UI session / TestLoop 映射。
 */

import type {
  CaseRunDto,
  CaseStaticContext,
  InstructionResultDto,
  OrchestratorSession,
  RunMode,
  TestLoopStatus,
} from '../../types/console.js';

const runModeStore = new Map<string, RunMode>();

export function getStoredRunMode(runId: string): RunMode {
  return runModeStore.get(runId) ?? 'step';
}

export function setStoredRunMode(runId: string, mode: RunMode): void {
  runModeStore.set(runId, mode);
}

function mapRunStatus(
  status: CaseRunDto['status'],
): OrchestratorSession['status'] {
  switch (status) {
    case 'pending':
      return 'idle';
    case 'running':
      return 'running';
    case 'completed':
      return 'completed';
    case 'failed':
    case 'aborted':
      return 'failed';
    default:
      return 'idle';
  }
}

/** 将后端 CaseRun 映射为面板使用的 session 视图 */
export function caseRunToSession(run: CaseRunDto): OrchestratorSession {
  const runMode = getStoredRunMode(run.runId);
  const nextOrder = run.stepCursor + 1;
  return {
    sessionId: run.runId,
    caseId: run.caseId,
    currentStepId: run.activeEpisodeId
      ? `step-${nextOrder}`
      : run.stepCursor > 0
        ? `step-${run.stepCursor}`
        : `step-${nextOrder}`,
    stepCursor: run.stepCursor,
    runMode,
    status: mapRunStatus(run.status),
    awaitingApproval: false,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
  };
}

export function emptyContext(caseId: string): CaseStaticContext {
  return {
    version: '0.1',
    caseId,
    brainHints: [],
    steps: {},
    updatedAt: new Date().toISOString(),
  };
}

export function resultToTestLoop(
  run: CaseRunDto,
  result?: InstructionResultDto,
): TestLoopStatus {
  const last = run.stepResults[run.stepResults.length - 1];
  return {
    phase: result?.satisfied ? 'completed' : result ? 'failed' : run.status,
    reason: result?.reason ?? last?.reason,
    verdict: last?.verdict,
    sessionId: run.runId,
    caseId: run.caseId,
    stepOrder: last?.order,
    stepId: last?.stepId,
    judge: result
      ? { pass: result.satisfied, reason: result.reason }
      : undefined,
  };
}
