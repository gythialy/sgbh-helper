# 开发指南

面向在本仓库修改 userscript、桌面壳、测试或文档的开发者。产品行为以 [feature-spec.md](feature-spec.md) 为准，历史问题与处理见 [faq.md](faq.md) 与 [dev-notes.md](dev-notes.md)。

## 1. 环境与依赖

- Node.js：本地开发要求 Node ≥ 22.12；当前仓库按 Node 26 维护构建与 CI（`package.json` 的 `devDependencies` 使用最新版）。
- 依赖安装：

```bash
npm install
```

根目录 `package.json` 的 `postinstall` 会执行 `node node_modules/electron/install.js`，下载约 120 MB 的 Electron 二进制；electron 45 的 npm 包自身已没有 `postinstall`，缺失时可手动补跑：

```bash
node node_modules/electron/install.js
```

- 可选工具：
  - `actionlint`：校验 `.github/workflows/*.yml`。
- 无 Rust/Xcode 工具链要求；桌面打包使用 Electron 预编译产物，macOS 只调用系统 `codesign` 做 ad-hoc 签名。

## 2. 仓库结构

| 路径 | 说明 |
|---|---|
| `userscript/src/*.js` | userscript 源码分片，按文件名排序拼接；所有分片共享同一闭包（非 ES Module） |
| `userscript/build.mjs` | 拼装、压缩、校验脚本 |
| `userscript/sgbh-helper.src.user.js` | 源码拼装产物，不要手改 |
| `userscript/sgbh-helper.user.js` | 压缩后的分发件，由 `--dist` 生成 |
| `tests/` | 集成式桩环境测试（`tests/env.mjs`、`tests/harness.mjs`），汇总入口 `tests/run-all.mjs` |
| `tools/` | lint 与基线工具、APK 解密脚本、`analyze-caravan-log.mjs`（导出日志的马车摘要工具） |
| `desktop/` | Electron 桌面壳与打包/机检脚本，细节见 `desktop/README.md` |
| `docs/` | 功能规格、设计、决策、开发记录、FAQ |
| `.github/workflows/` | `desktop-build.yml`（手动或 `v*` tag 构建并发布）、`gist-sync.yml`（main 分发件同步） |

源码分片按编号顺序拼接，主要层次：

- `00`–`17`：元数据、核心工具、配置、系统桥接、调度器、对比、延时、配置导入导出。
- `18`–`23`：一键采集、身份发现、滚轮、地图采样、面板查询。
- `30`–`43`：宝藏、马车、聊天 @、流寇/山贼营寨。
- `50`–`54`：会话核心、集结/加入、宝藏自动、虚弱期、召唤、启动扫描。
- `60`–`66`：面板框架与各页面 UI。
- `99-tail.js`：注册收尾。

新增分片后须同步文档（`build --check` 负责分片拼装一致性与分发件一致性校验）。

## 3. 构建与门禁

### 3.1 命令

```bash
node userscript/build.mjs           # 拼装并写出 userscript/sgbh-helper.src.user.js + 语法校验
node userscript/build.mjs --dist    # 拼装并用 oxc-minify 生成 userscript/sgbh-helper.user.js
node userscript/build.mjs --check   # 完整门禁：产物一致 + 语法 + 分发件 + gzip 上限 + lint/门禁
node tools/analyze-caravan-log.mjs <log.jsonl> [--json]  # 把导出日志压成马车摘要（≤60 行 / JSON），不打印原始日志行
npm run lint                        # oxlint + 热路径扫描 + 空 catch 门禁
node tests/run-all.mjs              # 18 个测试套件汇总
npm run gate                        # 日常门禁：dist + check + lint + 全量测试（推荐）
# 以下三条桌面命令仅公开仓 gythialy/sgbh-helper 有；私有仓 package.json 已移除
npm run gate:release                # 发布门禁：gate + desktop build + verify（仅发布前）
node desktop/build.mjs              # 当前平台打包到 desktop/dist/
node desktop/verify.mjs             # 桌面产物机检（必须与 build 成对）
```

### 3.2 `build --check` 包含的硬门禁

1. **分片一致性**：`userscript/src/*.js` 按文件名拼装结果与 `userscript/sgbh-helper.src.user.js` 字节一致。
2. **语法校验**：拼装源码通过 `node --check`。
3. **分发件一致性**：磁盘上的 `userscript/sgbh-helper.user.js` 与按同一套 `oxc-minify` 参数重新生成的结果字节一致。
4. **体积上限**：分发件 gzip ≤ 300 KiB（`307200 B`）。接近上限时先合并/删代码，不要直接放宽常量；确需放宽需同步更新基线说明与文档。
5. **oxlint**：校验拼装后的 `userscript/sgbh-helper.src.user.js`，要求 0 error。
6. **热路径扫描**：`tools/lint-hotpath.mjs` 禁止热路径片段使用 `querySelector*` / 布局读取 / `innerHTML` / `getComputedStyle` 等 API。
7. **空 catch 门禁**：`tools/lint-silent-catch.mjs` 对 try 体 > 3 行且空 catch 的片段要求留痕；存量记在 `tools/silent-catch-baseline.json`。
8. **静默吞异常门禁**：`tools/lint-silent-catch.mjs` 同时检查 S1 空 catch 与 S2 `catch` 内仅 `return 默认值` 的静默降级，存量记在 `tools/silent-catch-swallow-baseline.json`。用 `--report` 看分布，用 `--update-baseline` / `--update-swallow-baseline` 更新基线；不得借更新基线掩盖新增违规。

### 3.3 测试约定

- 测试为集成式桩环境，引擎对象由 `tests/env.mjs`、`tests/harness.mjs` 手写桩提供；**不得引入 Mock 框架**。
- 日常验证跑 `npm run gate`，不要直接跑单个 `node tests/test-*.mjs`（会输出上千条 PASS 污染上下文）；全量测试由 `tests/run-all.mjs` 并行执行并只输出每套件汇总。
- 覆盖优先走真实入口与真实协议调用链；断言必须在回滚对应修复时失败，不能只断言“函数存在”或过宽阈值。
- 断言总数与逐套件 PASS 数只在 `docs/dev-notes.md` §6 维护；其他文档只引用，不复制数字。
- 当前套件为 18 个测试文件；新增测试文件需加入 `tests/run-all.mjs`。

## 4. 编码与运行约定

- 源码注释只保留解释“为什么”的短注释；不要写解释性长注释。代码按高内聚、低耦合组织，避免深层嵌套。
- 不吞异常：运行路径的异常必须记录日志（统一 `warnSwallowed(site, err)`，节流 WARN）或向上抛出；空 catch 只能用于短小的只读探测，并遵守门禁阈值。
- 不确定值不写 0：读不到字段应保留 `null` / 未知，不用 0 或空串代替；界面统一用“未获取到”。
- 日志与掩码：用户/角色/交易等 ID 一律掩码；关键日志字段写失败原因、来源与计数，避免只写“error”。
- 日志节流：高频候选/扫描/探针日志使用节流或计数摘要；WARN/ERROR 与关键 tag 不被普通缓冲挤掉；`wheel/hit` 明细不入缓冲。
- 探针：已完成功能的纯诊断探针应精简；仍承载功能读取的探针（宝藏、虚弱期、召唤状态等）保留并说明用途。用户主动触发的“数据诊断”保留。
- UI 文案：面向用户的 `title`、`aria-label`、空态与状态行不出现内部代号、类名、协议术语、错误码或内部字段；细节只写日志。参考 `docs/product/decisions/2026-12-25-ui-copy-audit.md`。
- 只读边界：不 hook WebSocket / Socket.IO 发送；只通过游戏既有消息接口调用已确认协议；会话进入后台/锁定/停止时停止发包；隐藏类 `PROTO_PENDING` 协议不发送。
- 官方 decode 位于 `analysis/decoded/scripts.js`：游戏行为规则类修改先按 AGENTS.md §1.1 检索官方模块/函数/字段并记录依据，日志只作验证证据。
- 配置与存储：修改配置字段时同步 `normalizeConfig`、迁移与存储键；不要随意新增 `data-sgbh-*` 钩子，新增/删除钩子需同步断言基线。
- 版本号：三处必须一致：
  - `userscript/src/00-meta-head.js` 的 `@version`
  - `userscript/src/12-sys-bridge.js` 的 `SCRIPT_VERSION`
  - `userscript/src/60-ui-frame.js` 的面板标题
  - 同时更新 `docs/feature-spec.md` 当前版本行。

## 5. 桌面打包与发布

桌面壳使用 Electron，产物在 `desktop/dist/`；命令与平台细节见 [desktop/README.md](../desktop/README.md)。

```bash
node userscript/build.mjs --dist
node desktop/build.mjs
node desktop/verify.mjs
```

发布流程：

1. 功能/修复改动通过 `build --check` 与全部测试，版本号三处同步并更新规格/开发记录。
2. 在最新默认分支上建分支并提交，PR 经评审后按仓库约定合并。
3. 打 `v*` tag 并推送，触发 `.github/workflows/desktop-build.yml`：
   - 构建 macOS arm64、Windows x64、Linux x64 三个 artifact（Actions artifact 保留期 1 天，避免占满账号共享的 500 MB 配额）；
   - 通过 `desktop/verify.mjs` 机检；
   - 在 tag 上创建 GitHub Release 并上传三个 zip。
4. Workflow 的 Actions 版本必须固定到 40 位 commit SHA，并保留 `# vX.Y.Z` 注释；升级时按 `github-repo-init` 技能现取最新 tag 对应 commit SHA，不要写 `@v4` 等移动 tag。CI 当前使用 Node 26 与 `npm ci`。

## 6. 文档维护

- `README.md`：门面与导航，只放定位、功能概览、结构、常用命令与文档入口。
- `docs/README.md`：文档索引与冲突优先级。
- `docs/development.md`：本文件，开发流程与门禁。
- `docs/faq.md`：按“问题描述 / 原因 / 解决”整理的问题清单；新确认的问题先补 FAQ，再在 `docs/dev-notes.md` 留详细记录。
- `docs/feature-spec.md`：产品行为规格；行为变化必须同步。
- `docs/dev-notes.md`：开发问题详细证据与根因、1.0.0 记录；测试计数只在 §6 维护。逐轮开发流水与版本沿革已删除，历史用 `git log` 回溯。
- `AGENTS.md`：agent 在本仓库的工作约定与完成检查清单。
- 新增/调整文档后在 `docs/README.md` 与 README 文档导航中补链接。
