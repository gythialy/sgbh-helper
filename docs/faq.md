# 开发问题与解决方案（FAQ）

本文按「问题描述 / 原因分析 / 解决方案」汇总当前版本（1.0.0）仍在生效的排障结论。取证细节与测试计数见 [dev-notes.md](dev-notes.md)，产品行为真源见 [feature-spec.md](feature-spec.md) 与 [product/decisions/](product/decisions/)。

> 状态说明：**已解决**表示当前代码 / 文档已落地；**待真机**表示已定口径但还需活动窗口验证；**保留**表示按产品决策维持现状或仅作诊断。

## 目录

- [1. 构建、工具链与发布](#1-构建工具链与发布)
- [2. APK 静态分析](#2-apk-静态分析)
- [3. 模块定位的同名陷阱](#3-模块定位的同名陷阱)
- [4. 协议、数据与运行状态](#4-协议数据与运行状态)
- [5. 自动化功能](#5-自动化功能)
- [6. UI、交互与配置](#6-ui交互与配置)
- [7. 测试、日志与探针](#7-测试日志与探针)
- [8. 遗留问题编号对照（R-01～R-23）](#8-遗留问题编号对照r-01r-23)

---

## 1. 构建、工具链与发布

### Q1. 为什么不能直接修改 `userscript/sgbh-helper.src.user.js`？

- **问题描述**：直接编辑拼装产物或分发件后，下一次构建会覆盖修改，`build --check` 也会报不一致。
- **原因分析**：真实源码是 `userscript/src/*.js` 的闭包分片（42 个片段，按文件名排序）；`userscript/sgbh-helper.src.user.js` 和 `userscript/sgbh-helper.user.js` 都由 `userscript/build.mjs` 生成。
- **解决方案**：只改 `userscript/src/` 下对应片段，然后运行：

```bash
node userscript/build.mjs --dist
node userscript/build.mjs --check
```

### Q2. 为什么门禁全绿，用户安装的脚本却还是旧版？

- **问题描述**：只拼装源码、没有重新生成分发件时，旧 `userscript/sgbh-helper.user.js` 会继续被 Tampermonkey 加载。
- **原因分析**：`--check` 如果只比较源码拼装结果，会漏掉分发件过期；分发件还受 gzip 体积限制。
- **解决方案**：`build --check` 已把分发件纳入逐字节校验，并用同一套 `oxc-minify` 参数重算比对；分发件 gzip 上限 300 KiB（`307200 B`）。修改后先跑 `--dist`，再跑 `--check`。

### Q3. 版本号改动为什么总有不一致？

- **问题描述**：只改一处版本号时，面板标题、脚本元数据或规格文档仍显示旧版本。
- **原因分析**：版本号分散在元数据块、运行时常量和 UI 标题中，规格文档还有当前版本记录。
- **解决方案**：四处同步：

  - `userscript/src/00-meta-head.js` 的 `@version`
  - `userscript/src/12-sys-bridge.js` 的 `SCRIPT_VERSION`
  - `userscript/src/60-ui-frame.js` 的面板标题
  - `docs/feature-spec.md` 顶部当前版本

### Q4. 为什么新增空 catch 会被门禁拒绝？

- **问题描述**：`node userscript/build.mjs --check` 或 `npm run lint` 报空 catch / 静默吞异常。
- **原因分析**：try 体超过 3 行的空 catch 会隐藏异常；`catch` 只写 `return 默认值` 的静默降级也会掩盖失败。项目要求异常必须留痕或向上抛出。
- **解决方案**：运行路径的异常调用 `warnSwallowed(site, err)`（已有节流 WARN），或直接抛出。存量违规见 `tools/silent-catch-baseline.json` 与 `tools/silent-catch-swallow-baseline.json`；用 `--report` 查看，用 `--update-baseline` / `--update-swallow-baseline` 仅处理确认的存量，不能借更新基线掩盖新增违规。

### Q5. GitHub Actions 出现 Node.js 20 弃用警告或 Action 版本漂移怎么办？

- **问题描述**：workflow 运行日志提示 `actions/checkout@v4` 等使用 Node.js 20 运行时被强制升级；或者 `@v4` 这类移动 tag 被上游重新指向。
- **原因分析**：旧版 Action 仍声明 Node 20；tag 可被重写，供应链不可固定。
- **解决方案**：按 `github-repo-init` 技能现取最新 release tag 对应的 40 位 commit SHA，写成 `uses: owner/repo@<40位SHA>  # vX.Y.Z`，并同步升级 Node 版本与 `npm ci`。当前 workflow 已固定 checkout `v7.0.1`、setup-node `v7.2.0`、cache `v6.1.0`、upload-artifact `v7.0.2`、download-artifact `v8.0.2`，CI 使用 Node 26。升级后用 `actionlint` 复核。

### Q6. 脚本图标或新增文案导致分发包逼近 gzip 上限怎么办？

- **问题描述**：脚本图标、提示文案等使 `userscript/sgbh-helper.user.js` gzip 变大，接近 `307200 B` 上限。
- **原因分析**：分发件每次页面加载都要下载，内嵌 PNG/长文案按字节占用预算；base64 图标还有编码膨胀。
- **解决方案**：先删重复 / 无用代码与文案，再考虑压缩图标（更小尺寸 / 减少调色板）或合并字符串资源；不要优先放宽上限。当前 gzip 余量以 `build --check` 输出为准（1.0.0 实测 306194 B）。

---

## 2. APK 静态分析

### Q7. 为什么从 DEX / Java 层找不到 XXTEA key？

- **问题描述**：从 DEX 或常见 decryptor 脚本里找不到 XXTEA key，`xxtea` / `setXXTEA` 等符号检查为 0。
- **原因分析**：key 不在 Java 层，而在原生库 `libcocos.so`；DEX 中 `decrypt` 命中都只是无关 SDK（AES 工具、OAID、友盟、Robust 等）。
- **解决方案**：对 `libcocos.so` 可打印字符串按 16 字符窗口试解最小 `.jsc`，由 `本地私有解密脚本 bruteforce` 多进程执行；本版本第 104649 个候选命中。key 只留本机，不写入仓库、不上传 gist。

### Q8. 旧 Frida 脚本为什么不可用？

- **问题描述**：旧版 2.x Frida 脚本找不到目标符号或导出函数。
- **原因分析**：`libcocos.so` 被 stripped，setter 符号链不存在；旧脚本硬编码 `libcocos2djs.so` 与 `xxtea_decrypt`，本库均不成立。
- **解决方案**：主路径使用静态 bruteforce；Frida 仅作兜底预案，未启用。详见 `analysis/docs/PIPELINE.md` 与 `docs/analysis/README.md`。

### Q9. XXTEA 解密结果为空或乱码？

- **问题描述**：按常见实现解密后明文为空、乱码，或长度字段读成巨大值。
- **原因分析**：Cocos 的 XXTEA 按小端 32 位字处理数据与 key，长度在最后一个字里，明文尾部补 `\0` 到 4 字节对齐。
- **解决方案**：`本地私有解密脚本` 统一使用小端实现；校验方式为重新解密全部 97 个 bundle，与 本地私有 MANIFEST 的 sha256 逐项比对，并确认 `scripts.js` 通过 `node --check`。

### Q10. 解密 / 格式化工具对 Node 版本有要求吗？

- **问题描述**：在较新 Node 下运行 `webcrack` 直接退出或失败。
- **原因分析**：分析链中的 `webcrack` 需要 Node 24；而仓库 CI / 当前开发环境使用 Node 26，两者不是同一运行要求。
- **解决方案**：格式化归档产物时按分析文档使用 Node 24.15.0；key 恢复使用脚本自带 Python 多进程实现，不需要本地构建 `reverse` 工具。详见 `docs/analysis/README.md`。

### Q11. 为什么不用在线反编译或通用 Unity 工具？

- **问题描述**：在线反编译服务需要上传 APK；AssetRipper / AssetStudio 无法处理 Cocos 产物。
- **原因分析**：在线服务与「明文与 key 只留在本机」的约束冲突；AssetRipper / AssetStudio 是 Unity 专用工具，与 Cocos 打包链无关。
- **解决方案**：排除这两条路线，保留本地静态分析与 `analysis/docs/REPRODUCE.md` 的可复现流程。

---

## 3. 模块定位的同名陷阱

### Q12. “藏宝图”“宝藏”代码为什么总落到藏品系统？

- **问题描述**：搜索 `treasure` 时经常命中藏品养成、地图宝藏或活动宝箱，改错模块。
- **原因分析**：游戏里有三条同名线：
  - 藏品养成：`lord_treasure_data.ts`、`lord_treasure_proxy.ts`（分组、等级、玉石孔位、战力，无坐标 / 归属）。
  - 地图宝藏：`MapNodePubgTreasureData.ts`、`MapNodePubgTreasureEntity.ts`、`MapPubgDataManager.ts`（含 `treasureType`、`position`、`ownerId`、`armyId`、`isPicked`；节点名 `MapNodePubgTreasure_<gridX>:<gridY>`）。
  - 活动宝箱：走掉落组配置，与开箱概率同链。
- **解决方案**：结合模块名与字段名定位，不只按中文名 / 关键词搜索；地图宝藏界面以网页运行时字段为准。详见 `docs/dev-notes.md` §3.1。

### Q13. 马车（商队）为什么按节点名识别会漏、又会误认？

- **问题描述**：按节点名包含 `caravan` 或「马车」找商队候选，会漏掉商队，或把孙策这类特殊英雄的 `march` 节点当成马车。
- **原因分析**：商队走行军实体，判别字段是 `marchData.armyType`（`PsArmyType.CARAVAN_TRADE` 为个人，`ALLIANCE_CARAVAN_TRADE` 为同盟），不是独立节点类型；行军模块内没有节点名赋值，运行时节点名疑来自预制体 `mapWagon_*`。裸 `/march/` 命中的是任意行军，含特殊英雄目标。
- **解决方案**：`collectCaravanNodes` **不再认裸 `/march/`**，只认路径 / 节点名命中 `caravan|mapWagon|caravantrade|alliancecaravan|马车`，或组件 `marchData` 带 `caravanTrade` / `caravanPlunder` / `allianceCaravanPlunder` 字段；面板（场景）候选还须过 `caravanPanelStructuredOk`（已有 `caravanId`，或结构化里有 `metaId` / `wagonCount > 0` / `bePlunderCount` / `armyKind` / `armyType` 含 `CARAVAN`）。数据来源：个人取 `caravanPlunder.trade`，同盟取 `allianceCaravanPlunder.roleInfo`，`deliver_goods_system_manager.ts` 持有 `PsCaravan`。页面表现（同盟 5 节车厢、`fire` 子节点）只作辅助校验。详见 `docs/feature-spec.md` §3.5。

### Q14. 为什么角色 ID 会读到别人的？

- **问题描述**：脚本按通用节点名查找当前玩家 ID，可能把他人 GVG 信息窗的 ID 当成当前登录角色。
- **原因分析**：角色 ID 至少有三处入口：自身档案页 `uie_ui_archive.ts`（`_main_widget.top._player_id:lab`）、自身设置页 `uie_ui_setting.ts`（`Sprite-002._player_id:lab`）、他人 GVG 信息窗 `uie_ui_worldmap_gvg_player_info.ts`（与档案页同后缀）。原跳过规则不排除第三处。
- **解决方案**：在运行时结合祖先链的面板标识（`resourceFile` 或面板标识）收窄入口；身份未确认时保持锁定，不执行依赖当前身份的自动行为。待确认项见 `docs/feature-spec.md` §5。

---

## 4. 协议、数据与运行状态

### Q15. 场景对象为什么不能跨帧缓存？

- **问题描述**：缓存场景对象后，切换场景时后续定位全部落空。
- **原因分析**：`20-discovery-identity.js` 中 `scene` 需要每次重取；场景切换后旧对象已失效。
- **解决方案**：每次重新获取当前 `scene`；只有明确由事件失效的缓存才跨帧保留，并在场景变化时更新。

### Q16. 滚轮“没动”与“读不到”为什么必须区别处理？

- **问题描述**：滚轮偏移读到 `null` 时当成 0，或重复滚动导致跳错容器。
- **原因分析**：把“读不到偏移”当 0 会误判为 no-op，错误切换到下一个候选容器；原生 no-op 与派发失败时若不补发一次会空转，重复补发又会过度滚动。
- **解决方案**（`21-wheel-keybind.js`）：
  - 读不到 offset 返回 `null`，不当成 0。
  - 回读可用时必须真正移动 ≥1px 才算成功；回读不可用时按成功处理，避免空转。
  - 只有 fallback（native no-op 或派发失败）且 offset 确实变化时才补发一次。
  - 滚动目标按前景层级与嵌套顺序选择；`wheel/hit` 明细不入日志缓冲。

### Q17. 消息键传字符串为什么不生效？

- **问题描述**：调用 `regMsgHandler` / `sendMsg` 后没有报错，但回包处理器永远不触发。
- **原因分析**：`40-mobcamp-core.js` 的兜底 `msgKey` 必须是数字；字符串键不会匹配游戏消息注册。另 `CgMapNodeDetail(335)` 回包 `GcMapNodeDetail(336)` 的 `nodeType` 必须用回包原值（流寇 2 / 营寨 6），不能用 `PsMapNodeType.NPC` 覆盖。
- **解决方案**：统一以数字消息键注册 / 发送；节点类型从回包读取，不自行推断。详见 `docs/dev-notes.md` §4.3。

### Q18. 为什么“之前 peek 成功过”不能直接发兵？

- **问题描述**：沿用历史成功记录或同一批里重复用同一英雄，导致第 2 队 `hero-busy` 或发兵无效。
- **原因分析**：搜索结果可能过旧（`stale=true`），历史成功不能证明当前候选仍有效；同批两队使用同一英雄必然冲突。
- **解决方案**：发兵前必须校验当次 peek 结果；`stale=true` 不直接发兵；同批内同一英雄不能被两个预设重复使用。

### Q19. 行军队列上限读不到时为什么不能按 0 处理？

- **问题描述**：队列全锁或上限读不到时，搜索 / 派队被无效上限卡死。
- **原因分析**：把读不到的上限算成 0 或 `null` 会使任务误判“没有余位”。
- **解决方案**：上限读不到时回退到探索事件等级或保守未知态；不把未知当 0。参数字段读取失败保留 `null` 并写原因，不用默认值伪装成功。

### Q20. 候选缓存为什么不能覆盖实时路线？

- **问题描述**：缓存 miss 时退回候选行，坐标 / 状态滞后，覆盖掉更新的实时数据。
- **原因分析**：候选行快照与路线缓存新鲜度不同，路线缓存应优先；候选行只在实时数据缺失时兜底。
- **解决方案**：缓存 miss 退回候选行但不覆盖路线；`caravan.topN` 配置字段已移除，旧存档 / 旧导入里的值一律忽略（见 `docs/feature-spec.md` §3.12）。马车的品质与筛选口径另见 Q43。

### Q21. “不能派（上限未知）”与“可发数为 0”为什么要分开？

- **问题描述**：能力上限未知且可发数为 0 时，UI 与可发数正常为 0 的状态显示相同，用户无法判断是能力未知还是确实没位。
- **原因分析**：`61-ui-settings.js` 需要区分 `capacityUnknown` 与普通 0。
- **解决方案**：`capacityUnknown && 可发数 === 0` 显示“不能派（上限未知）”；能力上限可读时按真实值显示。

### Q22. 地图边界读不到时为什么不能全部放行或全部拒绝？

- **问题描述**：边界未知时越界格与合法格判断出错，可能无效跳转或漏扫。
- **原因分析**：`12-sys-bridge.js` 的 bounds 已知时判断 `x<0 || y<0 || x>width-1 || y>height-1`；bounds 未知时必须保守。
- **解决方案**：bounds 未知时只拒负坐标，正坐标放行；有 `WorldMap` 数据时按真实宽高判越界。详见 `docs/dev-notes.md` §4.8。

### Q23. Int64 文本为什么统一成无符号口径？

- **问题描述**：同一 `Int64` 在 buffer、low/high、裸结构、`toString()`、`valueOf()` 下生成不同字符串，导致同一坑位分裂成两条记录，选中态 / 删除标记丢失。
- **原因分析**：官方 `int64.ts` 的 `toString()` 对负值输出有符号 `-1`；而 uid 只应为正数，出现负值来自把 8 字节按补码读。`10-core.js` 的 `idTextOf` 若按有符号口径会同时出现 `'-1'` 与 `'18446744073709551615'`。
- **解决方案**：`idTextOf` 固定为无符号 64 位补码文本，所有形态（如 `{low:-1,high:-1}`、8 字节全 `0xFF`、`toString:()=>'-1'`、裸 `-1`、`-1n`）统一为 `18446744073709551615`。超出 u64 范围返回空串并写一次 `int64/range` WARN。调用方不要把该文本直接回传给游戏（见 Q24）。

### Q24. `new Int64("长数字文本")` 为什么把 ID 放大约 1060 倍？

- **问题描述**：藏宝图自动 help / rob 包已发出，但服务端按错误 ID 拒包。
- **原因分析**：官方 `int64.ts` 的 `setValue` 对字符串按十六进制解析（去掉可选 `0x` 前缀后按 16 位处理）；`new Int64("3806900000392248")` 被当成 `0x3806900000392248`，数值变大；超过 `2^53` 时 `toString()` 甚至输出 `Infinity`。
- **解决方案**（`30-antique-chat.js` 的 `antiqueInt64ArgOf`）：
  - 安全整数（≤ 2^53、`^\d+$`）：传 `number`，`via: 'Int64-number'`。
  - 超过 2^53：传 `'0x' + BigInt(txt).toString(16)`，`via: 'Int64-hex'`。
  - 没有 `Int64` 构造器、构造抛错或校验不一致：传十进制字符串，`via: 'string-decimal'`（`thrift_lite` 的 `i64ToZigzag` 对字符串走 `parseInt(t,10)`）。
  - 构造后校验 `String(arg)` 与目标文本一致，不一致写 10s 节流 WARN 并回退；`Infinity` 跳过字符串校验。

### Q25. 回包拿到却读不出 `code`，日志全显示 `code: null`？

- **问题描述**：宝藏发包后 `antique pit reply` 只有 `code: null, awaiting: 'retry'`，无法判断成功或失败。
- **原因分析**：旧版 `pitUnpackOf` 只查 `cc.NetUtils` 与 `win.sg`，任一缺失就无日志返回 `null`；回包可能到了但解包失败。
- **解决方案**：`30-antique-chat.js` 增加回退链：
  - NetUtils：`cc.NetUtils` → `sysExportOfTop(win,'NetUtils',['chunks:///_virtual/net_utils.ts','net_utils.ts','NetUtils'])`
  - sg：`win.sg` → `globalThis.sg` → `window.sg` → `cc.sg`
  - 失败写原因 `why`（`no-net-utils` / `no-sg` / `empty-reply` / `unpack-threw:<msg>`），5s 节流 WARN；`antique pit reply` 带 `unpackWhy/netVia/sgVia`。成功口径保持 `code===0` → done、`code!=0` → rollback、读不到 → retry，不猜测。

### Q26. 到点自动 help / rob 为什么仍返回 `code:9`？

- **问题描述**：加了 grace 仍在 `finishTime` 后自动 help/rob 失败，而稍后手动点或 30s 重试可成功；日志发现服务端原始状态仍是 `time`。
- **原因分析**：本地按 `finishTime` 重算成 `local:claim` 后提前发包，但服务端状态未切换；`rawStateKey` 为 `time` 时服务端会以 `code:9` 拒绝。
- **解决方案**：
  - `13-treasure-antique.js` 的 `candidatePass` 在重算前保留原始状态 `serverStateKey`。
  - `52b-session-treasure-auto.js` 的 `treasureAutoRawStateOf` 只认原始态；live `time` 只等待不发包。
  - 到点主动 `AntiqueProto.requestAlliancePits('treasure-due')` 刷新；`30-antique-chat.js` 对 `treasure-due` 调 `CgAllianceAntiquePit(true)` 强制刷新（节流 1.5s，其他原因 10s）。
  - `treasureAutoTaskTick` 等待期间主动 `PanelQueries.findTreasureCandidates(true)` 重扫，拿到原始 `claim` 同拍发送。
  - saved 快照保留 `finishTime + grace` 兜底，但 `help` 旧快照还需 live 扫描确认（见 Q29）。

### Q27. 为什么 `finishTime` 到点后还会早发？

- **问题描述**：`finishTime` 后过早发 help/rob 被服务端拒绝，30s 冷却后再试才成功。
- **原因分析**：服务端可领取 / 可劫掠状态不是精确等于 `finishTime`，还需要整秒对齐与抖动；早期固定 3000ms / 100ms 基线或随机 100–199ms 都不满足真机窗口。
- **解决方案**（`52b-session-treasure-auto.js`）：
  - `TREASURE_CLAIM_GRACE_JITTER_MIN_MS = 10`、`TREASURE_CLAIM_GRACE_JITTER_MS = 100`。
  - 按条目 `id/finishTime` 的 FNV-1a hash 得到稳定的 `[10, 100]`ms 抖动。
  - `treasureAutoDueAtOf(item) = Math.ceil(finishTime/1000)*1000 + grace`，先对齐下一刻整秒，再加抖动；无固定基线。
  - `claim` 无 `finishTime` 仍可立即发送；`claim` 的 pending / 冷却逻辑不变。

### Q28. `code:9` 后固定等 30s 太慢，如何重试与观测？

- **问题描述**：第一次 `code:9` 后缺少诊断字段，只能等 30s 冷却，且不知道是不是刷新了服务端状态。
- **原因分析**：`handlePitReply` 对 `code:9` 只按普通失败处理；sent 日志缺少原始状态与到点差值。
- **解决方案**：
  - `code === 9` 走快速阶梯重试 `1 → 2 → 4 → 8 → 15s`（上限 15s），`code:0` 清除重试计划，其他非 0 仍 30s 起指数退避。
  - `runtime.treasureAutoNextAt` / `runtime.treasureAutoCode9N` 记录重试状态；`code 9 retry scheduled` 日志带 `retryInMs/attempt`。
  - sent 日志增加 `rawStateKey/serverStateKey/stateKey/finishDeltaMs/dueDeltaMs`；刷新日志 `treasure due refresh` 带 `idMask/ok/throttled`；`antique/alliance-request` 带 `reason:treasure-due`/`forced:true`。

### Q29. saved 旧快照的 help 为什么不能直接发？

- **问题描述**：旧保存快照中的 help 目标已经失效或不在实时列表中，直接发送可能失败。
- **原因分析**：saved 快照只保留历史状态，缺少当前 live 扫描确认。
- **解决方案**：`maybeAutoAct` 在 `action==='help'` 且 `fromSaved===true || source==='saved'` 时要求 `treasureSavedViaOf(item, id).savedVia === 'live-scan'`（60s TTL 内实时扫描命中）；`rob` 的 `saved-marked` 口径保持不变。失败归入 `skipped.waiting`，不盲发。

---

## 5. 自动化功能

### Q30. 一键采集为什么反复搜索超时、从不成功出征？

- **问题描述**：`GcMapSearch` 回包到达时在途队列已空，被判孤儿丢弃（`search reply without pending request (ignored)`）；多轮搜索 0 次出征。
- **原因分析**：搜索回包归属与 `quick.pendingSearch` / 营寨 pending 未打通。
- **解决方案**：统一回包归属与 `owner`/`seq`/墓碑匹配（`18-quick-gather.js`、`41-mobcamp-reply-peek.js`）；终止时清理 pending 与后续定时器；失败换资源类型不冷却。详细口径见 `docs/feature-spec.md` §3.14 与 `tests/test-quick-gather.mjs`。

### Q31. 一键采集等级为什么会被重置成 7？

- **问题描述**：K 服已选 8/9 级，但启动后被改回 7，之后保存又写回 7。
- **原因分析**：K 状态尚未读到时 `QuickGather.levelLimitOf()` 返回 `official-default7`（max 7），`refreshQg()` 把内存中的 `resLevel` 直接覆盖成 7。
- **解决方案**：`official-default7` 只用于显示，不改写配置；读到真实上限后再按上限夹写回。上限公式为：默认 7；`SeasonMgr.getIsInKServer()` 为 8；且 `ZFSeasonMgr.getCurZFSeasonId() >= 3` 为 9，由 `QuickGather.levelLimitOf()` 单点返回。

### Q32. 日志为什么刷屏、缓冲为什么总被单类日志挤满？

- **问题描述**：`treasure/auto-task armed` 约 2.3 条/秒刷屏；`treasure/scan` / `antique/scan` 25 分钟上百条；`wheel/hit` 占 93%（1867/2000），一次排查需要的证据被挤掉。
- **原因分析**：旧判据用相对 `delayMs`，候选约 0.4s 刷新一次会不断 clear/re-arm；扫描日志每 3s 一条；`wheel/hit` 明细与高频探针和普通 DEBUG 同池竞争；旧缓冲上限 2000。
- **解决方案**：
  - `armedDueAt = armedAt + delayMs` 与 `now + want` 比较，改为按绝对到期时刻判断，不再因相对 remain 变小反复重排。
  - `treasure/scan` / `antique/scan` 改计数签名：变化 5s 节流一条，无变化 60s 心跳一条。
  - 日志缓冲上限 4000；`wheel/hit` 明细不入缓冲，30s 只留一条 `wheel/hit-summary`，`wheel/hit-flush` 末窗冲刷。
  - WARN/ERROR 与关键 tag 由独立环形保留，不被普通缓冲挤掉；关键诊断字段统一写入 `treasure/*`、`rally/*`、`wheel/*` 日志，导出 JSONL 供离线分析。

### Q33. 等待期 `idle` 日志为什么缺 `skipped`，`unknown-state` 快照为什么常驻？

- **问题描述**：`treasure/auto-action idle` 只有 `reason:waiting` 没有 `skipped` 分项；读不到状态的快照一直占候选位并标记 `unknown-state`。
- **原因分析**：等待分支字段不完整；旧快照回填前未按当前 `stateKey` 校验。
- **解决方案**：
  - 等待分支补 `skipped` 11 键（与 `maybeAutoAct` 同一词汇表，`quota` 等待期恒 0），判定顺序保持 state 先于 done。
  - `findTreasureCandidates` 回填历史快照前检查 `treasureStatePass().stateKey`，不在 `time/claim/goto` 内的一律不回填，写 `droppedUnknownState`；该计数不再触发 `clean` 强制写盘，待确认条目按签名变化 / 30s 节流写回。

### Q34. 聊天分享候选为什么总是全部 `expired`？

- **问题描述**：`chatShareCount:3`、`chatAddedCount:0`、`chatDroppedReasons:{expired:3}`，分享候选全被丢弃。
- **原因分析**：官方 `doShare` 带 `MapNodeData.finishTime`（毫秒、服务器时间轴），过期判断本身正确；但旧 `tsLess` 把所有 < 1e11 的数乘 1000，小值被当成 1970 年从而误判过期。
- **解决方案**：`tsLess` 与 `treasureTimeMsOf` 同尺度：> 1e11 按毫秒、> 1e9 按秒、否则 `null` 记 `bad-finish-time`；新增 `expiredAgeMs` 诊断。真机待验证项见 `docs/feature-spec.md` §5。

### Q35. 为什么集结加入候选全部丢失、tick 也卡顿？

- **问题描述**：`rally/proto-filter` 的候选被记成 `via:'error'`；`rally.session-tick` 每拍 300–480ms 超出预算，`rally/tick-slow` / `sched/urgent-cap` 连着出现。
- **原因分析**：`protoCandidatesCached → rallyPollMsOf → rallyEffectivePollMsOf → rallyAutoPollMsOf → protoCandidatesCached` 形成无限互递归，栈溢出被外层 catch 写成 `error`；同一拍内多次全场景遍历；tick 内部各段缺少分段计时与异常留痕。
- **解决方案**：TTL 改用配置里的 `manualOverride.pollMs`，不再调用 `rallyPollMsOf`；`rallyAutoPollMsOf` 加 re-entrancy guard；`protoIsLvBuMass` 的正则改 `indexOf`；tick 的 proto 三段各自 try/catch 并输出 `rally/proto-tick-error`，单项异常原因写 `via:'error:<message>'`；耗时通过分段探针定位。当前任务调度约定见 `docs/feature-spec.md` §3.13。

### Q36. 吕布虚弱期探针为什么会漏判，或把文本当证据？

- **问题描述**：屏幕已经显示“吕布虚弱状态 20:59:51”，探针仍返回 `found:false`；只用文本匹配会随界面变化失效。
- **原因分析**：旧探针只按节点路径匹配「弱点 / 虚弱」，数据源 `SanYingProxy.Ins` 的状态 / 阶段 / 缓存读取不完整；场景文本只应是诊断证据。更关键的是 `getCurBuffStageItem()` 返回的阶段对象同时含 `DAMAGE_DAMPEN(1)` 与 `DAMAGE_SURGE(2)` 两个子 buff，各有独立 `startTime/endTime`，旧实现只看阶段 `buff` 数组是否含 2，活动一进 `ACTIVING` 就误判虚弱期。
- **解决方案**：主来源为 `SanYingProxy.Ins`（`state` / `activiyType` / `readyOrOpen` / `stageEndTime` / `coolendTime` / `bufferData.getCurBuffStageItem()` 等），全程只读、不写任何游戏时间 / 面板字段；`found` 要求 `state === ACTIVING(3)` 且当前服务器时间落在 `DAMAGE_SURGE(2)` **子 buff 自身**的 `[startTime + 1000ms, endTime)` 内（1 秒保险窗是 2026-12-25 确认的到达时间口径）：仅 `DAMPEN(1)` 子窗激活时 `found:false` / `weakBasis:'buff-type-1'`；进入保险窗未满 1 秒时 `found:false` / `via:'sanying-buffer:cur:grace'` / `weakBasis:'surge-grace'`；`remainSec` 取子 buff `endTime − serverNow`；SURGE 子 buff 缺 `startTime/endTime` 时不猜激活（`via:'sanying-buffer:cur:surge-time-missing'`）；阶段 `buff` 列表为空按读取异常不放行（`weakBasis:'buff-unreadable'`），`state` 读不到也不放行。场景文本只记诊断，30s 节流，不置 `found`、不推 `remainSec`；旧的 5s 整对象缓存已删除，每次探测都用当前状态重算。`weakPeriodEnabled` 只在 `autoLaunchStrongest` 打开时生效。日志带 `activeBuffTypes/surgeStartTime/surgeEndTime`。

### Q37. 吕布自动发起 / 召唤为什么没有按预期发包？

- **问题描述**：自动召唤出了孙策却不发起集结；召唤包发送失败但日志看不出原因；`timeMetaId` 写死 `-1`；每日 50 次误拦自动召唤 / 发起。
- **原因分析**：
  - 召唤不发起曾受“武将数量”门禁影响；官方允许 0–3 名武将按预设发起。
  - 召唤包 `CgSummonSevenCapture.itemMetaId` 实际要求字符串，thrift `writeString` 收到数字会抛 `writeString called without a string/Buffer argument`。
  - 节点 `meta.rallyTime` 才是 `CfgAllianceWar` 的 `timeMetaId` 来源（首段如 503），`-1` 查不到配置。
  - “每日英雄集结次数 50”只约束普通加入集结，不应预拦自动召唤 / 发起。
- **解决方案**：去掉武将数量门禁（0 名时 `pkt.heroes = []`，士兵仍按预设派）；`summonSendSummonPkt` 将 `itemMetaId` 保持为 trim 后的 string 并传官方兜底；`timeMetaId` 取节点 `meta.rallyTime.split('|')[0]`，缺失时不发；删除召唤 / 发起的 `daily-limit` 预拦，由服务端判定拒绝 / 回退；失败日志在发包前填好 `msgType`（如 `7211`）。

### Q38. 宝藏保护范围 / 次数读不到时如何避免误拦？

- **问题描述**：次数读不到时自动任务可能被门禁拦死或直接乱发；旧主城距离占位规则可能误拦远处宝藏。
- **原因分析**：次数属于“未知即不可判”的数据；距离范围没有真机证据表明服务端按主城限制，旧占位常量只会误导。
- **解决方案**：次数读不到时按 PD-12 fail-open（照发并写 `null` 诊断）；已确认**不限制范围，整个大地图都可以帮助 / 劫掠**，`PROTECT_ZONE_HALF`、`withinProtectRange`、`protectZoneProbeOf` 与 `treasure/protect-zone-probe` 日志已删除；可用性只由协议 / 界面归属与状态决定。两个 compare 日志触发已放宽：`treasure-remain-sec` 支持多倒计时文本按 ±2s 唯一配对，`treasure-daily-remain` 兼容标签与数值拆分节点、平铺兄弟按最近关键字配对，并让 help/rob 各自记录本行 `sample`。详见 `docs/feature-spec.md` §3.6。

### Q39. 吕布自动加入为什么取消 30s 预设冷却与单轮 3 队上限？

- **问题描述**：打吕布是抢时间的活动，旧逻辑在成功使用某预设后 30s 内不再复用（`preset-reuse-cooldown`），且单轮最多尝试 3 队；多个目标出现时会白白等时间。
- **原因分析**：旧实现用时间冷却代替真实可用性判断；预设里的 3 名武将出征后游戏本身会标记为行军忙，回城后状态自然恢复。固定 30s 既不等于武将真正回城时间，也会错过抢集结窗口；固定 3 队上限也不是真实队列约束，真实上限是系统行军队列余位。
- **解决方案**：取消 `PROTO_PRESET_REUSE_MS` / `PROTO_SEND_MAX_PER_TICK` 与 `rallyProtoPresetUsedAt` 时间冷却；`rallyPickPresetOf(pj, usedKeys, { skipBusy: true, skipped })` 在勾选顺序上跳过武将行军中 / 缺失 / 状态未知的预设，继续选下一支；预设在武将回城后可立即复用。同拍内仍用 `usedPresetRound` 防同队连发；保持同目标重试冷却 1.5s 与两次发送间隔 ≥350ms，发送后按队列余位自动跟进直到队列满或无可用目标。已配置预设全部不可用时记 `no-preset-available`（带 `skipped` 明细），不回退托管队。最强队自动发起成功后的冷却按 B+C 组合：不设固定 15 秒，优先 `ownRallyActive` / `isRallyNow` 状态门禁，仅状态读不到时用 5 秒兜底；失败不冷却；关闭自动发起时清理 `ownRallyActive` 残留。

### Q40. 没有可用预设时，剩余队伍如何动态补队？

- **问题描述**：只预设了 A（最强预留）、B、C 时，系统队列还有 4 个空位；固定预设用尽后没有队伍可发，剩余名额空着。
- **原因分析**：旧实现只从预设缓存组队；`fillRemainingSlots` 只生成 `fillPlan` 日志，没接入真实发包。需要在不占用 A/B/C 武将、不超用兵力的前提下，从剩余武将池动态组建队伍。
- **解决方案**：固定预设按顺序优先；全部用尽 / 不可用时，若 `fillRemainingSlots !== false`，由 `51b-session-preset-reserve.js` 的 `rallyDynamicTeamPickOf` 动态补队：
  1. 武将：优先 `soldierType` 1(枪/步) / 2(骑) / 3(弓) 各 1 名，同兵种取战力最高；**缺兵种时用其他兵种（含兵种配置读不到者）按战力补足 3 人**，兵种不设硬限制；排除最强预留、所有已勾选固定预设、行军中 / 缺失 / 状态未知以及已派动态队的武将；连续补队通过动态武将账本去重，武将观察过行军忙后回城即可复用。
  2. 带兵上限：`rallyFormationCapacityOf` / `SearchSession.rallyFormationCapacityExport` 读单队容量；读不到就记 `dynamic-capacity-unknown` 跳过，不猜。
  3. 配兵：按 步:骑:弓 = 1:1:8 优先；兵种归类读 `CfgSoldier.type` 数字枚举（1=步 / 2=骑 / 3=弓，兼容名称字符串）；某兵种不足时用其它兵种补满，总量 = `min(上限, 可用兵力)`。
  4. 兵力账本：`rallyAutoSoldierAvailOf` 扣除最强预留并记录「已发出未反映」的士兵，随游戏可用兵力下降自动对账；连续 4 支动态队合计不超可用兵力。
  5. 仍受系统行军队列余位、350ms 发送间隔、1.5s 同目标重试冷却和队列满即停约束；无预设配置时也允许动态补队（`fillRemainingSlots` 默认开）。吕布己方集结不占用系统 6 队队列，系统队列满不影响己方发起。
  - 回归断言：`test-lvbu-plan.mjs` `L-FILL1`～`L-FILL26`、`L-G21`～`L-G23`。

### Q41. 没有指定目标时，如何动态选择加入哪支集结队伍？

- **问题描述**：没有加星 / 关注的指定目标时，需要从多个可加入集结里自动选出最值得加入的一支。
- **原因分析**：旧协议候选排序在加成之后用的是团队可发士兵（`availSendTotal`，同一拍对所有目标相同），没有比较目标还能接收多少兵；列表比较器也缺少这个字段，实际选队可能与加成 / 容量不匹配。
- **解决方案**：协议候选新增 `maxRallySoldierNum` 与 `leftSoldier = max(0, maxRallySoldierNum − carry)`。仅吕布集结生效：1) 能赶到；2) **`leftSoldier ≥ 我方本次可派出兵` 作为筛选条件，不足或容量未知跳过（保留 `target-capacity-*` 留痕）**；3) 在达标候选中取加成最高（`bonusPercent→bonus→addPercent`），加成相同不再比较空位 / 时间 / uid，保持原序取第一个；加星 / 关注指定目标仍固定在 layer 0 先选。吕布 / 普通候选混合时用完整确定顺序（层 → 可到达 → 吕布容量门槛 → 加成 → 吕布优先 → 非吕布原排序）。其他目标保持原排序（加成 → 剩余时间 → 空位 → 键）；协议排序（`52-session-join.js`）与合并列表比较器（`23-panel-queries.js`）同口径；`rally/proto-send` / `rally/proto-match` 日志带 `bonus` / `maxRallySoldierNum` / `leftSoldier`。断言：`test-rally.mjs` `R-Z1`～`R-Z14`。

### Q42. 吕布虚弱期自动参与集结仍会加入来不及在活动结束前到达的队伍？

- **问题描述**：自动参与集结的队伍若到达时间已过吕布活动结束时间，参加没有意义。
- **原因分析**：候选只按剩余时间窗、容量与加成筛选，未把官方 `arriveTime` 与 `activityEndTime` 比较；日志 `rally/proto-candidate` 还缺 `arriveAt` / `lvbuActivityEndAt` 字段。
- **解决方案**：候选附加 `arriveAt`（`md.arriveTime`，无效回落 `md.endTime`）与 `lvbuActivityEndAt`（`52c-session-lvbu-weak.js` 的 `lvbuActivityEndTimeOf` 读 `activityEndTime`）；候选门禁 `lvbu-arrival-after-end` 跳过并记 `rally/proto-skip`（`arriveAt` / `lvbuActivityEndAt` / `arriveOverMs` / `remainSec`），`proto-candidate` / `proto-send` 日志补字段；任一值读不到不拦。断言 `L-ARR1`～`L-ARR13`。

### Q43. 马车候选为什么只剩一辆，或该有的传奇看不到？

- **问题描述**：用户确认需求是「只保留传奇品质、数量不限」，但界面曾只出现一辆马车。
- **原因分析**：三条根因叠加 —— ① 协议数据里确实可能只有 1 条 `quality===5`（`caravan/candidates` 曾为 `discovered:12` / `protoLegendary:1`）；② 地图登记表的 `caravanStructuredOf` 只读 `cc.ConfigUtils`，网页版取不到，90 条条目 `quality=null`，全部进不了传奇候选；③ 多条同 `metaId` 的传奇被 `31-caravan.js` 的 `_haveMeta`、`22-map-sampler.js` 的 `instanceId = metaId/ownerIdMask` 与同签名距离合并、`23-panel-queries.js` 的 `path+坐标` 去重合并成一条；`GcCaravanPlunderList.alliancePlunder` 是单个 struct 而不是数组，旧代码按对象字段枚举，把 `roleInfo` 等嵌套对象也当成一辆辆商队，产出 7 条 quality 未知的假条目。
- **解决方案**：
  - 三入口与渲染门禁统一 `caravanLegendaryOf`（只认 `quality === 5`，proto 行同时要求 `legendary === true`；文本命中只在纯文本且 quality 未知时作兜底），数量不设上限；早先短暂放宽到史诗(4) + 传奇(5) 的口径已回退。
  - 配置读取改走 `cfgUtilsTop(win)`（先 `cc.ConfigUtils`，取不到用 `sysExportOfTop` 的 `ConfigUtils` 模块导出）与 `cfgEnumKeyTop(win, 'CaravanList'|'AllianceCaravanList')`，品质同时查个人与同盟两张表；`32-chat-at` 的 `langContentOf` 与 `50-session-core` 的 `protoHeroPowerOf` 用同一入口。
  - 身份唯一取真实 `caravanId`（协议 `w.id`/`trade.id`，场景 `trade.id`/`caravanId`/`md.id`），无真实 ID 时用节点 `nodeKey`（uuid / `_id` 或带兄弟序号路径），不再用 `metaId` / `ownerIdMask` 当唯一 ID，不做同签名距离合并；面板去重与最终合并按 `caravanId` / `nodeKey`；`alliancePlunder` 按**一辆**同盟商队处理（数组 / forEach 形态仅作兼容）。
  - 重新登录后坐标刷新：快照条目（`saved` / `registry`）本次会话有位置缓存就套用，没有就自动发位置请求；`caravanSnapLocDone` 保证本次会话只刷一次；回包 `status!=0` 视为失效并剔除。断言 `C-RELOGIN`。
  - 货物「未获取到」：`resRewards` 的资源 metaId（1~4，短 id）不在 `CfgItem` 里，旧代码按物品表查名必然为空；改按 `RewardData.getRewardType` 的位数分类，1~2 位走 `CfgResStatistics`（`currencyType` 对应行）取 `key` 的语言文本，`itemRewards` 仍走 `CfgItem`。断言 `CARGO2b` / `CARGO2c`。
  - 自己的马车不显示：按归属 id（协议 `row.roleId`、同盟 `roleInfo.roleId`、场景 `md.ownerId`、saved 快照 `ownerId`）与当前登录角色 id 比对，相等就在协议 / 登记表 / 面板 / saved 入口跳过；断言 `C-SELF`。
  - 坐标：无 raw Int64 的条目（`saved` / `scene-walk`）发位置请求时曾把十进制 `caravanId` 串直接交给 `Int64` 构造器（官方 `int64.ts` 按十六进制解析该串），服务端回 `status:1` → 一直「坐标未知」；统一改走 `int64ArgOfTop`（≤2^53 传 number、更大传 `0x`+hex）。缺坐标时状态段显示「位置未知」而不是「停留」。
  - 诊断：`qualityDistBySource = { registry, panel, protoList }` 在筛选前按来源统计品质分布（读不到记 `unknown`），用它区分「配置表没查到」（`unknown` 桶）与「查到了但不是传奇」（已知品质桶）；用 `tools/analyze-caravan-log.mjs` 汇总日志。定位根因时临时加的 `qualityProbe` 探针已在修复后删除。断言 `MULTI1`～`MULTI10`、`C-ALLY`、`C-QSYS`。详见 `docs/feature-spec.md` §3.5。

### Q44. 宝藏历史记录会一直堆积吗？

- **问题描述**：宝藏历史记录需要保留 10 小时后清除。
- **原因分析**：旧实现历史只按档案分桶、每档案上限 300 条，跨天不清，长期留存旧记录。
- **解决方案**：`TREASURE_OPS_HISTORY_TTL_MS = 10h`，读 / 写路径按 `at` 清理 ≥10 小时的记录并写回（含恰好 10 小时），300 条上限保留；`T28g/h` 与 `T28-TTL1`～`T28-TTL4` 覆盖。

---

## 6. UI、交互与配置

### Q45. 设置迁移后等级 / 目标勾选为什么丢失或被覆盖？

- **问题描述**：重登后流寇 / 山贼营寨等级、三枚“本次目标”勾选恢复不了；一键采集等级被改回 7。
- **原因分析**：等级控件曾在集结页，配置未写回当前档案；`sessionTargets` 未升为全局配置键；默认上限 7 在启动早期覆盖 `resLevel`。
- **解决方案**：
  - 流寇 / 山贼营寨等级控件移到总览各自启动卡，写当前档案 `mobHunt.level` / `campRaid.level` 并 `saveConfig()`；受 `npcRaidLevelLimit` 约束。
  - `sessionTargets` 升为全局配置键（默认 `{caravan:true, treasure:true, robSweep:false}`），`normalizeConfig` 只接受布尔，`loadConfig()` 读回 `runtime.sessionTargets`。
  - 一键采集 `official-default7` 只夹显示不改写配置（见 Q31）。

### Q46. 关注发起人为什么合并到“当前数据”，顺序如何固定？

- **问题描述**：关注发起人原本是独立卡片，占空间且与当前数据分离。
- **原因分析**：产品决定把关注发起人并成当前数据卡内的子区；随后该卡连同子区一起置顶到页头之下（总览第 2 个子节点）。
- **解决方案**：`62-ui-session-map.js` 去掉 `TW.card` 外框，改为带顶部分隔线的子区（保留 `data-sgbh-follow-card` / `data-sgbh-rally-follow-card` 等钩子）；`63-ui-candidates.js` 将其 `appendChild` 进 `loginCacheWrap`。`orderCandPageChildren` 顺序为 `cand-head → login-cache → rally-monitor → result-session → auto-card`（当前数据卡置顶；1.0.11 起网络延时压缩成一行并入当前数据卡栅格第 5 格，不再单独成卡；流寇 / 山贼营寨 / 召唤集结 / 一键采集合并为 `auto-card`「自动执行」卡内四行）。

### Q47. 界面出现内部代号、技术术语或重复提示怎么办？

- **问题描述**：用户界面（含 tooltip / aria-label / 空态 / 状态行）出现 `ChatAtList`、`CfgPveEventGroup`、`schema 1`、协议号、内部字段名、`msgKey` 等，用户看不懂。
- **原因分析**：调试字段直接透传到展示层；部分可见值重复写 range 或 tooltip。
- **解决方案**：按 `docs/product/decisions/2026-12-25-ui-copy-audit.md` 统一清理：
  - 用户文案不出现内部代号、类名、协议术语、错误码、内部字段；细节只进日志。
  - 统一用“未获取到 / 暂无”，资源用中文名（食物 / 木材 / 水源 / 铁矿），阶段 / 状态用中文映射。
  - 轮询显示 `自适应 400–3000ms（当前 {ms}ms）`；等级滑块 / 滚动步长正常态不重复 tooltip；错误终态不追加 `上次 E_…`。
  - 调试页「重算对比」左列 kind 用业务中文映射，未登记才回落原名；统计 / 日志 / 落盘 kind 原名不变。
  - `63-ui-candidates.js` 会话类「开始 / 停止」统一直接生效，不设内联确认块；不可逆写操作才保留确认。
  - 参考断言：`test-core-ui` U-S / U-T / AC-24、`test-mobcamp` F1、`test-summon-rally` SR-17。

### Q48. 重算对比中本地与服务器不一致是 bug 吗？

- **问题描述**：日志出现 `compare/treasure-state-recompute` mismatch（`local=claim / server=time`）。
- **原因分析**：这是本地按时间提前改判为 `claim`、服务端仍是 `time` 的预期信号；`ServerCompare` 用于记录两侧重算差异，不参与发送判定（发送仍以原始服务端状态为准）。
- **解决方案**：保留对比记录与 `serverStateKey` 诊断；不要用本地重算结果覆盖服务端原始态。展示层将 kind 转中文（`treasure-state-recompute` → 宝藏状态提前改判等）。规格见 `docs/server-compare-spec.md`。

### Q49. 悬浮球拖动与点击冲突、位置怎么持久化？

- **问题描述**：悬浮球拖动后误触发点击 / 面板弹出；位置在视口变化后越界；默认位置会变化。
- **原因分析**：需要区分真实拖动与点击，且位置键只应在拖动结束后写一次。
- **解决方案**：采用 Pointer Events、4px 拖动阈值、`pointerdown` 复位标志避免松手误开；位移只作用于 `#sgbh-helper-root`，夹取 8px；角落按浮球中心与视口中线判定，面板贴所在侧并放到浮球另一侧；默认右下角与现状逐像素一致；位置写 `sgbh_fab_pos_v1`（`{ v, x, y }`）存 localStorage，只拖动结束写一次并去重；脏数据回默认、越界只夹取。详见 `docs/fab-drag-spec.md` 与 `docs/product/decisions/2026-12-25-fab-drag-decisions.md`。

---

## 7. 测试、日志与探针

### Q50. 测试为什么不能用 Mock 框架，为什么不能留失效断言？

- **问题描述**：引入 Mock 框架后测试通过，但真实模块加载 / 消息链仍失败；功能删除后测试仍保留对已删钩子 / 旧清理行为的负向守护，数量多且重复。
- **原因分析**：本项目依赖游戏对象的生命周期、全局导出、消息注册与异步时序，Mock 替代真实入口会漏掉整链路错误；功能迭代后断言未同步清理，造成维护噪音。
- **解决方案**：统一使用 `tests/env.mjs` + `tests/harness.mjs` 的集成式桩环境，覆盖真实入口与消息调用；断言必须在回滚对应修复时失败，禁止弱化断言换取通过；功能删除后同步清理失效的负向断言与未使用辅助函数，只保留行为断言与当前状态 / DOM 序断言，并统一重复分组名。

### Q51. 已完成功能的诊断探针太多，如何精简？

- **问题描述**：马车 / 集结等已完成模块每次请求都写大段诊断日志，占缓冲且让代码臃肿。
- **原因分析**：探针是开发期可达性 / 字段确认工具，功能确认后不再需要全量输出。
- **解决方案**：删除 / 收缩已完成功能的纯诊断探针（马车 `caravan/proto-candidates`、`caravan/detail-probe`、`powerProbe`；集结 `rally/normal-join-probe`、`rally/join-hero-probe`、`rally/preset-probe` 大日志等），只保留功能读取、核心行为日志与未完成功能的诊断；用户主动“数据诊断”保留。逐节点 debug（如 `caravan panel node skipped`）改为计数摘要。

### Q52. 真机排查为什么不要依赖 DevTools 控制台？

- **问题描述**：页面定时器会清空控制台，用户在 DevTools 里看不到早期日志，也无法稳定复制诊断输出。
- **原因分析**：游戏页面自身会重置控制台上下文；DevTools 的 Keep log 也不保证跨页面 / 定时器保留。
- **解决方案**：排查证据统一写入 helper 自己的 JSONL 日志并从面板导出（`sgbh-helper-log-<runId>.jsonl`）；面板“数据诊断”可主动触发只读探针，结果同样进日志；马车日志可用 `node tools/analyze-caravan-log.mjs <log.jsonl> [--json]` 出摘要。不要要求用户在控制台执行代码或读 console。

### Q53. 宝藏回包缺 `code`（undefined）时为什么会每 5 分钟一包无限重试，怎么停？

- **问题描述**：真机 `run-my7xo7ir-k5nz` 里 `reward 385***661` 连发 15 次，`code:null / awaiting:'retry'`，间隔钉在 5 分钟。
- **原因分析**：回包只带 `id`（缺 `code`）→ `ok=null` → 不确认也不回退，只靠退避上限 300s 一直重试；该条目又是 `saved` 旧快照（已不在实时 self 列表）。
- **解决方案**：`handlePitReply` 按 `action:id` 记 `runtime.treasureAutoUnknownN`，回包日志带 `resKeys`（回包字段名）；连续 3 次（`TREASURE_AUTO_UNKNOWN_MAX`）写 `runtime.treasureAutoBlocked[action:id]` 并中止；`code===0` 清除计数与 block。blocked 条目在 `treasureAutoPendingOf` / `maybeAutoAct` / 等待期 idle 里计入 `skipped.blocked`，不再计待办、不再发包。断言 `T30-1`～`T30-8`。

### Q54. 宝藏回包 `code:12` 代表什么？为什么收到就清掉人工标记？

- **问题描述**：`rob 385***464` 连续 4 次 `code:12`，走 30s→60s→120s 重试。
- **原因分析**：官方 `GcAntiquePitHelp` 把 10/12 映射到 `COLLECTION_HELP_OTHER`（目标已被处理/不可操作）；旧实现把 12 当普通失败，继续退避重试并保留 `markedRob`。
- **解决方案**：`ok===false && code===12` → 立即 `treasureAutoBlocked[action:id]`（不再重试）、`rob` 清掉 `markedRob`、`pitSavedPersist('code-12')` 落盘，写 `auto stopped: target not operable (code 12)` 日志。断言 `T30-9`～`T30-13`。

### Q55. 自动山寨（山寨营寨）镜头恢复为什么改成不再立刻补跳？跳转为啥不再改缩放？

- **问题描述**：自动营寨每抓一次目标都会先短跳再恢复；真机上 `camera restore off target (backup restore once)` 反复出现，恢复路径同时还有一次缩放闪动。
- **原因分析**：① `mapJumpToGridTop` 调 `jumpToMapPos(x,y,0.2)` 不带 ortho，官方 `cameraMoveToPos` 缺省 ortho=2.6，跳转把当前缩放改掉、恢复再写回 `origin.ortho`；② 官方跳转恢复是 0.2s 动画，`campPeekRestoreCamera` 在刚返回时就采样 delta → 必然判 off-target → 立刻再 `groundRestore()` 一次（双跳/跳切）。
- **解决方案**：① 跳转前读 `utils.getCameraOrthoHeight()` 并作为 ortho 传入 `jumpToMapPos`（相机 fallback 分支也带）；② 官方跳转恢复路径不再立即补跳（`restoreVia === 'official-jump'` 时跳过 backup；promise reject 已有 `onReject → groundRestore` 兜底），非官方恢复仍补跳。断言 `G5-1`～`G5-6`。

### Q56. 总览页「服务器时刻」为什么一直是「暂无」？

- **问题描述**：网络延时卡的「延时」有时正常，但「服务器时刻」总是「暂无」。
- **原因分析**：`16-net-latency.js` 用 `CommonData.lastRevHeartBeatTime > 0` 做门禁；官方 `common_data.ts` 的 `CommonData` 没有这个字段（只有 getter `revHeartOffsetTime` / `c2sMsgOffsetTime` / `serverTimestamp`），真机恒不命中。测试桩伪造过该字段，掩盖了问题。
- **解决方案**：改读 `CommonData.revHeartOffsetTime` getter，门禁用 `serverTimestamp > 0`；`MsgMgr.getAvgNetRtt()` 缺失时回退 `c2sMsgOffsetTime`（半程 ×2）。见 `docs/net-latency-spec.md` §7，断言 `A13`/`A14`/`A15`/`A16`。

### Q57. 本地加星（收藏 / 星标）怎么导入导出？会不会直接写游戏 Storage？

- **问题描述**：加星名单不在 profile 配置里，需要随配置导入 / 导出一起带走，又不该为此单独加一套 UI。
- **原因分析**：加星由游戏持有（实时 `massDatas[].collectTime > 0` 与 Storage 键 `<ownRoleId>_alliance_war_collect<roleId>`）；官方没有按 roleId 加星的协议，只有条目方法 `AllianceWarMassData.setCollectTime(ms)`（`_uiAllianceWarItem*` 的 `onClickCollect` 遍历 `AllianceWarProxy.Instance.massDatas` 时调用，内部写 Storage 并 `trigger(ON_GC_ALLIANCEWAR_UPDATE)`）。
- **解决方案**：配置 envelope 增可选 `rallyStars: [{roleId,name}]`（导出始终带、可为空，没有单独的导出按钮）；导入时并集合并：对 `massDatas` 里 `attacker.roleId` 相同的条目调 `setCollectTime(CommonData.serverCurrTime)`（Storage 由游戏自己写），已加星 / 不在本盟（名单已知）/ 不在当前集结列表 / 非法与重复分别计数跳过；配置无变化但加星有新增不算 `E_NOOP`。详见 `docs/panel-ia-and-config-io-spec.md` §3.7。

### Q58. 服务端延时（请求延迟 / 响应延迟 / 时钟偏差）会不会让宝藏保护与劫掠误判？

- **结论**：不需要把延时显式加成发送门禁；到期判定用服务器时钟、live 条目由服务端状态（`serverStateKey === 'claim'`）把关、回包 `code 9/12`/缺 code 有停手与重试闭环，最坏只是多一次可重试失败（`docs/dev-notes.md` §16）。
- **边界（已收紧）**：`fromSaved` 快照没有实时状态，其到期余量取 `max(10–100ms 抖动, RTT/2)`（`treasureAutoOffsetUncMsOf` → `NetLatency.read().offsetUncMs`），不再在整秒边界提前发；live 条目不受 RTT/2 影响。
- **`code 1` 已停手**：官方 `GcAntiquePitHelp` 把 1 映射到 `COLLECTION_HELP_FAIL`（真机旧 saved 快照发早被拒），`handlePitReply` 与 `code 12` 同路：block 目标、rob 清内存与持久化标记、落盘，日志 `auto stopped: target not operable (code N)`。

### Q59. 「服务器时刻」显示 6 s 前，是服务器时钟误差这么大吗？

- **不是**。该值是官方 `CommonData.revHeartOffsetTime`（`dateNow − TCP.safeLastRevHeartBeatTime`），语义是「距上一次心跳回包」的新鲜度；官方心跳周期 `pf_tcp.HEART_BEAT_INTERVAL = 8` 秒，所以它在 0–8 s 之间锯齿变化属正常。
- **误差看 `offsetUncMs`（±RTT/2）**；`serverCurrTime = serverTimestamp + c2sMsgOffsetTime + revHeartOffsetTime` 里的 `revHeartOffsetTime` 正是用来补偿心跳之后流逝的时间，估值不随年龄变大而变差。日志里 36 s 的尖峰是心跳停顿（切后台节流 / 重连 / 离开地图），只降新鲜度不坏时钟。
- **显示已改**（1.0.7）：服务器时刻行 = `± 80 ms（心跳 4.1 s 前）`，把误差与年龄分开写，避免读成「服务器时间差 6 秒」。见 `docs/net-latency-spec.md` §7。

### Q60. 吕布的自动集结为什么要等「活动开始」后才跑？

- **问题描述**：三英战吕布活动未开始（准备/冷却期）时，脚本仍在尝试自动加入 / 自动发起吕布集结。
- **原因分析**：之前吕布候选只比对了 `arriveAt <= activityEndTime`，没有「活动已开始」门禁；活动前残留/可读的 `massDatas` 与 Boss 坐标会让自动加入与 `autoLaunchStrongest` 提前动作。
- **解决方案**（1.0.8，decode 依据）：多源判据、实时证据优先——`SanYingProxy.Ins.state === ACTIVING(3)`（`sanying_proxy.ts`；官方 boss 面板仅 ACTIVING 显示「集结」按钮 `but_mass`）；**本拍存在吕布集结**（有集结即活动已开始，`state` 只是推送缓存会滞后，真机 state=CAN_START 时已有 46+ 集结）；`allianceBossData` 时间窗 `activityStartTime <= serverCurrTime < activityEndTime`（无开始时间时 `activityEndTime > serverCurrTime`，即「开始后有剩余时间」）；`stageEndTime > serverCurrTime`。都没有才不放行。**1.0.12 修正**：READY(2) 准备期（真机 20:27/20:29 实例）`stageEndTime` 就是开战时刻、残留集结也不算已开始，新增未开始判据 `activityStartTime` 未到（官方 `AllianceBossData.readying`）或 `state===READY` → 一律拦。**结束判据优先**：`state === COOLING(4)` 或活动结束时间已过 → 即使 `massDatas` 还有残留吕布集结也不放行；「有吕布集结」这条证据只认新鲜候选（窗口内，`runtime.protoLvbuCount` 过期残留不计）。门禁作用于 `protoCandidateBlockOf`（自动加入 / 窗口）、`protoLvbuLaunchMaybe`（自动发起）与界面加星候选，跳过原因 `lvbu-activity-not-active` / `lvbu-activity-unknown`（自动发起每个早退 key 都留 `rally/lvbu-launch-reason`）。普通集结不受影响。


### Q61. 盟友在聊天里分享的藏宝图，为什么出现在「宝藏候选（他人）」里？

- **问题描述**：同联盟成员在世界/联盟频道分享的藏宝图，候选页被归到「他人」分组，状态显示「可抢劫」。
- **原因分析**：decode `MapNodeAntiqueData.doShare()` 的分享体是 JSON `{gridX, gridY, starLevel, name, finishTime, allianceId, metaId, antiquePitId}`；`ChatProto.treasureShares`（`30-antique-chat.js`）按 `sameAllianceOf(allianceId)` 设了 `kind: 'ally'|'rob'`，但行上没有 `ally: true`。候选构造（`23-panel-queries.js` `antiqueItemOf`）与界面分组按 `row.ally === true` / `t.ally === true` 判归属（`kind` 只用于实例 ID 与统计），于是同联盟分享被归到「他人」。
- **解决方案**（1.0.9）：`treasureShares` 分享行补 `ally: same`；同联盟分享 → `ally=true` → 归「宝藏候选（盟友）」、状态「可帮助」、自动执行按 help 处理；断言 `T9-14`。

### Q62. 马车候选里残留的旧条目一直不消失，坐标/状态还是旧的？

- **问题描述**：日志 `run-my9frpf5-15bj` 里马车候选恒为 5 条（1 条实时 protoList + 4 条 `saved` 旧快照 385***478/708/116/657），10:28–10:34 一直在列表里，显示的坐标/「停留」是上次会话的旧数据。
- **原因分析**：① `saved/registry` 旧快照恢复时直接沿用持久化里的 `x/y/mapX/mapY`；快照位置刷新由 `runtime.caravanSnapLocDone[cid]` 一次性门控——命中原位置缓存后写 `lastSeen=now` 并永久跳过，缓存过期也不再刷新或请求 → 坐标/状态冻结。② 旧条目剔除要求 `listCount < 12`（decode：官方 `deliver_goods_system_manager.onGetOtherGoodsWagonDatas` 在 `otherWagonDatas.length==12` 时重排，满 12 不能按缺失判无效），本机 `protoCount=12` → 永远不剔除。
- **解决方案**（1.0.9）：① 快照恢复时清空旧坐标（`mapX/mapY/x/y/moving/ratio/routeRemainingSec`），每拍按位置缓存重算坐标（路线插值），缓存 miss 才发位置请求（节流/退避由 `_requestLocations` 负责），不再写 `lastSeen`；未确认坐标前显示「位置未知」。② 新增单条**删除**按钮（`sgbh_caravan_deleted_v1`，`profileId|caravanId`）持久化抑制残留条目（同宝藏删除）。断言 `RL8/RL9`、`CDEL1`–`CDEL5`。

### Q63. 盟友在聊天里分享的「可帮助」宝藏，为什么自动寻找找不到？

- **问题描述**：盟友刚挖完（`finishTime` 已过）就在聊天里分享可帮助的宝藏，候选页/自动任务看不到；没到 `finishTime` 的分享即使成行也一直是 unknown-state。
- **原因分析**：两层。① `treasureShares` 把 `finishTime <= now` 当「旧分享过期」丢弃（`expired`），但 decode `AntiqueRaidItemData_Ally.State`：`State==time && serverCurrTime>=finishTime → State=claim` —— `finishTime` 是挖完时刻，过了正该是「可帮助」；② 官方 `MapNodeAntiqueData.doShare()` 的分享体 JSON 没有 `state` 字段 → 候选 `stateKey=''` → `unknown-state` 不可用。
- **解决方案**（1.0.9）：去掉 `finishMs <= now → expired` 丢弃；按官方规则由 `finishTime` 推 `state`（`now<finishTime → 'time'`，`now>=finishTime → 'claim'`），过期改用 10 分钟分享 TTL；`treasureStatePass` 的 claim 过期分支对 `source==='chat'` 跳过（分享体无 `rewardTime`）。断言 `T30D-1`–`T30D-8`。

### Q64. 会话勾了「扫描盟外宝藏」，为什么一直没在地图上遍历找宝藏？

- **问题描述**：日志只有一条 `treasure/sweep-abort`（`reason: invalid-camera-origin`、`originVia: fallback:camera-node-position`），整段没有 `treasure/sweep-start` / `sweep-step` / `sweep-scan`，他人宝藏只能靠当前视野的 `treasure/scan` 顺带发现（rob 多数为 0）。
- **原因分析**：`treasureSweepStart` 的 origin 来自 `campPeekOriginOf()` → `campPeekGroundCenterOf()` = `currentTouchCamera.getMapPosByScreenPos(屏幕中心)`；`campPeekScreenCenterOf` 优先用 `cc.view.getVisibleSize()/2`（设计分辨率空间 360,640），而官方 `getMapPosByScreenPos` 的入参是 windowSize 空间（decode `jumpToMapUtils.getCenterPos` 用 `windowSize.width/2, windowSize.height/2`）→ 返回无效 → 退到 `camera.node.position` 标 `fallbackCameraNode` → 被 `invalid-camera-origin` 门禁 abort；且 `treasureSweepMaybeStart` 要求 `robCount === 0` 才启动，视野里已有 1 条 rob 时也永不扫。
- **解决方案**（1.0.9）：`campPeekScreenCenterOf` 把 `cc.screen.windowSize / 2` 提为最优先（`getVisibleSize` 降为备选）；`sweep-abort` 日志补 `originScreen` / `originGrid` / `camVia` / `groundVia`；`treasureSweepMaybeStart` 曾去掉 `robCount > 0 → false`，真机 1.0.9 日志显示会每 60s 重复扫同一片并反复移动相机 → 1.0.9 后续恢复该门（详见 Q69）。断言 `M-G8a`–`d`、`F1b/F1c`、`F2-1`–`F2-4`。

### Q65. 宝藏候选里变灰的「状态未知」旧记录为什么一直不清，也不能删？

- **问题描述**：候选中恒有 `状态未知` 的灰色条目（日志 `droppedUnknownState: 7`、`savedRestoredCount: 7`、`unusableSample: { why:'unknown-state', source:'saved', fromSaved:true }`），跨 1.5 小时一直在，且卡片没有删除按钮。
- **原因分析**：① saved 回填对缺 `stateKey` 的旧快照标 `__invalidReason='unverified'` 后不清除，`candidatePass` 放行 → 进入 `resultList` 被 `treasureSavedWrite` 写回快照 → 下拍再恢复，永不消失；② 卡片删除按钮只在 `!_invalidT` 时渲染，变灰条目不渲染删除按钮。
- **解决方案**（1.0.9）：`unverified` 旧快照加 30 分钟 TTL（`TREASURE_UNVERIFIED_TTL_MS`，以 `savedAt`=lastSeen/快照时刻为准），超时仍未被实时来源确认 → 丢弃且不写回（日志 `droppedStaleUnverified`）；变灰条目同样渲染 `data-sgbh-treasure-delete`，点击后从 `candidatesStore.treasure` 与 `treasureInvalid` 一并移除并写抑制表。断言 `T6c1`–`T6c3` 与删除按钮 9 条断言。

### Q66. 宝藏的自动帮助/劫掠为什么失败，且有的目标一直重试？

- **问题描述**：日志 `run-my9frpf5-15bj` 的 `treasure/auto-reply`：rob `385***312` 反复 `code 10`（10:54–11:05 每 1→2→4→5 分钟一次）；`code 9` 两次（rob `385***312` @10:53:50、help `385***215` @10:39:45）；help 的 `code 9` 之后 1 s 重试没有发生。
- **原因分析**：① `code 10` 与 `code 12` 同族（官方 `GcAntiquePitHelp` 10/12 → `COLLECTION_HELP_OTHER`，目标不可操作），但停手门只认 `code===12||code===1` → code 10 无限重试；② `code 9` = 服务端还按 `time` 判（发早了）：`fromSaved` 条目 `finishTime` 刚过 0.5 s、`dueDelta 16ms` 就发；③ `code 9` 重试只写 `runtime.treasureAutoNextAt`，而 `treasureAutoWindowOf` 不把 nextAt 计入窗口/arm 延时，收包后没有 re-arm → 重试丢失。
- **解决方案**（1.0.9）：`code 10` 与 12/1 同级停手（blocked + 清 `markedRob` + 落盘）；`code 9` 收包后立即 `treasureAutoTaskEvaluate('code9')`，`treasureAutoWindowOf` 把 nextAt 纳入最近唤醒点（`retryAt`/`delayMs`、冷却期不算 `dueNow`）；fromSaved 到期余量加 400 ms 保险（`TREASURE_SAVED_GRACE_SLACK_MS`）。断言 `T30-14a`–`f`、`T32-10`–`10c`、`T37-1`–`T37-5`。

### Q67. 从城镇切到大地图时，相机为什么跑到地图外的角落？

- **问题描述**：城镇→大地图切换时，只要「自动流寇 / 山寨」会话在跑，相机不落到玩家主城，而是停在地图外角落。
- **原因分析**：相机抑制（`40-mobcamp-core.js` `cameraGuardWrap`）在每次 `CgMapSearch` 前 arm 抑制窗口（每 2s 一次的搜索请求 → 2500ms 窗口 / 回包后缩到 1000ms，几乎连续生效），并**无差别**拦截 `MapJumpUtils.jumpToMapPos`、`cameraMoveToPos`、`setFocusGrid`、`onlyMoveCameraToPosImmediately*`。而城镇→大地图的官方入口走 `MapJumpUtils.ts · jumpToMyTown()` → `jumpToMapPos(mapGridX, mapGridY, e, n)`（4 参、不带视图表）→ 被当成搜索自动跳图吞掉（返回 resolved promise 不调原函数）→ 相机不动、停在场景默认位置。官方搜索自动跳图其实是 `MapDataDispatcher.ts · Re.onMapSearch` 在 `findView('UiMapSearch')` 为空时调 `jumpToMapPos(e,n,.2,cb,!0,['UILevelHUD','UiMapSearch'])` + `cameraMoveToPos`。
- **解决方案**（1.0.9）：`jumpToMapPos` 只在第 6 参含 `UiMapSearch` 时拦；`findView('UiMapSearch')` 假视图保留（官方因此跳过整块跳图）；不再 blanket 包 `cameraMoveToPos` / `setFocusGrid` / `onlyMoveCameraToPosImmediately*`（`cameraWrap='disabled'`）。断言 `M-G9-0`–`M-G9-5`。

### Q68. 大地图遍历扫格为什么不用瞬跳？相机怎么做到不跳？

- **问题描述**：宝藏扫格（盟外宝藏扫描）每步 `mapJumpToGridTop` 走 `jumpToMapPos(x, y, 0.2)`，9 步连续 0.2 s 瞬移，观感是跳切、抖动，也会把视角缩放带跑（见 Q55）。
- **原因分析**：`MapJumpUtils.jumpToMapPos` 缺省 `0.2 s` 缓动 + 缺省 ortho 2.6，是给「点坐标跳转」用的；连续遍历应走 `slgMapCameraManager.cameraMoveToPos(worldPos, false, ortho, dur, cb, curve)` 平滑平移。
- **解决方案**（1.0.9）：`12-sys-bridge.js · mapPanToGridTop` 用 `MapUtils.gridPosToWorldPos` + `cameraMoveToPos(world, false, 当前 ortho, dur, cb)`，`dur = clamp(stepCells/140, 0.6, 1.8)`，越界直接拒绝（不移动相机）；`54-rally-daily.js` 扫格步改调它，等待 `500ms + 平移时长`；扫描前优先用 `treasureSweepOriginOf()` 的 ground 格（官方 `getMapPosByScreenPos(windowSize/2)` 口径）、缺 ground 才用 `mapCameraGridTop` 的相机 node 格，与目标格偏离 > 8 格即 `abort('user-moved-camera')` 停止本轮并恢复扫图前相机位置。断言 `S-B`（`env.calls.jump.length === 0`、`cameraMove` 次数/时长/不瞬移）、`S-P1`–`S-P5`、`S-U1`/`S-U2`、`S-U3-1`–`S-U3-5`（8 格放行 / 更远才让路）。

### Q69. 1.0.9 扫格改成平滑平移后，相机为什么仍会大范围来回移动？

- **问题描述**：真机日志 `run-my9o3n1g-8k1y`：13:02–13:21 共 18 轮 `treasure/sweep-start`，约每 60s 一轮；11 个 `treasure/sweep-step` 发生 `moved:true` 平移（步长 200 格，1.4–1.8s），每轮结束都 `sweep-restore` 瞬回原位。
- **原因分析**：① 扫格恢复调 `campPeekRestoreCamera`，内部是 `cameraMoveToPos(wpos, true, ortho, 0.02s)` 瞬移复位；② `treasureSweepMaybeStart` 已去掉 `robCount > 0 → false`，每轮扫描都报 `robCount>0 → found` 并重置 `emptyStreak`，冷却固定 60s → 同一片区域每分钟巡航一次；③ 扫格不校验场景：`scene/changed` 13:16:23 → `HrGameSceneEnter`、13:20:20 → `slg_worldmap_kvk_1006`，而 13:16:42 / 13:17:43 / 13:18:44 / 13:19:48 四轮 `sweep-start` 全在 `HrGameSceneEnter` 内；13:06:23 / 13:07:27 / 13:08:32 三轮 `centerGrid=(0,0)` 并 pan 到 `(200,0)` 后 `abort user-moved-camera`（非世界地图 `getMapPosByScreenPos` 给 (0,0) 系坐标、scene-scan 仍产 `robCount=1/6/7` → `found` 重置 streak）；④ abort 不累加 `emptyStreak`，冷却恒 60s（abort 间隔 13:06:27 → 13:07:32 → 13:08:37 恰好 60s）；⑤ `campPeekRestoreCamera` 失败兜底用 `onlyMoveCameraToPosImmediately`（瞬时移动）。
- **解决方案**（1.0.9 后续）：① `campPeekRestoreCamera` 加第 3 参 `smooth`（`bl = !smooth`，时长 1.2s），sweep 恢复传 `true`，campPeek 保持 0.02s 瞬回；② `treasureSweepMaybeStart` 恢复 `robCount > 0 → false`（已有可处理 rob 候选就不扫）；③ `sweepSceneOk()`：仅 `slg_worldmap*` 场景可扫，非世界地图不启动（`EnabledNow` 返回 false）；扫格途中不满足 → `treasureSweepAbort('scene-changed')`；④ abort 也累加 `emptyStreak`（封顶 3，60→120→240→300s 退避）；⑤ 删掉 `onlyMoveCameraToPosImmediately` 兜底（cameraMoveToPos 失败只留 err）；⑥ `sweep-start` 记 `scene` / `stepCells`。断言 `F2-1`–`F2-4`、`S-R` 段（R1/R2 平滑恢复、R3 无 cameraMoveToPos）、`S-X1`–`S-X5`。

### Q70. 协议里有传奇马车，候选却一辆都没有？（1.0.10）

- **问题描述**：真机日志 `run-my9qa456-4ab5`：`caravan/proto-merge` 记 `protoLegendary=1 protoKept=1 totalMerged=1`、详情回包对 `385***696` 成功 4 次，但 53 条 `caravan/candidates` 全是 `total=0`；同时 `registry{unknown=167}`、`panel{}`，且 `caravan/location-request` 每 5s 报 `skipped:1 reasons:{no-wagon-id:1}`。
- **原因分析**：① 最终过滤只剩删除抑制能丢掉它（`qFilter`/`liveHit` 都通过）——`sgbh_caravan_deleted_v1` 里留着该 `caravanId`（之前点过删除），原实现 live 协议命中后仍永久隐藏；② 场景 `mapWagon_*` 是视觉子节点，`marchData` 在父实体节点组件上，`marchDataOf` 只查自身组件 → metaId/caravanId/品质全空（167 条 unknown），且无 id 的行仍进 `needLoc` 反复发 `no-wagon-id`；③ 启动期 `win.sg` 未就绪即调游戏 `requestOtherGoodsWagonDatas` → `ReferenceError: sg is not defined`；`getLocalSettingValue` 在 `CaravanSetting` 配置未加载时内部读 null.length 抛错。
- **解决方案**（1.0.10）：① 删除抑制只压不在实时来源（protoList/面板）里的旧残留，`liveHit` 命中即放行；`caravan/candidates` 加 `deletedSuppressed`；② `marchDataOf` 沿父链 4 层回溯；needLoc 跳过三 id 全空的行；bound 调试日志 60s 节流；③ `requestList` 在 `win.sg` 缺失时直接返回；`localSettingNumOf` 先判 `CaravanSetting` 列表为数组。断言 `CDEL2a/b`、`SCENE2a`–`d`。
---

### Q71. 每日次数「加入后有效次数比官方多 1」，为什么？（1.0.11）

**问题描述**：日志建立 anchor 时 local 14 / official 21 → effective 21；随后协议加入 1 次 → local 15，官方快照仍是 21，每拍 effective = 21 + (15 − 14) = 22，与 server 21 分叉，满 50 时会提前 1 次停手。

**原因分析**：协议加入不会刷新官方 `GcAutoRallyDetail` 快照，anchor 沿用旧 official 再叠加本地新增，导致 effective 多算 1 次。

**解决方案**：`rallyDailyIncrement` 递增后立即调用 `_protoOfficialDetailRefresh('daily-inc')`（内部 10s 节流）索要新快照；新官方值到达时 anchor 按 `max(本地, 官方)` 重建，本地 +1 不再叠加在旧快照上。断言 `tests/test-rally.mjs` R-J2、R-R2c。

### Q72. 日志里每分钟 2–3 条 `compare/rally-daily-*` 的 WARN 是什么？（1.0.11）

**问题描述**：本地计数只算脚本自己当日加入，官方计数是全账号当日，两者天然不等，却每条都记 mismatch WARN（单轮日志 30 条）。

**原因分析**：`rallyDailyCompare` 拿 `local` 比 `official`（观察值错配），而门禁与展示实际都用 `effective`。

**解决方案**：`rallyDailyCompare` 改为只比 `effective` vs `official`（`localVia: 'rally-daily.effective'`，`extra.localRaw` 保留原始 local）；不再产生必然 mismatch 的 WARN。断言 R-J2b。

### Q73. 日志体积为什么一半是重复快照与 DEBUG？（1.0.11）

**问题描述**：单轮 16.5 分钟 979 KB；`treasure/candidates`、`caravan/candidates`、`rally/candidates` 等重复打印同一份数据；`logLevel=INFO` 但导出 36% 是 DEBUG。

**原因分析**：`rally/candidates` 无节流，`caravan/candidates` 只有 3s 节流（数据未变仍每拍重打）；`rally/scan`、`session/tick`、`map/sample` 的高频 DEBUG 每拍进缓冲；`logLevel` 只作用于调试页显示过滤，不改变导出内容。

**解决方案**：候选日志按内容签名节流（不变 60s 心跳、变化 3s 间隔；rally 签名不含剩余秒）；三处高频 DEBUG 改走 `Logger.verbose`（不入缓冲与导出）；`map/sample`、`treasure` 等已有节流保持不变。断言 C-LOG、R-LOG2b/c。

### Q74. 启动瞬间为什么有两条 swallowed？（1.0.11）

**问题描述**：启动 3 ms 内出现 `swallow/60-ui-frame/ensureFallbackCss`（`document.head || document.documentElement` 为 null 时 appendChild）与 `swallow/62-ui-session-map/refreshFollowStarCard`（加星卡元素尚未创建时写 innerHTML）。

**原因分析**：脚本在 document-start 期执行（DOM 宿主尚未就绪）；`buildPanelContent` 期间 `refreshSessionStatus()` 先于加星卡元素赋值调用了提升后的 `refreshFollowStarCard`。

**解决方案**：样式注入宿主判空即跳过并返回 false，构建面板时经 `ensureSwitchCss`/`ensureFallbackCss` 补注入（开关样式站点名现为 `60-ui-frame/ensureSwitchCss`）；`refreshFollowStarCard` 首行判 `!followStarListEl || !followStarEcho` 直接返回。断言 W-D1–W-D3。

### Q75. 每日次数用尽后为什么还在空转发包 / 全场景扫描？（1.0.11）

**问题描述**：help/rob 均为 0/3 时地图会话仍每 ~12s 发一次 `CgAllianceAntiquePit`；集结会话每 ~2.5s 全场景 walk。

**原因分析**：tick 不区分「配额已用尽」与「仍有剩余次数」，固定节奏发起列表请求与场景扫描。

**解决方案**：地图会话在 `protectRemain === 0 && robRemain === 0` 时降为 60s 心跳请求（`idlePitsRequestDueOf`）；集结在当日目标类型全满且无吕布目标时扫描降为 15s 一次（`rallyScanIdleSkipOf`，其余拍沿用候选缓存）。断言 QO2a–e、R-SCANIDLEa–d。

### Q76. 马车 / 宝藏候选卡的显示为什么改了？（1.0.11）

**问题描述**：宝藏候选卡可见信息少（奖励占一行），马车候选卡也缺等级、倒计时与分享来源，两页版式不统一。

**原因分析**：旧卡片为两行结构（标题 + 副信息/动作混排），部分已读到的字段（`roleLevel`、`routeEndT`、`helpersCount`、`robbersCount`、`senderName`）没有上屏。

**解决方案**：两页统一为 3 行骨架（① 主信息 归属 · 状态 · 品质 [· 等级]；② 数值行 坐标 · 战力/队伍 · 等级 · 次数 · 已被掠夺 · 倒计时 · 本地缓存 · 来源/人数 · 已标记；③ 详情 2 行截断 + 右侧动作）。马车补等级、倒计时（绝对锚 `routeEndT` 优先，见 Q71 注释口径与 §2.2.4）、聊天分享来源（`盟友分享/世界分享 · 发送人`）、本地缓存；宝藏补 `已被帮助 N 人` / `已被掠夺 N 次`（仅 live 行）、来源补发送人、`本地缓存`、奖励兜底 `奖励：未获取到`。悬停标题只留玩家可读字段；`protoList` 来源文案改「游戏列表」。

### Q77. 界面候选发起人为什么是倒计时串？rally 慢 tick 怎么定位？（1.0.11）

**问题描述**：1.0.11 日志里 UI 候选 `initiator` 取到 `43:15:23`，被 ui-clean 以 `no-join-button` 拒掉；同时 rally tick 每约 61.6 s 出现 79–114 ms 慢拍，`rally/tick-slow` 只有总耗时。

**原因分析**：发起人直接取候选节点 `texts[0]`，节点文本常把倒计时排在昵称前；慢拍此前无分段耗时，无法判断耗时在场景扫描还是发送/窗口阶段。

**解决方案**：`rallyUiInitiatorOf(texts)` 跳过时间型文本与 `(button)` 占位取首个真实昵称，`rallyUiCandidateSanitize` 对时间串 initiator 兜底拒 (`initiator-unreadable`)；`_rallyTickLast` 与 `rally/tick-slow` 增加 `scanMs` / `prepMs` / `sendMs` 分段，且 `protoList` 为空时跳过 `protoReserveCompute`。断言 R-K10a–e、R-SCANIDLE2d。

### Q78. 为什么有些马车候选卡不再显示？（1.0.11）

**问题描述**：马车候选里仍会列出已经没有掠夺次数（今日次数用尽）的马车，且 proto 候选未转发 `remainRob`，卡片上看不到「可掠夺 N 次」。

**原因分析**：候选计算只按「只传奇」过滤，没有按剩余掠夺次数过滤；`entryP` 漏转发 `remainRob`/`skipRob`；渲染层用「今日次数已用尽」兜底 0 值。

**解决方案**：`caravanNoRobLeftOf` 在 `computeCaravanTop5` 末尾过滤 `skipRob` 或 `remainRob<=0` 或 `personalRobRemain<=0` 的条目（次数未知保留），日志记 `noRobFiltered`；`entryP` 与 proto→场景/登记表合并转发 `remainRob`/`skipRob`；卡片只渲染 `可掠夺 N 次` / `剩余 N 次`（正数），不再渲染「今日次数已用尽」。断言 C-NOROB1–6、G1/G2g2/G2g3。

### Q79. 日志里还有哪些误报与噪声？（run-my9v6puf，1.0.11）

**问题描述**：① 加入后 `compare/rally-daily-alliance_camp` 记 25/24 mismatch 3 条；② 护/抢 0/3 时 `CgAllianceAntiquePit` 仍每 ~10s 发（43 次，reason=map-treasure-refresh）；③ `rally/proto-candidate` 3 个 uid 打 114 条；④ `antiqueNodeProbe` 记 4 条 SyntaxError swallow；⑤ `treasure/candidates` 8 分钟 92.5 KB。

**原因分析**：① 加入成功 62 ms 后官方快照仍是旧值 24（3.3 分钟后才追平 25），effective 25 实际正确，但有 pending 本地增量时仍做了比较；② 面板刷新路径 `refreshMapListViews` 未走 idle 节流；③ 日志 seen 判断读 `rallyProtoSeen[uid]` 而写入的是 `'proto|'+uid`，未发送候选每拍重打；④ getter 对空串 JSON.parse 抛 SyntaxError 属非藏宝图节点探测预期；⑤ `treasure/candidates` 只有 10s 固定节流且每次带完整 items。

**解决方案**：① `pendingLocal > 0` 时跳过 compare（`R-J2d1/d2`）；② `refreshMapListViews` 也走 `idlePitsRequestDueOf`，且仅在地图会话运行中生效（会话停止/换档案不沿用残留计数，`QO4a–f`）；③ seen 判断同时认 `proto|uid`（`R-PCL1`）；④ 探针 catch 对 SyntaxError 不留痕、其它照旧（`W-E1/E2`）；⑤ `treasure/candidates` 内容签名节流（不变 60s 心跳，`T-LOG1–3`）并复用日志 items 数组。

### Q80. 日志里的三类 WARN 是怎么来的？（run-myartw50，1.0.11）

**问题描述**：① `compare/setout-*` 6 类共 135 条 mismatch（local setoutType 1 vs server 11、heroCount 3 vs 0 等）；② `compare/treasure-daily-remain` 2 条（local 3 vs server 32，sample「…为您的机动歼灭5研究提供了加速帮助！18/50」）；③ `treasure/auto-reply` 同一 reward 目标 code 2 连续 14 次（11:35–12:43，每 5 分钟一次），最后以缺 code 停手。

**原因分析**：① 官方 `CgArmySetout` 快照（`mobcp/official-setout`）记录所有经 `MsgMgr.sendMsg` 的出征包，含脚本自身集结加入（JOIN 11、CITY 1、x/y 为集结坐标），拿它和流寇/营寨攻击包逐字段比必然全错位；② 场景文本路把带「帮助」字样的公告行（含 `18/50`）当次数行；③ 非 0 回包只回滚 done 标记，无失败次数上限（仅 code 1/10/12 立即停手、code 9 有阶梯）。

**解决方案**：① 仅同 `setoutType` 才比较，否则 `officialCompare.note='setoutType-mismatch'`（`M-OFFCMP1/2`）；② 次数行要求短标签（≤24 字且不含 `！!？?。`）（`AC-9b1`）；③ 同一 `action:id` 连续失败 3 次（非 code 9）→ `treasureAutoBlocked` + WARN `auto stopped: repeated fail`，成功清零（`T30F-1–8`）。

## 8. 遗留问题编号对照（R-01～R-23）

> 当前行为以 `docs/feature-spec.md` 与最新决策为准；本表只保留编号与现行落点。

| 编号 | 问题摘要 | 处理结果 / 方案 |
|---|---|---|
| R-01 | 集结协议候选异常被记成 `error`，无字段 / 消息 | 单项异常写 `via:'error:<message>'`，`rally/proto-tick-error` 留痕；字段安全读取 |
| R-02 | 吕布集结识别恒为 0（`nodeType`/`armyType` 字段不匹配） | 按真机字段核对分类规则，不靠单一标记；见 `docs/feature-spec.md` §3.8 |
| R-03 | 界面加入按钮文本匹配失败 | 按钮 / 节点多候选读取并记录样本；见集结 UI 清理规则 |
| R-04 | `rally.session-tick` 超预算、缺分段耗时 | 分段探针 + 调度预算 / 告警；现行调度规格见 `docs/feature-spec.md` §3.13 |
| R-05 | 一键采集搜索回包孤儿、无法出征 | 统一 pending/owner/seq 归属；见 Q30 |
| R-06 | 宝藏候选全部不可用、缺原因细分 | `unusableReasons`/`unusableSample` 只落日志；自动发包门槛见 Q26–Q29 |
| R-07 | 滚轮嵌套 ScrollView 下时好时坏 | 区分读不到 / 0、fallback 补发一次、顶层优先；见 Q16 |
| R-08 | 调度器配额预留名额未生效 | 配额通道加约束 / 测试收紧；调度器门禁见 `tests/test-scheduler.mjs` |
| R-09 | 配额通道无总时长 / 任务数上限 | 以配额测试与当前调度实现为准；长任务拆分并监控耗时 |
| R-10 | 调度测试断言阈值过松 | 收紧断言（回滚修复时必须失败），作为现行测试约定 |
| R-11 | `shared.scene-index` 共享场景索引未实现 | 不单列计划；按 `docs/feature-spec.md` §3.13 现行任务与场景节拍执行，避免每拍重复遍历 |
| R-12 | 通道层（SEARCH/SETOUT/DETAIL）未独立拆出 | 已在现有 owner 限流 / pending / 墓碑 / 归属逻辑修复主要问题；独立通道层保留为后续演进 |
| R-13 | 功能任务未从旧 tick 迁移 | 不单列计划；现行场景窗口 / 任务拆分以 `docs/feature-spec.md` §3.13 为准 |
| R-14 | 日志缓冲 2000 条丢证据 | 上限 4000，关键 tag / WARN 独立保留；见 Q32 |
| R-15 | `wheel/hit` 刷屏占 93% | 明细不入缓冲 + 30s summary + flush；见 Q32 |
| R-16 | 探针缺关键字段（原因、耗时、不可用样本） | 补诊断字段与节流日志；已完成功能探针按 Q51 精简；保留功能探针 |
| R-17 | 宝藏自动执行未见完整闭环 | 原始态门禁、grace、saved-help、code:9 阶梯与强制刷新已落地；待活动次数真机验证（`docs/feature-spec.md` §5） |
| R-18 | 宝藏分享通道 / 次数消耗未确认 | 保持隐藏壳，等待协议确认，不猜本地计数 |
| R-19 | 保护与可劫掠范围规则占位 | 已确认不限制范围（整个大地图可帮助 / 劫掠）；删除占位常量、距离函数与探针日志 |
| R-20 | 虚弱期探针漏判 / 文本当数据 | 改用 `SanYingProxy.Ins` 实时只读 + 子 buff 时间窗判定；见 Q36 |
| R-21 | 页签滚动条、锁定态只读预览、日志框高度三项 UI | 已由 Designer 确认并落地：页签行隐藏滚动条、锁定态保留只读预览、日志框高度不变且不新增折叠钩子 |
| R-22 | 隐藏壳处理器挂接位置不一致 | 委托挂到 `resultBox`，`channel` 统一 `pending-protocol` |
| R-23 | 零引用函数 / 常量与重复 `enableRowIn` | 已多轮清理零引用符号与未用 CSS；剩余低收益重复项（`enableRowIn` 两份、`_dbgRow/_schedRow/_cmpRow`、`typeof` 防御前缀）保留并登记在 `docs/dev-notes.md` §8，改动前需评估跨片段顺序依赖 |
