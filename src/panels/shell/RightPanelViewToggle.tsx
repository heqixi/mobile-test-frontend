export type RightPanelView = 'case' | 'goal';

interface Props {
  view: RightPanelView;
  onChange: (view: RightPanelView) => void;
}

export function RightPanelViewToggle({ view, onChange }: Props) {
  return (
    <div className="omc-view-toggle" role="tablist" aria-label="右侧面板视图">
      <button
        type="button"
        role="tab"
        aria-selected={view === 'case'}
        className="omc-view-toggle-btn"
        data-active={view === 'case'}
        onClick={() => onChange('case')}
      >
        用例面板
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={view === 'goal'}
        className="omc-view-toggle-btn"
        data-active={view === 'goal'}
        onClick={() => onChange('goal')}
      >
        采样
      </button>
    </div>
  );
}
