import { useEffect, useMemo, useRef } from 'react';
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { KeyframeNode } from './KeyframeNode';
import type {
  GraphKeyframeNodeData,
  GraphTransitionEdgeData,
} from './useGraphProjection';

const nodeTypes: NodeTypes = {
  keyframe: KeyframeNode,
};

type Props = {
  nodes: Node[];
  edges: Edge<GraphTransitionEdgeData>[];
  focusKeyframeId: string | null;
  focusGeneration: number;
  /**
   * Space Builder 逻辑图：fit 全图。
   * 关键帧采样：center 跟随选中/live。
   */
  focusMode?: 'center' | 'fit';
  /** 生长逻辑图时可连线 */
  nodesConnectable?: boolean;
  onConnect?: (connection: Connection) => void;
  onNodeClick: (keyframeId: string) => void;
  onEdgeClick?: (payload: {
    transitionId: string;
    fromId: string;
    toId: string;
  }) => void;
  onPaneClick: () => void;
};

function nodeSignature(nodes: Node[]): string {
  return nodes
    .map((n) => n.id)
    .sort()
    .join('|');
}

function GraphCanvas(props: Props) {
  const { setCenter, getNode, fitView } = useReactFlow();
  const lastCenterKey = useRef<string>('');
  const lastFitSig = useRef<string>('');
  const focusMode = props.focusMode ?? 'center';
  const sig = nodeSignature(props.nodes);

  // Builder：节点集变化或 generation 变化时 fit 全图（rAF 重试，避免 store 未就绪空跑）
  useEffect(() => {
    if (focusMode !== 'fit') return;
    if (props.nodes.length === 0) return;
    const fitKey = `${sig}:${props.focusGeneration}`;
    if (lastFitSig.current === fitKey) return;

    let cancelled = false;
    let attempts = 0;
    const run = () => {
      if (cancelled) return;
      attempts += 1;
      const nodesNow = props.nodes.map((n) => ({
        id: n.id,
        x: Math.round(n.position.x),
        y: Math.round(n.position.y),
      }));
      console.log('[SB:graph] fitView', {
        attempt: attempts,
        fitKey,
        nodeCount: props.nodes.length,
        edgeCount: props.edges.length,
        nodes: nodesNow,
        focusGeneration: props.focusGeneration,
      });
      void fitView({ padding: 0.25, duration: attempts === 1 ? 0 : 200 }).then(
        () => {
          if (cancelled) return;
          console.log('[SB:graph] fitView-done', {
            attempt: attempts,
            fitKey,
            nodeCount: props.nodes.length,
          });
        },
      );
      // 首帧常在 measure 前，再补两次
      if (attempts < 3) {
        requestAnimationFrame(run);
      } else {
        lastFitSig.current = fitKey;
      }
    };
    const t = requestAnimationFrame(run);
    return () => {
      cancelled = true;
      cancelAnimationFrame(t);
    };
  }, [
    focusMode,
    sig,
    props.focusGeneration,
    props.nodes,
    props.edges.length,
    fitView,
  ]);

  // 关键帧采样：单点居中
  useEffect(() => {
    if (focusMode !== 'center') return;
    if (!props.focusKeyframeId) return;
    const key = `${props.focusKeyframeId}:${props.focusGeneration}`;
    if (lastCenterKey.current === key) return;
    const node = getNode(props.focusKeyframeId);
    if (!node) {
      console.log('[SB:graph] center-miss', {
        focusKeyframeId: props.focusKeyframeId,
        focusGeneration: props.focusGeneration,
        storeNodeCount: 'unknown',
        propNodeIds: props.nodes.map((n) => n.id),
      });
      return;
    }
    lastCenterKey.current = key;
    console.log('[SB:graph] center', {
      focusKeyframeId: props.focusKeyframeId,
      x: Math.round(node.position.x),
      y: Math.round(node.position.y),
      zoom: 1.05,
    });
    const w = node.measured?.width ?? 128;
    const h = node.measured?.height ?? 260;
    void setCenter(node.position.x + w / 2, node.position.y + h / 2, {
      zoom: 1.05,
      duration: 380,
    });
  }, [
    focusMode,
    props.focusKeyframeId,
    props.focusGeneration,
    props.nodes,
    getNode,
    setCenter,
  ]);

  return (
    <ReactFlow
      nodes={props.nodes}
      edges={props.edges}
      nodeTypes={nodeTypes}
      nodesDraggable
      nodesConnectable={Boolean(props.nodesConnectable)}
      elementsSelectable
      fitView={focusMode === 'fit'}
      fitViewOptions={{ padding: 0.25 }}
      minZoom={0.2}
      maxZoom={1.6}
      onInit={(instance) => {
        if (focusMode === 'fit' && props.nodes.length > 0) {
          void instance.fitView({ padding: 0.25 });
        }
      }}
      onConnect={(c) => props.onConnect?.(c)}
      onNodeClick={(_e, node) => props.onNodeClick(node.id)}
      onEdgeClick={(_e, edge) => {
        const data = edge.data as GraphTransitionEdgeData | undefined;
        props.onEdgeClick?.({
          transitionId: data?.transitionId ?? edge.id,
          fromId: edge.source,
          toId: edge.target,
        });
      }}
      onPaneClick={() => props.onPaneClick()}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={18} size={1} color="#e2e8f0" />
      <Controls showInteractive={false} />
      <MiniMap
        pannable
        zoomable
        nodeColor={(n) => {
          const roles =
            (n.data as GraphKeyframeNodeData | undefined)?.roles ?? [];
          if (roles.includes('live')) return '#2563eb';
          if (roles.includes('selected')) return '#0f766e';
          if (roles.includes('cursor')) return '#d97706';
          if (roles.includes('pending')) return '#b45309';
          return '#94a3b8';
        }}
      />
    </ReactFlow>
  );
}

export function KeyframeGraphView(props: Props) {
  const empty = props.nodes.length === 0;
  const memoNodes = useMemo(() => props.nodes, [props.nodes]);
  const memoEdges = useMemo(() => props.edges, [props.edges]);

  return (
    <div className="omc-gs-graph">
      {/* Provider 常挂，避免 empty↔有节点 时整树卸载导致 fitView 失效 */}
      <ReactFlowProvider>
        {empty ? (
          <div className="omc-gs-graph-empty">
            尚无关键帧。请先「截图并标记关键帧」，图将实时出现在此处。
          </div>
        ) : (
          <GraphCanvas
            nodes={memoNodes}
            edges={memoEdges}
            focusKeyframeId={props.focusKeyframeId}
            focusGeneration={props.focusGeneration}
            focusMode={props.focusMode}
            nodesConnectable={props.nodesConnectable}
            onConnect={props.onConnect}
            onNodeClick={props.onNodeClick}
            onEdgeClick={props.onEdgeClick}
            onPaneClick={props.onPaneClick}
          />
        )}
      </ReactFlowProvider>
    </div>
  );
}
