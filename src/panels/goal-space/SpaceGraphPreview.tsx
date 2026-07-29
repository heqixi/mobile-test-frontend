/**
 * Space 图预览控件：只消费读模型 + 高亮/镜头意图，不编排生长、不 merge draft。
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { SpaceGraphViewModel } from '../../goal-space/grow/spaceGraphProjector.js';
import { KeyframeGraphView } from './KeyframeGraphView.js';
import {
  useGraphProjection,
  type GraphHighlight,
} from './useGraphProjection.js';
import {
  resolveSpaceGraphPreview,
  type SpaceKeyframeGraphSlice,
  type SpaceLogicGraphSlice,
} from './spaceGraphPreviewModel.js';

export type SpaceGraphPreviewProps = {
  growViewModel: SpaceGraphViewModel | null;
  sessionLogic: SpaceLogicGraphSlice | null;
  keyframeGraph: SpaceKeyframeGraphSlice | null;
  highlight: GraphHighlight;
  resolveScreenshotUrl: (
    keyframeId: string,
    cacheKey?: string,
  ) => string | null;
  /**
   * 关键帧 center 模式下的镜头跟随目标（live / cursor / selected）。
   * 变化时递增 focusGeneration。生长 fit 模式忽略此值做 setCenter。
   */
  centerFocusId?: string | null;
  /** 生长逻辑图：允许拖线建边 */
  editableLogic?: boolean;
  onConnectLogic?: (fromStateId: string, toStateId: string) => void;
  onNodeClick: (nodeId: string) => void;
  onEdgeClick?: (payload: {
    transitionId: string;
    fromId: string;
    toId: string;
  }) => void;
  onPaneClick: () => void;
};

export function SpaceGraphPreview(props: SpaceGraphPreviewProps) {
  const {
    growViewModel,
    sessionLogic,
    keyframeGraph,
    highlight,
    resolveScreenshotUrl,
    centerFocusId = null,
    editableLogic = false,
    onConnectLogic,
    onNodeClick,
    onEdgeClick,
    onPaneClick,
  } = props;

  const resolved = useMemo(
    () =>
      resolveSpaceGraphPreview({
        growViewModel,
        sessionLogic,
        keyframeGraph,
      }),
    [growViewModel, sessionLogic, keyframeGraph],
  );

  const { nodes, edges, focusKeyframeId } = useGraphProjection(
    resolved.projectionSource,
    highlight,
    resolveScreenshotUrl,
  );

  const [focusGeneration, setFocusGeneration] = useState(0);
  const lastCenterFocusId = useRef<string | null>(null);

  // 生长：draft / pending / case 变化 → 重新 fit 全图
  useEffect(() => {
    if (!growViewModel) return;
    setFocusGeneration((n) => n + 1);
  }, [
    growViewModel?.meta.draftStats.states,
    growViewModel?.meta.draftStats.edges,
    growViewModel?.pendingStateIds.join(','),
    growViewModel?.pendingEdgeIds.join(','),
    growViewModel?.meta.caseId,
  ]);

  // 关键帧：跟随目标变化 → 重新 center
  useEffect(() => {
    if (resolved.focusMode !== 'center') return;
    if (!centerFocusId) return;
    if (centerFocusId === lastCenterFocusId.current) return;
    lastCenterFocusId.current = centerFocusId;
    setFocusGeneration((n) => n + 1);
  }, [resolved.focusMode, centerFocusId]);

  useEffect(() => {
    console.log('[SB:graph] panel-logic', {
      source: resolved.logicSource,
      logicStates: resolved.debug.logicStateIds.length,
      logicIds: resolved.debug.logicStateIds,
      logicEdges: resolved.debug.logicEdgeCount,
      draftStats: resolved.debug.draftStats,
      keyframes: resolved.debug.keyframeCount,
      focusMode: resolved.focusMode,
      nodesWillRender: nodes.length,
    });
  }, [
    resolved.logicSource,
    resolved.debug.logicStateIds.join('|'),
    resolved.debug.logicEdgeCount,
    resolved.debug.draftStats?.states,
    resolved.debug.draftStats?.edges,
    resolved.debug.keyframeCount,
    resolved.focusMode,
    nodes.length,
  ]);

  return (
    <div className="omc-gs-graph-col">
      <KeyframeGraphView
        nodes={nodes}
        edges={edges}
        focusKeyframeId={focusKeyframeId}
        focusGeneration={focusGeneration}
        focusMode={resolved.focusMode}
        nodesConnectable={editableLogic}
        onConnect={(c) => {
          if (c.source && c.target) onConnectLogic?.(c.source, c.target);
        }}
        onNodeClick={onNodeClick}
        onEdgeClick={onEdgeClick}
        onPaneClick={onPaneClick}
      />
    </div>
  );
}
