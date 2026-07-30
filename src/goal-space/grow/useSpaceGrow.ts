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

export type LogicDraftSlice = {
  groups: Array<{ id: string; label: string }>;
  states: Array<{
    id: string;
    groupId: string;
    label: string;
    discriminators?: string[];
    keyframeId?: string;
  }>;
  edges: Array<{
    id: string;
    fromStateId: string;
    toStateId: string;
    action: string;
  }>;
};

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
  /** 业务落盘 featureBindings（含 spaceId）；goal-space 不写盘 */
  onFeatureBindingsExport?: (
    exportBundle: import('../../types/console.js').CaseSpaceBindingsExportDto,
  ) => void;
};

function draftFromViewModel(vm: SpaceGraphViewModel): LogicDraftSlice {
  return {
    groups: vm.groups.map((g) => ({ id: g.id, label: g.label })),
    states: vm.states.map((s) => ({
      id: s.id,
      groupId: s.groupId,
      label: s.label,
      discriminators: s.discriminators,
      ...(s.keyframeId ? { keyframeId: s.keyframeId } : {}),
    })),
    edges: vm.edges.map((e) => ({
      id: e.id,
      fromStateId: e.fromStateId,
      toStateId: e.toStateId,
      action: e.action,
    })),
  };
}

export function useSpaceGrow(args: UseSpaceGrowArgs) {
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [coverage, setCoverage] = useState<string | null>(null);
  const [statusLine, setStatusLine] = useState<string | null>(null);
  const [viewModel, setViewModel] = useState<SpaceGraphViewModel | null>(null);
  const [previewCaseId, setPreviewCaseId] = useState<string | null>(null);
  const [draftSaving, setDraftSaving] = useState(false);

  const pausedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const argsRef = useRef(args);
  argsRef.current = args;
  const runIdRef = useRef<string | null>(null);
  runIdRef.current = runId;
  const busyRef = useRef(false);
  busyRef.current = busy;

  const applySnapshot = useCallback(
    (run: Parameters<typeof projectSpaceGraphViewModel>[0]) => {
      if (run && 'runId' in run && run.runId) {
        setRunId(run.runId);
        runIdRef.current = run.runId;
      }
      const vm = projectSpaceGraphViewModel(run);
      if (vm) setViewModel(vm);
    },
    [],
  );

  const viewModelRef = useRef(viewModel);
  viewModelRef.current = viewModel;

  const patchDraft = useCallback(
    async (
      next:
        | LogicDraftSlice
        | ((prev: LogicDraftSlice) => LogicDraftSlice),
    ) => {
      const a = argsRef.current;
      const rid = runIdRef.current;
      const spaceId = a.spaceId.trim();
      if (!rid || !spaceId) {
        throw new Error('无活跃 builder run，无法改图');
      }
      const vm = viewModelRef.current;
      const base = vm
        ? draftFromViewModel(vm)
        : {
            groups: [{ id: 'g_default', label: '默认分区' }],
            states: [],
            edges: [],
          };
      const draft = typeof next === 'function' ? next(base) : next;
      setViewModel({
        groups: draft.groups,
        states: draft.states,
        edges: draft.edges,
        pendingStateIds: [],
        pendingEdgeIds: [],
        meta: {
          runId: rid,
          caseId: vm?.meta.caseId,
          episodeStatus: vm?.meta.episodeStatus,
          draftStats: {
            states: draft.states.length,
            edges: draft.edges.length,
          },
        },
      });
      setDraftSaving(true);
      try {
        const saved = await a.client.patchBuilderDraft(spaceId, rid, draft);
        applySnapshot(saved);
        if (saved.sessionId) {
          await a.onSessionRefresh?.(saved.sessionId);
        }
      } finally {
        setDraftSaving(false);
      }
    },
    [applySnapshot],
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
    runIdRef.current = null;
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
          onFeatureBindingsExport: (exp) => {
            a.onFeatureBindingsExport?.(exp);
            void caseClient
              .putSpaceBindingsExport({
                spaceId: exp.spaceId,
                runId: exp.runId,
                caseId: exp.caseId,
                featureBindings: exp.featureBindings,
                compiled: exp.compiled,
                producedAt: exp.producedAt,
              })
              .then((r) => {
                a.onChat?.({
                  role: 'system',
                  eventType: 'space_builder.feature_bindings',
                  text: `featureBindings 已回传用例库 · space=${exp.spaceId} · cases=${r.caseIds.join(',') || String(r.saved)}`,
                });
              })
              .catch((err) => {
                a.onChat?.({
                  role: 'system',
                  eventType: 'space_builder.feature_bindings',
                  text: `featureBindings 回传用例库失败（不阻断生长）：${err instanceof Error ? err.message : String(err)}`,
                });
              });
          },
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
      // 保留 runId + viewModel，便于生长中/结束后继续改图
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

  /**
   * 选中 Space 时加载最近一次 builder-run 的 draft 到预览。
   * 生长草稿落在 builder-runs/，不会自动进 session；无此步则选中后图空白。
   */
  const hydrateLatestRun = useCallback(async (targetSpaceId?: string) => {
    const a = argsRef.current;
    const sid = (targetSpaceId ?? a.spaceId).trim();
    if (!sid) {
      setViewModel(null);
      setRunId(null);
      runIdRef.current = null;
      setCoverage(null);
      return;
    }
    if (busyRef.current) return;
    try {
      const runs = await a.client.listBuilderRuns(sid);
      const head = runs[0];
      if (!head) {
        setViewModel(null);
        setRunId(null);
        runIdRef.current = null;
        setCoverage(null);
        setStatusLine('该 Space 尚无 builder-run 草稿');
        return;
      }
      const detail = await a.client.getBuilderRun(sid, head.runId);
      applySnapshot(detail);
      const cov = detail.coverage ?? detail.compiled?.coverage;
      setCoverage(
        cov
          ? `coverage ${(cov.ratio * 100).toFixed(0)}% (${cov.bound}/${cov.total}) · S=${detail.draftStats?.states ?? detail.draft?.states?.length ?? 0} E=${detail.draftStats?.edges ?? detail.draft?.edges?.length ?? 0}`
          : `run ${detail.runId} · ${detail.status} · S=${detail.draft?.states?.length ?? 0} E=${detail.draft?.edges?.length ?? 0}`,
      );
      setStatusLine(
        `已加载 builder-run ${detail.runId}（${detail.status}）· S=${detail.draft?.states?.length ?? 0} E=${detail.draft?.edges?.length ?? 0}`,
      );
    } catch (e) {
      setViewModel(null);
      setRunId(null);
      runIdRef.current = null;
      setStatusLine(e instanceof Error ? e.message : String(e));
    }
  }, [applySnapshot]);

  return useMemo(
    () => ({
      busy,
      paused,
      runId,
      coverage,
      statusLine,
      viewModel,
      previewCaseId,
      draftSaving,
      start,
      pause,
      resume,
      stop,
      patchDraft,
      hydrateLatestRun,
    }),
    [
      busy,
      paused,
      runId,
      coverage,
      statusLine,
      viewModel,
      previewCaseId,
      draftSaving,
      start,
      pause,
      resume,
      stop,
      patchDraft,
      hydrateLatestRun,
    ],
  );
}
