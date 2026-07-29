/**
 * 真机验证端口：midscene → SampleVerifyObservation（无 UI / 无 draft）。
 */

export type DeviceVerifyKind = 'explore' | 'extend' | 'merge';

export type DeviceVerifyRequest = {
  kind: DeviceVerifyKind;
  commands: string[];
  /** 无命令时仅截图观察（extend/merge） */
  observeOnly?: boolean;
  /** observe-only 时回传给后端的 delta */
  committedDelta?: unknown;
};

export type SampleVerifyObservation = {
  result: string;
  evidence: string;
  arrived?: { keyframeId?: string; stateId?: string };
  committedDelta?: unknown;
};

export type DeviceVerifyResult = {
  observation: SampleVerifyObservation;
  liveScreen?: { screenshotBase64: string; capturedAt: string };
};

export type DeviceVerifyPort = {
  execute: (req: DeviceVerifyRequest) => Promise<DeviceVerifyResult>;
  /** 当前屏截图（propose Obs） */
  captureLiveScreen: () => Promise<
    { screenshotBase64: string; capturedAt: string } | undefined
  >;
};
