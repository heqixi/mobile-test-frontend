/**
 * 聚合健康：Case + Agent + Executor + Playground 侧车。
 */

import { agentClient } from './agent/client.js';
import { caseClient } from './case/client.js';
import { executorClient } from './executor/client.js';

async function probePlayground(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/status`, {
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export const healthClient = {
  /**
   * 以 Executor 为主；Case / Agent 可选。
   */
  health: async () => {
    const [agent, caseHealth, executor] = await Promise.all([
      agentClient.health(),
      caseClient.health(),
      executorClient.health(),
    ]);

    let playgroundUrl =
      executor.playground?.url ?? 'http://127.0.0.1:5800';
    let playgroundOk = executor.playground?.ok === true;
    let scrcpyUrl = executor.scrcpy?.url ?? 'http://127.0.0.1:5700';
    let scrcpyOk = executor.scrcpy?.ok === true;

    if (!playgroundOk && playgroundUrl) {
      playgroundOk = await probePlayground(playgroundUrl);
    }

    return {
      status:
        executor.ok || agent.ok || caseHealth.ok ? 'ok' : 'degraded',
      agent,
      case: caseHealth,
      executor: {
        ok: executor.ok,
        url: executor.url,
        deviceId: executor.deviceId,
      },
      playground: {
        ok: playgroundOk,
        url: playgroundUrl,
        scrcpyUrl: scrcpyOk ? scrcpyUrl : undefined,
      },
      scrcpy: {
        ok: scrcpyOk,
        url: scrcpyUrl,
      },
    };
  },

  getPlaygroundHealth: async () => {
    const health = await healthClient.health();
    const playgroundUrl =
      health.playground?.url ?? 'http://127.0.0.1:5800';
    const ok = await probePlayground(playgroundUrl);
    return {
      playground: {
        ok,
        url: playgroundUrl,
        scrcpyUrl: health.scrcpy?.url,
        detail: ok ? 'reachable' : 'unreachable',
      },
      embedUrl: playgroundUrl,
    };
  },
};
