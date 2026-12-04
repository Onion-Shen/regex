import { mkdir, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { minify } from 'terser';

const directory = process.argv[2] ?? 'dist/release';
const mapsDirectory = process.argv[3] ?? 'dist/release-maps';
const files = (await readdir(directory)).filter((file) => file.endsWith('.js'));

if (files.length === 0) {
  throw new Error(`没有找到可混淆的 JS：${directory}`);
}

// 私有 source map 只用于本地诊断；它不作为 npm 发布包的一部分。
await rm(mapsDirectory, { recursive: true, force: true });
await mkdir(mapsDirectory, { recursive: true });

for (const file of files) {
  const path = join(directory, file);
  const inputMapPath = `${path}.map`;
  const mapPath = join(mapsDirectory, `${file}.map`);
  const mapUrl = relative(directory, mapPath).split(sep).join('/');
  const source = await readFile(path, 'utf8');
  const inputMap = JSON.parse(await readFile(inputMapPath, 'utf8'));

  const result = await minify(source, {
    module: true,
    compress: {
      passes: 2,
      drop_debugger: true,
    },
    mangle: {
      toplevel: true,
    },
    format: {
      comments: false,
    },
    sourceMap: {
      content: inputMap,
      filename: file,
      url: mapUrl,
      includeSources: true,
    },
  });

  if (typeof result.code !== 'string' || typeof result.map !== 'string') {
    throw new Error(`混淆失败：${path}`);
  }

  await writeFile(path, result.code, 'utf8');
  await writeFile(mapPath, result.map, 'utf8');
  await unlink(inputMapPath);
}

console.log(
  `已混淆 ${files.length} 个文件：${directory}（私有 source map：${mapsDirectory}）`,
);
