/**
 * Space Builder 读模型：BuilderRun DTO → 画布 ViewModel（纯函数）。
 * 底图只信 run.draft；仅 sample_verify 时叠加 pending delta。
 */

export type SpaceGraphViewModel = {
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
  pendingStateIds: string[];
  pendingEdgeIds: string[];
  meta: {
    runId?: string;
    caseId?: string;
    episodeStatus?: string;
    draftStats: { states: number; edges: number };
  };
};

export type BuilderRunForProject = {
  runId?: string;
  draft?: {
    groups?: Array<{ id: string; label: string }>;
    states?: Array<{
      id: string;
      groupId: string;
      label: string;
      discriminators?: string[];
      summary?: string;
      keyframeId?: string;
    }>;
    edges?: Array<{
      id: string;
      fromStateId: string;
      toStateId: string;
      action: string;
    }>;
  };
  draftStats?: { groups?: number; states?: number; edges?: number };
  episode?: {
    status?: string;
    caseCursor?: { caseId?: string };
    pendingProposal?: {
      delta?: {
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
    };
  };
};

const DEFAULT_GROUP = { id: 'g_default', label: '默认分区' };

export function projectSpaceGraphViewModel(
  run: BuilderRunForProject | null | undefined,
): SpaceGraphViewModel | null {
  if (!run) return null;

  const draft = run.draft;
  const baseStates = [...(draft?.states ?? [])];
  const baseEdges = [...(draft?.edges ?? [])];
  const baseGroups =
    draft?.groups?.length ? [...draft.groups] : [DEFAULT_GROUP];

  const epStatus = run.episode?.status;
  const delta =
    epStatus === 'sample_verify'
      ? run.episode?.pendingProposal?.delta
      : undefined;
  const pendingStates = [...(delta?.states ?? [])];
  const pendingEdges = [...(delta?.edges ?? [])];
  const showPending = Boolean(
    pendingStates.length || pendingEdges.length,
  );

  const stateMap = new Map(baseStates.map((s) => [s.id, s]));
  for (const s of pendingStates) {
    const id = s.id?.trim() || `pending_s_${stateMap.size}`;
    if (!stateMap.has(id)) {
      stateMap.set(id, {
        id,
        groupId: s.groupId || 'g_default',
        label: s.label || id,
        discriminators: s.discriminators,
      });
    }
  }

  const edgeMap = new Map(baseEdges.map((e) => [e.id, e]));
  pendingEdges.forEach((e, i) => {
    const id = e.id?.trim() || `pending_e_${i}`;
    if (
      !edgeMap.has(id) &&
      stateMap.has(e.fromStateId) &&
      stateMap.has(e.toStateId)
    ) {
      edgeMap.set(id, {
        id,
        fromStateId: e.fromStateId,
        toStateId: e.toStateId,
        action: e.action,
      });
    }
  });

  const states = [...stateMap.values()];
  const edges = [...edgeMap.values()].filter(
    (e) => stateMap.has(e.fromStateId) && stateMap.has(e.toStateId),
  );

  if (states.length === 0 && edges.length === 0) {
    const emptyVm: SpaceGraphViewModel = {
      groups: baseGroups,
      states: [],
      edges: [],
      pendingStateIds: [],
      pendingEdgeIds: [],
      meta: {
        runId: run.runId,
        caseId: run.episode?.caseCursor?.caseId,
        episodeStatus: epStatus,
        draftStats: {
          states: run.draftStats?.states ?? 0,
          edges: run.draftStats?.edges ?? 0,
        },
      },
    };
    console.log('[SB:graph] project', {
      epStatus,
      baseStates: baseStates.length,
      baseEdges: baseEdges.length,
      pendingStates: pendingStates.length,
      outStates: 0,
      outEdges: 0,
      empty: true,
    });
    return emptyVm;
  }

  const out: SpaceGraphViewModel = {
    groups: baseGroups,
    states,
    edges,
    pendingStateIds: showPending
      ? pendingStates
          .map((s) => s.id)
          .filter((id): id is string => Boolean(id))
      : [],
    pendingEdgeIds: showPending
      ? pendingEdges.map((e, i) => e.id || `pending_e_${i}`)
      : [],
    meta: {
      runId: run.runId,
      caseId: run.episode?.caseCursor?.caseId,
      episodeStatus: epStatus,
      draftStats: {
        states: run.draftStats?.states ?? baseStates.length,
        edges: run.draftStats?.edges ?? baseEdges.length,
      },
    },
  };
  console.log('[SB:graph] project', {
    epStatus,
    baseStates: baseStates.length,
    baseIds: baseStates.map((s) => s.id),
    baseEdges: baseEdges.length,
    pendingStates: pendingStates.length,
    outStates: out.states.length,
    outIds: out.states.map((s) => s.id),
    outEdges: out.edges.length,
    pendingStateIds: out.pendingStateIds,
  });
  return out;
}
