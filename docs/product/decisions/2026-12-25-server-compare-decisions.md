# ServerCompare 新增服务器重算对比记录产品决策

日期：2026-12-25（UTC+8）· 决定人：Product Manager（用户已授权功能范围与口径）· 基线：`0.2.137`
范围：候选数据项的取舍、match 日志等级、节流、缺失处理、来源标记与硬边界（文中「调研」指已归档的早期重算差异调研，历史见 git）；**§4 追加决策（SC-11～SC-16）覆盖调试页汇总显示与核心信息持久化**。
依据：`docs/feature-spec.md`、`docs/dev-notes.md`、`docs/net-latency-spec.md`、当前源码（`userscript/src/15-server-compare.js`、`31-caravan.js`、`40-mobcamp-core.js`、`42-mobcamp-peek-session.js`、`43-mobcamp-attack.js`、`50-session-core.js`、`52-session-join.js`、`54-rally-daily.js`、`13-treasure-antique.js`、`18-quick-gather.js`、`23-panel-queries.js`、`16-net-latency.js`、`10-core.js`、`11-config.js`）与 `tests/test-server-compare.mjs`。
边界：本文件只落决定与验收口径，不改任何 `.js` / `tests/` / 分发件；实现按 `docs/server-compare-spec.md`（下称「规格」）§7 的 AC 落盘。文档落点：规格 `docs/server-compare-spec.md`；摘要回写 `docs/feature-spec.md` §1 / §3.10 / §3.16 / §5。

## 1 决策索引

| 决策号 | 主题 | 结论一句话 | 状态 |
|---|---|---|---|
| SC-01 | 范围与排除 | 纳入调研 §5 的 9 项（11 个 kind），调研 §6 十项不纳入；`march-ratio` 延后 | 决定：按下表实施 / 延后 |
| SC-02 | match 与日志等级 | 不改 `record()` 等级映射，不新增 INFO 级 compare 条目；match 条目按现状入缓冲与导出、默认显示阈值不展示；match 可观测性走 `summary().byKind` 与设置页等级切 DEBUG | 决定：保持现状（修正调研 §8.1 表述） |
| SC-03 | 节流 | `record()` 新增 `opt.throttleMs`，按 kind 全局节流（各 state 同受限）；被跳过的调用不计数、不落日志、不动 `last`；`reset()` 清表；窗口内场景遍历也跳过 | 决定：实现 |
| SC-04 | 两侧缺失 | 新增 kind 任一侧缺失即不调用 `record()`，不产生 unknown；新增 kind 的 `unknown` 恒为 0 | 决定：实现 |
| SC-05 | 枚举与二值对照 | 枚举不进两侧；`treasure-state-recompute` 两侧统一为「是否可操作 claim」二值（修订调研 §5.2 的 local 写法），原串与 `recomputed` 进 `extra` | 决定：修正口径（实现） |
| SC-06 | 可见性 | 不新增面板、钩子、调度任务与导出入口；`summary()` 结构不变，新增 kind 自动进 `byKind` | 决定：保持现状（**钩子一项由 SC-11 在 §4 范围内覆盖**） |
| SC-07 | 来源标记 | 新增 kind 必填 `localVia` / `serverVia`，多路来源写实际命中路径 | 决定：实现 |
| SC-08 | `day-zero` 口径 | 比「下一次零点」对 `CommonData.crossTime`，tol 1 秒；`16-net-latency.js` `read()` 内 `crossTime` 首次读到或变化才采样 | 决定：实现 |
| SC-09 | `treasure-remain-sec` 门槛 | server 取活动场景内官方倒计时文本解析值；仅「1 条可算候选 + 1 条可解析文本 + 30s 窗口外」三条同时满足才记录（**已由 SC-17 修订为多候选三段判定**） | 决定：实现（带门槛） |
| SC-10 | 硬边界 | 只读、不改业务状态、不写游戏字段、不阻断发送路径、不新增协议 / 存档 / DOM / 定时器；记录异常只 `warnSwallowed` | 决定：硬约束（**「不新增存储键」一项由 SC-13 在 §4 范围内覆盖**） |
| SC-11 | 调试页汇总显示 | 调试页「调试」分区新增静态子标题「重算对比」+ 容器 `data-sgbh-debug-compare`（第 26 枚钩子），位于「当前状态」之后、日志框之前；固定 3 个汇总行 + ≤8 个 kind 明细行 + 可选「其余」行；不折叠、不滚动、不加清空按钮；随既有 2s `refreshDebugView()` 按签名复用节点刷新 | 决定：实现 |
| SC-12 | 持久化范围 | 只持久化「核心信息」：每 kind 累计 `match/mismatch/unknown` + 每 kind 最近失配 `lastMismatch{at,label,local,server,diff,tol}`；`total` 由三项求和、不落盘；**不**持久化 `stats.last`、不持久化节流时刻表、不持久化视图态；累计跨会话累加、不按日、不按 profile 分桶 | 决定：实现 |
| SC-13 | 存储键与写入节流 | 新增唯一存储键 `sgbh_compare_stats_v1`（`v:1`、≤24 kind、序列化 ≤8192 字符）；写盘只在 `record()` 成功路径（30s 节流）与 `reset()`（不受节流）；懒加载 + 逐字段归一化 + 丢弃留痕日志；不进配置导入导出 | 决定：实现（覆盖 SC-10 的存储键一项） |
| SC-14 | 清空语义 | 清空统计只有 `ServerCompare.reset()` 一个入口（清内存 + 立即写空记录、键保留）；「清空日志」不动统计与落盘；本期不加界面清空按钮 | 决定：实现 |
| SC-15 | 版本号 | 不升 `@version` / `SCRIPT_VERSION` / 面板标题（维持 `0.2.137`）；数据 schema 自带 `v:1`，结构变更时换键 `_v2` | 决定：保持现状 |
| SC-16 | 展示数据契约 | 新增只读 `ServerCompare.view()`（导出对象 4 → 5 项），`summary()` 六字段与结构逐字段不变；显示读取只走内存，2s 刷新不读 storage | 决定：实现 |
| SC-17 | `treasure-remain-sec` 多候选口径 | 多候选时：容差带（±2s）内恰 1 条 → match（`pick='within-tol'`）；带内多条 → 歧义不记；带内为空取最近，差 ≥60s → mismatch（`pick='nearest-far'`）、<60s 抖动带不记；单候选 `pick='sole'`；`items` 改为可算候选数；`tol:2` / 30s 窗口不变。取代 SC-09 的「唯一候选」门槛 | 决定：实现（见 §4） |
| SC-18 | `treasure-daily-remain` 文本路 | 按「自身标签 + 路径」预筛（含 次数/协助/盟友/劫掠/他人/帮助）→ 只对命中节点取子树文本 → 逐条文本抽 `(\d+)/(\d+)`（上限 0–8）→ 归类词补 `协助|帮助|盟友`（help）/`劫掠`（rob） | 决定：实现（见 §4） |
| SC-19 | 调试页 kind 标签中文化与版本 | 重算对比左列、最近、最近失配中的 kind / 已知英文 label 翻成中文业务描述（未登记回落原名）；只改展示，统计/日志/落盘 kind 名不变；版本升至 `0.2.140` | 2026-12-25 15:21 用户「这个换成实际的描述，这个代号看不懂…改为了升一个小版本」 |

## 2 逐项决策

### SC-01 · 范围与排除

**结论**：本期纳入 9 项 11 个 kind（规格 §1.1 表）：

| 调研 §5 项 | 本期 kind | 优先级 |
|---|---|---|
| 集结每日次数（非吕布三类） | `rally-daily-alliance_camp`、`rally-daily-hero_rally`、`rally-daily-zhujiu` | 高 |
| 出征攻击限制剩余秒 | `mobcamp-attack-limit-remain` | 高 |
| 集结剩余秒 | `rally-remain-sec` | 高 |
| 宝藏每日剩余次数 | `treasure-daily-remain` | 高 |
| 体力当前值 | `stamina-now` | 中 |
| 宝藏倒计时剩余秒 | `treasure-remain-sec` | 中 |
| 宝藏状态提前改判 | `treasure-state-recompute` | 中 |
| 行军队列余位 | `queue-remain` | 中 |
| 每日零点（低频） | `day-zero` | 低频 |

- 吕布组不记录 `rally-daily-lvbu`：官方无吕布每日次数字段（`54-rally-daily.js:92-105` 的三项只覆盖非吕布三类），无 server 值可比。
- 调研 §6 的 10 项（商队剩余掠夺次数、商队 `remainTime` 剩余秒、资源产出/采集量/上限、建筑科技升级时间、商店刷新、赛季/排行榜、聊天时间戳、出征运力/兵量分配、吕布虚弱期阶段时间、马车预测坐标）不纳入，理由与证据表见规格 §1.2；实现不得为其加 `record()` 调用、字段或探针。
- **延后 1 项：`march-ratio`**。调研指定的 server 侧为官方同式（`analysis/decoded/scripts.js:7875`），需要 `PsMapArmy.startTime / endTime`；仓库注释已记真机 `GcCaravanTradeArmy.mapArmy` 只有 `remainTime` / `totalTime`（`31-caravan.js:242-252`）。字段缺失时无独立 server 值；用 `remainTime` 反推后与本地同式，比对恒等，不提供信息量。延后不占本期实现，真机确认字段可读后另立（改规格 §1.3 与 §5）。

### SC-02 · match 日志等级

**结论**：不改 `record()` 的等级映射（mismatch → WARN `local vs server mismatch`；match / unknown → DEBUG `local vs server compare`），不新增 INFO 级 compare 条目。

**依据**：
- 源码实测：`Logger.debug()` 直接 `push` 进 4000 条缓冲，不在写入侧按等级过滤（`10-core.js:852-860`）；`exportJsonl()` 导出 `snapshot()` 全量（`:886-903`）；面板显示按 `runtime.config.logLevel` 阈值过滤（`:798-812`，默认 INFO，`feature-spec` §2.3）。因此现在 match 条目**入缓冲、入导出文件、默认不显示**；调研 §8.1 的「match 不写日志文件」按实测修正为「默认显示不展示」。
- 若把 match 提到 INFO：默认可见日志被高频 compare 条目占满，面板阅读受影响；且 compare 条目与业务日志混流无编号区分。
- 支持 match 观测的既有面已足够：`summary().byKind` 的 match 计数（跨刷新累计，`CaravanProto._serverCompare.summary()` 可读）；需要看单条 match 字段时把「日志等级」切到 DEBUG（设置页既有控件，改后即时保存并重绘）。

**对实现与测试的要求**：
- SC-02-1：`record()` 的等级、消息文本、tag 前缀与现状逐字节一致（AC-1 / AC-20）。
- SC-02-2：新增 kind 一律带 `throttleMs`（SC-03），把 match 条目的写入条数限住（AC-2 / AC-3）。
- SC-02-3：需在日志里出现的容差内差异，依赖 `record()` 字段原有的 `diff` / `absDiff` / `tol`（切 DEBUG 后可见），不另加伴生字段。

### SC-03 · 节流

**结论**：`record(kind, label, local, server, opt)` 新增可选 `opt.throttleMs`（正有限数）：

- 同一 `kind` 距上一次实际记录不足 `throttleMs` 时，本次调用直接返回 `null`：不做 compare、不计入 `stats`、不写日志、不更新 `stats.last` 与节流时刻；**所有 state 同等受限**（含 mismatch）。窗口外调用正常记录并刷新节流时刻。
- 不同 `kind` 互不节流；同一 kind 的 `extra` 不构成独立节流键（诊断取样即可，不做逐条目逐字段限流）。
- 节流时刻表为 `ServerCompare` 闭包内内存对象；`reset()` 一并清空；`summary()` 不暴露节流表。
- 未传 `throttleMs`（缺省 / 非正数 / 非数值）不节流，既有两 kind 行为不变。

**依据**：新增 kind 的触发点多为周期刷新（界面 2000ms、会话 tick、候选渲染）；不节流时单 kind 每分钟可写入数十至上百条，4000 条缓冲会被 compare 条目挤占并挤出诊断 INFO。节流按 kind 计数最简单且可断言；把 mismatch 一并限制的理由是持续失配同样会每拍刷 WARN，延迟下一次记录至多一个窗口，可接受。

**取值（`throttleMs`）**：`rally-daily-*` 60000；`mobcamp-attack-limit-remain` 5000；`rally-remain-sec` 10000；`treasure-daily-remain` 60000；`stamina-now` 10000；`treasure-remain-sec` 30000；`treasure-state-recompute` 30000；`queue-remain` 5000；`day-zero` 60000。场景遍历类（`treasure-daily-remain`、`treasure-remain-sec`）在窗口内不得执行遍历。

**对实现与测试的要求**：窗口内/窗口外行为与跨 kind 隔离见规格 AC-2～AC-5；场景遍历类 kind 的窗口内不遍历见 AC-9、AC-11。

### SC-04 · 两侧缺失

**结论**：新增 kind 在调用 `record()` 前判定两侧取值，任一侧为 `null` / `undefined` / `NaN` / 非数值即不调用 `record()`；不产生 `unknown`，也不为凑数写 0。新增 kind 的 `byKind[kind].unknown` 恒为 0。

**依据**：`unknown` 的既有语义是「两侧都尝试取值、其中一侧读不到」（`15-server-compare.js:19-20`），用于既有两 kind 排查取值链；新增项的目的只是量化两侧数值差异，读不到由各功能既有 `via` / `source` 日志与探针覆盖（调研 §8.3）。若新增项也落 unknown，会把「不可用」与「已比对」混在同一分布里，且高频渲染路径会产生大量无信息 unknown 条目。

### SC-05 · 枚举与二值对照

**结论**：`treasure-state-recompute` 两侧统一为「是否处于可操作态 `claim`」二值：`local = pass.stateKey === 'claim' ? 1 : 0`，`server = 原始 stateKey === 'claim' ? 1 : 0`，`tol 0`；原串 `rawStateKey`、复算后 `passKey` 与条目身份 `itemKey` 进 `extra`；仅当 `treasureStatePass()` 的 `recomputed === true` 时记录。

**依据**：调研 §5.2 把 local 写作 `pass.recomputed ? 1 : 0`、server 写作「回包原始 `stateKey` 映射的 0/1」。两者语义不同（前者是「本地是否改判」，后者是「原始是否 claim」），直接相减在「原始已是 claim 且未改判」时会得到假 mismatch。按同语义二值对照后，mismatch 只在「本地 claim 对原始 time（提前改判）」或反方向出现；早改判时稳定为 `local=1, server=0`，该 WARN 是预期信号（本地提前改判事件），受 30s 节流限制。`recomputed` 布尔可由 `passKey !== rawStateKey` 等价表达。

**对实现与测试的要求**：不再依赖 `numOf` 的布尔转换（`15-server-compare.js:7-12`）；AC-12。

### SC-06 · 可见性（summary / 导出 / 面板）

**结论**：不新增面板分区、DOM 节点、`data-sgbh-*` 钩子、导出入口与调度任务；`summary()` 返回结构不变（新增 kind 自动出现在 `byKind`）；导出仍为既有 `.jsonl`（含缓冲内全部等级条目）。诊断读取经既有 `CaravanProto._serverCompare`（`31-caravan.js:1701`）；测试需要时只允许新增只读内部导出（如 `MobCampProto._officialAttackLimitRemainSecOf`），不改变既有导出结构。

**依据**：`docs/feature-spec.md` §2.6 / `docs/panel-ia-and-config-io-spec.md` §2.4 已定稿调试页结构与钩子集合，本期价值在日志与统计，不在界面；新增面板会牵动 Designer 的页内序与既有 UI 断言。

### SC-07 · 来源标记

**结论**：新增 kind 必填 `localVia` 与 `serverVia`，取值在规格 §3 逐条固定；同一值有多条读取路径（攻击限制 `serverAttackLimitTimeClient` 回退 `attackLimitTime`、体力 `holder.stamina` 与 `getPropValue(STAMINA)`、宝藏次数结构字段与 UI 文本、队列读取来源）时写**实际命中**的路径串（`serverVia` / `queueVia` / `source`），不得留空串。

**依据**：调研 §8.3；缺来源时 mismatch 无法区分「算错」与「取错源」。

### SC-08 · `day-zero` 口径

**结论**：`local` 取**下一次**本地零点（`localDateKey` 固定 UTC+8，`11-config.js:319-324` 推得），`server` 取 `CommonData.crossTime`（由 `GcUtcNextZeroClockTimestamp` 写入，`analysis/decoded/scripts.js:4962`），`tol 1` 秒；采样挂在 `16-net-latency.js` `read()`（`:8-62`，面板 2000ms 刷新路径），仅当 `crossTime` 首次读到或与上次采样值不同才调用 `record()`；采样状态存 `runtime` 诊断内存字段，不落盘；`crossTime` 读不到不记录。

**依据**：两侧需同义（下一次零点对下一次零点）才能用 1 秒容差；若拿「今天零点」对下一次零点会恒差约 1 天。挂在网延读取路径的理由是该路径已有 `CommonData` 单例解析且自动周期执行，无需新增定时器（SC-10 / B-6）。海外服（UTC+9）或服务端零点与客户端口径不同源时会出现整小时级 mismatch，正是本期要暴露的差异。

### SC-09 · `treasure-remain-sec` 门槛

**状态**：2026-12-25 R2 起已被 §4 的 SC-17（多候选三段判定）取代；以下为当时原文，仅作历史记录。

**结论**：`server` 取活动场景内官方倒计时文本的解析值（`已到期` → 0；`X天 HH:MM:SS` / `HH:MM:SS` 按秒累加；不解析 `MM:SS`）；仅当三条同时满足才记录：①当拍候选恰好 1 条可算出 `treasureRemainSecOf` 非 null；②场景扫描恰好命中 1 条可解析文本；③30s 节流窗口外；任一不满足即不记录（不产生 unknown）。场景遍历受 30s 节流约束，窗口内不遍历。

**依据**：仓库内不存在官方宝藏倒计时文本的读取路径（脚本渲染的是自算文本，`13-treasure-antique.js:1675-1698`），多条文本对多条候选无法建立对应关系；采用唯一匹配门槛，匹配成立时比对有效（抓 `treasureRemainFieldsOf` 量纲启发式判错造成的 1000 倍差与时钟回退），不成立时静默跳过，不产生假 mismatch。解析只在 `findTreasureCandidates`（`23-panel-queries.js:901-1288`）返回前执行，不新增触发路径。

### SC-10 · 硬边界

**结论**：六条硬约束写入规格 §2.7（B-1～B-6）：

- 只读：不赋值游戏对象字段，不调会写状态或发消息的官方方法，不写存档与配置，不改业务返回值与分支。
- 不阻断发送路径：所有新增 `record()` 调用点包 `try/catch`，`catch` 走 `warnSwallowed`；记录失败不改变任何业务返回与判据。
- 无新通道：不新增协议号、`MsgMgr.sendMsg` 调用、DOM / `data-sgbh-*` 钩子、配置字段、存储键、调度任务。
- 既有口径不变：`caravan-grid-x` / `caravan-grid-y` / `setout-<key>` 的名称、`tol`、`extra` 与日志文本不变；`record()` 不传 `throttleMs` 时逐字段一致。
- 读不到即跳过：值一律经既有引擎导出解析 helper 获取，不写兜底常量。

**验收**：AC-16～AC-21（只读、不阻断发送、无新增发包、无新增 DOM/task、既有 kind 不变、文档一致）。

## 3 未纳入本决策的事项

- 真机待确认内容（官方函数解析路径、体力字段名、`crossTime` 字段、宝藏倒计时文本节点、`PsMapArmy.startTime/endTime`、网页版与 APK 版本一致）列在规格 §5 与 `docs/feature-spec.md` §5，不在本文件裁定。
- 调研 §7 的 5 项未确认内容维持调研口径，本期不改业务逻辑。
- 既有 `caravan-grid-x/y` 与 `setout-<key>` 的事件口径不在本期复议。

## 4 追加决策（2026-12-25 第二批：调试页汇总显示与核心信息持久化）

来源：用户新需求「在调试界面增加显示，核心的信息进行持久化处理」（对象为已实现的 ServerCompare）。本节 SC-11～SC-16 覆盖 §2 中 SC-06 的「不新增钩子」与 SC-10 的「不新增存储键」两项，**覆盖范围仅限本节列出的 1 枚钩子与 1 个存储键**；其余硬边界（只读、不改业务状态与返回值、不新增协议 / `sendMsg` / 配置字段 / 调度任务、异常只 `warnSwallowed`）全部延续。规格落点：`docs/server-compare-spec.md` §9（要求）与 §7.4～§7.7（AC-22～AC-38）。

### SC-11 · 调试页「重算对比」小节

**结论**：调试页（页 id `logs`）的「调试」分区新增一个静态子标题「重算对比」与一个容器 `div[data-sgbh-debug-compare="1"]`，位置在 `[data-sgbh-debug-state]` **之后**、`[data-sgbh-logbox]` **之前**（页内第 3 个调试子块，日志框仍是页内最后一个子节点）。

- **不折叠、不滚动、不加清空按钮**：行数有上界（3 个汇总行 + ≤8 个 kind 明细行 + ≤1 个「其余」行 = ≤12 行），与「当前状态」6 行同级，无需折叠或内部滚动；清空见 SC-14。
- **行结构**：行工厂 `_cmpRow(label, val)`（与 `_dbgRow` 同一两列结构，标签列由 `w-28` 放宽到 `w-44` 以容 22 字符 kind 名），本容器所有行统一用它；行内不挂任何 `data-sgbh-*` 属性；唯一新钩子挂在容器上（`data-sgbh-debug-compare`，钩子计数 25 → 26）。
- **行内容**（行序固定）：`累计`（`总 n · 匹配 n · 失配 n · 未知 n`）→ `最近`（`HH:MM:SS kind · 匹配|失配|未知 · 差 n`，无记录 `—`）→ `最近失配`（`HH:MM:SS kind · label · 差 n · 本地 n / 服务端 n`，无记录 `—`）→ 最多 8 行 kind 明细（标签 = kind 名截断 ≤22 + `…`，值 `匹配 n · 失配 n · 未知 n · 共 n`）→ 可选 `其余` 汇总行。明细排序 `(失配降序 → 共降序 → kind 名升序)`。
- **刷新**：新增 `_cmpRender()`，由既有 2s 的 `refreshDebugView()` 末尾调用（与 `_schedRender()` 同型），走既有 `_dbgSync` + `_dbgSigs.compare` / `_dbgRows.compare` 签名复用节点。**建 DOM 时不首填**（与规格 §6 / §9.1 一致）：`view()` 会触发 `ensureLoaded()`，而脚本初始化阶段不读 storage（规格 §9.3.1），首填由首次 `refreshDebugView()` 完成（切到调试页的 `switchTab('logs')` 或 2s 刷新任务的第一次触发）。数据源只读内存（SC-16），2s 刷新**不读 storage**。
- **依据**：用户要求「在调试界面增加显示」；调试页既有的三块（定时任务 / 调度任务详情 / 当前状态）都描述「此刻在跑什么」，没有任何一块回答「两端口径差多少」，而 `summary()` 只能从控制台读。选静态子标题而非折叠块的理由是行数有上界（≤12 行），且该小节内容是调试时的首要读数；不加按钮的理由见 SC-14。

**对实现与测试的要求**：AC-22～AC-27（位置与钩子、空态 3 行、有记录文案与排序、截断与上限、2s 刷新不重建 DOM 且不读 storage）。

### SC-12 · 核心信息的持久化范围与保留策略

**结论**：持久化的「核心信息」限定为**累计计数与每 kind 最近一次失配**：

| 内容 | 是否持久化 | 口径 |
|---|---|---|
| 每 kind `match` / `mismatch` / `unknown` | 是 | 跨会话累加，不按日清零 |
| 顶层 `match` / `mismatch` / `unknown` | 否（由 byKind 求和得到） | 不落盘冗余字段，避免读数不一致 |
| 每 kind `lastMismatch`：`at`、`label`、`local`、`server`、`diff`、`tol` | 是 | 只在失配时更新；`label` 落盘截断 ≤48 字符 |
| `stats.last`（最近一次任意状态记录，含 match） | **否** | match 每拍变、信息量低、会把写盘频率拉到每拍一次；重载后「最近」行显示 `—` 直到下一条记录 |
| 节流时刻表 `throttleAt` | **否** | 跨会话无意义；重载后从零开始，最坏情况每种 kind 多记 1 条 |
| 视图态（`_dbgSigs` / `_dbgRows` 等） | 否 | 纯渲染缓存 |

- **不分 profile 分桶**：对比统计是诊断面，与角色档案无耦合；多档案并存时计数混合属可接受代价。触发变更：真机出现「多账号互相污染导致无法诊断」即另立分桶并换键 `_v2`。
- **不进配置导入导出**：数据存的是存档键、不进 `runtime.config`；`normalizeConfig()` / `normalizeProfile()` 不涉及，导出 envelope 不带、导入不写（与 `panel-ia-and-config-io-spec.md` §3.2 一致）。
- **不跨设备**：只落在本机 `GM_*` 或 `localStorage`。

**依据**：用户要求「核心的信息进行持久化处理」。「核心」按两条判定 —— **重启后仍需要看到、且低频变化**：累计差异分布用于判断「两种口径是否系统性偏差」，最近失配用于定位差在哪一条。match 明细与节流表都不满足「低频变化」或「重启后仍需要」，故不持久化。

### SC-13 · 存储键、容量上限、写入节流与兜底

**结论**：

- **键**：`sgbh_compare_stats_v1`（常量 `COMPARE_STATS_KEY`，放 `10-core.js` 键常量区，位置在 `:351` `REGISTRY_PERSIST_KEY` 之后）。**这是本批唯一新增的存储键**，覆盖 SC-10「不新增存储键」的范围仅此一项。
- **值 schema**：`{ v: 1, at: <写入时刻 ms>, byKind: { "<kind>": { match, mismatch, unknown, lastMismatch?: { at, label, local, server, diff, tol } } } }`。
- **上限**：`COMPARE_KIND_MAX = 24` 个 kind、序列化后 `COMPARE_PERSIST_MAX_CHARS = 8192` 字符；写盘前按 `(total 降序 → mismatch 降序 → kind 名升序)` 裁剪，超限部分只留在内存（`summary()` / 显示照常），不写日志。
- **写入节流**：`COMPARE_PERSIST_GAP_MS = 30000`（与既有 `TREASURE_SAVED_MIN_WRITE_GAP_MS` 同值）。写盘只在 `record()` 的**成功路径**（未被 `opt.throttleMs` 跳过、`stats` 已更新后）与 `reset()`；读取路径（`summary()` / `view()` / 2s 刷新）永不写盘。`reset()` 不受节流限制。
- **懒加载**：`ensureLoaded()` 在 `record()` / `summary()` / `view()` / `reset()` 入口调用一次（`_loaded` 标记），脚本初始化阶段不读 storage。
- **脏数据兜底**（逐字段归一化，缺项不猜）：`v !== 1` 或非对象 → 全零起；kind 键截断 ≤40、空串丢弃；计数 `Math.max(0, Math.floor(x))`，非有限按 0；`lastMismatch` 任一必需字段（`at` / `local` / `server` / `diff` / `tol` 为有限数、`label` 为串）不合法则整条丢弃但保留该 kind 计数；载入后同样套一次 24 条 / 8192 字符裁剪。发生丢弃时写 1 条 DEBUG `compare/store`（消息 `compare stats load`，字段 `keptKinds` / `droppedKinds` / `droppedMismatch`），无丢弃不写。
- 读失败（`GM_getValue` / `localStorage` 抛错）沿用 `storageGet` 的 `storageFailWarn`（30s 节流 WARN），按全零起，不阻断。

**依据**：`record()` 的触发点含 2000ms 界面刷新路径（`day-zero` 挂在网延读取、`queue-remain` 在 `planTick`），逐条写盘会把存储写入变成每拍动作；30s 节流的代价是「重载最多丢 30s 内的增量计数」，对累计统计无损语义（不是业务状态）。上限与裁剪保证存储值有界，避免 `setout-<key>` 这类按预设键展开的 kind 把键值撑大。

**对实现与测试的要求**：AC-28～AC-34（往返、节流时刻表不落盘、30s 写入节流、上限裁剪、脏数据兜底、守卫白名单、不进导入导出）。

### SC-14 · 清空语义

**结论**：清空对比统计只有 `ServerCompare.reset()` 一个入口：清内存 `stats` 与节流表 → 立即写空记录（`{ v: 1, at, byKind: {} }`，键保留不删）→ 刷新 `_persistAt`。调试页**不加清空按钮**；「清空日志」（`data-sgbh-log-clear` / `Logger.clear()`）只清日志缓冲，不动对比统计的内存与落盘。

**依据**：`panel-ia-and-config-io-spec.md` §2.4 已定「调试区只读 —— 不发包、不写配置、不落盘、不写新日志」，加按钮会让调试区出现写盘动作、需要内联确认块与一枚新钩子，且要在同一页里新增第三种「清空」语义（清日志 / 清统计 / 清确认块）。当前用户需求只要「显示 + 持久化」，清空不在其中。触发变更：用户明确要求界面清空 → 另立决策，届时须同时给出确认块、钩子名与 `Logger.clear()` 的边界。

### SC-15 · 版本号

**结论**：本批不升版本号（`@version` / `SCRIPT_VERSION` / 面板标题维持 `0.2.137`），不改 `docs/feature-spec.md` 的版本行。持久化数据自带 `v: 1`；结构变更时换键 `_v2`，读旧键做迁移来源（与 `sgbh_treasure_saved_v1` / `_v2` 同一惯例）。

**依据**：项目惯例是按「一轮交付」评版本，本批是同一功能（ServerCompare）的显示与留痕延伸，不是新分发轮次；数据侧用键内 `v` 自描述即可。

### SC-16 · 展示数据契约

**结论**：新增只读 `ServerCompare.view()`（经既有 `CaravanProto._serverCompare` 暴露，导出对象由 4 项变 5 项：`compare` / `record` / `summary` / `reset` / `view`），返回 `{ total, match, mismatch, unknown, byKind: { kind: { total, match, mismatch, unknown, lastMismatch } }, last, lastMismatch }`，其中顶层 `lastMismatch` 取各 kind `lastMismatch.at` 最大者（同刻按 kind 名升序先者）。`summary()` 的六字段与结构**逐字段不变**（既有断言 `Object.keys(summary()).sort() === 'byKind,last,match,mismatch,total,unknown'` 继续成立）。`view()` 只读内存快照，除首次触发的 `ensureLoaded()` 外不读 storage。

**依据**：`summary()` 已被既有测试锁定为六字段（`tests/test-server-compare.mjs:167`），把展示需要的「最近失配」塞进去会破既有断言；单独开 `view()` 既保留旧契约，又让调试页只依赖一个函数。显示与 `summary()` 共用同一份内存 `stats`，不出现两套数字。

**对实现与测试的要求**：AC-26（显示读取不读 storage）、AC-28（`view()` 与 `summary()` 一致）、AC-38（文档登记）。

## SC-17（2026-12-25 R2）`treasure-remain-sec` 多候选口径

真机当拍有 33–35 条可算 `treasureRemainSecOf` 的候选，「唯一候选」口径永不成立（0 条）。拍板：容差带唯一 → match；容差带多条 → 歧义不记录；一条都不在容差带且最近差 ≥ 60s → mismatch（`nearest-far`）；最近差 < 60s → 抖动带不记录。理由：宁可不记也不造 mismatch；60s 只决定诊断是否留痕，不影响任何游戏行为。

## SC-18（2026-12-25 R2）`treasure-daily-remain` 文本路按标签文本判

真机文案（「可协助盟友次数：3/3」「可劫掠他人次数：2/3」）的关键词在标签文本里、路径无英文关键字。文本路改为「自身标签 + 路径」预筛 + 逐条文本匹配 + 归类词补 协助/帮助/盟友/劫掠；触发口径见 `docs/server-compare-spec.md` §10。

### SC-19 · 重算对比标签中文化与版本 0.2.140

**依据**：2026-12-25 15:21 用户截图红框标出左列 `rally-daily-alliance_camp`、`caravan-grid-y`、`rally-daily-hero_rally`、`treasure-state-recompute`、`rally-remain-sec`、`rally-daily-zhujiu`、`queue-remain` 等代号，要求「这个换成实际的描述，这个代号看不懂」，并要求「改为了升一个小版本」；当日宝藏次数已用完无法继续真机测试。

**口径**：
1. `64-ui-log-debug.js` 新增 `_cmpKindLabelOf` / `_cmpRecordLabelOf`：明细左列、`最近`、`最近失配` 的 kind 一律显示中文业务描述；`setout-<key>` 按 `_CMP_SETOUT_FIELD_ZH` 译键名；未登记 kind / label 原样回落；最近失配行若 label 译文与 kind 译文相同则不重复；截断仍按展示串 ≤22 字符。
2. 仅改调试页展示，`ServerCompare.record()` 的 kind 名、日志 tag/字段、`summary()` / `view()` 与 `sgbh_compare_stats_v1` 落盘内容不变（原有 kind 统计与测试断言保持）。
3. 版本三处同步 `0.2.140`：`00-meta-head.js` `@version`、`12-sys-bridge.js` `SCRIPT_VERSION`、`60-ui-frame.js` 面板标题；`docs/feature-spec.md` 同步。桌面版重建。

**断言**：`test-core-ui.mjs` `AC-24b1`～`AC-24b6`（截图 8 个 kind 的中文映射、其余已登记 kind、最近/最近失配中文、值区不残留代号）；全套 4922 PASS / 0 FAIL。
