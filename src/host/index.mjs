/**
 * DSH host 半：注册 `/api/skin-kit/*` 路由。
 *
 * 设计原则：
 *  1. 只用 node 内置模块。插件被放进 profile 的 node_modules 后，`@deepseek-ai/*`
 *     不保证解析得到（桌面端 profile 就没有），import 一个解析不到的包会让整个
 *     DSH 启动失败。
 *  2. 任何异常都不往外抛。路由挂载失败只打日志——皮肤挂了不该连累 DSH 起不来。
 *  3. 壁纸走 HTTP 路由伺服，不内联进 client.js：DSH 只给插件一条 client.js 静态
 *     路由，如果把视频塞进去，一个 7MB 的 mp4 会变成 10MB 的 JS。
 */

import { createReadStream, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildFromBytes, hasFfmpeg } from '../diy.mjs';
import { compileSkin, metaOf, resolveWallpaper } from '../skin.mjs';
import {
  MAX_WALLPAPER_BYTES,
  WALLPAPER_TYPES,
  deleteUserSkin,
  exportSkin,
  findWallpaper,
  getSkin,
  importSkin,
  listSkins,
  pruneWallpapers,
  readConfig,
  resolveHome,
  saveUserSkin,
  saveWallpaper,
  writeConfig,
} from '../store.mjs';

export const name = 'dsh-skin-kit';
export const inject = ['webServer'];

export const API_PREFIX = '/api/skin-kit';

/**
 * 插件自己的版本号。界面底部会显示它——装了新版却忘了重启 DSH（或者忘了重新
 * install，DSH 加载的是 home 里的那份副本）时，靠肉眼比对界面长相很难发现，
 * 显示一个版本号就一目了然。
 */
const VERSION = (() => {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    return JSON.parse(readFileSync(join(here, '..', '..', 'package.json'), 'utf8')).version ?? '?';
  } catch {
    return '?';
  }
})();

/** 请求体上限，和壁纸上限一致再留一点余量。 */
const MAX_BODY = MAX_WALLPAPER_BYTES + 1024 * 1024;

/** 随包资产比用户壁纸更克制，只开放配方格式允许的三种静图。 */
const ASSET_MIME = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  png: 'image/png',
};

function json(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

/**
 * 同源闸门。浏览器会带 Sec-Fetch-Site；带了但不是同源就拒。没带（老浏览器、
 * curl）时退回比对 Origin 的 host。目的是别让任意网页跨站调本机接口改配置。
 */
function sameOrigin(req, res) {
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') {
    json(res, 403, { ok: false, error: 'cross-site request rejected' });
    return false;
  }
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) {
        json(res, 403, { ok: false, error: 'cross-origin request rejected' });
        return false;
      }
    } catch {
      json(res, 403, { ok: false, error: 'bad origin' });
      return false;
    }
  }
  return true;
}

function requireMethod(req, res, method) {
  if (req.method === method) return true;
  json(res, 405, { ok: false, error: `expected ${method}` });
  return false;
}

/** 收取请求体（二进制）。超限直接掐断，避免被撑爆内存。 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const raw = await readBody(req);
  if (raw.length === 0) return {};
  return JSON.parse(raw.toString('utf8'));
}

/**
 * 当前状态：配置 + 完整皮肤配方清单。
 *
 * 这里故意**不**返回编译好的 CSS：客户端自带同一份编译器，本地现算，换皮肤和
 * 拖滑杆都不用等一次网络往返。服务端只负责持久化和列清单。
 */
function buildState(home) {
  const config = readConfig(home);
  const { skins, problems } = listSkins(home);
  return {
    ok: true,
    version: VERSION,
    config,
    // 配方原样给出，另附画廊卡片要用的色卡
    skins: skins.map((recipe) => ({ ...recipe, swatch: metaOf(recipe).swatch })),
    problems,
  };
}

/** 服务端渲染一次当前皮肤的 CSS：给排查和自动化验证用（curl 一下就能看到）。 */
function buildCss(home) {
  const config = readConfig(home);
  if (!config.skin) return { ok: true, skin: null, css: null, media: null };
  const recipe = getSkin(home, config.skin);
  if (!recipe) return { ok: false, error: `配置里的皮肤 ${config.skin} 不存在` };
  const ref = resolveWallpaper(recipe, config);
  const compiled = compileSkin(recipe, config.params, {
    wallpaper: ref
      ? {
          type: ref.type,
          src: ref.asset ? `${API_PREFIX}/asset/${recipe.id}` : `${API_PREFIX}/wallpaper/${ref.id}`,
        }
      : undefined,
  });
  return { ok: true, skin: compiled.id, css: compiled.css, media: compiled.media, params: compiled.params };
}

/**
 * 每次上传都要新增皮肤卡片。同名文件、重复上传，甚至文件名撞到内置 id 时，
 * 都不能覆盖旧配方；在 40 字符限制内追加递增序号即可。
 */
function nextSkinId(home, preferred) {
  const used = new Set(listSkins(home).skins.map((skin) => skin.id));
  for (const id of Object.keys(readConfig(home).wallpapers)) used.add(id);
  if (!used.has(preferred)) return preferred;
  for (let index = 2; index < 10000; index += 1) {
    const suffix = `-${index}`;
    const stem = preferred.slice(0, 40 - suffix.length).replace(/-+$/, '') || 'skin';
    const candidate = `${stem}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
  throw new Error(`皮肤 id ${preferred} 的同名副本过多`);
}

/** 构造全部路由。抽成纯函数是为了能在测试里直接跑，不必起真的 DSH。 */
export function makeRoutes(homeOverride, options = {}) {
  const home = () => resolveHome(homeOverride);
  const assetsDir = options.assetsDir ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'skins', 'assets');

  const get = (path, run) => ({
    kind: 'exact',
    path,
    handler: (req, res) => {
      if (!requireMethod(req, res, 'GET')) return;
      if (!sameOrigin(req, res)) return;
      Promise.resolve()
        .then(() => run(req))
        .then(
          (value) => json(res, 200, value),
          (error) => json(res, 500, { ok: false, error: String(error && error.message ? error.message : error) }),
        );
    },
  });

  const post = (path, run) => ({
    kind: 'exact',
    path,
    handler: (req, res) => {
      if (!requireMethod(req, res, 'POST')) return;
      if (!sameOrigin(req, res)) return;
      readJsonBody(req)
        .then((body) => run(body && typeof body === 'object' ? body : {}, req))
        .then(
          (value) => json(res, 200, value),
          (error) => json(res, 400, { ok: false, error: String(error && error.message ? error.message : error) }),
        );
    },
  });

  return [
    // 当前状态：配置 + 皮肤清单
    get(`${API_PREFIX}/state`, () => buildState(home())),

    // 服务端渲染的当前 CSS：排查和自动化验证用
    get(`${API_PREFIX}/css`, () => buildCss(home())),

    // 改配置：换皮肤、调参数、换壁纸，都走这里
    post(`${API_PREFIX}/config`, (body) => {
      writeConfig(home(), body);
      return buildState(home());
    }),

    // 存一份用户皮肤（DIY 生成的配方）
    post(`${API_PREFIX}/skins/save`, (body) => {
      const recipe = saveUserSkin(home(), body.recipe ?? body);
      return { ok: true, id: recipe.id, state: buildState(home()) };
    }),

    // 删一份用户皮肤
    post(`${API_PREFIX}/skins/delete`, (body) => {
      const removed = deleteUserSkin(home(), body.id);
      return { ok: removed, state: buildState(home()) };
    }),

    // 导出 .dshskin
    post(`${API_PREFIX}/export`, (body) => ({ ok: true, pack: exportSkin(home(), body.id) })),

    // 导入 .dshskin
    post(`${API_PREFIX}/import`, (body) => {
      const result = importSkin(home(), body.pack ?? body, { rename: body.rename });
      // 壁纸已经跟着配方走了，这里只要切过去
      if (body.activate !== false) writeConfig(home(), { skin: result.recipe.id, params: result.params });
      return { ok: true, id: result.recipe.id, state: buildState(home()) };
    }),

    // 清理没人引用的壁纸
    post(`${API_PREFIX}/prune`, () => ({ ok: true, removed: pruneWallpapers(home()) })),

    // 上传壁纸：原始字节直传，?ext=mp4&name=xxx&recolor=1&skin=<id>
    //
    // 走的是和命令行 `diy` 完全相同的管线：ffmpeg 压缩 + 采样取色。GUI 不能只把
    // 原文件存下来——用户手里的 4K 原片动辄上百 MB，直接当壁纸播会卡死。
    {
      kind: 'exact',
      path: `${API_PREFIX}/wallpaper`,
      handler: (req, res) => {
        if (!requireMethod(req, res, 'POST')) return;
        if (!sameOrigin(req, res)) return;
        const url = new URL(req.url, 'http://127.0.0.1');
        const ext = (url.searchParams.get('ext') ?? '').toLowerCase();
        const label = url.searchParams.get('name') ?? '';
        const recolor = url.searchParams.get('recolor') === '1';
        readBody(req)
          .then((bytes) => {
            const built = buildFromBytes(bytes, ext, { filename: label });
            const saved = saveWallpaper(home(), built.bytes, built.ext, label);
            let skinId = null;
            if (recolor) {
              // 壁纸写进这套新皮肤的配方：这样它在皮肤库里是独立一张卡，
              // 切走再切回来还是这张壁纸，不会被别的壁纸覆盖。
              // 没有 ffmpeg 时 buildFromBytes 会回落到中性配色，但仍然必须新增卡片。
              skinId = nextSkinId(home(), built.recipe.id);
              const recipe = saveUserSkin(home(), { ...built.recipe, id: skinId, wallpaper: saved });
              // 同名旧皮肤可能在覆盖表里留下 null；把本次真实媒体显式写回，确保
              // resolveWallpaper 不会退到程序化渐变。
              writeConfig(home(), {
                skin: recipe.id,
                params: recipe.defaults,
                wallpapers: { [recipe.id]: saved },
              });
            } else {
              // 只保留给旧客户端兼容；当前皮肤工坊不再暴露这条容易误解的路径。
              writeConfig(home(), { wallpaper: saved });
            }
            json(res, 200, {
              ok: true,
              wallpaper: saved,
              skin: skinId,
              report: built.report,
              state: buildState(home()),
            });
          })
          .catch((error) => json(res, 400, { ok: false, error: String(error && error.message ? error.message : error) }));
      },
    },

    // 伺服壁纸文件：客户端 <img src> / <video src> 直接指这里。
    //
    // 注意 path 不能带尾斜杠：DSH 的前缀匹配是
    // `pathname === prefix || pathname.startsWith(prefix + '/')`，
    // 写成 `/wallpaper/` 会让它去比 `/wallpaper//`，永远匹配不上。
    // 和上面那条 exact 同名不冲突——exact 表先查，两张表互不干扰。
    {
      kind: 'prefix',
      path: `${API_PREFIX}/wallpaper`,
      handler: (req, res) => {
        if (!requireMethod(req, res, 'GET')) return;
        const url = new URL(req.url, 'http://127.0.0.1');
        const id = url.pathname.slice(`${API_PREFIX}/wallpaper/`.length);
        const found = findWallpaper(home(), id);
        if (!found) {
          json(res, 404, { ok: false, error: 'wallpaper not found' });
          return;
        }
        let size;
        try {
          size = statSync(found.file).size;
        } catch {
          json(res, 404, { ok: false, error: 'wallpaper not found' });
          return;
        }
        // 内容哈希做文件名，同一 id 内容永不变，可以长缓存
        res.writeHead(200, {
          'content-type': found.mime,
          'content-length': size,
          'cache-control': 'public, max-age=31536000, immutable',
          'accept-ranges': 'none',
        });
        createReadStream(found.file).pipe(res);
      },
    },

    // 伺服随插件分发的静图。URL 里只有 skinId，真正的文件名必须从已经过校验的
    // 配方读取；绝不能把 URL 段直接拼到 assets 目录后面。
    {
      kind: 'prefix',
      path: `${API_PREFIX}/asset`,
      handler: (req, res) => {
        if (!requireMethod(req, res, 'GET')) return;
        if (!sameOrigin(req, res)) return;
        const url = new URL(req.url, 'http://127.0.0.1');
        const skinId = url.pathname.slice(`${API_PREFIX}/asset/`.length);
        const recipe = getSkin(home(), skinId);
        if (!recipe || !recipe.asset) {
          json(res, 404, { ok: false, error: 'asset not found' });
          return;
        }
        const ext = recipe.asset.slice(recipe.asset.lastIndexOf('.') + 1);
        const mime = ASSET_MIME[ext];
        if (!mime) {
          json(res, 404, { ok: false, error: 'asset not found' });
          return;
        }
        const file = join(assetsDir, recipe.asset);
        let size;
        try {
          const stat = statSync(file);
          if (!stat.isFile()) throw new Error('not a file');
          size = stat.size;
        } catch {
          json(res, 404, { ok: false, error: 'asset not found' });
          return;
        }
        res.writeHead(200, {
          'content-type': mime,
          'content-length': size,
          'cache-control': 'public, max-age=31536000, immutable',
          'accept-ranges': 'none',
        });
        createReadStream(file).pipe(res);
      },
    },

    // 界面要据此决定文案：没有 ffmpeg 就不能承诺自动压缩和取色
    get(`${API_PREFIX}/limits`, () => ({
      ok: true,
      types: WALLPAPER_TYPES,
      maxBytes: MAX_WALLPAPER_BYTES,
      ffmpeg: hasFfmpeg(),
    })),
  ];
}

/** cordis 插件入口。 */
export function apply(ctx) {
  try {
    const routes = makeRoutes();
    ctx.inject(['webServer'], (wctx) => {
      const disposers = [];
      wctx.effect(() => {
        for (const route of routes) {
          try {
            disposers.push(wctx.webServer.register(route));
          } catch (error) {
            console.warn(`[dsh-skin-kit] 路由 ${route.path} 注册失败：${error && error.message}`);
          }
        }
        return () => {
          for (const dispose of disposers.splice(0)) {
            try {
              dispose();
            } catch {
              /* 卸载失败不阻断 */
            }
          }
        };
      }, 'dsh-skin-kit: api routes');
    });
  } catch (error) {
    console.error('[dsh-skin-kit] host 半启动失败（皮肤不可用，但 DSH 继续运行）:', error);
  }
}

export { getSkin };
