import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY } from '../src/ast.ts';
import { explainAst, explainPattern } from '../src/explain.ts';
import { Regex } from '../src/regex.ts';

test('explain 把连接、选择、重复翻译成自然语言树', () => {
  const text = new Regex('(a|b)*abb').explain();
  const lines = text.split('\n');

  assert.equal(lines[0], '连接 concat（依次匹配 4 部分）');
  assert.equal(lines[1], '├─ 重复 repeat {0,∞}（星号 *：0 次或多次）');
  assert.equal(lines[2], '│  └─ 选择 alt（2 个分支任选其一）');
  assert.equal(lines[3], '│     ├─ 字面量 "a"');
  assert.equal(lines[4], '│     └─ 字面量 "b"');
  assert.deepEqual(lines.slice(5), [
    '├─ 字面量 "a"',
    '├─ 字面量 "b"',
    '└─ 字面量 "b"',
  ]);
});

test('explain 区分各种量词语义', () => {
  const cases: Array<[string, string]> = [
    ['a*', '重复 repeat {0,∞}（星号 *：0 次或多次）'],
    ['a+', '重复 repeat {1,∞}（加号 +：1 次或多次）'],
    ['a?', '重复 repeat {0,1}（问号 ?：可选，0 或 1 次）'],
    ['a{2}', '重复 repeat {2}（恰好 2 次）'],
    ['a{2,4}', '重复 repeat {2,4}（2 到 4 次）'],
    ['a{2,}', '重复 repeat {2,∞}（至少 2 次）'],
  ];

  for (const [pattern, expected] of cases) {
    assert.equal(explainAst(new Regex(pattern).ast).split('\n')[0], expected, pattern);
  }
});

test('explain 描述字符集、锚点与空串', () => {
  assert.equal(explainAst(EMPTY), '空串 ε（不消耗输入）');

  assert.match(explainAst(new Regex('\\d').ast), /字符集 \[0-9\]/);
  assert.match(explainAst(new Regex('[a-z]').ast), /字符集 \[a-z\]/);
  assert.equal(
    explainAst(new Regex('[^a]').ast),
    '字符集 [^a]（排除其中的字符）',
  );
  assert.equal(
    explainAst(new Regex('[^\\d]').ast),
    '字符集 [^0-9]（排除其中的字符）',
  );
  assert.equal(
    explainAst(new Regex('.').ast),
    '字符集 .（除换行外的任意码点）',
  );
  assert.equal(
    explainAst(new Regex('.', { dotAll: true }).ast),
    '字符集 Σ（任意码点，含换行）',
  );

  const anchors = new Regex('^a$').explain().split('\n');
  assert.equal(anchors[0], '连接 concat（依次匹配 3 部分）');
  assert.match(anchors[1]!, /断言 \^/);
  assert.match(anchors[3]!, /断言 \$/);
});

test('explain 对不可打印字面量给出可读转义', () => {
  assert.equal(explainAst(new Regex('\\n').ast), '字面量 "\\n"');
  assert.equal(explainAst(new Regex('\\x00').ast), '字面量 "\\u0000"');
  assert.equal(explainAst(new Regex('"').ast), '字面量 "\\""');
});

test('explainPattern 带模式标题，并读取解析选项', () => {
  assert.equal(
    explainPattern('a|b'),
    '模式 /a|b/ 的结构（从外层到内层）：\n选择 alt（2 个分支任选其一）\n├─ 字面量 "a"\n└─ 字面量 "b"',
  );
  assert.match(explainPattern('.', { dotAll: true }), /任意码点，含换行/);
});
