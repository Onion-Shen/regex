# 08 · Debug / Release 构建

对应文件：`tsconfig.build.json`、`tsconfig.debug.json`、`tsconfig.release.json`、`scripts/obfuscate.mjs`、`scripts/clean.mjs`、`scripts/clean-packs.mjs`、`test/release/smoke.test.mjs`。

## 1. 两种模式分别做什么

Debug 与 Release 只改变**构建、混淆与验证方式**，不改变引擎的匹配语义：

| | Debug | Release |
| --- | --- | --- |
| 定位 | 调试 + 本地测试 | 发布 + 线上测试 |
| 入口 | `npm run debug` | `npm run release` |
| 构建 | `npm run build:debug` | `npm run build:release` |
| 测试 | `npm run test:local`（源码） | `npm run test:online`（构建产物） |
| 输出 | `dist/debug/` | `dist/release/` + `dist/release-maps/` + `npm pack` 发布包 |
| JS source map | `.js.map`，内联源码内容 | 私有 `.js.map` → `dist/release-maps/`，不进入发布包 |
| 类型声明 | 不输出 | `.d.ts`，不输出声明 map |
| 混淆 | 不混淆 | terser 压缩 + 顶层标识符改写 |
| 包入口 | 不使用 | `package.json` 的 `main` / `types` / `exports` |

这里说的「线上测试」不是访问互联网，而是**对发布产物做验证**：加载 `dist/release`、运行构建后的 CLI、检查 `npm pack` 会带哪些文件。它和直接跑 `src/*.ts` 的本地测试是两条线。

两个聚合命令：

```bash
npm run debug    # typecheck → 本地测试 → 构建 dist/debug
npm run release  # 清空产物 → typecheck → 本地测试 → 线上测试 → 生成发布包
```

`npm run build` 等价于 `npm run build:release`，保留给习惯单一构建命令的场景。

## 2. 为什么不在运行时切模式

有些项目用 `NODE_ENV` 在运行时切换日志或断言。本引擎**不这样做**：

- 两套构建的源码完全相同，本地测试与线上测试断言的语义也相同；
- 避免出现「Debug 能匹配、Release 不能」这类只在某一模式复现的问题；
- 教学项目更应该让模式差异停留在工具链层面，而不是藏进业务分支。

唯一容易混淆的是 CLI 的 `debug` 子命令：它打印 AST / NFA / DFA，属于**功能命令**，与 Debug 构建无关。

## 3. Debug：调试 + 本地测试

```bash
npm run debug         # typecheck + test:local + build:debug
npm run test:local    # 只跑源码测试（等价 npm test）
npm run build:watch   # 监听模式，修改 src 后增量重写 dist/debug
node dist/debug/cli.js debug '(a|b)*abb' --min
```

产物结构：

```
dist/debug/
  cli.js
  cli.js.map        ← sources 指向 ../../src/cli.ts，sourcesContent 内联源码
  regex.js
  ...
```

`sourceMap` 与 `inlineSources` 同时开启后，即使把 `dist/debug` 单独拷走，调试器也能根据 map 里的源码内容定位到 TypeScript 行号。

VS Code 的「调试构建产物（Debug 构建）」配置会先执行 `build:debug`，再以 `dist/debug/cli.js` 为入口启动，断点直接落在 `src/*.ts` 上。日常开发也可以继续使用「运行当前 TS 文件」：Node 原生类型剥离会直接执行源码，没有构建步骤。

## 4. Release：发布 + 线上测试

```bash
npm run test:online    # 构建 dist/release + 私有 map，再跑产物测试（等价 test:release）
npm run verify         # typecheck + 本地测试 + 线上测试
npm run release        # clean + verify + npm pack → dist/*.tgz
npm run pack:release   # 触发 prepack 构建后打包
```

构建顺序是 `tsc → terser`：TypeScript 先输出 ESM、`.d.ts` 与原始 `.js.map`；`scripts/obfuscate.mjs` 再把每个 JS 压缩混淆，同时把上游 map 合并成**私有 source map** 写入 `dist/release-maps/`，最后删掉 `dist/release` 里的原始 map。混淆开启 `compress` 与 `mangle.toplevel`，但**不改写导出名**，因此 `exports` 与 `bin` 入口保持不变。`terser` 只是开发依赖，不会成为运行时依赖。

产物结构：

```
dist/release/
  index.js            ← 已压缩、顶层标识符已改写，末尾指向私有 map
  index.d.ts          ← 公共 API 类型
  cli.js              ← 保留 shebang
  cli.d.ts
  ...
dist/release-maps/
  index.js.map        ← 私有诊断 map，sources 指向 src/*.ts
  ...
dist/regex-from-scratch-<version>.tgz
```

`dist/release` 与发布包里没有任何 source map 或声明 map，也不放 `src/`：源码只保留在 Git 仓库，发布包只带混淆后的 JS、`.d.ts`、文档与 README。混淆后的 JS 仍带有 `//# sourceMappingURL=../release-maps/*.js.map`，但该目录只存在于本地构建环境，因此不会把实现细节带进发布包。

线上测试失败时，用私有 map 定位：

```bash
npm run test:online   # 脚本已带 --enable-source-maps
node --enable-source-maps --test test/release/smoke.test.mjs
node --enable-source-maps dist/release/cli.js full '(a|b)*abb' 'ababb'
```

`--enable-source-maps` 会把压缩后的堆栈还原到 `src/*.ts` 的原始行号。安装后的发布包没有 map，用户侧看不到源码；本地发布门禁仍保留完整的失败分析能力。私有 map 与具体构建一一对应：保留某个构建的 `dist/release-maps` 才能还原该构建的堆栈，重新构建会一起重建 map。

`package.json` 的包入口全部指向 `dist/release`：

```json
{
  "main": "./dist/release/index.js",
  "types": "./dist/release/index.d.ts",
  "exports": {
    ".": { "types": "./dist/release/index.d.ts", "import": "./dist/release/index.js" },
    "./*": { "types": "./dist/release/*.d.ts", "import": "./dist/release/*.js" }
  },
  "bin": { "regex-from-scratch": "./dist/release/cli.js" },
  "files": ["dist/release", "docs", "README.md"]
}
```

`files` 白名单会让 `dist/debug`、`dist/release-maps`、`src/`、`test/`、`scripts/`、source map、根目录 tarball 都不进入发布包；`LICENSE` 与 `package.json` 由 npm 自动带上。冒烟测试会通过 `npm pack --dry-run --json` 直接校验这份清单。

仓库目前保留 `"private": true`，所以 `npm run release` **只生成发布包，不会自动上传 registry**。需要真正 `npm publish` 时，先确认包名、版本与凭据，再按需移除 `private`；`prepublishOnly` 已绑定 `npm run verify`，`prepack` 会重新构建混淆产物。

## 5. 中间产物清理

这些内容只应存在于本地，不应提交 GitHub，也不应进入发布包：

- `dist/debug/`、`dist/release/`、`dist/release-maps/`、`dist/*.tgz`；
- 根目录的 `regex-from-scratch-*.tgz`；
- `*.tsbuildinfo`、`coverage/`、`regex-visualization.html`。

仓库的处理方式：

```bash
npm run clean   # 清空 dist（含 debug/release/私有 map/tarball），并删除根目录同名 tarball
```

- `.gitignore` 已忽略 `dist/`、`*.tgz`、`*.tsbuildinfo`、`coverage/`、`regex-visualization.html`；
- `npm run release` 与 `npm run debug` 都会在构建前清理对应目录，避免旧文件混入；
- `npm run build:release` 会同时清理 `dist/release` 与 `dist/release-maps`，避免新旧模块的 map 对不上；
- `npm run release` 在打包前先执行 `clean`，因此不会把上一次的 debug 产物、私有 map 或 tarball 打进新包；
- 提交前可执行 `git status --short`，确认没有 `dist/`、`*.tgz` 等中间产物。

清理脚本只允许删除 `dist` 下的路径；根目录 tarball 清理只匹配当前包名前缀，不会误删其他文件（见 `scripts/clean-packs.mjs`）。

## 6. Release 冒烟测试

`test/release/smoke.test.mjs` 是仓库里唯一**直接加载构建产物**的测试：

- 通过包名自引用 `import { Regex } from 'regex-from-scratch'`，顺带验证 `exports` 映射；
- 断言匹配、最左最长、DFA 状态数、`explain`、`trace`、Markdown 与 HTML 可视化；
- 用 `node dist/release/cli.js ...` 运行 CLI，并检查生成的 HTML；
- 扫描 `dist/release`：必须存在 `.d.ts`，不能出现 TS 源文件、source map、声明 map 或残留的 `./xxx.ts` 导入；
- 断言 Release JS 已压缩，内部函数名（如 `normalizeIndex`）不再出现；
- 检查 `dist/release-maps`：私有 map 存在、指向 `src/*.ts` 且内联源码，并且不会混入 `dist/release`；
- 读取 `npm pack --dry-run --json` 的文件清单，确认发布包只含 Release 产物、文档与 README，不含 `src/`、`dist/debug`、`dist/release-maps`、`test/`、`scripts/`、map 或 tarball。

它是 `.mjs` 而不是 `.ts`，原因有两个：必须加载编译后的 JavaScript；并且不参与主 `tsconfig` 的类型检查（构建产物在干净检出的仓库里并不存在）。

源码测试与产物测试是两条线：

```bash
npm run test:local   # 86 个源码测试，直接跑 src/*.ts
npm run test:online  # 6 个 release 冒烟测试，跑混淆后的 dist/release
npm run verify       # 两条线都跑
```

## 7. 配置关系

```
tsconfig.json          开发 / typecheck（noEmit，包含 src/test/examples）
└── tsconfig.build.json  构建公共部分（rootDir=src，noEmitOnError）
    ├── tsconfig.debug.json    outDir=dist/debug，sourceMap + inlineSources
    └── tsconfig.release.json  outDir=dist/release，sourceMap + inlineSources + declaration；map 由混淆脚本转存到 dist/release-maps
```

构建后由 `scripts/obfuscate.mjs` 对 Release JS 做 terser 处理。新增源文件时不需要改构建配置：`include` 覆盖整个 `src`，`exports` 的 `./*` 通配符会让新模块自动可被 `regex-from-scratch/模块名` 导入，混淆脚本也会自动处理新生成的 `.js` 并生成对应的私有 map。

## 8. 常见问题

**「线上测试」需要联网吗？**

不需要，也不访问外部服务。它指对 `dist/release` 与 `npm pack` 清单做验证，和线上部署无关。

**混淆能替代源码保护吗？**

不能。terser 只做压缩与标识符改写，属于提高阅读成本的措施，不是加密；真正的秘密不应放进客户端代码。发布包不含 `src/` 与 source map（私有 map 只留在本地 `dist/release-maps`），但算法本身仍可从 JS 逆向理解。

**为什么发布包不带 source map？**

source map 会直接把 TypeScript 源码结构暴露出来，与混淆目标冲突。因此 map 只写到 `dist/release-maps`，不进入 `dist/release`，也不会被 `npm pack` 打包；但本地仍可用 `node --enable-source-maps` 还原堆栈。需要交互式断点时优先使用 Debug 产物或直接运行 `src/*.ts`。

**为什么 `npm run release` 不直接 `npm publish`？**

上传 registry 需要包名、版本、许可证与账号权限，而且不可撤销。当前命令把「清理 + 构建 + 两条测试线 + 混淆 + 生成 tarball」作为可复现的发布门禁，上传动作留给人工确认。

**直接运行 `node --test test/release/smoke.test.mjs` 报找不到包？**

冒烟测试要求先有 `dist/release`。使用 `npm run test:online`（或 `test:release`），它会自动构建；或在运行前执行 `npm run build:release`。直接运行测试文件时请带 `--enable-source-maps`，否则失败堆栈会停留在混淆后的 JS 行号：

```bash
node --enable-source-maps --test test/release/smoke.test.mjs
```

**可以只清空某一套产物吗？**

可以。`npm run clean` 清空整个 `dist` 并删除根目录 tarball；`node scripts/clean.mjs dist/debug`、`node scripts/clean.mjs dist/release` 或 `node scripts/clean.mjs dist/release-maps` 只清对应目录。根目录 tarball 也可单独执行 `node scripts/clean-packs.mjs`。`npm run build:release` 会自动一起清理 `dist/release` 与 `dist/release-maps`，避免旧 map 与新 JS 错位。
