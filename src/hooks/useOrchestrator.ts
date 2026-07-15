import { useCallback, useEffect, useState } from 'react';
import { caseClient } from '../api/case/client';
import { executorClient } from '../api/executor/client';
import { healthClient } from '../api/health';
import { stubClient } from '../api/stubs';
import type { RightPanelView } from '../panels/shell';
import type {
  CaseDefinitionDto,
  CaseRunDto,
  CaseStaticContext,
  CaseSummary,
  CompileCaseItemDto,
  InstructionResultDto,
  OrchestratorSession,
  RunMode,
  TestLoopStatus,
} from '../types/console';

export type { RightPanelView };

/**
 * 编排 hook：Case 编译可视化为主，Run 驱动为辅。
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
  };
}
