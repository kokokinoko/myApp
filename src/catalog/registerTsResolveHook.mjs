// Registers a resolve hook (see tsResolveHook.mjs for rationale) using
// Node's synchronous `module.registerHooks()` API. This is the current,
// non-deprecated replacement for both `--experimental-loader` and the
// (now also deprecated) async `module.register()`.
//
// Usage: node --import ./src/catalog/registerTsResolveHook.mjs --test src/catalog/cardRepository.test.mjs
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (err?.code !== "ERR_MODULE_NOT_FOUND") throw err;
      if (!specifier.startsWith(".")) throw err;

      const parentPath = fileURLToPath(context.parentURL);
      const candidate = new URL(`${specifier}.ts`, pathToFileURL(parentPath));
      if (existsSync(fileURLToPath(candidate))) {
        return nextResolve(`${specifier}.ts`, context);
      }
      throw err;
    }
  },
});
