# 桌面应用打包

用 Electron 把 `wanyiwan.top/game/sgbhsd` 打成独立窗口应用，并注入 `userscript/sgbh-helper.user.js`。

## 依赖

- Node ≥ 22.12；仓库根 `npm install`（根 `postinstall` 调 `node node_modules/electron/install.js` 下载 Electron 45 二进制，约 120 MB；electron 45 的 npm 包自身已没有 postinstall）
- 二进制缺失时手动补：`node node_modules/electron/install.js`（幂等，已装则直接退出）
- 打包不需要 Rust / Xcode 工具链；macOS 只用系统自带的 `codesign` 做 ad-hoc 签名

## 构建

```bash
node userscript/build.mjs --dist   # 先产出要注入的 userscript
node desktop/build.mjs             # 当前平台 + 当前架构（npm run desktop:build 等价）
node desktop/build.mjs --platform win32 --arch x64        # 跨平台打包：Electron 自带预编译包，不需要目标平台工具链
node desktop/build.mjs --platform darwin --arch arm64,x64
node desktop/verify.mjs            # 产物机检（默认当前平台；--platform 可指定）
```

产物统一在 `desktop/dist/`：

| 平台 | 产物 | 说明 |
|---|---|---|
| macOS | `SGBH-darwin-<arch>/SGBH.app` | 在本机 macOS 上做 ad-hoc 签名（`codesign --force --deep --sign -`）；图标 `icons/sgbh.icns` |
| Windows | `SGBH-win32-<arch>/SGBH.exe` + 同目录 DLL/资源 | 免安装目录版，整个目录一起分发；图标 `icons/sgbh.ico`（内嵌进 exe） |
| Linux | `SGBH-linux-<arch>/SGBH` + 同目录资源 | 图标 `icons/sgbh.png`（窗口图标）；Electron 的 `chrome-sandbox` 需要 root setuid 或 `--no-sandbox` |

## 壳的行为（desktop/electron/main.cjs）

- 窗口 1600×900；UA 按平台拼成桌面 Chrome（`Chrome/<Electron 的 Chromium 版本>`，不带 Electron 标记）
- `backgroundThrottling: false` + 3 个去节流启动开关 + `powerSaveBlocker('prevent-app-suspension')`：挂机窗口被遮挡/失焦也不降速
- `contextIsolation: false` + `sandbox: false`：preload 在页面主世界执行，userscript 可直接读 `window.cc` 等页面全局
- `nodeIntegrationInSubFrames: true`：iframe 里也注入（等价 Tampermonkey 默认在所有 frame 运行）
- preload 是生成文件 `desktop/electron/preload.generated.cjs`（首行生成注释 + `userscript/sgbh-helper.user.js` 原文），由 `build.mjs` 写入、已 git 忽略；直接拼原文以避开页面 CSP 对 eval 的限制
- 单实例锁；关闭窗口即退出；`window.open`/外部链接交给系统浏览器
- Windows：`app.setAppUserModelId('com.sgbh.desktop')`；macOS：`activate` 时重建窗口

## 内存

优化前后实测（登录页，启动 12 秒后 `ps -axo rss,command | grep SGBH.app`，各 3 次采样）：

| 配置 | 总 RSS | 页面 renderer | main | gpu |
|---|---|---|---|---|
| 优化前 | ~1.89 GB | 1.32–1.36 GB | 190–207 MB | 159–166 MB |
| 优化后 | ~1.60 GB | 1.05–1.07 GB | 180 MB | 164–167 MB |

改动（`desktop/electron/main.cjs`）：

- `--js-flags=--optimize-for-size`：V8 堆增长偏内存优先（主要收益，-280 MB）；若之后感觉游戏 JS 变慢，删掉这一行即可回退
- `--disable-background-networking`、`--disable-component-update`、`--disable-features=SpareRendererForSitePerProcess,AutofillServerCommunication,OptimizationHints,MediaRouter,Translate,InterestFeedContentSuggestions,CalculateNativeWinOcclusion`
- `webPreferences.enableWebSQL: false`

未采用：

- **不设 `--max-old-space-size` 硬上限**：768 MB 能再省 ~120 MB，但游戏里 live heap 超过上限会 OOM 崩 renderer；1024 MB 只多省 ~15 MB，不值这个风险
- 剩余大头是页面自身：JS 堆 430 MB（used）+ backing store ~210 MB + GPU 进程 ~165 MB；另有一个 ~107 MB 的 renderer 属于站点自己的 worker/跨域 iframe 目标，壳里关不掉

## 校验（desktop/verify.mjs）

- 产物存在：`desktop/dist/SGBH-<platform>-<arch>/`
- `app.asar` 里的 `preload.generated.cjs`（去掉生成注释首行）与 `userscript/sgbh-helper.user.js` 逐字节一致，且含 `@version <version>`
- 版本一致：macOS Info.plist `CFBundleShortVersionString`、Windows exe VersionInfo 等于 `userscript/src/00-meta-head.js` 的 `@version`
- 可执行文件类型：Mach-O（macOS）/ PE（Windows）/ ELF（Linux）
- macOS：`codesign --verify --deep --strict` 通过
- 跨平台验证时，本机没有的工具项（plutil / codesign / powershell）记为 NOTE

## CI：GitHub Actions

`.github/workflows/desktop-build.yml` 在 `workflow_dispatch` 和 `v*` tag 时打包：macOS arm64（`macos-15`）、Windows x64（`windows-latest`）、Linux x64（`ubuntu-latest`）各一份产物，共 3 个 artifacts，**保留 1 天**；tag 时在 release job 汇总三个 zip 并建 GitHub Release。

- 步骤：`npm ci` → `node node_modules/electron/install.js`（兜底）→ `node userscript/build.mjs --dist` → `node desktop/build.mjs` → `node desktop/verify.mjs`；Electron 下载缓存走 `actions/cache`
- 冒烟启动（启 `SGBH.app` / `SGBH.exe` 观察 8 秒存活，Linux 暂不做冒烟）为 `continue-on-error` 观察项：runner 的 GUI 会话不保证能起窗口，失败不阻断打包
- 费用：私有仓库免费额度 2000 分钟/月，macOS ×10、Windows ×2；workflow 刻意不在 push 时触发
- 要 Intel Mac 产物时用 `macos-15-intel` runner 并加 `args: --arch x64`（或本机 `--platform darwin --arch x64` 跨打）

## 已知限制

- **脚本更新要重新打包**：userscript 编进 app.asar 的 preload；改脚本后 `node userscript/build.mjs --dist && node desktop/build.mjs`
- **GM API**：没有 Tampermonkey 宿主，`GM_getValue`/`GM_setValue` 缺失时脚本降级到 localStorage；`GM_registerMenuCommand` 缺失只是少了菜单快捷入口，面板另有自身入口
- **横屏**：游戏设置里的「切换横屏」依赖设备接口，桌面浏览器端不支持；横屏状态由全局 `isLandscapeMode` 决定，需在游戏内自行开启
- **包体**：每平台约 250 MB（Electron/Chromium 运行时），比 Pake 产物大一个数量级
- **签名**：默认 ad-hoc 签名，本机自用足够；对外分发需 Developer ID 并公证，否则首次打开要「系统设置 → 隐私与安全性 → 仍要打开」或 `xattr -dr com.apple.quarantine`
- **Linux**：产物为目录形式（非 deb/AppImage）；需要安装包可在其上接 electron-builder
- **图标**：`sgbh.icns` 取自官方 APK 的 `ic_launcher`（最高 192×192），放大后细节偏软；`sgbh.png`（256）与 `sgbh.ico`（16/32/48/64/128/256）由它放大生成
