import { useMemo } from 'react';
import dagre from '@dagrejs/dagre';
import {
  MarkerType,
  Position,
  type Edge,
  type Node,
} from '@xyflow/react';

export type NodeRole = 'default' | 'live' | 'cursor' | 'selected' | 'neighbor';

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
};

export type GraphTransitionEdgeData = {
  transitionId: string;
  action: string;
  emphasized: boolean;
};

const NODE_W = 120;
const NODE_H = 280;

function layoutWithDagre(
  nodes: Node<GraphKeyframeNodeData>[],
  edges: Edge<GraphTransitionEdgeData>[],
): Node<GraphKeyframeNodeData>[] {
  if (nodes.length === 0) return nodes;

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
    nodesep: 72,
    ranksep: 100,
    marginx: 32,
    marginy: 32,
  });
  for (const n of nodes) {
    g.setNode(n.id, { width: NODE_W, height: NODE_H });
  }
  for (const e of edges) {
    g.setEdge(e.source, e.target);
  }
  dagre.layout(g);

  return nodes.map((n) => {
    const pos = g.node(n.id);
    return {
      ...n,
      position: {
        x: (pos?.x ?? 0) - NODE_W / 2,
        y: (pos?.y ?? 0) - NODE_H / 2,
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

    const rawNodes: Node<GraphKeyframeNodeData>[] = source.keyframes.map(
      (kf) => {
        const roles: NodeRole[] = [];
        if (highlight.liveId === kf.keyframeId) roles.push('live');
        if (highlight.cursorId === kf.keyframeId) roles.push('cursor');
        if (highlight.selectedId === kf.keyframeId) roles.push('selected');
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
