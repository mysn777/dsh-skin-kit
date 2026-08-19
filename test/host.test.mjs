import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, before } from 'node:test';

import { API_PREFIX, makeRoutes } from '../src/host/index.mjs';
import { readConfig, saveUserSkin } from '../src/store.mjs';

const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

/**
 * 用一台真的 http 服务器跑路由，不用起 DSH 就能验证 host 半。
 *
 * dispatch 必须**逐字照抄** DSH webServer 的 match()：先查 exact 表，再在
 * prefix 表里取最长匹配，且前缀判定是 `pathname === prefix ||
 * pathname.startsWith(prefix + '/')`。
 *
 * 这段注释是有来历的：早先这里图省事写成 `path.startsWith(r.path)`，比真实规则
 * 宽松，结果一条注册成 `/wallpaper/`（带尾斜杠）的前缀路由在测试里一路绿灯，
 * 到了真 DSH 上直接 404。假分发器比真的宽松，等于没测。
 */
function matchRoute(routes, pathname) {
  const exact = routes.find((r) => r.kind === 'exact' && r.path === pathname);
  if (exact) return exact;
  let best;
  for (const route of routes) {
    if (route.kind !== 'prefix') continue;
    if (pathname !== route.path && !pathname.startsWith(`${route.path}/`)) continue;
    if (best === undefined || route.path.length > best.path.length) best = route;
  }
  return best;
}

let home;
let server;
let base;

before(async () => {
  home = mkdtempSync(join(tmpdir(), 'dsh-skin-kit-host-'));
  const routes = makeRoutes(home, { assetsDir: FIXTURES_DIR });
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    const hit = matchRoute(routes, path);
    if (!hit) {
      res.writeHead(404).end('no route');
      return;
    }
    hit.handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(home, { recursive: true, force: true });
});

const getJson = (path) => fetch(base + path).then((r) => r.json());
const postJson = (path, body) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => r.json());

test('GET /state 给出配置和全部皮肤配方', async () => {
  const state = await getJson(`${API_PREFIX}/state`);
  assert.equal(state.ok, true);
  assert.equal(state.config.skin, null);
  assert.deepEqual(state.config.params, { alpha: 0.15, blur: 0, brightness: 1.6 });
  assert.equal(state.skins.length, 10);
  // 客户端要靠这些字段本地编译，缺一不可
  for (const skin of state.skins) {
    assert.ok(skin.palette.base && skin.palette.accent);
    assert.ok(Array.isArray(skin.swatch) && skin.swatch.length === 4);
    assert.ok(skin.defaults);
  }
});

test('POST /config 换皮肤并落盘', async () => {
  const next = await postJson(`${API_PREFIX}/config`, { skin: 'fuji-night' });
  assert.equal(next.config.skin, 'fuji-night');
  assert.equal(readConfig(home).skin, 'fuji-night', '必须真的写进 config.json');
});

test('POST /config 会夹住越界参数', async () => {
  const next = await postJson(`${API_PREFIX}/config`, { params: { alpha: 99, blur: -5 } });
  assert.equal(next.config.params.alpha, 1);
  assert.equal(next.config.params.blur, 0);
});

test('GET /css 渲染出当前皮肤的样式表', async () => {
  const out = await getJson(`${API_PREFIX}/css`);
  assert.equal(out.skin, 'fuji-night');
  assert.match(out.css, /body\[data-dsh-skin-kit\]/);
});

function saveAssetFixtureRecipe() {
  return saveUserSkin(home, {
    id: 'asset-fixture',
    name: '资产路由夹具',
    mode: 'dark',
    palette: { base: '#101820', accent: '#ff4a3d', text: '#ffffff' },
    backdrop: { kind: 'mesh' },
    defaults: { alpha: 0.7, blur: 0, brightness: 1 },
    asset: 'solid-red.png',
  });
}

test('随包资产按 skinId 取回原字节、正确类型并带长缓存', async () => {
  saveAssetFixtureRecipe();
  await postJson(`${API_PREFIX}/config`, { skin: 'asset-fixture' });

  const css = await getJson(`${API_PREFIX}/css`);
  assert.equal(css.media.type, 'image');
  assert.equal(css.media.src, `${API_PREFIX}/asset/asset-fixture`);

  const served = await fetch(`${base}${API_PREFIX}/asset/asset-fixture`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  assert.match(served.headers.get('cache-control'), /max-age=31536000/);
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), readFileSync(join(FIXTURES_DIR, 'solid-red.png')));
});

test('随包资产路由拒绝跨站请求', async () => {
  saveAssetFixtureRecipe();
  const res = await fetch(`${base}${API_PREFIX}/asset/asset-fixture`, {
    headers: { 'sec-fetch-site': 'cross-site' },
  });
  assert.equal(res.status, 403);
});

test('资产 URL 里的路径穿越不会被拿来拼文件路径', async () => {
  const res = await fetch(`${base}${API_PREFIX}/asset/..%2F..%2Fpackage.json`);
  assert.equal(res.status, 404);
});

/** 一个最小的合法 PNG（1×1 透明像素）。 */
const DOT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** 两张 8×8 纯色 PNG，画面确实不同，用来验证两套皮肤各带各的壁纸。 */
const RED_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAFElEQVR4nGM8o6jEgA2wYBUdtBIA3sQBLa43+mMAAAAASUVORK5CYII=',
  'base64',
);
const BLUE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAFElEQVR4nGNUdD7DgA2wYBUdtBIA9vUBTovZFkQAAAAASUVORK5CYII=',
  'base64',
);
const BLUE_VIDEO = readFileSync(join(FIXTURES_DIR, 'solid-blue.mp4'));

const upload = (query, body) =>
  fetch(`${base}${API_PREFIX}/wallpaper${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body,
  }).then((r) => r.json());

test('壁纸上传后落盘、被设为当前壁纸，并能原样取回', async () => {
  const uploaded = await upload('?ext=png&name=dot.png', DOT_PNG);
  assert.equal(uploaded.ok, true);
  assert.equal(uploaded.wallpaper.type, 'image');
  // 上传即生效，不需要客户端再发一次 config；壁纸挂在当前皮肤名下
  assert.equal(uploaded.state.config.wallpapers[uploaded.state.config.skin].id, uploaded.wallpaper.id);

  const served = await fetch(`${base}${API_PREFIX}/wallpaper/${uploaded.wallpaper.id}`);
  assert.equal(served.status, 200);
  assert.match(served.headers.get('content-type'), /^image\//);
  const bytes = Buffer.from(await served.arrayBuffer());
  assert.ok(bytes.length > 0);
  // id 是落盘内容的哈希前 16 位，取回的字节必须对得上
  assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 16), uploaded.wallpaper.id);

  const css = await getJson(`${API_PREFIX}/css`);
  assert.equal(css.media.type, 'image');
  assert.equal(css.media.src, `${API_PREFIX}/wallpaper/${uploaded.wallpaper.id}`);
});

test('recolor=1 会顺带生成一套新皮肤并启用（界面版的 diy）', async (t) => {
  const limits = await getJson(`${API_PREFIX}/limits`);
  if (!limits.ffmpeg) {
    t.skip('本机没有 ffmpeg，跳过取色生成');
    return;
  }
  const before = (await getJson(`${API_PREFIX}/state`)).skins.length;
  const result = await upload('?ext=png&name=%E6%88%91%E7%9A%84%E5%A3%81%E7%BA%B8.png&recolor=1', DOT_PNG);
  assert.equal(result.ok, true);
  assert.ok(result.skin, '应当返回新皮肤的 id');
  // 中文文件名榨不出 ASCII，id 必须回落到哈希而不是空串
  assert.match(result.skin, /^[a-z0-9][a-z0-9-]*$/);
  assert.equal(result.state.config.skin, result.skin, '新皮肤应当被启用');
  assert.equal(result.state.skins.length, before + 1);
  const created = result.state.skins.find((s) => s.id === result.skin);
  assert.equal(created.builtin, false);
  assert.equal(created.name, '我的壁纸', '显示名保留中文原名');
  assert.deepEqual(created.defaults, { alpha: 0.15, blur: 0, brightness: 1.6 });
});

test('没有 ffmpeg 时上传仍会新增皮肤卡片，不退回覆盖当前皮肤', async () => {
  const before = (await getJson(`${API_PREFIX}/state`)).skins.length;
  const previousPath = process.env.PATH;
  let result;
  try {
    process.env.PATH = '';
    result = await upload('?ext=png&name=no-ffmpeg.png&recolor=1', DOT_PNG);
  } finally {
    process.env.PATH = previousPath;
  }
  assert.equal(result.ok, true);
  assert.ok(result.skin, '即使不能取色，也必须生成一张皮肤卡');
  assert.equal(result.report.ffmpeg, false);
  assert.equal(result.state.skins.length, before + 1);
  assert.ok(result.state.skins.some((skin) => skin.id === result.skin && skin.wallpaper));
});

test('加两张素材 = 皮肤库里多两张卡，互相切换各自带回自己的壁纸', async (t) => {
  const limits = await getJson(`${API_PREFIX}/limits`);
  if (!limits.ffmpeg) {
    t.skip('本机没有 ffmpeg，跳过');
    return;
  }
  // 这条用例复刻的是真实反馈：用户连着加了六个视频，结果皮肤库里一张卡都没多，
  // 而且它们互相覆盖，永远只有最后一张生效。根因是壁纸当时被设计成了全局唯一。
  // 两张必须是**画面**不同的图：壁纸按内容哈希去重，两张长得一样的图会（正确地）
  // 落到同一个文件上，那样测不出问题。
  const red = await upload('?ext=png&name=same.png&recolor=1', RED_PNG);
  const blue = await upload('?ext=png&name=same.png&recolor=1', BLUE_PNG);

  assert.notEqual(red.skin, blue.skin, '两个素材要生成两套不同的皮肤');
  const state = await getJson(`${API_PREFIX}/state`);
  const first = state.skins.find((s) => s.id === red.skin);
  const second = state.skins.find((s) => s.id === blue.skin);
  assert.ok(first && second, '两套皮肤都要出现在皮肤库里');
  assert.ok(first.wallpaper && second.wallpaper, '各自的壁纸要写在各自的配方里');
  assert.notEqual(first.wallpaper.id, second.wallpaper.id, '两套皮肤不能共用一张壁纸');
  assert.notDeepEqual(first.palette, second.palette, '配色必须跟随各自上传内容');

  // 切回第一套，它的壁纸要跟着回来
  await postJson(`${API_PREFIX}/config`, { skin: red.skin });
  const css = await getJson(`${API_PREFIX}/css`);
  assert.equal(css.media.src, `${API_PREFIX}/wallpaper/${first.wallpaper.id}`);
});

test('视频上传后也会生成独立皮肤卡并用 video 媒体', async (t) => {
  const limits = await getJson(`${API_PREFIX}/limits`);
  if (!limits.ffmpeg) {
    t.skip('本机没有 ffmpeg，跳过视频取色生成');
    return;
  }
  // 复刻真实故障：旧皮肤清除过壁纸后，配置里留下同名 null；重新上传不能再被它挡住。
  await postJson(`${API_PREFIX}/config`, { wallpapers: { 'solid-blue': null } });
  const result = await upload('?ext=mp4&name=solid-blue.mp4&recolor=1', BLUE_VIDEO);
  assert.equal(result.ok, true);
  assert.ok(result.skin);
  assert.equal(result.skin, 'solid-blue-2');
  assert.equal(result.report.preserved, true);
  assert.equal(result.report.optimized, false);
  const created = result.state.skins.find((skin) => skin.id === result.skin);
  assert.equal(created.wallpaper.type, 'video');
  assert.deepEqual(created.defaults, { alpha: 0.15, blur: 0, brightness: 1.6 });

  const css = await getJson(`${API_PREFIX}/css`);
  assert.equal(css.media.type, 'video');
  assert.equal(css.media.src, `${API_PREFIX}/wallpaper/${created.wallpaper.id}`);
  const served = await fetch(`${base}${API_PREFIX}/wallpaper/${created.wallpaper.id}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'video/mp4');
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), BLUE_VIDEO, 'mp4 上传后必须保持原始字节');
});

test('prune 不会误删其他皮肤的壁纸', async (t) => {
  const state = await getJson(`${API_PREFIX}/state`);
  const withWallpaper = state.skins.filter((s) => s.wallpaper);
  if (withWallpaper.length < 2) {
    t.skip('需要至少两套带壁纸的皮肤');
    return;
  }
  await postJson(`${API_PREFIX}/prune`, {});
  // 当前只启用了一套皮肤，但另一套的壁纸也必须留着
  for (const skin of withWallpaper) {
    const res = await fetch(`${base}${API_PREFIX}/wallpaper/${skin.wallpaper.id}`);
    assert.equal(res.status, 200, `${skin.id} 的壁纸被误删了`);
  }
});

test('上传走的是压缩管线，report 里说明发生了什么', async () => {
  const result = await upload('?ext=png&name=dot2.png', DOT_PNG);
  assert.ok(result.report, '必须回报处理结果，界面要据此提示用户');
  assert.equal(typeof result.report.ffmpeg, 'boolean');
});

test('不认识的壁纸格式会被拒收', async () => {
  const res = await fetch(`${base}${API_PREFIX}/wallpaper?ext=exe&name=bad.exe`, {
    method: 'POST',
    body: Buffer.from('MZ'),
  });
  assert.equal(res.status, 400);
});

test('壁纸 id 里塞路径穿越拿不到东西', async () => {
  const res = await fetch(`${base}${API_PREFIX}/wallpaper/..%2F..%2Fconfig.json`);
  assert.equal(res.status, 404);
});

test('前缀路由按 DSH 的规则注册：不能带尾斜杠', () => {
  const routes = makeRoutes(home);
  for (const route of routes) {
    if (route.kind !== 'prefix') continue;
    assert.ok(
      !route.path.endsWith('/'),
      `前缀路由 ${route.path} 带了尾斜杠；DSH 匹配的是 prefix + '/'，带尾斜杠会永远 404`,
    );
  }
  // exact 和 prefix 同名是合法的：DSH 用两张表，exact 先查
  const wallpaper = routes.filter((r) => r.path === `${API_PREFIX}/wallpaper`);
  assert.deepEqual(
    wallpaper.map((r) => r.kind).sort(),
    ['exact', 'prefix'],
    '上传用 exact、取文件用 prefix，两条都要在',
  );
});

test('跨站请求被挡掉', async () => {
  const before = readConfig(home).skin;
  const res = await fetch(`${base}${API_PREFIX}/config`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
    body: JSON.stringify({ skin: 'cloud-orbit' }),
  });
  assert.equal(res.status, 403);
  assert.equal(readConfig(home).skin, before, '配置不应被跨站请求改动');
});

test('导出再导入，皮肤和随包资产引用都还在', async () => {
  await postJson(`${API_PREFIX}/config`, { skin: 'fuji-night' });
  const before = (await getJson(`${API_PREFIX}/state`)).skins.length;

  const exported = await postJson(`${API_PREFIX}/export`, { id: 'fuji-night' });
  assert.equal(exported.pack.format, 'dshskin');
  assert.equal(exported.pack.recipe.asset, 'fuji-night.webp');

  const imported = await postJson(`${API_PREFIX}/import`, { pack: exported.pack, rename: 'fuji-night-copy' });
  assert.equal(imported.id, 'fuji-night-copy');
  const state = await getJson(`${API_PREFIX}/state`);
  assert.equal(state.skins.length, before + 1);
  assert.equal(state.config.skin, 'fuji-night-copy');
  assert.equal(state.skins.find((skin) => skin.id === 'fuji-night-copy').asset, 'fuji-night.webp');
});

test('自建皮肤删得掉，内置皮肤删不掉', async () => {
  const before = (await getJson(`${API_PREFIX}/state`)).skins.length;
  const removed = await postJson(`${API_PREFIX}/skins/delete`, { id: 'fuji-night-copy' });
  assert.equal(removed.ok, true);
  const builtin = await postJson(`${API_PREFIX}/skins/delete`, { id: 'fuji-night' });
  assert.equal(builtin.ok, false);
  const state = await getJson(`${API_PREFIX}/state`);
  assert.equal(state.skins.length, before - 1);
  assert.ok(state.skins.some((s) => s.id === 'fuji-night'), '内置皮肤必须还在');
});

test('坏方法直接 405，不会误改状态', async () => {
  const res = await fetch(`${base}${API_PREFIX}/state`, { method: 'POST' });
  assert.equal(res.status, 405);
});
