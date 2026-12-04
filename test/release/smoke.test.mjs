import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { formatTrace, Regex, toMarkdown } from 'regex-from-scratch';

// 这是唯一直接加载构建产物的测试：通过包名自引用验证 exports 指向 release。
// 源码测试（test/*.test.ts）始终运行 src/ 下的 TypeScript。

const RELEASE = fileURLToPath(new URL('../../dist/release/', import.meta.url));
const MAPS = fileURLToPath(new URL('../../dist/release-maps/', import.meta.url));
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = join(RELEASE, 'cli.js');

// 子进程默认不会继承 node --test 的 --enable-source-maps 参数。
function nodeEnv() {
  const current = process.env.NODE_OPTIONS ?? '';
  return {
    ...process.env,
    NODE_OPTIONS: current.includes('--enable-source-maps')
      ? current
      : `${current} --enable-source-maps`.trim(),
  };
}

function packFiles() {
  const npmCli = process.env.npm_execpath;
  const command = npmCli === undefined
    ? process.platform === 'win32' ? 'npm.cmd' : 'npm'
    : process.execPath;
  const args = npmCli === undefined
    ? ['pack', '--dry-run', '--json', '--ignore-scripts']
    : [npmCli, 'pack', '--dry-run', '--json', '--ignore-scripts'];

  const [info] = JSON.parse(
    execFileSync(command, args, { cwd: ROOT, encoding: 'utf8' }),
  );
  return info.files.map((file) => file.path);
}

test('release 产物的公共 API 与源码语义一致', () => {
  const regex = new Regex('(a|b)*abb');

  assert.equal(regex.test('xxababb'), true);
  assert.deepEqual(regex.exec('xxababb'), { index: 2, end: 7, value: 'ababb' });
  assert.equal(new Regex('a|ab').exec('ab')?.value, 'ab');
  assert.equal(regex.toDFA().stateCount, 5);
  assert.equal(regex.toDFA(true).stateCount, 4);

  assert.match(regex.explain(), /连接 concat/);
  assert.match(toMarkdown(regex, { input: 'ababb' }), /DFA（最小化，4 状态）/);
  assert.match(
    formatTrace(regex.trace('ababb')),
    /结果：匹配 "ababb"，区间 \[0, 5\)/,
  );
});

test('release CLI 可以直接执行', () => {
  const output = execFileSync(
    process.execPath,
    [CLI, 'test', '(a|b)*abb', 'xxababb'],
    { encoding: 'utf8', env: nodeEnv() },
  );
  assert.equal(output.trim(), 'true');

  const directory = mkdtempSync(join(tmpdir(), 'regex-release-'));
  try {
    const file = join(directory, 'visualization.html');
    const message = execFileSync(
      process.execPath,
      [CLI, 'visualize', 'a|ab', '--input', 'ab', '--html', '--output', file],
      { encoding: 'utf8', env: nodeEnv() },
    );
    assert.match(message, /已生成/);
    assert.match(readFileSync(file, 'utf8'), /^<!doctype html>/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('release 产物是纯 ESM + 声明文件，且不依赖 TS 源码', () => {
  const files = readdirSync(RELEASE);

  assert.ok(files.includes('index.js'), '缺少 index.js');
  assert.ok(files.includes('index.d.ts'), '缺少 index.d.ts');
  assert.ok(files.includes('cli.js'), '缺少 cli.js');
  assert.ok(
    !files.some((file) => file.endsWith('.ts') && !file.endsWith('.d.ts')),
    'release 不应包含 TS 源码',
  );
  assert.ok(!files.some((file) => file.endsWith('.js.map')), 'release 不应包含 JS source map');
  assert.ok(!files.some((file) => file.endsWith('.d.ts.map')), 'release 不应包含声明 map');

  for (const file of files.filter((name) => name.endsWith('.js'))) {
    const code = readFileSync(join(RELEASE, file), 'utf8');
    assert.doesNotMatch(
      code,
      /from ['"]\.\/[^'"]+\.ts['"]/,
      `${file} 仍包含 .ts 导入`,
    );
  }

  const cli = readFileSync(CLI, 'utf8');
  assert.match(cli, /^#!\/usr\/bin\/env node/);
});

test('release JS 已混淆压缩，内部标识符不再出现', () => {
  const matcher = readFileSync(join(RELEASE, 'matcher.js'), 'utf8');

  assert.doesNotMatch(matcher, /\bnormalizeIndex\b/, '内部函数名应被改写');
  assert.ok(
    matcher.trim().split('\n').length <= 2,
    'release JS 应被压缩为少量行',
  );
});

test('release 私有 source map 能定位回 TypeScript，且不进入发布包', () => {
  const map = JSON.parse(readFileSync(join(MAPS, 'matcher.js.map'), 'utf8'));

  assert.equal(map.file, 'matcher.js');
  assert.ok(
    map.sources.some((source) => source.endsWith('src/matcher.ts')),
    'source map 应指向 src/matcher.ts',
  );
  assert.ok(
    map.sourcesContent?.some((content) => content.includes('export function search')),
    'source map 应内联原始 TypeScript 源码',
  );

  const matcher = readFileSync(join(RELEASE, 'matcher.js'), 'utf8');
  assert.match(matcher, /sourceMappingURL=\.\.\/release-maps\/matcher\.js\.map/);
  assert.ok(
    !readdirSync(RELEASE).some((file) => file.endsWith('.map')),
    '私有 source map 不能混入 release 目录',
  );

  const script = [
    "import('regex-from-scratch').then(({ Regex }) => {",
    "  try { new Regex('('); } catch (error) {",
    '    console.error(error.stack);',
    '    process.exit(1);',
    '  }',
    '});',
  ].join('\n');
  let stack = '';
  try {
    execFileSync(process.execPath, ['-e', script], {
      encoding: 'utf8',
      env: nodeEnv(),
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    stack = `${error.stdout ?? ''}${error.stderr ?? ''}`;
  }
  assert.match(stack, /src\/parser\.ts:\d+:\d+/, '失败堆栈应映射回 TypeScript');
});

test('npm 发布包清单只包含 Release 产物与文档', () => {
  const debugDirectory = join(ROOT, 'dist/debug');
  const sentinel = join(debugDirectory, 'should-not-ship.js');
  mkdirSync(debugDirectory, { recursive: true });
  writeFileSync(sentinel, '// debug artifact\n');

  try {
    const files = packFiles();

    assert.ok(files.includes('dist/release/index.js'));
    assert.ok(files.includes('dist/release/index.d.ts'));
    assert.ok(files.includes('dist/release/cli.js'));
    assert.ok(files.includes('docs/08-build-modes.md'));
    assert.ok(files.includes('README.md'));

    assert.ok(!files.some((file) => file.startsWith('dist/debug/')), '发布包不应包含 debug 产物');
    assert.ok(!files.some((file) => file.startsWith('src/')), '发布包不应包含 TS 源码');
    assert.ok(!files.some((file) => file.startsWith('test/')), '发布包不应包含测试');
    assert.ok(!files.some((file) => file.startsWith('scripts/')), '发布包不应包含仓库脚本');
    assert.ok(
      !files.some((file) => file.startsWith('dist/release-maps/')),
      '发布包不应包含私有 source map',
    );
    assert.ok(!files.some((file) => file.endsWith('.map')), '发布包不应包含 source map');
  } finally {
    rmSync(sentinel, { force: true });
  }
});
