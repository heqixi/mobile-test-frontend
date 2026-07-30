/**
 * Space 图预览读模型：把生长 viewModel / session 逻辑图 / 关键帧图
 * 收敛成一份投影输入 + 镜头模式（纯函数，无 React）。
 */

import type { SpaceGraphViewModel } from '../../goal-space/grow/spaceGraphProjector.js';
import type { GraphProjectionSource } from './useGraphProjection.js';

/** 逻辑图切片（生长或 session.states） */
export type SpaceLogicGraphSlice = {
  groups?: Array<{ id: string; label: string }>;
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
  pendingStateIds?: string[];
  pendingEdgeIds?: string[];
};

/** 关键帧图切片（采样草稿 session 或已发布版本） */
export type SpaceKeyframeGraphSlice = {
  groups?: Array<{ id: string; label: string; color?: string }>;
  keyframes: NonNullable<GraphProjectionSource>['keyframes'];
  transitions: NonNullable<GraphProjectionSource>['transitions'];
  cursorKeyframeId?: string;
};

export type SpaceGraphPreviewInput = {
  /** 生长 Controller 投影；有则优先，且镜头 fit */
  growViewModel: SpaceGraphViewModel | null;
  /** 无 grow 时的逻辑图兜底（session.states） */
  sessionLogic: SpaceLogicGraphSlice | null;
  /** 关键帧图；可与逻辑图并存（逻辑优先渲染） */
  keyframeGraph: SpaceKeyframeGraphSlice | null;
};

export type SpaceGraphLogicSource =
  | 'grow.viewModel'
  | 'session-fallback'
  | 'none';

export type ResolvedSpaceGraphPreview = {
  /** 交给 useGraphProjection 的源 */
  projectionSource: GraphProjectionSource;
  /** 生长有 viewModel → fit；否则 center（跟 live/selected） */
  focusMode: 'fit' | 'center';
  logicSource: SpaceGraphLogicSource;
  logic: SpaceLogicGraphSlice | null;
  debug: {
    logicStateIds: string[];
    logicEdgeCount: number;
    draftStats?: SpaceGraphViewModel['meta']['draftStats'];
    keyframeCount: number;
  };
};

/**
 * 单一读模型选择规则（与 space-builder-ui-architecture 对齐）：
 * 1. grow.viewModel 存在 → 只信它做逻辑图，fit 全图
 * 2. 否则 sessionLogic 有 states → 兜底逻辑图，center
 * 3. keyframeGraph 始终可附带（无逻辑时画关键帧）
 */
export function resolveSpaceGraphPreview(
  input: SpaceGraphPreviewInput,
): ResolvedSpaceGraphPreview {
  const { growViewModel, sessionLogic, keyframeGraph } = input;

  let logicSource: SpaceGraphLogicSource = 'none';
  let logic: SpaceLogicGraphSlice | null = null;

  if (growViewModel) {
    logicSource = 'grow.viewModel';
    logic = {
      groups: growViewModel.groups,
      states: growViewModel.states,
      edges: growViewModel.edges,
      pendingStateIds: growViewModel.pendingStateIds,
      pendingEdgeIds: growViewModel.pendingEdgeIds,
    };
  } else if (sessionLogic && sessionLogic.states.length > 0) {
    logicSource = 'session-fallback';
    logic = {
      groups: sessionLogic.groups,
      states: sessionLogic.states,
      edges: sessionLogic.edges,
      pendingStateIds: sessionLogic.pendingStateIds ?? [],
      pendingEdgeIds: sessionLogic.pendingEdgeIds ?? [],
    };
  }

  const focusMode: 'fit' | 'center' = growViewModel ? 'fit' : 'center';
  const defaultGroups = [{ id: 'g_default', label: '默认分区' }];

  let projectionSource: GraphProjectionSource = null;

  if (keyframeGraph) {
    projectionSource = {
      groups: logic?.groups?.length
        ? logic.groups.map((g) => ({ id: g.id, label: g.label }))
        : keyframeGraph.groups,
      keyframes: keyframeGraph.keyframes,
      transitions: keyframeGraph.transitions,
      cursorKeyframeId: keyframeGraph.cursorKeyframeId,
      ...(logic
        ? {
            logicStates: logic.states,
            logicEdges: logic.edges,
            pendingStateIds: logic.pendingStateIds,
            pendingEdgeIds: logic.pendingEdgeIds,
          }
        : {}),
    };
  } else if (logic) {
    projectionSource = {
      groups: logic.groups?.length
        ? logic.groups.map((g) => ({ id: g.id, label: g.label }))
        : defaultGroups,
      keyframes: [],
      transitions: [],
      logicStates: logic.states,
      logicEdges: logic.edges,
      pendingStateIds: logic.pendingStateIds,
      pendingEdgeIds: logic.pendingEdgeIds,
    };
  }

  return {
    projectionSource,
    focusMode,
    logicSource,
    logic,
    debug: {
      logicStateIds: logic?.states.map((s) => s.id) ?? [],
      logicEdgeCount: logic?.edges.length ?? 0,
      draftStats: growViewModel?.meta.draftStats,
      keyframeCount: keyframeGraph?.keyframes.length ?? 0,
    },
  };
}
