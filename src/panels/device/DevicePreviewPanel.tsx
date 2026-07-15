import { useCallback, useEffect, useRef, useState } from 'react';
import { executorClient } from '../../api/executor/client';
import type { StepResult } from '../../api/types';
import { ScrcpyPreview } from '../../scrcpy/ScrcpyPreview';
import type { OrchestratorSession } from '../../types/console';
import { PlaygroundChatPanel } from './PlaygroundChatPanel';

interface Props {
  scrcpyOk: boolean | null;
  scrcpyUrl: string;
  playgroundOk: boolean | null;
  playgroundUrl: string;
  executorOk: boolean | null;
  deviceId?: string | null;
  pausePolling?: boolean;
  session: OrchestratorSession | null;
  steps: Array<{ order: number; content: string }>;
  orchestrateLoading: boolean;
  onOrchestrateNext: (prompt?: string) => Promise<StepResult>;
}

/**
 * 左侧：Scrcpy 实时预览 | Playground（直接控机 / 编排下一步）。
 */
export function DevicePreviewPanel({
  scrcpyOk,
  scrcpyUrl,
  playgroundOk,
  playgroundUrl,
  executorOk,
  deviceId,
  pausePolling = false,
  session,
  steps,
  orchestrateLoading,
  onOrchestrateNext,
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
    <aside className="omc-preview">
      <h2>设备预览</h2>
      <div className="omc-preview-status">
        <span className="omc-playground-status" data-ok={scrcpyOk === true}>
          Scrcpy: {scrcpyOk === null ? '…' : scrcpyOk ? '实时流' : '未连接'}
        </span>
        <span className="omc-playground-status" data-ok={playgroundOk === true}>
          Playground:{' '}
          {playgroundOk === null ? '…' : playgroundOk ? '对话就绪' : '未连接'}
        </span>
        <span className="omc-executor-status" data-ok={executorOk}>
          Executor:{' '}
          {executorOk === null ? '…' : executorOk ? '已连接' : '未连接'}
        </span>
        {deviceId && <span className="omc-device-id">设备: {deviceId}</span>}
      </div>

      <div className="omc-preview-body">
        {useLiveScrcpy && (
          <div className="omc-preview-screen">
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
              <code>npm run executor:serve</code> 后显示实时预览，并启用右侧
              Playground 对话。
            </p>
          </div>
        )}

        <PlaygroundChatPanel
          playgroundUrl={playgroundUrl}
          playgroundOk={playgroundOk}
          session={session}
          steps={steps}
          orchestrateLoading={orchestrateLoading}
          onOrchestrateNext={onOrchestrateNext}
        />
      </div>
    </aside>
  );
}
