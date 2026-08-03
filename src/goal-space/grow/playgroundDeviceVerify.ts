/**
 * DeviceVerifyPort 适配：Playground act / executor freeform + 截图。
 * @deprecated 产品路径见 v3 §4.4.2：后端 DeviceSettleWorker；
 * FE 在 `deviceWorker: true` 时不再调用本模块。仅 `GOAL_SPACE_DEVICE_WORKER=0` 兼容保留。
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

      try {
        const failures: string[] = [];
        for (const cmd of commands) {
          const fr = deps.runPlaygroundAct
            ? await deps.runPlaygroundAct(cmd, {
                maxActions: 1,
                actionKind: 'walk',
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
