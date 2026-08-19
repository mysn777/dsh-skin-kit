/*
 * dsh-skin-kit 客户端半。
 *
 * 这个文件不是 ESM，也不被 Node 直接执行：构建时它会和 color / tokens /
 * backdrops / skin 四个纯函数模块拼成 `lib/client.js`，由 DSH 前端的
 * `window.__ModuleLoader__` 加载。所以这里只能写浏览器跑得起来的语法。
 *
 * 两件事：
 *   1. applySkin  —— 把当前皮肤贴到界面上（样式表 + 背景层 + 媒体元素）
 *   2. 皮肤工坊    —— 在 DSH 设置里占一个分区，画廊 + 三个滑杆 + 壁纸 + 分享
 *
 * 关键设计：CSS 在浏览器里现算。皮肤编译器是纯函数，客户端自带一份，所以换皮肤
 * 和拖滑杆都不用等服务端往返，点下去就变。服务端只负责持久化。
 */

/* eslint-disable no-var */

var SKIN_KIT_API = '/api/skin-kit';

// ---------------------------------------------------------------------------
// 一、把皮肤贴到界面上
// ---------------------------------------------------------------------------

/** 当前挂载的皮肤，卸载时用。 */
var mounted = null;

function unmountSkin() {
  if (!mounted) return;
  try {
    mounted.dispose();
  } catch (error) {
    console.warn('[dsh-skin-kit] 卸载皮肤失败', error);
  }
  mounted = null;
}

/**
 * 贴皮肤。重复调用会先把上一套干净卸掉，所以换皮肤不会叠加。
 * @param {{id:string, css:string, media:object|null}|null} compiled
 */
function mountSkin(compiled) {
  unmountSkin();
  if (!compiled || typeof document === 'undefined' || !document.body) return;

  var doc = document;
  var body = doc.body;
  var html = doc.documentElement;
  var prevHtmlBg = html.style.getPropertyValue('background-color');
  var prevBodyBg = body.style.getPropertyValue('background-color');

  body.setAttribute('data-dsh-skin-kit', compiled.id);
  html.style.setProperty('background-color', 'transparent', 'important');
  body.style.setProperty('background-color', 'transparent', 'important');

  var style = doc.createElement('style');
  style.setAttribute('data-dsh-skin-kit', 'style');
  style.textContent = compiled.css;
  doc.head.appendChild(style);

  var backdrop = doc.createElement('div');
  backdrop.className = 'dsh-skin-kit-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');

  var scrim = doc.createElement('div');
  scrim.className = 'dsh-skin-kit-scrim';
  scrim.setAttribute('aria-hidden', 'true');

  var video = null;
  if (compiled.media && compiled.media.type === 'video') {
    video = doc.createElement('video');
    video.className = 'dsh-skin-kit-media';
    video.setAttribute('playsinline', '');
    video.setAttribute('aria-hidden', 'true');
    video.muted = true;
    video.loop = compiled.media.loop !== false;
    video.autoplay = true;
    video.preload = 'auto';
    video.src = compiled.media.src;
    backdrop.appendChild(video);
  } else if (compiled.media && compiled.media.type === 'image') {
    var img = doc.createElement('img');
    img.className = 'dsh-skin-kit-media';
    img.setAttribute('aria-hidden', 'true');
    img.decoding = 'async';
    img.src = compiled.media.src;
    backdrop.appendChild(img);
  }

  body.insertBefore(scrim, body.firstChild);
  body.insertBefore(backdrop, body.firstChild);

  var onVisibility = null;
  if (video) {
    var play = function () {
      var p = video.play();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    };
    video.addEventListener('canplay', play, { once: true });
    play();
    // 切到后台就暂停：动态壁纸最费电的就是没人看的时候还在解码
    onVisibility = function () {
      if (doc.hidden) video.pause();
      else play();
    };
    doc.addEventListener('visibilitychange', onVisibility);
  }

  // 别的皮肤插件铺的背景画层，藏掉，免得两张壁纸叠在一起
  var hidden = [];
  var hideForeignArt = function () {
    var layers = body.querySelectorAll('[data-skin-chrome="backdrop"]');
    for (var i = 0; i < layers.length; i += 1) {
      var layer = layers[i];
      if (layer.__dshSkinKitHidden) continue;
      layer.__dshSkinKitHidden = true;
      hidden.push({ node: layer, display: layer.style.display });
      layer.style.setProperty('display', 'none', 'important');
    }
  };
  hideForeignArt();
  var observer = new MutationObserver(hideForeignArt);
  observer.observe(body, { childList: true });

  mounted = {
    id: compiled.id,
    dispose: function () {
      observer.disconnect();
      for (var i = 0; i < hidden.length; i += 1) {
        hidden[i].node.__dshSkinKitHidden = false;
        hidden[i].node.style.display = hidden[i].display;
      }
      if (video && onVisibility) doc.removeEventListener('visibilitychange', onVisibility);
      if (video) {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
      backdrop.remove();
      scrim.remove();
      style.remove();
      body.removeAttribute('data-dsh-skin-kit');
      if (prevHtmlBg) html.style.setProperty('background-color', prevHtmlBg);
      else html.style.removeProperty('background-color');
      if (prevBodyBg) body.style.setProperty('background-color', prevBodyBg);
      else body.style.removeProperty('background-color');
    },
  };
}

/** 只改一个实时参数：不重算样式表，直接写 CSS 变量，浏览器自己重绘。 */
function pokeLiveVar(name, value) {
  if (typeof document === 'undefined' || !document.body) return;
  var map = { alpha: '--dsk-alpha', blur: '--dsk-blur', brightness: '--dsk-brightness' };
  if (!map[name]) return;
  document.body.style.setProperty(map[name], String(value));
}

/** 当前皮肤该用哪张壁纸：用户覆盖、配方壁纸、随包资产依次回落。 */
function wallpaperOf(state, recipe) {
  if (!recipe) return null;
  var ref = resolveWallpaper(recipe, state.config);
  if (!ref) return undefined;
  var src = ref.asset
    ? SKIN_KIT_API + '/asset/' + recipe.id
    : SKIN_KIT_API + '/wallpaper/' + ref.id;
  return { type: ref.type, src: src };
}

/** 壁纸区的人类可读名称；随包资产没有用户上传时才有的 name / id。 */
function wallpaperLabel(ref) {
  if (!ref) return '';
  return ref.name || ref.asset || ref.id || '壁纸';
}

function compileFromState(state) {
  if (!state || !state.config || !state.config.skin) return null;
  var recipe = null;
  for (var i = 0; i < state.skins.length; i += 1) {
    if (state.skins[i].id === state.config.skin) recipe = state.skins[i];
  }
  if (!recipe) return null;
  try {
    return compileSkin(recipe, state.config.params, { wallpaper: wallpaperOf(state, recipe) });
  } catch (error) {
    console.error('[dsh-skin-kit] 皮肤编译失败', error);
    return null;
  }
}

// ---------------------------------------------------------------------------
// 二、和 host 半通信
// ---------------------------------------------------------------------------

function apiGet(path) {
  return fetch(SKIN_KIT_API + path, { credentials: 'same-origin' }).then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  });
}

function apiPost(path, body) {
  return fetch(SKIN_KIT_API + path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  }).then(function (res) {
    return res.json().then(function (value) {
      if (!res.ok || value.ok === false) throw new Error(value.error || 'HTTP ' + res.status);
      return value;
    });
  });
}

function apiUpload(bytes, ext, label, recolor) {
  var query =
    '?ext=' + encodeURIComponent(ext) +
    '&name=' + encodeURIComponent(label || '') +
    (recolor ? '&recolor=1' : '');
  return fetch(SKIN_KIT_API + '/wallpaper' + query, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/octet-stream' },
    body: bytes,
  }).then(function (res) {
    return res.json().then(function (value) {
      if (!res.ok || value.ok === false) throw new Error(value.error || 'HTTP ' + res.status);
      return value;
    });
  });
}

// ---------------------------------------------------------------------------
// 三、状态仓库（给 React 面板订阅）
// ---------------------------------------------------------------------------

/** 字节数 → 人看得懂的 MB。 */
function mb(n) {
  return (n / 1024 / 1024).toFixed(2) + 'MB';
}

function createSkinStore() {
  var state = { status: 'loading', version: null, config: null, skins: [], problems: [], error: null, busy: false, notice: null };
  var listeners = [];
  var paramTimer = null;

  function emit() {
    for (var i = 0; i < listeners.length; i += 1) listeners[i]();
  }

  function set(patch) {
    state = Object.assign({}, state, patch);
    emit();
  }

  function signatureOf(s) {
    if (!s || !s.config) return '';
    var recipe = null;
    for (var i = 0; i < s.skins.length; i += 1) {
      if (s.skins[i].id === s.config.skin) recipe = s.skins[i];
    }
    var ref = recipe ? resolveWallpaper(recipe, s.config) : null;
    var p = s.config.params;
    return [s.config.skin, ref ? ref.id || ref.asset : '-', p.alpha, p.blur, p.brightness, s.skins.length].join('|');
  }

  function adopt(next, remount) {
    var changed = signatureOf(next) !== signatureOf(state);
    set({
      status: 'ready',
      version: next.version || null,
      config: next.config,
      skins: next.skins,
      problems: next.problems || [],
      error: null,
    });
    if (remount || changed) mountSkin(compileFromState(next));
  }

  function refresh(remount) {
    return apiGet('/state').then(
      function (next) {
        adopt(next, remount === true);
        return next;
      },
      function (error) {
        // host 半没起来（老版本 DSH、或路由被占）时不该白屏，保留上一次状态
        set({ status: state.config ? 'ready' : 'error', error: String(error.message || error) });
      },
    );
  }

  return {
    getState: function () {
      return state;
    },
    subscribe: function (listener) {
      listeners.push(listener);
      return function () {
        listeners = listeners.filter(function (item) {
          return item !== listener;
        });
      };
    },
    refresh: refresh,

    /** 拖滑杆：先本地即时生效，再防抖落盘。 */
    setParam: function (name, value) {
      if (!state.config) return;
      var params = Object.assign({}, state.config.params);
      params[name] = value;
      set({ config: Object.assign({}, state.config, { params: params }) });
      pokeLiveVar(name, value);
      if (paramTimer) clearTimeout(paramTimer);
      paramTimer = setTimeout(function () {
        paramTimer = null;
        apiPost('/config', { params: params }).then(
          function (next) {
            adopt(next, false);
          },
          function (error) {
            set({ error: String(error.message || error) });
          },
        );
      }, 260);
    },

    useSkin: function (id) {
      set({ busy: true });
      return apiPost('/config', { skin: id }).then(
        function (next) {
          set({ busy: false });
          adopt(next, true);
        },
        function (error) {
          set({ busy: false, error: String(error.message || error) });
        },
      );
    },

    resetParams: function () {
      if (!state.config) return Promise.resolve();
      var recipe = null;
      for (var i = 0; i < state.skins.length; i += 1) {
        if (state.skins[i].id === state.config.skin) recipe = state.skins[i];
      }
      var defaults = recipe ? recipe.defaults : { alpha: 0.72, blur: 0, brightness: 1 };
      return apiPost('/config', { params: defaults }).then(function (next) {
        adopt(next, true);
      });
    },

    /**
     * 选一个本地文件当壁纸。recolor=true 时顺便按画面重新配一套颜色，
     * 生成一套新皮肤——这是命令行 `diy` 在界面里的等价物。
     * 压缩和采样都在 host 那边跑（浏览器里没有 ffmpeg）。
     */
    setWallpaperFile: function (file, recolor) {
      var ext = String(file.name || '').split('.').pop().toLowerCase();
      set({ busy: true, error: null, notice: (recolor ? '正在生成皮肤' : '正在处理壁纸') + '：压缩和取色可能要几十秒…' });
      return file
        .arrayBuffer()
        .then(function (buffer) {
          return apiUpload(buffer, ext, file.name, recolor);
        })
        .then(
          function (result) {
            var report = result.report || {};
            var notice = null;
            if (report.optimized && report.originalBytes) {
              notice = '已压缩：' + mb(report.originalBytes) + ' → ' + mb(report.optimizedBytes);
            } else if (report.ffmpeg === false) {
              notice = '没装 ffmpeg，用了原文件（大文件可能会卡）。装上 ffmpeg 可自动压缩和取色。';
            }
            set({ busy: false, notice: notice });
            adopt(result.state, true);
          },
          function (error) {
            set({ busy: false, notice: null, error: String(error.message || error) });
          },
        );
    },

    clearWallpaper: function () {
      set({ busy: true });
      return apiPost('/config', { wallpaper: null }).then(
        function (next) {
          set({ busy: false });
          adopt(next, true);
        },
        function (error) {
          set({ busy: false, error: String(error.message || error) });
        },
      );
    },

    exportCurrent: function () {
      if (!state.config || !state.config.skin) return Promise.resolve();
      return apiPost('/export', { id: state.config.skin }).then(function (value) {
        var blob = new Blob([JSON.stringify(value.pack, null, 2)], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = state.config.skin + '.dshskin';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 2000);
      });
    },

    importPack: function (file) {
      set({ busy: true, error: null });
      return file
        .text()
        .then(function (text) {
          return apiPost('/import', { pack: JSON.parse(text) });
        })
        .then(
          function (value) {
            set({ busy: false });
            adopt(value.state, true);
          },
          function (error) {
            set({ busy: false, error: String(error.message || error) });
          },
        );
    },

    deleteSkin: function (id) {
      set({ busy: true });
      return apiPost('/skins/delete', { id: id }).then(
        function (value) {
          set({ busy: false });
          adopt(value.state, true);
        },
        function (error) {
          set({ busy: false, error: String(error.message || error) });
        },
      );
    },
  };
}

// ---------------------------------------------------------------------------
// 四、皮肤工坊面板
// ---------------------------------------------------------------------------

var PANEL_CSS = [
  '.dsh-skin-kit-settings-shell{--dsk-alpha:.7;background:var(--dsk-settings-bg,var(--dsw-alias-bg-base))!important}',
  '.dsk-panel{display:flex;flex-direction:column;gap:20px;padding:16px 16px 40px;max-width:760px}',
  '.dsk-h{display:flex;flex-direction:column;gap:4px}',
  '.dsk-h h2{margin:0;font-size:18px;font-weight:600;color:var(--dsw-alias-label-primary)}',
  '.dsk-h p{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-caption)}',
  '.dsk-sec{display:flex;flex-direction:column;gap:10px}',
  '.dsk-sec>h3{margin:0;font-size:13px;font-weight:600;color:var(--dsw-alias-label-secondary)}',
  '.dsk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:10px}',
  '.dsk-card{position:relative;display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:10px;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);transition:border-color .12s,transform .12s}',
  '.dsk-card:hover{border-color:var(--dsw-alias-border-l4);transform:translateY(-1px)}',
  '.dsk-card[data-active=true]{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 1px var(--dsw-alias-brand-primary) inset}',
  '.dsk-swatch{display:flex;height:38px;border-radius:6px;overflow:hidden}',
  '.dsk-swatch i{flex:1}',
  '.dsk-name{font-size:13px;font-weight:500;color:var(--dsw-alias-label-primary);display:flex;align-items:center;gap:6px}',
  '.dsk-tag{font-size:10px;padding:1px 5px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-caption);font-weight:400}',
  '.dsk-tagline{font-size:11px;line-height:16px;color:var(--dsw-alias-label-caption)}',
  '.dsk-row{display:flex;align-items:center;gap:12px}',
  '.dsk-row label{flex:0 0 96px;font-size:12px;color:var(--dsw-alias-label-secondary)}',
  '.dsk-row input[type=range]{flex:1;accent-color:var(--dsw-alias-brand-primary);height:20px}',
  '.dsk-val{flex:0 0 52px;text-align:right;font-size:12px;color:var(--dsw-alias-label-caption);font-variant-numeric:tabular-nums}',
  '.dsk-hint{font-size:11px;color:var(--dsw-alias-label-dimmed);margin:-4px 0 0 108px}',
  '.dsk-btns{display:flex;flex-wrap:wrap;gap:8px}',
  '.dsk-btn{font-size:12px;padding:6px 12px;border-radius:6px;cursor:pointer;border:1px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-button-floating-fill);color:var(--dsw-alias-label-primary)}',
  '.dsk-btn:hover{background:var(--dsw-alias-button-floating-hover)}',
  '.dsk-btn[data-primary=true]{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);border-color:transparent}',
  '.dsk-btn:disabled{opacity:.5;cursor:default}',
  '.dsk-note{font-size:11px;line-height:17px;color:var(--dsw-alias-label-dimmed)}',
  '.dsk-err{font-size:12px;padding:8px 10px;border-radius:6px;background:var(--dsw-alias-state-error-secondary);color:#fff}',
  '.dsk-notice{font-size:12px;padding:8px 10px;border-radius:6px;background:var(--dsw-alias-interactive-bg-hover-accent);color:var(--dsw-alias-label-primary)}',
  '.dsk-file{display:none}',
].join('');

function ensurePanelCss(doc) {
  if (!doc || doc.querySelector('style[data-dsh-skin-kit="panel"]')) return;
  var tag = doc.createElement('style');
  tag.setAttribute('data-dsh-skin-kit', 'panel');
  tag.textContent = PANEL_CSS;
  doc.head.appendChild(tag);
}

/**
 * 只标记包含皮肤工坊的设置对话框根节点。把固定透明度放在这里，左侧导航、
 * 顶部和右侧内容会一起固定为 70%，设置之外的主界面仍继承用户滑杆值。
 */
function bindSettingsShell(panel) {
  var dialog = panel && typeof panel.closest === 'function' ? panel.closest('[role="dialog"]') : null;
  if (!dialog || !dialog.classList) return function () {};
  dialog.classList.add('dsh-skin-kit-settings-shell');
  return function () {
    dialog.classList.remove('dsh-skin-kit-settings-shell');
  };
}

function buildPanel(react, jsx, jsxs) {
  var h = jsx;
  var hs = jsxs;

  function Slider(props) {
    var spec = PARAM_SPEC[props.name];
    return hs('div', {
      children: [
        hs('div', {
          className: 'dsk-row',
          children: [
            h('label', { htmlFor: 'dsk-' + props.name, children: spec.label }),
            h('input', {
              id: 'dsk-' + props.name,
              type: 'range',
              min: spec.min,
              max: spec.max,
              step: spec.step,
              value: props.value,
              onChange: function (event) {
                props.onChange(props.name, Number(event.target.value));
              },
            }),
            h('span', { className: 'dsk-val', children: props.format(props.value) }),
          ],
        }),
        h('div', { className: 'dsk-hint', children: spec.hint }),
      ],
    });
  }

  function SkinCard(props) {
    var skin = props.skin;
    return hs('div', {
      className: 'dsk-card',
      'data-active': props.active,
      role: 'button',
      tabIndex: 0,
      title: skin.description || skin.tagline,
      onClick: function () {
        props.onPick(skin.id);
      },
      onKeyDown: function (event) {
        if (event.key === 'Enter' || event.key === ' ') props.onPick(skin.id);
      },
      children: [
        h('div', {
          className: 'dsk-swatch',
          children: skin.swatch.map(function (color, index) {
            return h('i', { style: { background: color } }, 'sw' + index);
          }),
        }),
        hs('div', {
          className: 'dsk-name',
          children: [
            skin.name,
            skin.builtin ? null : h('span', { className: 'dsk-tag', children: '自建' }),
            props.active ? h('span', { className: 'dsk-tag', children: '使用中' }) : null,
          ],
        }),
        h('div', { className: 'dsk-tagline', children: skin.tagline }),
      ],
    });
  }

  return function SkinKitPanel(props) {
    var store = props.store;
    var state = react.useSyncExternalStore(store.subscribe, store.getState);
    var wallpaperInput = react.useRef(null);
    var packInput = react.useRef(null);
    var panelRef = react.useRef(null);
    // 两个按钮共用一个 file input，用它记住点的是哪个
    var recolorRef = react.useRef(true);

    react.useEffect(function () {
      ensurePanelCss(document);
      var releaseSettingsShell = bindSettingsShell(panelRef.current);
      store.refresh(false);
      // 面板开着时轮询，让命令行改的配置也能在界面上反映出来
      var timer = setInterval(function () {
        if (!document.hidden) store.refresh(false);
      }, 6000);
      return function () {
        clearInterval(timer);
        releaseSettingsShell();
      };
    }, []);

    if (state.status === 'loading') {
      return h('div', {
        ref: panelRef,
        className: 'dsk-panel',
        children: h('div', { className: 'dsk-note', children: '正在读取皮肤配置…' }),
      });
    }

    var config = state.config || { skin: null, params: { alpha: 0.72, blur: 0, brightness: 1 }, wallpaper: null };
    var activeId = config.skin;
    var activeSkin = null;
    for (var i = 0; i < state.skins.length; i += 1) {
      if (state.skins[i].id === activeId) activeSkin = state.skins[i];
    }

    var activeWallpaper = activeSkin ? resolveWallpaper(activeSkin, config) : null;

    var onParam = function (name, value) {
      store.setParam(name, value);
    };

    var children = [
      hs('div', {
        className: 'dsk-h',
        children: [
          h('h2', { children: '皮肤工坊' }),
          h('p', {
            children:
              '点一下换皮肤，拖滑杆调参数，全部即时生效，不用重启 DSH。也可以把自己的图片或视频设成壁纸。',
          }),
        ],
      }),
    ];

    if (state.error) {
      children.push(h('div', { className: 'dsk-err', children: '出错了：' + state.error }));
    }
    if (state.notice) {
      children.push(h('div', { className: 'dsk-notice', children: state.notice }));
    }

    children.push(
      hs('div', {
        className: 'dsk-sec',
        children: [
          h('h3', { children: '皮肤（' + state.skins.length + '）' }),
          h('div', {
            className: 'dsk-grid',
            children: state.skins.map(function (skin) {
              return h(
                SkinCard,
                {
                  skin: skin,
                  active: skin.id === activeId,
                  onPick: function (id) {
                    store.useSkin(id === activeId ? null : id);
                  },
                },
                skin.id,
              );
            }),
          }),
          h('div', {
            className: 'dsk-note',
            children: activeId ? '再点一次使用中的皮肤可以关掉皮肤，恢复 DSH 原样。' : '当前没有启用皮肤，界面是 DSH 原样。',
          }),
        ],
      }),
    );

    children.push(
      hs('div', {
        className: 'dsk-sec',
        children: [
          h('h3', { children: '实时参数' }),
          h(Slider, {
            name: 'alpha',
            value: config.params.alpha,
            onChange: onParam,
            format: function (v) {
              return Math.round(v * 100) + '%';
            },
          }),
          h(Slider, {
            name: 'blur',
            value: config.params.blur,
            onChange: onParam,
            format: function (v) {
              return Math.round(v) + 'px';
            },
          }),
          h(Slider, {
            name: 'brightness',
            value: config.params.brightness,
            onChange: onParam,
            format: function (v) {
              return Math.round(v * 100) + '%';
            },
          }),
          h('div', {
            className: 'dsk-btns',
            children: h('button', {
              className: 'dsk-btn',
              type: 'button',
              disabled: !activeId,
              onClick: function () {
                store.resetParams();
              },
              children: '恢复这套皮肤的默认参数',
            }),
          }),
        ],
      }),
    );

    children.push(
      hs('div', {
        className: 'dsk-sec',
        children: [
          h('h3', { children: '壁纸' }),
          h('div', {
            className: 'dsk-note',
            children: activeWallpaper
              ? '这套皮肤的壁纸：' + wallpaperLabel(activeWallpaper) + '（' + activeWallpaper.type + '）'
              : '这套皮肤没有壁纸，用的是它自带的程序化背景。',
          }),
          hs('div', {
            className: 'dsk-btns',
            children: [
              h('button', {
                className: 'dsk-btn',
                type: 'button',
                'data-primary': true,
                disabled: state.busy,
                onClick: function () {
                  recolorRef.current = true;
                  if (wallpaperInput.current) wallpaperInput.current.click();
                },
                children: '选图片/视频，生成整套皮肤',
              }),
              h('button', {
                className: 'dsk-btn',
                type: 'button',
                disabled: state.busy,
                onClick: function () {
                  recolorRef.current = false;
                  if (wallpaperInput.current) wallpaperInput.current.click();
                },
                children: '只换壁纸，保留现在的配色',
              }),
              activeWallpaper
                ? h('button', {
                    className: 'dsk-btn',
                    type: 'button',
                    disabled: state.busy,
                    onClick: function () {
                      store.clearWallpaper();
                    },
                    children: '清除壁纸',
                  })
                : null,
              h('input', {
                ref: wallpaperInput,
                className: 'dsk-file',
                type: 'file',
                accept: 'image/*,video/mp4,video/webm',
                onChange: function (event) {
                  var file = event.target.files && event.target.files[0];
                  event.target.value = '';
                  if (file) store.setWallpaperFile(file, recolorRef.current);
                },
              }),
            ],
          }),
          h('div', {
            className: 'dsk-note',
            children:
              '「生成整套皮肤」会从画面里采样主色，连按钮、气泡、侧栏一起换掉；大图和 4K 视频会自动压到合适体积（需要 ffmpeg）。' +
              '壁纸原文件存在本机 ~/.dsh/skin-kit/wallpapers，不会打进插件代码。',
          }),
        ],
      }),
    );

    children.push(
      hs('div', {
        className: 'dsk-sec',
        children: [
          h('h3', { children: '分享' }),
          hs('div', {
            className: 'dsk-btns',
            children: [
              h('button', {
                className: 'dsk-btn',
                type: 'button',
                disabled: !activeId || state.busy,
                onClick: function () {
                  store.exportCurrent();
                },
                children: '导出当前皮肤 .dshskin',
              }),
              h('button', {
                className: 'dsk-btn',
                type: 'button',
                disabled: state.busy,
                onClick: function () {
                  if (packInput.current) packInput.current.click();
                },
                children: '导入 .dshskin',
              }),
              activeSkin && !activeSkin.builtin
                ? h('button', {
                    className: 'dsk-btn',
                    type: 'button',
                    disabled: state.busy,
                    onClick: function () {
                      store.deleteSkin(activeSkin.id);
                    },
                    children: '删除这套自建皮肤',
                  })
                : null,
              h('input', {
                ref: packInput,
                className: 'dsk-file',
                type: 'file',
                accept: '.dshskin,application/json',
                onChange: function (event) {
                  var file = event.target.files && event.target.files[0];
                  event.target.value = '';
                  if (file) store.importPack(file);
                },
              }),
            ],
          }),
          h('div', {
            className: 'dsk-note',
            children: '导出的 .dshskin 是单个文件，配色、参数和壁纸都在里面，别人导入就能得到一模一样的效果。',
          }),
        ],
      }),
    );

    if (state.problems && state.problems.length > 0) {
      children.push(
        hs('div', {
          className: 'dsk-sec',
          children: [
            h('h3', { children: '有问题的皮肤文件' }),
            h('div', {
              className: 'dsk-note',
              children: state.problems
                .map(function (p) {
                  return p.file + '：' + p.error;
                })
                .join('；'),
            }),
          ],
        }),
      );
    }

    children.push(
      h('div', {
        className: 'dsk-note',
        children:
          'dsh-skin-kit ' + (state.version ? 'v' + state.version : '版本未知') +
          '　·　界面和皮肤都变了却看不到更新，多半是插件副本没换：重跑一次 install 再完全退出 DSH 重开。',
      }),
    );

    return h('div', { ref: panelRef, className: 'dsk-panel', children: children });
  };
}

// ---------------------------------------------------------------------------
// 五、插件入口
// ---------------------------------------------------------------------------

function apply(ctx) {
  var store = createSkinStore();

  // 先把皮肤贴上：这一步和面板无关，用户没打开设置也要生效
  store.refresh(true);

  var react;
  var jsxRuntime;
  try {
    react = require('react');
    jsxRuntime = require('react/jsx-runtime');
  } catch (error) {
    console.warn('[dsh-skin-kit] 拿不到 react，皮肤仍生效但设置面板不可用', error);
    return;
  }

  var Panel = buildPanel(react, jsxRuntime.jsx, jsxRuntime.jsxs);

  ctx.slots.inject(
    'settings.section',
    function () {
      return ctx.slots.register(
        {
          name: 'settings.section',
          id: 'dsh-skin-kit',
          order: 55,
          label: function () {
            return '皮肤工坊';
          },
          inject: function () {
            return { store: store };
          },
        },
        Panel,
      );
    },
    'dsh-skin-kit: settings section',
  );

  ctx.effect(function () {
    return function () {
      unmountSkin();
    };
  }, 'dsh-skin-kit: skin teardown');
}
