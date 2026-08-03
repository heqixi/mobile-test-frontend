/**
 * Goal Space HTTP 客户端（默认 :4104）
 */

const DEFAULT_BASE =
  (typeof import.meta !== 'undefined' &&
    (import.meta as { env?: { VITE_GOAL_SPACE_URL?: string } }).env
      ?.VITE_GOAL_SPACE_URL) ||
  'http://127.0.0.1:4104';

export type GoalSpaceClientOptions = { baseUrl?: string };

export type GoalSpaceSummaryDto = {
  spaceId: string;
  displayName: string;
  description?: string;
  latestVersion?: string;
  tags?: string[];
  summary?: GoalSpaceSpaceSummaryDto;
};

export type GoalSpaceSpaceSummaryDto = {
  overview: string;
  keywords: string[];
  flows?: string[];
  source: 'llm' | 'human' | 'mixed';
  updatedAt: string;
  seedKeywords?: string[];
};

export type GoalSpaceBindDto = {
  baseUrl: string;
  spaceIds: string[];
};

export type KeyframeNoteDto = {
  noteId: string;
  kind: string;
  title?: string;
  body: string;
  source: string;
  confidence?: number;
  tags?: string[];
  createdAt?: string;
  updatedAt?: string;
};

export type SpaceGroupDto = {
  id: string;
  label: string;
  aliases?: string[];
  color?: string;
};

export type SpaceStateDto = {
  id: string;
  groupId: string;
  label: string;
  aliases?: string[];
  discriminators?: string[];
  summary?: string;
  keyframeId?: string;
};

export type GoalSpaceSessionDto = {
  sessionId: string;
  spaceId: string;
  status: string;
  cursorKeyframeId?: string;
  baseVersion?: string;
  groups?: SpaceGroupDto[];
  states?: SpaceStateDto[];
  edges?: Array<{
    id: string;
    fromStateId: string;
    toStateId: string;
    action: string;
  }>;
  keyframes: Array<{
    keyframeId: string;
    screenName: string;
    caption: string;
    notes?: KeyframeNoteDto[];
    tags?: string[];
    groupId?: string;
    stateId?: string;
    screenshot?: { uri: string; kind?: string; mimeType?: string };
    createdAt?: string;
    updatedAt?: string;
  }>;
  transitions: Array<{
    transitionId: string;
    fromKeyframeId: string;
    toKeyframeId: string;
    action: string;
  }>;
  /** Session∪Run：当前/最近生长作业摘要 */
  grow?: {
    jobId: string;
    status: string;
    paused?: boolean;
    mode?: string;
    draftStats?: { groups: number; states: number; edges: number };
    caseId?: string;
    awaitingDevice?: boolean;
    updatedAt: string;
  } | null;
  submittedVersion?: string;
};

export type SessionVisualMatchDto = {
  accepted: boolean;
  candidates: Array<{ id: string; score: number; rank?: number }>;
  currentKeyframeId?: string;
  rejectReason?: string;
};

export type GuidedActResultDto = {
  decision: { kind: string; reason?: string; [k: string]: unknown };
  session: GoalSpaceSessionDto;
  live: SessionVisualMatchDto;
  createdKeyframeId?: string;
  createdTransitionId?: string;
  label?: {
    status: string;
    screenName?: string;
    noteIds?: string[];
    error?: string;
  };
  identity?: {
    status: string;
    verdict?: string;
    matchedKeyframeId?: string;
    confidence?: number;
    reason?: string;
    error?: string;
  };
};

export type GoalSpaceVersionMetaDto = {
  ref: { spaceId: string; version: string };
  createdAt: string;
  createdBy?: string;
  sourceSessionId?: string;
  deviceProfile?: string;
  appPackage?: string;
  keyframeCount: number;
  transitionCount: number;
  notes?: string;
};

export type GoalSpaceGraphDto = {
  ref: { spaceId: string; version: string };
  groups?: SpaceGroupDto[];
  states?: SpaceStateDto[];
  keyframes: GoalSpaceSessionDto['keyframes'];
  transitions: GoalSpaceSessionDto['transitions'];
};

async function request<T>(
  baseUrl: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body != null ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text.trim() ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(
      (data as { message?: string }).message ?? `HTTP ${res.status}`,
    );
  }
  return data as T;
}

export function createGoalSpaceClient(options?: GoalSpaceClientOptions) {
  const baseUrl = options?.baseUrl ?? DEFAULT_BASE;
  return {
    baseUrl,
    health: () =>
      request<{ ok: boolean; service?: string }>(baseUrl, 'GET', '/health'),
    listSpaces: () =>
      request<GoalSpaceSummaryDto[]>(baseUrl, 'GET', '/api/goal-space/spaces'),
    createSession: (input: {
      spaceId: string;
      displayName?: string;
      appPackage?: string;
      fromVersion?: string;
      /** 强制新建，不复用已有 open（FE「新建 Session」） */
      forceNew?: boolean;
      seedGroups?: Array<{
        id: string;
        label: string;
        aliases?: string[];
        color?: string;
      }>;
    }) =>
      request<GoalSpaceSessionDto>(
        baseUrl,
        'POST',
        '/api/goal-space/sessions',
        input,
      ),
    /** 列出 open sessions；可按 spaceId 过滤 */
    listOpenSessions: (spaceId?: string) => {
      const q = spaceId
        ? `?spaceId=${encodeURIComponent(spaceId)}`
        : '';
      return request<GoalSpaceSessionDto[]>(
        baseUrl,
        'GET',
        `/api/goal-space/sessions${q}`,
      );
    },
    purgeAbandonedSessions: (spaceId?: string) => {
      const q = spaceId
        ? `?spaceId=${encodeURIComponent(spaceId)}`
        : '';
      return request<{ purgedSessionIds: string[] }>(
        baseUrl,
        'POST',
        `/api/goal-space/sessions:purge${q}`,
      );
    },
    getSession: (sessionId: string) =>
      request<GoalSpaceSessionDto>(
        baseUrl,
        'GET',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}`,
      ),
    markKeyframe: (
      sessionId: string,
      input: {
        screenName: string;
        caption?: string;
        screenshotBase64?: string;
        widgets?: Array<{ name: string; description?: string }>;
        tags?: string[];
        groupId?: string;
        stateId?: string;
      },
    ) =>
      request<{
        keyframeId: string;
        screenName: string;
        caption: string;
        notes?: KeyframeNoteDto[];
        tags?: string[];
        groupId?: string;
        stateId?: string;
        screenshot?: { uri: string };
      }>(
        baseUrl,
        'POST',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/keyframes`,
        input,
      ),
    updateKeyframe: (
      sessionId: string,
      keyframeId: string,
      patch: {
        screenName?: string;
        caption?: string;
        tags?: string[];
        screenshotBase64?: string;
        groupId?: string;
        stateId?: string;
      },
    ) =>
      request(
        baseUrl,
        'PATCH',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/keyframes/${encodeURIComponent(keyframeId)}`,
        patch,
      ),
    upsertGroup: (
      sessionId: string,
      input: { id?: string; label: string; aliases?: string[]; color?: string },
    ) =>
      request<SpaceGroupDto>(
        baseUrl,
        'POST',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/groups`,
        input,
      ),
    deleteKeyframe: (sessionId: string, keyframeId: string) =>
      request<GoalSpaceSessionDto>(
        baseUrl,
        'DELETE',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/keyframes/${encodeURIComponent(keyframeId)}`,
      ),
    addNote: (
      sessionId: string,
      keyframeId: string,
      input: { kind?: string; title?: string; body: string; source?: string },
    ) =>
      request<KeyframeNoteDto>(
        baseUrl,
        'POST',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/keyframes/${encodeURIComponent(keyframeId)}/notes`,
        input,
      ),
    updateNote: (
      sessionId: string,
      keyframeId: string,
      noteId: string,
      patch: { kind?: string; title?: string | null; body?: string },
    ) =>
      request<KeyframeNoteDto>(
        baseUrl,
        'PATCH',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/keyframes/${encodeURIComponent(keyframeId)}/notes/${encodeURIComponent(noteId)}`,
        patch,
      ),
    removeNote: (sessionId: string, keyframeId: string, noteId: string) =>
      request<{ ok: boolean }>(
        baseUrl,
        'DELETE',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/keyframes/${encodeURIComponent(keyframeId)}/notes/${encodeURIComponent(noteId)}`,
      ),
    labelApply: (
      sessionId: string,
      keyframeId: string,
      body?: { actionText?: string; replaceLlmNotes?: boolean },
    ) =>
      request<{
        keyframe: GoalSpaceSessionDto['keyframes'][number];
        label: { screenName: string; notes: unknown[] };
      }>(
        baseUrl,
        'POST',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/keyframes/${encodeURIComponent(keyframeId)}/label:apply`,
        body ?? {},
      ),
    recordTransition: (
      sessionId: string,
      input: {
        fromKeyframeId: string;
        toKeyframeId: string;
        action: string;
      },
    ) =>
      request(
        baseUrl,
        'POST',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/transitions`,
        input,
      ),
    updateTransition: (
      sessionId: string,
      transitionId: string,
      patch: {
        action?: string;
        precondition?: string;
        effect?: string;
        tags?: string[];
      },
    ) =>
      request(
        baseUrl,
        'PATCH',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/transitions/${encodeURIComponent(transitionId)}`,
        patch,
      ),
    submit: (sessionId: string) =>
      request<{
        ref: { spaceId: string; version: string };
      }>(
        baseUrl,
        'POST',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/submit`,
        {},
      ),
    visualMatchSession: (
      sessionId: string,
      input: {
        screenshotBase64: string;
        maxCandidates?: number;
        confirmWithModel?: boolean;
        previousKeyframeId?: string;
      },
    ) =>
      request<SessionVisualMatchDto>(
        baseUrl,
        'POST',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/visual-match`,
        input,
      ),
    setCursor: (sessionId: string, keyframeId: string | null) =>
      request<GoalSpaceSessionDto>(
        baseUrl,
        'PUT',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/cursor`,
        { keyframeId },
      ),
    guidedReconcile: (
      sessionId: string,
      input: {
        fromKeyframeId: string;
        actionText: string;
        postScreenshotBase64: string;
        midsceneOk?: boolean;
        label?: boolean;
      },
    ) =>
      request<GuidedActResultDto>(
        baseUrl,
        'POST',
        `/api/goal-space/sessions/${encodeURIComponent(sessionId)}/guided-acts:reconcile`,
        input,
      ),
    keyframeScreenshotUrl: (
      sessionId: string,
      keyframeId: string,
      cacheKey?: string,
    ) => {
      const base = `${baseUrl.replace(/\/$/, '')}/api/goal-space/sessions/${encodeURIComponent(sessionId)}/keyframes/${encodeURIComponent(keyframeId)}/screenshot`;
      return cacheKey ? `${base}?v=${encodeURIComponent(cacheKey)}` : base;
    },
    listVersions: (spaceId: string) =>
      request<GoalSpaceVersionMetaDto[]>(
        baseUrl,
        'GET',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/versions`,
      ),
    getGraph: (spaceId: string, version: string) =>
      request<GoalSpaceGraphDto>(
        baseUrl,
        'GET',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/versions/${encodeURIComponent(version)}/graph`,
      ),
    createVersionGroup: (
      spaceId: string,
      version: string,
      input: { id?: string; label: string; aliases?: string[]; color?: string },
    ) =>
      request<{ group: SpaceGroupDto; graph: GoalSpaceGraphDto }>(
        baseUrl,
        'POST',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/versions/${encodeURIComponent(version)}/groups`,
        input,
      ),
    createVersionKeyframe: (
      spaceId: string,
      version: string,
      input: {
        screenName: string;
        caption?: string;
        groupId?: string;
        tags?: string[];
        parentKeyframeId?: string;
        edgeAction?: string;
      },
    ) =>
      request<{
        keyframe: GoalSpaceSessionDto['keyframes'][number];
        graph: GoalSpaceGraphDto;
      }>(
        baseUrl,
        'POST',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/versions/${encodeURIComponent(version)}/keyframes`,
        input,
      ),
    updateVersionKeyframe: (
      spaceId: string,
      version: string,
      keyframeId: string,
      patch: {
        screenName?: string;
        caption?: string;
        tags?: string[];
        groupId?: string;
        notes?: KeyframeNoteDto[];
      },
    ) =>
      request<GoalSpaceSessionDto['keyframes'][number]>(
        baseUrl,
        'PATCH',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/versions/${encodeURIComponent(version)}/keyframes/${encodeURIComponent(keyframeId)}`,
        patch,
      ),
    createVersionTransition: (
      spaceId: string,
      version: string,
      input: {
        fromKeyframeId: string;
        toKeyframeId: string;
        action?: string;
      },
    ) =>
      request<{
        transition: GoalSpaceSessionDto['transitions'][number];
        graph: GoalSpaceGraphDto;
      }>(
        baseUrl,
        'POST',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/versions/${encodeURIComponent(version)}/transitions`,
        input,
      ),
    updateVersionTransition: (
      spaceId: string,
      version: string,
      transitionId: string,
      patch: { action?: string },
    ) =>
      request<GoalSpaceSessionDto['transitions'][number]>(
        baseUrl,
        'PATCH',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/versions/${encodeURIComponent(version)}/transitions/${encodeURIComponent(transitionId)}`,
        patch,
      ),
    versionKeyframeScreenshotUrl: (
      spaceId: string,
      version: string,
      keyframeId: string,
      cacheKey?: string,
    ) => {
      const base = `${baseUrl.replace(/\/$/, '')}/api/goal-space/spaces/${encodeURIComponent(spaceId)}/versions/${encodeURIComponent(version)}/keyframes/${encodeURIComponent(keyframeId)}/screenshot`;
      return cacheKey ? `${base}?v=${encodeURIComponent(cacheKey)}` : base;
    },
    getSpaceSummary: (spaceId: string) =>
      request<GoalSpaceSpaceSummaryDto>(
        baseUrl,
        'GET',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/summary`,
      ).catch((err: Error) => {
        if (/not found|404/i.test(err.message)) return null;
        throw err;
      }),
    putSpaceSummary: (
      spaceId: string,
      input: {
        overview: string;
        keywords: string[];
        flows?: string[];
        seedKeywords?: string[];
      },
    ) =>
      request<GoalSpaceSpaceSummaryDto>(
        baseUrl,
        'PUT',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/summary`,
        input,
      ),
    generateSpaceSummary: (
      spaceId: string,
      input?: {
        seedKeywords?: string[];
        extraHints?: string;
        version?: string;
      },
    ) =>
      request<GoalSpaceSpaceSummaryDto>(
        baseUrl,
        'POST',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/summary:generate`,
        input ?? {},
      ),
    retrieve: (body: {
      spaceId?: string;
      intentText: string;
      currentScreenshot?: { base64: string };
      strategy?: string;
    }) =>
      request<{
        textMarkdown: string;
        diagnostics?: { strategyUsed?: string; currentKeyframeId?: string };
      }>(baseUrl, 'POST', '/api/goal-space/retrieve', body),

    /** Space 当前稿：优先 sessionId；未传则服务端取最近 run 关联的 session */
    getWorking: (spaceId: string, opts?: { sessionId?: string }) => {
      const q = opts?.sessionId
        ? `?sessionId=${encodeURIComponent(opts.sessionId)}`
        : '';
      return request<{
        session: GoalSpaceSessionDto & {
          grow?: {
            jobId: string;
            status: string;
            paused?: boolean;
            mode?: string;
            draftStats?: { groups: number; states: number; edges: number };
            caseId?: string;
            awaitingDevice?: boolean;
            updatedAt?: string;
          } | null;
          states?: Array<{
            id: string;
            groupId: string;
            label: string;
            discriminators?: string[];
          }>;
          edges?: Array<{
            id: string;
            fromStateId: string;
            toStateId: string;
            action: string;
          }>;
          groups?: Array<{ id: string; label: string }>;
        };
        job: GoalSpaceBuilderRunDetailDto | null;
      }>(
        baseUrl,
        'GET',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/working${q}`,
      );
    },
    /** Space Builder：按用例库用例生长图（不是跑 agent 执行用例） */
    listBuilderRuns: (spaceId: string) =>
      request<
        Array<{
          runId: string;
          status: string;
          mode: string;
          updatedAt: string;
          coverage?: number;
        }>
      >(
        baseUrl,
        'GET',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/builder/runs`,
      ),
    createBuilderRun: async (
      spaceId: string,
      input: {
        mode?: 'llm' | 'device';
        sessionId?: string;
        fromVersion?: string;
        maxCases?: number;
        levels?: string[];
        liveScreen?: {
          screenshotBase64?: string;
          capturedAt?: string;
        };
        libraryCases?: Array<{
          caseId: string;
          title: string;
          path?: string[];
          preconditions?: string;
          stepsText: string;
          expectedText: string;
          priority?: string;
        }>;
      },
    ) => {
      // 经 working/grow：生长写在当前稿上
      const res = await request<{
        session?: { sessionId?: string };
        job?: GoalSpaceBuilderRunDetailDto;
      } & GoalSpaceBuilderRunDetailDto>(
        baseUrl,
        'POST',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/working/grow`,
        input,
      );
      return (res.job ?? res) as GoalSpaceBuilderRunDetailDto;
    },
    getBuilderRun: (spaceId: string, runId: string) =>
      request<GoalSpaceBuilderRunDetailDto>(
        baseUrl,
        'GET',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/builder/runs/${encodeURIComponent(runId)}`,
      ),
    readBuilderEnvelopes: (
      spaceId: string,
      runId: string,
      fromCursor = 0,
    ) =>
      request<{ envelopes: GoalSpaceBuilderEnvelopeDto[] }>(
        baseUrl,
        'GET',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/builder/runs/${encodeURIComponent(runId)}/envelopes?fromCursor=${encodeURIComponent(String(fromCursor))}`,
      ),
    /**
     * SSE：实时 envelope + snapshot。返回关闭函数。
     */
    subscribeBuilderEvents: (
      spaceId: string,
      runId: string,
      handlers: {
        onEnvelope?: (env: GoalSpaceBuilderEnvelopeDto) => void;
        onSnapshot?: (snap: GoalSpaceBuilderSseSnapshot) => void;
        onError?: (err: Event) => void;
      },
      fromCursor = 0,
    ): (() => void) => {
      const url = `${baseUrl.replace(/\/$/, '')}/api/goal-space/spaces/${encodeURIComponent(spaceId)}/builder/runs/${encodeURIComponent(runId)}/events?fromCursor=${encodeURIComponent(String(fromCursor))}`;
      const es = new EventSource(url);
      es.addEventListener('envelope', ((ev: MessageEvent) => {
        try {
          handlers.onEnvelope?.(
            JSON.parse(String(ev.data)) as GoalSpaceBuilderEnvelopeDto,
          );
        } catch {
          /* ignore */
        }
      }) as EventListener);
      es.addEventListener('snapshot', ((ev: MessageEvent) => {
        try {
          handlers.onSnapshot?.(
            JSON.parse(String(ev.data)) as GoalSpaceBuilderSseSnapshot,
          );
        } catch {
          /* ignore */
        }
      }) as EventListener);
      es.onerror = (err) => handlers.onError?.(err);
      return () => es.close();
    },
    reportBuilderDevice: (
      spaceId: string,
      runId: string,
      body: {
        observation: unknown;
        sampleObservation?: unknown;
        liveScreen?: {
          screenshotBase64?: string;
          capturedAt?: string;
        };
      },
    ) =>
      request<GoalSpaceBuilderRunDetailDto>(
        baseUrl,
        'POST',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/builder/runs/${encodeURIComponent(runId)}/device-results`,
        {
          observation: body.observation ?? body.sampleObservation,
          liveScreen: body.liveScreen,
        },
      ),
    patchBuilderDraft: (
      spaceId: string,
      runId: string,
      draft: {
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
      },
    ) =>
      request<GoalSpaceBuilderRunDetailDto>(
        baseUrl,
        'PUT',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/builder/runs/${encodeURIComponent(runId)}/draft`,
        { draft },
      ),
    /** @deprecated 用 reportBuilderDevice */
    tickBuilderRun: (
      spaceId: string,
      runId: string,
      body?: {
        sampleObservation?: unknown;
        liveScreen?: {
          screenshotBase64?: string;
          keyframeId?: string;
          matchedStateId?: string;
          screenSummary?: string;
          capturedAt?: string;
        };
      },
    ) =>
      request<GoalSpaceBuilderRunDetailDto>(
        baseUrl,
        'POST',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/builder/runs/${encodeURIComponent(runId)}/tick`,
        body ?? {},
      ),
    /** @deprecated */
    startBuilderRun: (spaceId: string, runId: string, maxTicks?: number) =>
      request<GoalSpaceBuilderRunDetailDto>(
        baseUrl,
        'POST',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/builder/runs/${encodeURIComponent(runId)}/start`,
        { maxTicks },
      ),
    cancelBuilderRun: (spaceId: string, _runId: string) =>
      request<{ session?: GoalSpaceSessionDto; job?: GoalSpaceBuilderRunDetailDto }>(
        baseUrl,
        'POST',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/working/grow/stop`,
        {},
      ).then((r) => (r.job ?? r) as GoalSpaceBuilderRunDetailDto),
    pauseBuilderRun: (spaceId: string, _runId: string) =>
      request<{ session?: GoalSpaceSessionDto; job?: GoalSpaceBuilderRunDetailDto }>(
        baseUrl,
        'POST',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/working/grow/pause`,
        {},
      ).then((r) => (r.job ?? r) as GoalSpaceBuilderRunDetailDto),
    resumeBuilderRun: (spaceId: string, _runId: string) =>
      request<{ session?: GoalSpaceSessionDto; job?: GoalSpaceBuilderRunDetailDto }>(
        baseUrl,
        'POST',
        `/api/goal-space/spaces/${encodeURIComponent(spaceId)}/working/grow/resume`,
        {},
      ).then((r) => (r.job ?? r) as GoalSpaceBuilderRunDetailDto),
  };
}

export type GoalSpaceBuilderEnvelopeDto = {
  envelopeId: string;
  runId: string;
  groupId: string;
  correlationId: string;
  cursor: number;
  summary?: {
    kind: string;
    text: string;
    refs?: Record<string, string>;
    /** 本轮发给 LLM 的 user prompt */
    llmPrompt?: string;
  };
};

export type GoalSpaceBuilderSseSnapshot = {
  status?: string;
  paused?: boolean;
  awaitingDevice?: boolean;
  deviceWorker?: boolean;
  pendingDevice?: {
    planId?: string;
    kind?: string;
    commands?: string[];
    expectLabel?: string;
  };
  caseId?: string;
  draftStats?: { groups: number; states: number; edges: number };
};

export type GoalSpaceBuilderTurnDto =
  | {
      kind: 'propose';
      at: string;
      caseId: string;
      stepIndex: number;
      proposal: {
        strategy: string;
        evidence: string;
        [key: string]: unknown;
      };
      llm?: { prompt: string; response: string };
    }
  | {
      kind: 'sample_verify';
      at: string;
      plan: unknown;
      observation: { result: string; evidence: string; [key: string]: unknown };
    }
  | {
      kind: 'commit';
      at: string;
      addedStateIds: string[];
      addedEdgeIds: string[];
      stepBinding?: unknown;
    }
  | {
      kind: 'case_advance';
      at: string;
      fromCaseId: string;
      toCaseId?: string;
    };

export type GoalSpaceBuilderRunDto = {
  runId: string;
  status: string;
  mode: string;
  spaceId?: string;
  sessionId?: string;
  draft?: {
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
  draftStats: { groups: number; states: number; edges: number };
  coverage?: { bound: number; total: number; ratio: number };
  /** 协议回传：业务携带 spaceId 自行落盘 */
  featureBindingsExport?: {
    spaceId: string;
    runId: string;
    caseId?: string;
    featureBindings: Array<{
      caseId: string;
      feature: string;
      kind?: string;
      ref:
        | { type: 'state'; stateId: string }
        | { type: 'edge'; edgeId: string };
      evidence?: string;
    }>;
    compiled?: unknown;
    producedAt: string;
  };
  awaitingDevice?: boolean;
  /** 后端 DeviceSettleWorker 接管真机时为 true；客户端勿再本地 act+report */
  deviceWorker?: boolean;
  /** 服务端 Orchestrator 暂停（保留 run，可 resume） */
  paused?: boolean;
  pendingDevice?: {
    planId: string;
    kind: string;
    commands: string[];
    expectLabel?: string;
  };
  episode?: {
    status: string;
    caseCursor: { caseId: string; stepIndex: number; totalSteps: number };
    locus?: { stateId?: string; groupId?: string };
    pendingProposal?: {
      strategy: string;
      delta?: {
        groups?: Array<{ id?: string; label: string }>;
        states?: Array<{
          id?: string;
          groupId: string;
          label: string;
          discriminators?: string[];
        }>;
        edges?: Array<{
          id?: string;
          fromStateId: string;
          toStateId: string;
          action: string;
        }>;
      };
      stepBinding?: unknown;
      exploreHint?: {
        midsceneCommands: string[];
        goal?: string;
        expectScreenHints?: string[];
      };
      verifyHint?: unknown;
    };
  };
  turnCount?: number;
  lastError?: string;
  queueRemaining?: number;
  envelopes?: GoalSpaceBuilderEnvelopeDto[];
};

export type GoalSpaceBuilderRunDetailDto = GoalSpaceBuilderRunDto & {
  turnsTail?: GoalSpaceBuilderTurnDto[];
  compiled?: {
    coverage: { bound: number; total: number; ratio: number };
    cases?: Array<{ caseId: string }>;
    unmapped?: Array<{ caseId: string; stepIndex: number }>;
  };
};

export type GoalSpaceClient = ReturnType<typeof createGoalSpaceClient>;
