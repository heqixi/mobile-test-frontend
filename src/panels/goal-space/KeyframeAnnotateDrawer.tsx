import type { KeyframeNoteDto } from '../../api/goal-space/client';

type Inbound = {
  transitionId: string;
  fromId: string;
  action: string;
  fromName: string;
};

type Outbound = {
  transitionId: string;
  toId: string;
  action: string;
  toName: string;
};

export type KeyframeAnnotateDrawerProps = {
  open: boolean;
  keyframe: {
    keyframeId: string;
    screenName: string;
    tags: string[];
    notes: KeyframeNoteDto[];
    screenshotUrl: string | null;
  } | null;
  inbound: Inbound[];
  outbound: Outbound[];
  saving: boolean;
  saveHint?: string | null;
  error: string | null;
  labeling?: boolean;
  /** 历史版本预览：只读 */
  readOnly?: boolean;
  onClose: () => void;
  onChangeScreenName: (screenName: string) => void;
  onChangeTags: (tags: string[]) => void;
  onAddNote: () => void;
  onChangeNote: (
    noteId: string,
    patch: { kind?: string; body?: string; title?: string },
  ) => void;
  onRemoveNote: (noteId: string) => void;
  onRelabel?: () => void;
  onChangeTransitionAction: (transitionId: string, action: string) => void;
  onDelete?: () => void;
  deleting?: boolean;
  onJumpTo: (keyframeId: string) => void;
  onSetAsFrom?: (keyframeId: string) => void;
};

const NOTE_KINDS = ['caption', 'hint', 'risk', 'alias', 'other'] as const;

export function KeyframeAnnotateDrawer(props: KeyframeAnnotateDrawerProps) {
  if (!props.open || !props.keyframe) return null;
  const kf = props.keyframe;
  const tagsText = kf.tags.join(', ');
  const readOnly = Boolean(props.readOnly);

  return (
    <aside className="omc-gs-drawer" aria-label="关键帧备注">
      <header className="omc-gs-drawer-head">
        <h4>{readOnly ? '关键帧详情（只读）' : '关键帧备注'}</h4>
        <button type="button" className="omc-btn link" onClick={props.onClose}>
          关闭
        </button>
      </header>

      {kf.screenshotUrl && (
        <div className="omc-gs-drawer-shot">
          <img src={kf.screenshotUrl} alt={kf.screenName} />
        </div>
      )}

      <label className="omc-gs-field">
        屏名
        <div className="omc-gs-screenname-row">
          <input
            value={kf.screenName}
            disabled={readOnly}
            onChange={(e) => props.onChangeScreenName(e.target.value)}
          />
          {!readOnly && props.onRelabel && (
            <button
              type="button"
              className="omc-btn"
              disabled={props.labeling || props.saving}
              title="LLM/启发式重新生成屏名与词条"
              onClick={() => props.onRelabel?.()}
            >
              {props.labeling ? '生成中…' : '重新标注'}
            </button>
          )}
        </div>
      </label>

      <label className="omc-gs-field">
        标签（逗号分隔）
        <input
          value={tagsText}
          disabled={readOnly}
          onChange={(e) =>
            props.onChangeTags(
              e.target.value
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            )
          }
        />
      </label>

      <section className="omc-gs-notes">
        <div className="omc-gs-notes-head">
          <h5>备注词条</h5>
          {!readOnly && (
            <button
              type="button"
              className="omc-btn link"
              onClick={() => props.onAddNote()}
            >
              + 添加
            </button>
          )}
        </div>
        {kf.notes.length === 0 ? (
          <p className="omc-muted">暂无词条</p>
        ) : (
          <ul className="omc-gs-notes-list">
            {kf.notes.map((n) => (
              <li key={n.noteId} className="omc-gs-note-item">
                <div className="omc-gs-note-item-top">
                  <select
                    value={n.kind}
                    disabled={readOnly}
                    onChange={(e) =>
                      props.onChangeNote(n.noteId, { kind: e.target.value })
                    }
                  >
                    {NOTE_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                  <span className="omc-muted omc-gs-note-source">{n.source}</span>
                  {!readOnly && (
                    <button
                      type="button"
                      className="omc-btn link omc-gs-note-del"
                      title="删除词条"
                      onClick={() => props.onRemoveNote(n.noteId)}
                    >
                      ✕
                    </button>
                  )}
                </div>
                <textarea
                  rows={2}
                  value={n.body}
                  disabled={readOnly}
                  onChange={(e) =>
                    props.onChangeNote(n.noteId, { body: e.target.value })
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="omc-gs-drawer-actions">
        {!readOnly && (
          <span className="omc-gs-autosave-hint" data-saving={props.saving}>
            {props.saving
              ? '保存中…'
              : props.saveHint
                ? props.saveHint
                : '修改后自动保存'}
          </span>
        )}
        {!readOnly && props.onSetAsFrom && (
          <button
            type="button"
            className="omc-btn"
            disabled={props.deleting}
            onClick={() => props.onSetAsFrom?.(kf.keyframeId)}
          >
            设为转移 from
          </button>
        )}
        {!readOnly && props.onDelete && (
          <button
            type="button"
            className="omc-btn omc-gs-btn-danger"
            disabled={props.saving || props.deleting}
            onClick={() => {
              if (
                typeof window !== 'undefined' &&
                !window.confirm('删除当前关键帧及其相关转移？')
              ) {
                return;
              }
              void props.onDelete?.();
            }}
          >
            {props.deleting ? '删除中…' : '删除关键帧'}
          </button>
        )}
      </div>
      {props.error && <div className="omc-error">{props.error}</div>}

      <section className="omc-gs-drawer-edges">
        <h5>入边</h5>
        {props.inbound.length === 0 ? (
          <p className="omc-muted">无</p>
        ) : (
          <ul>
            {props.inbound.map((e) => (
              <li key={e.transitionId} className="omc-gs-edge-row">
                <button
                  type="button"
                  className="omc-btn link"
                  onClick={() => props.onJumpTo(e.fromId)}
                >
                  {e.fromName}
                </button>
                <span className="omc-gs-edge-sep">—</span>
                <input
                  className="omc-gs-edge-action"
                  title={readOnly ? e.action : '点击修改转移备注'}
                  value={e.action}
                  disabled={readOnly}
                  onChange={(ev) =>
                    props.onChangeTransitionAction(
                      e.transitionId,
                      ev.target.value,
                    )
                  }
                />
              </li>
            ))}
          </ul>
        )}
        <h5>出边</h5>
        {props.outbound.length === 0 ? (
          <p className="omc-muted">无</p>
        ) : (
          <ul>
            {props.outbound.map((e) => (
              <li key={e.transitionId} className="omc-gs-edge-row">
                <input
                  className="omc-gs-edge-action"
                  title={readOnly ? e.action : '点击修改转移备注'}
                  value={e.action}
                  disabled={readOnly}
                  onChange={(ev) =>
                    props.onChangeTransitionAction(
                      e.transitionId,
                      ev.target.value,
                    )
                  }
                />
                <span className="omc-gs-edge-sep">→</span>
                <button
                  type="button"
                  className="omc-btn link"
                  onClick={() => props.onJumpTo(e.toId)}
                >
                  {e.toName}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="omc-muted omc-gs-drawer-id">
        id <code>{kf.keyframeId}</code>
      </p>
    </aside>
  );
}
