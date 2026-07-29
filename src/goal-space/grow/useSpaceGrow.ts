/**
 * React 订阅封装：Panel 只拿 viewModel + 意图 API。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import { caseClient } from '../../api/case/client.js';
import type { GoalSpaceClient } from '../../api/goal-space/client.js';
import type { DeviceVerifyPort } from './DeviceVerifyPort.js';
import {
  runSpaceGrow,
  type LibraryCaseInput,
  type SpaceGrowChatMessage,
} from './SpaceGrowController.js';
import {
  projectSpaceGraphViewModel,
  type SpaceGraphViewModel,
} from './spaceGraphProjector.js';

export type UseSpaceGrowArgs = {
  client: GoalSpaceClient;
  device: DeviceVerifyPort;
  spaceId: string;
  /** 已有 open session；否则由 Panel 先 createSession 再传入 */
  ensureSessionId: () => Promise<string>;
  libraryCaseIds?: string[];
  onChat?: (msg: SpaceGrowChatMessage) => void;
  onClearChat?: () => void;
  onCaseChange?: (caseId: string) => void;
  onSessionRefresh?: (sessionId: string) => Promise<void>;
};

export function useSpaceGrow(args: UseSpaceGrowArgs) {
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [coverage, setCoverage] = useState<string | null>(null);
  const [statusLine, setStatusLine] = useState<string | null>(null);
  const [viewModel, setViewModel] = useState<SpaceGraphViewModel | null>(null);
  const [previewCaseId, setPreviewCaseId] = useState<string | null>(null);

  const pausedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const argsRef = useRef(args);
  argsRef.current = args;

  const applySnapshot = useCallback(
    (run: Parameters<typeof projectSpaceGraphViewModel>[0]) => {
      if (run && 'runId' in run && run.runId) {
        setRunId(run.runId);
      }
      const draftN = run?.draft?.states?.length ?? 0;
      const draftE = run?.draft?.edges?.length ?? 0;
      const stats = run?.draftStats;
      const vm = projectSpaceGraphViewModel(run);
      console.log('[SB:graph] snapshot', {
        runId: run && 'runId' in run ? run.runId : undefined,
        ep: run?.episode?.status,
        caseId: run?.episode?.caseCursor?.caseId,
        draftStates: draftN,
        draftEdges: draftE,
        draftStats: stats,
        draftIds: run?.draft?.states?.map((s) => s.id),
        vmStates: vm?.states.length ?? 0,
        vmEdges: vm?.edges.length ?? 0,
        vmIds: vm?.states.map((s) => s.id),
        pendingIds: vm?.pendingStateIds,
      });
      if (vm) setViewModel(vm);
    },
    [],
  );

  const start = useCallback(async () => {
    const a = argsRef.current;
    if (!a.spaceId.trim()) {
      setStatusLine('请先绑定目标 Space');
      return;
    }
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    pausedRef.current = false;
    setPaused(false);
    setBusy(true);
    setCoverage(null);
    setViewModel(null);
    setRunId(null);
    a.onClearChat?.();
    a.onChat?.({
      role: 'system',
      eventType: 'space_builder.start',
      text: `开始基于用例采样生长 Space ${a.spaceId}`,
    });

    try {
      const ids =
        a.libraryCaseIds && a.libraryCaseIds.length > 0
          ? a.libraryCaseIds
          : (await caseClient.connectorList()).map((c) => c.caseId);
      const capped = ids.slice(0, 12);
      const libraryCases: LibraryCaseInput[] = [];
      for (const id of capped) {
        if (abort.signal.aborted) throw new Error('已停止');
        const d = await caseClient.connectorCase(id);
        libraryCases.push({
          caseId: d.caseId,
          title: d.title,
          path: d.path,
          preconditions: d.preconditions,
          stepsText: d.stepsText,
          expectedText: d.expectedText,
          priority: d.priority,
        });
      }
      if (libraryCases[0]) {
        setPreviewCaseId(libraryCases[0].caseId);
        a.onCaseChange?.(libraryCases[0].caseId);
      }

      const sessionId = await a.ensureSessionId();
      const finished = await runSpaceGrow({
        client: a.client,
        device: a.device,
        spaceId: a.spaceId.trim(),
        sessionId,
        libraryCases,
        callbacks: {
          signal: abort.signal,
          isPaused: () => pausedRef.current,
          onSnapshot: applySnapshot,
          onChat: a.onChat,
          onCaseChange: (caseId) => {
            setPreviewCaseId(caseId);
            a.onCaseChange?.(caseId);
          },
          onStatus: setStatusLine,
        },
      });

      const cov = finished.coverage ?? finished.compiled?.coverage;
      setCoverage(
        cov
          ? `coverage ${(cov.ratio * 100).toFixed(0)}% (${cov.bound}/${cov.total}) · S=${finished.draftStats.states} E=${finished.draftStats.edges}`
          : `status=${finished.status}`,
      );
      const doneText =
        `Space 生长完成：${finished.status}` +
        (cov ? ` · bind ${cov.bound}/${cov.total}` : '') +
        (finished.lastError ? ` · ${finished.lastError}` : '');
      setStatusLine(doneText);
      a.onChat?.({
        role: 'system',
        eventType: 'space_builder.done',
        text:
          `生长结束：${finished.status}` +
          (cov ? ` · coverage ${cov.bound}/${cov.total}` : ''),
      });
      await a.onSessionRefresh?.(sessionId);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setStatusLine(msg);
      a.onChat?.({
        role: 'system',
        eventType: 'space_builder.error',
        text: msg,
      });
    } finally {
      setBusy(false);
      setPaused(false);
      pausedRef.current = false;
      abortRef.current = null;
      setRunId(null);
    }
  }, [applySnapshot]);

  const pause = useCallback(() => {
    pausedRef.current = true;
    setPaused(true);
    setStatusLine('生长已暂停（可继续）');
    argsRef.current.onChat?.({
      role: 'system',
      eventType: 'space_builder.pause',
      text: '生长已暂停',
    });
  }, []);

  const resume = useCallback(() => {
    pausedRef.current = false;
    setPaused(false);
    setStatusLine('生长继续…');
    argsRef.current.onChat?.({
      role: 'system',
      eventType: 'space_builder.resume',
      text: '生长继续',
    });
  }, []);

  const stop = useCallback(() => {
    pausedRef.current = false;
    setPaused(false);
    abortRef.current?.abort();
    const a = argsRef.current;
    const rid = runId;
    if (rid && a.spaceId.trim()) {
      void a.client
        .cancelBuilderRun(a.spaceId.trim(), rid)
        .catch(() => undefined);
    }
    setStatusLine('正在停止生长…');
  }, [runId]);

  return useMemo(
    () => ({
      busy,
      paused,
      runId,
      coverage,
      statusLine,
      viewModel,
      previewCaseId,
      start,
      pause,
      resume,
      stop,
    }),
    [
      busy,
      paused,
      runId,
      coverage,
      statusLine,
      viewModel,
      previewCaseId,
      start,
      pause,
      resume,
      stop,
    ],
  );
}
