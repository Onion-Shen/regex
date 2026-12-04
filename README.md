# regex-from-scratch

从零实现的正则表达式引擎，用 TypeScript 完整走一遍编译原理的经典管线：

```
源码 → 词法分析 → 递归下降语法分析 → AST
     → Thompson 构造 → NFA → 子集构造 → DFA → 分区细化最小化
     → NFA 集合模拟匹配
```

目标不是替代原生 `RegExp`，而是把「正则表达式如何变成有限自动机」这件事拆开、写清楚、可测试、可视化。

## 特性

- **零运行时依赖**：只用 TypeScript 类型和 Node.js 标准库。
- **完整前端**：手写词法分析器与递归下降解析器，错误信息带位置与指示符。
- **Thompson NFA**：连接、选择、闭包、有界重复全部用 ε 边构造。
- **NFA 集合模拟**：正确处理 ε 环、空串、零宽断言，天然支持子串搜索。
- **最左最长语义**：POSIX 风格，`a|ab` 匹配 `"ab"` 返回 `"ab"`。
- **可解释性**：`explain` 把 AST 翻译成中文结构树；`trace` 逐步展示活跃 NFA 状态集合、接受状态与最左最长决策，二者与真实匹配共用同一内核。
- **DFA 构造与最小化**：子集构造 + Moore 分区细化，支持导出表格与 Graphviz DOT。
- **图结构可视化**：AST / NFA / DFA 可导出 Markdown（Mermaid）或独立 HTML；安装 Markdown Mermaid 扩展后可直接在 VS Code 预览，也可用浏览器打开独立页面；提供输入时还会附上匹配过程表格。
- **Unicode 码点**：按码点迭代，字符类用区间集合表示；`index/end` 仍是 UTF-16 下标。
- **Debug / Release 工作流**：Debug = 调试 + 本地测试（`.js.map` 含源码）；Release = 发布 + 线上测试（terser 混淆、声明文件、产物测试、`npm pack`），私有 source map 保留在 `dist/release-maps` 供失败诊断，但不进入发布包。
- **现代工具链**：Node.js ≥ 22.18 直接运行 `.ts`，`node:test`、严格 TS、ESM、erasable syntax。

## 快速开始

要求 Node.js **≥ 22.18**（原生 TypeScript 类型剥离）。

```bash
npm install         # 只有 typescript / @types/node / terser 三个开发依赖
npm test            # 86 个单元 / 对拍 / 模糊 / CLI / 可视化 / 文档示例测试
npm run verify      # typecheck + 本地测试 + 线上测试
npm run demo        # 编译管线、结构说明与匹配过程演示
npm run typecheck   # tsc --noEmit
npm run build       # Release：混淆 ESM + .d.ts → dist/release/（私有 map 在 dist/release-maps/）
npm run build:debug # Debug：ESM + .js.map → dist/debug/
npm run clean       # 清空 dist 与根目录 tarball
npm run viz -- '(a|b)*abb'          # Markdown（Mermaid）输出到终端
npm run viz -- '(a|b)*abb' --html   # 生成 regex-visualization.html
```

### 作为库使用

```ts
import { formatTrace, Regex } from './src/index.ts';

const regex = new Regex('(a|b)*abb');

regex.test('xxababb');        // true（子串搜索）
regex.testFull('aabb');       // true（整串匹配）
regex.exec('xxababb');        // { index: 2, end: 7, value: 'ababb' }
regex.findAll('abb abb');     // 所有不重叠匹配
regex.replace('abb abb', 'X') // 'X X'

new Regex('a|ab').exec('ab'); // 最左最长 → 'ab'
new Regex('^b$', { multiline: true }).test('a\nb\nc'); // true

console.log(regex.explain());          // 中文结构树
const traced = regex.trace('xxababb'); // 逐步模拟快照
console.log(formatTrace(traced));      // 对齐表格 + 结果行

const dfa = regex.toDFA();          // 子集构造
const minimal = regex.toDFA(true);  // 最小化
console.log(minimal.toTable());     // ASCII 状态转移表
console.log(minimal.toDot());       // 粘贴到 Graphviz
```

仓库内示例从 `./src/index.ts` 导入；发布包通过 `regex-from-scratch` 导入，实际加载混淆后的 `dist/release`。

### 命令行

```bash
npm run cli -- test '(a|b)*abb' 'xxababb'
npm run cli -- full '[a-z]+' 'hello'
npm run cli -- exec 'a|ab' 'xxab'
npm run cli -- find '\d+' 'a12b345'
npm run cli -- replace 'a+' 'baaac' 'X'
npm run cli -- explain '(a|b)*abb'            # 自然语言结构树
npm run cli -- explain '(a|b)*abb' 'ababb'    # 结构树 + 逐步匹配
npm run cli -- debug '(a|b)*abb' --min
npm run cli -- debug '(a|b)*abb' --dot-dfa --min
npm run cli -- visualize '(a|b)*abb'              # Markdown 到终端
npm run cli -- visualize '(a|b)*abb' --output out.md
npm run cli -- visualize '(a|b)*abb' --html       # 默认写 regex-visualization.html
npm run cli -- visualize 'a|ab' --input ab --html # 附带匹配过程
npm run cli -- visualize '^a\d+$' --min           # 只展示最小化 DFA
```

`explain` 打印 AST 的中文结构说明；再提供输入字符串时，会追加每个位置的活跃 NFA 状态集合、接受状态与当前最优匹配，并给出结果行。

`debug` 会依次打印 AST、NFA（状态与边）、原始 DFA 和最小化 DFA；加 `--dot-nfa` / `--dot-dfa` 可输出 Graphviz DOT。

`visualize` 输出 Markdown（Mermaid 图 + DFA 转移表）或独立 HTML。Markdown 在安装 Markdown Mermaid 扩展后可直接在 VS Code 预览，GitHub 与支持 Mermaid 的编辑器也能渲染；HTML 用浏览器打开即可，图表通过 CDN 加载 Mermaid。`--input <text>` 会额外附带匹配过程表格，`--output -` 可强制打印到终端。

## Debug / Release 工作流

| | Debug | Release |
| --- | --- | --- |
| 定位 | 调试 + 本地测试 | 发布 + 线上测试 |
| 入口 | `npm run debug` | `npm run release` |
| 产物 | `dist/debug/` | `dist/release/` + `npm pack` 发布包 |
| source map | `.js.map`，内联源码内容 | 私有 `.js.map` → `dist/release-maps/`，不进包 |
| 类型声明 | 不输出 | `.d.ts`，无声明 map |
| 混淆 | 不混淆 | terser 压缩 + 顶层标识符改写 |

```bash
npm run debug         # typecheck + 本地测试 + Debug 构建
npm run test:local    # 本地源码测试（等价 npm test）
npm run build:debug   # 只构建 dist/debug，VS Code 断点可落到 src/*.ts
npm run build:watch   # 监听 src，增量重写 dist/debug
npm run clean         # 清空 dist 与根目录 tarball

npm run test:online   # 构建混淆 Release + 线上测试（等价 test:release）
npm run verify        # typecheck + 本地测试 + 线上测试
npm run release       # clean + verify + npm pack → dist/*.tgz
npm run pack:release  # 触发 prepack 构建后打包
```

这里的「线上测试」指对 `dist/release` 与 `npm pack` 清单做验证，不访问互联网。`package.json` 的 `main` / `types` / `exports` / `bin` 全部指向混淆后的 `dist/release`；`files` 只打包 release、文档与 README，因此 `src/`、`dist/debug`、`dist/release-maps`、`test/`、`scripts/`、source map 与 tarball 都不会进入发布包。源码只保留在 Git 仓库，`npm run clean` 可在提交或发布前清掉本地中间产物。

Release 的私有 source map 只用于本地诊断：`npm run test:online` 会带 `--enable-source-maps` 运行，测试失败时堆栈仍能定位回 `src/*.ts`；这些 map 不随 `npm pack` 发布。

`npm run release` 会生成 `dist/regex-from-scratch-<version>.tgz`。仓库目前保留 `"private": true`，所以不会自动 `npm publish`；上传 registry 前需要确认包名、版本与凭据，并按需移除 `private`。CLI 的 `debug` 子命令是打印 AST / NFA / DFA 的功能命令，与 Debug 构建模式无关。细节见 [docs/08-build-modes.md](docs/08-build-modes.md)。

## 在 VS Code 中开发

工作区已包含可直接使用的配置：

- `.vscode/settings.json`：固定使用 `node_modules` 内的 TypeScript；相对路径导入、单引号、自动导入优先 `import type`，跟随文件重命名更新导入。
- `.vscode/launch.json`：一键运行 `debug` / `explain` / `visualize` 示例、`demo` 与当前 TS 文件；「调试构建产物（Debug 构建）」会先构建再对 `dist/debug/cli.js` 下断点，「调试构建产物（Release 构建 + 私有 map）」用于检查混淆产物并借助 `dist/release-maps` 还原源码行号；「调试当前测试文件」以进程内方式直接运行，断点可直接命中。
- `.vscode/tasks.json`：`test`、`test:watch`、`typecheck`、`build`、`build:debug`、`build:release`、`test:release`、`verify`、`debug`、`release`、`demo`，以及 explain / visualize 示例任务。
- `.vscode/extensions.json`：推荐 EditorConfig 与 Markdown Mermaid（用于预览 `visualize` 生成的 Markdown 图）。

首次打开若提示 TypeScript 版本，选择 “Use Workspace Version” 即可。

标志位：`-i` 忽略大小写，`-m` 多行锚点，`-s` 点号匹配换行，可组合为 `-ims`。

## 支持的语法

| 语法 | 含义 |
| --- | --- |
| `abc` | 字面量连接 |
| `a\|b` | 选择 |
| `( ... )`、`(?: ... )` | 分组（不捕获） |
| `*`、`+`、`?` | 闭包、正闭包、可选 |
| `{n}`、`{n,}`、`{n,m}` | 有界重复（上限 `maxRepeat`，默认 1000） |
| `.` | 除换行外的任意码点（`s` 标志下匹配任意码点） |
| `[abc]`、`[^abc]`、`[a-z]` | 字符类、否定、范围 |
| `\d \D \w \W \s \S` | 预定义字符类（ASCII 风格，`\s` 含 Unicode 空白） |
| `\n \r \t \f \v \0` | 控制字符 |
| `\xHH`、`\uHHHH`、`\u{1F600}` | 十六进制 / Unicode 码点转义 |
| `^`、`$` | 行首 / 行尾断言（配合 `m` 标志） |

转义字符本身（如 `\.`、`\*`）直接表示字面量。

**暂不支持**：捕获组、反向引用、前后瞻、`\b` 单词边界、懒惰量词、Unicode 属性转义 `\p{...}`、内联标志 `(?i)`。

## 语义约定

- **最左最长**：先选最早起点，再在该起点取最长匹配。这与 JavaScript 的「最左优先、交替从左到右」不同，例如 `a|ab` 对 `"ab"` 返回 `"ab"`。
- **空匹配推进**：`findAll` / `replace` 遇到空匹配时按一个 Unicode 码点前进，避免死循环；末尾允许最后一个空匹配，与原生 `RegExp` 一致。
- **索引单位**：`index/end` 使用 UTF-16 下标（与 JS 字符串一致），内部推进按码点。
- **锚点**：`$` 在非多行模式下也匹配「末尾换行符之前」的位置（与 JS 一致）。
- **DFA 与锚点**：`^`/`$` 依赖输入位置，含锚点的模式调用 `toDFA()` 会抛出 `RegexCompileError`，请使用 NFA 匹配。
- **大小写折叠**：`i` 标志在**取反之前**折叠，因此 `[^a]/i` 会同时排除 `a` 和 `A`。

## 架构

| 阶段 | 文件 | 关键点 |
| --- | --- | --- |
| 字符集 | `src/charset.ts` | 有序不重叠区间；并/交/补/大小写折叠；`[0, 0x10FFFF]` |
| 词法 | `src/lexer.ts` | 转义、字符类、区间量词；拒绝未支持语法并报位置 |
| 语法 | `src/parser.ts` | 递归下降：选择 → 连接 → 重复 → 原子 |
| AST | `src/ast.ts` | `empty / charset / concat / alt / repeat / assert` |
| NFA | `src/nfa.ts` | Thompson 构造；ε 边；量词展开与状态上限保护 |
| DFA | `src/dfa.ts` | 字母表等价类、子集构造、Moore 最小化 |
| 匹配 | `src/matcher.ts` | 带起始位置的集合模拟；零宽断言；最左最长；`search` 暴露步骤回调 |
| 解释 | `src/explain.ts` | AST → 中文结构树；不参与匹配 |
| 追踪 | `src/trace.ts` | 复用 `search` 记录活跃集合快照；文本 / Markdown 表格 |
| API | `src/regex.ts` | 编译、匹配、查找替换、explain/trace、DFA 缓存 |
| CLI | `src/cli.ts` | 调试与可视化入口 |
| 可视化 | `src/visualize.ts` | AST/NFA/DFA → Mermaid Markdown / 独立 HTML |

一个有意思的细节：`(a|b)*abb` 的**原始子集构造**会得到 5 个状态，因为 Thompson 构造中的 ε 分支让「起点」与「读入一个 b 后」的 NFA 状态集合不同；做分区细化最小化后才合并为教科书里的经典 4 状态 DFA。测试同时断言了这两个数字。

## 项目结构

```
src/        引擎实现（charset → lexer → parser → nfa → dfa → matcher → regex，另有 explain / trace / visualize）
test/       单元测试、NFA/DFA 等价性、原生 RegExp 对拍、解释/追踪、CLI/可视化测试
            test/release/ 从 dist/release 加载构建产物，并校验私有 map 可诊断且不会打包
examples/   可运行的管线演示
scripts/    构建、混淆与清理脚本
docs/       理论说明（词法/语法、Thompson、子集构造、最小化、匹配、测试、可视化、可解释性、构建模式）
dist/       构建产物：debug/、release/、release-maps/、*.tgz（已 gitignore）
```

## 测试

```bash
npm run test:local   # 本地测试：86 个，直接运行 src/*.ts
npm run test:online  # 线上测试：6 个，加载混淆后的 dist/release
npm run verify       # typecheck + 本地测试 + 线上测试
```

覆盖内容：

- 字符集归一化、集合运算、大小写折叠；
- 词法与语法错误、错误位置；
- NFA 匹配语义（ε 环、空串、量词、字符类、锚点、Unicode）；
- DFA 与 NFA 的语言等价性（穷举短串）、最小化等价性与幂等性；
- 与原生 `RegExp` 的布尔/整串对拍，以及种子化随机模糊测试；
- explain 结构说明（量词、字符集、锚点、转义）与 trace 逐步快照（最左最长剪枝、零宽断言、Unicode 位置）；
- trace 结果与 `exec` 一致、`trace(nfa, ...)` 与 `Regex.trace` 等价；
- docs/07 中的教学示例由 `test/teaching.test.ts` 直接读取并逐字校验，防止文档与实现漂移；
- CLI 各子命令（含 `explain`、`visualize --input`）、退出码与调试输出；
- Release 产物冒烟：混淆检查、包名自引用、`exports` 映射、CLI 执行、声明文件、无源码/map、私有 map 可映射回 TypeScript，以及 `npm pack` 清单检查。

## 文档

- [docs/01-lexer-parser.md](docs/01-lexer-parser.md)：词法分析与递归下降
- [docs/02-thompson-nfa.md](docs/02-thompson-nfa.md)：Thompson 构造
- [docs/03-dfa.md](docs/03-dfa.md)：子集构造与 DFA 最小化
- [docs/04-matching.md](docs/04-matching.md)：集合模拟与最左最长
- [docs/05-testing.md](docs/05-testing.md)：测试策略与对拍方法
- [docs/06-visualization.md](docs/06-visualization.md)：Markdown / HTML 图结构可视化
- [docs/07-explain-trace.md](docs/07-explain-trace.md)：结构说明与匹配过程追踪
- [docs/08-build-modes.md](docs/08-build-modes.md)：Debug / Release 构建、产物与验收

## 限制与路线图

- [ ] 捕获组与反向引用（需要扩展 NFA / 回溯或 tagged DFA）
- [ ] 前后瞻断言
- [ ] 懒惰量词与占有量词
- [ ] Unicode 属性转义与更完整的 `\w`
- [ ] DFA 直接执行匹配（当前 DFA 主要用于教学与整串判定）
- [ ] 基于 DFA 的批量扫描与最长匹配词法分析器示例

## License

MIT
