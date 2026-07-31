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

/** 服务端 builder-run 仍需暂停/停止控件的状态（与本地 busy 解耦） */
export function isLiveBuilderRunStatus(status: string | null | undefined): boolean {
  return status === 'running' || status === 'blocked' || status === 'awaiting_device';
}

type SnapshotRun = Parameters<typeof projectSpaceGraphViewModel>[0] & {
  status?: string;
  awaitingDevice?: boolean;
  paused?: boolean;
};

export function useSpaceGrow(args: UseSpaceGrowArgs) {
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [runStatus, setRunStatus] = useState<string | null>(null);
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

  const applySnapshot = useCallback((run: SnapshotRun | null | undefined) => {
    if (run && 'runId' in run && run.runId) {
      setRunId(run.runId);
      runIdRef.current = run.runId;
    }
    if (run && typeof run.status === 'string' && run.status) {
      // awaiting_device 可能只出现在 orch 投影；磁盘 status 仍是 running
      const st =
        run.awaitingDevice && run.status === 'running'
          ? 'awaiting_device'
          : run.status;
      setRunStatus(st);
      if (typeof run.paused === 'boolean') {
        pausedRef.current = run.paused;
        setPaused(run.paused);
      }
    }
    const vm = projectSpaceGraphViewModel(run);
    if (vm) setViewModel(vm);
  }, []);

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
    setRunStatus(null);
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
      abortRef.current = null;
      // 本地循环结束不等于服务端终态：保留 runStatus，便于继续显示暂停/停止
      if (!pausedRef.current) {
        setPaused(false);
      }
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
    const a = argsRef.current;
    const rid = runIdRef.current ?? runId;
    if (rid && a.spaceId.trim()) {
      void a.client
        .pauseBuilderRun(a.spaceId.trim(), rid)
        .then((detail) => {
          applySnapshot(detail as SnapshotRun);
        })
        .catch((err) => {
          setStatusLine(
            `暂停请求失败：${err instanceof Error ? err.message : String(err)}`,
          );
        });
    }
  }, [runId, applySnapshot]);

  const resume = useCallback(() => {
    pausedRef.current = false;
    setPaused(false);
    setStatusLine('生长继续…');
    argsRef.current.onChat?.({
      role: 'system',
      eventType: 'space_builder.resume',
      text: '生长继续',
    });
    const a = argsRef.current;
    const rid = runIdRef.current ?? runId;
    if (rid && a.spaceId.trim()) {
      void a.client
        .resumeBuilderRun(a.spaceId.trim(), rid)
        .then((detail) => {
          applySnapshot(detail as SnapshotRun);
        })
        .catch((err) => {
          setStatusLine(
            `继续请求失败：${err instanceof Error ? err.message : String(err)}`,
          );
        });
    }
  }, [runId, applySnapshot]);

  const stop = useCallback(() => {
    pausedRef.current = false;
    setPaused(false);
    abortRef.current?.abort();
    const a = argsRef.current;
    const rid = runIdRef.current ?? runId;
    if (rid && a.spaceId.trim()) {
      void a.client
        .cancelBuilderRun(a.spaceId.trim(), rid)
        .then((detail) => {
          applySnapshot(detail as SnapshotRun);
          setStatusLine(`生长已停止：${detail.status}`);
        })
        .catch(() => {
          setRunStatus('cancelled');
          setStatusLine('生长已停止');
        });
    } else {
      setRunStatus(null);
    }
    setStatusLine('正在停止生长…');
  }, [runId, applySnapshot]);

  /**
   * 选中 Space 时加载最近一次 builder-run 的 draft 到预览。
   * 生长草稿落在 builder-runs/，不会自动进 session；无此步则选中后图空白。
   * 若服务端仍 running，会露出暂停/停止（不依赖本地 busy）。
   */
  const hydrateLatestRun = useCallback(async (targetSpaceId?: string) => {
    const a = argsRef.current;
    const sid = (targetSpaceId ?? a.spaceId).trim();
    if (!sid) {
      setViewModel(null);
      setRunId(null);
      runIdRef.current = null;
      setRunStatus(null);
      setCoverage(null);
      return;
    }
    if (busyRef.current) return;
    try {
      const runs = await a.client.listBuilderRuns(sid);
      // 优先最新仍活跃的 run，否则退回列表头
      const head =
        runs.find((r) => isLiveBuilderRunStatus(r.status)) ?? runs[0];
      if (!head) {
        setViewModel(null);
        setRunId(null);
        runIdRef.current = null;
        setRunStatus(null);
        setCoverage(null);
        setStatusLine('该 Space 尚无 builder-run 草稿');
        return;
      }
      const detail = await a.client.getBuilderRun(sid, head.runId);
      applySnapshot(detail as SnapshotRun);
      const cov = detail.coverage ?? detail.compiled?.coverage;
      setCoverage(
        cov
          ? `coverage ${(cov.ratio * 100).toFixed(0)}% (${cov.bound}/${cov.total}) · S=${detail.draftStats?.states ?? detail.draft?.states?.length ?? 0} E=${detail.draftStats?.edges ?? detail.draft?.edges?.length ?? 0}`
          : `run ${detail.runId} · ${detail.status} · S=${detail.draft?.states?.length ?? 0} E=${detail.draft?.edges?.length ?? 0}`,
      );
      const live = isLiveBuilderRunStatus(detail.status) || detail.awaitingDevice;
      setStatusLine(
        live
          ? `服务端生长仍在进行：${detail.runId}（${detail.status}${detail.awaitingDevice ? ' · awaiting_device' : ''}）· 可用暂停/停止`
          : `已加载 builder-run ${detail.runId}（${detail.status}）· S=${detail.draft?.states?.length ?? 0} E=${detail.draft?.edges?.length ?? 0}`,
      );
    } catch (e) {
      setViewModel(null);
      setRunId(null);
      runIdRef.current = null;
      setRunStatus(null);
      setStatusLine(e instanceof Error ? e.message : String(e));
    }
  }, [applySnapshot]);

  const serverActive = isLiveBuilderRunStatus(runStatus);
  /** 本地循环中，或服务端 run 未终态：都要显示暂停/停止 */
  const active = busy || serverActive;

  return useMemo(
    () => ({
      busy,
      active,
      paused,
      runId,
      runStatus,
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
      active,
      paused,
      runId,
      runStatus,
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
