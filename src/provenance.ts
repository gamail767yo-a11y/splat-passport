import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Resolve installed packages, not guessed versions from the application's manifest. */
function packageVersion(name: string): string | null {
  try {
    let dir = dirname(fileURLToPath(import.meta.resolve(name)));
    for (;;) {
      try {
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
        if (pkg.name === name) return typeof pkg.version === 'string' ? pkg.version : null;
      } catch { /* Entrypoints can be nested, sometimes below a type-only manifest. */ }
      const parent = dirname(dir);
      if (parent === dir || basename(dir) === 'node_modules') return null;
      dir = parent;
    }
  } catch { return null; }
}

export function rendererPackages() {
  return {
    '@sparkjsdev/spark': packageVersion('@sparkjsdev/spark'),
    three: packageVersion('three'),
    playcanvas: packageVersion('playcanvas'),
  };
}
