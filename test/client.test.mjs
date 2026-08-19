import assert from 'node:assert/strict';
import test from 'node:test';

import { buildClientSource } from '../src/build.mjs';

/**
 * 在 Node 里跑客户端 bundle。
 *
 * 客户端半是真正会改用户界面的那一半，光验证"文件能被伺服"证明不了它干了正确的事。
 * 这里搭一个够用的假 DOM，把 bundle 当普通脚本执行，然后断言：
 *   - 挂载后样式表、背景层、遮罩层都在，body 上有皮肤标记
 *   - 带视频壁纸时插的是 <video>，并且静音循环
 *   - 卸载后一切复原，不留残渣（这是 cordis 插件被禁用时的必经路径）
 */

// ---------------------------------------------------------------------------
// 最小 DOM
// ---------------------------------------------------------------------------

function makeElement(tagName, doc) {
  const node = {
    tagName: String(tagName).toUpperCase(),
    children: [],
    parentNode: null,
    attributes: new Map(),
    dataset: {},
    style: {
      _props: new Map(),
      setProperty(name, value) {
        this._props.set(name, value);
      },
      getPropertyValue(name) {
        return this._props.get(name) ?? '';
      },
      removeProperty(name) {
        this._props.delete(name);
      },
    },
    className: '',
    textContent: '',
    setAttribute(name, value) {
      node.attributes.set(name, String(value));
    },
    getAttribute(name) {
      return node.attributes.has(name) ? node.attributes.get(name) : null;
    },
    removeAttribute(name) {
      node.attributes.delete(name);
    },
    hasAttribute(name) {
      return node.attributes.has(name);
    },
    appendChild(child) {
      child.parentNode = node;
      node.children.push(child);
      return child;
    },
    insertBefore(child, before) {
      child.parentNode = node;
      const index = before ? node.children.indexOf(before) : -1;
      if (index >= 0) node.children.splice(index, 0, child);
      else node.children.push(child);
      return child;
    },
    remove() {
      if (!node.parentNode) return;
      node.parentNode.children = node.parentNode.children.filter((c) => c !== node);
      node.parentNode = null;
    },
    querySelectorAll() {
      return [];
    },
    querySelector() {
      return null;
    },
    addEventListener() {},
    removeEventListener() {},
    load() {},
    play() {
      node.__played = true;
      return Promise.resolve();
    },
    pause() {},
  };
  return node;
}

function makeDom() {
  const doc = {
    hidden: false,
    head: null,
    body: null,
    documentElement: null,
    createElement: (tag) => makeElement(tag, doc),
    addEventListener() {},
    removeEventListener() {},
    querySelector() {
      return null;
    },
  };
  doc.head = makeElement('head', doc);
  doc.body = makeElement('body', doc);
  doc.documentElement = makeElement('html', doc);
  Object.defineProperty(doc.body, 'firstChild', {
    get() {
      return doc.body.children[0] ?? null;
    },
  });
  return doc;
}

/** 加载 bundle，返回它 export 出来的东西。 */
function loadBundle(doc, options = {}) {
  const loaded = {};
  const globals = {
    window: {
      __ModuleLoader__: {
        load(descriptor) {
          loaded.descriptor = descriptor;
        },
      },
    },
    document: doc,
    console,
    fetch: options.fetch ?? (() => Promise.reject(new Error('本用例不打网络'))),
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Promise,
    URL,
    Blob: class {},
  };
  const keys = Object.keys(globals);
  // eslint-disable-next-line no-new-func
  const run = new Function(...keys, buildClientSource());
  run(...keys.map((key) => globals[key]));
  const requireStub = (name) => {
    throw new Error(`本用例不提供 ${name}`);
  };
  return loaded.descriptor.factory(requireStub);
}

// ---------------------------------------------------------------------------
// 用例
// ---------------------------------------------------------------------------

test('bundle 注册到 ModuleLoader，并导出 apply / inject', () => {
  const doc = makeDom();
  const exported = loadBundle(doc);
  assert.equal(typeof exported.apply, 'function');
  assert.deepEqual(exported.inject, ['slots']);
  const classOps = [];
  const dialog = {
    classList: {
      add: (name) => classOps.push(['add', name]),
      remove: (name) => classOps.push(['remove', name]),
    },
  };
  const cleanup = exported.__test.bindSettingsShell({
    closest(selector) {
      assert.equal(selector, '[role="dialog"]');
      return dialog;
    },
  });
  assert.deepEqual(classOps, [['add', 'dsh-skin-kit-settings-shell']]);
  cleanup();
  assert.deepEqual(classOps.at(-1), ['remove', 'dsh-skin-kit-settings-shell']);
});

test('挂载皮肤：样式表、背景层、遮罩层、body 标记一个都不少', () => {
  const doc = makeDom();
  const exported = loadBundle(doc);
  const mount = exported.__test.mountSkin;

  mount({ id: 'aurora-flow', css: 'body{--x:1}', media: null });

  assert.equal(doc.body.getAttribute('data-dsh-skin-kit'), 'aurora-flow');
  assert.equal(doc.body.style.getPropertyValue('background-color'), 'transparent');
  assert.equal(doc.head.children.filter((n) => n.tagName === 'STYLE').length, 1);
  const classes = doc.body.children.map((n) => n.className);
  assert.ok(classes.includes('dsh-skin-kit-backdrop'));
  assert.ok(classes.includes('dsh-skin-kit-scrim'));
  // 背景层必须排在最前面，才会被 z-index 压在 UI 底下
  assert.equal(doc.body.children[0].className, 'dsh-skin-kit-backdrop');
});

test('视频壁纸插的是静音循环的 <video>，并且开始播放', () => {
  const doc = makeDom();
  const exported = loadBundle(doc);
  exported.__test.mountSkin({
    id: 'my-video',
    css: '',
    media: { type: 'video', src: '/api/skin-kit/wallpaper/abc' },
  });
  const backdrop = doc.body.children[0];
  const video = backdrop.children[0];
  assert.equal(video.tagName, 'VIDEO');
  assert.equal(video.muted, true);
  assert.equal(video.loop, true);
  assert.equal(video.src, '/api/skin-kit/wallpaper/abc');
  assert.equal(video.__played, true, '没有调用 play()，动态壁纸会停在第一帧');
});

test('图片壁纸插的是 <img>', () => {
  const doc = makeDom();
  const exported = loadBundle(doc);
  exported.__test.mountSkin({ id: 'pic', css: '', media: { type: 'image', src: '/api/skin-kit/wallpaper/x' } });
  assert.equal(doc.body.children[0].children[0].tagName, 'IMG');
});

test('换皮肤不会叠加：第二次挂载前先把上一套卸干净', () => {
  const doc = makeDom();
  const exported = loadBundle(doc);
  exported.__test.mountSkin({ id: 'a', css: 'a{}', media: null });
  exported.__test.mountSkin({ id: 'b', css: 'b{}', media: null });
  assert.equal(doc.head.children.filter((n) => n.tagName === 'STYLE').length, 1);
  assert.equal(doc.body.children.filter((n) => n.className === 'dsh-skin-kit-backdrop').length, 1);
  assert.equal(doc.body.getAttribute('data-dsh-skin-kit'), 'b');
});

test('卸载后界面回到原样，不留残渣', () => {
  const doc = makeDom();
  doc.body.style.setProperty('background-color', 'rgb(1, 2, 3)');
  const exported = loadBundle(doc);
  exported.__test.mountSkin({ id: 'a', css: 'a{}', media: { type: 'video', src: '/v' } });
  exported.__test.unmountSkin();

  assert.equal(doc.body.getAttribute('data-dsh-skin-kit'), null);
  assert.equal(doc.head.children.length, 0);
  assert.equal(doc.body.children.length, 0);
  // 原来的行内背景色要原样还回去
  assert.equal(doc.body.style.getPropertyValue('background-color'), 'rgb(1, 2, 3)');
});

test('拖滑杆只改 CSS 变量，不重算样式表', () => {
  const doc = makeDom();
  const exported = loadBundle(doc);
  exported.__test.mountSkin({ id: 'a', css: 'a{}', media: null });
  const before = doc.head.children[0].textContent;
  exported.__test.pokeLiveVar('alpha', 0.42);
  exported.__test.pokeLiveVar('blur', 18);
  assert.equal(doc.body.style.getPropertyValue('--dsk-alpha'), '0.42');
  assert.equal(doc.body.style.getPropertyValue('--dsk-blur'), '18');
  assert.equal(doc.head.children[0].textContent, before, '样式表不应被重写');
});

test('从服务端状态编译：皮肤 + 壁纸 → 可挂载对象', () => {
  const doc = makeDom();
  const exported = loadBundle(doc);
  const recipe = {
    id: 'demo',
    name: 'Demo',
    mode: 'dark',
    palette: { base: '#101010', accent: '#ff0055', text: '#ffffff' },
    backdrop: { kind: 'mesh' },
    defaults: { alpha: 0.7, blur: 0, brightness: 1 },
    // 壁纸写在配方里：皮肤自带的壁纸
    wallpaper: { id: 'abc123def456', ext: 'mp4', type: 'video', name: 'x.mp4' },
  };
  const compiled = exported.__test.compileFromState({
    config: { skin: 'demo', params: { alpha: 0.6, blur: 4, brightness: 0.9 }, wallpapers: {} },
    skins: [recipe],
  });
  assert.equal(compiled.id, 'demo');
  assert.equal(compiled.media.type, 'video');
  assert.equal(compiled.media.src, '/api/skin-kit/wallpaper/abc123def456');
  assert.match(compiled.css, /--dsk-alpha: 0\.6;/);
});

test('配方带 asset 时编译出指向随包资产路由的图片媒体', () => {
  const doc = makeDom();
  const exported = loadBundle(doc);
  const recipe = {
    id: 'asset-demo',
    name: 'Asset Demo',
    mode: 'dark',
    palette: { base: '#101010', accent: '#4ca6ff', text: '#ffffff' },
    backdrop: { kind: 'mesh' },
    defaults: { alpha: 0.7, blur: 0, brightness: 1 },
    asset: 'solid-red.png',
  };
  const compiled = exported.__test.compileFromState({
    config: { skin: recipe.id, params: recipe.defaults, wallpapers: {} },
    skins: [recipe],
  });
  assert.equal(compiled.media.type, 'image');
  assert.equal(compiled.media.src, '/api/skin-kit/asset/asset-demo');
  assert.equal(exported.__test.wallpaperLabel({ asset: 'solid-red.png', type: 'image' }), 'solid-red.png');
});

test('状态仓库保留 host 返回的插件版本号', async () => {
  const doc = makeDom();
  const recipe = {
    id: 'version-demo',
    name: 'Version Demo',
    mode: 'dark',
    palette: { base: '#101010', accent: '#4ca6ff', text: '#ffffff' },
    backdrop: { kind: 'mesh' },
    defaults: { alpha: 0.7, blur: 0, brightness: 1 },
  };
  const response = {
    ok: true,
    status: 200,
    json: () => Promise.resolve({
      ok: true,
      version: '0.2.0',
      config: { skin: recipe.id, params: recipe.defaults, wallpapers: {} },
      skins: [recipe],
      problems: [],
    }),
  };
  const exported = loadBundle(doc, { fetch: () => Promise.resolve(response) });
  const store = exported.__test.createSkinStore();
  await store.refresh(false);
  assert.equal(store.getState().version, '0.2.0');
});

test('配置里的按皮肤覆盖能盖过配方自带的壁纸', () => {
  const doc = makeDom();
  const exported = loadBundle(doc);
  const recipe = {
    id: 'demo',
    name: 'Demo',
    mode: 'dark',
    palette: { base: '#101010', accent: '#ff0055', text: '#ffffff' },
    backdrop: { kind: 'mesh' },
    defaults: { alpha: 0.7, blur: 0, brightness: 1 },
    wallpaper: { id: 'aaaaaaaaaaaa', ext: 'mp4', type: 'video', name: 'built-in.mp4' },
  };
  const withOverride = exported.__test.compileFromState({
    config: {
      skin: 'demo',
      params: recipe.defaults,
      wallpapers: { demo: { id: 'bbbbbbbbbbbb', ext: 'jpg', type: 'image', name: 'mine.jpg' } },
    },
    skins: [recipe],
  });
  assert.equal(withOverride.media.src, '/api/skin-kit/wallpaper/bbbbbbbbbbbb');

  // 显式存 null = 这套皮肤不要壁纸，要盖住配方自带的那张
  const cleared = exported.__test.compileFromState({
    config: { skin: 'demo', params: recipe.defaults, wallpapers: { demo: null } },
    skins: [recipe],
  });
  assert.equal(cleared.media, null);
});
