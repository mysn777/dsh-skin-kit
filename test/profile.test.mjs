import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  PLUGIN_NAME,
  defaultProfile,
  doctorProfile,
  fixProfile,
  installPlugin,
  listProfiles,
  resolvable,
  uninstallPlugin,
} from '../src/profile.mjs';

/** 造一个只有 profile 骨架的假 DSH home。 */
function makeHome(profiles = { desktop: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] }) {
  const home = mkdtempSync(join(tmpdir(), 'dsh-skin-kit-test-'));
  for (const [name, bundles] of Object.entries(profiles)) {
    const dir = join(home, 'profiles', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: `dsh-profile-${name}`, private: true, dsh: { profile: { bundles } } }, null, 2),
    );
  }
  return home;
}

const manifestOf = (home, profile) => JSON.parse(readFileSync(join(home, 'profiles', profile, 'package.json'), 'utf8'));

test('install 把依赖和 bundle 都写进去，并让包可以从 profile 解析到', (t) => {
  const home = makeHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));

  const result = installPlugin(home, 'desktop');
  const manifest = manifestOf(home, 'desktop');

  assert.ok(manifest.dependencies[PLUGIN_NAME].startsWith('link:'));
  assert.ok(manifest.dsh.profile.bundles.includes(PLUGIN_NAME));
  // DSH 就是这样解析 bundle 的：从 profile 目录走 node_modules
  assert.ok(resolvable(home, 'desktop', PLUGIN_NAME));
  assert.ok(existsSync(join(result.dir, 'lib', 'client.js')), '插件副本里必须有构建好的 client.js');
  assert.ok(existsSync(join(result.dir, 'skins', 'fuji-night.json')));
  assert.ok(existsSync(join(result.dir, 'skins', 'assets', 'README.md')), 'install 必须把随包壁纸目录一起复制');
  assert.ok(existsSync(join(result.dir, 'skins', 'assets', 'fuji-night.webp')), 'install 不能只复制配方而漏掉图片');
  assert.equal(result.alreadyInstalled, false);
});

test('重复 install 不会写重复条目', (t) => {
  const home = makeHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  installPlugin(home, 'desktop');
  const second = installPlugin(home, 'desktop');
  const bundles = manifestOf(home, 'desktop').dsh.profile.bundles;
  assert.equal(bundles.filter((n) => n === PLUGIN_NAME).length, 1);
  assert.equal(second.alreadyInstalled, true);
});

test('install 会先备份 profile 清单', (t) => {
  const home = makeHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  installPlugin(home, 'desktop');
  const dir = join(home, 'profiles', 'desktop');
  const backups = readdirSync(dir).filter((f) => f.includes('skin-kit-') && f.endsWith('.bak'));
  assert.ok(backups.length >= 1, '没有生成备份');
  const restored = JSON.parse(readFileSync(join(dir, backups[0]), 'utf8'));
  assert.ok(!restored.dsh.profile.bundles.includes(PLUGIN_NAME), '备份应当是写入前的版本');
});

test('uninstall 之后清单回到原样', (t) => {
  const home = makeHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const before = manifestOf(home, 'desktop');
  installPlugin(home, 'desktop');
  uninstallPlugin(home, 'desktop');
  const after = manifestOf(home, 'desktop');
  assert.deepEqual(after.dsh.profile.bundles, before.dsh.profile.bundles);
  assert.equal(after.dependencies?.[PLUGIN_NAME], undefined);
  assert.ok(!resolvable(home, 'desktop', PLUGIN_NAME));
});

test('doctor 认得出会让 DSH 起不来的悬空 bundle（A10 那次的故障形态）', (t) => {
  const home = makeHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));

  // 复刻真实事故：profile 里列着一个 link: 到已经不存在的目录的皮肤包
  const dir = join(home, 'profiles', 'desktop');
  const manifest = manifestOf(home, 'desktop');
  manifest.dependencies = { 'dsh-skin-ghost': 'link:D:/已经被删掉的目录/ghost-skin' };
  manifest.dsh.profile.bundles.push('dsh-skin-ghost');
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest, null, 2));

  const report = doctorProfile(home, 'desktop');
  const fatal = report.issues.filter((issue) => issue.fatal);
  assert.ok(fatal.length >= 1, '应当报出致命问题');
  assert.ok(fatal.some((issue) => issue.name === 'dsh-skin-ghost'));

  const fixed = fixProfile(home, 'desktop', report);
  assert.ok(fixed.removed.includes('dsh-skin-ghost'));
  const after = doctorProfile(home, 'desktop');
  assert.equal(after.issues.length, 0);
});

test('doctor 不把 DSH 自带的 @deepseek-ai/* 误判成坏条目', (t) => {
  const home = makeHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const report = doctorProfile(home, 'desktop');
  assert.equal(report.issues.length, 0);
});

test('doctor 认得出断掉的软链', (t) => {
  const home = makeHome();
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, 'profiles', 'desktop');
  const nm = join(dir, 'node_modules');
  mkdirSync(nm, { recursive: true });
  const manifest = manifestOf(home, 'desktop');
  manifest.dependencies = { 'dsh-skin-broken-link': 'link:' + join(home, 'gone') };
  manifest.dsh.profile.bundles.push('dsh-skin-broken-link');
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest, null, 2));
  try {
    symlinkSync(join(home, 'gone'), join(nm, 'dsh-skin-broken-link'), process.platform === 'win32' ? 'junction' : 'dir');
  } catch {
    return; // 环境不允许建软链就跳过，不影响其他断言
  }
  const report = doctorProfile(home, 'desktop');
  assert.ok(report.issues.some((issue) => issue.name === 'dsh-skin-broken-link'));
});

test('默认 profile 优先桌面端', (t) => {
  const home = makeHome({ web: [], desktop: [], headless: [] });
  t.after(() => rmSync(home, { recursive: true, force: true }));
  assert.equal(defaultProfile(home), 'desktop');
  assert.deepEqual(listProfiles(home).sort(), ['desktop', 'headless', 'web']);
});
