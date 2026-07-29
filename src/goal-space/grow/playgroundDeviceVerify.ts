/**
 * DeviceVerifyPort 适配：Playground act / executor freeform + 截图。
 */

import type {
  DeviceVerifyPort,
  DeviceVerifyRequest,
  DeviceVerifyResult,
} from './DeviceVerifyPort.js';

export type PlaygroundDeviceVerifyDeps = {
  runPlaygroundAct?: (
    command: string,
    opts?: { maxActions?: number; actionKind?: string },
  ) => Promise<{ ok: boolean; error?: string; durationMs?: number }>;
  freeformExecute: (
    command: string,
    opts?: { maxActions?: number },
  ) => Promise<{ ok: boolean; error?: string }>;
  getDeviceScreenshot: () => Promise<{
    dataUrl?: string | null;
    capturedAt?: string;
  }>;
};

export function createPlaygroundDeviceVerify(
  deps: PlaygroundDeviceVerifyDeps,
): DeviceVerifyPort {
  const captureLiveScreen = async () => {
    const shot = await deps.getDeviceScreenshot();
    if (!shot.dataUrl) return undefined;
    return {
      screenshotBase64: shot.dataUrl,
      capturedAt: shot.capturedAt ?? new Date().toISOString(),
    };
  };

  return {
    captureLiveScreen,
    async execute(req: DeviceVerifyRequest): Promise<DeviceVerifyResult> {
      const { kind, commands } = req;
      const liveBefore = await captureLiveScreen();

      if (!commands.length) {
        if (kind === 'explore') {
          return {
            observation: {
              result: 'device_error',
              evidence: 'explore missing midsceneCommands',
            },
            liveScreen: liveBefore,
          };
        }
        // extend/merge observe-only
        return {
          observation: {
            result: liveBefore?.screenshotBase64 ? 'path_ok' : 'device_error',
            evidence: liveBefore?.screenshotBase64
              ? `${kind} observe-only (no midscene); screen attached`
              : `${kind} missing midscene and no screenshot`,
            committedDelta: req.committedDelta,
          },
          liveScreen: liveBefore,
        };
      }

      const prompt = commands.join('\n');
      const maxActions = Math.min(6, commands.length + 2);
      try {
        // 原子命令：逐条 aiAct（每条 maxActions=1），避免把多步糊成一条长 prompt
        const failures: string[] = [];
        for (const cmd of commands) {
          const fr = deps.runPlaygroundAct
            ? await deps.runPlaygroundAct(cmd, {
                maxActions: 1,
                actionKind: kind === 'explore' ? 'explore' : 'verify',
              })
            : await deps.freeformExecute(cmd, { maxActions: 1 });
          if (!fr.ok) {
            failures.push(fr.error ?? cmd);
            break;
          }
        }
        const after = await captureLiveScreen();
        const ok = failures.length === 0;
        return {
          observation: {
            result: ok ? 'path_ok' : 'path_fail',
            evidence: ok
              ? `${kind} ok: ${commands.join(' | ')}`
              : `${kind} fail: ${failures.join(' | ') || 'act failed'}`,
          },
          liveScreen: after ?? liveBefore,
        };
      } catch (e) {
        return {
          observation: {
            result: 'device_error',
            evidence: e instanceof Error ? e.message : String(e),
          },
          liveScreen: liveBefore,
        };
      }
    },
  };
}
