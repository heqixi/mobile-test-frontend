/**
 * 后端服务 base URL（env 可覆盖）。
 */

function envUrl(
  browserKey:
    | 'PUBLIC_AGENT_URL'
    | 'PUBLIC_CASE_URL'
    | 'PUBLIC_EXECUTOR_URL'
    | 'PUBLIC_LIBRARY_URL',
  nodeKey: string,
  fallback: string,
): string {
  if (typeof window !== 'undefined') {
    const v = (import.meta as ImportMeta & { env?: Record<string, string> }).env?.[
      browserKey
    ];
    return v || fallback;
  }
  return process.env[nodeKey] ?? fallback;
}

export const AGENT_BASE = envUrl(
  'PUBLIC_AGENT_URL',
  'AGENT_URL',
  'http://127.0.0.1:4100',
);

export const CASE_BASE = envUrl(
  'PUBLIC_CASE_URL',
  'CASE_URL',
  'http://127.0.0.1:4102',
);

/** 独立业务用例库服务（Cowork CSV 等） */
export const LIBRARY_BASE = envUrl(
  'PUBLIC_LIBRARY_URL',
  'LIBRARY_URL',
  'http://127.0.0.1:4103',
);

export const EXECUTOR_BASE = envUrl(
  'PUBLIC_EXECUTOR_URL',
  'EXECUTOR_URL',
  'http://127.0.0.1:4098',
);

/** Goal Space 服务（交互式采样 / Agent 按需检索） */
export const GOAL_SPACE_BASE =
  (typeof window !== 'undefined' &&
    (import.meta as ImportMeta & { env?: Record<string, string> }).env
      ?.PUBLIC_GOAL_SPACE_URL) ||
  (typeof process !== 'undefined' && process.env?.GOAL_SPACE_URL) ||
  'http://127.0.0.1:4104';

