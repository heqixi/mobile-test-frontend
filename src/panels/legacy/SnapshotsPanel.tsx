import type { CaseStaticContext } from '../../types/console';

interface Props {
  context: CaseStaticContext | null;
  artifactFiles: string[];
}

export function SnapshotsPanel({ context, artifactFiles }: Props) {
  const steps = context?.steps ?? {};

  return (
    <section className="omc-section">
      <h3>上下文 Snapshots</h3>
      {Object.keys(steps).length === 0 && artifactFiles.length === 0 && (
        <p className="omc-muted">暂无快照，执行步骤或点击「截图采样」</p>
      )}

      {Object.entries(steps).map(([stepId, entry]) => {
        const snapshots = entry.snapshots ?? {};
        if (Object.keys(snapshots).length === 0 && !entry.artifacts) return null;
        return (
          <div key={stepId} className="omc-snapshot-step">
            <h4>{stepId}</h4>
            {entry.verdict && (
              <span className={`omc-verdict verdict-${entry.verdict}`}>{entry.verdict}</span>
            )}
            <ul className="omc-snapshot-list">
              {Object.entries(snapshots).map(([phase, snap]) => (
                <li key={phase}>
                  <strong>{phase}</strong>
                  {snap.matchedStateId && (
                    <span className="omc-state">{snap.matchedStateId}</span>
                  )}
                  {snap.keyElements && (
                    <span className="omc-muted"> {snap.keyElements.length} elements</span>
                  )}
                </li>
              ))}
              {Object.entries(entry.artifacts ?? {}).map(([phase, path]) => (
                <li key={`art-${phase}`}>
                  <strong>{phase}</strong> <code>{path}</code>
                </li>
              ))}
            </ul>
          </div>
        );
      })}

      {artifactFiles.length > 0 && (
        <div className="omc-artifact-files">
          <h4>Artifacts 文件</h4>
          <ul>
            {artifactFiles.map((f) => (
              <li key={f}>
                <code>{f}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
