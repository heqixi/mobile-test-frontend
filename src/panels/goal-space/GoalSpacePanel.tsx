import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createGoalSpaceClient,
  type GoalSpaceGraphDto,
  type GoalSpaceSessionDto,
  type GoalSpaceSpaceSummaryDto,
  type GoalSpaceVersionMetaDto,
  type KeyframeNoteDto,
} from '../../api/goal-space/client';
import { executorClient } from '../../api/executor/client';
import { KeyframeAnnotateDrawer } from './KeyframeAnnotateDrawer';
import { KeyframeGraphView } from './KeyframeGraphView';
import { LiveMatchStatusBar } from './LiveMatchStatusBar';
import { useGraphProjection } from './useGraphProjection';
import {
  useGuidedCapture,
  type GuidedCaptureApi,
} from './useGuidedCapture';
import { useLiveKeyframeMatch } from './useLiveKeyframeMatch';

type ViewMode = 'draft' | 'version';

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
};

export function GoalSpacePanel({
  goalSpaceUrl,
  goalSpaceConnected,
  goalSpaceSpaces,
  activeGoalSpaceId,
  onActiveGoalSpaceIdChange,
  onGuidedApiChange,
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
  const [addingGroup, setAddingGroup] = useState(false);
  const [liveEnabled, setLiveEnabled] = useState(true);
  const [pinnedKeyframeId, setPinnedKeyframeId] = useState<string | null>(null);
  const [focusGeneration, setFocusGeneration] = useState(0);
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
  const lastFocusId = useRef<string | null>(null);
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

  const draftMode = viewMode === 'draft';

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

  useEffect(() => {
    const focus = draftMode
      ? (pinnedKeyframeId ??
        live.liveKeyframeId ??
        session?.cursorKeyframeId ??
        selectedId)
      : selectedId;
    if (focus && focus !== lastFocusId.current) {
      lastFocusId.current = focus;
      setFocusGeneration((n) => n + 1);
    }
  }, [
    draftMode,
    pinnedKeyframeId,
    live.liveKeyframeId,
    session?.cursorKeyframeId,
    selectedId,
  ]);

  const sessionOpen = session?.status === 'open';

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
    ],
  );

  const { nodes, edges, focusKeyframeId } = useGraphProjection(
    activeGraph
      ? {
          groups: activeGraph.groups,
          keyframes: activeGraph.keyframes,
          transitions: activeGraph.transitions,
          cursorKeyframeId:
            draftMode && session ? session.cursorKeyframeId : undefined,
        }
      : null,
    highlight,
    resolveScreenshotUrl,
  );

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

  const selectedKeyframe = useMemo(() => {
    if (!selectedId || !activeGraph) return null;
    return (
      activeGraph.keyframes.find((k) => k.keyframeId === selectedId) ?? null
    );
  }, [selectedId, activeGraph]);

  const inbound = useMemo(() => {
    if (!selectedId || !activeGraph) return [];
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
  }, [selectedId, activeGraph]);

  const outbound = useMemo(() => {
    if (!selectedId || !activeGraph) return [];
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
  }, [selectedId, activeGraph]);

  const openAnnotate = useCallback(
    (keyframeId: string) => {
      const kf = activeGraph?.keyframes.find((k) => k.keyframeId === keyframeId);
      if (!kf) return;
      const draft = {
        screenName: kf.screenName,
        tags: kf.tags ?? [],
        groupId: kf.groupId ?? '',
      };
      setSelectedId(keyframeId);
      setAnnotateDraft(draft);
      keyframeSavedSnap.current = JSON.stringify({ keyframeId, ...draft });
      setAnnotateError(null);
      setAnnotateSaveHint(null);
    },
    [activeGraph],
  );

  useEffect(() => {
    if (!selectedId || !annotateDraft) return;
    const snap = JSON.stringify({ keyframeId: selectedId, ...annotateDraft });
    if (snap === keyframeSavedSnap.current) return;

    const saveDraft =
      draftMode && Boolean(sessionId) && sessionOpen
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
      !draftMode && Boolean(spaceId) && Boolean(selectedVersion)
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

    const save = saveDraft ?? saveVersion;
    if (!save) return;

    const timer = setTimeout(() => {
      void (async () => {
        setAnnotateSaving(true);
        setAnnotateError(null);
        try {
          await save();
          keyframeSavedSnap.current = snap;
          setAnnotateSaveHint('已自动保存');
        } catch (e) {
          setAnnotateError(e instanceof Error ? e.message : String(e));
        } finally {
          setAnnotateSaving(false);
        }
      })();
    }, 450);
    return () => clearTimeout(timer);
  }, [
    annotateDraft,
    selectedId,
    sessionId,
    sessionOpen,
    client,
    draftMode,
    spaceId,
    selectedVersion,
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

  const onCreate = async () => {
    setBusy(true);
    try {
      // 后端 create 会 purge 同 space 的 open 草稿；前端同步清本地会话态
      const s = await client.createSession({ spaceId: spaceId.trim() });
      setSessionId(s.sessionId);
      setSession(s);
      setStatus(`session ${s.sessionId}`);
      setSelectedId(null);
      setAnnotateDraft(null);
      setFromId(s.cursorKeyframeId ?? '');
      setPinnedKeyframeId(null);
      setViewMode('draft');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onCreateFromVersion = async () => {
    if (!selectedVersion) return;
    setBusy(true);
    try {
      const s = await client.createSession({
        spaceId: spaceId.trim(),
        fromVersion: selectedVersion,
      });
      setSessionId(s.sessionId);
      setSession(s);
      setFromId(s.cursorKeyframeId ?? '');
      setPinnedKeyframeId(null);
      setViewMode('draft');
      setLiveEnabled(true);
      const cursorId = s.cursorKeyframeId;
      const kf = cursorId
        ? s.keyframes.find((k) => k.keyframeId === cursorId)
        : undefined;
      if (kf) {
        const draft = {
          screenName: kf.screenName,
          tags: kf.tags ?? [],
          groupId: kf.groupId ?? '',
        };
        setSelectedId(kf.keyframeId);
        setAnnotateDraft(draft);
        keyframeSavedSnap.current = JSON.stringify({
          keyframeId: kf.keyframeId,
          ...draft,
        });
      } else {
        setSelectedId(null);
        setAnnotateDraft(null);
      }
      setStatus(
        `已基于 ${selectedVersion} 开启会话 · ${s.keyframes.length} 帧 / ${s.transitions.length} 边`,
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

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
      setViewMode('version');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onChangeTransitionAction = useCallback(
    (transitionId: string, nextAction: string) => {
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
    ],
  );

  const onAddChild = useCallback(
    async (input: { screenName: string; edgeAction: string }) => {
      if (!selectedId) return;
      setAddingChild(true);
      setAnnotateError(null);
      try {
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
    if (!sessionId || !selectedId) return;
    setAnnotateDeleting(true);
    setAnnotateError(null);
    try {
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

  return (
    <div className="omc-panel omc-goal-space-panel">
      {!goalSpaceConnected || !spaceId ? (
        <p className="omc-muted">
          请先在「用例面板」连接 Goal Space 并勾选至少一个 space，再设采样主
          space。
        </p>
      ) : null}
      <div className="omc-gs-toolbar">
        <label className="omc-gs-field inline">
          采样 space
          <select
            value={spaceId}
            disabled={
              !goalSpaceConnected ||
              (Boolean(sessionId) && sessionOpen) ||
              (goalSpaceSpaces?.length ?? 0) === 0
            }
            onChange={(e) => onActiveGoalSpaceIdChange(e.target.value)}
          >
            {(goalSpaceSpaces?.length ?? 0) === 0 ? (
              <option value="">无可用 space</option>
            ) : (
              (goalSpaceSpaces ?? []).map((s) => (
                <option key={s.spaceId} value={s.spaceId}>
                  {s.displayName || s.spaceId}
                  {s.latestVersion ? ` · ${s.latestVersion}` : ''}
                </option>
              ))
            )}
          </select>
        </label>
        <span className="omc-muted omc-gs-bind-url" title={goalSpaceUrl}>
          {goalSpaceUrl.replace(/^https?:\/\//, '')}
        </span>
        <div className="omc-gs-mode-toggle" role="group" aria-label="视图模式">
          <button
            type="button"
            className={`omc-btn${draftMode ? ' omc-gs-mode-active' : ''}`}
            onClick={() => {
              setViewMode('draft');
              setSelectedId(null);
              setAnnotateDraft(null);
            }}
          >
            采样草稿
          </button>
          <button
            type="button"
            className={`omc-btn${!draftMode ? ' omc-gs-mode-active' : ''}`}
            disabled={versions.length === 0 && !versionsLoading}
            onClick={() => {
              setViewMode('version');
              setSelectedId(null);
              setAnnotateDraft(null);
            }}
          >
            历史版本
          </button>
        </div>
        {!draftMode && (
          <label className="omc-gs-field inline">
            版本
            <select
              value={selectedVersion ?? ''}
              disabled={
                versionsLoading ||
                versions.length === 0
              }
              onChange={(e) => {
                setSelectedVersion(e.target.value || null);
                setSelectedId(null);
                setAnnotateDraft(null);
              }}
            >
              {versions.length === 0 ? (
                <option value="">无已提交版本</option>
              ) : (
                versions.map((v) => (
                  <option key={v.ref.version} value={v.ref.version}>
                    {v.ref.version} · {v.keyframeCount}帧/{v.transitionCount}边
                  </option>
                ))
              )}
            </select>
          </label>
        )}
        {!draftMode && (
          <div className="omc-gs-toolbar-btns">
            <button
              type="button"
              className="omc-btn omc-library-run-btn"
              disabled={
                busy ||
                !goalSpaceConnected ||
                !spaceId ||
                !selectedVersion
              }
              title="克隆当前历史版本为可编辑草稿（会替换同 space 未提交草稿），连接真机截图与 cursor 锚定"
              onClick={() => void onCreateFromVersion()}
            >
              基于此版本开启会话
            </button>
          </div>
        )}
        {draftMode && (
          <div className="omc-gs-toolbar-btns">
          <button type="button" className="omc-btn" disabled={busy || !goalSpaceConnected || !spaceId} onClick={onCreate}>
            开启采样会话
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
              提交版本
            </button>
          </div>
        )}
      </div>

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
        {draftMode ? (
          sessionId ? (
            <span>
              会话 <code>{sessionId.slice(0, 8)}…</code> · {session?.status ?? '…'}
              {session?.baseVersion ? (
                <>
                  {' '}
                  · 基于 <code>{session.baseVersion}</code>
                </>
              ) : null}{' '}
              · {session?.keyframes.length ?? 0} 帧 /{' '}
              {session?.transitions.length ?? 0} 边 · guided:{' '}
              {guided.phase}
            </span>
          ) : (
            <span className="omc-muted">未开启会话</span>
          )
        ) : (
          <span>
            编辑已发布{' '}
            <code>
              {spaceId.trim()}@{selectedVersion ?? '…'}
            </code>{' '}
            · {versionGraph?.keyframes.length ?? 0} 帧 /{' '}
            {versionGraph?.transitions.length ?? 0} 边
            {versionsLoading ? ' · 加载中…' : ''}
          </span>
        )}
        {status && <span className="omc-gs-status-msg">{status}</span>}
      </div>

      {draftMode && (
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
      )}

      <div className="omc-gs-workspace">
        <KeyframeAnnotateDrawer
          open={
            draftMode
              ? Boolean(sessionId)
              : Boolean(selectedVersion && versionGraph)
          }
          sampleForm={
            draftMode && sessionId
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
          keyframe={
            selectedKeyframe && annotateDraft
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
          groups={draftMode ? session?.groups : versionGraph?.groups}
          inbound={inbound}
          outbound={outbound}
          saving={annotateSaving}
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
            draftMode
              ? sessionOpen
                ? (label) => void onAddGroupInDetail(label)
                : undefined
              : selectedVersion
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
            sessionOpen && draftMode ? () => void onRelabel() : undefined
          }
          onChangeTransitionAction={onChangeTransitionAction}
          onDelete={
            sessionOpen && draftMode
              ? () => void onDeleteKeyframe()
              : undefined
          }
          deleting={annotateDeleting}
          onJumpTo={openAnnotate}
          onSetAsFrom={draftMode ? (id) => setFromId(id) : undefined}
          onAddChild={
            draftMode
              ? sessionOpen
                ? (input) => void onAddChild(input)
                : undefined
              : selectedVersion
                ? (input) => void onAddChild(input)
                : undefined
          }
          addingChild={addingChild}
        />
        <div className="omc-gs-graph-col">
          <KeyframeGraphView
            nodes={nodes}
            edges={edges}
            focusKeyframeId={focusKeyframeId}
            focusGeneration={focusGeneration}
            onNodeClick={openAnnotate}
            onEdgeClick={({ fromId: fid }) => openAnnotate(fid)}
            onPaneClick={() => {
              setSelectedId(null);
              setAnnotateDraft(null);
            }}
          />
        </div>
      </div>
    </div>
  );
}
