import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const root = fileURLToPath(new URL('.', import.meta.url));
export default defineConfig({
  root, base: './', publicDir: false, envDir: false,
  define: { __REVISION__: JSON.stringify(execFileSync('git', ['describe', '--always', '--dirty'], { cwd: root, encoding: 'utf8' }).trim()) },
  build: { outDir: '../../artifacts/physical-audio-probe/dist', emptyOutDir: true },
  preview: { host: '127.0.0.1', port: 4186, strictPort: true }
});
