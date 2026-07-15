import { ScrcpyVideoCodecId } from '@yume-chan/scrcpy';
import {
  BitmapVideoFrameRenderer,
  WebCodecsVideoDecoder,
  WebGLVideoFrameRenderer,
} from '@yume-chan/scrcpy-decoder-webcodecs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  SCRCPY_METADATA_TIMEOUT_MS,
  getDefaultScrcpyWaitingStatusText,
  getScrcpyDecoderStatusText,
  getScrcpyMetadataTimeoutMessage,
  getScrcpyPreviewStatusText,
  isScrcpyPreviewStatusEvent,
  type ScrcpyPreviewStatus,
} from './scrcpy-preview';
import { createScrcpyVideoStream } from './scrcpy-stream';

interface Props {
  serverUrl: string;
  deviceId?: string | null;
  metadataTimeoutMs?: number;
  reconnectInterval?: number;
}

interface VideoMetadata {
  codec?: string;
  width?: number;
  height?: number;
}

/**
 * Console 自研 scrcpy 预览（不依赖 @midscene/android-playground UI）。
 * 协议对齐 Midscene ScrcpyServer：socket.io + connect-device / video-metadata / video-data。
 */
export function ScrcpyPreview({
  serverUrl,
  deviceId,
  metadataTimeoutMs = SCRCPY_METADATA_TIMEOUT_MS,
  reconnectInterval = 3000,
}: Props) {
  const canvasStageRef = useRef<HTMLDivElement | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const decoderRef = useRef<WebCodecsVideoDecoder | null>(null);
  const metadataTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ignoreDisconnectRef = useRef(false);
  const [status, setStatus] = useState<ScrcpyPreviewStatus>('connecting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [waitingStatusMessage, setWaitingStatusMessage] = useState(
    getDefaultScrcpyWaitingStatusText,
  );
  const [webCodecsSupported, setWebCodecsSupported] = useState(true);
  const [retryNonce, setRetryNonce] = useState(0);

  const statusText = useMemo(
    () => getScrcpyPreviewStatusText(status, waitingStatusMessage),
    [status, waitingStatusMessage],
  );

  const requestRetry = useCallback(() => {
    setStatus('connecting');
    setErrorMessage(null);
    setWaitingStatusMessage(getDefaultScrcpyWaitingStatusText());
    setRetryNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!serverUrl) {
      setStatus('error');
      setErrorMessage('缺少 scrcpy serverUrl');
      return;
    }
    if (!WebCodecsVideoDecoder.isSupported) {
      setWebCodecsSupported(false);
      setStatus('error');
      setErrorMessage('当前浏览器不支持 WebCodecs，无法实时预览');
      return;
    }

    let disposed = false;
    let connectTimer: ReturnType<typeof setTimeout> | null = null;

    const clearCanvas = () => {
      canvasStageRef.current?.replaceChildren();
    };
    const disposeDecoder = () => {
      decoderRef.current?.dispose();
      decoderRef.current = null;
    };
    const clearMetadataTimeout = () => {
      if (metadataTimeoutRef.current) {
        clearTimeout(metadataTimeoutRef.current);
        metadataTimeoutRef.current = null;
      }
    };

    const cleanup = () => {
      if (connectTimer) clearTimeout(connectTimer);
      clearMetadataTimeout();
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      socketRef.current?.disconnect();
      socketRef.current = null;
      disposeDecoder();
      clearCanvas();
    };

    const scheduleReconnect = () => {
      if (disposed || reconnectTimerRef.current) return;
      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null;
        cleanup();
        connect();
      }, reconnectInterval);
    };

    const createDecoder = async (codecId: ScrcpyVideoCodecId) => {
      const renderer = WebGLVideoFrameRenderer.isSupported
        ? new WebGLVideoFrameRenderer()
        : new BitmapVideoFrameRenderer();
      const canvas = renderer.canvas as HTMLCanvasElement;
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.style.objectFit = 'contain';
      clearCanvas();
      canvasStageRef.current?.appendChild(canvas);
      return new WebCodecsVideoDecoder({ codec: codecId, renderer });
    };

    const connect = () => {
      if (disposed) return;
      ignoreDisconnectRef.current = false;
      setStatus('connecting');
      setErrorMessage(null);
      setWaitingStatusMessage(getDefaultScrcpyWaitingStatusText());

      const socket = io(serverUrl, {
        withCredentials: true,
        reconnection: false,
        timeout: 10000,
        transports: ['websocket'],
      });
      socketRef.current = socket;
      const videoStream = createScrcpyVideoStream(socket);

      socket.on('connect', () => {
        setStatus('waiting-for-stream');
        clearMetadataTimeout();
        metadataTimeoutRef.current = setTimeout(() => {
          if (disposed) return;
          ignoreDisconnectRef.current = true;
          setStatus('error');
          setErrorMessage(getScrcpyMetadataTimeoutMessage(metadataTimeoutMs));
          socket.disconnect();
          socketRef.current = null;
          scheduleReconnect();
        }, metadataTimeoutMs);

        socket.emit('connect-device', {
          ...(deviceId?.trim() ? { deviceId: deviceId.trim() } : {}),
          maxSize: 1024,
        });
      });

      socket.on('preview-status', (event: unknown) => {
        if (disposed || !isScrcpyPreviewStatusEvent(event)) return;
        setStatus('waiting-for-stream');
        setWaitingStatusMessage(event.message);
      });

      socket.on('video-metadata', async (metadata: VideoMetadata) => {
        try {
          clearMetadataTimeout();
          disposeDecoder();
          setWaitingStatusMessage(getScrcpyDecoderStatusText());
          const codecId = metadata.codec
            ? (metadata.codec as unknown as ScrcpyVideoCodecId)
            : ScrcpyVideoCodecId.H264;
          const decoder = await createDecoder(codecId);
          decoderRef.current = decoder;
          videoStream.pipeTo(decoder.writable).catch((error: Error) => {
            if (disposed) return;
            setStatus('error');
            setErrorMessage(error.message);
            scheduleReconnect();
          });
          setStatus('connected');
        } catch (error) {
          if (disposed) return;
          setStatus('error');
          setErrorMessage(
            error instanceof Error ? error.message : '解码器启动失败',
          );
          scheduleReconnect();
        }
      });

      socket.on('disconnect', () => {
        clearMetadataTimeout();
        if (disposed || ignoreDisconnectRef.current) {
          ignoreDisconnectRef.current = false;
          return;
        }
        setStatus('disconnected');
        scheduleReconnect();
      });

      const onFail = (error: Error) => {
        clearMetadataTimeout();
        if (disposed) return;
        setStatus('error');
        setErrorMessage(error.message);
        scheduleReconnect();
      };
      socket.on('connect_error', onFail);
      socket.on('error', onFail);
    };

    connectTimer = setTimeout(() => {
      connectTimer = null;
      connect();
    }, 0);

    return () => {
      disposed = true;
      cleanup();
    };
  }, [deviceId, metadataTimeoutMs, reconnectInterval, retryNonce, serverUrl]);

  return (
    <div className="omc-scrcpy-live">
      <div className="omc-scrcpy-toolbar">
        <span className="omc-muted">{statusText}</span>
        {(status === 'error' || status === 'disconnected') && (
          <button type="button" className="omc-btn" onClick={requestRetry}>
            重试
          </button>
        )}
      </div>
      {errorMessage && <div className="omc-error">{errorMessage}</div>}
      <div className="omc-scrcpy-stage">
        <div ref={canvasStageRef} className="omc-scrcpy-canvas" />
        {status !== 'connected' && (
          <div className="omc-scrcpy-overlay">
            <p>{statusText}</p>
            {!webCodecsSupported && (
              <p className="omc-muted">请使用 Chromium 内核浏览器</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
