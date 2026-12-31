# 网络延时显示（net-latency）需求规格

状态：已实现（0.2.114）· 范围：纯展示、只读 · 归属：userscript/src 切片 `16-net-latency.js`

> **落点说明（PD-14 + 2026-12-24 spec audit SA-12）**：本文旧版写的「调试页 / 当前状态区 / `data-sgbh-debug-net-latency`」全部作废——落点已由 `docs/panel-ia-and-config-io-spec.md` §2.5 取代：只读行现压缩成一行并入总览页「当前数据」卡栅格第 5 格 **`data-sgbh-net-latency`**（不再单独成卡，`data-sgbh-net-latency-card` 已删），开关文案为「**总览页显示网络延时**」，关闭态同一格写「网络延时 已关闭（设置 → 网络延时）」（`data-sgbh-net-latency-off` 已删）。字段、阈值、日志 tag 与「不做」清单仍以本文为准；落点与 AC-17 / N-A19 / N-A20 的替代关系见 §4 / §5 对应行的改写（AC-17 → panel-ia spec AC-21 / AC-22；N-A19 → AC-21；N-A20 → AC-22；N-A3 保持为 AC-23 的回归守卫）。

## 1 功能描述

在**总览页「当前数据」卡**内的一行（`data-sgbh-net-latency`，1.0.11 起压缩成一行并入，不再单独成卡）展示「当前网络到服务器的延时」及其可信度，帮助用户判断
`serverCurrTime` 推算的到达时间还准不准。数据只从内存对象读：`MsgMgr.netRttWindow`(长度 10) /
`MsgMgr.getAvgNetRtt()`，以及 `CommonData.serverCurrTime` 的组成项
（`serverTimestamp + c2sMsgOffsetTime + revHeartOffsetTime`，其中
`c2sMsgOffsetTime = max(0, lastRevHeartBeatTime - lastSendHeartBeatTime)/2`）。

- **只读**：不写回 `netRttWindow`、`serverCurrTime`、`lastRevHeartBeatTime` 或任何游戏对象；不触发心跳。
- **不新增调度任务**：采样挂在既有的 `ui.panel-refresh`（level `L`，2000ms）里已有的内容可见分支上（总览 / 马车 / 宝藏页可见时，`candVisible`），
  Scheduler 的任务集合与优先级顺序不变。
- **不用常数兜底**：读不到就是「未知」，并给出原因；`getAvgNetRtt()` 的空窗口哨兵 `-1` 一律算未知
  （既不当 0，也不显示成 `-1 ms`）。

## 2 展示字段表

| 字段名 | 含义 | 来源 | 单位 | 缺失时 |
|---|---|---|---|---|
| `rttAvgMs` | RTT 窗口均值（往返） | `MsgMgr.getAvgNetRtt()`，`-1`/非有限值视为缺失；缺失时回退 `CommonData.c2sMsgOffsetTime × 2`（官方半程偏移） | ms | 未知 |
| `samples` | 窗口内样本数，上限 10 | `MsgMgr.netRttWindow.length`（非数组则缺失） | 条 | 未知 |
| `oneWayMs` | 单程估计 = `rttAvgMs / 2`（与游戏 `c2sMsgOffsetTime` 同口径） | 派生 | ms | 未知 |
| `offsetUncMs` | 服务器时刻偏移的不确定度 = `± rttAvgMs / 2`（单向时延在 `[0, RTT]` 内，取半程为估计值） | 派生 | ms | 未知 |
| `serverTimeAgeMs` | 服务器时刻样本年龄 = `dateNow - safeLastRevHeartBeatTime` | `CommonData.revHeartOffsetTime`（getter，官方 `common_data.ts`；实例上没有 `lastRevHeartBeatTime` 字段），仅在 `serverTimestamp > 0`（已同步服务器时间）时有效 | ms | 未知 |
| `confidence` | 可信度档位 `high / medium / low / unknown` | 阈值派生（见 §3） | — | `unknown` |
| `via` | 数据来源标签，用仓库既有写法 | `cc.MsgMgr.instance.getAvgNetRtt` / `cc.CommonData.instance.serverCurrTime` 等，多段用 `+` 连接 | 文本 | `none` |

渲染样式（行文本，缺失统一写「暂无」，不向用户显示内部来源）：

```
延时            42 ms
单程估计        ≈ 21 ms（± 21 ms）
服务器时刻      ± 21 ms（心跳 1.2 s 前）
数据来源        游戏数据
延时            暂无
数据来源        未获取到
```

**可信度阈值**（仅用于文案，永不回灌业务）：`high` = `samples ≥ 5` 且 `rttAvgMs ≤ 150` 且
`serverTimeAgeMs ≤ 5000`；`medium` = `samples ≥ 1` 且 `rttAvgMs ≤ 400` 且 `serverTimeAgeMs ≤ 15000`；
其余为 `low`；任一必需字段缺失为 `unknown`。

## 3 刷新频率、日志与开关

| 项 | 约定 |
|---|---|
| 采样频率 | 复用 `ui.panel-refresh`（`L`，2000ms），且仅在面板打开 + 总览 / 马车 / 宝藏页可见（`candVisible`）时刷新；不新增定时器 |
| 日志 tag | `net/latency` |
| 日志字段 | `rttAvgMs`、`samples`、`oneWayMs`、`offsetUncMs`、`serverTimeAgeMs`、`confidence`、`via` |
| 日志频率 | 仅在值变化时写，30s 节流；默认不写 |
| 开关 1 | `netLatency.showInDebug`「**总览页显示网络延时**」（键名不变）：**默认开**；关闭时同一格文本改为「网络延时 已关闭（设置 → 网络延时）」（1.0.11：节点恒在，只换文本；`data-sgbh-net-latency-card` / `-off` 已删，见 panel-ia spec §2.5） |
| 开关 2 | `netLatency.logChanges`「延时变化写日志」：**默认关**（避免日志噪音） |
| 落点 | 两枚开关在设置页「网络延时」卡（滚轮之后、聊天之前）；数值只在总览页一处呈现（遵循 feature-spec §2.7「同一数值只在一处呈现」） |

## 4 验收标准（每条可写成一断言）

- **AC-1 只读**：读取前后 `MsgMgr.netRttWindow` 的元素与长度不变，`CommonData.serverCurrTime` 不变。
- **AC-2 无网络**：一次刷新期间 `MsgMgr.sendMsg` 调用次数为 0。
- **AC-3 不动调度**：加载后面板既有的调度任务 id 集合与优先级顺序不变，且不存在 `net.*` 任务。
- **AC-4 均值**：`netRttWindow=[30,50]` → `rttAvgMs=40`、`samples=2`、`oneWayMs=20`、`offsetUncMs=20`。
- **AC-5 空窗口**：`netRttWindow=[]`（`getAvgNetRtt()` 返回 `-1`）→ `rttAvgMs` 未知、`samples=0`（0 是真实计数）。
- **AC-6 年龄（已作废，1.0.7 起由 `A12b/A12c/A13/A14` 与 `NL-B7/B8/B9` 承担）**：旧文用 `lastRevHeartBeatTime = now - 1500` —— 官方 `CommonData` 无此字段；现行口径：`serverTimeAgeMs` 读 `CommonData.revHeartOffsetTime`、门禁 `serverTimestamp > 0`（0 合法）。
- **AC-7 从未收到心跳（已作废，见 AC-6）**：旧文断言恒不命中（无该字段）；现行：`serverTimestamp = 0` → 未知、`revHeartOffsetTime = 0` 合法（`A13`/`A14`）。
- **AC-8 脏值**：`getAvgNetRtt()` 返回 `NaN` / `'abc'` / `undefined` 时 `rttAvgMs` 为未知。
- **AC-9 异常隔离**：`getAvgNetRtt` 抛错时返回未知并把 `error:getAvgNetRtt` 记进 `via`，不向调用方抛出。
- **AC-10 缺 MsgMgr**：`cc.MsgMgr` 不存在时所有字段未知、`via='none'`。
- **AC-11 缺 CommonData**：`serverCurrTime` 三条路径都缺时 `serverTimeAgeMs` 未知，`via` 不含 `serverCurrTime`。
- **AC-12 可信度**：`samples=5,rttAvgMs=100,serverTimeAgeMs=1000` → `high`；全缺失 → `unknown`。
- **AC-13 未知文案**：任一字段缺失时渲染文本以「未知」开头，且不含 `0 ms`、`-1`、`NaN`、`null`、`undefined`。
- **AC-14 集结零影响**：同一输入下，开启与关闭该显示各跑一次集结流程，发送次数与候选顺序完全相同。
- **AC-15 日志**：`logChanges` 开启且值变化时写一条 `net/latency` 且字段齐全；30s 内第二次变化不再写。
- **AC-16 日志默认关**：默认配置下不产生 `net/latency` 日志。
- **AC-17 位置（已作废，由 panel-ia spec AC-21 / AC-22 承担）**：旧文断言 `data-sgbh-debug-net-latency`（调试页「当前状态」区）——该钩子已随调试页并入日志页删除，**永远无法通过**。现行口径：`showInDebug` 开启时存在唯一 `[data-sgbh-net-latency]` 且其祖先链含 `[data-sgbh-tab-page="candidates"]`（panel-ia spec **AC-21**）；关闭时 `[data-sgbh-net-latency]` 长度为 0，而 `[data-sgbh-net-latency-card]` 仍在、内有 `[data-sgbh-net-latency-off]` 说明行（**AC-22**）。本条不再作为独立断言执行。
- **AC-18 构建**：`node userscript/build.mjs --check` 通过，新切片按文件名序号拼入产物。

## 5 测试清单（`tests/test-net-latency.mjs`，每条一句）

| 编号 | 断言 |
|---|---|
| N-A1 | 调用 `NetLatency.read()` 后 `netRttWindow` 的 `join()` 与调用前相同。 |
| N-A2 | 一次刷新期间 stub 的 `calls.sendMsg.length` 保持为 0。 |
| N-A3 | `Scheduler.list()` 中没有任何 id 以 `net.` 开头的任务。 |
| N-A4 | `netRttWindow=[30,50]` 时 `read().rttAvgMs === 40`。 |
| N-A5 | 同上 `read().samples === 2`、`oneWayMs === 20`、`offsetUncMs === 20`。 |
| N-A6 | `netRttWindow=[]` 时 `rttAvgMs === null` 且 `samples === 0`。 |
| N-A7 | **已作废（1.0.7，见 `A12b/A12c/A13/A14`）**：旧文用 `lastRevHeartBeatTime`（官方 `CommonData` 无此字段）。 |
| N-A8 | **已作废（1.0.7，见 `A13`/`A14`）**：`serverTimestamp = 0` → 未知；`revHeartOffsetTime = 0` 合法。 |
| N-A9 | `getAvgNetRtt` 返回 `NaN` 时 `rttAvgMs === null`。 |
| N-A10 | `getAvgNetRtt` 抛错时 `read()` 不抛且 `via` 含 `error:getAvgNetRtt`。 |
| N-A11 | 删除 `cc.MsgMgr` 后 `read().via === 'none'` 且 `rttAvgMs === null`。 |
| N-A12 | 删除 CommonData 的全部 holder 后 `serverTimeAgeMs === null`。 |
| N-A13 | `confidenceOf({samples:5,rttAvgMs:100,serverTimeAgeMs:1000}) === 'high'`。 |
| N-A14 | `confidenceOf({}) === 'unknown'`。 |
| N-A15 | 空快照的渲染文本以「未知」开头且不匹配 `/0 ms|-1|NaN|null|undefined/`。 |
| N-A16 | `logChanges=true` 时一次变化恰好写一条 tag 为 `net/latency` 的日志，且含全部 7 个字段名。 |
| N-A17 | 30s 内第二次变化不再写第二条 `net/latency` 日志。 |
| N-A18 | 默认配置下运行后 `findLogs('net/latency').length === 0`。 |
| N-A19 | **已作废，由 panel-ia spec AC-21 承担**（旧文断言已删钩子 `data-sgbh-debug-net-latency`，恒不可通过）：现行口径为刷新后 `findByAttr('data-sgbh-net-latency').length === 1` 且祖先链含 `[data-sgbh-tab-page="candidates"]`。 |
| N-A20 | **已作废，由 panel-ia spec AC-22（1.0.11 改判）承担**：`showInDebug=false` 时 `[data-sgbh-net-latency]` 节点仍存在，文本为「网络延时 已关闭（设置 → 网络延时）」；不再单独成卡。 |
| N-A21 | 开启前后各跑一次同一集结 stub，两次的 `sentPackets.length` 与顺序相同。 |

harness 只需在 `bootHelper(env, mutate)` 的 `mutate` 里给 `env.win.cc.MsgMgr` 补
`netRttWindow` / `getAvgNetRtt`，并给 `env.win.cc.CommonData.instance` 补
`serverCurrTime` / `revHeartOffsetTime` / `serverTimestamp` / `c2sMsgOffsetTime`（1.0.7）；无需改 `harness.mjs` 或 `env.mjs`。

## 6 不做事项

- **对集结零影响**：不参与、不改变集结/出征的判定、排序、剩余时间计算与发送时机，也不作为任何 gate 的输入。
- 不新增网络请求、不主动发心跳、不修改 `serverTimestamp` 或做本地时钟校正。
- 不新增 Scheduler 任务、不改任何既有任务的 level / interval / 优先级。
- 不持久化采样历史、不做曲线图、不做告警或自动降级动作。
- 不把延时值写进候选排序、日志以外的业务字段，也不加 `localStorage` 键（除配置本身）。
- 不改动既有测试的期望值；`tests/run-all.mjs` 只增加一行新测试文件注册。
- 不改动 `analysis/` 与既有业务切片中与本功能无关的逻辑。

## 7 修订（1.0.7）

- **服务器时刻行显示口径**：值 = `±{offsetUncMs} ms（心跳 {serverTimeAgeMs/1000} s 前）`（只有一项时只显示该项，都没有 → 「暂无」）。`serverTimeAgeMs` 是距上次心跳回包的时间（官方 `revHeartOffsetTime`），官方心跳周期 `pf_tcp.HEART_BEAT_INTERVAL = 8` 秒，所以 0–8 s 的跳动属正常、不代表时钟误差；误差上限是 `offsetUncMs = RTT/2`。断言 `NL-B7/NL-B8/NL-B9`。

- **服务器时刻来源修正**：官方 `common_data.ts` 的 `CommonData` 没有 `lastRevHeartBeatTime` 字段（只有 `revHeartOffsetTime` / `c2sMsgOffsetTime` / `serverTimestamp` / `serverCurrTime` 等 getter）。旧实现用 `lastRevHeartBeatTime > 0` 做门禁，真机恒不命中 → 「服务器时刻」永远「暂无」。现改为读 `revHeartOffsetTime`，门禁用 `serverTimestamp > 0`；`revHeartOffsetTime = 0` 是登录后的合法值（显示 0 s 前）。
- **RTT 回退**：`MsgMgr.getAvgNetRtt()` 为空/读不到时，回退 `CommonData.c2sMsgOffsetTime`（官方 `(safeLastRevHeartBeatTime - safeLastSendHeartBeatTime)/2`，即半程）；`rttAvgMs = 2 × c2s`、`oneWayMs = offsetUncMs = c2s`，`via` 记 `CommonData.c2sMsgOffsetTime`。窗口可用时仍优先 `getAvgNetRtt()`。
- 断言：`A13`（`serverTimestamp=0` → 未知）、`A14`（`revHeartOffsetTime=0` 合法）、`A15`/`A16`（RTT 回退与不回退）、`A12b/A12c`（缺 MsgMgr 时服务器时刻仍可读）。
