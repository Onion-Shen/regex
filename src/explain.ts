import type { Ast } from './ast.ts';
import { CharSet, singleCodePointOf } from './charset.ts';
import { parsePattern, type ParseOptions } from './parser.ts';

/**
 * AST 自然语言解释。
 *
 * 词法 / 语法分析产出的是结构树，结构树本身适合程序消费，但对
 * 第一次接触正则编译的人不够直观。explain 把每个节点翻译成一句
 * 中文说明，保持「外层 → 内层」的缩进树，帮助读者把源码和 AST
 * 节点一一对应起来。
 *
 * 这里只读取 AST，不参与匹配；因此解释永远是无副作用的。
 */

export function explainAst(ast: Ast): string {
  const description = describe(ast);
  const lines: string[] = [description.label];
  renderChildren(description.children, '', lines);
  return lines.join('\n');
}

export function explainPattern(pattern: string, options: ParseOptions = {}): string {
  const { ast } = parsePattern(pattern, options);
  return `模式 /${pattern}/ 的结构（从外层到内层）：\n${explainAst(ast)}`;
}

interface Description {
  readonly label: string;
  readonly children: readonly Ast[];
}

function describe(node: Ast): Description {
  switch (node.kind) {
    case 'empty':
      return { label: '空串 ε（不消耗输入）', children: [] };

    case 'charset':
      return { label: describeCharSet(node.set), children: [] };

    case 'assert':
      return {
        label:
          node.assertion === 'start'
            ? '断言 ^（位于输入或行的开头）'
            : '断言 $（位于输入或行的结尾）',
        children: [],
      };

    case 'concat':
      return {
        label: `连接 concat（依次匹配 ${node.parts.length} 部分）`,
        children: node.parts,
      };

    case 'alt':
      return {
        label: `选择 alt（${node.options.length} 个分支任选其一）`,
        children: node.options,
      };

    case 'repeat':
      return {
        label: `重复 repeat ${describeBounds(node.min, node.max)}（${describeRepeatPhrase(node.min, node.max)}）`,
        children: [node.node],
      };
  }
}

/**
 * 字符集节点在 AST 里只保留区间集合，原始写法（`.` / `\d` / `[a-z]`）
 * 已经丢失。这里按集合内容给出最贴切的语义描述：
 * - 单个码点 → 字面量；
 * - 全 `Σ` 与「除换行外任意」单独命名；
 * - 其余 → 区间集合本身。
 *
 * 因此 `\d` 与 `[0-9]` 会显示成同一段描述——它们本来就是同一集合。
 */
function describeCharSet(set: CharSet): string {
  if (set.isEmpty) {
    return '字符集 ∅（不匹配任何字符）';
  }
  if (set.equals(CharSet.ALL)) {
    return '字符集 Σ（任意码点，含换行）';
  }
  if (set.equals(CharSet.DOT)) {
    return '字符集 .（除换行外的任意码点）';
  }

  const cp = singleCodePointOf(set);
  if (cp !== undefined) {
    return `字面量 ${JSON.stringify(String.fromCodePoint(cp))}`;
  }

  // 否定字符类在 AST 里是补集，直接展开会得到又长又难读的区间。
  // 如果补集更小，就反向描述成 [^...]，更接近人的直觉。
  const complement = set.complement();
  if (!complement.isEmpty && countCodePoints(complement) < countCodePoints(set)) {
    return `字符集 [^${stripBrackets(complement.toString(40))}]（排除其中的字符）`;
  }

  return `字符集 ${set.toString(40)}`;
}

function countCodePoints(set: CharSet): number {
  let total = 0;
  for (const range of set.ranges) {
    total += range.hi - range.lo + 1;
  }
  return total;
}

function stripBrackets(text: string): string {
  const inner = text.startsWith('[') ? text.slice(1) : text;
  return inner.endsWith(']') ? inner.slice(0, -1) : inner;
}

function describeBounds(min: number, max: number | null): string {
  if (max === null) {
    return `{${min},∞}`;
  }
  if (min === max) {
    return `{${min}}`;
  }
  return `{${min},${max}}`;
}

function describeRepeatPhrase(min: number, max: number | null): string {
  if (max === null) {
    if (min === 0) {
      return '星号 *：0 次或多次';
    }
    if (min === 1) {
      return '加号 +：1 次或多次';
    }
    return `至少 ${min} 次`;
  }
  if (min === 0 && max === 1) {
    return '问号 ?：可选，0 或 1 次';
  }
  if (min === max) {
    return `恰好 ${min} 次`;
  }
  return `${min} 到 ${max} 次`;
}

/**
 * 按「├─ / └─」风格渲染子树。prefix 是父节点留下的缩进，
 * 保证嵌套层级在等宽字体下仍然可读。
 */
function renderChildren(children: readonly Ast[], prefix: string, lines: string[]): void {
  children.forEach((child, index) => {
    const last = index === children.length - 1;
    const description = describe(child);
    lines.push(`${prefix}${last ? '└─ ' : '├─ '}${description.label}`);
    renderChildren(description.children, `${prefix}${last ? '   ' : '│  '}`, lines);
  });
}
