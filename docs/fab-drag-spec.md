# 悬浮球可拖动、面板随浮球所在角落弹出与位置持久化规格（含浮球视觉）

日期：2026-12-25（UTC+8）　范围：只写需求与验收口径（本文不含实现，不改 `.js` / `tests/` / 分发件）
决策：`docs/product/decisions/2026-12-25-fab-drag-decisions.md`（FD-01～FD-15）；**浮球视觉**决策：`docs/product/decisions/2026-12-25-fab-visual-decisions.md`（FV-01～FV-10）
依据：用户原话「sghb那个圆形的图标，能改成可以拖动的么，现在在右下角会挡住游戏本身的按钮」，并在确认问题时选「面板跟着浮球所在角落弹」；位置记忆用 `localStorage`，不随配置导出（用户未要求可导出）。浮球视觉由用户拍板「**方案 B 双环徽章**」底座 + 图标「**I1 六出冰花**」（参数以 Designer 预览文件为准，已逐项抄录进 §9）。
落地：`docs/feature-spec.md` §1（概览行）、§2.1（面板骨架）、§3.12（存档键）、§5（待真机确认行）；`docs/panel-ia-and-config-io-spec.md`（追加登记段，钩子计数不变）；`docs/panel-ia-design.md` §5.15（拖动与随角已定事项）、§5.16（浮球视觉）与 §6（计数仍 26，不改）。
章节：§1～§8 为**拖动 / 随角 / 位置持久化**（AC-FD-01～AC-FD-47）；§9 为**浮球视觉**（FV，规格）；§10 为其验收标准（AC-FV-01～AC-FV-30）。两段共用同一份判定环境与同一条钩子基线。
读法：本文用**现状**（仓库当前实现，带 `file:line`）与**目标**（本次实现要求）两栏口径；未标「现状」的条件即为实现要求。`file:line` 以 2026-12-25 的 `userscript/src/` 为准，以函数名 / 常量名 / 类名定位，行号只作提示。

## 1 背景与范围

### 1.1 现状（仓库实测）

| 项 | 现状 | 位置 |
|---|---|---|
| 悬浮球（FAB） | `root` 的子节点 `button`，文案 `sgbh`，`40×40`（`w-10 h-10`），`position:relative`，内含运行态角标 `data-sgbh-fab-badge` | `userscript/src/60-ui-frame.js:308-315` |
| FAB 定位 | 由 `root` 的固定定位决定：`root.style.cssText = buildStyles()` → `position:fixed;right:16px;bottom:16px;z-index:2147483647`；`root` 自身无 padding / border，盒子尺寸等于 FAB | `:292-306` |
| 面板体 | `bodyEl` 挂在 `root` 内，自身 `position:fixed`：类 `bottom-14 right-4 w-[440px] max-w-[94vw] h-[72vh] … mb-3`（等价 `right:16px;bottom:56px;margin-bottom:12px`） | `:317` |
| 面板开合 | `openPanel()` / `closePanel()` 只改 `bodyEl.style.display`（`flex` / `none`） | `userscript/src/64-ui-log-debug.js:404-420` |
| FAB 点击 | 唯一监听 `click` → `togglePanel()` | `:314` |
| FAB 运行态 | `refreshFabState()` 写 `fab.style.background / borderColor / color / title` 与 `data-sgbh-fab-running`、角标显示 | `:377-395` |
| 日志页 | `data-sgbh-logbox` 在 `bodyEl` 子树内，高度 `calc(72vh - 210px)`（断言 `U-N4`） | `tests/test-core-ui.mjs:431` |
| 存档机制 | `storageGet/storageSet`（`GM_getValue/GM_setValue` 优先、`localStorage` 兜底）；直接写 `window.localStorage` 的既有先例是启动探针 `sgbh_boot_probe_v1` | `userscript/src/11-config.js:424-462`；`userscript/src/10-core.js:10-11` |
| 钩子基线 | `tests/test-core-ui.mjs` 的 `HOOK_BASELINE` 实测 **182** 枚（旧文写的 193/192 为陈旧数，已按 1.0.11 基线纠正），加 `data-sgbh-debug-compare` 后恰 183 枚 | `tests/test-core-ui.mjs:1292-1298`、`:1376-1383` |
| 测试桩限制 | 元素桩（`makeEl`，`:30-113`）有 `dispatch(type, ev)`（`:84` 记录监听、`:86-90` 派发，缺省事件的 `preventDefault` 是空函数）；**没有** `setPointerCapture` / `releasePointerCapture`；`classList` 的 `add/remove/toggle` 是空函数、`contains` 恒 `false`（`:68-70`）；`getBoundingClientRect()` 恒返回 `1200×800`（`:95`）；`document.addEventListener` 与 `window.addEventListener` 都是空函数、不保存回调（`:128`、`:174`）；视口尺寸读 `innerWidth/innerHeight`（默认 1200×800，`:173`） | `tests/harness.mjs:30-113`、`:128`、`:173-174` |

### 1.2 纳入

1. 悬浮球（下称 FAB）可拖动：pointer 事件、鼠标与触屏同路、4px 阈值、拖动中 `cursor:grabbing` 且不触发 hover 变色、越界夹取、视口变化重夹。
2. 面板按 FAB 所在角落弹出：四角判定 + 四套定位 + 面板越界夹取。
3. 位置持久化：`localStorage` 键 `sgbh_fab_pos_v1`，只存 `{ v, x, y }`，不进配置与导入导出。

### 1.3 非目标

- 不改面板内部结构、页签、日志页与任何 `data-sgbh-*` 钩子（0 新增，`HOOK_BASELINE` 与 `docs/panel-ia-design.md` §6 计数不变）。
- 不新增调度任务、不改 `ui.panel-refresh`（2000ms），拖动路径不写日志、不发包、不写游戏字段。
- 不新增可见文案、不新增设置页控件、不提供「重置位置」按钮（回默认由清 localStorage 键达成，见 §4.2）。
- 不做吸附（snap-to-edge）、不做半透明/隐藏浮球、不做多 FAB。
- 位置不按 profile / 账号分桶，不随配置导入导出。

## 2 拖动交互

### 2.1 事件与状态（FD-01 / FD-02）

监听器全部挂在 **FAB 自身**，共 4 个：`pointerdown` / `pointermove` / `pointerup` / `pointercancel`。按下的指针通过 `setPointerCapture(ev.pointerId)` 收回 FAB（`typeof fab.setPointerCapture === 'function'` 判存在再调），松手 / 取消时 `releasePointerCapture`（同样判存在）。不注册 `window` / `document` 的指针监听，不监听 `lostpointercapture`（`pointerup` 后它紧跟触发，会重复收尾）。

闭包状态（全部在 `60-ui-frame.js` 的 `UiPanel` 闭包内）：

| 状态 | 类型 | 含义 |
|---|---|---|
| `fabPos` | `{ x, y }` | FAB 左上角在视口的 CSS px（整数），与 `root.style.left/top` 同值 |
| `fabDrag` | `null` \| `{ id, x0, y0, fx0, fy0, moved }` | 一次按下到松手的拖动会话；`x0/y0` 是指针按下点，`fx0/fy0` 是按下时 `fabPos` |
| `fabSuppressClick` | `boolean` | 拖动判定成立后为 `true`，用于吞掉紧随的那次 `click` |

`pointerdown` 的守卫顺序（任一不满足 → 直接 `return`，不进入会话）：

1. `ev.button != null && ev.button !== 0`（右键 / 中键忽略）；
2. `ev.isPrimary === false`（多指忽略）；
3. 已有会话（`fabDrag !== null`）忽略。

进入会话后立刻把 `fabSuppressClick = false`（复位标志，见 §2.2），并记 `fabDrag`。

### 2.2 阈值与「点击 / 拖动」分流（FD-02 / FD-03）

- 位移按欧氏距离：`d = sqrt((ev.clientX - x0)^2 + (ev.clientY - y0)^2)`。
- 在 `pointermove` 里判：`d >= 4` 即判为拖动（`DRAG_THRESHOLD_PX = 4`，一次会话只判一次，`moved = true` 后不再回退）。
- `d < 4` 的 `pointermove` 不改变 `fabPos`、不加拖动类、不写盘。
- **夹取在拖动位移上做**：候选位置 = `fx0 + (ev.clientX - x0)`、`fy0 + (ev.clientY - y0)`，按 §2.4 夹取后写入 `fabPos` 与 `root.style.left/top`。

松手不误开（FD-03）：

- `pointerup` 时若 `moved === true`：给 `fabSuppressClick = true`，收尾拖动（§2.3），**写盘 1 次**（§4.3）。
- `click` 处理器第一行：`if (fabSuppressClick) { fabSuppressClick = false; return; }`，其后才 `togglePanel()`。
- `fabSuppressClick` 在**下一次 `pointerdown`** 无条件复位为 `false`。这样「拖动后浏览器没发 `click`（触摸常见）」不会吃掉后续真实点击：真实点击必然先来 `pointerdown`。
- `pointerup` 时若 `moved === false`：视为点击，不改位置、不写盘、不设 `fabSuppressClick`，由浏览器随后那次 `click` 照常 `togglePanel()`。
- `pointercancel`：位置回退到 `fx0 / fy0`（写回 `root.style.left/top` 与 `fabPos`），收尾拖动，**不写盘**，不设 `fabSuppressClick`。
- 无 pointer 事件也能开合：键盘 `Enter` / `Space` 与 `UiPanel.togglePanel()`（含 `99-tail.js:4` 的菜单命令）走既有 `click` / 函数入口，行为不变。

`pointerdown` 里调 `ev.preventDefault()`（`typeof ev.preventDefault === 'function'` 判存在再调），并给 FAB 内联 `touchAction = 'none'`（否则触摸拖动会被页面滚动接管并触发 `pointercancel`）。

### 2.3 拖动中的视觉（FD-01）

进入拖动（`moved` 首次为 `true`）时：

- `fab.style.cursor = 'grabbing'`；
- `fab.className` 追加类 `sgbh-fab-dragging`（**用 `className` 字符串拼接 / 替换，不用 `classList`**：测试桩的 `classList.add/remove` 是空实现，`contains` 恒 `false`）；
- `#sgbh-ui-classes` 样式块追加一条规则（不加 `!important`）：
  `#sgbh-helper-root .sgbh-fab-dragging:hover{background-color:#0f172a;border-color:#334155;color:#f1f5f9}`

  这条规则的选择器权重（含 id）高于页面 Tailwind 的 `.hover\:bg-slate-800:hover`（0,2,0）与兜底 CSS 的 `.tw-sgbh .hover\:bg-slate-800:hover`（0,3,0），因此拖动中 hover 不再变色；而样式表非 `!important` 规则**低于内联样式**，所以运行态的 `fab.style.background = '#0369a1'`（`refreshFabState`）在拖动中仍然生效，不需要为运行态写第二套规则。同时它不影响静止态（类只在一瞬间挂着）。

收尾（`pointerup` / `pointercancel` / 拖动结束）时：`fab.style.cursor = ''`，并从 `className` 去掉 `sgbh-fab-dragging`。

### 2.4 夹取（clamp）与视口变化（FD-05）

常量：`FAB_SIZE = 40`（对应 FAB 的 `w-10 h-10`）、`FAB_EDGE_MARGIN = 8`。

- 夹取函数：`x = min(max(v, 8), max(8, W - 8 - 40))`，`y` 同理用 `H`。`W = window.innerWidth`、`H = window.innerHeight`；视口小于 56px 时退化为 `x = 8`（下界优先）。
- 拖动中的每次 `pointermove` 都夹取（不是只在松手时夹一次）。
- 视口变化：`window.addEventListener('resize', …)` 注册一次（在 `createPanelDOM` 内），回调里重新夹取 `fabPos` 并重排面板（§3.4）。移动端旋屏也触发 `resize`，不另挂 `orientationchange`。
- 重夹**不写盘**（写盘时机见 §4.3）。

### 2.5 实现落点：只动 `root`，不动面板（FD-04）

**决定：位置通过移动 `#sgbh-helper-root` 本身实现** —— 初始化与拖动都写 `root.style.left = x + 'px'`、`root.style.top = y + 'px'`，同时 `root.style.right = 'auto'`、`root.style.bottom = 'auto'`。`buildStyles()` 里的 `right:16px;bottom:16px` 保留作 CSS 缺省（初始位置见 §4.2）。

为什么这样不会影响面板与日志页：

1. `bodyEl` 自身是 `position:fixed`（`:317`），其包含块是**视口**，不是 `root`；`root` 位移不改变 `bodyEl` 的任何坐标。面板定位由 §3 的公式单独写入 `bodyEl.style.left/top`。
2. `root` 无 padding / border，盒子宽高就是 FAB 的 40×40；写 `left/top` 后它仍是 40×40 的固定定位块，不会挤压 FAB。
3. 日志页在 `bodyEl` 子树内（`data-sgbh-logbox`），不受影响；`bodyEl` 的高度口径 `calc(72vh - 210px)`（`U-N4`）不变。
4. **硬约束**：不得给 `root` 或它的任何祖先加 `transform` / `filter` / `will-change` / `contain: paint|layout` —— 任一项都会让 `bodyEl` 的 `fixed` 改以 `root` 为包含块，面板定位全部错位。新增样式不含这四类属性。
5. **只写单项样式属性，不重写 `root.style.cssText`**：`buildStyles()` 的 `cssText` 里带着 `box-sizing:border-box`，整体重写会把它冲掉，既有断言 `U-P10`（`runtime.panels.root.style.boxSizing === 'border-box'`，`tests/test-core-ui.mjs:792`）随之翻红。位移一律用 `root.style.left = …` / `.top = …` / `.right = 'auto'` / `.bottom = 'auto'` 四个单项赋值。

## 3 面板随浮球所在角落（FD-06 ～ FD-10）

### 3.1 角落判定（FD-06）

以 FAB 中心与视口中线比较，取 `cx = fabPos.x + 20`、`cy = fabPos.y + 20`：

| 条件 | 判定 |
|---|---|
| `cx >= W / 2` | 右（否则左）；等分点归「右」 |
| `cy >= H / 2` | 下（否则上）；等分点归「下」 |

得到四角之一：`top-left` / `top-right` / `bottom-left` / `bottom-right`。默认为 `bottom-right`。

### 3.2 面板定位公式（FD-07 / FD-08）

常量：`PANEL_ANCHOR = 16`、`PANEL_EDGE_MARGIN = 8`、`PANEL_GAP = 12`。尺寸取值与 CSS 同源（不写内联宽高）：

- `panelW = Math.min(440, W * 0.94)`（对应 `w-[440px] max-w-[94vw]`）
- `panelH = H * 0.72`（对应 `h-[72vh]`）

先算未夹取的候选值：

- 水平：靠右角 → `left = W - 16 - panelW`；靠左角 → `left = 16`。
- 垂直：FAB 在**上半部**（`cy < H / 2`）→ 面板放在 FAB **下方**：`top = fabPos.y + 40 + 12`；FAB 在**下半部**（`cy >= H / 2`）→ 面板放在 FAB **上方**：`top = fabPos.y - 12 - panelH`。

再夹取（FD-07）：

- `left = min(max(left, 8), max(8, W - 8 - panelW))`
- `top = min(max(top, 8), max(8, H - 8 - panelH))`

写入 `bodyEl.style.left = Math.round(left) + 'px'`、`bodyEl.style.top = Math.round(top) + 'px'`，并 `bodyEl.style.right = 'auto'`、`bodyEl.style.bottom = 'auto'`、`bodyEl.style.marginBottom = '0px'`（`mb-3` 的 12px 已并入 §3.2 的 `PANEL_GAP`，不能重复计）。

**四角数值（视口 1200×800，`panelW = 440`、`panelH = 576`）**：

| 角落 | FAB 位置 | 面板 `left` | 面板 `top` | 说明 |
|---|---|---|---|---|
| `bottom-right`（默认） | (1144, 744) | `744px` | `156px` | 与现状**逐像素一致**（原 `right:16px` + `bottom:56px` + `mb:12px`） |
| `top-right` | (1144, 16) | `744px` | `68px` | 面板在 FAB 下方，间距 12px |
| `top-left` | (16, 16) | `16px` | `68px` | 同上，贴左侧 |
| `bottom-left` | (16, 744) | `16px` | `156px` | 面板在 FAB 上方，间距 12px |

默认（右下）与现状逐像素一致是本条的硬要求（FD-08）：改完不得让默认位置的用户看出任何位移。

### 3.3 面板夹取与重叠例外（FD-09）

面板高 72vh，因此「面板不与 FAB 重叠」只在 FAB 靠近视口顶 / 底窄带时成立：FAB 在下半部时放下（FAB 上方）需要 `fabPos.y - 12 - panelH >= 8`，即 `fabPos.y >= panelH + 20`（800 高视口下 `y >= 596`）。

- 放得下时：面板与 FAB 之间保留 `PANEL_GAP = 12px` 的净空（垂直方向），水平方向同侧对齐（同侧贴视口 16px），两者矩形不相交。
- 放不下时（FAB 落在视口中带，例如 `fabPos = (600, 400)`）：按 §3.2 夹取，面板与 FAB 会重叠；**不缩面板、不改面板高度、不改面板内部**，改用层叠保证 FAB 仍可点。
- 层叠（FD-09）：`fab.style.zIndex = '2'`（FAB 已是 `position:relative`，`z-index` 生效），`bodyEl.style.zIndex` 保持不设（等价 `auto`）。二者同在 `root` 建立的层叠上下文内，DOM 序上 `bodyEl` 在 `fab` 之后，不设 `z-index` 时会盖住 FAB；给 FAB `z-index:2` 后 FAB 恒在面板之上。
- 不做「换另一侧再试」：两侧都放不下（`panelH = 0.72H` 已超过半屏），多一次尝试只增加分支而无收益。

### 3.4 重算时机（FD-10）

面板几何只在 4 个时机重算（同一个函数，幂等）：

1. **初始化**：`createPanelDOM` 末尾（`bodyEl` 已建、内容已填）算一次，把 FAB 与面板都放到位；
2. **拖动结束**（`pointerup` 且 `moved === true`）：一次把面板放到新角落 —— **拖动过程中不移动面板**（否则 FAB 跨过中线时面板会瞬间翻面、且每帧写 `bodyEl` 的 `left/top` 会让整块面板反复重排）；
3. **视口变化**（`resize` 回调）：先重夹 FAB，再重排面板，角落按新视口中线重判；
4. **`openPanel()`**：`bodyEl.style.display = 'flex'` 之后调一次（覆盖「面板关着时拖过 FAB」与外部直接调 `openPanel()` 的情况）。

不把这些计算放进 2000ms 的 `ui.panel-refresh`，也不放进 `refreshFabState()`。

### 3.5 面板内部不变（FD-10）

`bodyEl.className` 里的 `w-[440px] max-w-[94vw] h-[72vh]` 保留不改、不写内联 `width` / `height`；`rounded-xl` / `border` / `bg-slate-900` / `overflow-hidden` / `flex-col` 与 `role` / `aria-*` 全部保留；面板内所有子节点、页签、日志框高度与 2s 刷新逻辑不动。

## 4 位置持久化（FD-11 ～ FD-15）

### 4.1 键与 schema

- 键名：**`sgbh_fab_pos_v1`**（用户提出的命名，沿用仓库 `sgbh_*_v1` 口径，不改名）。
- 值：`{"v":1,"x":1144,"y":744}` —— `x` / `y` 是 FAB **左上角相对视口的 CSS 像素**，写入前 `Math.round` 取整。
- 存绝对像素而非「角落 + 偏移比例」：角落可由 `x / y` 现算（§3.1），不冗余；比例化在窗口尺寸变化后会让实际落点漂移，且判角落里还要再反算。位置越界由读取时夹取兜底（§4.2）。
- 存储介质：**只写 `window.localStorage`**，不经过 `storageGet` / `storageSet` —— 后者在油猴环境下优先 `GM_setValue`（`userscript/src/11-config.js:445-459`），会把键落到 GM 存储，与「用 localStorage」的口径不符，也会让该键出现在 Tampermonkey 的存档面板里被误当成配置。既有先例是启动探针（`userscript/src/10-core.js:10-11`）。

### 4.2 读取与兜底（FD-12）

读取只在**初始化一次**（`createPanelDOM` 内，紧接 `bodyEl` 挂载之后），不放进 2s 刷新、不放进 `openPanel`。

```
raw = localStorage.getItem('sgbh_fab_pos_v1')
```

逐条校验，任一不满足即**回默认右下角**（`x = W - 16 - 40`、`y = H - 16 - 40`，即现状的 `right:16px;bottom:16px`）：

1. `raw` 为 `null` / 空串；
2. `JSON.parse(raw)` 抛错（含 `'oops'` 这类非 JSON 文本）；
3. 解析结果不是对象（`null` / 数字 / 字符串 / 数组）；
4. `v !== 1`（版本不符，例如 `{v:2,…}`）；
5. `x` 或 `y` 不是有限数值（`typeof !== 'number'` 或 `!isFinite`；`'10'` 这类字符串数字也按不合法处理，不做隐式转换）。

校验通过后按 §2.4 夹取到当前视口（越界的合法数值夹到边界，不回默认）：`{v:1,x:1e9,y:-1e9}` → `(W-48, 8)`。

读路径不写盘（回默认或夹取都不立刻 `setItem`）。

### 4.3 写入时机（FD-13）

写盘只有一处：**`pointerup` 且 `moved === true`**。写入前做同值去重 —— 新位置与上一次写入值相同则不写。

不写盘的路径（逐条都要求 `localStorage.setItem` 调用 0 次）：位移 < 4px 的点击、`pointercancel`、`resize` 重夹、`openPanel` / `closePanel` / `togglePanel`、`refreshFabState`、2000ms 刷新。

### 4.4 隔离边界（FD-14）

| 边界 | 结论 |
|---|---|
| `sgbh_config_v1` | 不读写；`runtime.config` 里不出现 `fabPos` / `fab` 类字段；`normalizeConfig` / `defaultConfig` 不动 |
| 配置导入 / 导出 | 不进 envelope（`ConfigIO.buildEnvelope` 的输出不含 `sgbh_fab_pos_v1` / `fabPos`）；导入含 `fabPos` 键的 envelope 不影响 FAB 位置（该键被忽略） |
| profile / 账号 | **单键全局共享，不分桶**。理由：这是界面偏好而不是角色数据；换号后浮球仍在原处，视口变化由夹取兜底 |
| 跨设备 | 不随配置走，不同步 |
| 钩子 / 调度 | 不新增 `data-sgbh-*` 钩子、不新增调度任务 |
| 发送与游戏状态 | 拖动、松手、重排、开合面板路径不调 `MsgMgr.sendMsg`、不写游戏对象字段 |

### 4.5 异常处理（FD-15）

读写全部包在 `try/catch` 里，异常只 `warnSwallowed('60-ui-frame/fabPosRead', e)` / `warnSwallowed('60-ui-frame/fabPosWrite', e)`（既有工具，与 `:336` 等处同用法）；`localStorage` 不存在或被禁用（`window.localStorage` 为 `undefined` 或 `getItem` 非函数）时按「无存档」处理，全程不抛错、不阻塞面板创建。

## 5 可观察面与钩子（FD-14）

### 5.1 不新增 `data-sgbh-*` 钩子

FAB 已可被既有属性定位：`fab` 自身带 `data-sgbh-fab-running`（`refreshFabState` 在 `createPanelDOM` 末尾就写过一次，`:373`），子节点带 `data-sgbh-fab-badge`。因此 **`HOOK_BASELINE` 与去重属性名集合一枚不增不删**：document 级 `[data-sgbh-*]` 去重属性名集合仍 = 基线 179 枚 + `data-sgbh-debug-compare` = 180 枚（`tests/test-core-ui.mjs:1376-1383` 的三条断言不变）。

拖动状态不是钩子：类名 `sgbh-fab-dragging` 是普通 class（不是 `data-sgbh-*`），与 `tw-sgbh` / `sgbh-sw` 同性质。

### 5.2 内部导出（供测试与诊断，不是 DOM 钩子、不进 §6 计数）

- `runtime.fabPos`：`{ x, y }`，当前 FAB 左上角（与 `root.style.left/top` 同值）。
- `runtime.fabReflowFn()`：重算一次（夹取 FAB + 重排面板），返回 `{ corner, fabX, fabY, panelLeft, panelTop }`；`corner` 取 `'top-left'|'top-right'|'bottom-left'|'bottom-right'`，其余四项为写入后的整数 px。`resize` 回调就是调它，测试直接调它即可覆盖 resize 行为（测试桩的 `window.addEventListener` 是空函数，捕获不到回调）。
- `runtime.refreshFabStateFn()`：`refreshFabState` 的内部导出（该函数目前只在闭包内被 `62/63-*` 调用，测试拿不到），仅为让「运行态 / 2s 刷新不改位置」这两条能被驱动。

三者命名与 `runtime.refreshDebugViewFn` 同型，都不是 DOM 钩子。`UiPanel` 既有导出面（`inject` / `openPanel` / `closePanel` / `togglePanel` / `switchTab` / `isOpen` 等）不变、不新增方法。

## 6 实现落点（文件级）

| 文件 | 改动 |
|---|---|
| `userscript/src/60-ui-frame.js` | 闭包内新增 `fabPos` / `fabDrag` / `fabSuppressClick` 与常量（`FAB_SIZE=40`、`FAB_EDGE_MARGIN=8`、`PANEL_ANCHOR=16`、`PANEL_EDGE_MARGIN=8`、`PANEL_GAP=12`、`DRAG_THRESHOLD_PX=4`、`FAB_POS_KEY='sgbh_fab_pos_v1'`）；`createPanelDOM` 里为 FAB 加 4 个 pointer 监听、`touchAction='none'`、`zIndex='2'`，`click` 处理器加 suppress 头；`#sgbh-ui-classes` 追加一条 hover 抑制规则；新增 `fabReadPos()` / `fabWritePos()` / `fabClamp()` / `cornerOf()` / `reflowFabAndPanel()`；`createPanelDOM` 末尾调一次初始化并注册 `resize`；`refreshFabState()` 不碰 `left/top`；`runtime.refreshFabStateFn = refreshFabState` |
| `userscript/src/64-ui-log-debug.js` | `openPanel()` 在 `bodyEl.style.display='flex'` 之后调一次 `reflowFabAndPanel()`（同一闭包内可直接调）；其余不动 |
| `tests/test-core-ui.mjs` | 新增 `U-FD` 断言组（对应本文 AC-FD-01 ～ AC-FD-47）；`HOOK_BASELINE` 与 `D-10` 三条断言不改 |
| `docs/*` | 本规格 + 决策 + `feature-spec` / `panel-ia-and-config-io-spec` / `panel-ia-design` 的登记（见 §8） |

### 6.1 实现交接要点（易错项）

1. `root.style` 用**单项赋值**（`left` / `top` / `right` / `bottom`），不要重写 `cssText` —— 会冲掉 `box-sizing`，`U-P10`（`tests/test-core-ui.mjs:792`）翻红。
2. `setPointerCapture` / `releasePointerCapture` 判存在再调（桩无这两个方法，`tests/harness.mjs:30-113`），否则 `pointerdown` 直接抛错、后面所有 AC 连带失败。
3. 类名用 `className` 字符串操作（追加 / `replace` 去掉），**不要用 `classList`** —— 桩的 `classList.add/remove/toggle` 是空函数、`contains` 恒 `false`（`tests/harness.mjs:68-70`）。
4. `resize` 的回调在桩里触发不到（`window.addEventListener` 是空函数，`:174`）：逻辑必须收在 `reflowFabAndPanel()` 一个函数里并由 `runtime.fabReflowFn` 暴露，测试直接调它。
5. 视口尺寸取 `window.innerWidth/innerHeight`，不要用 `fab.getBoundingClientRect()`（桩恒返回 `1200×800`，`:95`）。
6. 面板尺寸用 `min(440, 0.94W)` / `0.72H` 现算，不要读 `bodyEl.getBoundingClientRect()`，也不要给 `bodyEl` 写内联宽高（会与 `calc(72vh - 210px)` 的日志框高度算术冲突）。
7. `ev.preventDefault` / `ev.stopPropagation` 判存在再调（测试自造的事件对象可能只带 `clientX/clientY`）。
8. `openPanel()` 在 `64-ui-log-debug.js:404`，与 `60-ui-frame.js` 同一个 `UiPanel` 闭包，可直接调 `reflowFabAndPanel()`；反过来 `60-ui-frame.js` 不要引用 `open` 变量。
9. 本地存储错误一律 `warnSwallowed`，不要 `Logger.warn` —— 后者会让 `AC-FD-43`（拖动路径不写日志）失败。
10. 不要顺手给 `bodyEl` 加 `z-index`、不要给 `root` 加 `transform`（`bodyEl` 的包含块会变）。

## 7 验收标准（AC，逐条可断言）

判定环境：`tests/env.mjs` 的 `makeGameEnv()` + `bootHelper(env, mutate, globals)`；默认视口 `innerWidth=1200` / `innerHeight=800`（`tests/harness.mjs:173`）；FAB 用 `root.querySelector('[data-sgbh-fab-running]')` 取；事件用桩的 `el.dispatch('pointerdown', ev)`，`ev` 传 `{ clientX, clientY, pointerId: 1, button: 0, preventDefault(){} }`。所有断言在 `tests/test-core-ui.mjs` 新增，不删改既有断言。

**浮球视觉的验收标准另立 §10（AC-FV-01～AC-FV-30）**，与本节共用同一判定环境、同一钩子基线。`tests/harness.mjs` 的元素桩**没有 CSSOM、也不出计算样式**（`:30-113`），因此 §10 的断言全部落在三类可断言面：① `#sgbh-ui-classes` 的 `textContent` 文本；② 元素的 `style.*` 与 `className`；③ `attrs` / `children` 结构。取样式块用 `(w.document.head.children || []).filter((c) => c && c.id === 'sgbh-ui-classes')[0]`（`tests/test-core-ui.mjs:391` 的既有写法，桩的 `document.getElementById` 恒返回 `null`）。

### 7.1 初始化与默认位置

| AC | 断言 |
|---|---|
| AC-FD-01 | 无存档（`localStorage` 无该键）时：`root.style.left === '1144px'`、`root.style.top === '744px'`、`root.style.right === 'auto'`、`root.style.bottom === 'auto'`；`runtime.fabPos` 深度等于 `{ x: 1144, y: 744 }`；`root.style.boxSizing === 'border-box'` 仍在（`U-P10` 不翻红） |
| AC-FD-02 | 只动 `root`：`bodyEl.parentNode === root`、`root.parentNode === document.body`、`data-sgbh-logbox` 仍在 `bodyEl` 子树内、`descendants(bodyEl).length` 在拖动前后相等 |
| AC-FD-03 | 不给 `root` 加会改变 `fixed` 包含块的属性：`root.style.transform` / `filter` / `willChange` / `contain` 四项均为 `undefined` 或 `''` |
| AC-FD-04 | FAB 内联 `touchAction === 'none'`、`zIndex === '2'`；`bodyEl.style.zIndex` 为 `undefined` / `''` / `'auto'` |

### 7.2 阈值与点击 / 拖动分流

| AC | 断言 |
|---|---|
| AC-FD-05 | `pointerdown(clientX:1180, clientY:780)` + `pointermove(clientX:1183, clientY:782)`（`d ≈ 3.6 < 4`）→ `runtime.fabPos` 仍 `{1144,744}`、`root.style.left/top` 不变、`fab.className` 不含 `sgbh-fab-dragging`、`fab.style.cursor` 为空 |
| AC-FD-06 | 同一起点 + `pointermove(clientX:1184, clientY:780)`（`d = 4`）→ 判为拖动：`fab.style.cursor === 'grabbing'`、`/sgbh-fab-dragging/.test(fab.className) === true` |
| AC-FD-07 | 拖动跟手：`pointerdown(1180,780)` → `pointermove(1080,730)` → `runtime.fabPos` 等于 `{ x: 1044, y: 694 }`（各减 100 / 50），`root.style.left === '1044px'`、`top === '694px'` |
| AC-FD-08 | 阈值只判一次、不回退：越过阈值后再 `pointermove` 回到起点附近（`d ≈ 1`）→ 仍处拖动（`sgbh-fab-dragging` 仍在），位置按公式仍等于按下点 + 位移（不是「取消拖动」） |
| AC-FD-09 | 松手不误开：拖到新位置后 `pointerup` 再 `fab.dispatch('click', …)` → `UiPanel.isOpen()` 与拖动前相同（面板开关状态未变） |
| AC-FD-10 | 真实点击仍可用：紧接上一条 `pointerdown(1160,760)` + `pointerup(1160,760)` + `click`（无位移）→ `UiPanel.isOpen()` 翻转一次（suppress 标志已被 `pointerdown` 复位） |
| AC-FD-11 | 位移 <4px 的点击不写盘：`pointerdown` + `pointermove(d≈2)` + `pointerup` + `click` 全过程 `localStorage.setItem` 调用 0 次，面板照常 toggle |
| AC-FD-12 | 拖动中不触发 hover 变色：`#sgbh-ui-classes` 的 `textContent` 含子串 `#sgbh-helper-root .sgbh-fab-dragging:hover{background-color:#0f172a;border-color:#334155;color:#f1f5f9}`（逐字） |
| AC-FD-13 | 收尾复位：`pointerup` 后 `fab.style.cursor === ''`、`/sgbh-fab-dragging/.test(fab.className) === false` |
| AC-FD-14 | `pointercancel` 回退：拖动到 (1080,730) 后 `pointercancel` → `runtime.fabPos` 回 `{1144,744}`、`root.style.left === '1144px'`、`className` 无拖动类、`localStorage.setItem` 0 次 |
| AC-FD-15 | `setPointerCapture` 缺失不抛错：桩元素无该方法，`pointerdown` 不抛异常且后续 `pointermove` / `pointerup` 正常工作 |
| AC-FD-16 | 守卫：`pointerdown` 传 `button: 2` → 不进入会话（后续 `pointermove` 不改位置、不加类）；传 `isPrimary: false` 同；已有会话时第二次 `pointerdown` 不覆盖起点（位移仍按第一次的起点算） |
| AC-FD-17 | 非 pointer 路径不变：直接 `fab.click()`（无 pointer 事件）能 toggle 面板；`UiPanel.openPanel()` / `closePanel()` / `togglePanel()` 行为与拖动无关 |

### 7.3 夹取与视口变化

| AC | 断言 |
|---|---|
| AC-FD-18 | 上左夹取：拖到 `pointermove(-500,-500)` → `runtime.fabPos` 等于 `{ x: 8, y: 8 }`，`root.style.left === '8px'`、`top === '8px'` |
| AC-FD-19 | 下右夹取：拖到 `pointermove(9999,9999)` → `{ x: 1152, y: 752 }`（`W-8-40` / `H-8-40`） |
| AC-FD-20 | 视口退化：`innerWidth = 40`、`innerHeight = 40` 时 `runtime.fabReflowFn()` → `fabX === 8 && fabY === 8`（下界优先，不出现负值或 `W-48= -8`） |
| AC-FD-21 | `resize` 重夹：位置先夹到 `(1152,752)`，改 `innerWidth=800`、`innerHeight=600` 后调 `runtime.fabReflowFn()` → `runtime.fabPos` 等于 `{ x: 752, y: 552 }`、`root.style.left === '752px'`；该路径 `localStorage.setItem` 0 次 |

### 7.4 角落判定与面板四角定位

| AC | 断言 |
|---|---|
| AC-FD-22 | 默认（右下）：`runtime.fabReflowFn()` 返回 `corner === 'bottom-right'`、`panelLeft === 744`、`panelTop === 156`；`bodyEl.style.left === '744px'`、`top === '156px'`、`right === 'auto'`、`bottom === 'auto'`、`marginBottom === '0px'`（与现状逐像素一致） |
| AC-FD-23 | 右上：设 `fabPos = {1144,16}` 后 reflow → `corner === 'top-right'`、`left === '744px'`、`top === '68px'` |
| AC-FD-24 | 左上：`{16,16}` → `corner === 'top-left'`、`left === '16px'`、`top === '68px'` |
| AC-FD-25 | 左下：`{16,744}` → `corner === 'bottom-left'`、`left === '16px'`、`top === '156px'` |
| AC-FD-26 | 中线归属：`fabPos = {580,380}`（`cx = 600 === W/2`、`cy = 400 === H/2`）→ `corner === 'bottom-right'`（等分点归右 / 下）；`{579,379}` → `corner === 'top-left'` |
| AC-FD-27 | 不重叠：四种角的可放下情形下，面板矩形（`left/top/left+440/top+576`）与 FAB 矩形（`x/y/x+40/y+40`）垂直不相交且净空恰 `12`：右下 `fabY - (panelTop+576) === 12`、右上 `panelTop - (fabY+40) === 12`、左上同、左下同 |
| AC-FD-28 | 面板 clamp + 允许重叠：`fabPos = {600,400}` → `corner === 'bottom-right'`、`panelLeft === 744`、`panelTop === 8`（候选 `-188` 被夹到 8）；此时 `panelTop + 576 > fabY`（重叠）属预期；`fab.style.zIndex === '2'` |
| AC-FD-29 | 窄屏 320×640：`innerWidth=320`、`innerHeight=640`，左上角（`fabPos = {8,8}`）→ `panelLeft === 11`（`320-8-300.8 = 11.2` 取整）、`panelLeft + 0.94*320 <= 320 - 8 + 1`；右上角（`fabPos = {272,8}`）→ `panelLeft === 8`（`320-16-300.8 = 3.2` 被夹到 8） |
| AC-FD-30 | 面板尺寸口径不变：`bodyEl.className` 仍含 `w-[440px]`、`max-w-[94vw]`、`h-[72vh]`；`bodyEl.style.width` / `height` 为 `undefined` / `''`（不写内联宽高）；`data-sgbh-logbox` 的 `style.height === 'calc(72vh - 210px)'`（`U-N4`） |

### 7.5 重算时机

| AC | 断言 |
|---|---|
| AC-FD-31 | 拖动中面板不动：面板开着、`bodyEl.style.left/top` 记下快照；`pointerdown` + 跨中线的 `pointermove` 后 `bodyEl.style.left/top` 与快照相等；`pointerup` 后一次跳到新角落数值（左上 → `16px` / `68px`） |
| AC-FD-32 | `openPanel()` 重排：面板关着时把 FAB 拖到左上并松手，再 `UiPanel.openPanel()` → `bodyEl.style.left === '16px'`、`top === '68px'`（不是旧右下数值） |
| AC-FD-33 | `resize` 面板跟随：从默认落点 `(1144,744)` 起，改 `innerWidth=900`、`innerHeight=700` 后调 `runtime.fabReflowFn()` → FAB 先夹到 `{ x: 852, y: 652 }`（`900-8-40` / `700-8-40`），`corner === 'bottom-right'`（`cx = 872 >= 450`、`cy = 672 >= 350`），`panelLeft === 444`（`900-16-440`）、`panelTop === 136`（`652-12-504`，`panelH = 0.72*700`），面板底 `640 <= 700-8` 未越界 |
| AC-FD-34 | 2000ms 刷新不重算、不读盘：连续两次 `runtime.refreshFabStateFn()`（并各配一次 `runtime.refreshDebugViewFn()`）后 `bodyEl.style.left/top` 与 `root.style.left/top` 均不变、`localStorage.getItem('sgbh_fab_pos_v1')` 调用 0 次 |
| AC-FD-35 | 面板开合不动位置：`openPanel()` / `closePanel()` 各一次后 `runtime.fabPos` 与 `root.style.left/top` 不变，`bodyEl.style.display` 依次为 `'flex'` / `'none'` |

### 7.6 持久化往返与脏数据

| AC | 断言 |
|---|---|
| AC-FD-36 | 只拖动结束写 1 次：一次完整拖动（down → move → move → up）期间 `localStorage.setItem` 调用 1 次，键 `sgbh_fab_pos_v1`，值为 `JSON.stringify({ v: 1, x: <整数>, y: <整数> })` 且 = `runtime.fabPos`；同值去重：再拖到同一位置松手 → `setItem` 0 次 |
| AC-FD-37 | 往返：把该 stub 传给下一次 boot（`bootHelper(env, null, { localStorage: 带 `sgbh_fab_pos_v1` 的 stub })`）→ `runtime.fabPos` 等于存值、`root.style.left/top` 等于其 px 串、`corner` 按该位置判定 |
| AC-FD-38 | 脏数据兜底（逐个 boot 注入）：`'oops'`（非 JSON）、`''`、`'null'`、`'123'`、`'[]'`、`'{"v":2,"x":10,"y":10}'`、`'{"v":1,"x":"10","y":10}'`、`'{"v":1,"x":null,"y":10}'` 各自 → `runtime.fabPos` 等于默认 `{1144,744}`；`'{"v":1,"x":1e9,"y":-1e9}'` → `{1152, 8}`（夹取不回默认）；全部不抛错 |
| AC-FD-39 | 读盘只发生一次且只在初始化：boot 期间对 `sgbh_fab_pos_v1` 的 `getItem` 调用恰 1 次；`openPanel` / `togglePanel` / 两次 `refreshFabState` 后仍为 1 次 |

### 7.7 隔离与回归

| AC | 断言 |
|---|---|
| AC-FD-40 | 不进配置：`JSON.stringify(runtime.config)` 不含 `fabPos` 与 `sgbh_fab_pos_v1`；`JSON.stringify(h.ConfigIO.buildEnvelope(runtime.config, '900001'))` 同；导入一份带 `fabPos: {x:1,y:1}` 的 envelope 后 `runtime.fabPos` 不变 |
| AC-FD-41 | 不分 profile：切 `data-sgbh-profile-select` 到另一档案后 `runtime.fabPos` 不变；`Object.keys(localStorage)` 里 `sgbh_` 前缀的键只多出 `sgbh_fab_pos_v1` 一个 |
| AC-FD-42 | 不用 GM 存储：整个 boot + 一次拖动 + 一次读档期间 `GM_getValue` / `GM_setValue` 对 `sgbh_fab_pos_v1` 的调用各 0 次 |
| AC-FD-43 | 不发包不写日志：拖动（down / move / up）与 `resize` 重排路径 `logs.length` 不变（`ctx.logs`）、`sendMsg` 调用 0 次 |
| AC-FD-44 | 钩子 0 新增：document 级 `[data-sgbh-*]` 去重属性名集合与 `D-10` 口径一致 —— 相对 `HOOK_BASELINE`（182 枚）恰多 1 枚 `data-sgbh-debug-compare`，集合大小 183；`extraHooks` 与 `missingHooks` 均为空 |
| AC-FD-45 | 无新调度任务：`Scheduler.list()` 的任务 id 集合与基线一致（无 `ui.fab*` / `fab.*`）；`ui.panel-refresh` 仍是 2000ms |
| AC-FD-46 | 运行态徽标不变：把 `runtime.searchSessionRally` 置为运行态（`{ mode: 'rally' }`）后调 `runtime.refreshFabStateFn()` → `fab.style.background === '#0369a1'`、`data-sgbh-fab-running === '1'`、`data-sgbh-fab-badge` 的 `display === 'block'`，且 `root.style.left/top` 与拖动后一致不变；把该字段置空后再调 → 背景回 `''`、角标 `none`，位置仍不变 |
| AC-FD-47 | 既有 UI 断言全绿：`U-A1` ～ `U-A9`（页签）、`U-N4`（日志框高度）、`D-10` / `O-4` / `O-5`（钩子、监听计数、刷新不读盘）与 `docs/dev-notes.md` §6 的全量基线在新增断言后不减少 |

## 8 待真机确认

| 项 | 待确认内容 | 触发变更条件 |
|---|---|---|
| 触摸拖动稳定性 | 真机（Tampermonkey + 移动浏览器 / WebView）`touch-action:none` 是否足以让 FAB 上的滑动不被页面滚动接管；`pointercancel` 的实际发生率 | 出现「按住一滑就 pointercancel」→ 只改 `touch-action` 与事件落点，4px 阈值、夹取与键结构不变 |
| `setPointerCapture` 与 `position:fixed` 父级的组合 | FAB 的父级 `root` 是 `position:fixed` 且 `z-index` 极大时，指针捕获与拖出视口边界的行为 | 捕获失效 → 退化为在 `document` 上挂 `pointermove` / `pointerup`（仍在同一闭包，不改其它口径） |
| 视口高度实现 | 游戏页是否有外层滚动 / 缩放（`visualViewport.scale !== 1`）导致 `innerWidth/innerHeight` 与可见视口不一致 | 出现落点偏移 → 改用 `visualViewport` 尺寸，公式与键不变 |
| localStorage 可写性 | 真机（含隐私模式 / 第三方 iframe 限制）`localStorage.setItem` 是否抛错或被静默忽略 | 抛错 → 按 §4.5 已兜底；若被静默忽略 → 每次打开都回默认，改判是否需要换存储介质（需另外决策） |
| 与游戏自身右下角按钮的遮挡 | 用户反馈的遮挡点是否已解决（拖动后不再遮挡） | 用户仍反馈遮挡 → 另立「吸附到边缘」需求，不在本规格内扩 |
| 深色 / 杂色游戏底上的轮廓辨认（FV） | 方案 B 的双环阴影（`inset 0 1px 0 rgba(255,255,255,.10)` + `0 0 0 1px rgba(2,6,23,.70)`）与 22px 冰花在真实游戏底（含饱和绿 / 金色 / 洋红）与低亮度底上是否仍读得出浮球边界；1× 下 2.2 描边是否糊 | 轮廓糊 / 看不清 → 只调描边宽与阴影 alpha，几何、尺寸、钩子与 AC 不变（需回写 §9.1 与 AC-FV-05 ～ AC-FV-09） |
| 按压观感叠加（FV） | `elc` 给 `button` 挂的内联 `filter:brightness(1.25)`（`60-ui-frame.js:266`）与 `:active` 的 `background-color:#334155` + `transform:scale(.97)` 叠加后是否过亮；运行态按住时是否有「闪一下」 | 过亮 → 另立需求决定是否让 FAB 豁免 `elc` 的按压反馈（本规格不动 `elc`，`filter` 也不在 AC 断言面内） |

## 9 浮球视觉规格（FV：方案 B 双环徽章 + I1 六出冰花）

日期：2026-12-25（UTC+8）　决策：`docs/product/decisions/2026-12-25-fab-visual-decisions.md`（FV-01～FV-10）
读法：与 §1～§8 一致，未标「现状」的即实现要求。`file:line` 以 2026-12-25 的 `userscript/src/60-ui-frame.js` 为准（该文件现 909 行），以「函数名 + 串字面量」定位，行号只作提示。
来源：方案 B 与 I1 的参数来自 Designer 两轮交付，以预览文件 `/private/tmp/sgbh-fab-icon-preview.html`（生成器 `/private/tmp/sgbh-fab-icon-preview.gen.mjs`）为准。**这两个文件不入仓库**，所以本节把参数逐项抄录成唯一真源：以后改视觉先改本节，不改预览文件。

### 9.0 范围与不做事项

纳入：浮球底座的四态样式、图标（`::before` 伪元素 + SVG data URI）、徽标尺寸、字标隐藏、新增 class `sgbh-fab`。

不做（同时是硬边界，见 §9.5）：不改 40×40 尺寸与 `FAB_SIZE`、不改拖动与夹取与角落判定、不改 `sgbh_fab_pos_v1`、不改面板与日志页、不改 `refreshFabState` 的内联色值、不新增 `data-sgbh-*` 钩子与调度任务、不新增 DOM 节点、不新增 `<style>` 元素、不新增外部资源、不做暗色/主题切换、不做 `prefers-reduced-motion` 分支、不做图标动效。

### 9.1 逐态参数（唯一真源表）

底座 = 方案 B；图标 = I1。**背景一律写 `background-color`，渐变只写 `background-image`，禁止 `background` 简写**（简写会在 idle 覆盖掉渐变，也会给运行态的内联真源造出第二处声明）。

| 状态 | 选择器（都在既有 `#sgbh-ui-classes` 内） | `background-color` | `border-color` | `color` | `box-shadow` | 其他 |
|---|---|---|---|---|---|---|
| idle | `#sgbh-helper-root .sgbh-fab` | `#0f172a` | `#334155` | `#f1f5f9` | `inset 0 1px 0 rgba(255,255,255,.10),inset 0 0 0 1px rgba(255,255,255,.04),0 0 0 1px rgba(2,6,23,.70),0 3px 8px rgba(2,6,23,.55)` | `background-image:linear-gradient(180deg,rgba(255,255,255,.08) 0%,rgba(255,255,255,0) 55%)`、`width/height:40px`、`border-radius:9999px`、`border:1px solid #334155`、`box-sizing:border-box`、`padding:0`、`display:flex;align-items:center;justify-content:center`、`position:relative`、`font-size:0;line-height:0`、`cursor:pointer`、`-webkit-user-select:none;user-select:none`、五条 `transition` |
| hover | `#sgbh-helper-root .sgbh-fab:hover` | `#273449` | `#475569` | `#f8fafc` | `inset 0 1px 0 rgba(255,255,255,.14),inset 0 0 0 1px rgba(255,255,255,.06),0 0 0 1px rgba(2,6,23,.70),0 6px 14px rgba(2,6,23,.60)` | — |
| active | `#sgbh-helper-root .sgbh-fab:active` | `#334155` | `#64748b` | 继承 idle | `inset 0 2px 4px rgba(2,6,23,.45),0 0 0 1px rgba(2,6,23,.70),0 1px 3px rgba(2,6,23,.50)` | `transform:scale(.97)` |
| running | `#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]` | `#0369a1` | `#38bdf8` | `#f8fafc` | `inset 0 1px 0 rgba(255,255,255,.18),0 0 0 1px rgba(2,6,23,.75),0 0 0 4px rgba(56,189,248,.22),0 4px 12px rgba(2,6,23,.60)` | 4px 光环即 `0 0 0 4px rgba(56,189,248,.22)` |
| running + hover | `#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]:hover` | 继承 running | 继承 running | 继承 running | `inset 0 1px 0 rgba(255,255,255,.22),0 0 0 1px rgba(2,6,23,.75),0 0 0 5px rgba(56,189,248,.32),0 6px 16px rgba(2,6,23,.62)` | 光环扩到 5px |
| dragging + hover | `#sgbh-helper-root .sgbh-fab-dragging:hover`（**既有，逐字不动**） | `#0f172a` | `#334155` | `#f1f5f9` | — | 见 §2.3 |

要点：

1. **尺寸仍是 40×40**：`w-10 h-10` 保留，视觉规则里的 `width:40px;height:40px` 只是自述备份，两处必须一致；`box-sizing:border-box` 下 1px 描边占内 1px，内容 38px，与 `FAB_SIZE=40` 的夹取 / 角落算术（§2.4 / §3.1）无关。
2. **字标隐藏**：`font-size:0;line-height:0` 隐去既有 `sgbh` 文案节点（节点不删，`fab.textContent` 仍 `'sgbh'`）。不用 `color:transparent`（运行态内联 `color` 会把它写回来），不用 `overflow:hidden`（会裁掉徽标 `-2px` 外探与光环）。
3. **只用 CSS 过渡**：`transition:background-color .15s cubic-bezier(.4,0,.2,1),border-color .15s cubic-bezier(.4,0,.2,1),box-shadow .18s cubic-bezier(.4,0,.2,1),color .15s cubic-bezier(.4,0,.2,1),transform .12s cubic-bezier(.4,0,.2,1)` —— 短横线写法权重 (1,1,0) 高于既有 `transition-colors` 的 (0,2,0)，不用删旧 class。不写 `@keyframes`、不写 `animation:`、不引入 `requestAnimationFrame`（当前分发件里该 API 出现 0 次）。
4. **运行态的内联真源不变**：`refreshFabState`（`:613-632`）照样写 `fab.style.background='#0369a1'` / `borderColor='#38bdf8'` / `color='#f8fafc'`。上表 running 行里的三个色值只是兜底（被内联覆盖），不是第二处真源；CSS 里唯一真正顶用的 running 效果是**光环阴影**（内联不写 `box-shadow`）。
5. **`transform` 只在 fab 身上**：`:active` 的 `scale(.97)` 与 `transition` 里的 `transform` 都是 fab 自己的；`#sgbh-helper-root` 不得添加 `transform` / `filter` / `will-change` / `contain`（原因见 §2.5 第 4 条）。
6. **按压反馈保留**：`elc` 给 `button` 挂的 `mousedown → filter:brightness(1.25)`（`:266`）不动，它与 `:active` 叠加是预期观感；真机过亮走 §8 待确认行另立需求。

### 9.2 class token、规则落点与顺序

- **新增普通 class `sgbh-fab`**：`60-ui-frame.js:522` 的 `elc('button', '…', 'sgbh')` 串尾追加 ` sgbh-fab`，既有 token（`w-10 h-10` / `rounded-full` / `border` / `border-slate-700` / `bg-slate-900` 等）**全部保留**。它是普通 class，不是 `data-sgbh-*` 钩子，与 `sgbh-fab-dragging` 同性质。`fabDragStyle`（`:388-396`）重建 `className` 时只滤掉 `sgbh-fab-dragging`，因此 `sgbh-fab` 不会被拖掉。
- **规则写进既有 `#sgbh-ui-classes`**（`:545-562` 的样式块），不新增 `<style>` 元素、不新增元素 id。
- **插入位置**：`:556`（`+ '[data-sgbh-tabs-row]{scrollbar-width:none}'`）之后、`:557` 的注释行（拖动抑制规则）之前 —— 即新增一段拼接，加在 `[data-sgbh-tabs-row]{scrollbar-width:none}` 与 `#sgbh-helper-root .sgbh-fab-dragging:hover{…}` 之间。
- **顺序理由**：抑制规则与新视觉规则同权重 (1,2,0)，靠源序裁决；从上方插入即让抑制规则赢。`hover` 放在 `running` 之前，`running:hover` 权重 (1,3,0) 恒高于两者。
- **不含 `!important`**：样式表里的 `!important` 会压过内联样式，运行态 `#0369a1` 随之失效。

6 条规则与其权重（按插入顺序，`#sgbh-helper-root` 的 id 计 1 个）：

| 序 | 选择器 | 权重 | 作用 |
|---|---|---|---|
| 1 | `#sgbh-helper-root .sgbh-fab` | (1,1,0) | idle 底座（含容器与过渡） |
| 2 | `#sgbh-helper-root .sgbh-fab::before` | (1,1,1) | 图标载体（见 §9.3） |
| 3 | `#sgbh-helper-root .sgbh-fab:hover` | (1,2,0) | hover |
| 4 | `#sgbh-helper-root .sgbh-fab:active` | (1,2,0) | active |
| 5 | `#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]` | (1,2,0) | running（含 4px 光环） |
| 6 | `#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]:hover` | (1,3,0) | running + hover（5px 光环） |
| — | `#sgbh-helper-root .sgbh-fab-dragging:hover` | (1,2,0) | **既有**，必须排在 1～6 之后、逐字不改 |

**字符级约束（供逐字断言）**：属性选择器用双引号 `data-sgbh-fab-running="1"`（与 `refreshFabState` 写入的值一致）；伪元素一律写 `::before`（双冒号）；每条规则的**最后一个声明不带尾随分号**（与既有 `#sgbh-ui-classes` 里的写法一致），块尾不加空格、不加换行，规则之间直接相连（与既有拼接风格一致）。

### 9.3 `::before` 图标载体与 data URI

**为什么必须挂伪元素**：运行态 `refreshFabState` 写的是 `fab.style.background = '#0369a1'`（**简写**），会把元素自身的 `background-image` 一并重置为 `none`。图标挂在元素上，一进运行态就消失。伪元素有自己的 `background-*`，内联简写碰不到；且伪元素不产生 DOM 节点（`fab.children.length` 仍 1）。

**规则全文（逐字照抄，899 字符 URI 见下方代码块）**：

```
#sgbh-helper-root .sgbh-fab::before{content:'';position:absolute;left:50%;top:50%;width:22px;height:22px;margin:-11px 0 0 -11px;display:block;background-repeat:no-repeat;background-position:center;background-size:22px 22px;background-image:url("data:image/svg+xml,…");opacity:.94}
```

（上面这条里的 `url("data:image/svg+xml,…")` 展开即本节下方那条 899 字符的 URI，**逐字替换、不加空格换行**。）

**图标尺寸与居中**：22×22，`left/top:50%` + `margin:-11px 0 0 -11px` 居中（**不靠 flex 居中** —— `font-size:0` 之后的字标节点仍是 flex item，会让图标随字标宽度漂）。`opacity:.94` 让图标在蓝底运行态上不刺眼。

**图标颜色**：data URI 里**写死 `#f1f5f9`**（编码为 `%23f1f5f9`，= idle 字色），不随内联 `color`（运行态 `#f8fafc`）变化。不用 `currentColor`（`data:` 背景图里的 SVG 与宿主文档隔离，`currentColor` 解析成 SVG 自身继承值即黑色，图标会在深色圆盘上消失），不用 `mask-image`（要给 `::before` 再叠一层颜色，破坏「背景只走 `background-color`、图形只走 `background-image`」的分家规则）。

**SVG 规范串**（单行、无换行、无多余空格，`'` 属性引号在 URI 里编码为 `%27`）：

```
<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><g fill='none' stroke='#f1f5f9' stroke-width='2.2' stroke-linecap='round'><path transform='rotate(0 12 12)' d='M12 12V2.8M12 6.2 9.9 4.4M12 6.2l2.1-1.8'/><path transform='rotate(60 12 12)' d='M12 12V2.8M12 6.2 9.9 4.4M12 6.2l2.1-1.8'/><path transform='rotate(120 12 12)' d='M12 12V2.8M12 6.2 9.9 4.4M12 6.2l2.1-1.8'/><path transform='rotate(180 12 12)' d='M12 12V2.8M12 6.2 9.9 4.4M12 6.2l2.1-1.8'/><path transform='rotate(240 12 12)' d='M12 12V2.8M12 6.2 9.9 4.4M12 6.2l2.1-1.8'/><path transform='rotate(300 12 12)' d='M12 12V2.8M12 6.2 9.9 4.4M12 6.2l2.1-1.8'/></g></svg>
```

几何：6 条主枝（`rotate` 0/60/120/180/240/300）+ 每枝 2 条小叉（`M12 6.2 9.9 4.4` 与 `M12 6.2l2.1-1.8`，都从主枝 6.2 处外撇），主枝从圆心 `(12,12)` 竖直向上到 `12,2.8`。`stroke-width` 用 2.2（预览的 2 是 2.5× 放大截图下的取值，回到 1× 偏细）。`xmlns` 是 XML 命名空间、不是网络请求（§10 AC-FV-28 的口径由此定义）。

**编码器（生成下方 URI 的 6 行，`%` 先转义防二次编码）**：

```js
const svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'>"
  + "<g fill='none' stroke='#f1f5f9' stroke-width='2.2' stroke-linecap='round'>"
  + [0, 60, 120, 180, 240, 300].map((a) => "<path transform='rotate(" + a + " 12 12)' d='M12 12V2.8M12 6.2 9.9 4.4M12 6.2l2.1-1.8'/>").join('')
  + '</g></svg>';
const uri = 'url("data:image/svg+xml,' + svg
  .replace(/%/g, '%25').replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E')
  .replace(/\s+/g, '%20').replace(/'/g, '%27') + '")';
```

**URI 逐字值（899 字符，JS 单引号串内可直接嵌入 —— 串里只有 `"`，没有 `'`）**：

```
url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%3E%3Cg%20fill=%27none%27%20stroke=%27%23f1f5f9%27%20stroke-width=%272.2%27%20stroke-linecap=%27round%27%3E%3Cpath%20transform=%27rotate(0%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(60%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(120%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(180%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(240%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(300%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3C/g%3E%3C/svg%3E")
```

> 引号约定：CSS 侧用 `url("…")`，SVG 属性引号编成 `%27`。原因是 `60-ui-frame.js` 全部用 JS 单引号串拼接 —— 若照抄预览文件的 `url("…") + '…'` 而不编码单引号，JS 单引号串会被 SVG 属性引号提前截断。`decodeURIComponent` 能把上面这段还原成规范 SVG 串（§10 AC-FV-15 用它做结构断言）。

### 9.4 徽标尺寸与字标隐藏

徽标（`60-ui-frame.js:524` 的内联 `cssText`）改动只有两处，其余一律不动：

| 属性 | 现状 | 目标 |
|---|---|---|
| `width` | `10px` | **`11px`** |
| `height` | `10px` | **`11px`** |
| `border` | `1px solid #0f172a` | **`2px solid #0f172a`** |
| `position` / `top` / `right` | `absolute` / `-2px` / `-2px` | 不变 |
| `border-radius` | `9999px` | 不变 |
| `background` | `#38bdf8` | 不变 |
| `display` | `none`（运行态由 `refreshFabState` 写 `block`） | 不变 |

约束：

- 徽标必须仍是 **`fab.children[0]`**（`appendChild` 处 `:530` 不动，以后也不许在它前面插孩子）：`AC-FD-46` 与 `U-FD` 组都按 `runtime.panels.fab.children[0]` 取它。
- **不新增 DOM 节点**：`fab.children.length` 仍为 `1`；图标走伪元素、字标靠 CSS 隐藏（`fab.textContent` 仍 `'sgbh'`）。
- 尺寸取 `11px` + `2px` 切边：天蓝实心 `7px`（`11 - 2×2`），切边 `2px`。切边是压在圆盘边缘上的，方案 B 的圆盘比现状更暗、描边更硬，1px 切边在深底上分不出「徽标边缘」与「圆盘边缘」，2px 才读得出；把直径同时从 `10px` 抬到 `11px` 是为了让实心仍是 `7px`（若只把切边加粗到 2px 而不加尺寸，实心只剩 `6px`，1× 下过小）。切边色用 `#0f172a`（= idle 圆盘底色）而不是纯黑：徽标压在圆盘边缘时读作「从圆盘上挖出来的孔」，落在游戏底上不出现第三层色块。

### 9.5 硬边界（不改项）

| 边界 | 结论 |
|---|---|
| `data-sgbh-*` 钩子 | **0 新增**：document 级去重属性名仍 = 基线 182 枚 + `data-sgbh-debug-compare` = **183**；`docs/panel-ia-design.md` §6 计数为 **30**；FAB 相关仍只有 `data-sgbh-fab-running` / `data-sgbh-fab-badge` 两枚 |
| 尺寸与几何 | 浮球 40×40；`FAB_SIZE=40` / `FAB_EDGE_MARGIN=8` / `PANEL_ANCHOR=16` / `PANEL_GAP=12` / 四角判定（§3）全部不动 |
| 拖动 | 4px 阈值、四个 pointer 监听、`setPointerCapture`、`sgbh-fab-dragging`、`touchAction:none`、`zIndex:2` 一律不动；视觉层不碰指针逻辑 |
| 运行态真源 | `refreshFabState`（`:613-632`）内联 `#0369a1` / `#38bdf8` / `#f8fafc` 与 `data-sgbh-fab-running` 一字不改 |
| `root` 四属性 | 不给 `#sgbh-helper-root` 加 `transform` / `filter` / `will-change` / `contain`；`fab` 自己的 `scale(.97)` 与 `filter:brightness(1.25)` 不算（`fab` 不是 `bodyEl` 的祖先） |
| 抑制规则 | `#sgbh-helper-root .sgbh-fab-dragging:hover{…}` 逐字不动、且是新视觉规则之后的最后一条 FAB 规则（`AC-FD-12` 依赖它） |
| 面板与日志页 | `bodyEl` 的 `w-[440px]` / `max-w-[94vw]` / `h-[72vh]` 与日志框 `calc(72vh - 210px)`（`U-N4`）不动 |
| 存储 / 消息 / 日志 | 不读写任何存储键（`sgbh_fab_pos_v1` 也不碰）、不写日志、不发包、不新增调度任务 |
| 桩限制 | 不用 `classList`（桩空实现）、不用 `style.setProperty` / `removeProperty`（桩没有）、`document.getElementById` 在桩里恒 `null`（取样式块要走 `head.children` 过滤） |

### 9.6 实现落点与交接要点

| 文件 | 改动 |
|---|---|
| `userscript/src/60-ui-frame.js` | **3 处**：① `:522` 的 `elc('button', '…', 'sgbh')` 串尾追加 ` sgbh-fab`；② `:524` 徽标内联 `width:10px;height:10px` → `11px` / `11px`、`border:1px solid #0f172a` → `2px solid #0f172a`；③ 在 `:556` 与 `:557` 之间插入一段拼接（6 条规则 + 1 行注释，按 §9.2 的序）。`refreshFabState`（`:613-632`）、`fabDragStyle`（`:388-396`）、`buildStyles`（`:292-300`）、`elc`（`:261-271`）都不改 |
| `userscript/sgbh-helper.src.user.js` | 由 `npm run build` 重新拼装（**不要手改**） |
| `userscript/sgbh-helper.user.js` | 由 `npm run build:dist` 重新压缩（分发件） |
| `tests/test-core-ui.mjs` | 在 `U-FD` 组（`:1443` 起、`:1854` 的闭合花括号结束；文件现 1859 行）之后新增 `U-FV` 组（接在 `:1854` 与 `:1856` 之间），组标题写「悬浮球视觉（AC-FV-01～AC-FV-30）」；既有断言一条不删不改 |
| `docs/*` | 本规格 §9 / §10、决策 `2026-12-25-fab-visual-decisions.md`、`feature-spec` §1 / §2.1 / §5、`panel-ia-design` §5.16 / §6、`panel-ia-and-config-io-spec` 末段 |

**整块拼接原文（6 条，逐字；`<ICON_URI>` 处直接粘 §9.3 那条 899 字符 URI，不加空格换行）**：

```
// 浮球视觉（方案 B 双环徽章 + I1 六出冰花，docs/fab-drag-spec.md §9）：全部规则必须在拖动 hover 抑制规则之前。
+ '#sgbh-helper-root .sgbh-fab{display:flex;align-items:center;justify-content:center;position:relative;width:40px;height:40px;box-sizing:border-box;padding:0;border-radius:9999px;border:1px solid #334155;background-color:#0f172a;background-image:linear-gradient(180deg,rgba(255,255,255,.08) 0%,rgba(255,255,255,0) 55%);color:#f1f5f9;font-size:0;line-height:0;box-shadow:inset 0 1px 0 rgba(255,255,255,.10),inset 0 0 0 1px rgba(255,255,255,.04),0 0 0 1px rgba(2,6,23,.70),0 3px 8px rgba(2,6,23,.55);cursor:pointer;-webkit-user-select:none;user-select:none;transition:background-color .15s cubic-bezier(.4,0,.2,1),border-color .15s cubic-bezier(.4,0,.2,1),box-shadow .18s cubic-bezier(.4,0,.2,1),color .15s cubic-bezier(.4,0,.2,1),transform .12s cubic-bezier(.4,0,.2,1)}'
+ '#sgbh-helper-root .sgbh-fab::before{content:\'\';position:absolute;left:50%;top:50%;width:22px;height:22px;margin:-11px 0 0 -11px;display:block;background-repeat:no-repeat;background-position:center;background-size:22px 22px;background-image:<ICON_URI>;opacity:.94}'
+ '#sgbh-helper-root .sgbh-fab:hover{background-color:#273449;border-color:#475569;color:#f8fafc;box-shadow:inset 0 1px 0 rgba(255,255,255,.14),inset 0 0 0 1px rgba(255,255,255,.06),0 0 0 1px rgba(2,6,23,.70),0 6px 14px rgba(2,6,23,.60)}'
+ '#sgbh-helper-root .sgbh-fab:active{background-color:#334155;border-color:#64748b;transform:scale(.97);box-shadow:inset 0 2px 4px rgba(2,6,23,.45),0 0 0 1px rgba(2,6,23,.70),0 1px 3px rgba(2,6,23,.50)}'
+ '#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]{background-color:#0369a1;border-color:#38bdf8;color:#f8fafc;box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 0 0 1px rgba(2,6,23,.75),0 0 0 4px rgba(56,189,248,.22),0 4px 12px rgba(2,6,23,.60)}'
+ '#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]:hover{box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 0 0 1px rgba(2,6,23,.75),0 0 0 5px rgba(56,189,248,.32),0 6px 16px rgba(2,6,23,.62)}'
```

（块内的 `content:''` 用 JS 单引号串写时要转义成 `content:\'\'`，与既有拼接里的写法一致；`data-sgbh-fab-running="1"` 的双引号在单引号串里不需要转义。）

交接要点（易错项，按踩坑概率排序）：

1. **JS 引号**：整块 CSS 用 JS 单引号串拼接，URI 里的 SVG 属性引号必须已是 `%27`（§9.3）。照抄预览文件不编码 `'` 会让 JS 单引号串中途截断、整块样式失效且报语法错。
2. **插错位置**：新规则必须在 `:557-558` 之前。插到抑制规则后面 → 同权重下抑制规则输，拖动中 hover 又变亮（`AC-FV-03` / `AC-FV-27` 会抓到）。
3. **加 `!important`**：「反正只有一条」会直接让运行态内联 `#0369a1` 失效（`AC-FV-04` / `AC-FV-25` 会抓到）。
4. **把图标挂到元素自身**：`background-image` 写进第 1 条规则 → 运行态一刷新图标就没了（`AC-FV-13` / `AC-FV-17`）。图标只能在 `::before`。
5. **忘隐藏字标**：不加 `font-size:0` 则 `sgbh` 字与 22px 冰花叠印（`AC-FV-05` 会抓到）。
6. **HTML/CSS 引号混用**：`data-sgbh-fab-running="1"`（双引号）必须与 `refreshFabState` 的 `setAttribute` 值一致；写成 `'1'` 属性选择器在 CSS 里虽也合法，但 `AC-FV-09` 断言的是双引号形态。
7. **别动 `classList`**：新代码不用、旧的也别顺手改 —— 桩的 `classList.add/remove/toggle` 是空实现、`contains` 恒 `false`（`tests/harness.mjs:68-70`）。
8. **别动 `refreshFabState`**：哪怕只是「把 CSS 里的同一组色值抽成常量」也会碰到 `AC-FD-46` 与 `U-FD` 组。
9. **构建与体积**：改完 `userscript/src/` 后必须 `npm run build && npm run build:dist`；`npm run check` 会校验磁盘产物与片段拼接一致、分发件逐字节一致、gzip 上限。实测当前分发件 gzip 301,599 字节，加上整块视觉 CSS 约 302,445 字节（**落地实测 302,329 字节**，余量 4,871 字节），上限 307,200 字节 —— 不需要动 `DIST_GZIP_MAX_BYTES`。
10. **断言取样式块**：`document.getElementById` 在桩里恒 `null`，取 `#sgbh-ui-classes` 必须走 `head.children` 过滤（`tests/test-core-ui.mjs:391`、`:793`、`:1551` 的既有写法）。

## 10 浮球视觉验收标准（AC-FV-01 ～ AC-FV-30）

判定环境同 §7：`makeGameEnv()` + `bootHelper(env, mutate, globals)`，视口 1200×800。全部断言加在 `tests/test-core-ui.mjs` 新增的 `U-FV` 组，**不删改既有断言**。桩没有 CSSOM，因此所有视觉断言落在「样式块文本 + 元素内联属性 + 属性 / 子节点结构」三类。

本组统一用三个取值（在 `U-FV` 组顶部定义一次）：

- `uiCls` = `(c.w.document.head.children || []).filter((n) => n && n.id === 'sgbh-ui-classes')[0]`（桩的 `document.getElementById` 恒 `null`）
- `cssText` = `uiCls.textContent`；`DRAG_RULE` = `'#sgbh-helper-root .sgbh-fab-dragging:hover{'`
- `chunk` = `cssText.slice(cssText.indexOf('#sgbh-helper-root .sgbh-fab{'), cssText.indexOf(DRAG_RULE))` —— 本次新增的 6 条规则原文（不含任何既有规则，因此可以直接对它做「不得出现」类断言）
- `fab` = `runtime.panels.fab`；`badge` = `fab.children[0]`

### 10.1 落点与顺序

| AC | 断言 |
|---|---|
| AC-FV-01 | `sgbh-fab` 是普通 class 且已挂上：`String(fab.className).split(/\s+/).indexOf('sgbh-fab') !== -1`；既有 token 未删 —— `w-10`、`h-10`、`rounded-full`、`border-slate-700`、`bg-slate-900` 五个 token 都仍在 `fab.className` 里；`runtime.panels.fab === root.querySelector('[data-sgbh-fab-running]')`（同一个元素） |
| AC-FV-02 | 视觉规则落在**既有**样式块里、且没新增样式元素：`uiCls` 非空且 `chunk.length > 0`；把 `w.document.head.children.filter(function (n) { return n && n.id; }).map(function (n) { return n.id; })` 去重排序后恰为 `sgbh-fallback-css,sgbh-sw-style,sgbh-ui-classes`（三枚、无第 4 枚）；`cssText` 里 `#sgbh-helper-root .sgbh-fab{` 只出现 1 次 |
| AC-FV-03 | 6 条新规则都在拖动抑制规则**之前**：`SEL = ['#sgbh-helper-root .sgbh-fab{', '#sgbh-helper-root .sgbh-fab::before{', '#sgbh-helper-root .sgbh-fab:hover{', '#sgbh-helper-root .sgbh-fab:active{', '#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]{', '#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]:hover{']`，逐个 `cssText.indexOf(sel) !== -1` 且 `< cssText.indexOf(DRAG_RULE)` |
| AC-FV-04 | 新规则里没有 `!important`：`chunk.indexOf('!important') === -1`；抑制规则文本仍逐字存在（`cssText.indexOf('#sgbh-helper-root .sgbh-fab-dragging:hover{background-color:#0f172a;border-color:#334155;color:#f1f5f9}') !== -1`，与 `AC-FD-12` 同串） |

### 10.2 逐态参数

| AC | 断言 |
|---|---|
| AC-FV-05 | idle 底座关键值齐全：`chunk` 含 `display:flex`、`align-items:center`、`justify-content:center`、`position:relative`、`width:40px`、`height:40px`、`box-sizing:border-box`、`border-radius:9999px`、`border:1px solid #334155`、`background-color:#0f172a`、`color:#f1f5f9`、`font-size:0`、`line-height:0`、`cursor:pointer`、`user-select:none`、`background-image:linear-gradient(180deg,rgba(255,255,255,.08) 0%,rgba(255,255,255,0) 55%)`、`box-shadow:inset 0 1px 0 rgba(255,255,255,.10),inset 0 0 0 1px rgba(255,255,255,.04),0 0 0 1px rgba(2,6,23,.70),0 3px 8px rgba(2,6,23,.55)`（逐条 `indexOf !== -1`） |
| AC-FV-06 | 背景只走 `background-color`、渐变只走 `background-image`：`chunk.indexOf('background:') === -1`（`background-color:` / `background-image:` 不含这个子串，`background:` 简写会命中） |
| AC-FV-07 | hover：`chunk` 含 `#sgbh-helper-root .sgbh-fab:hover{background-color:#273449;border-color:#475569;color:#f8fafc;box-shadow:inset 0 1px 0 rgba(255,255,255,.14),inset 0 0 0 1px rgba(255,255,255,.06),0 0 0 1px rgba(2,6,23,.70),0 6px 14px rgba(2,6,23,.60)}`（逐字） |
| AC-FV-08 | active：`chunk` 含 `#sgbh-helper-root .sgbh-fab:active{background-color:#334155;border-color:#64748b;transform:scale(.97);box-shadow:inset 0 2px 4px rgba(2,6,23,.45),0 0 0 1px rgba(2,6,23,.70),0 1px 3px rgba(2,6,23,.50)}`（逐字） |
| AC-FV-09 | running 含 4px 光环：`chunk` 含 `#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]{background-color:#0369a1;border-color:#38bdf8;color:#f8fafc;box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 0 0 1px rgba(2,6,23,.75),0 0 0 4px rgba(56,189,248,.22),0 4px 12px rgba(2,6,23,.60)}`（逐字，`0 0 0 4px rgba(56,189,248,.22)` 是光环锚点） |
| AC-FV-10 | running + hover 含 5px 光环：`chunk` 含 `#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]:hover{box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 0 0 1px rgba(2,6,23,.75),0 0 0 5px rgba(56,189,248,.32),0 6px 16px rgba(2,6,23,.62)}`（逐字） |
| AC-FV-11 | 选择器次序：`cssText.indexOf('.sgbh-fab:hover{') < cssText.indexOf('.sgbh-fab[data-sgbh-fab-running="1"]{')` 且后者 `< cssText.indexOf('.sgbh-fab[data-sgbh-fab-running="1"]:hover{')`（运行时 hover 不被 hover 规则吃掉） |
| AC-FV-12 | 只用 CSS 过渡：`chunk` 含 `transition:background-color .15s cubic-bezier(.4,0,.2,1)` 与 `transform .12s cubic-bezier(.4,0,.2,1)`；`chunk` 不含 `@keyframes`、不含 `animation:`；`userscript/sgbh-helper.src.user.js` 全文 `requestAnimationFrame` 出现 0 次（既有基线就是 0）；`Scheduler.list()` 里没有 `/fab/i` 的任务、`ui.panel-refresh` 仍是 2000ms |

### 10.3 图标（`::before` 与 data URI）

| AC | 断言 |
|---|---|
| AC-FV-13 | 图标载体规则在：`chunk` 含 `#sgbh-helper-root .sgbh-fab::before{content:'';`，且 `::before` 规则里含 `position:absolute`、`left:50%`、`top:50%`、`width:22px`、`height:22px`、`margin:-11px 0 0 -11px`、`display:block`、`background-repeat:no-repeat`、`background-position:center`、`background-size:22px 22px`、`opacity:.94` |
| AC-FV-14 | 图标是 data URI 且不引外部资源：`chunk` 里 `url(` 恰出现 1 次；存在 `background-image:url("data:image/svg+xml,`；`chunk` 不含 `@import`；`chunk` 不含 `url(http`、`url("http`、`url('http` |
| AC-FV-15 | 冰花几何（把 URI 负载 `decodeURIComponent` 成 SVG 串后断言）：以 `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'>` 开头、以 `</svg>` 结尾；含 `<g fill='none' stroke='#f1f5f9' stroke-width='2.2' stroke-linecap='round'>`；`(svg.match(/<path /g) \|\| []).length === 6`；6 个 `transform='rotate(a 12 12)'` 的 `a` 排序后等于 `0,60,120,180,240,300`；6 个 `d='M12 12V2.8M12 6.2 9.9 4.4M12 6.2l2.1-1.8'` 全部一致（6 主枝 + 每枝 2 小叉） |
| AC-FV-16 | 逐个 URI 逐字一致：`chunk.indexOf(FV_URI) !== -1`，`FV_URI` 为 §9.3 代码块里那条 899 字符的整串（`url("…")` 含引号）；`FV_URI.length === 899` |
| AC-FV-17 | 图标颜色固定、且刷新不重写样式块：`chunk` 含 `stroke=%27%23f1f5f9%27`；`chunk` 不含 `currentColor`、不含 `mask-image`、不含 `mask:`；连续两次 `runtime.refreshFabStateFn()` 前后 `uiCls.textContent` 全等（`::before` 规则与 URI 原样在位） |

### 10.4 徽标与 DOM

| AC | 断言 |
|---|---|
| AC-FV-18 | 徽标 11px / 2px：非运行态下 `badge.style.width === '11px'`、`badge.style.height === '11px'`、`badge.style.border === '2px solid #0f172a'`；其余内联值不变 —— `badge.style.position === 'absolute'`、`top === '-2px'`、`right === '-2px'`、`borderRadius === '9999px'`、`background === '#38bdf8'`、`display === 'none'` |
| AC-FV-19 | 无新 DOM 节点、字标节点仍在：`fab.children.length === 1`；`badge.getAttribute('data-sgbh-fab-badge') === '1'`；`fab.children[0] === badge`；`fab.textContent === 'sgbh'`（隐藏靠 CSS `font-size:0`，不删文本） |
| AC-FV-20 | 徽标显隐逻辑不变（`AC-FD-46` 不翻红）：`runtime.searchSessionRally = { mode: 'rally' }` + `refreshFabStateFn()` → `badge.style.display === 'block'`；置空后再调 → `'none'` |

### 10.5 边界与回归

| AC | 断言 |
|---|---|
| AC-FV-21 | 无新钩子：按 `AC-FD-44` 的口径收集 document 级 `[data-sgbh-*]` 去重属性名，`length === 180`，`/fab/` 命中的仍恰为 `data-sgbh-fab-badge,data-sgbh-fab-running` 两项；`/drag\|fab-pos\|fab-visual\|fab-icon/` 命中 0 项；`userscript/sgbh-helper.src.user.js` 含 `sgbh-fab` 且不含 `data-sgbh-fab-visual` |
| AC-FV-22 | 尺寸与位置不变：`fab.style.width` 与 `fab.style.height` 为 `undefined` 或 `''`（不写内联尺寸）；`root.style.left === '1144px'`、`top === '744px'`、`right === 'auto'`、`bottom === 'auto'`、`boxSizing === 'border-box'`（`U-P10` 不翻红）；`runtime.fabReflowFn()` 返回的 `corner` 仍 `bottom-right`、`panelLeft === 744`、`panelTop === 156` |
| AC-FV-23 | 不给 `root` 加会改 `fixed` 包含块的属性：`root.style.transform`、`filter`、`willChange`、`contain` 四项均为 `undefined` 或 `''`；`chunk` 里不出现 `#sgbh-helper-root{`（单独对 root 出规则）；`chunk` 里 `transform` 只出现在 `.sgbh-fab:active` 的 `scale(.97)` 与 `transition` 列表里 —— `(chunk.match(/transform:scale/g) \|\| []).length === 1` |
| AC-FV-24 | idle 无内联底色 / 描边 / 字色：boot 完成（无运行会话）后 `fab.style.background === ''`、`fab.style.borderColor === ''`、`fab.style.color === ''`，且 `fab.style.backgroundColor` 为 `undefined` 或 `''`（视觉层不写内联色） |
| AC-FV-25 | 运行态内联真源不变：`runtime.searchSessionRally = { mode: 'rally' }` + `refreshFabStateFn()` → `fab.style.background === '#0369a1'`、`fab.style.borderColor === '#38bdf8'`、`fab.style.color === '#f8fafc'`、`fab.getAttribute('data-sgbh-fab-running') === '1'`；置空后再调 → 三者回到 `''`、属性 `'0'` |
| AC-FV-26 | `sgbh-fab` 与拖动共存：一次完整拖动（`pointerdown` → `pointermove` → `pointerup`）前后 `/(^\|\s)sgbh-fab(\s\|$)/.test(fab.className)` 恒为真；拖动中 `(String(fab.className).match(/sgbh-fab-dragging/g) \|\| []).length === 1`；`pointerup` 后 `sgbh-fab-dragging` 归 0 且 `sgbh-fab` 仍在 |
| AC-FV-27 | 抑制规则仍是最后一条 FAB 规则：`cssText.indexOf(DRAG_RULE)` 大于全部 `SEL`（AC-FV-03）的 index 且大于 `cssText.indexOf('#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]:hover{')`；抑制规则逐字串（AC-FV-04）仍在；`AC-FD-12` 的断言不翻红 |
| AC-FV-28 | 源文件无新增外部资源：`userscript/sgbh-helper.src.user.js` 全文按 `https?://[^'"\s)<>]+` 收集的多重集，与本次改动前基线的差集恰为 1 条 —— 该条以 `http://www.w3.org/2000/svg` 开头（基线为 `https://www.wanyiwan.top/` ×1、`https://www.wanyiwan.top/game/*` ×1、`https://github.com/gythialy/sgbh-helper` ×2，三者的计数不变）。**口径说明**：data URI 里的 `%27`（编码单引号）不是引号字符，正则从 `xmlns` 一路吃到 URI 末尾的 `"`，所以收集出来的是 209 字符的长串而不是 10 条的 `http://www.w3.org/2000/svg`；断言因此写「差集恰 1 条 + 该条以 `http://www.w3.org/2000/svg` 开头」，它整段都在 `data:image/svg+xml,` 之内，只作 SVG 的 XML 命名空间、不是网络请求；`chunk` 里 `url(` 仅 1 次（AC-FV-14） |
| AC-FV-29 | 视觉层无副作用：以 boot 完成后的计数为基线，两次 `refreshFabStateFn()` 期间 —— `logs.length` 不变、`env.calls.sendMsg.length` 不变、`localStorage.getItem` / `setItem` 调用次数不变、`GM_getValue` / `GM_setValue` 调用 0 次、`Scheduler.list()` 的任务 id 集合不变（无 `/fab/i`）；另加一条：boot 全程的 `GM_setValue` 里没有 `fab` / `visual` / `icon` 键（boot 自身那次既有 `sgbh_boot_probe_v1` 写盘在本功能之前就有，不属于视觉层，不能算进「全程 0 次」） |
| AC-FV-30 | 既有断言全绿：`U-M1` ～ `U-M3`（`uiCls` 存在 + 两条 `[data-sgbh-tabs-row]` 规则）文字的串仍在 `cssText`；`U-P10`（`root.style.boxSizing === 'border-box'`）、`U-P11`（`#sgbh-helper-root …box-sizing` 规则仍在）、`U-N4`（`logBox.style.height === 'calc(72vh - 210px)'`）仍成立；`D-10` 三条（183 枚）仍成立；`U-FD` 组 47 条一条不删 |
