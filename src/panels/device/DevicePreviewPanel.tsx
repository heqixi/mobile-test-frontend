import { useCallback, useEffect, useRef, useState } from 'react';
import { executorClient } from '../../api/executor/client';
import { ScrcpyPreview } from '../../scrcpy/ScrcpyPreview';

interface Props {
  scrcpyOk: boolean | null;
  scrcpyUrl: string;
  playgroundOk: boolean | null;
  executorOk: boolean | null;
  deviceId?: string | null;
  pausePolling?: boolean;
  /** 左列上半：紧凑预览（压缩标题/状态行） */
  compact?: boolean;
}

/**
 * 设备预览：Scrcpy / ADB 截图。
 */
export function DevicePreviewPanel({
  scrcpyOk,
  scrcpyUrl,
  playgroundOk,
  executorOk,
  deviceId,
  pausePolling = false,
  compact = false,
}: Props) {
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
  const [screenshotError, setScreenshotError] = useState<string | null>(null);
  const [capturedAt, setCapturedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const failCount = useRef(0);

  const useLiveScrcpy = scrcpyOk === true && Boolean(scrcpyUrl);
  const useAdbFallback = !useLiveScrcpy && executorOk === true;

  const refreshScreenshot = useCallback(async () => {
    if (!useAdbFallback || pausePolling) return;
    setRefreshing(true);
    try {
      const shot = await executorClient.getDeviceScreenshot();
      if (shot.ok && shot.dataUrl) {
        setScreenshotUrl(shot.dataUrl);
        setCapturedAt(shot.capturedAt ?? new Date().toISOString());
        setScreenshotError(null);
        failCount.current = 0;
      } else {
        failCount.current += 1;
        setScreenshotError(shot.error ?? '截图失败');
      }
    } catch (error) {
      failCount.current += 1;
      setScreenshotError(error instanceof Error ? error.message : String(error));
    } finally {
      setRefreshing(false);
    }
  }, [useAdbFallback, pausePolling]);

  useEffect(() => {
    if (!useAdbFallback || pausePolling) return;
    void refreshScreenshot();
    const intervalMs = failCount.current >= 3 ? 10000 : 5000;
    const timer = setInterval(() => void refreshScreenshot(), intervalMs);
    return () => clearInterval(timer);
  }, [useAdbFallback, pausePolling, refreshScreenshot]);

  return (
    <aside className={`omc-preview${compact ? ' omc-preview-compact' : ''}`}>
      <h2>{compact ? '真机' : '设备预览'}</h2>
      <div className="omc-preview-status">
        <span className="omc-playground-status" data-ok={scrcpyOk === true}>
          Scrcpy: {scrcpyOk === null ? '…' : scrcpyOk ? '实时流' : '未连接'}
        </span>
        {!compact ? (
          <span
            className="omc-playground-status"
            data-ok={playgroundOk === true}
          >
            Playground:{' '}
            {playgroundOk === null ? '…' : playgroundOk ? '对话就绪' : '未连接'}
          </span>
        ) : null}
        <span className="omc-executor-status" data-ok={executorOk}>
          Executor:{' '}
          {executorOk === null ? '…' : executorOk ? '已连接' : '未连接'}
        </span>
        {deviceId && <span className="omc-device-id">设备: {deviceId}</span>}
      </div>

      <div className="omc-preview-body omc-preview-body-solo">
        {useLiveScrcpy && (
          <div className="omc-preview-screen omc-preview-screen-fill">
            <ScrcpyPreview serverUrl={scrcpyUrl} deviceId={deviceId} />
          </div>
        )}

        {useAdbFallback && (
          <div className="omc-screenshot-panel">
            <div className="omc-screenshot-toolbar">
              <button
                type="button"
                className="omc-btn"
                disabled={refreshing || pausePolling}
                onClick={() => refreshScreenshot()}
              >
                {refreshing ? '刷新中…' : '刷新截图'}
              </button>
              {capturedAt && (
                <span className="omc-muted">
                  更新于 {capturedAt.slice(11, 19)}
                </span>
              )}
            </div>
            {screenshotError && <div className="omc-error">{screenshotError}</div>}
            {screenshotUrl ? (
              <img
                className="omc-screenshot"
                src={screenshotUrl}
                alt="设备屏幕"
              />
            ) : (
              !screenshotError && (
                <p className="omc-muted">正在获取设备截图…</p>
              )
            )}
          </div>
        )}

        {!useLiveScrcpy && !useAdbFallback && (
          <div className="omc-preview-fallback">
            <p>
              启动 <code>mobile-test-backend</code> 的{' '}
              <code>npm run executor:serve</code> 后显示实时预览。
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
