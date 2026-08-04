import { useCallback, useEffect, useRef, useState } from 'react';
import { agentClient } from '../api/agent/client';
import { caseClient } from '../api/case/client';
import { LIBRARY_BASE, GOAL_SPACE_BASE } from '../api/config';
import { executorClient } from '../api/executor/client';
import {
  createGoalSpaceClient,
  type GoalSpaceSummaryDto,
} from '../api/goal-space/client';
import { healthClient } from '../api/health';
import { stubClient } from '../api/stubs';
import {
  applyVisualEvidenceSseBind,
  enrichInstructionForRun,
  findNextInstruction,
  markPreviousEvidenceFalsePositive,
  promoteEvidenceAsCaseTail,
  promotePreviousEvidenceOnSuccessorSuccess,
} from '../lib/evidence-chain';
import { createBlankInstruction } from '../panels/case/InstructionFormattedList';
import type { RightPanelView } from '../panels/shell';
import type {
  AgentChatMessage,
  AgentHealthDto,
  AgentInstructionEntry,
  AgentInstructionRunState,
  AgentLoopEventDto,
  CaseDefinitionDto,
  CaseRunDto,
  CaseStaticContext,
  CaseSummary,
  CompileCaseItemDto,
  ConnectedCaseDetailDto,
  ConnectedCaseOutlineDto,
  ConnectedCaseSummaryDto,
  ConnectedCompiledBundleDto,
  CompileProgressState,
  ConnectorStatusDto,
  InstructionDto,
  InstructionResultDto,
  LibraryCaseRunResultInputDto,
  LibraryRunReportDto,
  LibraryRunReportSummaryItemDto,
  LibraryRunSessionDto,
  LibraryRunSessionSummaryItemDto,
  MidsceneTestStatus,
  OrchestratorSession,
  RunMode,
  TestLoopStatus,
} from '../types/console';

export type { RightPanelView };

/** 同 thinkingId 增量合并；流式展开，ended 后折叠 */
function applyThinkingEvent(
  prev: AgentChatMessage[],
  event: AgentLoopEventDto,
): AgentChatMessage[] {
  const thinkingId =
    event.thinkingId ??
    `think-${event.episodeId.slice(0, 8)}-${event.round ?? 0}`;
  const phase = event.phase ?? 'delta';
  const streaming = phase !== 'ended';
  const idx = prev.findIndex(
    (m) => m.role === 'thinking' && m.thinkingId === thinkingId,
  );

  if (idx < 0 || phase === 'started') {
    // started 若已有同 id 则重置；否则新建
    const base = eventToChatMessage(event);
    if (idx >= 0 && phase === 'started') {
      const next = [...prev];
      next[idx] = {
        ...base,
        text: event.text ?? '',
        thinkingStreaming: true,
        collapsedByDefault: false,
      };
      return next;
    }
    return [...prev, base];
  }

  const cur = prev[idx];
  let text = cur.text;
  if (phase === 'delta' && event.text) {
    text = `${cur.text}${event.text}`;
  } else if (phase === 'ended' && event.text) {
    // ended 带全文则覆盖；否则保留已累加
    text = event.text;
  }
  const next = [...prev];
  next[idx] = {
    ...cur,
    at: event.at ?? cur.at,
    text,
    thinkingStreaming: streaming,
    collapsedByDefault: !streaming,
  };
  return next;
}

function eventToChatMessage(event: AgentLoopEventDto): AgentChatMessage {
  const id = `${event.type}-${event.at}-${Math.random().toString(36).slice(2, 7)}`;
  const long = (t: string) => t.length > 280;
  switch (event.type) {
    case 'episode.started':
      return {
        id,
        role: 'system',
        at: event.at,
        streamId: event.streamId,
        eventType: event.type,
        text: `开始 Episode · ${event.expectationPreview ?? event.instructionId.slice(0, 8)}`,
      };
    case 'turn.user': {
      const text = event.text ?? '';
      return {
        id,
        role: 'user',
        at: event.at,
        streamId: event.streamId,
        eventType: event.type,
        text: `[plan] ${text}`,
        collapsedByDefault: long(text),
      };
    }
    case 'turn.thinking': {
      const thinkingId =
        event.thinkingId ??
        `think-${event.episodeId.slice(0, 8)}-${event.round ?? 0}`;
      const streaming = event.phase !== 'ended';
      return {
        id: `thinking-${thinkingId}`,
        role: 'thinking',
        at: event.at,
        streamId: event.streamId,
        eventType: event.type,
        thinkingId,
        thinkingStreaming: streaming,
        text: event.text ?? '',
        collapsedByDefault: !streaming,
      };
    }
    case 'turn.plan':
      return {
        id,
        role: 'agent',
        at: event.at,
        streamId: event.streamId,
        eventType: event.type,
        verdict:
          event.strategy === 'pass'
            ? 'passed'
            : event.strategy === 'fail' || event.strategy === 'illegal'
              ? 'failed'
              : undefined,
        text: [
          `Plan: ${event.strategy ?? '?'}`,
          event.command ? `command: ${event.command}` : undefined,
          event.evidence ? `evidence: ${event.evidence}` : undefined,
        ]
          .filter(Boolean)
          .join('\n'),
        collapsedByDefault: long(event.evidence ?? ''),
      };
    case 'turn.playground_run':
      return {
        id,
        role: 'tool',
        at: event.at,
        streamId: event.streamId,
        eventType: event.type,
        text: `Playground 执行: ${event.command ?? ''}\nrequestId: ${event.requestId ?? ''}`,
      };
    case 'turn.tool_result':
      return {
        id,
        role: 'tool',
        at: event.at,
        streamId: event.streamId,
        eventType: event.type,
        verdict: event.ok ? 'passed' : 'failed',
        text: [
          `Midscene ${event.ok ? 'OK' : 'FAIL'}${event.durationMs != null ? ` · ${event.durationMs}ms` : ''}`,
          event.command ? `command: ${event.command}` : undefined,
          event.error ? `error: ${event.error}` : undefined,
          event.resultPreview ? `result: ${event.resultPreview}` : undefined,
        ]
          .filter(Boolean)
          .join('\n'),
      };
    case 'turn.visual_evidence':
      return {
        id,
        role: 'system',
        at: event.at,
        streamId: event.streamId,
        eventType: event.type,
        verdict:
          event.bindAsGolden || event.bindAsCandidate ? 'passed' : undefined,
        text: [
          'Visual Evidence',
          event.bindAsGolden
            ? 'Plan pass 截图已直接升为 Golden（末步，无需下游验证）'
            : event.bindAsCandidate
              ? 'Plan pass 截图已绑定为 candidate（待下游 Instruction 验证后升 Golden）'
            : event.regions?.length
              ? event.regions
                  .map(
                    (r) =>
                      `· ${r.label} (${r.locateOk ? 'ok' : 'miss'}): ${r.phrase}`,
                  )
                  .join('\n')
              : '· 截图（未绑定）',
          event.imageHttpUrl
            ? `HTTP: ${event.imageHttpUrl}`
            : event.fileUrl || event.localPath
              ? `本地文件: ${event.fileUrl ?? event.localPath}`
              : undefined,
        ]
          .filter(Boolean)
          .join('\n'),
        imageUrl:
          event.annotatedDataUrl ??
          event.screenshotDataUrl ??
          event.imageHttpUrl,
        fileUrl: event.fileUrl,
        localPath: event.localPath,
        collapsedByDefault: false,
      };
    case 'episode.completed':
      return {
        id,
        role: 'system',
        at: event.at,
        streamId: event.streamId,
        eventType: event.type,
        verdict: 'passed',
        text: `完成 · ${event.reason ?? 'satisfied'}`,
      };
    case 'episode.failed':
      return {
        id,
        role: 'system',
        at: event.at,
        streamId: event.streamId,
        eventType: event.type,
        verdict: 'failed',
        text: `失败 · ${event.reason ?? 'failed'}`,
      };
    case 'episode.aborted':
      return {
        id,
        role: 'system',
        at: event.at,
        streamId: event.streamId,
        eventType: event.type,
        verdict: 'aborted',
        text: `已停止 · ${event.reason ?? 'aborted'}`,
      };
    default:
      return {
        id,
        role: 'system',
        at: event.at,
        streamId: event.streamId,
        eventType: String(event.type),
        text: JSON.stringify(event),
        collapsedByDefault: true,
      };
  }
}

/**
 * 编排 hook：Case 编译可视化 + Agent Instruction 工作区（分域）。
 */
export function useOrchestrator() {
  const [rightPanelView, setRightPanelView] =
    useState<RightPanelView>('case');
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [session, setSession] = useState<OrchestratorSession | null>(null);
  const [caseRun, setCaseRun] = useState<CaseRunDto | null>(null);
  const [caseDefinition, setCaseDefinition] =
    useState<CaseDefinitionDto | null>(null);
  const [compiledItems, setCompiledItems] = useState<CompileCaseItemDto[]>(
    [],
  );
  const [selectedStepOrder, setSelectedStepOrder] = useState<number | null>(
    null,
  );
  const [lastInstructionResult, setLastInstructionResult] =
    useState<InstructionResultDto | null>(null);
  const [context, setContext] = useState<CaseStaticContext | null>(null);
  const [steps, setSteps] = useState<
    Array<{ order: number; content: string; stepId?: string }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [caseOk, setCaseOk] = useState<boolean | null>(null);
  const [agentOk, setAgentOk] = useState<boolean | null>(null);
  const [agentHealth, setAgentHealth] = useState<AgentHealthDto | null>(null);
  const [executorOk, setExecutorOk] = useState<boolean | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [playgroundOk, setPlaygroundOk] = useState<boolean | null>(null);
  const [playgroundUrl, setPlaygroundUrl] = useState('http://127.0.0.1:5800');
  const [scrcpyOk, setScrcpyOk] = useState<boolean | null>(null);
  const [scrcpyUrl, setScrcpyUrl] = useState('http://127.0.0.1:5700');
  const [testLoopStatus, setTestLoopStatus] = useState<TestLoopStatus | null>(
    null,
  );
  const [artifactFiles, setArtifactFiles] = useState<string[]>([]);
  const [vitestState, setVitestState] = useState<{
    running: boolean;
    lastCommand?: string;
    exitCode?: number | null;
    output: string;
  } | null>(null);
  const [reports, setReports] = useState<
    Array<{ name: string; path: string; mtime: number }>
  >([]);
  const [regression, setRegression] = useState<
    Array<{ stepId: string; phase: string; changed: boolean; fields: string[] }>
  >([]);

  const [agentRunStates, setAgentRunStates] = useState<
    Record<string, AgentInstructionRunState>
  >({});
  const [activeInstructionId, setActiveInstructionId] = useState<string | null>(
    null,
  );
  const [agentError, setAgentError] = useState<string | null>(null);
  const [agentLoading, setAgentLoading] = useState(false);
  /** SSE 回调读最新本端跑批态（避免闭包过期） */
  const agentLoadingRef = useRef(false);
  agentLoadingRef.current = agentLoading;

  const [libraryStatus, setLibraryStatus] = useState<ConnectorStatusDto | null>(
    null,
  );
  const [libraryUrl, setLibraryUrl] = useState(LIBRARY_BASE);
  const [goalSpaceUrl, setGoalSpaceUrl] = useState(() => {
    try {
      const raw = localStorage.getItem('omc.goalSpace.url');
      if (raw?.trim()) return raw.trim();
    } catch {
      /* ignore */
    }
    return GOAL_SPACE_BASE;
  });
  const [goalSpaceConnected, setGoalSpaceConnected] = useState(false);
  const [goalSpaceBusy, setGoalSpaceBusy] = useState(false);
  const [goalSpaceError, setGoalSpaceError] = useState<string | null>(null);
  const [goalSpaceSpaces, setGoalSpaceSpaces] = useState<GoalSpaceSummaryDto[]>(
    [],
  );
  const [selectedGoalSpaceIds, setSelectedGoalSpaceIds] = useState<string[]>(
    () => {
      try {
        const raw = localStorage.getItem('omc.goalSpace.selectedIds');
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) {
            return parsed.map(String).filter(Boolean);
          }
        }
      } catch {
        /* ignore */
      }
      return [];
    },
  );
  const [activeGoalSpaceId, setActiveGoalSpaceId] = useState<string | null>(
    () => {
      try {
        const raw = localStorage.getItem('omc.goalSpace.activeId');
        return raw?.trim() || null;
      } catch {
        return null;
      }
    },
  );
  const [goalSpaceSessions, setGoalSpaceSessions] = useState<
    Array<{
      sessionId: string;
      spaceId: string;
      status: string;
      displayName?: string;
      updatedAt?: string;
    }>
  >([]);
  const [activeGoalSpaceSessionId, setActiveGoalSpaceSessionId] = useState<
    string | null
  >(() => {
    try {
      const raw = localStorage.getItem('omc.goalSpace.sessionId');
      return raw?.trim() || null;
    } catch {
      return null;
    }
  });
  const goalSpaceWantConnected = useRef(
    (() => {
      try {
        return localStorage.getItem('omc.goalSpace.connected') === '1';
      } catch {
        return false;
      }
    })(),
  );
  const goalSpaceBindRef = useRef<{
    baseUrl: string;
    spaceIds: string[];
    sessionId?: string;
  } | null>(null);
  goalSpaceBindRef.current =
    goalSpaceConnected && selectedGoalSpaceIds.length > 0
      ? {
          baseUrl: goalSpaceUrl.trim() || GOAL_SPACE_BASE,
          spaceIds: selectedGoalSpaceIds,
          ...(activeGoalSpaceSessionId
            ? { sessionId: activeGoalSpaceSessionId }
            : {}),
        }
      : null;
  const [libraryList, setLibraryList] = useState<ConnectedCaseSummaryDto[]>(
    [],
  );
  const [libraryQuery, setLibraryQuery] = useState('');
  const [librarySelectedId, setLibrarySelectedId] = useState<string | null>(
    null,
  );
  const [libraryOutline, setLibraryOutline] =
    useState<ConnectedCaseOutlineDto | null>(null);
  const [libraryDetail, setLibraryDetail] =
    useState<ConnectedCaseDetailDto | null>(null);
  const [libraryCaseJson, setLibraryCaseJson] =
    useState<ConnectedCaseDetailDto | null>(null);
  const [libraryInstructions, setLibraryInstructions] = useState<
    InstructionDto[]
  >([]);
  const libraryInstructionsRef = useRef<InstructionDto[]>([]);
  libraryInstructionsRef.current = libraryInstructions;
  const librarySaveSeqRef = useRef(0);
  const [libraryAutoSaving, setLibraryAutoSaving] = useState(false);
  const [libraryCompiledCount, setLibraryCompiledCount] = useState(0);
  const [compileProgress, setCompileProgress] =
    useState<CompileProgressState | null>(null);
  const [libraryReports, setLibraryReports] = useState<
    LibraryRunReportSummaryItemDto[]
  >([]);
  const [activeLibraryReport, setActiveLibraryReport] =
    useState<LibraryRunReportDto | null>(null);
  const [libraryReportWritingBack, setLibraryReportWritingBack] =
    useState(false);
  const [librarySequentialRunning, setLibrarySequentialRunning] =
    useState(false);
  const librarySequentialRunningRef = useRef(false);
  librarySequentialRunningRef.current = librarySequentialRunning;
  /** 依次跑下一案时是否跳过已成功 / 已失败（默认跳过；运行中可改，以 ref 实时生效） */
  const [skipPassedCases, setSkipPassedCasesState] = useState(true);
  const [skipFailedCases, setSkipFailedCasesState] = useState(true);
  const skipPassedCasesRef = useRef(true);
  const skipFailedCasesRef = useRef(true);
  const setSkipPassedCases = useCallback((v: boolean) => {
    skipPassedCasesRef.current = v;
    setSkipPassedCasesState(v);
  }, []);
  const setSkipFailedCases = useCallback((v: boolean) => {
    skipFailedCasesRef.current = v;
    setSkipFailedCasesState(v);
  }, []);
  const [activeRunSession, setActiveRunSession] =
    useState<LibraryRunSessionDto | null>(null);
  const [libraryRunSessions, setLibraryRunSessions] = useState<
    LibraryRunSessionSummaryItemDto[]
  >([]);
  const sessionPauseRef = useRef(false);
  const sessionTerminateRef = useRef(false);
  const activeRunSessionIdRef = useRef<string | null>(null);
  /** 整案连跑时避免闭包读到过期的空 Trail */
  const runtimeTrailRef = useRef<LibraryRunSessionDto['runtimeTrail'] | null>(
    null,
  );
  /** 用户是否正在查看某份报告（避免跑完一案强制跳转；同报告则原地刷新） */
  const activeLibraryReportIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (activeRunSession) {
      runtimeTrailRef.current = activeRunSession.runtimeTrail ?? null;
    } else {
      runtimeTrailRef.current = null;
    }
  }, [activeRunSession]);

  const [agentChatMessages, setAgentChatMessages] = useState<
    AgentChatMessage[]
  >([]);
  const [agentSseOk, setAgentSseOk] = useState(false);
  const [sseEpoch, setSseEpoch] = useState(0);
  const agentSseOkRef = useRef(false);
  const sseDownBeatsRef = useRef(0);
  const [playgroundExternalRun, setPlaygroundExternalRun] = useState<{
    id: string;
    command: string;
    actionKind?: string;
    maxActions?: number;
  } | null>(null);
  /** Agent SSE playground_run 串行队列，避免覆盖丢命令 */
  const playgroundQueueRef = useRef<
    Array<{
      id: string;
      command: string;
      actionKind?: string;
      maxActions?: number;
    }>
  >([]);
  const playgroundDispatchBusyRef = useRef(false);
  const playgroundActiveIdRef = useRef<string | null>(null);
  const playgroundWaitersRef = useRef(
    new Map<
      string,
      {
        resolve: (r: {
          ok: boolean;
          error?: string;
          durationMs?: number;
        }) => void;
      }
    >(),
  );

  const pumpPlaygroundQueue = useCallback(() => {
    if (playgroundDispatchBusyRef.current) return;
    const next = playgroundQueueRef.current.shift();
    if (!next) return;
    playgroundDispatchBusyRef.current = true;
    playgroundActiveIdRef.current = next.id;
    void (async () => {
      try {
        const res = await agentClient.ackPlaygroundRun(next.id);
        if (res?.ok !== true) {
          playgroundDispatchBusyRef.current = false;
          playgroundActiveIdRef.current = null;
          pumpPlaygroundQueue();
          return;
        }
        setPlaygroundExternalRun(next);
      } catch {
        playgroundDispatchBusyRef.current = false;
        playgroundActiveIdRef.current = null;
        pumpPlaygroundQueue();
      }
    })();
  }, []);

  const enqueuePlaygroundRun = useCallback(
    (run: {
      id: string;
      command: string;
      actionKind?: string;
      maxActions?: number;
    }) => {
      if (
        playgroundActiveIdRef.current === run.id ||
        playgroundQueueRef.current.some((q) => q.id === run.id)
      ) {
        return;
      }
      playgroundQueueRef.current.push(run);
      pumpPlaygroundQueue();
    },
    [pumpPlaygroundQueue],
  );

  const runPlaygroundAct = useCallback(
    (command: string, opts?: { maxActions?: number; actionKind?: string }) => {
      const id = `sb_explore_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      return new Promise<{
        ok: boolean;
        error?: string;
        durationMs?: number;
      }>((resolve) => {
        playgroundWaitersRef.current.set(id, { resolve });
        enqueuePlaygroundRun({
          id,
          command,
          actionKind: opts?.actionKind ?? 'explore',
          maxActions: opts?.maxActions,
        });
        window.setTimeout(() => {
          const w = playgroundWaitersRef.current.get(id);
          if (w) {
            playgroundWaitersRef.current.delete(id);
            w.resolve({ ok: false, error: 'playground act timeout (120s)' });
          }
        }, 120_000);
      });
    },
    [enqueuePlaygroundRun],
  );

  const onPlaygroundExternalRunResult = useCallback(
    (
      id: string,
      result: { ok: boolean; error?: string; durationMs?: number },
    ) => {
      const w = playgroundWaitersRef.current.get(id);
      if (w) {
        playgroundWaitersRef.current.delete(id);
        w.resolve(result);
      }
      if (playgroundActiveIdRef.current === id) {
        playgroundActiveIdRef.current = null;
      }
      playgroundDispatchBusyRef.current = false;
      setPlaygroundExternalRun((cur) => (cur?.id === id ? null : cur));
      queueMicrotask(() => pumpPlaygroundQueue());
    },
    [pumpPlaygroundQueue],
  );

  const clearPlaygroundExternalRun = useCallback(() => {
    // UniversalPlayground 已吃掉 request；忙标记保持到 result 回调
    setPlaygroundExternalRun(null);
  }, []);
  const activeStreamIdRef = useRef<string | null>(null);
  const agentAbortRequestedRef = useRef(false);
  /** 整案连跑世代号；单步运行时递增以取消进行中的 for 循环 */
  const libraryRunGenerationRef = useRef(0);

  const refreshTestLoopStatus = useCallback(async () => {
    try {
      const { status } = await stubClient.getTestLoopStatus();
      setTestLoopStatus(status);
    } catch {
      // ignore
    }
  }, []);

  const refreshArtifacts = useCallback(async (caseId: string) => {
    try {
      const { files } = await stubClient.listArtifacts(caseId);
      setArtifactFiles(files);
    } catch {
      setArtifactFiles([]);
    }
  }, []);

  const refreshVitest = useCallback(async () => {
    try {
      const [{ vitest }, { reports: list }] = await Promise.all([
        stubClient.getVitestStatus(),
        stubClient.listVitestReports(),
      ]);
      setVitestState(vitest);
      setReports(list);
    } catch {
      // ignore
    }
  }, []);

  const refreshRegression = useCallback(async (caseId: string) => {
    try {
      const { regression: rows } = await stubClient.getRegression(caseId);
      setRegression(rows);
    } catch {
      setRegression([]);
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    const health = await healthClient.health();
    setCaseOk(health.case?.ok ?? false);
    setAgentOk(health.agent?.ok ?? false);
    setAgentHealth(health.agent ?? null);
    setExecutorOk(health.executor?.ok ?? false);
    setDeviceId(health.executor?.deviceId ?? null);
    setPlaygroundOk(health.playground?.ok ?? false);
    if (health.scrcpy?.url) {
      setScrcpyUrl(health.scrcpy.url);
      setScrcpyOk(health.scrcpy.ok ?? false);
    }
    try {
      const pg = await healthClient.getPlaygroundHealth();
      setPlaygroundUrl(pg.embedUrl || pg.playground.url);
      setPlaygroundOk(pg.playground.ok);
      if (pg.playground.scrcpyUrl) {
        setScrcpyUrl(pg.playground.scrcpyUrl);
        setScrcpyOk(true);
      }
    } catch {
      // use health fallback
    }
  }, []);

  const refreshCases = useCallback(async () => {
    const { cases: list } = await caseClient.listCases();
    setCases(list);
  }, []);

  useEffect(() => {
    void refreshHealth().catch((err) => {
      setError(err instanceof Error ? err.message : String(err));
    });
    void refreshVitest().catch(() => undefined);
    void refreshCases().catch(() => undefined);
    // Executor / Scrcpy / Playground 可能晚于页面启动；离线时持续探测
    const timer = setInterval(() => {
      void refreshHealth().catch(() => undefined);
    }, 5000);
    return () => clearInterval(timer);
  }, [refreshCases, refreshHealth, refreshVitest]);

  /**
   * 常驻订阅 Agent SSE。
   * - 本端正在跑 Instruction 时：只收 activeStreamId（避免串流）
   * - 空闲时：镜像全部事件（含 CLI `case run`）
   * - turn.playground_run：始终 ack 并串行推到 UniversalPlayground 对话流
   */
  useEffect(() => {
    const unsubscribe = agentClient.subscribeEvents(
      (event) => {
        try {
          const localDriving = agentLoadingRef.current;
          const active = activeStreamIdRef.current;
          const streamMismatch = Boolean(
            localDriving &&
              active &&
              event.streamId &&
              event.streamId !== active,
          );

          // 控机命令：即使本端在跑其它 stream，也尽量不丢（排队）；本端驱动时仅收本 stream
          if (
            event.type === 'turn.playground_run' &&
            event.requestId &&
            event.command
          ) {
            if (!streamMismatch) {
              enqueuePlaygroundRun({
                id: event.requestId,
                command: event.command,
                actionKind:
                  typeof event.actionKind === 'string'
                    ? event.actionKind
                    : undefined,
                maxActions:
                  typeof event.maxActions === 'number'
                    ? event.maxActions
                    : undefined,
              });
            }
          }

          if (streamMismatch) {
            return;
          }

          // CLI / 远端流：空闲时跟随最新 stream
          if (!localDriving && event.streamId) {
            if (activeStreamIdRef.current !== event.streamId) {
              activeStreamIdRef.current = event.streamId;
              if (event.type === 'episode.started') {
                setAgentChatMessages((prev) => [
                  ...prev,
                  {
                    id: `remote-${event.streamId}-${Date.now()}`,
                    role: 'system',
                    at: event.at ?? new Date().toISOString(),
                    streamId: event.streamId,
                    text: `远端/CLI 运行接入 · stream ${String(event.streamId).slice(0, 12)}…`,
                  },
                ]);
              }
            }
          }

          setAgentChatMessages((prev) => {
            try {
              if (event.type === 'turn.thinking') {
                return applyThinkingEvent(prev, event);
              }
              return [...prev, eventToChatMessage(event)];
            } catch (err) {
              console.warn(
                '[agent-sse] chat update failed',
                event.type,
                err instanceof Error ? err.message : err,
              );
              return prev;
            }
          });

          if (
            event.type === 'episode.started' &&
            event.instructionId &&
            !localDriving
          ) {
            const instructionId = event.instructionId;
            setActiveInstructionId(instructionId);
            setAgentRunStates((prev) => ({
              ...prev,
              [instructionId]: {
                instructionId,
                status: 'running',
                startedAt: event.at ?? new Date().toISOString(),
              },
            }));
          }
          if (
            (event.type === 'episode.completed' ||
              event.type === 'episode.failed' ||
              event.type === 'episode.aborted') &&
            event.instructionId &&
            !localDriving
          ) {
            const instructionId = event.instructionId;
            const status =
              event.type === 'episode.completed'
                ? 'completed'
                : event.type === 'episode.aborted'
                  ? 'aborted'
                  : 'failed';
            setAgentRunStates((prev) => ({
              ...prev,
              [instructionId]: {
                ...(prev[instructionId] ?? {
                  instructionId,
                  startedAt: event.at,
                }),
                instructionId,
                status,
                finishedAt: event.at ?? new Date().toISOString(),
              },
            }));
          }

          if (
            event.type === 'turn.visual_evidence' &&
            event.instructionId &&
            (event.bindAsCandidate || event.bindAsGolden) &&
            (event.imageHttpUrl ||
              event.annotatedDataUrl ||
              event.screenshotDataUrl ||
              event.localPath)
          ) {
            const instructionId = event.instructionId;
            const as = event.bindAsGolden ? 'golden' : 'candidate';
            setLibraryInstructions((prev) =>
              applyVisualEvidenceSseBind(prev, {
                instructionId,
                evidenceId: event.evidenceId ?? `ve-${Date.now()}`,
                at: event.at,
                as,
                annotatedDataUrl: event.annotatedDataUrl,
                screenshotDataUrl: event.screenshotDataUrl,
                imageHttpUrl: event.imageHttpUrl,
                localPath: event.localPath,
                fileUrl: event.fileUrl,
                regions: event.regions,
              }),
            );
          }
        } catch (err) {
          console.warn(
            '[agent-sse] handler failed',
            event?.type,
            err instanceof Error ? err.message : err,
          );
        }
      },
      {
        onOpen: () => {
          agentSseOkRef.current = true;
          setAgentSseOk(true);
        },
        onError: () => {
          agentSseOkRef.current = false;
          setAgentSseOk(false);
        },
      },
    );
    return () => {
      unsubscribe();
      agentSseOkRef.current = false;
      setAgentSseOk(false);
    };
  }, [sseEpoch, enqueuePlaygroundRun]);

  /** SSE 断开时自动重建，保证 CLI/远端事件能进对话流 */
  useEffect(() => {
    const timer = setInterval(() => {
      // 连续两拍仍断开再重建，避免瞬时抖动打掉正在收的 thinking/plan
      if (!agentSseOkRef.current) {
        sseDownBeatsRef.current += 1;
        if (sseDownBeatsRef.current >= 2) {
          sseDownBeatsRef.current = 0;
          setSseEpoch((n) => n + 1);
        }
      } else {
        sseDownBeatsRef.current = 0;
      }
    }, 6_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!session) return;
    const timer = setInterval(() => {
      void refreshTestLoopStatus();
      if (vitestState?.running) {
        void refreshVitest();
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [session, vitestState?.running, refreshTestLoopStatus, refreshVitest]);

  const applyImportedEntries = useCallback(
    (_entries: AgentInstructionEntry[]) => {
      setAgentRunStates({});
      setActiveInstructionId(null);
      setAgentError(null);
    },
    [],
  );

  const refreshLibraryList = useCallback(async () => {
    const list = await caseClient.connectorList({
      q: libraryQuery.trim() || undefined,
    });
    setLibraryList(list);
  }, [libraryQuery]);

  const reorderLibraryCases = useCallback(async (caseIds: string[]) => {
    const list = await caseClient.connectorReorderCases(caseIds);
    setLibraryList(list);
    return list;
  }, []);

  const refreshLibraryStatus = useCallback(async () => {
    try {
      const st = await caseClient.connectorStatus();
      setLibraryStatus(st);
      if (st.connected) {
        await refreshLibraryList();
      } else {
        setLibraryList([]);
        setLibrarySelectedId(null);
        setLibraryOutline(null);
        setLibraryDetail(null);
        setLibraryCaseJson(null);
        setLibraryInstructions([]);
        setLibraryCompiledCount(0);
      }
    } catch {
      setLibraryStatus({ connected: false, source: null });
    }
  }, [refreshLibraryList]);

  const refreshLibraryReports = useCallback(async () => {
    try {
      const list = await caseClient.connectorListReports();
      setLibraryReports(list);
    } catch {
      setLibraryReports([]);
    }
  }, []);

  const connectCaseLibrary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const st = await caseClient.connectorConnect({
        baseUrl: libraryUrl.trim() || LIBRARY_BASE,
      });
      setLibraryStatus(st);
      await refreshLibraryList();
      await refreshLibraryReports();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [libraryUrl, refreshLibraryList, refreshLibraryReports]);

  const disconnectCaseLibrary = useCallback(async () => {
    setLoading(true);
    try {
      const st = await caseClient.connectorDisconnect();
      setLibraryStatus(st);
      setLibraryList([]);
      setLibrarySelectedId(null);
      setLibraryOutline(null);
      setLibraryDetail(null);
      setLibraryCaseJson(null);
      setLibraryInstructions([]);
      setLibraryCompiledCount(0);
      setLibraryReports([]);
      setActiveLibraryReport(null);
      activeLibraryReportIdRef.current = null;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshGoalSpaceSpaces = useCallback(async (baseUrl?: string) => {
    const url = (baseUrl ?? goalSpaceUrl).trim() || GOAL_SPACE_BASE;
    const client = createGoalSpaceClient({ baseUrl: url });
    const list = await client.listSpaces();
    setGoalSpaceSpaces(list);
    setSelectedGoalSpaceIds((prev) => {
      const next = prev.filter((id) => list.some((s) => s.spaceId === id));
      if (next.length === 0 && list[0]) return [list[0].spaceId];
      return next;
    });
    setActiveGoalSpaceId((prev) => {
      if (prev && list.some((s) => s.spaceId === prev)) return prev;
      return list[0]?.spaceId ?? null;
    });
    return list;
  }, [goalSpaceUrl]);

  const connectGoalSpace = useCallback(async () => {
    setGoalSpaceBusy(true);
    setGoalSpaceError(null);
    try {
      const url = goalSpaceUrl.trim() || GOAL_SPACE_BASE;
      const client = createGoalSpaceClient({ baseUrl: url });
      const h = await client.health();
      if (!h.ok) {
        throw new Error(
          h.service ? `${h.service} unhealthy` : 'Goal Space health failed',
        );
      }
      const list = await refreshGoalSpaceSpaces(url);
      setGoalSpaceUrl(url);
      setGoalSpaceConnected(true);
      goalSpaceWantConnected.current = true;
      try {
        localStorage.setItem('omc.goalSpace.connected', '1');
        localStorage.setItem('omc.goalSpace.url', url);
      } catch {
        /* ignore */
      }
      const spaceIds =
        list.length > 0
          ? (selectedGoalSpaceIds.filter((id) =>
              list.some((s) => s.spaceId === id),
            ).length
              ? selectedGoalSpaceIds.filter((id) =>
                  list.some((s) => s.spaceId === id),
                )
              : [list[0]!.spaceId])
          : [];
      try {
        await agentClient.bindGoalSpace(
          spaceIds.length > 0
            ? {
                baseUrl: url,
                spaceIds,
                ...(activeGoalSpaceSessionId
                  ? { sessionId: activeGoalSpaceSessionId }
                  : {}),
              }
            : null,
        );
      } catch {
        // agent 未启动时仍允许前端绑定；跑 Instruction 时再带 bind
      }
    } catch (err) {
      setGoalSpaceConnected(false);
      setGoalSpaceSpaces([]);
      setSelectedGoalSpaceIds([]);
      setActiveGoalSpaceId(null);
      setGoalSpaceSessions([]);
      setActiveGoalSpaceSessionId(null);
      setGoalSpaceError(err instanceof Error ? err.message : String(err));
    } finally {
      setGoalSpaceBusy(false);
    }
  }, [
    goalSpaceUrl,
    refreshGoalSpaceSpaces,
    selectedGoalSpaceIds,
    activeGoalSpaceSessionId,
  ]);

  const disconnectGoalSpace = useCallback(async () => {
    setGoalSpaceConnected(false);
    setGoalSpaceSpaces([]);
    setSelectedGoalSpaceIds([]);
    setActiveGoalSpaceId(null);
    setGoalSpaceSessions([]);
    setActiveGoalSpaceSessionId(null);
    setGoalSpaceError(null);
    goalSpaceWantConnected.current = false;
    try {
      localStorage.removeItem('omc.goalSpace.connected');
      localStorage.removeItem('omc.goalSpace.selectedIds');
      localStorage.removeItem('omc.goalSpace.activeId');
      localStorage.removeItem('omc.goalSpace.sessionId');
    } catch {
      /* ignore */
    }
    try {
      await agentClient.bindGoalSpace(null);
    } catch {
      // ignore
    }
  }, []);

  // 刷新后自动重连（连接态存在 localStorage）
  useEffect(() => {
    if (!goalSpaceWantConnected.current) return;
    void connectGoalSpace();
    // 仅挂载时尝试一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 持久化多选 / 采样主 space / CaptureSession
  useEffect(() => {
    if (!goalSpaceConnected) return;
    try {
      localStorage.setItem(
        'omc.goalSpace.selectedIds',
        JSON.stringify(selectedGoalSpaceIds),
      );
      if (activeGoalSpaceId) {
        localStorage.setItem('omc.goalSpace.activeId', activeGoalSpaceId);
      } else {
        localStorage.removeItem('omc.goalSpace.activeId');
      }
      if (activeGoalSpaceSessionId) {
        localStorage.setItem(
          'omc.goalSpace.sessionId',
          activeGoalSpaceSessionId,
        );
      } else {
        localStorage.removeItem('omc.goalSpace.sessionId');
      }
      localStorage.setItem(
        'omc.goalSpace.url',
        goalSpaceUrl.trim() || GOAL_SPACE_BASE,
      );
    } catch {
      /* ignore */
    }
  }, [
    goalSpaceConnected,
    selectedGoalSpaceIds,
    activeGoalSpaceId,
    activeGoalSpaceSessionId,
    goalSpaceUrl,
  ]);

  const refreshGoalSpaceSessions = useCallback(
    async (spaceId?: string | null) => {
      const sid = (spaceId ?? activeGoalSpaceId)?.trim();
      if (!sid || !goalSpaceConnected) {
        setGoalSpaceSessions([]);
        return [];
      }
      try {
        const client = createGoalSpaceClient({
          baseUrl: goalSpaceUrl.trim() || GOAL_SPACE_BASE,
        });
        const list = await client.listOpenSessions(sid);
        const mapped = list.map((s) => ({
          sessionId: s.sessionId,
          spaceId: s.spaceId,
          status: s.status,
          displayName: s.displayName,
          updatedAt: s.updatedAt,
        }));
        setGoalSpaceSessions(mapped);
        setActiveGoalSpaceSessionId((cur) => {
          if (cur && mapped.some((s) => s.sessionId === cur)) return cur;
          return mapped[0]?.sessionId ?? null;
        });
        return mapped;
      } catch {
        setGoalSpaceSessions([]);
        return [];
      }
    },
    [activeGoalSpaceId, goalSpaceConnected, goalSpaceUrl],
  );

  useEffect(() => {
    if (!goalSpaceConnected || !activeGoalSpaceId) {
      setGoalSpaceSessions([]);
      return;
    }
    void refreshGoalSpaceSessions(activeGoalSpaceId);
  }, [goalSpaceConnected, activeGoalSpaceId, refreshGoalSpaceSessions]);

  const toggleGoalSpaceId = useCallback((spaceId: string) => {
    setSelectedGoalSpaceIds((prev) => {
      const has = prev.includes(spaceId);
      const next = has
        ? prev.filter((id) => id !== spaceId)
        : [...prev, spaceId];
      setActiveGoalSpaceId((active) => {
        if (next.length === 0) return null;
        if (active && next.includes(active)) return active;
        return next[0] ?? null;
      });
      return next;
    });
  }, []);

  // 多选 / session 变化时同步 agent 会话绑定（按需检索 + 可选 CaptureSession 稿）
  useEffect(() => {
    if (!goalSpaceConnected) return;
    const url = goalSpaceUrl.trim() || GOAL_SPACE_BASE;
    const spaceIds = selectedGoalSpaceIds;
    void agentClient
      .bindGoalSpace(
        spaceIds.length > 0
          ? {
              baseUrl: url,
              spaceIds,
              ...(activeGoalSpaceSessionId
                ? { sessionId: activeGoalSpaceSessionId }
                : {}),
            }
          : null,
      )
      .catch(() => undefined);
  }, [
    goalSpaceConnected,
    goalSpaceUrl,
    selectedGoalSpaceIds,
    activeGoalSpaceSessionId,
  ]);

  const applyCompiledBundle = useCallback(
    (bundle: ConnectedCompiledBundleDto | { empty: true }) => {
      if ('empty' in bundle && bundle.empty) {
        setLibraryInstructions([]);
        setLibraryCompiledCount(0);
        return;
      }
      const compiled = bundle as ConnectedCompiledBundleDto;
      setLibraryInstructions(
        compiled.instructions.map((i: InstructionDto) => ({ ...i })),
      );
      setLibraryCompiledCount(compiled.instructions.length);
    },
    [],
  );

  const selectLibraryCase = useCallback(async (caseId: string) => {
    setLibrarySelectedId(caseId);
    setLoading(true);
    setError(null);
    try {
      const [outline, detail, compiled] = await Promise.all([
        caseClient.connectorOutline(caseId),
        caseClient.connectorCase(caseId),
        caseClient.connectorCompiled(caseId),
      ]);
      setLibraryOutline(outline);
      setLibraryDetail(detail);
      setLibraryCaseJson(detail);
      applyCompiledBundle(compiled);
      const boundSpaceId = detail.boundSpaceId?.trim();
      if (boundSpaceId) {
        setSelectedGoalSpaceIds((prev) =>
          prev.includes(boundSpaceId) ? prev : [...prev, boundSpaceId],
        );
        setActiveGoalSpaceId((active) => active ?? boundSpaceId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [applyCompiledBundle]);

  const compileLibraryCase = useCallback(
    async (caseId: string) => {
      setLoading(true);
      setError(null);
      setLibrarySelectedId(caseId);
      setLibraryInstructions([]);
      setLibraryCompiledCount(0);
      setCompileProgress({
        caseId,
        total: 0,
        index: 0,
        status: 'running',
        completedCount: 0,
        message: '准备编译…',
      });
      void Promise.all([
        caseClient.connectorOutline(caseId),
        caseClient.connectorCase(caseId),
      ])
        .then(([outline, detail]) => {
          setLibraryOutline(outline);
          setLibraryDetail(detail);
          setLibraryCaseJson(detail);
        })
        .catch(() => undefined);

      try {
        const bundle = await caseClient.connectorCompileStream(
          caseId,
          (event) => {
            if (event.type === 'start') {
              console.log(
                '[GoalSpace] 编译用例：不使用前端 Goal Space 绑定；若注入，由 cowork-csv env（GOAL_SPACE_* / COWORK_GOAL_SPACE）决定。看 cowork-library 终端日志 [cowork-csv][goal-space]',
                { caseId, feBind: goalSpaceBindRef.current },
              );
              setCompileProgress({
                caseId,
                total: event.total,
                index: 0,
                status: 'running',
                completedCount: 0,
                message: `共 ${event.total} 步，开始编译…`,
              });
              return;
            }
            if (event.type === 'step_start') {
              setCompileProgress({
                caseId,
                total: event.total,
                index: event.index,
                stepOrder: event.stepOrder,
                stepText: event.stepText,
                status: 'running',
                completedCount: event.index,
                message: `正在编译第 ${event.index + 1}/${event.total} 步`,
              });
              return;
            }
            if (event.type === 'step_done') {
              setLibraryInstructions((prev) => {
                const next = [...prev];
                // replace or append by index
                next[event.index] = event.instruction;
                return next.slice(0, event.index + 1);
              });
              setLibraryCompiledCount(event.index + 1);
              setCompileProgress({
                caseId,
                total: event.total,
                index: event.index,
                stepOrder: event.stepOrder,
                stepText: event.instruction.expectation
                  ? String(event.instruction.expectation).slice(0, 80)
                  : undefined,
                status: 'running',
                completedCount: event.index + 1,
                message: `已完成 ${event.index + 1}/${event.total} 步`,
              });
              return;
            }
            if (event.type === 'done') {
              applyCompiledBundle(event.bundle);
              setCompileProgress({
                caseId,
                total: event.bundle.instructions.length,
                index: Math.max(0, event.bundle.instructions.length - 1),
                status: 'done',
                completedCount: event.bundle.instructions.length,
                message: `编译完成（${event.bundle.instructions.length} 条）`,
              });
              return;
            }
            if (event.type === 'error') {
              setCompileProgress((prev) => ({
                caseId,
                total: prev?.total ?? event.total ?? 0,
                index: event.index ?? prev?.index ?? 0,
                stepOrder: event.stepOrder ?? prev?.stepOrder,
                status: 'error',
                completedCount: prev?.completedCount ?? 0,
                message: event.message,
              }));
            }
          },
        );

        setLibraryOutline((prev) =>
          prev && prev.caseId === caseId
            ? {
                ...prev,
                hasCompiled: true,
                instructionCount: bundle.instructions?.length,
              }
            : prev,
        );
        setLibraryDetail((prev) =>
          prev && prev.caseId === caseId
            ? { ...prev, hasCompiled: true }
            : prev,
        );
        applyCompiledBundle(bundle);
        await refreshLibraryList();

        // Keep success banner briefly
        window.setTimeout(() => {
          setCompileProgress((prev) =>
            prev?.caseId === caseId && prev.status === 'done' ? null : prev,
          );
        }, 2500);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        setCompileProgress((prev) =>
          prev?.caseId === caseId
            ? { ...prev, status: 'error', message }
            : {
                caseId,
                total: 0,
                index: 0,
                status: 'error',
                completedCount: 0,
                message,
              },
        );
      } finally {
        setLoading(false);
      }
    },
    [applyCompiledBundle, refreshLibraryList],
  );

  const updateLibraryCaseJson = useCallback((next: unknown) => {
    const detail = next as ConnectedCaseDetailDto;
    setLibraryCaseJson(detail);
    setLibraryDetail(detail);
  }, []);

  const persistLibraryCompiled = useCallback(
    async (
      instructions: InstructionDto[],
      opts?: { quiet?: boolean; sourceTag?: string },
    ) => {
      if (!librarySelectedId) return;
      const caseId = librarySelectedId;
      const quiet = opts?.quiet === true;
      const seq = ++librarySaveSeqRef.current;
      if (!quiet) setLoading(true);
      else setLibraryAutoSaving(true);
      setError(null);
      try {
        const bundle = await caseClient.connectorSyncCompiled(caseId, {
          caseId,
          instructions,
          compiledAt: new Date().toISOString(),
          sourceTag: opts?.sourceTag ?? (quiet ? 'panel-auto-save' : 'panel-edit'),
        });
        if (seq !== librarySaveSeqRef.current) return;
        applyCompiledBundle(bundle);
        libraryInstructionsRef.current = bundle.instructions.map((i) => ({
          ...i,
        }));
        setLibraryOutline((prev) =>
          prev
            ? {
                ...prev,
                hasCompiled: true,
                instructionCount: bundle.instructions.length,
              }
            : prev,
        );
        setLibraryDetail((prev) =>
          prev ? { ...prev, hasCompiled: true } : prev,
        );
        if (!quiet) await refreshLibraryList();
        else {
          setLibraryList((prev) =>
            prev.map((item) =>
              item.caseId === caseId
                ? { ...item, hasCompiled: true }
                : item,
            ),
          );
        }
      } catch (err) {
        if (seq !== librarySaveSeqRef.current) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (seq !== librarySaveSeqRef.current) return;
        if (!quiet) setLoading(false);
        setLibraryAutoSaving(false);
      }
    },
    [librarySelectedId, applyCompiledBundle, refreshLibraryList],
  );

  const commitLibraryInstructions = useCallback(
    (next: InstructionDto[]) => {
      libraryInstructionsRef.current = next;
      setLibraryInstructions(next);
      void persistLibraryCompiled(next, { quiet: true });
    },
    [persistLibraryCompiled],
  );

  const updateLibraryInstruction = useCallback(
    (index: number, next: InstructionDto) => {
      const copy = [...libraryInstructionsRef.current];
      copy[index] = next;
      commitLibraryInstructions(copy);
    },
    [commitLibraryInstructions],
  );

  const insertLibraryInstruction = useCallback(
    (index: number, position: 'before' | 'after') => {
      const prev = libraryInstructionsRef.current;
      const blank = createBlankInstruction();
      const at =
        position === 'before'
          ? Math.max(0, index)
          : Math.min(prev.length, index + 1);
      const next = [...prev];
      next.splice(at, 0, blank);
      commitLibraryInstructions(next);
    },
    [commitLibraryInstructions],
  );

  const removeLibraryInstruction = useCallback(
    (index: number) => {
      const prev = libraryInstructionsRef.current;
      if (index < 0 || index >= prev.length) return;
      commitLibraryInstructions(prev.filter((_, i) => i !== index));
    },
    [commitLibraryInstructions],
  );

  const reviewLibraryEvidence = useCallback(
    (index: number, status: 'approved' | 'rejected') => {
      const prev = libraryInstructionsRef.current;
      const copy = [...prev];
      const inst = copy[index];
      if (!inst) return;
      const raw = inst.metadata?.expectationEvidence;
      if (!raw || typeof raw !== 'object') return;
      const binding = {
        ...(raw as Record<string, unknown>),
      } as {
        expectationSnapshot?: string;
        golden?: Record<string, unknown>;
        candidate?: {
          review?: { status?: string };
          [k: string]: unknown;
        };
        history?: unknown[];
      };
      const candidate = binding.candidate;
      if (!candidate) return;
      const reviewed = {
        ...candidate,
        review: {
          status,
          reviewedAt: new Date().toISOString(),
          reviewer: 'human',
        },
      };
      if (status === 'approved') {
        const history = [
          ...(Array.isArray(binding.history) ? binding.history : []),
          ...(binding.golden ? [binding.golden] : []),
        ];
        binding.golden = {
          ...reviewed,
          validation: {
            status: 'true_positive',
            validatedAt: new Date().toISOString(),
            note: '人工核验通过，升为 Golden',
          },
        };
        binding.candidate = undefined;
        binding.history = history;
      } else {
        binding.candidate = {
          ...reviewed,
          validation: {
            status: 'false_positive',
            validatedAt: new Date().toISOString(),
            note: '人工驳回',
          },
        };
      }
      copy[index] = {
        ...inst,
        metadata: {
          ...(inst.metadata ?? {}),
          expectationEvidence: binding,
        },
      };
      commitLibraryInstructions(copy);
    },
    [commitLibraryInstructions],
  );

  const saveLibraryCompiled = useCallback(async () => {
    await persistLibraryCompiled(libraryInstructionsRef.current);
  }, [persistLibraryCompiled]);

  const persistLibraryRule = useCallback(async () => {
    if (!librarySelectedId) return;
    await compileLibraryCase(librarySelectedId);
  }, [librarySelectedId, compileLibraryCase]);

  useEffect(() => {
    void refreshLibraryStatus();
  }, [refreshLibraryStatus]);

  const runInstructionEntry = useCallback(
    async (
      entry: AgentInstructionEntry,
      gateOpts?: {
        /** 默认：有 active Run Session 时走 gated */
        useTrailGate?: boolean;
        casePreconditions?: string | null;
        /** 默认 true；case 非首条传 false */
        applyGate?: boolean;
      },
    ) => {
      const instructionId = entry.instruction.instructionId;
      const streamId =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `stream-${Date.now()}`;
      activeStreamIdRef.current = streamId;
      agentAbortRequestedRef.current = false;

      // 每次开跑强制重建 SSE：agent 重启后 EventSource 可能仍显示「已连接」但实际无订阅，
      // 导致只有本地 boot 气泡、收不到 turn.* / playground_run。
      agentSseOkRef.current = false;
      setAgentSseOk(false);
      setSseEpoch((n) => n + 1);
      {
        const deadline = Date.now() + 4_000;
        while (!agentSseOkRef.current && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 50));
        }
      }

      const bootMessages: AgentChatMessage[] = [
        {
          id: `start-${streamId}`,
          role: 'system',
          at: new Date().toISOString(),
          streamId,
          text: `运行 Instruction · ${entry.label}`,
        },
      ];
      if (!agentSseOkRef.current) {
        bootMessages.push({
          id: `sse-warn-${streamId}`,
          role: 'system',
          at: new Date().toISOString(),
          streamId,
          verdict: 'failed',
          text: 'Agent SSE 未连接 — 对话流可能收不到 plan/tool 事件。请确认 agent:serve (:4100) 已启动，并刷新页面。',
        });
      }
      setAgentChatMessages(bootMessages);

      const startedAt = new Date().toISOString();
      setActiveInstructionId(instructionId);
      setAgentRunStates((prev) => ({
        ...prev,
        [instructionId]: {
          instructionId,
          status: 'running',
          startedAt,
        },
      }));

      try {
        const enrichedBase = enrichInstructionForRun(
          entry.instruction,
          libraryInstructionsRef.current,
        );
        // 用例库 featureBindings → Instruction.metadata，供 agent enrichPhaseContext / retrieve
        let enriched = enrichedBase;
        const selectedId = librarySelectedId;
        if (selectedId) {
          try {
            const raw = await caseClient.getSpaceBindings(selectedId);
            if (raw && !('empty' in raw && raw.empty)) {
              const record = raw as import('../types/console.js').CaseSpaceBindingsRecordDto;
              if (record.featureBindings?.length) {
                enriched = {
                  ...enrichedBase,
                  metadata: {
                    ...(enrichedBase.metadata ?? {}),
                    boundSpaceId: record.spaceId,
                    spaceBindingsRunId: record.runId,
                    featureBindings: record.featureBindings,
                  },
                };
              }
            }
          } catch (err) {
            console.warn(
              '[GoalSpace] load case featureBindings skipped:',
              err instanceof Error ? err.message : err,
            );
          }
        }
        const baseBind = goalSpaceBindRef.current;
        const caseBoundSpaceId = (
          (typeof enriched.metadata?.boundSpaceId === 'string'
            ? enriched.metadata.boundSpaceId
            : undefined) ||
          (libraryDetail?.caseId === selectedId
            ? libraryDetail.boundSpaceId
            : libraryList.find((c) => c.caseId === selectedId)?.boundSpaceId)
        )?.trim();
        const spaceIds = [
          ...new Set([
            ...(baseBind?.spaceIds ?? []),
            ...(caseBoundSpaceId ? [caseBoundSpaceId] : []),
          ]),
        ];
        const bind =
          spaceIds.length > 0
            ? {
                baseUrl:
                  baseBind?.baseUrl?.trim() ||
                  goalSpaceUrl.trim() ||
                  GOAL_SPACE_BASE,
                spaceIds,
                ...(baseBind?.sessionId
                  ? { sessionId: baseBind.sessionId }
                  : {}),
              }
            : baseBind;
        const sessionId = activeRunSessionIdRef.current;
        const useGate =
          gateOpts?.useTrailGate ?? Boolean(sessionId);
        const fbCount = Array.isArray(enriched.metadata?.featureBindings)
          ? enriched.metadata.featureBindings.length
          : 0;
        console.log(
          '[GoalSpace] 跑 Instruction：按需 retrieve + featureBindings + session稿',
          bind
            ? {
                baseUrl: bind.baseUrl,
                spaceIds: bind.spaceIds,
                sessionId: bind.sessionId ?? null,
                instructionId,
                caseBoundSpaceId: caseBoundSpaceId ?? null,
                featureBindings: fbCount,
              }
            : {
                bound: false,
                instructionId,
                featureBindings: fbCount,
              },
        );

        let result: InstructionResultDto;
        if (useGate) {
          const trail = runtimeTrailRef.current ?? null;
          const gated = await agentClient.runInstructionGated(enriched, {
            streamId,
            goalSpaceBind: bind,
            runtimeTrail: trail,
            casePreconditions: gateOpts?.casePreconditions ?? null,
            applyGate: gateOpts?.applyGate ?? true,
          });
          if (gated.gate?.decision === 'need_recover') {
            setAgentChatMessages((prev) => [
              ...prev,
              {
                id: `recover-${streamId}`,
                role: 'system',
                at: new Date().toISOString(),
                streamId,
                text: `Runtime Trail：前置未满足 → Recover（${gated.gate.reason ?? 'need_recover'}）`,
              },
            ]);
          } else if (gated.gate?.decision === 'already_met') {
            setAgentChatMessages((prev) => [
              ...prev,
              {
                id: `gate-ok-${streamId}`,
                role: 'system',
                at: new Date().toISOString(),
                streamId,
                text: 'Runtime Trail：前置已满足，跳过 Recover',
              },
            ]);
          }
          if (gated.runtimeTrail) {
            runtimeTrailRef.current = gated.runtimeTrail;
          }
          if (sessionId && gated.runtimeTrail) {
            try {
              const patched = await caseClient.patchRunSession(sessionId, {
                runtimeTrail: gated.runtimeTrail,
              });
              runtimeTrailRef.current =
                patched.runtimeTrail ?? gated.runtimeTrail;
              setActiveRunSession(patched);
            } catch (e) {
              console.warn('[RuntimeTrail] persist failed', e);
            }
          }
          result = gated.result;
          if (gated.blockedByRecover) {
            // recover 失败：仍返回 result，上层按 failed 处理
          }
        } else {
          result = await agentClient.runInstruction(enriched, {
            streamId,
            goalSpaceBind: bind,
          });
        }

        const finishedAt = result.finishedAt ?? new Date().toISOString();
        const status: AgentInstructionRunState['status'] =
          result.status === 'aborted' || agentAbortRequestedRef.current
            ? 'aborted'
            : result.status === 'completed' || result.satisfied
              ? 'completed'
              : 'failed';
        setAgentRunStates((prev) => ({
          ...prev,
          [instructionId]: {
            instructionId,
            status,
            result,
            startedAt,
            finishedAt,
          },
        }));
        setLastInstructionResult(result);
        return result;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setAgentRunStates((prev) => ({
          ...prev,
          [instructionId]: {
            instructionId,
            status: 'failed',
            error: message,
            startedAt,
            finishedAt: new Date().toISOString(),
          },
        }));
        setAgentChatMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'system',
            at: new Date().toISOString(),
            streamId,
            verdict: 'failed',
            text: `运行失败: ${message}`,
          },
        ]);
        throw err;
      }
    },
    [
      librarySelectedId,
      libraryDetail,
      libraryList,
      goalSpaceUrl,
    ],
  );

  const clearAgentChat = useCallback(() => {
    setAgentChatMessages([]);
    activeStreamIdRef.current = null;
  }, []);

  const appendAgentChat = useCallback(
    (msg: Omit<AgentChatMessage, 'id' | 'at'> & { id?: string; at?: string }) => {
      const item: AgentChatMessage = {
        id: msg.id ?? `chat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        at: msg.at ?? new Date().toISOString(),
        role: msg.role,
        text: msg.text,
        eventType: msg.eventType,
        streamId: msg.streamId,
        verdict: msg.verdict,
        collapsedByDefault: msg.collapsedByDefault,
        imageUrl: msg.imageUrl,
        fileUrl: msg.fileUrl,
        localPath: msg.localPath,
      };
      setAgentChatMessages((prev) => [...prev, item]);
    },
    [],
  );

  /** 确保用例已编译，返回 Instruction[]；并同步到当前面板状态 */
  const ensureLibraryCompiled = useCallback(
    async (caseId: string): Promise<InstructionDto[]> => {
      const compiled = await caseClient.connectorCompiled(caseId);
      if (!('empty' in compiled && compiled.empty)) {
        const bundle = compiled as ConnectedCompiledBundleDto;
        applyCompiledBundle(bundle);
        return bundle.instructions;
      }
      const bundle = await caseClient.connectorCompile(caseId);
      setLibraryOutline((prev) =>
        prev && prev.caseId === caseId
          ? {
              ...prev,
              hasCompiled: true,
              instructionCount: bundle.instructions?.length,
            }
          : prev,
      );
      setLibraryDetail((prev) =>
        prev && prev.caseId === caseId
          ? { ...prev, hasCompiled: true }
          : prev,
      );
      applyCompiledBundle(bundle);
      await refreshLibraryList();
      return bundle.instructions;
    },
    [applyCompiledBundle, refreshLibraryList],
  );

  /** 用例列表：运行整案 Instruction（未编译则先编译；已有本地编辑则优先用本地） */
  const runLibraryCase = useCallback(
    async (
      caseId: string,
    ): Promise<LibraryCaseRunResultInputDto | null> => {
      const generation = ++libraryRunGenerationRef.current;
      const startedAt = Date.now();
      setLoading(true);
      setAgentLoading(true);
      setError(null);
      setAgentError(null);
      agentAbortRequestedRef.current = false;

      const summary = libraryList.find((c) => c.caseId === caseId);
      let detailSnapshot: ConnectedCaseDetailDto | null = null;
      const instructionSummaries: LibraryCaseRunResultInputDto['instructionResults'] =
        [];
      let caseStatus: MidsceneTestStatus = 'passed';
      let caseReason: string | undefined;

      try {
        if (librarySelectedId !== caseId) {
          await selectLibraryCase(caseId);
        }
        if (libraryRunGenerationRef.current !== generation) {
          return null;
        }
        setLoading(true);
        detailSnapshot =
          libraryDetail?.caseId === caseId
            ? libraryDetail
            : await caseClient.connectorCase(caseId).catch(() => null);

        const instructions =
          librarySelectedId === caseId && libraryInstructions.length > 0
            ? libraryInstructions
            : await ensureLibraryCompiled(caseId);
        if (libraryRunGenerationRef.current !== generation) {
          return null;
        }
        if (instructions.length === 0) {
          setError('编译结果为空，无法运行');
          caseStatus = 'failed';
          caseReason = '编译结果为空';
          return {
            caseId,
            title: summary?.title ?? caseId,
            path: summary?.path ?? detailSnapshot?.path,
            priority: summary?.priority ?? detailSnapshot?.priority,
            sourceFields: detailSnapshot?.sourceFields,
            status: caseStatus,
            durationMs: Date.now() - startedAt,
            reason: caseReason,
            instructionResults: [],
          };
        }
        const title =
          summary?.title ??
          libraryOutline?.title ??
          detailSnapshot?.title ??
          caseId;
        const entries: AgentInstructionEntry[] = instructions.map(
          (instruction, i) => ({
            instruction,
            label: `${title} · #${i + 1}`,
            sourceHint: `library:${caseId}`,
          }),
        );
        applyImportedEntries(entries);
        let previousInstructionId: string | null = null;
        const casePreconditions =
          detailSnapshot?.preconditions ??
          libraryDetail?.preconditions ??
          null;
        for (let stepIdx = 0; stepIdx < entries.length; stepIdx += 1) {
          const entry = entries[stepIdx]!;
          if (libraryRunGenerationRef.current !== generation) {
            caseStatus = 'interrupted';
            caseReason = 'cancelled';
            break;
          }
          if (agentAbortRequestedRef.current) {
            caseStatus = 'interrupted';
            caseReason = 'aborted';
            break;
          }
          const stepStarted = Date.now();
          const result = await runInstructionEntry(entry, {
            useTrailGate: true,
            casePreconditions:
              stepIdx === 0 ? casePreconditions : null,
            applyGate: stepIdx === 0,
          });
          const stepDuration = Date.now() - stepStarted;
          let screenshotDataUrl =
            result?.visualEvidence?.annotated?.dataUrl ||
            result?.visualEvidence?.screenshot?.dataUrl;
          if (!screenshotDataUrl) {
            const shot = await executorClient
              .getDeviceScreenshot()
              .catch(() => null);
            if (shot?.ok && shot.dataUrl) screenshotDataUrl = shot.dataUrl;
          }
          const actionText = (entry.instruction.actions ?? [])
            .map((a) => (typeof a === 'string' ? a : String(a)))
            .filter(Boolean)
            .join('\n');
          const expectationText =
            typeof entry.instruction.expectation === 'string'
              ? entry.instruction.expectation
              : entry.instruction.expectation != null
                ? JSON.stringify(entry.instruction.expectation, null, 2)
                : '';
          const executorCommands: string[] = [];
          for (const turn of result?.turns ?? []) {
            if (!turn || typeof turn !== 'object') continue;
            const entryTurn = turn as {
              kind?: string;
              turn?: {
                command?: string;
                toolCalls?: Array<{
                  arguments?: { prompt?: string; command?: string };
                }>;
              };
            };
            if (entryTurn.kind !== 'plan' || !entryTurn.turn) continue;
            const cmd = entryTurn.turn.command?.trim();
            if (cmd) {
              executorCommands.push(cmd);
              continue;
            }
            for (const tc of entryTurn.turn.toolCalls ?? []) {
              const c = (
                tc.arguments?.prompt ??
                tc.arguments?.command ??
                ''
              ).trim();
              if (c) executorCommands.push(c);
            }
          }
          instructionSummaries!.push({
            instructionId: entry.instruction.instructionId,
            label: entry.label,
            action: actionText || undefined,
            expectation: expectationText || undefined,
            executorCommands:
              executorCommands.length > 0
                ? [...new Set(executorCommands)]
                : undefined,
            satisfied: Boolean(result?.satisfied),
            status: result?.status ?? (result?.satisfied ? 'completed' : 'failed'),
            reason: result?.reason,
            durationMs: stepDuration,
            screenshotDataUrl,
          });
          if (libraryRunGenerationRef.current !== generation) {
            caseStatus = 'interrupted';
            caseReason = 'cancelled';
            break;
          }
          if (agentAbortRequestedRef.current) {
            caseStatus = 'interrupted';
            caseReason = 'aborted';
            break;
          }
          if (result && result.status === 'aborted') {
            caseStatus = 'interrupted';
            caseReason = result.reason || 'aborted';
            break;
          }

          const currentId = entry.instruction.instructionId;
          if (previousInstructionId) {
            if (result?.satisfied) {
              setLibraryInstructions((prev) =>
                promotePreviousEvidenceOnSuccessorSuccess(
                  prev,
                  previousInstructionId!,
                  currentId,
                ),
              );
            } else {
              setLibraryInstructions((prev) =>
                markPreviousEvidenceFalsePositive(
                  prev,
                  previousInstructionId!,
                  currentId,
                  result?.reason,
                ),
              );
            }
          }

          if (result && !result.satisfied) {
            caseStatus = 'failed';
            caseReason = result.reason || 'unsatisfied';
            setAgentError(
              `停止于 ${entry.label}：${result.reason || 'unsatisfied'}`,
            );
            break;
          }
          previousInstructionId = currentId;
          const list = libraryInstructionsRef.current;
          const isLast =
            list.length > 0 &&
            list[list.length - 1]?.instructionId === currentId;
          if (result?.satisfied && isLast) {
            setLibraryInstructions((prev) =>
              promoteEvidenceAsCaseTail(prev, currentId),
            );
          }
        }

        return {
          caseId,
          title,
          path: summary?.path ?? detailSnapshot?.path,
          priority: summary?.priority ?? detailSnapshot?.priority,
          sourceFields: detailSnapshot?.sourceFields,
          status: caseStatus,
          durationMs: Date.now() - startedAt,
          reason: caseReason,
          instructionResults: instructionSummaries,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        setAgentError(message);
        return {
          caseId,
          title: summary?.title ?? caseId,
          path: summary?.path ?? detailSnapshot?.path,
          priority: summary?.priority ?? detailSnapshot?.priority,
          sourceFields: detailSnapshot?.sourceFields,
          status: 'failed',
          durationMs: Date.now() - startedAt,
          reason: message,
          instructionResults: instructionSummaries,
        };
      } finally {
        if (libraryRunGenerationRef.current === generation) {
          setActiveInstructionId(null);
          setLoading(false);
          setAgentLoading(false);
        }
      }
    },
    [
      librarySelectedId,
      libraryInstructions,
      libraryList,
      libraryDetail,
      libraryOutline?.title,
      selectLibraryCase,
      ensureLibraryCompiled,
      applyImportedEntries,
      runInstructionEntry,
    ],
  );

  /** 刷新 Run Session 列表 */
  const refreshRunSessions = useCallback(async () => {
    try {
      const list = await caseClient.listRunSessions(
        libraryUrl.trim() || LIBRARY_BASE,
      );
      setLibraryRunSessions(list);
    } catch {
      setLibraryRunSessions([]);
    }
  }, [libraryUrl]);

  const patchActiveRunSession = useCallback(
    async (
      sessionId: string,
      body: Parameters<typeof caseClient.patchRunSession>[1],
    ) => {
      const s = await caseClient.patchRunSession(
        sessionId,
        body,
        libraryUrl.trim() || LIBRARY_BASE,
      );
      setActiveRunSession(s);
      activeRunSessionIdRef.current = s.sessionId;
      try {
        localStorage.setItem('omc.library.activeRunSessionId', s.sessionId);
      } catch {
        /* ignore */
      }
      await refreshRunSessions();
      return s;
    },
    [libraryUrl, refreshRunSessions],
  );

  const resultToSessionCaseStatus = (
    result: LibraryCaseRunResultInputDto | null,
  ): LibraryRunSessionDto['cases'][number]['status'] => {
    if (!result) return 'interrupted';
    if (result.status === 'passed') return 'passed';
    if (result.status === 'interrupted') return 'interrupted';
    return 'failed';
  };

  /** 跑完一案后：PATCH session + 增量写报告 */
  const persistSessionCaseResult = useCallback(
    async (
      sessionId: string,
      result: LibraryCaseRunResultInputDto,
    ): Promise<LibraryRunSessionDto> => {
      const status = resultToSessionCaseStatus(result);
      const session = await patchActiveRunSession(sessionId, {
        cursorCaseId: null,
        cases: [
          {
            caseId: result.caseId,
            status,
            title: result.title,
            result,
          },
        ],
      });
      const completedInputs: LibraryCaseRunResultInputDto[] = session.cases
        .filter((c) => c.result)
        .map((c) => {
          const r = c.result!;
          return {
            caseId: r.caseId,
            title: r.title,
            path: r.path,
            priority: r.priority,
            sourceFields: r.sourceFields,
            status: r.status,
            durationMs: r.durationMs,
            reason: r.reason,
            instructionResults: r.instructionResults,
          };
        });
      if (completedInputs.length > 0) {
        try {
          const report = await caseClient.connectorSaveReport({
            groupName: session.groupName,
            groupDescription:
              session.groupDescription ??
              `Session ${session.sessionId} · ${completedInputs.length}/${session.cases.length}`,
            deviceType: 'android',
            cases: completedInputs,
            reportId: session.reportId,
            createdAt: session.createdAt,
            sessionId,
          });
          // 不自动跳转报告页；仅当用户已打开同一份报告时原地刷新
          if (activeLibraryReportIdRef.current === report.reportId) {
            setActiveLibraryReport(report);
          }
          await refreshLibraryReports();
          const nextSession = await patchActiveRunSession(sessionId, {
            reportId: report.reportId,
          });
          // 产物路径写在 session 落盘上，重新拉取
          try {
            const fresh = await caseClient.getRunSession(
              sessionId,
              libraryUrl.trim() || LIBRARY_BASE,
            );
            setActiveRunSession(fresh);
            return fresh;
          } catch {
            if (report.artifactsPath) {
              const withPath = {
                ...nextSession,
                artifactsPath: report.artifactsPath,
              };
              setActiveRunSession(withPath);
              return withPath;
            }
            return nextSession;
          }
        } catch (err) {
          console.warn(
            '[RunSession] incremental report failed:',
            err instanceof Error ? err.message : err,
          );
        }
      }
      return session;
    },
    [patchActiveRunSession, refreshLibraryReports, libraryUrl],
  );

  /**
   * 从 session 继续跑（Start / Resume 共用）。
   * fromCaseId：从该用例起往下跑；该用例无论 pass/fail 都会重跑。
   * 其后每选下一案时实时读 skipPassed/skipFailed（运行中可改勾选）。
   */
  const runSessionLoop = useCallback(
    async (
      sessionId: string,
      options?: { fromCaseId?: string | null },
    ) => {
      if (librarySequentialRunning) return;
      sessionPauseRef.current = false;
      sessionTerminateRef.current = false;
      agentAbortRequestedRef.current = false;
      setLibrarySequentialRunning(true);
      setError(null);
      setAgentError(null);
      try {
        let session = await caseClient.getRunSession(
          sessionId,
          libraryUrl.trim() || LIBRARY_BASE,
        );
        setActiveRunSession(session);
        activeRunSessionIdRef.current = session.sessionId;

        // 刷新后可能残留 running；标 interrupted，Resume 可继续跑
        const stuckRunning = session.cases.filter((c) => c.status === 'running');
        if (stuckRunning.length > 0) {
          session = await patchActiveRunSession(sessionId, {
            cursorCaseId: null,
            cases: stuckRunning.map((c) => ({
              caseId: c.caseId,
              status: 'interrupted' as const,
              title: c.title,
              result: c.result ?? {
                caseId: c.caseId,
                title: c.title,
                status: 'interrupted' as const,
                durationMs: 0,
                reason: 'interrupted',
                instructionResults: [],
              },
            })),
          });
        }

        session = await patchActiveRunSession(sessionId, { status: 'running' });

        const fromCaseId = options?.fromCaseId?.trim() || '';
        let startIndex = 0;
        let forceRerunCaseId: string | null = null;
        if (fromCaseId) {
          const idx = session.cases.findIndex((c) => c.caseId === fromCaseId);
          if (idx >= 0) {
            startIndex = idx;
            forceRerunCaseId = fromCaseId;
          }
        }

        /** 选下一案时实时读勾选（ref），决定是否跳过 */
        const shouldSkipCase = (status: string): boolean => {
          if (status === 'pending' || status === 'interrupted') return false;
          if (status === 'passed') return skipPassedCasesRef.current;
          if (status === 'failed') return skipFailedCasesRef.current;
          return true;
        };

        for (let i = startIndex; i < session.cases.length; i++) {
          const item = session.cases[i]!;
          const forceThis =
            forceRerunCaseId != null && item.caseId === forceRerunCaseId;
          // 起点用例强制重跑；其后按实时勾选跳过成功/失败
          if (!forceThis && shouldSkipCase(item.status)) continue;
          if (forceThis) forceRerunCaseId = null;
          if (sessionPauseRef.current || sessionTerminateRef.current) break;

          session = await patchActiveRunSession(sessionId, {
            cursorCaseId: item.caseId,
            cases: [{ caseId: item.caseId, status: 'running' }],
          });

          const result = await runLibraryCase(item.caseId);

          if (sessionTerminateRef.current) {
            await patchActiveRunSession(sessionId, {
              status: 'terminated',
              cursorCaseId: null,
              cases: [
                {
                  caseId: item.caseId,
                  status: 'interrupted',
                  title: item.title,
                  result: result ?? {
                    caseId: item.caseId,
                    title: item.title,
                    status: 'interrupted',
                    durationMs: 0,
                    reason: 'terminated',
                    instructionResults: [],
                  },
                },
              ],
            });
            break;
          }

          if (sessionPauseRef.current || result?.status === 'interrupted') {
            const interruptedResult: LibraryCaseRunResultInputDto =
              result ?? {
                caseId: item.caseId,
                title: item.title,
                status: 'interrupted',
                durationMs: 0,
                reason: 'paused',
                instructionResults: [],
              };
            if (interruptedResult.status !== 'interrupted') {
              interruptedResult.status = 'interrupted';
              interruptedResult.reason =
                interruptedResult.reason || 'paused';
            }
            await persistSessionCaseResult(sessionId, interruptedResult);
            await patchActiveRunSession(sessionId, {
              status: 'paused',
              cursorCaseId: null,
            });
            break;
          }

          if (result) {
            session = await persistSessionCaseResult(sessionId, result);
          }

          if (sessionPauseRef.current || sessionTerminateRef.current) {
            await patchActiveRunSession(sessionId, {
              status: sessionTerminateRef.current ? 'terminated' : 'paused',
              cursorCaseId: null,
            });
            break;
          }
        }

        session = await caseClient.getRunSession(
          sessionId,
          libraryUrl.trim() || LIBRARY_BASE,
        );
        setActiveRunSession(session);
        const hasRunnable = session.cases.some((c) => {
          if (c.status === 'pending' || c.status === 'interrupted') return true;
          if (c.status === 'passed' && !skipPassedCasesRef.current) return true;
          if (c.status === 'failed' && !skipFailedCasesRef.current) return true;
          return false;
        });
        if (
          !sessionPauseRef.current &&
          !sessionTerminateRef.current &&
          session.status === 'running'
        ) {
          await patchActiveRunSession(sessionId, {
            status: hasRunnable ? 'paused' : 'completed',
            cursorCaseId: null,
          });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLibrarySequentialRunning(false);
        agentAbortRequestedRef.current = false;
      }
    },
    [
      librarySequentialRunning,
      libraryUrl,
      patchActiveRunSession,
      persistSessionCaseResult,
      runLibraryCase,
    ],
  );

  /** 依次运行用例 → 创建 Session 并启动；已选 Session 则续跑（跳过 pass/fail） */
  const runLibrarySequentially = useCallback(
    async (caseIds?: string[]) => {
      if (libraryList.length === 0) return;
      const idSet =
        caseIds && caseIds.length > 0 ? new Set(caseIds) : null;
      const targets = idSet
        ? libraryList.filter((c) => idSet.has(c.caseId))
        : libraryList;
      if (targets.length === 0) return;

      const existing = activeRunSession;
      const canReuseSession =
        !!existing &&
        existing.status !== 'terminated' &&
        !librarySequentialRunning;

      if (canReuseSession && existing) {
        const known = new Set(existing.caseIds);
        const toAppend = targets
          .filter((t) => !known.has(t.caseId))
          .map((t) => ({ caseId: t.caseId, title: t.title }));
        if (toAppend.length > 0) {
          await patchActiveRunSession(existing.sessionId, {
            appendCases: toAppend,
          });
        }
        await runSessionLoop(existing.sessionId, {
          fromCaseId: idSet ? targets[0]?.caseId : undefined,
        });
        return;
      }

      setActiveLibraryReport(null);
      activeLibraryReportIdRef.current = null;
      const titles: Record<string, string> = {};
      for (const t of targets) titles[t.caseId] = t.title;
      const session = await caseClient.createRunSession(
        {
          caseIds: targets.map((t) => t.caseId),
          titles,
          groupName:
            libraryStatus?.source?.displayName ?? 'Cowork CSV library run',
          groupDescription: `依次运行 ${targets.length} 条`,
        },
        libraryUrl.trim() || LIBRARY_BASE,
      );
      setActiveRunSession(session);
      activeRunSessionIdRef.current = session.sessionId;
      try {
        localStorage.setItem(
          'omc.library.activeRunSessionId',
          session.sessionId,
        );
      } catch {
        /* ignore */
      }
      await refreshRunSessions();
      await runSessionLoop(session.sessionId);
    },
    [
      activeRunSession,
      libraryList,
      librarySequentialRunning,
      libraryStatus?.source?.displayName,
      libraryUrl,
      patchActiveRunSession,
      refreshRunSessions,
      runSessionLoop,
    ],
  );

  /** 依次编译用例（未传 / 空则编译全部） */
  const compileLibrarySequentially = useCallback(
    async (caseIds?: string[]) => {
      if (libraryList.length === 0) return;
      const idSet =
        caseIds && caseIds.length > 0 ? new Set(caseIds) : null;
      const targets = idSet
        ? libraryList.filter((c) => idSet.has(c.caseId))
        : libraryList;
      if (targets.length === 0) return;

      setError(null);
      for (const item of targets) {
        if (agentAbortRequestedRef.current) break;
        await compileLibraryCase(item.caseId);
      }
    },
    [libraryList, compileLibraryCase],
  );

  const openLibraryReport = useCallback(async (reportId: string) => {
    // 不占用全局 loading，便于运行中查看报告
    setError(null);
    try {
      const report = await caseClient.connectorGetReport(reportId);
      activeLibraryReportIdRef.current = report.reportId;
      setActiveLibraryReport(report);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const closeLibraryReport = useCallback(() => {
    activeLibraryReportIdRef.current = null;
    setActiveLibraryReport(null);
  }, []);

  const writebackLibraryReport = useCallback(async () => {
    if (!activeLibraryReport) return;
    setLibraryReportWritingBack(true);
    setError(null);
    try {
      const res = await caseClient.connectorWritebackReport(
        activeLibraryReport.reportId,
      );
      const refreshed = await caseClient.connectorGetReport(res.reportId);
      activeLibraryReportIdRef.current = refreshed.reportId;
      setActiveLibraryReport(refreshed);
      await refreshLibraryReports();
      await refreshLibraryList();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLibraryReportWritingBack(false);
    }
  }, [activeLibraryReport, refreshLibraryReports, refreshLibraryList]);

  const libraryBase = (libraryUrl.trim() || LIBRARY_BASE).replace(/\/$/, '');
  const reportTiedToActiveSession =
    !!activeLibraryReport &&
    !!activeRunSession?.sessionId &&
    activeRunSession.reportId === activeLibraryReport.reportId;
  const libraryReportHtmlUrl = reportTiedToActiveSession
    ? `${libraryBase}/api/library/run-sessions/${encodeURIComponent(activeRunSession!.sessionId)}/artifacts/`
    : activeLibraryReport
      ? `${libraryBase}/api/library/reports/${encodeURIComponent(activeLibraryReport.reportId)}/html`
      : null;
  const libraryReportArtifactsPath = reportTiedToActiveSession
    ? (activeRunSession?.artifactsPath ??
      activeLibraryReport?.artifactsPath ??
      null)
    : (activeLibraryReport?.artifactsPath ?? null);

  /** Instructions 列表：跑当前一步；成功后若有下一步则只跑下一步做 Golden 验证 */
  const runLibraryInstruction = useCallback(
    async (instruction: InstructionDto) => {
      // 取消整案连跑 / 其它单步
      libraryRunGenerationRef.current += 1;
      const generation = libraryRunGenerationRef.current;
      agentAbortRequestedRef.current = true;
      try {
        const streamId = activeStreamIdRef.current;
        if (streamId) {
          await agentClient.abort({ streamId }).catch(() => undefined);
        }
      } catch {
        // ignore
      }
      agentAbortRequestedRef.current = false;

      setAgentLoading(true);
      setAgentError(null);
      try {
        const title =
          libraryOutline?.title ?? librarySelectedId ?? 'library';
        const stepOrder =
          typeof instruction.metadata?.stepOrder === 'number'
            ? instruction.metadata.stepOrder
            : undefined;
        const entry: AgentInstructionEntry = {
          instruction,
          label:
            stepOrder != null ? `${title} · #${stepOrder}` : `${title} · 单步`,
          sourceHint: librarySelectedId
            ? `library:${librarySelectedId}:single`
            : 'library:single',
        };
        applyImportedEntries([entry]);
        if (libraryRunGenerationRef.current !== generation) return;

        const result = await runInstructionEntry(entry);
        if (libraryRunGenerationRef.current !== generation) return;
        if (agentAbortRequestedRef.current) return;
        if (!result || result.status === 'aborted') return;

        const currentId = instruction.instructionId;
        const next = findNextInstruction(
          libraryInstructionsRef.current,
          currentId,
        );

        if (!result.satisfied) {
          setAgentError(result.reason || 'unsatisfied');
          return;
        }

        // 末步：直接 Golden
        if (!next) {
          setLibraryInstructions((prev) =>
            promoteEvidenceAsCaseTail(prev, currentId),
          );
          setAgentChatMessages((prev) => [
            ...prev,
            {
              id: `ve-tail-${Date.now()}`,
              role: 'system',
              at: new Date().toISOString(),
              text: '末步成功 — Visual Evidence 已升为 Golden（无需下游验证）',
              verdict: 'passed',
            },
          ]);
          return;
        }

        // 非末步：只再跑下一步，用于验证当前 candidate → Golden
        const nextOrder =
          typeof next.metadata?.stepOrder === 'number'
            ? next.metadata.stepOrder
            : undefined;
        const nextEntry: AgentInstructionEntry = {
          instruction: next,
          label:
            nextOrder != null
              ? `${title} · #${nextOrder}（验证上一步 Golden）`
              : `${title} · 下一步（验证上一步 Golden）`,
          sourceHint: librarySelectedId
            ? `library:${librarySelectedId}:validate-next`
            : 'library:validate-next',
        };
        applyImportedEntries([entry, nextEntry]);
        setAgentChatMessages((prev) => [
          ...prev,
          {
            id: `ve-validate-${Date.now()}`,
            role: 'system',
            at: new Date().toISOString(),
            text: `单步成功 — 自动运行下一步以验证当前 Visual Evidence（不连跑后续）`,
          },
        ]);

        const nextResult = await runInstructionEntry(nextEntry);
        if (libraryRunGenerationRef.current !== generation) return;
        if (agentAbortRequestedRef.current) return;

        if (nextResult?.satisfied) {
          setLibraryInstructions((prev) => {
            let nextList = promotePreviousEvidenceOnSuccessorSuccess(
              prev,
              currentId,
              next.instructionId,
            );
            // 若验证步本身是末步，也升 Golden
            const still = findNextInstruction(nextList, next.instructionId);
            if (!still) {
              nextList = promoteEvidenceAsCaseTail(
                nextList,
                next.instructionId,
              );
            }
            return nextList;
          });
          setAgentChatMessages((prev) => [
            ...prev,
            {
              id: `ve-ok-${Date.now()}`,
              role: 'system',
              at: new Date().toISOString(),
              text: '下游验证通过 — 当前步 Visual Evidence 已升为 Golden（true-positive）',
              verdict: 'passed',
            },
          ]);
        } else if (nextResult) {
          setLibraryInstructions((prev) =>
            markPreviousEvidenceFalsePositive(
              prev,
              currentId,
              next.instructionId,
              nextResult.reason,
            ),
          );
          setAgentError(
            `下游验证失败：${nextResult.reason || 'unsatisfied'} — 当前步 Evidence 标为 false-positive`,
          );
        }
      } catch (err) {
        setAgentError(err instanceof Error ? err.message : String(err));
      } finally {
        if (libraryRunGenerationRef.current === generation) {
          setActiveInstructionId(null);
          setAgentLoading(false);
        }
      }
    },
    [
      libraryOutline?.title,
      librarySelectedId,
      applyImportedEntries,
      runInstructionEntry,
    ],
  );

  const stopAgent = useCallback(async () => {
    // 递增 generation 会让进行中的 runLibraryCase finally 跳过清理；
    // 因此这里必须主动清 loading，否则暂停后「继续」会一直被 busy 禁用。
    libraryRunGenerationRef.current += 1;
    const streamId = activeStreamIdRef.current;
    agentAbortRequestedRef.current = true;
    setActiveInstructionId(null);
    setLoading(false);
    setAgentLoading(false);
    try {
      const tasks: Promise<unknown>[] = [
        executorClient.abort('aborted by user'),
      ];
      if (streamId) {
        tasks.push(agentClient.abort({ streamId }));
      }
      await Promise.all(tasks);
      const instructionId = activeInstructionId;
      if (instructionId) {
        setAgentRunStates((prev) => ({
          ...prev,
          [instructionId]: {
            ...prev[instructionId],
            instructionId,
            status: 'aborted',
            finishedAt: new Date().toISOString(),
          },
        }));
      }
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : String(err));
    }
  }, [activeInstructionId]);

  const pauseLibraryRunSession = useCallback(async () => {
    sessionPauseRef.current = true;
    const sid = activeRunSessionIdRef.current;
    // 先落盘暂停态，列表徽章立即更新；刷新后也不再卡在 running
    if (sid) {
      try {
        const cur = await caseClient.getRunSession(
          sid,
          libraryUrl.trim() || LIBRARY_BASE,
        );
        const running = cur.cases.find((c) => c.status === 'running');
        await patchActiveRunSession(sid, {
          status: 'paused',
          cursorCaseId: null,
          cases: running
            ? [
                {
                  caseId: running.caseId,
                  status: 'interrupted',
                  title: running.title,
                  result: {
                    caseId: running.caseId,
                    title: running.title,
                    status: 'interrupted',
                    durationMs: 0,
                    reason: 'paused',
                    instructionResults: [],
                  },
                },
              ]
            : undefined,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
    await stopAgent();
  }, [libraryUrl, patchActiveRunSession, stopAgent]);

  const terminateLibraryRunSession = useCallback(async () => {
    sessionTerminateRef.current = true;
    sessionPauseRef.current = true;
    const sid = activeRunSessionIdRef.current;
    if (sid) {
      try {
        const cur = await caseClient.getRunSession(
          sid,
          libraryUrl.trim() || LIBRARY_BASE,
        );
        const running = cur.cases.find((c) => c.status === 'running');
        await patchActiveRunSession(sid, {
          status: 'terminated',
          cursorCaseId: null,
          cases: running
            ? [
                {
                  caseId: running.caseId,
                  status: 'interrupted',
                  title: running.title,
                  result: {
                    caseId: running.caseId,
                    title: running.title,
                    status: 'interrupted',
                    durationMs: 0,
                    reason: 'terminated',
                    instructionResults: [],
                  },
                },
              ]
            : undefined,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
    await stopAgent();
  }, [libraryUrl, patchActiveRunSession, stopAgent]);

  const resumeLibraryRunSession = useCallback(
    async (sessionId?: string, fromCaseId?: string | null) => {
      const sid = sessionId ?? activeRunSessionIdRef.current;
      if (!sid) return;
      await runSessionLoop(sid, {
        fromCaseId: fromCaseId?.trim() || undefined,
      });
    },
    [runSessionLoop],
  );

  /** 将 Session 中失败用例恢复为待跑（列表 ✗ 徽章可点） */
  const resetSessionCaseToPending = useCallback(
    async (caseId: string) => {
      const sid = activeRunSessionIdRef.current;
      if (!sid || !caseId.trim()) return;
      try {
        const cur = await caseClient.getRunSession(
          sid,
          libraryUrl.trim() || LIBRARY_BASE,
        );
        const item = cur.cases.find((c) => c.caseId === caseId);
        if (!item || item.status !== 'failed') return;
        const reopenSession =
          cur.status === 'completed' || cur.status === 'terminated';
        await patchActiveRunSession(sid, {
          ...(reopenSession ? { status: 'paused' as const } : {}),
          cases: [
            {
              caseId,
              status: 'pending',
              title: item.title,
            },
          ],
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [libraryUrl, patchActiveRunSession],
  );

  /** 选中 Session：孤儿 running（FE 未在跑）归一为 paused + interrupted */
  const selectLibraryRunSession = useCallback(
    async (sessionId: string | null) => {
      if (!sessionId) {
        setActiveRunSession(null);
        activeRunSessionIdRef.current = null;
        try {
          localStorage.removeItem('omc.library.activeRunSessionId');
        } catch {
          /* ignore */
        }
        return;
      }
      let session = await caseClient.getRunSession(
        sessionId,
        libraryUrl.trim() || LIBRARY_BASE,
      );

      /**
       * CLI / 远端可能正在跑该 session。
       * 旧逻辑会把「本页未驱动的 running」当成 orphan 打断，导致 CLI↔FE 不同步。
       * 现改为：直接跟随远端状态，不改写。
       */
      const remoteRunning =
        session.status === 'running' && !librarySequentialRunning;
      if (remoteRunning) {
        setActiveRunSession(session);
        activeRunSessionIdRef.current = session.sessionId;
        try {
          localStorage.setItem(
            'omc.library.activeRunSessionId',
            session.sessionId,
          );
        } catch {
          /* ignore */
        }
        // 不自动跳转报告页；仅当用户已打开同一份报告时原地刷新
        if (
          session.reportId &&
          activeLibraryReportIdRef.current === session.reportId
        ) {
          try {
            const report = await caseClient.connectorGetReport(session.reportId);
            setActiveLibraryReport(report);
          } catch {
            /* report may not exist yet */
          }
        }
        return;
      }

      setActiveRunSession(session);
      activeRunSessionIdRef.current = session.sessionId;
      try {
        localStorage.setItem(
          'omc.library.activeRunSessionId',
          session.sessionId,
        );
      } catch {
        /* ignore */
      }
      // 不自动跳转报告页；仅当用户已打开同一份报告时原地刷新
      if (
        session.reportId &&
        activeLibraryReportIdRef.current === session.reportId
      ) {
        try {
          const report = await caseClient.connectorGetReport(session.reportId);
          setActiveLibraryReport(report);
        } catch {
          /* report may not exist yet */
        }
      }
    },
    [librarySequentialRunning, libraryUrl],
  );

  // 挂载时恢复 session 列表与上次选中
  useEffect(() => {
    void refreshRunSessions();
    try {
      const sid = localStorage.getItem('omc.library.activeRunSessionId');
      if (sid) {
        void selectLibraryRunSession(sid).catch(() => undefined);
      }
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [libraryUrl]);

  /**
   * CLI 跑批时：轮询 session 列表 + 当前 session 详情，同步用例面板状态。
   * 若发现远端 running 且本端未驱动，自动跟随该 session。
   */
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (cancelled) return;
      try {
        const base = libraryUrl.trim() || LIBRARY_BASE;
        const list = await caseClient.listRunSessions(base);
        if (cancelled) return;
        setLibraryRunSessions(list);
        // 同步用例列表（hasCompiled 等），CLI compile 后面板能更新
        void refreshLibraryList().catch(() => undefined);
        if (librarySequentialRunningRef.current) return;
        const remote =
          list.find((s) => s.status === 'running') ??
          list.find((s) => s.status === 'paused');
        const currentId = activeRunSessionIdRef.current;
        if (remote && remote.sessionId !== currentId && remote.status === 'running') {
          await selectLibraryRunSession(remote.sessionId);
          return;
        }
        const followId = currentId ?? remote?.sessionId;
        if (!followId) return;
        const detail = await caseClient.getRunSession(followId, base);
        if (cancelled) return;
        setActiveRunSession(detail);
        activeRunSessionIdRef.current = detail.sessionId;
        // 不自动跳转报告页；仅当用户已打开同一份报告时原地刷新
        if (
          detail.reportId &&
          activeLibraryReportIdRef.current === detail.reportId
        ) {
          try {
            const report = await caseClient.connectorGetReport(detail.reportId);
            if (!cancelled) {
              setActiveLibraryReport(report);
            }
          } catch {
            /* ignore */
          }
        }
      } catch {
        /* ignore transient */
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [libraryUrl, selectLibraryRunSession, refreshLibraryList]);

  /**
   * 镜像 CLI `device act` / grow freeform：轮询 executor /activity → 对话流。
   * Agent playground_run 路径已由 SSE+UniversalPlayground 覆盖，此处补 silent freeform。
   */
  useEffect(() => {
    let cancelled = false;
    let since: string | null = null;
    const seen = new Set<string>();
    const tick = async () => {
      if (cancelled) return;
      try {
        const res = await executorClient.listActivity(since ?? undefined);
        if (cancelled || !res.items?.length) return;
        for (const item of res.items) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          setAgentChatMessages((prev) => [
            ...prev,
            {
              id: `exec-${item.id}`,
              at: item.at,
              role: item.ok ? 'system' : 'system',
              eventType: 'executor.freeform',
              text: item.ok
                ? `控机 · ${item.prompt}${item.durationMs != null ? ` · ${item.durationMs}ms` : ''}`
                : `控机失败 · ${item.prompt} · ${item.error ?? 'error'}`,
              verdict: item.ok ? undefined : 'failed',
              collapsedByDefault: item.prompt.length > 160,
            },
          ]);
        }
        const last = res.items[res.items.length - 1];
        if (last?.at) since = last.at;
      } catch {
        /* ignore */
      }
    };
    // 首次只锚定游标，避免把历史灌进对话
    void executorClient.listActivity().then((res) => {
      if (cancelled) return;
      since = res.latestAt;
      for (const item of res.items ?? []) seen.add(item.id);
    });
    const timer = setInterval(() => void tick(), 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const compileAll = useCallback(
    async (caseId?: string) => {
      const id = caseId ?? caseDefinition?.caseId ?? session?.caseId;
      if (!id) return;
      setLoading(true);
      setError(null);
      try {
        const res = await caseClient.compileCase(id);
        setCompiledItems(res.items);
        if (res.items[0] && selectedStepOrder == null) {
          setSelectedStepOrder(res.items[0].step.order);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [caseDefinition?.caseId, session?.caseId, selectedStepOrder],
  );

  const compileSelected = useCallback(async () => {
    const id = caseDefinition?.caseId ?? session?.caseId;
    if (!id || selectedStepOrder == null) return;
    setLoading(true);
    setError(null);
    try {
      const res = await caseClient.compileCase(id, {
        stepOrder: selectedStepOrder,
        promptOverride: prompt.trim() || undefined,
      });
      const item = res.items[0];
      if (!item) return;
      setCompiledItems((prev) => {
        const next = prev.filter((p) => p.step.order !== item.step.order);
        next.push(item);
        next.sort((a, b) => a.step.order - b.step.order);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [caseDefinition?.caseId, session?.caseId, selectedStepOrder, prompt]);

  const selectCase = useCallback(
    async (caseId: string) => {
      if (!caseId) return;
      setLoading(true);
      setError(null);
      try {
        const [{ session: created, run }, { context: ctx }, detail, compiled] =
          await Promise.all([
            caseClient.createSession(caseId),
            stubClient.getContext(caseId),
            caseClient.getCaseSteps(caseId),
            caseClient.compileCase(caseId),
          ]);
        setSession(created);
        setCaseRun(run);
        setCaseDefinition(detail.definition);
        setCompiledItems(compiled.items);
        setSelectedStepOrder(compiled.items[0]?.step.order ?? 1);
        setLastInstructionResult(null);
        setContext(ctx);
        setSteps(detail.case.steps);
        setPrompt('');
        setTestLoopStatus(null);
        setRightPanelView('case');
        await Promise.all([
          refreshArtifacts(caseId),
          refreshRegression(caseId),
        ]);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [refreshArtifacts, refreshRegression],
  );

  const setRunMode = useCallback(
    async (mode: RunMode) => {
      if (!session) return;
      const { session: next } = await caseClient.setRunMode(
        session.sessionId,
        mode,
      );
      setSession(next);
    },
    [session],
  );

  const applyStepResult = useCallback(
    async (result: {
      session: OrchestratorSession;
      run?: CaseRunDto;
      instructionResult?: InstructionResultDto;
      verdict?: string;
      testLoopStatus?: TestLoopStatus;
      mtpResult?: unknown;
    }) => {
      setSession(result.session);
      if (result.run) setCaseRun(result.run);
      if (result.instructionResult) {
        setLastInstructionResult(result.instructionResult);
      } else if (
        result.mtpResult &&
        typeof result.mtpResult === 'object' &&
        result.mtpResult !== null &&
        'episodeId' in result.mtpResult
      ) {
        setLastInstructionResult(result.mtpResult as InstructionResultDto);
      }
      if (result.testLoopStatus) {
        setTestLoopStatus(result.testLoopStatus);
      } else {
        await refreshTestLoopStatus();
      }
      if (result.session.caseId) {
        const { context: ctx } = await stubClient.getContext(
          result.session.caseId,
        );
        setContext(ctx);
        await refreshArtifacts(result.session.caseId);
        await refreshRegression(result.session.caseId);
      }
      setError(result.verdict === 'failed' ? '步骤执行失败，可重试或跳过' : null);
    },
    [refreshTestLoopStatus, refreshArtifacts, refreshRegression],
  );

  const runStep = useCallback(
    async (action: 'next' | 'retry' | 'skip') => {
      if (!session) return;
      setLoading(true);
      setError(null);
      try {
        const call =
          action === 'retry'
            ? caseClient.stepRetry
            : action === 'skip'
              ? caseClient.stepSkip
              : caseClient.stepNext;
        const result = await call(
          session.sessionId,
          action === 'skip' ? undefined : prompt || undefined,
        );
        await applyStepResult(result);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        await refreshTestLoopStatus();
      } finally {
        setLoading(false);
      }
    },
    [session, prompt, applyStepResult, refreshTestLoopStatus],
  );

  const runNextStep = useCallback(() => runStep('next'), [runStep]);
  const runRetryStep = useCallback(() => runStep('retry'), [runStep]);
  const runSkipStep = useCallback(() => runStep('skip'), [runStep]);

  const runAllRemaining = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      let currentId = session.sessionId;
      for (let i = 0; i < 50; i++) {
        const result = await caseClient.stepNext(
          currentId,
          prompt.trim() || undefined,
        );
        await applyStepResult(result);
        currentId = result.session.sessionId;
        if (
          result.run.status === 'completed' ||
          result.run.status === 'failed' ||
          result.run.status === 'aborted' ||
          result.verdict === 'failed'
        ) {
          break;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [session, prompt, applyStepResult]);

  const runAbort = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const result = await caseClient.abortRun(session.sessionId);
      await applyStepResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [session, applyStepResult]);

  const runNextStepWithPrompt = useCallback(
    async (overridePrompt?: string) => {
      if (!session) {
        throw new Error('请先在右侧创建编排会话（选择 case）');
      }
      setLoading(true);
      setError(null);
      try {
        const result = await caseClient.stepNext(
          session.sessionId,
          overridePrompt?.trim() || undefined,
        );
        await applyStepResult(result);
        return result;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        await refreshTestLoopStatus();
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [session, applyStepResult, refreshTestLoopStatus],
  );

  const approveStep = useCallback(async () => {
    if (!session?.currentStepId) return;
    setLoading(true);
    setError(null);
    try {
      const result = await caseClient.stepApprove(
        session.sessionId,
        session.currentStepId,
      );
      await applyStepResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [session, applyStepResult]);

  const captureSnapshot = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const stepId =
        session.currentStepId ?? `step-${session.stepCursor + 1}`;
      const result = await executorClient.captureSample(
        session.sessionId,
        stepId,
      );
      if (result.testLoopStatus) setTestLoopStatus(result.testLoopStatus);
      if (session.caseId) {
        const { context: ctx } = await stubClient.getContext(session.caseId);
        setContext(ctx);
        await refreshArtifacts(session.caseId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [session, refreshArtifacts]);

  const annotateCurrent = useCallback(
    async (note: string) => {
      if (!session?.caseId) return;
      const stepId =
        session.currentStepId ?? `step-${session.stepCursor + 1}`;
      const { context: ctx } = await stubClient.annotate(
        session.sessionId,
        session.caseId,
        stepId,
        ['marked'],
        note,
      );
      setContext(ctx);
    },
    [session],
  );

  const runVitest = useCallback(async () => {
    setLoading(true);
    try {
      await stubClient.runVitest();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    rightPanelView,
    setRightPanelView,
    cases,
    session,
    caseRun,
    caseDefinition,
    compiledItems,
    selectedStepOrder,
    setSelectedStepOrder,
    lastInstructionResult,
    context,
    steps,
    loading,
    error,
    prompt,
    caseOk,
    agentOk,
    agentHealth,
    executorOk,
    deviceId,
    playgroundOk,
    playgroundUrl,
    scrcpyOk,
    scrcpyUrl,
    testLoopStatus,
    artifactFiles,
    vitestState,
    reports,
    regression,
    setPrompt,
    selectCase,
    compileAll,
    compileSelected,
    setRunMode,
    runNextStep,
    runNextStepWithPrompt,
    runRetryStep,
    runSkipStep,
    runAllRemaining,
    runAbort,
    approveStep,
    captureSnapshot,
    annotateCurrent,
    runVitest,
    refreshCases,
    refreshHealth,
    refreshTestLoopStatus,
    activeInstructionId,
    agentError,
    agentLoading,
    libraryStatus,
    libraryUrl,
    setLibraryUrl,
    goalSpaceUrl,
    setGoalSpaceUrl,
    goalSpaceConnected,
    goalSpaceBusy,
    goalSpaceError,
    goalSpaceSpaces,
    selectedGoalSpaceIds,
    activeGoalSpaceId,
    goalSpaceSessions,
    activeGoalSpaceSessionId,
    connectGoalSpace,
    disconnectGoalSpace,
    refreshGoalSpaceSpaces,
    refreshGoalSpaceSessions,
    toggleGoalSpaceId,
    setActiveGoalSpaceId,
    setActiveGoalSpaceSessionId,
    libraryList,
    libraryQuery,
    setLibraryQuery,
    librarySelectedId,
    libraryOutline,
    libraryDetail,
    libraryCaseJson,
    libraryInstructions,
    libraryCompiledCount,
    compileProgress,
    connectCaseLibrary,
    disconnectCaseLibrary,
    refreshLibraryList,
    reorderLibraryCases,
    selectLibraryCase,
    compileLibraryCase,
    runLibraryCase,
    runLibrarySequentially,
    pauseLibraryRunSession,
    resumeLibraryRunSession,
    terminateLibraryRunSession,
    resetSessionCaseToPending,
    selectLibraryRunSession,
    refreshRunSessions,
    compileLibrarySequentially,
    libraryReports,
    activeLibraryReport,
    libraryReportHtmlUrl,
    libraryReportArtifactsPath,
    libraryReportWritingBack,
    librarySequentialRunning,
    skipPassedCases,
    setSkipPassedCases,
    skipFailedCases,
    setSkipFailedCases,
    activeRunSession,
    libraryRunSessions,
    refreshLibraryReports,
    openLibraryReport,
    closeLibraryReport,
    writebackLibraryReport,
    runLibraryInstruction,
    updateLibraryCaseJson,
    updateLibraryInstruction,
    insertLibraryInstruction,
    removeLibraryInstruction,
    reviewLibraryEvidence,
    saveLibraryCompiled,
    libraryAutoSaving,
    persistLibraryRule,
    stopAgent,
    agentChatMessages,
    agentSseOk,
    clearAgentChat,
    appendAgentChat,
    playgroundExternalRun,
    clearPlaygroundExternalRun,
    runPlaygroundAct,
    onPlaygroundExternalRunResult,
  };
}
