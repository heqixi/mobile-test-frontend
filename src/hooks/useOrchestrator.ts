import { useCallback, useEffect, useRef, useState } from 'react';
import { agentClient } from '../api/agent/client';
import { caseClient } from '../api/case/client';
import { LIBRARY_BASE } from '../api/config';
import { executorClient } from '../api/executor/client';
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
  MidsceneTestStatus,
  OrchestratorSession,
  RunMode,
  TestLoopStatus,
} from '../types/console';

export type { RightPanelView };

function toAgentEntries(
  items: CompileCaseItemDto[],
  sourceHint: string,
): AgentInstructionEntry[] {
  return items.map((item) => ({
    instruction: item.instruction,
    label: `#${item.step.order} ${item.step.intent.slice(0, 48)}${
      item.step.intent.length > 48 ? '…' : ''
    }`,
    sourceHint,
  }));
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

  const [agentEntries, setAgentEntries] = useState<AgentInstructionEntry[]>(
    [],
  );
  const [selectedInstructionId, setSelectedInstructionId] = useState<
    string | null
  >(null);
  const [agentRunStates, setAgentRunStates] = useState<
    Record<string, AgentInstructionRunState>
  >({});
  const [activeInstructionId, setActiveInstructionId] = useState<string | null>(
    null,
  );
  const [connectorCaseId, setConnectorCaseId] = useState('');
  const [agentError, setAgentError] = useState<string | null>(null);
  const [agentLoading, setAgentLoading] = useState(false);

  const [libraryStatus, setLibraryStatus] = useState<ConnectorStatusDto | null>(
    null,
  );
  const [libraryUrl, setLibraryUrl] = useState(LIBRARY_BASE);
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

  const [agentChatMessages, setAgentChatMessages] = useState<
    AgentChatMessage[]
  >([]);
  const [agentSseOk, setAgentSseOk] = useState(false);
  const [sseEpoch, setSseEpoch] = useState(0);
  const agentSseOkRef = useRef(false);
  const [agentChatFocus, setAgentChatFocus] = useState(false);
  const [playgroundExternalRun, setPlaygroundExternalRun] = useState<{
    id: string;
    command: string;
  } | null>(null);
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

  /** 常驻订阅 Agent SSE；按 activeStreamId 过滤进对话流 */
  useEffect(() => {
    const unsubscribe = agentClient.subscribeEvents(
      (event) => {
        const active = activeStreamIdRef.current;
        if (active && event.streamId && event.streamId !== active) return;
        setAgentChatMessages((prev) => [...prev, eventToChatMessage(event)]);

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

        if (
          event.type === 'turn.playground_run' &&
          event.requestId &&
          event.command
        ) {
          const requestId = event.requestId;
          const command = event.command;
          void (async () => {
            try {
              const res = await agentClient.ackPlaygroundRun(requestId);
              if (res?.ok !== true) return;
              setPlaygroundExternalRun({ id: requestId, command });
            } catch {
              // ack 失败（已超时回退 freeform）→ 不启动 UniversalPlayground，避免抢 /execute
            }
          })();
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
  }, [sseEpoch]);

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
    (entries: AgentInstructionEntry[]) => {
      setAgentEntries(entries);
      setAgentRunStates({});
      setActiveInstructionId(null);
      setAgentError(null);
      setSelectedInstructionId(
        entries[0]?.instruction.instructionId ?? null,
      );
    },
    [],
  );

  const importInstructionsFromCase = useCallback(async () => {
    if (!connectorCaseId) return;
    setAgentLoading(true);
    setAgentError(null);
    try {
      const res = await caseClient.compileCase(connectorCaseId);
      applyImportedEntries(
        toAgentEntries(
          res.items,
          `imported from compile ${connectorCaseId}`,
        ),
      );
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : String(err));
    } finally {
      setAgentLoading(false);
    }
  }, [connectorCaseId, applyImportedEntries]);

  const importInstructionsFromCompiled = useCallback(() => {
    if (compiledItems.length === 0) return;
    const caseId = caseDefinition?.caseId ?? session?.caseId ?? 'panel';
    applyImportedEntries(
      toAgentEntries(compiledItems, `synced from case panel (${caseId})`),
    );
  }, [
    compiledItems,
    caseDefinition?.caseId,
    session?.caseId,
    applyImportedEntries,
  ]);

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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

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

  const loadLibraryInstructions = useCallback(async () => {
    if (!librarySelectedId) return;
    setLoading(true);
    setError(null);
    try {
      let instructions = libraryInstructions;
      if (instructions.length === 0) {
        const compiled = await caseClient.connectorCompiled(librarySelectedId);
        if ('empty' in compiled && compiled.empty) {
          setError('该用例尚无已编译 Instruction，请先编译');
          return;
        }
        instructions = (compiled as ConnectedCompiledBundleDto).instructions;
      }
      const title = libraryOutline?.title ?? librarySelectedId;
      applyImportedEntries(
        instructions.map((instruction, i) => ({
          instruction,
          label: `${title}${instructions.length > 1 ? ` #${i + 1}` : ''}`,
          sourceHint: `library:${librarySelectedId}`,
        })),
      );
      setAgentChatFocus(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [
    librarySelectedId,
    libraryOutline?.title,
    libraryInstructions,
    applyImportedEntries,
  ]);

  useEffect(() => {
    void refreshLibraryStatus();
  }, [refreshLibraryStatus]);

  const clearAgentInstructions = useCallback(() => {
    setAgentEntries([]);
    setSelectedInstructionId(null);
    setAgentRunStates({});
    setActiveInstructionId(null);
    setAgentError(null);
    setLastInstructionResult(null);
  }, []);

  const runInstructionEntry = useCallback(
    async (entry: AgentInstructionEntry) => {
      const instructionId = entry.instruction.instructionId;
      const streamId =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `stream-${Date.now()}`;
      activeStreamIdRef.current = streamId;
      agentAbortRequestedRef.current = false;
      setAgentChatFocus(true);

      // SSE 断开时强制重建订阅，否则只有本地 system 气泡、收不到 turn.user
      if (!agentSseOkRef.current) {
        setSseEpoch((n) => n + 1);
        await new Promise((r) => setTimeout(r, 400));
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
        const enriched = enrichInstructionForRun(
          entry.instruction,
          libraryInstructionsRef.current,
        );
        const result = await agentClient.runInstruction(enriched, {
          streamId,
        });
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
    [],
  );

  const runOneInstruction = useCallback(
    async (instructionId: string) => {
      const entry = agentEntries.find(
        (e) => e.instruction.instructionId === instructionId,
      );
      if (!entry) return null;
      return runInstructionEntry(entry);
    },
    [agentEntries, runInstructionEntry],
  );

  const clearAgentChat = useCallback(() => {
    setAgentChatMessages([]);
    activeStreamIdRef.current = null;
  }, []);

  const runSelectedInstruction = useCallback(async () => {
    if (!selectedInstructionId) return;
    setAgentLoading(true);
    setAgentError(null);
    agentAbortRequestedRef.current = false;
    try {
      await runOneInstruction(selectedInstructionId);
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : String(err));
    } finally {
      setActiveInstructionId(null);
      setAgentLoading(false);
    }
  }, [selectedInstructionId, runOneInstruction]);

  const runAllInstructions = useCallback(async () => {
    if (agentEntries.length === 0) return;
    setAgentLoading(true);
    setAgentError(null);
    agentAbortRequestedRef.current = false;
    try {
      let previousInstructionId: string | null = null;
      for (const entry of agentEntries) {
        if (agentAbortRequestedRef.current) break;
        setSelectedInstructionId(entry.instruction.instructionId);
        const result = await runInstructionEntry(entry);
        if (agentAbortRequestedRef.current) break;
        if (result && result.status === 'aborted') break;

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
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : String(err));
    } finally {
      setActiveInstructionId(null);
      setAgentLoading(false);
    }
  }, [agentEntries, runInstructionEntry]);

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
        setAgentChatFocus(true);
        let previousInstructionId: string | null = null;
        for (const entry of entries) {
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
          setSelectedInstructionId(entry.instruction.instructionId);
          const stepStarted = Date.now();
          const result = await runInstructionEntry(entry);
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
          instructionSummaries!.push({
            instructionId: entry.instruction.instructionId,
            label: entry.label,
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

  /** 依次运行用例（未传 / 空则跑全部） */
  const runLibrarySequentially = useCallback(
    async (caseIds?: string[]) => {
      if (libraryList.length === 0) return;
      const idSet =
        caseIds && caseIds.length > 0 ? new Set(caseIds) : null;
      const targets = idSet
        ? libraryList.filter((c) => idSet.has(c.caseId))
        : libraryList;
      if (targets.length === 0) return;

      setLibrarySequentialRunning(true);
      setActiveLibraryReport(null);
      setError(null);
      setAgentError(null);
      agentAbortRequestedRef.current = false;
      const createdAt = new Date().toISOString();
      const cases: LibraryCaseRunResultInputDto[] = [];
      try {
        for (const item of targets) {
          if (agentAbortRequestedRef.current) break;
          const result = await runLibraryCase(item.caseId);
          if (result) cases.push(result);
          if (agentAbortRequestedRef.current) break;
          if (result?.status === 'interrupted') break;
        }
        if (cases.length === 0) return;
        const report = await caseClient.connectorSaveReport({
          groupName:
            libraryStatus?.source?.displayName ?? 'Cowork CSV library run',
          groupDescription: `依次运行 ${cases.length}/${targets.length} 条`,
          deviceType: 'android',
          cases,
          createdAt,
        });
        setActiveLibraryReport(report);
        await refreshLibraryReports();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLibrarySequentialRunning(false);
      }
    },
    [
      libraryList,
      libraryStatus?.source?.displayName,
      runLibraryCase,
      refreshLibraryReports,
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
    setLoading(true);
    setError(null);
    try {
      const report = await caseClient.connectorGetReport(reportId);
      setActiveLibraryReport(report);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const closeLibraryReport = useCallback(() => {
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
      setActiveLibraryReport(refreshed);
      await refreshLibraryReports();
      await refreshLibraryList();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLibraryReportWritingBack(false);
    }
  }, [activeLibraryReport, refreshLibraryReports, refreshLibraryList]);

  const libraryReportHtmlUrl = activeLibraryReport
    ? `${(libraryUrl.trim() || LIBRARY_BASE).replace(/\/$/, '')}/api/library/reports/${encodeURIComponent(activeLibraryReport.reportId)}/html`
    : null;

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
        setSelectedInstructionId(instruction.instructionId);
        setAgentChatFocus(true);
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
        setSelectedInstructionId(next.instructionId);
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
    libraryRunGenerationRef.current += 1;
    const streamId = activeStreamIdRef.current;
    agentAbortRequestedRef.current = true;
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
        setConnectorCaseId(caseId);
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
    agentEntries,
    selectedInstructionId,
    setSelectedInstructionId,
    agentRunStates,
    activeInstructionId,
    connectorCaseId,
    setConnectorCaseId,
    agentError,
    agentLoading,
    importInstructionsFromCase,
    importInstructionsFromCompiled,
    clearAgentInstructions,
    libraryStatus,
    libraryUrl,
    setLibraryUrl,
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
    compileLibrarySequentially,
    libraryReports,
    activeLibraryReport,
    libraryReportHtmlUrl,
    libraryReportWritingBack,
    librarySequentialRunning,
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
    loadLibraryInstructions,
    runSelectedInstruction,
    runAllInstructions,
    stopAgent,
    agentChatMessages,
    agentSseOk,
    agentChatFocus,
    setAgentChatFocus,
    clearAgentChat,
    playgroundExternalRun,
    clearPlaygroundExternalRun: () => setPlaygroundExternalRun(null),
  };
}
