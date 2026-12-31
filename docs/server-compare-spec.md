# ServerCompare 新增服务器重算数据对比记录规格

日期：2026-12-25（UTC+8）　范围：只读诊断留痕的功能规格（本文不含实现，不改 `.js` / `tests/` / 分发件）
决策：`docs/product/decisions/2026-12-25-server-compare-decisions.md`（SC-01～SC-10 为第一批；SC-11～SC-16 为第二批「调试页汇总显示 + 核心信息持久化」，见本文 §9）
依据：`docs/feature-spec.md`、`docs/dev-notes.md`、`docs/net-latency-spec.md`、文中的「调研」指已归档的早期服务端重算差异调研（历史见 git）、`userscript/src/15-server-compare.js`、`tests/test-server-compare.mjs` 与本节逐 kind 点名的源码位置。
落地：`docs/feature-spec.md` §1（概览行）、§2.3（清空日志边界）、§2.6（调试分区）、§3.10（`compare/` 前缀）、§3.12（新增存档键）、§3.16（本节摘要）、§5（待真机确认行）；`docs/panel-ia-and-config-io-spec.md` §2.4 / §4.3（钩子清单）；`docs/panel-ia-design.md` §5（调试页版式）与 §6（钩子计数 25 → 26）。

读法：本文用**现状**（仓库当前实现，带 `file:line`）与**目标**（本次实现要求）两栏口径；未标「现状」的条件即为实现要求。`file:line` 以 2026-12-25 的 `userscript/src/` 为准。

批次：**第一批**（§1～§7.3，SC-01～SC-10）已实现（11 个 kind 与节流）；**第二批**（§9 与 §7.4～§7.7，SC-11～SC-16）是本次新增的调试页显示与核心信息持久化，覆盖第一批的 2 条边界（详见 §9.6）。

## 1 范围

### 1.1 纳入（9 项 11 个 kind）

| 项 | 优先级 | kind | 说明 |
|---|---|---|---|
| 集结每日次数（非吕布三类） | 高 | `rally-daily-alliance_camp`、`rally-daily-hero_rally`、`rally-daily-zhujiu` | 吕布无官方次数字段，不记录（SC-01） |
| 出征攻击限制剩余秒 | 高 | `mobcamp-attack-limit-remain` | 官方 `getServerAttackLimitLeftCDTime` 可解析时记录 |
| 集结剩余秒 | 高 | `rally-remain-sec` | `round` 与官方 `ceil` 口径差 |
| 宝藏每日剩余次数 | 高 | `treasure-daily-remain` | 结构字段路对照场景文本路，按 `help` / `rob` 各一条 |
| 体力当前值 | 中 | `stamina-now` | 本地复算对照官方 `holder.stamina` |
| 宝藏倒计时剩余秒 | 中 | `treasure-remain-sec` | 多候选三段判定（容差带唯一 / 歧义 / 远差），见 §3.6（SC-17） |
| 宝藏状态提前改判 | 中 | `treasure-state-recompute` | 二值对照，事件点记录 |
| 行军队列余位 | 中 | `queue-remain` | 本轮余位快照对照同拍 `remain` |
| 每日零点（低频） | 低频 | `day-zero` | `crossTime` 变化或首次读到才采样 |

合计 11 个 kind（`rally-daily-*` 计 3 个）。

### 1.2 非目标

调研 §6 明确不纳入的 10 项，本期一律不记录、不新增字段、不加探针（保留调研给出的仓库证据作口径依据）：

| 不纳入项 | 仓库证据（调研 §6） | 不纳入要点 |
|---|---|---|
| 商队剩余掠夺次数 | `analysis/decoded/scripts.js:1336`、`userscript/src/31-caravan.js:1541` | 两端同式同源，差异只来自读字段失败，只会在日志留 unknown |
| 商队 `remainTime` 与本地 `endT` 剩余秒 | `userscript/src/31-caravan.js:245-260` | 本地 `endT` 由 `remainTime` 反推，两侧不独立 |
| 资源产出 / 采集量 / 上限 | `analysis/decoded/scripts.js:7695`；脚本侧 0 处采集量推算 | 无本地对照对象 |
| 建筑 / 科技升级时间 | 脚本无相关逻辑 | 无消费者 |
| 商店刷新时间 | 脚本无商店逻辑 | 无本地推算 |
| 赛季 / 排行榜 | `userscript/src/18-quick-gather.js:396-437` | 差异已由 `via` 字段留痕，无本地推算 |
| 聊天时间戳 | `userscript/src/30-antique-chat.js:1315-1330` | 只用于排序 / 去重，不影响发送闸门 |
| 出征运力 / 兵量分配 | `userscript/src/51b-session-preset-reserve.js:151-200`、`:525-560` | 对照对象是官方客户端本地函数，服务器侧无回执 |
| 吕布虚弱期阶段时间 | `userscript/src/52c-session-lvbu-weak.js:48-88`、`:144-176`、`:186-195` | 已有 `weakBasis` 留痕；文本形态未确认，比对会产生假 mismatch |
| 马车预测坐标 | `userscript/src/23-panel-queries.js:544-559` | 采样外推值，误差大于信息量 |

### 1.3 从候选项中延后的项（SC-01）

| 项 | 延后理由 | 重新立项条件 |
|---|---|---|
| `march-ratio`（行军进度比例） | server 侧为官方同式（`analysis/decoded/scripts.js:7875`），需要 `PsMapArmy.startTime/endTime`；仓库注释已记真机 `GcCaravanTradeArmy.mapArmy` 只有 `remainTime` / `totalTime`（`userscript/src/31-caravan.js:242-252`）。字段缺失时两侧无从独立取值，用 `remainTime` 反推后与本地同式，比对恒等，不提供信息量 | 真机确认 `PsMapArmy.startTime/endTime` 可读，或找到独立服务器侧比例来源时另立；不得用本地反推值充当 server |

### 1.4 横向非目标

- 不改 `record()` 的日志等级映射（mismatch → WARN、match/unknown → DEBUG），不新增 INFO 级 compare 条目（SC-02）。
- 不新增面板区块、DOM 节点、`data-sgbh-*` 钩子、调度任务（SC-06；**钩子一项由第二批 §9 / SC-11 覆盖：新增 1 枚 `data-sgbh-debug-compare`**）。
- 不新增协议号、`MsgMgr.sendMsg` 调用、配置字段、存储键（SC-10；**存储键一项由第二批 §9 / SC-13 覆盖：新增 1 个 `sgbh_compare_stats_v1`**）。
- 不修改既有 kind `caravan-grid-x` / `caravan-grid-y`（`userscript/src/31-caravan.js:848-856`）与 `setout-<key>`（`userscript/src/43-mobcamp-attack.js:1086-1089`）的名称、容差与字段集合。
- 不比较字符串 / 枚举本身（枚举先映射 0/1 或数值，原串入 `extra`）。

## 2 公共口径

### 2.1 现状（保持不改的部分）

| 项 | 现状 | 位置 |
|---|---|---|
| `compare(local, server, tol)` | 任一为 null → `unknown` 且 `diff` 为 null；否则 `diff = local - server`，`absDiff <= tol` → `match`；`tol` 缺省或负值按 0 | `userscript/src/15-server-compare.js:15-23` |
| `numOf(v)` | `Number(v)`；布尔视为 1/0；非数值字符串 → null | `:7-12` |
| `record(kind, label, local, server, opt)` | 累计 `stats`（内存）；`opt.extra` 平铺进日志字段；`localVia` / `serverVia` 进字段；`tag = 'compare/' + kind`；mismatch 记 WARN `local vs server mismatch`，其余记 DEBUG `local vs server compare`；返回 fields | `:25-49` |
| `summary()` / `reset()` | 返回 `total/match/mismatch/unknown/byKind/last`；`reset` 清空 | `:51-61` |
| 导出面 | 经 `CaravanProto._serverCompare` 暴露（`userscript/src/31-caravan.js:1701`），测试与诊断从该处取 | — |

### 2.2 日志等级与 match（SC-02）

现状实测（`userscript/src/10-core.js:852-860`、`:886-903`、`:798-812`）：

- `Logger.debug()` 直接入 4000 条环形缓冲，不在写入侧按等级过滤；
- `exportJsonl()` 导出 `snapshot()`（缓冲全量），match 条目在导出文件里存在；
- 面板显示按 `runtime.config.logLevel` 阈值过滤（默认 INFO），因此 match 条目**进入缓冲与导出、默认不显示**。

口径：

1. 不改 `record()` 的等级映射；调研 §8.1 的「match 不写日志文件」按实测修正为「match 入缓冲与导出、默认显示阈值不展示」。
2. 不新增 INFO 级 compare 条目。需要看 match 条目时把「日志等级」切到 DEBUG（设置页既有控件，`docs/feature-spec.md` §2.3）；统计面看 `summary().byKind` 的 `match` 计数。
3. 由于 match 条目仍会进缓冲，所有新增 kind 一律带 `opt.throttleMs`（§2.3），限制写入条数。

### 2.3 节流（SC-03）

`record(kind, label, local, server, opt)` 新增可选参数 `opt.throttleMs`（正有限数）：

- 同一 `kind` 距上一次**实际记录**不足 `throttleMs` 时，本次调用直接返回 `null`：不做 compare、不计入 `stats`、不写日志、不更新 `stats.last` 与节流时刻；state 不限（match / mismatch / unknown 同样被跳过）。
- 窗口外调用正常记录并刷新节流时刻；不同 `kind` 互不影响；同一 kind 的不同 `extra` 不构成独立节流键。
- 节流时刻表放 `ServerCompare` 闭包内的内存对象，与 `stats` 同生命周期；`reset()` 一并清空；`summary()` 结构不变（不暴露节流表）。
- 未传 `opt.throttleMs`（或缺省 / 非正数 / 非数值）时不节流，既有两 kind 行为完全不变。
- 所有新增 kind 必须传 `opt.throttleMs`，取值见 §3 表 3-1；唯一例外见 §3.5.2（`treasure-daily-remain` 每拍两条同 kind 记录，不传 `opt.throttleMs`，由 60s 场景遍历窗口节流）。
- 调用返回 `null` 时调用方不得据此改变任何分支。

### 2.4 两侧缺失不记录（SC-04）

1. 新增 kind 在调用 `record()` 前先判两侧取值：任一侧为 `null` / `undefined` / `NaN` / 非数值 → 不调用 `record()`（不写日志、不进 `byKind`）。
2. 因此新增 kind 的 `unknown` 计数恒为 0（验收 AC-15）；`unknown` 只保留给既有两 kind 的既有路径。
3. 不得用 0 或空串代替读不到的值（与 `docs/dev-notes.md` §4.5 同口径）。

### 2.5 数值化与枚举（SC-05）

- `compare` 仍走 `numOf`；新增调用点一律先转成数值（`topNumOf` / `protoNum` / 取整）再传入，不依赖 `numOf` 的布尔转换。
- 枚举 / 字符串不直接进 `local` / `server`：映射成 0/1 或数值放两侧，原串放 `extra`（唯一涉及：`treasure-state-recompute`，§3.7）。
- 秒与毫秒、点的换算在对比前完成，不在 `record()` 内部换算。

### 2.6 来源标记（SC-07）

- 所有新增 kind 必填 `localVia` 与 `serverVia`；来源有多条读取路径时写**实际命中**的路径串（与 `userscript/src/42-mobcamp-peek-session.js:967-978` 的 `via`、`userscript/src/50-session-core.js:589-606` 的 `source` / `paths` 同风格）。
- 每条 kind 的 `serverVia` 允许值在 §3 固定；实现命中其它路径时按「`<holder>.<field>`」格式延展，不得留空串。

### 2.7 硬边界（SC-10）

| 编号 | 约束 | 落地要求 |
|---|---|---|
| B-1 | 只读 | 不赋值任何游戏对象字段，不调用会写状态或发消息的官方方法，不写存档键与配置，不改业务返回值、分支与判据 |
| B-2 | 不阻断发送路径 | 新增 `record()` 调用点一律包在 `try/catch` 内，`catch` 走 `warnSwallowed('<file>/<func>', err)`（既有节流 WARN）；异常不得冒泡到调用方，也不得改变调用方返回 |
| B-3 | 无新通道 | 不新增协议号、不新增 `MsgMgr.sendMsg` 调用、不新增 DOM / `data-sgbh-*` 钩子、不新增配置字段与存储键。**第二批白名单（SC-11 / SC-13，仅此两项）**：钩子 `data-sgbh-debug-compare`（第 26 枚）与存储键 `sgbh_compare_stats_v1`；其余不新增（§9.6） |
| B-4 | 既有口径不变 | 既有两 kind 的名称、`tol`、`extra` 字段集合与日志消息不变；`record()` 未传 `throttleMs` 时与原实现逐字段一致 |
| B-5 | 读不到即跳过 | 读取一律经既有引擎导出解析 helper（`antiqueCc` / `antiqueExportOf` / `sysExportOfTop` / `exportOf`）；读不到不猜、不兜底常量 |
| B-6 | 触发点不新增定时器 | 采样挂在既有刷新、回包、会话与渲染路径上；不注册新调度任务 |

## 3 逐 kind 规格

### 3.1 总表

表 3-1（`tol` 单位：计数与点按个、时间按秒、比例按比例值；`throttleMs` 为 `opt.throttleMs` 取值）：

| # | kind | 触发点 | local | server | tol | throttleMs | extra |
|---|---|---|---|---|---|---|---|
| 1 | `rally-daily-alliance_camp` / `rally-daily-hero_rally` / `rally-daily-zhujiu` | `54-rally-daily.js` `rallyDailyStatusOf()` 返回前，三组各一条 | `out[group].local` | `out[group].official` | 0 | 60000 | `group`、`effective`、`date`、`officialDetailOrder` |
| 2 | `mobcamp-attack-limit-remain` | `40-mobcamp-core.js` `mobAttackLimitOf()` 算出 `remainSec` 后 | `out.remainSec` | 官方 `getServerAttackLimitLeftCDTime()[0]` | 1 | 5000 | `sec`、`limitField`、`serverType`、`lastSetOutVia` |
| 3 | `rally-remain-sec` | `52-session-join.js` `protoRemainSecOf(md)` 返回前 | `Math.round((target - nowS) / 1000)` | `Math.ceil((target - nowS) / 1000)` | 1 | 10000 | `field`、`remainMs` |
| 4 | `treasure-daily-remain` | `50-session-core.js` `readRemainingCounts(ctx)` 内节流窗口外旁路采样，按字段各一条 | 结构字段路剩余值 | 同口径场景文本路剩余值 | 0 | 60000 | `field`、`hits`、`sample` |
| 5 | `stamina-now` | `42-mobcamp-peek-session.js` `mobStaminaOf()` 命中 `holder.stamina` 后 | 按官方公式复算值 | `holder.stamina` | 1 | 10000 | `base`、`lastUpdate`、`interval`、`cap`、`nowSrv` |
| 6 | `treasure-remain-sec` | `23-panel-queries.js` `findTreasureCandidates` 返回前（多候选三段判定，见 §3.6 / SC-17） | `SearchSession.treasureRemainSecOf(item)` | 官方 UI 倒计时文本解析值 | 2 | 30000 | `text`、`items`、`texts`、`itemKey`、`pick` |
| 7 | `treasure-state-recompute` | `13-treasure-antique.js` `treasureStatePass(item, nowMs)` 内，仅 `recomputed === true` | `pass.stateKey === 'claim' ? 1 : 0` | 原始 `stateKey === 'claim' ? 1 : 0` | 0 | 30000 | `rawStateKey`、`passKey`、`itemKey` |
| 8 | `queue-remain` | `18-quick-gather.js` `planTick(ctx)` 算出 `remainEff` 后、早退分支之前 | `remainEff` | 同拍 `q.remain` | 0 | 5000 | `queueBudgetLeft`、`queueRemainRaw`、`queueUsed`、`queueLimit`、`queueBudget`、`sentSoFar`、`queueVia` |
| 9 | `day-zero` | `16-net-latency.js` `read()` 内，`crossTime` 首次读到或值变化 | 下一次本地零点（UTC+8） | `CommonData.crossTime` | 1 | 60000 | `nowMs`、`source` |

`label` 固定取值（便于检索与断言）：1 `'rally daily ' + group`；2 `'mobcamp attack limit ' + k`（`k` 为 `'mob'` / `'camp'`）；3 `'rally remain ' + field`；4 `'treasure daily remain ' + field`；5 `'stamina now'`；6 `'treasure remain ' + itemKey`；7 `'treasure state recompute ' + rawStateKey`；8 `'queue remain'`；9 `'day zero'`。

### 3.2 `rally-daily-<group>`（3 个 kind）

- 现状：`rallyDailyStatusOf()`（`54-rally-daily.js:195-236`）逐组给出 `{ local, official, effective, date, limit, full, unlimited }`；官方值来自 `rallyDailyOfficialCountsFrom(read)`（`:92-105`），`read.officialDetailOrder < 0` 或 `read.ok !== true` 时三项均为 `null`。
- 目标：
  - `local` = `out[group].local`（当日本地计数，`rallyDailyLocalCountsOf`）；
  - `server` = `out[group].official`；
  - 组名取 `RALLY_DAILY_ALL_GROUPS` 的三项非吕布组：`alliance_camp`、`hero_rally`、`zhujiu`；`lvbu` 无官方字段，不记录。
  - 官方字段映射：`alliance_camp` ← `dailyJoinRallyWorldBossRewardTimes`；`hero_rally` ← `dailyJoinRallySevenCaptureRewardTimes`；`zhujiu` ← `dailyJoinRallyZhujiuRewardTimes`。
  - `official === null`（含 `officialDetailOrder < 0`、`read.ok !== true`、`detailPresent === false`）→ 不 record（§2.4）。
  - `extra.officialDetailOrder` = 读取该官方快照时的 `read.officialDetailOrder`（数值；取不到写 `null`）。实现方式：`rallyDailyOfficialCountsOf()`（`:107-135`）把 `officialDetailOrder` 一并写入 `runtime.rallyDailyOfficial` 缓存对象，`rallyDailyStatusOf()` 从缓存取；未命中缓存（外部传入 `officialCountsOpt`）写 `null`。
  - `localVia = 'rally-daily.local'`；`serverVia = 'official.autoRallyDetail.' + 官方字段名`。
- 说明：官方快照是登录期快照（协议加入不刷新，见 `docs/feature-spec.md` §3.8.4），故官方未变而本地递增会稳定产生 mismatch，这正是本期要观测的计数偏差。

### 3.3 `mobcamp-attack-limit-remain`

- 现状：`mobAttackLimitOf(kind)`（`40-mobcamp-core.js:1383-1580`）产出 `sec`、`limitField`、`serverType`、`lastSetOutTime` / `lastSetOutVia`、`serverCurrTime` / `serverCurrTimeVia`、`remainMs`、`remainSec`（`:1577` 的 `Math.ceil(remainMs / 1000)`，`remainMs > 0` 才取 `ceil`，否则 0，且 `remainMs > sec * 1000` 视为越界置 0）。
- 目标：
  - `local` = `out.remainSec`（仅在 `out.sec !== null` 且 `out.remainSec !== null` 时调用）。
  - `server` = 官方 `getServerAttackLimitLeftCDTime()` 返回数组首项（数值秒，官方定义位于 `ui_go_battle.ts`，`analysis/decoded/scripts.js:7195`；调研 §3.5）。解析：在 `40-mobcamp-core.js` 增一个私有解析函数（只读），按既有官方导出解析路径查找该函数所在实例并调用；解析不到函数、调用抛错或返回值非数值 → 不 record。
  - `tol = 1`（秒）：官方口径 `parseFloat((0.001 * (end - serverCurrTime)).toFixed(1))` 再 `Math.max(0, …)` 再 `Math.ceil`，与本地先算毫秒再 `ceil` 存在 1 秒取整差，容差按 1。
  - `extra` 四键：`sec`（限制总秒数）、`limitField`（`'serverAttackLimitTimeClient'` / `'attackLimitTime'`，透传 `out.limitField`）、`serverType`（`out.serverType`，可为 `null`）、`lastSetOutVia`（透传）。
  - `localVia = 'mobcamp.attackLimitOf.remainSec(' + out.limitField + ')'`；`serverVia` = 实际命中路径串 + `.getServerAttackLimitLeftCDTime`。
  - 采样位置：`out.remainSec` 赋值之后、函数返回之前（两处 return 前都要覆盖：越界早退分支与正常分支各一次，同一调用至多一次 `record`）。

### 3.4 `rally-remain-sec`

- 现状：`protoRemainSecOf(md)`（`52-session-join.js:62-79`）取 `target = arriveTime > 0 ? arriveTime : endTime`、`nowS = protoServerNow()`，两者任一为 null 返回 null，否则返回 `Math.round((target - nowS) / 1000)`。
- 目标：
  - `local` = 上述 `Math.round` 值（返回值同源，不改原函数返回值）。
  - `server` = 同一 `target` / `nowS` 按官方统一口径 `Math.ceil((target - nowS) / 1000)`（调研 §3.2 的统一倒计时式）。
  - `tol = 1`（round 与 ceil 至多差 1；`|diff| >= 2` 才为 mismatch，指向字段选择或时钟来源问题）。
  - `extra`：`field`（`'arriveTime'` 或 `'endTime'`，记录 `target` 实际取的字段）、`remainMs`（`target - nowS`）。
  - `localVia = 'rally.round(target-nowS)'`；`serverVia = 'official-formula:ceil(target-nowS)'`。
  - 两侧任一为 null（原函数也返回 null）→ 不 record。

### 3.5 `treasure-daily-remain`

- 现状：`readRemainingCounts(ctx)`（`50-session-core.js:589-635`）先读 `AntiqueProto.countsOf()`（`30-antique-chat.js:619-677`）的结构字段（`remain_Help` → `protectRemain` / `helpRemain`，`remain_Rob` → `robRemain`），两项都有值即早退返回；无值且有 `ctx.scene` 时才 `SceneWalker.walkActiveScene` 走文本路，按 `(\d+)\s*/\s*(\d+)` 取 `total - used`（`:612-634`）。
- 目标：
  - `local` = 结构字段路剩余值（help ↔ `AntiqueProto.countsOf().remain_Help`，rob ↔ `remain_Rob`）。
  - `server` = 同一拍场景文本路剩余值（`total - used`，判据词 protect|assist|保护|协助 → help；rob|loot|掠夺|抢夺|打劫 → rob）。
  - 两字段各记一条 `treasure-daily-remain`：`extra.field = 'help' | 'rob'`。
  - 触发：在 `readRemainingCounts(ctx)` 内、结构字段路取得数值之后，做一次**只读旁路采样**：仅当节流窗口外（由本 kind 调用自带的 60s 节流实现，见 §3.5.1）且 `ctx && ctx.scene` 时，跑一次文本路扫描并比对；`ctx` 缺失或文本路无命中（`hits === 0`）→ 不 record。原函数返回值、优先级与早退逻辑不变。
  - `tol = 0`（整数计数）。
  - `extra`：`field`、`hits`（文本路命中条数，0–8）、`sample`（首条命中的文本，截断 ≤80 字符，无命中写 `''`）。
  - `localVia = 'antique.countsOf.remain_' + (help|rob)`；`serverVia = 'scene-text:(\\d+)/(\\d+)'`。
- 3.5.1 节流：本 kind 采样按 60s 窗口节流，**场景遍历自身同样被该窗口挡住**（窗口内不执行 `walkActiveScene`、不产生日志）；实现用文件内 `_treasureDailyWalkAt` 内存时刻表；不得每拍遍历场景。
- 3.5.2 与 `record()` 节流的偏差（实现回写）：本 kind 每拍写 help / rob 两条同 kind 记录，而 `record()` 的 `opt.throttleMs` 按 kind 全局节流（SC-03：同一 kind 的 `extra` 不构成独立节流键），同拍第二条会被吞掉。故本 kind **不传 `opt.throttleMs`**，60s 节流由 3.5.1 的遍历窗口统一承担（AC-9 仍要求同拍两条）；其余 10 个 kind 一律传 `opt.throttleMs`（表 3-1）。

### 3.6 `treasure-remain-sec`

- 现状：`treasureRemainSecOf(item, nowMsOpt)`（`50-session-core.js:772-780`）取 `treasureRemainFieldsOf(item)` 的 `finishMs`（> 1e9 判为绝对毫秒）或 `sec`（秒值），`finishMs` 路径返回 `Math.ceil((finishMs - nowMs) / 1000)`，`nowMs` 缺省取 `treasureNowMsOf()`（服务器时钟）。
- 目标：
  - `local` = `SearchSession.treasureRemainSecOf(item)`（`userscript/src/53-session-launch-sweep.js:1822` 导出别名 `_treasureRemainSecOf`）。
  - `server` = 活动场景内可读到的官方宝藏倒计时文本解析值：`已到期` → 0；`X天 HH:MM:SS` → `X*86400 + HH*3600 + MM*60 + SS`；`HH:MM:SS`（小时 1–2 位，分秒 2 位）→ `HH*3600 + MM*60 + SS`；不解析 `MM:SS`。
  - 多候选三段判定（SC-17 / §10，取代旧的「唯一匹配门槛」）：
    1. 当拍候选（`resultList`）里没有可算出 `treasureRemainSecOf` 非 null 的条目，或场景扫描（只读）不是恰好命中 1 条可解析倒计时文本 → 不 record；
    2. 可算候选恰 1 条，或多条中恰有 1 条落在文本解析值 ±2s 容差带内 → 用该条记录（`extra.pick = 'sole'` / `'within-tol'`），容差内为 match、之外为 mismatch；
    3. 容差带内命中多条 → 歧义，不 record；
    4. 容差带内没有候选 → 取与文本最接近的一条，剩余差 ≥ 60s（`TREASURE_REMAIN_FAR_SEC`）才记录 mismatch（`extra.pick = 'nearest-far'`）；差 < 60s 属抖动带，不 record；
    5. 30s 遍历节流窗口外才执行（窗口内不遍历）。
  - 触发：`findTreasureCandidates`（`23-panel-queries.js:901-1288`）在 `return resultList;`（`:1287`）之前执行；场景遍历受 30s 节流约束（窗口内不遍历）。
  - `tol = 2`（秒）：官方 UI 文本显示与 `ceil` 口径可差 1 秒，UI 刷新另有抖动。
  - `extra`：`text`（原文，截断 ≤40）、`items`（当拍可算剩余秒的候选数，可 >1）、`texts`（可解析文本数，记录时恒为 1）、`itemKey`（条目身份掩码或截断 ≤40）、`pick`（`sole` / `within-tol` / `nearest-far`）。
  - `serverVia = 'scene-text:treasure-countdown'`；`localVia = 'treasureRemainSecOf(finishMs|sec)'`。
- 说明：官方倒计时文本节点路径未在仓库内确认（调研 §7 未列，见本文 §5），读不到即不记录；实现不得为凑匹配而读脚本自己渲染的候选卡文本。

### 3.7 `treasure-state-recompute`

- 现状：`treasureStatePass(item, nowMs)`（`13-treasure-antique.js:715-748`）以 `out.stateKey = String(item.stateKey || item.state || '')` 起始；`stateKey === 'time'` 且 `nowMs >= finishTime` 时把 `out.stateKey` 改为 `'claim'` 且 `out.recomputed = true`。
- 目标（SC-05）：
  - 触发：仅当 `out.recomputed === true`（本地把 `time` 提前改判为 `claim`）时调用一次 `record`；其它分支不调用。
  - `local` = `out.stateKey === 'claim' ? 1 : 0`（复算后是否处于可操作态）。
  - `server` = 原始 `stateKey === 'claim' ? 1 : 0`（回包原始状态的同义二值）。
  - 两侧同语义，`tol = 0`；早改判时稳定为 `local=1, server=0` → mismatch（WARN），表示「本地已提前改判」，是本 kind 的预期信号，不是实现的错。
  - `extra`：`rawStateKey`（原始串）、`passKey`（复算后的 `stateKey`）、`itemKey`（条目 `id` / `uid` 文本截断 ≤40，取不到写 `''`）。
  - `localVia = 'treasureStatePass.recompute'`；`serverVia = 'packet.stateKey'`。
  - 说明：调研 §5.2 把 local 写作 `pass.recomputed ? 1 : 0`、server 写作「原始 stateKey 映射的 0/1」；因两者语义不同（一个「是否改判」、一个「原始是否 claim」），不能直接相减，本规格按 SC-05 统一为「是否可操作（claim）」二值，`recomputed` 布尔进 `extra`（以 `passKey !== rawStateKey` 等价表达）。

### 3.8 `queue-remain`

- 现状：`planTick(ctx)`（`18-quick-gather.js:160-250`）在 `c.queueRemain` / `c.queueBudget` / `c.sentSoFar` 上算 `budgetLeft = max(0, floor(queueBudget) - sentSoFar)` 与 `remainEff = min(queueRemain, budgetLeft)`（`:180-186`）；`queueBudgetLeftOf()`（`:807-810`）返回 `max(0, floor(run.queueBudget) - run.sent)`。
- 目标：
  - 触发：`planTick` 内 `remainEff` 算出之后、任何早退分支（`budgetLeft <= 0` / `E_NO_SOLDIER` / `maxPerRun === null` 等待）之前；同一次 `planTick` 至多一次 `record`。
  - `local` = `remainEff`；`server` = 同拍 `q.remain`（`c.queueRemain`，需为数值）。
  - 前置：`c.queueBudget`（或 `run.queueBudget`）为有限数值且 `remainEff` / `q.remain` 均非 null；无快照（`queueBudget` 缺失）→ 不 record。
  - `tol = 0`（整数余位）。
  - `extra`：`queueBudgetLeft`（`budgetLeft`）、`queueRemainRaw`（`q.remain` 原值）、`queueUsed`（`q.used`）、`queueLimit`（`q.limit`）、`queueBudget`（快照值）、`sentSoFar`、`queueVia`（队列读取来源串，取不到写 `''`）。
  - `localVia = 'quickGather.planTick.remainEff'`；`serverVia = 'queue.remain'`（`q.via` 存在时写 `'queue.remain(' + q.via + ')'`）。

### 3.9 `day-zero`

- 现状：脚本不读官方零点字段（`grep -rn "crossTime\|serverCrossDayTime\|NextZeroClock" userscript/src` 0 命中）；本地日界固定 UTC+8（`11-config.js:319-324` 的 `localDateKey`）。官方 `common_data.ts` 的 `serverCrossDayTime` 返回 `T.Instance.crossTime`（由 `GcUtcNextZeroClockTimestamp` 写入，`analysis/decoded/scripts.js:4962`）。
- 目标：
  - `local` = **下一次**本地零点毫秒（与官方 `crossTime` 同义）：`Math.floor((now + 8 * 3600 * 1000) / 86400000 + 1) * 86400000 - 8 * 3600 * 1000`；`now` 取 `Date.now()`。
  - `server` = 官方 `CommonData.crossTime`（数值，毫秒；若为秒 `< 1e11` 按 ×1000 归一，沿用 `mobTimeMsOf` 同款阈值，不做其它推算）。
  - 触发：`16-net-latency.js` `read()`（`:8-62`）内，`CommonData` 单例可读（同文件已有解析路径）且 `crossTime` 为数值时采样；仅当 `crossTime` 首次读到或与上次已采样值不同才调用 `record`（值相同不重复调用）。采样状态用 `runtime` 上的诊断内存字段保存，不落盘。
  - 取值链隔离（实现回写，D-6 选项 a）：`CommonData` 单例由私有 `dayZeroCdOf(cc, win)` 独立解析（`cc.CommonData.instance` → `sysExportOfTop('CommonData')` → `S` / `SeasonMgr` / `MsgMgr` 单例中带 `crossTime` 者），**不参与也不修改 `read()` 既有的 `cd` 取值链**（`serverTimeAgeMs` / `via` / `confidence` 逐字段不变，B-1）。
  - `extra.source` 记**实际命中**的路径串：主路径 `cc.CommonData.instance.crossTime`、导出路径 `export.CommonData.instance.crossTime`、单例回退 `export.<holder>.instance.crossTime`（非空、无前导点，SC-07）。
  - `tol = 1`（秒）：两侧都是整点毫秒，容差只容取整误差；海外服 9 小时偏移或跨天源不同源会得到整小时级差异。
  - `extra`：`nowMs`（采样时的 `Date.now()`）、`source`（命中的单例读取路径串，如 `cc.CommonData.instance.crossTime`）。
  - `serverVia = 'CommonData.crossTime'`；`localVia = 'localDateKey+8(nextZero)'`。
  - `crossTime` 读不到 → 不 record。

## 4 排除项

见 §1.2（调研 §6 的 10 项）与 §1.3（`march-ratio` 延后）。实现不得为这些项新增 `record()` 调用、额外字段或探针日志。若日后补齐，须另立规格并更新本文 §1。

## 5 未确认项与触发变更

以下均需真机运行时核对；读不到时按 §2.4 跳过，不产生 unknown、不阻断业务。

| 项 | 待确认内容 | 触发变更条件 |
|---|---|---|
| 官方攻击限制函数可达性 | `getServerAttackLimitLeftCDTime()` 在网页版的导出路径（模块 `ui_go_battle.ts`）与返回数组首项单位 | 真机确认函数名或所在实例不同 → 只改解析路径，tol 与 kind 名不变 |
| 体力字段名 | `_staminaLastUpdateTime`、`staminaMaxValue`、`staminaRecoverInterval` 在网页版 `CommonData` 单例上的可读性与单位（helper 的 stamina holder 链为 `cc.CommonData.instance` → `export.CommonData` → `export.UserTroopsData` / `user_troops_data` / `SoldiersDataInterface` → `soldiers_data.Instance`；`MapEftDataManager` 只出现在解码模块清单，helper 全源 0 命中，见 §7.3 AC-16） | 真机确认字段名或单位不同 → 只改读取字段与换算，tol 不变；确认体力实际挂在 `MapEftDataManager` 上 → 在该 holder 链追加一个只读候选并同步本节与 AC-16 的守卫对象；公式口径变化才改 spec |
| 官方零点字段 | `CommonData.crossTime`（`GcUtcNextZeroClockTimestamp` 写入）在网页版可读性与单位 | 真机确认字段名不同或由消息推送 → 只改读取点；若只存在于推送回调则改挂既有消息监听，不新增调度任务 |
| 宝藏官方倒计时文本 | 活动场景内官方倒计时文本的节点路径、文本形态（`HH:MM:SS` / `X天 HH:MM:SS` / `已到期`）与是否唯一 | 真机给出路径与形态后调整解析正则与匹配判据（按 §3.6 / SC-17 多候选口径）；读不到或命中多条仍保持不记录 |
| `PsMapArmy.startTime/endTime` | 真机 `GcCaravanTradeArmy.mapArmy` 是否提供 `startTime / endTime`（当前注释记为缺失） | 可读时按 SC-01 另立 `march-ratio` |
| 网页版与 APK 版本一致 | 调研 §7.4：`analysis/decoded/` 结论需在网页运行时用 `via` 字段核对 | 出现 `via` 与预期不符 → 先核对字段来源，不改判定口径 |

## 6 实现落点清单

| 文件 | 改动 |
|---|---|
| `userscript/src/15-server-compare.js` | `record()` 增加 `opt.throttleMs` 与按 kind 的节流时刻表；`reset()` 清表；其余不变 |
| `userscript/src/54-rally-daily.js` | `rallyDailyOfficialCountsOf()` 缓存 `officialDetailOrder`；`rallyDailyStatusOf()` 末尾按三组记录（kind 1） |
| `userscript/src/40-mobcamp-core.js` | 新增只读官方解析函数；`mobAttackLimitOf()` 两处 return 前记录（kind 2） |
| `userscript/src/52-session-join.js` | `protoRemainSecOf(md)` 返回前记录（kind 3） |
| `userscript/src/50-session-core.js` | `readRemainingCounts(ctx)` 内 60s 节流旁路采样（kind 4） |
| `userscript/src/42-mobcamp-peek-session.js` | `mobStaminaOf()` 命中 `holder.stamina` 后记录（kind 5）；复算函数为只读私有；`localVia = 'stamina.recompute(_stamina+floor((nowSrv-lastUpdate)/(1000*interval)))'`、`serverVia = <命中 holder tag> + '.stamina'`（如 `cc.CommonData.stamina`） |
| `userscript/src/23-panel-queries.js` | `findTreasureCandidates` 返回前 30s 节流场景文本采样（kind 6） |
| `userscript/src/13-treasure-antique.js` | `treasureStatePass` 在 `recomputed === true` 时记录（kind 7） |
| `userscript/src/18-quick-gather.js` | `planTick` 算完 `remainEff` 后记录（kind 8） |
| `userscript/src/16-net-latency.js` | `read()` 内 `crossTime` 变化采样（kind 9）；`CommonData` 由私有 `dayZeroCdOf` 独立解析，不改 `read()` 既有取值链与输出（§3.9） |
| `tests/test-server-compare.mjs` | 追加 §7 的 AC 断言（既有断言不改） |
| `docs/feature-spec.md` | §1 概览行、§3.10 `compare/` 前缀、§3.16 摘要、§5 待确认行 |

**第二批（§9）追加落点**（第一批各行继续有效）：

| 文件 | 改动 |
|---|---|
| `userscript/src/10-core.js` | 键常量 `COMPARE_STATS_KEY = 'sgbh_compare_stats_v1'` 与 `COMPARE_KIND_MAX = 24` / `COMPARE_PERSIST_MAX_CHARS = 8192` / `COMPARE_PERSIST_GAP_MS = 30000` / `COMPARE_VIEW_KIND_MAX = 8` / `COMPARE_VIEW_LABEL_MAX = 22` / `COMPARE_STORE_LABEL_MAX = 48` / `COMPARE_STORE_KIND_MAX = 40`（放 `:351` `REGISTRY_PERSIST_KEY` 之后，与其他存档键常量同区） |
| `userscript/src/15-server-compare.js` | `ensureLoaded()` / `normalizeStore()` / `cropStore()` / `persistTick()` / `persistNow()`；`record()`（`:39-64`）成功路径末尾调 `persistTick()`；`reset()`（`:74-77`）清内存后立即写空记录；新增 `view()`；导出对象（`:79`）加 `view`；`summary()`（`:66-72`）与 `compare()`（`:29-37`）逐字段不变 |
| `userscript/src/64-ui-log-debug.js` | 在 `:118`（`debugStateBody` 挂载）之后、`:119`（`logBox` 挂载）之前插入静态子标题「重算对比」+ 容器 `data-sgbh-debug-compare`；新增 `_cmpRow()` / `_cmpRender()` / `_cmpNum()`；`_dbgSigs`（`:136`）与 `_dbgRows` 增 `compare` 键；`refreshDebugView()` 末尾在 `_schedRender()` 之后调 `_cmpRender()`；**建 DOM 时不首填**（实现回写：`view()` 会触发 `ensureLoaded()`，而 §9.3.1 要求脚本初始化阶段不读 storage，也让测试能在 `bootHelper` 之后注入 `GM_getValue`；首填由首次 `refreshDebugView()` 完成 —— 切到调试页的 `switchTab('logs')` 或 2s 刷新任务的第一次触发） |
| `userscript/src/60-ui-frame.js` | 兜底 CSS 工具类补 `['w-44', 'width:176px']`（`:67`，紧随 `w-11` 之后）：`_cmpRow` 的标签列用 `w-44`（`176px`，容 22 字符 kind 名），游戏页缺 Tailwind 时靠它保宽；测试断言见 `U-CSS7`（`tests/test-core-ui.mjs`） |
| `tests/test-server-compare.mjs` | AC-28～AC-36、AC-38 的数据面断言（持久化往返、节流、裁剪、脏数据、守卫白名单）；AC-16 的落盘键白名单与写入次数断言按 §7.3 改写 |
| `tests/test-core-ui.mjs` | AC-22～AC-27、AC-37 的 DOM 面断言（位置、钩子、行结构、截断、2s 刷新复用节点） |
| `docs/feature-spec.md` | §1 概览行（数据边界字段）、§2.3「清空日志」行、§2.6 调试分区、§3.12 存档键、§3.16 摘要、§5 待确认行 |
| `docs/panel-ia-and-config-io-spec.md` | §2.4 页内结构与静态子标题（两个 → 三个）、§4.3 钩子表新增 `data-sgbh-debug-compare` 与计数 25 → 26 |
| `docs/panel-ia-design.md` | §5 调试页文档序与线框、§6 钩子表新增一枚与计数 25 → 26、静态子标题「两个」改「三个」 |

导出面（供测试与验收）：不改 `CaravanProto._serverCompare` 结构；已新增两个只读内部导出：`MobCampProto._officialAttackLimitRemainSecOf`（纯读，返回 `{ value, via }`）与 `SearchSession._protoRemainSecOf`（`protoRemainSecOf` 本体，验收直接调用）；其余走既有导出（`SearchSession._rallyDailyStatus`、`SearchSession.readRemainingCounts`、`SearchSession._treasureRemainSecOf`、`MobCampProto.attackLimitOf`、`MobCampProto.staminaOf`、`QuickGather.planTick`、`NetLatency.read`、`treasureSaved.stateOf`、`PanelQueries.findTreasureCandidates`）。

## 7 验收标准（AC）

判定环境：`tests/env.mjs` 的 `makeGameEnv()` + `bootHelper()`（`logLevel: 'DEBUG'`，`Logger.debug/warn/info` 被捕获）；时钟可按 `bootHelper(env, mutate, globals)` 注入伪 `Date`。所有断言在 `tests/test-server-compare.mjs` 增补，不删改既有断言。

### 7.1 `record()` 扩展

| 编号 | 断言 |
|---|---|
| AC-1 | 既有行为回归：`compare()` 四种 state、`tol` 缺省/负值、`extra` 平铺、`localVia` / `serverVia`、`summary()` 六字段、`reset()` 与现有一致（既有 `test-server-compare.mjs` 全部断言保持 PASS） |
| AC-2 | 传 `throttleMs` 时：首次 `record()` 返回 fields 并计数；同 kind 窗口内二次调用返回 `null`，`summary().total` / `byKind[kind].total` 不增、日志条数不增、`summary().last` 不变 |
| AC-3 | 伪时钟推进 ≥ `throttleMs` 后同 kind 再次调用正常记录并刷新节流时刻；不同 kind 互不节流 |
| AC-4 | `reset()` 清空节流表：`reset()` 后立刻调用同 kind 可再次记录 |
| AC-5 | 不传 `throttleMs` 时同 kind 连续 5 次调用产生 5 条记录（既有语义不变） |

### 7.2 逐 kind 记录与字段

| 编号 | 断言 |
|---|---|
| AC-6 | 桩 `SearchSession._protoOfficialAutoRead` 返回 `{ok:true, proxyFound:true, detailPresent:true, officialDetailOrder:3, dailyJoinRallyWorldBossRewardTimes:2, dailyJoinRallySevenCaptureRewardTimes:1, dailyJoinRallyZhujiuRewardTimes:0}` 且本地计数为 0/1/0 时调用 `_rallyDailyStatus()`：出现 `compare/rally-daily-alliance_camp`、`compare/rally-daily-hero_rally`、`compare/rally-daily-zhujiu` 各 1 条，`tol === 0`，`extra` 含 `group` / `effective` / `date` / `officialDetailOrder === 3`；不出现 `compare/rally-daily-lvbu`；`officialDetailOrder: -1` 或 `ok:false` 时不产生任何 `compare/rally-daily-*` 日志 |
| AC-7 | `MobCampProto.attackLimitOf('mob')` 在官方解析函数可解析且 `|official - remainSec| <= 1` 时记 `compare/mobcamp-attack-limit-remain` 且 `state === 'match'`；差 ≥2 时 `state === 'mismatch'` 且走 WARN；`extra` 四键 `sec` / `limitField` / `serverType` / `lastSetOutVia` 齐备；解析函数不可用时该 kind 0 条日志 |
| AC-8 | 对 `protoRemainSecOf(md)` 的调用（经 `SearchSession._protoRemainSecOf`）在 `arriveTime` / `endTime` 齐备时记 `compare/rally-remain-sec` 一条，`local = round`、`server = ceil`、`tol === 1`、`state === 'match'`、`extra.field ∈ {'arriveTime','endTime'}`、`extra.remainMs` 为毫秒差；两字段均缺失时 0 条 |
| AC-9 | 桩 `AntiqueProto.countsOf()` 给出 `remain_Help` / `remain_Rob` 且场景桩给出 `2/5` 文本时，`readRemainingCounts(ctx)` 产生 `compare/treasure-daily-remain` 两条（`extra.field` 分别为 `help` / `rob`），`tol === 0`，`extra` 含 `hits > 0` 与截断的 `sample`；`ctx` 为空或无 scene 时 0 条；文本路无命中时 0 条；60s 节流窗口内二次调用不执行场景遍历（`walkActiveScene` 调用次数不增、不产生日志）；原函数返回的 `protectRemain` / `robRemain` / `source` 与不启用采样时一致；场景内 12 处命中时 `extra.hits` 取上限 8（§3.5 的 0–8） |
| AC-10 | `CommonData.instance` 桩同时给出 `stamina` 与 `getPropValue(STAMINA)` + `_staminaLastUpdateTime` + `staminaRecoverInterval` + `staminaMaxValue` 时，`MobCampProto.staminaOf()` 产生 `compare/stamina-now`，`server === holder.stamina`，`local` 按 `min(cap, base + floor((nowSrv - lastUpdate) / (1000 * interval)))` 复算，`tol === 1`，`extra` 五键齐备；缺任一输入时 0 条（`base` / `cap` / `interval` / `lastUpdate` / `nowSrv` 逐项单独置空各断言 0 条，且 `staminaOf()` 原取值不变） |
| AC-11 | 场景桩恰好 1 条可解析倒计时文本时，按 SC-17 多候选三段判定产生 `compare/treasure-remain-sec`：可算候选恰 1 条（`extra.pick === 'sole'`）或多条中容差带（±2s）恰 1 条（`'within-tol'`）→ 记 1 条、`tol === 2`、`extra` 含 `text` / `items`（可算候选数）/ `texts === 1` / `itemKey` / `pick`；容差带内多条 → 歧义 0 条；无候选在容差带且最近差 ≥ 60s → 记 1 条 mismatch（`'nearest-far'`），差 < 60s → 抖动带 0 条；存在 2 条可解析文本时 0 条；`已到期` 解析为 0（记 1 条 `mismatch`）；`MM:SS`（如 `02:05`）不走这套解析（0 条）；30s 窗口内二次调用不再遍历场景、不再产生日志，且以 `SceneWalker.walkActiveScene` 调用次数差恰为采样那 1 次为证（不只靠日志条数，避免被 `record()` 自带 `throttleMs` 遮蔽）；窗口过后重新记录并重新遍历 1 次 |
| AC-12 | `treasureSaved.stateOf(item, now)`（`treasureStatePass`）在原始 `stateKey='time'` 且 `finishTime <= now` 时返回 `recomputed: true` 并产生 `compare/treasure-state-recompute`，`local === 1`、`server === 0`、`state === 'mismatch'`、`extra.rawStateKey === 'time'`、`extra.passKey === 'claim'`；未到点（`recomputed: false`）时 0 条 |
| AC-13 | `QuickGather.planTick({... queue:{remain:3, used:2, limit:5}, queueBudget:5, sentSoFar:3 ...})` 产生 `compare/queue-remain`，`local === remainEff`、`server === 3`、`tol === 0`、`extra` 七键齐备；无 `queueBudget` 时 0 条；`planTick` 返回的 `action` / `code` 与未启用记录时一致 |
| AC-14 | `NetLatency.read()` 在 `CommonData.instance.crossTime` 为数值时首次记录 `compare/day-zero` 一条，`local` 为下一次 UTC+8 零点、`server === crossTime`、`tol === 1`；`crossTime` 相差 3600s 桩时为 `mismatch`；`crossTime` 缺失时 0 条；同一 `crossTime` 连续调用不重复记录；`extra.source` 为实际命中路径串（主路径 `cc.CommonData.instance.crossTime`，`CommonData` 缺失时回退单例为 `export.S.instance.crossTime`，非空且无前导点），且回退命中不改变 `read()` 的 `serverTimeAgeMs` / `via` / `confidence`（§3.9） |
| AC-15 | 全部新增 kind 在 `summary().byKind` 中 `unknown === 0`（新增 kind 不产生 unknown） |

### 7.3 硬边界不变量

| 编号 | 断言 |
|---|---|
| AC-16 | 只读：在一个守卫块内真实触发 §7.2 **全部 11 个 kind** 的路径（以 `summary().byKind` 逐个 `total ≥ 1` 为证，缺任一个 kind 即 FAIL），其后：helper **实际读取**的游戏对象桩 —— `cc.CommonData.instance`（stamina / day-zero / attack-limit / rally-* 的读取面）、`cc.UiGoBattle.instance`（`40-mobcamp-core.js` `officialAttackLimitTargetOf` 调用 `getServerAttackLimitLeftCDTime` 的实例）、回包 `msg.mapArmy`（`31-caravan.js:792` `safeFieldOf(msg,'mapArmy')` 的读取面）——无属性被赋值（以 `Proxy` set 计数为 0 且前后 JSON 快照一致为证）；`storageSet` 落盘路径（`GM_setValue` / `localStorage.setItem`）调用次数与「同一路径链但 `record` 置空」的对照跑相同，且落盘键只有既有业务键（SC-10）；`runtime.config` 无新增键。桩名同步依据（D-7 回写）：`MapEftDataManager` 只出现在解码模块清单（`analysis/decoded/scripts.js` 的 `MapEftDataManager.ts`），`grep -rn "MapEftDataManager" userscript/src` 0 命中，helper 不读取它，故它不构成守卫对象。**第二批口径改写（SC-13，落到 AC-33）**：落盘键不再是「只有既有业务键」——白名单为 `sgbh_rally_daily_v1` / `sgbh_treasure_saved_v1` / `sgbh_compare_stats_v1` 三个；且 compare 路径在守卫块内允许恰 1 次持久化写入（30s 节流下的首次写盘），`GM_setValue` 次数差由「与对照跑相等」改写为「对照跑 + 1」 |
| AC-17 | 不阻断发送：使 `Logger.warn` / `Logger.debug` 抛错后重跑，`attackLimitOf().remainSec` / `blocked`、`planTick().action`、`treasureStatePass().stateKey`、`readRemainingCounts()` 的 `protectRemain` / `robRemain` / `source` / `paths` 与不抛错时一致（`paths` 用于锁定内层 `try/catch`：去掉它时抛错会落到外层 `catch` 并继续走文本路，`paths` 由 `[]` 变 2 条）；并出现 `warnSwallowed` 的对应 site（含 `Logger.debug` 抛错时的 `swallow/50-session-core/...`） |
| AC-18 | 无新增发包：上述路径跑完 `env.sentPackets.length` 与基线相同（无新增 `sendMsg`） |
| AC-19 | 无新增 DOM / 钩子：`document` 内 `[data-sgbh-*]` 节点数与 `document.createElement` 调用次数前后相等；`Scheduler` 任务 id 集合无新增 |
| AC-20 | 既有两 kind 不变：`compare/caravan-grid-x` / `compare/caravan-grid-y` / `compare/setout-*` 的 kind 名、`tol`（1 / 0）、`extra` 键集合（`caravanIdMask` / `status` / `ratio`；`same` / `localRaw` / `serverRaw` / `candidateKey` / `seq`）与日志消息（`local vs server compare` / `local vs server mismatch`）不变 |
| AC-21 | 文档一致：`docs/feature-spec.md` §1 概览含本功能行、§3.16 指向本文、§3.10 事件前缀含 `compare/`、§5 含 §5 所列待确认行；本文与决策文档互相引用且无悬空引用 |

### 7.4 调试页「重算对比」显示（第二批，§9.1）

DOM 面断言落 `tests/test-core-ui.mjs`（与既有调试页断言同文件），行内文本用容器 `children` 的 `children` 直读，不依赖实现内部变量。判定环境同 §7 前言（`makeGameEnv()` + `bootHelper()`，`logLevel: 'DEBUG'`）。

| 编号 | 断言 |
|---|---|
| AC-22 | 位置与钩子：`findByAttr('data-sgbh-debug-compare').length === 1`，该节点父节点为 `[data-sgbh-tab-page="logs"]`；其前一个兄弟（`children.indexOf(node) - 1`）是一段静态子标题 `div`，`textContent === '重算对比'`，className 与「定时任务」「当前状态」两段子标题**逐字相同**；DOM 序满足「`data-sgbh-debug-state` 下标 < 子标题「重算对比」下标 < `data-sgbh-debug-compare` 下标 < `data-sgbh-logbox` 下标」，且 `data-sgbh-logbox` 仍是该页最后一个子节点；`[data-sgbh-debug-state]` 仍恰 6 行、标签序列不变；`[data-sgbh-*]` 去重属性名集合比基线恰多 1 枚 `data-sgbh-debug-compare`（`data-sgbh-debug-section-toggle` 仍 0 个）；`document.createElement` 之外无新钩子，容器自身不带 `role` / `tabindex` / 事件监听。（D-10 回写）集合口径：收集面 = document 树 ∪ 本次 boot 期间 `createElement` / `createElementNS` 出的全部节点，并先跑一次 `refreshDebugView()` 让「当前状态」等动态行建出来；固定基线 193 枚（含关闭态说明行 `data-sgbh-net-latency-off`），加 `data-sgbh-debug-compare` 后恰为 194 枚，多一枚或少一枚即 FAIL。（O-4 回写）「无事件监听」用「建节点即包一层 `addEventListener` 计数」的 document 装载一次，断言容器及其子树的调用计数为 0，且同一次 boot 内其它元素确有调用（证明计数非空转） |
| AC-23 | 行结构与空态：新 ctx 中 `summary().total === 0` 时调用 `runtime.refreshDebugViewFn()`，容器 `children.length === 3`；行标签序列 `join(',') === '累计,最近,最近失配'`；第 1 行值为逐字 `总 0 · 匹配 0 · 失配 0 · 未知 0`；第 2 / 3 行值均为逐字 `—`；每行恰 2 个子节点（标签列 class 含 `w-44` 且 `whitespace-nowrap`，值列 class 含 `flex-1` 与 `break-words`），行及其子节点**不带任何 `data-sgbh-*` 属性**；容器内不存在文本含「暂无」的行。（O-3 回写）标签列的 `w-44` 依赖 `60-ui-frame.js` 的兜底 CSS，故另有一条文本断言钉住 `['w-44', 'width:176px']` 已定义（与既有 `w-36` / `text-slate-300` 等兜底断言同法） |
| AC-24 | 有记录时的文案与排序：以 `record()` 注入 3 个 kind —— `b-kind`：2 次 match、1 次 mismatch（末次失配 `local 12 / server 10 / tol 1`、label `b label`）；`a-kind`：1 次 match；`c-kind`：1 次 unknown（`local null`）——再刷新，容器行数为 6（3 汇总 + 3 明细）；`累计` 行值逐字 `总 5 · 匹配 3 · 失配 1 · 未知 1`；明细行标签序列 `join(',') === 'b-kind,a-kind,c-kind'`（失配降序 → 共降序 → 名升序）；`b-kind` 行值逐字 `匹配 2 · 失配 1 · 未知 0 · 共 3`；`最近失配` 行值含 `HH:MM:SS` 形态的时间戳、`b-kind`、`b label`、`差 2`、`本地 12 / 服务端 10`；`最近` 行值含 `c-kind` 与 `未知` 与 `差 —`（unknown 的 `absDiff` 为 null 写 `—`）；出现「其余」行的条件为 kind 数 > 8（本例不出现） |
| AC-25 | 截断与上限：① 注入 12 个 kind（`k00`…`k11`，total 依次 12…1，其中 `k11` 末位）后刷新，明细行恰 8 行 + 1 行「其余」，末行标签 `其余`、值为逐字 `其余 4 个 kind · 匹配 m · 失配 x · 未知 u · 共 t`（四项 = 后 4 个 kind 的求和）；② 记一条 kind 名为 30 字符的记录，其明细行标签为「前 22 字符 + `…`」（长度 23，逐字断言该值）；③ 记一条 `label` 为 60 字符的失配记录，`view().lastMismatch.label.length === 48`；④ `_cmpNum` 口径：非有限值（`NaN` / `Infinity` / `null`）显示 `—`，整数原样（`12` → `12`），非整数量化到 3 位小数（`1.23456` → `1.235`，`0.0004` → `0`）。（D-11 回写）非有限值分支的做法：不改实现，临时替换 `view` 返回 `total: NaN` / `match: Infinity` / 差值 `NaN` 的只读快照后刷新，断言「累计 / 最近 / 最近失配 / 明细」四行对应位置一律写 `—` |
| AC-26 | 刷新接入与开销：连续两次 `runtime.refreshDebugViewFn()`（其间不写统计）后，容器各行的节点 `===` 上一次的同一批节点（`children[i]` 恒等，`children.length` 不变，`_dbgSync` 复用而非重建）；第二次刷新期间 `document.createElement` 调用次数为 0；两次刷新期间 `GM_getValue` 与 `localStorage.getItem` 调用次数均为 0（显示只读内存，含 `view()` 路径不再触碰 storage；（O-5 回写）两个计数器在第一次刷新之前就装好，覆盖两次刷新的整个窗口）；`userscript/src/64-ui-log-debug.js` 源码文本不含 `innerHTML`、`querySelector`、`querySelectorAll`、`getBoundingClientRect`、`getComputedStyle`（与 `tools/lint-hotpath.mjs` 的 `BANNED` 同集合，该文件不在 `HOT_PREFIX_FILES` 13 个片段内，本条为文本守卫）；`view` 不可用（把 `CaravanProto._serverCompare` 临时置为 `null`）时刷新不抛错，容器仍有 3 行（计数 0、`最近` / `最近失配` 为 `—`） |
| AC-27 | 调试区只读不变量：刷新前后 `JSON.stringify(runtime.config)` 相同；`ctx.logs.length` 增量为 0（刷新不写日志）；`env.sentPackets.length` 不变；`Scheduler.list()` 的 id 集合不变；`GM_setValue` 调用次数不变（刷新不写盘） |

### 7.5 核心信息持久化（第二批，§9.2 / §9.3）

数据面断言落 `tests/test-server-compare.mjs`。捕获与注入方式：包 `ctx.w.GM_setValue` 记录 `sgbh_compare_stats_v1` 的每次写入值，注入则替换 `ctx.w.GM_getValue` 让该键返回给定值（`bootHelper` 的 `mutate(w, h)` 钩子在脚本装载后运行，懒加载保证此时替换仍生效）。

| 编号 | 断言 |
|---|---|
| AC-28 | 往返（跨会话恢复）：会话 A 记 `k1` 1 次 match、`k2` 1 次 mismatch（`local 20 / server 10 / tol 1`、label `k2 label`），捕获落盘值 `S`：`S.v === 1`、`typeof S.at === 'number'`、`Object.keys(S).sort().join(',') === 'at,byKind,v'`、`S.byKind.k1` 的 `match/mismatch/unknown === 1/0/0` 且**不含** `lastMismatch`、`S.byKind.k2.lastMismatch` 为 `{at,label,local,server,diff,tol}` 六键且 `diff === 10`；会话 B 注入 `S` 后首个 `summary()` 返回 `total 2 / match 1 / mismatch 1 / unknown 0`、`byKind.k1.total === 1`、`byKind.k2.mismatch === 1`；`view().lastMismatch` 等于会话 A 的失配六字段并带 `kind === 'k2'`；`summary().last === null`（`last` 不持久化）；`summary()` 键集合仍为 `byKind,last,match,mismatch,total,unknown`（SC-16） |
| AC-29 | 节流表与 `last` 不落盘：会话 A 以 `throttleMs: 60000` 记 `k1`（首次成功），立刻以同 kind 再记返回 `null`；捕获落盘值 `S`：`JSON.stringify(S)` 不含 `throttle` 字样、`S.last` 不存在；会话 B 注入 `S` 并立刻以同 kind `throttleMs: 60000` 再记一次 → 返回 fields 而非 `null`（节流窗口不跨会话），`summary().total` 相对注入值 +1 |
| AC-30 | 写入节流 30s：伪时钟 `t0` 下连续 5 次 `record()`（同一 kind 与不同 kind 混合，跨 0～5s）→ `sgbh_compare_stats_v1` 的写入次数恰为 1，且写入值为第 1 次之后的状态；推进到 `t0 + 30000` 再 `record()` → 写入次数 2、值含前 5 次与本次的累计；被 `opt.throttleMs` 跳过的调用（返回 `null`）不产生写入（窗口内同 kind 二次调用后写入次数不变）；`summary()` / `view()` 调用 20 次不产生任何写入；写入走 `storageSet` 语义（`GM_setValue` 已被 stub 时只用 GM 通道，`localStorage.setItem` 调用 0 次） |
| AC-31 | 上限与裁剪：注入 30 个 kind（`total` 依次 30…1、名 `k00`…`k29`）并触发一次窗口外写入 → 落盘值 `Object.keys(byKind).length === 24`，保留集合为按 `(total 降序 → mismatch 降序 → kind 名升序)` 的前 24（`k00`…`k23`），`JSON.stringify(落盘值).length <= 8192`；内存 `summary().byKind` 仍含 30 个 kind（裁剪只影响落盘）；再构造「24 个 kind 且每条 `lastMismatch.label` 40 字符」的总长超 8192 场景 → 落盘值仍 `<= 8192`（第二阶段截 `label` 到 24 字符、第三阶段从排序末位整条移除），且被移除 kind 的计数在内存 `summary()` 中仍可读。（D-9 回写）第二阶段的「`label` 截到 24 字符」以控制字符超限场景直接断言：落盘值中带 `lastMismatch` 的 kind 必满足 `label.length <= 24` 且至少一条恰为 24；该场景的落盘快照需先推进 30s 再记一条同 kind 记录来触发（否则拿到的是 30s 写盘节流内的首条快照，只有 1 个 kind） |
| AC-32 | 脏数据兜底（5 组，各起一个新 ctx）：① 键值非对象（串 `'not-json'`）② `{v: 2, byKind: {k1: {match: 5, mismatch: 0, unknown: 0}}}` ③ `{v: 1, byKind: []}` ④ `{v: 1, byKind: {k1: {match: -3, mismatch: 'x', unknown: null}}}` ⑤ `{v: 1, byKind: {k1: {match: 1, mismatch: 0, unknown: 0, lastMismatch: {at: 'x'}}, '': {match: 9, mismatch: 0, unknown: 0}}}` —— 均不抛错、`summary()` 各项为有限非负数：①②③ 全零；④ 三计数归 `0/0/0`（负值与非数值按 0）；⑤ 计数保留 `k1.match === 1`、空串 kind 被丢弃、`lastMismatch` 整条丢弃（`view().byKind.k1.lastMismatch === null`）；发生丢弃时恰 1 条 DEBUG 日志 tag `compare/store`、消息 `compare stats load`、字段含 `keptKinds` / `droppedKinds` / `droppedMismatch`；干净数据（合法 `S`）载入时该日志 0 条；`GM_getValue` 对该键只读 1 次（懒加载：多次 `record()` / `summary()` / `view()` 后读取次数仍为 1） |
| AC-33 | 落盘键白名单与写入次数（**AC-16 的改写项**）：在 §7.3 AC-16 的 11-kind 守卫块内，`real.gmKeys` 每项匹配 `/^sgbh_(rally_daily_v1|treasure_saved_v1|compare_stats_v1)$/`；`real.gmWrites - ctrl.gmWrites === 1`（compare 路径在守卫块内恰 1 次持久化写入，因首次记录触发写盘、其后在 30s 窗口内）；`ctrl.gmKeys` 不含 `sgbh_compare_stats_v1`；`runtime.config` 无新增键、`localStorage` 无落盘键、`[data-sgbh-*]` 节点数不变、无新增发包与调度任务（后四项与 AC-16 / AC-19 同口径，沿用原断言） |
| AC-34 | 不进配置导入导出：导出 envelope（设置页导出流程产出的 JSON）的 `JSON.stringify` 不含 `sgbh_compare_stats_v1` 与 `compare`（大小写敏感）；`sgbh_config_v1` 的落盘值不含 compare 相关字段；导入一份含未知顶层键 `compare: {...}` 的 envelope 后，`runtime.config` 无该键、`summary()` 与落盘值不变 |

### 7.6 清空语义（第二批，§9.4）

| 编号 | 断言 |
|---|---|
| AC-35 | `reset()`：先制造 2 个 kind 的累计（含 1 次 mismatch）并落盘，再 `reset()` → `summary()` 为 `{total:0, match:0, mismatch:0, unknown:0, byKind:{}, last:null}`、`view().lastMismatch === null`；落盘值被立即写成 `{v:1, at:<ms>, byKind:{}}`（键仍存在、`Object.keys(byKind).length === 0`），写入次数 +1 且**不受 30s 节流约束**（同一 30s 窗口内先 `record()` 后 `reset()` 得到 2 次写入）；`reset()` 后 30s 窗口内再 `record()` 不立即写盘（写入次数不变）；节流表同时清空（`reset()` 后同 kind 立刻可记，与 AC-4 一致） |
| AC-36 | 「清空日志」边界：先造累计并落盘，再点 `data-sgbh-log-clear` → 确认块出现 → 点「确认清空」（`Logger.clear()`）：`Logger.entries()`（`Logger.clear()` 清内部缓冲；`ctx.logs` 是测试侧 append-only 捕获数组，不受其影响）被清空，但 `summary()` 各计数、`view()` 的 `byKind` / `lastMismatch`、落盘值 `S` 与 `sgbh_compare_stats_v1` 的写入次数**全部不变** |
| AC-37 | 无清空按钮：调试页内不含文本为「清空对比」「清空统计」「重置统计」的节点；`findByAttr('data-sgbh-log-clear').length === 1`（既有按钮，行为不变）；`data-sgbh-debug-compare` 内 `children` 全部为文本行、无 `button` / `input` / `select` 子节点；`[data-sgbh-*]` 属性名集合相对基线只多 `data-sgbh-debug-compare` |

### 7.7 文档一致（第二批）

| 编号 | 断言 |
|---|---|
| AC-38 | `docs/server-compare-spec.md` 含 §9 与 AC-22～AC-38、B-3 表项含 `sgbh_compare_stats_v1` 与 `data-sgbh-debug-compare`；`docs/feature-spec.md` §1 概览行提到调试页「重算对比」与 `sgbh_compare_stats_v1`、§3.12 存档键列表含 `sgbh_compare_stats_v1`、§3.16 提到 `view()`、§2.6 提到「重算对比」小节、§5 含本批待确认行；`docs/panel-ia-and-config-io-spec.md` §4.3 钩子表含 `data-sgbh-debug-compare` 且计数写作 26；`docs/panel-ia-design.md` §6 含同一枚且计数写作 26；决策文档含 `SC-11`～`SC-16` 且与规格互引（正则断言：`/SC-11/`、`/server-compare-spec\.md/` 双向命中），无指向本文不存在章节的引用 |

## 8 交接要点（给实现）

> 第二批（调试页「重算对比」+ 核心信息持久化）的要求见 §9，断言见 §7.4～§7.7；下列 6 条要点对第二批继续有效，第二批另有 §9.8 的 6 条。

1. 先改 `15-server-compare.js`（AC-1～AC-5），再加各 kind；每次加 kind 同步补 §7.2 的对应 AC，并把该 kind 的触发调用加进 AC-16 的 11-kind 守卫块（断言 `summary().byKind` 逐个 `total ≥ 1`，缺任一个即 FAIL）。
2. 所有 `record()` 调用点用 `try/catch` + `warnSwallowed`，并保证在调用前完成两侧数值与 null 判定（§2.4）。
3. 节流用 `opt.throttleMs`；场景遍历（§3.5、§3.6）在窗口内不得执行（独立 `lastWalkAt` 或 `logThrottleOk`）。
4. 官方值一律按 §3 的解析路径读取，解析不到就不记录；不写兜底常量、不读脚本自身渲染文本。
5. 触发点不得新增定时器（B-6）；`day-zero` 挂在 `16-net-latency.js` `read()`，`treasure-daily-remain` 挂在 `readRemainingCounts`，`treasure-remain-sec` 挂在 `findTreasureCandidates`。
6. `pnpm`/npm 不参与；验证命令：`node userscript/build.mjs`、`node tests/run-all.mjs`、`node userscript/build.mjs --check`（拼装、全量测试、分发件与门禁）。

## 9 调试页「重算对比」小节与核心信息持久化（第二批，SC-11～SC-16）

决策：`docs/product/decisions/2026-12-25-server-compare-decisions.md` §4（SC-11～SC-16）。本章覆盖第一批的 2 条边界（§9.6），其余边界不变。`file:line` 仍以 2026-12-25 的 `userscript/src/` 为准。

### 9.1 显示位置与结构（SC-11）

**现状**（`userscript/src/64-ui-log-debug.js`）：`logs` 页内「调试」分区依次为分区标题「调试」（`:97`）→ 静态子标题「定时任务」（`:98`）+ `[data-sgbh-debug-body]`（`:99-101`）→ 「调度任务详情」折叠标题 / 折叠体（`:105-113`，钩子 `data-sgbh-debug-sched-toggle` / `data-sgbh-debug-sched-body`）→ 静态子标题「当前状态」（`:114`）+ `[data-sgbh-debug-state]`（`:115-117`，6 行）→ 日志框 `[data-sgbh-logbox]`（`:119` 最后挂载）。行工厂 `_dbgRow`（`:120-125`，标签列 `w-28`）/ `_schedRow`（`:128-133`，标签列 `w-36`）；按内容签名刷新的行缓存在 `_dbgSigs`（`:136`）/ `_dbgRows`，同步函数 `_dbgSync`（`:142-164`）；`refreshDebugView()`（`:251-300`）每 2000ms 由界面状态刷新任务调用，末尾 `_schedRender()`（`:298`），建 DOM 时 `:302` 首填一次，`:303` 挂到 `runtime.refreshDebugViewFn`。

**目标**：

| 项 | 要求 |
|---|---|
| 小节位置 | 在 `data-sgbh-debug-state` 之后、日志框挂载之前（插入点 `64-ui-log-debug.js:118` 与 `:119` 之间）：静态子标题 `div` 文本「重算对比」（复用 `DEBUG_SUB_TITLE_CLS`（`:96`），**不挂 `data-sgbh-*` 钩子**，与「定时任务」「当前状态」两段子标题同 class）→ 容器 `div[data-sgbh-debug-compare="1"]`（**本批唯一新钩子**，钩子计数 25 → 26） |
| 页内序 | 日志工具栏 → 分区标题「调试」→ 「定时任务」+ body → 「调度任务详情」toggle / body → 「当前状态」+ state body → 子标题「重算对比」+ `data-sgbh-debug-compare` → 日志框（**仍是页内最后一个子节点**） |
| 折叠 / 滚动 / 清空 | **都不做**：容器行数有上界（≤12 行），不设折叠开关、不设 `max-height` 内部滚动（与「当前状态」6 行同级）、不设任何按钮（清空语义见 §9.4）；容器自身不挂 `role` / `tabindex` / 事件监听 |
| 行工厂 | 新增 `_cmpRow(label, val)`：与 `_dbgRow` 同样的两列 `flex` 行（`items-baseline gap-3 py-1 border-b border-slate-800/60`），标签列由 `w-28` 放宽到 `w-44`（容 22 字符 kind 名），标签仍 `flex-none whitespace-nowrap text-[13px] text-slate-400`、值仍 `flex-1 min-w-0 text-[13px] text-slate-200 break-words`；**本容器所有行统一用 `_cmpRow`**（不混用两种列宽）；行及子节点不带任何 `data-sgbh-*` 属性 |
| 刷新接入 | 新增 `_cmpRender()`（与 `_schedRender()` 同型）：读 `CaravanProto._serverCompare.view()` → 拼 `rows`（二维 `[label, value]` 数组）→ 计算 `_dbgSigOf(rows)` → 签名变化才 `_dbgSync(debugCompareBody, 'compare', rows, _cmpRow)`；`_dbgSigs` / `_dbgRows` 增 `compare` 键；`refreshDebugView()` 在 `:298` 的 `_schedRender()` 之后调用；建 DOM 时不首填（理由见本节「刷新接入」行的实现回写）；整函数包 `try/catch` + `warnSwallowed('64-ui-log-debug/_cmpRender', e)` |
| 数据源 | 只经 `CaravanProto._serverCompare.view()`（§9.5，`31-caravan.js:1701` 的既有导出面）；`CaravanProto` 或 `view` 不可用时按「全零 + `—`」渲染 3 行，不抛错、不写日志 |

**行定义**（行序固定；`{HH:MM:SS}` 用既有 `_schedClockOf`（`:177-181`）；数值格式见下）：

| # | 标签 | 值模板 | 无数据时 |
|---|---|---|---|
| 1 | `累计` | `总 {total} · 匹配 {match} · 失配 {mismatch} · 未知 {unknown}` | 照写全 0（不写 `—`） |
| 2 | `最近` | `{HH:MM:SS} {kind 中文业务描述} · {匹配\|失配\|未知} · 差 {absDiff}`（`view().last`） | `—` |
| 3 | `最近失配` | `{HH:MM:SS} {kind 中文业务描述} · {中文 label（与 kind 同义时不重复）} · 差 {_cmpNum(Math.abs(diff))} · 本地 {local} / 服务端 {server}`（`view().lastMismatch`；`view().lastMismatch` 不带 `absDiff`，差取 `|diff|`） | `—` |
| 4…4+n−1 | kind 中文业务描述（截断规则见下；未登记 kind 回落原名） | `匹配 {m} · 失配 {x} · 未知 {u} · 共 {t}` | —（kind 数为 0 时这几行不出现） |
| 末（可选） | `其余` | `其余 {k} 类 · 匹配 {m} · 失配 {x} · 未知 {u} · 共 {t}` | kind 数 ≤ 8 时不出现 |

**展示文案（SC-19，2026-12-25 15:21 用户要求）**：`kind` 不明文显示代号，由 `_cmpKindLabelOf` 翻成中文业务描述（`rally-daily-alliance_camp` → 集结每日次数（山贼营寨）、`rally-daily-hero_rally` → 集结每日次数（英雄集结）、`rally-daily-zhujiu` → 集结每日次数（煮酒模式）、`caravan-grid-x/y` → 马车坐标 X/Y、`treasure-state-recompute` → 宝藏状态提前改判、`rally-remain-sec` → 集结剩余秒数、`queue-remain` → 行军队列余位、`treasure-remain-sec` → 宝藏倒计时秒数、`treasure-daily-remain` → 宝藏每日剩余次数、`mobcamp-attack-limit-remain` → 流寇营寨出征限制剩余秒数、`stamina-now` → 当前体力、`day-zero` → 跨天零点时刻、`setout-<key>` → 出征参数·中文键名）；未登记 kind 原样回落。`_cmpRecordLabelOf` 同步翻译 `lastMismatch.label` 的已知英文标签（`caravan <掩码> x` → `马车坐标 X（掩码）` 等），最近失配行中 label 译文与 kind 译文相同则不重复。**仅影响调试页展示**：`ServerCompare.summary()` / `view()` / 日志 / 落盘里的 kind 与 label 原名不变。

**字段选择**：只展示 `view()` 给出的 6 项统计（`total` / `match` / `mismatch` / `unknown` / 每 kind 三项 + 最近失配）与「最近一次记录」「最近一次失配」两条摘要。`localVia` / `serverVia` / `extra` **不上界面**（日志面已有，界面只回答「差多少」）。`unknown` 保留展示，但第一批 11 个 kind 的 `unknown` 恒 0，非零只可能来自既有 `caravan-grid-x/y` 与 `setout-<key>`。

**排序与上限**（`COMPARE_VIEW_KIND_MAX = 8`）：明细行按 `(mismatch 降序 → total 降序 → kind 名升序)` 取前 8；第 9 名及以后并入「其余」行（`k` = 被并掉的 kind 数，其后四项为这些 kind 求和的 count）。

**截断规则**：

| 对象 | 上限 | 位置 | 超限处理 |
|---|---|---|---|
| kind 名（明细行标签） | 22 字符（常量 `COMPARE_VIEW_LABEL_MAX`） | 显示 | `slice(0, 22) + '…'`（标签长 23）；统计与日志里的 kind 名不动 |
| `lastMismatch.label`（第 3 行） | 24 字符（显示） | 显示 | `slice(0, 24) + '…'` |
| `lastMismatch.label`（落盘） | 48 字符（常量 `COMPARE_STORE_LABEL_MAX`） | 落盘 | 写入前 `slice(0, 48)` |
| kind 名（落盘键） | 40 字符（常量 `COMPARE_STORE_KIND_MAX`） | 落盘 | 写入前 `slice(0, 40)`；载入时同规则截断，截断后重名的合并计数 |
| 行总数 | 12 行（3 汇总 + 8 明细 + 1 其余） | 显示 | 见排序与上限 |

**数值与时间格式（`_cmpNum(v)`）**：非有限值（`NaN` / `±Infinity` / `null` / 非数值）→ `—`；整数值 → `String(v)`；非整数 → `String(Math.round(v * 1000) / 1000)`。时间一律 `HH:MM:SS` 本地时刻（`_schedClockOf`），不显示日期。

**空态**：`summary().total === 0` 时容器恰 3 行（第 1 行全 0、第 2 / 3 行 `—`），无 kind 明细行、无「其余」行、不写「暂无」这类空态提示行（与 `data-sgbh-debug-state` 同风格：行一直在，值说明状态）。

### 9.2 核心信息的持久化范围与保留策略（SC-12）

| 内容 | 落盘 | 口径与理由 |
|---|---|---|
| 每 kind `match` / `mismatch` / `unknown` | 是 | 累计跨会话延续、不清零、不按日；这是「两端是否系统性偏差」的唯一依据 |
| 顶层 `match` / `mismatch` / `unknown` / `total` | 否 | 由 `byKind` 求和得到，不落冗余字段，避免两处读数不一致 |
| 每 kind `lastMismatch`（`at` / `label` / `local` / `server` / `diff` / `tol`） | 是 | 只在失配时更新；回答「上一次差在哪一条」，六字段与日志里的失配字段同名同义 |
| `stats.last`（最近一次任意状态，含 match） | 否 | match 每拍变、信息量低，落盘会把写入频率拉到每拍一次；重载后「最近」行显示 `—` 直到下一条记录（第 3 行仍有值） |
| 节流时刻表 `throttleAt` | 否 | 跨会话无意义；重载后从零开始，最坏情况每种 kind 多记 1 条（仍受各 kind 的 `throttleMs` 与调用点触发频率限制） |
| 视图态（`_dbgSigs` / `_dbgRows` / 任何折叠态） | 否 | 纯渲染缓存 |

- **不分 profile 分桶**：口径与 `sgbh_treasure_saved_v1` / `sgbh_rally_daily_v1` 按档案分桶不同 —— 那两个键承载业务闸门，本键只承载诊断。触发变更：真机出现「多账号互相污染导致无法诊断」→ 另立分桶并换键 `sgbh_compare_stats_v2`。
- **不进配置导入导出**：本键是存档键、不在 `runtime.config` 内，`normalizeConfig()` / `normalizeProfile()` 不涉及；导出 envelope 不带、导入不写（`docs/panel-ia-and-config-io-spec.md` §3.2 / §3.5 的隐私边界不变）。
- **不跨设备**：只落在本机 `GM_*`（缺失时 `localStorage`）。
- **保留策略**：不设过期时间（不按 TTL 淘汰），只按 §9.3 的条数 / 字符上限裁剪；清空只有 §9.4 的 `reset()`。

### 9.3 存储键、schema、上限、写入节流与兜底（SC-13）

**键**：`sgbh_compare_stats_v1`（常量 `COMPARE_STATS_KEY`，与既有存档键常量同区，位置在 `10-core.js:351` `REGISTRY_PERSIST_KEY` 之后）。**本批唯一新增存储键**。

**值 schema**：

```js
{
  v: 1,                       // schema 版本，固定 1；≠1 时整份丢弃、按全零起
  at: 1700000000000,          // 最近一次成功写入的时刻（ms）
  byKind: {
    "day-zero": {
      match: 4, mismatch: 1, unknown: 0,
      lastMismatch: { at: 1699999000000, label: "day zero", local: 1700006400000, server: 1700002800000, diff: 3600000, tol: 1000 }
    }
  }
}
```

- `lastMismatch` 可选：该 kind 从未失配时不写这个键（不写 `null`、不写空对象）。
- 落盘对象只有 `v` / `at` / `byKind` 三个键（AC-28 逐字断言）；`kind` 不进 `lastMismatch`（它是 `byKind` 的键），由 `view()` 在读取时补上。

**上限**：`COMPARE_KIND_MAX = 24` 个 kind；序列化后 `COMPARE_PERSIST_MAX_CHARS = 8192` 字符。写入前按 `(total 降序 → mismatch 降序 → kind 名升序)` 裁剪，**三阶段按序执行**：

1. kind 数 > 24 → 保留排序前 24 个，其余不落盘（内存 `stats` 与界面照常，重启后这些 kind 从 0 起算）；
2. 序列化长度 > 8192 → 把每个 kind 的 `lastMismatch.label` 截到 24 字符后再算；
3. 仍 > 8192 → 按同一排序从**末位**整条移除 kind（含其计数）直到 ≤ 8192 或 `byKind` 为空。

裁剪不写日志（避免写盘路径反过来占日志缓冲），裁剪结果只体现在下次读取；内存统计不受裁剪影响。载入后同样套一次本裁剪。**实现实测（回写）**：按正常取值（≤24 个 kind、kind 名 ≤40 字符、`lastMismatch.label` ≤48 字符）序列化约 4.2–7.6 K 字符，**到不了 8192**，故第 2 / 3 阶段在正常数据下不会触发、只作兜底；AC-31 除按规格构造「24 kind × 40 字符 label」验证长度 ≤ 8192 外，另用「JSON 转义后膨胀的控制字符」（每个字符序列化成 6 字符）构造超限场景，真正走完第 2 / 3 阶段并断言内存计数不受裁剪影响。

**写入时机与节流**：

| 规则 | 要求 |
|---|---|
| 写入路径 | 只有两处：`record()` 的成功路径（`:39-64`，即未被 `opt.throttleMs` 跳过、`stats` 已更新后）与 `reset()`（§9.4）；`summary()` / `view()` / 2s 刷新**永不写入** |
| 节流 | `COMPARE_PERSIST_GAP_MS = 30000`（与 `10-core.js:350` `TREASURE_SAVED_MIN_WRITE_GAP_MS` 同值）：距上次成功写入不足 30s 的 `record()` 不写盘，累计变化留在内存，窗口外下一次 `record()` 一次性写入当时的终值（不做逐条补写） |
| 通道 | 只经既有 `storageSet(COMPARE_STATS_KEY, obj)`（`11-config.js:445-463`）：GM 优先、`localStorage` 兜底、异常由既有 `storageFailWarn`（`:416-422`，30s 节流 WARN）留痕；返回 `false` 不重试 |
| 定时器 | 不新增调度任务、不改 2s 刷新周期（B-6 延续）；写盘由既有触发点在同拍完成 |

**读取、恢复与脏数据兜底**：

1. **懒加载**：`ensureLoaded()` 在 `record()` / `summary()` / `view()` / `reset()` 的入口各调用一次，由闭包 `_loaded` 标志保证只真正读一次；**脚本初始化阶段不读 storage**（既避免初始化顺序依赖，也让测试可在 `bootHelper` 之后注入 `GM_getValue`）。
2. **读**：`storageGet(COMPARE_STATS_KEY, null)`；返回 `null` 或非对象 → 全零起。
3. **归一化（逐字段，缺项不猜）**：
   - `v !== 1` → 整份丢弃，全零起；
   - `byKind` 非对象（含数组）→ 丢弃；
   - kind 键：非字符串或空串丢弃；长度 > 40 截断到 40；截断后重名合并计数（`lastMismatch` 取 `at` 大者）；
   - 计数：`Math.max(0, Math.floor(x))`，非有限值按 0；
   - `lastMismatch`：`at` 须为有限非负数、`label` 按串截 48（缺失写 `''`）、`local` / `server` / `diff` / `tol` 须为有限数；任一项不合法则**整条 `lastMismatch` 丢弃**（该 kind 的计数保留）；
   - 载入后套 §9.3 的三阶段裁剪。
4. **丢弃留痕**：发生任何丢弃时写 1 条 DEBUG 日志 tag `compare/store`、消息 `compare stats load`、字段 `{ keptKinds, droppedKinds, droppedMismatch }`（`keptKinds` = 载入后保留的 kind 数、`droppedKinds` = 被丢弃或裁剪掉的 kind 数、`droppedMismatch` = 被丢弃的 `lastMismatch` 条数）；无丢弃不写；每次初始化至多 1 条。
5. **并入内存**：载入后把计数写进 `stats`（含 `stats.byKind`），因此 `summary()` 反映**跨会话累计**；`stats.last` 仍从 `null` 起步（不落盘，见 §9.2）。
6. **读取失败**：`GM_getValue` / `localStorage` 抛错由 `storageGet` 的 `storageFailWarn` 记 WARN（键名可打印、值不打印），按全零起，不阻断任何业务路径。

### 9.4 清空语义（SC-14）

| 动作 | 行为 |
|---|---|
| `reset()`（`15-server-compare.js:74-77`） | 清内存 `stats` 与 `throttleAt` → 置 `_persistAt = Date.now()` → **立即**写空记录 `{ v: 1, at: <now>, byKind: {} }`（不受 30s 节流约束）；键**保留不删**（`storageSet` 没有删除语义，读回空记录即全零）；下一次 `record()` 从零起累计 |
| 清空日志（`data-sgbh-log-clear` → 内联确认 → `Logger.clear()`） | **不动**对比统计：内存 `stats`、`view()` 输出与 `sgbh_compare_stats_v1` 的落盘值都不变（与 `docs/feature-spec.md` §2.3「不影响已导出文件与其他缓存」同口径；本条把「其他缓存」写实为「对比统计也不受影响」） |
| 界面清空按钮 | **不做**：调试区既有口径是只读（`docs/panel-ia-and-config-io-spec.md` §2.4「不发包、不写配置、不落盘、不写新日志」），加按钮会引入第三种「清空」语义与写盘动作。触发变更：用户明确要求界面清空 → 另立决策，届时须同时给内联确认块、钩子名与 `Logger.clear()` 的边界 |
| 重载恢复 | `reset()` 后重启读回的是空记录 → 全零，不恢复历史 |

### 9.5 展示数据契约（SC-16）

- `ServerCompare` 导出对象由 4 项变 5 项：`record` / `compare` / `summary` / `reset` / **`view`**（仍经 `31-caravan.js:1701` 的 `CaravanProto._serverCompare` 暴露）。
- `view()` 返回（纯读内存，除首次 `ensureLoaded()` 外不碰 storage）：

```js
{
  total, match, mismatch, unknown,            // 与 summary() 同值
  byKind: { "<kind>": { total, match, mismatch, unknown, lastMismatch: null | { at, kind, label, local, server, diff, tol } } },
  last: null | { at, kind, label, state, absDiff },        // 本会话最近一次记录
  lastMismatch: null | { at, kind, label, local, server, diff, tol }   // 跨会话最近一次失配（各 kind 取 at 最大，同刻按 kind 名升序先者）
}
```

- `summary()` 的六字段与结构**逐字段不变**（既有断言 `Object.keys(summary()).sort() === 'byKind,last,match,mismatch,total,unknown'`，`tests/test-server-compare.mjs:167`）；`compare()`（`:29-37`）与 `summary()`（`:66-72`）实现不改。
- `view()` 内的 `lastMismatch` 逐 kind 补 `kind` 字段；`byKind[kind].lastMismatch` 为 `null` 而非 `undefined`（便于断言与渲染）。

### 9.6 边界与白名单（覆盖 SC-06 / SC-10 的对应条目，范围限本批）

| 项 | 第一批 | 第二批 |
|---|---|---|
| 存储键 | 不新增（SC-10 / B-3） | 白名单新增 1 个：`sgbh_compare_stats_v1` |
| `data-sgbh-*` 钩子 | 不新增（SC-06） | 白名单新增 1 枚：`data-sgbh-debug-compare`（钩子计数 25 → 26） |
| 静态子标题 | 两个（定时任务 / 当前状态） | 三个（定时任务 / 当前状态 / 重算对比），三段仍都不挂钩子 |
| 只读 / 无协议 / 无配置字段 | 不变 | **不变**（刷新不写配置、不发包、不写日志；写盘只发生在 `record()` / `reset()`） |
| 调度任务 | 不新增（B-6） | **不变**：不新增任务，不新增定时器，写盘挂在既有触发点 |
| 版本号 | — | 不升（SC-15）：`@version` / `SCRIPT_VERSION` / 面板标题维持 `0.2.137`；数据自带 `v: 1`，结构变更换键 |
| 热路径 lint | — | `tools/lint-hotpath.mjs` 的 `HOT_PREFIX_FILES`（13 个片段，清单见该文件 `:16-30`）**不含 `64-ui-log-debug.js`**，本批不改名单；但新增代码同样禁用该名单的 API（`innerHTML` / `querySelector(All)` / `getBoundingClientRect` / `getComputedStyle` / `offsetHeight` 等布局属性），以 AC-26 的源码文本断言守住 |
| 空 catch 门禁 | — | 新增 `try/catch` 的 try 体超过 3 行时 catch 内必须有 `warnSwallowed`，否则 `tools/lint-silent-catch.mjs` 失败（存量基线 `tools/silent-catch-baseline.json` 不扩） |

### 9.7 实现落点

见 §6 的「第二批（§9）追加落点」表。

### 9.8 交接要点（第二批，给实现）

1. 先改 `15-server-compare.js`：常量走 `10-core.js` 键常量区 → `ensureLoaded()` / 归一化 / 裁剪 / 写盘 → `record()` 成功路径末尾调 `persistTick()`（**只在 `return fields` 之前、写日志之后**）→ `reset()` 立即写空记录 → 新增 `view()` 并加入导出对象。`summary()` / `compare()` 一行都不改。
2. 写盘不得进入任何循环或高频路径：`GAP = 30000` 只由 `_persistAt` 判定；`view()` / `summary()` / 刷新一律不写盘（AC-26 / AC-27）。
3. `ensureLoaded()` 用 `_loaded` 布尔守卫，**不要在脚本顶层调用**（初始化阶段不读 storage）；读失败 / 脏数据一律不抛错。
4. `64-ui-log-debug.js`：插入点 `:118` 与 `:119` 之间；行统一 `_cmpRow`（标签列 `w-44`）；只改文本、不重建节点（`_dbgSync` 签名复用）；只用 `textContent` + `appendChild`，不写 `innerHTML`、不用 `querySelector`。
5. 显示读 `CaravanProto._serverCompare.view()`，并对 `CaravanProto` / `view` 缺失做降级（3 行、计数 0、`—`），不进 `console`、不写日志。
6. 测试落点：数据面进 `tests/test-server-compare.mjs`（AC-28～AC-36、AC-38，并改写 AC-16 的落盘键白名单与写入次数断言），DOM 面进 `tests/test-core-ui.mjs`（AC-22～AC-27、AC-37）；验证命令仍是 `node userscript/build.mjs`、`node tests/run-all.mjs`、`node userscript/build.mjs --check`，另跑 `node tools/lint-hotpath.mjs` 与 `node tools/lint-silent-catch.mjs`。

## 10 R2 口径修订（2026-12-25 真机 0 条修复）

- `treasure-daily-remain`（§3.6 / AC-9）：文本路不再只按 `SceneWalker.pathOf` 过滤关键词。真机文案是「可协助盟友次数：3/3」「可劫掠他人次数：2/3」，关键词在标签文本里、路径无英文关键字（旧口径永远 0 条）。现在：① 先用「自身标签 + 路径」预筛次数行（补 协助/盟友/劫掠/他人/帮助）；② 只对命中节点取子树文本；③ 逐条文本抽 `(\d+)/(\d+)`，一行一条 hit；④ 归类词补 协助|帮助|盟友（help）与 劫掠（rob）；⑤ 命中上限仍 0–8、60s 遍历窗口、`counts` 路返回字段均不变。
- `treasure-remain-sec`（§3.6 / AC-11）：真机当拍有 33–35 条可算 `treasureRemainSecOf` 的候选，「恰好 1 条」永不成立 → 旧口径 0 条。改为不造 mismatch 的三段判定：唯一候选照旧对照；多候选时 ① 容差带（±2s）里恰 1 条 → 用它记 match（`extra.pick='within-tol'`）；② 容差带里多条 → 歧义不记录；③ 一条都没有 → 取最近一条，差 ≥ 60s（`TREASURE_REMAIN_FAR_SEC`，明显差异）才记 mismatch（`extra.pick='nearest-far'`），差 < 60s 抖动带不记录。`extra.items` 改为「可算候选数」（可 > 1），新增 `extra.pick`；30s 遍历窗口与 `tol:2` 不变。
- `treasure/auto-task`：`armed (in window)` / `disarmed (outside window)` 加签名去重 + 30s 兜底节流（签名 = 已到点与否 / 最近到期秒 / 待办数）。
