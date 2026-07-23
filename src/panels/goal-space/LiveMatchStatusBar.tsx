import type { LiveMatchPhase } from './useLiveKeyframeMatch';

const PHASE_LABEL: Record<LiveMatchPhase, string> = {
  off: '已关闭',
  arming: '启动中…',
  polling: '监控中',
  matching: '匹配中…',
  capture_error: '取帧失败',
  match_error: '匹配失败',
};

type Props = {
  enabled: boolean;
  phase: LiveMatchPhase;
  liveKeyframeId: string | null;
  liveScreenName: string | null;
  score: number | null;
  rejectReason: string | null;
  onToggle: (on: boolean) => void;
};

export function LiveMatchStatusBar(props: Props) {
  return (
    <div className="omc-gs-live-bar">
      <label className="omc-gs-live-toggle">
        <input
          type="checkbox"
          checked={props.enabled}
          onChange={(e) => props.onToggle(e.target.checked)}
        />
        实时定屏（设备帧 ↔ 图）
      </label>
      <span className="omc-gs-live-phase" data-phase={props.phase}>
        {PHASE_LABEL[props.phase]}
      </span>
      {props.liveKeyframeId ? (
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
