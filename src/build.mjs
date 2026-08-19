/**
 * 把源码拼成 DSH 前端能加载的 `lib/client.js`。
 *
 * 为什么要拼：DSH 只从 `/plugins/<id>/client.js` 取一个文件，浏览器那边没有模块
 * 解析器，所以四个纯函数模块必须合成单文件。为什么不用打包器：这个项目的卖点之一
 * 就是零构建依赖，用户 `git clone` 下来直接能装，不必先 `npm install` 一堆东西。
 *
 * 做法很朴素：按依赖顺序读源码，去掉 import / export 关键字，塞进 ModuleLoader
 * 的信封里。所以源码有两条纪律：
 *   1. 只能用单行 import；
 *   2. 跨模块的标识符不能重名。
 * `npm test` 里有一条用例会重新构建并比对 lib/client.js，防止改了源码忘了构建。
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** 依赖顺序：被依赖的排前面。 */
const MODULES = ['src/color.mjs', 'src/tokens.mjs', 'src/backdrops.mjs', 'src/skin.mjs'];
const CLIENT = 'src/client/main.js';
const OUTPUT = 'lib/client.js';

const PACKAGE_NAME = 'dsh-skin-kit';

/** 去 ESM 化：删 import 行，脱掉 export 关键字。 */
function deEsm(source, file) {
  const lines = source.split('\n');
  const out = [];
  for (const line of lines) {
    if (/^import\s/.test(line)) {
      if (!/;\s*$/.test(line)) {
        throw new Error(`${file}: 只允许单行 import（构建器不做真正的解析）：${line}`);
      }
      continue;
    }
    if (/^export\s*\{/.test(line)) {
      if (!/\}\s*;?\s*$/.test(line)) throw new Error(`${file}: 只允许单行 export {}：${line}`);
      continue;
    }
    if (/^export\s+default\b/.test(line)) throw new Error(`${file}: 构建器不支持 export default`);
    out.push(line.replace(/^export\s+(const|let|var|function|class|async)\b/, '$1'));
  }
  return out.join('\n');
}

/** 生成 client.js 文本。 */
export function buildClientSource() {
  const parts = [];
  for (const file of MODULES) {
    parts.push(`// ===== ${file} =====`);
    parts.push(deEsm(readFileSync(join(root, file), 'utf8'), file));
  }
  parts.push(`// ===== ${CLIENT} =====`);
  parts.push(deEsm(readFileSync(join(root, CLIENT), 'utf8'), CLIENT));

  const body = parts
    .join('\n\n')
    .split('\n')
    .map((line) => (line.length > 0 ? `\t\t${line}` : line))
    .join('\n');

  return [
    '// 本文件由 `npm run build`（src/build.mjs）生成，不要手改。',
    '// 源码在 src/color.mjs · src/tokens.mjs · src/backdrops.mjs · src/skin.mjs · src/client/main.js',
    'window.__ModuleLoader__.load({',
    `\tid: ${JSON.stringify(PACKAGE_NAME)},`,
    '\tfactory: (require) => {',
    '\t\tvar module = { exports: {} };',
    '\t\tvar exports = module.exports;',
    '\t\tObject.defineProperty(exports, Symbol.toStringTag, { value: "Module" });',
    '',
    body,
    '',
    '\t\texports.apply = apply;',
    '\t\texports.inject = ["slots"];',
    '\t\t// 内部把手，只给 test/client.test.mjs 用；DSH 运行时不读这个字段。',
    '\t\texports.__test = { mountSkin, unmountSkin, pokeLiveVar, compileFromState, compileSkin, createSkinStore, wallpaperLabel, bindSettingsShell };',
    '\t\treturn module.exports;',
    '\t},',
    '});',
    '',
  ].join('\n');
}

/** 写文件；返回是否发生了变化。 */
export function build() {
  const source = buildClientSource();
  const target = join(root, OUTPUT);
  mkdirSync(dirname(target), { recursive: true });
  let previous = null;
  try {
    previous = readFileSync(target, 'utf8');
  } catch {
    /* 首次构建 */
  }
  if (previous === source) return { changed: false, bytes: source.length, target };
  writeFileSync(target, source, 'utf8');
  return { changed: true, bytes: source.length, target };
}

if (process.argv[1] && process.argv[1].endsWith('build.mjs')) {
  const result = build();
  console.log(`${result.changed ? '已生成' : '无变化'} ${OUTPUT}（${result.bytes} 字节）`);
}
