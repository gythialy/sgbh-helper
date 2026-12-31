// 免责声明：接受状态读写（真实临时目录文件） + main.cjs 启动门禁静态断言（同意前不 loadURL 游戏地址）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { CONSENT_VERSION, hasAccepted, recordAccept, resetAccept, disclaimerHtml } = require('../desktop/electron/disclaimer.cjs');

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sgbh-disclaimer-'));
try {
  console.log('=== D-LIC1: 未同意时不放行 ===');
  eq(hasAccepted(tmp), false, 'DL1 首次启动（无文件）未同意');

  console.log('=== D-LIC2: 同意后记住，跨实例可读 ===');
  recordAccept(tmp);
  eq(hasAccepted(tmp), true, 'DL2 同意后 hasAccepted=true');
  ok(fs.existsSync(path.join(tmp, 'disclaimer-accepted.json')), 'DL2b 写入 userData 下持久化文件');
  const saved = JSON.parse(fs.readFileSync(path.join(tmp, 'disclaimer-accepted.json'), 'utf8'));
  ok(saved && saved.version === CONSENT_VERSION && typeof saved.acceptedAt === 'string', 'DL3 记录含同意版本与时间');

  console.log('=== D-LIC3: 版本升级后需重新同意 ===');
  eq(hasAccepted(tmp, 'v99'), false, 'DL4 旧版本同意标记对 v99 不生效');
  eq(hasAccepted(tmp, CONSENT_VERSION), true, 'DL4b 当前版本同意仍有效');

  console.log('=== D-LIC4: 损坏文件或 reset 后不放行（fail-closed）===');
  fs.writeFileSync(path.join(tmp, 'disclaimer-accepted.json'), '{broken-json', 'utf8');
  eq(hasAccepted(tmp), false, 'DL5 文件损坏返回 false 而非抛错');
  recordAccept(tmp);
  eq(resetAccept(tmp), true, 'DL6 resetAccept 删除标记成功');
  eq(hasAccepted(tmp), false, 'DL6b 重置后回到未同意');

  console.log('=== D-LIC5: 弹窗文案与主进程门禁 ===');
  const html = disclaimerHtml();
  ok(/与游戏官方没有任何关系/.test(html) && /自行承担全部风险/.test(html), 'DL7 免责声明文案明确非官方与风险自负');
  ok(/不同意并退出/.test(html) && /同意并继续/.test(html), 'DL8 提供「不同意并退出」「同意并继续」按钮');
  ok(html.includes("ipcRenderer.send('sgbh:disclaimer-accept')") && html.includes("ipcRenderer.send('sgbh:disclaimer-decline')"), 'DL9 按钮通过 IPC 通知主进程');

  const mainSrc = fs.readFileSync(new URL('../desktop/electron/main.cjs', import.meta.url), 'utf8');
  ok(mainSrc.includes('ensureDisclaimerAccepted(createWindow)') && !mainSrc.includes('    createWindow();\n    app.on(\'activate\''), 'DL10 启动入口经 ensureDisclaimerAccepted 才调 createWindow');
  ok(mainSrc.includes("app.exit(0)"), 'DL11 拒绝时退出应用');
  ok(/role: 'copy'/.test(mainSrc) && /role: 'paste'/.test(mainSrc) && /role: 'selectAll'/.test(mainSrc), 'DL12 应用菜单保留标准 Edit 菜单（copy/paste/selectAll，防止覆盖默认菜单导致无法复制粘贴）');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('\n免责声明部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (fail > 0) { console.error('失败项:\n - ' + failures.join('\n - ')); process.exit(1); }
