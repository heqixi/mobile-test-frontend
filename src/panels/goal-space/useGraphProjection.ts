import { useMemo } from 'react';
import dagre from '@dagrejs/dagre';
import {
  MarkerType,
  Position,
  type Edge,
  type Node,
} from '@xyflow/react';

export type NodeRole =
  | 'default'
  | 'live'
  | 'cursor'
  | 'selected'
  | 'neighbor'
  | 'verify'
  /** Space Builder：未 verify 的提案节点 */
  | 'pending';

export type GraphKeyframeNodeData = {
  keyframeId: string;
  screenName: string;
  caption: string;
  screenshotUrl: string | null;
  roles: NodeRole[];
  matchScore?: number;
  groupId?: string;
  stateId?: string;
  /** 手动图钉锚定 */
  pinned?: boolean;
  onTogglePin?: (keyframeId: string) => void;
  /** logic state 节点 */
  logicOnly?: boolean;
  /** 实时截屏设为当前 State 的 Keyframe */
  onCaptureKeyframe?: (stateId: string) => void | Promise<void>;
  /** 上传本地图片设为 Keyframe */
  onUploadKeyframe?: (stateId: string, file: File) => void | Promise<void>;
};

export type GraphTransitionEdgeData = {
  transitionId: string;
  action: string;
  emphasized: boolean;
  pending?: boolean;
};

const NODE_W = 120;
const NODE_H = 280;
/** 逻辑 State 也展示 keyframe 预览区，与关键帧节点同高 */
const LOGIC_NODE_H = 280;

let lastProjectionLogSig = '';

function layoutWithDagre(
  nodes: Node<GraphKeyframeNodeData>[],
  edges: Edge<GraphTransitionEdgeData>[],
): Node<GraphKeyframeNodeData>[] {
  if (nodes.length === 0) return nodes;

  const heightFor = (n: Node<GraphKeyframeNodeData>) =>
    n.data?.logicOnly ? LOGIC_NODE_H : NODE_H;

  if (edges.length === 0) {
    const gapX = NODE_W + 64;
    return nodes.map((n, i) => ({
      ...n,
      position: { x: 24 + i * gapX, y: 40 },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    }));
  }

  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: 'LR',
    nodesep: 56,
    ranksep: 80,
    marginx: 24,
    marginy: 24,
  });
  for (const n of nodes) {
    g.setNode(n.id, { width: NODE_W, height: heightFor(n) });
  }
  const nodeIds = new Set(nodes.map((n) => n.id));
  for (const e of edges) {
    if (nodeIds.has(e.source) && nodeIds.has(e.target)) {
      g.setEdge(e.source, e.target);
    }
  }
  dagre.layout(g);

  return nodes.map((n) => {
    const pos = g.node(n.id);
    const h = heightFor(n);
    return {
      ...n,
      position: {
        x: (pos?.x ?? 0) - NODE_W / 2,
        y: (pos?.y ?? 0) - h / 2,
      },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    };
  });
}

export type GraphHighlight = {
  liveId: string | null;
  cursorId: string | null;
  selectedId: string | null;
  liveScore?: number | null;
  pinnedId?: string | null;
  onTogglePin?: (keyframeId: string) => void;
  /** Space Builder 编译路径：高亮 keyframe（由 stateId 映射） */
  verifyKeyframeIds?: string[] | null;
  /** 逻辑 State：实时截屏 / 上传 Keyframe */
  onCaptureKeyframe?: (stateId: string) => void | Promise<void>;
  onUploadKeyframe?: (stateId: string, file: File) => void | Promise<void>;
};

/** 会话草稿或已发布版本图的最小投影输入 */
export type GraphProjectionSource = {
  groups?: Array<{ id: string; label: string; color?: string }>;
  keyframes: Array<{
    keyframeId: string;
    screenName: string;
    caption: string;
    screenshot?: { uri: string } | null;
    updatedAt?: string;
    createdAt?: string;
    groupId?: string;
    stateId?: string;
  }>;
  transitions: Array<{
    transitionId: string;
    fromKeyframeId: string;
    toKeyframeId: string;
    action: string;
  }>;
  /** Space Builder 逻辑图：有 states 时优先渲染（采样生长） */
  logicStates?: Array<{
    id: string;
    groupId: string;
    label: string;
    discriminators?: string[];
    keyframeId?: string;
  }>;
  logicEdges?: Array<{
    id: string;
    fromStateId: string;
    toStateId: string;
    action: string;
  }>;
  pendingStateIds?: string[];
  pendingEdgeIds?: string[];
  cursorKeyframeId?: string;
} | null;

export function useGraphProjection(
  source: GraphProjectionSource,
  highlight: GraphHighlight,
  resolveScreenshotUrl: (
    keyframeId: string,
    cacheKey?: string,
  ) => string | null,
) {
  return useMemo(() => {
    if (!source) {
      return {
        nodes: [] as Node[],
        edges: [] as Edge<GraphTransitionEdgeData>[],
        focusKeyframeId: null as string | null,
      };
    }

    const pendingStates = new Set(source.pendingStateIds ?? []);
    const pendingEdges = new Set(source.pendingEdgeIds ?? []);
    const useLogic = (source.logicStates?.length ?? 0) > 0;

    if (useLogic && source.logicStates) {
      const kfByStateId = new Map<string, (typeof source.keyframes)[number]>();
      for (const kf of source.keyframes) {
        if (kf.stateId) kfByStateId.set(kf.stateId, kf);
      }
      const rawNodes: Node<GraphKeyframeNodeData>[] = source.logicStates.map(
        (s) => {
          const roles: NodeRole[] = [];
          if (pendingStates.has(s.id)) roles.push('pending');
          if (highlight.selectedId === s.id) roles.push('selected');
          if (roles.length === 0) roles.push('default');
          const linked =
            (s.keyframeId
              ? source.keyframes.find((k) => k.keyframeId === s.keyframeId)
              : undefined) ?? kfByStateId.get(s.id);
          const linkedId = linked?.keyframeId ?? s.keyframeId;
          const screenshotUrl =
            linkedId && linked?.screenshot?.uri
              ? resolveScreenshotUrl(
                  linkedId,
                  linked.updatedAt ?? linked.createdAt,
                )
              : linkedId
                ? resolveScreenshotUrl(linkedId)
                : null;
          return {
            id: s.id,
            type: 'keyframe',
            position: { x: 0, y: 0 },
            data: {
              keyframeId: linkedId ?? s.id,
              screenName: s.label || s.id,
              caption: (s.discriminators ?? []).slice(0, 4).join(' · '),
              screenshotUrl,
              roles,
              groupId: s.groupId,
              stateId: s.id,
              logicOnly: true,
              onCaptureKeyframe: highlight.onCaptureKeyframe,
              onUploadKeyframe: highlight.onUploadKeyframe,
            },
          };
        },
      );
      const edges: Edge<GraphTransitionEdgeData>[] = (
        source.logicEdges ?? []
      )
        .filter(
          (e) =>
            Boolean(e.fromStateId?.trim()) &&
            Boolean(e.toStateId?.trim()) &&
            source.logicStates!.some((s) => s.id === e.fromStateId) &&
            source.logicStates!.some((s) => s.id === e.toStateId),
        )
        .map((e) => {
        const pending = pendingEdges.has(e.id);
        return {
          id: e.id,
          source: e.fromStateId,
          target: e.toStateId,
          label: e.action,
          type: 'smoothstep',
          animated: pending,
          interactionWidth: 24,
          markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
          data: {
            transitionId: e.id,
            action: e.action,
            emphasized: pending,
            pending,
          },
          style: {
            stroke: pending ? '#b45309' : '#64748b',
            strokeWidth: pending ? 2.5 : 1.5,
            strokeDasharray: pending ? '6 4' : undefined,
          },
          labelStyle: { fontSize: 11, fill: '#475569' },
          labelBgStyle: { fill: '#f8fafc', fillOpacity: 0.9 },
          labelBgPadding: [4, 6] as [number, number],
        };
      });
      const laidOut = layoutWithDagre(rawNodes, edges);
      const focusKeyframeId =
        highlight.selectedId ??
        source.pendingStateIds?.[0] ??
        source.logicStates[0]?.id ??
        null;
      const logSig = `${laidOut.map((n) => n.id).join('|')}#${edges.length}#${focusKeyframeId ?? ''}`;
      if (logSig !== lastProjectionLogSig) {
        lastProjectionLogSig = logSig;
        console.log('[SB:graph] projection-nodes', {
          branch: 'logic',
          nodeCount: laidOut.length,
          edgeCount: edges.length,
          nodeIds: laidOut.map((n) => n.id),
          positions: laidOut.map((n) => ({
            id: n.id,
            x: Math.round(n.position.x),
            y: Math.round(n.position.y),
          })),
          focusKeyframeId,
          pendingStateIds: source.pendingStateIds,
        });
      }
      return {
        nodes: laidOut,
        edges,
        focusKeyframeId,
      };
    }

    const neighborIds = new Set<string>();
    const emphasizeSeed = highlight.selectedId ?? highlight.liveId;
    if (emphasizeSeed) {
      for (const t of source.transitions) {
        if (t.fromKeyframeId === emphasizeSeed) {
          neighborIds.add(t.toKeyframeId);
        }
        if (t.toKeyframeId === emphasizeSeed) {
          neighborIds.add(t.fromKeyframeId);
        }
      }
    }

    const verifySet = new Set(highlight.verifyKeyframeIds ?? []);
    const rawNodes: Node<GraphKeyframeNodeData>[] = source.keyframes.map(
      (kf) => {
        const roles: NodeRole[] = [];
        if (highlight.liveId === kf.keyframeId) roles.push('live');
        if (highlight.cursorId === kf.keyframeId) roles.push('cursor');
        if (highlight.selectedId === kf.keyframeId) roles.push('selected');
        if (verifySet.has(kf.keyframeId)) roles.push('verify');
        if (
          neighborIds.has(kf.keyframeId) &&
          !roles.includes('live') &&
          !roles.includes('selected')
        ) {
          roles.push('neighbor');
        }
        if (roles.length === 0) roles.push('default');
        const screenshotUrl =
          kf.screenshot?.uri
            ? resolveScreenshotUrl(
                kf.keyframeId,
                kf.updatedAt ?? kf.createdAt,
              )
            : null;
        return {
          id: kf.keyframeId,
          type: 'keyframe',
          position: { x: 0, y: 0 },
          data: {
              keyframeId: kf.keyframeId,
              screenName: kf.screenName,
              caption: kf.caption,
              screenshotUrl,
              roles,
              groupId: kf.groupId,
              stateId: kf.stateId,
              pinned: highlight.pinnedId === kf.keyframeId,
              onTogglePin: highlight.onTogglePin,
              onCaptureKeyframe: highlight.onCaptureKeyframe,
              onUploadKeyframe: highlight.onUploadKeyframe,
              matchScore:
                highlight.liveId === kf.keyframeId
                  ? (highlight.liveScore ?? undefined)
                  : undefined,
            },
        };
      },
    );

    const edges: Edge<GraphTransitionEdgeData>[] = source.transitions.map(
      (t) => {
        const emphasized =
          Boolean(emphasizeSeed) &&
          (t.fromKeyframeId === emphasizeSeed ||
            t.toKeyframeId === emphasizeSeed);
        return {
          id: t.transitionId,
          source: t.fromKeyframeId,
          target: t.toKeyframeId,
          label: t.action,
          type: 'smoothstep',
          animated: emphasized,
          interactionWidth: 24,
          markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
          data: {
            transitionId: t.transitionId,
            action: t.action,
            emphasized,
          },
          style: {
            stroke: emphasized ? '#2563eb' : '#94a3b8',
            strokeWidth: emphasized ? 2.5 : 1.5,
          },
          labelStyle: { fontSize: 11, fill: '#475569' },
          labelBgStyle: { fill: '#f8fafc', fillOpacity: 0.9 },
          labelBgPadding: [4, 6] as [number, number],
        };
      },
    );

    const nodes = layoutWithDagre(rawNodes, edges);
    const focusKeyframeId =
      highlight.pinnedId ??
      highlight.liveId ??
      highlight.cursorId ??
      highlight.selectedId ??
      null;

    return { nodes, edges, focusKeyframeId };
  }, [source, highlight, resolveScreenshotUrl]);
}
