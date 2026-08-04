import { memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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

/**
 * 经 fetch→blob 展示截图，避免跨端口 <img> 直链偶发裂图（:4101 UI → :4104 API）。
 */
function useScreenshotDisplaySrc(url: string | null | undefined): {
  src: string | null;
  failed: boolean;
} {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const target = url?.trim() || '';
    if (!target) {
      setSrc(null);
      setFailed(false);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    setFailed(false);
    setSrc(null);

    void (async () => {
      try {
        const res = await fetch(target, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (!blob.type.startsWith('image/') && blob.size < 32) {
          throw new Error('not an image');
        }
        objectUrl = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setSrc(objectUrl);
      } catch {
        if (!cancelled) {
          // 回退直链；仍失败则 onError 标记
          setSrc(target);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  return { src, failed };
}

function KeyframeNodeInner(props: NodeProps) {
  const data = props.data as GraphKeyframeNodeData;
  const role = roleClass(data.roles);
  /** 截图宽高比；加载后贴合真实比例，避免 contain 黑边 */
  const [shotAspect, setShotAspect] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pinned = Boolean(data.pinned);
  const canEdit = Boolean(data.onCaptureKeyframe || data.onUploadKeyframe);
  const stateKey = data.stateId ?? data.keyframeId;
  const { src: displaySrc, failed: shotFailed } = useScreenshotDisplaySrc(
    data.screenshotUrl,
  );
  const [imgBroken, setImgBroken] = useState(false);
  const showShot = Boolean(displaySrc) && !shotFailed && !imgBroken;

  useEffect(() => {
    setImgBroken(false);
    setShotAspect(null);
  }, [displaySrc]);

  const runBusy = async (fn: () => void | Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch {
      /* 错误由上层 attachStateKeyframe / setStatus 展示 */
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="omc-gs-node"
      data-role={role}
      data-pinned={pinned || undefined}
      data-logic={data.logicOnly || undefined}
    >
      <Handle type="target" position={Position.Left} className="omc-gs-handle" />
      {data.onTogglePin && (
        <button
          type="button"
          className="omc-gs-node-pin nodrag nopan"
          data-active={pinned || undefined}
          title={
            pinned
              ? '取消图钉锚定（恢复自动定屏）'
              : '图钉锚定：固定 cursor，停止自动识别'
          }
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            data.onTogglePin?.(data.keyframeId);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          📌
        </button>
      )}
      <div
        className="omc-gs-node-shot"
        style={
          shotAspect != null && showShot
            ? { aspectRatio: String(shotAspect) }
            : undefined
        }
      >
        {showShot ? (
          <>
            {/* 单击截图选中节点 → 侧栏编辑标签；放大走角标，勿 stopPropagation */}
            <img
              className="omc-gs-node-shot-img"
              src={displaySrc!}
              alt={data.screenName}
              draggable={false}
              title="单击选中并编辑标签"
              onLoad={(e) => {
                const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                if (w > 0 && h > 0) setShotAspect(w / h);
              }}
              onError={() => setImgBroken(true)}
            />
            <button
              type="button"
              className="omc-gs-node-shot-zoom nodrag nopan"
              title="放大预览"
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                setLightbox(true);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden>
                <path
                  fill="currentColor"
                  d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"
                />
              </svg>
            </button>
          </>
        ) : (
          <div className="omc-gs-node-empty" aria-hidden>
            <svg
              className="omc-gs-node-empty-icon"
              viewBox="0 0 48 64"
              width="28"
              height="36"
            >
              <rect
                x="6"
                y="2"
                width="36"
                height="60"
                rx="6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              />
              <rect
                x="12"
                y="10"
                width="24"
                height="36"
                rx="2"
                fill="currentColor"
                opacity="0.2"
              />
              <circle cx="24" cy="54" r="2.5" fill="currentColor" opacity="0.45" />
            </svg>
            <span>
              {data.screenshotUrl
                ? '截图加载失败'
                : data.logicOnly
                  ? '暂无 Keyframe'
                  : '无截图'}
            </span>
          </div>
        )}
        {canEdit && (
          <div className="omc-gs-node-shot-actions nodrag nopan">
            <button
              type="button"
              className="omc-gs-node-shot-btn nodrag nopan"
              title="实时截屏并设为 Keyframe"
              disabled={busy || !data.onCaptureKeyframe}
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                void runBusy(async () => {
                  await data.onCaptureKeyframe?.(stateKey);
                });
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden>
                <path
                  fill="currentColor"
                  d="M9 3L7.17 5H4a2 2 0 00-2 2v12a2 2 0 002 2h16a2 2 0 002-2V7a2 2 0 00-2-2h-3.17L15 3H9zm3 15a5 5 0 110-10 5 5 0 010 10zm0-2.2a2.8 2.8 0 100-5.6 2.8 2.8 0 000 5.6z"
                />
              </svg>
            </button>
            <button
              type="button"
              className="omc-gs-node-shot-btn nodrag nopan"
              title="上传图片作为 Keyframe"
              disabled={busy || !data.onUploadKeyframe}
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                fileRef.current?.click();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden>
                <path
                  fill="currentColor"
                  d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6zm-1 1.5L18.5 9H13V3.5zM8 13l2.5 3.01L13 13l4 5H7l1-5zm1-4a1.5 1.5 0 110 3 1.5 1.5 0 010-3z"
                />
              </svg>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="omc-gs-node-file nodrag nopan"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file || !data.onUploadKeyframe) return;
                void runBusy(async () => {
                  await data.onUploadKeyframe?.(stateKey, file);
                });
              }}
            />
          </div>
        )}
        {busy && <div className="omc-gs-node-shot-busy">…</div>}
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
      {lightbox &&
        showShot &&
        displaySrc &&
        createPortal(
          <div
            className="omc-gs-lightbox"
            role="dialog"
            aria-modal="true"
            onClick={() => setLightbox(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setLightbox(false);
            }}
          >
            <img
              src={displaySrc}
              alt={data.screenName}
              onClick={(e) => e.stopPropagation()}
            />
          </div>,
          document.body,
        )}
    </div>
  );
}

export const KeyframeNode = memo(KeyframeNodeInner);
