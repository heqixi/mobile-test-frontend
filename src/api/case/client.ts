/**
 * Case service 客户端（:4102）。
 */

import { CASE_BASE } from '../config.js';
import { createApi } from '../http.js';
import type { StepResult } from '../types.js';
import type {
  CaseDefinitionDto,
  CaseRunDto,
  CaseSummary,
  CompileCaseResponseDto,
  ConnectedCaseDetailDto,
  ConnectedCaseOutlineDto,
  ConnectedCaseSummaryDto,
  ConnectedCompiledBundleDto,
  ConnectorStatusDto,
  InstructionResultDto,
  RunMode,
} from '../../types/console.js';
import {
  caseRunToSession,
  resultToTestLoop,
  setStoredRunMode,
} from './mappers.js';

const caseApi = createApi(CASE_BASE);

function toStepResult(
  run: CaseRunDto,
  mtpResult: unknown,
  instructionResult?: InstructionResultDto,
  verdict?: string,
): StepResult {
  const last = run.stepResults[run.stepResults.length - 1];
  return {
    session: caseRunToSession(run),
    run,
    mtpResult,
    instructionResult,
    verdict: verdict ?? last?.verdict,
    testLoopStatus: resultToTestLoop(run, instructionResult),
  };
}

export const caseClient = {
  base: CASE_BASE,

  health: async () => {
    try {
      const h = await caseApi<{ ok: boolean }>('/health');
      return { ok: h.ok === true, url: CASE_BASE };
    } catch {
      return { ok: false, url: CASE_BASE };
    }
  },

  listCases: async () => {
    const cases = await caseApi<CaseSummary[]>('/api/cases');
    return { cases: Array.isArray(cases) ? cases : [] };
  },

  getCaseDefinition: async (caseId: string) => {
    return caseApi<CaseDefinitionDto>(
      `/api/cases/${encodeURIComponent(caseId)}`,
    );
  },

  /**
   * compile_instruction：缺省整案；传 stepOrder 则单步。
   */
  compileCase: async (
    caseId: string,
    body?: {
      stepOrder?: number;
      promptOverride?: string;
      promptOverrideByOrder?: Record<number, string>;
    },
  ) => {
    return caseApi<CompileCaseResponseDto>(
      `/api/cases/${encodeURIComponent(caseId)}/compile`,
      {
        method: 'POST',
        body: JSON.stringify(body ?? {}),
      },
    );
  },

  getCaseSteps: async (caseId: string) => {
    try {
      const def = await caseClient.getCaseDefinition(caseId);
      return {
        case: {
          steps: (def.steps ?? []).map((s) => ({
            order: s.order,
            content: s.intent,
            stepId: s.stepId,
          })),
        },
        definition: def,
      };
    } catch {
      return {
        case: { steps: [] as Array<{ order: number; content: string }> },
        definition: null as CaseDefinitionDto | null,
      };
    }
  },

  createSession: async (caseId?: string) => {
    if (!caseId) throw new Error('caseId required');
    const run = await caseApi<CaseRunDto>('/api/runs', {
      method: 'POST',
      body: JSON.stringify({ caseId }),
    });
    setStoredRunMode(run.runId, 'step');
    return { session: caseRunToSession(run), run };
  },

  getSession: async (sessionId: string) => {
    const run = await caseApi<CaseRunDto>(
      `/api/runs/${encodeURIComponent(sessionId)}`,
    );
    return { session: caseRunToSession(run), run };
  },

  setRunMode: async (sessionId: string, mode: RunMode) => {
    setStoredRunMode(sessionId, mode);
    const { session } = await caseClient.getSession(sessionId);
    return { session: { ...session, runMode: mode } };
  },

  stepNext: async (sessionId: string, prompt?: string) => {
    const body = prompt ? { promptOverride: prompt } : {};
    const data = await caseApi<{
      run: CaseRunDto;
      result: InstructionResultDto;
    }>(`/api/runs/${encodeURIComponent(sessionId)}/step/next`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return toStepResult(data.run, data.result, data.result);
  },

  stepRetry: async (sessionId: string, prompt?: string) => {
    const body = prompt ? { promptOverride: prompt } : {};
    const data = await caseApi<{
      run: CaseRunDto;
      result: InstructionResultDto;
    }>(`/api/runs/${encodeURIComponent(sessionId)}/step/retry`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return toStepResult(data.run, data.result, data.result);
  },

  stepSkip: async (sessionId: string, reason?: string) => {
    const run = await caseApi<CaseRunDto>(
      `/api/runs/${encodeURIComponent(sessionId)}/step/skip`,
      {
        method: 'POST',
        body: JSON.stringify(reason ? { reason } : {}),
      },
    );
    return toStepResult(run, { skipped: true }, undefined, 'skipped');
  },

  abortRun: async (runId: string) => {
    const run = await caseApi<CaseRunDto>(
      `/api/runs/${encodeURIComponent(runId)}/abort`,
      { method: 'POST', body: '{}' },
    );
    return toStepResult(run, { aborted: true }, undefined, 'aborted');
  },

  /** 阶段一后端无 approve */
  stepApprove: async (_sessionId: string, _stepId: string) => {
    throw new Error(
      '阶段一后端无 approve 流；请使用「单步执行 / step/next」',
    );
  },

  // ── DataConnector（外部用例库）────────────────────────────────

  connectorStatus: async () => {
    return caseApi<ConnectorStatusDto>('/api/connector');
  },

  connectorConnect: async (body?: { baseUrl?: string }) => {
    return caseApi<ConnectorStatusDto>('/api/connector/connect', {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    });
  },

  connectorDisconnect: async () => {
    return caseApi<ConnectorStatusDto>('/api/connector/disconnect', {
      method: 'POST',
      body: '{}',
    });
  },

  connectorList: async (opts?: { q?: string; path?: string }) => {
    const qs = new URLSearchParams();
    if (opts?.q) qs.set('q', opts.q);
    if (opts?.path) qs.set('path', opts.path);
    const suffix = qs.toString() ? `?${qs}` : '';
    return caseApi<ConnectedCaseSummaryDto[]>(`/api/connector/cases${suffix}`);
  },

  connectorOutline: async (caseId: string) => {
    return caseApi<ConnectedCaseOutlineDto>(
      `/api/connector/cases/${encodeURIComponent(caseId)}/outline`,
    );
  },

  connectorCase: async (caseId: string) => {
    return caseApi<ConnectedCaseDetailDto>(
      `/api/connector/cases/${encodeURIComponent(caseId)}`,
    );
  },

  connectorCompiled: async (caseId: string) => {
    return caseApi<ConnectedCompiledBundleDto | { empty: true }>(
      `/api/connector/cases/${encodeURIComponent(caseId)}/compiled`,
    );
  },

  /** 业务切步 + LLM 编译并落盘 */
  connectorCompile: async (caseId: string) => {
    return caseApi<ConnectedCompiledBundleDto>(
      `/api/connector/cases/${encodeURIComponent(caseId)}/compile`,
      { method: 'POST', body: '{}' },
    );
  },

  connectorSyncCompiled: async (
    caseId: string,
    bundle: ConnectedCompiledBundleDto,
  ) => {
    return caseApi<ConnectedCompiledBundleDto>(
      `/api/connector/cases/${encodeURIComponent(caseId)}/compiled`,
      { method: 'POST', body: JSON.stringify(bundle) },
    );
  },
};
