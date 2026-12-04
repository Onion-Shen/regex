import { rmSync } from 'node:fs';
import { resolve, sep } from 'node:path';

const targets = process.argv.slice(2);
if (targets.length === 0) {
  throw new Error('用法：node scripts/clean.mjs dist [dist/debug ...]');
}

const dist = resolve('dist');

for (const target of targets) {
  const path = resolve(target);
  if (path !== dist && !path.startsWith(`${dist}${sep}`)) {
    throw new Error(`只允许清理 dist 下的路径：${target}`);
  }
  rmSync(path, { recursive: true, force: true });
  console.log(`已清理 ${target}`);
}
