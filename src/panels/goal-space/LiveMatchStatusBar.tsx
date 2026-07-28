import type { LiveMatchPhase } from './useLiveKeyframeMatch';

const PHASE_LABEL: Record<LiveMatchPhase, string> = {
  off: '已关闭',
  arming: '启动中…',
  polling: '监控中',
  matching: '匹配中（dHash→模型）…',
  capture_error: '取帧失败',
  match_error: '匹配失败',
  pinned: '已图钉锚定',
};

type Props = {
  enabled: boolean;
  phase: LiveMatchPhase;
  liveKeyframeId: string | null;
  liveScreenName: string | null;
  score: number | null;
  rejectReason: string | null;
  pinned: boolean;
  pinnedScreenName: string | null;
  onToggle: (on: boolean) => void;
  onUnpin?: () => void;
};

export function LiveMatchStatusBar(props: Props) {
  return (
    <div className="omc-gs-live-bar">
      <label className="omc-gs-live-toggle">
        <input
          type="checkbox"
          checked={props.enabled}
          disabled={props.pinned}
          onChange={(e) => props.onToggle(e.target.checked)}
        />
        实时定屏（dHash 召回 + 模型确认）
      </label>
      <span className="omc-gs-live-phase" data-phase={props.phase}>
        {PHASE_LABEL[props.phase]}
      </span>
      {props.pinned ? (
        <span className="omc-gs-live-hit">
          图钉:{' '}
          <strong>{props.pinnedScreenName ?? '已锚定'}</strong>
          {props.onUnpin && (
            <button
              type="button"
              className="omc-btn link"
              onClick={() => props.onUnpin?.()}
            >
              取消
            </button>
          )}
        </span>
      ) : props.liveKeyframeId ? (
        <span className="omc-gs-live-hit">
          当前帧:{' '}
          <strong>{props.liveScreenName ?? props.liveKeyframeId.slice(0, 8)}</strong>
          {typeof props.score === 'number' && (
            <span className="omc-muted">
              {' '}
              ({(props.score * 100).toFixed(0)}%)
            </span>
          )}
        </span>
      ) : (
        props.enabled &&
        props.rejectReason && (
          <span className="omc-muted">未锁定（{props.rejectReason}）</span>
        )
      )}
    </div>
  );
}
