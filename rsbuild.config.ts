import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@rsbuild/core';
import { pluginNodePolyfill } from '@rsbuild/plugin-node-polyfill';
import { pluginReact } from '@rsbuild/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sharedAsyncHooks = path.resolve(
  __dirname,
  'node_modules/@midscene/shared/dist/es/polyfills/async-hooks.mjs',
);
const playgroundBrowser = path.resolve(
  __dirname,
  'node_modules/@midscene/playground/dist/es/index.browser.mjs',
);
const midsceneWebStatic = path.resolve(
  __dirname,
  'node_modules/@midscene/web/dist/es/static/index.mjs',
);
const reactPath = path.resolve(__dirname, 'node_modules/react');
const reactDomPath = path.resolve(__dirname, 'node_modules/react-dom');

/**
 * 对接 mobile-test-backend：
 * - PUBLIC_AGENT_URL    默认 http://127.0.0.1:4100
 * - PUBLIC_EXECUTOR_URL 默认 http://127.0.0.1:4098
 */
export default defineConfig({
  html: {
    template: './index.html',
  },
  source: {
    entry: {
      index: './src/index.tsx',
    },
    define: {
      'import.meta.env.PUBLIC_AGENT_URL': JSON.stringify(
        process.env.PUBLIC_AGENT_URL ?? 'http://127.0.0.1:4100',
      ),
      'import.meta.env.PUBLIC_EXECUTOR_URL': JSON.stringify(
        process.env.PUBLIC_EXECUTOR_URL ?? 'http://127.0.0.1:4098',
      ),
      // 兼容旧代码若仍读 PUBLIC_CONSOLE_URL
      'import.meta.env.PUBLIC_CONSOLE_URL': JSON.stringify(
        process.env.PUBLIC_AGENT_URL ??
          process.env.PUBLIC_CONSOLE_URL ??
          'http://127.0.0.1:4100',
      ),
    },
  },
  resolve: {
    alias: {
      '@midscene/playground$': playgroundBrowser,
      // 本地 visualizer 依赖 @midscene/web/static；仓库无 packages/web，用前端 node_modules 回退
      '@midscene/web/static': midsceneWebStatic,
      // 避免本地 midscene 的 React 与前端 React 双实例
      react: reactPath,
      'react-dom': reactDomPath,
      async_hooks: sharedAsyncHooks,
      'node:async_hooks': sharedAsyncHooks,
    },
  },
  output: {
    externals: ['sharp'],
  },
  server: {
    port: Number(process.env.CONSOLE_UI_PORT ?? 4101),
    open: true,
  },
  tools: {
    rspack: {
      ignoreWarnings: [
        /Critical dependency/,
        /Can't resolve ['"]sharp['"]/,
        /Failed to parse source map/,
      ],
    },
  },
  plugins: [pluginReact(), pluginNodePolyfill()],
});
