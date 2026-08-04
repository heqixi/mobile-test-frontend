/**
 * React 订阅封装：Panel 只拿 viewModel + 意图 API。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { caseClient } from '../../api/case/client.js';
import type { GoalSpaceClient } from '../../api/goal-space/client.js';
import type { DeviceVerifyPort } from './DeviceVerifyPort.js';
import {
  envelopesToChat,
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
    summary?: string;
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
  /** 面板当前选中的 open session；无则 hydrate/working 走最近 run 的 session */
  sessionId?: string | null;
  /** 已有 open session；否则由 Panel 先 createSession 再传入 */
  ensureSessionId: () => Promise<string>;
  /** hydrate 解析到 session 后回写面板选中态 */
  onSessionResolved?: (session: import('../../api/goal-space/client.js').GoalSpaceSessionDto) => void;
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
      ...(s.summary ? { summary: s.summary } : {}),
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

/**
 * 磁盘上常残留 status=running / paused 的僵尸 run。
 * 仅当仍在等真机、或最近有更新时，才视为真正活跃（可继续跟/可 resume）。
 * 注意：paused  alone 不够——进程重启后落盘 paused 会永久卡住按钮。
 */
export function isActivelyLiveBuilderRun(detail: {
  status?: string | null;
  awaitingDevice?: boolean;
  pendingDevice?: unknown;
  paused?: boolean;
  updatedAt?: string;
}): boolean {
  if (!isLiveBuilderRunStatus(detail.status) && !detail.awaitingDevice) {
    return false;
  }
  if (detail.awaitingDevice || detail.pendingDevice) return true;
  const t = Date.parse(String(detail.updatedAt ?? ''));
  const recent = Number.isFinite(t) && Date.now() - t < 10 * 60 * 1000;
  // paused 必须配近期心跳，否则是僵尸暂停
  if (detail.paused) return recent;
  return recent;
}

const SCRATCH_SPACE_ID = '临时采样';

type SnapshotRun = Parameters<typeof projectSpaceGraphViewModel>[0] & {
  status?: string;
  awaitingDevice?: boolean;
  paused?: boolean;
  draft?: {
    groups?: unknown[];
    states?: unknown[];
    edges?: unknown[];
  } | null;
};

export function useSpaceGrow(args: UseSpaceGrowArgs) {
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [runStatus, setRunStatus] = useState<string | null>(null);
  /** observe-only 正挂着远端活跃 run（非僵尸 running） */
  const [followingRemote, setFollowingRemote] = useState(false);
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
  /** 切 Space / 并发 hydrate 防串台 */
  const spaceEpochRef = useRef(0);
  const hydrateEpochRef = useRef(0);

  /** 切换 Space 时立刻清生长控件态，避免旧 Space 的 paused/following 闪一下 */
  useEffect(() => {
    spaceEpochRef.current += 1;
    hydrateEpochRef.current += 1;
    if (busyRef.current) return;
    setFollowingRemote(false);
    pausedRef.current = false;
    setPaused(false);
    setRunId(null);
    runIdRef.current = null;
    setRunStatus(null);
    setCoverage(null);
    setStatusLine(null);
    setPreviewCaseId(null);
    // viewModel 留给 hydrate 覆盖，避免切 Space 瞬间图空白闪烁过狠；无稿时 hydrate 会清
  }, [args.spaceId]);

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
    }
    // paused 与 status 解耦：即使只有 paused 字段也要同步；缺省则保留本地意图
    if (run && typeof run.paused === 'boolean') {
      pausedRef.current = run.paused;
      setPaused(run.paused);
    }
    // 无 draft 的瘦快照（pause 兜底 / SSE meta）不得清空已有预览图
    if (run && run.draft != null) {
      const vm = projectSpaceGraphViewModel(run);
      if (vm) setViewModel(vm);
    }
  }, []);

  const followingRemoteRef = useRef(false);
  followingRemoteRef.current = followingRemote;
  const runStatusRef = useRef<string | null>(null);
  runStatusRef.current = runStatus;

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
      const sessionId = a.sessionId?.trim();
      const vm = viewModelRef.current;
      const base = vm
        ? draftFromViewModel(vm)
        : {
            groups: [{ id: 'g_default', label: '默认分区' }],
            states: [] as LogicDraftSlice['states'],
            edges: [] as LogicDraftSlice['edges'],
          };
      const draft = typeof next === 'function' ? next(base) : next;
      setViewModel({
        groups: draft.groups,
        states: draft.states,
        edges: draft.edges,
        pendingStateIds: [],
        pendingEdgeIds: [],
        meta: {
          runId: rid ?? vm?.meta.runId ?? 'session',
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
        const live =
          busyRef.current ||
          followingRemoteRef.current ||
          isLiveBuilderRunStatus(runStatusRef.current);
        if (live && rid && spaceId) {
          const saved = await a.client.patchBuilderDraft(spaceId, rid, draft);
          applySnapshot(saved);
          if (saved.sessionId) {
            await a.onSessionRefresh?.(saved.sessionId);
          }
          return;
        }
        if (!sessionId) {
          throw new Error('请先选择 Session，再编辑生长图');
        }
        const sess = await a.client.patchSessionLogicGraph(sessionId, {
          groups: draft.groups,
          states: draft.states,
          edges: draft.edges,
          replace: true,
        });
        await a.onSessionRefresh?.(sess.sessionId);
        setViewModel({
          groups: (sess.groups?.length
            ? sess.groups
            : draft.groups
          ).map((g) => ({ id: g.id, label: g.label })),
          states: (sess.states ?? draft.states).map((s) => ({
            id: s.id,
            groupId: s.groupId,
            label: s.label,
            discriminators: s.discriminators,
            ...('summary' in s && s.summary ? { summary: s.summary } : {}),
            ...(s.keyframeId ? { keyframeId: s.keyframeId } : {}),
          })),
          edges: (sess.edges ?? draft.edges).map((e) => ({
            id: e.id,
            fromStateId: e.fromStateId,
            toStateId: e.toStateId,
            action: e.action,
          })),
          pendingStateIds: [],
          pendingEdgeIds: [],
          meta: {
            runId: rid ?? 'session',
            caseId: vm?.meta.caseId,
            episodeStatus: vm?.meta.episodeStatus,
            draftStats: {
              states: (sess.states ?? draft.states).length,
              edges: (sess.edges ?? draft.edges).length,
            },
          },
        });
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
   * 加载当前稿：用户选中的 session；未选则服务端默认最近一次 run 关联的 session。
   * 不再 adopt / 从 listBuilderRuns 灌图。
   */
  const hydrateLatestRun = useCallback(
    async (
      targetSpaceId?: string,
      /** 显式指定 session，避免 setState 尚未提交时 argsRef 仍是旧值 */
      preferredSessionId?: string | null,
    ) => {
    const a = argsRef.current;
    const sid = (targetSpaceId ?? a.spaceId).trim();
    const epoch = ++hydrateEpochRef.current;
    const stillMine = () =>
      epoch === hydrateEpochRef.current &&
      sid === (argsRef.current.spaceId || sid).trim();
    if (!sid) {
      setViewModel(null);
      setRunId(null);
      runIdRef.current = null;
      setRunStatus(null);
      setFollowingRemote(false);
      pausedRef.current = false;
      setPaused(false);
      setCoverage(null);
      return;
    }
    if (busyRef.current) return;

    try {
      const preferred =
        (preferredSessionId !== undefined
          ? preferredSessionId?.trim()
          : a.sessionId?.trim()) || undefined;
      const working = await a.client.getWorking(sid, {
        sessionId: preferred,
      });
      if (!stillMine() || busyRef.current) return;

      const sess = working.session;
      a.onSessionResolved?.(sess);

      const states = sess.states ?? [];
      const edges = sess.edges ?? [];
      const groups =
        sess.groups?.length
          ? sess.groups
          : [{ id: 'g_default', label: '默认分区' }];
      const draftRaw =
        working.job?.draft ??
        ({
          groups,
          states,
          edges,
        } as SnapshotRun['draft']);
      // 合图后 job.draft 可能缺 keyframeId；用 session.states 补齐，便于节点解析截图
      let draft = draftRaw;
      if (draftRaw.states?.length && states.length) {
        const kfByState = new Map(
          states
            .filter((s) => s.keyframeId)
            .map((s) => [s.id, s.keyframeId!] as const),
        );
        draft = {
          ...draftRaw,
          states: draftRaw.states.map((s) =>
            s.keyframeId || !kfByState.get(s.id)
              ? s
              : { ...s, keyframeId: kfByState.get(s.id) },
          ),
        };
      }
      const grow = sess.grow;
      const status =
        grow?.status === 'awaiting_device'
          ? 'awaiting_device'
          : grow?.status ?? working.job?.status ?? 'done';
      const live = isActivelyLiveBuilderRun({
        status: grow?.status ?? status,
        awaitingDevice: grow?.awaitingDevice,
        updatedAt: grow?.updatedAt ?? working.job?.updatedAt,
        paused: grow?.paused ?? working.job?.paused,
      });
      applySnapshot({
        runId: grow?.jobId ?? working.job?.runId,
        status: status === 'running' && !live ? 'failed' : status,
        awaitingDevice: grow?.awaitingDevice,
        paused: live ? Boolean(grow?.paused ?? working.job?.paused) : false,
        draft,
        draftStats: grow?.draftStats ?? {
          groups: groups.length,
          states: states.length,
          edges: edges.length,
        },
      } as SnapshotRun);
      setFollowingRemote(live);
      if (!live) {
        pausedRef.current = false;
        setPaused(false);
      }
      setCoverage(
        `当前稿 · S=${states.length || draft?.states?.length || 0} E=${edges.length || draft?.edges?.length || 0}${grow?.jobId ? ` · job ${grow.jobId}` : ''}`,
      );
      setStatusLine(
        grow?.jobId
          ? live
            ? grow.paused
              ? `当前稿已暂停 ${grow.jobId}（${grow.status}）· 可继续`
              : `当前稿生长作业 ${grow.jobId}（${grow.status}）`
            : `已加载当前稿 · S=${states.length} E=${edges.length}`
          : `已加载当前稿 · S=${states.length} E=${edges.length}`,
      );
    } catch (e) {
      if (!stillMine()) return;
      setViewModel(null);
      setRunId(null);
      runIdRef.current = null;
      setRunStatus(null);
      setFollowingRemote(false);
      setStatusLine(e instanceof Error ? e.message : String(e));
    }
  }, [applySnapshot]);

  /**
   * CLI / 远端生长：本端未 busy 时 observe-only。
   * - 跳过「临时采样」（大量僵尸 running 会闪烁按钮并狂刷用例详情）
   * - 仅跟随真正活跃的 run（awaiting_device / 近 10 分钟有更新）
   * - SSE + envelopes 轮询灌对话；draft 轮询刷新 graph
   */
  useEffect(() => {
    const spaceId = args.spaceId.trim();
    if (!spaceId || busy || spaceId === SCRATCH_SPACE_ID) {
      setFollowingRemote(false);
      return;
    }

    let cancelled = false;
    let tickGen = 0;
    let closeSse: (() => void) | null = null;
    let followedRunId: string | null = null;
    let lastPushedCaseId: string | null = null;
    let idleBackfillDoneFor: string | null = null;
    const seenEnvelopeIds = new Set<string>();

    const detach = () => {
      try {
        closeSse?.();
      } catch {
        /* ignore */
      }
      closeSse = null;
      followedRunId = null;
    };

    const pushEnvelopes = (
      envs: import('../../api/goal-space/client.js').GoalSpaceBuilderEnvelopeDto[],
    ) => {
      const a = argsRef.current;
      for (const env of envs) {
        if (seenEnvelopeIds.has(env.envelopeId)) continue;
        seenEnvelopeIds.add(env.envelopeId);
        for (const msg of envelopesToChat([env])) {
          a.onChat?.(msg);
        }
      }
    };

    const notifyCase = (caseId: string | undefined) => {
      if (!caseId || caseId === lastPushedCaseId) return;
      lastPushedCaseId = caseId;
      argsRef.current.onCaseChange?.(caseId);
    };

    const attach = (runId: string) => {
      if (followedRunId === runId && closeSse) return;
      detach();
      followedRunId = runId;
      closeSse = argsRef.current.client.subscribeBuilderEvents(
        spaceId,
        runId,
        {
          onEnvelope: (env) => pushEnvelopes([env]),
          onSnapshot: (snap) => {
            if (
              !isActivelyLiveBuilderRun({
                status: snap.status,
                awaitingDevice: snap.awaitingDevice,
                pendingDevice: snap.pendingDevice,
              }) &&
              snap.status &&
              !isLiveBuilderRunStatus(snap.status)
            ) {
              setFollowingRemote(false);
              applySnapshot({
                runId,
                status: snap.status,
                draftStats: snap.draftStats,
              } as SnapshotRun);
              return;
            }
            setFollowingRemote(true);
            applySnapshot({
              runId,
              status: snap.status,
              paused: snap.paused,
              awaitingDevice: snap.awaitingDevice,
              pendingDevice: snap.pendingDevice,
              caseId: snap.caseId,
              draftStats: snap.draftStats,
            } as SnapshotRun);
            notifyCase(snap.caseId);
            if (snap.draftStats) {
              setStatusLine(
                snap.paused
                  ? `已暂停 · ${snap.status ?? 'running'} · S=${snap.draftStats.states} E=${snap.draftStats.edges}`
                  : `跟随 CLI/远端生长… ${snap.status ?? 'running'} · S=${snap.draftStats.states} E=${snap.draftStats.edges}`,
              );
              setCoverage(
                `S=${snap.draftStats.states} E=${snap.draftStats.edges}`,
              );
            }
          },
        },
      );
    };

    const tick = async () => {
      if (cancelled || busyRef.current) return;
      const gen = ++tickGen;
      const a = argsRef.current;
      try {
        const runs = await a.client.listBuilderRuns(spaceId);
        if (cancelled || busyRef.current || gen !== tickGen) return;

        // 列表里 status=running 可能是僵尸：逐个用 detail 甄别
        let liveDetail: SnapshotRun | null = null;
        for (const r of runs
          .filter((x) => isLiveBuilderRunStatus(x.status))
          .slice(0, 5)) {
          try {
            const d = (await a.client.getBuilderRun(
              spaceId,
              r.runId,
            )) as SnapshotRun & { updatedAt?: string; pendingDevice?: unknown };
            if (cancelled || gen !== tickGen) return;
            if (isActivelyLiveBuilderRun(d)) {
              liveDetail = d;
              break;
            }
          } catch {
            /* try next */
          }
        }

        if (liveDetail?.runId) {
          const rid = String(liveDetail.runId);
          attach(rid);
          try {
            const { envelopes } = await a.client.readBuilderEnvelopes(
              spaceId,
              rid,
              0,
            );
            if (gen !== tickGen) return;
            pushEnvelopes(envelopes ?? []);
          } catch {
            /* ignore */
          }
          if (gen !== tickGen) return;
          setFollowingRemote(true);
          applySnapshot(liveDetail);
          notifyCase(
            (liveDetail as { caseId?: string }).caseId ??
              (liveDetail as { episode?: { caseCursor?: { caseId?: string } } })
                .episode?.caseCursor?.caseId,
          );
          const stats = (
            liveDetail as { draftStats?: { states: number; edges: number } }
          ).draftStats;
          const draft = liveDetail.draft;
          setCoverage(
            stats
              ? `S=${stats.states} E=${stats.edges}`
              : `S=${draft?.states?.length ?? 0} E=${draft?.edges?.length ?? 0}`,
          );
          setStatusLine(
            liveDetail.paused
              ? `已暂停：${rid}（${liveDetail.status}${liveDetail.awaitingDevice ? ' · awaiting_device' : ''}）· 可继续`
              : `跟随 CLI/远端生长：${rid}（${liveDetail.status}${liveDetail.awaitingDevice ? ' · awaiting_device' : ''}）`,
          );
          return;
        }

        // 无真正活跃 run：结束跟随，避免僵尸 running 把按钮打成「生长中」
        setFollowingRemote(false);
        pausedRef.current = false;
        setPaused(false);
        if (followedRunId) {
          try {
            const detail = await a.client.getBuilderRun(spaceId, followedRunId);
            if (gen === tickGen) {
              applySnapshot({
                ...(detail as SnapshotRun),
                status:
                  (detail as SnapshotRun).status === 'running' &&
                  !isActivelyLiveBuilderRun(detail)
                    ? 'failed'
                    : (detail as SnapshotRun).status,
              } as SnapshotRun);
            }
          } catch {
            /* ignore */
          }
          setStatusLine((prev) =>
            prev?.includes('跟随') ? `远端生长已结束` : prev,
          );
          detach();
        } else if (runs[0] && idleBackfillDoneFor !== runs[0].runId) {
          // 仅一次：回放最近 run 的 envelopes / draft，不把 status 设成 running
          idleBackfillDoneFor = runs[0].runId;
          try {
            const { envelopes } = await a.client.readBuilderEnvelopes(
              spaceId,
              runs[0].runId,
              0,
            );
            if (gen === tickGen) pushEnvelopes(envelopes ?? []);
          } catch {
            /* ignore */
          }
          try {
            const detail = await a.client.getBuilderRun(spaceId, runs[0].runId);
            if (gen !== tickGen) return;
            const st = isActivelyLiveBuilderRun(detail)
              ? detail.status
              : detail.status === 'running'
                ? 'failed'
                : detail.status;
            applySnapshot({ ...(detail as SnapshotRun), status: st });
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
      detach();
      setFollowingRemote(false);
      pausedRef.current = false;
      setPaused(false);
    };
  }, [args.spaceId, busy, applySnapshot]);

  /** 本地循环中，或正跟随远端真正活跃 run */
  const active = busy || followingRemote;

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
      followingRemote,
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
