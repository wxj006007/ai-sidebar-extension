import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { build } from 'esbuild';

const workerPath = 'dist/background/service-worker.js';
const { outputFiles: [worker] } = await build({
  entryPoints: ['src/background/service-worker.ts'],
  bundle: true,
  format: 'iife',
  target: 'chrome116',
  minify: true,
  outfile: workerPath,
  write: false,
});

await mkdir(dirname(workerPath), { recursive: true });
// 先写临时文件，再覆盖固定入口，方便已加载扩展在构建期间唤醒后台。
const temporaryPath = workerPath + '.' + randomUUID();
try {
  await writeFile(temporaryPath, worker.contents);
  await rename(temporaryPath, workerPath);
} finally {
  await rm(temporaryPath, { force: true });
}
