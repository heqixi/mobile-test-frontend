import type {
  CaseRunDto,
  InstructionResultDto,
  OrchestratorSession,
  TestLoopStatus,
} from '../types/console.js';

/** Case step 驱动后的统一返回（面板 / hook 共用） */
export interface StepResult {
  session: OrchestratorSession;
  /** 完整 CaseRun（账本可视化） */
  run: CaseRunDto;
  mtpResult: unknown;
  instructionResult?: InstructionResultDto;
  verdict?: string;
  testLoopStatus?: TestLoopStatus;
}
