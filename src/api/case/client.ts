/**
 * Case service 客户端（:4102）。
 */

import { CASE_BASE, LIBRARY_BASE } from '../config.js';
import { createApi } from '../http.js';
import type { StepResult } from '../types.js';
import type {
  CaseDefinitionDto,
  CaseRunDto,
  CaseSummary,
  CompileCaseResponseDto,
  CompileProgressEventDto,
  ConnectedCaseDetailDto,
  ConnectedCaseOutlineDto,
  ConnectedCaseSummaryDto,
  ConnectedCompiledBundleDto,
  CaseSpaceBindingsExportDto,
  CaseSpaceBindingsRecordDto,
  ConnectorStatusDto,
  InstructionResultDto,
  LibraryCaseRunResultInputDto,
  LibraryRunReportDto,
  LibraryRunReportSummaryItemDto,
  LibraryRunReportWritebackResponseDto,
  LibraryRunSessionDto,
  LibraryRunSessionCaseItemDto,
  LibraryRunSessionSummaryItemDto,
  RunMode,
} from '../../types/console.js';
import {
  caseRunToSession,
  resultToTestLoop,
  setStoredRunMode,
} from './mappers.js';

const caseApi = createApi(CASE_BASE);

async function libraryRequest<T>(
  libraryBase: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const base = (libraryBase || LIBRARY_BASE).replace(/\/$/, '');
  const res = await fetch(`${base}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body != null ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text.trim() ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(
      (data as { error?: string; message?: string }).error ??
        (data as { message?: string }).message ??
        `HTTP ${res.status}`,
    );
  }
  return data as T;
}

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

  /** 重排用例并回写业务源（CSV 行序） */
  connectorReorderCases: async (caseIds: string[]) => {
    return caseApi<ConnectedCaseSummaryDto[]>(
      '/api/connector/cases/reorder',
      {
        method: 'POST',
        body: JSON.stringify({ caseIds }),
      },
    );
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

  /** 业务切步 + LLM 编译并落盘（整包返回，无进度） */
  connectorCompile: async (caseId: string) => {
    return caseApi<ConnectedCompiledBundleDto>(
      `/api/connector/cases/${encodeURIComponent(caseId)}/compile`,
      { method: 'POST', body: '{}' },
    );
  },

  /**
   * 流式编译：逐步回调进度；返回最终 bundle。
   */
  connectorCompileStream: async (
    caseId: string,
    onEvent: (event: CompileProgressEventDto) => void,
  ): Promise<ConnectedCompiledBundleDto> => {
    const res = await fetch(
      `${CASE_BASE}/api/connector/cases/${encodeURIComponent(caseId)}/compile?stream=1`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/x-ndjson',
          'Content-Type': 'application/json',
        },
        body: '{}',
      },
    );
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`${res.status} compile stream: ${text}`);
    }
    if (!res.body) {
      throw new Error('compile stream: empty body');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalBundle: ConnectedCompiledBundleDto | null = null;
    let streamError: string | null = null;

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const event = JSON.parse(trimmed) as CompileProgressEventDto;
      onEvent(event);
      if (event.type === 'done') {
        finalBundle = event.bundle;
      }
      if (event.type === 'error') {
        streamError = event.message || event.code || 'compile failed';
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) handleLine(line);
    }
    if (buffer.trim()) handleLine(buffer);

    if (streamError) {
      throw new Error(streamError);
    }
    if (!finalBundle) {
      throw new Error('compile stream ended without done');
    }
    return finalBundle;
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

  connectorListReports: async () => {
    return caseApi<LibraryRunReportSummaryItemDto[]>('/api/connector/reports');
  },

  connectorGetReport: async (reportId: string) => {
    return caseApi<LibraryRunReportDto>(
      `/api/connector/reports/${encodeURIComponent(reportId)}`,
    );
  },

  connectorSaveReport: async (body: {
    groupName?: string;
    groupDescription?: string;
    deviceType?: string;
    cases: LibraryCaseRunResultInputDto[];
    reportId?: string;
    createdAt?: string;
    sessionId?: string;
  }) => {
    return caseApi<LibraryRunReportDto>('/api/connector/reports', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  connectorWritebackReport: async (
    reportId: string,
    body?: { caseIds?: string[] },
  ) => {
    return caseApi<LibraryRunReportWritebackResponseDto>(
      `/api/connector/reports/${encodeURIComponent(reportId)}/writeback`,
      { method: 'POST', body: JSON.stringify(body ?? {}) },
    );
  },

  /** Run Session API（直连用例库 :4103） */
  listRunSessions: (libraryBase?: string) =>
    libraryRequest<LibraryRunSessionSummaryItemDto[]>(
      libraryBase ?? LIBRARY_BASE,
      'GET',
      '/api/library/run-sessions',
    ),

  getRunSession: (sessionId: string, libraryBase?: string) =>
    libraryRequest<LibraryRunSessionDto>(
      libraryBase ?? LIBRARY_BASE,
      'GET',
      `/api/library/run-sessions/${encodeURIComponent(sessionId)}`,
    ),

  createRunSession: (
    body: {
      caseIds: string[];
      titles?: Record<string, string>;
      groupName?: string;
      groupDescription?: string;
    },
    libraryBase?: string,
  ) =>
    libraryRequest<LibraryRunSessionDto>(
      libraryBase ?? LIBRARY_BASE,
      'POST',
      '/api/library/run-sessions',
      body,
    ),

  patchRunSession: (
    sessionId: string,
    body: {
      status?: LibraryRunSessionDto['status'];
      cursorCaseId?: string | null;
      reportId?: string | null;
      runtimeTrail?: LibraryRunSessionDto['runtimeTrail'] | null;
      cases?: Array<{
        caseId: string;
        status?: LibraryRunSessionCaseItemDto['status'];
        title?: string;
        result?: LibraryCaseRunResultInputDto;
      }>;
      appendCases?: Array<{ caseId: string; title?: string }>;
    },
    libraryBase?: string,
  ) =>
    libraryRequest<LibraryRunSessionDto>(
      libraryBase ?? LIBRARY_BASE,
      'PATCH',
      `/api/library/run-sessions/${encodeURIComponent(sessionId)}`,
      body,
    ),

  /** Space featureBindings：直连用例库 :4103 */
  getSpaceBindings: (caseId: string, libraryBase?: string) =>
    libraryRequest<CaseSpaceBindingsRecordDto | { empty: true }>(
      libraryBase ?? LIBRARY_BASE,
      'GET',
      `/api/library/cases/${encodeURIComponent(caseId)}/space-bindings`,
    ),

  putSpaceBindings: (
    caseId: string,
    record: CaseSpaceBindingsRecordDto,
    libraryBase?: string,
  ) =>
    libraryRequest<CaseSpaceBindingsRecordDto>(
      libraryBase ?? LIBRARY_BASE,
      'PUT',
      `/api/library/cases/${encodeURIComponent(caseId)}/space-bindings`,
      record,
    ),

  putSpaceBindingsExport: (
    exportBundle: CaseSpaceBindingsExportDto,
    libraryBase?: string,
  ) =>
    libraryRequest<{ saved: number; caseIds: string[] }>(
      libraryBase ?? LIBRARY_BASE,
      'PUT',
      '/api/library/space-bindings',
      exportBundle,
    ),
};
