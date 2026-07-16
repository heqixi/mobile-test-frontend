import { useCallback, useEffect, useRef, useState } from 'react';
import { agentClient } from '../api/agent/client';
import { caseClient } from '../api/case/client';
import { LIBRARY_BASE } from '../api/config';
import { executorClient } from '../api/executor/client';
import { healthClient } from '../api/health';
import { stubClient } from '../api/stubs';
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
  ConnectorStatusDto,
  InstructionDto,
  InstructionResultDto,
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
        text: `[${event.phase ?? 'user'}] ${text}`,
        collapsedByDefault: long(text),
      };
    }
    case 'turn.act':
      return {
        id,
        role: 'agent',
        at: event.at,
        streamId: event.streamId,
        eventType: event.type,
        text: [
          event.next === 'judge'
            ? 'Act → 直接 Judge'
            : `Act 命令: ${event.command ?? '(空)'}`,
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
    case 'turn.judge':
      return {
        id,
        role: 'judge',
        at: event.at,
        streamId: event.streamId,
        eventType: event.type,
        verdict: event.satisfied ? 'passed' : 'failed',
        text: [
          `Judge: ${event.satisfied ? 'satisfied' : 'unsatisfied'}`,
          event.reason ? `reason: ${event.reason}` : undefined,
          event.evidence ? `evidence: ${event.evidence}` : undefined,
        ]
          .filter(Boolean)
          .join('\n'),
        collapsedByDefault: long(
          `${event.reason ?? ''}\n${event.evidence ?? ''}`,
        ),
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
  const [playgroundUrl, setPlaygroundUrl] = useState('http://127.0.0.1:4098');
  const [scrcpyOk, setScrcpyOk] = useState<boolean | null>(null);
  const [scrcpyUrl, setScrcpyUrl] = useState('http://127.0.0.1:4098/preview');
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
  const [libraryCompiledCount, setLibraryCompiledCount] = useState(0);

  const [agentChatMessages, setAgentChatMessages] = useState<
    AgentChatMessage[]
  >([]);
  const [agentSseOk, setAgentSseOk] = useState(false);
  const [agentChatFocus, setAgentChatFocus] = useState(false);
  const [playgroundExternalRun, setPlaygroundExternalRun] = useState<{
    id: string;
    command: string;
  } | null>(null);
  const activeStreamIdRef = useRef<string | null>(null);
  const agentAbortRequestedRef = useRef(false);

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
  }, [refreshCases, refreshHealth, refreshVitest]);

  /** 常驻订阅 Agent SSE；按 activeStreamId 过滤进对话流 */
  useEffect(() => {
    const unsubscribe = agentClient.subscribeEvents(
      (event) => {
        const active = activeStreamIdRef.current;
        if (active && event.streamId && event.streamId !== active) return;
        setAgentChatMessages((prev) => [...prev, eventToChatMessage(event)]);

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
        onOpen: () => setAgentSseOk(true),
        onError: () => setAgentSseOk(false),
      },
    );
    return () => {
      unsubscribe();
      setAgentSseOk(false);
    };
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

  const connectCaseLibrary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const st = await caseClient.connectorConnect({
        baseUrl: libraryUrl.trim() || LIBRARY_BASE,
      });
      setLibraryStatus(st);
      await refreshLibraryList();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [libraryUrl, refreshLibraryList]);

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
      try {
        const bundle = await caseClient.connectorCompile(caseId);
        if (librarySelectedId === caseId) {
          setLibraryOutline((prev) =>
            prev
              ? {
                  ...prev,
                  hasCompiled: true,
                  instructionCount: bundle.instructions?.length,
                }
              : prev,
          );
          setLibraryDetail((prev) =>
            prev ? { ...prev, hasCompiled: true } : prev,
          );
          applyCompiledBundle(bundle);
        }
        await refreshLibraryList();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [librarySelectedId, applyCompiledBundle, refreshLibraryList],
  );

  const updateLibraryCaseJson = useCallback((next: unknown) => {
    const detail = next as ConnectedCaseDetailDto;
    setLibraryCaseJson(detail);
    setLibraryDetail(detail);
  }, []);

  const updateLibraryInstruction = useCallback(
    (index: number, next: InstructionDto) => {
      setLibraryInstructions((prev) => {
        const copy = [...prev];
        copy[index] = next;
        return copy;
      });
    },
    [],
  );

  const saveLibraryCompiled = useCallback(async () => {
    if (!librarySelectedId || libraryInstructions.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const bundle = await caseClient.connectorSyncCompiled(librarySelectedId, {
        caseId: librarySelectedId,
        instructions: libraryInstructions,
        compiledAt: new Date().toISOString(),
        sourceTag: 'panel-edit',
      });
      applyCompiledBundle(bundle);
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
      await refreshLibraryList();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [
    librarySelectedId,
    libraryInstructions,
    applyCompiledBundle,
    refreshLibraryList,
  ]);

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
      setAgentChatMessages([
        {
          id: `start-${streamId}`,
          role: 'system',
          at: new Date().toISOString(),
          streamId,
          text: `运行 Instruction · ${entry.label}`,
        },
      ]);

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
        const result = await agentClient.runInstruction(entry.instruction, {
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
      for (const entry of agentEntries) {
        if (agentAbortRequestedRef.current) break;
        setSelectedInstructionId(entry.instruction.instructionId);
        const result = await runInstructionEntry(entry);
        if (agentAbortRequestedRef.current) break;
        if (result && result.status === 'aborted') break;
        if (result && !result.satisfied) {
          setAgentError(
            `停止于 ${entry.label}：${result.reason || 'unsatisfied'}`,
          );
          break;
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
    async (caseId: string) => {
      setLoading(true);
      setAgentLoading(true);
      setError(null);
      setAgentError(null);
      agentAbortRequestedRef.current = false;
      try {
        if (librarySelectedId !== caseId) {
          await selectLibraryCase(caseId);
        }
        setLoading(true);
        const instructions =
          librarySelectedId === caseId && libraryInstructions.length > 0
            ? libraryInstructions
            : await ensureLibraryCompiled(caseId);
        if (instructions.length === 0) {
          setError('编译结果为空，无法运行');
          return;
        }
        const title =
          libraryList.find((c) => c.caseId === caseId)?.title ??
          libraryOutline?.title ??
          caseId;
        const entries: AgentInstructionEntry[] = instructions.map(
          (instruction, i) => ({
            instruction,
            label: `${title}${instructions.length > 1 ? ` #${i + 1}` : ''}`,
            sourceHint: `library:${caseId}`,
          }),
        );
        applyImportedEntries(entries);
        setAgentChatFocus(true);
        for (const entry of entries) {
          if (agentAbortRequestedRef.current) break;
          setSelectedInstructionId(entry.instruction.instructionId);
          const result = await runInstructionEntry(entry);
          if (agentAbortRequestedRef.current) break;
          if (result && result.status === 'aborted') break;
          if (result && !result.satisfied) {
            setAgentError(
              `停止于 ${entry.label}：${result.reason || 'unsatisfied'}`,
            );
            break;
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        setAgentError(message);
      } finally {
        setActiveInstructionId(null);
        setLoading(false);
        setAgentLoading(false);
      }
    },
    [
      librarySelectedId,
      libraryInstructions,
      libraryList,
      libraryOutline?.title,
      selectLibraryCase,
      ensureLibraryCompiled,
      applyImportedEntries,
      runInstructionEntry,
    ],
  );

  /** Instructions 列表：单步运行 */
  const runLibraryInstruction = useCallback(
    async (instruction: InstructionDto) => {
      setAgentLoading(true);
      setAgentError(null);
      agentAbortRequestedRef.current = false;
      try {
        const title =
          libraryOutline?.title ?? librarySelectedId ?? 'library';
        const entry: AgentInstructionEntry = {
          instruction,
          label: title,
          sourceHint: librarySelectedId
            ? `library:${librarySelectedId}`
            : undefined,
        };
        applyImportedEntries([entry]);
        setSelectedInstructionId(instruction.instructionId);
        setAgentChatFocus(true);
        await runInstructionEntry(entry);
      } catch (err) {
        setAgentError(err instanceof Error ? err.message : String(err));
      } finally {
        setActiveInstructionId(null);
        setAgentLoading(false);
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
    connectCaseLibrary,
    disconnectCaseLibrary,
    refreshLibraryList,
    selectLibraryCase,
    compileLibraryCase,
    runLibraryCase,
    runLibraryInstruction,
    updateLibraryCaseJson,
    updateLibraryInstruction,
    saveLibraryCompiled,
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
