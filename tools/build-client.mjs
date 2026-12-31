import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const vite = join(dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
const env = { ...process.env };
if (process.platform === 'win32') {
  // Large esbuild transforms write and delete temporary files in separate processes.
  // Use a workspace directory both processes can write to.
  const buildTemp = fileURLToPath(new URL('../.cache/client-build-temp/', import.meta.url));
  mkdirSync(buildTemp, { recursive: true });
  env.TEMP = env.TMP = buildTemp;
}
const result = spawnSync(process.execPath, [vite, 'build', ...process.argv.slice(2)], { env, stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
