import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useOrchestrator } from './hooks/useOrchestrator';
import { BrainControlPanel } from './panels/shell';
import { DevicePreviewPanel, PlaygroundChatPanel } from './panels/device';
import type { GuidedCaptureApi } from './panels/goal-space/useGuidedCapture';
import './console.css';

const DEVICE_MIN = 260;
const CHAT_MIN = 300;
const CONTROL_MIN = 280;
const PREVIEW_SHARE_MIN = 0.22;
const PREVIEW_SHARE_MAX = 0.55;

export function ConsoleApp() {
  const orchestrator = useOrchestrator();
  const [deviceWidth, setDeviceWidth] = useState(340);
  const [chatWidth, setChatWidth] = useState(420);
  /** 左列：真机预览高度占比（紧凑） */
  const [previewShare, setPreviewShare] = useState(0.34);
  const drag = useRef<'device' | 'chat' | 'previewStack' | null>(null);
  const startX = useRef(0);
  const startY = useRef(0);
  const startDevice = useRef(0);
  const startChat = useRef(0);
  const startPreviewShare = useRef(0);
  const deviceStackRef = useRef<HTMLDivElement>(null);
  const guidedApiRef = useRef<GuidedCaptureApi | null>(null);

  const onGuidedApiChange = useCallback((api: GuidedCaptureApi | null) => {
    guidedApiRef.current = api;
  }, []);

  const onMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!drag.current) return;
      if (drag.current === 'previewStack') {
        const el = deviceStackRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const dy = e.clientY - startY.current;
        const next = Math.min(
          PREVIEW_SHARE_MAX,
          Math.max(
            PREVIEW_SHARE_MIN,
            startPreviewShare.current + dy / Math.max(rect.height, 1),
          ),
        );
        setPreviewShare(next);
        return;
      }
      const dx = e.clientX - startX.current;
      const maxX = window.innerWidth;
      if (drag.current === 'device') {
        const next = Math.min(
          maxX - chatWidth - CONTROL_MIN - 16,
          Math.max(DEVICE_MIN, startDevice.current + dx),
        );
        setDeviceWidth(next);
      } else {
        const next = Math.min(
          maxX - deviceWidth - CONTROL_MIN - 16,
          Math.max(CHAT_MIN, startChat.current + dx),
        );
        setChatWidth(next);
      }
    },
    [chatWidth, deviceWidth],
  );

  const onMouseUp = useCallback(() => {
    drag.current = null;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, []);

  useEffect(() => {
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [onMouseMove, onMouseUp]);

  const beginColDrag =
    (target: 'device' | 'chat') => (e: ReactMouseEvent) => {
      e.preventDefault();
      drag.current = target;
      startX.current = e.clientX;
      startDevice.current = deviceWidth;
      startChat.current = chatWidth;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    };

  const beginStackDrag = (e: ReactMouseEvent) => {
    e.preventDefault();
    drag.current = 'previewStack';
    startY.current = e.clientY;
    startPreviewShare.current = previewShare;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
  };

  const playgroundShared = {
    playgroundUrl: orchestrator.playgroundUrl,
    playgroundOk: orchestrator.playgroundOk,
    session: orchestrator.session,
    steps: orchestrator.steps,
    orchestrateLoading: orchestrator.loading,
    onOrchestrateNext: orchestrator.runNextStepWithPrompt,
    agentChatMessages: orchestrator.agentChatMessages,
    agentLoading: orchestrator.agentLoading,
    agentSseOk: orchestrator.agentSseOk,
    onClearAgentChat: orchestrator.clearAgentChat,
  };

  return (
    <div className="omc-app omc-app-resizable">
      <div className="omc-col omc-col-device" style={{ width: deviceWidth }}>
        <div className="omc-device-stack" ref={deviceStackRef}>
          <div
            className="omc-device-preview-slot"
            style={{ flex: `${previewShare} 1 0` }}
          >
            <DevicePreviewPanel
              compact
              scrcpyOk={orchestrator.scrcpyOk}
              scrcpyUrl={orchestrator.scrcpyUrl}
              playgroundOk={orchestrator.playgroundOk}
              executorOk={orchestrator.executorOk}
              deviceId={orchestrator.deviceId}
              pausePolling={orchestrator.loading || orchestrator.agentLoading}
            />
          </div>

          <div
            className="omc-device-stack-resizer"
            role="separator"
            aria-orientation="horizontal"
            aria-label="调节真机预览与控机高度"
            onMouseDown={beginStackDrag}
          />

          <div
            className="omc-device-playground-slot"
            style={{ flex: `${1 - previewShare} 1 0` }}
          >
            <PlaygroundChatPanel
              {...playgroundShared}
              pane="playground"
              playgroundExternalRun={orchestrator.playgroundExternalRun}
              onPlaygroundExternalRunConsumed={
                orchestrator.clearPlaygroundExternalRun
              }
              onPlaygroundExternalRunResult={
                orchestrator.onPlaygroundExternalRunResult
              }
              guidedCaptureRef={guidedApiRef}
            />
          </div>
        </div>
      </div>

      <div
        className="omc-col-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="调节设备/控机列宽度"
        onMouseDown={beginColDrag('device')}
      />

      <div className="omc-col omc-col-chat" style={{ width: chatWidth }}>
        <PlaygroundChatPanel {...playgroundShared} pane="agent" />
      </div>

      <div
        className="omc-col-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="调节 Agent 面板宽度"
        onMouseDown={beginColDrag('chat')}
      />

      <main className="omc-main omc-col-control">
        <BrainControlPanel
          {...orchestrator}
          onGuidedApiChange={onGuidedApiChange}
        />
      </main>
    </div>
  );
}
