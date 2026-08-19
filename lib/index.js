/**
 * DSH host 半的入口。
 *
 * 真正的实现在 ../src/host/index.mjs；这里只做一层转发，是为了让包结构符合
 * DSH 插件惯例（lib/index.js + lib/client.js），同时让源码保持可直接阅读、
 * 不需要构建。
 */

export { API_PREFIX, apply, inject, makeRoutes, name } from '../src/host/index.mjs';
