/**
 * 前端视图模型（自包含，不依赖 vitest-all-platforms-demo）。
 *
 * 与后端 CaseRun / Agent / Executor 契约对齐；
 * 部分字段为 UI 兼容层（旧 OrchestratorSession 形状），便于面板少改。
 */

/** 用例摘要（对齐 GET /api/cases） */
export interface CaseSummary {
  caseId: string;
  title: string;
  priority: string;
  stepCount: number;
}

/** 用例步骤（对齐 CaseDefinition.steps，content ≡ intent） */
export interface CaseStepView {
  order: number;
  content: string;
  stepId?: string;
}

/** UI 运行模式（阶段一后端 CaseRun 无此字段；前端本地保存） */
export type RunMode = 'auto' | 'step' | 'paused' | 'manual' | 'vitest';

/**
 * 会话视图 —— 由 CaseRun 映射而来。
 * 面板仍读 sessionId / stepCursor / awaitingApproval 等字段。
 */
export interface OrchestratorSession {
  /** 对应 CaseRun.runId */
  sessionId: string;
  caseId?: string;
  currentStepId?: string;
  stepCursor: number;
  runMode: RunMode;
  status: 'idle' | 'running' | 'paused' | 'step_pending' | 'completed' | 'failed';
  awaitingApproval: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 步骤上下文条目（阶段一后端无 Context；UI 用空结构占位） */
export interface StepContextEntry {
  tags?: string[];
  note?: string;
  promptOverrides?: Record<string, string>;
  artifacts?: Record<string, string>;
  snapshots?: Record<string, Record<string, unknown>>;
  verdict?: 'passed' | 'failed' | 'skipped' | 'pending';
  lastRunAt?: string;
}

/** Case 静态上下文占位（阶段一不接入后端） */
export interface CaseStaticContext {
  version: '0.1';
  caseId: string;
  updatedAt?: string;
  brainHints?: string[];
  steps?: Record<string, StepContextEntry>;
}

/** TestLoop 状态面板用（由 InstructionResult / CaseRun 粗映射） */
export interface TestLoopStatus {
  phase?: string;
  reason?: string;
  verdict?: string;
  sessionId?: string;
  caseId?: string;
  stepOrder?: number;
  stepId?: string;
  prompt?: string;
  preSnapshot?: Record<string, unknown>;
  postSnapshot?: Record<string, unknown>;
  act?: unknown;
  judge?: { pass?: boolean; reason?: string };
}

/** 后端 CaseRun（与 mobile-test-backend domain-case 对齐） */
export interface CaseRunDto {
  runId: string;
  caseId: string;
  stepCursor: number;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'aborted';
  stepResults: Array<{
    stepId: string;
    order: number;
    verdict: 'passed' | 'failed' | 'skipped' | 'pending';
    episodeId?: string;
    satisfied?: boolean;
    reason?: string;
    finishedAt?: string;
    attempts?: number;
  }>;
  activeEpisodeId?: string;
  createdAt: string;
  updatedAt: string;
}

/** 后端 InstructionResult */
export interface InstructionResultDto {
  episodeId: string;
  instructionId: string;
  satisfied: boolean;
  reason: string;
  status: 'completed' | 'failed' | 'aborted' | 'timeout';
  turns: unknown[];
  visualEvidence?: VisualEvidenceDto;
  finishedAt: string;
}

export interface VisualEvidenceRegionDto {
  id: string;
  label: string;
  phrase: string;
  locateOk: boolean;
  role?: string;
  rectPx?: { left: number; top: number; width: number; height: number };
}

export interface VisualEvidenceDto {
  evidenceId: string;
  episodeId: string;
  instructionId: string;
  annotated?: { dataUrl?: string; width?: number; height?: number };
  screenshot?: { dataUrl?: string };
  regions: VisualEvidenceRegionDto[];
  judgeSatisfied?: boolean;
}

export interface StoredVisualEvidenceDto {
  evidenceId: string;
  createdAt: string;
  review: {
    status: 'pending' | 'approved' | 'rejected';
    reviewedAt?: string;
    reviewer?: string;
    note?: string;
  };
  validation?: {
    status: 'awaiting_successor' | 'true_positive' | 'false_positive';
    successorInstructionId?: string;
    validatedAt?: string;
    note?: string;
  };
  assets: {
    screenshotDataUrl?: string;
    annotatedDataUrl?: string;
    imageHttpUrl?: string;
    localPath?: string;
    fileUrl?: string;
    width?: number;
    height?: number;
  };
  regions: Array<{
    id: string;
    label: string;
    phrase: string;
    role: string;
    locateOk: boolean;
  }>;
  textEvidence?: string;
  judgeReason?: string;
}

export interface ExpectationEvidenceBindingDto {
  expectationSnapshot: string;
  golden?: StoredVisualEvidenceDto;
  candidate?: StoredVisualEvidenceDto;
  history?: StoredVisualEvidenceDto[];
}

/** 上一步 Golden → 本步 PreCondition 视觉参考 */
export interface PreconditionEvidenceBindingDto {
  sourceInstructionId: string;
  sourceExpectationSnapshot?: string;
  golden: StoredVisualEvidenceDto;
}


/** GET /api/agent/health */
export interface AgentHealthDto {
  ok: boolean;
  url?: string;
  service?: string;
  llmReachable?: boolean;
  openCodeUrl?: string;
  openCodeVersion?: string;
  message?: string;
}

/**
 * Agent 工作区中的一条 Instruction（已从 Case 编译导入）。
 * Agent 域只认 Instruction；label / source 仅供 UI 展示。
 */
export interface AgentInstructionEntry {
  instruction: InstructionDto;
  /** UI 标签，如「#2 打开设置」——非 Agent 语义 */
  label: string;
  /** 导入来源说明（case 编译 / JSON），非 Agent 语义 */
  sourceHint?: string;
}

/** DataConnector 外部用例库 */
export interface ConnectedCaseSummaryDto {
  caseId: string;
  title: string;
  path?: string[];
  priority?: string;
  hasCompiled: boolean;
  hasSpaceBindings?: boolean;
  boundSpaceId?: string;
}

export interface ConnectedCaseOutlineDto {
  caseId: string;
  title: string;
  path?: string[];
  preconditions?: string;
  stepsPreview?: string;
  expectedPreview?: string;
  priority?: string;
  hasCompiled: boolean;
  instructionCount?: number;
  hasSpaceBindings?: boolean;
  boundSpaceId?: string;
}

export interface ConnectedCaseDetailDto {
  caseId: string;
  title: string;
  path?: string[];
  preconditions?: string;
  stepsText: string;
  expectedText: string;
  priority?: string;
  hasCompiled: boolean;
  hasSpaceBindings?: boolean;
  boundSpaceId?: string;
  /** 业务源原始列名字段 */
  sourceFields?: Record<string, string>;
  compileInput: {
    caseText: string;
    metadata?: Record<string, unknown>;
  };
}

export interface ConnectedCompiledBundleDto {
  caseId: string;
  instructions: InstructionDto[];
  compiledAt?: string;
  sourceTag?: string;
}

/** Space 生长回传的 featureBindings（用例库 sidecar） */
export interface CaseSpaceBindingsRecordDto {
  caseId: string;
  spaceId: string;
  runId: string;
  featureBindings: Array<{
    caseId: string;
    feature: string;
    kind?: string;
    ref:
      | { type: 'state'; stateId: string }
      | { type: 'edge'; edgeId: string };
    evidence?: string;
  }>;
  producedAt: string;
  compiled?: unknown;
}

export interface CaseSpaceBindingsExportDto {
  spaceId: string;
  runId: string;
  caseId?: string;
  featureBindings: CaseSpaceBindingsRecordDto['featureBindings'];
  compiled?: unknown;
  producedAt: string;
}

/** Midscene TestStatus */
export type MidsceneTestStatus =
  | 'passed'
  | 'failed'
  | 'timedOut'
  | 'skipped'
  | 'interrupted';

export interface LibraryInstructionRunSummaryDto {
  instructionId: string;
  label?: string;
  /** Instruction.actions 原文 */
  action?: string;
  /** Instruction.expectation 原文 */
  expectation?: string;
  /** 实际发给 Executor / Midscene 的自然语言命令 */
  executorCommands?: string[];
  satisfied: boolean;
  status: string;
  reason?: string;
  durationMs?: number;
  /** 步骤结束截图（data URL），写入 Midscene dump.recorder */
  screenshotDataUrl?: string;
}

export interface LibraryCaseRunResultInputDto {
  caseId: string;
  title: string;
  path?: string[];
  priority?: string;
  sourceFields?: Record<string, string>;
  status: MidsceneTestStatus;
  durationMs: number;
  reason?: string;
  instructionResults?: LibraryInstructionRunSummaryDto[];
}

export interface LibraryRunReportSummaryDto {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  interrupted: number;
  timedOut: number;
}

export interface LibraryRunReportSummaryItemDto {
  reportId: string;
  createdAt: string;
  finishedAt?: string;
  groupName: string;
  groupDescription?: string;
  summary: LibraryRunReportSummaryDto;
  htmlPath?: string;
  writtenBackAt?: string;
}

export interface LibraryCaseRunResultDto extends LibraryCaseRunResultInputDto {
  dump?: unknown;
  attributes?: {
    playwright_test_id: string;
    playwright_test_title: string;
    playwright_test_description: string;
    playwright_test_status: MidsceneTestStatus;
    playwright_test_duration: number;
  };
}

export interface LibraryRunReportDto {
  reportId: string;
  createdAt: string;
  finishedAt?: string;
  groupName: string;
  groupDescription?: string;
  sdkVersion: string;
  deviceType?: string;
  htmlPath?: string;
  dumpPath?: string;
  artifactsPath?: string;
  cases: LibraryCaseRunResultDto[];
  summary: LibraryRunReportSummaryDto;
  writtenBackAt?: string;
}

export interface LibraryRunReportWritebackResponseDto {
  reportId: string;
  updatedCaseIds: string[];
  csvPath: string;
  writtenBackAt: string;
}

/** 用例库 Run Session */
export type LibraryRunSessionStatusDto =
  | 'running'
  | 'paused'
  | 'completed'
  | 'terminated';

export type LibraryRunSessionCaseStatusDto =
  | 'pending'
  | 'running'
  | 'passed'
  | 'failed'
  | 'interrupted';

export interface LibraryRunSessionCaseItemDto {
  caseId: string;
  title: string;
  status: LibraryRunSessionCaseStatusDto;
  result?: LibraryCaseRunResultDto;
}

export interface LibraryRunSessionDto {
  sessionId: string;
  status: LibraryRunSessionStatusDto;
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
  groupName: string;
  groupDescription?: string;
  caseIds: string[];
  cases: LibraryRunSessionCaseItemDto[];
  cursorCaseId?: string;
  reportId?: string;
  artifactsPath?: string;
  /** 跨 Case Runtime Trail */
  runtimeTrail?: RuntimeTrailDto;
}

export interface RuntimeTrailLocusDto {
  id: string;
  label: string;
  aliases: string[];
  source: string;
  updatedAt: string;
}

export interface RuntimeTrailDto {
  stack: RuntimeTrailLocusDto[];
  cursorId: string | null;
  edges: Array<{
    fromId: string;
    toId: string;
    actionSummary?: string;
    instructionId?: string;
    at: string;
  }>;
  dirty?: boolean;
  updatedAt: string;
}

export interface LibraryRunSessionSummaryItemDto {
  sessionId: string;
  status: LibraryRunSessionStatusDto;
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
  groupName: string;
  caseCount: number;
  completedCount: number;
  summary: LibraryRunReportSummaryDto;
  reportId?: string;
  artifactsPath?: string;
}

/** 业务库 LLM 编译进度（NDJSON） */
export type CompileProgressEventDto =
  | {
      type: 'start';
      caseId: string;
      total: number;
      steps: Array<{ order: number; stepId: string; text: string }>;
    }
  | {
      type: 'step_start';
      caseId: string;
      index: number;
      total: number;
      stepOrder: number;
      stepId: string;
      stepText: string;
    }
  | {
      type: 'step_done';
      caseId: string;
      index: number;
      total: number;
      stepOrder: number;
      instruction: InstructionDto;
    }
  | {
      type: 'done';
      caseId: string;
      bundle: ConnectedCompiledBundleDto;
    }
  | {
      type: 'error';
      caseId?: string;
      code?: string;
      message: string;
      index?: number;
      total?: number;
      stepOrder?: number;
    };

export interface CompileProgressState {
  caseId: string;
  total: number;
  /** 0-based index of current/last step */
  index: number;
  stepOrder?: number;
  stepText?: string;
  status: 'running' | 'done' | 'error';
  message?: string;
  completedCount: number;
}

export interface ConnectorStatusDto {
  connected: boolean;
  source: { sourceId: string; displayName: string } | null;
}

/** 单条 Instruction 的 Agent 运行态 */
export type AgentInstructionRunStatus =
  | 'idle'
  | 'running'
  | 'completed'
  | 'failed'
  | 'aborted';

export interface AgentInstructionRunState {
  instructionId: string;
  status: AgentInstructionRunStatus;
  result?: InstructionResultDto;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
}

/** Agent Loop SSE 事件（与 backend AgentLoopEvent 对齐：plan ⇄ act） */
export type AgentLoopEventType =
  | 'episode.started'
  | 'turn.user'
  | 'turn.thinking'
  | 'turn.plan'
  | 'turn.playground_run'
  | 'turn.tool_result'
  | 'turn.visual_evidence'
  | 'episode.completed'
  | 'episode.failed'
  | 'episode.aborted';

export type PlanStrategyDto =
  | 'act'
  | 'recovery'
  | 'pass'
  | 'fail'
  | 'illegal';

export interface AgentLoopEventDto {
  type: AgentLoopEventType | string;
  at: string;
  streamId?: string;
  episodeId: string;
  instructionId: string;
  round?: number;
  expectationPreview?: string;
  /** turn.user / turn.thinking */
  phase?: 'plan' | 'started' | 'delta' | 'ended';
  text?: string;
  /** turn.thinking */
  thinkingId?: string;
  /** turn.plan */
  strategy?: PlanStrategyDto;
  command?: string;
  actionKind?: string;
  maxActions?: number;
  evidence?: string;
  /** turn.playground_run */
  requestId?: string;
  /** turn.tool_result */
  ok?: boolean;
  durationMs?: number;
  error?: string;
  resultPreview?: string;
  /** episode.completed / failed / aborted */
  satisfied?: boolean;
  reason?: string;
  /** turn.visual_evidence */
  evidenceId?: string;
  annotatedDataUrl?: string;
  screenshotDataUrl?: string;
  localPath?: string;
  fileUrl?: string;
  imageHttpUrl?: string;
  regions?: VisualEvidenceRegionDto[];
  /** Plan pass 时为 true */
  planPassed?: boolean;
  bindAsCandidate?: boolean;
  bindAsGolden?: boolean;
  raw?: unknown;
}

/** Playground / 编排对话气泡（含 Agent SSE） */
export interface AgentChatMessage {
  id: string;
  role: 'user' | 'system' | 'agent' | 'tool' | 'thinking';
  text: string;
  at: string;
  eventType?: string;
  streamId?: string;
  verdict?: string;
  /** 超长消息默认折叠 */
  collapsedByDefault?: boolean;
  /** turn.thinking：同轮增量共用 */
  thinkingId?: string;
  /** turn.thinking：流式中 true → 展开；结束后 false → 自动折叠 */
  thinkingStreaming?: boolean;
  /** Visual Evidence 标注图（内联 data URL） */
  imageUrl?: string;
  /** Visual Evidence 本地文件路径 / file:// */
  fileUrl?: string;
  localPath?: string;
}

/** 后端 CaseDefinition */
export interface CaseDefinitionDto {
  caseId: string;
  title: string;
  preconditions?: string;
  steps: Array<{ stepId: string; order: number; intent: string }>;
  expected: string[];
  priority: string;
  categories: string[];
}

/** 编译产出的 Instruction（对齐 domain-agent） */
export interface InstructionDto {
  instructionId: string;
  expectation: string | unknown;
  preconditions?: string | unknown;
  actions?: string[];
  hints?: string[];
  tools?: unknown;
  timeoutMs?: number;
  metadata?: Record<string, unknown>;
}

/** POST /api/cases/:caseId/compile 单项 */
export interface CompileCaseItemDto {
  step: { stepId: string; order: number; intent: string };
  instruction: InstructionDto;
}

export interface CompileCaseResponseDto {
  caseId: string;
  items: CompileCaseItemDto[];
}
