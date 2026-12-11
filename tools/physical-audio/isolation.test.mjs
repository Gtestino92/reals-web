// @vitest-environment node
import { it, expect } from 'vitest';
import { build } from 'vite';
it('bundles only the standalone page and production audio modules', async () => {
  const result = await build({configFile:'tools/physical-audio/vite.config.mjs',logLevel:'silent',build:{write:false}});
  const output = result.output ?? result[0].output;
  expect(output.map(file=>file.fileName)).toContain('index.html');
  const modules = output.flatMap(file=>Object.keys(file.modules ?? {})).map(id=>id.replaceAll('\\','/'));
  expect(modules.some(id=>id.endsWith('/src/chat/recording.ts'))).toBe(true);
  expect(modules.filter(id=>id.includes('/src/') && !/\/src\/chat\/(audio|audioFailure|mp4Recording|recording)\.ts$/.test(id))).toEqual([]);
  expect(modules.some(id=>id.includes('firebase'))).toBe(false);
});
