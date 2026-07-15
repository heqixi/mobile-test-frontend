/**
 * Agent service 客户端（:4100）。
 * 阶段一仅健康探测；Instruction Loop 由 Case step 间接触发。
 */

import { AGENT_BASE } from '../config.js';
import { createApi } from '../http.js';

const agent = createApi(AGENT_BASE);

export const agentClient = {
  base: AGENT_BASE,

  health: async () => {
    try {
      const h = await agent<{ ok: boolean }>('/api/agent/health');
      return { ok: h.ok === true, url: AGENT_BASE };
    } catch {
      return { ok: false, url: AGENT_BASE };
    }
  },
};
