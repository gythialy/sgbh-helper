'use strict';
// 免责声明接受状态读写（纯 fs 逻辑，供 main.cjs 与测试直接 require；测试不 mock 模块加载器，直接测临时目录文件）。

const fs = require('node:fs');
const path = require('node:path');

const CONSENT_VERSION = 'v1';

function consentFilePath(userDataDir) {
  return path.join(userDataDir, 'disclaimer-accepted.json');
}

function hasAccepted(userDataDir, version) {
  try {
    const raw = fs.readFileSync(consentFilePath(userDataDir), 'utf8');
    const data = JSON.parse(raw);
    return !!data && data.version === String(version || CONSENT_VERSION);
  } catch {
    return false;
  }
}

function recordAccept(userDataDir, version) {
  const dir = path.dirname(consentFilePath(userDataDir));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    consentFilePath(userDataDir),
    JSON.stringify({ version: String(version || CONSENT_VERSION), acceptedAt: new Date().toISOString() }, null, 2),
    'utf8'
  );
  return true;
}

function resetAccept(userDataDir) {
  try { fs.unlinkSync(consentFilePath(userDataDir)); return true; } catch { return false; }
}

function disclaimerHtml() {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>免责声明 - SGBH</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 28px 30px; background: #0f172a; color: #e2e8f0; font: 14px/1.7 -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; }
  h1 { margin: 0 0 14px; font-size: 20px; color: #f8fafc; }
  .box { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 14px 16px; margin-bottom: 20px; }
  ul { margin: 8px 0 0; padding-left: 20px; }
  li { margin: 6px 0; color: #cbd5e1; }
  .warn { color: #fbbf24; font-weight: 600; margin-top: 10px; }
  .row { display: flex; justify-content: flex-end; gap: 12px; }
  button { padding: 8px 18px; border-radius: 8px; border: 1px solid #475569; background: #334155; color: #e2e8f0; font-size: 14px; cursor: pointer; }
  button.primary { background: #0284c7; border-color: #0284c7; color: #fff; }
</style></head><body>
<h1>使用免责声明</h1>
<div class="box">
  <ul>
    <li>本软件是第三方辅助工具，<b>与游戏官方没有任何关系</b>，不代表官方立场。</li>
    <li>自动化脚本可能违反游戏用户协议，存在<b>账号被警告、限制或封禁</b>的风险。</li>
    <li>本软件按“现状”提供，不保证绝对安全、无故障或不丢失收益。</li>
    <li>继续使用即表示你已理解并<b>自行承担全部风险与后果</b>。</li>
  </ul>
  <div class="warn">不同意请直接退出应用（本窗口关闭前不会加载游戏页面）。</div>
</div>
<div class="row">
  <button id="decline">不同意并退出</button>
  <button id="accept" class="primary">我已理解风险，同意并继续</button>
</div>
<script>
  const { ipcRenderer } = require('electron');
  document.getElementById('accept').addEventListener('click', () => ipcRenderer.send('sgbh:disclaimer-accept'));
  document.getElementById('decline').addEventListener('click', () => ipcRenderer.send('sgbh:disclaimer-decline'));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ipcRenderer.send('sgbh:disclaimer-decline'); });
</script>
</body></html>`;
}

module.exports = { CONSENT_VERSION, hasAccepted, recordAccept, resetAccept, disclaimerHtml };
