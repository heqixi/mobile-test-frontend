import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { caseClient } from '../../api/case/client';
import type { ConnectedCaseDetailDto, ConnectedCaseSummaryDto } from '../../types/console';
import {
  createGoalSpaceClient,
  type GoalSpaceGraphDto,
  type GoalSpaceSessionDto,
  type GoalSpaceSpaceSummaryDto,
  type GoalSpaceVersionMetaDto,
  type KeyframeNoteDto,
} from '../../api/goal-space/client';
import { executorClient } from '../../api/executor/client';
import {
  createPlaygroundDeviceVerify,
  useSpaceGrow,
} from '../../goal-space/grow';
import { KeyframeAnnotateDrawer, type AddEdgeInput } from './KeyframeAnnotateDrawer';
import { LiveMatchStatusBar } from './LiveMatchStatusBar';
import { SpaceGraphPreview } from './SpaceGraphPreview';
import {
  useGuidedCapture,
  type GuidedCaptureApi,
} from './useGuidedCapture';
import { useLiveKeyframeMatch } from './useLiveKeyframeMatch';

type ViewMode = 'draft' | 'version';

/** 列表置顶的空临时 Space：选中即绑定，不加载历史 builder-run */
const SCRATCH_SPACE_ID = '临时采样';
/** Session 下拉：默认「新建 Session」 */
const SESSION_PICK_NEW = '__new__';

function formatSessionOption(s: GoalSpaceSessionDto): string {
  const short = s.sessionId.slice(0, 8);
  const n = s.states?.length ?? 0;
  const e = s.edges?.length ?? 0;
  const name = s.displayName?.trim();
  const when = s.updatedAt ? s.updatedAt.slice(5, 16).replace('T', ' ') : '';
  return `${name ? `${name} · ` : ''}${short}… · S=${n} E=${e}${when ? ` · ${when}` : ''}`;
}
export type GoalSpacePanelBindProps = {
  goalSpaceUrl: string;
  goalSpaceConnected: boolean;
  goalSpaceSpaces: Array<{
    spaceId: string;
    displayName: string;
    latestVersion?: string;
  }>;
  activeGoalSpaceId: string | null;
  onActiveGoalSpaceIdChange: (spaceId: string) => void;
  onGuidedApiChange?: (api: GuidedCaptureApi | null) => void;
  /** 用例库（与用例面板共享全局连接） */
  libraryUrl: string;
  onLibraryUrlChange: (url: string) => void;
  libraryConnected: boolean;
  libraryBusy?: boolean;
  libraryList?: ConnectedCaseSummaryDto[];
  onConnectCaseLibrary: () => void | Promise<void>;
  onDisconnectCaseLibrary: () => void | Promise<void>;
  onRefreshCaseLibrary: () => void | Promise<void>;
  /** 绑定新建 Space 后刷新列表 */
  onRefreshGoalSpaces?: () => void | Promise<unknown>;
  /** 推送到中间 Agent 对话流 */
  onAppendAgentChat?: (
    msg: Omit<
      import('../../types/console').AgentChatMessage,
      'id' | 'at'
    > & { id?: string; at?: string },
  ) => void;
  onClearAgentChat?: () => void;
  /** 在控机 Playground 面板执行 midscene（带实时 UI） */
  onRunPlaygroundAct?: (
    command: string,
    opts?: { maxActions?: number; actionKind?: string },
  ) => Promise<{ ok: boolean; error?: string; durationMs?: number }>;
};

export function GoalSpacePanel({
  goalSpaceUrl,
  goalSpaceConnected,
  goalSpaceSpaces,
  activeGoalSpaceId,
  onActiveGoalSpaceIdChange,
  onGuidedApiChange,
  libraryUrl,
  onLibraryUrlChange,
  libraryConnected,
  libraryBusy,
  libraryList = [],
  onConnectCaseLibrary,
  onDisconnectCaseLibrary,
  onRefreshCaseLibrary,
  onRefreshGoalSpaces,
  onAppendAgentChat,
  onClearAgentChat,
  onRunPlaygroundAct,
}: GoalSpacePanelBindProps) {
  const client = useMemo(
    () => createGoalSpaceClient({ baseUrl: goalSpaceUrl }),
    [goalSpaceUrl],
  );
  const spaceId = activeGoalSpaceId?.trim() || '';
  const [viewMode, setViewMode] = useState<ViewMode>('draft');
  const [versions, setVersions] = useState<GoalSpaceVersionMetaDto[]>([]);
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null);
  const [versionGraph, setVersionGraph] = useState<GoalSpaceGraphDto | null>(
    null,
  );
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [session, setSession] = useState<GoalSpaceSessionDto | null>(null);
  /** 下拉选中：新建 or 已有 open session id */
  const [sessionPick, setSessionPick] = useState<string>(SESSION_PICK_NEW);
  const [openSessions, setOpenSessions] = useState<GoalSpaceSessionDto[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [screenName, setScreenName] = useState('');
  const [markGroupId, setMarkGroupId] = useState('');
  const [newGroupLabel, setNewGroupLabel] = useState('');
  const [caption, setCaption] = useState('');
  const [action, setAction] = useState('');
  const [fromId, setFromId] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [annotateDraft, setAnnotateDraft] = useState<{
    screenName: string;
    tags: string[];
    groupId: string;
  } | null>(null);
  const [annotateSaving, setAnnotateSaving] = useState(false);
  const [annotateDeleting, setAnnotateDeleting] = useState(false);
  const [annotateLabeling, setAnnotateLabeling] = useState(false);
  const [annotateError, setAnnotateError] = useState<string | null>(null);
  const [annotateSaveHint, setAnnotateSaveHint] = useState<string | null>(null);
  const [addingChild, setAddingChild] = useState(false);
  const [addingEdge, setAddingEdge] = useState(false);
  const [addingGroup, setAddingGroup] = useState(false);
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [pinnedKeyframeId, setPinnedKeyframeId] = useState<string | null>(null);
  /** 选中即绑定；与当前 spaceId 一致表示已绑定 */
  const [samplingBoundSpaceId, setSamplingBoundSpaceId] = useState<string | null>(
    null,
  );
  const [bindBusy, setBindBusy] = useState(false);
  const [previewCaseId, setPreviewCaseId] = useState<string | null>(null);
  const [previewDetail, setPreviewDetail] =
    useState<ConnectedCaseDetailDto | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [summaryOverview, setSummaryOverview] = useState('');
  const [summaryKeywords, setSummaryKeywords] = useState('');
  const [summaryFlows, setSummaryFlows] = useState('');
  const [summarySeed, setSummarySeed] = useState('');
  const [summaryMeta, setSummaryMeta] = useState<{
    source?: string;
    updatedAt?: string;
  }>({});
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const keyframeSavedSnap = useRef('');
  const edgeSaveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>(
    {},
  );
  const noteSaveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>(
    {},
  );

  const refreshSession = useCallback(
    async (id: string, opts?: { syncFromFromCursor?: boolean }) => {
      const s = await client.getSession(id);
      setSession(s);
      if (opts?.syncFromFromCursor !== false && s.cursorKeyframeId) {
        setFromId(s.cursorKeyframeId);
      }
      return s;
    },
    [client],
  );

  const refreshVersions = useCallback(
    async (sid: string, preferVersion?: string) => {
      setVersionsLoading(true);
      try {
        const list = await client.listVersions(sid.trim());
        const sorted = [...list].sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        );
        setVersions(sorted);
        setSelectedVersion((prev) => {
          if (preferVersion && sorted.some((v) => v.ref.version === preferVersion)) {
            return preferVersion;
          }
          if (prev && sorted.some((v) => v.ref.version === prev)) return prev;
          return sorted[0]?.ref.version ?? null;
        });
        return sorted;
      } catch (e) {
        setVersions([]);
        setSelectedVersion(null);
        setVersionGraph(null);
        throw e;
      } finally {
        setVersionsLoading(false);
      }
    },
    [client],
  );

  const applySummaryDto = useCallback((s: GoalSpaceSpaceSummaryDto | null) => {
    if (!s) {
      setSummaryOverview('');
      setSummaryKeywords('');
      setSummaryFlows('');
      setSummarySeed('');
      setSummaryMeta({});
      return;
    }
    setSummaryOverview(s.overview ?? '');
    setSummaryKeywords((s.keywords ?? []).join(', '));
    setSummaryFlows((s.flows ?? []).join('\n'));
    setSummarySeed((s.seedKeywords ?? []).join(', '));
    setSummaryMeta({ source: s.source, updatedAt: s.updatedAt });
  }, []);

  const refreshSpaceSummary = useCallback(
    async (sid: string) => {
      if (!sid.trim()) {
        applySummaryDto(null);
        return;
      }
      setSummaryError(null);
      try {
        const s = await client.getSpaceSummary(sid.trim());
        applySummaryDto(s);
      } catch (err) {
        applySummaryDto(null);
        setSummaryError(err instanceof Error ? err.message : String(err));
      }
    },
    [client, applySummaryDto],
  );

  useEffect(() => {
    const sid = spaceId.trim();
    if (!sid || !goalSpaceConnected) {
      applySummaryDto(null);
      return;
    }
    void refreshSpaceSummary(sid);
  }, [spaceId, goalSpaceConnected, refreshSpaceSummary, applySummaryDto]);

  const onSaveSummary = async () => {
    if (!spaceId.trim()) return;
    setSummaryBusy(true);
    setSummaryError(null);
    try {
      const keywords = summaryKeywords
        .split(/[,，、\n]/)
        .map((k) => k.trim())
        .filter(Boolean);
      const flows = summaryFlows
        .split('\n')
        .map((f) => f.trim())
        .filter(Boolean);
      const seedKeywords = summarySeed
        .split(/[,，、\n]/)
        .map((k) => k.trim())
        .filter(Boolean);
      const saved = await client.putSpaceSummary(spaceId.trim(), {
        overview: summaryOverview,
        keywords,
        flows,
        seedKeywords,
      });
      applySummaryDto(saved);
      setStatus('已保存 space summary');
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : String(err));
    } finally {
      setSummaryBusy(false);
    }
  };

  const onGenerateSummary = async () => {
    if (!spaceId.trim()) return;
    setSummaryBusy(true);
    setSummaryError(null);
    try {
      const seedKeywords = summarySeed
        .split(/[,，、\n]/)
        .map((k) => k.trim())
        .filter(Boolean);
      const generated = await client.generateSpaceSummary(spaceId.trim(), {
        seedKeywords,
        version:
          viewMode === 'version' && selectedVersion
            ? selectedVersion
            : undefined,
      });
      applySummaryDto(generated);
      setStatus('已用 LLM 生成 space summary');
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : String(err));
    } finally {
      setSummaryBusy(false);
    }
  };

  useEffect(() => {
    const sid = spaceId.trim();
    if (!sid) {
      setVersions([]);
      setSelectedVersion(null);
      setVersionGraph(null);
      return;
    }
    void refreshVersions(sid).catch((e) => {
      setStatus(e instanceof Error ? e.message : String(e));
    });
  }, [spaceId, refreshVersions]);

  useEffect(() => {
    if (viewMode !== 'version' || !selectedVersion || !spaceId.trim()) {
      if (viewMode !== 'version') setVersionGraph(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const g = await client.getGraph(spaceId.trim(), selectedVersion);
        if (!cancelled) {
          setVersionGraph(g);
          setSelectedId(null);
          setAnnotateDraft(null);
        }
      } catch (e) {
        if (!cancelled) {
          setVersionGraph(null);
          setStatus(e instanceof Error ? e.message : String(e));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [viewMode, selectedVersion, spaceId, client]);

  const captureFrame = useCallback(async () => {
    const shot = await executorClient.getDeviceScreenshot();
    return shot?.dataUrl ?? null;
  }, []);

  const draftMode = true;

  const live = useLiveKeyframeMatch({
    client,
    sessionId,
    enabled:
      draftMode &&
      liveEnabled &&
      Boolean(sessionId) &&
      session?.status === 'open',
    pinned: Boolean(pinnedKeyframeId),
    captureFrame,
  });

  useEffect(() => {
    if (pinnedKeyframeId) {
      setFromId(pinnedKeyframeId);
      return;
    }
    if (live.liveKeyframeId) setFromId(live.liveKeyframeId);
  }, [live.liveKeyframeId, pinnedKeyframeId]);

  const sessionOpen = session?.status === 'open';

  const graphCenterFocusId = draftMode
    ? (pinnedKeyframeId ??
      live.liveKeyframeId ??
      session?.cursorKeyframeId ??
      selectedId)
    : selectedId;

  const loadPreviewCaseRef = useRef<(caseId: string) => Promise<void>>(
    async () => undefined,
  );

  const deviceVerify = useMemo(
    () =>
      createPlaygroundDeviceVerify({
        runPlaygroundAct: onRunPlaygroundAct,
        freeformExecute: (command, opts) =>
          executorClient.freeformExecute(command, opts),
        getDeviceScreenshot: () => executorClient.getDeviceScreenshot(),
      }),
    [onRunPlaygroundAct],
  );

  const libraryCaseIds = useMemo(
    () => libraryList.map((c) => c.caseId),
    [libraryList],
  );
  const libraryCaseCount = libraryList.length;

  const refreshOpenSessions = useCallback(
    async (forSpaceId?: string) => {
      const sid = (forSpaceId ?? spaceId).trim();
      if (!sid || !goalSpaceConnected) {
        setOpenSessions([]);
        return [];
      }
      setSessionsLoading(true);
      try {
        const list = await client.listOpenSessions(sid);
        setOpenSessions(list);
        return list;
      } catch {
        setOpenSessions([]);
        return [];
      } finally {
        setSessionsLoading(false);
      }
    },
    [client, spaceId, goalSpaceConnected],
  );

  const createFreshSession = useCallback(
    async (forSpaceId: string) => {
      const meta = (goalSpaceSpaces ?? []).find((s) => s.spaceId === forSpaceId);
      const s = await client.createSession({
        spaceId: forSpaceId,
        displayName: meta?.displayName ?? forSpaceId,
        forceNew: true,
        ...(forSpaceId === SCRATCH_SPACE_ID
          ? { seedGroups: [{ id: 'g_default', label: '默认分区' }] }
          : meta?.latestVersion
            ? {}
            : { seedGroups: [{ id: 'g_default', label: '默认分区' }] }),
      });
      return s;
    },
    [client, goalSpaceSpaces],
  );

  const grow = useSpaceGrow({
    client,
    device: deviceVerify,
    spaceId,
    sessionId,
    libraryCaseIds,
    ensureSessionId: async () => {
      // 明确选中已有 session
      if (
        sessionPick !== SESSION_PICK_NEW &&
        sessionOpen &&
        sessionId &&
        sessionPick === sessionId
      ) {
        try {
          const s = await client.getSession(sessionId);
          if (s.status === 'open') {
            setSession(s);
            return s.sessionId;
          }
        } catch {
          /* fall through → 新建 */
        }
      }
      // 默认 / 失效：新建 Session
      const s = await createFreshSession(spaceId.trim());
      setSessionId(s.sessionId);
      setSession(s);
      setSessionPick(s.sessionId);
      setViewMode('draft');
      await refreshOpenSessions(spaceId.trim());
      return s.sessionId;
    },
    onSessionResolved: (s) => {
      // 仅在已选具体 session 时同步；「新建」不被 hydrate 抢成最近 run
      if (sessionPick === SESSION_PICK_NEW) return;
      setSessionId(s.sessionId);
      setSession(s);
      setSessionPick(s.sessionId);
      if (s.cursorKeyframeId) setFromId(s.cursorKeyframeId);
    },
    onChat: (msg) => onAppendAgentChat?.(msg),
    onClearChat: onClearAgentChat,
    onCaseChange: (caseId) => {
      void loadPreviewCaseRef.current(caseId);
    },
    onSessionRefresh: async (sid) => {
      await refreshSession(sid, { syncFromFromCursor: false });
      await refreshOpenSessions();
    },
  });

  useEffect(() => {
    if (grow.statusLine != null) setStatus(grow.statusLine);
  }, [grow.statusLine]);

  // 选中非临时 Space 且已选具体 session 时 hydrate；「新建」等 create 后再 hydrate
  useEffect(() => {
    if (!goalSpaceConnected || !spaceId.trim() || grow.busy) return;
    if (spaceId === SCRATCH_SPACE_ID) return;
    if (!sessionId || sessionPick === SESSION_PICK_NEW) return;
    void grow.hydrateLatestRun(spaceId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional
  }, [goalSpaceConnected, spaceId, sessionId, sessionPick, grow.busy]);

  // Space 变化时刷新 session 列表
  useEffect(() => {
    if (!goalSpaceConnected || !spaceId.trim()) return;
    void refreshOpenSessions(spaceId);
  }, [goalSpaceConnected, spaceId, refreshOpenSessions]);

  const onSessionUpdated = useCallback((s: GoalSpaceSessionDto) => {
    setSession(s);
    if (s.cursorKeyframeId) setFromId(s.cursorKeyframeId);
  }, []);

  const guided = useGuidedCapture({
    client,
    sessionId,
    sessionOpen: Boolean(sessionOpen),
    liveKeyframeId: pinnedKeyframeId ? null : live.liveKeyframeId,
    fallbackFromId:
      pinnedKeyframeId ||
      fromId ||
      session?.cursorKeyframeId ||
      session?.keyframes[0]?.keyframeId ||
      null,
    enabled: draftMode && Boolean(sessionId) && Boolean(sessionOpen),
    onSessionUpdated,
  });

  const onGuidedApiChangeRef = useRef(onGuidedApiChange);
  onGuidedApiChangeRef.current = onGuidedApiChange;

  // 只更新 API，卸载时才清空，避免 identity 变化时短暂 null 导致控机漏接
  useEffect(() => {
    onGuidedApiChangeRef.current?.(guided);
  }, [guided]);

  useEffect(() => {
    return () => onGuidedApiChangeRef.current?.(null);
  }, []);

  useEffect(() => {
    if (guided.lastResult) {
      const d = guided.lastResult.decision;
      const id = guided.lastResult.identity;
      const idHint =
        id?.status === 'done' && id.verdict
          ? ` · identity=${id.verdict}`
          : id?.status === 'failed'
            ? ` · identity失败`
            : '';
      const msg =
        d.kind === 'spawn_and_link'
          ? `已新建关键帧并连边（${guided.lastResult.label?.screenName ?? '已标注'}）${idHint}`
          : d.kind === 'link_only'
            ? `已补转移边到已知关键帧${idHint}`
            : d.kind === 'noop'
              ? '已在已知后继，无需生长'
              : d.kind === 'stay'
                ? '仍在原屏，未生长'
                : d.kind === 'needs_human'
                  ? `需人工确认：${d.reason ?? ''}${idHint}`
                  : '';
      if (msg) setStatus(msg);
    }
  }, [guided.lastResult]);

  useEffect(() => {
    if (guided.error) setStatus(guided.error);
  }, [guided.error]);

  const activeGraph = draftMode ? session : versionGraph;

  const resolveScreenshotUrl = useCallback(
    (keyframeId: string, cacheKey?: string) => {
      if (draftMode) {
        if (!sessionId) return null;
        return client.keyframeScreenshotUrl(sessionId, keyframeId, cacheKey);
      }
      if (!selectedVersion) return null;
      return client.versionKeyframeScreenshotUrl(
        spaceId.trim(),
        selectedVersion,
        keyframeId,
        cacheKey,
      );
    },
    [client, draftMode, sessionId, selectedVersion, spaceId],
  );

  const fileToDataUrl = useCallback(async (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(reader.error ?? new Error('read failed'));
      reader.readAsDataURL(file);
    });
  }, []);

  /** State 节点：截屏或上传 → 绑定/替换 Keyframe */
  const attachStateKeyframe = useCallback(
    async (
      stateId: string,
      mode: 'capture' | 'upload',
      file?: File,
    ) => {
      if (!sessionId || !sessionOpen) {
        setStatus('请先开启采样会话后再设置 Keyframe');
        return;
      }
      const logicState =
        grow.viewModel?.states.find((s) => s.id === stateId) ??
        session?.states?.find((s) => s.id === stateId);
      const existingKfId =
        logicState && 'keyframeId' in logicState
          ? (logicState as { keyframeId?: string }).keyframeId
          : undefined;
      const linked =
        existingKfId ??
        session?.keyframes.find((k) => k.stateId === stateId)?.keyframeId;

      let screenshotBase64: string | undefined;
      if (mode === 'capture') {
        const shot = await executorClient.getDeviceScreenshot();
        screenshotBase64 = shot?.dataUrl;
        if (!screenshotBase64) {
          setStatus('未能获取设备截屏');
          return;
        }
      } else {
        if (!file) {
          setStatus('未选择图片');
          return;
        }
        screenshotBase64 = await fileToDataUrl(file);
      }

      try {
        let keyframeId = linked;
        if (linked) {
          await client.updateKeyframe(sessionId, linked, {
            screenshotBase64,
            stateId,
            screenName: logicState?.label || stateId,
            groupId: logicState?.groupId,
          });
        } else {
          const created = await client.markKeyframe(sessionId, {
            screenName: logicState?.label || stateId,
            screenshotBase64,
            groupId: logicState?.groupId,
            stateId,
          });
          keyframeId = created.keyframeId;
        }

        if (grow.runId && keyframeId) {
          await grow.patchDraft((prev) => ({
            ...prev,
            states: prev.states.map((s) =>
              s.id === stateId ? { ...s, keyframeId } : s,
            ),
          }));
        }

        await refreshSession(sessionId, { syncFromFromCursor: false });
        setStatus(
          mode === 'capture'
            ? `已截屏并绑定 Keyframe → ${logicState?.label || stateId}`
            : `已上传并绑定 Keyframe → ${logicState?.label || stateId}`,
        );
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      }
    },
    [
      sessionId,
      sessionOpen,
      session?.states,
      session?.keyframes,
      grow.viewModel?.states,
      grow.runId,
      grow.patchDraft,
      client,
      fileToDataUrl,
      refreshSession,
    ],
  );

  const highlight = useMemo(
    () => ({
      liveId: draftMode && !pinnedKeyframeId ? live.liveKeyframeId : null,
      cursorId: draftMode
        ? (pinnedKeyframeId ?? session?.cursorKeyframeId ?? null)
        : null,
      selectedId,
      liveScore: draftMode && !pinnedKeyframeId ? live.liveScore : null,
      pinnedId: draftMode ? pinnedKeyframeId : null,
      onTogglePin:
        draftMode && sessionOpen
          ? (id: string) => {
              void (async () => {
                const next = pinnedKeyframeId === id ? null : id;
                setPinnedKeyframeId(next);
                if (next) {
                  setFromId(next);
                  if (sessionId) {
                    try {
                      const s = await client.setCursor(sessionId, next);
                      setSession(s);
                    } catch (e) {
                      setStatus(e instanceof Error ? e.message : String(e));
                    }
                  }
                }
              })();
            }
          : undefined,
      onCaptureKeyframe: sessionOpen
        ? (stateId: string) => void attachStateKeyframe(stateId, 'capture')
        : undefined,
      onUploadKeyframe: sessionOpen
        ? (stateId: string, file: File) =>
            void attachStateKeyframe(stateId, 'upload', file)
        : undefined,
    }),
    [
      draftMode,
      live.liveKeyframeId,
      live.liveScore,
      session?.cursorKeyframeId,
      selectedId,
      pinnedKeyframeId,
      sessionOpen,
      sessionId,
      client,
      attachStateKeyframe,
    ],
  );

  const sessionLogic = useMemo(() => {
    if (!session?.states?.length) return null;
    return {
      groups: session.groups,
      states: session.states,
      edges: session.edges ?? [],
      pendingStateIds: [] as string[],
      pendingEdgeIds: [] as string[],
    };
  }, [session?.groups, session?.states, session?.edges]);

  const keyframeGraph = useMemo(() => {
    if (!activeGraph) return null;
    return {
      groups: activeGraph.groups,
      keyframes: activeGraph.keyframes,
      transitions: activeGraph.transitions,
      cursorKeyframeId:
        draftMode && session ? session.cursorKeyframeId : undefined,
    };
  }, [activeGraph, draftMode, session?.cursorKeyframeId]);

  const liveScreenName = useMemo(() => {
    if (!live.liveKeyframeId || !session) return null;
    return (
      session.keyframes.find((k) => k.keyframeId === live.liveKeyframeId)
        ?.screenName ?? null
    );
  }, [live.liveKeyframeId, session]);

  const pinnedScreenName = useMemo(() => {
    if (!pinnedKeyframeId || !session) return null;
    return (
      session.keyframes.find((k) => k.keyframeId === pinnedKeyframeId)
        ?.screenName ?? null
    );
  }, [pinnedKeyframeId, session]);

  const selectedLogicState = useMemo(() => {
    if (!selectedId || !grow.viewModel) return null;
    return grow.viewModel.states.find((s) => s.id === selectedId) ?? null;
  }, [selectedId, grow.viewModel]);

  const logicEditMode = Boolean(selectedLogicState);

  const selectedKeyframe = useMemo(() => {
    if (logicEditMode) return null;
    if (!selectedId || !activeGraph) return null;
    return (
      activeGraph.keyframes.find((k) => k.keyframeId === selectedId) ?? null
    );
  }, [selectedId, activeGraph, logicEditMode]);

  const inbound = useMemo(() => {
    if (!selectedId) return [];
    if (logicEditMode && grow.viewModel) {
      const nameOf = (id: string) =>
        grow.viewModel!.states.find((s) => s.id === id)?.label ?? id.slice(0, 8);
      return grow.viewModel.edges
        .filter((e) => e.toStateId === selectedId)
        .map((e) => ({
          transitionId: e.id,
          fromId: e.fromStateId,
          action: e.action,
          fromName: nameOf(e.fromStateId),
        }));
    }
    if (!activeGraph) return [];
    const nameOf = (id: string) =>
      activeGraph.keyframes.find((k) => k.keyframeId === id)?.screenName ??
      id.slice(0, 8);
    return activeGraph.transitions
      .filter((t) => t.toKeyframeId === selectedId)
      .map((t) => ({
        transitionId: t.transitionId,
        fromId: t.fromKeyframeId,
        action: t.action,
        fromName: nameOf(t.fromKeyframeId),
      }));
  }, [selectedId, activeGraph, logicEditMode, grow.viewModel]);

  const outbound = useMemo(() => {
    if (!selectedId) return [];
    if (logicEditMode && grow.viewModel) {
      const nameOf = (id: string) =>
        grow.viewModel!.states.find((s) => s.id === id)?.label ?? id.slice(0, 8);
      return grow.viewModel.edges
        .filter((e) => e.fromStateId === selectedId)
        .map((e) => ({
          transitionId: e.id,
          toId: e.toStateId,
          action: e.action,
          toName: nameOf(e.toStateId),
        }));
    }
    if (!activeGraph) return [];
    const nameOf = (id: string) =>
      activeGraph.keyframes.find((k) => k.keyframeId === id)?.screenName ??
      id.slice(0, 8);
    return activeGraph.transitions
      .filter((t) => t.fromKeyframeId === selectedId)
      .map((t) => ({
        transitionId: t.transitionId,
        toId: t.toKeyframeId,
        action: t.action,
        toName: nameOf(t.toKeyframeId),
      }));
  }, [selectedId, activeGraph, logicEditMode, grow.viewModel]);

  const openAnnotate = useCallback(
    (nodeId: string) => {
      const logic = grow.viewModel?.states.find((s) => s.id === nodeId);
      if (logic) {
        const draft = {
          screenName: logic.label,
          tags: logic.discriminators ?? [],
          groupId: logic.groupId ?? '',
        };
        setSelectedId(nodeId);
        setAnnotateDraft(draft);
        keyframeSavedSnap.current = JSON.stringify({ keyframeId: nodeId, ...draft });
        setAnnotateError(null);
        setAnnotateSaveHint(null);
        return;
      }
      const kf = activeGraph?.keyframes.find((k) => k.keyframeId === nodeId);
      if (!kf) return;
      const draft = {
        screenName: kf.screenName,
        tags: kf.tags ?? [],
        groupId: kf.groupId ?? '',
      };
      setSelectedId(nodeId);
      setAnnotateDraft(draft);
      keyframeSavedSnap.current = JSON.stringify({ keyframeId: nodeId, ...draft });
      setAnnotateError(null);
      setAnnotateSaveHint(null);
    },
    [activeGraph, grow.viewModel],
  );

  useEffect(() => {
    if (!selectedId || !annotateDraft) return;
    const snap = JSON.stringify({ keyframeId: selectedId, ...annotateDraft });
    if (snap === keyframeSavedSnap.current) return;

    const saveLogic =
      Boolean(grow.viewModel?.states.some((s) => s.id === selectedId))
        ? async () => {
            await grow.patchDraft((prev) => ({
              ...prev,
              states: prev.states.map((s) =>
                s.id === selectedId
                  ? {
                      ...s,
                      label: annotateDraft.screenName.trim() || s.label,
                      groupId: annotateDraft.groupId || s.groupId,
                      discriminators: annotateDraft.tags,
                    }
                  : s,
              ),
            }));
          }
        : null;

    const saveDraft =
      !saveLogic && draftMode && Boolean(sessionId) && sessionOpen
        ? async () => {
            await client.updateKeyframe(sessionId!, selectedId, {
              screenName: annotateDraft.screenName,
              tags: annotateDraft.tags,
              groupId: annotateDraft.groupId || undefined,
            });
            setSession((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                keyframes: prev.keyframes.map((k) =>
                  k.keyframeId === selectedId
                    ? {
                        ...k,
                        screenName: annotateDraft.screenName,
                        tags: annotateDraft.tags,
                        groupId: annotateDraft.groupId || k.groupId,
                        updatedAt: new Date().toISOString(),
                      }
                    : k,
                ),
              };
            });
          }
        : null;

    const saveVersion =
      !saveLogic &&
      !draftMode &&
      Boolean(spaceId) &&
      Boolean(selectedVersion)
        ? async () => {
            await client.updateVersionKeyframe(
              spaceId,
              selectedVersion!,
              selectedId,
              {
                screenName: annotateDraft.screenName,
                tags: annotateDraft.tags,
                groupId: annotateDraft.groupId || undefined,
              },
            );
            setVersionGraph((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                keyframes: prev.keyframes.map((k) =>
                  k.keyframeId === selectedId
                    ? {
                        ...k,
                        screenName: annotateDraft.screenName,
                        tags: annotateDraft.tags,
                        groupId: annotateDraft.groupId || k.groupId,
                        updatedAt: new Date().toISOString(),
                      }
                    : k,
                ),
              };
            });
          }
        : null;

    const save = saveLogic ?? saveDraft ?? saveVersion;
    if (!save) return;

    setAnnotateSaving(true);
    setAnnotateError(null);
    const t = window.setTimeout(() => {
      void save()
        .then(() => {
          keyframeSavedSnap.current = snap;
          setAnnotateSaveHint(saveLogic ? '逻辑图已保存' : '已自动保存');
        })
        .catch((e) => {
          setAnnotateError(e instanceof Error ? e.message : String(e));
        })
        .finally(() => setAnnotateSaving(false));
    }, 420);
    return () => window.clearTimeout(t);
  }, [
    selectedId,
    annotateDraft,
    draftMode,
    sessionId,
    sessionOpen,
    spaceId,
    selectedVersion,
    client,
    grow.runId,
    grow.viewModel,
    grow.patchDraft,
  ]);

  const patchNoteLocal = useCallback(
    (
      noteId: string,
      patch: Partial<KeyframeNoteDto>,
    ): KeyframeNoteDto[] | null => {
      if (!selectedId) return null;
      let nextNotes: KeyframeNoteDto[] | null = null;
      const mapKeyframes = (
        keyframes: GoalSpaceSessionDto['keyframes'],
      ): GoalSpaceSessionDto['keyframes'] =>
        keyframes.map((k) => {
          if (k.keyframeId !== selectedId) return k;
          nextNotes = (k.notes ?? []).map((n) =>
            n.noteId === noteId ? { ...n, ...patch } : n,
          );
          return { ...k, notes: nextNotes };
        });
      if (draftMode) {
        setSession((prev) =>
          prev ? { ...prev, keyframes: mapKeyframes(prev.keyframes) } : prev,
        );
      } else {
        setVersionGraph((prev) =>
          prev ? { ...prev, keyframes: mapKeyframes(prev.keyframes) } : prev,
        );
      }
      return nextNotes;
    },
    [selectedId, draftMode],
  );

  const persistVersionNotes = useCallback(
    async (notes: KeyframeNoteDto[]) => {
      if (!spaceId || !selectedVersion || !selectedId) return;
      setAnnotateSaving(true);
      try {
        await client.updateVersionKeyframe(
          spaceId,
          selectedVersion,
          selectedId,
          { notes },
        );
        setAnnotateSaveHint('词条已保存');
      } catch (e) {
        setAnnotateError(e instanceof Error ? e.message : String(e));
      } finally {
        setAnnotateSaving(false);
      }
    },
    [client, spaceId, selectedVersion, selectedId],
  );

  const onChangeNote = useCallback(
    (noteId: string, patch: { kind?: string; body?: string; title?: string }) => {
      const nextNotes = patchNoteLocal(noteId, patch);
      const prev = noteSaveTimers.current[noteId];
      if (prev) clearTimeout(prev);
      noteSaveTimers.current[noteId] = setTimeout(() => {
        void (async () => {
          if (draftMode) {
            if (!sessionId || !selectedId || !sessionOpen) return;
            setAnnotateSaving(true);
            try {
              await client.updateNote(sessionId, selectedId, noteId, patch);
              setAnnotateSaveHint('词条已保存');
            } catch (e) {
              setAnnotateError(e instanceof Error ? e.message : String(e));
            } finally {
              setAnnotateSaving(false);
            }
            return;
          }
          if (nextNotes) await persistVersionNotes(nextNotes);
        })();
      }, 450);
    },
    [
      client,
      sessionId,
      selectedId,
      sessionOpen,
      patchNoteLocal,
      draftMode,
      persistVersionNotes,
    ],
  );

  const onAddNote = useCallback(async () => {
    if (!selectedId) return;
    if (draftMode) {
      if (!sessionId || !sessionOpen) return;
      try {
        const note = await client.addNote(sessionId, selectedId, {
          kind: 'hint',
          body: '新备注',
        });
        setSession((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            keyframes: prev.keyframes.map((k) =>
              k.keyframeId !== selectedId
                ? k
                : { ...k, notes: [...(k.notes ?? []), note] },
            ),
          };
        });
        setAnnotateSaveHint('已添加词条');
      } catch (e) {
        setAnnotateError(e instanceof Error ? e.message : String(e));
      }
      return;
    }
    if (!spaceId || !selectedVersion) return;
    const now = new Date().toISOString();
    const note: KeyframeNoteDto = {
      noteId: `n_${Date.now().toString(36)}`,
      kind: 'hint',
      body: '新备注',
      source: 'human',
      createdAt: now,
      updatedAt: now,
    };
    let nextNotes: KeyframeNoteDto[] = [note];
    setVersionGraph((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        keyframes: prev.keyframes.map((k) => {
          if (k.keyframeId !== selectedId) return k;
          nextNotes = [...(k.notes ?? []), note];
          return { ...k, notes: nextNotes };
        }),
      };
    });
    await persistVersionNotes(nextNotes);
  }, [
    client,
    sessionId,
    selectedId,
    sessionOpen,
    draftMode,
    spaceId,
    selectedVersion,
    persistVersionNotes,
  ]);

  const onRemoveNote = useCallback(
    async (noteId: string) => {
      if (!selectedId) return;
      if (draftMode) {
        if (!sessionId || !sessionOpen) return;
        try {
          await client.removeNote(sessionId, selectedId, noteId);
          setSession((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              keyframes: prev.keyframes.map((k) =>
                k.keyframeId !== selectedId
                  ? k
                  : {
                      ...k,
                      notes: (k.notes ?? []).filter((n) => n.noteId !== noteId),
                    },
              ),
            };
          });
          setAnnotateSaveHint('词条已删除');
        } catch (e) {
          setAnnotateError(e instanceof Error ? e.message : String(e));
        }
        return;
      }
      if (!spaceId || !selectedVersion) return;
      let nextNotes: KeyframeNoteDto[] = [];
      setVersionGraph((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          keyframes: prev.keyframes.map((k) => {
            if (k.keyframeId !== selectedId) return k;
            nextNotes = (k.notes ?? []).filter((n) => n.noteId !== noteId);
            return { ...k, notes: nextNotes };
          }),
        };
      });
      await persistVersionNotes(nextNotes);
    },
    [
      client,
      sessionId,
      selectedId,
      sessionOpen,
      draftMode,
      spaceId,
      selectedVersion,
      persistVersionNotes,
    ],
  );

  const onRelabel = useCallback(async () => {
    if (!sessionId || !selectedId || !sessionOpen) return;
    setAnnotateLabeling(true);
    try {
      await client.labelApply(sessionId, selectedId, {
        replaceLlmNotes: true,
      });
      await refreshSession(sessionId, { syncFromFromCursor: false });
      const s = await client.getSession(sessionId);
      const kf = s.keyframes.find((k) => k.keyframeId === selectedId);
      if (kf) {
        setAnnotateDraft({
          screenName: kf.screenName,
          tags: kf.tags ?? [],
          groupId: kf.groupId ?? '',
        });
        keyframeSavedSnap.current = JSON.stringify({
          keyframeId: selectedId,
          screenName: kf.screenName,
          tags: kf.tags ?? [],
          groupId: kf.groupId ?? '',
        });
      }
      setAnnotateSaveHint('已重新标注');
    } catch (e) {
      setAnnotateError(e instanceof Error ? e.message : String(e));
    } finally {
      setAnnotateLabeling(false);
    }
  }, [client, sessionId, selectedId, sessionOpen, refreshSession]);

  const onMarkKeyframe = async () => {
    if (!sessionId) return;
    setBusy(true);
    try {
      const fromBefore =
        live.liveKeyframeId || fromId || session?.cursorKeyframeId || '';
      const shot = await executorClient.getDeviceScreenshot();
      const screenshotBase64 = shot?.dataUrl;
      const created = await client.markKeyframe(sessionId, {
        screenName: screenName.trim() || '未命名屏',
        caption: caption.trim() || undefined,
        screenshotBase64: screenshotBase64 ?? undefined,
        groupId: markGroupId.trim() || undefined,
      });
      let autoEdge = false;
      if (
        fromBefore &&
        created.keyframeId &&
        fromBefore !== created.keyframeId
      ) {
        await client.recordTransition(sessionId, {
          fromKeyframeId: fromBefore,
          toKeyframeId: created.keyframeId,
          action: action.trim() || '自动转移',
        });
        autoEdge = true;
      }
      setStatus(
        autoEdge
          ? `关键帧已标记，并自动建立转移`
          : '关键帧已标记',
      );
      const s = await refreshSession(sessionId);
      const kf = s.keyframes.find((k) => k.keyframeId === created.keyframeId);
      if (kf) openAnnotate(kf.keyframeId);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onRecordTransition = async () => {
    if (!sessionId || !fromId) return;
    setBusy(true);
    try {
      const s = await client.getSession(sessionId);
      const toId = s.cursorKeyframeId;
      if (!toId || toId === fromId) {
        setStatus('请先标记目标关键帧（与 from 不同）');
        return;
      }
      await client.recordTransition(sessionId, {
        fromKeyframeId: fromId,
        toKeyframeId: toId,
        action: action.trim() || '未命名动作',
      });
      setStatus('转移已记录');
      setFromId(toId);
      await refreshSession(sessionId);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = async () => {
    if (!sessionId) return;
    setBusy(true);
    try {
      const r = await client.submit(sessionId);
      setStatus(`已发布 ${r.ref.spaceId}@${r.ref.version}`);
      await refreshSession(sessionId);
      await refreshVersions(r.ref.spaceId, r.ref.version);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onChangeTransitionAction = useCallback(
    (transitionId: string, nextAction: string) => {
      if (logicEditMode) {
        void grow
          .patchDraft((prev) => ({
            ...prev,
            edges: prev.edges.map((e) =>
              e.id === transitionId
                ? { ...e, action: nextAction.trim() || '未命名动作' }
                : e,
            ),
          }))
          .then(() => setAnnotateSaveHint('边已保存'))
          .catch((e) =>
            setAnnotateError(e instanceof Error ? e.message : String(e)),
          );
        return;
      }
      if (draftMode) {
        setSession((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            transitions: prev.transitions.map((t) =>
              t.transitionId === transitionId
                ? { ...t, action: nextAction }
                : t,
            ),
          };
        });
      } else {
        setVersionGraph((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            transitions: prev.transitions.map((t) =>
              t.transitionId === transitionId
                ? { ...t, action: nextAction }
                : t,
            ),
          };
        });
      }
      const prevTimer = edgeSaveTimers.current[transitionId];
      if (prevTimer) clearTimeout(prevTimer);
      edgeSaveTimers.current[transitionId] = setTimeout(() => {
        void (async () => {
          setAnnotateSaving(true);
          setAnnotateError(null);
          try {
            if (draftMode) {
              if (!sessionId || !sessionOpen) return;
              await client.updateTransition(sessionId, transitionId, {
                action: nextAction.trim() || '未命名动作',
              });
            } else {
              if (!spaceId || !selectedVersion) return;
              await client.updateVersionTransition(
                spaceId,
                selectedVersion,
                transitionId,
                { action: nextAction.trim() || '未命名动作' },
              );
            }
            setAnnotateSaveHint('转移备注已保存');
          } catch (e) {
            setAnnotateError(e instanceof Error ? e.message : String(e));
          } finally {
            setAnnotateSaving(false);
          }
        })();
      }, 450);
    },
    [
      client,
      sessionId,
      sessionOpen,
      draftMode,
      spaceId,
      selectedVersion,
      logicEditMode,
      grow,
    ],
  );

  const onAddChild = useCallback(
    async (input: { screenName: string; edgeAction: string }) => {
      if (!selectedId) return;
      setAddingChild(true);
      setAnnotateError(null);
      try {
        if (logicEditMode) {
          // 逻辑图侧栏已用 onAddLogicEdge；此处保留兜底
          const newId = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
          const edgeId = `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
          const groupId =
            annotateDraft?.groupId?.trim() ||
            selectedLogicState?.groupId ||
            'g_default';
          await grow.patchDraft((prev) => ({
            ...prev,
            groups: prev.groups.some((g) => g.id === groupId)
              ? prev.groups
              : [...prev.groups, { id: groupId, label: groupId }],
            states: [
              ...prev.states,
              {
                id: newId,
                groupId,
                label: input.screenName.trim() || newId,
                discriminators: [],
              },
            ],
            edges: [
              ...prev.edges,
              {
                id: edgeId,
                fromStateId: selectedId,
                toStateId: newId,
                action: input.edgeAction.trim() || '未命名动作',
              },
            ],
          }));
          openAnnotate(newId);
          setAnnotateSaveHint('已添加子 State');
          return;
        }
        if (draftMode) {
          if (!sessionId || !sessionOpen) return;
          const created = await client.markKeyframe(sessionId, {
            screenName: input.screenName,
            groupId: annotateDraft?.groupId?.trim() || undefined,
          });
          await client.recordTransition(sessionId, {
            fromKeyframeId: selectedId,
            toKeyframeId: created.keyframeId,
            action: input.edgeAction.trim() || '未命名转移',
          });
          await refreshSession(sessionId, { syncFromFromCursor: false });
          openAnnotate(created.keyframeId);
          setStatus('已添加子节点');
          return;
        }
        if (!spaceId || !selectedVersion) return;
        const parent = versionGraph?.keyframes.find(
          (k) => k.keyframeId === selectedId,
        );
        const result = await client.createVersionKeyframe(
          spaceId,
          selectedVersion,
          {
            screenName: input.screenName,
            groupId:
              annotateDraft?.groupId?.trim() || parent?.groupId || undefined,
            parentKeyframeId: selectedId,
            edgeAction: input.edgeAction.trim() || '未命名转移',
          },
        );
        setVersionGraph(result.graph);
        if (result.keyframe?.keyframeId) {
          openAnnotate(result.keyframe.keyframeId);
        }
        setStatus('已添加子节点');
      } catch (e) {
        setAnnotateError(e instanceof Error ? e.message : String(e));
      } finally {
        setAddingChild(false);
      }
    },
    [
      selectedId,
      draftMode,
      sessionId,
      sessionOpen,
      client,
      annotateDraft?.groupId,
      refreshSession,
      openAnnotate,
      spaceId,
      selectedVersion,
      versionGraph?.keyframes,
      logicEditMode,
      grow,
      selectedLogicState?.groupId,
    ],
  );

  const onAddGroupInDetail = useCallback(
    async (label: string) => {
      const trimmed = label.trim();
      if (!trimmed) return;
      setAddingGroup(true);
      setAnnotateError(null);
      try {
        if (draftMode) {
          if (!sessionId || !sessionOpen) return;
          const g = await client.upsertGroup(sessionId, { label: trimmed });
          await refreshSession(sessionId, { syncFromFromCursor: false });
          setAnnotateDraft((prev) =>
            prev ? { ...prev, groupId: g.id } : prev,
          );
          setStatus(`已添加 Group ${g.label}`);
          return;
        }
        if (!spaceId || !selectedVersion) return;
        const result = await client.createVersionGroup(
          spaceId,
          selectedVersion,
          { label: trimmed },
        );
        setVersionGraph(result.graph);
        if (result.group?.id) {
          setAnnotateDraft((prev) =>
            prev ? { ...prev, groupId: result.group.id } : prev,
          );
        }
        setStatus(`已添加 Group ${result.group?.label ?? trimmed}`);
      } catch (e) {
        setAnnotateError(e instanceof Error ? e.message : String(e));
      } finally {
        setAddingGroup(false);
      }
    },
    [
      draftMode,
      sessionId,
      sessionOpen,
      client,
      refreshSession,
      spaceId,
      selectedVersion,
    ],
  );

  const onDeleteKeyframe = async () => {
    if (!selectedId) return;
    setAnnotateDeleting(true);
    setAnnotateError(null);
    try {
      if (logicEditMode) {
        await grow.patchDraft((prev) => ({
          ...prev,
          states: prev.states.filter((s) => s.id !== selectedId),
          edges: prev.edges.filter(
            (e) =>
              e.fromStateId !== selectedId && e.toStateId !== selectedId,
          ),
        }));
        setSelectedId(null);
        setAnnotateDraft(null);
        setAnnotateSaveHint('State 已删除');
        return;
      }
      if (!sessionId) return;
      const next = await client.deleteKeyframe(sessionId, selectedId);
      setSession(next);
      if (fromId === selectedId) setFromId(next.cursorKeyframeId ?? '');
      setSelectedId(null);
      setAnnotateDraft(null);
      setStatus('关键帧已删除');
    } catch (e) {
      setAnnotateError(e instanceof Error ? e.message : String(e));
    } finally {
      setAnnotateDeleting(false);
    }
  };

  const libraryBusyFlag = Boolean(libraryBusy);
  const samplingBound =
    Boolean(samplingBoundSpaceId) &&
    samplingBoundSpaceId === spaceId;
  /** Space + open Session：可人工增删改逻辑图节点/边 */
  const canEditLogic = Boolean(
    samplingBound && sessionId && session?.status === 'open',
  );
  const canGrowFromCases =
    goalSpaceConnected &&
    samplingBound &&
    libraryConnected &&
    (libraryCaseCount ?? 0) > 0 &&
    !grow.active &&
    !libraryBusyFlag &&
    !bindBusy;

  const onConnectLogic = useCallback(
    (fromStateId: string, toStateId: string) => {
      if (!canEditLogic || fromStateId === toStateId) return;
      void grow
        .patchDraft((prev) => {
          if (
            prev.edges.some(
              (e) =>
                e.fromStateId === fromStateId && e.toStateId === toStateId,
            )
          ) {
            return prev;
          }
          const edgeId = `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
          return {
            ...prev,
            edges: [
              ...prev.edges,
              {
                id: edgeId,
                fromStateId,
                toStateId,
                action: '未命名动作',
              },
            ],
          };
        })
        .then(() => setStatus('已连边（可在侧栏改动作文案）'))
        .catch((e) => setStatus(e instanceof Error ? e.message : String(e)));
    },
    [grow, canEditLogic],
  );

  const onAddLogicState = useCallback(async () => {
    if (!canEditLogic) return;
    const newId = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const groupId =
      session?.groups?.[0]?.id ??
      grow.viewModel?.groups[0]?.id ??
      'g_default';
    const label = `状态 ${(grow.viewModel?.states.length ?? 0) + 1}`;
    try {
      await grow.patchDraft((prev) => ({
        ...prev,
        groups: prev.groups.some((g) => g.id === groupId)
          ? prev.groups
          : [
              ...prev.groups,
              {
                id: groupId,
                label: groupId === 'g_default' ? '默认分区' : groupId,
              },
            ],
        states: [
          ...prev.states,
          {
            id: newId,
            groupId,
            label,
            discriminators: [],
          },
        ],
      }));
      const draft = { screenName: label, tags: [] as string[], groupId };
      setSelectedId(newId);
      setAnnotateDraft(draft);
      keyframeSavedSnap.current = JSON.stringify({
        keyframeId: newId,
        ...draft,
      });
      setAnnotateError(null);
      setAnnotateSaveHint(null);
      setStatus('已添加状态节点');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  }, [canEditLogic, grow, session?.groups]);

  const onDeleteLogicEdge = useCallback(
    (edgeId: string) => {
      if (!canEditLogic) return;
      void grow
        .patchDraft((prev) => ({
          ...prev,
          edges: prev.edges.filter((e) => e.id !== edgeId),
        }))
        .then(() => setAnnotateSaveHint('边已删除'))
        .catch((e) =>
          setAnnotateError(e instanceof Error ? e.message : String(e)),
        );
    },
    [canEditLogic, grow],
  );

  const onAddLogicEdge = useCallback(
    async (input: AddEdgeInput) => {
      if (!canEditLogic || !selectedId) return;
      const action = input.edgeAction.trim() || '未命名动作';
      const groupId =
        annotateDraft?.groupId?.trim() ||
        selectedLogicState?.groupId ||
        'g_default';

      setAddingEdge(true);
      setAnnotateError(null);
      try {
        if (input.mode === 'existing') {
          const otherId = input.otherStateId?.trim();
          if (!otherId || otherId === selectedId) {
            setAnnotateError('请选择对端 State');
            return;
          }
          const fromStateId = input.direction === 'in' ? otherId : selectedId;
          const toStateId = input.direction === 'in' ? selectedId : otherId;
          let duplicated = false;
          await grow.patchDraft((prev) => {
            if (
              prev.edges.some(
                (e) =>
                  e.fromStateId === fromStateId && e.toStateId === toStateId,
              )
            ) {
              duplicated = true;
              return prev;
            }
            const edgeId = `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
            return {
              ...prev,
              edges: [
                ...prev.edges,
                {
                  id: edgeId,
                  fromStateId,
                  toStateId,
                  action,
                },
              ],
            };
          });
          if (duplicated) {
            setAnnotateError('已存在相同方向的边');
            return;
          }
          setAnnotateSaveHint(
            input.direction === 'in' ? '已添加入边' : '已添加出边',
          );
          return;
        }

        const label = input.newStateLabel?.trim();
        if (!label) {
          setAnnotateError('请填写新 State 标签');
          return;
        }
        const newId = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const edgeId = `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const fromStateId = input.direction === 'in' ? newId : selectedId;
        const toStateId = input.direction === 'in' ? selectedId : newId;

        await grow.patchDraft((prev) => ({
          ...prev,
          groups: prev.groups.some((g) => g.id === groupId)
            ? prev.groups
            : [...prev.groups, { id: groupId, label: groupId }],
          states: [
            ...prev.states,
            {
              id: newId,
              groupId,
              label,
              discriminators: [],
            },
          ],
          edges: [
            ...prev.edges,
            {
              id: edgeId,
              fromStateId,
              toStateId,
              action,
            },
          ],
        }));
        openAnnotate(newId);
        setAnnotateSaveHint(
          input.direction === 'in'
            ? '已新建源 State 并入边'
            : '已新建目标 State 并出边',
        );
      } catch (e) {
        setAnnotateError(e instanceof Error ? e.message : String(e));
      } finally {
        setAddingEdge(false);
      }
    },
    [
      canEditLogic,
      selectedId,
      annotateDraft?.groupId,
      selectedLogicState?.groupId,
      grow,
      openAnnotate,
    ],
  );

  /** 置顶临时空 Space + 服务端已有 Space */
  const spaceOptions = useMemo(() => {
    const rest = (goalSpaceSpaces ?? []).filter(
      (s) => s.spaceId !== SCRATCH_SPACE_ID,
    );
    return [
      {
        spaceId: SCRATCH_SPACE_ID,
        displayName: SCRATCH_SPACE_ID,
        latestVersion: undefined as string | undefined,
      },
      ...rest,
    ];
  }, [goalSpaceSpaces]);

  const applyBoundSession = useCallback(
    (id: string, s: GoalSpaceSessionDto, message: string) => {
      onActiveGoalSpaceIdChange(id);
      setSamplingBoundSpaceId(id);
      setSessionId(s.sessionId);
      setSession(s);
      setSessionPick(s.sessionId);
      setSelectedId(null);
      setAnnotateDraft(null);
      setFromId(s.cursorKeyframeId ?? '');
      setPinnedKeyframeId(null);
      setViewMode('draft');
      setStatus(message);
    },
    [onActiveGoalSpaceIdChange],
  );

  const selectExistingSession = useCallback(
    async (sid: string) => {
      if (!sid || sid === SESSION_PICK_NEW) return;
      setBindBusy(true);
      try {
        const s = await client.getSession(sid);
        if (s.status !== 'open') {
          setStatus('该 Session 已关闭，请另选或新建');
          await refreshOpenSessions();
          setSessionPick(SESSION_PICK_NEW);
          return;
        }
        setSessionId(s.sessionId);
        setSession(s);
        setSessionPick(s.sessionId);
        setFromId(s.cursorKeyframeId ?? '');
        setSelectedId(null);
        setViewMode('draft');
        setStatus(`已切换 Session ${s.sessionId.slice(0, 8)}…`);
        if (spaceId && spaceId !== SCRATCH_SPACE_ID) {
          void grow.hydrateLatestRun(spaceId, s.sessionId);
        }
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
        setSessionPick(SESSION_PICK_NEW);
      } finally {
        setBindBusy(false);
      }
    },
    [client, refreshOpenSessions, spaceId, grow],
  );

  const onSessionPickChange = useCallback(
    async (value: string) => {
      if (value === SESSION_PICK_NEW) {
        if (!spaceId.trim() || !samplingBound) {
          setSessionPick(SESSION_PICK_NEW);
          setSessionId(null);
          setSession(null);
          return;
        }
        setBindBusy(true);
        try {
          const s = await createFreshSession(spaceId.trim());
          applyBoundSession(
            spaceId.trim(),
            s,
            `已新建 Session ${s.sessionId.slice(0, 8)}…`,
          );
          await refreshOpenSessions(spaceId.trim());
          if (spaceId !== SCRATCH_SPACE_ID) {
            void grow.hydrateLatestRun(spaceId, s.sessionId);
          } else {
            void grow.hydrateLatestRun('');
          }
        } catch (e) {
          setStatus(e instanceof Error ? e.message : String(e));
          setSessionPick(SESSION_PICK_NEW);
        } finally {
          setBindBusy(false);
        }
        return;
      }
      await selectExistingSession(value);
    },
    [
      spaceId,
      samplingBound,
      createFreshSession,
      applyBoundSession,
      refreshOpenSessions,
      grow,
      selectExistingSession,
    ],
  );

  /** 选中列表项即绑定该 Space；Session 默认「新建」，不立刻落盘 */
  const bindSelectedSpace = useCallback(
    async (id: string) => {
      const target = id.trim();
      if (!goalSpaceConnected) {
        setStatus('请先连接 Goal Space 服务');
        return;
      }
      if (!target || bindBusy) return;
      if (
        target === samplingBoundSpaceId &&
        target === spaceId &&
        sessionPick === SESSION_PICK_NEW &&
        !sessionId
      ) {
        return;
      }
      setBindBusy(true);
      try {
        onActiveGoalSpaceIdChange(target);
        setSamplingBoundSpaceId(target);
        setSessionPick(SESSION_PICK_NEW);
        setSessionId(null);
        setSession(null);
        setSelectedId(null);
        setAnnotateDraft(null);
        setFromId('');
        setPinnedKeyframeId(null);
        setViewMode('draft');

        await refreshOpenSessions(target);
        if (target === SCRATCH_SPACE_ID) {
          await onRefreshGoalSpaces?.();
        }
        setStatus(
          target === SCRATCH_SPACE_ID
            ? '已绑定临时空 Space「临时采样」· 默认新建 Session'
            : `已绑定 Space ${target} · 默认新建 Session`,
        );
        // 清空生长态；真正开生长时 ensureSessionId 再 forceNew
        void grow.hydrateLatestRun('');
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setBindBusy(false);
      }
    },
    [
      goalSpaceConnected,
      bindBusy,
      samplingBoundSpaceId,
      spaceId,
      sessionPick,
      sessionId,
      onActiveGoalSpaceIdChange,
      refreshOpenSessions,
      onRefreshGoalSpaces,
      grow,
    ],
  );

  // 默认绑定列表开头的临时空 Space
  useEffect(() => {
    if (!goalSpaceConnected || bindBusy || samplingBoundSpaceId) return;
    void bindSelectedSpace(SCRATCH_SPACE_ID);
  }, [goalSpaceConnected, bindBusy, samplingBoundSpaceId, bindSelectedSpace]);

  const loadPreviewCase = useCallback(async (caseId: string) => {
    setPreviewCaseId(caseId);
    setPreviewLoading(true);
    try {
      const d = await caseClient.connectorCase(caseId);
      setPreviewDetail(d);
    } catch {
      setPreviewDetail(null);
    } finally {
      setPreviewLoading(false);
    }
  }, []);
  loadPreviewCaseRef.current = loadPreviewCase;

  /** 基于用例库弱监督生长 Space：编排在 useSpaceGrow，面板只发意图 */
  const onGrowSpaceFromCases = () => {
    if (!samplingBound || !spaceId.trim()) {
      setStatus('请先在上方选择要绑定的 Space');
      return;
    }
    if (!canGrowFromCases) return;
    void grow.start();
  };

  const onPauseGrow = () => grow.pause();
  const onResumeGrow = () => grow.resume();
  const onStopGrow = () => grow.stop();
  return (
    <div className="omc-panel omc-goal-space-panel">
      {!goalSpaceConnected ? (
        <p className="omc-muted">
          请先在「用例面板」连接 Goal Space 服务，再回到本页绑定采样目标
          Space。
        </p>
      ) : null}

      <header className="omc-gs-case-lib-bar">
        <label className="omc-field omc-gs-case-lib-url">
          <span>用例库地址</span>
          <input
            type="url"
            value={libraryUrl}
            onChange={(e) => onLibraryUrlChange(e.target.value)}
            placeholder="http://127.0.0.1:4103"
            disabled={libraryBusyFlag || libraryConnected}
          />
        </label>
        <div className="omc-actions">
          <button
            type="button"
            className="omc-btn primary"
            disabled={
              libraryBusyFlag || libraryConnected || !libraryUrl.trim()
            }
            onClick={() => void onConnectCaseLibrary()}
          >
            连接
          </button>
          <button
            type="button"
            className="omc-btn"
            disabled={libraryBusyFlag || !libraryConnected}
            onClick={() => void onDisconnectCaseLibrary()}
          >
            断开
          </button>
          <button
            type="button"
            className="omc-btn"
            disabled={libraryBusyFlag || !libraryConnected}
            onClick={() => void onRefreshCaseLibrary()}
          >
            刷新列表
          </button>
        </div>
        <span className="omc-muted omc-gs-case-lib-status">
          {libraryConnected
            ? `已连接 · ${libraryCaseCount} 条`
            : '未连接'}
        </span>
      </header>

      <section className="omc-gs-top-split" aria-label="采样与用例库">
        {/* 左：采样控制 */}
        <aside className="omc-gs-sample-controls">
          <label className="omc-gs-field inline omc-gs-space-select-row">
            <span>Space</span>
            <select
              value={
                spaceOptions.some((s) => s.spaceId === spaceId)
                  ? spaceId
                  : SCRATCH_SPACE_ID
              }
              disabled={!goalSpaceConnected || bindBusy || grow.active}
              onChange={(e) => void bindSelectedSpace(e.target.value)}
            >
              {spaceOptions.map((s) => (
                <option key={s.spaceId} value={s.spaceId}>
                  {s.spaceId === SCRATCH_SPACE_ID
                    ? '临时采样（空）'
                    : `${s.spaceId}${s.latestVersion ? ` · ${s.latestVersion}` : ''}`}
                </option>
              ))}
            </select>
          </label>

          <label className="omc-gs-field inline omc-gs-space-select-row">
            <span>Session</span>
            <select
              value={
                sessionPick === SESSION_PICK_NEW ||
                openSessions.some((s) => s.sessionId === sessionPick)
                  ? sessionPick
                  : SESSION_PICK_NEW
              }
              disabled={
                !goalSpaceConnected ||
                !samplingBound ||
                bindBusy ||
                sessionsLoading ||
                grow.active
              }
              onChange={(e) => void onSessionPickChange(e.target.value)}
              title="选择已有 Session，或新建"
            >
              <option value={SESSION_PICK_NEW}>新建 Session</option>
              {openSessions.map((s) => (
                <option key={s.sessionId} value={s.sessionId}>
                  {formatSessionOption(s)}
                </option>
              ))}
            </select>
          </label>

          <p className="omc-muted omc-gs-sample-status">
            {samplingBound
              ? `已绑定 ${spaceId}${
                  sessionId
                    ? ` · Session ${sessionId.slice(0, 8)}…`
                    : ' · 待新建 Session'
                }`
              : '选择 Space 即绑定'}
          </p>

          <div className="omc-gs-sample-actions">
            <button
              type="button"
              className="omc-btn omc-library-run-btn"
              disabled={!canGrowFromCases}
              title={
                samplingBound
                  ? '从用例库 API 取步骤文案，弱监督生长 Goal Space（propose⇄verify）；不会执行用例判题'
                  : '请先选择 Space 并连接用例库'
              }
              onClick={() => void onGrowSpaceFromCases()}
            >
              {grow.active
                ? grow.paused
                  ? '已暂停'
                  : '采样中…'
                : '开始生长'}
            </button>
            {grow.active ? (
              <>
                <button
                  type="button"
                  className="omc-btn"
                  disabled={!grow.paused}
                  title="继续生长"
                  onClick={onResumeGrow}
                >
                  继续
                </button>
                <button
                  type="button"
                  className="omc-btn"
                  disabled={grow.paused}
                  title="暂停（保留作业，可继续）"
                  onClick={onPauseGrow}
                >
                  暂停
                </button>
                <button
                  type="button"
                  className="omc-btn"
                  title="停止采样"
                  onClick={onStopGrow}
                >
                  停止
                </button>
              </>
            ) : null}
          </div>

          <div className="omc-gs-toolbar-btns">
            <button
              type="button"
              className="omc-btn"
              disabled={!canEditLogic || busy || Boolean(grow.draftSaving)}
              title="在生长逻辑图上新增 State 节点"
              onClick={() => void onAddLogicState()}
            >
              添加状态
            </button>
            <button
              type="button"
              className="omc-btn"
              disabled={busy || !sessionId || !sessionOpen}
              onClick={() => void onMarkKeyframe()}
            >
              截图并标记关键帧
            </button>
            <button
              type="button"
              className="omc-btn"
              disabled={busy || !sessionId || !sessionOpen || !fromId}
              onClick={() => void onRecordTransition()}
            >
              记录转移 (from→cursor)
            </button>
            <button
              type="button"
              className="omc-btn omc-library-run-btn"
              disabled={busy || !sessionId || !sessionOpen}
              onClick={() => void onSubmit()}
            >
              发布版本
            </button>
          </div>
          {canEditLogic ? (
            <p className="omc-muted omc-gs-sample-status">
              人工编辑：拖线连边；点节点改标签/删 State；侧栏可改边动作
            </p>
          ) : null}
        </aside>

        {/* 右：用例选择 + 详情 */}
        <aside className="omc-gs-case-lib-pane">
          <header className="omc-gs-pane-head omc-gs-case-select-row">
            <h4>用例</h4>
            <span className="omc-muted">
              {libraryConnected
                ? `${libraryCaseCount} 条`
                : '请先连接用例库'}
            </span>
            <select
              className="omc-gs-case-select"
              value={previewCaseId ?? ''}
              disabled={!libraryConnected || libraryList.length === 0}
              aria-label="选择用例"
              onChange={(e) => {
                const id = e.target.value;
                if (id) void loadPreviewCase(id);
              }}
            >
              {!libraryConnected ? (
                <option value="">连接用例库后可选</option>
              ) : libraryList.length === 0 ? (
                <option value="">用例列表为空</option>
              ) : (
                <>
                  <option value="">请选择用例…</option>
                  {libraryList.map((item) => {
                    const growing =
                      grow.busy && grow.previewCaseId === item.caseId;
                    const label = item.title || item.caseId;
                    const meta = growing
                      ? ' · 生长中'
                      : item.priority
                        ? ` · ${item.priority}`
                        : '';
                    return (
                      <option key={item.caseId} value={item.caseId}>
                        {label}
                        {meta}
                      </option>
                    );
                  })}
                </>
              )}
            </select>
          </header>

          <div className="omc-gs-case-lib-body">
            <div className="omc-library-case-preview omc-gs-sample-case-preview">
              {grow.busy && previewCaseId ? (
                <p className="omc-muted omc-gs-sample-case-running">
                  正在生长 · case <code>{previewCaseId}</code>
                </p>
              ) : null}
              {!previewCaseId ? (
                <p className="omc-muted">
                  {libraryConnected
                    ? '从上方下拉选择用例，或开始「基于用例采样」后自动显示详情'
                    : '连接并选择用例后显示详情'}
                </p>
              ) : previewLoading ? (
                <p className="omc-muted">加载中…</p>
              ) : previewDetail && previewDetail.caseId === previewCaseId ? (
                <>
                  <h5 className="omc-library-case-preview-title">
                    {previewDetail.title}
                  </h5>
                  <pre className="omc-json omc-library-case-json">
                    {JSON.stringify(
                      previewDetail.sourceFields ?? {
                        用例标题: previewDetail.title,
                        前提条件: previewDetail.preconditions ?? '',
                        操作步骤: previewDetail.stepsText,
                        预期结果: previewDetail.expectedText,
                        用例等级: previewDetail.priority ?? '',
                        目录: previewDetail.path ?? [],
                      },
                      null,
                      2,
                    )}
                  </pre>
                </>
              ) : (
                <p className="omc-muted">加载中…</p>
              )}
            </div>
          </div>
        </aside>
      </section>

      {goalSpaceConnected && spaceId ? (
        <section
          className={`omc-gs-summary${summaryOpen ? ' is-open' : ' is-collapsed'}`}
        >
          <header className="omc-gs-summary-head">
            <button
              type="button"
              className="omc-gs-summary-toggle"
              aria-expanded={summaryOpen}
              onClick={() => setSummaryOpen((v) => !v)}
            >
              <span className="omc-gs-summary-chevron" aria-hidden>
                {summaryOpen ? '▾' : '▸'}
              </span>
              <h4>Space Summary</h4>
            </button>
            <span className="omc-muted">
              {summaryMeta.source
                ? `${summaryMeta.source}${summaryMeta.updatedAt ? ` · ${summaryMeta.updatedAt.slice(0, 19)}` : ''}`
                : '未保存'}
            </span>
            {summaryOpen ? (
              <div className="omc-gs-summary-actions">
                <button
                  type="button"
                  className="omc-btn"
                  disabled={summaryBusy || !spaceId}
                  onClick={() => void onGenerateSummary()}
                  title="用最新（或所选历史版本）图 JSON + 种子关键词调用 LLM"
                >
                  LLM 生成
                </button>
                <button
                  type="button"
                  className="omc-btn primary"
                  disabled={summaryBusy || !spaceId}
                  onClick={() => void onSaveSummary()}
                >
                  保存
                </button>
              </div>
            ) : null}
          </header>
          {summaryOpen ? (
            <div className="omc-gs-summary-body">
              <p className="omc-muted omc-gs-summary-hint">
                挂在当前 space；生成时把压缩后的 graph JSON 与关键词交给大模型。需已发布版本。
              </p>
              {summaryError ? (
                <div className="omc-error">{summaryError}</div>
              ) : null}
              <label className="omc-gs-field">
                概述
                <textarea
                  rows={3}
                  value={summaryOverview}
                  onChange={(e) => setSummaryOverview(e.target.value)}
                  placeholder="2～5 句：业务域、主路径、关键入口"
                  disabled={summaryBusy}
                />
              </label>
              <label className="omc-gs-field">
                关键词（逗号分隔）
                <input
                  value={summaryKeywords}
                  onChange={(e) => setSummaryKeywords(e.target.value)}
                  placeholder="WPS, AI 对话, 文档首页"
                  disabled={summaryBusy}
                />
              </label>
              <label className="omc-gs-field">
                种子关键词（生成用，逗号分隔）
                <input
                  value={summarySeed}
                  onChange={(e) => setSummarySeed(e.target.value)}
                  placeholder="可选；与图中屏名/控件合并后喂给 LLM"
                  disabled={summaryBusy}
                />
              </label>
              <label className="omc-gs-field">
                主路径（每行一条，可选）
                <textarea
                  rows={2}
                  value={summaryFlows}
                  onChange={(e) => setSummaryFlows(e.target.value)}
                  placeholder="从首页到 AI 对话：点击底部输入框"
                  disabled={summaryBusy}
                />
              </label>
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="omc-gs-status">
        {sessionId ? (
          <span>
            会话 <code>{sessionId.slice(0, 8)}…</code> · {session?.status ?? '…'}
            {session?.baseVersion ? (
              <>
                {' '}
                · 基于 <code>{session.baseVersion}</code>
              </>
            ) : null}{' '}
            · {session?.keyframes.length ?? 0} 帧 /{' '}
            {session?.transitions.length ?? 0} 边 · guided: {guided.phase}
          </span>
        ) : (
          <span className="omc-muted">未开启会话</span>
        )}
        {status && <span className="omc-gs-status-msg">{status}</span>}
      </div>

      <LiveMatchStatusBar
        enabled={liveEnabled}
        phase={live.phase}
        liveKeyframeId={live.liveKeyframeId}
        liveScreenName={liveScreenName}
        score={live.liveScore}
        rejectReason={live.rejectReason}
        pinned={Boolean(pinnedKeyframeId)}
        pinnedScreenName={pinnedScreenName}
        onToggle={setLiveEnabled}
        onUnpin={() => setPinnedKeyframeId(null)}
      />

      <div className="omc-gs-workspace">
        <KeyframeAnnotateDrawer
          open={Boolean(grow.viewModel) || Boolean(sessionId)}
          sampleForm={
            !logicEditMode && sessionId
              ? {
                  groupId: markGroupId,
                  groups: session?.groups ?? [],
                  newGroupLabel,
                  screenName,
                  caption,
                  action,
                  fromId,
                  keyframeOptions: (session?.keyframes ?? []).map((k) => ({
                    id: k.keyframeId,
                    label: k.screenName || k.keyframeId.slice(0, 8),
                  })),
                  busy,
                  onChangeGroupId: setMarkGroupId,
                  onChangeNewGroupLabel: setNewGroupLabel,
                  onAddGroup: () => {
                    if (!sessionId || !newGroupLabel.trim()) return;
                    void (async () => {
                      setBusy(true);
                      try {
                        const g = await client.upsertGroup(sessionId, {
                          label: newGroupLabel.trim(),
                        });
                        setNewGroupLabel('');
                        setMarkGroupId(g.id);
                        await refreshSession(sessionId, {
                          syncFromFromCursor: false,
                        });
                        setStatus(`已添加 Group ${g.label}`);
                      } catch (e) {
                        setStatus(e instanceof Error ? e.message : String(e));
                      } finally {
                        setBusy(false);
                      }
                    })();
                  },
                  onChangeScreenName: setScreenName,
                  onChangeCaption: setCaption,
                  onChangeAction: setAction,
                  onChangeFromId: setFromId,
                }
              : null
          }
          readOnly={false}
          logicMode={logicEditMode}
          keyframe={
            logicEditMode && selectedLogicState && annotateDraft
              ? {
                  keyframeId: selectedLogicState.id,
                  screenName: annotateDraft.screenName,
                  tags: annotateDraft.tags,
                  groupId: annotateDraft.groupId,
                  notes: [],
                  screenshotUrl: null,
                }
              : selectedKeyframe && annotateDraft
                ? {
                    keyframeId: selectedKeyframe.keyframeId,
                    screenName: annotateDraft.screenName,
                    tags: annotateDraft.tags,
                    groupId: annotateDraft.groupId,
                    notes: selectedKeyframe.notes ?? [],
                    screenshotUrl: selectedKeyframe.screenshot?.uri
                      ? resolveScreenshotUrl(
                          selectedKeyframe.keyframeId,
                          selectedKeyframe.updatedAt ??
                            selectedKeyframe.createdAt,
                        )
                      : null,
                  }
                : null
          }
          groups={
            logicEditMode ? grow.viewModel?.groups : session?.groups
          }
          inbound={inbound}
          outbound={outbound}
          saving={annotateSaving || Boolean(grow.draftSaving)}
          saveHint={annotateSaveHint}
          error={annotateError}
          labeling={annotateLabeling}
          onClose={() => {
            setSelectedId(null);
            setAnnotateDraft(null);
          }}
          onChangeScreenName={(v) =>
            setAnnotateDraft((prev) =>
              prev ? { ...prev, screenName: v } : prev,
            )
          }
          onChangeGroupId={(v) =>
            setAnnotateDraft((prev) =>
              prev ? { ...prev, groupId: v } : prev,
            )
          }
          onAddGroup={
            logicEditMode
              ? (label) => {
                  const id = `g_${Date.now().toString(36)}`;
                  void grow
                    .patchDraft((prev) => ({
                      ...prev,
                      groups: [
                        ...prev.groups,
                        { id, label: label.trim() || id },
                      ],
                    }))
                    .then(() =>
                      setAnnotateDraft((prev) =>
                        prev ? { ...prev, groupId: id } : prev,
                      ),
                    );
                }
              : sessionOpen
                ? (label) => void onAddGroupInDetail(label)
                : undefined
          }
          addingGroup={addingGroup}
          onChangeTags={(tags) =>
            setAnnotateDraft((prev) => (prev ? { ...prev, tags } : prev))
          }
          onAddNote={() => void onAddNote()}
          onChangeNote={onChangeNote}
          onRemoveNote={(id) => void onRemoveNote(id)}
          onRelabel={
            !logicEditMode && sessionOpen
              ? () => void onRelabel()
              : undefined
          }
          onChangeTransitionAction={onChangeTransitionAction}
          onDeleteEdge={
            logicEditMode && canEditLogic ? onDeleteLogicEdge : undefined
          }
          onDelete={
            logicEditMode
              ? canEditLogic
                ? () => void onDeleteKeyframe()
                : undefined
              : sessionOpen
                ? () => void onDeleteKeyframe()
                : undefined
          }
          deleting={annotateDeleting}
          onJumpTo={openAnnotate}
          onSetAsFrom={
            !logicEditMode ? (id) => setFromId(id) : undefined
          }
          onAddChild={
            logicEditMode
              ? undefined
              : sessionOpen
                ? (input) => void onAddChild(input)
                : undefined
          }
          addingChild={addingChild}
          stateOptions={
            logicEditMode
              ? (grow.viewModel?.states ?? []).map((s) => ({
                  id: s.id,
                  label: s.label || s.id.slice(0, 8),
                }))
              : undefined
          }
          onAddEdge={
            logicEditMode && canEditLogic
              ? (input) => void onAddLogicEdge(input)
              : undefined
          }
          addingEdge={addingEdge}
        />
        <SpaceGraphPreview
          growViewModel={grow.viewModel}
          sessionLogic={sessionLogic}
          keyframeGraph={keyframeGraph}
          highlight={highlight}
          resolveScreenshotUrl={resolveScreenshotUrl}
          centerFocusId={graphCenterFocusId}
          editableLogic={canEditLogic}
          onConnectLogic={onConnectLogic}
          onNodeClick={openAnnotate}
          onEdgeClick={({ fromId: fid }) => openAnnotate(fid)}
          onPaneClick={() => {
            setSelectedId(null);
            setAnnotateDraft(null);
          }}
        />
      </div>
    </div>
  );
}
