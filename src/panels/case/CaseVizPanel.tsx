import type { useOrchestrator } from '../../hooks/useOrchestrator';
import { CaseLibraryPanel } from './CaseLibraryPanel';

type Orchestrator = ReturnType<typeof useOrchestrator>;

/**
 * Case 域可视化：业务用例库（连接 / 列表 / 编译 Instruction）。
 */
export function CaseVizPanel(props: Orchestrator) {
  const {
    loading,
    error,
    caseOk,
    libraryStatus,
    libraryUrl,
    setLibraryUrl,
    libraryList,
    librarySelectedId,
    libraryOutline,
    libraryDetail,
    libraryInstructions,
    connectCaseLibrary,
    disconnectCaseLibrary,
    refreshLibraryList,
    selectLibraryCase,
    compileLibraryCase,
  } = props;

  return (
    <div className="omc-viz-body">
      <CaseLibraryPanel
        variant="case"
        libraryUrl={libraryUrl}
        onLibraryUrlChange={setLibraryUrl}
        status={libraryStatus}
        list={libraryList}
        selectedId={librarySelectedId}
        outline={libraryOutline}
        detail={libraryDetail}
        instructions={libraryInstructions}
        loading={loading}
        onConnect={connectCaseLibrary}
        onDisconnect={disconnectCaseLibrary}
        onRefresh={refreshLibraryList}
        onSelect={selectLibraryCase}
        onCompileCase={compileLibraryCase}
      />

      {error && <div className="omc-error">{error}</div>}
      {caseOk === false && (
        <div className="omc-error">
          Case 服务未连接。请运行 <code>npm run case:serve</code>（:4102）
        </div>
      )}
    </div>
  );
}
