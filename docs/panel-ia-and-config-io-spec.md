# 面板页签重构、配置导入导出与一键采集需求规格

状态：已实现（0.2.114–0.2.119；本规格仍为需求真源，实现状态以 `docs/dev-notes.md` §6 与各条 AC 为准）· 类型：需求规格 · 影响面：`userscript/src/60–64-*`、`userscript/src/11-config.js`、`userscript/src/51/53-*`、`docs/feature-spec.md` §2、`docs/net-latency-spec.md`（替代关系见 §2.5）

## 1 目标与范围

把面板信息架构从「候选 / 日志 / 集结 / 设置 / 调试」收敛为「总览 / 马车 / 宝藏 / 集结 / 设置 / 调试」，在设置页增加配置导入导出，并在总览页增加「一键采集」与网络延时两张卡。本规格只定义需求、归属与验收，不写实现代码。

**第 6 枚页签改名（0.2.119，用户 2026-12-24 要求，见 §9）**：第 6 枚页签的用户可见文案由**旧显示名「日志」改为「调试」**，**页 id 仍是 `logs`**、切页别名 `debug` 与兼容属性 `data-sgbh-tab-page-legacy="debug"` 不变（§2.2）；页内的**日志内容对象术语保留不改** —— 日志卡 / 日志框 `data-sgbh-logbox` / 日志等级 / 日志筛选 / 导出日志 / 清空日志 / 日志缓冲区。本规格正文里该页的现行称呼一律写「调试页」/「调试 `logs`」，「日志」只用于页内日志对象与旧显示名标注。

## 2 页签与页面

### 2.1 最终页签清单与顺序

| # | 页签文案 | 主 id（`data-sgbh-tab-btn` / `data-sgbh-tab-page`） | 说明 |
|---|---|---|---|
| 1 | 总览 | `candidates` | 原「候选」改名；内部 id 不变 |
| 2 | 马车 | `caravan` | 新页，从总览拆出 |
| 3 | 宝藏 | `treasure` | 新页，从总览拆出 |
| 4 | 集结 | `rally` | 不变 |
| 5 | 设置 | `settings` | 增加导入导出卡 |
| 6 | 调试 | `logs` | 日志 + 「调试」分区合并页（0.2.119 由旧显示名「日志」改名「调试」）（页 id 保留 `logs`，别名 `debug` 不变，见 §2.2 / §9）；页内日志框 / 日志筛选 / 导出日志 / 清空日志等日志对象术语不变 |
| — | （隐藏） | `bind` | 仍为隐藏空壳，不占页签宽度 |

默认页仍为 `candidates`；`currentTab` 初值不变。

### 2.2 id 与别名兼容规则

`switchTab(name)` 先归一化再匹配页面，未知值不切页并写 `Logger.warn('ui/tab', 'unknown tab', { tab })`：

| 传入值 | 归一化为 | 备注 |
|---|---|---|
| `debug` | `logs` | 唯一被删除的旧 id；合并页另挂兼容属性 `data-sgbh-tab-page-legacy="debug"`（非主属性） |
| `overview` | `candidates` | 前向别名，便于控制台调用 |
| `caravan` / `treasure` | 同名 | 旧子页签 `data-sgbh-map-list-tab` 的取值与主 id 一致；`setMapListTab(k)` 保留为兼容壳，内部改为 `switchTab(k)` |
| `candidates` / `logs` / `rally` / `settings` / `bind` | 同名 | 不变 |

### 2.3 每页内容归属表（父节点迁移，禁止复制）

迁移一律 `target.appendChild(node)`；禁止 `cloneNode`、禁止 `innerHTML` 搬运，迁移后每个钩子在全文档仍只有 1 个元素。页元素在 `62-ui-session-map.js` 创建并迁入 pane，在 `63-ui-candidates.js` 紧随 `candPage` 之后挂到 `scrollWrap`，保证 DOM 顺序与 2.1 一致。

| 目标页 | 保留 / 迁入的 DOM 块（钩子） | 动作 |
|---|---|---|
| 总览 `candidates` | `cand-head`、`login-cache`（置顶，含 `follow-card` 子区）、`rally-monitor`、`result-session`（标题行 / 提示行 / 本次目标 / 隐藏按钮行 / 诊断进度）、`auto-card`（标题「自动执行」，内含 `mob-card` / `camp-card` / `summon-cand-card` / `quick-gather-card` 四行，前三行各带 `auto-detail` + `auto-detail-toggle`）、`net-latency-card` | 原位保留；`result-session` 内的 `map-list-tab`×2 与两枚 pane 移出 |
| 马车 `caravan` | `map-list-pane=\"caravan\"`（内含 `map-car-list`） | 直接建在本页（不在 `result-session` 内） |
| 宝藏 `treasure` | `map-list-pane=\"treasure\"`（内含品级筛选行 `map-tre-quality`、`map-tre-list`） | 直接建在本页（不在 `result-session` 内）；`map-tre-list` 内自上而下两个区段 ——「宝藏候选」→ **「宝藏历史记录」（0.2.119 新增，见 §2.9）** |
| 集结 `rally` | 现有内容 | 不动 |
| 设置 `settings` | 现有四卡（身份绑定 / 配置与总开关 / 滚轮 / 聊天）+ 新增 `config-io-card`（排在「配置与总开关」之后、「滚轮」之前）+ 新增「网络延时」卡（滚轮之后、聊天之前） | 追加 |
| 调试 `logs` | 现有日志工具栏 / `logbox` / 清空确认块 + `debug-body`、`debug-state`、**「调度任务详情」折叠项 `debug-sched-toggle` / `debug-sched-body`**（0.2.118，见 §2.4）。**已删除（0.2.119）**：`debug-al-title` / `debug-al-list`（「集结自动加入清单」整块）与「当前状态」的第 7 行「今日宝藏操作」 | 同页内追加「调试」分区，不复制 |
| 绑定 `bind` | 空壳 | 不动 |

总览页直接子节点固定顺序（`orderCandPageChildren` 的钩子数组，5 项）：`cand-head` → `login-cache` → `rally-monitor` → `result-session` → `auto-card`（内含 `mob-card` → `camp-card` → `summon-cand-card` → `quick-gather-card` 四行）（2026-12-25 复排：当前数据卡置顶紧跟页头，关注发起人子区随它上移；网络延时已压缩成一行并入 `login-cache` 卡栅格第 5 格，不再单独成卡；AC-12）。

**集结监控卡（`rally-monitor`）内部结构**（追加口径见 §2.7 / §4.3 / AC-66）：卡内自上而下 3 段 —— ① header 行 `data-sgbh-rally-monitor-head`（标题「集结监控」+ 开始/停止按钮 + 队列读数 `data-sgbh-rally-queue`，同一 flex 行，可换行）；② 盟友发起行 `data-sgbh-rally-ally-info`（仍在下一行，不进 header）；③ 四类独立开关网格 `data-sgbh-rally-monitor-switches`（2×2，吕布 → 山贼营寨 → 英雄集结 → 煮酒模式）。

**关注发起人（加星）卡（`follow-card`）名单核对**（追加口径见 §2.7 / AC-67）：登录解锁与每次集结缓存刷新时按当前同盟成员名单核对并清理本地加星键；名单未知时不删；不新增 DOM 钩子（只写日志 `rally/follow-star-clean`）。

遗留隐藏壳 `candLegacyShell`（`map-car-goods` / `treasure-share`）保持挂在 `result-session` 内不动。现状核对：`data-sgbh-treasure-share` **已有**委托处理器（`userscript/src/23-panel-queries.js`，命中时只记 `treasure/share` 日志），0.2.114 起该委托同时挂在 `result-session` 容器上（`bindContainerOnce(resultBox)`），隐藏壳位于该容器内，壳内点击可触发该处理器（PD-02 已实现）；`data-sgbh-map-car-goods` 只有挂载点（`userscript/src/63-ui-candidates.js:6`（0.2.118 校准）），无处理器。产品决定（PD-01 / PD-02）：两个壳都保留挂载点，修正 `treasure-share` 的委托宿主使壳被点击时能写日志，`channel` 统一为 `pending-protocol`（现状写 `unimplemented`，实现时同步）；分享协议确认前不发包、不建次数计数。

`runtime.panels.mapCarListEl` / `mapTreListEl` 仍由 `root.querySelector('[data-sgbh-map-car-list]')` 等全局查询取得（`userscript/src/60-ui-frame.js:367-368`，0.2.119 页签改名轮实测校准；旧值 `363-364` 为 0.2.118 记录），迁移后引用不变。`ui.panel-refresh`（2000ms）的可见性判定：`candidates` / `caravan` / `treasure` 三页可见时都要跑 `renderCandidatesPanel()`；`logs` 页可见时跑 `refreshDebugView()`。切页分支同样要求：切到 `caravan` / `treasure` 时调用一次 `PanelQueries.renderCandidatesPanel()`。

### 2.4 调试页（日志与调试合并，页签文案「调试」）

页签按钮文案 **调试**（`60-ui-frame.js:539` `tabButton('调试','logs')`，0.2.119 由旧显示名「日志」改名；详见 §2.1 / §9）。页内**日志框 / 日志筛选 / 清空日志 / 导出日志 / 日志区**（日志卡工具栏与 `logbox`）是日志内容对象，术语不改。

- 主 id 保留 `logs`（`Logger`、`runtime.logDom`、`data-sgbh-logbox` 与既有测试都以 logs 为锚点；`debug` 只有一个刷新函数，无持久 id 依赖）。
- 页内自上而下（0.2.119 实测，DOM 序）：日志工具栏（等级 / 导出 / 清空 + 确认块 / 筛选 / 暂停自动滚底）→ 分区标题「调试」→ 子标题「定时任务」+ `debug-body` → **子标题行「调度任务详情（N）」`debug-sched-toggle` + 折叠体 `debug-sched-body`（默认折叠，0.2.118）** → 子标题「当前状态」+ `debug-state`（**6 行**）→ **子标题「重算对比」+ `data-sgbh-debug-compare`（2026-12-25 第二批，SERVER-COMPARE-VIEW，规格 §9.1）** → 日志框（高度口径不变，始终是页内最后一个子节点）。**三个**静态子标题（定时任务 / 当前状态 / 重算对比）样式一致、都不挂 `data-sgbh-*` 钩子，分区标题「调试」用一级样式分层（AC-62 / 设计 §5.5 R-21-7）；**唯一带钩子的二级标题行是「调度任务详情」**（交互控件，见下）；「重算对比」的钩子挂在**容器**上，标题行本身不带钩子。
- **0.2.119 删除两处（用户要求，设计侧 `docs/panel-ia-design.md` §2.5 / §5.12 D-4a）**：① 「集结自动加入清单」整块（`data-sgbh-debug-al-title` / `data-sgbh-debug-al-list`、`_alRows`、`_dbgSigs.al` / `_dbgRows.al`、`rallyAutoJoinListExport` 读取）—— 页内不再有该块、不再有这两个节点，静态子标题只剩「定时任务」与「当前状态」（**2026-12-25 第二批新增第三段「重算对比」，见本节 §2.4 下方小节**）；② 「当前状态」的第 7 行「今日宝藏操作」（原 §2.4 下方整块规格 / AC-74）——**整项作废**，表回到 6 行（`锁定 / 登录档案 / 查找会话 / 已扫描格 / 地图登记 / 运行环境`，顺序不变）。宝藏的帮助 / 抢劫记录**只在宝藏页**出现（§2.9 / AC-75 / AC-76）。两枚 `debug-al-*` 从未在 `docs/panel-ia-design.md` §6 的钩子计数内（既有未登记节点），删除不改变计数。
- 日志框高度 `height:calc(72vh - 210px)`、`min-height:180px`、`overflow-y:auto` 不变（§6「不做事项」的日志框高度口径继续有效，AC-59）。**0.2.118 修订**：本页**新增了**一个折叠项（调度任务详情），但 `logbox` 仍是页内最后一个子节点、高度口径不变；AC-59 关于 `data-sgbh-debug-section-toggle` 的断言仍成立（新折叠项用的是另一对钩子名 `debug-sched-toggle` / `debug-sched-body`，`data-sgbh-debug-section-toggle` 自始至终不存在）。
- 切到 `logs` 时同时执行 `Logger.renderLogEntries()` 与 `runtime.refreshDebugViewFn()`。

**「调度任务详情」折叠块（0.2.118 用户要求，设计侧 `docs/panel-ia-design.md` §2.5 / §5.10 D-1）**

- **位置**：`[data-sgbh-tab-page="logs"]` 内，紧跟 `[data-sgbh-debug-body]`（定时任务块）之后、`textContent === '当前状态'` 的子标题之前；标题行 `data-sgbh-debug-sched-toggle="1"`，其下紧接 body `data-sgbh-debug-sched-body="1"`。
- **形态**：标题行 `div` 沿用二级子标题 class（`font-semibold text-slate-300 text-[13px] mt-3 mb-1`）+ `cursor-pointer`，`role="button"`、`tabindex="0"`、`aria-expanded`；body `div` 默认 `display:none`，展开 `display:block` + `max-height:220px; overflow-y:auto`。
- **默认态**：折叠（`_schedExpanded = false`），标题 `▸ 调度任务详情（N）`（有 urgent 任务时 `▸ 调度任务详情（N · urgent M）`），`aria-expanded === 'false'`，body `display === 'none'` 且 `children.length === 0`（**折叠时不建行**）。N = `Scheduler.list().length`，M = `Scheduler.list()` 里 `urgent === true` 的条数。
- **展开态**：点标题（或聚焦后 `Enter` / `Space`）切换，标题箭头换 `▾`、`aria-expanded === 'true'`、body `display === 'block'`；**每个 Scheduler 任务一行、两列**（id 列 class 含 `w-36` + 详情列，复用「两列行」样式），行顺序 = `Scheduler.list()` 的注册顺序；展开即渲染最新。
- **行字段顺序（` · ` 分隔，`_schedDetailOf`）**：`level/priority`（如 `L/P3`）→ `场景 {scenario}` → （`urgent` 为真时）`urgent` → `deadline 剩余 {x}` / `deadline 超期 {x}` / `deadline —` → `周期 {x}` → `下次 +{x}` / `下次 已过期 {x}` / `下次 —` → `运行中` / `已停止` → （`once` 时）`once` → `runs N` → `errors N` → `avg {x} / max {x}` → `slow N` → `顺延 N` → `超限 N`（后两项**始终显示**）；非 0 / 成立才追加：`跳过 N`、`late N`、`urgent×N`、`熔断 {剩余}`、`上次 HH:MM:SS`、`错 {lastError}`。时长紧凑格式：`< 1s` → `{n}ms`，`< 60s` → 一位小数的 `{n}s`，`≥ 60s` → `{n}m`；负数 / 非有限值写 `—`。
- **刷新保持**：展开态记在闭包里，2s 的 `refreshDebugView()` **只刷标题计数与 `aria-expanded`**，不折回、不展开；展开时行按内容签名增量同步（节点复用）。折叠时**既不新建也不更新任务行**（既有行原样留着不动，不重建 DOM）。
- **空态**：`Scheduler.list().length === 0` 时仍可展开，标题计数 `（0）`，body 恰一行、文本 `当前没有调度任务`（id 列占位 `—`）。
- **边界**：纯视图态 —— 不写配置、不落盘、不进 envelope（§3.2）、不写新日志、不改 `Scheduler` 接口、不改 `logbox`；`64-ui-log-debug.js` 内无 `innerHTML`、无 `querySelector` / `querySelectorAll`；锁定态仍可展开（只读视图）。
- **同页「定时任务」块的两行取值口径（0.2.118）**：「调度队列」行 `任务 N · urgent M · 运行 R · 错误 E · 延迟 L`（`Scheduler.stats()`）；「宝藏自动任务」行三态 `窗口内 · H/urgent 待发（到点对齐）` / `兜底观察 · 15000ms（L）` / `空闲`（`treasure.auto-task` → `treasure.auto-watch` → 都没有）。

**「当前状态」表的 6 行（0.2.119 现状；原第 7 行「今日宝藏操作」已作废）**

- **位置与形态**：`[data-sgbh-debug-state]`（既有容器、既有 2s 同步 `_dbgSync`）内 **6 行**，行序固定 `锁定 → 登录档案 → 查找会话 → 已扫描格 → 地图登记 → 运行环境`，行沿用既有两列行样式（`_dbgRow`：标签列 `w-28` + 值列），**不带任何 `data-sgbh-*` 属性**；文本签名不变就不写 DOM，行节点跨刷新复用。
- **已作废（0.2.119）**：原「第 7 行 `今日宝藏操作`」（0.2.118 用户要求）**整项作废** —— 用户 2026-12-24 明确要求「记录放到宝藏面板」，调试页不再有该行、不再调用 `AntiqueProto.treasureDailyOpsSummary()` / `_treasureOpsRowText`。原规格（行文本模板 `帮助 成功 n / 待定 n / 失败 n · 抢劫 … · 最近 HH:MM:SS 动作 掩码 结果`、空态 `暂无`、计数语义 `成功 = code===0` / `待定 = 已发未回包` / `失败 = code!==0 或抛错`、落点 `sgbh_treasure_ops_v1` 当天流水）**保留为当批留档，不再是现行 UI 口径**；规格侧对应的 **AC-74 一并作废**（§8.3），改由 §2.9 / §8.4 的 **AC-75 / AC-76** 承担。
- **保留不动的存储与导出**：`sgbh_treasure_ops_v1`（当天流水，按档案 + 本地日分桶、跨天清空、每天上限 200 条、只落掩码）与其读取面 `AntiqueProto.treasureDailyOpsOf()` / `treasureDailyOpsSummary()` **仍在内部保留**（写路径照常，历史记录也由同一条写路径镜像），但**不再有任何界面读它**；新的历史键是 `sgbh_treasure_ops_history_v1`（§2.9）。
- **边界**：调试区仍只读 —— 不发包、不写配置、不落盘、不写新日志、不改 `Scheduler` 任务、不改既有钩子名；`64-ui-log-debug.js` 内无 `innerHTML` / `querySelector`。

**「重算对比」小节（2026-12-25 第二批，SERVER-COMPARE-VIEW；决策 SC-11；规格 `docs/server-compare-spec.md` §9.1）**

- **位置**：`[data-sgbh-tab-page="logs"]` 内，`[data-sgbh-debug-state]` 之后、`[data-sgbh-logbox]` 之前 —— 静态子标题 `div`（文本「重算对比」，复用二级子标题 class，**不挂钩子**）+ 容器 `div[data-sgbh-debug-compare="1"]`。
- **形态**：不折叠、不滚动（不设 `max-height`）、无任何按钮；行工厂与 `_dbgRow` 同结构，标签列 `w-44`；容器内所有行统一用它。行序固定：`累计` → `最近` → `最近失配` → 最多 8 行 kind 明细 → 可选 `其余` 行；**总数 ≤ 12 行**；行及子节点不带任何 `data-sgbh-*` 属性。
- **行文本**（逐字模板见规格 §9.1 表）：`累计` = `总 {n} · 匹配 {n} · 失配 {n} · 未知 {n}`；`最近` = `HH:MM:SS {中文业务描述} · {匹配|失配|未知} · 差 {absDiff}`（无记录 `—`）；`最近失配` = `HH:MM:SS {中文业务描述} · {中文 label（与 kind 同义时不重复）} · 差 {|diff|} · 本地 {local} / 服务端 {server}`（无记录 `—`；差取 `view().lastMismatch.diff` 绝对值）；kind 明细标签为 kind 的中文业务描述（未登记 kind 回落原名并截断 ≤22 字符 + `…`），值为 `匹配 {m} · 失配 {x} · 未知 {u} · 共 {t}`；`其余` 行 = `其余 {k} 个 kind · 匹配 {m} · 失配 {x} · 未知 {u} · 共 {t}`。明细排序 `失配降序 → 共降序 → kind 名升序`；数值非有限写 `—`、非整数量化到 3 位小数。
- **刷新**：既有 2s `refreshDebugView()` 末尾调 `_cmpRender()`（与 `_schedRender()` 同型，`_dbgSync` + 签名缓存复用节点，不重建 DOM），数据只经 `CaravanProto._serverCompare.view()` 读内存（**不读 storage**）。
- **边界**：纯只读视图 —— 不写配置、不写新日志、不发包、不新增调度任务；无清空按钮（清空统计只有 `ServerCompare.reset()`，规格 §9.4）。`CaravanProto` / `view` 不可用时渲染 3 行（计数 0、后两行 `—`），不抛错。
- **钩子计数**：本批新增 1 枚（`data-sgbh-debug-compare`，第 26 枚，25 → 26）；详见 §4.3 钩子表与 `docs/panel-ia-design.md` §6。**1.0.11 新增 1 枚 `data-sgbh-caravan-remain`（第 27 枚，26 → 27，见 §4.3 钩子表）**。

### 2.5 总览页：网络延时只读行

字段、阈值、未知文案、日志、开关与不作事项**全部沿用 `docs/net-latency-spec.md`**，本节只改落点与配置归属，不重复定义：

- **配置归属**：`netLatency` 是**全局** `runtime.config.netLatency`（与 `logLevel` / `bindings` 平级，**不在任何 profile 内**），默认 `{ showInDebug: true, logChanges: false }`；由 `normalizeConfig()` 归一化，随 `saveConfig()` 一次性写入 `CONFIG_KEY`。切换档案不改变它，也不会被导出（§3.2）。
- **位置**：不再单独成卡 —— 压缩成一行并入「当前数据」卡栅格第 5 格（`data-sgbh-net-latency`，`TW.meta`，满行 `flex:1 1 100%`，文案「网络延时 {rtt} ms（± {unc} ms）· 心跳 {age} s 前」/「网络延时 暂无」；AC-48 改判）。
- **行结构**（AC-61 / 设计 §5.5 R-21-5）：`data-sgbh-net-latency` 内 4 个行元素（顺序固定：`延时` / `单程估计` / `服务器时刻` / `数据来源`），行 `display:flex; flex-wrap:wrap; align-items:baseline; column-gap:12px`；每行 2 个子元素 —— 标签 `flex:none; width:80px`（`text-[13px] text-slate-400 whitespace-nowrap`），值 `flex:1 1 140px; min-width:0; overflow-wrap:anywhere`（`text-[13px] text-slate-200 break-words`，`数据来源` 行的值追加 `text-slate-500`）。不用整段 `white-space:pre-wrap` 文本，列对齐不靠补空格。标签 / 值对由 `NetLatency.rowPairs(snap)` 提供，`NetLatency.formatRows(snap)` 改成由 `rowPairs` 生成且输出逐字节不变（net-latency-spec AC-13 / N-A15 的对象是 `formatRows` 的输出）。
- **开关**：键名仍是 `netLatency.showInDebug`（不改键、不做迁移），文案改为「总览页显示网络延时」，控件在设置页「网络延时」卡。
- **关闭态**（`data-sgbh-net-latency-off` 钩子已删）：`showInDebug === false` 时同一格文本改为「网络延时 已关闭（设置 → 网络延时）」；`showInDebug` 为 `true` 时恢复压缩文案（AC-21 / AC-22 改判：节点恒存在，只换文本）。原说明行段落其余描述已作废（旧文：关闭时在卡内挂一条 `TW.note` 说明行 `data-sgbh-net-latency-off`，开启时移除；不参与 AC-61 的 4 行结构；不改变 AC-21 / AC-22 的判定（关闭时 `[data-sgbh-net-latency]` 仍必须不存在）。不加它关闭态的卡里只剩标题，看不出「为什么没有数据」。
- **与既有文档的替代关系**：`net-latency-spec.md` §1 / §3 的「调试页」落点与 §4 AC-17、§5 N-A19 / N-A20 由本节取代；该文件已按 SA-12 同步（三条旧断言改写为指向 `[data-sgbh-net-latency]` 并注明由本节 AC-21 / AC-22 承担，采样页与开关文案改为现行字样），关系以本节为准：
  - AC-17 → 拆为本文档 AC-21（开启时存在）与 AC-22（关闭时不存在）；
  - N-A19 → AC-21；N-A20 → AC-22；
  - N-A3 → AC-23 是 **AC-3 / N-A3 的回归守卫，不替代任何条目**；
  - AC-1～AC-16、AC-18 与 N-A1～N-A18、N-A21 不变。

### 2.6 页签宽度与窄屏规则

容器仍为 `w-[440px] max-w-[94vw]`。页签行改为可横向滚动、绝不换行：

- `tabsRow`（既有钩子 `data-sgbh-tabs-row`）：`display:flex; flex-wrap:nowrap; overflow-x:auto; overflow-y:hidden;`（`style.flexWrap = 'nowrap'`、`style.overflowX = 'auto'`）。
- 每枚页签：`flex:1 1 0; min-width:52px; white-space:nowrap; padding:11px 4px; text-align:center; box-sizing:border-box;`。
- 行高恒 44px（11 + 行高 20 + 11 + 2px 下边框）。页签行隐藏滚动条：`sgbh-ui-classes` 样式块内追加 `[data-sgbh-tabs-row]::-webkit-scrollbar{height:0}` 与 `[data-sgbh-tabs-row]{scrollbar-width:none}`，行高不随滚动条出现变化（AC-57）。
- 宽度口径：440px 视口下 6 枚各约 70px（等分不滚动）；320px 视口可用宽 ≈ 284.8px，6×52 = 312px → 出现横向滚动而不是挤压或换行。隐藏的 `bind` 壳在 `tabsRow` 之外且 `display:none`，不占宽度。
- 切换页签后对激活按钮调 `scrollIntoView({ block:'nearest', inline:'nearest' })`（先判 `typeof ... === 'function'`，测试 stub 无此方法也不报错）。

### 2.7 集结监控卡同排 header 与关注发起人名单核对（2026-12-24 用户反馈 G / H）

两条均为 0.2.118 用户真机截图反馈的修正，只改界面呈现与显示口径，不改信息架构、不改会话启停语义、不发任何新包。设计侧落点 `docs/panel-ia-design.md` §2.1 / §5.7。

**G：集结监控卡 header 同排（新钩子 `data-sgbh-rally-monitor-head`）**

- 卡 `data-sgbh-rally-monitor` 内新增 header 行（`div`，卡的第一个子节点），钩子 `data-sgbh-rally-monitor-head`；行为 `display:flex; align-items:center; flex-wrap:wrap; gap:8px`（`style.display === 'flex'`、`flexWrap === 'wrap'`、`alignItems === 'center'`、`gap === '8px'`）。
- **同容器 3 个子节点，顺序固定**：① 标题（`TW.cardT` 逐字「集结监控」，`style.margin = '0'` 抵消 `cardT` 自带的块级间距，`style.flex = '0 0 auto'`）→ ② 启停按钮 `data-sgbh-session-btn="rally"`（`TW.btnP`，静止「开始」/ 运行中「停止」，`style.flex = '0 0 auto'`）→ ③ 队列读数外层容器（`style.flex = '1 1 auto'`、`style.minWidth = '0'`，内放 `data-sgbh-rally-queue` 的 `span`，文案 `队列 {已用}/{上限}` / 读不到「行军队列未获取到，已暂停出征」）。
- **窄屏（320px）**：`flex-wrap:wrap` + 队列容器可收缩，队列读数整段折到下一行；标题与按钮不压缩、不截断文案、不溢出卡宽（卡内可用宽 ≈248.8px，见设计 §4）。
- **不进 header 的两段保持原位**：盟友发起行（`data-sgbh-rally-ally-info`）与四类开关网格（`data-sgbh-rally-monitor-switches`，2×2，创建顺序吕布 → 山贼营寨 → 英雄集结 → 煮酒模式 + 三类今日次数）仍在 header 之下，钩子名与文案不变。
- 既有钩子不删不改名；本次只新增 `data-sgbh-rally-monitor-head`（钩子清单 20 → 21，`docs/panel-ia-design.md` §6）。启停、停止不确认、日志与状态刷新链路不变。

**H：关注发起人（加星）按当前同盟成员名单核对与清理（无新钩子）**

- **触发**：每次登录解锁（`login-unlock`，身份复检解锁分支调一次）与每次集结缓存刷新（`rallyCacheRefresh(reason)` 先跑一遍清理；锁定态刷新整体跳过，只记 WARN `rally/cache-refresh`）。
- **名单来源**：`AllianceData.data.MemberData.memberItemDataList` 或 `memberItemDataMap`（`Map` / 普通对象均可）里的 `roleId` 集合（`/^\d{5,20}$/`），`via` 记 `AllianceData.MemberData`。
- **名单当前成员 → 本地星标保留；非成员 → 本地星标被清理**：枚举本地加星键两种形态 `<own>_alliance_war_collect<roleId>` 与 `alliance_war_collect<roleId>`，成员键保留（`kept`），非成员键 `removeItem` 删键（`removed`，删除而非把值置 0）。
- **显示层同步过滤**：名单已知时，非成员的实时 / 本地加星条目不再出现在关注发起人卡名单，`runtime.rallyFollowNames` 里非成员的用户名缓存一并清掉（成员项保留）。
- **名单未知 → 一条都不删**（宁可不删也不误删）：读不到（`no-alliance-data` / `no-member-data` / `error`）、空名单（`roster-empty`）、自己的 roleId 已知但名单里不含自己（`roster-missing-self`）三种情形 `known === false`、`removed === 0`，显示层也不过滤。自己的 roleId 读不到时不因此判未知。
- **日志**：tag `rally/follow-star-clean`，INFO。已知时字段 `reason` / `known:true` / `removed` / `kept` / `skipped` / `checked` / `via` / `rosterCount` / `removedMasks`（最多 8 条、`IdentityGate.maskPlayerId` 掩码，不写明文角色 ID）；名单未知时一条跳过留痕（`known:false` / `removed:0` / `skipped:1` / `removedMasks:[]`）。
- **无 UI 新钩子**：关注发起人卡的钩子与折叠 / 名单结构均不变；清理是运行期行为 + 日志，不是 DOM 钩子。

### 2.8 宝藏候选倒计时（2026-12-24 用户截图反馈，0.2.118）

**现象**：同一个探宝中条目，游戏 HUD 写 `01:11:02`，面板候选行写 `01:11:08`，差 6s。**根因**：候选行的倒计时文本只在 `renderCandidatesPanel` 渲染时按本地 `Date.now()` 写一次，而候选清单由候选事件驱动、约 10s 才重绘一次 —— 既用错时钟，又落后一个刷新间隔。设计侧落点 `docs/panel-ia-design.md` §2.2 / §3 / §5.8（T-1）/ §6。

- **显示时钟来自官方服务器时间**：`CommonData.Instance.serverCurrTime`（毫秒；`treasureNowMsOf`，`50-session-core.js:1088`，经 `53-session-launch-sweep.js:1826（0.2.118 宝藏操作流水轮校准）` 暴露成 `SearchSession._treasureNowMsOf()`）；回退链固定四档 `cc.CommonData.Instance` → `cc.CommonData.instance` → `cc.CommonData` 自身 → `sysExportOfTop('CommonData')` 的模块命名空间 / 实例（`50-session-core.js:1048` / `:1061`），**四档都读不到才回退本地 `Date.now()`**；读到的 10 位秒值 ×1000 归一成毫秒（`serverNowMsFromHolder`，`50-session-core.js:1023`，避免量纲差 1000 倍）。
- **剩余秒数走官方 ceil 口径**：`Math.ceil((finishMs − nowMs) / 1000)`（`treasureRemainSecOf`，`50-session-core.js:772`）。字段解析 `treasureRemainFieldsOf`（`50-session-core.js:755`）：绝对毫秒时间戳（`remainAt` / `finishTime` / `rewardTime` / `destroyTime` / `occupyEndTime` / `endTime` / `remainTime` 中首个有效值且 > 1e9）优先，否则该值本身当秒数（如 `remainTime: 90` → 90s，不经时钟）。
- **文案只有一份**：`treasureRemainLabelOf(sec)`（`13-treasure-antique.js:1552（0.2.118 宝藏操作流水轮校准）`）→ `剩 HH:MM:SS`（≥1 天写 `剩 N天 HH:MM:SS`）、过点写 `已到期`。整表渲染与每秒 tick 共用同一份，否则 tick 会把已到期的文本又写回 `HH:MM:SS`。
- **渲染形态**：只有 `stateKey === 'time'`（探宝中）行输出 `<span data-sgbh-treasure-remain="1" data-finish-ms="{finishMs}">剩 HH:MM:SS</span>`（`23-panel-queries.js:1457（0.2.118 宝藏操作流水轮校准）`）。`data-finish-ms` 是**同节点的数据属性（绝对结束毫秒）**、不是钩子、不进 §6 计数；字段本身是秒数（无绝对结束时刻）时不写该属性。**`claim`（可收取）与 `over`（已结束）行不渲染倒计时**（没有该 span、没有 `data-finish-ms`）。
- **每秒 tick 只改文本**：Scheduler 任务 `ui.treasure-remain-tick`（**L 级、`intervalMs: 1000`**，`63-ui-candidates.js:53`，与 `ui.panel-refresh` 同处注册、`inject` 只跑一次所以不重复注册）→ `PanelQueries.updateTreasureRemainTexts()`（`23-panel-queries.js:1615（0.2.118 宝藏操作流水轮校准）`）→ 只写 `[data-sgbh-treasure-remain]` 节点的 `textContent`，**不重渲染整表、不碰其它节点、不依赖候选重渲染**；节点被重渲染替换后 tick 自动作用到新节点；文本与渲染时一致（无变化）就不写 DOM。
- **空转与不写**：面板关闭（`UiPanel.isOpen()` 为 false）时 tick 直接返回（不读不写 DOM）；文档里没有 `data-sgbh-treasure-remain` 节点时同样直接返回（0 次改写）；`data-finish-ms` 缺失或非法的节点保持渲染时的文本不动（秒数字段无从按服务器时钟重算）。
- **钩子清单计数（`docs/panel-ia-design.md` §6）21 → 22**：`data-sgbh-treasure-remain` 为第 22 枚；`data-finish-ms` 是数据属性、`ui.treasure-remain-tick` 是任务 id，**两者都不是钩子、不进计数**。
- **不改**：候选排序 / 过滤 / 状态判定，`data-sgbh-treasure-goto` / `-markrob` / `-delete` 等既有钩子与按钮行为，会话与发包。倒计时不进状态行、不进区段计数。

### 2.9 宝藏页「宝藏历史记录」区（2026-12-24 用户要求，0.2.119；设计侧 `docs/panel-ia-design.md` §2.2 / §5.12 D-4）

**依据**：用户截图圈出调试页的「集结自动加入清单 (7)」，原话「**这个不需要，需要的是宝藏的历史记录，放到宝藏的面板中**」。同批两件事：调试页删「集结自动加入清单」整块 + 「今日宝藏操作」行（见 §2.4，设计 §2.5 已移除段 / §5.12 D-4a）；宝藏的帮助 / 抢劫历史做成**宝藏页自己的区块**（本节）。

**位置**：`[data-sgbh-map-list-pane="treasure"]` 内 `[data-sgbh-map-tre-list]` 里、「宝藏候选」区段之后追加的**第二个区段**（同一个渲染串里追加，不新建容器、不在调试页出现）。

| 项 | 规格（逐字） |
|---|---|
| 区段容器 | `data-sgbh-board-section="treasure-history"`（既有区段容器属性） |
| 区段头标题 | `data-sgbh-section-title="宝藏历史记录"`，文案 `宝藏历史记录 (N)`，**N = 当前档案历史全量条数**（不是显示条数） |
| 区段头 tail | `data-sgbh-section-tail="宝藏历史记录"`，文案 `成功 X · 失败 Y · 待定 Z`（**全量**统计）；条数 > 100 时追加 ` · 显示最近 100 / 共 N` |
| 空态 | `data-sgbh-board-empty="treasure-history"`，逐字 `暂无宝藏历史记录。` |
| 列表行 | `div` 挂 **`data-sgbh-treasure-history-row="1"`**（本轮唯一新增的 `data-sgbh-*` 钩子）；文本按 ` · ` 连接五段：`{YYYY-MM-DD HH:MM:SS}` · `{帮助\|抢劫}` · `{目标名（有才写，截 24 字）}` · `{idMask（如 380***102）}` · `{成功\|待定\|失败}` |
| 行样式 | `font-size:12px;color:#94a3b8;border-bottom:1px solid #1e293b;padding:4px 0;overflow-wrap:anywhere;` |
| 结果色 | 只包最后一枚结果字：成功 `#34d399`、失败 `#f87171`、待定 `#fbbf24`；其余文本恒 `#94a3b8`，不整行染色 |
| 条数 / 排序 | 最多显示**最近 100 条**，倒序（`at` 最新在前，同刻后写入在前）；标题计数与 tail 统计按全量 |
| 只读 | 行内**无按钮、不跳格、无可点元素**（不出现 `data-sgbh-treasure-goto` / `-markrob` / `-delete`） |
| 隐私 | 只出现掩码 id 与截断到 24 字的目标名，**不出现完整角色 id**；字段经 `esc` 转义 |
| 数据来源 | `AntiqueProto.treasureOpsHistoryOf('render')`（`13-treasure-antique.js:1052`；`30-antique-chat.js:1163` 导出），按 `at` 倒序 |
| 刷新 | 流水变化后调 `refreshTreasureOpsPanel(reason)` → `PanelQueries.renderCandidatesPanel()`（`autoSend` 的 `send`、`handlePitReply` 的 `reply`）；带重入保护，面板未注入时静默跳过；历史区因此**不是一次性快照** |
| 持久化 key | **`sgbh_treasure_ops_history_v1`**（`13-treasure-antique.js:1003`），`{ version: 1, entries: { [profileKey]: [record, …] } }` |
| 上限 / 分桶 | **per profile**（读不到档案落 `_` 兜底桶）、**跨本地日不清**、**每档案最多 300 条**（超出截最旧）、**只记 `help` / `rob`**（`reward` 不记）、只落掩码、`target` 截 24 字 |
| record 字段 | `date / at / time / action / idMask / target / x / y / gridX / gridY / fromSaved / savedVia / result (sent\|ok\|failed) / code / err` |
| 边界 | 不改宝藏候选区 / 品级筛选 / 倒计时 tick / 马车区；不发包、不写配置、不写新日志；**用户数据、不是配置**（§3.5 / §6） |

**钩子计数**：本轮 `docs/panel-ia-design.md` §6 计数 **24 → 25**（唯一新增 `data-sgbh-treasure-history-row`）。同一区段的 `data-sgbh-board-section` / `-section-title` / `-section-tail` / `-board-empty` 是候选区（`caravan` / `treasure`）**早已在用**的属性，不属新增、不进新增计数；`sgbh_treasure_ops_history_v1` / `sgbh_treasure_ops_v1` 是持久化键、`treasureOpsHistoryOf` / `treasureOpsHistorySummary` 是 JS 导出、`refreshTreasureOpsPanel` 是内部函数，都不是 DOM 钩子。

**旧键的处置**：当天流水 `sgbh_treasure_ops_v1`（§2.4 原第 7 行那套）**仍在内部保留**（写路径照常、上限 200 条、跨天清旧日、导出面 `treasureDailyOpsOf` / `treasureDailyOpsSummary` 保留），但**不再有界面读它**。

**验收**：AC-75（区块 / 标题 / tail / 空态 / 行格式 / 结果色 / 倒序 / 只读 / 隐私 / 唯一新钩子）、AC-76（刷新 / 最多 100 行与 `显示最近 100 / 共 N` / 全量统计 / 存储侧 T28 语义），见 §8.4；断言落点 `tests/test-core-ui.mjs` 的 `U-TH` 组与 `tests/test-treasure-wheel.mjs` 的 `T28` 组。

## 3 设置页：配置导入 / 导出

### 3.1 卡内控件与钩子

| 钩子 | 元素 | 行为 |
|---|---|---|
| `data-sgbh-config-io-card` | div | 卡片容器，标题「配置导入 / 导出」 |
| `data-sgbh-config-export` | button | 导出当前「配置对象」下拉所选档案（选默认模板则导出 `defaultProfile`） |
| `data-sgbh-config-import-file` | `input[type=file]`，`accept=".json,application/json"`（`display:none`） | 选文件后读文本并生成预览，不写配置 |
| `data-sgbh-config-import-pick` | button「选择导入文件」 | 调 `fileInput.click()`；代码既有钩子，本规格补登记 |
| `data-sgbh-config-import-preview` | div | 文件名 · 格式版本 · 导出于 · 来源档案（掩码）· 配置项数 · 操作 |
| `data-sgbh-config-import-mode` | `input[type=radio]` `value="merge"` / `"replace"` | 默认 merge |
| `data-sgbh-config-import-apply` | button | 执行导入；replace 先展开确认块 |
| `data-sgbh-config-import-confirm` / `-ok` / `-cancel` | div / button | replace 的内联确认块（默认关闭、切页自动收起） |
| `data-sgbh-config-import-result` | div | 成功「已导入 …」，失败「{中文原因}（{code}）」；envelope 带加星时末尾追加「· 加星：新增N 已有N 未在列表N 离盟N 无效N」 |

锁定态（`runtime.locked`，`wheelOnlyLocked` 是其子情形）：导出可用；`-import-pick` 按钮、`-import-file` 与 `-import-mode` 两枚单选可用，选文件后照常解析并刷新 `-import-preview`（只读，不写 `runtime.config`、不落盘）；`-import-apply` 与 `-import-confirm-ok` 禁用且 `title` 含「已锁定」，`-import-confirm-cancel` 可用；`applyImport()` 入口再判一次 `runtime.locked` 兜底（AC-43 / AC-58）。锁定态 `title` 按 `docs/feature-spec.md` §2.7 的规则（QP-07，**0.2.118 复验后收窄**）：写操作控件 `title`「已锁定，无法{动作}」（本卡为「已锁定，无法导入」）；其余已实现锁定文案（锁定横幅、行内按钮 `title="已锁定"`、调试区「锁定」行等）为登记例外，清单见该节。

### 3.2 文件格式（envelope）

单个 JSON 文件、单个档案，UTF-8、上限 1 MiB：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `kind` | string | 是 | 固定 `sgbh-config` |
| `schema` | number | 是 | 只接受**恰好等于 1 的 number**；`0`、负数、小数、字符串 `'1'`、缺失、`> 1` 一律 `E_SCHEMA_UNSUPPORTED`（不向前兼容，也不把 `< 1` 当旧版） |
| `scriptVersion` | string | 是 | 导出时的脚本版本 |
| `exportedAt` | number | 是 | 毫秒时间戳 |
| `profileKey` | string | 否 | 来源档案的角色 ID（仅预览展示，导入时永不作为目标） |
| `profileLabel` | string | 否 | 掩码文案，导入时不信任 |
| `isDefault` | boolean | 是 | 来源是否为默认模板 |
| `config` | object | 是 | 档案配置对象，形状等于 `normalizeProfile()` 的输入 |
| `rallyStars` | array | 否 | 本地加星名单 `[{ roleId: 5–20 位数字, name: 截断 32 字 }]`（导出始终带，可为 `[]`）；非数组 → `E_STARS`；非法 roleId 条目被忽略 |

`config` 只承载**单个档案**的配置对象。全局键（`logLevel`、`bindings`、`profiles`、`defaultProfile`、`netLatency`、`quickGather`）**不进 envelope**，导入也永不写它们（AC-26 / AC-52 / AC-53）。`rallyStars` 是游戏侧加星快照（不是 profile 配置），随 envelope 一起导出，语义见 §3.7。

导出复用 `10-core.js` 的 `Blob` + `URL.createObjectURL` + `<a download>` + `Scheduler.after` 500ms 清理写法，文件名 `sgbh-helper-config-{yyyyMMdd-HHmmss}.json`。逻辑拆两层：纯函数 `ConfigIO.buildEnvelope()` 生成字符串，下载是副作用；缺 `Blob` / `URL` 时只记 WARN 不抛错。建议新切片 `17-config-io.js`（纯逻辑，无 DOM），UI 卡放在 `61-ui-settings.js`。

### 3.3 合并 / 替换策略

目标恒为 UI 当前所选「配置对象」（`profileSelect.value`，`__default__` 即 `defaultProfile`）；不新增、不删除档案键，不改变下拉选择，不触碰任何全局键。

- 入口一律先 `normalizeProfile(envelope.config)`，不信任文件内任何原始值。
- **merge（默认）**：对象按键递归合并，数组与标量整体替换（导入值优先），导入缺失的键保留本地值；合并后再走 `npcSharedPresetIdsOf()` 统一出征队列，并对结果再跑一次 `normalizeProfile()`。
- **merge 的唯一并集例外**：`mobHunt.presetIds` / `campRaid.presetIds` 不走「整体替换」，而是两者取并集（仓库既有语义，`11-config.js:100（0.2.118 宝藏操作流水轮校准）` `npcSharedPresetIdsOf`：campRaid 为源、mobHunt 并入，上限 50），且结果必须是**同一数组引用**（AC-51）。
- **replace**：以规范化结果整体替换所选档案（语义同「恢复本档案默认」后合并），必须经内联确认块；替换默认模板时同时写 `config.defaultProfile`。
- 写入路径：写回 `runtime.config` 对应档案 → 调一次 `saveConfig()` → 刷新设置页控件与结果行。
- **加星（`rallyStars`）不受 merge / replace 影响**：导入时独立按并集合并应用（见 §3.7）；replace 不删除本地已有加星。
- **已废弃键在归一化时丢弃**：`caravan.topN` 已移除（马车候选不设数量上限，见 §5.7 / §9）。文件或本地旧存档里带 `caravan.topN` 时，`normalizeProfile()` 只认 `caravan.enabled`，该键**不读、不写回**（归一化后与当前档案相同即按 §3.4 的 `E_NOOP` 不写配置）。

### 3.4 错误码

任何非成功路径**都不写配置**（`runtime.config` 与持久化值均不变）：

| code | 触发条件 | 文案（前缀） |
|---|---|---|
| `E_EMPTY` | 未选文件或文本为空 | 未选择文件或文件为空 |
| `E_TOO_LARGE` | 文本 > 1 MiB | 文件过大（上限 1 MiB） |
| `E_READ_FAILED` | 读取文件失败 / 无读取 API | 文件读取失败 |
| `E_PARSE` | `JSON.parse` 抛错 | 不是合法的 JSON |
| `E_KIND` | `kind !== 'sgbh-config'` | 不是 sgbh-helper 配置导出文件 |
| `E_SCHEMA_UNSUPPORTED` | `schema` 不是恰好等于 1 的 number（含缺失、`0`、负数、小数、字符串、`> 1`） | 配置版本不支持 |
| `E_CONFIG_MISSING` | `config` 不是对象 | 缺少 config 对象 |
| `E_STARS` | `rallyStars` 存在但不是数组 | 加星列表无效 |
| `E_NOOP` | 规范化后与当前档案完全相同且没有要新增的加星 | 无变化，未写入（WARN，不写配置） |

成功码：`OK_MERGE` / `OK_REPLACE`。

### 3.5 隐私边界

- 导出只含所选档案的配置对象与 §3.2 元数据；**不含**日志缓冲、候选缓存、地图登记、当日计数、其他档案（`config.profiles` 其余键）、全局 `bindings` / `logLevel` / `netLatency` / `quickGather`、Cookie / token / 账号名 / 聊天内容。
- 文件内 `profileKey` 是角色 ID 明文（与本地存储同源），UI 与日志一律用 `IdentityGate.maskPlayerId()` 掩码，并在预览行提示不要公开分享。
- 导入只写 `CONFIG_KEY` 一个持久化键（一次 `saveConfig()`），不写 `sgbh_treasure_*` / `sgbh_rally_*` / `sgbh_map_registry_v1` 等其他键。
- **`sgbh_treasure_ops_v1` 是用户数据、不是配置**（0.2.118 新增，当日帮助 / 抢劫流水，落点见 §2.4 / §6）：它是「角色做过什么」的当天记录，形状 `{ version: 1, entries: { [profileId]: { date, ops } } }`，不进 `runtime.config`、不进 `normalizeConfig()` / `normalizeProfile()`、不进配置 envelope（`buildEnvelope()` 只读所选档案的配置对象，导出不读该键），导入也永不写它。AC-27 的「现有 9 个 `sgbh_*` 键」枚举是可扩的禁止表（那些键名不得出现在导出文本里），本轮不扩表 —— 导出文本本来就不含该键的任何内容（该键只在 `sgbh_treasure_ops_v1` 名下按档案 + 本地日落盘）。**0.2.119 起该键不再有界面读它**（原调试行已删），写路径保留在内部。
- **`sgbh_treasure_ops_history_v1` 同样是用户数据、不是配置**（0.2.119 新增，宝藏页「宝藏历史记录」的数据源，落点 §2.9 / §6）：形状 `{ version: 1, entries: { [profileKey]: [record, …] } }`，per profile、跨天不清、每档案 300 条、只记 `help` / `rob`、**只落掩码**（`idMask`）与**截断到 24 字的目标名**（`target`），绝不落完整角色 ID。不进 `runtime.config`、不进 `normalizeConfig()` / `normalizeProfile()`、不进配置 envelope、导出不读、导入不写；导入仍只写 `CONFIG_KEY` 一个键（`saveConfig()`）。AC-27 的禁止表口径不变（本轮不扩表，导出文本不含该键任何内容）。

### 3.6 日志

统一 tag `config/io`：

| 时机 | 级别 | 字段 |
|---|---|---|
| 导出成功 | INFO | `op:'export'`、`schema`、`isDefault`、`profile`（掩码）、`keys`、`stars`（加星人数）、`bytes` |
| 导入成功 | INFO | `op:'import'`、`mode`、`schema`、`profile`（掩码）、`fromProfile`（掩码）、`changedKeys`、`skipped`、`cfgChanged`、`star`（null 或 `{applied,existed,missing,rosterSkipped,invalid}`） |
| 导入被拒 / 无变化 | WARN | `op:'import'`、`code`、`mode`、`bytes` |

日志不写文件内容、不写明文角色 ID。

### 3.7 本地加星随配置 envelope 导出 / 导入（`rallyStars`）

加星数据由游戏持有（实时 `massDatas[].collectTime > 0` 与游戏 Storage 键 `<ownRoleId>_alliance_war_collect<roleId>`），不在 profile 配置里；官方也没有「按 roleId 加星」的协议，只有条目方法 `AllianceWarMassData.setCollectTime(ms)`（`_uiAllianceWarItem*` 的 `onClickCollect` 遍历 `AllianceWarProxy.Instance.massDatas` 时调用，内部写 Storage 并 `trigger(ON_GC_ALLIANCEWAR_UPDATE)`）。**没有单独的加星导出 / 导入 UI**：加星随配置 envelope 的 `rallyStars` 一并导出与导入。

- **导出**：`导出` 按钮生成 `sgbh-helper-config-{yyyyMMdd-HHmmss}.json`，`rallyStars` 来自 `SearchSession.rallyFollowStarExport().list`（`[{roleId,name}]`，name 截断 32 字，非法 roleId 不导出；无加星时是 `[]`）。文件名/元数据同 §3.2。
- **导入（并集合并，不删除本地加星、不覆盖已有 `collectTime`）**：解析 envelope 时 `rallyStars` 非数组 → `E_STARS`；合法 roleId 收进 `starIds`。预览行在 `rallyStars` 非空时追加「· 加星 N 人」。点「导入」（或 replace 确认后）时，除配置写入外，还调用 `SearchSession._rallyStarApplyIds(starIds)`：逐个 roleId — 非法/重复 → `invalid`；同盟名单已知且不在盟 → `rosterSkipped`（不查列表）；`massDatas` 里无同 `attacker.roleId` 条目 → `missing`；条目 `collectTime > 0` → `existed`；命中则调 `entry.setCollectTime(CommonData.serverCurrTime)`（读不到才回退 `Date.now()`）并计 `applied`。
- **不直接写游戏 Storage**（键由游戏自己的 `setCollectTime` 写）；helper 不落任何额外本地持久化键。
- **配置无变化但加星有新增**：不算 `E_NOOP`，按成功处理，结果行「配置无变化 · 加星：新增N …」；配置与加星都无变化才 `E_NOOP`。
- **锁定态**：`-import-apply` 保持禁用（加星随导入一起被挡）；预览只读照常。
- 结果行在配置导入成功后末尾追加「· 加星：新增N 已有N 未在列表N 离盟N 无效N」。

## 4 总览页：一键采集（quick-gather）

### 4.1 官方行为基线（静态确认，直接采用，不再猜测）

官方按钮在 `UiMapSearch` 面板，逻辑在 `ui_map_search.ts` 的 `quickGatherRes` / `checkQuickGatherCondition` / `onSearchResult` / `onQuickGatherMapUpdate` / `finishQuickGather`：

1. `checkQuickGatherCondition`：a) 当前 `GATHER_NEW_RES` 类行军队列数 < 4，否则提示 `QuickGather06` 并结束；b) 行军队列数 < `MAX_ARMY_NUM`（`PsIntProperty`），否则结束；c) 主城兵力至少一个 `count > 0`，否则提示 `QuickGather05` 并结束。
2. 资源类型按 `[PsCurrency.FOOD, WOOD, WATER, IRON]` 顺序轮询，跳过已有同类型采集队列。
3. 搜索：`new sg.CgMapSearch`，`type = PsSearchType.New_Res(5)`，`id = 资源类型字符串`，`level = 用户选的等级`（滑块 `lab_select_num`），`unMinedOnly = 勾选项`；上次搜索参数会被复用（`lastSearch`）。
4. 收到结果后跳坐标，用 `NewResRefresh`（由 id 得 type）与 `ResInfo.resCarry` 计算可携带量，按 `getResCollectDefaultAllocation` / `getSoldierFormation` 自动分配兵种（按 carry 排序，容量优先，不足再按等级补）。
5. 出征：`new sg.CgArmySetout`，`setoutType = PsArmyType.GATHER_NEW_RES`，`nodeType = PsMapNodeType.NEW_RES`，`x/y` 为目标格，`heroes`、`soldiers` 由上面分配得出，`isTrusteeship = false`，`serverType` = 当前战斗场景对应值。
6. 之后监听 `REFRESH_VISIBLE_DATA`，确认格子被自己占据（`uid === nodeId`）视为成功，并带 3 秒超时（`onQuickGatherTimeout`）收尾。
7. 官方依赖月卡 `hasAutoHunt`，没有则弹 `QuickGather03` 购买确认。

**我们的差异**：不检查月卡、不弹购买确认（与 `40-mobcamp-core.js` 里「不用游戏内置 AUTO_HUNTING（会员限定）」同一立场）；**不复刻常数 4 与 `MAX_ARMY_NUM`**，队列真源统一为仓库既有的 `rallyMarchQueueOf()`（`51-session-preset-cap.js:1379` 函数定义（0.2.118 校准），内部用 `intPropertyOf('MAX_ARMY_NUM')` 与 `PsIntProperty`，对外经 `SearchSession._rallyMarchQueueOf` 暴露于 `53-session-launch-sweep.js:1933（0.2.118 宝藏操作流水轮校准）`，0.2.118 校准）。

### 4.2 配置项：放全局，不放 profile

`runtime.config.quickGather`（全局，与 `netLatency` 平级，`normalizeConfig()` 归一化，不进 `normalizeProfile()`）：

| 键 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `enabled` | boolean | `false` | **已移除门禁的私有历史字段**（用户 2026-12-24 真机要求取消开关，见 §9 变更记录 / 设计 §5.6 O-1）：配置里保留该键只为不破旧存档，UI 不读不写、归一化补默认值，**不再作门禁、不再决定状态行** |
| `resLevel` | number | `1` | 搜索等级（对应官方 `lab_select_num`），夹到 `1..资源等级上限`（官方公式 7 / 8 / 9，见 §4.3） |
| `unMinedOnly` | boolean | `true` | 只搜未开采（对应官方勾选项） |
| `resOrder` | string[] | `['FOOD','WOOD','WATER','IRON']` | 轮询顺序，不暴露 UI |
| `pollMs` | number | `3000` | 两次出征的最小间隔 |
| `searchGapMs` | number | `1500` | 同一参数两次搜索的最小间隔 |
| `searchCacheTtlMs` | number | `10000` | `lastSearch` 参数复用缓存 TTL |
| `searchTimeoutMs` | number | `5000` | 等搜索结果上限 |
| `confirmTimeoutMs` | number | `3000` | 等 `REFRESH_VISIBLE_DATA` 确认上限（官方 3s） |
| `rejectCooldownMs` | number | `60000` | 服务端拒绝后的冷却 |
| `maxPerRun` | `number\|null` | `null` | 本次最多派出路数；`null` = 取当时 `remain`（不写死任何上限） |

**为什么放全局而不是 profile**：1) 它与 `netLatency` 同属面板级偏好 / 动作开关，不是角色档案数据（档案承载的是兵种、预设、宝藏策略这类跟角色绑定的东西）；2) 档案配置会被导出、导入、分享，把动作类开关放进档案等于允许「导入别人的配置就把发兵打开」，而全局键不进 envelope（§3.2、AC-53），这个风险从结构上消失；3) envelope 的语义是「一个档案的配置」，塞全局键会让 replace 语义不可判定（AC-38 要求等于 `normalizeProfile(config)`）。**已定（QP-03，按 §9 变更记录改口径）**：本域仍是全局键，切档案不改变参数；不新增按档案开关；**卡内已无启用开关与确认块**（用户 2026-12-24 真机要求，替代 R-21-4），发包本来就只在人工点「开始采集」时发生，因此不再有「先开开关」这一前置。

### 4.3 控件与钩子

行 `data-sgbh-quick-gather-card`（标题「一键采集」），位于 `auto-card` 内 `summon-cand-card` 之后（总览最后一张卡内最后一行）。行内控件自上而下：行头「一键采集」+ `-toggle` → 资源等级行 → 「只要未开采」→ `-state`（**无启用开关、无开启确认块**，见 §9 变更记录 / 设计 §5.6 O-1）：

| 钩子 | 元素 | 行为 |
|---|---|---|
| `data-sgbh-quick-gather-level` | `input[type=range]` `min=1` `max=资源等级上限` `step=1` | 写 `resLevel`；上限按官方 `UiMapSearch` 公式派生（非 K 服 7 / K 服 8 / K 服且 ZF 赛季 ≥3 为 9），`resLevel` 超过 max 时 clamp 到 max 再写回 |
| `data-sgbh-quick-gather-level-value` | span | 显示当前等级（`Lv{n}`） |
| `data-sgbh-quick-gather-unmined` | `input[type=checkbox]` | 写 `unMinedOnly` |
| `data-sgbh-quick-gather-toggle` | button | 静止「开始采集」/ 运行中「停止」；**点击直接开始或停止本轮**（停止不确认、不写任何配置） |
| `data-sgbh-quick-gather-state` | div | 一行状态：锁定态逐字 `已锁定 · 仅可查看`，其余一律取 `QuickGather.stateText()` —— 空闲 `空闲 · {资源} Lv{等级} · 余 {n} 队 · 上次 {结果码}`（示例 `空闲 · 食物 Lv12 · 余 2 队 · 上次 成功`；缺失段省略、全缺仅「空闲」、不写「未知」；「上次」缺省不写该段）/ 各错误终态按 `{textOf(code)} · 已派 {k} 路 · 上次 {code}` / 运行中按**复合模板** `{阶段} · {资源} Lv{等级} · 已派 {k} 路 · 余 {n} 队 · 上次 {结果码}`（阶段词表 6 个，**缺字段省略、不写「未知」**；QP-02，见 `docs/feature-spec.md` §3.14.6、AC-64）。**无「未开启」态**（`quickGather.enabled` 不再是门禁，见 §9 变更记录）。**active / 空闲边界**：空闲行仅在 `active=false`（尚未开始或已停止）使用；`active=true` 的任一窗口（含退避 / 重试等待、无阶段词）一律走运行态复合模板，阶段词缺省回落 `等待搜索结果`，不输出空闲行 |
| ~~`data-sgbh-net-latency-off`~~（**已删**：网络延时并入当前数据卡后由 `data-sgbh-net-latency` 同一格写关闭文案） | — | 关闭态文案改为 `data-sgbh-net-latency` 文本「网络延时 已关闭（设置 → 网络延时）」 |
| `data-sgbh-rally-monitor-head`（**集结监控卡**的钩子，落点见 §2.7 G；在此登记以便钩子清单一处可查） | div（卡的第一个子节点） | header 行：`display:flex; align-items:center; flex-wrap:wrap; gap:8px`，**同一容器**恰 3 个子节点 —— 标题「集结监控」（`margin:0`、`flex:0 0 auto`）+ `data-sgbh-session-btn="rally"` 开始/停止按钮（`flex:0 0 auto`）+ `data-sgbh-rally-queue` 队列读数（外层容器 `flex:1 1 auto; min-width:0`）；**窄屏 320px 由队列读数折行**（`flex-wrap:wrap`）不溢出；`data-sgbh-rally-ally-info`（盟友发起行）与 `data-sgbh-rally-monitor-switches`（四类开关 2×2）仍在 header 下方（AC-66） |
| `data-sgbh-caravan-remain`（**马车候选倒计时节点**，1.0.11；与 `data-sgbh-treasure-remain` 同样的 `data-finish-ms` 口径，共用 `ui.treasure-remain-tick`） | `span`（马车卡数值行） | 文本 `剩 HH:MM:SS` / `已到期`；`data-finish-ms` 为结束毫秒 |
| `data-sgbh-treasure-remain`（**宝藏候选 time 行的倒计时节点**，落点见 §2.8；在此登记以便钩子清单一处可查） | `span`（`stateKey === 'time'` 行的副信息段） | 文本 `剩 HH:MM:SS` / `已到期`（`treasureRemainLabelOf`）；每秒由 `ui.treasure-remain-tick`（L 级 1000ms）只改该节点 `textContent`，不重渲染整表；`claim` / `over` 行不渲染本节点；面板关闭或无本节点时 tick 空转（AC-68～AC-70） |
| `data-finish-ms`（**数据属性，不是钩子、不进 §6 计数**；与 `data-sgbh-treasure-remain` 同节点，在本表登记以便一处可查） | 属性（值 = 绝对结束毫秒，`finishTime` 等字段解析结果） | 供每秒 tick 用同一绝对结束时刻重算（`Math.ceil((finishMs − nowMs) / 1000)`）；字段本身是秒数时不写该属性；`claim` / `over` 行不写；缺失 / 非法的节点保持渲染时文本不动（AC-68 / AC-70） |
| `data-sgbh-debug-sched-toggle`（**调试页「调试」分区的「调度任务详情」折叠标题行**，落点见 §2.4；在此登记以便钩子清单一处可查） | `div`（`role="button"`、`tabindex="0"`、`aria-expanded`、class 含 `cursor-pointer`） | 位于 `[data-sgbh-debug-body]` 之后、「当前状态」子标题之前；文案 `▸/▾ 调度任务详情（N）`，有 urgent 时 `（N · urgent M）`（N = `Scheduler.list().length`，M = urgent 条数）；click 或 keydown `Enter` / `Space` 切换展开（`aria-expanded` 同步）；2s 刷新只更新计数与 `aria-expanded`（AC-71～AC-73） |
| `data-sgbh-debug-sched-body`（**调度任务详情的折叠体**，与上一枚成对） | `div` | 默认 `display:none` 且 0 子节点（折叠不建行）；展开 `display:block` + `max-height:220px; overflow-y:auto`；每任务一行两列（id 列 `w-36` + 详情串，字段顺序见 §2.4），空态一行「当前没有调度任务」；折叠时既不清空也不更新既有行（AC-72 / AC-73） |
| `data-sgbh-debug-compare`（**调试页「重算对比」小节的容器**，落点见 §2.4；在此登记以便钩子清单一处可查） | `div` | 位于 `[data-sgbh-debug-state]` 之后、`[data-sgbh-logbox]` 之前；纯只读、不折叠、不滚动、无按钮；行序 `累计` / `最近` / `最近失配` / ≤8 行 kind 明细 / 可选 `其余`（≤12 行，行与子节点不带钩子）；2s `refreshDebugView()` 按签名复用节点刷新，数据只经 `CaravanProto._serverCompare.view()` 读内存（不读 storage）；无清空按钮（清空统计只有 `ServerCompare.reset()`）；规格 §9.1 / AC-22～AC-27 |

**钩子清单计数（`docs/panel-ia-design.md` §6）20 → 21**：本条（`data-sgbh-rally-monitor-head`）为第 21 枚。§2.7 H（加星名单登录清理）**不新增钩子**（只写日志 `rally/follow-star-clean`）。

**钩子清单计数（`docs/panel-ia-design.md` §6）21 → 22**：§2.8 的 `data-sgbh-treasure-remain` 为第 22 枚；同节点的 `data-finish-ms` 是数据属性、`ui.treasure-remain-tick` 是 Scheduler 任务 id，**两者都不是钩子、不进计数**。

**钩子清单计数（`docs/panel-ia-design.md` §6）22 → 24**：§2.4 的「调度任务详情」折叠项新增两枚 —— `data-sgbh-debug-sched-toggle`（第 23 枚）与 `data-sgbh-debug-sched-body`（第 24 枚）。`Scheduler.list()` / `Scheduler.stats()` 是 JS 接口、`_schedExpanded` 是闭包视图态，**都不是钩子、不进计数**；既有 `data-sgbh-debug-section-toggle` 仍然不存在（AC-59 继续成立）。

**钩子清单计数（`docs/panel-ia-design.md` §6）24 → 25**：§2.9 的「宝藏历史记录」区新增一枚 —— `data-sgbh-treasure-history-row`（第 25 枚）。同一区段的 `data-sgbh-board-section` / `-section-title` / `-section-tail` / `-board-empty` 是候选区早已在用的属性、不属新增；**0.2.119 删除的 `data-sgbh-debug-al-title` / `data-sgbh-debug-al-list` 从未在该计数内**（既有未登记节点），删除不改变计数。

**钩子清单计数（`docs/panel-ia-design.md` §6）25 → 26**：§2.4 的「重算对比」小节新增 1 枚（`data-sgbh-debug-compare`，第 26 枚）；该小节的静态子标题不挂钩子、行不带钩子、`ServerCompare.view()` 是 JS 导出、`sgbh_compare_stats_v1` 是持久化键，**都不是 DOM 钩子、不进计数**。存储键不进钩子清单（存档键见 `docs/feature-spec.md` §3.12）。

**门禁与交互（AC-60，按 §9 变更记录改口径）**：`-toggle.disabled = locked || 协议缺失`；`-toggle.title` 取值固定三档 —— 锁定 → `'已锁定，无法采集'`；否则协议缺失 → `'游戏功能暂未就绪，无法采集'`（缺失类名只进日志）；否则 `''`（**没有「未开启」这一档**）。滑块与「只要未开采」恒可编辑（只写下次运行的预置，不发包，锁定与协议缺失都不禁用）。锁定变化经 `61-ui-settings.js` 的 `refreshSettingsControls()` 末尾调 `_overviewCards.refreshQuickGather()` 同步。旧 R-21-4 的 `-enable` / `-confirm` / `-ok` / `-cancel` 四枚钩子与「开启需一次内联确认」已删除，切页收起里针对 `[data-sgbh-quick-gather-confirm]` 的选择器一并移除。

**资源等级上限**：按官方 `UiMapSearch` 公式派生 —— 非 K 服 **7**、K 服 **8**、K 服且 ZF 赛季 ≥3 为 **9**；读 `SeasonMgr.instance.getIsInKServer()` 与 `ZFSeasonMgr.instance.getCurZFSeasonId()`，**读不到 K 状态按 7，K 服读不到赛季按 8**（因此 `max` 恒为 7 / 8 / 9，`-level` 恒可用、**不再有 `max=1` / 禁用 / `title`「等级上限未知」分支**）。取值集中在 `QuickGather.levelLimitOf()` 一处（返回 `{ max, via }`，测试可替换），`resLevel` 超过 `max` 时 clamp（AC-63）。`[data-sgbh-quick-gather-level-value]` 文本写 `Lv{n}`（AC-64）。

### 4.4 会发送的消息（只读边界）

| 包 | msgKey | 字段 |
|---|---|---|
| `CgMapSearch` | 313 | `type = PsSearchType.New_Res(5)`、`id = 资源类型字符串`、`level = resLevel`、`unMinedOnly = unMinedOnly` |
| `CgArmySetout` | 411 | `setoutType = PsArmyType.GATHER_NEW_RES`、`nodeType = PsMapNodeType.NEW_RES`、`x`、`y`、`heroes`、`soldiers`、`isTrusteeship = false`、`serverType = mobServerTypeOf()` |

不发送：`CgMapSearchInfo`、任何聊天 / 集结 / 宝藏包、任何伪造的 `Gc*`。除这两个包外不修改任何游戏对象（不写回 `armyDatas`、不改相机，跳坐标沿用 `mapJump.toGrid` 与既有相机抑制写法）。

### 4.5 轮询与节流

- 运行期由 Scheduler 任务 `quickGather.tick`（level `L`，`intervalMs = pollMs`）驱动，**只在运行时注册**，停止时 `Scheduler.remove('quickGather.tick')`（不常驻，不新增常开定时器）。
- 一次 tick 的状态机 `check → pickRes → search → waitResult → allocate → setout → confirm`，同一时刻只跟一个目标，不并发。
- 资源轮询（QG-OFFICIAL4 / QG-TEAM-CALC 现行口径）：按 `PsCurrency.FOOD/WOOD/WATER/IRON` 取第一个未被占用的类型；占用 = 当前 `armyDatas` 中 `armyType === GATHER_NEW_RES`（经 `resMetaId → CfgNewResRefresh.type → PsCurrency` 解析）或本轮 `run.sentRes` 已派出的类型（多重集差额，已反映不重复计）；有效采集队达到 **4 支**（`GATHER_NEW_RES`）即正常结束 `E_ALL_GATHERING`；具体分配/净额/容量/等级/队列规则见 `docs/feature-spec.md` §3.14.6。
- 搜索节流：参数（`resType, level, unMinedOnly`）与上次相同且未过 `searchCacheTtlMs` → 复用结果（`lastSearch` 语义），不再发 `CgMapSearch`；参数不同则距上次发包 ≥ `searchGapMs`。
- 出征节流：两次 `CgArmySetout` 间隔 ≥ `pollMs`；同一目标最多一次。

### 4.6 失败与降级

> 状态行口径（QP-02，0.2.118 复验统一）：错误终态行为 `{textOf(code)} · 已派 {k} 路 · 上次 {code}`（`已派` 与 `上次` 两段恒在、`上次` 恒为末段；**错误终态行不写余队段**——`已派 {k} 路` 紧跟 `上次 {code}`，实现 `errorStateText()` 恒不输出 `余 {n} 队`）；`E_SETOUT_REJECTED` 只写逐字「出征被拒绝 · 冷却中」、**不拼尾段**，且**仅冷却期出现**（`tick` 在冷却结束时清 `lastCode`，冷却后不再显示该行）。词表逐字：`E_QUEUE_FULL`=行军队列已满、`E_NO_TARGET`=没有找到符合要求的资源点、`E_PROTO`=功能暂不可用、`E_CONFIRM_TIMEOUT`=等待确认超时。
>
> QP-02 例外说明：`E_QUEUE_UNKNOWN`（队列上限未知，暂停）与 `E_NO_CARRY`（目标可携带量未知）是 code 的固定文案，自带「未知」二字**不违反** QP-02「缺字段不省略 / 不写未知」——QP-02 只约束动态字段拼接。
>
> **0.2.118 清理轮补充（② 继续有效；① 已被 §9 变更记录取代）**：①**未开启优先已作废** —— 用户 2026-12-24 真机要求取消开关与 `enabled` 门禁，`-state` 在锁定之外一律取 `QuickGather.stateText()`，**没有「未开启」这一类状态行**，也不再按 `enabled !== true` 恒写固定行；②**重试 / 退避不计入「上次」段** —— `E_TARGET_GONE` / `E_NO_CARRY` 这类「本轮还会继续」的失败码只写 `lastMissCode`、不写 `lastCode`，运行中与退避等待时状态行不出现「上次 {code}」段，只有落成终态才按终态行规则显示。完整表见 `docs/panel-ia-design.md` §3.1，词表出处见 `docs/feature-spec.md` §3.14.6。

| 情形 | code | 行为 |
|---|---|---|
| `remain <= 0`（`rallyMarchQueueOf()`） | `E_QUEUE_FULL` | 不发送，状态行 `行军队列已满 · 已派 {k} 路`，停止 |
| `limit` / `used` 读不到 | `E_QUEUE_UNKNOWN` | 不发送，状态行 `无法确认行军队列，已暂停 · 已派 {k} 路`，**停止 + WARN**（`wait` 路径改为 `stop('E_QUEUE_UNKNOWN')`，本轮终止不再重试） |
| 主城兵力全 0 | `E_NO_SOLDIER` | 不发送，状态行 `主城没有可出征兵力 · 已派 {k} 路` |
| 有效采集队达到 4 支（`GATHER_NEW_RES`） | `E_ALL_GATHERING` | 不发送，状态行 `四种资源都已在采集 · 已派 {k} 路`（正常终态，不附「上次」段；不写 WARN） |
| 可用武将 0 人（已派 + 行军中的均排除后） | `E_NO_TEAM` | 不发送，状态行 `没有足够的可用队伍 · 已派 {k} 路`（本地停止，游戏不会弹「没足够的队伍」） |
| 缺 `CgMapSearch` / `CgArmySetout` / `PsSearchType.New_Res` / `PsArmyType.GATHER_NEW_RES` / `PsMapNodeType.NEW_RES` | `E_PROTO` | 不发送，状态行 `功能暂不可用 · 已派 {k} 路`，按钮禁用 + `title` 给用户可读提示（「游戏功能暂未就绪，无法采集」） |
| 搜索结果为空或超时 | `E_NO_TARGET` | 立即换下一个资源类型重试（不冷却、不原地重试同一类型，仍受 `searchGapMs` 与队列上限约束）；四种类型都试过仍无结果 → 停止本轮，状态行 `没有找到符合要求的资源点 · 已派 {k} 路` |
| `resCarry` 读不到 | `E_NO_CARRY` | 不发送，状态行 `未获取到目标可携带量 · 已派 {k} 路`，WARN |
| 目标被别人占据 / 已采空 | `E_TARGET_GONE` | 跳过，换下一个；落成终态时状态行 `目标已被占据或采空 · 已派 {k} 路` |
| 出征被服务端拒绝 | `E_SETOUT_REJECTED` | **立即结束本轮**（不重发同一目标），进入 `rejectCooldownMs`（默认 60000ms）冷却：**冷却期内不发起搜索、不出征**；冷却结束后下一轮从**下一个资源类型**开始；状态行逐字「出征被拒绝 · 冷却中」（不拼尾段，**仅冷却期出现**；QP-08，见 `docs/feature-spec.md` §3.14.5）。只认 `setoutType = GATHER_NEW_RES`(35) 的 417 回包，其余广播写 `quickgather/reply-ignored` 并放行、**不落本 code**（见 `docs/feature-spec.md` §3.14.3） |
| `confirmTimeoutMs` 内无确认 | `E_CONFIRM_TIMEOUT` | 停止本轮，不重发，状态行 `等待确认超时 · 已派 {k} 路` |
| 锁定 / 未解锁 | `E_LOCKED` | `-toggle` 禁用 + `title` 逐字「已锁定，无法采集」（卡内已无启用开关，见 §9 变更记录）；状态行 `已锁定 · 仅可查看`（逐字，不拼尾段） |

### 4.7 日志

| tag | 时机 | 字段 |
|---|---|---|
| `quickgather/run` | 开始 / 结束 / 降级 | 开始：`resType`、`level`、`unMinedOnly`、`queueUsed`、`queueLimit`、`queueRemain`、`queueVia`；结束：`code`、`sent`、`skipped`、`elapsedMs` |
| `quickgather/search` | 每次搜索（含缓存命中） | `resType`、`level`、`unMinedOnly`、`cacheHit`、`ms`、`nodes`、`ok` |
| `quickgather/alloc` | 分配完成 | `nodeId`（掩码）、`carry`、`soldierTotal`、`soldierKinds`、`heroes`、`via` |
| `quickgather/send` | 每次出征 + 确认结果 | `nodeId`（掩码）、`x`、`y`、`setoutType`、`nodeType`、`ok`、`waitedMs`、`uidMatched`、`err` |

级别：开始 / 成功 INFO，降级与被拒 WARN；同一 code 用既有 `logThrottled` 做 10s 节流。不写明文角色 ID、不写完整包体。

## 5 验收标准（每条即一条断言）

### 5.1 面板 IA

| 编号 | 断言 |
|---|---|
| AC-01 | 可见页签的 `data-sgbh-tab-btn` 序列 `join(',') === 'candidates,caravan,treasure,rally,settings,logs'`。 |
| AC-02 | 可见页签的 `textContent` 序列 `join(',') === '总览,马车,宝藏,集结,设置,调试'`（**0.2.119 修订**：第 6 枚页签由旧显示名「日志」改名「调试」，页 id 仍 `logs`、`debug` 别名不变，见 §2.1 / §9；断言落点 `tests/test-core-ui.mjs` 的 `U-A2` 页面签文案）。 |
| AC-03 | `findByAttr('data-sgbh-tab-btn').filter(display==='none')` 的 id 序列 === `'bind'`。 |
| AC-04 | `findByAttr('data-sgbh-tab-page')` 的取值集合不含 `debug`，且含 `candidates,caravan,treasure,rally,settings,logs,bind`。 |
| AC-05 | `switchTab('debug')` 后 `pageOf('logs').style.display === 'block'`，其余顶层页为 `none`。 |
| AC-06 | `switchTab('overview')` 后 `pageOf('candidates').style.display === 'block'`。 |
| AC-07 | `switchTab('nope')` 后当前页不变，且 `findLogs('ui/tab')` 长度为 1。 |
| AC-08 | `findByAttr('data-sgbh-map-car-list').length === 1`，且其祖先链含 `[data-sgbh-tab-page="caravan"]`、不含 `[data-sgbh-result-session]`。 |
| AC-09 | `findByAttr('data-sgbh-map-tre-list').length === 1`，且其祖先链含 `[data-sgbh-tab-page="treasure"]`、不含 `[data-sgbh-result-session]`。 |
| AC-10 | `findByAttr('data-sgbh-map-list-tab').length === 0`。 |
| AC-11 | `runtime.panels.mapCarListEl === findByAttr('data-sgbh-map-car-list')[0]`（迁移后引用仍有效）。 |
| AC-12 | 总览页子节点钩子序列 === `cand-head,login-cache,rally-monitor,result-session,auto-card`（5 项；`cand-head` 下标 0、`login-cache` 下标 1；关注发起人 `follow-card` 是 `login-cache` 的子节点、不在此序列；网络延时压缩行 `data-sgbh-net-latency` 在 `login-cache-detail` 内；`auto-card` 内四行顺序 `mob-card,camp-card,summon-cand-card,quick-gather-card`）。 |
| AC-13 | `[data-sgbh-map-list-pane="caravan"]` 是 `[data-sgbh-tab-page="caravan"]` 的后代，且其 `textContent` 不含「筛选」。 |
| AC-14 | 宝藏页内 `findByAttr('data-sgbh-map-tre-quality').length === 2`，且两枚 checkbox 与 `map-tre-list` 同属该页。 |
| AC-15 | 切到 `caravan` 后 `PanelQueries.renderCandidatesPanel` 的调用计数增加 1。 |
| AC-16 | `logbox` 与 `debug-body` 同属 `[data-sgbh-tab-page="logs"]`，且 `logbox` 是调试页最后一个子节点（文档序：工具栏 → 调试分区 → 日志框；§2.4 原「日志框在调试分区之前」已按实现更正）。 |
| AC-17 | 合并页内同时存在 `data-sgbh-log-clear`、`data-sgbh-debug-state`；且 `findByAttr('data-sgbh-debug-al-list').length === 0`、`findByAttr('data-sgbh-debug-al-title').length === 0`（**0.2.119 修订**：原条目里的 `data-sgbh-debug-al-list` 随「集结自动加入清单」整块删除而消失，见 §2.4 / 设计 §5.12 D-4a）。 |
| AC-18 | 切到 `logs` 后 `Logger.renderLogEntries` 与 `runtime.refreshDebugViewFn` 各被调用 1 次。 |
| AC-19 | `tabsRow.style.overflowX === 'auto'` 且 `tabsRow.style.flexWrap === 'nowrap'`。 |
| AC-20 | 每枚页签 `style.minWidth === '52px'`、`style.whiteSpace === 'nowrap'`、`style.flex` 以 `'1 1'` 开头。 |
| AC-57 | 页签行隐藏滚动条且行高恒 44px：`document.getElementById('sgbh-ui-classes').textContent` 含 `[data-sgbh-tabs-row]::-webkit-scrollbar{height:0}`；每枚可见页签 `style.padding === '11px 4px'`、`style.boxSizing === 'border-box'`；切页后激活页签的 `scrollIntoView` 收到参数 `{ block:'nearest', inline:'nearest' }`。 |
| AC-59 | 日志框保持原高度且无旧名折叠钩子：`[data-sgbh-logbox]` 是 `[data-sgbh-tab-page="logs"]` 的最后一个子元素，`[data-sgbh-debug-body]` 在其之前；`[data-sgbh-logbox].style.height === 'calc(72vh - 210px)'`、`style.minHeight === '180px'`；`findByAttr('data-sgbh-debug-section-toggle').length === 0`。**（0.2.118 修订：本条口径不变 —— 日志框仍是最后子节点、高度不变，`data-sgbh-debug-section-toggle` 仍 0 个；本轮新增的「调度任务详情」折叠项用的是另一对钩子 `data-sgbh-debug-sched-toggle` / `debug-sched-body`，见 §2.4 与 §8.2 AC-71～AC-73）** |

### 5.2 网络延时落点（替代 net-latency-spec AC-17 / N-A19 / N-A20）

| 编号 | 断言 |
|---|---|
| AC-21 | **`netLatency.showInDebug` 开启时**：存在唯一 `[data-sgbh-net-latency]`，且其祖先链含 `[data-sgbh-tab-page="candidates"]`（`net-latency-spec` N-A19 的替代）。 |
| AC-22 | `netLatency.showInDebug` 关闭时：`[data-sgbh-net-latency]` 节点仍存在，文本为「网络延时 已关闭（设置 → 网络延时）」；开启后恢复压缩文案（节点恒在，只换文本；不再有 `data-sgbh-net-latency-card` / `-off`）。 |
| AC-23 | `Scheduler.list()` 中不存在以 `net.` 开头的任务 id（**AC-3 / N-A3 的回归守卫，不替代任何条目**）。 |
| AC-24 | 空快照渲染文本以「未知」开头且不匹配 `/0 ms|-1|NaN|null|undefined/`（同 N-A15）。 |
| AC-48 | 总览页**最后一个子节点**是 `[data-sgbh-auto-card]`（四行合并，网络延时已并入当前数据卡，不再单独成卡）；`[data-sgbh-login-cache]`（当前数据卡，含关注人子区与网络延时压缩行）是第 2 个子节点（`cand-head` 之下，2026-12-25 复排改判）。 |
| AC-52 | `runtime.config.netLatency` 存在且 `normalizeProfile({netLatency:{showInDebug:false}})` 的结果不含 `netLatency` 键；导入任意 envelope 后 `runtime.config.netLatency` 与导入前深度相等。 |

### 5.3 配置导入 / 导出

| 编号 | 断言 |
|---|---|
| AC-25 | `JSON.parse(ConfigIO.buildEnvelope(...))` 满足 `kind === 'sgbh-config' && schema === 1 && typeof exportedAt === 'number' && typeof config === 'object'`。 |
| AC-26 | 导出的 envelope 不含 `bindings`、`logLevel`、`profiles`、`defaultProfile`、`netLatency`、`quickGather` 六个键。 |
| AC-27 | 导出的 envelope 序列化文本不含任何其他持久化键名：`sgbh_config_v1`、`sgbh_treasure_deleted_v2`、`sgbh_treasure_daily_v1`、`sgbh_treasure_marked_v2`、`sgbh_treasure_saved_v1`、`sgbh_rally_daily_v1`、`sgbh_rally_cache_v1`、`sgbh_map_registry_v1`、`sgbh_last_confirmed_id_v1`（现有 9 个 `sgbh_*` 键全列；新增键时本条目同步扩表）。`sgbh_treasure_marked_v1` / `sgbh_treasure_deleted_v1` 是只读迁移来源，脚本只读不写。 |
| AC-28 | 导出下载元素的 `download` 匹配 `/^sgbh-helper-config-\d{8}-\d{6}\.json$/`。 |
| AC-29 | 在无 `Blob` / `URL.createObjectURL` 的 stub 环境点「导出配置」不抛错，且 WARN 日志 `config/io` 长度为 1。 |
| AC-30 | 导入 `'not json'` → 结果行含 `E_PARSE`，且 `JSON.stringify(runtime.config)` 与导入前相同。 |
| AC-31 | 导入空文本 → `E_EMPTY`；导入长度 > 1 MiB 的文本 → `E_TOO_LARGE`，两次配置均不变。 |
| AC-32 | 导入 `{"kind":"log","config":{}}` → `E_KIND`，配置不变。 |
| AC-33 | 导入 `schema: 2` 的 envelope → `E_SCHEMA_UNSUPPORTED`，配置不变。 |
| AC-34 | merge 导入 `{wheel:{step:45}}` → `prof.wheel.step === 45` 且 `prof.rally.pollMs` 等于导入前的值。 |
| AC-35 | merge 导入 `{rally:{normalJoin:{targetTypes:['seven_capture']}}}` → 该数组 `join(',') === 'seven_capture'`（整体替换，不并集）。 |
| AC-36 | merge 前后 `Object.keys(runtime.config.profiles).join(',')` 相同。 |
| AC-37 | replace 模式下未点确认就点 `import-apply` → `JSON.stringify(prof)` 与导入前相同。 |
| AC-38 | replace 确认后 `JSON.stringify(prof) === JSON.stringify(normalizeProfile(envelope.config))`，且其他档案序列化不变。 |
| AC-39 | 所选为 `__default__` 时 replace 确认后 `JSON.stringify(config.defaultProfile)` 等于规范化结果。 |
| AC-40 | 导入成功后 `prof.mobHunt.presetIds === prof.campRaid.presetIds`（同一数组引用）。 |
| AC-41 | 导入成功后恰好 1 条 `config/io` INFO，`fields` 含 `op,mode,schema,profile,changedKeys`，且 `String(fields.profile)` 不匹配 `/\d{6,}/`。 |
| AC-42 | 导入被拒后恰好 1 条 `config/io` WARN，`fields` 含 `code`，且不含 `text` / `content`。 |
| AC-43 | 锁定态下 `findByAttr('data-sgbh-config-import-apply')[0].disabled === true` 且 `title` 含「已锁定」；`config-export` 未禁用。 |
| AC-58 | 锁定态保留只读预览：`runtime.locked = true` 并刷新设置控件后，`[data-sgbh-config-import-apply]` 与 `[data-sgbh-config-import-confirm-ok]` 的 `disabled === true` 且 `title` 含「已锁定」；`[data-sgbh-config-export]`、`[data-sgbh-config-import-pick]`、`[data-sgbh-config-import-file]` 与两枚 `[data-sgbh-config-import-mode]` 的 `disabled === false`；锁定态选入合法 envelope 后 `[data-sgbh-config-import-preview]` 含 `格式版本 v1` 与掩码来源档案，点 `-import-apply` 后 `JSON.stringify(runtime.config)` 与点前相同。 |
| AC-44 | 导入成功后 `data-sgbh-config-import-result` 的文本以「已导入」开头。 |
| AC-45 | 导入成功后用 `readPersistedConfig()` 读回的值与 `runtime.config` 深度相等；`readPersistedConfig()` = `typeof GM_getValue === 'function' ? GM_getValue('sgbh_config_v1') : JSON.parse(localStorage.getItem('sgbh_config_v1'))`。**不得**直接断言 `localStorage`：`saveConfig()`（定义在 `13-treasure-antique.js:38`）→ `storageSet()` 在 `GM_setValue` 存在的沙箱里只写 GM 存储并提前返回（`11-config.js:448-452（0.2.118 宝藏操作流水轮校准）`，0.2.118 清理轮定稿复核实测；旧写 `:393-402` / `:374-384`（该键本轮实测为 GM 提前返回段 `:448-452`）），`localStorage` 里没有字符串化的副本。 |
| AC-46 | `node userscript/build.mjs --check` 退出码为 0。 |
| AC-49 | 导入 `schema: 0`、`schema: -1`、`schema: 1.5`、`schema: '1'` 四种 envelope → 均为 `E_SCHEMA_UNSUPPORTED`，配置不变。 |
| AC-50 | 先导出档案 A 的 envelope，再把它原样导入 A → 结果行含 `E_NOOP`，`JSON.stringify(prof)` 不变，且 `config/io` WARN 恰好 1 条、无 INFO。 |
| AC-51 | 本地 `campRaid.presetIds=['p1']` 时 merge 导入 `{campRaid:{presetIds:['p2']}}` → 结果含 `p1` 与 `p2`（并集，非替换），且 `prof.mobHunt.presetIds === prof.campRaid.presetIds`。 |
| AC-53 | 导入任意 envelope 后 `runtime.config.quickGather` 与导入前深度相等（全局键永不被导入）。 |
| AC-54 | `tests/run-all.mjs` 的 `files` 数组含 `test-net-latency.mjs`、`test-config-io.mjs`、`test-quick-gather.mjs`（该文件是固定清单而非 glob，新测试必须显式注册），且 `node tests/run-all.mjs` 退出码为 0。 |
| AC-47 | 基线法（口径见 §5.5）：以 `docs/dev-notes.md` §6 当次表为基线，逐文件比较 `node tests/<file>.mjs` 的末行计数——**每个文件 PASS 数不减、FAIL 恒为 0**（不在此写死任何单文件阈值；旧文的 `test-core-ui.mjs PASS ≥ 98` 与阈值推导作废）。变化只允许发生在已获批的 U-A1/U-A2/U-A4/U-A5/U-A7。 |
| AC-77 | `ConfigIO.buildEnvelope(…, {stars})` 输出 `rallyStars[{roleId,name≤32}]`（非法 roleId 不导出；不传 stars → `[]`）；`parseEnvelope` 返回 `starIds`（过滤非法项）；`rallyStars` 非数组 → `E_STARS`；旧 envelope（无 `rallyStars`）→ `starIds` 为空（`D1`–`D11`）。 |
| AC-78 | 配置导入导出卡没有「导出加星」按钮、保留「导出」按钮（加星并入配置导入导出，无独立 UI）（`E1`–`E2`）。 |
| AC-79 | 带 `rallyStars` 的 envelope：预览行含「加星 N 人」；锁定态 `-import-apply` 禁用；解锁后点导入 → 结果行含「加星：」与各计数，`config/io` INFO 的 `fields.star` 带 `applied/existed/missing/rosterSkipped/invalid`（`E3`–`E9`）。 |
| AC-80 | 配置无变化但加星有新增 → 不算 `E_NOOP`，结果行含「配置无变化」与「加星：新增N」（`E10`）。 |
| AC-81 | `SearchSession._rallyStarApplyIds(ids)` 只对 `massDatas` 里 `attacker.roleId` 相同的条目调用 `setCollectTime(serverCurrTime)`（`CommonData.serverCurrTime`），helper 不写 localStorage；已加星 / 不在本盟（名单已知）/ 不在当前集结列表 / 非法与重复分别计 `existed`/`rosterSkipped`/`missing`/`invalid`（`R-G3-1`–`R-G3-10`）。 |
| AC-82 | 同盟名单未知时不预过滤（按 `massDatas` 匹配恢复）；条目缺 `setCollectTime` 计 `missing` 不抛；空名单全 0（`R-G3-11`–`R-G3-14`）。 |
| AC-83 | 合并策略为并集：已加星条目不重设 `collectTime`（`R-G3-5`/`R-G3-6`），本地已有加星不被删除。 |
| AC-56 | 获批的等价改写落实：`tests/test-core-ui.mjs` 中 U-A1 / U-A2 / U-A4 / U-A5 / U-A7 各自仍有断言覆盖（新 IA 下页签顺序、文案、逐页显示、其余页隐藏、调试行），且该文件 FAIL 为 0；其余测试文件一行未改——`git diff --numstat -- 'tests/*.mjs' ':!tests/run-all.mjs'` 只列出 `test-core-ui.mjs`（一条记录，且其路径恰为 `tests/test-core-ui.mjs`）。**必须显式排除 `tests/run-all.mjs`**：`'tests/*.mjs'` 这个 pathspec 会匹配到它，而 AC-54 恰恰要求改它的 `files` 注册行。 |

### 5.4 一键采集

| 编号 | 断言 |
|---|---|
| QG-01 | 默认配置下 `runtime.config.quickGather.enabled === false`（历史字段，**不作门禁**），`[data-sgbh-quick-gather-toggle]` 的 `disabled === false` 且 `title === ''`；点 `-toggle` 直接开始本轮、再点即停止（**已无启用开关与确认块**，见 §9 变更记录）。 |
| QG-02 | 卡内 `data-sgbh-quick-gather-level`、`-level-value`、`-unmined`、`-toggle`、`-state` 各恰好 1 个元素（`-enable` / `-confirm` / `-ok` / `-cancel` 各 0 个）。 |
| QG-03 | `auto-card` 内四行序列以 `summon-cand-card,quick-gather-card` 结尾（一键采集在召唤集结行之后，为总览最后一张卡内最后一行）。 |
| QG-04 | 等级上限按官方公式断言：`seasonMgrStub` 非 K 服 → `[data-sgbh-quick-gather-level].max === '7'`；K 服 → `'8'`；K 服且 `ZFSeasonMgr` 赛季 ≥3 → `'9'`；读不到 K 状态 → `'7'`；K 服读不到赛季 → `'8'`；`min === '1'`、`disabled === false`、`resLevel` 大于 max 时 `resLevel` 被 clamp 到 max。 |
| QG-05 | 拖动等级滑块到 12 后 `runtime.config.quickGather.resLevel === 12` 且 `-level-value` 文本含 `12`；取消勾选「只要未开采」后 `unMinedOnly === false`。 |
| QG-06 | `SearchSession._rallyMarchQueueOf()` 返回 `remain = 0` 时点「开始采集」，stub 记录的包数为 0，且 `-state` 文本含「队列已满」。 |
| QG-07 | 队列 `limit === null` 时点「开始采集」，包数为 0，`-state` 含「队列上限未知」，且 `findLogs('quickgather/run')` 有 1 条 WARN `fields.code === 'E_QUEUE_UNKNOWN'`。 |
| QG-08 | 首个搜索包字段：`CgMapSearch.type === PsSearchType.New_Res(5)`、`id === 'FOOD'`、`level === resLevel`、`unMinedOnly === unMinedOnly`。 |
| QG-09 | `armyDatas` 已有一条 FOOD 采集队列时，首个搜索包 `id === 'WOOD'`；四种都有队列时包数为 0 且 `-state` 含「四种资源都已在采集」。 |
| QG-10 | 出征包字段：`setoutType === PsArmyType.GATHER_NEW_RES`、`nodeType === PsMapNodeType.NEW_RES`、`x/y` 等于搜索结果坐标、`isTrusteeship === false`、`heroes.length > 0`、`Object.keys(soldiers).length > 0`、`serverType` 等于 `mobServerTypeOf()` 的值。 |
| QG-11 | 一次完整运行中 stub 记录的包名集合 ⊆ `{CgMapSearch, CgArmySetout}`，且不含 `CgMapSearchInfo`。 |
| QG-12 | `REFRESH_VISIBLE_DATA` 回报目标格 `uid === nodeId` 时 `-state` 含「已派出」，且 `quickgather/send` 最后一条 `fields.ok === true`、`uidMatched === true`。 |
| QG-13 | 3 秒内无回报时 `-state` 含「等待确认超时」，`quickgather/send` 末条为 WARN `fields.err === 'E_CONFIRM_TIMEOUT'`，且 `CgArmySetout` 总数仍为 1（不重发）。 |
| QG-14 | 用注入的伪计时器：相同参数的第二次搜索 `quickgather/search` 的 `fields.cacheHit === true` 且 `CgMapSearch` 计数不增；不同参数两次搜索的时间戳差 ≥ `searchGapMs`。 |
| QG-15 | 运行中 `Scheduler.list()` 恰有 1 个 `quickGather.tick`，停止后为 0。 |
| QG-16 | `runtime.locked = true` 时 `-toggle.disabled === true` 且 `title === '已锁定，无法采集'`，`-state.textContent === '已锁定 · 仅可查看'`（卡内已无 `-enable`，见 §9 变更记录）。 |
| QG-17 | 删除 `sg.CgArmySetout` 后点「开始采集」：`CgArmySetout` 计数为 0，`-state` 含原因，`quickgather/run` 有 WARN `fields.code === 'E_PROTO'`。 |
| QG-18 | 一次成功运行的 `quickgather/run` 为 INFO 两条（开始 + 结束），结束条 `fields` 含 `code,sent,skipped,elapsedMs`；`quickgather/*` 任一条的 `String(fields.nodeId)` 不匹配 `/\d{6,}/`。 |

### 5.5 基线（唯一出口：`docs/dev-notes.md` §6）

**本节不再抄写逐文件断言数。** 断言总数与逐文件 PASS 的**唯一真源**是 `docs/dev-notes.md` §6 的实测表（取数日期与版本在该表内注明）；本节只写与测试相关的判定口径。当前口径（2026-12-24，0.2.118）：**16 个测试文件、`node tests/run-all.mjs` 退出码 0、FAIL 全为 0**；断言总数以 §6 当次表为准（不在本文件写死数字）。基线取「提交后的实测值」，每次改测试后重新取数并只更新 `dev-notes.md` §6 一处。

**AC-47 的基线法**：以 `dev-notes.md` §6 当次表为基线，逐文件比较 `node tests/<file>.mjs` 的末行计数——**每个文件 PASS 数不减、FAIL 恒为 0**。本文件不写死任何单文件阈值（旧文写死的 `test-core-ui.mjs PASS ≥ 98` 与「基线 113 − 19 …」推导作废）。

**分片数**：`tests/test-refactor-build.mjs` 已删除（其断言由 `node userscript/build.mjs --check` 覆盖：分片拼接一致 + 分发件逐字节一致）；`userscript/src/` 当前 42 个 `.js` 分片（`ls userscript/src/*.js | wc -l`），新增/删除分片后必须以 `build --check` 全绿为准。

### 5.6 宝藏候选倒计时（口径；断言见 §8 AC-68～AC-70）

- **时钟**：显示时钟来自官方服务器时间 `CommonData.Instance.serverCurrTime`（毫秒；四档回退链与「读不到才回退本地 `Date.now()`」见 §2.8）。不用本地时钟直接显示。
- **口径**：`Math.ceil((finishMs − nowMs) / 1000)`（官方 ceil，不是 round）；文案取 `treasureRemainLabelOf(sec)` 的唯一一份 —— `剩 HH:MM:SS` / `已到期`。
- **走秒**：`ui.treasure-remain-tick`（L 级、`intervalMs: 1000`）每秒只改 `[data-sgbh-treasure-remain]` 节点的文本，不重渲染整表；`data-finish-ms` 给 tick 提供绝对结束时刻（同一绝对时刻重算，不是每秒 −1）。
- **不渲染 / 不跑**：`claim`（可收取）与 `over`（已结束）行不渲染倒计时；面板关闭、文档里无该节点时 tick 直接返回。
- **断言编号与落点**：§8 AC-68（服务器时钟优先 + ceil + 渲染）、AC-69（读不到服务器时钟回退本地、不抛错）、AC-70（每秒 tick 只改文本 + 空转）；落点 `tests/test-treasure-wheel.mjs` 的 T20 / T20b / T21 三组。

### 5.7 马车候选不设数量上限（口径；0.2.118 用户后续决定，覆盖 §9 中 0.2.118「取前 5」口径）

- **不加数量上限**：马车候选**发现多少显示多少、不截断**。`PanelQueries.computeCaravanTop5()` **保留函数名作历史兼容**，返回 TTL 过滤后的**全部候选**（不再按 `topN` slice）。
- **排序不变**：`qualitySource === 'proto'` 优先 → `quality` 降序 → `reward` 降序 → `lastSeen`（最近采样时刻）降序。
- **TTL / 金色 / 详情不变**：超 120s（`CARAVAN_TTL_MS`）未再采样的条目剔除；金色 / 传奇仍只认 `quality === 5`，仍只对金色发详情请求。
- **计数**：`runtime.boardCounts.caravanTotal` = TTL 过滤后的**全部候选数**；区段头「马车候选 (N)」的 N = **已显示条数 = `caravanTotal`**（渲染处取清单长度）。
- **旧配置 `caravan.topN` 移除并忽略**：新旧存档里带该键都不生效、不写回（见 §3.3）；`caravan` 配置只剩 `enabled` 一项参与归一化。
- **日志**：`caravan/candidates` 写 `total` / `listed`（两者相等）、`limitedByTopN: false`，**不再有 `topN` 字段**；`items`（前 8 条）只是**日志样例**，与清单显示条数无关（原 `caravan/verify` 摘要日志与 `samplePaths` 已删——与 `caravan/candidates` 完全重复）。
- **不改**：DOM 结构 / 钩子 / 会话与发包边界；**无新钩子**（`docs/panel-ia-design.md` §6 计数当时为 22，0.2.118 调度详情轮后为 24（见 §4.3））。
- **断言落点**：`tests/test-caravan.mjs` 的 E1 / E2 / E3 组（全量返回、清单整份渲染与计数、旧 `topN` 不生效、日志字段）与 `tests/test-config-io.mjs` 的 B7b（归一化后不再出现 `caravan.topN`）；断言数量以 `docs/dev-notes.md` §6 为准，不在本文件写死。

## 6 不做事项

- 不改 `analysis/`、不改 `desktop/`、不改 `userscript/sgbh-helper.src.user.js` 手写内容（只由 `build.mjs` 生成）。
- 不引入第三方依赖、不加打包器、不加新 `@grant`。
- 不改日志缓冲容量、日志框高度口径、`Logger` 公开接口。
- 不做多档案批量导入 / 导出、不做导入时新建档案、不做云同步、不做导入历史。
- 不新增持久化键（除既有 `CONFIG_KEY`）；不改 `sgbh_config_v1` 的存储结构。**例外（0.2.118 登记）**：当日帮助 / 抢劫流水用用户数据键 `sgbh_treasure_ops_v1`（按档案 + 本地日分桶、跨天清空、每天上限 200 条、只存掩码 id），它不是配置键 —— 不进 `runtime.config`、不进 envelope、`normalizeConfig()` / `normalizeProfile()` 不涉该键，导出不读、导入不写（见 §2.4 / §3.5）；**0.2.119 起该键保留在内部但不再有界面读它**。**例外（0.2.119 登记）**：宝藏帮助 / 抢劫**历史**用用户数据键 `sgbh_treasure_ops_history_v1`（per profile、跨天不清、每档案 300 条、只记 help / rob、只存掩码 id + 截 24 字的目标名），同样不是配置键 —— 不进 `runtime.config`、不进 envelope、`normalizeConfig()` / `normalizeProfile()` 不涉该键，导出不读、导入不写（见 §2.9 / §3.5）。**两个键都不进 `AC-27` 的 9 个键枚举扩表**：导出文本本来就不含它们的任何内容。
- 不把 `profileKey` 当作导入目标，不在 UI 或日志中显示明文角色 ID。
- 不改 `treasure` / `rally` / `mobcamp` / `caravan` 的业务判定、排序与发送时机；本次只动 DOM 归属与配置读写入口。
- 不删任何既有数据钩子（`map-car-list`、`map-tre-list`、`map-list-pane`、`logbox`、`debug-*` 全部保留）。
- 一键采集不做月卡 `hasAutoHunt` 检查、不弹 `QuickGather03` 购买确认、不做自动循环打怪 / 集结、不做多目标并发、不写回游戏对象、不改相机。
- 不重写 `docs/feature-spec.md`：§2.2 / §2.3 / §2.6 的更新放在实现阶段同批提交。

## 7 交付流程与已决事项

> **2026-12-24 快照（历史记录，不改结论）**：以下工作树描述保留为 0.2.114 交付时点的记录。**当前实际值（0.2.118）**：`userscript/src/` 40 个 `.js` 分片、`tests/` 16 个测试文件全绿（断言数以 `docs/dev-notes.md` §6 为准）、本规格 §2～§4 的钩子与行为均已实现（状态行口径按 QP-02、出征被拒按 QP-08，见 `docs/feature-spec.md` §3.14 / §3.15）。

### 7.1 本批交付边界与工作树状态

本次交付按仓库 `work-mode` 规则只写文档：**本批只改了本文件**（`docs/panel-ia-and-config-io-spec.md`），没有改任何 `.js`、`tests/`、`analysis/`。（`docs/panel-ia-design.md` 与 `docs/net-latency-spec.md` 已存在于工作树中但未被本批改动。）

但工作树里**已经有**未提交的既有实现与测试改动（不是本批产生，本批也不回退它们）：`userscript/src/` 下多个文件被修改，并有未跟踪新切片 `15-server-compare.js`、`16-net-latency.js`、`17-config-io.js`、`18-quick-gather.js`、`32-chat-at.js`、`52c-session-lvbu-weak.js`、`65-ui-config-io.js`、`66-ui-overview-cards.js`。`tests/` 下同样被修改，且新增了未跟踪的 `test-chat-at.mjs`、`test-config-io.mjs`、`test-lvbu-plan.mjs`、`test-net-latency.mjs`、`test-quick-gather.mjs`、`test-server-compare.mjs`。

因此 §5.5 的基线是**当前工作树实测值**（`main` @ `a6221be` + 上述改动），不是干净检出。这一点对 AC-47 / AC-56 很重要：AC-56 的 `git diff --numstat` 断言在当前工作树上本来就会列出多个测试文件，该条的可达性以「实现阶段提交后重新取基线」为前提。

实现需另行批准，之后走 design-delivery 链（01 → 05），本文件作为 01 的输入。

已拍板（不再待决）：

| # | 决定 | 落点 |
|---|---|---|
| 1 | 授权对 `tests/test-core-ui.mjs` 的 U-A1 / U-A2 / U-A4 / U-A5 / U-A7 做等价改写；除 AC-54 要求的 `run-all.mjs` 注册行外，其余测试文件一行不改（实现阶段，以提交后的干净基线计，见 §7.1） | AC-47、AC-54、AC-56、§5.5 |
| 2 | `netLatency` 放全局 `runtime.config`，不在任何 profile 内 | §2.5、AC-21/22、AC-52 |
| 3 | 新增「一键采集」，放总览页，全局配置（**原定「默认关闭、开启需确认」已被 §9 变更记录取消**：卡内无开关无确认块，点「开始采集」即开始） | §4、QG-01～QG-18 |
| 4 | R-21 三项（2026-12-24 设计师判定）：页签行隐藏滚动条、行高恒 44px；锁定态保留只读预览（文件选择与模式单选可用，`-import-apply` 与 `-import-confirm-ok` 禁用）；日志框高度不变、不新增折叠钩子 | §2.4、§2.6、§3.1、AC-57/58/59、`docs/panel-ia-design.md` §5 |
| 5 | R-21-4（B-1）：一键采集卡的总开关、开启确认块与 `enabled` 门禁按本规格实现，不改规格、不选无开关无确认的改法。**已作废**：用户 2026-12-24 真机要求取消开关 / 确认，替代 R-21-4（见 §9 变更记录与设计 §5.6 O-1） | §4.3、QG-01/02/16、AC-60、设计 §5.5.2（历史） |
| 6 | R-21-5（B-2）：网络延时卡改按 §2.1 的 flex 行（标签 80px + 值列 `flex:1 1 140px`），标签值对由 `NetLatency.rowPairs` 提供，`formatRows` 输出不变 | §2.5、AC-61、设计 §5.5.3 |
| 7 | R-21-6（B-3）：`[data-sgbh-config-import-confirm-ok]` 用 `TW.btnA`；配色按「覆盖 / 开启动作 → `warnBox` + `btnA`，清空数据 → `dangerBox` + `btnD`」分档 | §3.1、AC-63、设计 §5.5.4 |
| 8 | R-21-7（B-4）：调试分区补子标题「定时任务」，三个子标题同样式且不挂钩子，分区标题「调试」分层 | §2.4、AC-62、设计 §5.5.5 |
| 9 | R-21-8（B-5）：面板根与后代补 `box-sizing:border-box`；文案统一「只要未开采」；锁定态状态行写「已锁定 · 仅可查看」 | §0、§2.6、AC-60、AC-64、设计 §5.5.6 |
| 10 | R-21-9 / R-21-10（B-6 / B-7）：等级上限由 `QuickGather.levelLimitOf()` 提供、禁止 7 / 8 / 9 常量兜底；`-level-value` 写 `Lv{n}`。**R-21-9 已作废**：用户 2026-12-24 真机反馈等级不对，上限改按官方 `UiMapSearch` 公式 7 / 8 / 9 派生（见 §9 变更记录与设计 §5.6 O-2）；R-21-10（`Lv{n}`）继续有效 | §4.3、QG-04（改口径）、AC-63、AC-64、设计 §5.5.7（历史）/ §5.5.8 |
| 11 | 验收测试追加范围：本批只允许往 `tests/test-core-ui.mjs`（U-Q / U-P 组）、`tests/test-config-io.mjs`（C16）、`tests/test-net-latency.mjs`（NL-B6）追加断言，既有断言一条不改；不新增切片文件（B1 期望值随实际分片数同步，当时 38、当前实测 40，见 §5.5） | §8、AC-56（适用范围按本条更新） |

本规格未改 `docs/net-latency-spec.md` 与 `docs/panel-ia-design.md`；前者的落点与条目替代关系已在 §2.5 逐条登记，后者的设计偏差需在实现阶段按本文件重核。（2026-12-24 已按 SA-12 / SA-27 / SA-32 同步这两份文件。）

**行号引用口径（0.2.118 G/H 轮校准）**：本文件里的 `file.js:行号` 只作定位提示，代码前后挪动即会漂移，判定一律以函数名 / 钩子名 / 常量名为准。本轮按当前工作树实测校准的值：`51-session-preset-cap.js:1379`（`rallyMarchQueueOf` 定义）、`53-session-launch-sweep.js:1682`（`_rallyMarchQueueOf` 暴露点）、`63-ui-candidates.js:6`（`data-sgbh-map-car-goods` 挂载点）、`60-ui-frame.js:363-364`（`mapCarListEl` / `mapTreListEl` 查询）、`11-config.js:391-399`（`storageSet` 的 GM 提前返回段）；`11-config.js:51`（`npcSharedPresetIdsOf`）与 `13-treasure-antique.js:38`（`saveConfig`）本轮实测未偏移。

**行号引用口径（0.2.118 倒计时轮校准）**：本轮（宝藏候选倒计时，§2.8 / §5.6 / §8 AC-68～AC-70）按当前工作树实测的行号 —— `13-treasure-antique.js:1239`（`treasureRemainLabelOf`，文案唯一一份）、`50-session-core.js:755`（`treasureRemainFieldsOf`，字段解析）、`50-session-core.js:772`（`treasureRemainSecOf`，ceil 与时钟入口）、`50-session-core.js:1023`（`serverNowMsFromHolder`，秒值 ×1000 归一）、`50-session-core.js:1048` / `:1061`（`serverNowCCHoldersOf` / `serverNowSysHoldersOf`，四档回退链）、`50-session-core.js:1077`（`treasureServerNowMsOf`）、`50-session-core.js:1088`（`treasureNowMsOf`，读不到回退本地 `Date.now()`）、`53-session-launch-sweep.js:1572-1576`（`_treasureRemainSecOf` / `_treasureServerNowMsOf` / `_treasureNowMsOf` 暴露点）、`23-panel-queries.js:1355`（`data-sgbh-treasure-remain` + `data-finish-ms` 渲染 span）、`23-panel-queries.js:1511`（`updateTreasureRemainTexts`，每秒 tick 的实现，返回值 = 改写节点数）、`63-ui-candidates.js:53`（`ui.treasure-remain-tick` 注册，L 级 `intervalMs: 1000`）。

**行号引用口径（0.2.118 调度详情轮校准）**：本轮（调度任务详情折叠区，§2.4 / §4.3 / §8.2 AC-71～AC-73）按当前工作树实测的行号 —— `64-ui-log-debug.js:105`（折叠标题行，`:106` 挂 `data-sgbh-debug-sched-toggle`）、`:112`（折叠体挂 `data-sgbh-debug-sched-body`，`display:none` 初值 `:111`）、`:135`（`_schedRow`，id 列 `w-36`）、`:175`（`_schedExpanded` 折叠态闭包）、`:177`（`_schedMs` 时长紧凑格式）、`:184`（`_schedClockOf`，`上次 HH:MM:SS`）、`:191`（`_schedDetailOf`，字段顺序）、`:221`（`_schedRender`，标题恒刷 / 折叠即返回）、`:244`（`_schedSetExpanded`）、`:249`（click）、`:251`（keydown `Enter` / `Space`）、`:258`（`refreshDebugView`，`:327` 每拍调 `_schedRender`）、`:331`（建完 DOM 的首次 `_schedRender()`）、`:272-273`（「宝藏自动任务」行三态文案）；`14-scheduler.js:21`（`SCENARIO_ORDER`，场景固定次序）、`:22`（`scenarioOf`）、`:57`（`priorityOf`）、`:62`（`priorityRank`）、`:438`（`readyList`）、`:547`（`stats()`，含 `urgentCount`）、`:597`（`list()`，`_schedDetailOf` 的取数来源）；`52b-session-treasure-auto.js:32-34`（`TREASURE_AUTO_TASK_MS` 1000 / `TREASURE_AUTO_WATCH_MS` 15000 / `TREASURE_URGENT_WINDOW_MS` 30000）、`:53`（`treasure.auto-watch`，`L`）、`:109`（`treasure.auto-task`，`H` + `urgent` + `delayMs`）；`53-session-launch-sweep.js:924`（`rallyJoinWindowRefresh`，`:944` 用 `Scheduler.setUrgent` 升降）、`:974`（`rally.session-tick`，`M`，`urgent: urgentNow`）；`23-panel-queries.js:1433`（`ui.list-flush`，`level: 'L'`）。

**同轮源码偏移（历史口径按当前实测校准，原值保留在上一段作留档）**：本轮改动使下列旧引用漂移 —— `13-treasure-antique.js:1239` → **`:1253`**（`treasureRemainLabelOf`）、`23-panel-queries.js:1355` → **`:1377`**（`data-sgbh-treasure-remain` 渲染 span）、`23-panel-queries.js:1511` → **`:1535`**（`updateTreasureRemainTexts`）、`53-session-launch-sweep.js:1572-1576` → **`:1681-1685`**（倒计时三件套暴露点，`:1681` / `:1684` / `:1685`）、`53-session-launch-sweep.js:1682` → **`:1791`**（`_rallyMarchQueueOf` 暴露点）、`11-config.js:51` → **`:52`**（`npcSharedPresetIdsOf`）、`11-config.js:391-399` → **`:393-402`**（`storageSet` 的 GM 提前返回段）。**未偏移**（本轮实测同值）：`50-session-core.js:755` / `:772` / `:1023` / `:1048` / `:1061` / `:1077` / `:1088`、`63-ui-candidates.js:6` / `:53`、`60-ui-frame.js:363-364`、`51-session-preset-cap.js:1379`、`13-treasure-antique.js:38`。正文里已漂移的引用同步改成当前值（§2.8、§3.3、§4.1、AC-45 各一处，均标「0.2.118 调度详情轮校准」）。

**行号引用口径（0.2.118 宝藏操作流水轮校准，全表按当前工作树实测）**：本轮新增的实现落在 `13-treasure-antique.js`（`sgbh_treasure_ops_v1` 流水）、`30-antique-chat.js`（记流水与导出）、`64-ui-log-debug.js`（「今日宝藏操作」行），实测行号 ——

- `13-treasure-antique.js`：`:963` `TREASURE_OPS_KEY`（`sgbh_treasure_ops_v1`）、`:964` `TREASURE_OPS_MAX`（200）、`:965` `TREASURE_OPS_TARGET_MAX`（24）、`:966` `TREASURE_OPS_ACTIONS`（只 help / rob）、`:970` `treasureOpsProfileKey`、`:977` `treasureOpsStoreRead`、`:989` `treasureOpsStoreWrite`、`:999` `treasureOpsMirror`、`:1010` `treasureOpsMutate`（`:1027` 截到 200 条）、`:1034` `treasureDailyOpsOf`、`:1055` `treasureOpsEmptyBucket`、`:1058` `treasureDailyOpsSummary`（汇总：`total` / `help` / `rob` / `last`）、`:1092` `treasureOpsTimeOf`（`HH:MM:SS`，UTC+8 固定口径）、`:1099` `treasureOpsTargetOf`、`:1144` `treasureOpsIndexOfSent`、`:1157` `treasureDailyOpsRecordSent`、`:1196` `treasureDailyOpsRecordSendFailed`、`:1216` `treasureDailyOpsRecordReply`；`:38` `saveConfig` 未偏移；**`:1253` → `:1552`**（`treasureRemainLabelOf`，因本轮 +299 行漂移）。
- `30-antique-chat.js`：`:1048` 回包改判处记流水（`treasureDailyOpsRecordReply`）、`:1105` `autoSend`、`:1126` 发包即记 `sent`（`treasureDailyOpsRecordSent`）、`:1134` 发送抛错改判 `failed`（`treasureDailyOpsRecordSendFailed`）、`:1146` 导出 `treasureDailyOpsOf`、`:1147` 导出 `treasureDailyOpsSummary`。
- `64-ui-log-debug.js`：`:116` `data-sgbh-debug-state` 容器（既有）、`:127` `_dbgRow`、`:149` `_dbgSync`（既有 2s 行同步）、`:258` 「今日宝藏操作」段注释、`:261` `_opsBucketText`（`{动作} 成功 n / 待定 n / 失败 n`）、`:265` `_opsLastText`（`最近 HH:MM:SS 动作 掩码 结果`）、`:271` `_treasureOpsRowText`（空态 `暂无`）、`:282` `refreshDebugView`（**旧写 `:258`**）、`:322` `['今日宝藏操作', …]` 第 7 行、`:327` `_dbgSync(debugStateBody, 'state', …)`；同文件前段 `:105` / `:106`（折叠标题行 `debug-sched-toggle`）、`:111` / `:112`（`debug-sched-body`）、`:135` `_schedRow`、`:175` `_schedExpanded`、`:177` `_schedMs`、`:184` `_schedClockOf`、`:191` `_schedDetailOf`、`:221` `_schedRender`、`:244` `_schedSetExpanded`、`:249` click、`:251` keydown **本轮未偏移**；**`:272-273` → `:293`**（「宝藏自动任务」行三态）、**`:327` → `:352`**（每拍调 `_schedRender`）、**`:331` → `:356`**（建完 DOM 的首次 `_schedRender()`）因本轮插入而漂移。

**同轮实测复核（前几轮遗留漂移，正文已按当前实测同步）**：`23-panel-queries.js` `:1377` → **`:1457`**（`data-sgbh-treasure-remain` 渲染 span）、`:1535` → **`:1615`**（`updateTreasureRemainTexts`）、`:1433` → **`:1513`**（`ui.list-flush` 注册）；`53-session-launch-sweep.js` `:1681`～`:1685` → **`:1822`～`:1826`**（倒计时三件套暴露点）、`:1791` → **`:1933`**（`_rallyMarchQueueOf`）、`:924` / `:944` / `:974` → **`:1044`**（`rallyJoinWindowRefresh`）/ **`:1075`**（`Scheduler.setUrgent`）/ **`:1107`**（`rally.session-tick` 注册）；`11-config.js` `:52` → **`:100`**（`npcSharedPresetIdsOf`）、`:391`～`:402` → **`:445`**（`storageSet` 定义）/ **`:448-452`**（GM 提前返回段）；`52b-session-treasure-auto.js` `:32-34` → **`:39-41`**（`TREASURE_AUTO_TASK_MS` / `TREASURE_AUTO_WATCH_MS` / `TREASURE_URGENT_WINDOW_MS`）、`:53` → **`:60`**（`treasure.auto-watch`）、`:109` → **`:116`**（`treasure.auto-task`）。**本轮实测未偏移**：`13-treasure-antique.js:38`、`50-session-core.js`（`:755` / `:772` / `:1023` / `:1048` / `:1061` / `:1077` / `:1088`）、`51-session-preset-cap.js:1379`、`60-ui-frame.js:363-364`、`63-ui-candidates.js:6` / `:53`、`14-scheduler.js`（`:21` / `:22` / `:57` / `:62` / `:438` / `:547` / `:597`）。上文标注「0.2.118 G/H 轮校准」「0.2.118 调度详情轮校准」的两段保留为该时点留档，**当前值以本段为准**；判定仍以函数名 / 钩子名 / 常量名为准，行号只作定位提示。

**行号引用口径（0.2.119 宝藏历史轮校准，全表按当前工作树实测；文件行数 `64` 359 / `23` 1735 / `13` 1698 / `30` 1683）**：本轮实现落在 `64-ui-log-debug.js`（删除两处）、`23-panel-queries.js`（宝藏历史区）、`13-treasure-antique.js`（历史键）、`30-antique-chat.js`（记录后刷新），实测行号 ——

- `64-ui-log-debug.js`（359 行，原 413）：`:84` `data-sgbh-logbox`（仍最后挂载，`:119` `logPage.appendChild(logBox)`）、`:95` / `:96` 分区标题与子标题 class、`:100` `data-sgbh-debug-body`、`:106` `data-sgbh-debug-sched-toggle`、`:112` `data-sgbh-debug-sched-body`、`:116` `data-sgbh-debug-state`、`:120` `_dbgRow`、`:128` `_schedRow`、`:142` `_dbgSync`、`:165` `_dbgOn`、`:168` `_schedExpanded`、`:170` `_schedMs`、`:177` `_schedClockOf`、`:184` `_schedDetailOf`、`:214` `_schedRender`、`:237` `_schedSetExpanded`（`:240` 内调 `_schedRender`）、`:242` click、`:244` keydown、`:251` `refreshDebugView`（`:298` 每拍 `_schedRender`、`:302` 建完 DOM 首次 `_schedRender`）、`:284` 当前状态 6 行数组（`srows`）、`:295` `_dbgSync(debugStateBody, 'state', …)`。**本轮删除**：原 `:258`–`:271` 的 `_opsBucketText` / `_opsLastText` / `_treasureOpsRowText` 段、原 `:322` 的第 7 行 `['今日宝藏操作', …]`、以及「集结自动加入清单」整块（`data-sgbh-debug-al-title` / `-al-list`、`_alRows`、`_dbgSigs.al` / `_dbgRows.al`、`rallyAutoJoinListExport` 读取）—— 现均不存在（`grep` 命中 0）。
- `23-panel-queries.js`（1735 行）：`:1306` `sectionHeadHtml`（标题 + tail 的唯一实现）、`:1312` `sectionOpenHtml`（`data-sgbh-board-section`）、`:1314` `emptyLineHtml`（`data-sgbh-board-empty`）、`:1382` 宝藏候选区开、`:1482` 宝藏候选区闭、`:1484`–`:1487` 历史区注释、`:1488` `treasureOpsHistoryOf('render')` 取数、`:1500` `sectionOpenHtml('treasure-history')`、`:1501` `sectionHeadHtml('宝藏历史记录', 全量条数, tail)`、`:1502` `emptyLineHtml('暂无宝藏历史记录。', 'treasure-history')`、`:1503`–`:1513` 每行五段拼装（含结果色 `#34d399` / `#f87171` / `#fbbf24`）、`:1514` `data-sgbh-treasure-history-row` 行、`:1516` 历史区闭；`:1649` `updateTreasureRemainTexts`（倒计时 tick，本轮未改）。
- `13-treasure-antique.js`（1698 行）：`:963`–`:966` 当天流水常量（`TREASURE_OPS_KEY` / `_MAX` 200 / `_TARGET_MAX` 24 / `_ACTIONS`）、`:970` `treasureOpsProfileKey`、`:977` / `:989` 当天 store 读 / 写、**`:1003` `TREASURE_OPS_HISTORY_KEY`（`sgbh_treasure_ops_history_v1`）、`:1004` `TREASURE_OPS_HISTORY_MAX`（300）、`:1006` `treasureOpsHistoryStoreRead`、`:1017` `treasureOpsHistoryStoreWrite`、`:1028` `treasureOpsHistoryMutate`（`:1035` 截到 300 条）、`:1042` `treasureOpsHistoryRecOf`（补 `date`）、`:1052` `treasureOpsHistoryOf`（倒序 + 可选 limit）、`:1076` `treasureOpsHistorySummary`**、`:1094` `treasureOpsMirror`、`:1129` `treasureDailyOpsOf`、`:1150` `treasureOpsEmptyBucket`、`:1153` `treasureDailyOpsSummary`、`:1187` `treasureOpsTimeOf`、`:1194` `treasureOpsTargetOf`（截 24 字）、`:1239` `treasureOpsIndexOfSent`、`:1252` `treasureDailyOpsRecordSent`、`:1296` `treasureDailyOpsRecordSendFailed`、`:1328` `treasureDailyOpsRecordReply`、`:38` `saveConfig`（未偏移）、`treasureRemainLabelOf` 由上次的 `:1552` → **`:1693`**（因本轮 +141 行漂移）。
- `30-antique-chat.js`（1683 行）：**`:1033` `refreshTreasureOpsPanel`（带 `_opsPanelRefreshing` 重入保护、`:1035` 调 `PanelQueries.renderCandidatesPanel()`）**、`:1041` `handlePitReply`（`:1059` 记回包、`:1060` `refreshTreasureOpsPanel('reply')`）、`:1117` `autoSend`（`:1138` 记 `sent`、`:1146` 抛错改判 `failed`、`:1149` `refreshTreasureOpsPanel('send')`）、`:1160` / `:1161` 导出 `treasureDailyOpsOf` / `treasureDailyOpsSummary`、**`:1163` / `:1164` 导出 `treasureOpsHistoryOf` / `treasureOpsHistorySummary`**。

**同轮校验**：`13-treasure-antique.js:38`、`14-scheduler.js`（`:21` / `:22` / `:57` / `:62` / `:438` / `:547` / `:597`）、`50-session-core.js`（`:755` / `:772` / `:1023` / `:1048` / `:1061` / `:1077` / `:1088`）、`51-session-preset-cap.js:1379`、`60-ui-frame.js:363-364`、`63-ui-candidates.js:6` / `:53`、`11-config.js:100` / `:445` / `:448-452` 本轮**未偏移**（未被本轮改动触及）。上几轮的行号段落一律作为该时点留档，**当前值以本段为准**；判定仍以函数名 / 钩子名 / 常量名为准。

**行号引用口径（0.2.119 页签改名轮校准，按当前工作树实测）**：本轮的实现改动只有一处 —— `60-ui-frame.js:539` `tabButton('调试','logs')`（第 6 枚页签按钮文案，旧 `tabButton('日志','logs')`）；配套 `:397` `TAB_ALIAS`（`{ debug: 'logs', overview: 'candidates' }`，别名不变）、`:398` `tabButton(label, tabName)` 定义、`:534`～`:539` 六枚可见页签与其后 `:541` 隐藏的 `bind` 壳。断言落点：`tests/test-core-ui.mjs:50`（`U-A2` 页签文案，期望串 `总览,马车,宝藏,集结,设置,调试`），`U-A1`（页签 id 序列）与 `U-A3`（隐藏 `bind`）未动。**同轮实测校准**：§2.3 正文的 `userscript/src/60-ui-frame.js:363-364`（`mapCarListEl` / `mapTreListEl` 查询）实测已漂到 **`:367-368`**，正文已按本轮实测改；上几轮段落里的旧值保留为留档。本轮未触及 `13-treasure-antique.js:38`、`14-scheduler.js`、`50-session-core.js`、`51-session-preset-cap.js:1379`、`63-ui-candidates.js:6` / `:53`、`64-ui-log-debug.js` 的既有引用，判定仍以函数名 / 钩子名 / 常量名为准。

## 8 验收补录（R-21-4 ～ R-21-10，2026-12-24；0.2.114 UI 验收判定不通过）

0.2.114 UI 验收结论为**不通过**：上表第 5～11 条为本批必须落地的改动，验收断言如下（编号续排，不改动 §5 既有条目）。断言落点：`U-Q*` / `U-P*` → `tests/test-core-ui.mjs`，`C16` → `tests/test-config-io.mjs`，`NL-B6` → `tests/test-net-latency.mjs`。**AC-66 / AC-67 为 2026-12-24 用户截图反馈 G / H 的追加条目**（行为口径见 §2.7，设计侧 `docs/panel-ia-design.md` §5.7），落点 `U-F10b`～`U-F10o` → `tests/test-core-ui.mjs`、`R-G2-*` → `tests/test-rally.mjs`。**AC-68～AC-70 为 2026-12-24 截图反馈「宝藏候选倒计时滞后（HUD 01:11:02 vs 列表 01:11:08）」的追加条目**（行为口径见 §2.8 / §5.6，设计侧 `docs/panel-ia-design.md` §5.8 T-1），落点 `tests/test-treasure-wheel.mjs` 的 T20 / T20b / T21 三组（见 §8.1）。

| 编号 | 断言 |
|---|---|
| AC-60 | **（按 §9 变更记录改口径，原开关 / 确认 / 切页复位条款作废，切页复位改判 N/A）** 一键采集卡内 `data-sgbh-quick-gather-enable` / `-confirm` / `-ok` / `-cancel` 各 0 个；默认配置下 `-toggle.disabled === false`、`title === ''`，点 `-toggle` 即启动本轮（`CgMapSearch` 发出）再点即停止；`runtime.locked = true` 并刷新设置控件后 `-toggle.disabled === true` 且 `title === '已锁定，无法采集'`、`-state.textContent === '已锁定 · 仅可查看'`；协议缺失时 `-toggle.disabled === true` 且 `title` 含「协议缺失」。**N/A**：`-enable` 勾选展开确认块、`-ok` 写 `enabled = true`、`-cancel` 复位、切页收起确认块（`switchTab` 的 `[data-sgbh-quick-gather-confirm]` 选择器已删，U-Q16/U-Q16a～U-Q16e 不再适用）。 |
| AC-61 | `[data-sgbh-net-latency]` 子节点恰 4 个，每个 `style.display === 'flex'`、`flexWrap === 'wrap'`、`alignItems === 'baseline'`、`columnGap === '12px'`；每行恰 2 个子元素：标签 `style.flex === 'none'` 且 `style.width === '80px'`，值 `style.flex === '1 1 140px'`、`style.minWidth === '0px'`、`style.overflowWrap === 'anywhere'`；4 行标签序列 `join(',') === '延时 RTT,单程估计,服务器时刻,数据来源'`；第 4 行值 `className` 含 `text-slate-500`；容器 `style.whiteSpace !== 'pre-wrap'`（U-P1～U-P5）。`NL-B6`：`rowPairs({}).length === 4` 且 `formatRows({}).join('\n')` 与改造前逐字节相同。 |
| AC-62 | `logs` 页存在 `textContent === '定时任务'` 的元素，其下标大于 `textContent === '调试'` 的元素下标且小于 `[data-sgbh-debug-body]` 的下标；`findByAttr('data-sgbh-debug-tasks-title').length === 0`；「定时任务」与「当前状态」两个静态子标题 `className` 相同，且与「调试」标题不同（U-P7 / U-P8 / U-P9a / U-P9）。**（0.2.119 修订：原条目还要求第三枚 `[data-sgbh-debug-al-title]` 同款 —— 该节点已随「集结自动加入清单」整块删除，现由 U-P9b 反向断言两枚 `debug-al-*` 各 0 个，见 §2.4 / 设计 §5.12 D-4a）** |
| AC-63 | **（按 §9 变更记录改口径）** 等级上限按官方 `UiMapSearch` 公式：`SeasonMgr.instance.getIsInKServer()` 为 false → `[data-sgbh-quick-gather-level].max === '7'`；为 true → `'8'`；为 true 且 `ZFSeasonMgr.instance.getCurZFSeasonId() >= 3` → `'9'`；读不到 K 状态 → `'7'`；K 服读不到赛季 → `'8'`；`min === '1'`、`disabled === false`；`resLevel` 超过 max 时被 clamp 到 max。`QuickGather.levelLimitOf()` 注入 `{ max: 30, via: 'test' }` 时 `-level.max === '30'`、`disabled === false`（U-Q12 / U-Q13 改口径；原「`{max:null}` → `max='1'` + 禁用 + 「等级上限未知」」作废）。`[data-sgbh-config-import-confirm-ok].className` 含 `bg-[#451a03]`，不含 `bg-[#7f1d1d]` 与 `border-red-900`（C16）。 |
| AC-64 | `[data-sgbh-quick-gather-unmined]` 的父 label 文本 `=== '只要未开采'`；`[data-sgbh-quick-gather-level-value].textContent` 匹配 `/^Lv\d+$/`，拖到 12 后 `=== 'Lv12'`（U-Q11 / U-Q14）；**默认配置下 `-state.textContent` 按 `QuickGather.stateText()` 的空闲行（逐字模板 `空闲 · …`），不再断言固定「未开启」文案**（U-Q3 作废，见 §9 变更记录）。 |
| AC-65 | `runtime.panels.root.style.boxSizing === 'border-box'`；`document.getElementById('sgbh-ui-classes').textContent` 含 `#sgbh-helper-root *,#sgbh-helper-root *::before,#sgbh-helper-root *::after{box-sizing:border-box}`（U-P10 / U-P11）。 |
| AC-66 | **集结监控卡 header 同排（G，U-F10b～U-F10o）**：`[data-sgbh-rally-monitor-head]` 恰 1 个且 `parentNode === [data-sgbh-rally-monitor]`（同父节点）；`[data-sgbh-session-btn="rally"].parentNode === headRow`，`[data-sgbh-rally-queue].parentNode.parentNode === headRow`（间隔一层 `min-w-0` 容器）；`headRow.children.length === 3`，内层文本序列 `集结监控\|开始\|行军队列未获取到，已暂停出征`（**顺序固定：标题 → 开始按钮 → 队列读数**）；`headRow.style.display === 'flex'`、`style.flexWrap === 'wrap'`、`style.alignItems === 'center'`、`style.gap === '8px'`；标题 `style.margin === '0'` 且 `style.flex === '0 0 auto'`；队列外层容器 `style.flex` 匹配 `/^1 1 auto$/` 且 `style.minWidth === '0'`；`[data-sgbh-rally-ally-info]` 的 `parentNode !== headRow` 且 `parentNode.parentNode === [data-sgbh-rally-monitor]`（盟友发起行仍在下一行、仍属本卡）；四类开关网格 `[data-sgbh-rally-monitor-switches]` 与 `data-sgbh-rally-monitor-switch` 四枚（`lvbu,alliance_camp,hero_rally,zhujiu`）不变。 |
| AC-67 | **关注发起人（加星）按同盟成员名单清理（H，R-G2 组，无新钩子）**：`AllianceData.data.MemberData.memberItemDataList` / `memberItemDataMap` 提供成员集合时 —— 名单含自己 → `known === true`、`via === 'AllianceData.MemberData'`，非成员的本地加星键（`alliance_war_collect<roleId>` 与 `<own>_alliance_war_collect<roleId>`）被 `removeItem` 删掉（`localStorage.getItem` 为 `null`）、成员键保留原值，`removed` / `kept` / `skipped` 计数与日志 `rally/follow-star-clean` 字段（`reason` / `via` / `removedMasks` 脱敏、含 `***`）一致；`rallyCacheRefresh('login-unlock')` 触发清理且日志 `fields.reason === 'login-unlock'`；显示层 `rallyFollowStarExport` 不再含非成员条目、`runtime.rallyFollowNames` 里非成员项被删而成员项保留；名单读不到 / 空名单 / 名单不含自己（`known === false`，`via` 分别为 `no-alliance-data` / `roster-empty` / `roster-missing-self`）→ `removed === 0`、本地键一个不少、显示层不过滤；`memberItemDataMap`（`Map`）形态同样可判已知。 |

### 8.1 宝藏候选倒计时（0.2.118，2026-12-24 用户截图反馈）

行为口径见 §2.8 / §5.6，设计侧见 `docs/panel-ia-design.md` §2.2 / §3 / §5.8（T-1）/ §6。断言全部落点在 `tests/test-treasure-wheel.mjs`（T20 组 → AC-68、T20b 组 → AC-69、T21 组 → AC-70），不新增测试文件、不改既有断言。

| 编号 | 断言 |
|---|---|
| AC-68 | **服务器时钟优先 + ceil + 只有 time 行渲染**（T20）：`CommonData` 的四种挂载形态依次命中 —— `cc.CommonData.Instance.serverCurrTime` → `cc.CommonData.instance.serverCurrTime` → `cc.CommonData.serverCurrTime` 自身 → `sysExportOfTop('CommonData')` 的 `Instance` —— 各档读到的服务器时钟都被 `_treasureServerNowMsOf()` 原样返回；读到 10 位秒值时返回 `秒值 × 1000`（归一成毫秒）。`treasureRemainSecOf` 按服务器时钟算（本地时钟比服务器快 6s 的场景下结果等于 HUD 那个数，不等于本地时钟结果）；`ceil` 口径（剩 1.4s → 2s，不是 1s）；字段本身是秒数（`remainTime`）时按秒返回、不经时钟。`renderCandidatesPanel()` 后：`stateKey === 'time'` 的两行各带 1 个 `data-sgbh-treasure-remain="1"`，其余行 0 个；文本按服务器时钟（`剩 01:11:08` 口径），不出现本地时钟渲染出的 `剩 01:11:14`；`ceil` 行渲染成 `剩 00:00:02` 而不是 `剩 00:00:01`；`time` 行带 `data-finish-ms="<finishMs>"`；`claim` 行不带 `data-finish-ms`（不渲染倒计时）；`over` 行不渲染倒计时（既不出现倒计时文本、也不出现「已结束」字样）。 |
| AC-69 | **读不到服务器时钟回退本地 `Date.now()`、不抛错**（T20b）：`CommonData` 无 `serverCurrTime` 时 `_treasureServerNowMsOf()` 返回 `null`（不抛错）；`_treasureNowMsOf()` 返回数字且与本地 `Date.now()` 相差在秒级以内；此时 `treasureRemainSecOf({ finishTime: 本地时钟 + 10s })` 仍落在 9～10s 之间（不返回 `null` / `NaN`）。 |
| AC-70 | **每秒 tick 只改文本 + 空转**（T21）：`Scheduler` 里存在 `ui.treasure-remain-tick`，`level === 'L'`、`intervalMs === 1000`、只注册 1 个；多次 `renderCandidatesPanel()` 后仍只有 1 个（不重复注册）。`updateTreasureRemainTexts(root)`：服务器时刻不变且文本没变 → 返回 0（不空写 DOM）；服务器时钟 +1s → 返回 1 且该节点 `textContent` 变为少 1s 的文本（既不是本地时钟渲染值，也不是盲目减 1）；剩 0.4s → `剩 00:00:01`（ceil）；过点 → `已到期`，之后再跑返回 0（不反复改写）；`data-finish-ms` 缺失或非法的节点文本保持原样。面板关闭时 tick 直接返回（节点文本不变）；面板打开后调度器跑一拍使文本走少 1s。 |

### 8.2 调度任务详情折叠调试区（0.2.118，用户要求 ②）

行为口径见 §2.4 / §4.3，设计侧见 `docs/panel-ia-design.md` §2.5 / §5.10（D-1 / D-2）/ §6。断言全部落点在 `tests/test-core-ui.mjs` 的 `U-S` 组（**U-S1 ～ U-S45**，含 `U-S19a`～`U-S19h`、`U-S20a`～`U-S20c` 这类字母后缀子条；**不写死总数**，条数以 `docs/dev-notes.md` §6 当次表为准），不新增测试文件、不改既有断言（旧 `U-N6` 关于 `data-sgbh-debug-section-toggle` 仍成立）。

| 编号 | 断言 |
|---|---|
| AC-71 | **默认折叠 + 文档序 + 两枚新钩子**（U-S1 ～ U-S9）：`findByAttr('data-sgbh-debug-sched-toggle').length === 1`、`findByAttr('data-sgbh-debug-sched-body').length === 1`；`[data-sgbh-tab-page="logs"]` 子节点序为 `[data-sgbh-debug-body]` → 紧接 toggle → 紧接 sched-body → 「当前状态」子标题之后，且 `[data-sgbh-logbox]` 仍是最后一个子元素；`findByAttr('data-sgbh-debug-section-toggle').length === 0`。默认态：`[data-sgbh-debug-sched-body].style.display === 'none'`、`children.length === 0`（折叠不建行）、标题 `/^▸/` 且含 `调度任务详情（`、`aria-expanded === 'false'`、`role === 'button'`、`tabindex === '0'`。注册 fake 任务后跑一次 `refreshDebugViewFn()`：标题含 `调度任务详情（{Scheduler.list().length}`、含 `urgent 1`，仍 `display === 'none'`、`children.length === 0`。 |
| AC-72 | **点击 / Enter / Space 展开 + 字段完整 + 刷新保持与节点复用**（U-S15 ～ U-S24）：点标题后 `display === 'block'`、`aria-expanded === 'true'`、标题 `/^▾/`；行数 = `Scheduler.list().length`，每行两列（id 列 `w-36` + 详情列）；详情串以 `level/priority` 开头（`L/P3`、`H/P1`）、含 `场景 {scenario}` / `周期` / `下次 +x` 或 `已过期` / `运行中` 或 `已停止` / `runs N` / `errors N` / `avg x / max x` / `slow N` / `顺延 N` / `超限 N`（后两项恒显）；urgent 任务带 `urgent` 与 `deadline 剩余 x`，无 deadline 的任务写 `deadline —`。再跑一次 `refreshDebugViewFn()`：仍 `display === 'block'`、行数不变、首行仍是同一节点对象（增量同步、不重建 DOM）。`keydown Enter` 展开、`keydown ' '` 折叠，与 click 等效。 |
| AC-73 | **折叠不重建行 + 再次展开即最新 + 空态 + 实现约束**（U-S25 ～ U-S45）：再点标题折叠后 `display === 'none'`、`aria-expanded === 'false'`，既有行数与行文本逐字不变（不清空、不重建）；折叠期间新增任务后 `Scheduler.list().length` +1、标题计数同步更新、行数不变、行文本不变；再次展开 → 新任务行出现、行数 = 新的 `list().length`。清空任务后：标题计数 `调度任务详情（0`、仍可展开、body 恰 1 行且含 `当前没有调度任务`。实现约束：`userscript/src/64-ui-log-debug.js` 源码无 `innerHTML`、无 `querySelector` / `querySelectorAll`，且含 `data-sgbh-debug-sched-toggle` 与 `data-sgbh-debug-sched-body` 两个字面量；折叠项是视图态 —— 不写配置（`normalizeProfile` / envelope 无新增键，§3.2 不变）、不落盘、不写新日志。 |

### 8.3 调试页「当前状态」新增「今日宝藏操作」行（0.2.118，用户要求）——— **已作废（0.2.119，被 AC-75 / AC-76 取代）**

> **已作废（0.2.119）**：本节 **AC-74 整条作废**（用户 2026-12-24 要求把宝藏记录放到宝藏面板）。现行口径见 **§8.4（AC-75 / AC-76）**，行为口径见 §2.9，设计侧见 `docs/panel-ia-design.md` §2.2 / §5.12（D-4）。本节原文（AC-74 的 7 行序列、调试行摘要文案、隐私与存储侧口径）**保留为当批留档**；其中存储侧 T27 组仍成立（当天流水 `sgbh_treasure_ops_v1` 的写路径未改），但**不再有界面读它**，新的历史键是 `sgbh_treasure_ops_history_v1`（T28 组，见 AC-76）。

行为口径见 §2.4 / §3.5，设计侧见 `docs/panel-ia-design.md` §2.5 / §3 / §5.11（D-3）/ §6。断言主落点 `tests/test-core-ui.mjs` 的 `U-T` 组（行、文案、隐私、无新钩子、节点复用），存储侧语义落点 `tests/test-treasure-wheel.mjs` 的 `T27` 组（按档案 + 本地日落桶、跨重载、跨天清空、上限 200、只记 help / rob）；**条数以 `docs/dev-notes.md` §6 当次表为准，不在本文件写死断言总数**。

| 编号 | 断言 |
|---|---|
| AC-74 | **「当前状态」新增第 7 行「今日宝藏操作」（U-T 组 + T27 组，无新钩子）**：`[data-sgbh-debug-state]` 的子节点标签序列 `join(',') === '锁定,登录档案,查找会话,已扫描格,地图登记,运行环境,今日宝藏操作'`（原 6 行顺序不变、共 7 行）；当天没有 help / rob 记录时该行值文本 `=== '暂无'`；发 help + rob（未回包）后值文本含 `帮助 成功 0 / 待定 1 / 失败 0`、`抢劫 成功 0 / 待定 1 / 失败 0`，并匹配 `/最近 \d\d:\d\d:\d\d 抢劫 380\*\*\*102 待定/`；回包 `code=0` / `code!=0` 后分别变 `帮助 成功 1 / 待定 0 / 失败 0` 与 `抢劫 成功 0 / 待定 0 / 失败 1` 且「最近」段改判「成功」/「失败」；再发一条 help 后 `帮助 成功 1 / 待定 1 / 失败 0` 且「最近」切到新那条。隐私：值文本不含完整 id 与目标名。无新钩子：该行 `Object.keys(row.attrs).length === 0`（沿用 `_dbgRow`）、`className` 与既有行相同且两列结构、整表仍 7 行、行节点对象跨刷新复用。存储侧（T27 组）：初始无记录不落盘、`sent` 落一条按本地日落桶、回包只改同一条（不新增行）、`reward` 不入流水、锁定 / 缺 id / 未知 action 不记账、换档案不混账、重载当天仍在、跨天清空旧日、每天上限 200（超出截最旧）、存储读 / 写抛错不影响发包与汇总。 |

### 8.4 宝藏页「宝藏历史记录」区 + 调试页删除两处（0.2.119，2026-12-24 用户要求）

行为口径见 §2.9 / §2.4，设计侧见 `docs/panel-ia-design.md` §2.2 / §2.5 / §3 / §5.12（D-4 / D-4a）/ §6。断言主落点 `tests/test-core-ui.mjs` 的 `U-TH` 组（宝藏历史区）与 `U-T` 组（调试页清理：无今日宝藏操作行 / 无 `debug-al-*` / 当前状态 6 行 / DOM 序 / 2s 刷新不重建），存储侧语义落点 `tests/test-treasure-wheel.mjs` 的 `T28` 组（历史键 per profile / 跨天不清 / 上限 300 / 就地改判 / 只掩码）；**条数以 `docs/dev-notes.md` §6 当次表为准，不在本文件写死断言总数**。

| 编号 | 断言 |
|---|---|
| AC-75 | **宝藏页新增「宝藏历史记录」区（U-TH 组；唯一新钩子 `data-sgbh-treasure-history-row`）**：`[data-sgbh-map-tre-list]` 内 `findByAttr('data-sgbh-board-section="treasure-history"').length === 1`，且它在 `[data-sgbh-board-section="treasure"]`（宝藏候选区）**之后**（不遮候选）；`[data-sgbh-section-title="宝藏历史记录"]` 文案 `宝藏历史记录 ({全量条数})`、`[data-sgbh-section-tail="宝藏历史记录"]` 文案 `成功 X · 失败 Y · 待定 Z`（全量统计）。空态：无记录时标题 `宝藏历史记录 (0)`、tail `成功 0 · 失败 0 · 待定 0`、`[data-sgbh-board-empty="treasure-history"]` 存在且文案 `暂无宝藏历史记录。`、历史行 0 个。行格式：发 2 条（`rob` 目标名 `路人乙` / `help` 目标名 `盟友甲`，一条回包 `code=0`、一条 `code!=0`）后渲染 2 行，**倒序（新在前）** —— 首行 = 抢劫 / 掩码 `380***202`、次行 = 帮助 / `盟友甲` / 掩码 `380***201`；每行匹配 `/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/`，五段以 ` · ` 连接；结果字单独着色（成功 `#34d399`、失败 `#f87171`、待定 `#fbbf24`），其余文本 `#94a3b8`。隐私：整段 HTML 不含完整 id、不含超出 24 字的长目标名原文。只读：每行内无 `button`、无 `data-sgbh-treasure-goto` / `-markrob` / `-delete`。唯一新钩子：历史区只用既有 `board-section` / `section-title` / `section-tail` / `board-empty` + 新钩子 `data-sgbh-treasure-history-row`；`[data-sgbh-board-section="caravan"]` 的 HTML 不含 `treasure-history`（马车区不受影响）；宝藏候选区 / 品级筛选 / 倒计时节点不受影响。 |
| AC-76 | **历史刷新 · 最多 100 行 · 全量统计 · 存储侧（U-TH 组 + T28 组）**：刷新 —— `autoSend` 记一条 `sent` 后**未经手动重渲染**即看到历史区计数变化（`refreshTreasureOpsPanel('send')` 触发一次 `renderCandidatesPanel`，N 条记录触发 N 次刷新）；`handlePitReply` 回包后仍同样行数（**就地改判、不新增行**），tail 变 `成功 1 · 失败 1 · 待定 0` 且两行结果词分别改判「成功」/「失败」，再回包一条后 tail 继续更新（成功 2 / 失败 1 / 待定 104 口径）。上限与全量统计 —— 历史 107 条时标题 `宝藏历史记录 (107)`、**只渲染 100 行**、tail 含 `显示最近 100 / 共 107`、统计按全量（`成功 1 · 失败 1 · 待定 105`）。存储侧（T28 组，落点 `tests/test-treasure-wheel.mjs`）：初始不发包不落 `sgbh_treasure_ops_history_v1` 键、`autoSend(help)` 落 1 条且 `store.version === 1`、`date` = 本地日、`time` 与 `at` 同口径、字段含 `action / result / code / idMask / target / x / y / gridX / gridY / fromSaved / savedVia`、`target` 截 24 字、**历史里不出现完整 id**、当天流水仍写 `sgbh_treasure_ops_v1`（T27 口径不变）；回包 `code=0` / `code!=0` 就地改判 `ok` / `failed`（保持原 `at` / `time` / `date`、不新增行）、重复回包不新增且不改别的动作、发送抛错把那条 `sent` 改判 `failed`（带 `err`、`code: null`）；**跨天历史不清**（旧日记录仍在）而当天流水清旧日；**跨档案隔离**（换档案看不到别人的历史，档案读不到落 `_` 兜底桶且与真实档案桶互不干扰）；**每档案上限 300 条**（发 305 → 300）。 |

## 9 变更记录（用户 2026-12-24 真机反馈与截图反馈 G / H，替代 R-21-4 / R-21-9；0.2.119 宝藏历史轮作废 AC-74；末行 0.2.119 页签改名轮：日志 → 调试）

**变更依据**：用户 2026-12-24 真机验收反馈 ①「一键采集不需要开关」；②「资源等级不对」；③「开始采集失效」；④「宝藏保护 / 劫掠无效」；⑤「查找马车只显示一个」。① 与 ② 直接改写本规格的口径（下文两条），③④ 是逻辑缺陷（修复落点在 `18-quick-gather.js` 的启动 / 重置路径与 `23-panel-queries.js` / `60-ui-frame.js` 的宝藏自动执行刷新链路，不改本规格的界面结构），⑤ 的候选口径改写落在 `docs/feature-spec.md` §3.5 与 §2.2.1 / §2.2.4（候选列出全部品质、按 proto 来源 → 品质 → 奖励 → 最近时间排序；**「取前 5」的数量上限已被本文件 §5.7 与下方「追加依据（马车候选不设数量上限）」覆盖 —— 现为全部显示、不截断**，金色判定仍只认 `quality === 5`）。判定落点见 `docs/panel-ia-design.md` §5.6（O-1 ～ O-3；其中 **O-3 的 5 条上限由同文件 §5.9 C-1 覆盖**）。

**追加依据（用户截图反馈，2026-12-24，0.2.118）**：G「集结监控卡的标题 / 开始·停止按钮 / 队列读数竖排占三行」；H「离盟后加星条目仍留在关注发起人卡里、显示成『未知用户名（…）· 本地』」。两项只改界面呈现与显示口径，不改信息架构、不发新包；判定落点见 `docs/panel-ia-design.md` §5.7（G-1 / H-1），验收见本文件 §8（AC-66 / AC-67）。

**追加依据（用户截图反馈，2026-12-24，0.2.118）**：宝藏候选倒计时滞后 —— 同一个探宝中条目，游戏 HUD `01:11:02` / 面板候选行 `01:11:08`（差 6s）。只改倒计时的时钟与刷新方式（官方服务器时间 + 每秒 tick 只改文本），不改信息架构、不改候选排序 / 过滤、不发新包；判定落点见 `docs/panel-ia-design.md` §5.8（T-1），验收见本文件 §8.1（AC-68～AC-70）。

**追加依据（用户后续决定，2026-12-24，0.2.118：马车候选不设数量上限）**：马车候选**不做数量限制，发现到的都显示** —— 覆盖上一条 0.2.118 反馈⑤里「排序取前 5（`topN`）」的数量上限。只改数量口径与 `caravan.topN` 配置的处置（移除并忽略旧存档），不改信息架构、DOM 结构 / 钩子、排序、金色判定与详情请求、TTL、会话与发包边界；无新钩子（`docs/panel-ia-design.md` §6 计数当时为 22，0.2.118 调度详情轮后为 24（见 §4.3））。行为口径见本文件 §5.7，设计侧判定见 `docs/panel-ia-design.md` §5.9（C-1）与 §2.2 / §5.6 O-3 的覆盖标注。

**同轮非 UI 变更（不在本规格的界面口径内）**：宝藏的到期自动任务 `treasure.auto-task` 在调度器层改为 `urgent: true`（**H 级、`intervalMs: 1000`**），到期判定按**官方服务器时钟**（`CommonData.Instance.serverCurrTime`，回退链同 §2.8）而不是本地时钟。它属调度层待遇，**不改界面、无新钩子、不改 §6 计数**；本规格内与宝藏相关的界面口径仍只有 §2.8 的倒计时节点与走秒（`data-sgbh-treasure-remain` / `ui.treasure-remain-tick`）。

**追加依据（用户要求，0.2.118）**：① 调度器的场景窗口调度（见 §9 末两行与 `docs/panel-ia-design.md` §5.10 D-2）—— 只改调度待遇与排序，界面可见变化仅调试区 `调度队列` / `宝藏自动任务` 两行文案，无新钩子；② 调试页「调试」分区新增默认折叠的「调度任务详情」面板（判定见 `docs/panel-ia-design.md` §5.10 D-1，规格侧口径见本文件 §2.4 / §4.3 / §8.2 AC-71～AC-73）。

| 日期 | 变更 | 替代 | 落点 |
|---|---|---|---|
| 2026-12-24 | **用户 2026-12-24 真机要求取消开关 / 确认，替代 R-21-4**：一键采集卡删掉 `data-sgbh-quick-gather-enable` / `-confirm` / `-ok` / `-cancel` 四个钩子与「开启需一次内联确认」；控件顺序改为 标题「一键采集」→ 资源等级行 → 「只要未开采」→ `-toggle` → `-state`；门禁 `-toggle.disabled = locked || 协议缺失`（title 只三档：已锁定 / 协议缺失 / 空）；`-state` 锁定外一律 `QuickGather.stateText()`，**无「未开启」态**；点 `-toggle` 直接开始 / 停止，不写 `enabled` 配置；`enabled` 降为**保留但不读不写的私有历史字段**；`switchTab` 切页收起删掉该确认块选择器 | R-21-4（§4.3 / QG-01 / QG-02 / QG-16 / AC-60 的开关与确认条款，`U-Q1`～`U-Q10`、`U-Q16`～`U-Q16e` 作废；切页复位判 **N/A**）；钩子清单 24 → 20（`docs/panel-ia-design.md` §6） | §4.2、§4.3、§4.6、§5.4（QG-01/02/16）、§7 第 3 / 5 项、§8（AC-60 / AC-64）、`docs/panel-ia-design.md` §2.1 / §3.1 / §6 / §5.6 |
| 2026-12-24 | **资源等级上限改按官方 `UiMapSearch` 公式**：非 K 服 7、K 服 8、K 服且 ZF 赛季 ≥3 为 9（读 `SeasonMgr.instance.getIsInKServer()` 与 `ZFSeasonMgr.instance.getCurZFSeasonId()`）；读不到 K 状态按 7，K 服读不到赛季按 8；`resLevel` 超过 `max` 时 clamp；不再有 `max=1` / 滑块禁用 / `title`「等级上限未知」分支（`max` 恒为 7 / 8 / 9） | R-21-9（原「只接受 `QuickGather.levelLimitOf()` 从 `GcMapSearchInfo` 读到的值、禁止 7 / 8 / 9」的口径，`U-Q12` 的 `{max:null}` 分支作废） | §4.2（`resLevel`）、§4.3（等级上限段）、§5.4（QG-04）、§7 第 10 项、§8（AC-63）、`docs/panel-ia-design.md` §2.1 / §5.6 O-2 |
| 2026-12-24 | **用户截图反馈 G（集结监控卡同排 header）**：卡 `data-sgbh-rally-monitor` 内新增 header 行 `data-sgbh-rally-monitor-head`（`display:flex; align-items:center; flex-wrap:wrap; gap:8px`），标题「集结监控」（`margin:0` 抵消 `cardT`、`flex:0 0 auto`）+ `data-sgbh-session-btn="rally"` 开始/停止按钮（`flex:0 0 auto`）+ `data-sgbh-rally-queue` 队列读数（外层 `flex:1 1 auto; min-width:0`）同属一行；盟友发起行 `data-sgbh-rally-ally-info` 与四类开关网格 `data-sgbh-rally-monitor-switches` 仍在下方；窄屏 320px 由队列读数折行、不溢出；**钩子清单 20 → 21**（`docs/panel-ia-design.md` §6） | 旧三行竖排（按钮独占一行、队列行、盟友发起行各自分行） | §2.3、§2.7（G）、§4.3（钩子表补登记）、§8（AC-66）、`docs/panel-ia-design.md` §2.1 / §4 / §5.7 G-1 / §6、`docs/feature-spec.md` §2.2 / §2.2.2 |
| 2026-12-24 | **用户截图反馈 H（加星名单登录清理）**：每次 `login-unlock` 与每次 `rallyCacheRefresh` 用当前同盟成员名单（`AllianceData.data.MemberData.memberItemDataList` / `memberItemDataMap`）核对本地加星键 `alliance_war_collect<roleId>` / `<own>_alliance_war_collect<roleId>` —— 成员保留、非成员 `removeItem` 删键；显示层过滤非成员条目并清 `runtime.rallyFollowNames` 非成员项；名单未知（读不到 / 空 / 不含自己）不删任何键；日志 `rally/follow-star-clean`（`removed / kept / skipped / via / removedMasks`，掩码）；**UI 无新钩子**（日志不是钩子） | 旧口径「本地加星只读不清理」（离盟后仍显示「未知用户名（…）· 本地」） | §2.3、§2.7（H）、§8（AC-67）、`docs/panel-ia-design.md` §2.1 / §5.7 H-1、`docs/feature-spec.md` §2.2 / §3.8.1 |
| 2026-12-24 | **用户后续决定（马车候选不设数量上限，0.2.118）**：马车候选发现多少显示多少、**不截断、不再受 `topN` 限制** —— `PanelQueries.computeCaravanTop5()` 保留函数名（历史兼容）但返回 TTL 过滤后的**全部候选**，排序（proto 来源优先 → 品质降序 → 奖励降序 → 最近时间）、TTL（120s）、金色判定（`quality === 5`）与「只对金色发详情请求」全部不变；`runtime.boardCounts.caravanTotal` = TTL 过滤后的全部候选数，**区段头「马车候选 (N)」的 N = 已显示数 = `caravanTotal`**；**`caravan.topN` 移除并忽略旧存档**（归一化只认 `caravan.enabled`，不读不写回，见 §3.3）；日志 `caravan/candidates` 写 `total` / `listed`（相等）+ `limitedByTopN: false`，**无 `topN` 字段**，`items`（前 8）只是日志样例（`samplePaths` 与 `caravan/verify` 摘要日志已于 2026-12-28 删除）；**无新钩子**（`docs/panel-ia-design.md` §6 计数当时为 22，0.2.118 调度详情轮后为 24（见 §4.3）） | 上一条 0.2.118 反馈⑤的「排序取前 5（`topN`）」「已显示数 = `min(caravanTotal, topN)`（≤5）」（`docs/panel-ia-design.md` §5.6 O-3 的数量上限部分） | §5.7、§3.3、§9；`docs/panel-ia-design.md` §2.2 / §5.6 O-3 覆盖标注 / §5.9 C-1 / §6；断言落点 `tests/test-caravan.mjs`（E1 / E2 / E3 组）与 `tests/test-config-io.mjs`（B7b） |
| 2026-12-24 | **同轮非 UI（宝藏自动任务调度，不改界面、无新钩子）**：`treasure.auto-task` 改为 `urgent: true`（**H 级、`intervalMs: 1000`**），到期判定用**官方服务器时钟** `CommonData.Instance.serverCurrTime`（回退本地 `Date.now()`），不再被 H 级预算位顺延到下一拍 | 旧口径（同等 H 级普通任务，按预算排队；到期判定按本地时钟） | 调度层，不在本规格界面口径内；本规格内宝藏界面口径仍是 §2.8 / §5.6（`data-sgbh-treasure-remain` / `ui.treasure-remain-tick`，AC-68～AC-70 不变）；调度口径见 `docs/feature-spec.md` 调度章节 |
| 2026-12-24 | **用户截图反馈（宝藏候选倒计时滞后，HUD `01:11:02` vs 列表 `01:11:08`，0.2.118）**：`stateKey === 'time'`（探宝中）行渲染 `<span data-sgbh-treasure-remain="1" data-finish-ms="{finishMs}">剩 HH:MM:SS</span>`（`claim` / `over` 行不渲染倒计时）；显示时钟优先官方 `CommonData.Instance.serverCurrTime`（毫秒，四档回退链见 §2.8，都读不到才回退本地 `Date.now()`），剩余秒数走官方 ceil 口径 `Math.ceil((finishMs − nowMs) / 1000)`；每秒由 L 级任务 `ui.treasure-remain-tick`（`intervalMs: 1000`）只改这些节点的文本，不重渲染整表、不依赖候选重渲染；面板关闭 / 无该节点时 tick 直接返回；**钩子清单 21 → 22**（`data-sgbh-treasure-remain`；同节点的 `data-finish-ms` 是数据属性、`ui.treasure-remain-tick` 是任务 id，两者都不是钩子、不进计数） | 旧口径：倒计时只在 `renderCandidatesPanel` 渲染时按本地 `Date.now()` 写一次静态文本（候选清单约 10s 才重绘，最长落后一个刷新间隔，且与 HUD 用的服务器时钟差几秒） | §2.8、§4.3（钩子表补登记 + 计数 21 → 22）、§5.6、§7（行号校准）、§8.1（AC-68～AC-70）、`docs/panel-ia-design.md` §2.2 / §3 / §5.8 T-1 / §6 |
| 2026-12-24 | **用户要求 ②（调试页「调试」分区新增「调度任务详情」折叠面板，0.2.118；0.2.119 页签改名后本页显示名为「调试」）**：调试页「调试」区、`data-sgbh-debug-body` 之后、「当前状态」子标题之前新增折叠项 —— 标题行 `data-sgbh-debug-sched-toggle`（`div`，`role=button` / `tabindex=0` / `aria-expanded`，文案 `▸/▾ 调度任务详情（N）`，有 urgent 时 `（N · urgent M）`）+ 折叠体 `data-sgbh-debug-sched-body`（默认 `display:none` 且 0 行；展开 `display:block; max-height:220px; overflow-y:auto`）；click / `Enter` / `Space` 切换；2s 的 `refreshDebugView()` 保持展开态、只刷标题计数与 `aria-expanded`，折叠时不建行也不更新既有行，再次展开即渲染最新；无任务空态一行「当前没有调度任务」；每任务一行两列（id 列 `w-36` + 详情串，字段顺序见 §2.4）；纯视图态（不写配置、不落盘、无新日志、无 `innerHTML` / `querySelector`）；**钩子清单 22 → 24**（`docs/panel-ia-design.md` §6） | 本页调试区只有「调度队列」一行汇总、看不到逐任务明细；§2.4 旧句「本页不新增折叠控件与折叠钩子」按 0.2.118 修订收窄（`logbox` 仍是最后子节点、高度口径不变，AC-59 的 `data-sgbh-debug-section-toggle` 仍 0 个） | §2.3、§2.4、§4.3（钩子表 +2、计数 22 → 24）、§7（行号校准）、§8.2（AC-71～AC-73）、§9；`docs/panel-ia-design.md` §2.5 / §5.10 D-1 / §6；断言落点 `tests/test-core-ui.mjs` 的 `U-S` 组（U-S1 ～ U-S45） |
| 2026-12-24 | **同轮调度层（用户要求 ①：场景窗口调度，0.2.118）的界面临界登记**：调度器按 `scenario`（`rally → treasure → mobcamp → quickgather → session → ui → maintenance → discovery → identity → other`）与 `priority`（`P0…P4`）排 urgent（都有 deadline 按 `deadlineAt` 升序 EDF，同 deadline 按场景固定次序）；`treasure.auto-task` 只在与最近到期相距 ≤ 30s 的窗口内为 `H/urgent`、窗口外只留 `treasure.auto-watch`（`L / 15000ms`）兜底；`rally.session-tick` 只在 `rallyJoinWindow` 成立时为 `urgent`（否则 `M` 普通节拍）；`ui.list-flush` 降为 `L`。**界面可见变化只有调试区两行文案**：`调度队列` 写 `任务 N · urgent M · 运行 R · 错误 E · 延迟 L`；`宝藏自动任务` 写 `窗口内 · H/urgent 待发（到点对齐）` / `兜底观察 · 15000ms（L）` / `空闲`。**不改信息架构、无新钩子**（计数仍 24） | 旧：`treasure.auto-task` 常驻 `H/urgent`；`rally.session-tick` 常驻 `urgent`；`ui.list-flush` 占更高档预算位 | §2.4（「调度任务详情」折叠块末条）、§9；`docs/panel-ia-design.md` §2.5 / §5.10 D-2；调度口径本身落 `docs/feature-spec.md` 调度章节与 `docs/product/decisions/` |
| 2026-12-24 | **用户需求（宝藏帮助 / 抢劫当天流水 + 调试「当前状态」新增「今日宝藏操作」行，0.2.118）**：13/30 把 help / rob 落盘到 `sgbh_treasure_ops_v1`（按「档案 + 本地日」分桶、跨重载保留、跨天清空、每天上限 200 条、只记 help / rob 而 `reward` 不记、id 只存掩码）；`64-ui-log-debug.js` 在 `[data-sgbh-debug-state]` 原 6 行之后追加第 7 行 `['今日宝藏操作', 摘要]`，摘要取 `AntiqueProto.treasureDailyOpsSummary()` —— 无记录写 `暂无`，有记录写 `帮助 成功 n / 待定 n / 失败 n · 抢劫 成功 n / 待定 n / 失败 n · 最近 HH:MM:SS 动作 掩码 结果`；计数语义 成功 = 回包 `code === 0`、待定 = 已发未回包、失败 = `code !== 0` 或发送抛错；沿用既有 2s 刷新（只改文本、不重建节点、节点复用）；**无新钩子**（`docs/panel-ia-design.md` §6 计数仍 24）；该键是**用户数据、不是配置**（不进 `runtime.config` / envelope / 导入导出） | 旧：宝藏只有「当天还能做几次」的门禁计数（`sgbh_treasure_daily_v1`），没有「今天做过什么」的流水；调试区「当前状态」只 6 行，看不到帮助 / 抢劫结果 | §2.4、§3.5、§6（持久化键例外登记）、§7（行号校准）、§8.3（AC-74）、§9；`docs/panel-ia-design.md` §2.5 / §3 / §5.11 D-3 / §6；断言落点 `tests/test-core-ui.mjs` 的 `U-T` 组、`tests/test-treasure-wheel.mjs` 的 `T27` 组 |
| 2026-12-24 | **用户要求（截图反馈：调试页圈出「集结自动加入清单 (7)」，原话「这个不需要，需要的是宝藏的历史记录，放到宝藏的面板中」，0.2.119）**：① 调试页删除两处 —— 「集结自动加入清单」整块（`data-sgbh-debug-al-title` / `data-sgbh-debug-al-list`、`_alRows`、`_dbgSigs.al` / `_dbgRows.al`、`rallyAutoJoinListExport` 读取）与「当前状态」的第 7 行「今日宝藏操作」（`_treasureOpsRowText` / `treasureDailyOpsSummary` 在调试页的调用），**当前状态恢复 6 行**（`锁定 / 登录档案 / 查找会话 / 已扫描格 / 地图登记 / 运行环境`，顺序不变），DOM 序为 日志卡 → 「调试」→「定时任务」+`debug-body` → 调度任务详情 toggle/body（默认折叠）→「当前状态」+`debug-state` → `logbox`（最后子节点）；② 宝藏页 `renderCandidatesPanel` 在「宝藏候选」区段之后新增区段 `data-sgbh-board-section="treasure-history"`：标题 `宝藏历史记录 (N)`、tail `成功 X · 失败 Y · 待定 Z`（> 100 条追加 ` · 显示最近 100 / 共 N`）、空态 `暂无宝藏历史记录。`、最多 100 行倒序、每行 `data-sgbh-treasure-history-row="1"` 文本 `YYYY-MM-DD HH:MM:SS · 帮助\|抢劫 · 目标名 · idMask · 成功\|待定\|失败`、结果色成功 `#34d399` / 失败 `#f87171` / 待定 `#fbbf24`（只包结果字）、行只读无按钮、只掩码、`esc` 转义；③ 新持久化键 `sgbh_treasure_ops_history_v1`（per profile、跨天不清、每档案 300 条、只记 help / rob、`target` 截 24 字），`autoSend` 记 `sent` / `handlePitReply` 回包后就地改判并调 `refreshTreasureOpsPanel` 刷新宝藏页（重入保护）；旧键 `sgbh_treasure_ops_v1` 与其 summary API 保留在内部但不再有界面读它；**钩子清单 24 → 25**（唯一新增 `data-sgbh-treasure-history-row`；`board-section` / `section-title` / `section-tail` / `board-empty` 沿用候选区既有属性；删除的 `debug-al-*` 从未在计数内） | **作废 AC-74 / 设计 §5.11 D-3（今日宝藏操作行）** —— 记录不再出现在调试页，改由 AC-75 / AC-76（设计 §5.12 D-4 / D-4a）承担；§2.4 原「三个静态子标题」→ 两个；AC-17 / AC-62 按两枚 `debug-al-*` 各 0 个改口径 | §2.3、§2.4、§2.9（新增）、§3.5、§4.3（计数 24 → 25）、§6（持久化键例外）、§7（行号校准）、§8.4（AC-75 / AC-76）、§8.3（AC-74 作废）；`docs/panel-ia-design.md` §2.2 / §2.5 / §3 / §5.11（作废）/ §5.12（D-4 / D-4a）/ §6；断言落点 `tests/test-core-ui.mjs` 的 `U-TH` 组与 `U-T` 组、`tests/test-treasure-wheel.mjs` 的 `T28` 组 |
| 2026-12-24 | **用户要求（顶层页签「日志」改名「调试」，0.2.119）**：用户 2026-12-24 要求「把『日志』页改名为『调试』」。**只改用户可见的页签按钮文案** —— `userscript/src/60-ui-frame.js:539` `tabButton('日志','logs')` → `tabButton('调试','logs')`，可见 6 枚页签读作 `总览 · 马车 · 宝藏 · 集结 · 设置 · 调试`；**页 id 仍 `logs`**（`data-sgbh-tab-page="logs"`、`data-sgbh-tab-btn="logs"`）、切页别名 `debug → logs` 与兼容属性 `data-sgbh-tab-page-legacy="debug"` 不变（§2.2）、**DOM 序与全部 `data-sgbh-*` 钩子不变（钩子计数仍 25，见 `docs/panel-ia-design.md` §6）**；页内**日志内容对象术语保留不改** —— 日志卡 / 日志等级 / 日志筛选 / 导出日志 / 清空日志 / 日志框 `data-sgbh-logbox` / 日志缓冲区 / 日志区；不写新日志、不发包、不加配置键、不改版本号 | 旧显示名（页签文案「日志」）与文档里该页的旧称呼「日志页」；**行为与结构一律不变**，不是新页、不是新 id、不是重命名钩子 | §1（页签名单）、§2.1（第 6 行页签名）、§2.3（页名）、§2.4（标题 + 页签名）、§4.3（钩子说明所在页）、§5.1（AC-02 文案 / AC-16 页称）、§7（行号校准）、§9；`docs/panel-ia-design.md` §1 / §2.5 / §3 / §5.13 / §6；断言落点 `tests/test-core-ui.mjs` 的 `U-A2`（页签文案改 `总览,马车,宝藏,集结,设置,调试`） |

**追加依据（用户要求，截图反馈 2026-12-24，0.2.119）**：用户截图圈出调试页的「集结自动加入清单 (7)」，原话「这个不需要，需要的是宝藏的历史记录，放到宝藏的面板中」。同一批做两件事 —— 调试页删两处（集结清单 + 上一轮加的第 7 行今日宝藏操作，调试页只留调试该看的状态）、宝藏历史记录做成宝藏页自己的区块。不改信息架构、不发包、不加配置键；**唯一新钩子 `data-sgbh-treasure-history-row`**（`docs/panel-ia-design.md` §6 计数 24 → 25）。行为口径见 §2.9（宝藏历史区）与 §2.4（调试页 6 行 / DOM 序），设计侧判定见 `docs/panel-ia-design.md` §5.12（D-4 / D-4a），验收见本文件 §8.4（AC-75 / AC-76）。**旧 §5.11 / AC-74 已作废**，原文保留为留档。

**本轮（宝藏历史记录 + 调试页清理）只补文档**：只改 `docs/panel-ia-design.md` 与 `docs/panel-ia-and-config-io-spec.md`，未改任何 `.js`、`tests/`、版本号与其它文档（不 commit / push）；实现（`23-panel-queries.js` 的历史区、`13-treasure-antique.js` 的 `sgbh_treasure_ops_history_v1`、`30-antique-chat.js` 的 `refreshTreasureOpsPanel`、`64-ui-log-debug.js` 的两处删除）与断言（`tests/test-core-ui.mjs` 的 `U-TH` / `U-T` 组、`tests/test-treasure-wheel.mjs` 的 `T28` 组）已在当前工作树。

**本轮只补文档**：上述倒计时实现与 T20 / T20b / T21 断言已在本轮工作树（`50-session-core.js` / `23-panel-queries.js` / `63-ui-candidates.js` / `13-treasure-antique.js` 与 `tests/test-treasure-wheel.mjs`），本批未改任何 `.js`、`tests/` 与版本号，只补规格 / 设计登记与验收口径。

**保留不动的历史记录**：`docs/panel-ia-design.md` §5.5（R-21-4 ～ R-21-10 原文）与本文件 §7 决策表原文均按原样保留，只在被覆盖的条目前标注「已作废 / 已被 §5.6（设计）或 §9（本文件）取代」。R-21-5 / R-21-6 / R-21-7 / R-21-8 / R-21-10 继续有效。**§5.6（设计）O-3 的「取前 5（`topN`）」数量上限已由本文件 §5.7 与 §9「马车候选不设数量上限」一行覆盖（O-3 原文保留，只加覆盖标注）**；O-3 的其余口径（全部品质、排序、金色判定、TTL）继续有效。

**本轮（马车候选全量口径）只补文档**：只改 `docs/panel-ia-design.md` 与 `docs/panel-ia-and-config-io-spec.md`，未改任何 `.js`、`tests/` 与版本号；全量返回 / `caravan.topN` 忽略 / 日志字段的实现与断言（`tests/test-caravan.mjs` E 组、`tests/test-config-io.mjs` B7b）已在当前工作树。

**本轮（调度任务详情折叠调试区）只补文档**：只改 `docs/panel-ia-design.md` 与 `docs/panel-ia-and-config-io-spec.md`，未改任何 `.js`、`tests/` 与版本号（不 commit / push）；折叠面板与场景窗口调度的实现及 `tests/test-core-ui.mjs` 的 `U-S` 组断言已在当前工作树。`docs/feature-spec.md` 与 `docs/product/decisions/` 由 PM 负责同步，`docs/dev-notes.md` 由主线程维护，本轮不动。

**追加依据（用户需求，0.2.118）**：用户原话「宝藏的帮助和抢劫记录能不能保存当天的操作记录」。新增的是「落盘保存 + 只读回看」：13/30 把当天 help / rob 流水落到用户数据键 `sgbh_treasure_ops_v1`（按档案 + 本地日分桶、跨重载保留、跨天清空、每天上限 200、只记 help / rob），调试页「当前状态」加第 7 行只读汇总；不改信息架构、**无新钩子**（`docs/panel-ia-design.md` §6 计数仍 24）、不发包、不加配置键。行为口径见 §2.4 / §3.5 / §6，设计侧判定见 `docs/panel-ia-design.md` §5.11（D-3），验收见本文件 §8.3（AC-74）。

**本轮（宝藏操作流水 + 「今日宝藏操作」行）只补文档**：只改 `docs/panel-ia-design.md` 与 `docs/panel-ia-and-config-io-spec.md`，未改任何 `.js`、`tests/`、版本号与其它文档（不 commit / push）；流水落盘（`13-treasure-antique.js` / `30-antique-chat.js`）、调试行（`64-ui-log-debug.js`）与断言（`tests/test-core-ui.mjs` 的 `U-T` 组、`tests/test-treasure-wheel.mjs` 的 `T27` 组）已在当前工作树。

**追加依据（用户要求，2026-12-24，0.2.119：顶层页签「日志」改名「调试」）**：用户原话「把『日志』页改名为『调试』」。改动只有一处用户可见文案 —— `userscript/src/60-ui-frame.js:539` `tabButton('日志','logs')` → `tabButton('调试','logs')`；**页 id 仍是 `logs`、别名 `debug` 不变、DOM 与钩子不变（`docs/panel-ia-design.md` §6 计数仍 25）、页内「日志框 / 日志筛选 / 导出日志 / 清空日志 / 日志缓冲区」等日志内容对象术语保留不改**。行为口径见 §2.1（第 6 行）、§2.3 / §2.4（调试页），验收见 §5.1（AC-02 / AC-16），设计侧判定见 `docs/panel-ia-design.md` §5.13（L-1 ～ L-3）。

**本轮（页签「日志」改名「调试」）只补文档**：只改 `docs/panel-ia-design.md` 与 `docs/panel-ia-and-config-io-spec.md`，未改任何 `.js`、`tests/`、版本号与其它文档（不 commit / push）；`60-ui-frame.js:539` 的文案与 `tests/test-core-ui.mjs` 的 `U-A2` 期望串（`总览,马车,宝藏,集结,设置,调试`）已在当前工作树。

**追加登记（2026-12-25，FAB-DRAG：悬浮球可拖动 + 面板随浮球所在角落弹出 + 位置持久化）**：用户原话「sghb那个圆形的图标，能改成可以拖动的么，现在在右下角会挡住游戏本身的按钮」，并在确认问题上选「面板跟着浮球所在角落弹」；位置记忆用 `localStorage`。**本批不新增、不删除、不改名任何 `data-sgbh-*` 钩子** —— `docs/panel-ia-design.md` §6 计数**仍 26**，`tests/test-core-ui.mjs` 的 `HOOK_BASELINE`（实测 193 枚）与 `D-10` 三条断言（document 级去重属性名 = 基线 + `data-sgbh-debug-compare` = 194 枚）一枚不动；FAB 已由既有属性可定位（`fab` 自身带 `data-sgbh-fab-running`、子节点带 `data-sgbh-fab-badge`），拖动状态是普通 class `sgbh-fab-dragging`（与 `tw-sgbh` / `sgbh-sw` 同性质，不是钩子），`runtime.fabPos` 与 `runtime.fabReflowFn()` 是内部导出、不进钩子计数，`sgbh_fab_pos_v1` 是持久化键（存档键登记见 `docs/feature-spec.md` §3.12）、也不进钩子计数。**面板定位口径**（不改 §2 的页签与页内结构、不改面板内部与日志页）：面板按 FAB 中心与视口中线判四角（`cx >= W/2` 归右、`cy >= H/2` 归下），水平贴 FAB 所在视口侧 16px、垂直放到 FAB 另一侧并留 12px 净空，两种锚点都按 8px 夹取；**默认右下角（`right:16px;bottom:56px` + `mb-3`）与现状逐像素一致**（视口 1200×800 时 `left:744` / `top:156`），`bodyEl` 的 `w-[440px]` / `max-w-[94vw]` / `h-[72vh]` 与日志框高度 `calc(72vh - 210px)`（AC / `U-N4`）不变；FAB 在视口中带时面板夹取后允许重叠，此时 FAB `z-index:2` 恒在面板之上可点。重算只在初始化 / 拖动结束 / `resize` / `openPanel` 四处，拖动中不移动面板；**不进配置导入导出（§3）、不写 `sgbh_config_v1`、不分 profile、不发包、不写日志、不新增调度任务**。行为口径与验收见 `docs/fab-drag-spec.md`（AC-FD-01～AC-FD-47），决策见 `docs/product/decisions/2026-12-25-fab-drag-decisions.md`（FD-01～FD-15），设计侧判定见 `docs/panel-ia-design.md` §5.15。**本轮只补文档**：只改 `docs/fab-drag-spec.md`（新增）、`docs/product/decisions/2026-12-25-fab-drag-decisions.md`（新增）、`docs/feature-spec.md`、`docs/panel-ia-and-config-io-spec.md` 与 `docs/panel-ia-design.md`，未改任何 `.js`、`tests/`、版本号（不 commit / push）。

**追加登记（2026-12-25，FAB-VISUAL：悬浮球视觉 = 方案 B 双环徽章 + I1 六出冰花）**：用户已拍板「浮球美化采用**方案 B 双环徽章**底座 + 图标 **I1 六出冰花**」，参数以 Designer 预览文件为准（预览不入仓库，已逐项抄录进 `docs/fab-drag-spec.md` §9）。**本批不新增、不删除、不改名任何 `data-sgbh-*` 钩子** —— `docs/panel-ia-design.md` §6 计数**仍 26**，`tests/test-core-ui.mjs` 的 `HOOK_BASELINE`（实测 193 枚）与 `D-10` 三条断言（194 枚）一枚不动；新增的是**普通 class `sgbh-fab`**（与 `sgbh-fab-dragging` / `tw-sgbh` / `sgbh-sw` 同性质，不是钩子），图标走浮球 `::before` 伪元素（不产生 DOM 节点），字标靠 `font-size:0` 隐藏（`fab.textContent` 仍 `'sgbh'`，节点不删）。**信息架构与版面一律不变**：§2 的页签与页内结构、面板 `w-[440px]` / `max-w-[94vw]` / `h-[72vh]`、日志框高度 `calc(72vh - 210px)`（`U-N4`）、§3 状态矩阵、§4 窄屏降级、以及 2026-12-25 的拖动 / 四角落点 / `sgbh_fab_pos_v1` 全部不动；浮球尺寸仍 40×40（`w-10 h-10`）。**视觉口径**：底座四态（idle `#0f172a` / hover `#273449` / active `#334155` + `scale(.97)` / running `#0369a1` + `0 0 0 4px rgba(56,189,248,.22)` 光环，running hover 光环 5px），过渡只用 CSS（`background-color` / `border-color` / `box-shadow` / `color` / `transform`）；**背景一律 `background-color`、渐变只走 `background-image`，不用 `background` 简写**；22px 冰花图标经 `data:image/svg+xml` 挂在 `::before`（**不挂元素自身** —— 运行态内联 `background` 简写会把元素自身的 `background-image` 洗成 `none`），图标色写死 `%23f1f5f9`；**运行态内联色值（`#0369a1` / `#38bdf8` / `#f8fafc`）仍是唯一真源**，`refreshFabState` 一字不改；徽标由 `10px` / `1px` 切边改为 **`11px` / `2px solid #0f172a`**（仍须是 `fab.children[0]`，无新 DOM 节点）。**规则落点**：6 条视觉规则写进**既有 `#sgbh-ui-classes`**（不新增 `<style>` 元素、样式元素 id 集合不变），插在既有拖动 hover 抑制规则 `#sgbh-helper-root .sgbh-fab-dragging:hover{…}` **之前**（同权重 (1,2,0) 靠源序让抑制规则赢，抑制规则逐字不动），新规则**不含 `!important`**；不给 `#sgbh-helper-root` 加 `transform` / `filter` / `will-change` / `contain`；不读写存储键、不写日志、不发包、不新增调度任务、不新增外部资源（唯一新增的 http 串是 SVG 的 XML 命名空间 `http://www.w3.org/2000/svg`）。行为口径与验收见 `docs/fab-drag-spec.md` §9（视觉规格）/ §10（AC-FV-01 ～ AC-FV-30），决策见 `docs/product/decisions/2026-12-25-fab-visual-decisions.md`（FV-01～FV-10），设计侧判定见 `docs/panel-ia-design.md` §5.16。**本轮只补文档**：只改 `docs/fab-drag-spec.md`、`docs/product/decisions/2026-12-25-fab-visual-decisions.md`（新增）、`docs/feature-spec.md`、`docs/panel-ia-and-config-io-spec.md` 与 `docs/panel-ia-design.md`，未改任何 `.js`、`tests/`、版本号（不 commit / push）。
