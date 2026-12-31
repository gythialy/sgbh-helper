#!/usr/bin/env node
// sgbh-helper 源码拼装脚本。
//
// 源码按职责切成 userscript/src/ 下的纯 JS 片段（单文件 IIFE 的文本切片，
// 不使用模块打包器，片段之间共享同一个闭包）。本脚本按文件名顺序拼回单文件
// userscript/sgbh-helper.src.user.js，测试环境加载的就是它。
//
// 用法：
//   node userscript/build.mjs            拼装并写出，然后跑 node --check 语法校验
//   node userscript/build.mjs --check    只校验「磁盘产物 == 片段拼接结果」+ 语法 + 分发件一致 + gzip 体积上限
//                                        + oxlint + 热路径禁用 API 扫描 + 空 catch 门禁，一致退出 0，否则非 0
//   node userscript/build.mjs --dist     拼装后用 oxc-minify 压缩 body，写出分发件 userscript/sgbh-helper.user.js
//
// --check 同时校验分发件：只比 .src.user.js 的话，「门禁全绿但 sgbh-helper.user.js 是旧的」这种
// 状态会一直溜过去（用户实际安装的就是分发件）。分发件用同一套 oxc-minify 参数在内存里重算再逐字节比对。
//
// 注意：不要直接手改 userscript/sgbh-helper.src.user.js，改 userscript/src/ 下对应片段后重新拼装。

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(HERE, 'src');
const OUT_FILE = path.join(HERE, 'sgbh-helper.src.user.js');
const DIST_FILE = path.join(HERE, 'sgbh-helper.user.js');
const META_END = '// ==/UserScript==';

// 分发件 gzip 体积上限：用户脚本每次页面加载都要下载；功能扩展后 284.9 KiB 时定 300 KiB（约 5% 余量）。
// 顶到上限时先合并/删代码；确实必须放大再改这个常量，改的时候同步这里写的新基线。
const DIST_GZIP_MAX_BYTES = 300 * 1024;

function readFragments() {
  const names = fs
    .readdirSync(SRC_DIR)
    .filter((f) => f.endsWith('.js'))
    .sort();
  if (names.length === 0) throw new Error('no fragments in ' + SRC_DIR);
  return names.map((name) => ({ name, text: fs.readFileSync(path.join(SRC_DIR, name), 'utf8') }));
}

function assemble() {
  const fragments = readFragments();
  const parts = [];
  for (const f of fragments) {
    let text = f.text.replace(/\r\n/g, '\n');
    if (!text.endsWith('\n')) text += '\n';
    parts.push(text);
  }
  // 片段各自以 LF 结尾，直接顺序拼接即「片段间以换行分隔」，不会产生语法差异。
  return { names: fragments.map((f) => f.name), output: parts.join('') };
}

function assertMetaHead(names, output) {
  if (names[0] !== '00-meta-head.js') throw new Error('first fragment must be 00-meta-head.js');
  if (!output.startsWith('// ==UserScript==')) throw new Error('output must start with the UserScript meta header');
  const idx = output.indexOf('// ==/UserScript==');
  if (idx < 0) throw new Error('UserScript meta header is not terminated');
}

function syntaxCheck(file = OUT_FILE) {
  execFileSync(process.execPath, ['--check', file], { stdio: ['ignore', 'pipe', 'pipe'] });
}

// 静态校验：oxlint 校验合并源码 + 热路径片段的禁用 API 扫描。
// 用 node_modules/.bin 下的 oxlint 原生二进制：不依赖 npx / 全局安装，也不走 shell。
// 配置是仓库根的 .oxlintrc.json（自动向上查找）。
const OXLINT_BIN = path.join(HERE, '..', 'node_modules', '.bin', 'oxlint');
const HOTPATH_TOOL = path.join(HERE, '..', 'tools', 'lint-hotpath.mjs');
const SILENT_CATCH_TOOL = path.join(HERE, '..', 'tools', 'lint-silent-catch.mjs');

function runStrict(bin, args, failTitle) {
  try {
    return execFileSync(bin, args, {
      cwd: path.join(HERE, '..'),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    const detail = [err.stdout, err.stderr].filter(Boolean).join('\n').trim();
    console.error('[build --check] FAIL: ' + failTitle);
    if (detail) console.error(detail);
    process.exit(1);
  }
}

function lintCheck() {
  if (!fs.existsSync(OXLINT_BIN)) {
    console.error(
      '[build --check] FAIL: 找不到 oxlint（' + path.relative(process.cwd(), OXLINT_BIN) + '）。请运行 npm install 安装 devDependencies。'
    );
    process.exit(1);
  }
  runStrict(OXLINT_BIN, [OUT_FILE], 'oxlint 校验失败（userscript/sgbh-helper.src.user.js）');
  runStrict(process.execPath, [HOTPATH_TOOL], '热路径片段出现禁用 API（tools/lint-hotpath.mjs）');
  runStrict(process.execPath, [SILENT_CATCH_TOOL], '新增 try 体 > 3 行的空 catch（tools/lint-silent-catch.mjs）');
}

function distGzipBytes(text) {
  return zlib.gzipSync(Buffer.from(text, 'utf8')).length;
}

function assertDistGzipSize(gzipBytes) {
  if (gzipBytes > DIST_GZIP_MAX_BYTES) {
    console.error(
      '[build] FAIL: 分发件 gzip 体积 ' + gzipBytes + ' B 超过上限 ' + DIST_GZIP_MAX_BYTES + ' B（超 ' +
        (gzipBytes - DIST_GZIP_MAX_BYTES) + ' B）。'
    );
    process.exit(1);
  }
}

function splitMeta(output) {
  const idx = output.indexOf(META_END);
  const end = idx + META_END.length;
  return { meta: output.slice(0, end), body: output.slice(end) };
}

function minify(meta, body) {
  const require = createRequire(import.meta.url);
  const { minifySync } = require('oxc-minify');
  const result = minifySync('sgbh-helper.body.js', body, { compress: true, mangle: true });
  if (!result.code) throw new Error('oxc-minify produced no output');
  // 压缩产物会触发 ESLint 的 no-return-assign/no-sequences/no-loop-func 等规则；
  // 仅对分发件关闭编辑器 ESLint（源码仍由 oxlint 门禁检查）。
  return meta + '\n/* eslint-disable */\n' + result.code + '\n';
}

function writeDist(output) {
  const { meta, body } = splitMeta(output);
  const dist = minify(meta, body);
  if (!dist.startsWith('// ==UserScript==')) throw new Error('dist must keep the UserScript meta header');
  fs.writeFileSync(DIST_FILE, dist);
  syntaxCheck(DIST_FILE);
  const srcBytes = Buffer.byteLength(output);
  const distBytes = Buffer.byteLength(dist);
  const gzipBytes = distGzipBytes(dist);
  assertDistGzipSize(gzipBytes);
  const ratio = ((1 - distBytes / srcBytes) * 100).toFixed(1);
  console.log(
    '[build --dist] OK: ' + path.basename(DIST_FILE) + '（' + distBytes + ' B，gzip ' + gzipBytes + ' B / 上限 ' +
      DIST_GZIP_MAX_BYTES + ' B，相对源 ' + srcBytes + ' B 压缩 ' + ratio + '%），语法校验通过'
  );
}

async function main() {
  const checkOnly = process.argv.includes('--check');
  const dist = process.argv.includes('--dist');
  const { names, output } = assemble();
  assertMetaHead(names, output);

  if (checkOnly) {
    const onDisk = fs.existsSync(OUT_FILE) ? fs.readFileSync(OUT_FILE, 'utf8') : null;
    if (onDisk !== output) {
      const want = output.split('\n').length;
      const got = onDisk === null ? 0 : onDisk.split('\n').length;
      console.error(
        '[build --check] FAIL: ' + path.basename(OUT_FILE) + ' 与 userscript/src/*.js 拼接结果不一致' +
        '（disk ' + got + ' 行 / 拼接 ' + want + ' 行）。请运行 node userscript/build.mjs 重新拼装。'
      );
      process.exit(1);
    }
    syntaxCheck();
    // 分发件也必须与当前源码一致：否则门禁全绿、用户装上的却是旧版本。
    const wantDist = minify(...Object.values(splitMeta(output)));
    const diskDist = fs.existsSync(DIST_FILE) ? fs.readFileSync(DIST_FILE, 'utf8') : null;
    if (diskDist !== wantDist) {
      const gotBytes = diskDist === null ? 0 : Buffer.byteLength(diskDist);
      const wantBytes = Buffer.byteLength(wantDist);
      console.error(
        '[build --check] FAIL: ' + path.basename(DIST_FILE) + ' 与当前源码不一致' +
        '（disk ' + gotBytes + ' B / 应生成 ' + wantBytes + ' B）。请运行 node userscript/build.mjs --dist 重新生成分发件。'
      );
      process.exit(1);
    }
    syntaxCheck(DIST_FILE);
    const gzipBytes = distGzipBytes(wantDist);
    assertDistGzipSize(gzipBytes);
    // 静态校验放最后：只有拼装/分发件都一致时才值得跑。
    lintCheck();
    console.log(
      '[build --check] OK: ' + names.length + ' 个片段拼接一致（' + output.split('\n').length + ' 行），分发件一致（' +
        Buffer.byteLength(wantDist) + ' B，gzip ' + gzipBytes + ' B / 上限 ' + DIST_GZIP_MAX_BYTES + ' B），语法校验通过，oxlint 0 error，热路径扫描通过，空 catch 门禁通过'
    );
    return;
  }

  fs.writeFileSync(OUT_FILE, output);
  syntaxCheck();
  console.log('[build] OK: ' + names.length + ' 个片段 -> ' + path.basename(OUT_FILE) + '（' + output.split('\n').length + ' 行），语法校验通过');

  if (dist) writeDist(output);
}

main();
