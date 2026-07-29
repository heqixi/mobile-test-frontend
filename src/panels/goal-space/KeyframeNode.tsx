import { memo, useState } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { GraphKeyframeNodeData } from './useGraphProjection';

function roleClass(roles: GraphKeyframeNodeData['roles']): string {
  if (roles.includes('live')) return 'live';
  if (roles.includes('selected')) return 'selected';
  if (roles.includes('pending')) return 'pending';
  if (roles.includes('verify')) return 'verify';
  if (roles.includes('cursor')) return 'cursor';
  if (roles.includes('neighbor')) return 'neighbor';
  return 'default';
}

function KeyframeNodeInner(props: NodeProps) {
  const data = props.data as GraphKeyframeNodeData;
  const role = roleClass(data.roles);
  /** 截图宽高比；加载后贴合真实比例，避免 contain 黑边 */
  const [shotAspect, setShotAspect] = useState<number | null>(null);
  const pinned = Boolean(data.pinned);

  return (
    <div className="omc-gs-node" data-role={role} data-pinned={pinned || undefined}>
      <Handle type="target" position={Position.Left} className="omc-gs-handle" />
      {data.onTogglePin && (
        <button
          type="button"
          className="omc-gs-node-pin"
          data-active={pinned || undefined}
          title={pinned ? '取消图钉锚定（恢复自动定屏）' : '图钉锚定：固定 cursor，停止自动识别'}
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            data.onTogglePin?.(data.keyframeId);
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          📌
        </button>
      )}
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
          <div className="omc-gs-node-empty">
            {data.logicOnly ? 'State' : '无截图'}
          </div>
        )}
      </div>
      <div className="omc-gs-node-meta">
        <div className="omc-gs-node-title" title={data.screenName}>
          {data.screenName || '未命名'}
        </div>
        {data.roles.includes('pending') && (
          <span className="omc-gs-node-badge pending">待验证</span>
        )}
        {pinned && <span className="omc-gs-node-badge pin">图钉</span>}
        {data.roles.includes('live') && !pinned && (
          <span className="omc-gs-node-badge">LIVE</span>
        )}
        {data.roles.includes('cursor') &&
          !data.roles.includes('live') &&
          !pinned && (
            <span className="omc-gs-node-badge cursor">游标</span>
          )}
        {typeof data.matchScore === 'number' && (
          <span className="omc-gs-node-score">
            {(data.matchScore * 100).toFixed(0)}%
          </span>
        )}
        {data.logicOnly && data.caption ? (
          <div className="omc-gs-node-caption" title={data.caption}>
            {data.caption}
          </div>
        ) : null}
      </div>
      <Handle type="source" position={Position.Right} className="omc-gs-handle" />
    </div>
  );
}

export const KeyframeNode = memo(KeyframeNodeInner);
