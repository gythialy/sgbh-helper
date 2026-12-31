'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, Menu, powerSaveBlocker, shell } = require('electron');
const { CONSENT_VERSION, hasAccepted, recordAccept, resetAccept, disclaimerHtml } = require('./disclaimer.cjs');

const TARGET_URL = 'https://www.wanyiwan.top/game/sgbhsd';

function chromeUserAgent() {
  const osToken =
    process.platform === 'win32' ? 'Windows NT 10.0; Win64; x64'
      : process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7'
        : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${osToken}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`;
}

const UA_CHROME = chromeUserAgent();

// 挂机窗口被遮挡或不在前台时，Chrome 默认会节流计时器与 rAF。
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('enable-gpu-rasterization');
// 内存：不常驻备用渲染进程（Chromium 会预先起一个 renderer），关掉后台联网、组件更新和用不到的内置功能。
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch(
  'disable-features',
  [
    'SpareRendererForSitePerProcess',
    'AutofillServerCommunication',
    'OptimizationHints',
    'MediaRouter',
    'Translate',
    'InterestFeedContentSuggestions',
    'CalculateNativeWinOcclusion'
  ].join(',')
);
// V8 堆增长偏内存优先：登录页总 RSS ~1.9 GB → ~1.6 GB（实测），rAF 不变；若游戏 JS 变慢可去掉此行回退。
app.commandLine.appendSwitch('js-flags', '--optimize-for-size');
app.userAgentFallback = UA_CHROME;
if (process.platform === 'win32') app.setAppUserModelId('com.sgbh.desktop');

let win = null;
let disclaimerWin = null;

// 首次启动弹独立原生窗口；同意前不创建/不加载游戏页面，拒绝或关闭即退出应用。
function ensureDisclaimerAccepted(onAccepted) {
  const userDataDir = app.getPath('userData');
  if (hasAccepted(userDataDir, CONSENT_VERSION)) { onAccepted(); return; }

  disclaimerWin = new BrowserWindow({
    width: 560,
    height: 470,
    resizable: false,
    title: '免责声明 - SGBH',
    backgroundColor: '#0f172a',
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false }
  });

  const onAccept = () => {
    try { recordAccept(userDataDir, CONSENT_VERSION); } catch (e) { app.quit(); return; }
    ipcMain.removeAllListeners('sgbh:disclaimer-accept');
    ipcMain.removeAllListeners('sgbh:disclaimer-decline');
    if (disclaimerWin && !disclaimerWin.isDestroyed()) disclaimerWin.close();
    disclaimerWin = null;
    onAccepted();
  };
  const onDecline = () => {
    app.exit(0);
  };
  ipcMain.on('sgbh:disclaimer-accept', onAccept);
  ipcMain.on('sgbh:disclaimer-decline', onDecline);
  disclaimerWin.on('closed', () => {
    disclaimerWin = null;
    if (!win) app.exit(0);
  });
  disclaimerWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(disclaimerHtml()));
}

function installMenu() {
  const template = [
    { label: 'SGBH', submenu: [
      { role: 'about' },
      { label: '重新查看免责声明…', click: () => { resetAccept(app.getPath('userData')); if (win) { win.close(); } ensureDisclaimerAccepted(createWindow); } },
      { type: 'separator' },
      { role: 'quit' }
    ] },
    // 必须保留标准 Edit 菜单：macOS/Windows 的 ⌘C/⌘V/⌘A 快捷键靠 Edit 菜单 role 分发到网页输入框。
    { label: '编辑', submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' }
    ] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const linuxIcon = path.join(__dirname, 'icon.png');
  win = new BrowserWindow({
    width: 1600,
    height: 900,
    title: 'SGBH',
    backgroundColor: '#000000',
    icon: process.platform === 'linux' && fs.existsSync(linuxIcon) ? linuxIcon : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.generated.cjs'),
      // preload 与页面同世界：userscript 需要直接读页面里的 window.cc 等全局。
      contextIsolation: false,
      nodeIntegration: false,
      sandbox: false,
      // iframe 里也要注入（Tampermonkey 默认在所有 frame 运行）。
      nodeIntegrationInSubFrames: true,
      backgroundThrottling: false,
      spellcheck: false,
      enableWebSQL: false
    }
  });

  win.webContents.setUserAgent(UA_CHROME);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadURL(TARGET_URL);
  win.on('closed', () => { win = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(() => {
    // macOS App Nap / 空闲挂起：挂机期间保持进程可调度。
    powerSaveBlocker.start('prevent-app-suspension');
    installMenu();
    ensureDisclaimerAccepted(createWindow);
    app.on('activate', () => { if (!win && !disclaimerWin) ensureDisclaimerAccepted(createWindow); });
  });

  app.on('window-all-closed', () => app.quit());
}
