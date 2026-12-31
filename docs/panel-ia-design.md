# 面板信息架构设计（6 枚可见页签 + 1 个隐藏空壳 · 调试页合并日志 · 配置导入导出 · 一键采集）

状态：设计稿（§5.1～§5.3 与 §5.5 的 R-21-4～R-21-10 已定稿：2026-12-24 设计师判定） · 输入：`panel-ia-and-config-io-spec.md`（真源，下称「规格」）、`net-latency-spec.md`、`feature-spec.md` §2
范围：只定义视觉与信息层级，不改 `.js`。沿用现有类名（`TW.card` / `cardT` / `meta` / `note` / `warn` / `empty` / `btnP` / `btn` / `btnSm` / `btnD` / `btnA` / `foldBtn` / `chk` / `lab` / `subBox` / `warnBox` / `dangerBox` / `chip`），圆角只用 12 / 8 / 6 / 9999，卡底色两级 `#111c2e` 与 `#0f172a`。

## 0 通用约定

- **父节点迁移，不复制 DOM**（规格 §2.3）：迁移一律 `target.appendChild(node)`；禁止 `cloneNode`，禁止用 `innerHTML` 搬运；迁移后每个 `data-sgbh-*` 钩子在全文档仍恰好 1 个元素。页元素由 `62-ui-session-map.js` 创建并迁入 pane，`63-ui-candidates.js` 紧随 `candPage` 挂到 `scrollWrap`。
- **尺寸口径 `border-box`**（宽高含 padding 与边框）。**已实现（0.2.114）**：面板根 `#sgbh-helper-root` 及其后代都落在 `box-sizing:border-box`（`buildStyles()` 返回串 + 既有 `sgbh-ui-classes` 规则 `#sgbh-helper-root,#sgbh-helper-root *,#sgbh-helper-root *::before,#sgbh-helper-root *::after{box-sizing:border-box}`），规格 AC-65 已通过。若缺少该声明，`min-width:52px` 会变 content-box 使 §1 算术全失效 —— 这条是保留的理由说明，不是待做项。
- 文案：缺失值一律「未知」（可带原因），永不出现 `0 ms / -1 / NaN / null / undefined`。**例外（QP-02）**：一键采集状态行（§3.1 与 §2.1）缺字段直接省略、**不写「未知」**，全缺时只留「空闲」；延时卡缺值显示「暂无」；内部来源/样本/可信度不上界面。

## 1 页签行与宽度行为

可见 6 枚：`总览 · 马车 · 宝藏 · 集结 · 设置 · 调试`，主 id 依次 `candidates / caravan / treasure / rally / settings / logs`。第 7 个 `bind` 是隐藏空壳，挂在 `tabsRow` 之外、`display:none`，不占宽（§2.1 / AC-03）。合并页另挂**非主属性** `data-sgbh-tab-page-legacy="debug"`，主属性仍是 `data-sgbh-tab-page="logs"`（§2.2 / AC-04）。

**第 6 枚页签改名（0.2.119，用户 2026-12-24 要求，见 §5.13）**：页签按钮文案由旧显示名「日志」改为**「调试」**（`60-ui-frame.js:539` `tabButton('调试','logs')`）。**页 id 仍是 `logs`、切页别名 `debug` 与兼容属性 `data-sgbh-tab-page-legacy="debug"` 都不变、DOM 与钩子不变**；页内的**日志内容对象术语保留不改** —— 日志卡 / 日志框 `data-sgbh-logbox` / 日志等级 / 日志筛选 / 导出日志 / 清空日志 / 日志缓冲区。只改「这一页叫什么」，不改「页里的日志是什么」。

```
[总览][马车][宝藏][集结][设置][调试]     ← role=tablist，每枚 data-sgbh-tab-btn
  激活：text-slate-50 + border-b-2 border-sky-400 + font-semibold
```

每枚 `flex:1 1 0; min-width:52px; white-space:nowrap; padding:11px 4px; text-align:center`；行 `flex-wrap:nowrap; overflow-x:auto; overflow-y:hidden`。

| 视口 | 面板宽 | 行可用宽（面板 − `px-2`×2） | 单枚 | 结果 |
|---|---|---|---|---|
| ≥ 469px | 440 | 424 | ≈70.7 | 等分，不滚动 |
| 360px | 338.4 | 322.4 | ≈53.7 | 等分，不滚动 |
| 320px | 300.8 | 284.8 | 52（触底） | 6×52 = 312 → 溢出 27.2px，横向滚动 |

**行高 44px**（border-box：11 + 行高 20 + 11 + 2px 下边框；内容加内边距 42px）。临界：视口 **< 349px** 才滚动（`6×52 + 16 = 328`，`328 / 0.94 ≈ 348.9`）。

**已定（§5-1）：页签行隐藏滚动条、行高恒 44px。** 规则写进既有 `sgbh-ui-classes` 样式块（`60-ui-frame.js` 的 `createPanelDOM`），选择器用既有属性 `data-sgbh-tabs-row`：`[data-sgbh-tabs-row]::-webkit-scrollbar{height:0}[data-sgbh-tabs-row]{scrollbar-width:none}`，不加新钩子、不加依赖。可发现性靠「被裁掉半个页签」+ 切页后对激活按钮 `scrollIntoView({block:'nearest',inline:'nearest'})`（已有实现）。

## 2 各页线框

### 2.1 总览 `candidates`

```
[总览] 马车 宝藏 集结 设置 调试
├ cand-head              data-sgbh-cand-head    场景：主城 · 无会话（锁定：⚠ 已锁定，以下仅供查看。）
├ 当前数据卡             data-sgbh-login-cache  ← 置顶（紧跟页头），不折叠：无 [展开]、无摘要行
│  ├ 当前数据                                                     [刷新缓存]   ← 头部行（标题 + data-sgbh-login-cache-refresh）
│  │  （detail 常显 2 列栅格：display:flex; flex-wrap:wrap; gap:4px 10px）
│  ├ 登录 123***456                                   data-sgbh-login-cache-login     ← 满行 flex:1 1 100%
│  ├ 集结预设队伍 12 个 · 更新于 12:34:56                data-sgbh-login-cache-rally     ← 满行 flex:1 1 100%
│  ├ 宝藏 已删除 3 · 已标记 5                           data-sgbh-login-cache-treasure  ← 并排 flex:1 1 45%
│  ├ 地图登记 37 条                                    data-sgbh-login-cache-map       ← 并排 flex:1 1 45%
│  ├ 网络延时 42 ms（± 21 ms）· 心跳 1.2 s 前          data-sgbh-net-latency           ← 满行 flex:1 1 100%（压缩成一行）
│  └ 关注发起人（加星） data-sgbh-follow-card [展开]      ← 子区（见下文「关注发起人（加星）卡」）
├ 集结监控卡             data-sgbh-rally-monitor
│  ├ header 行           data-sgbh-rally-monitor-head   ← 同一行（flex / wrap / gap:8px，§5.7 G-1）
│  │   集结监控 队列 3/5              [开始]／[停止]      ← 标题（margin:0）+ data-sgbh-rally-queue + data-sgbh-session-btn="rally"（靠最右）
│  ├ 盟友发起 4 个（吕布 1 · 山贼营寨 2 · 英雄集结 1 · 煮酒模式 0）   data-sgbh-rally-ally-info（仍在下方，不进 header）
│  └ 四类开关 ☑吕布 ☐山贼营寨 0/50 ☐英雄集结 0/50 ☐煮酒模式 0/50      data-sgbh-rally-monitor-switches（2×2，仍在下方）
├ 地图查找卡             data-sgbh-result-session  地图查找        [开始]（数据诊断已移至当前数据卡行头）
│                        提示行 data-sgbh-session-hint（琥珀，空串隐藏；状态条 1.0.10 已删）
│                        本次目标 ☑马车 ☐宝藏 ☐扫描盟外宝藏 · 诊断进度条
└ 自动执行卡 data-sgbh-auto-card                             ← 一张卡四行，见 §5.5.7 / §5.5.8 / §5.15 / §5.16
   ├ 流寇候选（N）      [明细] [开始/停止]  ← data-sgbh-mob-card
   │  流寇等级  ──●────  等级 3 / 最高 35
   │  未运行 · 已选队伍 1 · 体力 120/25
   ├ 山贼营寨候选（N）  [明细] [开始/停止]  ← data-sgbh-camp-card（1px 上边框分隔）
   │  山贼营寨等级 ──●──  等级 1 / 最高 35
   │  未运行 · 已选队伍 1 · 体力 120/25
   ├ 召唤集结[明细] [开始/停止] ← data-sgbh-summon-cand-card
   │  未运行 · 目标 孙策 · 体力 120 / 消耗 5
   └ 一键采集           [开始/停止]   ← data-sgbh-quick-gather-card（无明细折叠）
      资源等级 ──●── Lv1 · [只要未开采] · 空闲 · 食物 Lv1 · 余 6 队
```

子节点顺序由 `orderCandPageChildren` 的钩子数组固定（2026-12-25 复排）：`cand-head → login-cache → rally-monitor → result-session → auto-card`（5 项；网络延时压缩成一行并入 `login-cache` 卡栅格第 5 格；四行合并进 `auto-card`）（关注发起人合并进 `login-cache` 卡内；**当前数据卡置顶，紧随页头**；自动执行卡为总览最后一张卡，网络延时压缩行并入当前数据卡）。延时行只读、无按钮、不挂调度。行样式沿用 `_dbgRow` 变体：`flex flex-wrap items-baseline gap-x-3` + 标签 `flex:none;width:80px` + 值 `flex:1 1 140px;min-width:0;overflow-wrap:anywhere`（`w-28` 的 112px 在 320px 下会挤死值列），`数据来源` 行 `text-slate-500`。关闭开关时卡容器常驻（AC-22 / AC-48），行容器不渲染，只留标题 + `TW.note`「已关闭（设置 → 网络延时）」（该说明行挂 `data-sgbh-net-latency-off`，关闭态才存在、开启时移除，见 §6）。

#### 集结监控卡（同排 header，§5.7 G-1）

卡 `data-sgbh-rally-monitor`，卡内自上而下三段，**标题 / 启停按钮 / 队列读数同排**（原先竖排三行）：

1. **header 行** `data-sgbh-rally-monitor-head`（`div`，卡的第一个子节点）：`style.display = 'flex'`、`flexWrap = 'wrap'`、`alignItems = 'center'`、`gap = '8px'`（class 同步 `flex flex-wrap items-center gap-2 my-1`），**恰 3 个子节点，顺序固定** 标题 → 按钮 → 队列：
   - 标题 `div`（`TW.cardT`）逐字「集结监控」，`style.margin = '0'`（抵消 `TW.cardT` 自带的块级 `mb-1.5`，否则同排被撑成两行）、`style.flex = '0 0 auto'`（不压缩）。
   - 启停按钮 `data-sgbh-session-btn="rally"`（`TW.btnP`），静止态「开始」、运行中「停止」，`style.flex = '0 0 auto'`；「停止」不二次确认。
   - 队列读数外层 `div`（`min-w-0`）`style.flex = '1 1 auto'`、`style.minWidth = '0'`，内层 `span`（`TW.meta`）挂 `data-sgbh-rally-queue`，文案 `队列 {已用}/{上限}`，读不到为「行军队列未获取到，已暂停出征」。
   - 320px 下队列读数整段折到下一行（`flex-wrap` + 可收缩 `minWidth:0`），不溢出卡宽；标题与按钮不折字。
2. **盟友发起行**（`div` 内 `span`，挂 `data-sgbh-rally-ally-info`）**不进 header**，仍单独一行在 header 之下：`盟友发起 {总数} 个（吕布 {n} · 山贼营寨 {n} · 英雄集结 {n} · 煮酒模式 {n}）`。
3. **四类开关网格**（`data-sgbh-rally-monitor-switches`，2×2，创建顺序吕布 → 山贼营寨 → 英雄集结 → 煮酒模式）与今日参与次数仍在最下方，布局不变。

验收口径（§5.7 G-1 / 规格 §8 AC-66）：`U-F10b` 同父节点、`U-F10c` 按钮在 header 内、`U-F10d` 队列读数经一层 `min-w-0` 容器仍归 header、`U-F10e` header 恰 3 个子节点、`U-F10f` 顺序 `集结监控 → 开始 → 队列 …`、`U-F10g`～`U-F10j` `display/flexWrap/alignItems/gap`、`U-F10k` 标题 `margin === '0'`、`U-F10l` 标题 `flex === '0 0 auto'`、`U-F10m` 队列外层 `flex === '1 1 auto'` 且 `minWidth === '0'`、`U-F10n` / `U-F10o` 盟友发起行仍在 header 之外、仍属集结监控卡。

#### 关注发起人（加星）卡（名单核对与清理，§5.7 H-1）

卡 `data-sgbh-follow-card`（折叠摘要行 + 展开只读名单，见 §2.1 线框与 `docs/feature-spec.md` §2.2）。**本轮不改 UI 结构、不加钩子、不改摘要行或名单文案**，只补一条运行期行为：登录解锁（`login-unlock`）与每次集结缓存刷新（`rallyCacheRefresh`）时按**当前同盟成员名单**核对加星。

- **名单来源**：`AllianceData.data.MemberData.memberItemDataList`（数组 / `forEach`）或 `memberItemDataMap`（`Map` 或普通对象）里的 `roleId` 集合（`/^\d{5,20}$/` 才算）；`via` 记来源 `AllianceData.MemberData`。
- **名单已知（`known === true`）**：枚举本地加星键（`<own>_alliance_war_collect<roleId>` 与 `alliance_war_collect<roleId>` 两种）—— 成员保留（`kept`），**非成员 `removeItem` 删键**（`removed`，优先删键而不是把值置 0）。显示层同步过滤：非成员的实时 / 本地加星条目不再出现在名单，`runtime.rallyFollowNames` 里非成员的用户名缓存一并清掉（成员用户名保留）。
- **名单未知（`known === false`）不删任何键**：三种情形 —— 读不到（`no-alliance-data` / `no-member-data` / `error`）、空名单（`roster-empty`）、自己的 roleId 已知但不在名单里（`roster-missing-self`）；此时 `removed === 0`，显示层也不过滤。自己的 roleId 读不到时不因此判未知。
- **触发**：身份复检解锁分支（`20-discovery-identity.js` 的 `login-unlock`，直接调一次）与 `rallyCacheRefresh(reason)` 每次刷新（`51-session-preset-cap.js`；锁定态刷新整体跳过、只记 WARN `rally/cache-refresh`）。
- **日志**：tag `rally/follow-star-clean`，INFO；已知时字段 `reason` / `known:true` / `removed` / `kept` / `skipped` / `checked` / `via` / `rosterCount` / `removedMasks`（最多 8 条、`IdentityGate.maskPlayerId` 掩码，不写明文 roleId）；名单未知时一条 `known:false` / `removed:0` / `skipped:1` / `removedMasks:[]` 的跳过留痕。**这是日志不是钩子**，前端无任何新 `data-sgbh-*` 属性。

#### 一键采集卡（新，规格 §4 / QG-01～QG-18）

位于 `auto-card` 内第 4 行（`summon-cand-card` 之后，QG-03；总览最后一张卡，网络延时已并入当前数据卡）。**无启用开关、无开启确认块**（用户 2026-12-24 真机反馈「一键采集不需要开关」，覆盖 R-21-4，见 §5.6）。控件自上而下：行头标题「一键采集」+ 开始 / 停止按钮 → 资源等级行 → 「只要未开采」→ 状态行。

```
├ 一键采集行（自动执行卡第 4 行）           data-sgbh-quick-gather-card
│  一键采集                                [开始]  ← -toggle（运行中变 [停止]），同行头
│  资源等级  ──●──────── Lv12   ← -level（range min=1 max=等级上限 step=1）/ -level-value
│  ☑ 只要未开采                            data-sgbh-quick-gather-unmined
│  运行中 · FOOD Lv12 · 已派 3 路 · 余 2 队 · 上次 成功    data-sgbh-quick-gather-state
```

- **等级滑块**：`min=1`、`max=资源等级上限`、`step=1`，取值夹在 `1..max`，默认 `resLevel=1`（§4.2）。上限按官方 `UiMapSearch` 公式派生：**非 K 服 7、K 服 8、K 服且 ZF 赛季 ≥3 为 9**（读 `SeasonMgr.instance.getIsInKServer()` 与 `ZFSeasonMgr.instance.getCurZFSeasonId()`；读不到 K 状态按 7，K 服读不到赛季按 8 —— 因此上限恒为 7 / 8 / 9，**不再有 `max=1` / 滑块禁用 / 「等级上限未知」分支**；实现仍集中在 `QuickGather.levelLimitOf()` 一处，测试可替换）。`resLevel` 超过 `max` 时 clamp 到 `max` 再写回。沿用既有 `input[type=range]` 兜底样式（`accent-color:#38bdf8`），不引入滑块组件。
- **门禁**：`-toggle.disabled = locked || 协议缺失`。`-toggle.title` 取值：`locked` → `'已锁定，无法采集'`；否则 `协议缺失 !== ''` → `'游戏功能暂未就绪，无法采集'`；否则 `''`（无「未开启」这一档）。点击 `-toggle` 直接开始 / 停止本轮，**不写 `enabled` 配置**；滑块与「只要未开采」恒可编辑（锁定与协议缺失不影响预置，只写下次运行的参数）。锁定态 `-state` 逐字 `已锁定 · 仅可查看`。
- **状态行（QP-02，复合模板为准）**一行、字段顺序固定、段间 ` · `：`{阶段} · {资源} Lv{等级} · 已派 {k} 路 · 余 {n} 队 · 上次 {结果码}`。资源名映射中文（食物 / 木材 / 水源 / 铁矿）；**缺字段直接省略、不写「未知」**（「上次」缺省不写）。阶段词表固定 6 个：`搜索中` / `等待搜索结果` / `跳转目标` / `出征中` / `等待出征结果` / `已派出`（终态 `已派出` 行同样按复合模板写，`已派` 段不重复）。空闲行逐字模板 `空闲 · {资源} Lv{等级} · 余 {n} 队 · 上次 {结果码}`（示例 `空闲 · 食物 Lv12 · 余 2 队 · 上次 成功`；缺失段省略、全缺仅「空闲」、不写「未知」）。非运行态与终态只分 **空闲 / 已锁定 / 各错误终态**（**无「未开启」态**），见 §3.1；非锁定态的 `-state` 一律取 `QuickGather.stateText()`。

### 2.2 马车 `caravan` / 宝藏 `treasure`

```
[总览] [马车] 宝藏 集结 设置 调试
├ 状态行（TW.meta；锁定态 TW.warn；无 data 钩子）
│  未开始查找 · 数据同「总览」／查找中 · 清单随会话刷新／⚠ 已锁定，以下为上次查询结果，仅供查看。
└ 卡 TW.card
    └ data-sgbh-map-list-pane="caravan"
        └ data-sgbh-map-car-list
            马车候选 (N)                    ← 区段头（渲染器写，恒 nowrap）
            ├ 同盟 · 玩家名 · 移动中 · 传奇 · 战力 120000
            │  坐标 123, 456 · 剩余 2 次 · 可掠夺 1 次
            └ 空态：当前无候选；勾选本次目标后点「开始」。

[总览] 马车 [宝藏] 集结 设置 调试
└ data-sgbh-map-list-pane="treasure"
    品级 ☑金色 ☑紫色                      ← data-sgbh-map-tre-quality="5" / "4"
    └ data-sgbh-map-tre-list
        宝藏候选（自己） (N)   当日 帮助 2 · 抢劫 1 · 寻宝 3
        ├ 自己 · 可收取 · 金色 · 等级 5            ← 自己分区不写标记按钮，不受品级筛选
        └ 空态：当前没有宝藏候选。
        宝藏候选（盟友） (N)
        ├ 盟友 · 玩家名 · 探宝中 · 金色 · 5 级
        │  坐标 12, 34 · 剩 01:11:02 · 奖励 金币×100   ← 倒计时节点 data-sgbh-treasure-remain
        ├ 盟友 · 玩家名 · 可帮助 · 紫色 · 4 级      ← 已标记条目卡片高亮
        └ 空态：当前没有宝藏候选。
        宝藏候选（他人） (N)
        └ 空态：当前没有宝藏候选。
    宝藏历史记录 (12)            成功 7 · 失败 3 · 待定 2        ← 区段 2（0.2.119 新增，见下）
        ├ 2026-12-24 19:07:52 · 抢劫 · 路人乙 · 380***102 · 失败
        ├ 2026-12-24 19:05:10 · 帮助 · 盟友甲 · 380***101 · 成功
        └ 空态：暂无宝藏历史记录。                            ← data-sgbh-board-empty="treasure-history"
```

区段标题与计数由 `renderCandidatesPanel` 写进清单容器，页面不再加第二个标题或计数。状态行只写会话有无与本页刷新关系，不重复总览页头与提示行里的会话态。品级筛选是纯视图态、不落盘，锁定态仍可勾选（只影响看什么），且只作用于盟友/他人、不过滤自己的条目。自己的条目不需要人工标记（不渲染标记按钮）；已帮助 / 已劫掠完的条目不渲染标记按钮；盟友/他人已标记条目卡片高亮显示。

**宝藏历史记录区（0.2.119 新增，§5.12 D-4 / 用户要求把帮助、抢劫的记录放到宝藏面板）**：在「宝藏候选」区之后追加**第二个区段**，是宝藏页自己的内容（**不在调试页**，旧 §5.11 D-3 的调试行已作废）。

- **容器与区段头**：`data-sgbh-board-section="treasure-history"`（沿用既有区段容器属性）→ 标题 `data-sgbh-section-title="宝藏历史记录"` 文案 **`宝藏历史记录 (N)`**（N = 当前档案历史**全量**条数，不是当前显示条数）→ 右侧 tail `data-sgbh-section-tail="宝藏历史记录"` 文案 **`成功 X · 失败 Y · 待定 Z`**（同样是**全量**统计）；条数超过 100 时在 tail 末尾追加 **` · 显示最近 100 / 共 N`**。与候选区同区风格（同一份 `sectionHeadHtml`：标题 13px/600 `#e2e8f0` nowrap，tail 11px `#94a3b8` 右对齐可折行）。
- **空态**：`data-sgbh-board-empty="treasure-history"`，逐字 **`暂无宝藏历史记录。`**（与候选区空态同一份 `emptyLineHtml` 弱化样式，带 `。`）。
- **列表行**：每行 `div` 挂 **`data-sgbh-treasure-history-row="1"`**（本轮**唯一新增**的 `data-sgbh-*` 钩子，见 §6），行内文本按 ` · ` 连接固定五段：`{YYYY-MM-DD HH:MM:SS}` · `{帮助|抢劫}` · `{目标名（有才写，已截 24 字）}` · `{idMask，如 380***102}` · `{成功|待定|失败}`。行样式 `font-size:12px;color:#94a3b8;border-bottom:1px solid #1e293b;padding:4px 0;overflow-wrap:anywhere;`（窄屏长目标名 / 长号不撑破卡宽）。
- **结果色**：只包住最后那三个结果字 —— 成功 `#34d399`、失败 `#f87171`、待定 `#fbbf24`；其余文本一律 `#94a3b8`，不整行染色。
- **条数上限与排序**：最多显示**最近 100 条**，倒序（`at` 最新的在最上面，同一时刻后写入的在前）；标题计数与 tail 统计仍用全量，只有列表本身截到 100。
- **只读与隐私**：行是纯文本，**无按钮、不跳格、不可点**；只出现掩码 id 与截断到 24 字的目标名，**绝不输出完整 id**（`esc` 转义后写入）。
- **刷新**：宝藏流水变化（`autoSend` 记一条 `sent`、`handlePitReply` 回包后改判）会触发一次宝藏页重渲染，历史区跟着更新（`refreshTreasureOpsPanel` 带重入保护，面板未装时静默跳过）；历史区不是一次性快照。
- **数据**：持久化键 `sgbh_treasure_ops_history_v1`（与当天流水 `sgbh_treasure_ops_v1` **分开**，per profile、跨天不清、每档案 300 条、只记 help / rob、只落掩码、`target` 截 24 字），详见 §5.12 D-4。

**马车清单不设数量上限（§5.9 C-1，覆盖 §5.6 O-3 的 5 条上限）**：区段头 `马车候选 (N)` 的 N = 清单**已显示条数 = 全部候选数**（传奇筛选后的 `runtime.boardCounts.caravanTotal`，渲染处取清单长度），发现多少渲染多少、不截断、不再受 `topN` 限制；顺序仍是 `proto 来源优先 → 品质降序 → 奖励降序 → 最近时间`，TTL / 金色判定 / 详情请求不变。

**宝藏候选倒计时（探宝中行的走秒口径，0.2.118）**：

- **显示时钟来自官方服务器时间** `CommonData.Instance.serverCurrTime`（毫秒，`SearchSession._treasureNowMsOf()`，`50-session-core.js:1088`；回退链 `cc.CommonData.Instance` → `cc.CommonData.instance` → `cc.CommonData` → `sysExportOfTop('CommonData')`，见 `50-session-core.js:1048` / `:1061`，**读不到才回退本地 `Date.now()`**），不是系统本地时钟 —— 本地时钟与游戏 HUD 差几秒时，列表与 HUD 数字一致。
- **剩余秒数走官方 ceil 口径** `Math.ceil((finishMs − nowMs) / 1000)`（`treasureRemainSecOf`，`50-session-core.js:772`；字段解析 `treasureRemainFieldsOf`，`50-session-core.js:755`：绝对毫秒时间戳优先，`remainTime` 这类本身就是秒数的字段按秒直接用、不经时钟）。
- **文案只有一份** `treasureRemainLabelOf(sec)`（`13-treasure-antique.js:1239`）：`剩 HH:MM:SS`（≥1 天写 `剩 N天 HH:MM:SS`）、过点写 `已到期`。渲染与每秒 tick 共用同一份，否则 tick 会把已到期的文本又写回 `HH:MM:SS`。
- **节点形态**：`<span data-sgbh-treasure-remain="1" data-finish-ms="{finishMs}">剩 HH:MM:SS</span>`（`23-panel-queries.js:1355`）。`data-finish-ms` 是**同节点的数据属性（绝对结束毫秒）、不是钩子**，供 tick 用同一绝对时刻重算；绝对时间是拿不到时（字段本身是秒数）不写该属性。
- **每秒由 `ui.treasure-remain-tick` 只改文本**（L 级、`intervalMs: 1000`，`63-ui-candidates.js:53` 注册，调 `PanelQueries.updateTreasureRemainTexts()`，`23-panel-queries.js:1511`）：不重渲染整表、不碰其它节点，**不依赖候选重渲染**（清单本身由候选事件驱动、约 10s 才重绘一次，光靠渲染时写死的文本，倒计时最多落后一整个刷新间隔，截图里正是 6s）。节点被重渲染替换后，tick 自动作用到新节点；文本与渲染时一致（没有变化）就不写 DOM。
- **空转情形**：面板关闭时 tick 直接返回（不读不写 DOM）；文档里没有 `data-sgbh-treasure-remain` 节点时同样直接返回（0 次改写）。
- **只有 `stateKey === 'time'`（探宝中）行渲染倒计时**：`claim`（可收取）与 `over`（已结束）行**不渲染**这个 span、不写 `data-finish-ms`。
- `data-finish-ms` 缺失或非法的节点保持渲染时的文本不动（秒数字段无从按服务器时钟重算）。

### 2.3 集结 `rally`

```
[总览] 马车 宝藏 [集结] 设置 调试
├ 筛选与轮询卡   最低剩余 行军时间 120s + 5s = 125s   最高剩余 不限   最低加成 只排序
│                轮询 自适应 400–3000ms（当前 800ms）   [高级覆盖]
├ 吕布集结卡 └ 预设队伍子盒  通道 已取到 3 队
│  出征预设队列（多选，按勾选顺序）☑第1队 … ☐第2队 …   [设为最强·保留] [刷新预设队伍]
├ 普通集结卡   参与集结队列 [▾] 已选：…   要参与的特殊英雄集结（按目标首领）☑ … ☐ …
└ 自动打流寇 / 山贼营寨卡   流寇等级 ──●── 30   山贼营寨等级 ──●── 25   出征队列 ☑ …
```

内容不变，只改页签名与位置；长标签块级堆叠，说明收进 `title`，无类型启用开关（唯一入口在总览集结监控卡）。

### 2.4 设置 `settings`

卡集合与顺序严格按规格 §2.3（身份绑定 → 配置与总开关 → 配置导入 / 导出 → 滚轮 → 网络延时 → 聊天），不新增未定义的卡：

```
[总览] 马车 宝藏 集结 [设置] 调试
├ 身份绑定卡    已绑定 · 账号：当前登录 · 档案：跟随当前登录
│               角色ID 123***456  [重读ID]   管理档案 已绑定 2 档 [展开]
├ 配置与总开关卡   配置对象 [123***456 ▾]  ⚙启用本配置
│               当前编辑：…  已保存 12:34:56   [恢复本档案默认…] → 琥珀确认块
├ 配置导入 / 导出卡                        data-sgbh-config-io-card
│  导出到：123***456（默认模板时写「默认模板」）  [导出配置]  data-sgbh-config-export
│  ──────────────────────────────────────────────────
│  导入文件 [选择文件]（.json）                  data-sgbh-config-import-file
│  ┌ 预览 data-sgbh-config-import-preview ┐
│  │ 文件名 · 格式版本 v1 · 导出于 01-02 10:00
│  │ 来源 12***45 · 配置项 6 个 · 操作：合并
│  │ ⚠ 文件含角色 ID，请勿公开分享。
│  └────────────────────────────────────┘
│  (•) 合并  ( ) 替换                            data-sgbh-config-import-mode
│  [导入配置]                                   data-sgbh-config-import-apply
│  ┌ 替换确认 data-sgbh-config-import-confirm ┐
│  │ 替换会整体覆盖所选档案，不可撤销。
│  │ [确认替换] -ok    [取消] -cancel
│  └────────────────────────────────────────┘
│  已导入 6 项（合并）                          data-sgbh-config-import-result
├ 滚轮卡
├ 网络延时卡    ⚙总览页显示网络延时    ⚙延时变化写日志
└ 聊天卡
```

导入控件自「文件 → 预览 → 模式 → 执行」自上而下：模式在预览之后、执行之前（先看见将发生什么，再决定怎么发生），预览的「将：…」随模式与配置对象实时改写。`导出配置` 用 `TW.btn`，`导入配置` 用 `TW.btnP`，确认块用 `warnBox`（琥珀，非危险色；实际不可撤销 → 用 `TW.btnA` 确认）。错误结果行 `TW.warn`，成功结果行 `TW.meta`。**锁定态（全文档只此一处说法，§3 矩阵同句引用，已定见 §5-2）**：导出可用；「选择导入文件」按钮、文件选择控件与导入方式单选可用，选文件后预览行照常刷新（只读，不写配置、不落盘）；`导入` 与替换确认块的 `确认替换` 禁用（`title` 含「已锁定」），确认块的 `取消` 可用；执行入口另判一次 `runtime.locked` 兜底。

### 2.5 调试（日志 + 调试分区）`logs`

页元素：主属性 `data-sgbh-tab-page="logs"` + 兼容属性 `data-sgbh-tab-page-legacy="debug"`（§2.2，兼容属性不参与切页匹配）。

**页名口径（0.2.119，§5.13）**：本页**页签按钮文案 = 调试**（旧显示名「日志」）；**页 id 仍 `logs`、别名 `debug` 不变**。页内**日志内容对象术语保留不改** ——「日志卡」「日志等级」「日志筛选」「导出日志」「清空日志」「日志框 `data-sgbh-logbox`」「日志缓冲区」；分区标题「调试」（一级样式）、子标题「定时任务」「当前状态」「重算对比」（第三个为 2026-12-25 第二批新增，§5.14）与「调度任务详情」折叠项也不变。线框里页签用 `[调试]`、日志对象照旧写「日志」。

```
[总览] 马车 宝藏 集结 设置 [调试]
├ 日志卡   日志等级 [INFO ▾]  [导出日志]  [清空日志] ← data-sgbh-log-clear
│  ┌ 清空确认 data-sgbh-log-clear-confirm ┐
│  │ 清空面板内日志（已导出的 .jsonl 不受影响），不可撤销。 [确认清空] [取消]
│  └────────────────────────────────────┘
│  筛选 [ALL ▾]                            ☑ 暂停自动滚底
├ 「调试」分区（标题「调试」）
│  定时任务 data-sgbh-debug-body   框架发现 运行中 · 1500ms（L） · 宝藏自动任务 窗口内 · H/urgent 待发（到点对齐）
│                                  · 调度队列 任务 9 · urgent 1 · 运行 120 · 错误 0 · 延迟 0
│  ▸ 调度任务详情（9 · urgent 1）          data-sgbh-debug-sched-toggle   ← 默认折叠；role=button / tabindex=0 / aria-expanded=false
│  └ （折叠时 display:none 且 0 行）       data-sgbh-debug-sched-body     ← 展开 ▾ + display:block，限高 220px 内部滚动
│      rally.session-tick    M/P1 · 场景 rally · urgent · deadline 剩余 3.2s · 周期 2s · 下次 +1.1s
│                            · 运行中 · runs 12 · errors 0 · avg 4ms / max 18ms · slow 0 · 顺延 0 · 超限 0
│      discovery.frame-poll  L/P3 · 场景 discovery · deadline — · 周期 1500ms · 下次 +0.4s
│                            · 运行中 · runs 40 · errors 0 · avg 1ms / max 6ms · slow 0 · 顺延 0 · 超限 0
│  当前状态 data-sgbh-debug-state  锁定 未锁定 · 登录档案 123***456 · … · 运行环境 游戏数据已就绪 / 页面已就绪
│                                    ← 共 6 行：锁定 / 登录档案 / 查找会话 / 已扫描格 / 地图登记 / 运行环境（不渲染网络延时行）
│  重算对比 data-sgbh-debug-compare  累计 总 5 · 匹配 3 · 失配 1 · 未知 1
│                                    最近 12:00:00 day-zero · 失配 · 差 3600
│                                    最近失配 11:58:20 day-zero · day zero · 差 3600 · 本地 … / 服务端 …
│                                    day-zero  匹配 4 · 失配 1 · 未知 0 · 共 5
│                                    ← 3 汇总行 + ≤8 行 kind 明细 + 可选「其余」行（≤12 行）；不折叠 / 不滚动 / 无按钮
└ 日志框 data-sgbh-logbox   height:calc(72vh - 210px)；min 180px；内部滚动（页内最后一个子节点）
   12:00:00 INFO [ui/tab] …  tab: "logs"      暂无日志
```

页容器改为普通块级（去掉 `height:100%;flex-direction:column`），整页在 `scrollWrap` 内纵向滚动。**DOM 序（0.2.119 实测）**：`data-sgbh-tab-page="logs"` 的子节点依次为 —— 日志卡（等级 / 导出 / 清空 / 清空确认块 / 筛选 / 暂停自动滚底）→ 分区标题「调试」→ 子标题「定时任务」→ `data-sgbh-debug-body` → 「调度任务详情」`data-sgbh-debug-sched-toggle` → `data-sgbh-debug-sched-body` → 子标题「当前状态」→ `data-sgbh-debug-state`（6 行）→ 子标题「重算对比」→ `data-sgbh-debug-compare`（**2026-12-25 第二批，规格 §9.1 / 决策 SC-11**）→ `data-sgbh-logbox`（**最后一个子节点**）。日志框高度口径不变（§5.3：日志框高度不变；该节「不新增折叠钩子」半句已由 §5.10 D-1 覆盖，日志框仍是页内最后一个子节点）。延时数值只在总览出现。等级选择是配置（即时保存），筛选是视图态，用「日志等级 / 筛选」两个标签区分。

线框里的「定时任务 / 当前状态 / 重算对比」是「调试」分区下的**三个**静态二级子标题（第三个为 2026-12-25 第二批新增，规格 §9.1），三段同一样式、都不挂 `data-sgbh-*` 钩子；分区标题「调试」用一级样式与它们分层，具体 class 见 §5.5 R-21-7。（旧第三块「集结自动加入清单（N）」及其 `data-sgbh-debug-al-title` / `data-sgbh-debug-al-list` 两个节点已按 §5.12 覆盖轮**整块删除**，见下方「已移除」段。）

**已移除（0.2.119，见 §5.12 覆盖说明）**：调试页原有两处已按用户要求删除，本文不再把它们当现行结构 ——

- **「集结自动加入清单」整块**：`data-sgbh-debug-al-title` / `data-sgbh-debug-al-list` 两个节点、`_alRows`、`_dbgSigs.al` / `_dbgRows.al` 缓存键与 `rallyAutoJoinListExport` 的读取全部移除；调试页不再渲染该块，无这两个钩子、无这两个子标题。此二枚属性从未在 §6 计数口径内（当时 24 枚不含它们，属既有未登记节点），删除不改变计数。
- **「当前状态」表的「今日宝藏操作」行**（原 §5.11 D-3 / AC-74）：整项**已作废**，被 §5.12 的宝藏页「宝藏历史记录」区取代；「当前状态」恢复 **6 行**（锁定 / 登录档案 / 查找会话 / 已扫描格 / 地图登记 / 运行环境，顺序不变），`_treasureOpsRowText` / `treasureDailyOpsSummary` 在调试页的调用一并删除。

**「调度任务详情」折叠项（0.2.118 新增，见 §5.10 D-1）**：紧跟在 `data-sgbh-debug-body` 之后、「当前状态」子标题之前，是同区里**唯一带钩子的二级标题行**（交互控件，`role=button` + `tabindex=0` + `aria-expanded`）—— 沿用二级子标题 class（`font-semibold text-slate-300 text-[13px] mt-3 mb-1`）+ `cursor-pointer`，左端带 `▸ / ▾` 折叠箭头。默认折叠（`display:none`、`children.length === 0` 不建任务行），标题计数恒显示 `调度任务详情（N）`（有 urgent 时 `调度任务详情（N · urgent M）`）；点标题或聚焦后按 Enter / Space 展开，body 限高 220px 内部滚动，每个 Scheduler 任务一行两列（id 列 `w-36` + 详情串）。折叠态是**视图态**，2s 的 `refreshDebugView()` 只刷标题计数与 `aria-expanded`，不建行、不清空既有行；不写配置、不落盘、不写新日志。

**「当前状态」表（0.2.119 现状）**：容器 `data-sgbh-debug-state` 内 6 行、行序固定 `锁定 → 登录档案 → 查找会话 → 已扫描格 → 地图登记 → 运行环境`，行工厂 `_dbgRow`（标签列 `w-28` + 值列两列结构），全部**不挂 `data-sgbh-*` 属性**；仍由既有 2s 同步 `_dbgSync` 按文本签名刷新（只改文本、行节点跨刷新复用）。**宝藏的帮助 / 抢劫记录不在本表、不在本页**，见 §2.2 与 §5.12。

## 3 状态矩阵

| 页 | 无数据 | 运行中 | 出错 | 锁定 |
|---|---|---|---|---|
| 总览 | 各卡自身空态；延时「暂无」；采集「空闲 · …」 | 开始→停止；FAB 角标亮；采集「运行中 · …」 | 提示行琥珀（启动被拒 / 停止原因）；延时「未知」+ 来源含 `error:…`；采集行给 code 与原因 | 锁定横幅 + cand-head 琥珀行；采集 `-toggle` 禁用（title「已锁定，无法采集」）、状态行「已锁定 · 仅可查看」 |
| 马车 / 宝藏 | 区段头 (0) + 空态行；品级行可用 | 状态行「查找中 · 清单随会话刷新」；清单按拍重绘 | 状态行一句原因；清单保留上次结果 | 「已锁定，以下为上次查询结果，仅供查看。」；坐标跳转禁用（品级仍可点） |
| 集结 | 队列「行军队列未获取到，已暂停出征」、盟友发起 0、预设空态 | 开始→停止；队列与计数行刷新 | 控件 title 给原因；卡内提示行 | 四类开关、滑块、队列禁用 + title 原因 |
| 设置 | 未绑定：档案 (未绑定)、配置对象只有默认模板 | 已保存时刻刷新 | 数值非法提示行；导入结果行「原因（code）」 | 导出可用；文件选择与模式单选可用（只读预览，预览行照常刷新）；导入 / 确认替换禁用（title 含「已锁定」） |
| 调试 | 「暂无日志」；调试「当前状态」6 行（无今日宝藏操作行 —— 已移除，见 §5.12）；「重算对比」3 行（累计全 0、后两行 `—`） | 持续追加 + 自动滚底；「当前状态」6 行随 2s 刷新走字 | ERROR 条目，筛选器仍生效；调试行读取异常只记 WARN，不影响其它行 | 日志照常；调试区只读（§5.10 的「调度任务详情」折叠项**仍可展开查看**：纯视图态、不发包、不写配置） |

**「今日宝藏操作」行：已移除（0.2.119，被 §5.12 TREASURE-HISTORY 取代）** —— 原 §5.11 D-3 在「当前状态」追加的第 7 行整项作废，本表「调试」行不再有该行的四态说明（原文保留在 §5.11 作留档）。**宝藏的帮助 / 抢劫记录现落在宝藏页的「宝藏历史记录」区**（§2.2 / §5.12），四态口径见本表「马车 / 宝藏」行的下一段。

**宝藏历史记录区（本表「马车 / 宝藏」行）四态都照常渲染**：数据来自当前档案的历史流水（`AntiqueProto.treasureOpsHistoryOf()`，见 §5.12），**不看锁定态、也不看当前停在哪个页签**；锁定态照常列历史（只读、无按钮、不外发、不写配置），无记录时只写空态 `暂无宝藏历史记录。`；跨本地日**不清**历史（与当天流水不同），换账号 / 换档案后只看那个档案自己的历史（per profile 分桶，不混账）；历史读取异常时该区回落空态（只记被吞掉的 WARN，不影响候选区）。

**宝藏候选倒计时（本表「马车 / 宝藏」行）四态都照常每秒走秒**：`ui.treasure-remain-tick` 只看面板开合与 `data-sgbh-treasure-remain` 节点在不在，**不看锁定态、也不看当前停在哪个页签**（宝藏页未激活时节点仍在 DOM，文本照常更新，切回即最新）；锁定态停掉的只有会写的控件（坐标跳转、标记 / 删除），倒计时文本不受影响。倒计时不进状态行、不进区段计数，属于候选行副信息里的一段（那个 `span`，见 §2.2）。

通用约定：空态 12px 弱化字、一句核心提示；错误一律琥珀/红色且写明原因；锁定只禁用「会写」的控件，读与看（日志、延时、导出、品级筛选、文件预览）不受影响。锁定态文案按 `docs/feature-spec.md` §2.7（QP-07，**0.2.118 复验后收窄**）：硬要求只有两条 —— 一键采集卡状态行「已锁定 · 仅可查看」（本文件 §3.1 `已锁定` 行），写操作控件 `title`「已锁定，无法{动作}」（如「已锁定，无法修改」「已锁定，无法导入」「已锁定，无法采集」「已锁定，无法开启」「已锁定，无法开始查找」）；其余已实现锁定文案（锁定横幅「已锁定：{原因}」、候选页头「已锁定」/「已锁定（仅滚轮）」、锁定提示行「已锁定，以下为上次查询结果，仅供查看。」、行内按钮 `title="已锁定"`、调试区「锁定」行等）为**登记例外**，清单见 `docs/feature-spec.md` §2.7，不改写、不作断言依据。

### 3.1 一键采集状态行

**错误终态尾段规则（QP-02 / 0.2.118 复验）**：除 QP-08 冷却期外，错误终态状态行一律 `{textOf(code)} · 已派 {k} 路 · 上次 {code}` —— `已派 {k} 路` 与 `上次 {code}` 两段恒在，且 `上次` 恒为末段；**错误终态行不写余队段**（`已派 {k} 路` 紧跟 `上次 {code}`，实现 `errorStateText()` 恒不输出 `余 {n} 队`）。词表逐字见 `docs/feature-spec.md` §3.14.6（`E_QUEUE_FULL`=行军队列已满、`E_NO_TARGET`=没有找到符合要求的资源点、`E_PROTO`=功能暂不可用、`E_CONFIRM_TIMEOUT`=等待确认超时；其余 code 用 `18-quick-gather.js` 的 `TEXT`）。`E_SETOUT_REJECTED` 只写逐字「出征被拒绝 · 冷却中」，**不拼尾段**，**仅冷却期出现**（`tick` 在冷却结束时清 `lastCode`，冷却后不再显示该行）。

**QP-02 例外说明**：`E_QUEUE_UNKNOWN`（队列上限未知，暂停）与 `E_NO_CARRY`（目标可携带量未知）是本表 code 的固定文案，自带「未知」二字**不违反** QP-02「缺字段不省略 / 不写未知」——QP-02 只约束状态行的动态字段拼接（`{阶段}` / `{资源}` / `Lv{等级}` / `已派` / `余 {n} 队` / `上次` 各段），固定文案不在此列。

**无「未开启」态（用户 2026-12-24 真机要求取消开关与确认块，覆盖 R-21-4，见 §5.6）**：一键采集卡没有启用开关与确认块，`quickGather.enabled` 不再是门禁（历史字段保留但忽略）。锁定之外的 `-state` 一律取 `QuickGather.stateText()`（空闲行 / 运行态复合模板 / 各错误终态行），**不再有**「未开启 …」这一类状态行，也**不再有**「`enabled !== true` 时恒写固定行」的分支（旧「未开启优先」口径已作废，见 §5.6 覆盖说明）。

**重试 / 退避期间不计入「上次」段（0.2.118 清理轮）**：`E_TARGET_GONE` / `E_NO_CARRY` 这类「本轮还会继续（重试、退避、换目标）」的失败码只写 `lastMissCode`、不写 `lastCode`；所以运行中与退避等待时状态行不会出现「上次 E_TARGET_GONE」这类段，只有落成终态才按上面的尾段规则显示。

| 情形（code） | 状态行 | 控件 / 行为 |
|---|---|---|
| 空闲 | `空闲 · {资源} Lv{等级} · 余 {n} 队 · 上次 {结果码}`（示例 `空闲 · 食物 Lv12 · 余 2 队 · 上次 成功`；**缺失段省略、全缺仅「空闲」、不写「未知」**，「上次」缺省不写该段） | `-toggle`「开始采集」 |
| 已锁定（`E_LOCKED`） | `已锁定 · 仅可查看`（逐字，不拼尾段） | `-toggle` 禁用，`title` 逐字「已锁定，无法采集」 |
| `E_QUEUE_FULL` | `行军队列已满 · 已派 {k} 路` | 停止 |
| `E_QUEUE_UNKNOWN` | `无法确认行军队列，已暂停 · 已派 {k} 路` | 停止 + WARN |
| `E_NO_SOLDIER` | `主城没有可出征兵力 · 已派 {k} 路` | 停止 |
| `E_ALL_GATHERING` | `四种资源都已在采集 · 已派 {k} 路`（正常终态，不附「上次」段；覆盖率/断言见 feature-spec §3.14.6） | 停止（正常结束，不写 WARN） |
| `E_NO_TEAM` | `没有足够的可用队伍 · 已派 {k} 路`（可用武将排除本轮已派与行军中的队伍后为 0，本地停发） | 停止，不发无效 `CgArmySetout` |
| `E_NO_TARGET` | `没有找到符合要求的资源点 · 已派 {k} 路` | 四种资源类型都试过仍无结果才落成终态；没试完时继续运行（换下一个资源类型，不写终态行） |
| `E_NO_CARRY` / `E_TARGET_GONE` | `未获取到目标可携带量 · 已派 {k} 路` / `目标已被占据或采空 · 已派 {k} 路` | 不发送 + WARN；换下一个目标 |
| `E_SETOUT_REJECTED` | `出征被拒绝 · 冷却中`（**逐字，不拼尾段**；**仅冷却期出现**） | **立即结束本轮**（不重发同一目标）；冷却 `rejectCooldownMs`（默认 60000ms）内不搜索、不出征；冷却结束后下一轮从**下一个资源类型**开始（QP-08） |
| `E_CONFIRM_TIMEOUT` | `等待确认超时 · 已派 {k} 路` | 停止，不重发 |
| `E_PROTO` | `功能暂不可用 · 已派 {k} 路` | `-toggle` 禁用，title 为「游戏功能暂未就绪，无法采集」 |

**阶段词表（运行中段首，QP-02，6 个）**：`搜索中`、`等待搜索结果`、`跳转目标`、`出征中`、`等待出征结果`、`已派出`。运行中的整行是复合模板 `{阶段} · {资源} Lv{等级} · 已派 {k} 路 · 余 {n} 队 · 上次 {结果码}`：**缺字段省略、不写「未知」**，「上次」缺省不写。终态的 `已派出` 行（`phase='done'`）同样按复合模板写 `已派出 · {资源} Lv{等级} · 已派 {k} 路 · 余 {n} 队 · 上次 {结果码}`，**`已派` 段只出现一次**（旧实现「已派出 N 路 · 已派 N 路」重复已去重）。旧表的「运行中 / 已派出」行已并入本词表，`E_LOCKED` 行改名为「已锁定」。

**active / 空闲边界（0.2.118 复验阻塞 M-1）**：空闲行仅在 `active=false`（尚未开始或已停止）使用；`active=true` 的任一窗口（含退避 / 重试等待、无阶段词）一律走运行态复合模板，阶段词缺省回落 `等待搜索结果`，不输出空闲行。

**无「运行中取消勾选开关」路径（覆盖 R-21-4）**：卡内已无启用开关（`enabled` 不再是门禁），停止只有一条路径 —— 点 `-toggle`「停止」（运行中直接停止，不确认、不写配置）；「点开关停轮」的旧口径连同 `reason: 'enabled-off'` 一并作废（见 §5.6）。

## 4 窄屏（320px）降级

页签行横向滚动（§1），激活页签自动滚入视野，行高恒 44px。面板 `94vw` = 300.8px，滚动区内容宽 ≈268.8px，卡内 ≈248.8px。只读行（延时、采集状态）标签 80px 定宽 + 值 `flex:1 1 140px`，宽度不足时值整行换行。**集结监控卡 header 行**（§2.1 / §5.7 G-1）`flex-wrap` + `gap:8px`，标题与按钮 `flex:0 0 auto` 不压缩，队列读数 `flex:1 1 auto; min-width:0` 在 320px 下整段折到下一行，不溢出。按钮组 `flex-wrap` + `gap-2`；长按钮保持 `nowrap` 但整枚换行，不截断文案。`cardT` 恒 `nowrap` 不参与压缩，长尾说明放 `meta`/`note`（`break-words`）。候选卡标题行 `overflow-wrap:anywhere`，副信息与操作组在窄屏折成上下两段。日志框 `word-break:break-all` 已就位。文件选择框与等级滑块 `max-width:100%; min-width:0`。

## 5 与规格的偏差 / 已定事项

已由规格拍板，不再待决：延时卡关闭态（AC-22）、网络延时设置卡位置（滚轮之后、聊天之前）、状态行不复制总览数值（`feature-spec` §2.7）。

未登记钩子已删除：`data-sgbh-map-page-status` 与「去总览」按钮、`data-sgbh-debug-section-toggle`、`data-sgbh-config-import-result-state`（规格均未定义）。另有两枚代码里已在用、规格未登记的钩子：`data-sgbh-tabs-row`（页签行容器，`60-ui-frame.js`）与 `data-sgbh-config-import-pick`（「选择导入文件」按钮，`65-ui-config-io.js`）；本轮登记进规格 §2.6 / §3.1 与本文件 §6，代码不改。

### 5.1 已定：页签行滚动条隐藏（R-21-1，2026-12-24）

**结论**：页签行隐藏滚动条，行高恒 44px。规则 `[data-sgbh-tabs-row]::-webkit-scrollbar{height:0}` 与 `[data-sgbh-tabs-row]{scrollbar-width:none}` 写进既有 `sgbh-ui-classes` 样式块。

依据：

- 44px 行高（11 + 行高 20 + 11 + 2px 下边框）是 §1 宽度算术的常量。经典滚动条环境里原生横向滚动条占约 15px 行高，行高变 59px，面板内容整体下移；overlay 滚动条与经典滚动条两种系统设置下结果不同，同一份 320px 布局无法用一套固定数值复核。
- 滚动只在视口 < 349px 出现（320px 窄屏溢出 27.2px），为一个视口区间改变行高与整页起始位置不划算。
- 切页后对激活按钮 `scrollIntoView({block:'nearest',inline:'nearest'})` 已有实现，窄屏切页后激活页签自动滚入视野；隐藏滚动条不影响滚动能力（触摸板横向、滚轮、`scrollLeft` 均可用）。
- 规则落在既有样式块（`createPanelDOM` 已注入 `sgbh-ui-classes`），选择器用既有属性 `data-sgbh-tabs-row`，不加依赖、不加钩子。

实现改动（developer）：`userscript/src/60-ui-frame.js` 的 `createPanelDOM` 内，`sgbh-ui-classes` 的 `textContent` 追加 `[data-sgbh-tabs-row]::-webkit-scrollbar{height:0}[data-sgbh-tabs-row]{scrollbar-width:none}`。`tabButton` 的 `flex / minWidth / padding / whiteSpace / boxSizing` 不动（已符合 §1）。

验收（规格 AC-57）：`document.getElementById('sgbh-ui-classes').textContent` 含 `[data-sgbh-tabs-row]::-webkit-scrollbar{height:0}`；`[data-sgbh-tabs-row]` 的 `style.overflowX === 'auto'` 且 `style.flexWrap === 'nowrap'`；每枚可见页签 `style.minWidth === '52px'`、`style.whiteSpace === 'nowrap'`、`style.padding === '11px 4px'`、`style.boxSizing === 'border-box'`；切页后激活页签收到一次 `scrollIntoView`，参数 `{ block: 'nearest', inline: 'nearest' }`。

### 5.2 已定：锁定态保留只读预览（R-21-2，2026-12-24）

**结论**：锁定态（`runtime.locked`，含 `wheelOnlyLocked` 子情形）下导出可用；「选择导入文件」按钮、文件选择控件与导入方式单选可用，选文件后照常解析并刷新预览行；`导入` 与确认块的 `确认替换` 禁用且 `title` 含「已锁定」；确认块的 `取消` 可用；`applyImport()` 入口再判一次 `runtime.locked`。

依据：

- 规格 §3 通用约定：锁定只禁用「会写」的控件，读与看不受影响。选文件只读文本并解析成预览，不写 `runtime.config`、不落盘；唯一副作用是解析被拒时一条 `config/io` WARN。
- 锁定态仍需要核对一份文件是否为本脚本导出、`schema` 是否受支持、来源档案是否与自己一致；禁用文件选择会让 `E_PARSE` / `E_KIND` / `E_SCHEMA_UNSUPPORTED` 这类只读反馈也拿不到。
- 与「导出可用」同属读侧边界，写侧只有 `导入` 与 `确认替换` 两枚按钮，拦在按钮与执行入口两处。

实现改动（developer）：`userscript/src/65-ui-config-io.js` 的 `refreshLock()` 补 `confirmOk.disabled = locked` 与 `confirmOk.title = locked ? '已锁定，无法导入' : ''`；其余按现状保留（`applyBtn` 禁用与 title、`applyImport()` 入口判 `runtime.locked`、`pickBtn` / `fileInput` / 两枚 radio 不禁用）。锁定态刷新链路无需改：`runtime.locked` 变化经 `runtime.refreshSettingsControls` → `61-ui-settings.js` 的 `refreshSettingsControls()` 已调用 `_configIoActions.refreshLock()`。

验收（规格 AC-58）：`runtime.locked = true` 并刷新设置控件后，`[data-sgbh-config-import-apply]` 与 `[data-sgbh-config-import-confirm-ok]` 的 `disabled === true` 且 `title` 含「已锁定」；`[data-sgbh-config-export]`、`[data-sgbh-config-import-pick]`、`[data-sgbh-config-import-file]` 与两枚 `[data-sgbh-config-import-mode]` 的 `disabled === false`；锁定态选入一份合法 envelope 后预览行含 `格式版本 v1` 与掩码来源档案，点 `导入` 后 `JSON.stringify(runtime.config)` 与点前相同。

### 5.3 已定：日志框高度不变，不新增折叠钩子（R-21-3，2026-12-24）

> **覆盖标注（0.2.118，见 §5.10 D-1）**：本节「**不新增折叠钩子**」这半句已被用户要求 ②（调试页的「调试」分区新增「调度任务详情」折叠项，`data-sgbh-debug-sched-toggle` / `data-sgbh-debug-sched-body`，计数 22 → 24）**取代**；「**日志框保持 `height:calc(72vh - 210px);min-height:180px`、仍是调试页最后一个子节点**」这半句继续有效。AC-59 关于 `data-sgbh-debug-section-toggle`（旧名）不存在的那条断言仍成立。以下原文保留为当批决策留档。
>
> **覆盖标注（0.2.119，见 §5.12）**：本节依据里提到的「调试区子块『集结自动加入清单』」**已整块删除**（连同 `data-sgbh-debug-al-title` / `data-sgbh-debug-al-list`），下方依据原文中的该块名只作当批留档；「日志框仍是最后一个子节点」与高度口径不变。

**结论**：日志框保持 `height:calc(72vh - 210px);min-height:180px`，不新增折叠钩子。

依据：

- 「日志框把调试区挤到首屏之下」的前提来自本文件旧 §2.5 线框把日志框画在「调试」之前（该线框已按实现与规格 §2.4 / AC-16 更正）。实现（`64-ui-log-debug.js`）的文档顺序为「日志工具栏 → 调试分区 → 日志框」，日志框是调试页最后一个子节点，其后没有内容，它的固定高度不改变调试区的位置。
- 按当前文档顺序，调试分区紧接工具栏。72vh 面板（900px 视口：头部约 45px + 页签行 44px，滚动区约 559px）下「定时任务」区在首屏内；「当前状态」与「集结自动加入清单」按内容量落在首屏之下，由页内纵向滚动到达。折叠控件不改变内容量，只多一层状态与一枚钩子，本文件已删除过未登记的 `data-sgbh-debug-section-toggle`。
- 规格 §6「不做事项」写明不改日志框高度口径，本轮保持。

实现改动（developer）：无（`64-ui-log-debug.js` 保持现状）。

验收（规格 AC-59）：`[data-sgbh-logbox]` 是 `[data-sgbh-tab-page="logs"]` 的最后一个子元素，`[data-sgbh-debug-body]` 在它之前；`[data-sgbh-logbox].style.height` 为 `calc(72vh - 210px)`、`style.minHeight === '180px'`；`findByAttr('data-sgbh-debug-section-toggle').length === 0`。

### 5.4 实现阶段同批同步的文档

`docs/feature-spec.md` 按规格 §6 的约定在本轮不改，实现同批同步三处：§2.1 页签行为（页签行隐藏滚动条、行高 44px、窄屏横向滚动）、§2.3 调试页文档序（日志工具栏 → 调试分区 → 日志框）、§2.5 设置页卡清单（补「配置导入 / 导出」卡与「网络延时」卡）。

### 5.5 0.2.114 UI 验收决策（R-21-4 ～ R-21-10，2026-12-24）

> **历史记录（部分已被 §5.6 覆盖）**：本节保留为 0.2.114 UI 验收时点的决策记录，不改写原文。**当前生效口径见 §5.6**（用户 2026-12-24 真机反馈）：R-21-4（一键采集总开关 / 开启确认 / `enabled` 门禁）整体被取代 → 取消开关与确认块；R-21-9 的「上限只接受读到的值、禁止 7 / 8 / 9」被取代 → 改按官方 `UiMapSearch` 公式派生 7 / 8 / 9。R-21-5 / R-21-6 / R-21-7 / R-21-8 / R-21-10 继续有效。**R-21-7 的「三个子标题」口径部分被 §5.12 覆盖（0.2.119）**：调试区第三块「集结自动加入清单」已整块删除（连同 `data-sgbh-debug-al-title` / `data-sgbh-debug-al-list`），静态二级子标题只剩「定时任务」与「当前状态」两个，二者同款 class、都不挂钩子；分层（分区标题用一级样式）与「定时任务」子标题继续有效。

#### 5.5.1 验收结论

**不通过。** 0.2.114 UI 在下列 6 项修完并跑通本节新增断言之前不通过；本节 7 项决定全部是「必须改」，没有保留项以外的待决项。

| 编号 | 项 | 决定 |
|---|---|---|
| R-21-4 | B-1 一键采集卡：总开关 / 开启确认 / 门禁 / 切页收起 | 必须本批实现（规格与判据不改） |
| R-21-5 | B-2 网络延时卡行结构 | 改，按 §2.1 的 flex 行 |
| R-21-6 | B-3 替换确认按钮色 | 改，`TW.btnA` |
| R-21-7 | B-4 调试分区子标题 | 补「定时任务」并把层级分开 |
| R-21-8 | B-5 `box-sizing` / 文案 / 锁定态可见提示 | 三条全改 |
| R-21-9 | B-6 资源等级上限来源（本轮新增） | 改，删掉 7 / 8 / 9 常量兜底 |
| R-21-10 | B-7 等级值文案（本轮新增） | 改，写 `Lv{n}` |

必须修清单（逐项，全部同批）：R-21-4、R-21-5、R-21-6、R-21-7、R-21-8、R-21-9、R-21-10。

**配色规则（R-21-6 与 R-21-4 的确认块共用）**：内联确认块按动作可逆性分档 —— 覆盖 / 开启动作类用琥珀 `warnBox` + 确认按钮 `TW.btnA` + 取消 `TW.btn`；清空数据类用红色 `dangerBox` + 确认按钮 `TW.btnD` + 取消 `TW.btn`。同一语义不混用两套颜色（现状：配置「确认替换」在琥珀框里用了红色 `TW.btnD`）。

#### 5.5.2 R-21-4（B-1）一键采集卡总开关与开启确认：必须本批实现

> **已作废（被 §5.6 取代）**：用户 2026-12-24 真机反馈「一键采集不需要开关」，R-21-4 的总开关 / 开启确认块 / `enabled` 门禁连同 QG-01 / QG-02 / QG-16 / AC-60 的开关相关断言一并取消，`data-sgbh-quick-gather-enable` / `-confirm` / `-ok` / `-cancel` 四个钩子删除。以下原文仅作历史记录保留，不再作为实现或验收依据。**本节正文中的「未开启」示例同样已作废、不是现行文案**（逐条：门禁 `'未开启，先打开总开关'`、状态行 `'未开启 · 打开开关后可开始'`、U-Q2 的 `title` 含「未开启」、U-Q3 的固定状态行 —— 现行口径见 §3.1 / §2.1 / §5.6 O-1，状态行锁定外一律 `QuickGather.stateText()`，无「未开启」态）。

**决定**：按本文件 §2.1 与规格 §4.3 / QG-01 / QG-02 / QG-16 实现总开关、开启确认块与 `enabled` 门禁。规格与判据不改，也不选「无开关无确认」的改法。

**依据**：

- 该卡发的 `CgMapSearch` 与 `CgArmySetout` 都是服务器可见包。规格 §4.2 把 `quickGather.enabled` 定为默认 `false` 的动作总开关，并用「开启需一次内联确认」补偿全局键跨档案共享的代价（全局键不进 envelope，切档案不会自动关闭）。现实现点「开始采集」时静默写 `enabled = true`（`66-ui-overview-cards.js` 的 `toggleBtn` 点击处理器），这个补偿等于没有落地。
- QG-01（默认 `-toggle` 禁用且 `title` 含「未开启」）、QG-02（卡内 6 枚钩子各恰 1 个）、QG-16（锁定态 `-enable` 与 `-toggle` 均禁用且 `title` 含「已锁定」）三条断言当前全部不通过：`-enable` 元素不存在，`-toggle` 在默认配置下可点且 `title` 为空串。
- `60-ui-frame.js` 的 `switchTab` 切页收起列表已经列了 `[data-sgbh-quick-gather-confirm]`，补齐确认块后这条选择器转活，不需要新钩子、不需要改 `switchTab`。
- 反过来选「改规格为无开关无确认」，要同时改规格 §4.2 配置表、§4.3 钩子表、QG-01 / QG-02 / QG-16、本文件 §2.1 线框、§3.1 状态表，并删掉 `switchTab` 的那条选择器；改动面更大，且把一个发包功能的默认关闭闸门去掉。

**实现改动（developer，`userscript/src/66-ui-overview-cards.js` 的 `buildQuickGatherCard`）**：

1. 卡内控件顺序固定为：标题「一键采集」→ `-enable` → `-confirm` → 等级滑块行 → 「只要未开采」→ 「开始采集」→ `-state`。
2. 开关行：`mkSwitch('data-sgbh-quick-gather-enable')`（`input[type=checkbox]`、`class` 含 `sgbh-sw`），用 `swRowOf(chk, '启用一键采集')` 生成整行挂进卡；`chk.setAttribute('aria-label', '启用一键采集')`；默认 `checked = false`，由 `refreshQg` 按 `runtime.config.quickGather.enabled === true` 回填。
3. 确认块：`elc('div', TW.warnBox, '')` + `setAttribute('data-sgbh-quick-gather-confirm', '1')`，初始 `style.display = 'none'`；内含说明行 `elc('div', 'text-xs leading-[1.55] text-amber-100 mb-1.5 break-words', '将发送 CgMapSearch 与 CgArmySetout 两类消息；不会循环打怪或集结。')`，按钮行 `elc('div', 'flex flex-wrap gap-2', '')` 内放 `-ok`（`TW.btnA`「确认开启」）与 `-cancel`（`TW.btn`「取消」）。
4. 交互：
   - `-enable` 的 `change`：勾选（关→开）时先只展开 `-confirm`（`display = 'block'`），**不写** `enabled`；取消勾选时写 `enabled = false`、`saveCfg()`、收起确认块；若本轮正在运行（`QuickGather.state().active === true`）先 `QuickGather.stop('')` 并写 `quickgather/run`（`reason: 'enabled-off'`），再 `refreshQg()`。
   - `-ok` 的 `click`：写 `enabled = true`、`saveCfg()`、收起确认块、`refreshQg()`。
   - `-cancel` 的 `click`：`-enable.checked = false`、`enabled` 保持 `false`、收起确认块、`refreshQg()`。
   - 切页收起沿用 `switchTab` 既有列表，不改。
5. 门禁（在 `refreshQg` 内），优先级固定为 锁定 > 未开启 > 协议缺失：
   - `_toggle.disabled = locked || enabled !== true || protoMiss !== ''`
   - `_toggle.title`：`locked` → `'已锁定，无法采集'`；否则 `!enabled` → `'未开启，先打开总开关'`；否则 `protoMiss !== ''` → `'协议缺失：' + protoMiss`；否则 `''`。
   - `_enable.disabled = locked`；`_enable.title = locked ? '已锁定，无法开启' : ''`。
   - 删掉 `_toggle` 点击处理器里静默写 `enabled = true` 与 `saveCfg()` 的两行；处理器开头加 `if (runtime.locked || enabled !== true) return;`。
6. 状态行（`-state`）三态：锁定 → `'已锁定 · 仅可查看'`；**未开启（`!enabled`，不看有无上次结果）→ `'未开启 · 打开开关后可开始'`**（0.2.118 清理轮：历史 `lastCode` 的终态行不再显示，旧写法「未开启（且无上次结果）」作废）；其余沿用 `QuickGather.stateText()`。删掉现有的 `'点「开始采集」开始'` 与 `'未运行'` 两句（本文件 §3.1 首行给的是「未开启 …」）。
7. 锁定刷新链路：`61-ui-settings.js` 的 `refreshSettingsControls()` 末尾追加 `try { if (_overviewCards && _overviewCards.refreshQuickGather) _overviewCards.refreshQuickGather(); } catch (eQg) {}`（`_overviewCards` 是该文件已在用的变量，用法同 147 行的 `refreshNetLatency`）。
8. 等级滑块与「只要未开采」的可用性不随开关与锁定变化（只写下次运行的预置，不发包），维持现状。

**验收（`tests/test-core-ui.mjs` 新增组 `U-Q`）**：

- U-Q1 默认配置下卡内 `[data-sgbh-quick-gather-enable]` 恰 1 个，`tagName === 'INPUT'`、`type === 'checkbox'`、`className` 含 `sgbh-sw`、`checked === false`。
- U-Q2 默认配置下 `[data-sgbh-quick-gather-toggle].disabled === true` 且 `title` 含「未开启」（QG-01）。
- U-Q3 默认配置下 `[data-sgbh-quick-gather-state].textContent === '未开启 · 打开开关后可开始'`。
- U-Q4 `[data-sgbh-quick-gather-confirm].style.display === 'none'`。
- U-Q5 `-enable` 置 `checked = true` 后 `dispatch('change')`：`-confirm.style.display === 'block'` 且 `runtime.config.quickGather.enabled === false`。
- U-Q6 接 U-Q5 点 `-cancel`：`-confirm.style.display === 'none'`、`-enable.checked === false`、`runtime.config.quickGather.enabled === false`。
- U-Q7 重新勾选 `-enable` 后点 `-ok`：`runtime.config.quickGather.enabled === true`、`-confirm.style.display === 'none'`、`-toggle.disabled === false`。
- U-Q8 确认块展开时 `switchTab('logs')` 再 `switchTab('candidates')`：`-confirm.style.display === 'none'`。
- U-Q9 `runtime.locked = true` 后调 `h.UiPanel.refreshSettingsControls()`：`-enable.disabled === true`、`-toggle.disabled === true`、两者 `title` 均含「已锁定」、`-state.textContent === '已锁定 · 仅可查看'`（QG-16）。
- U-Q10 卡内 `-enable` / `-level` / `-level-value` / `-unmined` / `-toggle` / `-state` 各恰 1 个（QG-02）。

#### 5.5.3 R-21-5（B-2）网络延时卡行结构：改

**决定**：改成 §2.1 的 flex 行（标签定宽 80px + 值列 `flex:1 1 140px`），停用整段 `pre-wrap` 文本。

**依据**：

- 现实现把 4 行拼成一段 `white-space:pre-wrap` 文本（`66-ui-overview-cards.js` 的 `lineBox.textContent = NetLatency.formatRows(snap).join('\n')` + `lineBox.style.whiteSpace = 'pre-wrap'`），列对齐靠 `formatRows` 按「CJK 记 2 显示列」补的空格。面板字体栈是比例字体（`Inter, -apple-system, …`），标签宽度不齐，列起点错位。
- §4 窄屏口径要求「值列内部换行」：`pre-wrap` 整段在 320px 下换行后，换行出的续行顶到行首，读不出它属于哪一行的值。
- §2.1 已经写死行样式（`flex flex-wrap items-baseline` + 标签 `flex:none;width:80px` + 值 `flex:1 1 140px;min-width:0;overflow-wrap:anywhere`，`数据来源` 行 `text-slate-500`），实现未跟上。

**实现改动**：

> 1.0.11 起：延时改为压缩一行并入「当前数据」卡栅格第 5 格（`data-sgbh-net-latency`，`NetLatency.summaryText`），不再单独成卡；下述 R-21-5 的 4 行 flex 结构仅作历史保留。
1. `userscript/src/16-net-latency.js`：新增导出 `rowPairs(s)`，返回 4 个 `[标签, 值]`（顺序固定：`延时` / `单程估计` / `服务器时刻` / `数据来源`），值文案与现 `formatRows` 逐字节相同；`formatRows(s)` 改为由 `rowPairs(s)` 生成（标签补空格到 16 显示列）并保持输出不变。`read()` / `confidenceOf()` / `CONF_TEXT` 不动，不新增切片文件。
2. `66-ui-overview-cards.js` 的 `buildNetLatencyCard`：`[data-sgbh-net-latency]` 改为 4 个行 `div`：`row.style.display = 'flex'`、`flexWrap = 'wrap'`、`alignItems = 'baseline'`、`columnGap = '12px'`；每行 2 个 `span`：
   - 标签：class 含 `flex-none` 与 `text-[13px] text-slate-400 whitespace-nowrap`，并设 `style.flex = 'none'`、`style.width = '80px'`；
   - 值：class 含 `text-[13px] text-slate-200 break-words`，并设 `style.flex = '1 1 140px'`、`style.minWidth = '0px'`、`style.overflowWrap = 'anywhere'`；第 4 行（`数据来源`）值元素追加 class `text-slate-500`。
   - 容器不再设 `whiteSpace = 'pre-wrap'`，文本清空（值搬进各行值元素）。
3. 「未知」口径不变（值文本仍以「未知」开头，如 `未知（未收到心跳回包）`）；net-latency-spec AC-13 / N-A15「渲染文本以『未知』开头」的对象是 `formatRows` 的行文本，第 1 步保留了它。卡的常驻与开关只控行容器（AC-21 / AC-22 / AC-48）不动。

**验收**：

- U-P1 `[data-sgbh-net-latency]` 的子节点恰 4 个，每个 `style.display === 'flex'`、`style.flexWrap === 'wrap'`、`style.alignItems === 'baseline'`、`style.columnGap === '12px'`。
- U-P2 每行恰 2 个子节点：第 1 个 `style.flex === 'none'` 且 `style.width === '80px'`；第 2 个 `style.flex === '1 1 140px'`、`style.minWidth === '0px'`、`style.overflowWrap === 'anywhere'`。
- U-P3 4 行标签文本序列 `join(',') === '延时 RTT,单程估计,服务器时刻,数据来源'`。
- U-P4 第 4 行的值元素 `className` 含 `text-slate-500`。
- U-P5 `[data-sgbh-net-latency].style.whiteSpace !== 'pre-wrap'`。
- NL-B6（`tests/test-net-latency.mjs`）：`rowPairs({}).length === 4`，且 `formatRows({}).join('\n')` 与改造前逐字节相同（B4 / B5 断言不变）。

#### 5.5.4 R-21-6（B-3）替换确认按钮色：改

**决定**：`[data-sgbh-config-import-confirm-ok]` 改用 `TW.btnA`。

**依据**：§2.4 线框条目已写「确认块用 `warnBox`（琥珀，非危险色；实际不可撤销 → 用 `TW.btnA` 确认）」。在琥珀 `warnBox` 里放红色 `TW.btnD`（`border-red-900 bg-[#7f1d1d]`）把「覆盖档案配置」标成与「清空日志」同级的破坏性动作，而配置覆盖可以重新导出 / 重新导入恢复，日志清空不可恢复；同一卡片内两套颜色也让「琥珀 = 需确认」「红色 = 数据清空」这条规则失效。

**实现改动**：`userscript/src/65-ui-config-io.js` 的 `elc('button', TW.btnD, '确认替换')` → `elc('button', TW.btnA, '确认替换')`。外层 `TW.warnBox`、`-cancel` 的 `TW.btn`、锁定禁用与 `title` 逻辑不动（AC-58 不变）。

**验收**：C16（`tests/test-config-io.mjs`）`[data-sgbh-config-import-confirm-ok].className` 含 `bg-[#451a03]`，且不含 `bg-[#7f1d1d]` 与 `border-red-900`。

#### 5.5.5 R-21-7（B-4）调试分区子标题：补

> **覆盖标注（0.2.119，见 §5.12 D-4a）**：本节依据里「调试分区有三个带标签的子块」的第三块「集结自动加入清单」**已整块删除**（连同 `data-sgbh-debug-al-title` / `data-sgbh-debug-al-list`），静态二级子标题现只剩「定时任务」与「当前状态」两个，二者同款 class、都不挂钩子；U-P9 已按两枚子标题改写（并新增 U-P9b 断言两枚 `debug-al-*` 各 0 个）。下方三个子标题的原文保留为当批决策留档。

**决定**：补「定时任务」子标题，并把分区标题与子标题的层级分开。

**依据**：本文件 §2.5 线框里调试分区有三个带标签的子块（定时任务 / 当前状态 / 集结自动加入清单）。现实现后两个有标题、第一个没有；且子标题与分区标题「调试」用同一个 class（`font-semibold text-slate-100 mt-4 mb-1`），读起来是三个平级标题。只补标题而不分层，会在「调试」正下方紧贴一个同款标题（中间没有内容）。

**实现改动（`userscript/src/64-ui-log-debug.js`）**：

1. 分区标题「调试」的 class 改为 `font-semibold text-slate-100 text-[14px] mt-4 mb-1.5 pb-1 border-b border-slate-800/60`（分隔线复用既有行分隔线色 `border-slate-800/60`）。
2. 三个子标题统一 class `font-semibold text-slate-300 text-[13px] mt-3 mb-1`：新增「定时任务」（插在「调试」标题之后、`debugBody` 之前），既有「当前状态」按此 class 改，`data-sgbh-debug-al-title` 的初值文本与 class 一并按此改（计数文案仍由 `refreshDebugView` 写）。
3. 三个子标题都不挂 `data-sgbh-*` 钩子（不新增钩子，见 §6）；计数标题沿用既有 `data-sgbh-debug-al-title`。
4. 文档序不变：日志工具栏 → 「调试」→ 「定时任务」→ `debugBody` 行 → 「当前状态」→ `debugStateBody` 行 → `debugAlTitle` → `debugAlList` → 日志框。

**验收**：

- U-P7 `logs` 页子节点中存在 `textContent === '定时任务'` 的元素，其下标大于 `textContent === '调试'` 的元素下标，且小于 `[data-sgbh-debug-body]` 的下标。
- U-P8 `findByAttr('data-sgbh-debug-tasks-title').length === 0`（不加钩子）。
- U-P9 「定时任务」/「当前状态」/`[data-sgbh-debug-al-title]` 三者的 `className` 相同，且与「调试」标题的 `className` 不同。

#### 5.5.6 R-21-8（B-5）面板 `box-sizing` / 文案 / 锁定可见提示：三条全改

**① 面板根与后代补 `box-sizing:border-box`：改。**（已实现，AC-65 通过，现状见 §0）

依据：本文件 §0 已经把 `border-box` 定为尺寸口径，并写明仓库无任何 `box-sizing` 声明、实现时必须给面板根补上。现仅 `tabButton` 与 `tabsRow` 两处内联设了 `boxSizing = 'border-box'`，面板根（`#sgbh-helper-root`，样式来自 `buildStyles()`）与其它节点没有。受影响的三处口径：页签 `min-width:52px` + `padding:11px 4px`（§1 的 6×52 + 16 = 328 算术）、`bodyEl` 的 `max-w-[94vw]` + 1px 边框、`logBox` 的 `height:calc(72vh - 210px)` + `padding:6px` + 1px 边框（AC-59）。

实现改动（`userscript/src/60-ui-frame.js`）：`buildStyles()` 返回值追加 `'box-sizing:border-box;'`；`createPanelDOM` 内 `sgbh-ui-classes` 的 `textContent` 追加 `#sgbh-helper-root,#sgbh-helper-root *,#sgbh-helper-root *::before,#sgbh-helper-root *::after{box-sizing:border-box}`（等价 Tailwind preflight）。既有断言读的是内联 `style`，不受影响；真实浏览器的表现变化是下拉框（`w-24` / `w-[110px]` + `px-2.5`）内容区收窄约 22px、日志框总高从 `calc + 14px` 回到 `calc`（符合 AC-59 口径）。

验收：U-P10 `h.runtime.panels.root.style.boxSizing === 'border-box'`（写的是 `runtime`）；U-P11 `(w.document.head.children || []).filter((c) => c && c.id === 'sgbh-ui-classes')[0].textContent` 含 `#sgbh-helper-root *,#sgbh-helper-root *::before,#sgbh-helper-root *::after{box-sizing:border-box}`。

**② 「只采集未开采」→「只要未开采」：改。**

依据：规格 QG-05 与本文件 §2.1 线框都写「只要未开采」；现实现写「只采集未开采」，同一开关两套说法。

实现改动：`66-ui-overview-cards.js` 的 `elc('label', TW.chk + ' my-0', '只采集未开采')` → `'只要未开采'`。

验收：U-Q11 `-unmined` 的父 label 的 `textContent === '只要未开采'`。

**③ 锁定态可见提示：改。**

依据：§3 通用约定要求锁定原因可见；§3.1 的 `E_LOCKED` 行给出的可见状态文案是 `已锁定 · 仅可查看`。现实现只在 `-toggle.title` 给「已锁定」（鼠标悬停才出），`-state` 只写「已锁定」三个字，看不出「还能看」（只读预览仍可用）。

实现改动：`refreshQg` 的锁定分支写 `stateEl.textContent = '已锁定 · 仅可查看'`（与 R-21-4 第 6 条同一处），`-enable` / `-toggle` 的 `title` 保留含「已锁定」。

验收：U-Q9（同一断言覆盖）。

#### 5.5.7 R-21-9（B-6）资源等级上限来源：改（本轮新增）

> **已作废（被 §5.6 取代）**：用户 2026-12-24 真机反馈「等级不对」，资源等级上限改回**官方 `UiMapSearch` 公式**（非 K 服 7 / K 服 8 / K 服且 ZF 赛季 ≥3 为 9），不再只认 `levelLimitOf()` 从 `GcMapSearchInfo` 读到的值，也不再走「等级上限未知」分支。以下原文仅作历史记录保留。

**决定**：删掉 `66-ui-overview-cards.js` 的常量分支（普通服 7、K 服按赛季 8 / 9），上限改为读到的值；读不到走「等级上限未知」分支。

**依据**：

- 本文件 §2.1 与规格 §4.3 都写明「不硬编码官方 UI 的 7 / 8 / 9」「上限只接受真正读到的值」「读不到时 `max=1`、滑块禁用、`title` 含『等级上限未知』」。
- 现实现 `levelLimit()` 在读取失败时 `return 7`、K 服按 `getCurSeason()` 返回 8 / 9，函数永不返回 `null`，`refreshQg` 里 `mxReal === null` 的分支是死代码；QG-04 的两条断言（注入 30 → `max === '30'`；读不到 → `max === '1'` + 禁用 + `title`）都断言不到。
- 「K 服按赛季 8 / 9」是猜出来的规则，属于实现自己补的业务判定，写进 UI 后与游戏改版脱钩。

**实现改动**：

1. `userscript/src/18-quick-gather.js` 新增导出 `levelLimitOf()`，返回 `{ max: number|null, via: string }`：`max` 只接受从游戏数据或官方搜索界面读到的正整数，`via` 记来源；`via` 属于 fallback 或规则推导时折成 `{ max: null, via: '' }`。具体读哪张表由 developer 定，需满足两条：取值来自游戏数据，不来自常量；读取集中在这一处，测试可替换该函数。
2. `66-ui-overview-cards.js` 删掉本地 `levelLimit()`，`refreshQg` 改为 `var lim = QuickGather.levelLimitOf();`：`lim.max === null` 时 `lvlRange.max = '1'`、`lvlRange.disabled = true`、`lvlRange.title = '等级上限未知'`；否则 `lvlRange.max = String(lim.max)`、`lvlRange.disabled = false`、`lvlRange.title = '资源点等级上限'`。`resLevel` 越界时夹到 `1..max` 后写回。
3. 不新增切片文件（分片数由 `node userscript/build.mjs --check` 的拼装一致性校验；当前 42 个分片，见 `docs/panel-ia-and-config-io-spec.md` §5.5）。

**验收**：

- U-Q12 把 `ctx.h.QuickGather.levelLimitOf` 替换为 `() => ({ max: null, via: '' })` 后刷新：`-level.max === '1'`、`-level.disabled === true`、`-level.title` 含「等级上限未知」。
- U-Q13 替换为 `() => ({ max: 30, via: 'cfg' })` 后刷新：`-level.max === '30'`、`-level.disabled === false`（QG-04）。
- 补注：QG-04 的「注入等级上限 30」以替换 `QuickGather.levelLimitOf` 实现，不再依赖 `SeasonMgr` stub。

#### 5.5.8 R-21-10（B-7）等级值文案：改（本轮新增）

**决定**：`[data-sgbh-quick-gather-level-value]` 写 `Lv{n}`。

**依据**：§2.1 线框写作 `──●──────── Lv12`，现实现只写 `12`。滑块行的标签是「资源等级」且随行还有别的数字（状态行里的「余 2 队」「已派 3 路」），值单写数字读不出量级。QG-05 的断言是「`-level-value` 文本含 `12`」，`Lv12` 仍满足。

**实现改动**：`66-ui-overview-cards.js` 的 `refreshQg` 与滑块 `input` 监听里，`lvlVal.textContent = 'Lv' + String(lv)`（初值同样 `Lv1`）。

**验收**：U-Q14 拖动滑块到 12 后 `-level-value.textContent === 'Lv12'`，且默认配置下匹配 `/^Lv\d+$/`。

#### 5.5.9 本批新增断言清单与落点

| 文件 | 新增 | 数量 |
|---|---|---|
| `tests/test-core-ui.mjs` | U-Q1～U-Q14、U-P1～U-P11 | 25 |
| `tests/test-config-io.mjs` | C16 | 1 |
| `tests/test-net-latency.mjs` | NL-B6 | 1 |

既有断言一条不改；本批不新增切片文件（B1 期望值不因本批变化；当时 38，2026-12-24 实测 40，见 `docs/panel-ia-and-config-io-spec.md` §5.5）。断言全部落地并通过后重新验收 0.2.114 UI。

### 5.6 已定：用户 2026-12-24 真机反馈（覆盖 R-21-4 / R-21-9，新增 O-1 ～ O-3）

**依据（用户真机验收反馈，2026-12-24）**：①「一键采集不需要开关」；②「资源等级不对」；③「开始采集失效」；④「宝藏保护/劫掠无效」；⑤「查找马车只显示一个」。③④ 属逻辑缺陷（分别在 `18-quick-gather.js` 的启动 / 重置路径与 `23-panel-queries.js`、`60-ui-frame.js` 的宝藏自动执行刷新链路），不改变本文件的信息架构；① 更改本文件 §2.1 / §3.1 / §6，② 更改 §2.1 滑块上限口径，⑤ 更改马车候选的取值与排序口径（落点在 `docs/feature-spec.md` §3.5 / §2.2.1 / §2.2.4）。

| 编号 | 项 | 决定 | 覆盖 |
|---|---|---|---|
| O-1 | 一键采集卡启用开关 / 开启确认块 / `enabled` 门禁 | 全部删除：卡内只留 标题「一键采集」→ 等级滑块 → 「只要未开采」→ `-toggle` → `-state`；点 `-toggle` 直接开始 / 停止，不写 `enabled` 配置；`enabled` 字段保留但忽略（不再作门禁，也不再决定状态行） | R-21-4（QG-01 / QG-02 / QG-16 / AC-60 的开关相关断言） |
| O-2 | 资源等级上限来源 | 按官方 `UiMapSearch` 公式派生：非 K 服 7、K 服 8、K 服且 ZF 赛季 ≥3 为 9（读 `SeasonMgr.instance.getIsInKServer()` 与 `ZFSeasonMgr.instance.getCurZFSeasonId()`；读不到 K 状态按 7，K 服读不到赛季按 8）；`resLevel` 超过 `max` 时 clamp；不再走「等级上限未知」分支 | R-21-9 |
| O-3 | 马车候选只留金色 | 候选入口列出全部品质，按「proto 来源优先 → 品质降序 → 奖励降序 → 最近时间」排序取前 5（`topN`），TTL（120s 未采样剔除）保留；金色 / 传奇仍只认 `quality === 5`，只对金色发详情请求不变；`caravanTotal` = 过滤 TTL 后的全部候选数，已显示数 = `min(caravanTotal, topN)`（≤5） | `docs/feature-spec.md` §3.5 质量判定 / 截断与过期 / 详情与战力、§2.2.1 马车清单行、§2.2.4 计数来源 |

> **O-3 覆盖标注（2026-12-24，用户后续决定，0.2.118：见 §5.9 C-1）**：本行「排序取前 5（`topN`）」「已显示数 = `min(caravanTotal, topN)`（≤5）」的**数量上限已作废** —— 马车候选发现多少显示多少、不截断：`caravanTotal` = 传奇筛选后的全部候选数，**已显示数 = `caravanTotal`**，`caravan.topN` 移除并忽略旧存档。本行其余口径（列出全部品质、排序顺序、金色 / 传奇只认 `quality === 5`、只对金色发详情请求）**不变、仍然有效**（旧条目仅在检查确认无效后清除）。原文保留作历史记录（不删除、不改写）。

**实现改动（developer）**：

1. `userscript/src/66-ui-overview-cards.js`：删 `-enable`（`mkSwitch` / `swRowOf` 相关）、`-confirm` / `-ok` / `-cancel` 与 `collapseQgConfirm`；控件顺序改为标题 → 等级滑块行 → 「只要未开采」→ `-toggle` → `-state`。门禁改 `toggleBtn.disabled = locked || protoMiss !== ''`，`title` 按 锁定「已锁定，无法采集」/ 协议缺失「游戏功能暂未就绪，无法采集」/ 否则空串 取值；`-state.textContent = locked ? '已锁定 · 仅可查看' : QuickGather.stateText()`；`-toggle` 点击直接开始 / 停止（不写 `enabled`、不 `saveCfg()`）。
2. `userscript/src/18-quick-gather.js`：`levelLimitOf()` 改为按官方公式返回 `{ max: 7|8|9, via }`（`via` 记 K 状态 / 赛季来源；读不到按 7 / 8 兜底），`resLevel > max` 时 clamp；「开始采集失效」的启动与 streak 重置路径同批修。
3. `userscript/src/60-ui-frame.js`：`switchTab` 切页收起列表删掉 `[data-sgbh-quick-gather-confirm]` 一项（元素已不存在）。
4. `userscript/src/23-panel-queries.js` + `31-caravan.js`：马车候选改为全部品质排序取 topN（≤5），`caravanTotal` 记 传奇筛选后的全部候选数。**（本项的「取 topN（≤5）」已被 §5.9 C-1 覆盖：现为全量返回、清单全部渲染，`caravanTotal` = 已显示数；此处保留为当批实现留档。）**

**验收**：

- U-Q1′（替代 U-Q1 / U-Q7 / U-Q10）：默认配置下卡内 `[data-sgbh-quick-gather-toggle].disabled === false`、`title === ''`；`[data-sgbh-quick-gather-state].textContent` 按 `QuickGather.stateText()`（空闲行，不留固定「未开启」行）；点 `-toggle` 即启动本轮，点第二次即停止（运行中文案「停止」）。
- U-Q2′：卡内 `data-sgbh-quick-gather-enable` / `-confirm` / `-ok` / `-cancel` 各 0 个；`-level` / `-level-value` / `-unmined` / `-toggle` / `-state` 各恰 1 个（QG-02 改后为 5 枚 + 容器 1 枚）。
- U-Q3′：`runtime.locked = true` 时 `-toggle.disabled === true`、`title === '已锁定，无法采集'`、`-state.textContent === '已锁定 · 仅可查看'`。
- U-Q4′：删 `sg.CgArmySetout` 时 `-toggle.disabled === true`、`title` 含「协议缺失」。
- U-Q5′（替代 U-Q12 / U-Q13）：`QuickGather.levelLimitOf` 注入 `{ max: 30, via: 'test' }` → `-level.max === '30'`、`disabled === false`；默认环境下按公式断言 7 / 8 / 9（非 K 7 / K 8 / K 且 ZF 赛季 ≥3 → 9，读不到 K 状态 7、K 服读不到赛季 8）；`resLevel` 大于 max 时被 clamp。
- 马车：候选入口不再只留金色（非金色条目出现在清单），排序为 proto 来源 → 品质降序 → 奖励降序 → 最近时间，最多 5 条；`caravanTotal` 为 传奇筛选后的全部候选数。**（「最多 5 条」已被 §5.9 C-1 覆盖：清单全部渲染、不截断，已显示数 = `caravanTotal`；原文保留为当批验收留档。）**

### 5.7 已定：用户 2026-12-24 截图反馈 G / H（同排 header + 名单核对清理）

**依据（用户真机截图，2026-12-24，0.2.118）**：G「集结监控卡的标题、开始/停止按钮、队列读数竖排占三行，卡太散」；H「离盟后加星条目还留在关注发起人卡里，显示成『未知用户名（…）· 本地』」。两项都属界面呈现与显示口径，不改既有信息架构与发包边界；落点见 §2.1（两张卡的说明）、§6 钩子清单，规格侧见 `docs/panel-ia-and-config-io-spec.md` §2.7 / §4.3 / §8 AC-66 / AC-67 / §9。

| 编号 | 项 | 决定 | 影响 |
|---|---|---|---|
| G-1 | 集结监控卡 header 同排 | 卡内新增 header 行 `data-sgbh-rally-monitor-head`：标题「集结监控」（`style.margin='0'` 抵消 `TW.cardT`、`flex:'0 0 auto'`）+ `data-sgbh-session-btn="rally"` 开始/停止按钮（`flex:'0 0 auto'`）+ 队列读数容器（`flex:'1 1 auto'; min-width:0`，内含 `data-sgbh-rally-queue`）**同属一行**，`display:flex; align-items:center; flex-wrap:wrap; gap:8px`；`data-sgbh-rally-ally-info`（盟友发起）与 `data-sgbh-rally-monitor-switches`（四类开关 2×2）**仍在下方**，不进 header | 卡内段落 3 段，钩子 +1（20 → 21）；不改 `data-sgbh-rally-monitor` 与既有钩子名；不改会话启停语义 |
| H-1 | 加星「关注发起人」按同盟成员名单清理 | 每次 `login-unlock` 与每次 `rallyCacheRefresh` 用当前同盟成员名单（`AllianceData.data.MemberData.memberItemDataList` / `memberItemDataMap`）核对本地加星键 `alliance_war_collect<roleId>` / `<own>_alliance_war_collect<roleId>`：**名单当前成员 → 保留，非成员 → `removeItem` 删键**；显示层同步过滤非成员条目并清掉 `runtime.rallyFollowNames` 中非成员项；**名单未知（读不到 / 空 / 不含自己）→ 一条都不删**；日志 `rally/follow-star-clean`（`removed / kept / skipped / via / removedMasks`） | 登录触发（`login-unlock`）+ 每次缓存刷新；**无新钩子、无 UI 结构变化**（日志不是钩子）；不写明文 roleId（`removedMasks` 掩码） |

**实现改动（developer，留档）**：

1. `userscript/src/62-ui-session-map.js`：新增 `rallyHeaderRow`（`data-sgbh-rally-monitor-head`，`display:flex; flex-wrap:wrap; align-items:center; gap:8px`），把已存在的 `rallyTitleEl`（`TW.cardT`「集结监控」，`margin:0`、`flex:0 0 auto`）、`_rallyMonitorBtn`（`TW.btnP`，`flex:0 0 auto`）与新增的队列容器（`min-w-0`、`flex:1 1 auto`、`minWidth:0`，内放 `data-sgbh-rally-queue` 的 `span`）依次 append 进该行；`rallyAllyRow`（`data-sgbh-rally-ally-info`）与 `rallySwitchWrap`（`data-sgbh-rally-monitor-switches`）照原样仍在 header 之后。按钮静止态文案统一「开始」、运行中「停止」不变。
2. `userscript/src/51b-session-preset-reserve.js`：新增 `rallyFollowAllianceRosterOf()`（从 `AllianceData.data.MemberData.memberItemDataList` / `memberItemDataMap` 收 `/^\d{5,20}$/` 的 roleId；`via` 记 `AllianceData.MemberData`，未知分支记 `no-alliance-data` / `no-member-data` / `roster-empty` / `roster-missing-self` / `error`）、`rallyFollowStorageEntriesOf()`（枚举两种加星键）与 `rallyFollowStarCleanupForAlliance(reason)`（成员 `kept`、非成员 `removeItem` 记 `removed`、名单未知 `skipped:1` 且 `removed:0`，写 `rally/follow-star-clean` INFO）；`rallyFollowStarListOf()` 在名单已知时过滤非成员条目并剪掉 `runtime.rallyFollowNames` 里非成员项。
3. `userscript/src/51-session-preset-cap.js` 的 `rallyCacheRefresh(reason)` 每次先跑一遍清理（锁定态整体跳过、只记 `rally/cache-refresh` WARN）；`userscript/src/20-discovery-identity.js` 的解锁分支在 `rallyCacheRefresh('login-unlock')` 之后再直接调一次 `SearchSession._rallyFollowStarCleanupForAlliance('login-unlock')`；`53-session-launch-sweep.js` 暴露 `_rallyFollowStarCleanupForAlliance`。

**验收（规格 §8 AC-66 / AC-67；落点 `tests/test-core-ui.mjs` U-F10b～U-F10o、`tests/test-rally.mjs` R-G2-1～R-G2-35）**：

- 同父节点：`[data-sgbh-rally-monitor-head].parentNode === [data-sgbh-rally-monitor]`；按钮 `parentNode === headRow`；`[data-sgbh-rally-queue].parentNode.parentNode === headRow`（中间隔一层 `min-w-0` 容器）。
- 顺序与子数：`headRow.children.length === 3`，文本序列 `集结监控|开始|行军队列未获取到，已暂停出征`（各子节点内层文本比对；按钮文案随会话状态变「停止」）。
- 行样式：`display === 'flex'`、`flexWrap === 'wrap'`、`alignItems === 'center'`、`gap === '8px'`。
- 子项弹性：标题 `margin === '0'` 且 `flex === '0 0 auto'`；队列容器 `flex` 匹配 `/^1 1 auto$/` 且 `minWidth === '0'`。
- 下方两段不动：盟友发起行 `parentNode !== headRow` 且 `parentNode.parentNode === [data-sgbh-rally-monitor]`。
- 名单清理（`tests/test-rally.mjs` R-G2 组）：名单已知（含自己）→ 非成员键被 `removeItem`、成员键保留原值、`removed / kept / skipped` 计数与日志字段（含 `via === 'AllianceData.MemberData'`、`removedMasks` 脱敏）一致；`rallyCacheRefresh('login-unlock')` 触发清理且 `reason === 'login-unlock'`；显示层过滤非成员条目、清理 `runtime.rallyFollowNames` 非成员项；名单读不到 / 空 / 不含自己 → `known === false`、`removed === 0`、键全部保留、显示层不过滤；`memberItemDataMap` 形态同样可判已知。

### 5.8 已定：宝藏候选倒计时跟随官方服务器时钟 + 每秒 tick（2026-12-24，0.2.118）

**依据（用户真机截图，2026-12-24，0.2.118）**：同一个探宝中条目，游戏 HUD 写 `01:11:02` 而面板候选行写 `01:11:08`，差 6s。根因：候选行的倒计时文本只在 `renderCandidatesPanel` 渲染时按本地 `Date.now()` 写一次（清单约 10s 才重绘一次），既用错时钟又落后一个刷新间隔。落点见 §2.2 / §3（说明）、§6 钩子清单，规格侧见 `docs/panel-ia-and-config-io-spec.md` §2.8 / §4.3 / §8 AC-68～AC-70。

| 编号 | 项 | 决定 | 影响 |
|---|---|---|---|
| T-1 | 宝藏候选倒计时走秒 | 显示时钟取官方服务器时间 `CommonData.Instance.serverCurrTime`（毫秒，`SearchSession._treasureNowMsOf()`，`50-session-core.js:1088`；读不到回退本地 `Date.now()`）；剩余秒数按官方 `Math.ceil((finishMs − nowMs) / 1000)`（`treasureRemainSecOf`，`50-session-core.js:772`）；文案只用 `treasureRemainLabelOf(sec)`（`13-treasure-antique.js:1239`）—— `剩 HH:MM:SS` / `已到期`；`stateKey === 'time'`（探宝中）行渲染 `<span data-sgbh-treasure-remain="1" data-finish-ms="{finishMs}">`（`23-panel-queries.js:1355`），`claim`（可收取）与 `over`（已结束）行不渲染倒计时；每秒由 L 级任务 `ui.treasure-remain-tick`（`intervalMs: 1000`，`63-ui-candidates.js:53`）调 `PanelQueries.updateTreasureRemainTexts()`（`23-panel-queries.js:1511`）**只改这些节点的文本**，不重渲染整表；面板关闭或无节点时空转（不读不写 DOM）；文本没变化不写 DOM；`data-finish-ms` 缺失或非法的节点保持渲染时文本 | 钩子 +1（`data-sgbh-treasure-remain`，计数 21 → 22）；`data-finish-ms` 是同节点的数据属性、**不是钩子**、不进计数；不改候选排序 / 过滤 / 状态判定、不改会话与发包 |

**实现口径（developer，留档）**：`23-panel-queries.js` 的 `updateTreasureRemainTexts(rootEl, nowMsOpt)` 返回改写计数（测试可注入 root 与 nowMs）；`50-session-core.js` 的 `treasureServerNowMsOf()` 按 `cc.CommonData.Instance` → `cc.CommonData.instance` → `cc.CommonData` → `sysExportOfTop('CommonData')`（`50-session-core.js:1048` / `:1061`）取服务器毫秒，10 位秒值 ×1000 归一（`serverNowMsFromHolder`，`50-session-core.js:1023`）；三件套经 `53-session-launch-sweep.js:1572-1576` 暴露成 `_treasureRemainSecOf` / `_treasureServerNowMsOf` / `_treasureNowMsOf`。`ui.treasure-remain-tick` 与 `ui.panel-refresh` 同处 `63-ui-candidates.js` 只注册一次（`inject` 只跑一次），多次渲染候选面板不重复注册。

**验收（规格 §8 AC-68～AC-70；落点 `tests/test-treasure-wheel.mjs` T20 / T20b / T21 三组）**：服务器时钟四档回退链与 10 位秒值换算；`ceil` 口径（剩 1.4s → 2s）；只有 `time` 行带 `data-sgbh-treasure-remain="1"` 与 `data-finish-ms`，`claim` / `over` 不带；服务器时钟读不到时回退本地 `Date.now()` 且不抛错；tick 任务 `level === 'L'`、`intervalMs === 1000`、只注册 1 个；脚本时钟推进 1s 只改写 1 个节点文本（不改 DOM 结构）；过点写「已到期」且不再反复改写；面板关闭、无节点、`data-finish-ms` 缺失 / 非法四种情况都不写 DOM。

### 5.9 已定：马车候选不设数量上限（用户后续决定，0.2.118，覆盖 §5.6 O-3 的 5 条上限）

**依据（用户后续决定，2026-12-24，0.2.118）**：马车候选**不做数量限制，发现到的都显示**。本节只覆盖 §5.6 O-3 的数量口径（「排序取前 5（`topN`）」「已显示数 = `min(caravanTotal, topN)`（≤5）」），不改 O-3 的其余部分（列出全部品质、排序顺序、金色 / 传奇只认 `quality === 5`、只对金色发详情请求、旧条目仅在检查确认无效后清除），也不改界面结构、钩子与发包边界。落点：本文件 §2.2 / §6，规格侧见 `docs/panel-ia-and-config-io-spec.md` §5.7 / §9。

| 编号 | 项 | 决定 | 覆盖 / 影响 |
|---|---|---|---|
| C-1 | 马车候选数量上限 | **全部显示、不截断、不再受 `topN` 限制**：`PanelQueries.computeCaravanTop5()` **保留函数名作历史兼容**（改名不在本轮范围），返回**全部传奇候选**；排序不变（`qualitySource === 'proto'` 优先 → `quality` 降序 → `reward` 降序 → `lastSeen` 降序）；不再按 TTL 自动剔除，仅在检查确认无效后清除；金色 / 传奇仍只认 `quality === 5`，仍只对金色发详情请求；`runtime.boardCounts.caravanTotal` = 传奇筛选后的全部候选数，区段头「马车候选 (N)」的 N = **已显示条数 = `caravanTotal`**（渲染处取清单长度）；旧配置 **`caravan.topN` 移除并忽略**（旧存档带 `topN` 不生效、也不写回）；日志 `caravan/candidates` 写 `total` / `listed`（两者相等）、`limitedByTopN: false`，**不再输出 `topN` 字段** —— `items`（前 8 条明细）只是**日志样例**，与清单显示条数无关（`samplePaths` 与 `caravan/verify` 摘要日志已于 2026-12-28 删除） | 覆盖 §5.6 O-3 的「取前 5（`topN`）」「已显示数 = `min(caravanTotal, topN)`（≤5）」；**无新钩子**（§6 计数当时为 22，0.2.118 调度详情轮后为 24（见 §4.3））、不改 DOM 结构 / 锚点 / 排序 / 会话与发包 |

**实现口径（developer，留档）**：

1. `userscript/src/23-panel-queries.js` 的 `computeCaravanTop5(fromSession)` 不再按 TTL 剔除，只做确认无效清理 + 排序，不再 slice（`var top = entries`），`runtime.boardCounts.caravanTotal = entries.length`，`runtime.candidatesStore.caravan = top`；`31-caravan.js` / `53-session-launch-sweep.js` 的调用点沿用原函数名。
2. `userscript/src/11-config.js`：`normalizeConfig()`（顶层）与 `normalizeProfile()`（档案）对 `caravan` 只认 `enabled`，旧 `caravan.topN` 读不到、不写回；`defaultConfig()` / `defaultProfile()` 的 `caravan` 只剩 `{ enabled: false }`。
3. 日志 `caravan/candidates` 字段：`total` / `listed` / `limitedByTopN: false`（无 `topN`）；`items` 只取前 8 条作为日志样例。`caravan/verify` 摘要日志已删（摘要字段重复；`samplePaths`（候选节点 path 样例）随日志一并删除）。

**验收（落点 `tests/test-caravan.mjs` 的 E1 / E2 / E3 组与 `tests/test-config-io.mjs` 的 B7b；断言数以 `docs/dev-notes.md` §6 为准，不在本文件写死）**：12 条候选（远超旧 `topN=5`）时 `computeCaravanTop5()` 全部返回、清单渲染 12 张卡、区段头写 `马车候选 (12)`；只 1 条时计数为 1 且不截断；旧存档里 `caravan.topN = 5` 存在但**不生效**（仍返回 12 条），且归一化 / 导入合并后配置里不再出现 `caravan.topN`；`caravan/candidates` 日志 `listed === total`、`limitedByTopN === false`、无 `topN` 字段。

**本轮只补文档**：本轮只改 `docs/panel-ia-design.md` 与 `docs/panel-ia-and-config-io-spec.md`，未改任何 `.js`、`tests/` 与版本号；上述实现与断言已在该轮工作树中。

**口径对照（`docs/feature-spec.md`，本轮不改该文件）**：同轮已按同一口径更新 —— §2.2.1「计数来源」写「马车区段取候选缓存的全量长度…已显示数 = 全部 = `caravanTotal`」、§3.5「过期与排序（不截断）」写「全量返回、不设数量上限、不截断」并记 `computeCaravanTop5` 函数名只为兼容、§2.2 / §3.12 写旧 `caravan.topN` 在归一化时丢弃（决策代号 **CARAVAN-ALL**，覆盖 CARAVAN-LIST 的「TTL 后取 topN（默认 5）」）。本文件与规格文件的现行口径与此一致。

### 5.10 已定：调度任务详情折叠调试区（0.2.118，用户要求 ②）

**依据（用户要求，0.2.118）**：调试页的「调试」分区已有「定时任务」（`data-sgbh-debug-body`）与「调度队列」一行汇总，但看不到每个 Scheduler 任务的明细（谁在 urgent、还剩多少 deadline、跑了多少次、有没有顺延 / 超限 / 熔断）。要求在该区加一块**默认折叠的「调度任务详情」**，点开才逐条列任务；折叠时不占版面、不做无谓的 DOM 工作。判定见下表，落点：本文件 §2.5 / §6，规格侧 `docs/panel-ia-and-config-io-spec.md` §2.3 / §2.4 / §4.3 / §7 / §8（AC-71～AC-73）/ §9。

| 编号 | 项 | 决定 | 影响 |
|---|---|---|---|
| D-1 | **调度任务详情折叠区** | 调试页的「调试」分区、紧跟 `data-sgbh-debug-body`（定时任务块）之后、「当前状态」子标题之前，新增一块折叠项：标题行 `data-sgbh-debug-sched-toggle="1"`（`div`，沿用二级子标题 class + `cursor-pointer`，`role=button`、`tabindex=0`、`aria-expanded`）带 `▸/▾` 箭头与计数；body `data-sgbh-debug-sched-body="1"`（`div`，默认 `display:none`，展开 `display:block` + `max-height:220px; overflow-y:auto`）。**默认折叠**（`_schedExpanded = false`）；标题 `▸ 调度任务详情（N）`，有 urgent 时 `▸ 调度任务详情（N · urgent M）`，展开换 `▾`；N = `Scheduler.list().length`、M = `Scheduler.list()` 里 `urgent === true` 的条数（等价于 `Scheduler.stats().urgentCount`，实现取自 `list()`）。展开后**每个任务一行两列**（id 列 `w-36` + 详情列，复用两列行样式 `_schedRow`），一行一任务、顺序 = `Scheduler.list()` 注册顺序；**无任务时展开只见一行 `—  当前没有调度任务`** | 钩子 **+2**（计数 22 → **24**）；不改 `logbox` 最后子节点、不改 `debug-*` 既有钩子；不改日志框高度口径 |
| D-2 | **定时任务块行文案（同轮调度层变更的界面落点）** | `data-sgbh-debug-body` 的「调度队列」汇总行写 `任务 N · urgent M · 运行 R · 错误 E · 延迟 L`（`Scheduler.stats()` 的 `tasks` 数 / `urgentCount` / `totals.runs` / `totals.errors` / `totals.late`）；「宝藏自动任务」一行按窗口三态写 `窗口内 · H/urgent 待发（到点对齐）` / `兜底观察 · 15000ms（L）` / `空闲`（`treasure.auto-task` 在 → 窗口内；否则 `treasure.auto-watch` 在 → 兜底观察；都不在 → 空闲） | 无新钩子、不改行数与行序；只是既有两行的取值口径 |

**交互（D-1）**：

- 点标题行切换展开 / 折叠（`click`）；标题可聚焦（`tabindex=0`），`keydown` 的 `Enter` / `' '`（含 `Spacebar`）与 click 等效并 `preventDefault`（避免空格滚页）。
- 展开即渲染最新（同一个同步调用里刷标题与行）；折叠再展开之间新注册的任务，展开后立刻出现在行里。
- 折叠态**不构建、不更新任务行**：`refreshDebugView()` 每 2s 一拍，折叠时只写标题 `textContent` 与 `aria-expanded`，不拼详情串、不碰 body 的子节点；既有行节点**既不清空也不刷新**（保留上次展开的文本，不重建 DOM）。展开态行按内容签名增量同步（`id + 详情串` 变了才改节点文本，节点复用，不整块重建）。
- 展开 / 折叠**跨刷新保持**：状态记在闭包 `_schedExpanded` 里，2s 的 `refreshDebugView()` 不会把用户展开的面板折回去，也不会把折叠的面板展开。
- **空态**：`Scheduler.list().length === 0` 时标题仍可展开（计数 `调度任务详情（0）`），body 只建一行、文本 `当前没有调度任务`（用 `—` 占 id 列）。
- 折叠项是**视图态**：不落盘、不进 `config` / envelope、无新配置键、不写任何新日志。

**展开后的字段口径（每任务一行，按源码顺序，段间分隔符 ` · `，`_schedDetailOf`）**：

1. **恒有段**（顺序固定）：`level/priority`（如 `L/P3`、`H/P1`，缺值写 `—`）→ `场景 {scenario}`（缺省 `other`）→ `deadline 剩余 {x}` / `deadline 超期 {x}` / `deadline —` → `周期 {x}` → `下次 +{x}` / `下次 已过期 {x}` / `下次 —` → `运行中` / `已停止`（`enabled`）→ `runs N` → `errors N` → `avg {x} / max {x}` → `slow N` → `顺延 N`（`deferred`）→ `超限 N`（`capped`）。`顺延` 与 `超限` **始终显示**（便于对照 `stats()`，为 0 也写）。
2. **条件段**（非 0 / 成立才出现，且位置固定在各自字段之后）：`urgent`（`urgent === true`，紧跟 `场景` 之后）→ `once`（一次性任务，紧跟启停之后）→ `跳过 N`（`skipped`）→ `late N` → `urgent×N`（`urgentRuns`）→ `熔断 {剩余}`（`breakerUntil > now`，按剩余时长格式化）→ `上次 HH:MM:SS`（`lastRunAt`，本地时:分:秒两位补零）→ `错 {lastError 前 80 字}`。
3. **时长格式**（`_schedMs`，求短不求全）：`< 1s` 写整数 `ms`（`0ms`～`999ms`）；`< 60s` 写一位小数的 `s`（`1.5s`、`59.9s`）；`≥ 60s` 写整数分钟 `m`（`2m`）；负数或非有限数写 `—`（不出现 `NaN` / `undefined` / `-1`）。
4. **数字来源**：`Scheduler.list()` 的 23 字段（`id / scenario / level / priority / urgent / deadlineAt / intervalMs / nextDue / enabled / once / runs / errors / lastRunAt / lastError / avgMs / maxMs / slow / deferred / capped / urgentRuns / skipped / late / breakerUntil`），不回查 `stats()`，不新增字段。
5. 相对量（`deadline` 剩余、`下次`、`熔断` 剩余）按渲染时刻的 `Date.now()` 算，因此详情串每拍可能变化 —— 这正是展开态按签名重写节点文本的原因。

**约束**：`64-ui-log-debug.js` 内**无 `innerHTML`**、**无 `querySelector` / `querySelectorAll`**（沿用建节点 + 属性写法，安全扫描与热路径限制）；不写新日志；不改 `Scheduler` 公开接口；旧钩子 `data-sgbh-debug-section-toggle` 仍然不存在（§5.3 / AC-59）；`data-sgbh-logbox` 仍是调试页最后一个子元素。

**验收（规格 §8 AC-71～AC-73；落点 `tests/test-core-ui.mjs` 的 `U-S` 组 U-S1 ～ U-S45，不写死总数）**：

- 默认折叠：`data-sgbh-debug-sched-toggle` / `data-sgbh-debug-sched-body` 各恰 1 个，body `display === 'none'` 且 `children.length === 0`；标题 `/^▸/` 且含 `调度任务详情（`，`aria-expanded === 'false'`，`role === 'button'`、`tabindex === '0'`。
- 文档序：`data-sgbh-debug-body` → 紧接 toggle → 紧接 sched-body → 「当前状态」子标题 → … → `data-sgbh-logbox` 仍是最后一个子元素；`data-sgbh-debug-section-toggle` 仍 0 个。
- 计数：折叠态 2s 刷新后标题含 `调度任务详情（{Scheduler.list().length}`，有 urgent 时含 `urgent {M}`；仍 `display === 'none'`、仍未建行。
- 展开与字段：click 后 `display === 'block'`、`aria-expanded === 'true'`、标题 `/^▾/`；行数 = `Scheduler.list().length`；详情以 `level/priority` 开头、含 `场景` / `周期` / `下次` / 启停 / `runs` / `errors` / `avg` `max` `slow` / `顺延` `超限`；urgent 行带 `urgent` 与 `deadline 剩余`；无 deadline 的任务写 `deadline —`。
- 刷新保持与节点复用：再跑一次 `refreshDebugView()` 后仍展开、行数不变、首行节点仍是同一节点对象。
- 折叠不重建：再点标题折叠后 `display === 'none'`、`aria-expanded === 'false'`、既有行数与文本逐字不变；折叠期间新增任务 → 标题计数 +1、行数不变；再次展开 → 新任务出现在行里、行数 = 新长度。
- 键盘：`keydown Enter` 展开、`keydown ' '` 折叠，与 click 等效。
- 空态：清空任务后标题计数 `调度任务详情（0`，仍可展开，body 恰 1 行且含 `当前没有调度任务`。
- 实现约束：源码无 `innerHTML` / `querySelector`，含两个新钩子字面量。

**同轮调度层变更（非界面 IA，登记不改本文件的页面结构）**：`14-scheduler.js` 为任务引入 `scenario`（固定次序 `rally → treasure → mobcamp → quickgather → session → ui → maintenance → discovery → identity → other`）与 `priority`（`P0…P4`），urgent 任务间按 `deadlineAt` 升序（EDF）+ `scenario` 固定次序排序、普通任务仍按级别 / 到期走；`treasure.auto-task` 只在到期前 **30s** 窗口内 arm 成 `H / urgent`（`TREASURE_URGENT_WINDOW_MS`），窗口外只留 `treasure.auto-watch`（`L / 15000ms` 兜底观察）；`rally.session-tick` 只在 `rallyJoinWindow` 成立时才是 `urgent`（否则 M 普通节拍）；界面补偿重渲染 `ui.list-flush` 降为 `L`（`scenario: ui`）。这些是调度待遇与排序规则，不改本文件的信息架构；对本文件的可见影响只有 D-2 那两行调试区文案。调度口径落 `docs/feature-spec.md` 调度章节与 `docs/product/decisions/`。

**本轮只补文档**：本轮只改 `docs/panel-ia-design.md` 与 `docs/panel-ia-and-config-io-spec.md`，未改任何 `.js`、`tests/`、版本号，不 commit / push；上述实现与断言（`tests/test-core-ui.mjs` 的 `U-S` 组）已在当前工作树。

### 5.11 已定：调试页「当前状态」新增「今日宝藏操作」行（0.2.118，用户要求）——— **已作废（被 §5.12 TREASURE-HISTORY 取代）**

> **已作废（0.2.119，用户 2026-12-24 明确要求）**：本节的 D-3（在调试页「当前状态」追加第 7 行「今日宝藏操作」）**整项作废**，被 §5.12 的 **TREASURE-HISTORY**（记录搬到宝藏页的「宝藏历史记录」区）**取代**。调试页已删掉这一行，`data-sgbh-debug-state` 回到 **6 行**；记录不再出现在调试页。规格侧对应的 **AC-74 一并作废**（`docs/panel-ia-and-config-io-spec.md` §8.3），改由 **AC-75 / AC-76** 承担。本节原文（含行文本模板、计数与词表口径、`sgbh_treasure_ops_v1` 当天流水的说明）**保留为当批决策留档，不再是现行 UI 口径**；现行口径只看 §2.2 / §5.12。当天流水键 `sgbh_treasure_ops_v1` 仍保留在内部（不再有界面读它），新的历史键是 `sgbh_treasure_ops_history_v1`（见 §5.12）。

**依据（用户需求原话，已被上条覆盖）**：「宝藏的帮助和抢劫记录能不能保存当天的操作记录」。判定见下表，落点：本文件 §2.5 / §3 / §6，规格侧 `docs/panel-ia-and-config-io-spec.md` §2.4 / §3.5 / §6 / §7 / §8.3（AC-74）/ §9。

| 编号 | 项 | 决定 | 影响 |
|---|---|---|---|
| D-3 | **今日宝藏操作行** | 调试页「调试」分区「当前状态」表（`data-sgbh-debug-state`）在原 6 行之后追加第 7 行 `['今日宝藏操作', 摘要]`；摘要取 `AntiqueProto.treasureDailyOpsSummary()`（`13-treasure-antique.js` 实现、`30-antique-chat.js` 导出）的当天汇总，按「成功 / 待定 / 失败」逐动作计数 + 「最近」一条；无记录逐字「暂无」；**不新增 `data-sgbh-*` 钩子**；只显示 idMask | 表内行数 6 → 7；钩子清单计数**仍 24**（本行无属性、复用既有容器 `data-sgbh-debug-state` 与既有 `_dbgSync`）；不改 `logbox` 最后子节点、不改其它 6 行、不发包、不写配置、不写新日志 |

**行文本模板（逐字，段间 ` · `）**：

- **空态**（当天当前档案没有 help / rob 记录）：`暂无`。
- **有记录**：`帮助 成功 {n} / 待定 {n} / 失败 {n} · 抢劫 成功 {n} / 待定 {n} / 失败 {n} · 最近 {HH:MM:SS} {帮助|抢劫} {idMask} {成功|待定|失败}`。
- **示例**：`帮助 成功 1 / 待定 1 / 失败 0 · 抢劫 成功 0 / 待定 0 / 失败 1 · 最近 19:07:52 抢劫 380***102 失败`。

**计数与词表口径**（流水状态来自 13/30 已落盘的那条记录）：

- `成功` = 回包 `code === 0`（记录 `result: 'ok'`）；`待定` = 已发出、尚未回包（`result: 'sent'`）；`失败` = 回包 `code !== 0`（`result: 'failed'`）或发送调用抛错（同一条 `sent` 就地改判 `failed`，不新增记录）。
- 动作词固定两个：`帮助`（help）/ `抢劫`（rob）；结果词固定三档 `成功 / 待定 / 失败`。只有 help 与 rob 入流水，`reward`（领取）不记 —— 不会出现第三种动作，也不进计数。
- `最近` = 汇总 `last[0]`（最近一条）：时间 `HH:MM:SS`（与流水 `at` 同一套固定 UTC+8 本地时刻口径）+ 动作词 + **掩码 id** + 结果词。
- **持久化**：key `sgbh_treasure_ops_v1`，按「档案 + 本地日」分桶（`{ version: 1, entries: { [profileId]: { date, ops } } }`）；跨重载当天记录仍在；跨本地日第一次读写即清空旧日（只留空壳）；换档案只看自己那一桶；每天最多留最近 **200** 条明细（超出截掉最旧；UI 只显示汇总 + 最近一条）；档案 id 读不到时落固定兜底桶 `_`，两个账号不混账。该键是**用户数据、不是配置**：不进 `runtime.config`、不进配置 envelope、导入不写、导出不读（规格 §3.5 / §6）。

**刷新与呈现**：

- 复用「当前状态」表既有那只 2s 同步（`refreshDebugView()` → `_dbgSync(debugStateBody, 'state', …)`）：文本签名不变就不写 DOM，**只改文本、不重建表**，第 7 行节点跨刷新复用；既有 6 行文案不受影响。
- 行样式与既有行同款（`_dbgRow`：标签列 `w-28` + 值列两列结构），**不带任何 `data-sgbh-*` 属性**（本行不是钩子）。
- 读取异常（汇总函数不可用 / 抛错）时该行回落「暂无」，只记一条被吞掉的 WARN，不影响其它行与表结构。
- 空态 / 跨天 / 换档案后都写「暂无」；跨天第一次读写之后当天重新计数。
- **隐私**：行里只出现掩码 id（如 `380***102`）；不显示完整角色 id、不显示目标名（流水记录里虽有 `target`，UI 不显示）。

**约束**：本行是只读视图 —— 不发包、不写配置、不在本行落盘、不写新日志、不改 `Scheduler` 任务、不改 `data-sgbh-debug-state` 既有钩子名；`64-ui-log-debug.js` 内仍无 `innerHTML` / `querySelector`。

**验收（规格 §8.3 AC-74；落点 `tests/test-core-ui.mjs` 的 `U-T` 组，存储侧语义落点 `tests/test-treasure-wheel.mjs` 的 `T27` 组；条数以 `docs/dev-notes.md` §6 当次表为准，不在本文件写死）**：

- 行存在与位置：`[data-sgbh-debug-state]` 的子节点标签序列 `锁定,登录档案,查找会话,已扫描格,地图登记,运行环境,今日宝藏操作`（原 6 行顺序不变，共 7 行）。
- 空态：当天没有 help / rob 记录时值文本逐字 `暂无`。
- 摘要文案：发 help + rob（未回包）→ 含 `帮助 成功 0 / 待定 1 / 失败 0`、`抢劫 成功 0 / 待定 1 / 失败 0`、`最近 HH:MM:SS 抢劫 380***102 待定`；回包 `code=0` / `code!=0` 后分别变「成功 1」「失败 1」，`最近` 段随之改判；再发一条 help → `帮助 成功 1 / 待定 1 / 失败 0` 且「最近」切到新那条。
- 隐私：值文本里不出现完整 id、不出现目标名。
- 无新钩子：该行 `attrs` 为空（沿用 `_dbgRow`）、行数仍 7、行节点对象跨刷新复用。
- 存储侧（T27 组）：per profile 隔离、跨重载仍在、跨天清空、每天上限 200（超出截最旧）、`reward` 不入流水、锁定 / 缺 id / 未知 action 不记账、存储读写抛错不影响发包。

**本轮只补文档**：本轮只改 `docs/panel-ia-design.md` 与 `docs/panel-ia-and-config-io-spec.md`，未改任何 `.js`、`tests/`、版本号与其它文档（不 commit / push）；上述实现（`13-treasure-antique.js` / `30-antique-chat.js` / `64-ui-log-debug.js`）与断言（`tests/test-core-ui.mjs` 的 `U-T` 组、`tests/test-treasure-wheel.mjs` 的 `T27` 组）已在当前工作树。

### 5.12 已定：TREASURE-HISTORY —— 宝藏页「宝藏历史记录」区（0.2.119，用户要求；覆盖 §5.11 D-3）

**依据（用户要求，截图反馈 2026-12-24）**：用户截图圈出调试页的「集结自动加入清单 (7)」，原话「**这个不需要，需要的是宝藏的历史记录，放到宝藏的面板中**」。两条决定同批落地：① 调试页删掉「集结自动加入清单」整块（同时把上一轮加的「今日宝藏操作」行一并撤掉，调试页只留调试该看的状态）；② 宝藏的帮助 / 抢劫历史记录做成宝藏页自己的区块，而不是挤在调试页。判定见下表，落点：本文件 §2.2 / §2.5 / §3 / §6，规格侧 `docs/panel-ia-and-config-io-spec.md` §2.3 / §2.4 / §2.9 / §3.5 / §6 / §7 / §8.4（AC-75 / AC-76）/ §9。

| 编号 | 项 | 决定 | 影响 |
|---|---|---|---|
| D-4 | **宝藏历史记录区（宝藏页）** | `renderCandidatesPanel` 在「宝藏候选」区段之后追加第二个区段 `data-sgbh-board-section="treasure-history"`：标题 `宝藏历史记录 (N)`（N = 当前档案历史**全量**条数）、tail `成功 X · 失败 Y · 待定 Z`（全量统计；超过 100 条时追加 ` · 显示最近 100 / 共 N`）、空态 `暂无宝藏历史记录。`、列表最多**最近 100 条**倒序、每行 **`data-sgbh-treasure-history-row="1"`**、行文本五段 `YYYY-MM-DD HH:MM:SS · 帮助\|抢劫 · 目标名 · idMask · 成功\|待定\|失败`、结果色只包结果字（成功 `#34d399` / 失败 `#f87171` / 待定 `#fbbf24`）、行**只读无按钮**、**只掩码**、`esc` 转义 | 钩子 **+1**（§6 计数 24 → **25**，唯一新增 `treasure-history-row`）；不改调试页结构（那两处已随同批删除，见 §2.5「已移除」）；不改宝藏候选区、品级筛选、倒计时；不发包、不写配置、不写新日志 |
| D-4a | **同批删除（调试页两处）** | 「集结自动加入清单」整块（`data-sgbh-debug-al-title` / `data-sgbh-debug-al-list`、`_alRows`、`_dbgSigs.al` / `_dbgRows.al`、`rallyAutoJoinListExport` 读取）与「今日宝藏操作」行（原 §5.11 D-3 第 7 行、`_treasureOpsRowText` / `treasureDailyOpsSummary` 在调试页的调用）一并删除；`data-sgbh-debug-state` 回到 **6 行** | 两枚 `debug-al-*` 从未在 §6 的 24 枚计数内（既有未登记节点），删除不改变计数；`logbox` 仍是调试页最后一个子节点；AC-74 作废 |

**区块结构与文案（逐字）**：

- **位置**：宝藏页 `[data-sgbh-map-list-pane="treasure"]` 内的 `data-sgbh-map-tre-list` 里、「宝藏候选」区段的 `</div>` 之后（同一个渲染串里追加，不新建容器）。**只在宝藏页出现**，调试页不再有任何宝藏流水内容。
- **区段头**：沿用既有 `sectionOpenHtml('treasure-history')` + `sectionHeadHtml('宝藏历史记录', 全量条数, tail)` —— 标题 `data-sgbh-section-title="宝藏历史记录"` 文案 `宝藏历史记录 (12)`；tail `data-sgbh-section-tail="宝藏历史记录"` 文案 `成功 7 · 失败 3 · 待定 2`，条数 > 100 时变 `成功 … · 失败 … · 待定 … · 显示最近 100 / 共 107`。（`board-section` / `section-title` / `section-tail` / `board-empty` 四个属性是候选区**早已在用**的属性，不属本轮新增、不进 §6 新增计数。）
- **空态**：`data-sgbh-board-empty="treasure-history"`，逐字 `暂无宝藏历史记录。`（带句号；与候选区空态同为 12px 弱化一行）。
- **列表行**（`data-sgbh-treasure-history-row="1"`，`div`，文本按 ` · ` 连接）：① `{date} {time}`，即 `YYYY-MM-DD HH:MM:SS`（缺值写 `—`）→ ② 动作词 `帮助` / `抢劫` → ③ 目标名（有才写；持久化时已截到 **24 字**）→ ④ 掩码 id（`380***102`）→ ⑤ 结果词 `成功` / `失败` / `待定`。行样式 `font-size:12px;color:#94a3b8;border-bottom:1px solid #1e293b;padding:4px 0;overflow-wrap:anywhere;` —— 与候选卡同一套深色/描边语言，行分隔用 `#1e293b`（与卡描边同色），窄屏长目标名换行不撑破。
- **颜色**：只给最后那三个结果字上色（`<span style="color:…">`）—— 成功 `#34d399`、失败 `#f87171`、待定 `#fbbf24`；不整行染色、不给动作词或掩码上色。
- **条数**：最多渲染 **100** 行（`slice(0, 100)`，倒序最新在前）；标题计数与 tail 统计用 **全量**，只有列表截断；> 100 时 tail 追加 `显示最近 100 / 共 {N}`，让「为什么只看到 100 条」在界面上有答案。
- **只读**：行内**无按钮、不跳格、无点击**（历史是回看，不是操作入口）；「跳坐标 / 标记 / 删除」仍只在候选卡上有。
- **隐私**：只落 / 只显示掩码 id 与截断后的目标名，**绝不输出完整角色 id**；所有字段经 `esc` 转义。

**数据与持久化（用户数据，不是配置）**：

- 新键 **`sgbh_treasure_ops_history_v1`**（`13-treasure-antique.js`），结构与当天流水分开：`{ version: 1, entries: { [profileKey]: [record, …] } }`；**per profile 分桶**、**跨本地日不清**（与当天流水 `sgbh_treasure_ops_v1` 的「跨天清旧日」不同）、**每档案最多 300 条**（超出截最旧）、只记 `help` / `rob`（`reward` 不记）、只落掩码、`target` 截 24 字；record 字段 `date / at / time / action / idMask / target / x / y / gridX / gridY / fromSaved / savedVia / result (sent|ok|failed) / code / err`。
- `autoSend` 发出去即记 `sent`、`handlePitReply` 回包后就地改判 `ok` / `failed`（**不新增行**，重复回包不新增）。
- 该键**不进 `runtime.config`、不进配置 envelope、导出不读、导入不写**（规格 §3.5 / §6）。
- 旧的当天流水键 `sgbh_treasure_ops_v1` 与它那套当日 summary API（`treasureDailyOpsOf` / `treasureDailyOpsSummary`）**仍保留在内部**，但**不再有任何界面读它**（原调试行已删）。

**刷新**：流水写成功后调 `refreshTreasureOpsPanel(reason)` → 宝藏页重渲染，历史区跟着更新（`autoSend` 的 `reason: 'send'`、`handlePitReply` 的 `reason: 'reply'`）；函数带**重入保护**（渲染中又触发 `autoSend` 不会递归），面板未装（测试 / 未注入）时静默跳过；历史区因此不是一次性快照。

**约束**：不改宝藏候选区 / 品级筛选 / 倒计时 tick / 马车区；不改调试页的 6 行结构与 `logbox` 最后子节点；不发包、不写配置、不写新日志、无 `innerHTML` / `querySelector` 新增（沿用建串 + `esc`）。

**验收（规格 §8.4 AC-75 / AC-76；落点 `tests/test-core-ui.mjs` 的 `U-TH` 组、`tests/test-treasure-wheel.mjs` 的 `T28` 组；条数以 `docs/dev-notes.md` §6 当次表为准，不在本文件写死）**：

- 区块与空态：`data-sgbh-board-section="treasure-history"` 存在且**在「宝藏候选」区段之后**；无记录时标题 `宝藏历史记录 (0)`、tail `成功 0 · 失败 0 · 待定 0`、空态 `暂无宝藏历史记录。`、0 行历史行。
- 行格式与顺序：发 2 条（一条 `rob` 待定、一条 `help` 待定）后渲染 2 行 —— 首行是**最新**那条（倒序：`抢劫` / 掩码 `380***202` / `待定`），第二行 `帮助` / 目标名 `盟友甲` / 掩码 `380***201`；行内含 `YYYY-MM-DD HH:MM:SS`；结果字带对应颜色 span。
- 刷新：记录后**未手动重渲染**即看到历史区计数变 2（`autoSend` 触发刷新）；回包后仍 2 行（就地改判、不新增），tail 变 `成功 1 · 失败 1 · 待定 0`，两行结果词分别改判「成功」/「失败」；再回包一条后 tail 继续更新。
- 隐私：整段 HTML 不含完整 id，不含超出 24 字的长目标名原文。
- 只读：每行内无 `button`、无 `data-sgbh-treasure-goto` / `-markrob` / `-delete`。
- 上限与全量统计：107 条历史时标题 `宝藏历史记录 (107)`、只渲染 100 行、tail 含 `显示最近 100 / 共 107` 且统计按全量（`成功 1 · 失败 1 · 待定 105`）。
- 唯一新钩子：历史区只用既有 `board-section` / `section-title` / `section-tail` / `board-empty` 与**一枚新钩子** `data-sgbh-treasure-history-row`；候选区与马车区不受影响（`caravan` 区段无 `treasure-history` 字样）。
- 存储侧（T28 组）：初始不落盘、`sent` 落一条（含 `date` = 本地日）、回包就地改判不新增、发送抛错改判 `failed`（带 `err`、`code: null`）、跨天历史不清而当天流水清、跨档案隔离（含 `_` 兜底桶）、每档案上限 300、只掩码不入完整 id、`target` 截 24 字、旧 `sgbh_treasure_ops_v1` 当天流水口径不变。

**本轮只补文档**：本轮只改 `docs/panel-ia-design.md` 与 `docs/panel-ia-and-config-io-spec.md`，未改任何 `.js`、`tests/`、版本号与其它文档（不 commit / push）；上述实现（`23-panel-queries.js` 的历史区、`13-treasure-antique.js` 的 `sgbh_treasure_ops_history_v1`、`30-antique-chat.js` 的刷新入口、`64-ui-log-debug.js` 的两处删除）与断言（`tests/test-core-ui.mjs` 的 `U-TH` / `U-T` 组、`tests/test-treasure-wheel.mjs` 的 `T28` 组）已在当前工作树。

### 5.13 已定：顶层页签「日志」改名「调试」（0.2.119，用户要求）

**依据（用户 2026-12-24 要求）**：用户原话「把『日志』页改名为『调试』」。这一页自 0.2.114 起就是**日志 + 调试分区**的合并页（§2.5），页签上写「日志」而页内大半是调试信息，名字只说了页里的一小半。改名**只改页签按钮文案**，不动页的 id、不动 DOM、不动钩子、不动页内的日志对象术语。

| 编号 | 项 | 决定 | 影响 |
|---|---|---|---|
| L-1 | **第 6 枚页签文案** | `60-ui-frame.js:539` `tabButton('日志','logs')` → `tabButton('调试','logs')`。用户可见的 6 枚页签为 `总览 · 马车 · 宝藏 · 集结 · 设置 · 调试` | 只改按钮 `textContent`；**页 id 仍 `logs`**，切页别名 `debug` 与兼容属性 `data-sgbh-tab-page-legacy="debug"` 不变（§2.2）；§1 名单、§2.5 标题与线框、§3 状态矩阵行、§6 钩子表「所在页」列同步改为「调试」 |
| L-2 | **日志内容对象术语保留** | 「日志卡」「日志等级」「日志筛选」「导出日志」「清空日志」「日志框 `data-sgbh-logbox`」「日志缓冲区」「日志级别 / 日志记录」等**全部不改名**；分区标题「调试」、子标题「定时任务」「当前状态」、「调度任务详情」折叠项也不变 | 页面是「调试页」，页里的日志还是「日志」—— 改名不波及措辞、不改 DOM 顺序（§2.5 DOM 序一行不动）、不改钩子计数（§6 仍 25） |
| L-3 | **验收断言同步** | `tests/test-core-ui.mjs` 的 `U-A2` 页签文案断言改为 `总览,马车,宝藏,集结,设置,调试`（规格 `docs/panel-ia-and-config-io-spec.md` §5.1 AC-02） | 断言只改期望文案；`U-A1`（id 序列 `candidates,…,logs`）、`U-A3`（隐藏 `bind` 壳）与其余页签断言不变 |

**历史与兼容（旧名日志）**：旧显示名「日志」⇒ 0.2.119 改名「调试」；**页 id 仍 `logs`**、`switchTab('debug')` 仍归一化到 `logs`、`data-sgbh-tab-page-legacy="debug"` 仍挂。本文正文里凡引用该页现行称呼的地方一律写「调试页」；「日志」只在两种场合保留 —— ① 页内的日志对象术语（日志框 / 日志筛选 / 导出日志 / 清空日志 / 日志缓冲区 / 写日志）；② 明确标注「旧显示名日志」的历史说明。

**约束**：不改 `.js` 逻辑（只有 `60-ui-frame.js:539` 一处文案，已由 developer 落地）、不改 `tests/` 之外的断言、不改版本号、不新增 / 删除 / 改名任何 `data-sgbh-*` 钩子、不改页内 DOM 结构、不改 `logbox` 最后子节点与高度口径（§5.3）。

**本轮只补文档**：本轮只改 `docs/panel-ia-design.md` 与 `docs/panel-ia-and-config-io-spec.md`，未改任何 `.js`、`tests/`、版本号与其它文档（不 commit / push）；`60-ui-frame.js:539` 的文案改动与 `tests/test-core-ui.mjs` 的 `U-A2` 断言已在当前工作树。

### 5.14 已定：调试页「重算对比」小节（2026-12-25 第二批，用户要求「在调试界面增加显示，核心的信息进行持久化处理」）

| 编号 | 决定 | 落点 |
|---|---|---|
| D-1 | 「调试」分区新增**第三段静态子标题**「重算对比」+ 容器 `data-sgbh-debug-compare`（第 26 枚钩子），位于 `data-sgbh-debug-state` 之后、`data-sgbh-logbox` 之前；日志框仍是页内最后一个子节点 | 规格 §9.1 / AC-22 |
| D-2 | **不折叠、不滚动、不加清空按钮**：行数有上界（3 汇总 + ≤8 kind 明细 + ≤1「其余」= ≤12 行），与「当前状态」6 行同级；清空统计只有 `ServerCompare.reset()` 一个入口 | 规格 §9.4 / AC-37 |
| D-3 | 行工厂与 `_dbgRow` 同结构、标签列放宽到 `w-44`（容 22 字符 kind 名）；行与子节点不挂任何 `data-sgbh-*` 属性；2s `refreshDebugView()` 按内容签名复用节点刷新，数据只经 `ServerCompare.view()` 读内存（不读 storage） | 规格 §9.1 / AC-23～AC-27 |
| D-4 | 排序 `失配降序 → 共降序 → kind 名升序` 取前 8，其余并入「其余」行；kind 行标签截断 ≤22 字符 + `…` | 规格 §9.1 / AC-25 |

**钩子计数**：本批新增 1 枚 → §6 计数 25 → 26（`debug-compare`）。持久化键 `sgbh_compare_stats_v1` 不是 DOM 钩子、不进计数（存档键登记见 `docs/feature-spec.md` §3.12 与规格 §9.3）。决策侧编号 SC-11～SC-16（`docs/product/decisions/2026-12-25-server-compare-decisions.md` §4）。

### 5.15 已定：悬浮球可拖动 + 面板随浮球所在角落弹出（2026-12-25，FAB-DRAG）

**依据（用户原话）**：「sghb那个圆形的图标，能改成可以拖动的么，现在在右下角会挡住游戏本身的按钮」，并在确认问题上选「面板跟着浮球所在角落弹」；位置记忆用 `localStorage`、不随配置导出。

**不改版面结构**：§2 的六页线框、§2.5 调试页 DOM 序、§3 状态矩阵、§4 窄屏降级（320px）全部不动 —— 本批只改**浮球与面板在视口里的落点**，面板自身仍是 `440px / 94vw / 72vh`、圆角 12、`role=dialog`。

**浮球（FAB）**：用户可按住拖动。判拖动按按下位移（欧氏距离）`>= 4px`，未过阈值照常当一次点击（`click` → `togglePanel`）；拖动结束紧跟的那次 `click` 被吞掉，不会误开面板；拖动中 `cursor:grabbing`，hover 背景由 `#sgbh-ui-classes` 里一条 `#sgbh-helper-root .sgbh-fab-dragging:hover{…}` 规则压平（运行态内联背景优先级更高、仍生效）。位置夹在视口内、四边 8px；`resize` 重夹。FAB 尺寸与徽标位置不变（`w-10 h-10`、角标 `-2px` 内缩）。

**面板四角落点**（`W/H` = 视口宽高，`FAB` 左上角 = `x/y`，`FAB` 中心 = `(x+20, y+20)`）：

| 角落（判定） | 面板水平 | 面板垂直 | 视口 1200×800 下的落点 |
|---|---|---|---|
| 右下（`cx >= W/2`、`cy >= H/2`） | 贴右侧 `left = W - 16 - 440` | FAB 上方：`top = y - 12 - 576` | `left:744` / `top:156`（**与现状逐像素一致**） |
| 右上（`cx >= W/2`、`cy < H/2`） | 贴右侧同上 | FAB 下方：`top = y + 40 + 12` | `left:744` / `top:68` |
| 左上（`cx < W/2`、`cy < H/2`） | 贴左侧 `left = 16` | FAB 下方同上 | `left:16` / `top:68` |
| 左下（`cx < W/2`、`cy >= H/2`） | 贴左侧同上 | FAB 上方同上 | `left:16` / `top:156` |

两种锚点都再按 8px 边距夹取（窄屏 320px：左上角 `left:11`、右上角 `left:8`）。面板高 72vh，FAB 落在视口中带时「放到另一侧」必然越界，夹取后面板与 FAB 允许重叠 —— 此时 FAB 提到 `z-index:2` 恒在面板之上可点（不缩面板、不改内部）。重算只在初始化 / 拖动结束 / `resize` / `openPanel` 四处；拖动过程中面板不动，松手后一次到位。

**钩子计数**：本批**不新增、不删除、不改名任何 `data-sgbh-*` 钩子** → §6 计数**仍 26**（第 26 枚仍是 §5.14 D-1 的 `debug-compare`）。**1.0.11 新增 1 枚 `caravan-remain`（马车候选倒计时节点，见上表，不进 D-10 收集面）：计数 26 → 27**；自动执行卡新增 3 枚（`auto-card` / `auto-detail` / `auto-detail-toggle`）：27 → 30。FAB 已由既有属性可定位（自身带 `data-sgbh-fab-running`，子节点带 `data-sgbh-fab-badge`），拖动状态用普通 class `sgbh-fab-dragging`（与 `tw-sgbh` / `sgbh-sw` 同性质，不是钩子）；`runtime.fabPos` / `runtime.fabReflowFn()` / `runtime.refreshFabStateFn()` 是内部导出、`sgbh_fab_pos_v1` 是持久化键（存档键见 `docs/feature-spec.md` §3.12），两者都不进钩子计数。测试基线口径：`tests/test-core-ui.mjs` 的 `HOOK_BASELINE` 实测 **181** 枚 + `data-sgbh-debug-compare` = **182** 枚（旧文写的 193/194 为陈旧数，已按 1.0.10 基线纠正；2026-12-25 复排批删掉 `data-sgbh-login-cache-toggle` / `-summary` 两枚后，基线由 183/184 重定为 181/182），本批一枚不动。

**决策与验收**：`docs/product/decisions/2026-12-25-fab-drag-decisions.md`（FD-01～FD-15）；规格与 AC 见 `docs/fab-drag-spec.md`（AC-FD-01～AC-FD-47）；登记回写 `docs/panel-ia-and-config-io-spec.md` 末段（追加登记）与 `docs/feature-spec.md` §1 / §2.1 / §3.12 / §5。**本轮只补文档**，未改任何 `.js`、`tests/`、版本号（不 commit / push）。

### 5.16 已定：悬浮球视觉（方案 B 双环徽章 + I1 六出冰花，2026-12-25，FAB-VISUAL）

**依据（用户拍板）**：浮球美化采用**方案 B「双环徽章」**底座 + 图标 **I1「六出冰花」**。参数来自 Designer 两轮交付，以预览文件 `/private/tmp/sgbh-fab-icon-preview.html` 为准；预览文件不入仓库，参数已逐项抄录进规格 `docs/fab-drag-spec.md` §9（此后以规格为准）。

**不改版面结构**：§2 的六页线框、§2.5 调试页 DOM 序、§3 状态矩阵、§4 窄屏降级（320px）、§5.15 的拖动与四角落点全部不动 —— 本批只改**浮球自己的外观**（底座、图标、徽标尺寸），面板、页签、日志框与全部 `data-sgbh-*` 钩子一枚不增不删。

**底座（方案 B）**：深色圆盘（`background-color:#0f172a` + `border:1px solid #334155` + 顶部 8% `background-image:linear-gradient`），双环阴影 = 内高光 `inset 0 1px 0 rgba(255,255,255,.10)` + 外切边 `0 0 0 1px rgba(2,6,23,.70)`；四态 —— idle `#0f172a` / hover `#273449` / active `#334155` + `transform:scale(.97)` / running `#0369a1` + `0 0 0 4px rgba(56,189,248,.22)` 光环（hover 扩到 5px）。过渡只用 CSS（`background-color` / `border-color` / `box-shadow` / `color` / `transform`）。**背景一律 `background-color`、渐变只走 `background-image`，不用 `background` 简写**（简写会在 idle 覆盖渐变，并与运行态的内联真源冲突）。

**图标（I1 六出冰花）**：24 viewBox 的 SVG（6 条主枝旋转 0/60/120/180/240/300，每枝 2 条小叉，`stroke:#f1f5f9`、`stroke-width:2.2`、`stroke-linecap:round`），编码成 `data:image/svg+xml` 后挂在**浮球 `::before` 伪元素**上（`content:''`、`position:absolute`、居中、`width/height:22px`、`background-size:22px 22px`、`opacity:.94`）。**不挂元素自身的 `background-image`** —— 运行态 `refreshFabState` 写的内联 `background` 是简写，会把元素自身的 `background-image` 洗成 `none`。图标颜色在 data URI 里写死 `%23f1f5f9`（= idle 字色），不跟着内联 `color` 变，也不用 `currentColor`（data URI 里的 SVG 不继承宿主 `color`）或 `mask-image`。

**徽标与字标**：运行态徽标由 `10px` / `1px` 切边改为 **`11px` / `2px solid #0f172a`**（位置、颜色、显隐逻辑不变，仍须是 `fab.children[0]`）；既有 `sgbh` 文案节点不删，靠 `font-size:0;line-height:0` 隐藏（`fab.textContent` 仍 `'sgbh'`，DOM 零变化）。**不新增 DOM 节点**（`fab.children.length` 仍 1）。

**新增普通 class `sgbh-fab`**：追加到 `fab` 既有 className（`w-10 h-10 rounded-full …` 全部保留），6 条视觉规则写进**既有 `#sgbh-ui-classes`**（不新增 `<style>` 元素），插在既有拖动 hover 抑制规则 `#sgbh-helper-root .sgbh-fab-dragging:hover{…}` **之前** —— 同权重 (1,2,0) 靠源序让抑制规则赢，抑制规则本身逐字不动。新规则**不带 `!important`**（带上的话会压过运行态内联 `#0369a1`）。

**硬边界**：0 新 `data-sgbh-*` 钩子；浮球仍 40×40（`w-10 h-10`）、4px 阈值与 8px 夹取、四角落点与 `sgbh_fab_pos_v1` 全不变；运行态内联色值（`#0369a1` / `#38bdf8` / `#f8fafc`）仍是唯一真源；不给 `#sgbh-helper-root` 加 `transform` / `filter` / `will-change` / `contain`；不读写存储、不写日志、不发包、不新增调度任务；`elc` 给按钮的按压反馈（内联 `filter:brightness(1.25)`）保留不动。

**钩子计数**：本批**不新增、不删除、不改名任何 `data-sgbh-*` 钩子** → §6 计数**仍 26**（第 26 枚仍是 §5.14 D-1 的 `debug-compare`）。`sgbh-fab` 是**普通 class**（与 `sgbh-fab-dragging` / `tw-sgbh` / `sgbh-sw` 同性质），不是钩子；图标走 `::before` 伪元素、字标靠 CSS 隐藏，都不产生 DOM 节点、不进计数。测试基线口径不变：`HOOK_BASELINE` 实测 181 枚 + `data-sgbh-debug-compare` = 182 枚（2026-12-25 复排批由 183/184 重定，见 §5.15）。

**决策与验收**：`docs/product/decisions/2026-12-25-fab-visual-decisions.md`（FV-01～FV-10）；规格与 AC 见 `docs/fab-drag-spec.md` §9（视觉规格）/ §10（AC-FV-01 ～ AC-FV-30），待真机确认补在规格 §8 末两行；登记回写 `docs/panel-ia-and-config-io-spec.md` 末段（追加登记）与 `docs/feature-spec.md` §1 / §2.1 / §5。**本轮只补文档**，未改任何 `.js`、`tests/`、版本号（不 commit / push）。

### 5.17 界面文案清理与实现瘦身（2026-12-25 UI 文案审计，Designer 审核落点）

**来源**：`docs/product/decisions/2026-12-25-ui-copy-audit.md` 之后的设计审核（只做低风险项；**P1-3 内联确认块口径统一待产品拍板，本轮不做**；P1-8 一键采集无确认口径不动）。

**落地的展示层变化（行为、钩子集合、存档键、日志字段、协议口径都不变）：**

| 项 | 落点 | 口径 |
|---|---|---|
| P0-1 | `62-ui-session-map.js` 关注发起人卡展开说明 | 用户可读一句「只读游戏内加星；仅用于吕布集结的匹配与优先级。」——不写本地 Storage 键名与协议字段名（原始细节只在源码注释与日志） |
| P0-2 | `61-ui-settings.js` 集结页「筛选与轮询」卡轮询行 | 可见值 `自适应 400–3000ms（当前 {ms}ms）`（与实际五档 400 / 500 / 800 / 2000 / 3000ms 一致）；初始化占位写 `自适应 400–3000ms（当前 —）`；正常态不再重复 tooltip |
| P1-2 | `63-ui-candidates.js` 流寇 / 山贼营寨等级滑块 | 正常态 `title` 为空（可见文案「等级 x / 最高 y」已写明上限），只有锁定 / 无档案才给原因 |
| P1-4 | `61-ui-settings.js` 滚动步长 | 后缀「px（1–500）」已说明范围，删掉后缀 `title` 与正常态输入 `title`；只保留锁定 / 「请先开启「启用滚轮」」 |
| P1-5 | 卡标题体例 | 「筛选与轮询」「身份绑定」统一到 `TW.cardT`；「配置与总开关」补 `TW.cardT` 标题；删掉集结页顶部的同名页面标题（页内不再重复页签名） |
| P1-6 | `20-discovery-identity.js` 身份卡 | 掩码 ID 只在「角色ID」行出现一次：账号行写 `账号：当前登录` / `账号：未获取到`，档案行写 `档案：跟随当前登录` / `沿用上次登录` / `(未绑定)`；档案数量只在「管理档案」摘要行 `已绑定 N 档` |
| P1-7 | `63-ui-candidates.js` 总览「当前数据」卡 | 摘要行与登录行去掉重复的「· 未运行 / 已锁定」状态段（会话状态由 `cand-head` 承担）；锁定提示仍在 `cand-head` 的锁定行（摘要行已于 1.0.11 删除） |
| P1-9 | `65-ui-config-io.js` 导入结果行 | 不自造红/绿：成功 `TW.meta`、失败 `TW.warn`，靠文案表意 |
| P1-10 | `62-ui-session-map.js` 关注发起人摘要 | 摘要行只写「加星 N 人」（来源分项只走 `data-sgbh-rally-follow-live` / `-storage` 数据钩子与行内来源标签）；空名单用 `TW.empty` + 「暂无加星/关注」 |
| P1-11 | `62-ui-session-map.js` 每日次数 tooltip | 「今日计数（日期）：上限 N / 不限次」；本地 / 官方双账本分项只在 `data-sgbh-rally-daily-local` / `-official` 数据钩子，`title` 单写（不再 `setAttribute` + 属性双写） |
| P2 | 零散 | 集结页合并卡说明「候选页」→「总览」；「最低加成 自动：不设门槛」→「自动：不限」；配置导入切换导入方式时保留已选文件名与其余预览；一键采集等级上限读不到时按默认 7 兜底（滑块恒可用，删掉 `max=1` / 静默禁用分支） |

**空态统一**：DOM 侧空态一律 `TW.empty` + 简短「暂无…」（关注名单、预设队伍）；候选清单类空态（马车 / 宝藏 / 宝藏历史记录）仍在 `23-panel-queries.js` 里以行内样式字符串产出，文案与 `data-sgbh-board-empty` 是既有断言契约（`E3-17` / `U-TH3`），本轮不动。

**实现瘦身（`node userscript/build.mjs --dist` 实测）**：删 12 处零引用符号（`FRAME_DISCOVER_MS`、`ranLevel`、`qgCurrencyOf`、`replySeqOfPending`、`resetTried`、`hasIdentity`、`protoKeptCount`、`AUTO_PENDING_THROTTLE_MS`、`savedAtLastText`、`_tfR` / `_tfOnly` / `_tfLast`）与 4 处空行残留、12 条零引用兜底 CSS 工具类（`self-center` / `w-[104px]` / `p-1` / `px-0.5` / `py-0.5` / `gap-1` / `gap-1.5` / `rounded-2xl` / `text-slate-900` / `text-[#b0bec5]` / `bg-slate-50` / `bg-[#132028]`）、并把 65 导入方式切换的重复预览逻辑收成一条 `pendingName` 传参。

## 6 钩子清单（名称 / 所在页 / 规格引用）

本轮登记 **25** 个（`tabs-row` 与 `config-import-pick` 代码已在用、本轮按 §5 补登记；`net-latency-off` 属**关闭态说明行**，按 0.2.114 UI 验收补登记；**§5.6 O-1 已删除 `quick-gather-enable` / `-confirm` / `-ok` / `-cancel` 四个钩子，计数由 24 降为 20**；**§5.7 G-1 新增 `rally-monitor-head`，计数 20 → 21**；**§5.8 T-1 新增 `treasure-remain`，计数 21 → 22**；**§5.10 D-1 新增 `debug-sched-toggle` / `debug-sched-body`，计数 22 → 24**；**§5.12 D-4 新增 `treasure-history-row`，计数 24 → 25**；既有 `tab-btn`、`cand-head`、`map-car-list`、`map-tre-list`、`logbox`、`debug-*` 等全部保留不改名，见 §2.3 / §2.4）：**当前实际计数为 26 枚**（§5.14 D-1 的 `debug-compare` 为第 26 枚；上句「本轮登记 25 个」是 §5.13 时点的旧数，已被 §5.14 与 §5.15 覆盖；**§5.15 FAB-DRAG 与 §5.16 FAB-VISUAL 都不新增任何钩子，计数仍 26**）；**1.0.11 新增 1 枚 `caravan-remain`（见上表，不进 D-10 收集面），计数 26 → 27**）。

**页签改名不改钩子（0.2.119，§5.13）**：第 6 枚页签文案「日志 → 调试」只改**按钮文本**（`60-ui-frame.js:539`），**没有新增、删除或改名任何 `data-sgbh-*` 钩子** —— 计数仍 **25**，`tabs-row` / `tab-btn` / `tab-page="logs"` / `tab-page-legacy="debug"` / `logbox` / `log-clear` / `debug-*` 全部原样；下表的「所在页」列按新显示名写作**调试**，页面元素与 id 不变。

| 钩子 | 所在页 | 规格引用 |
|---|---|---|
| `tabs-row`（页签行容器，隐藏滚动条的选择器锚点） | 全页（页签行） | §2.6（AC-57） |
| `quick-gather-card` / `-level` / `-level-value` / `-unmined` / `-toggle` / `-state`（**6 枚**；`-enable` / `-confirm` / `-ok` / `-cancel` 已于 §5.6 删除） | 总览 | §4.3（QG-01～QG-18，按 §5.6 O-1 改口径） |
| `config-io-card` / `config-export` / `config-import-pick` / `config-import-file` / `config-import-preview` / `config-import-mode` / `config-import-apply` / `config-import-confirm` / `config-import-confirm-ok` / `config-import-confirm-cancel` / `config-import-result` | 设置 | §3.1（AC-58） |
| ~~`net-latency-off`~~（**已删**，1.0.11：网络延时压缩成一行并入当前数据卡，关闭态改由 `data-sgbh-net-latency` 同一格写「网络延时 已关闭（设置 → 网络延时）」） | — | §2.5、§4.3（AC-21 / AC-22 改判） |
| `rally-monitor-head`（**集结监控卡 header 行**：`flex` / `flex-wrap:wrap` / `align-items:center` / `gap:8px`，恰 3 个子节点 标题「集结监控」+ `data-sgbh-session-btn="rally"` + `data-sgbh-rally-queue`；盟友发起行与四类开关仍在下方） | 总览（集结监控卡内） | §2.1、§5.7 G-1；规格 §2.7 / §4.3（AC-66） |
| `caravan-remain`（**马车候选倒计时节点**，1.0.11：`<span data-sgbh-caravan-remain="1" data-finish-ms="{finishMs}">剩 HH:MM:SS</span>`，仅 innerHTML 字符串、由 `ui.treasure-remain-tick` 与宝藏倒计时共用每秒 tick 改文本；不进 D-10 收集面） | 马车（候选清单） | §2.2.4 |
| `treasure-remain`（**宝藏候选 time 行的倒计时节点**：`<span data-sgbh-treasure-remain="1" data-finish-ms="{finishMs}">剩 HH:MM:SS</span>`，文本由 `treasureRemainLabelOf` 给（过点「已到期」），每秒由 `ui.treasure-remain-tick` 只改文本；`claim` / `over` 行不渲染；**同节点的 `data-finish-ms` 是数据属性、不是钩子、不进计数**） | 宝藏（候选清单 time 行内） | §2.2、§3、§5.8 T-1；规格 §2.8 / §4.3（AC-68～AC-70） |
| `tab-page-legacy="debug"`（属性，非页 id） | 调试（旧显示名「日志」，§5.13 改名后仍挂 `logs` 页） | §2.2 |
| `treasure-history-row`（**宝藏页「宝藏历史记录」区的列表行**，§5.12 D-4 新增，第 25 枚）：`div` 文本 `{YYYY-MM-DD HH:MM:SS} · {帮助\|抢劫} · {目标名} · {idMask} · {成功\|待定\|失败}`，结果字单独着色（成功 `#34d399` / 失败 `#f87171` / 待定 `#fbbf24`），**只读无按钮、只掩码、最多 100 行倒序**；同一区段的 `board-section` / `section-title` / `section-tail` / `board-empty` 是候选区既有属性、不属新增 | 宝藏（「宝藏候选」区段之后的第二个区段） | §2.2、§5.12 D-4；规格 §2.9 / §8.4（AC-75 / AC-76） |
| `debug-sched-toggle` / `debug-sched-body`（**2 枚**：「调度任务详情」折叠项。标题行 `div` 沿用二级子标题 class + `cursor-pointer`，`role=button` / `tabindex=0` / `aria-expanded`，文案 `▸/▾ 调度任务详情（N）`（有 urgent 时 `（N · urgent M）`）；body `div` 默认 `display:none`、展开 `display:block; max-height:220px; overflow-y:auto`；折叠时 0 行，展开每任务一行两列（id 列 `w-36` + 详情串），空态一行「当前没有调度任务」） | 调试（「调试」分区，`data-sgbh-debug-body` 之后、「当前状态」之前） | §2.5、§5.10 D-1；规格 §2.4 / §4.3（AC-71～AC-73） |
| `debug-compare`（**1 枚**：调试页「重算对比」小节的容器，2026-12-25 第二批 SERVER-COMPARE-VIEW 新增，第 26 枚）：`div[data-sgbh-debug-compare="1"]`，位于 `data-sgbh-debug-state` 之后、`data-sgbh-logbox` 之前；静态子标题「重算对比」不挂钩子、行不带钩子；行序 `累计` / `最近` / `最近失配` / ≤8 行 kind 明细 / 可选 `其余`（≤12 行）；不折叠、不滚动、无按钮；2s `refreshDebugView()` 按签名复用节点、只读内存（不读 storage） | 调试（「调试」分区，「当前状态」之后、日志框之前） | §2.5（本文）；规格 §9.1 / §4.3（AC-22～AC-27） |

§5.5（R-21-4 ～ R-21-10）不新增钩子；其中 R-21-4 登记的 `-enable` / `-confirm` / `-ok` / `-cancel` 四个钩子已在 §5.6 O-1 删除（当前卡内共 6 枚：`-card` 与 5 个控件钩子）。**§5.7 G-1 新增 1 枚（`rally-monitor-head`，见上表）；§5.7 H-1 不新增任何钩子**（加星名单清理只写日志 `rally/follow-star-clean`，不改关注发起人卡的 DOM 与钩子）。**§5.8 T-1 新增 1 枚（`treasure-remain`，见上表，计数 21 → 22）；同节点的 `data-finish-ms` 是数据属性（绝对结束毫秒），不是钩子、不进计数**；`ui.treasure-remain-tick` 是 Scheduler 任务 id，也不是 DOM 钩子。**§5.9 C-1（马车候选全量显示、不设数量上限）不新增任何钩子、不改既有钩子名**（清单仍锚在 `data-sgbh-map-car-list`、区段头仍由渲染器写「马车候选 (N)」，计数仍为 22）；**§5.10 D-1 新增 2 枚（`debug-sched-toggle` / `debug-sched-body`，见上表，计数 22 → 24）** —— `Scheduler.list()` / `Scheduler.stats()` 是 JS 接口、`ui.treasure-remain-tick` 之类的任务 id 与 `_schedExpanded` 折叠态（视图态、不落盘）都不是 DOM 钩子、不进计数；**§5.10 D-2（定时任务块两行文案）不新增钩子**。**§5.11 D-3（调试页「当前状态」新增「今日宝藏操作」行）：已作废（0.2.119，被 §5.12 TREASURE-HISTORY 取代）** —— 该行已从调试页删除，`data-sgbh-debug-state` 回到 6 行，当时「不新增钩子 / 计数仍为 24」的口径保留为留档。**§5.12 D-4a（同批删除调试页两处）不改变计数** —— 「集结自动加入清单」整块的 `data-sgbh-debug-al-title` / `data-sgbh-debug-al-list` **从未在本清单的 24 枚内**（既有未登记节点，计数口径里只用它们作「既有计数标题」的说明），整块连同 `_alRows`、`_dbgSigs.al` / `_dbgRows.al`、`rallyAutoJoinListExport` 读取一并移除，两枚属性现**各 0 个**，**计数不变**；`64-ui-log-debug.js` 里已无这两块的字面量。**§5.12 D-4 新增 1 枚（`treasure-history-row`，见上表，计数 24 → 25）** —— 同一区段的 `data-sgbh-board-section` / `-section-title` / `-section-tail` / `-board-empty` 是候选区（`caravan` / `treasure`）**早已在用的属性**，不属本轮新增、不进新增计数；`sgbh_treasure_ops_history_v1` / `sgbh_treasure_ops_v1` 是持久化键、`treasureOpsHistoryOf` / `treasureOpsHistorySummary` / `treasureDailyOpsSummary` / `treasureDailyOpsOf` 是 JS 导出、`refreshTreasureOpsPanel` 是内部函数，**都不是 DOM 钩子、不进计数**；`#34d399` / `#f87171` / `#fbbf24` 是行内颜色值，也不是钩子。`data-sgbh-debug-section-toggle` 仍然不存在（旧名从未登记，§5.3 / AC-59 继续成立）。**2026-12-25 第二批（SERVER-COMPARE-VIEW，规格 §9.1 / 决策 SC-11）新增 1 枚 `debug-compare`（见上表，计数 25 → 26）** —— 该小节的静态子标题「重算对比」不挂钩子、行不带钩子、`ServerCompare.view()` 是 JS 导出、`sgbh_compare_stats_v1` 是持久化键（存档键见 `docs/feature-spec.md` §3.12），**都不进钩子计数**。「调试」分区的**三个**静态子标题（定时任务 / 当前状态 / 重算对比）仍都不挂 `data-sgbh-*` 属性，**唯一带钩子的二级标题行是「调度任务详情」（交互控件）**；`NetLatency.rowPairs` 是 JS 导出函数，不是 DOM 钩子；`sgbh-ui-classes` 里的 `box-sizing` 规则锚在既有 `#sgbh-helper-root` 上，不加属性。
