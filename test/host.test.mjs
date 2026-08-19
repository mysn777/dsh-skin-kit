import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';

import { API_PREFIX, makeRoutes } from '../src/host/index.mjs';
import { readConfig } from '../src/store.mjs';

/**
 * 用一台真的 http 服务器跑路由，dispatch 语义照抄 DSH 的 webServer：
 * 先精确匹配，再前缀匹配。这样不用起 DSH 就能验证 host 半。
 */
let home;
let server;
let base;

before(async () => {
  home = mkdtempSync(join(tmpdir(), 'dsh-skin-kit-host-'));
  const routes = makeRoutes(home);
  const exact = new Map(routes.filter((r) => r.kind === 'exact').map((r) => [r.path, r]));
  const prefixes = routes.filter((r) => r.kind === 'prefix');
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    const hit = exact.get(path) ?? prefixes.find((r) => path.startsWith(r.path));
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
  assert.equal(state.skins.length, 6);
  // 客户端要靠这些字段本地编译，缺一不可
  for (const skin of state.skins) {
    assert.ok(skin.palette.base && skin.palette.accent);
    assert.ok(Array.isArray(skin.swatch) && skin.swatch.length === 4);
    assert.ok(skin.defaults);
  }
});

test('POST /config 换皮肤并落盘', async () => {
  const next = await postJson(`${API_PREFIX}/config`, { skin: 'neon-grid' });
  assert.equal(next.config.skin, 'neon-grid');
  assert.equal(readConfig(home).skin, 'neon-grid', '必须真的写进 config.json');
});

test('POST /config 会夹住越界参数', async () => {
  const next = await postJson(`${API_PREFIX}/config`, { params: { alpha: 99, blur: -5 } });
  assert.equal(next.config.params.alpha, 1);
  assert.equal(next.config.params.blur, 0);
});

test('GET /css 渲染出当前皮肤的样式表', async () => {
  const out = await getJson(`${API_PREFIX}/css`);
  assert.equal(out.skin, 'neon-grid');
  assert.match(out.css, /body\[data-dsh-skin-kit\]/);
});

test('壁纸上传后能被伺服回来，内容一模一样', async () => {
  // 一个最小的合法 PNG（1×1 透明像素）
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  const uploaded = await fetch(`${base}${API_PREFIX}/wallpaper?ext=png&name=dot.png`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: png,
  }).then((r) => r.json());
  assert.equal(uploaded.ok, true);
  assert.equal(uploaded.wallpaper.type, 'image');

  const served = await fetch(`${base}${API_PREFIX}/wallpaper/${uploaded.wallpaper.id}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  const bytes = Buffer.from(await served.arrayBuffer());
  assert.deepEqual(bytes, png, '取回的字节必须和上传的一致');

  // 设为当前壁纸后，编译出来的 CSS 应当带媒体元素
  await postJson(`${API_PREFIX}/config`, { wallpaper: uploaded.wallpaper });
  const css = await getJson(`${API_PREFIX}/css`);
  assert.equal(css.media.type, 'image');
  assert.equal(css.media.src, `${API_PREFIX}/wallpaper/${uploaded.wallpaper.id}`);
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

test('跨站请求被挡掉', async () => {
  const res = await fetch(`${base}${API_PREFIX}/config`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' },
    body: JSON.stringify({ skin: 'deep-space' }),
  });
  assert.equal(res.status, 403);
  assert.equal(readConfig(home).skin, 'neon-grid', '配置不应被跨站请求改动');
});

test('导出再导入，皮肤和壁纸都还在', async () => {
  const exported = await postJson(`${API_PREFIX}/export`, { id: 'neon-grid' });
  assert.equal(exported.pack.format, 'dshskin');
  assert.ok(exported.pack.wallpaper, '当前壁纸应当一起打包');

  const imported = await postJson(`${API_PREFIX}/import`, { pack: exported.pack, rename: 'neon-grid-copy' });
  assert.equal(imported.id, 'neon-grid-copy');
  const state = await getJson(`${API_PREFIX}/state`);
  assert.equal(state.skins.length, 7);
  assert.equal(state.config.skin, 'neon-grid-copy');
});

test('自建皮肤删得掉，内置皮肤删不掉', async () => {
  const removed = await postJson(`${API_PREFIX}/skins/delete`, { id: 'neon-grid-copy' });
  assert.equal(removed.ok, true);
  const builtin = await postJson(`${API_PREFIX}/skins/delete`, { id: 'neon-grid' });
  assert.equal(builtin.ok, false);
  const state = await getJson(`${API_PREFIX}/state`);
  assert.equal(state.skins.length, 6);
});

test('坏方法直接 405，不会误改状态', async () => {
  const res = await fetch(`${base}${API_PREFIX}/state`, { method: 'POST' });
  assert.equal(res.status, 405);
});
