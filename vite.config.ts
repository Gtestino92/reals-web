import { devLegalFixtures } from './tools/dev-legal-fixtures.ts';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { randomBytes } from 'node:crypto';
import { pagesBuildRevision, resolveEnvironment, validateBuildEnvironment } from './src/config/environment.ts';
import { pagesBuildIdentity, versionMarker } from './src/config/buildIdentity.ts';
import { androidTunnelPlugin } from './tools/android-tunnel-monitor.ts';

// One identity per build process: the compiled bundle and the emitted /version.json share it.
const buildIdentity = pagesBuildIdentity(process.env, randomBytes(8).toString('hex'));
let markerEnvironment: 'dev' | 'prod' | null = null;

export default defineConfig({
  plugins: [
    {
      name: 'reals-environment',
      apply: 'build',
      config() {
        return {
          define: {
            'import.meta.env.VITE_REALS_BUILD_SHA': JSON.stringify(pagesBuildRevision(process.env)),
            'import.meta.env.VITE_REALS_BUILD_ID': JSON.stringify(buildIdentity),
          },
        };
      },
      configResolved({ env }) {
        // Cloudflare metadata comes from the host process, outside Vite's mode-specific env files.
        validateBuildEnvironment(env, process.env);
        const { name } = resolveEnvironment(env, true);
        markerEnvironment = name === 'local' ? null : name;
      },
      generateBundle() {
        // Only a build with trusted Pages metadata publishes a marker; others leave update detection off.
        if (buildIdentity && markerEnvironment) this.emitFile({ type: 'asset', fileName: 'version.json', source: versionMarker(markerEnvironment, buildIdentity) });
      },
    },
    {
      name: 'telegram-callback-development',
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url?.split('?', 1)[0] === '/phone-verification/telegram/callback') {
            response.setHeader('Referrer-Policy', 'no-referrer');
            response.setHeader('Cache-Control', 'no-store');
            request.url = '/phone-verification/telegram/callback.html';
          }
          next();
        });
      },
    },
    devLegalFixtures(),
    react(),
    androidTunnelPlugin(),
  ],
  build: { rolldownOptions: { input: ['index.html', 'phone-verification/telegram/callback.html'] } },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
  test: {
    env: { VITE_REALS_ENVIRONMENT: 'local', VITE_API_BASE_URL: '', VITE_LEGAL_DOCUMENT_ORIGIN: '' },
    // Exercise browser persistence in jsdom; Firebase's Node build uses memory.
    alias: { 'firebase/auth': fileURLToPath(new URL('./node_modules/@firebase/auth/dist/esm/index.js', import.meta.url)) },
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    clearMocks: true,
    reporters: ['dot'],
  },
});
