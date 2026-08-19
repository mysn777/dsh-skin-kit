import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { buildClientSource } from '../src/build.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('lib/client.js 和 src 保持同步（改了源码别忘了 npm run build）', () => {
  const built = buildClientSource();
  const committed = readFileSync(join(root, 'lib', 'client.js'), 'utf8');
  assert.equal(
    committed,
    built,
    'lib/client.js 已经过期。跑一次 `npm run build` 再提交——用户是直接从仓库装的，不会自己构建。',
  );
});

test('构建产物是一个合法的 ModuleLoader 信封', () => {
  const source = buildClientSource();
  assert.match(source, /^\/\/ 本文件由/);
  assert.match(source, /window\.__ModuleLoader__\.load\(\{/);
  assert.match(source, /id: "dsh-skin-kit"/);
  assert.match(source, /exports\.apply = apply;/);
  assert.match(source, /exports\.inject = \["slots"\];/);
  // ESM 关键字必须被剥干净，否则浏览器直接语法错误
  assert.doesNotMatch(source, /^\s*import\s+\{/m);
  assert.doesNotMatch(source, /^\s*export\s+(const|function|\{)/m);
});

test('构建产物语法正确', () => {
  // new Function 只解析不执行，语法有问题会当场抛错
  assert.doesNotThrow(() => new Function(buildClientSource()));
});

test('客户端自带皮肤编译器（换皮肤不必等服务端往返）', () => {
  const source = buildClientSource();
  assert.match(source, /function compileSkin\(/);
  assert.match(source, /function buildTokens\(/);
  assert.match(source, /function renderBackdrop\(/);
  assert.match(source, /\.dsh-skin-kit-settings-shell\{[^}]*--dsk-alpha:\.7;[^}]*background:var\(--dsk-settings-bg/);
  assert.doesNotMatch(source, /\.dsk-panel\{[^}]*background:/, '不能只给皮肤工坊内容叠第二层背景');
  assert.match(source, /children: '上传壁纸'/);
  assert.match(source, /children: '清除壁纸'/);
  assert.doesNotMatch(source, /只换壁纸|生成整套皮肤/, '壁纸区只能保留上传和清除两个动作');
  assert.match(source, /已保留原视频画质/);
});
