import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatTrace, Regex } from '../src/index.ts';

/**
 * 教学示例即测试。
 *
 * docs/07 里的结构树和追踪表是读者最先看到的内容，最容易随实现漂移。
 * 这里直接读取文档中的代码块，与当前引擎输出逐行比对（忽略行尾填充空格）。
 * 修改表格格式或 explain 文案时，测试会同时提醒同步文档。
 */

const DOCS = new URL('../docs/07-explain-trace.md', import.meta.url);

function fencedBlocks(markdown: string): string[] {
  return [...markdown.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map(
    (match) => match[1] ?? '',
  );
}

function normalize(text: string): string {
  return text
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim();
}

function docBlocks(): string[] {
  return fencedBlocks(readFileSync(DOCS, 'utf8'));
}

test('docs/07 的结构说明示例与 explain 实际输出一致', () => {
  const expected = docBlocks().find((block) =>
    block.includes('连接 concat（依次匹配 4 部分）'),
  );

  assert.ok(expected !== undefined, 'docs/07 中应包含结构说明示例');
  assert.equal(normalize(new Regex('(a|b)*abb').explain()), normalize(expected));
});

test('docs/07 的追踪表示例与 formatTrace 实际输出一致', () => {
  const expected = docBlocks().find((block) =>
    block.includes('活跃状态（状态@起点）'),
  );

  assert.ok(expected !== undefined, 'docs/07 中应包含追踪表示例');
  assert.equal(
    normalize(formatTrace(new Regex('a|ab').trace('ab'))),
    normalize(expected),
  );
});

test('教学 walkthrough：a|ab 对 ab 先接受 a，再延长为 ab', () => {
  const result = new Regex('a|ab').trace('ab');

  assert.deepEqual(
    result.steps.map((step) => step.best),
    [
      null,
      { index: 0, end: 1, value: 'a' },
      { index: 0, end: 2, value: 'ab' },
    ],
  );
  assert.deepEqual(result.match, { index: 0, end: 2, value: 'ab' });
  assert.match(formatTrace(result), /结果：匹配 "ab"，区间 \[0, 2\)/);
});
