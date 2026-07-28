import type { KeyframeNoteDto } from '../../api/goal-space/client';
import { useEffect, useState } from 'react';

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

export type SampleFormProps = {
  groupId: string;
  groups: Array<{ id: string; label: string; color?: string }>;
  newGroupLabel: string;
  screenName: string;
  caption: string;
  action: string;
  fromId: string;
  keyframeOptions: Array<{ id: string; label: string }>;
  busy?: boolean;
  onChangeGroupId: (groupId: string) => void;
  onChangeNewGroupLabel: (label: string) => void;
  onAddGroup: () => void;
  onChangeScreenName: (screenName: string) => void;
  onChangeCaption: (caption: string) => void;
  onChangeAction: (action: string) => void;
  onChangeFromId: (fromId: string) => void;
};

export type KeyframeAnnotateDrawerProps = {
  open: boolean;
  /** 草稿采样表单（侧栏常驻）；无选中关键帧时只显示这部分 */
  sampleForm?: SampleFormProps | null;
  keyframe: {
    keyframeId: string;
    screenName: string;
    tags: string[];
    notes: KeyframeNoteDto[];
    screenshotUrl: string | null;
    groupId?: string;
  } | null;
  groups?: Array<{ id: string; label: string; color?: string }>;
  inbound: Inbound[];
  outbound: Outbound[];
  saving: boolean;
  saveHint?: string | null;
  error: string | null;
  labeling?: boolean;
  /** 强制只读（默认已发布版本也可编辑） */
  readOnly?: boolean;
  onClose: () => void;
  onChangeScreenName: (screenName: string) => void;
  onChangeGroupId?: (groupId: string) => void;
  /** 在详情面板新建 Group（label），创建后应选中该 Group */
  onAddGroup?: (label: string) => void | Promise<void>;
  addingGroup?: boolean;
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
  /** 新增子节点（可无截图）+ 出边 */
  onAddChild?: (input: {
    screenName: string;
    edgeAction: string;
  }) => void | Promise<void>;
  addingChild?: boolean;
};

const NOTE_KINDS = ['caption', 'hint', 'risk', 'alias', 'other'] as const;

function SampleFormSection(props: SampleFormProps) {
  return (
    <section className="omc-gs-drawer-sample">
      <h5>采样参数</h5>
      <label className="omc-gs-field">
        Group（划分）
        <select
          value={props.groupId}
          onChange={(e) => props.onChangeGroupId(e.target.value)}
        >
          <option value="">自动推断（按屏名）</option>
          {props.groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </select>
      </label>
      <label className="omc-gs-field">
        新建 Group
        <div className="omc-gs-screenname-row">
          <input
            value={props.newGroupLabel}
            onChange={(e) => props.onChangeNewGroupLabel(e.target.value)}
            placeholder="如：WPS 首页"
          />
          <button
            type="button"
            className="omc-btn"
            disabled={!props.newGroupLabel.trim() || props.busy}
            onClick={() => props.onAddGroup()}
          >
            添加
          </button>
        </div>
      </label>
      <label className="omc-gs-field">
        屏名（手动标记时）
        <input
          value={props.screenName}
          onChange={(e) => props.onChangeScreenName(e.target.value)}
          placeholder="WPS 首页"
        />
      </label>
      <label className="omc-gs-field">
        说明（写入首条词条）
        <input
          value={props.caption}
          onChange={(e) => props.onChangeCaption(e.target.value)}
          placeholder="底部输入是 WPS AI 入口"
        />
      </label>
      <label className="omc-gs-field">
        转移动作
        <input
          value={props.action}
          onChange={(e) => props.onChangeAction(e.target.value)}
          placeholder="点击底部输入框"
        />
      </label>
      <label className="omc-gs-field">
        from（转移起点）
        <select
          value={props.fromId}
          onChange={(e) => props.onChangeFromId(e.target.value)}
        >
          <option value="">未设置</option>
          {props.keyframeOptions.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
    </section>
  );
}

export function KeyframeAnnotateDrawer(props: KeyframeAnnotateDrawerProps) {
  const [childScreenName, setChildScreenName] = useState('');
  const [childEdgeAction, setChildEdgeAction] = useState('');
  const [newGroupLabel, setNewGroupLabel] = useState('');
  useEffect(() => {
    setChildScreenName('');
    setChildEdgeAction('');
    setNewGroupLabel('');
  }, [props.keyframe?.keyframeId]);

  if (!props.open) return null;
  const kf = props.keyframe;
  const readOnly = Boolean(props.readOnly);
  const showSample = Boolean(props.sampleForm) && !readOnly;
  const tagsText = kf ? kf.tags.join(', ') : '';

  return (
    <aside className="omc-gs-drawer" aria-label="节点详情侧栏">
      <header className="omc-gs-drawer-head">
        <h4>
          {kf
            ? readOnly
              ? '节点详情（只读）'
              : '节点详情'
            : '采样侧栏'}
        </h4>
        {kf ? (
          <button type="button" className="omc-btn link" onClick={props.onClose}>
            关闭
          </button>
        ) : null}
      </header>

      {showSample && props.sampleForm ? (
        <SampleFormSection {...props.sampleForm} />
      ) : null}

      {kf ? (
        <>
          {showSample ? <hr className="omc-gs-drawer-sep" /> : null}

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
            Group
            <select
              value={kf.groupId ?? ''}
              disabled={readOnly || !props.onChangeGroupId}
              onChange={(e) => props.onChangeGroupId?.(e.target.value)}
            >
              <option value="">未指定</option>
              {(props.groups ?? []).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
          </label>

          {!readOnly && props.onAddGroup && (
            <label className="omc-gs-field">
              新建 Group
              <div className="omc-gs-screenname-row">
                <input
                  value={newGroupLabel}
                  onChange={(e) => setNewGroupLabel(e.target.value)}
                  placeholder="如：设置页"
                  disabled={props.addingGroup}
                />
                <button
                  type="button"
                  className="omc-btn"
                  disabled={
                    !newGroupLabel.trim() ||
                    props.addingGroup ||
                    props.saving
                  }
                  onClick={() => {
                    const label = newGroupLabel.trim();
                    if (!label) return;
                    void Promise.resolve(props.onAddGroup?.(label)).then(() => {
                      setNewGroupLabel('');
                    });
                  }}
                >
                  {props.addingGroup ? '添加中…' : '添加'}
                </button>
              </div>
            </label>
          )}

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
            {(kf.notes ?? []).length === 0 ? (
              <p className="omc-muted">暂无词条</p>
            ) : (
              <ul className="omc-gs-notes-list">
                {(kf.notes ?? []).map((n) => (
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
                      <span className="omc-muted omc-gs-note-source">
                        {n.source}
                      </span>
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

          {!readOnly && props.onAddChild && (
            <section className="omc-gs-drawer-child">
              <h5>新增子节点 / 边</h5>
              <label className="omc-gs-field">
                子节点名称
                <input
                  value={childScreenName}
                  onChange={(e) => setChildScreenName(e.target.value)}
                  placeholder="可无截图，如：设置页"
                />
              </label>
              <label className="omc-gs-field">
                边（转移动作）
                <input
                  value={childEdgeAction}
                  onChange={(e) => setChildEdgeAction(e.target.value)}
                  placeholder="如：点击设置"
                />
              </label>
              <button
                type="button"
                className="omc-btn"
                disabled={
                  props.addingChild ||
                  props.saving ||
                  !childScreenName.trim()
                }
                onClick={() => {
                  const name = childScreenName.trim();
                  if (!name) return;
                  void Promise.resolve(
                    props.onAddChild?.({
                      screenName: name,
                      edgeAction: childEdgeAction.trim(),
                    }),
                  ).then(() => {
                    setChildScreenName('');
                    setChildEdgeAction('');
                  });
                }}
              >
                {props.addingChild ? '添加中…' : '添加子节点'}
              </button>
            </section>
          )}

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
                    <span className="omc-gs-edge-sep">—</span>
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
          <p className="omc-muted omc-gs-drawer-id">{kf.keyframeId}</p>
        </>
      ) : showSample ? (
        <p className="omc-muted omc-gs-drawer-empty-hint">
          点击图中关键帧可编辑备注；上方参数用于「截图并标记 / 记录转移」。
        </p>
      ) : (
        <p className="omc-muted omc-gs-drawer-empty-hint">
          点击图中节点可编辑详情，并新增子节点 / 边（可无截图）。
        </p>
      )}
    </aside>
  );
}
