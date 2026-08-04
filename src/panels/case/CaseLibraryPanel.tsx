import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { PlayCircleOutlined } from '@ant-design/icons';
import type {
  ConnectedCaseDetailDto,
  ConnectedCaseOutlineDto,
  ConnectedCaseSummaryDto,
  ConnectorStatusDto,
  AgentHealthDto,
  CompileProgressState,
  InstructionDto,
  LibraryRunReportDto,
  LibraryRunReportSummaryItemDto,
  LibraryRunSessionDto,
  LibraryRunSessionSummaryItemDto,
} from '../../types/console';
import { AgentStatusBar } from './AgentStatusBar';
import { InstructionFormattedList } from './InstructionFormattedList';
import { LibraryRunReportView } from './LibraryRunReportView';

const LONG_PRESS_MS = 320;
const MOVE_CANCEL_PX = 16;

const SESSION_STATUS_LABEL: Record<
  NonNullable<LibraryRunSessionDto['status']>,
  string
> = {
  running: '运行中',
  paused: '已暂停',
  completed: '已完成',
  terminated: '已终止',
};

const CASE_SESSION_BADGE: Record<
  string,
  { label: string; className: string }
> = {
  pending: { label: '待跑', className: 'phase-idle' },
  running: { label: '运行中', className: 'phase-running' },
  passed: { label: '✓', className: 'phase-completed' },
  failed: { label: '✗', className: 'phase-failed' },
  interrupted: { label: '暂停', className: 'phase-aborted' },
};

/** 列表以远端顺序为准（刷新 / 回写后同步） */
function reconcileOrderIds(
  _prev: string[],
  list: ConnectedCaseSummaryDto[],
): string[] {
  return list.map((c) => c.caseId);
}

function reorderCaseIds(
  ids: string[],
  fromId: string,
  overId: string,
  before: boolean,
): string[] {
  if (fromId === overId) return ids;
  const from = ids.indexOf(fromId);
  const to = ids.indexOf(overId);
  if (from < 0 || to < 0) return ids;
  const next = ids.slice();
  next.splice(from, 1);
  let insertAt = next.indexOf(overId);
  if (insertAt < 0) return ids;
  if (!before) insertAt += 1;
  next.splice(insertAt, 0, fromId);
  if (next.every((id, i) => id === ids[i])) return ids;
  return next;
}

type Props = {
  libraryUrl: string;
  onLibraryUrlChange: (url: string) => void;
  status: ConnectorStatusDto | null;
  /** Goal Space 连接（Agent 按需检索 scope） */
  goalSpaceUrl: string;
  onGoalSpaceUrlChange: (url: string) => void;
  goalSpaceConnected: boolean;
  goalSpaceBusy?: boolean;
  goalSpaceError?: string | null;
  goalSpaceSpaces: Array<{
    spaceId: string;
    displayName: string;
    latestVersion?: string;
  }>;
  selectedGoalSpaceIds: string[];
  activeGoalSpaceId: string | null;
  goalSpaceSessions?: Array<{
    sessionId: string;
    spaceId: string;
    status: string;
    displayName?: string;
    updatedAt?: string;
  }>;
  activeGoalSpaceSessionId?: string | null;
  onConnectGoalSpace: () => void;
  onDisconnectGoalSpace: () => void;
  onRefreshGoalSpaces: () => void;
  onToggleGoalSpaceId: (spaceId: string) => void;
  onSetActiveGoalSpaceId: (spaceId: string) => void;
  onSetActiveGoalSpaceSessionId?: (sessionId: string | null) => void;
  onRefreshGoalSpaceSessions?: () => void;
  list: ConnectedCaseSummaryDto[];
  selectedId: string | null;
  outline: ConnectedCaseOutlineDto | null;
  detail: ConnectedCaseDetailDto | null;
  instructions: InstructionDto[];
  loading: boolean;
  /** 编译进度（流式） */
  compileProgress?: CompileProgressState | null;
  agentOk?: boolean | null;
  agentHealth?: AgentHealthDto | null;
  agentLoading?: boolean;
  /** 当前正在执行的 Instruction */
  activeInstructionId?: string | null;
  /** 用例库运行报告列表（下拉） */
  libraryReports?: LibraryRunReportSummaryItemDto[];
  /** 当前打开的运行报告 */
  activeLibraryReport?: LibraryRunReportDto | null;
  libraryReportHtmlUrl?: string | null;
  /** Session 自包含产物目录本机路径 */
  libraryReportArtifactsPath?: string | null;
  libraryReportWritingBack?: boolean;
  /** 依次运行中 */
  librarySequentialRunning?: boolean;
  /** 跳过已成功 Case（默认 true；运行中可改，下一案实时生效） */
  skipPassedCases?: boolean;
  onSkipPassedCasesChange?: (value: boolean) => void;
  /** 跳过已失败 Case（默认 true；运行中可改，下一案实时生效） */
  skipFailedCases?: boolean;
  onSkipFailedCasesChange?: (value: boolean) => void;
  /** 当前 Run Session */
  activeRunSession?: LibraryRunSessionDto | null;
  /** Run Session 历史列表 */
  libraryRunSessions?: LibraryRunSessionSummaryItemDto[];
  onConnect: () => void;
  onDisconnect: () => void;
  onRefresh: () => void;
  /** 拖拽重排后回写业务源（CSV） */
  onReorderCases?: (caseIds: string[]) => Promise<void> | void;
  onSelect: (caseId: string) => void;
  onCompileCase: (caseId: string) => void;
  /** 运行整案（未编译则先编译） */
  onRunCase?: (caseId: string) => void;
  /**
   * 依次运行选中用例；未传 / 空数组时跑全部。
   */
  onRunLibrarySequentially?: (caseIds?: string[]) => void;
  onPauseLibraryRunSession?: () => void;
  onResumeLibraryRunSession?: (
    sessionId?: string,
    fromCaseId?: string | null,
  ) => void;
  onTerminateLibraryRunSession?: () => void;
  /** 点击失败徽章 ✗：将该用例恢复为待跑 */
  onResetSessionCaseToPending?: (caseId: string) => void;
  onSelectLibraryRunSession?: (sessionId: string | null) => void;
  onRefreshRunSessions?: () => void;
  /**
   * 依次编译选中用例；未传 / 空数组时编译全部。
   */
  onCompileLibrarySequentially?: (caseIds?: string[]) => void;
  /** 打开某份运行报告 */
  onOpenLibraryReport?: (reportId: string) => void;
  onCloseLibraryReport?: () => void;
  onWritebackLibraryReport?: () => void;
  onRefreshLibraryReports?: () => void;
  /** 单步运行一条 Instruction */
  onRunInstruction?: (instruction: InstructionDto) => void;
  /** 就地修改 Instruction 字段 */
  onUpdateInstruction?: (index: number, next: InstructionDto) => void;
  /** 在条目上方/下方插入空白 Instruction */
  onInsertInstruction?: (
    index: number,
    position: 'before' | 'after',
  ) => void;
  /** 删除条目 */
  onRemoveInstruction?: (index: number) => void;
  onReviewEvidence?: (
    index: number,
    status: 'approved' | 'rejected',
  ) => void;
  /** 将当前 Instruction 列表落盘到用例库 */
  onSaveInstructions?: () => void;
  /** 字段退出编辑 / 增删后的自动保存中 */
  autoSaving?: boolean;
  /** 终止 Agent Loop + Midscene */
  onStop?: () => void;
};

/**
 * 业务用例库：连接器 + 用例列表 + 编译 Instruction 列表。
 */
export function CaseLibraryPanel(props: Props) {
  const connected = props.status?.connected === true;
  const selectedTitle =
    props.outline?.title ?? props.detail?.title ?? props.selectedId;
  const reports = props.libraryReports ?? [];
  const sessions = props.libraryRunSessions ?? [];
  const activeSession = props.activeRunSession ?? null;
  const sessionCaseStatus = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of activeSession?.cases ?? []) {
      map.set(c.caseId, c.status);
    }
    return map;
  }, [activeSession]);
  const sessionPaused = activeSession?.status === 'paused';
  /** 本端驱动 或 CLI/远端 Session 处于 running 时，面板显示运行中 */
  const sessionRemoteRunning =
    activeSession?.status === 'running' &&
    props.librarySequentialRunning !== true;
  const isRunLive =
    props.librarySequentialRunning === true || sessionRemoteRunning;
  const selectedInSession =
    !!props.selectedId &&
    !!activeSession?.cases.some((c) => c.caseId === props.selectedId);
  const hasRunnableCase =
    !!activeSession?.cases.some((c) => {
      if (c.status === 'pending' || c.status === 'interrupted') return true;
      if (c.status === 'passed' && props.skipPassedCases === false) return true;
      if (c.status === 'failed' && props.skipFailedCases === false) return true;
      return false;
    });
  const canResumeSession =
    !!activeSession &&
    (sessionPaused || sessionRemoteRunning) &&
    (hasRunnableCase || selectedInSession);
  const canTerminateSession =
    !!activeSession &&
    (activeSession.status === 'running' ||
      activeSession.status === 'paused');

  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  /** 仅影响运行/编译顺序；caseId 不变，回写仍按原始用例关联 */
  const [orderIds, setOrderIds] = useState<string[]>([]);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [reorderSaving, setReorderSaving] = useState(false);
  const [spacePickerOpen, setSpacePickerOpen] = useState(false);
  const spacePickerRef = useRef<HTMLDivElement | null>(null);
  const busy =
    props.loading || props.agentLoading === true || reorderSaving;
  /** Agent 执行中仍允许编辑 Instruction（与运行互不阻塞） */
  const instructionListBusy =
    (props.loading && props.agentLoading !== true) || reorderSaving;
  const dragRef = useRef<{
    caseId: string;
    pointerId: number;
    startX: number;
    startY: number;
    longPressTimer: number | null;
    armed: boolean;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const endDragRef = useRef<() => void>(() => undefined);
  const orderIdsRef = useRef(orderIds);
  const orderAtDragStartRef = useRef<string[] | null>(null);
  orderIdsRef.current = orderIds;

  useEffect(() => {
    // 拖拽中保留本地顺序，避免列表刷新打断
    if (draggingId || reorderSaving) return;
    setOrderIds((prev) => reconcileOrderIds(prev, props.list));
    const valid = new Set(props.list.map((c) => c.caseId));
    setCheckedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      if (!changed && next.size === prev.size) return prev;
      return next;
    });
  }, [props.list, draggingId, reorderSaving]);

  useEffect(() => {
    if (!spacePickerOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const el = spacePickerRef.current;
      if (!el) return;
      if (e.target instanceof Node && !el.contains(e.target)) {
        setSpacePickerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSpacePickerOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [spacePickerOpen]);

  const activeGoalSpace = useMemo(() => {
    const id = props.activeGoalSpaceId;
    if (!id) return null;
    return props.goalSpaceSpaces.find((s) => s.spaceId === id) ?? null;
  }, [props.activeGoalSpaceId, props.goalSpaceSpaces]);

  const selectedGoalSpaceCount = props.selectedGoalSpaceIds.length;

  const byId = useMemo(() => {
    const map = new Map<string, ConnectedCaseSummaryDto>();
    for (const item of props.list) map.set(item.caseId, item);
    return map;
  }, [props.list]);

  const orderedList = useMemo(() => {
    const items: ConnectedCaseSummaryDto[] = [];
    for (const id of orderIds) {
      const item = byId.get(id);
      if (item) items.push(item);
    }
    return items;
  }, [orderIds, byId]);

  const allIds = orderIds;
  const checkedCount = checkedIds.size;
  const allChecked =
    allIds.length > 0 && allIds.every((id) => checkedIds.has(id));
  const someChecked = checkedCount > 0 && !allChecked;
  /** 未勾选时默认全部；勾选时按当前列表顺序 */
  const targetIds =
    checkedCount > 0
      ? allIds.filter((id) => checkedIds.has(id))
      : allIds;
  const targetCount = targetIds.length;

  const toggleChecked = (caseId: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(caseId)) next.delete(caseId);
      else next.add(caseId);
      return next;
    });
  };

  const toggleCheckAll = () => {
    setCheckedIds((prev) => {
      if (allIds.length === 0) return prev;
      if (allIds.every((id) => prev.has(id))) return new Set();
      return new Set(allIds);
    });
  };

  const clearDragTimer = () => {
    const d = dragRef.current;
    if (d?.longPressTimer != null) {
      window.clearTimeout(d.longPressTimer);
      d.longPressTimer = null;
    }
  };

  endDragRef.current = () => {
    const d = dragRef.current;
    const moved = Boolean(d?.moved);
    const startOrder = orderAtDragStartRef.current;
    clearDragTimer();
    if (d?.armed) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
    dragRef.current = null;
    orderAtDragStartRef.current = null;
    setDraggingId(null);

    if (!moved || !startOrder || !props.onReorderCases) return;
    const next = orderIdsRef.current;
    if (next.length === 0) return;
    if (next.join('\0') === startOrder.join('\0')) return;
    setReorderSaving(true);
    void Promise.resolve(props.onReorderCases(next))
      .catch((err) => {
        console.error('reorder cases failed', err);
        // 回写失败时恢复拖拽前顺序
        setOrderIds(startOrder);
      })
      .finally(() => setReorderSaving(false));
  };

  // 拖动时用 window 监听，避免列表重排后丢失 pointer 事件
  useEffect(() => {
    if (!draggingId) return;

    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d?.armed || d.pointerId !== e.pointerId) return;
      e.preventDefault();
      d.moved = true;

      // 当前拖动项 pointer-events:none，才能命中下方行
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const row = el?.closest('[data-case-id]') as HTMLElement | null;
      const overId = row?.dataset.caseId;
      if (!overId || overId === d.caseId) return;

      const rect = row.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      setOrderIds((prev) => reorderCaseIds(prev, d.caseId, overId, before));
    };

    const onUp = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || d.pointerId !== e.pointerId) return;
      endDragRef.current();
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [draggingId]);

  const onRowPointerDown = (
    e: ReactPointerEvent<HTMLLIElement>,
    caseId: string,
  ) => {
    if (busy || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    // 仅排除勾选与右侧操作；标题区域也可长按拖动
    if (
      target?.closest(
        'label.omc-library-case-check, .omc-library-case-actions, input[type="checkbox"]',
      )
    ) {
      return;
    }
    clearDragTimer();
    dragRef.current = {
      caseId,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      longPressTimer: window.setTimeout(() => {
        const d = dragRef.current;
        if (!d || d.caseId !== caseId) return;
        d.armed = true;
        orderAtDragStartRef.current = orderIdsRef.current.slice();
        setDraggingId(caseId);
      }, LONG_PRESS_MS),
      armed: false,
      moved: false,
    };
  };

  const onRowPointerMove = (e: ReactPointerEvent<HTMLLIElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId || d.armed) return;
    // 长按触发前若明显移动，取消（避免误触滚动）
    if (
      Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > MOVE_CANCEL_PX
    ) {
      clearDragTimer();
      dragRef.current = null;
    }
  };

  const onRowPointerUp = (e: ReactPointerEvent<HTMLLIElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    // 尚未进入拖动：普通点击
    if (!d.armed) {
      clearDragTimer();
      dragRef.current = null;
    }
  };

  const onRowPointerCancel = () => {
    if (!dragRef.current?.armed) {
      clearDragTimer();
      dragRef.current = null;
    }
  };

  return (
    <section className="omc-section omc-case-library omc-case-library-stack">
      {/* 1. 连接器（同一行紧凑） */}
      <header className="omc-case-library-header">
        <div className="omc-case-library-connector">
          <div className="omc-connector-row">
            <label className="omc-field">
              <span>用例库地址</span>
              <input
                type="url"
                value={props.libraryUrl}
                onChange={(e) => props.onLibraryUrlChange(e.target.value)}
                placeholder="http://127.0.0.1:4103"
                disabled={busy || connected}
              />
            </label>
            <div className="omc-actions">
              <button
                type="button"
                className="omc-btn primary"
                disabled={busy || connected || !props.libraryUrl.trim()}
                onClick={() => void props.onConnect()}
              >
                连接
              </button>
              <button
                type="button"
                className="omc-btn"
                disabled={busy || !connected}
                onClick={() => void props.onDisconnect()}
              >
                断开
              </button>
              <button
                type="button"
                className="omc-btn"
                disabled={busy || !connected}
                onClick={() => void props.onRefresh()}
              >
                刷新列表
              </button>
            </div>
          </div>
        </div>
      </header>

      <header className="omc-case-library-header omc-gs-bind-header">
        <div className="omc-case-library-connector">
          <div className="omc-connector-row">
            <label className="omc-field">
              <span>Goal Space 地址</span>
              <input
                type="url"
                value={props.goalSpaceUrl}
                onChange={(e) => props.onGoalSpaceUrlChange(e.target.value)}
                placeholder="http://127.0.0.1:4104"
                disabled={busy || props.goalSpaceBusy || props.goalSpaceConnected}
              />
            </label>
            <div className="omc-actions">
              <button
                type="button"
                className="omc-btn primary"
                disabled={
                  busy ||
                  props.goalSpaceBusy ||
                  props.goalSpaceConnected ||
                  !props.goalSpaceUrl.trim()
                }
                onClick={() => void props.onConnectGoalSpace()}
              >
                连接
              </button>
              <button
                type="button"
                className="omc-btn"
                disabled={busy || props.goalSpaceBusy || !props.goalSpaceConnected}
                onClick={() => void props.onDisconnectGoalSpace()}
              >
                断开
              </button>
              <button
                type="button"
                className="omc-btn"
                disabled={busy || props.goalSpaceBusy || !props.goalSpaceConnected}
                onClick={() => void props.onRefreshGoalSpaces()}
              >
                刷新 spaces
              </button>
            </div>
          </div>
        </div>
        {props.goalSpaceError && (
          <div className="omc-error">{props.goalSpaceError}</div>
        )}
        {props.goalSpaceConnected && (
          <div className="omc-gs-space-picker" ref={spacePickerRef}>
            {props.goalSpaceSpaces.length === 0 ? (
              <p className="omc-muted">尚无 space，请先在「目标采样」提交版本</p>
            ) : (
              <>
                <button
                  type="button"
                  className={`omc-gs-space-trigger${spacePickerOpen ? ' open' : ''}`}
                  aria-expanded={spacePickerOpen}
                  aria-haspopup="listbox"
                  title="勾选 Agent 可检索的 space；右侧「采样」设为采样主"
                  onClick={() => setSpacePickerOpen((v) => !v)}
                >
                  <span className="omc-gs-space-trigger-label">选择 Space</span>
                  <span className="omc-gs-space-trigger-value">
                    {activeGoalSpace ? (
                      <>
                        <strong>
                          {activeGoalSpace.displayName ||
                            activeGoalSpace.spaceId}
                        </strong>
                        {activeGoalSpace.latestVersion ? (
                          <span className="omc-muted">
                            {' '}
                            · latest {activeGoalSpace.latestVersion}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="omc-muted">未设采样主</span>
                    )}
                  </span>
                  {selectedGoalSpaceCount > 0 ? (
                    <span className="omc-gs-space-trigger-count">
                      检索 {selectedGoalSpaceCount}
                    </span>
                  ) : null}
                  <span className="omc-gs-space-trigger-caret" aria-hidden>
                    {spacePickerOpen ? '▴' : '▾'}
                  </span>
                </button>
                {spacePickerOpen ? (
                  <div
                    className="omc-gs-space-popover"
                    role="listbox"
                    aria-label="Space 列表"
                  >
                    <p className="omc-muted omc-gs-space-popover-hint">
                      勾选 Agent 可检索的 space（按需 ContextPack）。采样主点右侧「采样」。
                    </p>
                    <ul className="omc-gs-space-list">
                      {props.goalSpaceSpaces.map((s) => {
                        const checked = props.selectedGoalSpaceIds.includes(
                          s.spaceId,
                        );
                        const isActive = props.activeGoalSpaceId === s.spaceId;
                        return (
                          <li key={s.spaceId} className="omc-gs-space-row">
                            <label className="omc-gs-space-check">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  props.onToggleGoalSpaceId(s.spaceId)
                                }
                              />
                              <span>
                                <strong>{s.displayName || s.spaceId}</strong>
                                <code className="omc-muted"> {s.spaceId}</code>
                                {s.latestVersion ? (
                                  <span className="omc-muted">
                                    {' '}
                                    · latest {s.latestVersion}
                                  </span>
                                ) : null}
                              </span>
                            </label>
                            <button
                              type="button"
                              className={`omc-btn link${isActive ? ' omc-gs-space-active' : ''}`}
                              disabled={!checked}
                              title="设为采样主 space"
                              onClick={() =>
                                props.onSetActiveGoalSpaceId(s.spaceId)
                              }
                            >
                              {isActive ? '采样中' : '采样'}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}
              </>
            )}
          </div>
        )}
        {props.goalSpaceConnected && props.activeGoalSpaceId ? (
          <div className="omc-gs-bind-target-panel">
            <label className="omc-field omc-gs-bind-target-field">
              <span>Space Session（CaptureSession 稿）</span>
              <select
                value={props.activeGoalSpaceSessionId ?? ''}
                disabled={
                  busy ||
                  props.goalSpaceBusy ||
                  !(props.goalSpaceSessions?.length)
                }
                onChange={(e) => {
                  const v = e.target.value.trim();
                  props.onSetActiveGoalSpaceSessionId?.(v || null);
                }}
                title="Agent 跑用例时优先注入该 session 稿图"
              >
                <option value="">
                  {props.goalSpaceSessions?.length
                    ? '不绑定 session（仅 published retrieve）'
                    : '暂无 open session'}
                </option>
                {(props.goalSpaceSessions ?? []).map((s) => (
                  <option key={s.sessionId} value={s.sessionId}>
                    {(s.displayName || s.spaceId).slice(0, 24)} ·{' '}
                    {s.sessionId.slice(0, 8)}… · {s.status}
                    {s.updatedAt
                      ? ` · ${new Date(s.updatedAt).toLocaleString()}`
                      : ''}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="omc-btn"
              disabled={busy || props.goalSpaceBusy}
              onClick={() => void props.onRefreshGoalSpaceSessions?.()}
            >
              刷新 sessions
            </button>
          </div>
        ) : null}
      </header>

      {connected && (
        <>
          {/* 2. 原始用例列表 + 右侧 JSON 预览 / 运行报告 */}
          <section className="omc-case-library-block">
            <header className="omc-case-library-block-head omc-library-list-header-bar">
              <div className="omc-library-list-header-left">
                <h4 className="omc-case-library-block-title">用例列表</h4>
                <label className="omc-library-check-all" title="全选 / 取消全选">
                  <input
                    type="checkbox"
                    checked={allChecked}
                    ref={(el) => {
                      if (el) el.indeterminate = someChecked;
                    }}
                    disabled={busy || allIds.length === 0}
                    onChange={toggleCheckAll}
                  />
                  <span className="omc-library-case-count">
                    {checkedCount > 0
                      ? `已选 ${checkedCount} / ${props.list.length}`
                      : `共 ${props.list.length} 条（未选=全部）`}
                  </span>
                </label>
                <span className="omc-muted omc-library-reorder-hint">
                  {reorderSaving
                    ? '正在保存顺序…'
                    : '长按拖动调整顺序（自动回写 CSV）'}
                </span>
              </div>
              <div className="omc-library-list-header-meta">
                <label
                  className="omc-library-skip-check"
                  title="下一案时跳过已成功用例；运行中改勾选会立即影响后续选择"
                >
                  <input
                    type="checkbox"
                    checked={props.skipPassedCases !== false}
                    onChange={(e) =>
                      props.onSkipPassedCasesChange?.(e.target.checked)
                    }
                  />
                  跳过成功Case
                </label>
                <label
                  className="omc-library-skip-check"
                  title="下一案时跳过已失败用例；运行中改勾选会立即影响后续选择"
                >
                  <input
                    type="checkbox"
                    checked={props.skipFailedCases !== false}
                    onChange={(e) =>
                      props.onSkipFailedCasesChange?.(e.target.checked)
                    }
                  />
                  跳过失败Case
                </label>
                {props.onCompileLibrarySequentially && (
                  <button
                    type="button"
                    className="omc-btn"
                    disabled={busy || targetCount === 0}
                    title={
                      checkedCount > 0
                        ? `依次编译已选 ${checkedCount} 条`
                        : '未勾选：依次编译全部用例'
                    }
                    onClick={() =>
                      void props.onCompileLibrarySequentially?.(targetIds)
                    }
                  >
                    {props.compileProgress?.status === 'running'
                      ? '编译中…'
                      : '编译'}
                  </button>
                )}
                {props.onRunLibrarySequentially && (
                  <>
                    <button
                      type="button"
                      className="omc-btn primary omc-library-run-all-btn"
                      disabled={
                        busy ||
                        isRunLive ||
                        targetCount === 0
                      }
                      title={
                        checkedCount > 0
                          ? `依次运行已选 ${checkedCount} 条并生成报告`
                          : '未勾选：依次运行全部用例并生成报告'
                      }
                      onClick={() =>
                        void props.onRunLibrarySequentially?.(targetIds)
                      }
                    >
                      <PlayCircleOutlined />
                      {isRunLive
                        ? sessionRemoteRunning
                          ? 'CLI/远端运行中…'
                          : '运行中…'
                        : '开始'}
                    </button>
                    {isRunLive &&
                      props.onPauseLibraryRunSession && (
                        <button
                          type="button"
                          className="omc-btn"
                          disabled={busy && !isRunLive}
                          title="暂停：停止当前 Agent，从下一未跑 case 继续"
                          onClick={() =>
                            void props.onPauseLibraryRunSession?.()
                          }
                        >
                          暂停
                        </button>
                      )}
                    {canResumeSession &&
                      !isRunLive &&
                      props.onResumeLibraryRunSession && (
                        <button
                          type="button"
                          className="omc-btn primary"
                          disabled={busy}
                          title={
                            selectedInSession
                              ? '从当前选中用例起跑（含已成功/失败会重跑）；其后按「跳过成功/失败」勾选'
                              : '按「跳过成功/失败」勾选，从下一待跑 case 继续'
                          }
                          onClick={() =>
                            void props.onResumeLibraryRunSession?.(
                              activeSession?.sessionId,
                              selectedInSession ? props.selectedId : null,
                            )
                          }
                        >
                          继续
                        </button>
                      )}
                    {canTerminateSession &&
                      props.onTerminateLibraryRunSession && (
                        <button
                          type="button"
                          className="omc-btn"
                          title="终止 Session，不可继续"
                          onClick={() =>
                            void props.onTerminateLibraryRunSession?.()
                          }
                        >
                          终止
                        </button>
                      )}
                  </>
                )}
                <div className="omc-library-selects-row">
                  <label className="omc-library-report-select">
                    <span className="omc-muted">Session</span>
                    <select
                      value={activeSession?.sessionId ?? ''}
                      disabled={busy && isRunLive}
                      onChange={(e) => {
                        const id = e.target.value;
                        void props.onSelectLibraryRunSession?.(id || null);
                      }}
                      onFocus={() => void props.onRefreshRunSessions?.()}
                    >
                      <option value="">选择 Session…</option>
                      {sessions.map((s) => (
                        <option key={s.sessionId} value={s.sessionId}>
                          {new Date(s.createdAt).toLocaleString()} ·{' '}
                          {SESSION_STATUS_LABEL[s.status]} ·{' '}
                          {s.summary.passed}/{s.summary.total}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="omc-library-report-select">
                    <span className="omc-muted">运行报告</span>
                    <select
                      value={props.activeLibraryReport?.reportId ?? ''}
                      onChange={(e) => {
                        const id = e.target.value;
                        if (!id) {
                          props.onCloseLibraryReport?.();
                          return;
                        }
                        void props.onOpenLibraryReport?.(id);
                      }}
                      onFocus={() => void props.onRefreshLibraryReports?.()}
                    >
                      <option value="">选择报告…</option>
                      {reports.map((r) => (
                        <option key={r.reportId} value={r.reportId}>
                          {new Date(r.createdAt).toLocaleString()} ·{' '}
                          {r.summary.passed}/{r.summary.total} 通过
                          {r.writtenBackAt ? ' · 已回写' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            </header>

            {props.activeLibraryReport ? (
              <LibraryRunReportView
                report={props.activeLibraryReport}
                htmlUrl={props.libraryReportHtmlUrl}
                artifactsPath={props.libraryReportArtifactsPath}
                writingBack={props.libraryReportWritingBack}
                onClose={() => props.onCloseLibraryReport?.()}
                onWriteback={() => void props.onWritebackLibraryReport?.()}
              />
            ) : (
              <div className="omc-library-cases-split">
                <ol
                  className={`omc-instruction-queue omc-library-list${
                    draggingId ? ' is-reordering' : ''
                  }`}
                >
                  {orderedList.length === 0 ? (
                    <p className="omc-muted">无匹配用例</p>
                  ) : (
                    orderedList.map((item, index) => {
                      const checked = checkedIds.has(item.caseId);
                      const isDragging = draggingId === item.caseId;
                      return (
                        <li
                          key={item.caseId}
                          data-case-id={item.caseId}
                          className={`omc-step-item omc-instruction-item omc-library-case-row ${
                            props.selectedId === item.caseId ? 'selected' : ''
                          } ${checked ? 'checked' : ''} ${
                            isDragging ? 'is-dragging' : ''
                          }`}
                          onPointerDown={(e) =>
                            onRowPointerDown(e, item.caseId)
                          }
                          onPointerMove={onRowPointerMove}
                          onPointerUp={onRowPointerUp}
                          onPointerCancel={onRowPointerCancel}
                          onContextMenu={(e) => {
                            if (draggingId || dragRef.current?.armed) {
                              e.preventDefault();
                            }
                          }}
                        >
                          <span
                            className="omc-library-case-order"
                            title="运行序号（长按整行可拖动重排）"
                          >
                            {index + 1}
                          </span>
                          <label
                            className="omc-library-case-check"
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={busy}
                              onChange={() => toggleChecked(item.caseId)}
                            />
                          </label>
                          <div
                            role="button"
                            tabIndex={0}
                            className="omc-step-select"
                            onClick={() => {
                              if (suppressClickRef.current) return;
                              props.onSelect(item.caseId);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                if (!suppressClickRef.current) {
                                  props.onSelect(item.caseId);
                                }
                              }
                            }}
                          >
                            <div className="omc-instruction-item-head">
                              <strong>{item.title}</strong>
                              {(() => {
                                const st = sessionCaseStatus.get(item.caseId);
                                if (!st) return null;
                                const badge =
                                  CASE_SESSION_BADGE[st] ??
                                  CASE_SESSION_BADGE.pending;
                                const canResetFailed =
                                  st === 'failed' &&
                                  Boolean(props.onResetSessionCaseToPending);
                                if (canResetFailed) {
                                  return (
                                    <button
                                      type="button"
                                      className={`omc-phase-badge omc-library-session-badge omc-library-session-badge-reset ${badge.className}`}
                                      title="点击恢复为待跑"
                                      disabled={isRunLive}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void props.onResetSessionCaseToPending?.(
                                          item.caseId,
                                        );
                                      }}
                                    >
                                      {badge.label}
                                    </button>
                                  );
                                }
                                return (
                                  <span
                                    className={`omc-phase-badge omc-library-session-badge ${badge.className}`}
                                    title={`Session: ${st}`}
                                  >
                                    {badge.label}
                                  </span>
                                );
                              })()}
                              <span
                                className={`omc-phase-badge phase-${
                                  item.hasCompiled ? 'completed' : 'idle'
                                }`}
                              >
                                {item.hasCompiled ? '已编译' : '未编译'}
                              </span>
                              {item.priority && (
                                <span className="omc-muted">
                                  {item.priority}
                                </span>
                              )}
                            </div>
                            {item.path?.length ? (
                              <p className="omc-muted omc-instruction-preview">
                                {item.path.join(' / ')}
                              </p>
                            ) : null}
                          </div>
                          <div
                            className="omc-library-case-actions"
                            onPointerDown={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              className="omc-btn omc-library-compile-btn"
                              disabled={busy}
                              title="切步 + LLM 编译并落盘"
                              onClick={(e) => {
                                e.stopPropagation();
                                void props.onCompileCase(item.caseId);
                              }}
                            >
                              {props.compileProgress?.caseId === item.caseId &&
                              props.compileProgress.status === 'running'
                                ? props.compileProgress.total > 0
                                  ? `编译中 ${props.compileProgress.completedCount}/${props.compileProgress.total}`
                                  : '编译中…'
                                : '编译'}
                            </button>
                            {props.onRunCase && (
                              <button
                                type="button"
                                className="omc-btn omc-library-run-btn"
                                disabled={busy}
                                title={
                                  item.hasCompiled
                                    ? '运行本用例全部 Instruction'
                                    : '先编译再运行'
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void props.onRunCase?.(item.caseId);
                                }}
                              >
                                <PlayCircleOutlined />
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })
                  )}
                </ol>
                <div className="omc-library-case-preview">
                  {!props.selectedId ? (
                    <p className="omc-muted">选择左侧用例查看 JSON</p>
                  ) : props.detail &&
                    props.detail.caseId === props.selectedId ? (
                    <>
                      <h5 className="omc-library-case-preview-title">
                        {props.detail.title}
                      </h5>
                      <pre className="omc-json omc-library-case-json">
                        {JSON.stringify(
                          props.detail.sourceFields ?? {
                            用例标题: props.detail.title,
                            前提条件: props.detail.preconditions ?? '',
                            操作步骤: props.detail.stepsText,
                            预期结果: props.detail.expectedText,
                            用例等级: props.detail.priority ?? '',
                            目录: props.detail.path ?? [],
                          },
                          null,
                          2,
                        )}
                      </pre>
                    </>
                  ) : (
                    <p className="omc-muted">加载中…</p>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* 3. 编译后的 Instruction 列表 */}
          {!props.activeLibraryReport && (
            <section className="omc-case-library-block">
              <header className="omc-case-library-block-head">
                <h4 className="omc-case-library-block-title">Instructions</h4>
                <div className="omc-case-library-block-actions">
                  <AgentStatusBar
                    variant="inline"
                    agentOk={props.agentOk ?? null}
                    agentHealth={props.agentHealth ?? null}
                    activeInstructionId={props.activeInstructionId}
                    loading={props.agentLoading}
                    onStop={props.onStop}
                  />
                  {props.onSaveInstructions && (
                    <button
                      type="button"
                      className="omc-btn"
                      disabled={
                        instructionListBusy ||
                        props.autoSaving === true ||
                        !props.selectedId
                      }
                      title="手动保存当前 Instruction 到用例库（双击编辑退出、增删会自动保存）"
                      onClick={() => void props.onSaveInstructions?.()}
                    >
                      {props.autoSaving ? '保存中…' : '保存'}
                    </button>
                  )}
                  {props.autoSaving && (
                    <span className="omc-muted omc-instruction-auto-save">
                      自动保存中…
                    </span>
                  )}
                </div>
              </header>
              {props.compileProgress &&
                props.compileProgress.caseId === props.selectedId && (
                  <div
                    className={`omc-compile-progress omc-compile-progress-${props.compileProgress.status}`}
                    role="status"
                  >
                    <div className="omc-compile-progress-head">
                      <strong>
                        {props.compileProgress.status === 'running'
                          ? '正在编译'
                          : props.compileProgress.status === 'done'
                            ? '编译完成'
                            : '编译失败'}
                      </strong>
                      {props.compileProgress.total > 0 && (
                        <span className="omc-compile-progress-count">
                          {props.compileProgress.completedCount}/
                          {props.compileProgress.total}
                        </span>
                      )}
                    </div>
                    {props.compileProgress.total > 0 && (
                      <div
                        className="omc-compile-progress-bar"
                        aria-hidden
                      >
                        <div
                          className="omc-compile-progress-bar-fill"
                          style={{
                            width: `${Math.min(
                              100,
                              (props.compileProgress.completedCount /
                                props.compileProgress.total) *
                                100,
                            )}%`,
                          }}
                        />
                      </div>
                    )}
                    <p className="omc-compile-progress-msg">
                      {props.compileProgress.status === 'running' &&
                      props.compileProgress.stepText
                        ? `第 ${(props.compileProgress.index ?? 0) + 1} 步：${props.compileProgress.stepText}`
                        : props.compileProgress.message}
                    </p>
                  </div>
                )}
              <InstructionFormattedList
                instructions={props.instructions}
                selectedTitle={selectedTitle}
                loading={instructionListBusy}
                activeInstructionId={props.activeInstructionId}
                onRunInstruction={props.onRunInstruction}
                onUpdateInstruction={props.onUpdateInstruction}
                onInsertInstruction={props.onInsertInstruction}
                onRemoveInstruction={props.onRemoveInstruction}
                onReviewEvidence={props.onReviewEvidence}
                emptyHint={
                  props.compileProgress?.status === 'running' &&
                  props.compileProgress.caseId === props.selectedId
                    ? '编译进行中，完成后的步骤会逐条出现在这里…'
                    : props.selectedId
                      ? '尚未编译 — 点用例右侧「编译」，或手动添加 Instruction'
                      : '选择用例后查看编译结果'
                }
              />
            </section>
          )}
        </>
      )}
    </section>
  );
}
