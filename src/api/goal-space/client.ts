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
};

export type GoalSpaceSessionDto = {
  sessionId: string;
  spaceId: string;
  status: string;
  cursorKeyframeId?: string;
  baseVersion?: string;
  groups?: SpaceGroupDto[];
  states?: SpaceStateDto[];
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
    }) =>
      request<GoalSpaceSessionDto>(
        baseUrl,
        'POST',
        '/api/goal-space/sessions',
        input,
      ),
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
  };
}

export type GoalSpaceClient = ReturnType<typeof createGoalSpaceClient>;
