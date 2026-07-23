import { useEffect, useMemo, useRef } from 'react';
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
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
  nodes: Node<GraphKeyframeNodeData>[];
  edges: Edge<GraphTransitionEdgeData>[];
  focusKeyframeId: string | null;
  focusGeneration: number;
  onNodeClick: (keyframeId: string) => void;
  onEdgeClick?: (payload: {
    transitionId: string;
    fromId: string;
    toId: string;
  }) => void;
  onPaneClick: () => void;
};

function GraphCanvas(props: Props) {
  const { setCenter, getNode } = useReactFlow();
  const lastFocus = useRef<string>('');

  useEffect(() => {
    if (!props.focusKeyframeId) return;
    const key = `${props.focusKeyframeId}:${props.focusGeneration}`;
    if (lastFocus.current === key) return;
    const node = getNode(props.focusKeyframeId);
    if (!node) return;
    lastFocus.current = key;
    const w = node.measured?.width ?? 128;
    const h = node.measured?.height ?? 260;
    void setCenter(node.position.x + w / 2, node.position.y + h / 2, {
      zoom: 1.05,
      duration: 380,
    });
  }, [
    props.focusKeyframeId,
    props.focusGeneration,
    getNode,
    setCenter,
    props.nodes,
  ]);

  return (
    <ReactFlow
      nodes={props.nodes}
      edges={props.edges}
      nodeTypes={nodeTypes}
      nodesDraggable
      nodesConnectable={false}
      elementsSelectable
      fitView
      fitViewOptions={{ padding: 0.2 }}
      minZoom={0.35}
      maxZoom={1.6}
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
          const roles = (n.data as GraphKeyframeNodeData | undefined)?.roles ?? [];
          if (roles.includes('live')) return '#2563eb';
          if (roles.includes('selected')) return '#0f766e';
          if (roles.includes('cursor')) return '#d97706';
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
      {empty ? (
        <div className="omc-gs-graph-empty">
          尚无关键帧。请先「截图并标记关键帧」，图将实时出现在此处。
        </div>
      ) : (
        <ReactFlowProvider>
          <GraphCanvas
            nodes={memoNodes}
            edges={memoEdges}
            focusKeyframeId={props.focusKeyframeId}
            focusGeneration={props.focusGeneration}
            onNodeClick={props.onNodeClick}
            onEdgeClick={props.onEdgeClick}
            onPaneClick={props.onPaneClick}
          />
        </ReactFlowProvider>
      )}
    </div>
  );
}
