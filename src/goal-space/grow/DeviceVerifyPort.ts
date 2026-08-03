/**
 * 真机验证端口：midscene → SampleVerifyObservation（V3：kind=walk）
 */

export type DeviceVerifyKind = 'walk';

export type DeviceVerifyRequest = {
  kind: DeviceVerifyKind;
  commands: string[];
  /** 无命令时仅截图观察 */
  observeOnly?: boolean;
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
  captureLiveScreen: () => Promise<
    { screenshotBase64: string; capturedAt: string } | undefined
  >;
};
