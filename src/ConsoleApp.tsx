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

const PREVIEW_MIN = 200;
const CHAT_MIN = 280;
const CONTROL_MIN = 280;

export function ConsoleApp() {
  const orchestrator = useOrchestrator();
  const [previewWidth, setPreviewWidth] = useState(320);
  const [chatWidth, setChatWidth] = useState(440);
  const drag = useRef<'preview' | 'chat' | null>(null);
  const startX = useRef(0);
  const startPreview = useRef(0);
  const startChat = useRef(0);
  const guidedApiRef = useRef<GuidedCaptureApi | null>(null);

  const onGuidedApiChange = useCallback((api: GuidedCaptureApi | null) => {
    guidedApiRef.current = api;
  }, []);

  const onMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!drag.current) return;
      const dx = e.clientX - startX.current;
      const maxX = window.innerWidth;
      if (drag.current === 'preview') {
        const next = Math.min(
          maxX - chatWidth - CONTROL_MIN - 16,
          Math.max(PREVIEW_MIN, startPreview.current + dx),
        );
        setPreviewWidth(next);
      } else {
        const next = Math.min(
          maxX - previewWidth - CONTROL_MIN - 16,
          Math.max(CHAT_MIN, startChat.current + dx),
        );
        setChatWidth(next);
      }
    },
    [chatWidth, previewWidth],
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

  const beginDrag = (target: 'preview' | 'chat') => (e: ReactMouseEvent) => {
    e.preventDefault();
    drag.current = target;
    startX.current = e.clientX;
    startPreview.current = previewWidth;
    startChat.current = chatWidth;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  return (
    <div className="omc-app omc-app-resizable">
      <div className="omc-col omc-col-preview" style={{ width: previewWidth }}>
        <DevicePreviewPanel
          scrcpyOk={orchestrator.scrcpyOk}
          scrcpyUrl={orchestrator.scrcpyUrl}
          playgroundOk={orchestrator.playgroundOk}
          executorOk={orchestrator.executorOk}
          deviceId={orchestrator.deviceId}
          pausePolling={orchestrator.loading || orchestrator.agentLoading}
        />
      </div>

      <div
        className="omc-col-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="调节设备预览宽度"
        onMouseDown={beginDrag('preview')}
      />

      <div className="omc-col omc-col-chat" style={{ width: chatWidth }}>
        <PlaygroundChatPanel
          playgroundUrl={orchestrator.playgroundUrl}
          playgroundOk={orchestrator.playgroundOk}
          session={orchestrator.session}
          steps={orchestrator.steps}
          orchestrateLoading={orchestrator.loading}
          onOrchestrateNext={orchestrator.runNextStepWithPrompt}
          agentChatMessages={orchestrator.agentChatMessages}
          agentLoading={orchestrator.agentLoading}
          agentSseOk={orchestrator.agentSseOk}
          onClearAgentChat={orchestrator.clearAgentChat}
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

      <div
        className="omc-col-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="调节对话面板宽度"
        onMouseDown={beginDrag('chat')}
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
