export const SCRCPY_METADATA_TIMEOUT_MS = 20_000;

export type ScrcpyPreviewStatus =
  | 'connecting'
  | 'waiting-for-stream'
  | 'connected'
  | 'disconnected'
  | 'error';

export interface ScrcpyPreviewStatusEvent {
  message: string;
  phase?: string;
}

export function isScrcpyPreviewStatusEvent(
  value: unknown,
): value is ScrcpyPreviewStatusEvent {
  return (
    typeof value === 'object' &&
    value !== null &&
    'message' in value &&
    typeof (value as { message?: unknown }).message === 'string'
  );
}

export function getDefaultScrcpyWaitingStatusText(): string {
  return '正在连接设备…';
}

export function getScrcpyDecoderStatusText(): string {
  return '正在启动视频解码…';
}

export function getScrcpyPreviewStatusText(
  status: ScrcpyPreviewStatus,
  waitingMessage: string = getDefaultScrcpyWaitingStatusText(),
): string {
  switch (status) {
    case 'connected':
      return '实时预览已连接';
    case 'waiting-for-stream':
      return waitingMessage;
    case 'error':
      return '实时预览启动失败';
    case 'disconnected':
      return '预览断开，正在重连…';
    default:
      return '正在连接 scrcpy…';
  }
}

export function getScrcpyMetadataTimeoutMessage(
  timeoutMs: number = SCRCPY_METADATA_TIMEOUT_MS,
): string {
  const seconds = Math.max(1, Math.round(timeoutMs / 1000));
  return `等待视频流超时（${seconds}s）`;
}
