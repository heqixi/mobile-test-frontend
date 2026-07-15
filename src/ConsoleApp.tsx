import { useOrchestrator } from './hooks/useOrchestrator';
import { BrainControlPanel } from './panels/shell';
import { DevicePreviewPanel } from './panels/device';
import './console.css';

export function ConsoleApp() {
  const orchestrator = useOrchestrator();

  return (
    <div className="omc-app">
      <DevicePreviewPanel
        scrcpyOk={orchestrator.scrcpyOk}
        scrcpyUrl={orchestrator.scrcpyUrl}
        playgroundOk={orchestrator.playgroundOk}
        playgroundUrl={orchestrator.playgroundUrl}
        executorOk={orchestrator.executorOk}
        deviceId={orchestrator.deviceId}
        pausePolling={orchestrator.loading}
        session={orchestrator.session}
        steps={orchestrator.steps}
        orchestrateLoading={orchestrator.loading}
        onOrchestrateNext={orchestrator.runNextStepWithPrompt}
      />
      <main className="omc-main">
        <BrainControlPanel {...orchestrator} />
      </main>
    </div>
  );
}
