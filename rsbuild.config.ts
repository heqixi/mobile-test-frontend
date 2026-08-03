import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@rsbuild/core';
import { pluginNodePolyfill } from '@rsbuild/plugin-node-polyfill';
import { pluginReact } from '@rsbuild/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendNodeModules = path.resolve(__dirname, 'node_modules');

const sharedAsyncHooks = path.resolve(
  frontendNodeModules,
  '@midscene/shared/dist/es/polyfills/async-hooks.mjs',
);
const playgroundBrowser = path.resolve(
  frontendNodeModules,
  '@midscene/playground/dist/es/index.browser.mjs',
);
const midsceneWebStatic = path.resolve(
  frontendNodeModules,
  '@midscene/web/dist/es/static/index.mjs',
);

/** Vendor Midscene lives outside this package; force shared deps onto FE node_modules. */
const vendorSharedAliases: Record<string, string> = {
  react: path.resolve(frontendNodeModules, 'react'),
  'react-dom': path.resolve(frontendNodeModules, 'react-dom'),
  'react/jsx-runtime': path.resolve(
    frontendNodeModules,
    'react/jsx-runtime.js',
  ),
  'react/jsx-dev-runtime': path.resolve(
    frontendNodeModules,
    'react/jsx-dev-runtime.js',
  ),
  antd: path.resolve(frontendNodeModules, 'antd'),
  '@ant-design/icons': path.resolve(frontendNodeModules, '@ant-design/icons'),
  dayjs: path.resolve(frontendNodeModules, 'dayjs'),
  zustand: path.resolve(frontendNodeModules, 'zustand'),
  buffer: path.resolve(frontendNodeModules, 'buffer'),
};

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
      '@midscene/web/static': midsceneWebStatic,
      ...vendorSharedAliases,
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
    proxy: {
      // 关键帧 <img>/fetch 同源回退；主客户端仍直连 PUBLIC_GOAL_SPACE_URL / :4104
      '/api/goal-space': {
        target: process.env.PUBLIC_GOAL_SPACE_URL ?? 'http://127.0.0.1:4104',
        changeOrigin: true,
      },
    },
  },
  tools: {
    rspack: (config) => {
      config.resolve ??= {};
      const prevModules = config.resolve.modules;
      config.resolve.modules = [
        frontendNodeModules,
        ...(Array.isArray(prevModules) ? prevModules : ['node_modules']),
      ];
      const prevAlias = config.resolve.alias;
      const aliasRecord: Record<string, string | false | string[]> = {
        ...(prevAlias && !Array.isArray(prevAlias)
          ? (prevAlias as Record<string, string | false | string[]>)
          : {}),
        ...vendorSharedAliases,
        '@midscene/playground$': playgroundBrowser,
        '@midscene/web/static': midsceneWebStatic,
        async_hooks: sharedAsyncHooks,
        'node:async_hooks': sharedAsyncHooks,
      };
      config.resolve.alias = aliasRecord;
      const prevIgnore = config.ignoreWarnings;
      config.ignoreWarnings = [
        ...(Array.isArray(prevIgnore) ? prevIgnore : []),
        /Critical dependency/,
        /Can't resolve ['"]sharp['"]/,
        /Failed to parse source map/,
      ];
      return config;
    },
  },
  plugins: [pluginReact(), pluginNodePolyfill()],
});
