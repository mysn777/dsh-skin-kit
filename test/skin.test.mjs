import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  compileSkin,
  clampParam,
  isValidSkinId,
  metaOf,
  normalizeParams,
  normalizeRecipe,
  resolveWallpaper,
} from '../src/skin.mjs';
import { builtinSkinsDir } from '../src/store.mjs';
import { buildTokens } from '../src/tokens.mjs';
import { contrast, ensureVivid, fromHsl, toHsl } from '../src/color.mjs';

const builtins = readdirSync(builtinSkinsDir())
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(join(builtinSkinsDir(), f), 'utf8')));

const EXPECTED_BUILTIN_IDS = [
  'bikini-breeze',
  'chalk-cliffs',
  'cloud-orbit',
  'cold-anime',
  'fuji-night',
  'glacier-river',
  'ocean-avenue',
  'seaside-study',
  'skyward-blue',
  'twilight-lake',
];

test('内置皮肤由十张默认壁纸一对一生成，并共用桌面优先的默认参数', () => {
  assert.equal(builtins.length, 10);
  assert.equal(new Set(builtins.map((r) => r.id)).size, 10);
  assert.deepEqual(builtins.map((r) => r.id).sort(), EXPECTED_BUILTIN_IDS);
  for (const recipe of builtins) {
    assert.deepEqual(recipe.defaults, { alpha: 0.15, blur: 0, brightness: 1.6 }, `${recipe.id} 默认参数不一致`);
  }
});

test('每套内置皮肤都登记一张合法且不超过 600KB 的随包壁纸', () => {
  const assetsDir = join(builtinSkinsDir(), 'assets');
  const names = new Set();
  for (const recipe of builtins) {
    assert.match(recipe.asset, /^[a-z0-9-]+\.(webp|jpg|png)$/, `${recipe.id} 没有合法 asset`);
    assert.ok(!names.has(recipe.asset), `${recipe.asset} 被多套内置皮肤重复使用`);
    names.add(recipe.asset);
    const file = join(assetsDir, recipe.asset);
    assert.ok(existsSync(file), `${recipe.id} 登记的 ${recipe.asset} 不存在`);
  }
  for (const entry of readdirSync(assetsDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const bytes = statSync(join(assetsDir, entry.name)).size;
    assert.ok(bytes <= 600 * 1024, `${entry.name} 有 ${bytes} 字节，超过 600KB 闸门`);
  }
});

test('每套内置皮肤都能编译出 CSS', () => {
  for (const recipe of builtins) {
    const out = compileSkin(recipe);
    assert.ok(out.css.length > 1000, `${recipe.id} 的 CSS 太短`);
    assert.match(out.css, /body\[data-dsh-skin-kit\]/);
    assert.match(out.css, /\.dsh-skin-kit-backdrop/);
    assert.equal(out.id, recipe.id);
  }
});

test('80 个 --dsw-* 令牌一个不少', () => {
  const tokens = buildTokens({ base: '#101820', accent: '#5aa9ff', text: '#eef4ff', mode: 'dark', alpha: 0.7 });
  assert.equal(Object.keys(tokens).length, 80);
  for (const name of Object.keys(tokens)) assert.match(name, /^dsw-(alias|specific)-/);
});

test('三个实时参数都以 CSS 变量出现，滑杆才能不重算样式表就生效', () => {
  const css = compileSkin(builtins[0]).css;
  assert.match(css, /--dsk-alpha:/);
  assert.match(css, /--dsk-blur:/);
  assert.match(css, /--dsk-brightness:/);
  assert.match(css, /--dsk-settings-bg: rgba\([^;]+, 0\.7\);/, '整个设置界面必须固定为 70% 不透明度');
  // 面板底色必须引用变量，而不是把透明度写死成十六进制
  assert.match(css, /--dsw-alias-bg-base: rgb\(\d+ \d+ \d+ \/ var\(--dsk-alpha/);
  assert.match(css, /filter: blur\(calc\(var\(--dsk-blur/);
});

test('参数越界会被夹回合法区间', () => {
  assert.equal(clampParam('alpha', 5), 1);
  assert.equal(clampParam('alpha', -3), 0.15);
  assert.equal(clampParam('blur', 999), 40);
  assert.equal(clampParam('brightness', 'abc'), 1.6);
  assert.deepEqual(normalizeParams({}), { alpha: 0.15, blur: 0, brightness: 1.6 });
  const params = normalizeParams({ alpha: 0.5 }, { alpha: 0.9, blur: 7, brightness: 0.8 });
  assert.equal(params.alpha, 0.5);
  assert.equal(params.blur, 7);
});

test('非法皮肤 id 一律拒绝（不能被当成路径用）', () => {
  assert.ok(isValidSkinId('my-skin-1'));
  assert.ok(!isValidSkinId('../../etc/passwd'));
  assert.ok(!isValidSkinId('Has Upper'));
  assert.ok(!isValidSkinId(''));
  assert.throws(() => normalizeRecipe({ id: '../x', palette: { base: '#000', accent: '#fff' } }));
});

test('配方缺颜色时报错，而不是生成一套坏 CSS', () => {
  assert.throws(() => normalizeRecipe({ id: 'x', palette: { base: 'not-a-color', accent: '#fff' } }), /十六进制/);
  assert.throws(() => normalizeRecipe({ id: 'x' }), /palette/);
});

test('asset 文件名只接受小写 ASCII 图片名', () => {
  const base = { id: 'asset-demo', palette: { base: '#101820', accent: '#5aa9ff' } };
  for (const asset of ['wallpaper.webp', 'wallpaper-2.jpg', 'wallpaper2.png']) {
    assert.equal(normalizeRecipe({ ...base, asset }).asset, asset);
  }
  for (const asset of ['../wallpaper.png', 'folder/wallpaper.png', 'wallpaper.jpeg', 'Wallpaper.png', 'wallpaper..png']) {
    assert.throws(() => normalizeRecipe({ ...base, asset }), /asset/);
  }
});

test('壁纸解析优先级是用户覆盖 > 配方 wallpaper > 配方 asset > 程序化背景', () => {
  const base = {
    id: 'asset-demo',
    palette: { base: '#101820', accent: '#5aa9ff' },
    asset: 'wallpaper.webp',
  };
  assert.deepEqual(resolveWallpaper(normalizeRecipe(base), { wallpapers: {} }), {
    asset: 'wallpaper.webp',
    type: 'image',
  });

  const recipeWallpaper = { id: 'aaaaaaaaaaaa', ext: 'jpg', type: 'image', name: 'recipe.jpg' };
  const withRecipeWallpaper = normalizeRecipe({ ...base, wallpaper: recipeWallpaper });
  assert.equal(resolveWallpaper(withRecipeWallpaper, { wallpapers: {} }).id, recipeWallpaper.id);

  const override = { id: 'bbbbbbbbbbbb', ext: 'png', type: 'image', name: 'mine.png' };
  assert.equal(resolveWallpaper(withRecipeWallpaper, { wallpapers: { 'asset-demo': override } }).id, override.id);
  assert.equal(resolveWallpaper(withRecipeWallpaper, { wallpapers: { 'asset-demo': null } }), null);
});

test('传壁纸时改用媒体元素，并且路径原样带出去', () => {
  const out = compileSkin(builtins[0], {}, { wallpaper: { type: 'video', src: '/api/skin-kit/wallpaper/abc123' } });
  assert.equal(out.media.type, 'video');
  assert.equal(out.media.src, '/api/skin-kit/wallpaper/abc123');
  assert.match(out.css, /\.dsh-skin-kit-media/);
});

test('画廊元信息带四色色卡', () => {
  const meta = metaOf(builtins[0]);
  assert.equal(meta.swatch.length, 4);
  for (const color of meta.swatch) assert.match(color, /^#[0-9a-f]{6}$/);
});

test('正文色和面板底色的对比度够读', () => {
  for (const recipe of builtins) {
    const ratio = contrast(recipe.palette.text, recipe.palette.base);
    assert.ok(ratio >= 4.5, `${recipe.id} 正文对比度只有 ${ratio.toFixed(2)}`);
  }
});

test('HSL 往返不丢色相，灰色会被提到能看见的饱和度', () => {
  const round = fromHsl(toHsl('#e41019'));
  assert.equal(round, '#e41019');
  const vivid = ensureVivid('#909399', { minSat: 0.5, minL: 0.48, maxL: 0.7 });
  assert.ok(toHsl(vivid).s >= 0.5);
});
