import { memo, useState } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { GraphKeyframeNodeData } from './useGraphProjection';

function roleClass(roles: GraphKeyframeNodeData['roles']): string {
  if (roles.includes('live')) return 'live';
  if (roles.includes('selected')) return 'selected';
  if (roles.includes('cursor')) return 'cursor';
  if (roles.includes('neighbor')) return 'neighbor';
  return 'default';
}

function KeyframeNodeInner(props: NodeProps) {
  const data = props.data as GraphKeyframeNodeData;
  const role = roleClass(data.roles);
  /** 截图宽高比；加载后贴合真实比例，避免 contain 黑边 */
  const [shotAspect, setShotAspect] = useState<number | null>(null);

  return (
    <div className="omc-gs-node" data-role={role}>
      <Handle type="target" position={Position.Left} className="omc-gs-handle" />
      <div
        className="omc-gs-node-shot"
        style={shotAspect != null ? { aspectRatio: String(shotAspect) } : undefined}
      >
        {data.screenshotUrl ? (
          <img
            src={data.screenshotUrl}
            alt={data.screenName}
            draggable={false}
            onLoad={(e) => {
              const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
              if (w > 0 && h > 0) setShotAspect(w / h);
            }}
          />
        ) : (
          <div className="omc-gs-node-empty">无截图</div>
        )}
      </div>
      <div className="omc-gs-node-meta">
        <div className="omc-gs-node-title" title={data.screenName}>
          {data.screenName || '未命名'}
        </div>
        {data.roles.includes('live') && (
          <span className="omc-gs-node-badge">LIVE</span>
        )}
        {data.roles.includes('cursor') && !data.roles.includes('live') && (
          <span className="omc-gs-node-badge cursor">游标</span>
        )}
        {typeof data.matchScore === 'number' && (
          <span className="omc-gs-node-score">
            {(data.matchScore * 100).toFixed(0)}%
          </span>
        )}
      </div>
      <Handle type="source" position={Position.Right} className="omc-gs-handle" />
    </div>
  );
}

export const KeyframeNode = memo(KeyframeNodeInner);
