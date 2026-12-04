import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RegexOptions } from '../src/regex.ts';
import { Regex } from '../src/regex.ts';
import {
  formatTrace,
  summarizeTrace,
  trace,
  traceTable,
  traceToMarkdownTable,
} from '../src/trace.ts';

function rx(pattern: string, options?: RegexOptions): Regex {
  return new Regex(pattern, options);
}

test('trace 的最终结果与 exec 完全一致', () => {
  const cases: Array<[string, string, RegexOptions?]> = [
    ['a|ab', 'ab'],
    ['b|ab', 'ab'],
    ['a*', 'ba'],
    ['', 'ab'],
    ['\\d+', 'a12b345'],
    ['[ab]+', 'xxabba'],
    ['.', '😀x'],
    ['^b', 'a\nb', { multiline: true }],
    ['b$', 'b\nc', { multiline: true }],
    ['^b', 'a\nb'],
    ['a+$', 'baaac'],
  ];

  for (const [pattern, input, options] of cases) {
    const regex = rx(pattern, options);
    assert.deepEqual(
      regex.trace(input).match,
      regex.exec(input),
      `pattern=${pattern} input=${JSON.stringify(input)}`,
    );
  }
});

test('trace 覆盖每个输入边界，并标出下一个码点', () => {
  const result = new Regex('a|ab').trace('ab');

  assert.deepEqual(
    result.steps.map((step) => step.position),
    [0, 1, 2],
  );
  assert.deepEqual(
    result.steps.map((step) => step.char),
    ['a', 'b', null],
  );
  assert.equal(result.match?.value, 'ab');
});

test('trace 展示最左最长：先接受 a，再延长为 ab', () => {
  const result = new Regex('a|ab').trace('ab');

  const atOne = result.steps[1]!;
  assert.equal(atOne.accepting.length, 1);
  assert.equal(atOne.accepting[0]!.start, 0);
  assert.deepEqual(atOne.best, { index: 0, end: 1, value: 'a' });

  const atTwo = result.steps[2]!;
  assert.deepEqual(atTwo.best, { index: 0, end: 2, value: 'ab' });

  // 起点更晚的路径在确定最左起点后已被剪掉。
  assert.ok(atTwo.states.every((state) => state.start === 0));
});

test('trace 在竞速分支中保留更早起点并丢弃更晚起点', () => {
  const result = new Regex('b|ab').trace('ab');

  assert.deepEqual(result.match, { index: 0, end: 2, value: 'ab' });

  const last = result.steps[result.steps.length - 1]!;
  assert.equal(last.position, 2);
  assert.deepEqual(
    [...new Set(last.states.map((state) => state.start))],
    [0],
  );
});

test('空输入与空匹配', () => {
  const star = new Regex('a*').trace('');
  assert.deepEqual(star.match, { index: 0, end: 0, value: '' });
  assert.equal(star.steps.length, 1);
  assert.ok(star.steps[0]!.accepting.length > 0);
  assert.equal(summarizeTrace(star), '结果：空匹配，位于位置 0');

  const empty = new Regex('').trace('ab');
  assert.deepEqual(empty.match, { index: 0, end: 0, value: '' });
  assert.equal(summarizeTrace(empty), '结果：空匹配，位于位置 0');
});

test('Unicode：位置按 UTF-16，跳过代理对宽度', () => {
  const result = new Regex('.').trace('😀x');

  assert.deepEqual(
    result.steps.map((step) => step.position),
    [0, 2, 3],
  );
  assert.deepEqual(
    result.steps.map((step) => step.char),
    ['😀', 'x', null],
  );
  assert.deepEqual(result.match, { index: 0, end: 2, value: '😀' });
});

test('断言是零宽步骤：^ 与 $ 不消耗字符', () => {
  const start = new Regex('^').trace('ab');
  assert.deepEqual(start.match, { index: 0, end: 0, value: '' });
  assert.equal(start.steps[0]!.position, 0);
  assert.deepEqual(start.steps[0]!.best, { index: 0, end: 0, value: '' });

  const end = new Regex('$').trace('ab');
  assert.deepEqual(end.match, { index: 2, end: 2, value: '' });
  const last = end.steps[end.steps.length - 1]!;
  assert.equal(last.position, 2);
  assert.deepEqual(last.best, { index: 2, end: 2, value: '' });
});

test('多行锚点：在换行边界处产生新的 ^ 起点', () => {
  const result = new Regex('^b$', { multiline: true }).trace('a\nb');

  assert.deepEqual(result.match, { index: 2, end: 3, value: 'b' });
  assert.deepEqual(
    result.steps.map((step) => step.position),
    [0, 1, 2, 3],
  );
});

test('fromIndex 记录在结果中并影响首步位置', () => {
  const result = new Regex('a').trace('ba', 1);
  assert.deepEqual(result.match, { index: 1, end: 2, value: 'a' });
  assert.equal(result.fromIndex, 1);
  assert.equal(result.steps[0]!.position, 1);
  assert.match(summarizeTrace(result), /从位置 1 开始搜索/);

  const beyond = new Regex('a').trace('ba', 9);
  assert.equal(beyond.match, null);
  assert.equal(beyond.steps.length, 0);
});

test('formatTrace 输出对齐表格与结果行', () => {
  const traced = new Regex('a|ab').trace('ab');
  const text = formatTrace(traced);

  assert.match(text, /步骤\s+位置\s+读入/);
  assert.match(text, /#1\s+0\s+a/);
  assert.match(text, /q\d+@0/);
  assert.match(text, /结果：匹配 "ab"，区间 \[0, 2\)/);

  const missing = formatTrace(new Regex('z+').trace('abc'));
  assert.match(missing, /结果：无匹配/);
});

test('活跃状态过多时按 maxStates 折叠', () => {
  const traced = new Regex('(a|b)*').trace('abababab');
  const text = formatTrace(traced, { maxStates: 2 });
  assert.match(text, /…\+\d+/);
});

test('traceTable 与 Markdown 表格的结构稳定', () => {
  const traced = new Regex('a').trace('a');
  const table = traceTable(traced);

  assert.equal(table.header.length, 6);
  assert.equal(table.rows.length, traced.steps.length);
  assert.equal(table.rows[0]!.length, 6);

  const markdown = traceToMarkdownTable(traced);
  assert.match(markdown, /^\| 步骤 \| 位置 \|/);
  assert.match(markdown, /\| #1 \| 0 \| a \|/);
});

test('Markdown 单元格会转义竖线', () => {
  const markdown = traceToMarkdownTable(new Regex('\\|').trace('|'));
  assert.match(markdown, /&#124;/);
});

test('文本渲染把空格显示为可见符号', () => {
  const text = formatTrace(new Regex(' ').trace(' '));
  assert.match(text, /␣/);
});

test('trace 直接调用与 Regex.trace 等价', () => {
  const regex = new Regex('(a|b)*abb');
  const direct = trace(regex.nfa, 'xxababb');
  assert.deepEqual(direct, regex.trace('xxababb'));
});

test('随机输入下 trace 与 exec 一致，且快照结构自洽', () => {
  const random = mulberry32(0x7ace_2026);
  const patterns = [
    'a|ab',
    'b|ab',
    '(a|b)*abb',
    '[ab]{1,3}',
    'a*b?',
    '(ab|ba)*',
    '[^a]+',
    '.',
    '\\d*',
    '(a?)*',
    '^a',
    'b$',
  ];
  const alphabet = 'ab1\n';
  let checked = 0;

  for (const pattern of patterns) {
    const regex = new Regex(pattern);

    for (let i = 0; i < 40; i += 1) {
      const input = randomText(random, alphabet, 8);
      const result = regex.trace(input);

      assert.deepEqual(
        result.match,
        regex.exec(input),
        `pattern=${pattern} input=${JSON.stringify(input)}`,
      );

      assert.ok(result.steps.length > 0);
      assert.equal(result.steps[0]!.position, 0);
      assert.deepEqual(result.steps.at(-1)!.best, result.match);

      for (const step of result.steps) {
        if (step.best !== null) {
          assert.equal(step.best.value, input.slice(step.best.index, step.best.end));
        }
        if (step.char === null) {
          assert.equal(step.position, input.length);
        }
      }

      for (let step = 1; step < result.steps.length; step += 1) {
        assert.ok(
          result.steps[step]!.position > result.steps[step - 1]!.position,
          '每一步位置必须严格递增',
        );
      }

      checked += 1;
    }
  }

  assert.equal(checked, patterns.length * 40);
});

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomText(random: () => number, alphabet: string, maxLength: number): string {
  const length = Math.floor(random() * (maxLength + 1));
  const chars = [...alphabet];
  let text = '';
  for (let i = 0; i < length; i += 1) {
    text += chars[Math.floor(random() * chars.length)]!;
  }
  return text;
}
