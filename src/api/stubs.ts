/**
 * 阶段一未迁入后端的占位 API（Context / Vitest / artifacts）。
 */

import type { TestLoopStatus } from '../types/console.js';
import { emptyContext } from './case/mappers.js';
import { caseClient } from './case/client.js';

export const stubClient = {
  getTestLoopStatus: async () => ({
    status: {
      phase: 'idle',
      reason: '阶段一由 step 结果回写；无独立 testloop store',
    } satisfies TestLoopStatus,
  }),

  listArtifacts: async (caseId: string) => ({
    caseId,
    files: [] as string[],
  }),

  getContext: async (caseId: string) => ({
    context: emptyContext(caseId),
  }),

  annotate: async (
    _sessionId: string,
    caseId: string,
    _stepId: string,
    _tags?: string[],
    _note?: string,
  ) => ({
    context: emptyContext(caseId),
  }),

  injectPrompt: async (sessionId: string) => {
    const { session } = await caseClient.getSession(sessionId);
    return { session };
  },

  getVitestStatus: async () => ({
    vitest: {
      running: false,
      output: 'Vitest 面板：未迁入 mobile-test-backend（阶段一）',
    },
  }),

  runVitest: async () => {
    throw new Error('Vitest 运行未迁入 mobile-test-backend（阶段一）');
  },

  listVitestReports: async () => ({
    reports: [] as Array<{ name: string; path: string; mtime: number }>,
  }),

  getRegression: async (_caseId: string) => ({
    regression: [] as Array<{
      stepId: string;
      phase: string;
      changed: boolean;
      fields: string[];
    }>,
  }),
};
