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

export type KeyframeAnnotateDrawerProps = {
  open: boolean;
  /** 选中节点时非空 → 侧栏展开；为空 → 收缩 */
  keyframe: {
    keyframeId: string;
    screenName: string;
    notes: KeyframeNoteDto[];
    groupId?: string;
    /** 逻辑 State：备注写入 state.summary，进入 agent 导航图 blurb */
    summary?: string;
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
  /** 生长逻辑图节点：隐藏截图笔记等关键帧专属项 */
  logicMode?: boolean;
  onClose: () => void;
  onChangeScreenName: (screenName: string) => void;
  onChangeGroupId?: (groupId: string) => void;
  /** 在详情面板新建 Group（label），创建后应选中该 Group */
  onAddGroup?: (label: string) => void | Promise<void>;
  addingGroup?: boolean;
  onChangeSummary?: (summary: string) => void;
  onAddNote: () => void;
  onChangeNote: (
    noteId: string,
    patch: { kind?: string; body?: string; title?: string },
  ) => void;
  onRemoveNote: (noteId: string) => void;
  onRelabel?: () => void;
  onChangeTransitionAction: (transitionId: string, action: string) => void;
  /** 逻辑图：删除边 */
  onDeleteEdge?: (transitionId: string) => void;
  onDelete?: () => void;
  deleting?: boolean;
  onJumpTo: (keyframeId: string) => void;
  onSetAsFrom?: (keyframeId: string) => void;
  /**
   * 相对当前节点立刻新增邻居并连边。
   * forward = 出边目标；backward = 入边来源。
   */
  onAddNeighbor?: (direction: 'forward' | 'backward') => void | Promise<void>;
  addingNeighbor?: boolean;
};

const NOTE_KINDS = ['caption', 'hint', 'risk', 'alias', 'other'] as const;

export function KeyframeAnnotateDrawer(props: KeyframeAnnotateDrawerProps) {
  const [newGroupLabel, setNewGroupLabel] = useState('');
  useEffect(() => {
    setNewGroupLabel('');
  }, [props.keyframe?.keyframeId]);

  if (!props.open) return null;

  const kf = props.keyframe;
  const expanded = Boolean(kf);
  const readOnly = Boolean(props.readOnly);
  const logicMode = Boolean(props.logicMode);
  const showNeighborAdd = !readOnly && Boolean(props.onAddNeighbor);

  // 默认收缩；仅选中图中节点时展开
  if (!expanded || !kf) {
    return (
      <aside
        className="omc-gs-drawer is-collapsed"
        aria-label="采样侧栏（已收缩）"
        aria-expanded={false}
        title="选中图中节点后展开侧栏"
      >
        <div className="omc-gs-drawer-rail">
          <span className="omc-gs-drawer-rail-label">采样</span>
        </div>
      </aside>
    );
  }

  return (
    <aside
      className="omc-gs-drawer"
      aria-label="节点详情侧栏"
      aria-expanded={true}
    >
      <header className="omc-gs-drawer-head">
        <h4>
          {logicMode
            ? readOnly
              ? '逻辑 State（只读）'
              : '逻辑 State'
            : readOnly
              ? '节点详情（只读）'
              : '节点详情'}
        </h4>
        <button type="button" className="omc-btn link" onClick={props.onClose}>
          收起
        </button>
      </header>

      <label className="omc-gs-field">
        {logicMode ? 'State 标签' : '屏名'}
        <div className="omc-gs-screenname-row">
          <input
            value={kf.screenName}
            disabled={readOnly}
            onChange={(e) => props.onChangeScreenName(e.target.value)}
          />
          {!readOnly && !logicMode && props.onRelabel && (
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
        <div className="omc-gs-group-row">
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
          {!readOnly && props.onAddGroup && (
            <>
              <input
                value={newGroupLabel}
                onChange={(e) => setNewGroupLabel(e.target.value)}
                placeholder="新建 Group，如：设置页"
                disabled={props.addingGroup}
                aria-label="新建 Group"
              />
              <button
                type="button"
                className="omc-btn"
                disabled={
                  !newGroupLabel.trim() || props.addingGroup || props.saving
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
            </>
          )}
        </div>
      </label>

      {logicMode ? (
        <label className="omc-gs-field">
          备注词条
          <textarea
            value={kf.summary ?? ''}
            disabled={readOnly || !props.onChangeSummary}
            rows={3}
            placeholder="如：底部输入是 WPS AI 入口"
            title="写入 State.summary，渲染进 agent 导航图"
            onChange={(e) => props.onChangeSummary?.(e.target.value)}
          />
        </label>
      ) : (
        <section className="omc-gs-notes">
          <div className="omc-gs-notes-head">
            <h5 title="派生 caption，渲染进 agent 导航图 State 行">
              备注词条
            </h5>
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
                    placeholder="词条正文"
                    onChange={(e) =>
                      props.onChangeNote(n.noteId, { body: e.target.value })
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {showNeighborAdd && (
        <section className="omc-gs-neighbor-add" aria-label="新增邻居节点">
          <button
            type="button"
            className="omc-btn"
            disabled={props.addingNeighbor || props.saving}
            title="在当前节点前新增来源节点（入边）"
            onClick={() => void props.onAddNeighbor?.('backward')}
          >
            {props.addingNeighbor ? '添加中…' : '← 后向节点'}
          </button>
          <button
            type="button"
            className="omc-btn"
            disabled={props.addingNeighbor || props.saving}
            title="在当前节点后新增目标节点（出边）"
            onClick={() => void props.onAddNeighbor?.('forward')}
          >
            {props.addingNeighbor ? '添加中…' : '前向节点 →'}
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
        {!readOnly && props.onSetAsFrom && !logicMode && (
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
                !window.confirm(
                  logicMode
                    ? '删除当前逻辑 State 及其相关边？'
                    : '删除当前关键帧及其相关转移？',
                )
              ) {
                return;
              }
              void props.onDelete?.();
            }}
          >
            {props.deleting
              ? '删除中…'
              : logicMode
                ? '删除 State'
                : '删除关键帧'}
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
                {!readOnly && props.onDeleteEdge ? (
                  <button
                    type="button"
                    className="omc-btn link"
                    title="删除此边"
                    onClick={() => props.onDeleteEdge?.(e.transitionId)}
                  >
                    删
                  </button>
                ) : null}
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
                {!readOnly && props.onDeleteEdge ? (
                  <button
                    type="button"
                    className="omc-btn link"
                    title="删除此边"
                    onClick={() => props.onDeleteEdge?.(e.transitionId)}
                  >
                    删
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="omc-muted omc-gs-drawer-id">{kf.keyframeId}</p>
    </aside>
  );
}
