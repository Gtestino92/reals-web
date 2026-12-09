// Lets plain Node harnesses import production TypeScript modules exactly as Vite resolves them.
// Node's built-in type stripping rejects two things the Vite/Vitest sources rely on: extensionless
// relative specifiers (`./audioFailure`) and syntax that needs a transform (parameter properties).
// This registers in-process hooks that add `.ts` to an unresolved relative specifier from a `.ts`
// parent and transform `.ts` sources with Node's own `stripTypeScriptTypes`. No dependency, no
// production change; it only affects the harness process that imports it. Import this module before
// any dynamic `import()` of `src/` code (static imports are linked before it runs).
import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

const typescript = url => url.startsWith('file:') && new URL(url).pathname.endsWith('.ts');

registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context); }
    catch (error) {
      const relative = specifier.startsWith('./') || specifier.startsWith('../');
      if (error?.code !== 'ERR_MODULE_NOT_FOUND' || !relative || /\.[a-z]+$/i.test(specifier) || !typescript(context.parentURL ?? '')) throw error;
      return next(`${specifier}.ts`, context);
    }
  },
  load(url, context, next) {
    if (!typescript(url)) return next(url, context);
    const source = stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), { mode: 'transform', sourceUrl: url });
    return { format: 'module', source, shortCircuit: true };
  },
});
