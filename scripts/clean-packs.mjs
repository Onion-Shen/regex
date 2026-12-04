import { readFileSync, readdirSync, rmSync } from 'node:fs';

const { name } = JSON.parse(readFileSync('package.json', 'utf8'));
const prefix = `${name.split('/').at(-1)}-`;

for (const file of readdirSync('.')) {
  if (file.startsWith(prefix) && file.endsWith('.tgz')) {
    rmSync(file, { force: true });
    console.log(`已清理 ${file}`);
  }
}
