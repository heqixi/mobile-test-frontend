/**
 * API 入口：按需从子模块导入（勿再聚合门面）。
 *
 * @example
 * import { caseClient } from '../api/case/client';
 * import { executorClient } from '../api/executor/client';
 * import { healthClient } from '../api/health';
 */

export type { StepResult } from './types.js';
export { AGENT_BASE, CASE_BASE, EXECUTOR_BASE } from './config.js';
export { caseClient } from './case/client.js';
export { caseRunToSession } from './case/mappers.js';
export { executorClient } from './executor/client.js';
export { agentClient } from './agent/client.js';
export { healthClient } from './health.js';
export { stubClient } from './stubs.js';
