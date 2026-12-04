import { escapeCodePoint } from './charset.ts';
import { search, type Match, type MatchOptions } from './matcher.ts';
import type { Nfa } from './nfa.ts';

/**
 * 匹配过程追踪（trace）。
 *
 * 教学场景里，只给出“匹配 / 不匹配”往往不够：读者想知道
 * NFA 集合模拟在每一步到底保留了哪些状态、为什么最终取的是
 * 这段区间而不是另一段。trace 把 `search` 的每个快照收集起来，
 * 再用表格展示。
 *
 * 关键设计：trace 不另写一套模拟，而是复用 matcher 的 `search`
 * 内核。这样“讲出来的过程”和“真正跑的过程”永远是同一份逻辑，
 * 不会随实现演进而漂移（测试也会断言 trace 结果等于 find 结果）。
 */

/** 活跃集合中的一项：状态编号、路径起点、是否接受。 */
export interface TraceState {
  readonly id: number;
  /** 到达该状态的路径起点（UTF-16 下标）。 */
  readonly start: number;
  readonly accepting: boolean;
}

/**
 * 某个输入位置上的快照。
 *
 * - `position` 是输入边界下标（UTF-16），等于输入长度表示已到末尾；
 * - `char` 是该位置“接下来要读”的码点，末尾为 null；
 * - `states` 是经过接受判定与剪枝后的活跃集合；
 * - `accepting` 是其中处于接受态的子集；
 * - `best` 是此刻已经确定的最左最长匹配（可能尚未出现）。
 */
export interface TraceStep {
  readonly position: number;
  readonly char: string | null;
  readonly states: readonly TraceState[];
  readonly accepting: readonly TraceState[];
  readonly best: Match | null;
}

export interface TraceResult {
  readonly input: string;
  readonly fromIndex: number;
  readonly steps: readonly TraceStep[];
  readonly match: Match | null;
}

/**
 * 在 input 上运行一次最左最长搜索，并记录每个位置的活跃集合。
 * 语义与 `Regex.exec` 完全一致。
 */
export function trace(
  nfa: Nfa,
  input: string,
  fromIndex = 0,
  options: MatchOptions = {},
): TraceResult {
  const steps: TraceStep[] = [];

  const match = search(nfa, input, fromIndex, options, (step) => {
    steps.push({
      position: step.position,
      char: step.char,
      states: step.active.map((entry) => ({
        id: entry.state.id,
        start: entry.start,
        accepting: entry.state.accepting,
      })),
      accepting: step.accepting.map((entry) => ({
        id: entry.state.id,
        start: entry.start,
        accepting: true,
      })),
      best: step.best,
    });
  });

  return { input, fromIndex, steps, match };
}

export interface TraceFormatOptions {
  /** 活跃状态过多时最多展示多少个，其余折叠为 `…+N`。默认 12。 */
  readonly maxStates?: number;
}

/** trace 表格的原始单元格；三种渲染器（文本 / Markdown / HTML）共用。 */
export interface TraceTable {
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

export function traceTable(
  result: TraceResult,
  options: TraceFormatOptions = {},
): TraceTable {
  const maxStates = options.maxStates ?? 12;
  const header = ['步骤', '位置', '读入', '活跃状态（状态@起点）', '接受状态', '当前最优'];

  const rows = result.steps.map((step, index) => [
    `#${index + 1}`,
    String(step.position),
    step.char === null ? '—' : describeChar(step.char),
    describeStates(step.states, maxStates),
    describeStates(step.accepting, maxStates),
    describeBest(step.best),
  ]);

  return { header, rows };
}

/**
 * 把 trace 渲染成固定宽度的文本表格，适合终端、代码块和教学截图。
 * 中文字符与 emoji 按双宽计算，避免列错位。
 */
export function formatTrace(
  result: TraceResult,
  options: TraceFormatOptions = {},
): string {
  const { header, rows } = traceTable(result, options);
  return `${formatTable(header, rows)}\n\n${summarizeTrace(result)}`;
}

/**
 * 把 trace 渲染成 Markdown 表格。
 * 单元格内的 `|` 会被转义，避免破坏表格结构。
 */
export function traceToMarkdownTable(
  result: TraceResult,
  options: TraceFormatOptions = {},
): string {
  const { header, rows } = traceTable(result, options);

  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.map(escapeMarkdownCell).join(' | ')} |`),
  ].join('\n');
}

export function summarizeTrace(result: TraceResult): string {
  const from =
    result.fromIndex === 0 ? '' : `（从位置 ${result.fromIndex} 开始搜索）`;

  if (result.match === null) {
    return `结果：无匹配${from}`;
  }

  const { index, end, value } = result.match;
  if (index === end) {
    return `结果：空匹配，位于位置 ${index}${from}`;
  }
  return `结果：匹配 ${JSON.stringify(value)}，区间 [${index}, ${end})${from}`;
}

function describeState(state: TraceState): string {
  return `q${state.id}@${state.start}`;
}

function describeStates(states: readonly TraceState[], maxStates: number): string {
  if (states.length === 0) {
    return '—';
  }
  const shown = states.slice(0, maxStates).map(describeState);
  if (states.length > maxStates) {
    shown.push(`…+${states.length - maxStates}`);
  }
  return shown.join(' ');
}

function describeBest(match: Match | null): string {
  if (match === null) {
    return '—';
  }
  return `[${match.index},${match.end}) ${JSON.stringify(match.value)}`;
}

/** 让不可见字符在表格里也能被看见：空格显示为 ␣，控制字符用转义。 */
function describeChar(ch: string): string {
  const cp = ch.codePointAt(0)!;
  if (cp === 0x20) {
    return '␣';
  }
  if (cp >= 0x21 && cp !== 0x7f) {
    return ch;
  }
  return escapeCodePoint(cp);
}

function formatTable(
  header: readonly string[],
  rows: ReadonlyArray<readonly string[]>,
): string {
  const widths = header.map((title, column) =>
    Math.max(
      displayWidth(title),
      ...rows.map((row) => displayWidth(row[column] ?? '')),
    ),
  );

  const format = (row: readonly string[]): string =>
    row
      .map((cell, column) => cell + ' '.repeat(widths[column]! - displayWidth(cell)))
      .join('  ');

  return [format(header), ...rows.map(format)].join('\n');
}

/**
 * 终端显示宽度：CJK、全角符号和常见 emoji 占两列，其余占一列。
 * 这里只覆盖教学输出中常见的区间，足够让表格对齐。
 */
function displayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += isWide(ch.codePointAt(0)!) ? 2 : 1;
  }
  return width;
}

function isWide(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1f64f) ||
    (cp >= 0x1f900 && cp <= 0x1f9ff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  );
}

function escapeMarkdownCell(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\|/g, '&#124;')
    .replace(/`/g, '&#96;')
    .replace(/\n/g, '<br/>');
}
