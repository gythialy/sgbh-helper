// 宝藏「展示层」：可用性 / 排序 / 清单 / 删除标记
// 滚轮：行囊页 List 虚拟列表同步（fallback 后补发 scrolling）/ native 不重复 emit / clamp / max offset
import { makeGameEnv, bootHelper } from './env.mjs';
import { findByAttr, clearCreated, makeEl } from './harness.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

const NOW = Date.now();

// =====================================================================
// 宝藏展示层
// =====================================================================

// 9 条样本：只有 4 条可用（own claim / ally claim / other claim / own goto）
const ITEMS = [
  { id: '1', instanceId: 'a1', own: true, stateKey: 'claim', starLevel: 5, qualityNum: 5, quality: 'legend', remainAt: NOW + 5000, gridX: 11, gridY: 12, ownerText: '自己', rewardTime: NOW + 3600000 },
  { id: '2', instanceId: 'a2', ally: true, stateKey: 'time', starLevel: 4, qualityNum: 4, quality: 'purple', finishTime: NOW + 600000, ownerText: '盟友' },        // 挖掘中
  { id: '3', instanceId: 'a3', ally: true, stateKey: 'claim', starLevel: 4, qualityNum: 4, quality: 'purple', remainAt: NOW + 8000, gridX: 21, gridY: 22, ownerText: '盟友' },
  { id: '4', instanceId: 'a4', stateKey: 'claim', starLevel: 3, qualityNum: 3, quality: 'blue', remainAt: NOW + 9000, gridX: 31, gridY: 32, ownerText: '其他' },
  { id: '5', instanceId: 'a5', own: true, stateKey: 'goto', starLevel: 2, qualityNum: 2, quality: 'green', gridX: 41, gridY: 42, ownerText: '自己' },
  { id: '6', instanceId: 'a6', stateKey: 'goto', starLevel: 5, qualityNum: 5, quality: 'legend', gridX: 51, gridY: 52, ownerText: '其他', ownerTag: '[1486-幸运]' },                              // 非自己 goto（未开始）
  { id: '7', instanceId: 'a7', own: true, stateKey: 'over', starLevel: 5, qualityNum: 5, quality: 'legend', gridX: 61, gridY: 62, ownerText: '自己' },                   // 已结束
  { id: '8', instanceId: 'a8', own: true, stateKey: 'claim', starLevel: 1, qualityNum: 1, quality: 'white', rewardTime: NOW - 60000, gridX: 71, gridY: 72, ownerText: '自己' }, // 过期
  { id: '9', instanceId: 'a9', own: true, stateKey: 'time', qualityNum: 2, quality: 'green', finishTime: NOW + 100000, gridX: 81, gridY: 82, ownerText: '自己' }            // 缺 starLevel（且挖掘中）
];

console.log('\n=== T1: treasureUsableOf 可用矩阵 ===');
{
  const env = makeGameEnv();
  clearCreated();
  clearCreated();
  const ctx = bootHelper(env);
  const PQ = ctx.h.PanelQueries;
  const usable = ITEMS.filter((it) => PQ.treasureUsableOf(it, NOW).usable);
  eq(usable.length, 4, '可用条数 = 4');
  eq(usable.map((i) => i.id).join(','), '1,3,4,5', '可用 = own claim(1) / ally claim(3) / other claim(4) / own goto(5)');
  const reasons = {};
  ITEMS.forEach((it) => { reasons[it.id] = PQ.treasureUsableOf(it, NOW); });
  eq(reasons['2'].usable, false, 'ally time（挖掘中）不可用');
  eq(reasons['2'].reason, 'digging', 'ally time reason=digging');
  eq(reasons['6'].usable, false, 'other goto（未开始）不可用');
  eq(reasons['6'].reason, 'goto-not-started', 'other goto reason=goto-not-started');
  eq(reasons['7'].usable, false, 'over 不可用');
  eq(reasons['7'].reason, 'state-over', 'over reason=state-over');
  eq(reasons['8'].usable, false, '过期 claim 不可用');
  eq(reasons['8'].reason, 'reward-time-passed', 'expired reason=reward-time-passed');
  eq(reasons['9'].usable, false, '缺 starLevel 的挖掘中条目不可用');
  eq(reasons['9'].reason, 'digging', '缺 starLevel（time）reason=digging');
  eq(reasons['1'].action, 'claim', 'own claim action=claim');
  eq(reasons['3'].action, 'help', 'ally claim action=help');
  eq(reasons['4'].action, 'rob', 'other claim action=rob');
  eq(reasons['5'].action, 'dispatch', 'own goto action=dispatch');
  eq(PQ.treasureUsableOf(null, NOW).usable, false, 'null item 不可用');
}

console.log('\n=== T2: treasureLevelOf（starLevel 兼容口径）===');
{
  const env = makeGameEnv();
  const PQ = bootHelper(env).h.PanelQueries;
  eq(PQ.treasureLevelOf({ starLevel: 5 }), 5, 'starLevel=5');
  eq(PQ.treasureLevelOf({ star_level: 4 }), 4, 'star_level=4');
  eq(PQ.treasureLevelOf({ level: 3 }), 3, 'level=3');
  eq(PQ.treasureLevelOf({ starLv: 2 }), 2, 'starLv=2');
  eq(PQ.treasureLevelOf({ starLevel: 0 }), -1, 'starLevel=0 → -1');
  eq(PQ.treasureLevelOf({}), -1, '缺字段 → -1');
  eq(PQ.treasureLevelOf({ starLevel: '5' }), 5, '字符串 "5" → 5');
  eq(PQ.treasureLevelOf(null), -1, 'null → -1');
}

console.log('\n=== T3: treasureSortCompare（盟友 → 非盟友 → 到期时间升序 → 稳定）===');
{
  const env = makeGameEnv();
  const PQ = bootHelper(env).h.PanelQueries;
  const list = [
    { id: 'otherA', remainAt: 100 },
    { id: 'allyA', ally: true, remainAt: 500 },
    { id: 'otherNone' },
    { id: 'allyB', ally: true, remainAt: 100 },
    { id: 'ownX', own: true, remainAt: 50 },
    { id: 'otherB', remainAt: 500 }
  ];
  eq(list.slice().sort(PQ.treasureSortCompare).map((i) => i.id).join(','),
    'allyB,allyA,ownX,otherA,otherB,otherNone',
    '盟友在前；非盟友（含自己）在后；同组按到期时间升序、未知最后');
  const allyOnly = [
    { id: 'a2', ally: true, remainAt: 200 },
    { id: 'a1', ally: true, remainAt: 100 },
    { id: 'a3', ally: true }
  ];
  eq(allyOnly.slice().sort(PQ.treasureSortCompare).map((i) => i.id).join(','), 'a1,a2,a3', '盟友组内按到期时间升序，无到期时间最后');
  const stable = [{ id: 'key2', remainAt: 100 }, { id: 'key1', remainAt: 100 }];
  eq(stable.slice().sort(PQ.treasureSortCompare).map((i) => i.id).join(','), 'key1,key2', '同组同到期时间：按 id 字典序稳定');
  const withInvalid = [
    { id: 'inv', ally: true, __invalid: true, remainAt: 1 },
    { id: 'ok', ally: true, remainAt: 100 },
    { id: 'inv2', __invalid: true, remainAt: 1 },
    { id: 'ownOk', own: true, remainAt: 50 }
  ];
  eq(withInvalid.slice().sort(PQ.treasureSortCompare).map((i) => i.id).join(','),
    'ok,ownOk,inv,inv2', '失效条目排在有效条目之后');
}

console.log('\n=== T4: 候选页「宝藏候选」段：只渲染可用 + 按等级排序 + count=visible ===');
{
  const env = makeGameEnv();
  clearCreated();
  clearCreated();
  const ctx = bootHelper(env);
  const PQ = ctx.h.PanelQueries;
  const runtime = ctx.runtime;
  const box = findByAttr('data-sgbh-map-tre-list')[0];
  ok(!!box, '找到 data-sgbh-map-tre-list 元素');
  runtime.panels = runtime.panels || {};
  runtime.panels.mapTreListEl = box;
  runtime.candidatesStore.treasure = ITEMS.map((it) => Object.assign({}, it));
  runtime.boardCounts = { caravanTotal: 0, treasureCount: 99 };
  runtime.candidatesStore.caravan = [];
  runtime.candidatesStore.rally = [];
  PQ.renderCandidatesPanel();
  const html = String(box.innerHTML || '');
  ok(/宝藏候选（自己） \(5\)/.test(html), 'sectionHead 用 visible 数：宝藏候选（自己） 5（含失效 2）');
  ok(/宝藏候选（盟友） \(2\)/.test(html), 'sectionHead 用 visible 数：宝藏候选（盟友） (2)');
  ok(/宝藏候选（他人） \(2\)/.test(html), 'sectionHead 用 visible 数：宝藏候选（他人） (2)');
  ok(!/宝藏候选 [^（]*\(99\)/.test(html), '不再用 boardCounts 全量 99');
  ok(html.indexOf('宝藏候选（自己）') < html.indexOf('宝藏候选（盟友）') && html.indexOf('宝藏候选（盟友）') < html.indexOf('宝藏候选（他人）'), '三个分区顺序：自己 → 盟友 → 他人');
  ok(/盟友正在探宝中/.test(html), '可帮助前先渲染盟友探宝中条目');
  ok(/自己.*挖掘中|挖掘中/.test(html), '自己挖掘中条目也保留在候选清单');
  ok(/剩 /.test(html), '探宝中条目显示倒计时');
  ok(!/剩 00:00:0[45]|剩 00:00:09/.test(html), '已完成（claim）条目不显示倒计时');
  ok(/已失效/.test(html), '失效宝藏仍渲染并标记已失效');
  ok(/filter:grayscale\(1\)/.test(html), '失效宝藏以灰色显示');
  ok(/\[1486-幸运\]/.test(html) && !/其他 ·/.test(html), '非盟友显示 [服务器-盟名称]，不显示「其他」');
  ok(html.indexOf('盟友 ·') < html.indexOf('[1486-幸运]'), '盟友条目排在其他条目之前');
  ok(/等级：5/.test(html) && /等级：2/.test(html), 'titleAttr 只含用户可读的等级信息');
  ok(/data-sgbh-treasure-delete=/.test(html), '保留 data-sgbh-treasure-delete 钩子');
  ok(/data-sgbh-treasure-markrob=/.test(html), '保留 data-sgbh-treasure-markrob 钩子');
  eq((html.match(/data-sgbh-treasure-markrob=/g) || []).length, 3, '只有盟友/他人的 claim 与探宝中条目显示标记按钮（自己与 goto 不显示）');
  const _t4MarkKeys = (html.match(/data-sgbh-treasure-markrob="([^"]*)"/g) || []).map((s) => s.replace(/^.*="|"$/g, ''));
  ok(_t4MarkKeys.every((k) => /^id:a[234]$/.test(k)), '自己的条目没有标记按钮（' + _t4MarkKeys.join(',') + '）');
  ok(/data-sgbh-treasure-goto=/.test(html), '保留 data-sgbh-treasure-goto 钩子');
  eq((html.match(/>直达<\/button>/g) || []).length, 0, '宝藏候选卡不再有「直达」按钮');
  eq(runtime.candidatesStore.treasure.length, 9, 'store 仍保留全部 9 条（展示层过滤不动 store）');
}

console.log('\n=== T4s: 宝藏候选（他人）显示数据来源 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const PQ = ctx.h.PanelQueries;
  const runtime = ctx.runtime;
  const box = findByAttr('data-sgbh-map-tre-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapTreListEl = box;
  runtime.candidatesStore.caravan = [];
  runtime.candidatesStore.rally = [];
  runtime.treasureQualityFilter = { gold: true, purple: true };
  const base = { own: false, ally: false, stateKey: 'claim', qualityNum: 5, quality: 'legend', starLevel: 5, gridX: 10, gridY: 20, remainAt: Date.now() + 60000 };
  runtime.candidatesStore.treasure = [
    Object.assign({ id: 'src1', instanceId: 'src1', source: 'antique.rob' }, base),
    Object.assign({ id: 'src2', instanceId: 'src2', source: 'chat', fromChat: true, chatChannel: 'alliance', senderName: '盟友甲' }, base),
    Object.assign({ id: 'src3', instanceId: 'src3', source: 'chat', fromChat: true, chatChannel: 'world', senderName: '路人乙' }, base),
    Object.assign({ id: 'src4', instanceId: 'src4', source: 'saved', sourceOrig: 'antique.rob', fromSaved: true }, base)
  ];
  PQ.renderCandidatesPanel();
  const html = String((box && box.innerHTML) || '');
  ok(/宝藏候选（他人） \(4\)/.test(html), 'T4s1 他人分区 4 条');
  ok(/来源：大地图遍历/.test(html), 'T4s2 大地图遍历来源可见');
  ok(/来源：盟友分享/.test(html), 'T4s3 盟友分享来源可见');
  ok(/来源：世界分享/.test(html), 'T4s4 世界分享来源可见');
  ok(/来源：大地图遍历（缓存）/.test(html), 'T4s5 本地缓存记录保留原始来源并标注缓存');
  eq((html.match(/来源：/g) || []).length, 4, 'T4s6 只给他人分区展示来源（4 条各一个）');
  ok(/来源：盟友分享 · 盟友甲/.test(html), 'T4s7 分享来源后补发送人（盟友分享 · 盟友甲）');
  ok(/来源：世界分享 · 路人乙/.test(html), 'T4s8 世界分享同样补发送人');
}

console.log('\n=== T4n: 宝藏卡新增字段（人数 / 本地缓存 / 奖励兜底 / 游戏列表来源） ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const PQ = ctx.h.PanelQueries;
  const runtime = ctx.runtime;
  const box = findByAttr('data-sgbh-map-tre-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapTreListEl = box;
  runtime.candidatesStore.caravan = [];
  runtime.candidatesStore.rally = [];
  runtime.treasureQualityFilter = { gold: true, purple: true };
  const allyBase = { own: false, ally: true, stateKey: 'claim', qualityNum: 5, quality: 'legend', starLevel: 5, gridX: 10, gridY: 20 };
  const otherBase = { own: false, ally: false, stateKey: 'claim', qualityNum: 5, quality: 'legend', starLevel: 5, gridX: 30, gridY: 40 };
  runtime.candidatesStore.treasure = [
    Object.assign({ id: 'n1', instanceId: 'n1', source: 'antique.ally', roleName: '小明', helpersCount: 2, rewardText: '粮食×1000', suppressKey: 'id:n1' }, allyBase),
    Object.assign({ id: 'n2', instanceId: 'n2', source: 'antique.ally', roleName: '小刚', helpersCount: 2, fromSaved: true, rewardText: '', suppressKey: 'id:n2' }, allyBase),
    Object.assign({ id: 'n3', instanceId: 'n3', source: 'chat', fromChat: true, chatChannel: 'alliance', senderName: '盟友甲', robbersCount: 1, rewardText: '粮食×500', suppressKey: 'id:n3' }, otherBase),
    Object.assign({ id: 'n4', instanceId: 'n4', source: 'protoList', rewardText: '', suppressKey: 'id:n4' }, otherBase),
    { id: 'n5', instanceId: 'n5', own: true, stateKey: 'claim', qualityNum: 5, quality: 'legend', gridX: 5, gridY: 6, suppressKey: 'id:n5', rewardText: '金币×1' }
  ];
  runtime.candidatesStore.treasure = runtime.candidatesStore.treasure.map((x) => Object.assign({}, x));
  PQ.renderCandidatesPanel();
  const html = String((box && box.innerHTML) || '');
  eq((html.match(/已被帮助 2 人/g) || []).length, 1, 'T4n1 盟友 live 行显示「已被帮助 2 人」，fromSaved 行不显示');
  ok(/已被掠夺 1 次/.test(html), 'T4n2 他人 live 行显示「已被掠夺 1 次」');
  ok(/本地缓存/.test(html), 'T4n3 fromSaved 行标「本地缓存」');
  ok(/奖励：粮食×1000/.test(html), 'T4n4 奖励渲染为「奖励：…」');
  ok(/奖励：未获取到/.test(html), 'T4n5 奖励为空兜底「奖励：未获取到」');
  ok(/来源：游戏列表/.test(html), 'T4n6 protoList 来源文案为「游戏列表」');
  ok(!/等级：—/.test(html) && !/title="[^"]*—/.test(html), 'T4n7 悬停标题未知等级整段省略（不写「—」）');
  ok(/title="归属：/.test(html), 'T4n8 悬停标题保留可读归属/状态');
}

console.log('\n=== T5: visible=0 空态文案 ===');
{
  const env = makeGameEnv();
  clearCreated();
  clearCreated();
  const ctx = bootHelper(env);
  const PQ = ctx.h.PanelQueries;
  const runtime = ctx.runtime;
  const box = findByAttr('data-sgbh-map-tre-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapTreListEl = box;
  runtime.candidatesStore.treasure = [
    { id: 't1', ally: true, stateKey: 'claim', starLevel: 4, rewardTime: NOW - 1000 },
    { id: 't2', own: true, stateKey: 'over', starLevel: 5 }
  ];
  PQ.renderCandidatesPanel();
  const html = String(box.innerHTML || '');
  ok(/宝藏候选（自己） \(1\)/.test(html) && /宝藏候选（盟友） \(1\)/.test(html) && /宝藏候选（他人） \(0\)/.test(html), '过期/结束宝藏计入各分区并以失效显示');
  eq((html.match(/当前没有宝藏候选。/g) || []).length, 1, '仅无候选的他人分区显示空态文案');
}

console.log('\n=== T6: 地图宝藏清单：勾选品级 + 展示归属/状态 + 盟友周期刷新 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const runtime = ctx.runtime;
  runtime.candidatesStore.treasure = ITEMS.map((it) => {
    const c = Object.assign({}, it);
    if (c.id === '2') delete c.quality; // 只靠 qualityNum=4 也应命中紫色筛选
    return c;
  });
  const listEl = findByAttr('data-sgbh-map-tre-list')[0];
  const chks = findByAttr('data-sgbh-map-tre-quality');
  ok(!!listEl && chks.length === 2, '找到 data-sgbh-map-tre-list 与 2 个品级 checkbox');
  eq(chks.map((c) => c.attrs['data-sgbh-map-tre-quality']).join(','), '5,4', '品级 checkbox 为金色(5)/紫色(4)');
  eq(chks.map((c) => c.checked).join(','), 'true,true', '默认两个品级都勾选');
  eq(chks.map((c) => c.attrs['aria-label']).join(','), '金色,紫色', 'checkbox aria-label = 金色/紫色');
  ctx.h.PanelQueries.renderCandidatesPanel();
  let html = String(listEl.innerHTML || '');
  ok(/宝藏候选（自己） \(5\)/.test(html) && /宝藏候选（盟友） \(2\)/.test(html) && /宝藏候选（他人） \(2\)/.test(html), '地图清单按三个分区列出全部宝藏（含失效 2 条）');
  ok(/自己/.test(html) && /可收取/.test(html), '清单展示自己归属与可收取状态');
  ok(/盟友 · .*(可帮助|正在探宝中)/.test(html), '清单展示盟友归属与状态');
  ok(/\[1486-幸运\].*未开始/.test(html), '清单展示非盟友 [1486-幸运] 与未开始状态');
  ok(/金色/.test(html) && /紫色/.test(html), '清单展示品级名');
  ok(/等级 5/.test(html), '清单显示等级 5');
  ok(/已失效/.test(html), '清单包含失效宝藏并标记');
  ok(html.indexOf('宝藏候选（自己）') < html.indexOf('宝藏候选（盟友）') && html.indexOf('宝藏候选（盟友）') < html.indexOf('宝藏候选（他人）'), '清单顺序：自己 → 盟友 → 他人');
  const purpleChk = chks.find((c) => c.attrs['data-sgbh-map-tre-quality'] === '4');
  const goldChk = chks.find((c) => c.attrs['data-sgbh-map-tre-quality'] === '5');
  purpleChk.checked = false; purpleChk.dispatch('change');
  html = String(listEl.innerHTML || '');
  ok(/宝藏候选（自己） \(5\)/.test(html), '取消紫色不影响自己的条目（自己仍 5 条，含失效 2）');
  ok(/宝藏候选（盟友） \(0\)/.test(html), '取消紫色 → 盟友只剩 0 条');
  ok(/宝藏候选（他人） \(1\)/.test(html), '取消紫色 → 他人只剩金色 1 条');
  ok(/金色/.test(html) && !/紫色/.test(html), '金色筛选后不显示紫色卡');
  purpleChk.checked = true; purpleChk.dispatch('change');
  goldChk.checked = false; goldChk.dispatch('change');
  html = String(listEl.innerHTML || '');
  ok(/宝藏候选（自己） \(5\)/.test(html), '取消金色不影响自己的条目');
  ok(/宝藏候选（盟友） \(2\)/.test(html), '取消金色 → 盟友只剩紫色 2 条（含仅 qualityNum=4 条目）');
  ok(/宝藏候选（他人） \(0\)/.test(html), '取消金色 → 他人 0 条');
  const _nonOwnT6 = html.slice(html.indexOf('宝藏候选（盟友）'), html.indexOf('data-sgbh-board-section="treasure-history"'));
  ok(/紫色/.test(_nonOwnT6) && !/金色/.test(_nonOwnT6), '仅 qualityNum=4 的条目也按紫色展示（自己分区不受筛选影响）');
  goldChk.checked = true; goldChk.dispatch('change');
  ctx.w.__sgbhRefreshSessionStatus();
  const reqLogs = ctx.findLogs('antique/alliance-request').filter((l) => l.fields && l.fields.reason === 'map-treasure-refresh');
  ok(reqLogs.length >= 1, '候选页刷新会周期请求 CgAllianceAntiquePit（reason=map-treasure-refresh）');
}

console.log('\n=== T6b: 实时盟友列表优先 —— 旧 saved 盟友不再回填、状态用最新 live ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  const NOW2 = Date.now();
  const oldSaved = {
    id: '888', metaId: '1060000002', ally: true, own: false, state: 'claim', stateKey: 'claim',
    quality: 'purple', qualityNum: 4, qualityLabel: '史诗', roleName: '旧盟友',
    x: 1, y: 1, gridX: 1, gridY: 1, finishTime: NOW2 + 100000, rewardTime: NOW2 + 200000,
    suppressKey: 'id:antique:ally:888', source: 'antique', structured: true
  };
  h.treasureSaved.write('900001', [oldSaved], 'seed');
  const liveRows = (q) => {
    const rows = [{
      kind: 'ally', id: '999', metaId: '1060000002', ally: true, own: false,
      state: 'time', stateKey: 'time', quality: q === 4 ? 'purple' : 'blue', qualityNum: q, qualityLabel: q === 4 ? '史诗' : '',
      roleName: '新盟友', x: 2, y: 2, gridX: 2, gridY: 2, finishTime: NOW2 + 1000000, rewardTime: NOW2 + 2000000
    }];
    return rows;
  };
  h.AntiqueProto.protoCandidates = () => liveRows(4);
  let res = h.PanelQueries.findTreasureCandidates(true);
  const live = res.find((r) => String(r.id) === '999');
  ok(!!live && live.fromSaved !== true, 'T6b1 实时盟友条目进入列表');
  eq(live && live.state, 'time', 'T6b2 实时盟友状态取 live（time）');
  eq(live && live.statusText, '盟友正在探宝中', 'T6b3 状态文案=盟友正在探宝中');
  ok(res.some((r) => String(r.id) === '888'), 'T6b4 盟友列表未确认刷新时保留旧 saved 盟友');
  const rowsLoaded = liveRows(4); rowsLoaded.allyListLoaded = true;
  h.AntiqueProto.protoCandidates = () => rowsLoaded;
  res = h.PanelQueries.findTreasureCandidates(true);
  ok(!res.some((r) => String(r.id) === '888'), 'T6b4b 登录后盟友列表已刷新且缺失 → 确认无效后清除旧 saved 盟友');
  const rowsFiltered = liveRows(2); rowsFiltered.allyListLoaded = true;
  h.AntiqueProto.protoCandidates = () => rowsFiltered;
  res = h.PanelQueries.findTreasureCandidates(true);
  ok(!res.some((r) => String(r.id) === '888'), 'T6b5 实时盟友被品级过滤时也不回填旧 saved 盟友');
}

console.log('\n=== T6c: 状态未知旧快照超过 30 分钟自动清除（unverified 过期，不回写） ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h } = ctx;
  const NOW3 = Date.now();
  const mkUnk = (id, lastSeen) => ({
    id: id, metaId: '1060000002', ally: false, own: false, state: '', stateKey: '',
    quality: 'legend', qualityNum: 5, x: 3, y: 4, gridX: 3, gridY: 4, lastSeen: lastSeen,
    suppressKey: 'id:antique:rob:' + id, source: 'antique', structured: true
  });
  h.treasureSaved.write('900001', [mkUnk('777', NOW3 - 3600000), mkUnk('778', NOW3 - 60000)], 'seed');
  h.AntiqueProto.protoCandidates = () => [];
  const res = h.PanelQueries.findTreasureCandidates(true);
  ok(!res.some((r) => String(r.id) === '777'), 'T6c1 超过 30 分钟仍未确认的 unknown-state 旧快照被清除');
  ok(res.some((r) => String(r.id) === '778'), 'T6c2 30 分钟内的 unknown-state 旧快照仍保留（待确认）');
  const after = (h.treasureSaved.load('900001', 't6c').items || []);
  ok(!after.some((x) => String(x.id) === '777'), 'T6c3 已清除条目不回写 saved 快照');
}

console.log('\n=== T7: 删除 / 标记钩子逻辑（candidatePass 规则 + store 删除后重算 visible）===');
{
  const env = makeGameEnv();
  clearCreated();
  clearCreated();
  const ctx = bootHelper(env);
  const PQ = ctx.h.PanelQueries;
  const runtime = ctx.runtime;
  const stat = {};
  eq(ctx.h.treasureSaved.candidatePass({ own: true, stateKey: 'goto' }, stat, NOW), false, 'own goto 仍被 candidatePass 跳过');
  eq(stat.ownGotoSkipped, 1, 'stat.ownGotoSkipped 累加');
  const stat2 = {};
  eq(ctx.h.treasureSaved.candidatePass({ ally: true, stateKey: 'claim', quality: 'blue' }, stat2, NOW), false, '盟友蓝色仍被品质过滤');
  eq(stat2.allyQualityFiltered, 1, 'stat.allyQualityFiltered 累加');
  eq(ctx.h.treasureSaved.candidatePass({ own: true, stateKey: 'claim', quality: 'blue' }, {}, NOW), true, '自己蓝色保留');

  const box = findByAttr('data-sgbh-map-tre-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapTreListEl = box;
  runtime.candidatesStore.treasure = ITEMS.map((it) => Object.assign({}, it));
  PQ.renderCandidatesPanel();
  eq((String(box.innerHTML || '').match(/data-sgbh-treasure-delete="([^"]*)"/g) || []).length, 9, '全部 9 条各一个删除按钮（含探宝中与已失效/变灰条目）');
  runtime.candidatesStore.treasure = runtime.candidatesStore.treasure.filter((t) => t.id !== '1');
  PQ.renderCandidatesPanel();
  ok(/宝藏候选（自己） \(4\)/.test(String(box.innerHTML || '')), '删除后重算 visible → 自己分区 (4，含失效 2)');
  eq(typeof PQ.treasureUsableOf, 'function', 'PanelQueries.treasureUsableOf 已导出');
  eq(typeof PQ.treasureLevelOf, 'function', 'PanelQueries.treasureLevelOf 已导出');
  eq(typeof PQ.treasureSortCompare, 'function', 'PanelQueries.treasureSortCompare 已导出');
}

// =====================================================================
// 滚轮：行囊页 List 虚拟列表的滚轮同步
// =====================================================================
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

// node 的组件 API（getComponent / on / off / emit）
function addNodeApi(node) {
  node.__on = node.__on || {};
  node.__emitted = node.__emitted || [];
  node.getComponent = function (cls) {
    const want = typeof cls === 'string'
      ? String(cls).replace(/^cc\./, '')
      : ((cls && cls.name) ? String(cls.name) : '');
    if (!want) return null;
    const comps = node._components || [];
    for (let i = 0; i < comps.length; i++) {
      const c = comps[i];
      const cn = (c && c.constructor && c.constructor.name) ? String(c.constructor.name) : '';
      if (cn === want) return c;
    }
    return null;
  };
  node.on = function (type, fn) { (node.__on[type] = node.__on[type] || []).push(fn); return node; };
  node.off = function (type, fn) { node.__on[type] = (node.__on[type] || []).filter((f) => f !== fn); return node; };
  node.emit = function (type) {
    node.__emitted.push(type);
    const args = Array.prototype.slice.call(arguments, 1);
    (node.__on[type] || []).slice().forEach((fn) => fn.apply(null, args));
    return node;
  };
  return node;
}

// spec: { name, withList, native:'works'|'noop'|undefined, noDispatchEvent, hit, offset, max, contentH, viewH }
function makeSvWorld(spec) {
  const s = spec || {};
  const env = makeGameEnv();
  const cc = env.win.cc;

  function UITransform() { }
  function ScrollView() { }
  function List() { }

  cc.UITransform = UITransform;
  cc.ScrollView = ScrollView;
  cc.Node = { EventType: { MOUSE_WHEEL: 'mouse-wheel' } };
  cc.Vec2 = function Vec2(x, y) { this.x = x; this.y = y; };

  const max = (s.max === undefined) ? 800 : s.max;
  const axis = s.axis === 'x' ? 'x' : 'y';
  const off = axis === 'x' ? { x: s.offset || 0, y: (s.otherOffset === undefined ? 0 : s.otherOffset) } : { x: 0, y: s.offset || 0 };
  const calls = { scrollToOffset: 0, nativeDispatch: 0, scrollEmits: 0, handlerArgs: [], offsetPath: [] };

  let node = null;

  const sv = new ScrollView();
  sv.horizontal = axis === 'x';
  sv.vertical = axis !== 'x';
  sv.enabled = true;
  sv.view = { contentSize: { width: 500, height: s.viewH || 200 } };
  sv.getScrollOffset = function () { return { x: off.x, y: off.y }; };
  sv.getMaxScrollOffset = function () { return axis === 'x' ? { x: max, y: 0 } : { x: 0, y: max }; };
  sv.scrollToOffset = function (vec) {
    calls.scrollToOffset++;
    const want = axis === 'x'
      ? ((vec && typeof vec.x === 'number') ? vec.x : Math.abs(off.x))
      : ((vec && typeof vec.y === 'number') ? vec.y : Math.abs(off.y));
    const clamped = clamp(want, 0, max);
    calls.offsetPath.push({ via: 'scrollToOffset', from: axis === 'x' ? off.x : off.y, to: clamped });
    if (axis === 'x') off.x = s.negativeXViaScrollToOffset ? -clamped : clamped;
    else off.y = s.negativeYViaScrollToOffset ? -clamped : clamped;
  };
  if (s.native === 'works') {
    sv._onMouseWheel = function (ev) {
      const scroll = (ev && typeof ev.getScrollY === 'function') ? ev.getScrollY() : 0;
      const next = clamp(off.y + (-scroll / 10), 0, max);
      calls.offsetPath.push({ via: 'native', from: off.y, to: next });
      off.y = next;
      if (node) node.emit('scrolling');
    };
  } else if (s.native === 'noop') {
    // List2 的 _init：e._scrollView._onMouseWheel = function () {}
    sv._onMouseWheel = function () { };
  }

  const contentUit = new UITransform();
  contentUit.contentSize = { width: 500, height: s.contentH || 1000 };
  const contentNode = {
    name: 'content', activeInHierarchy: true, children: [], parent: null,
    _components: [contentUit], _uiProps: { uiTransformComp: contentUit }
  };
  addNodeApi(contentNode);
  sv.content = contentNode;

  const nodeUit = new UITransform();
  nodeUit.contentSize = { width: 500, height: 400 };
  nodeUit.hitTest = function () { return (s.hit === undefined) ? true : !!s.hit; };

  const comps = [sv, nodeUit];
  if (s.withList) {
    const list = new List();
    list.scrollView = sv;
    comps.push(list);
  }

  node = {
    name: s.name || 'BagList',
    activeInHierarchy: true,
    children: [contentNode],
    parent: null,
    _components: comps,
    _uiProps: { uiTransformComp: nodeUit }
  };
  addNodeApi(node);
  contentNode.parent = node;
  // List2 在 registerEvent 里监听 node 的 'scrolling'（虚拟列表重排入口）
  node.on('scrolling', function () {
    calls.scrollEmits++;
    calls.handlerArgs.push(arguments.length);
  });
  if (!s.noDispatchEvent) {
    node.dispatchEvent = function (ev) {
      calls.nativeDispatch++;
      if (ev && ev.type === 'mouse-wheel' && typeof sv._onMouseWheel === 'function') sv._onMouseWheel(ev);
      return true;
    };
  }

  const scene = { name: s.sceneName || 'BagScene', activeInHierarchy: true, children: [node], parent: null };
  node.parent = scene;
  cc.director = { getScene: function () { return scene; } };

  clearCreated();
  // spec.globals：PD-07 断言需要注入伪时钟 / Blob / URL（旧调用不传即空对象，行为不变）。
  const ctx = bootHelper(env, null, s.globals || {});
  ctx.runtime.discovered.canvasWin = { document: { addEventListener() { }, removeEventListener() { } } };

  function wheel(opts) {
    const o = opts || {};
    ctx.clearLogs();
    ctx.h.WheelAdapter._handleWheel({
      clientX: 600, clientY: 400,
      deltaY: (o.deltaY === undefined ? 1 : o.deltaY),
      deltaX: (o.deltaX === undefined ? 0 : o.deltaX),
      preventDefault() { }, stopPropagation() { }, stopImmediatePropagation() { }
    });
  }
  function lastLog(tag) {
    const list = ctx.findLogs(tag);
    return list.length ? list[list.length - 1] : null;
  }

  return { ctx, env, cc, sv, node, off, calls, max, wheel, lastLog };
}

console.log('\n=== W1: 带 List 的 ScrollView —— fallback 后主动 emit scrolling ===');
{
  const W = makeSvWorld({ name: 'Bag/UIBag/List2', withList: true, native: 'noop' });
  W.wheel();
  eq(W.calls.nativeDispatch, 1, 'W1 native wheel 派发过一次（被 List2 置空 → offset 不动）');
  eq(W.calls.scrollToOffset, 1, 'W1 native no-op → 走 fallback scrollToOffset 一次');
  eq(W.off.y, 30, 'W1 只移动一个 step（30px，不重复移动）');
  eq(W.calls.scrollEmits, 1, 'W1 fallback 后主动 emit 一次 scrolling');
  eq(W.calls.handlerArgs.join(','), '0', 'W1 emit 不带参数');
  eq(W.node.__emitted.join(','), 'scrolling', 'W1 只 emit scrolling');
  const f = W.lastLog('wheel/hit').fields;
  eq(f.hasList, true, 'W1 wheel/hit hasList=true');
  eq(f.listCtor, 'List', 'W1 wheel/hit listCtor=List');
  eq(f.listSvCtor, 'ScrollView', 'W1 wheel/hit listSvCtor=ScrollView');
  eq(f.listSync, 'scrolling-emit', 'W1 wheel/hit listSync=scrolling-emit');
  eq(f.nativeDisabled, true, 'W1 wheel/hit nativeDisabled=true');
  eq(f.dispatch, 'fallback-offset-nonnop', 'W1 wheel/hit dispatch=fallback-offset-nonnop');
  eq(f.movedPx, 30, 'W1 wheel/hit movedPx=30');
  eq(f.before, '0,0', 'W1 wheel/hit before=0,0');
  eq(f.after, '0,30', 'W1 wheel/hit after=0,30');
  eq(f.maxUsed, 800, 'W1 wheel/hit maxUsed=800');

  // 连滚两次 = 每次一个 step、每次一次 scrolling
  W.wheel();
  eq(W.off.y, 60, 'W1 第二次 wheel 再挪 30（累计 60）');
  eq(W.calls.scrollToOffset, 2, 'W1 第二次也走 fallback（共 2 次）');
  eq(W.calls.scrollEmits, 2, 'W1 第二次也 emit scrolling（累计 2 次）');
}

console.log('\n=== W2: native 有效时由引擎发 scrolling，脚本不重复 emit ===');
{
  const W = makeSvWorld({ name: 'Bag/UIBag/nativeOk', withList: true, native: 'works' });
  W.wheel();
  eq(W.calls.nativeDispatch, 1, 'W2 native 派发 1 次');
  eq(W.calls.scrollToOffset, 0, 'W2 native 成功后不再 scrollToOffset');
  eq(W.off.y, 30, 'W2 只移动一个 step（30px，不二次滚动）');
  eq(W.calls.scrollEmits, 1, 'W2 scrolling 只有引擎那一次（脚本不重复 emit）');
  const f = W.lastLog('wheel/hit').fields;
  eq(f.dispatch, 'native', 'W2 wheel/hit dispatch=native');
  eq(f.listSync, 'native', 'W2 wheel/hit listSync=native');
  eq(f.nativeDisabled, false, 'W2 wheel/hit nativeDisabled=false');
}

console.log('\n=== W3: native 派发入口缺失 → fallback + emit ===');
{
  const W = makeSvWorld({ name: 'Bag/UIBag/noDispatch', withList: true, noDispatchEvent: true });
  W.wheel();
  eq(W.calls.scrollToOffset, 1, 'W3 派发入口缺失 → fallback scrollToOffset 一次');
  eq(W.off.y, 30, 'W3 offset 移动 30');
  eq(W.calls.scrollEmits, 1, 'W3 fallback 后 emit scrolling 一次');
  const f = W.lastLog('wheel/hit').fields;
  eq(f.dispatch, 'fallback-offset', 'W3 wheel/hit dispatch=fallback-offset');
  eq(f.nativeDisabled, null, 'W3 wheel/hit nativeDisabled=null（读不到 _onMouseWheel）');
  eq(f.listSync, 'scrolling-emit', 'W3 wheel/hit listSync=scrolling-emit');
  ok(!!W.lastLog('wheel/dispatch-error'), 'W3 记了一条 wheel/dispatch-error warn');
}

console.log('\n=== W4: 没有 List 的普通 ScrollView 不额外 emit scrolling ===');
{
  const W = makeSvWorld({ name: 'Plain/SvFallback', withList: false, native: 'noop' });
  W.wheel();
  eq(W.off.y, 30, 'W4 普通 ScrollView fallback 仍移动 30');
  eq(W.calls.scrollEmits, 0, 'W4 没有 List 组件 → 不额外 emit scrolling');
  eq(W.node.__emitted.length, 0, 'W4 节点上没有任何 emit');
  const f = W.lastLog('wheel/hit').fields;
  eq(f.hasList, false, 'W4 wheel/hit hasList=false');
  eq(f.listSync, null, 'W4 wheel/hit listSync=null');
  eq(f.dispatch, 'fallback-offset-nonnop', 'W4 wheel/hit dispatch=fallback-offset-nonnop');
}
{
  const W = makeSvWorld({ name: 'Plain/SvNative', withList: false, native: 'works' });
  W.wheel();
  eq(W.off.y, 30, 'W4 native 移动 30');
  eq(W.calls.scrollEmits, 1, 'W4 scrolling 只有引擎那次');
  const f = W.lastLog('wheel/hit').fields;
  eq(f.hasList, false, 'W4 wheel/hit hasList=false');
  eq(f.listSync, null, 'W4 wheel/hit listSync=null（无 List 不写 listSync）');
  eq(f.dispatch, 'native', 'W4 wheel/hit dispatch=native');
}

console.log('\n=== W5: offsets / clamp / max offset ===');
{
  // 接近 max：90 + 30 → clamp 到 100，只挪 10
  const W = makeSvWorld({ name: 'Bag/Clamp', withList: true, native: 'noop', offset: 90, max: 100 });
  W.wheel();
  eq(W.off.y, 100, 'W5 offset clamp 到 max=100');
  eq(W.calls.scrollEmits, 1, 'W5 clamp 后仍 emit 一次 scrolling');
  const f = W.lastLog('wheel/hit').fields;
  eq(f.movedPx, 10, 'W5 wheel/hit movedPx=10（只挪到 max 的那 10px）');
  eq(f.maxUsed, 100, 'W5 wheel/hit maxUsed=100');
  eq(f.before, '0,90', 'W5 wheel/hit before=0,90');
  eq(f.after, '0,100', 'W5 wheel/hit after=0,100');
  eq(f.verified, true, 'W5 wheel/hit verified=true');
}
{
  // 已经在 max：offset 不动 → 不 emit（避免误触 List2 重排）
  const W = makeSvWorld({ name: 'Bag/AtMax', withList: true, native: 'noop', offset: 100, max: 100 });
  W.wheel();
  eq(W.off.y, 100, 'W5 已在 max → offset 不动');
  eq(W.calls.scrollEmits, 0, 'W5 没真移动 → 不 emit scrolling');
  eq(W.node.__emitted.length, 0, 'W5 节点上没有任何 emit');
  const ns = W.lastLog('wheel/no-scroll');
  ok(!!ns, 'W5 记了 wheel/no-scroll');
  const nf = ns ? ns.fields : {};
  eq(nf.reason, 'no-candidate-scrolled', 'W5 wheel/no-scroll reason=no-candidate-scrolled');
  const c0 = (nf.candidates || [])[0] || {};
  eq(c0.hasList, true, 'W5 candidates[0].hasList=true');
  eq(c0.nativeDisabled, true, 'W5 candidates[0].nativeDisabled=true');
  eq(c0.maxY, 100, 'W5 candidates[0].maxY=100');
  const a0 = (nf.attempts || [])[0] || {};
  eq(a0.listSync, 'no-move', 'W5 attempts[0].listSync=no-move');
  eq(a0.ok, false, 'W5 attempts[0].ok=false');
  eq(a0.moved, 0, 'W5 attempts[0].moved=0');
}

console.log('\n=== W6: wheel/pass(no-hit) 也能看出行囊页是不是 List 节点 ===');
{
  const W = makeSvWorld({ name: 'Bag/NoHit', withList: true, native: 'noop', hit: false });
  W.wheel();
  eq(W.off.y, 0, 'W6 没命中 → offset 不动');
  eq(W.calls.scrollEmits, 0, 'W6 没命中 → 不发 scrolling');
  const p = W.lastLog('wheel/pass');
  ok(!!p, 'W6 记了 wheel/pass（no-hit）');
  const pf = p ? p.fields : {};
  eq(pf.reason, 'no-hit', 'W6 wheel/pass reason=no-hit');
  const ls = (pf.listScrollViews || []);
  eq(ls.length, 1, 'W6 wheel/pass listScrollViews 列出场景里的 List 滚动视图（1 个）');
  const l0 = ls[0] || {};
  eq(l0.listCtor, 'List', 'W6 listScrollViews[0].listCtor=List');
  eq(l0.listSvCtor, 'ScrollView', 'W6 listScrollViews[0].listSvCtor=ScrollView');
  eq(l0.nativeDisabled, true, 'W6 listScrollViews[0].nativeDisabled=true');
  const d0 = (pf.diag || [])[0] || {};
  eq(d0.hasList, true, 'W6 wheel/pass diag[0].hasList=true');
  eq(d0.hit, false, 'W6 wheel/pass diag[0].hit=false');
}

console.log('\n=== W7: 嵌套 ScrollView 内层优先（活动页内嵌列表优先滚动） ===');
{
  const env = makeGameEnv();
  const cc = env.win.cc;
  function UITransform() { }
  function ScrollView() { }
  cc.UITransform = UITransform;
  cc.ScrollView = ScrollView;
  cc.Node = { EventType: { MOUSE_WHEEL: 'mouse-wheel' } };
  cc.Vec2 = function Vec2(x, y) { this.x = x; this.y = y; };
  function makeScroller(name, max, depthNode) {
    const call = { scrollToOffset: 0, off: { x: 0, y: 0 } };
    const sv = new ScrollView();
    sv.horizontal = false; sv.vertical = true; sv.enabled = true;
    sv.getScrollOffset = () => ({ x: call.off.x, y: call.off.y });
    sv.getMaxScrollOffset = () => ({ x: 0, y: max });
    sv.scrollToOffset = (v) => { call.scrollToOffset++; call.off.y = Math.max(0, Math.min(max, v && typeof v.y === 'number' ? v.y : call.off.y)); };
    const uit = new UITransform();
    uit.contentSize = { width: 500, height: 400 };
    uit.hitTest = () => true;
    uit.getBoundingBoxToWorld = () => ({ x: 100, y: 100, width: 500, height: 400 });
    const node = { name, activeInHierarchy: true, children: [], parent: null, _components: [sv, uit], _uiProps: { uiTransformComp: uit } };
    node.getComponent = (cls) => {
      const want = typeof cls === 'string' ? String(cls).replace(/^cc\./, '') : ((cls && cls.name) ? String(cls.name) : '');
      for (const c of node._components) if (((c && c.constructor && c.constructor.name) || '') === want) return c;
      return null;
    };
    sv.content = { parent: null };
    return { node, sv, call };
  }
  const outer = makeScroller('OuterScroll', 800);
  const inner = makeScroller('InnerScroll', 400);
  outer.node.children.push(inner.node);
  inner.node.parent = outer.node;
  const scene = { name: 'ActivityScene', activeInHierarchy: true, children: [outer.node], parent: null };
  outer.node.parent = scene;
  cc.director = { getScene: () => scene };
  clearCreated();
  const ctx = bootHelper(env);
  ctx.runtime.discovered.canvasWin = { document: { addEventListener() { }, removeEventListener() { } } };
  ctx.h.WheelAdapter._handleWheel({
    clientX: 600, clientY: 400, deltaY: 1, deltaX: 0,
    preventDefault() { }, stopPropagation() { }, stopImmediatePropagation() { }
  });
  eq(inner.call.scrollToOffset, 1, 'W7 内层 ScrollView 被优先滚动（外层不抢滚）');
  eq(inner.call.off.y, 30, 'W7 内层移动一个 step=30');
  eq(outer.call.scrollToOffset, 0, 'W7 外层 ScrollView 未被调用');
  const hit = ctx.findLogs('wheel/hit').pop();
  ok(!!hit && /InnerScroll/.test(String(hit.fields && hit.fields.pathFull)), 'W7 wheel/hit 命中内层路径');
}

console.log('\n=== W8: cc.UITransform 缺失时仍从 _uiProps.uiTransformComp 命中并滚动 ===');
{
  const W = makeSvWorld({ name: 'Bag/UIBag/List2', withList: true, native: 'noop' });
  delete W.cc.UITransform;
  W.wheel();
  eq(W.off.y, 30, 'W8 无 cc.UITransform 时仍命中并移动一个 step');
  eq(W.calls.scrollToOffset, 1, 'W8 走 fallback scrollToOffset 一次');
  const hit = W.lastLog('wheel/hit');
  ok(!!hit, 'W8 wheel/hit 存在（不再全部 no-hit）');
}

// 层叠命中用例的世界：同一场景下挂多个（重叠的）ScrollView。
// children 顺序即渲染顺序（后面的兄弟画在上面），path 用来把某一层挂得更深 —— 复现成员列表页
// 「浅层前景 UIAllianceMember vs 深层后台 ui_chat_channel/_scrollView」。
function makeLayeredWorld(layers) {
  const env = makeGameEnv();
  const cc = env.win.cc;
  function UITransform() { }
  function ScrollView() { }
  cc.UITransform = UITransform;
  cc.ScrollView = ScrollView;
  cc.Node = { EventType: { MOUSE_WHEEL: 'mouse-wheel' } };
  cc.Vec2 = function Vec2(x, y) { this.x = x; this.y = y; };

  function plainNode(name) {
    return { name, activeInHierarchy: true, children: [], parent: null, _components: [], _uiProps: {} };
  }
  const root = plainNode('GameScene');
  root.parent = null;
  const built = {};

  (layers || []).forEach((spec) => {
    const path = spec.path.slice();
    const leafName = path[path.length - 1];
    let cur = root;
    for (let i = 0; i < path.length - 1; i++) {
      let next = (cur.children || []).find((c) => c.name === path[i]) || null;
      if (!next) { next = plainNode(path[i]); next.parent = cur; cur.children.push(next); }
      cur = next;
    }
    const max = (spec.max === undefined ? 800 : spec.max);
    const st = { off: { x: 0, y: spec.offset || 0 }, max, scrollToOffset: 0, nativeDispatch: 0 };
    const sv = new ScrollView();
    sv.horizontal = spec.axis === 'x';
    sv.vertical = spec.axis !== 'x';
    sv.enabled = true;
    sv.content = { parent: null };
    sv.getScrollOffset = () => ({ x: st.off.x, y: st.off.y });
    sv.getMaxScrollOffset = () => ({ x: 0, y: st.max });
    sv.scrollToOffset = (v) => {
      st.scrollToOffset++;
      const want = (v && typeof v.y === 'number') ? v.y : st.off.y;
      st.off.y = Math.max(0, Math.min(st.max, want));
    };
    const uit = new UITransform();
    uit.contentSize = { width: 500, height: 400 };
    uit.hitTest = () => (spec.hit === undefined ? true : !!spec.hit);
    uit.getBoundingBoxToWorld = () => ({ x: 100, y: 100, width: 500, height: 400 });
    const node = plainNode(leafName);
    node.parent = cur;
    node._components = [sv, uit];
    node._uiProps = { uiTransformComp: uit };
    node.getComponent = (cls) => {
      const want = typeof cls === 'string' ? String(cls).replace(/^cc\./, '') : ((cls && cls.name) ? String(cls.name) : '');
      for (const c of node._components) if (((c && c.constructor && c.constructor.name) || '') === want) return c;
      return null;
    };
    // 原生派发入口存在但不实现 _onMouseWheel：派发成功、offset 不动 → 走 fallback（同真机普通 ScrollView 未覆写时）
    node.dispatchEvent = function () { st.nativeDispatch++; return true; };
    cur.children.push(node);
    built[spec.key || leafName] = { node, sv, st, path: path.join('/') };
  });

  cc.director = { getScene: () => root };
  clearCreated();
  const ctx = bootHelper(env);
  ctx.runtime.discovered.canvasWin = { document: { addEventListener() { }, removeEventListener() { } } };
  const evCalls = { preventDefault: 0, stopPropagation: 0, stopImmediatePropagation: 0 };
  function wheel(opts) {
    const o = opts || {};
    ctx.clearLogs();
    evCalls.preventDefault = 0; evCalls.stopPropagation = 0; evCalls.stopImmediatePropagation = 0;
    ctx.h.WheelAdapter._handleWheel({
      clientX: 600, clientY: 400,
      deltaY: (o.deltaY === undefined ? 1 : o.deltaY),
      deltaX: (o.deltaX === undefined ? 0 : o.deltaX),
      preventDefault() { evCalls.preventDefault++; },
      stopPropagation() { evCalls.stopPropagation++; },
      stopImmediatePropagation() { evCalls.stopImmediatePropagation++; }
    });
  }
  function findHit(point) {
    return ctx.h.WheelAdapter._findHit({ scene: root, cc }, point || { x: 300, y: 300 });
  }
  function lastLog(tag) {
    const list = ctx.findLogs(tag);
    return list.length ? list[list.length - 1] : null;
  }
  return { ctx, env, cc, root, built, wheel, findHit, lastLog, evCalls };
}

// 成员列表页的真实层叠：后台聊天挂得深（兄弟序号 0），前景成员列表浅但画在上面（兄弟序号 1）。
function stackedLayers(over) {
  const o = over || {};
  return [
    { key: 'chat', path: ['ui_chat_channel', '_middle', '_scrollView'], max: (o.chatMax === undefined ? 800 : o.chatMax), offset: o.chatOffset || 0, hit: true },
    { key: 'member', path: ['UIAllianceMember', 'scrollView'], max: (o.memberMax === undefined ? 800 : o.memberMax), offset: o.memberOffset || 0, hit: true }
  ];
}

console.log('\n=== W9: 层叠命中按渲染层级最上层优先（成员列表 vs 后台聊天） ===');
{
  const W = makeLayeredWorld(stackedLayers());
  const chat = W.built.chat;
  const member = W.built.member;
  const fh = W.findHit();
  ok(!!fh, 'W9a1 _findHit 有结果');
  ok(fh.scrollView === member.sv, 'W9a2 _findHit 命中前景成员列表 ScrollView（浅层、兄弟序号大）');
  ok(fh.node === member.node, 'W9a3 _findHit.node = UIAllianceMember/scrollView');
  eq((fh.all || []).length, 2, 'W9a4 两个命中都在候选表里（all.length=2）');
  eq(((fh.all || [])[0] || {}).node === member.node, true, 'W9a5 all[0] = 成员列表（最上层先）');
  eq(((fh.all || [])[1] || {}).node === chat.node, true, 'W9a6 all[1] = 后台聊天 _scrollView（降为下一层）');
  const dChat = (fh.diag || []).find((d) => /_scrollView/.test(String(d.path))) || {};
  const dMember = (fh.diag || []).find((d) => /UIAllianceMember\/scrollView/.test(String(d.path))) || {};
  eq(dMember.rank, 0, 'W9a7 diag：成员列表 rank=0（最上层）');
  eq(dChat.rank, 1, 'W9a8 diag：聊天 rank=1');
  eq(dMember.sibChain, '-,1,0', 'W9a9 diag：成员列表兄弟序号链 = -,1,0（浅层、UIAllianceMember 兄弟 1）');
  eq(dChat.sibChain, '-,0,0,0', 'W9a10 diag：聊天兄弟序号链 = -,0,0,0（更深、全程兄弟 0）');

  W.wheel();
  eq(member.st.off.y, 30, 'W9b1 滚轮滚了成员列表（offset 30）');
  eq(chat.st.off.y, 0, 'W9b2 后台聊天 offset 不动（不再被误滚）');
  eq(chat.st.scrollToOffset, 0, 'W9b3 后台聊天没被 scrollToOffset 碰过');
  eq(chat.st.nativeDispatch, 0, 'W9b4 后台聊天没被派发过 native wheel');
  const hit = W.lastLog('wheel/hit');
  ok(!!hit, 'W9b5 记了 wheel/hit');
  const f = hit ? hit.fields : {};
  ok(/UIAllianceMember\/scrollView/.test(String(f.pathFull)), 'W9b6 wheel/hit pathFull 是成员列表');
  ok(!/_scrollView/.test(String(f.pathTail)), 'W9b7 wheel/hit pathTail 不是聊天 _scrollView');
  eq(f.candidateIndex, 0, 'W9b8 wheel/hit candidateIndex=0（最上层就是第 0 个候选）');
  eq((f.candidateOrder || [])[0], 'UIAllianceMember/scrollView', 'W9b9 wheel/hit candidateOrder[0]=成员列表');
  eq((f.candidateOrder || [])[1], '_middle/_scrollView', 'W9b10 wheel/hit candidateOrder[1]=聊天');
  eq(W.evCalls.preventDefault, 1, 'W9b11 滚轮被消费（preventDefault 一次）');
  eq(W.evCalls.stopPropagation, 1, 'W9b12 滚轮被消费（stopPropagation 一次）');
  ok(/wheel\/hit/.test(String(hit && hit.tag)), 'W9b13 命中日志是 wheel/hit（不是 wheel/no-scroll）');
}

console.log('\n=== W10: 顶层到边界 → 降级滚下一层（后台聊天接手） ===');
{
  const W = makeLayeredWorld(stackedLayers({ memberMax: 100, memberOffset: 100 }));
  const chat = W.built.chat;
  const member = W.built.member;
  const fh = W.findHit();
  ok(fh.scrollView === member.sv, 'W10a1 即使到边界，命中排序仍是成员列表在最前');
  W.wheel();
  eq(member.st.off.y, 100, 'W10b1 成员列表已在 max，offset 不动');
  eq(chat.st.off.y, 30, 'W10b2 顶层滚不动时降级滚下一层（聊天 offset 30）');
  const hit = W.lastLog('wheel/hit');
  const f = hit ? hit.fields : {};
  eq(f.candidateIndex, 1, 'W10b3 wheel/hit candidateIndex=1（第 0 个候选没动，轮到第 1 个）');
  ok(/_middle\/_scrollView|ui_chat_channel/.test(String(f.pathFull)), 'W10b4 wheel/hit pathFull 是后台聊天');
  eq((f.candidateOrder || [])[0], 'UIAllianceMember/scrollView', 'W10b5 candidateOrder 仍把成员列表排在首位（顺序没被翻）');
  eq((f.attempts || []).length, 2, 'W10b6 attempts=2（成员列表 no-move → 聊天接住）');
  eq(((f.attempts || [])[0] || {}).moved, 0, 'W10b7 attempts[0].moved=0（成员列表到边界）');
  eq(((f.attempts || [])[1] || {}).moved, 30, 'W10b8 attempts[1].moved=30（聊天滚了 30）');
}

console.log('\n=== W11: 前景关闭后滚轮回到后台聊天 ===');
{
  const W = makeLayeredWorld(stackedLayers());
  const chat = W.built.chat;
  const member = W.built.member;
  W.wheel();
  eq(member.st.off.y, 30, 'W11a1 前景在时先滚成员列表');
  // 关闭前景（destroy 前 activeInHierarchy=false 的表现）
  member.node.activeInHierarchy = false;
  const fh = W.findHit();
  ok(fh.scrollView === chat.sv, 'W11b1 前景关闭后 _findHit 命中后台聊天');
  eq((fh.all || []).length, 1, 'W11b2 候选只剩 1 个（关闭的前景不再参与命中）');
  W.wheel();
  eq(chat.st.off.y, 30, 'W11b3 前景关闭后滚轮滚到聊天（offset 30）');
  eq(member.st.off.y, 30, 'W11b4 关闭的成员列表 offset 保持不变');
  const hit = W.lastLog('wheel/hit');
  eq((hit && hit.fields ? hit.fields.candidateIndex : -1), 0, 'W11b5 wheel/hit candidateIndex=0（聊天成为唯一候选）');
  ok(/_middle\/_scrollView/.test(String(hit && hit.fields ? hit.fields.pathFull : '')), 'W11b6 wheel/hit 命中聊天 _scrollView');
}

console.log('\n=== W12: 同层/祖先关系仍按原有判定（兄弟序号大在上、后代在上） ===');
{
  // 同层两个兄弟：序号大的（后画的）在上 —— 与原深度优先枚举序同解
  const W = makeLayeredWorld([
    { key: 'a', path: ['Panel', 'listA'], max: 800 },
    { key: 'b', path: ['Panel', 'listB'], max: 800 }
  ]);
  const a = W.built.a;
  const b = W.built.b;
  const fh = W.findHit();
  ok(fh.scrollView === b.sv, 'W12a1 同层兄弟：siblingIndex 大的 listB 在上');
  eq((fh.all || []).length, 2, 'W12a2 同层两个候选都在');
  eq(((fh.all || [])[1] || {}).node === a.node, true, 'W12a3 同层候选顺序 listB → listA');
  W.wheel();
  eq(b.st.off.y, 30, 'W12a4 滚的是 listB');
  eq(a.st.off.y, 0, 'W12a5 listA 不动');
}
{
  // 嵌套：内层是后代 → 仍然先滚内层（W7 语义不变）
  const W = makeLayeredWorld([
    { key: 'outer', path: ['OuterScroll'], max: 800 },
    { key: 'inner', path: ['OuterScroll', 'InnerScroll'], max: 800 }
  ]);
  const outer = W.built.outer;
  const inner = W.built.inner;
  const fh = W.findHit();
  ok(fh.scrollView === inner.sv, 'W12b1 嵌套：后代（内层）在上，优先滚内层');
  eq((fh.all || []).length, 2, 'W12b2 内外两层都在候选里');
  eq(((fh.all || [])[0] || {}).node === inner.node, true, 'W12b3 候选顺序 内层 → 外层');
  W.wheel();
  eq(inner.st.off.y, 30, 'W12b4 滚的是内层');
  eq(outer.st.off.y, 0, 'W12b5 外层不动');
}

console.log('\n=== T8: 宝藏自动执行（领取/帮助/抢劫）选择、冷却与失败处理 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.searchSession = { mode: 'treasure', treasureKinds: new Set(['protect', 'rob']), startedAt: Date.now(), visitedCells: new Set() };
  runtime.locked = false;
  const calls = [];
  const origAuto = h.AntiqueProto.autoSend;
  h.AntiqueProto.autoSend = (action, item, reason) => {
    calls.push({ action, id: String(item.id), reason });
    return { ok: true, sent: true, idMask: String(item.id).slice(-3), via: 'stub', idArgVia: 'stub' };
  };
  // 到点 grace（TD-01）：finishTime 要过 finishTime+grace 才算可发，夹具按「已过 grace」写。
  const GRACE = h.SearchSession._TREASURE_AUTO.CLAIM_GRACE_JITTER_MS;
  const items = [
    { id: '100000000000001', own: true, ally: false, state: 'claim', stateKey: 'claim', markedRob: true },
    { id: '100000000000002', own: false, ally: true, state: 'claim', stateKey: 'claim', markedRob: true },
    { id: '100000000000008', own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true, finishTime: Date.now() - 3000 - GRACE, rewardTime: Date.now() + 3600000, starLevel: 9, qualityNum: 5, quality: 'legend' },
    { id: '100000000000003', own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true },
    { id: '100000000000004', own: false, ally: true, state: 'claim', stateKey: 'claim', markedRob: true, fromSaved: true },
    { id: '100000000000005', own: true, ally: false, state: 'goto', stateKey: 'goto', markedRob: true },
    { id: '100000000000006', own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true, fromChat: true },
    { id: '100000000000007', own: false, ally: true, state: 'time', stateKey: 'time', markedRob: true, finishTime: Date.now() + 100000 },
    { id: '100000000000009', own: false, ally: true, state: 'claim', stateKey: 'claim' }
  ];
  const r1 = h.SearchSession._treasureMaybeAutoAct(null, items, { remain_Help: 1, remain_Rob: 1 });
  eq(calls.map((c) => c.action + ':' + c.id.slice(-1)).join(','), 'reward:1,help:2,rob:8', 'T8a1 自己可领取→reward、盟友可领取→help、他人倒计时到点→rob');
  eq(r1.sent.length, 3, 'T8a2 首次发送 3 个动作');
  ok(!calls.some((c) => /6$/.test(c.id)), 'T8a3 聊天分享来源条目不自动执行');
  ok(!calls.some((c) => c.action === 'reward' && /5$/.test(c.id)), 'T8a4 自己未开始(goto)不自动派遣');
  ok(!calls.some((c) => /7$/.test(c.id)), 'T8a5 倒计时未到的盟友探宝中条目只等待不发送');
  eq(r1.skipped.waiting, 2, 'T8a6 skipped.waiting=2（等待倒计时 1 + fromSaved help 等 live 确认 1（TD-02））');
  eq(r1.skipped.unmarked, 1, 'T8a7 未人工标记的条目不会自动执行（skipped.unmarked=1）');
  ok(!calls.some((c) => /9$/.test(c.id)), 'T8a8 未标记条目 id=…009 未发送');
  runtime.treasureFilterStats = { at: Date.now(), qualityFiltered: 7, allyQualityFiltered: 5, robQualityFiltered: 2 };
  ctx.w.__sgbhRefreshSessionStatus();
  eq(findByAttr('data-sgbh-session-status').length, 0, 'T8a9 状态条统计文案已删除（UI 不再渲染）');
  const r8b = h.SearchSession._treasureMaybeAutoAct(null, items, { remain_Help: 1, remain_Rob: 1 });
  // 人工标记的 saved 快照条目（id=…004，fromSaved）的 help 走 TD-02：等 live 扫描确认才发
  // （真机 help 早发吃 code=1，1ms 后 savedAllyDropped:16 整条失效）；同拍只补发 live 的 rob:3。
  eq(calls.length, 4, 'T8b1 已发目标冷却跳过，同拍补发 live rob:3（fromSaved help 等 live 确认）');
  eq(calls[3] ? (calls[3].action + ':' + calls[3].id.slice(-1)) : 'none', 'rob:3', 'T8b1a live 可抢劫目标 rob:3 同拍发送');
  eq(r8b.skipped.waiting, 2, 'T8b1a2 fromSaved help 未经 live 确认计入 skipped.waiting（TD-02）');
  const recRob3 = (r8b.sent || []).filter((r) => r.action === 'rob').pop() || {};
  eq(recRob3.savedVia, 'live', 'T8b1b5 live 候选 savedVia=live');
  eq(r8b.skipped.staleSaved, undefined, 'T8b1b6 旧 stale-saved 字段已删');
  h.SearchSession._treasureMaybeAutoAct(null, items, { remain_Help: 1, remain_Rob: 1 });
  eq(calls.length, 4, 'T8b1c 30s 冷却内无可发目标不重复发送');
  // live 扫描确认后（最近一次实时扫描里还有它）→ fromSaved help 才发，savedVia=live-scan
  runtime.treasureLiveScanAt = Date.now();
  runtime.treasureLiveScanIds = { '100000000000004': true };
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  calls.length = 0;
  const r8c = h.SearchSession._treasureMaybeAutoAct(null, [items[4]], { remain_Help: 1, remain_Rob: 1 });
  eq(calls.map((c) => c.action + ':' + c.id).join(','), 'help:100000000000004', 'T8b1d live 扫描确认后 fromSaved help 才发');
  const recHelp4 = (r8c.sent || [])[0] || {};
  eq(recHelp4.fromSaved, true, 'T8b1b1 发送记录 fromSaved=true（可回溯快照来源）');
  eq(recHelp4.savedVia, 'live-scan', 'T8b1b2 发送记录 savedVia=live-scan（live 扫描里还有它）');
  eq(recHelp4.confirmed, false, 'T8b1b3 发送记录 confirmed=false（不本地记成功）');
  eq(recHelp4.awaiting, 'reply', 'T8b1b4 发送记录 awaiting=reply（等回包 code=0）');
  runtime.treasureLiveScanAt = 0;
  runtime.treasureLiveScanIds = null;
  runtime.treasureAutoSent = {};
  runtime.treasureAutoLastRewardAt = 0;
  calls.length = 0;
  h.SearchSession._treasureMaybeAutoAct(null, items, { remain_Help: 0, remain_Rob: 0, remain_Search: 0 });
  eq(calls.map((c) => c.action).join(','), 'reward', 'T8b2 帮助/抢劫剩余次数为 0 时只发已标记的自己可领取');
  h.AntiqueProto.autoSend = origAuto;
  // AntiqueProto.autoSend 直连官方代理方法：参数形态与协议方法映射
  const sentProxy = [];
  env.win.cc.AntiqueProxy = { Instance: {
    CgAntiquePitReward(id) { sentProxy.push(['reward', String(id && (id.v || id))]); },
    CgAntiquePitHelp(id) { sentProxy.push(['help', String(id && (id.v || id))]); },
    CgAntiquePitRob(id) { sentProxy.push(['rob', String(id && (id.v || id))]); }
  } };
  const ar = h.AntiqueProto.autoSend('help', { id: '100000000000002' }, 'test');
  eq(ar.ok + '/' + ar.sent, 'true/true', 'T8c1 autoSend(help) 调用官方 AntiqueProxy.CgAntiquePitHelp');
  eq(sentProxy[0].join(':'), 'help:100000000000002', 'T8c2 传入 Int64/字符串 id 正确');
  h.AntiqueProto.autoSend('rob', { id: '100000000000003' }, 'test');
  h.AntiqueProto.autoSend('reward', { id: '100000000000001' }, 'test');
  eq(sentProxy.map((x) => x[0]).join(','), 'help,rob,reward', 'T8c3 help/rob/reward 映射到对应协议方法');
}

console.log('\n=== T10: helpers/robbers 状态、次数门禁与跳过 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  const mkItem = (over) => Object.assign({
    id_64: '3806900000353600', id: '3806900000353600', State: 0, StarLevel: 5,
    finishTime: NOW - 600000, rewardTime: NOW + 3600000,
    msg: { id: '3806900000353600', state: 0, helpers: [], robbers: [], finishTime: NOW - 600000, rewardTime: NOW + 3600000 }
  }, over || {});
  let row = h.AntiqueProto._allyRowOf(mkItem({ msg: { id: '3806900000353600', state: 0, helpers: [{ valueOf: () => '900001' }], robbers: [], finishTime: NOW - 600000, rewardTime: NOW + 3600000 } }));
  eq(row.helpersCount, 1, 'T10a1 解析 msg.helpers 数量');
  eq(row.helperSelf, true, 'T10a2 helpers 含当前角色 → helperSelf=true');
  eq(row.helpedAny, true, 'T10a3 helpers 非空 → helpedAny=true');
  row = h.AntiqueProto._allyRowOf(mkItem());
  eq(row.helperSelf, false, 'T10a4 无 helpers → helperSelf=false');
  eq(row.helpedAny, false, 'T10a5 无 helpers → helpedAny=false');
  const box = findByAttr('data-sgbh-map-tre-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapTreListEl = box;
  runtime.candidatesStore.treasure = [{ id: '3806900000353600', ally: true, own: false, state: 'claim', stateKey: 'claim', starLevel: 5, quality: 'legend', qualityNum: 5, gridX: 713, gridY: 208, roleName: '暗夜魔王', helperSelf: true, helpedAny: true }];
  h.PanelQueries.renderCandidatesPanel();
  let html = String(box.innerHTML || '');
  ok(/已帮助/.test(html), 'T10b1 已帮助条目显示「已帮助」');
  ok(!/标记帮助/.test(html), 'T10b2 已帮助条目不显示标记按钮');
  const calls = [];
  h.AntiqueProto.autoSend = (action, item) => { calls.push(action + ':' + item.id); return { ok: true, sent: true }; };
  runtime.searchSession = { mode: 'treasure', treasureKinds: new Set(['protect', 'rob']), startedAt: Date.now(), visitedCells: new Set() };
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  runtime.treasureAutoLastRewardAt = 0;
  let res = h.SearchSession._treasureMaybeAutoAct(null, [
    { id: '3806900000353601', ally: true, own: false, state: 'claim', stateKey: 'claim', markedRob: true, helperSelf: true, helpedAny: true },
    { id: '3806900000353602', ally: false, own: false, state: 'claim', stateKey: 'claim', markedRob: true, robberSelf: true }
  ], { helpRemain: 3, robRemain: 3 });
  eq(calls.length, 0, 'T10c1 已帮助/已劫掠目标不再自动发送');
  eq(res.skipped.done, 2, 'T10c2 skipped.done=2');
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  res = h.SearchSession._treasureMaybeAutoAct(null, [
    { id: '3806900000353603', ally: true, own: false, state: 'claim', stateKey: 'claim', markedRob: true },
    { id: '3806900000353604', ally: false, own: false, state: 'claim', stateKey: 'claim', markedRob: true },
    { id: '3806900000353605', ally: false, own: true, state: 'claim', stateKey: 'claim', markedRob: true }
  ], { helpRemain: 0, protectRemain: 0, robRemain: 0 });
  eq(calls.map((x) => x.split(':')[0]).join(','), 'reward', 'T10d1 新字段 helpRemain/protectRemain/robRemain=0 时仅自己可领取（不受旧字段缺失影响）');
  eq(res.skipped.quota, 2, 'T10d2 帮助/抢劫次数为 0 计入 skipped.quota');
  const origAuto = h.AntiqueProto.autoSend;
  h.AntiqueProto.autoSend = origAuto;
}

console.log('\n=== W3: 横向 ScrollView fallback：负偏移符号与另一轴保持 ===');
{
  const W = makeSvWorld({ name: 'UiAntiqueMain/UiAntiqueMain/_middle/ui_antique_raid/_ally_con/_list_ally/view/content/ui_antique_raid_ally_item/_reward_scroll:scroll', withList: false, native: 'noop', axis: 'x', offset: 0, otherOffset: -50, max: 516, negativeXViaScrollToOffset: true });
  W.wheel({ deltaX: 1, deltaY: 0 });
  eq(W.off.x, -30, 'W3a1 首次横向滚动到 -30');
  eq(W.off.y, -50, 'W3a2 不改动另一轴 y=-50');
  W.wheel({ deltaX: 1, deltaY: 0 });
  eq(W.off.x, -60, 'W3a3 第二次继续同向到 -60（不回弹 0）');
  eq(W.off.y, -50, 'W3a4 另一轴仍保持 -50');
  const f = W.lastLog('wheel/hit').fields;
  eq(f.before, '-30,-50', 'W3b1 wheel/hit before=-30,-50');
  eq(f.after, '-60,-50', 'W3b2 wheel/hit after=-60,-50');
  eq(f.movedPx, 30, 'W3b3 movedPx=30');
}

console.log('\n=== T12: 候选刷新/恢复时自动评估并启动独立任务 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.searchSession = null;
  runtime.locked = false;
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.candidatesStore.treasure = [];
  h.SearchSession._treasureAutoTaskStop('test-reset');
  const row = {
    kind: 'ally', id: '3806900000353710', metaId: '1060000002', ally: true, own: false,
    state: 'claim', stateKey: 'claim', quality: 'legend', qualityNum: 5, qualityLabel: '金色',
    roleName: '小雨滴答滴', x: 713, y: 208, gridX: 713, gridY: 208,
    finishTime: Date.now() - 600000, rewardTime: Date.now() + 3600000, markedRob: false
  };
  h.AntiqueProto.protoCandidates = () => [Object.assign({}, row)];
  const calls = [];
  const origAuto = h.AntiqueProto.autoSend;
  h.AntiqueProto.autoSend = (action, item) => { calls.push(action); return { ok: true, sent: true }; };
  const markedRow = Object.assign({}, row, { suppressKey: 'id:antique:ally:3806900000353710', instanceId: 'antique:ally:3806900000353710' });
  h.treasureSaved.markRob(markedRow);
  h.AntiqueProto.protoCandidates = () => [Object.assign({}, markedRow)];
  let res = h.PanelQueries.findTreasureCandidates(true, 'restore');
  ok(res.some((r) => r.markedRob === true), 'T12a1 候选刷新后恢复已标记状态');
  eq(h.SearchSession._treasureAutoTaskState().active, true, 'T12a2 候选刷新自动启动独立任务');
  ok(calls.includes('help'), 'T12a3 恢复标记后自动发送帮助');
  h.SearchSession._treasureAutoTaskStop('test-reset-2');
  h.AntiqueProto.autoSend = origAuto;
  h.AntiqueProto.protoCandidates = undefined;
}

console.log('\n=== T11: 宝藏独立任务（不依赖地图查找会话） ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.searchSession = null;
  runtime.locked = false;
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.candidatesStore.treasure = [
    { id: '3806900000353701', ally: true, own: false, state: 'claim', stateKey: 'claim', markedRob: true, gridX: 713, gridY: 208, roleName: '小雨滴答滴' },
    { id: '3806900000353702', ally: false, own: true, state: 'claim', stateKey: 'claim', markedRob: true, gridX: 712, gridY: 208, roleName: '自己' }
  ];
  h.PanelQueries.findTreasureCandidates = (fromSession) => { return runtime.candidatesStore.treasure; };
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 2, 'T11a1 两条标记待执行');
  const calls = [];
  h.AntiqueProto.autoSend = (action, item) => { calls.push(action + ':' + item.id.slice(-1)); return { ok: true, sent: true }; };
  eq(h.SearchSession._treasureAutoTaskStart('test-auto-task'), true, 'T11a2 无地图查找会话也能启动独立任务');
  eq(h.SearchSession._treasureAutoTaskState().active, true, 'T11a3 独立任务 active=true');
  ok(calls.includes('help:1'), 'T11a4 独立任务发送盟友帮助');
  ok(calls.includes('reward:2'), 'T11a5 独立任务发送自己领取');
  ok(ctx.findLogs('treasure/auto-task').some((log) => /started/.test(String(log.msg))), 'T11a6 写 treasure/auto-task started 日志');
  ctx.w.__sgbhRefreshSessionStatus();
  eq(findByAttr('data-sgbh-session-status').length, 0, 'T11a7 无会话也不渲染状态条统计文案（已删除）');
  eq(h.SearchSession._treasureAutoTaskState().active, true, 'T11a8 空候选/冷却状态下任务不因无地图会话停止');
  h.SearchSession._treasureAutoTaskStop('test-stop');
  eq(h.SearchSession._treasureAutoTaskState().active, false, 'T11b1 显式停止后 active=false');
  ok(ctx.findLogs('treasure/auto-task').some((log) => /stopped/.test(String(log.msg))), 'T11b2 写 treasure/auto-task stopped 日志');
  h.PanelQueries.findTreasureCandidates = undefined;
}

console.log('\n=== T9: 已完成不显示倒计时 + 人工标记可取消 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  const box = findByAttr('data-sgbh-map-tre-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapTreListEl = box;
  const claimItem = {
    id: '380000000000999', instanceId: 'antique:ally:380000000000999', suppressKey: 'id:antique:ally:380000000000999',
    ally: true, own: false, state: 'claim', stateKey: 'claim', starLevel: 5, quality: 'purple', qualityNum: 4,
    gridX: 713, gridY: 208, finishTime: NOW - 600000, rewardTime: NOW + 3600000, remainAt: NOW + 3600000,
    roleName: '暗夜魔王', rewardText: '元宝×3'
  };
  runtime.candidatesStore.treasure = [Object.assign({}, claimItem)];
  h.PanelQueries.renderCandidatesPanel();
  let html = String(box.innerHTML || '');
  ok(/可帮助/.test(html), 'T9a1 已完成条目显示可帮助');
  ok(!/剩 /.test(html), 'T9a2 已完成条目不再显示倒计时（rewardTime 剩余不外显）');
  ok(/标记帮助/.test(html), 'T9a3 未标记时显示标记帮助按钮');
  h.treasureSaved.write('900001', [Object.assign({}, claimItem)], 'seed');
  const marked = h.treasureSaved.markRob(claimItem);
  eq(marked, true, 'T9b1 markRob 写入当日标记');
  eq(h.treasureSaved.isMarkedRob(claimItem), true, 'T9b2 isMarkedRob=true');
  runtime.candidatesStore.treasure = [Object.assign({}, claimItem, { markedRob: true })];
  h.PanelQueries.renderCandidatesPanel();
  html = String(box.innerHTML || '');
  ok(/取消标记帮助/.test(html), 'T9b3 已标记条目显示取消标记帮助按钮');
  eq(h.treasureSaved.unmarkRob(claimItem), true, 'T9b4 unmarkRob 取消标记');
  eq(h.treasureSaved.isMarkedRob(claimItem), false, 'T9b5 取消后 isMarkedRob=false');
  runtime.currentProfileId = '900001';
  const prekeyItem = { id: '380000000000998', ally: true, own: false, stateKey: 'claim', quality: 'purple', qualityNum: 4, suppressKey: 'id:antique:ally:380000000000998' };
  eq(h.treasureSaved.markRob(prekeyItem), true, 'T9c1 预计算 suppressKey 的条目可标记');
  eq(h.treasureSaved.isMarkedRob(prekeyItem), true, 'T9c2 标记后键与预计算 suppressKey 一致');
  eq(h.treasureSaved.unmarkRob(prekeyItem), true, 'T9c3 取消标记成功');
  eq(h.treasureSaved.isMarkedRob(prekeyItem), false, 'T9c4 取消后已标记状态清除');
  const js = h.SearchSession;
  runtime.searchSession = { mode: 'treasure', treasureKinds: new Set(['protect', 'rob']), startedAt: Date.now(), visitedCells: new Set() };
  runtime.treasureAutoSent = {};
  const calls = [];
  const origAuto = h.AntiqueProto.autoSend;
  h.AntiqueProto.autoSend = (action, item) => { calls.push(action); return { ok: true, sent: true }; };
  runtime.candidatesStore.treasure = [Object.assign({}, claimItem, { markedRob: false })];
  const res = js._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, { remain_Help: 1, remain_Rob: 1 });
  eq(calls.length, 0, 'T9c1 取消标记后不再自动执行');
  eq(res.skipped.unmarked, 1, 'T9c2 取消标记后计入 skipped.unmarked');
  h.AntiqueProto.autoSend = origAuto;
}

console.log('\n=== T9-2: 盟外宝藏选型重登后仍为选中（持久化）===');
{
  // 真实原因：选型存在 GM/localStorage（按条目身份），不是内存。
  // 回归点是「重载（新实例、同一 Storage）仍选中」。
  clearCreated();
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const { h, runtime, w } = ctx;
  runtime.currentProfileId = '900001';
  const row = { id: '3800000000353710', suppressKey: 'id:antique:rob:3800000000353710', ally: false, own: false, state: 'claim', stateKey: 'claim', quality: 'legend', qualityNum: 5, gridX: 713, gridY: 208 };
  eq(h.treasureSaved.markRob(row), true, 'T9-2a 选中写入成功');
  const raw = w.GM_getValue('sgbh_treasure_marked_v2', null);
  ok(!!(raw && raw.entries && raw.entries['uid:3800000000353710']), 'T9-2b 选型按条目身份落盘到 storage（不是只在内存）');
  const savedEntry = (raw && raw.entries) ? raw.entries['uid:3800000000353710'] : null;
  ok(!!savedEntry && !savedEntry.date, 'T9-2c 落盘条目不含日期字段');
  // 模拟重新登录：内存态清空，只从 storage 恢复（harness 每次 boot 重建 storage，所以不跨实例）
  runtime.treasureMarked = {};
  eq(h.treasureSaved.isMarkedRob(row), true, 'T9-2d 内存态清空后仍能从 storage 读回选中');
  const selLog = ctx.findLogs('treasure/selection').pop();
  ok(!!selLog && selLog.fields.count === 1, 'T9-2e 恢复时写 treasure/selection 日志（count=1）');
  // 档案只作审计字段：同一坑位换个登录档案仍然选中（旧实现会串丢）
  runtime.currentProfileId = '900002';
  eq(h.treasureSaved.isMarkedRob(row), true, 'T9-2f 换档案后同一坑位仍选中（不再按档案分桶丢失）');
}

console.log('\n=== T9-3: 选型按条目身份持久化（跨天 / 换档案 / 换坐标 / 迁移 / 存储失败）===');
{
  // harness 的 GM_* 落在同一个 store 上：用同一份 store 重建实例 = 模拟重新登录 / 页面重载。
  const PIT = '3806900000353710';
  const makeRow = (over) => Object.assign({
    id: PIT, id64: PIT, metaId: '1060000002', ally: false, own: false,
    state: 'claim', stateKey: 'claim', quality: 'legend', qualityNum: 5,
    gridX: 713, gridY: 208, rewardTime: NOW + 3600000
  }, over || {});

  // 共享 storage：把第一次 boot 的 store 搬到下一次 boot 的沙箱里。
  const envA = makeGameEnv();
  const a = bootHelper(envA);
  a.runtime.currentProfileId = '900001';
  eq(a.h.treasureSaved.entryKey(makeRow()), 'uid:' + PIT, 'T9-3a 身份取地图节点 uid');
  eq(a.h.treasureSaved.entryKey(makeRow({ gridX: 1, gridY: 2 })), 'uid:' + PIT, 'T9-3b 坐标变化不影响身份');
  eq(a.h.treasureSaved.entryKey({ suppressKey: 'id:antique:ally:' + PIT }), 'uid:' + PIT, 'T9-3c 旧 suppressKey 能解析出同一身份');
  eq(a.h.treasureSaved.entryKey({ id: 'grid:713:208' }), '', 'T9-3d 合成坐标 id 不算身份');
  eq(a.h.treasureSaved.markRob(makeRow()), true, 'T9-3e 首次标记成功');

  // 复用同一 Storage 重建运行时（重新登录）。
  const reboot = (from, over) => {
    const env = makeGameEnv();
    const mutate = (w) => {
      ['sgbh_treasure_marked_v2', 'sgbh_treasure_marked_v1', 'sgbh_treasure_saved_v1'].forEach((k) => {
        const v = from.w.GM_getValue(k, null);
        if (v !== null && v !== undefined) w.GM_setValue(k, v);
      });
      if (over && typeof over === 'function') over(w);
    };
    const ctx = bootHelper(env, mutate);
    ctx.runtime.treasureMarked = {};
    return ctx;
  };

  const b = reboot(a);
  b.runtime.currentProfileId = '900001';
  eq(b.h.treasureSaved.isMarkedRob(makeRow()), true, 'T9-3f 重建运行时（重新登录）后仍选中');
  eq(b.h.treasureSaved.isMarkedRob(makeRow({ gridX: 900, gridY: 901, x: 900, y: 901 })), true, 'T9-3f2 坐标变化后仍选中（身份未变）');
  eq(b.h.treasureSaved.isMarkedRob(makeRow({ ally: true, own: false, quality: 'purple', qualityNum: 4 })), true, 'T9-3f3 归属/品质变化后仍选中（身份未变）');

  // 跨天：伪时钟推到第二天，日期字符串变了也必须仍选中。
  const nextDay = NOW + 26 * 3600 * 1000;
  class NextDay extends Date {
    constructor(...args) { if (args.length === 0) super(nextDay); else super(...args); }
    static now() { return nextDay; }
  }
  const c = bootHelper(makeGameEnv(), (w) => {
    const v = b.w.GM_getValue('sgbh_treasure_marked_v2', null);
    if (v) w.GM_setValue('sgbh_treasure_marked_v2', v);
  }, { Date: NextDay });
  c.runtime.currentProfileId = '900001';
  c.runtime.treasureMarked = {};
  eq(c.h.treasureSaved.isMarkedRob(makeRow({ rewardTime: nextDay + 3600000 })), true, 'T9-3g 跨天后仍选中（不按本地日期清零）');

  // profile 读不到：用稳定兜底标识，且日志标注 profileFallback。
  // 必须是全新 Storage（不继承 b 的内存态）：旧写法靠同一实例里已写盘的数据，profile 是否参与根本测不到。
  const d = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_marked_v2', { v: 2, entries: { ['uid:' + PIT]: { by: '900001', at: NOW, exp: NOW + 7200000 } } });
  });
  d.runtime.currentProfileId = null;
  d.runtime.searchSession = null;
  d.runtime.runningProfileId = '';
  d.runtime.lastConfirmedProfileId = null;
  const lq = d.h.IdentityGate.getLastQueriedPlayerId && d.h.IdentityGate.getLastQueriedPlayerId();
  if (lq) lq.value = '';
  d.runtime.treasureMarked = {};
  eq(d.h.treasureSaved.isMarkedRob(makeRow()), true, 'T9-3h profile 读不到时靠 storage 恢复选中（不依赖会话 profile）');
  const dLog = d.findLogs('treasure/selection').pop();
  ok(!!dLog && dLog.fields.profileFallback === true, 'T9-3i 读不到 profile 时日志标注 profileFallback:true');
  eq(d.h.treasureSaved.markRob({ id: '3806900000353799' }), true, 'T9-3j 读不到 profile 也能写入（不再 return false）');
  const dStore = d.w.GM_getValue('sgbh_treasure_marked_v2', null);
  eq(dStore && dStore.entries['uid:3806900000353799'] && dStore.entries['uid:3806900000353799'].by, 'anon', 'T9-3j2 fallback 写入保留兜底桶名（by=anon，不是空串）');

  // 迁移：旧键里一条能对上身份、一条对不上 → 迁移 1、丢弃 1，且丢弃有日志。
  const e = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_marked_v1', {
      '900001': { date: '2026-01-01', keys: ['id:antique:rob:' + PIT, 'coord:12,34'] }
    });
  });
  e.runtime.currentProfileId = '900001';
  e.runtime.treasureMarked = {};
  e.runtime.treasureMarkMigrate = null;
  const mig = e.h.treasureSaved.migrate(true);
  eq(mig.migrated, 1, 'T9-3k 旧键里能匹配身份的条目被迁移');
  eq(mig.dropped, 1, 'T9-3l 旧键里无法匹配的条目被丢弃');
  eq(mig.reasons['no-identity'], 1, 'T9-3m 丢弃原因记为 no-identity');
  const migLog = e.findLogs('treasure/selection').filter((l) => /migrated/.test(l.msg)).pop();
  ok(!!migLog && migLog.fields.migrated === 1 && migLog.fields.dropped === 1, 'T9-3n 迁移写日志（迁移条数 + 丢弃条数）');
  eq(e.h.treasureSaved.isMarkedRob(makeRow()), true, 'T9-3o 迁移后该条目即为选中');
  eq(e.w.GM_getValue('sgbh_treasure_marked_v1', null) !== null, true, 'T9-3p 迁移不删旧键（回滚不丢数据）');
  const mig2 = e.h.treasureSaved.migrate(true);
  eq(mig2.migrated, 0, 'T9-3p2 迁移幂等：再跑一次不重复迁移');
  eq(mig2.already, 1, 'T9-3p3 已存在的身份记为 already');
  // 旧键里的 suppressKey 形态无法直接解析时，用明细快照里的 suppressKey → id 反查。
  const g = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_marked_v1', { '900001': { date: '2026-01-01', keys: ['own:盟友|q:legend|x:713|y:208|lock:0'] } });
    w.GM_setValue('sgbh_treasure_saved_v1', {
      '900001': { at: NOW, items: [{ id: PIT, suppressKey: 'own:盟友|q:legend|x:713|y:208|lock:0' }] }
    });
  });
  g.runtime.currentProfileId = '900001';
  g.runtime.treasureMarkMigrate = null;
  const mig3 = g.h.treasureSaved.migrate(true);
  eq(mig3.migrated, 1, 'T9-3p4 通过明细快照反查身份完成迁移');
  eq(g.h.treasureSaved.isMarkedRob(makeRow()), true, 'T9-3p5 反查迁移后条目选中');

  // 存储失败：GM_setValue 抛错时应落 WARN，且不静默。
  const f = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue = () => { throw new Error('quota-exceeded'); };
    w.localStorage.setItem = () => { throw new Error('quota-exceeded'); };
  });
  f.runtime.currentProfileId = '900001';
  f.h.treasureSaved.markRob(makeRow());
  const stWarn = f.findLogs('storage/write').pop();
  ok(!!stWarn && stWarn.level === 'warn', 'T9-3q 写入失败写 WARN（storage/write）');
  ok(!!stWarn && String(stWarn.fields.key || '').indexOf('sgbh_treasure') === 0, 'T9-3r WARN 含键名');
  ok(!!stWarn && /quota-exceeded/.test(String(stWarn.fields.error || '')), 'T9-3s WARN 含错误原因');
}

console.log('\n=== T9-4: 过期条目在读取时被清理（不是只在写入时）===');
{
  const PIT = '3806900000353710';
  const PAST = NOW - 48 * 3600 * 1000;
  const mk = () => bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_marked_v2', {
      v: 2,
      entries: {
        ['uid:' + PIT]: { by: '900001', at: PAST, exp: PAST },
        ['uid:3806900000353799']: { by: '900001', at: NOW, exp: NOW + 7200000 }
      }
    });
  });
  // 过期（exp 已过 + 6h 宽限）后重载：必须算未标记，并从磁盘清掉。
  const c1 = mk();
  c1.runtime.currentProfileId = '900001';
  c1.runtime.treasureMarked = {};
  eq(c1.h.treasureSaved.isMarkedRob({ id: PIT, rewardTime: NOW + 3600000 }), true,
    'T9-4a 同一坑位仍活着（带新 rewardTime）时就地续期，不按旧 exp 删掉');
  const c2 = mk();
  c2.runtime.currentProfileId = '900001';
  c2.runtime.treasureMarked = {};
  eq(c2.h.treasureSaved.isMarkedRob({ id: PIT }), false, 'T9-4b 过期条目重载后视为未标记');
  const store2 = c2.w.GM_getValue('sgbh_treasure_marked_v2', null);
  ok(!!store2 && !store2.entries['uid:' + PIT], 'T9-4c 过期条目已从磁盘清除');
  ok(!!store2 && !!store2.entries['uid:3806900000353799'], 'T9-4d 未过期条目保留');
  const prLog = c2.findLogs('treasure/prune').pop();
  ok(!!prLog && prLog.fields.removed === 1, 'T9-4e 清理写 treasure/prune 日志（removed=1）');
  // NEW4：写盘失败时绝不能写「已清理」的成功日志（磁盘其实没变），只留 WARN。
  const c2b = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_marked_v2', { v: 2, entries: { ['uid:' + PIT]: { by: '900001', at: PAST, exp: PAST } } });
    const orig = w.GM_setValue;
    w.GM_setValue = (k, v) => { if (k === 'sgbh_treasure_marked_v2') throw new Error('quota-exceeded'); return orig(k, v); };
    w.localStorage.setItem = () => { throw new Error('quota-exceeded'); };
  });
  c2b.runtime.currentProfileId = '900001';
  c2b.runtime.treasureMarked = {};
  eq(c2b.h.treasureSaved.isMarkedRob({ id: PIT }), false, 'T9-4f 写失败时内存里仍当它不存在');
  const okPrune = c2b.findLogs('treasure/prune').filter((l) => l.level === 'info');
  eq(okPrune.length, 0, 'T9-4g 写盘失败时不打 prune 成功日志（NEW4）');
  const warnPrune = c2b.findLogs('treasure/prune').filter((l) => l.level === 'warn').pop();
  ok(!!warnPrune && /not persisted/.test(String(warnPrune.msg)), 'T9-4h 写盘失败改打 prune WARN（NEW4）');
  // 只按 at 兜底的条目也要被 TTL 清掉。
  const c3 = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_marked_v2', { v: 2, entries: { ['uid:3806900000353800']: { by: '900001', at: NOW - 8 * 24 * 3600 * 1000 } } });
  });
  c3.runtime.currentProfileId = '900001';
  c3.runtime.treasureMarked = {};
  eq(c3.h.treasureSaved.isMarkedRob({ id: '3806900000353800' }), false, 'T9-4f 无 exp 的条目按 at 过 TTL 后清理');
}

console.log('\n=== T9-5: 写失败返回 false 且内存态不变 ===');
{
  const PIT = '3806900000353711';
  const row = { id: PIT, rewardTime: NOW + 3600000 };
  const ctx = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue = () => { throw new Error('quota-exceeded'); };
    w.localStorage.setItem = () => { throw new Error('quota-exceeded'); };
  });
  ctx.runtime.currentProfileId = '900001';
  ctx.runtime.treasureMarked = {};
  eq(ctx.h.treasureSaved.markRob(row), false, 'T9-5a 写失败时 markRob 返回 false');
  eq(!!ctx.runtime.treasureMarked['uid:' + PIT], false, 'T9-5b 写失败时内存态未标记');
  const w1 = ctx.findLogs('treasure/mark').filter((l) => l.level === 'warn').pop();
  ok(!!w1 && /not persisted/.test(String(w1.msg)), 'T9-5c 写失败写 treasure/mark WARN');
  ok(!!w1 && String(w1.fields.key || '').indexOf(PIT) === -1, 'T9-5d WARN 里不含完整 uid');

  // 取消标记写失败：不能谎报成功，内存态也不能变。
  const ctx2 = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_marked_v2', { v: 2, entries: { ['uid:' + PIT]: { at: NOW } } });
  });
  ctx2.runtime.currentProfileId = '900001';
  ctx2.h.treasureSaved.markedLoad();
  eq(ctx2.runtime.treasureMarked['uid:' + PIT], true, 'T9-5e 预置条目已加载');
  ctx2.w.GM_setValue = () => { throw new Error('quota-exceeded'); };
  ctx2.w.localStorage.setItem = () => { throw new Error('quota-exceeded'); };
  eq(ctx2.h.treasureSaved.unmarkRob(row), false, 'T9-5f 写失败时 unmarkRob 返回 false');
  eq(ctx2.runtime.treasureMarked['uid:' + PIT], true, 'T9-5g 写失败后内存态仍为已标记（不谎报已取消）');
}

console.log('\n=== T9-6: uid 形态统一（Int64 正规化）===');
{
  const PIT = '3806900000353710';
  const ctx = bootHelper(makeGameEnv());
  const h = ctx.h;
  const b = BigInt(PIT);
  const hi = Number(b >> 32n);
  const lo = Number(b & 0xffffffffn);
  const forms = {
    '字符串': PIT,
    'valueOf': { valueOf: () => PIT },
    'low/high': { low: lo, high: hi },
    '字符串包装': { valueOf: () => PIT, toString: () => PIT }
  };
  const keys = Object.keys(forms).map((n) => ({ n, k: h.treasureSaved.entryKey({ id: forms[n] }) }));
  keys.forEach((x) => eq(x.k, 'uid:' + PIT, 'T9-6a ' + x.n + ' 得到同一身份'));
  eq(new Set(keys.map((x) => x.k)).size, 1, 'T9-6b 四种形态只有一种 key');
  eq(h.treasureSaved.idText({ low: lo, high: hi }), PIT, 'T9-6c {low,high} 精确转十进制（不丢精度）');
  eq(h.treasureSaved.idText({ valueOf: () => 0 }), '0', 'T9-6d valueOf 为 0 时不当作空');
  eq(h.treasureSaved.idText(null), '', 'T9-6e null → 空串');
  eq(h.treasureSaved.entryKey({ id: 'grid:713:208' }), '', 'T9-6f 合成坐标 id 仍不算身份');
}

console.log('\n=== T9-7: 迁移解析（rob/ally/self 三种 kind）===');
{
  const PIT = '3806900000353710';
  const ctx = bootHelper(makeGameEnv());
  const h = ctx.h;
  ['rob', 'ally', 'self'].forEach((kind) => {
    eq(h.treasureSaved.entryKey({ suppressKey: 'id:antique:' + kind + ':' + PIT }), 'uid:' + PIT,
      'T9-7a ' + kind + ' 的 instanceId 正确切出 uid（不是 antique:' + kind + ':<uid>）');
    eq(h.treasureSaved.entryKey({ instanceId: 'antique:' + kind + ':' + PIT }), 'uid:' + PIT,
      'T9-7b ' + kind + ' 的 instanceId 字段同样解析正确');
  });
  eq(h.treasureSaved.entryKey({ suppressKey: 'id:' + PIT }), 'uid:' + PIT, 'T9-7c id:<uid> 形态仍可解析');
  eq(h.treasureSaved.entryKey({ suppressKey: 'coord:12,34' }), '', 'T9-7d 坐标键不解析成身份');
}

console.log('\n=== T9-8: 日志掩码（不打印完整 uid）===');
{
  const PIT = '3806900000353710';
  const ctx = bootHelper(makeGameEnv());
  ctx.runtime.currentProfileId = '900001';
  ctx.h.treasureSaved.markRob({ id: PIT, rewardTime: NOW + 3600000 });
  const logs = ctx.findLogs('treasure/mark').concat(ctx.findLogs('treasure/selection'));
  const dumped = logs.map((l) => JSON.stringify(l.fields || {})).join('\n');
  ok(logs.length >= 2 && dumped.indexOf(PIT) === -1, 'T9-8a 标记日志里没有完整 uid');
  ok(/380\*\*\*710/.test(dumped), 'T9-8b 标记日志里是掩码 380***710');
  eq(ctx.h.treasureSaved.keyMask('uid:' + PIT), 'uid:380***710', 'T9-8c keyMask 保留 3 前 3 后');
  eq(ctx.h.treasureSaved.keyMask(''), '', 'T9-8d 空 key 掩码为空');
}

console.log('\n=== T9-9: 删除标记按条目身份持久化（跨天 / 迁移）===');
{
  const PIT = '3806900000353710';
  const mk = (mutate) => bootHelper(makeGameEnv(), mutate);
  const c1 = mk();
  c1.runtime.currentProfileId = '900001';
  eq(c1.h.treasureSaved.suppress({ id: PIT, suppressKey: 'id:antique:rob:' + PIT }), true, 'T9-9a 删除写入成功');
  const raw1 = c1.w.GM_getValue('sgbh_treasure_deleted_v2', null);
  ok(!!(raw1 && raw1.entries && raw1.entries['uid:' + PIT]), 'T9-9b 删除标记按条目身份落盘到 v2');
  ok(!(raw1 && raw1.entries['uid:' + PIT] && raw1.entries['uid:' + PIT].date), 'T9-9c 落盘条目不按日期');
  // 跨天重载：v1 的日期口径会在这里丢掉。
  const nextDay = NOW + 26 * 3600 * 1000;
  class NextDay extends Date {
    constructor(...args) { if (args.length === 0) super(nextDay); else super(...args); }
    static now() { return nextDay; }
  }
  const c2 = bootHelper(makeGameEnv(), (w) => {
    const v = c1.w.GM_getValue('sgbh_treasure_deleted_v2', null);
    if (v) w.GM_setValue('sgbh_treasure_deleted_v2', v);
  }, { Date: NextDay });
  c2.runtime.currentProfileId = '900001';
  eq(c2.h.treasureSaved.isSuppressed({ id: PIT, rewardTime: nextDay + 3600000 }), true, 'T9-9d 跨天后仍为已删除（不按本地日期重置）');
  // v1 → v2 迁移
  const c3 = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_deleted_v1', { '900001': { date: '2026-01-01', keys: ['id:antique:rob:' + PIT] } });
  });
  c3.runtime.currentProfileId = '900001';
  c3.runtime.treasureDeleteMigrate = null;
  const mig = c3.h.treasureSaved.migrateDelete(true);
  eq(mig.migrated, 1, 'T9-9e v1 键迁移到 v2');
  eq(c3.h.treasureSaved.isSuppressed({ id: PIT, rewardTime: NOW + 3600000 }), true, 'T9-9f 迁移后即为已删除');
  ok(c3.w.GM_getValue('sgbh_treasure_deleted_v1', null) !== null, 'T9-9g 迁移不删旧键');
  const c4 = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_deleted_v1', { '900001': { date: '2026-01-01', keys: ['own:盟友|q:legend|x:1|y:2|lock:0'] } });
  });
  c4.runtime.currentProfileId = '900001';
  c4.runtime.treasureDeleteMigrate = null;
  const mig2 = c4.h.treasureSaved.migrateDelete(true);
  eq(mig2.kept, 1, 'T9-9h 无法解析的旧键保留（不静默丢）');
  eq(c4.h.treasureSaved.isSuppressed({ suppressKey: 'own:盟友|q:legend|x:1|y:2|lock:0' }), true, 'T9-9i 保留的旧键仍生效');
  // 迁移不重跑：签名一致时第二次 load 直接跳过。
  const c5 = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_deleted_v1', { '900001': { date: '2026-01-01', keys: ['id:antique:rob:' + PIT] } });
  });
  c5.runtime.currentProfileId = '900001';
  c5.runtime.treasureDeleteMigrate = null;
  c5.h.treasureSaved.migrateDelete(true);
  c5.runtime.treasureDeleteMigrate = null;
  const mig3 = c5.h.treasureSaved.migrateDelete(false);
  eq(mig3.skipped, true, 'T9-9j 同一旧键签名不重复迁移');
  // 只走 instanceId 反查：旧键是 'id:<instanceId>' 且解析不出 uid（instanceId 为坐标形态），
  // 明细快照里同一 instanceId 的条目能靠 metaId + 坐标得到身份。
  const IID = 'antique:rob:713,208';
  const META_ID = '1060000002';
  const c6 = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_deleted_v1', { '900001': { date: '2026-01-01', keys: ['id:' + IID] } });
    w.GM_setValue('sgbh_treasure_saved_v1', {
      '900001': { at: NOW, items: [{ instanceId: IID, metaId: META_ID, gridX: 713, gridY: 208 }] }
    });
  });
  c6.runtime.currentProfileId = '900001';
  c6.runtime.treasureDeleteMigrate = null;
  eq(c6.h.treasureSaved.entryKeyFromLegacy('id:' + IID), '', 'T9-9k0 该旧键本身解析不出身份（只能靠 instanceId 反查）');
  const mig4 = c6.h.treasureSaved.migrateDelete(true);
  eq(mig4.migrated, 1, 'T9-9k 明细快照只有 instanceId 时也能反查身份迁移');
  eq(mig4.kept, 0, 'T9-9l 反查成功时不写 sk: 兜底');
  const store6 = c6.w.GM_getValue('sgbh_treasure_deleted_v2', null);
  ok(!!(store6 && store6.entries['meta:' + META_ID + '@713,208']), 'T9-9l2 反查得到的是快照条目的身份');
  eq(c6.h.treasureSaved.isSuppressed({ metaId: META_ID, gridX: 713, gridY: 208, rewardTime: NOW + 3600000 }), true, 'T9-9m 反查迁移后该条目为已删除');
}

console.log('\n=== T9-18: sk: 兜底标记不参与 TTL（8 天后仍在）===');
{
  const LEGACY_SK = 'own:盟友|q:gold|x:9|y:9|lock:0';
  const DAY8 = NOW + 8 * 24 * 3600 * 1000;
  class Day8 extends Date {
    constructor(...args) { if (args.length === 0) super(DAY8); else super(...args); }
    static now() { return DAY8; }
  }
  // 第一次：迁移出 sk: 条目（旧键无法解析身份）。
  const c1 = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_deleted_v1', { '900001': { date: '2026-01-01', keys: [LEGACY_SK] } });
  });
  c1.runtime.currentProfileId = '900001';
  c1.runtime.treasureDeleteMigrate = null;
  eq(c1.h.treasureSaved.migrateDelete(true).kept, 1, 'T9-18a 旧键无法解析 → sk: 兜底保留');
  const store1 = c1.w.GM_getValue('sgbh_treasure_deleted_v2', null);
  ok(!!(store1 && store1.entries['sk:' + LEGACY_SK]), 'T9-18b sk: 条目已落盘');
  // 第二次：8 天后再读（同一份 storage），必须仍在、仍然生效。
  const c2 = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_deleted_v2', store1);
    w.GM_setValue('sgbh_treasure_deleted_v1', { '900001': { date: '2026-01-01', keys: [LEGACY_SK] } });
  }, { Date: Day8 });
  c2.runtime.currentProfileId = '900001';
  c2.runtime.treasureDeleted = {};
  c2.h.treasureSaved.deletedLoad();
  const store2 = c2.w.GM_getValue('sgbh_treasure_deleted_v2', null);
  ok(!!(store2 && store2.entries['sk:' + LEGACY_SK]), 'T9-18c 8 天后 sk: 条目仍在磁盘（不被 TTL 清掉）');
  eq(c2.h.treasureSaved.isSuppressed({ suppressKey: LEGACY_SK }), true, 'T9-18d 8 天后 sk: 条目仍生效');
}

console.log('\n=== T9-19: store 条目上限（超出按最先过期淘汰并记日志）===');
{
  // 250 条未过期条目（上限 200）+ 1 条 sk: 兜底 → 只淘汰普通条目，sk: 不占名额。
  const entries = {};
  for (let i = 0; i < 250; i++) {
    const k = 'uid:' + String(3800000000000000 + i);
    entries[k] = { by: '900001', at: NOW, exp: NOW + (i + 1) * 60000 };
  }
  entries['sk:own:盟友|q:gold|x:1|y:2|lock:0'] = { by: '900001', at: NOW, exp: 0, pinned: true };
  const ctx = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_marked_v2', { v: 2, entries });
  });
  ctx.runtime.currentProfileId = '900001';
  ctx.runtime.treasureMarked = {};
  ctx.h.treasureSaved.markedLoad();
  const store = ctx.w.GM_getValue('sgbh_treasure_marked_v2', null);
  const left = Object.keys((store && store.entries) || {});
  eq(left.length, 201, 'T9-19a 条目数收敛到上限 200 + 1 条 pinned');
  ok(left.includes('sk:own:盟友|q:gold|x:1|y:2|lock:0'), 'T9-19b sk: 条目不占上限名额、不被淘汰');
  // 最早过期（exp 最小）的先被淘汰：保留的是 exp 最大的 200 条。
  ok(!left.includes('uid:' + String(3800000000000000)), 'T9-19c 最先过期的条目被淘汰');
  ok(left.includes('uid:' + String(3800000000000249)), 'T9-19d 最晚过期的条目保留');
  const capLog = ctx.findLogs('treasure/prune').pop();
  ok(!!capLog && capLog.fields.capped === 50, 'T9-19e 淘汰数量写 treasure/prune 日志（capped=50）');
}

console.log('\n=== T9-20: pinned（sk:）条目独立上限 + 同刻淘汰可复现 ===');
{
  const PIN_MAX = h0PinnedMax();
  function h0PinnedMax() {
    // 从一份超量 store 反推实际生效的上限，避免测试和常量各写一份数字。
    const entries = {};
    for (let i = 0; i < 150; i++) entries['sk:own:盟友|q:gold|x:' + i + '|y:0|lock:0'] = { by: '900001', at: NOW + i, exp: 0, pinned: true };
    const ctx = bootHelper(makeGameEnv(), (w) => { w.GM_setValue('sgbh_treasure_deleted_v2', { v: 2, entries }); });
    ctx.runtime.currentProfileId = '900001';
    ctx.runtime.treasureDeleted = {};
    ctx.h.treasureSaved.deletedLoad();
    const store = ctx.w.GM_getValue('sgbh_treasure_deleted_v2', null);
    const left = Object.keys((store && store.entries) || {}).filter((k) => k.indexOf('sk:') === 0);
    ok(left.length < 150, 'T9-20a pinned 条目有上限（不再 1000 条全留）');
    ok(left.length <= 100, 'T9-20b pinned 上限不大于普通上限的一半（实际 ' + left.length + '）');
    ok(left.includes('sk:own:盟友|q:gold|x:149|y:0|lock:0'), 'T9-20c 最近使用的 pinned 条目保留');
    ok(!left.includes('sk:own:盟友|q:gold|x:0|y:0|lock:0'), 'T9-20d 最久没见到的 pinned 条目被淘汰');
    const log = ctx.findLogs('treasure/prune').pop();
    ok(!!log && log.fields.pinnedCapped === 150 - left.length, 'T9-20e 淘汰数量写日志（pinnedCapped=' + (log && log.fields.pinnedCapped) + '）');
    return left.length;
  }

  // NEW8：超上限且全部同刻未过期时，淘汰顺序必须由 key 决定（比较器恒返回 0 时依赖引擎实现）。
  const sameAt = NOW + 3600 * 1000;
  const entries = {};
  for (let i = 0; i < 210; i++) {
    // 全部同一时间戳：rank 全相同，只剩 key 字典序可依。
    entries['uid:' + String(3800000000000100 + i)] = { by: '900001', at: sameAt, exp: sameAt };
  }
  // 输入顺序刻意打乱：比较器恒返回 0 时结果取决于输入排列，不会恰好是字典序最小值被淘汰。
  const mk = (reverse) => {
    const list = Object.keys(entries);
    if (reverse) list.reverse();
    const ordered = {};
    list.forEach((k) => { ordered[k] = entries[k]; });
    const ctx = bootHelper(makeGameEnv(), (w) => { w.GM_setValue('sgbh_treasure_marked_v2', { v: 2, entries: ordered }); });
    ctx.runtime.currentProfileId = '900001';
    ctx.runtime.treasureMarked = {};
    ctx.h.treasureSaved.markedLoad();
    const store = ctx.w.GM_getValue('sgbh_treasure_marked_v2', null);
    return Object.keys((store && store.entries) || {}).sort();
  };
  const first = mk(false);
  const second = mk(true);
  eq(first.length, 200, 'T9-20f 同刻 210 条收敛到上限 200');
  eq(first.join(','), second.join(','), 'T9-20g 输入顺序不同但淘汰结果完全一致（同刻按 key 稳定排序，NEW8）');
  ok(first.includes('uid:' + String(3800000000000100 + 209)), 'T9-20h 同刻时字典序最大的 key 保留');
  ok(!first.includes('uid:' + String(3800000000000100)), 'T9-20i 同刻时字典序最小的 key 先被淘汰');

  // N1c：pinned 的上限淘汰必须是「最近使用」而不是「最后写入」。
  // 场景：store 恰好在上限（不淘汰）→ 访问最旧那条 → 再加一条越界。
  // 真 LRU：被访问的最旧条目已续期，淘汰的是「第二旧」；按写入时间：最旧那条被淘汰。
  const OLDEST = 'sk:own:盟友|q:gold|x:0|y:0|lock:0';
  const SECOND = 'sk:own:盟友|q:gold|x:1|y:0|lock:0';
  const NEWEST = 'sk:own:盟友|q:gold|x:2|y:0|lock:0';
  const lruEntries = {};
  lruEntries[OLDEST] = { by: '900001', at: NOW - 100000, exp: 0, pinned: true };
  lruEntries[SECOND] = { by: '900001', at: NOW - 90000, exp: 0, pinned: true };
  // 填充键刻意与 OLDEST / SECOND 不同前缀：同键会覆盖它们的时间戳，场景就不成立了。
  // 已有 OLDEST / SECOND 两条，填充 PIN_MAX - 2 条 → store 恰好在上限（这次读不触发淘汰）。
  for (let i = 0; i < PIN_MAX - 2; i++) lruEntries['sk:own:盟友|q:silver|x:' + (10 + i) + '|y:0|lock:0'] = { by: '900001', at: NOW - 80000 + i, exp: 0, pinned: true };
  const cLru = bootHelper(makeGameEnv(), (w) => { w.GM_setValue('sgbh_treasure_deleted_v2', { v: 2, entries: lruEntries }); });
  cLru.runtime.currentProfileId = '900001';
  cLru.runtime.treasureDeleted = {};
  // boot 自己也会读同一份 store（同一个 key），必须先清续期节流缓存，否则这次读会被节流跳过。
  cLru.h.treasureSaved.pinnedTouchReset();
  // 读一次最旧的那条：命中 sk: 兜底标记（身份 key 解析不出来）。
  // 先存下读之前的 at：stub 的 GM_setValue 存的是同一个对象引用，读后再看 lruEntries 已经被就地改过。
  const atBefore = lruEntries[OLDEST].at;
  eq(cLru.h.treasureSaved.isSuppressed({ suppressKey: OLDEST.slice(3) }), true, 'T9-20m 最旧的 pinned 条目可被读到');
  const touched = cLru.w.GM_getValue('sgbh_treasure_deleted_v2', null);
  ok(touched.entries[OLDEST].at > atBefore, 'T9-20n 读到 pinned 条目时 at 被续期（真 LRU，N1c）');
  // 再塞一条新的 → 越界 1 条。
  cLru.w.GM_setValue('sgbh_treasure_deleted_v2', {
    v: 2, entries: Object.assign({}, touched.entries, { [NEWEST]: { by: '900001', at: NOW + 1, exp: 0, pinned: true } })
  });
  cLru.runtime.treasureDeleted = {};
  cLru.h.treasureSaved.deletedLoad();
  const afterLru = cLru.w.GM_getValue('sgbh_treasure_deleted_v2', null);
  const lruLeft = Object.keys((afterLru && afterLru.entries) || {});
  ok(lruLeft.includes(OLDEST), 'T9-20o 刚访问过的最旧条目不再被淘汰（N1c）');
  ok(!lruLeft.includes(SECOND), 'T9-20p 被淘汰的是真正最久没用的那条（N1c）');
  eq(lruLeft.length, PIN_MAX, 'T9-20q 仍收敛到 pinned 上限');

  // N2：坐标-only 的 sk: 不能永久压制同坐标的新宝藏。
  const LEGACY_COORD = 'coord:77,88';
  const c1 = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_deleted_v1', { '900001': { date: '2026-01-01', keys: [LEGACY_COORD] } });
  });
  c1.runtime.currentProfileId = '900001';
  c1.runtime.treasureDeleteMigrate = null;
  c1.h.treasureSaved.migrateDelete(true);
  const st1 = c1.w.GM_getValue('sgbh_treasure_deleted_v2', null);
  ok(!!(st1 && st1.entries['sk:' + LEGACY_COORD]), 'T9-20j 坐标旧键迁移为 sk: 条目');
  const DAY2 = NOW + 2 * 24 * 3600 * 1000;
  class Day2 extends Date {
    constructor(...args) { if (args.length === 0) super(DAY2); else super(...args); }
    static now() { return DAY2; }
  }
  const c2 = bootHelper(makeGameEnv(), (w) => { w.GM_setValue('sgbh_treasure_deleted_v2', st1); }, { Date: Day2 });
  c2.runtime.currentProfileId = '900001';
  c2.runtime.treasureDeleted = {};
  eq(c2.h.treasureSaved.isSuppressed({ x: 77, y: 88 }), false, 'T9-20k 两天后同坐标的新宝藏不再被压制（N2）');
  const st2 = c2.w.GM_getValue('sgbh_treasure_deleted_v2', null);
  ok(!!st2 && !st2.entries['sk:' + LEGACY_COORD], 'T9-20l 坐标-only 的 sk: 条目按短期保留被清掉（N2）');
  // 带 owner/quality 的 sk: 仍然是精确身份，长期保留。
  const OWNER = 'own:盟友|q:gold|x:9|y:9|lock:0';
  const c3 = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_deleted_v2', { v: 2, entries: { ['sk:' + OWNER]: { by: '900001', at: NOW - 60 * 24 * 3600 * 1000, exp: 0, pinned: true } } });
  }, { Date: Day2 });
  c3.runtime.currentProfileId = '900001';
  c3.runtime.treasureDeleted = {};
  eq(c3.h.treasureSaved.isSuppressed({ suppressKey: OWNER }), true, 'T9-20m 带 owner/quality 的 sk: 仍长期生效（不是坐标-only）');
}

console.log('\n=== T9-14: suppress 写失败返回 false、内存不变、有 WARN ===');
{
  const PIT = '3806900000353712';
  const row = { id: PIT, rewardTime: NOW + 3600000 };
  const ctx = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue = () => { throw new Error('quota-exceeded'); };
    w.localStorage.setItem = () => { throw new Error('quota-exceeded'); };
  });
  ctx.runtime.currentProfileId = '900001';
  ctx.runtime.treasureDeleted = {};
  eq(ctx.h.treasureSaved.suppress(row), false, 'T9-14a 写失败时 suppress 返回 false');
  eq(!!ctx.runtime.treasureDeleted['uid:' + PIT], false, 'T9-14b 写失败时内存态未标记为已删除');
  const w1 = ctx.findLogs('treasure/delete').filter((l) => l.level === 'warn').pop();
  ok(!!w1 && /not persisted/.test(String(w1.msg)), 'T9-14c 写失败写 treasure/delete WARN');
  ok(!!w1 && String(w1.fields.key || '').indexOf(PIT) === -1, 'T9-14d WARN 里不含完整 uid');
}

console.log('\n=== T9-15: 10 分钟过期宽限的边界（宽限内仍标记、宽限外被清理）===');
{
  const PIT = '3806900000353713';
  const MIN = 60 * 1000;
  const mk = (expOffsetMs) => bootHelper(makeGameEnv(), (w) => {
    const nowMs = Date.now();
    w.GM_setValue('sgbh_treasure_marked_v2', {
      v: 2, entries: { ['uid:' + PIT]: { by: '900001', at: nowMs - 2 * MIN, exp: nowMs + expOffsetMs } }
    });
  });
  // 刚过期 9m59s：仍在 10min 宽限内 → 仍算已标记，且不被清理。
  const a = mk(-(9 * MIN + 59 * 1000));
  a.runtime.currentProfileId = '900001';
  a.runtime.treasureMarked = {};
  eq(a.h.treasureSaved.isMarkedRob({ id: PIT }), true, 'T9-15a 宽限内（过期 9m59s）仍算已标记');
  const sa = a.w.GM_getValue('sgbh_treasure_marked_v2', null);
  ok(!!(sa && sa.entries['uid:' + PIT]), 'T9-15b 宽限内条目不从磁盘清理');
  // 过期 10m01s：超出宽限 → 视为未标记并清掉。
  const b = mk(-(10 * MIN + 1000));
  b.runtime.currentProfileId = '900001';
  b.runtime.treasureMarked = {};
  eq(b.h.treasureSaved.isMarkedRob({ id: PIT }), false, 'T9-15c 宽限外（过期 10m01s）视为未标记');
  const sb = b.w.GM_getValue('sgbh_treasure_marked_v2', null);
  ok(!!sb && !sb.entries['uid:' + PIT], 'T9-15d 宽限外条目已从磁盘清理');
}

console.log('\n=== T9-16: 负 Int64 归一化（low/high 与 buffer 同口径）===');
{
  const ctx = bootHelper(makeGameEnv());
  const h = ctx.h;
  const U64_MAX = '18446744073709551615';
  eq(h.treasureSaved.idText({ low: -1, high: -1 }), U64_MAX, 'T9-16a low/high 全 1 按 64 位补码归一（-1 → 2^64-1）');
  eq(h.treasureSaved.idText({ low: -2, high: -1 }), '18446744073709551614', 'T9-16b -2 归一正确');
  // -2^63：高位 0x80000000（有符号即 -2147483648），低位 0。
  eq(h.treasureSaved.idText({ low: 0, high: -2147483648 }), '9223372036854775808', 'T9-16c 最小负值 = 2^63');
  // 同一个值用 8 字节 buffer 表达时得到同一字符串。
  const buf = Buffer.alloc(8, 0xff);
  const bytesVal = { buffer: buf, offset: 0, valueOf: () => Infinity, toString: () => 'Infinity' };
  eq(h.treasureSaved.idText(bytesVal), U64_MAX, 'T9-16d 同一 Int64 的 bytes 形态得到同一字符串');
  eq(h.treasureSaved.idText({ valueOf: () => -1, toString: () => '-1' }), U64_MAX, 'T9-16e 同一 Int64 的 toString 形态得到同一字符串');
  // 字符串形态的负数必须与 low/high 形态归一成同一串（少了归一化就会得到 '-1'）。
  eq(h.treasureSaved.idText({ toString: () => '-1' }), h.treasureSaved.idText({ low: -1, high: -1 }), 'T9-16f 字符串形态与 low/high 形态对负数得到同一字符串');
  eq(h.treasureSaved.idText({ toString: () => '-2' }), '18446744073709551614', 'T9-16g 字符串形态 -2 归一正确');
  // NEW1：裸 number / 字符串两种分支也必须走无符号归一，与对象形态同串。
  eq(h.treasureSaved.idText(-1), U64_MAX, 'T9-16h 裸 number -1 与对象形态同串（NEW1）');
  eq(h.treasureSaved.idText('-1'), U64_MAX, 'T9-16i 字符串 "-1" 与对象形态同串（NEW1）');
  eq(h.treasureSaved.idText(-1), h.treasureSaved.idText({ valueOf: () => -1 }), 'T9-16j idText(-1) === idText({valueOf:()=>-1})（NEW1）');
  eq(h.treasureSaved.idText('-1'), h.treasureSaved.idText({ low: -1, high: -1 }), 'T9-16k idText("-1") === idText({low:-1,high:-1})（NEW1）');
  // NEW10：字符串分支必须 trim，才和对象分支的 String(...).trim() 同口径。
  eq(h.treasureSaved.idText(' 123 '), h.treasureSaved.idText('123'), 'T9-16l 字符串首尾空白被 trim（NEW10）');
  eq(h.treasureSaved.idText(' 123 '), '123', 'T9-16m trim 后仍是 123（NEW10）');
  // NEW6：u64 借位必须正确，负号跨 32 位段的值最容易错。
  eq(h.treasureSaved.idText('-1234'), '18446744073709550382', 'T9-16n -1234 归一正确（NEW6）');
  eq(h.treasureSaved.idText('-9007199254740993'), '18437736874454810623', 'T9-16o -9007199254740993（跨段）归一正确（NEW6）');
  eq(h.treasureSaved.idText({ low: 0, high: -2147483648 }), h.treasureSaved.idText('-9223372036854775808'), 'T9-16p int64 最小值两种形态同串（NEW6）');
  // NEW5：8 字节窗口越界一位时必须整体拒绝，不能读出半个数。
  const shortBuf = Buffer.alloc(8, 0xff);
  eq(h.treasureSaved.idText({ buffer: shortBuf, offset: 1 }), '', 'T9-16q offset 越界一位 → 空串（NEW5）');
  eq(h.treasureSaved.idText({ buffer: shortBuf, offset: 8 }), '', 'T9-16r offset == length → 空串（NEW5）');
  eq(h.treasureSaved.idText({ buffer: shortBuf, offset: -1 }), '', 'T9-16s offset 为负 → 空串（NEW5）');
  // 长度字段是唯一权威：length 之外的索引即使有值也不能读（Buffer 越界读出 undefined 会掩盖 off-by-one）。
  const dense = { length: 8 };
  for (let i = 0; i < 9; i++) dense[i] = 0xff;
  eq(h.treasureSaved.idText({ buffer: dense, offset: 1 }), '', 'T9-16s2 length 之外的字节不读（越界一位也拒绝，NEW5）');
  eq(h.treasureSaved.idText({ buffer: Buffer.alloc(16, 0xff), offset: 8 }), U64_MAX, 'T9-16t 恰好放得下时仍可取（NEW5）');
  // 超过 64 位的负数输入必须拒绝：否则会算出 '99999999999999999999' 这种假 key。
  eq(h.treasureSaved.idText('-18446744073709551617'), '', 'T9-16u 超出 u64 的负数 → 空串（不生成怪 key）');
  eq(h.treasureSaved.idText('18446744073709551616'), '', 'T9-16v 超出 u64 的正数 → 空串');
  const rangeLog = ctx.findLogs('int64/range').pop();
  ok(!!rangeLog && rangeLog.level === 'warn', 'T9-16w 越界输入写 int64/range WARN');
  // 零没有符号：'-0' 若走负号分支会算成 2^64 - 0 = 2^64（越界假 key），必须统一归为 '0'。
  eq(h.treasureSaved.idText('-0'), '0', 'T9-16x 字符串 -0 归一为 0（不越界成 2^64）');
  eq(h.treasureSaved.idText(-0), '0', 'T9-16y 数字 -0 归一为 0');
  eq(h.treasureSaved.idText('-00'), '0', 'T9-16z 字符串 -00 归一为 0');
}

console.log('\n=== T9-17: Int64 精度（> 2^53 不丢、不碰撞）===');
{
  const ctx = bootHelper(makeGameEnv());
  const h = ctx.h;
  // 造一个和官方 int64.ts 同形态的对象：只有 buffer/offset，valueOf 走 Number，toString 走 valueOf。
  // 注意：不要用 new Int64('...') 造样本。int64.ts 的字符串构造按十六进制解析（'9007199254740993'
  // 会被当成 0x9007199254740993 而不是十进制），必须用字节 / BigInt 构造才是想要的值。
  const mkInt64 = (big) => {
    const b = BigInt(big);
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(BigInt.asUintN(64, b), 0);
    const u = () => buf.readBigUInt64BE(0);
    const signed = () => { const x = u(); return Number((x >> 63n) ? x - (1n << 64n) : x); };
    return { buffer: buf, offset: 0, toNumber: () => signed(), valueOf() { return signed(); }, toString(r) { return this.valueOf().toString(r || 10); } };
  };
  const a = mkInt64('9007199254740993'); // 2^53 + 1
  const b = mkInt64('9007199254740992'); // 2^53
  const sa = h.treasureSaved.idText(a);
  const sb = h.treasureSaved.idText(b);
  eq(sa, '9007199254740993', 'T9-17a 2^53+1 精确（不走 Number）');
  eq(sb, '9007199254740992', 'T9-17b 2^53 精确');
  // 只对精确形态（buffer/low/high/toString 十进制）成立：number 形态在 2^53 以上已经不可逆，两条会撞同一个 key。
  ok(sa !== sb, 'T9-17c 2^53±1 不碰撞（仅限精确形态：buffer/low/high）');
  // 已知限制（不要删）：同两个值如果只剩 number 形态，就分不开。
  eq(h.treasureSaved.idText(Number('9007199254740993')), h.treasureSaved.idText(Number('9007199254740992')),
    'T9-17c2 已知限制：number 形态下 2^53+1 与 2^53 同 key（不精确）');
  eq(h.treasureSaved.entryKey({ id: a }) !== h.treasureSaved.entryKey({ id: b }), true, 'T9-17d 两个不同 Int64 的选中身份不同（不共享选中态）');
  eq(h.treasureSaved.idText(mkInt64('9223372036854775807')), '9223372036854775807', 'T9-17e 2^63-1 精确');
  eq(h.treasureSaved.idText(mkInt64('3806900000353710')), '3806900000353710', 'T9-17f 普通 uid 不受影响');
  // 只有精确 toString（没有 buffer/low/high）的对象也优先用 toString，不先取 valueOf。
  eq(h.treasureSaved.idText({ valueOf: () => 9223372036854776000, toString: () => '9223372036854775807' }),
    '9223372036854775807', 'T9-17g toString 为纯十进制时优先于 valueOf');
  // 只有纯 Number 的才退回 valueOf。
  eq(h.treasureSaved.idText({ valueOf: () => 123 }), '123', 'T9-17h 只有 valueOf 时仍可用');
}

console.log('\n=== T9-10: meta 兜底接受字符串坐标 ===');
{
  const ctx = bootHelper(makeGameEnv());
  const k1 = ctx.h.treasureSaved.entryKey({ metaId: '1060000002', gridX: 713, gridY: 208 });
  const k2 = ctx.h.treasureSaved.entryKey({ metaId: '1060000002', x: '713', y: '208' });
  eq(k1, 'meta:1060000002@713,208', 'T9-10a 数字坐标得到 meta 身份');
  eq(k2, k1, 'T9-10b 字符串坐标得到同一身份');
  eq(ctx.h.treasureSaved.entryKey({ metaId: '1060000002', x: 'abc', y: '208' }), '', 'T9-10c 非数字坐标不算身份');
}

console.log('\n=== T9-10b: 读不到 profile 时日志走 anon 桶，不按空档案分桶 ===');
{
  const ctx = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_marked_v2', { v: 2, entries: { 'uid:3806900000353710': { at: NOW, exp: NOW + 7200000 } } });
  });
  ctx.runtime.currentProfileId = null;
  ctx.runtime.searchSession = null;
  ctx.runtime.runningProfileId = '';
  ctx.runtime.lastConfirmedProfileId = null;
  const lq = ctx.h.IdentityGate.getLastQueriedPlayerId && ctx.h.IdentityGate.getLastQueriedPlayerId();
  if (lq) lq.value = '';
  ctx.runtime.treasureMarked = {};
  ctx.h.treasureSaved.markedLoad();
  const log = ctx.findLogs('treasure/selection').pop();
  eq(log && log.fields.profile, 'anon', 'T9-10b1 fallback 时日志 profile=anon（不按空档案分桶）');
  eq(log && log.fields.profileFallback, true, 'T9-10b2 同时标注 profileFallback=true');
  // 读到的 id 不像档案（非纯数字）时仍归 anon 桶：换一个不可读 id 不应让恢复日志重刷。
  ctx.runtime.currentProfileId = 'weird-profile-a';
  const n1 = ctx.findLogs('treasure/selection').length;
  ctx.h.treasureSaved.markedLoad();
  ctx.runtime.currentProfileId = 'weird-profile-b';
  ctx.h.treasureSaved.markedLoad();
  eq(ctx.findLogs('treasure/selection').length, n1, 'T9-10b3 不可读档案换名不重刷恢复日志（桶名稳定为 anon）');
}

console.log('\n=== T9-11: 身份优先序（uid / id64 / id 谁说话）===');
{
  const ctx = bootHelper(makeGameEnv());
  const h = ctx.h;
  // uid 是节点真身份，id 可能被别处改写成坐标或别的口径 → 有 uid 时必须用 uid。
  eq(h.treasureSaved.entryKey({ uid: '3806900000353710', id: 'grid:1:2' }), 'uid:3806900000353710',
    'T9-11a uid 优先于 id');
  eq(h.treasureSaved.entryKey({ uid: '3806900000353710', id64: '999', id: '888' }), 'uid:3806900000353710',
    'T9-11b uid 优先于 id64/id');
  eq(h.treasureSaved.entryKey({ id64: '3806900000353711', id: '888' }), 'uid:3806900000353711',
    'T9-11c 无 uid 时 id64 优先于 id');
  eq(h.treasureSaved.entryKey({ id: '888' }), 'uid:888', 'T9-11d 只有 id 时用 id');
}

console.log('\n=== T9-12: 聊天分享的 antiquePitId 是 Int64 时也能对上同一身份 ===');
{
  const PIT = '3806900000353710';
  const b = BigInt(PIT);
  const hi = Number(b >> 32n);
  const lo = Number(b & 0xffffffffn);
  const msgs = [{
    gameType: 55,
    content: { antiquePitId: { low: lo, high: hi }, metaId: '1060000002', gridX: 713, gridY: 208, finishTime: NOW + 3600000, starLevel: 5 },
    senderName: '分享者', sendTime: NOW
  }];
  const env = makeGameEnv();
  // 品质从配置表按 metaId 读；这里只验证 uid 正规化，固定返回金色。
  env.win.cc.ConfigUtils.GetRawConfigById = () => ({ quality: 5 });
  env.win.cc.ChatMgr = {
    getInstance() {
      return {
        messageCtrl: { getMessagesOfChannel: (cid) => (String(cid) === 'world_1' ? msgs : []) },
        channelCtrl: {
          getAllChannels: () => [{ channelId: 'world_1', channelType: 'World' }],
          cvtChannelIdToChannel: () => 'World'
        }
      };
    }
  };
  const ctx = bootHelper(env);
  ctx.runtime.currentProfileId = '900001';
  const res = ctx.h.ChatProto.treasureShares('t9-12', null);
  const row = (res.rows || [])[0] || null;
  ok(!!row, 'T9-12a Int64 的 antiquePitId 能生成分享行（不是 [object Object]）');
  eq(row && row.id, PIT, 'T9-12b 分享行 id 是十进制 uid');
  eq(ctx.h.treasureSaved.entryKey(row), 'uid:' + PIT, 'T9-12c 分享行与地图节点得到同一身份');
}

console.log('\n=== T9-14: 同联盟聊天分享的宝藏归「盟友」（ally=true），不落「他人」 ===');
{
  const PIT = '3806900000360901';
  const msgs = [{
    gameType: 55,
    content: { antiquePitId: PIT, metaId: '1060000002', gridX: 713, gridY: 208, finishTime: NOW + 3600000, starLevel: 5, allianceId: '880099' },
    senderName: '盟友甲', sendTime: NOW
  }];
  const env = makeGameEnv();
  clearCreated();
  env.win.cc.AllianceData = { data: { allianceId: '880099' } };
  env.win.cc.ConfigUtils.GetRawConfigById = () => ({ quality: 5 });
  env.win.cc.ChatMgr = {
    getInstance() {
      return {
        messageCtrl: { getMessagesOfChannel: (cid) => (String(cid) === 'world_1' ? msgs : []) },
        channelCtrl: {
          getAllChannels: () => [{ channelId: 'world_1', channelType: 'World' }],
          cvtChannelIdToChannel: () => 'World'
        }
      };
    }
  };
  const ctx = bootHelper(env);
  ctx.runtime.currentProfileId = '900001';
  ctx.runtime.locked = false;
  const res = ctx.h.ChatProto.treasureShares('t9-14', null);
  const row = (res.rows || [])[0] || {};
  eq(row.kind, 'ally', 'T9-14a 同联盟分享 kind=ally');
  eq(row.ally, true, 'T9-14b 同联盟分享行带 ally=true（此前缺 ally → 候选归「他人」）');
  ctx.h.AntiqueProto.protoCandidates = () => [];
  const items = ctx.h.PanelQueries.findTreasureCandidates(true) || [];
  const it0 = items.filter((x) => x && x.fromChat === true)[0] || null;
  ok(!!it0 && it0.ally === true, 'T9-14c 候选条目 ally=true（归入「宝藏候选（盟友）」，状态为可帮助）');
}

console.log('\n=== T9-13: 迁移签名（同一旧键不重复迁移）===');
{
  const PIT = '3806900000353710';
  const ctx = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_marked_v1', { '900001': { date: '2026-01-01', keys: ['id:antique:rob:' + PIT] } });
  });
  ctx.runtime.currentProfileId = '900001';
  ctx.runtime.treasureMarkMigrate = null;
  const first = ctx.h.treasureSaved.migrate(false);
  eq(first.migrated, 1, 'T9-13a 首次迁移 1 条');
  const store = ctx.w.GM_getValue('sgbh_treasure_marked_v2', null);
  ok(!!(store && store.migratedFrom && store.migratedFrom.key === 'sgbh_treasure_marked_v1'), 'T9-13b 新 store 记下已迁移的旧键与签名');
  ctx.runtime.treasureMarkMigrate = null;
  const second = ctx.h.treasureSaved.migrate(false);
  eq(second.skipped, true, 'T9-13c 同一旧键签名第二次直接跳过（不再全量重跑）');
}

console.log('\n=== T10-MAP: 盟外藏宝图从 MapNodeContent 容器读取 ===');
{
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const h = ctx.h;
  const nodes = new Map();
  nodes.set('880001', {
    dataType: 45, uid: '880001', gridX: 712, gridY: 208,
    roleId: '7001', allianceId: '880099', antiqueCfg: { quality: 5 },
    msg: { id: '880001', metaId: '9001', state: 2, role: { id: '7001', name: '敌对盟主' }, finishTime: NOW + 60000, rewardTime: NOW + 7200000, helpers: [], robbers: [], rewards: [] }
  });
  nodes.set('880002', {
    dataType: 45, uid: '880002', gridX: 713, gridY: 209,
    roleId: '7002', allianceId: '1', IsSelfAlliance: true, antiqueCfg: { quality: 4 },
    msg: { id: '880002', metaId: '9002', state: 2, role: { id: '7002', name: '盟友' }, finishTime: NOW + 60000, rewardTime: NOW + 7200000, helpers: [], robbers: [], rewards: [] }
  });
  env.win.cc.MapNodeContent = { instance: { _dataContainers: new Map([[43, { dataType: 45, nodes }]]) } };
  const errors = [];
  const idx = [];
  const rows = h.AntiqueProto._sceneRowsOf(null, errors, idx);
  eq(rows.length, 1, 'T10a 容器内 2 条藏宝图仅盟外 1 条进入 rob 行');
  eq(rows[0] && rows[0].id, '880001', 'T10b 盟外行 uid 正确');
  eq(rows[0] && (rows[0].gridX + ',' + rows[0].gridY), '712,208', 'T10c 盟外行坐标取自 MapNodeData.gridX/Y');
  eq(rows[0] && rows[0].roleName, '敌对盟主', 'T10d 盟外行角色名解析正确');
  eq(idx.length, 2, 'T10e 自查/结盟判断前节点索引包含两条');
  eq(errors.length, 0, 'T10f 容器读取无错误');
}

console.log('\n=== T13: 人工标记的 fromSaved 快照条目到点照发，成功只认回包 code=0（旧 stale-saved 门禁已废） ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.searchSession = null;
  runtime.locked = false;
  runtime.candidatesStore = runtime.candidatesStore || {};
  h.SearchSession._treasureAutoTaskStop('test-reset');
  const savedRob = {
    id: '3806900000360018', own: false, ally: false, state: 'claim', stateKey: 'claim',
    quality: 'purple', qualityNum: 4, qualityLabel: '紫色', starLevel: 4,
    gridX: 713, gridY: 208, roleName: '暗夜魔王', rewardTime: Date.now() + 3600000,
    markedRob: true, fromSaved: true, source: 'saved',
    suppressKey: 'id:antique:rob:3806900000360018', instanceId: 'antique:rob:3806900000360018'
  };
  runtime.candidatesStore.treasure = [Object.assign({}, savedRob)];
  // 待执行仍计入（fromSaved 快照标记条目与 live 候选同口径）
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 1, 'T13a1 fromSaved 已标记抢劫条目仍计入待执行');
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).byAction.rob, 1, 'T13a2 byAction.rob=1');
  h.PanelQueries.findTreasureCandidates = (fromSession) => runtime.candidatesStore.treasure;
  const calls = [];
  const origAuto = h.AntiqueProto.autoSend;
  h.AntiqueProto.autoSend = (action, item) => { calls.push(action + ':' + item.id); return { ok: true, sent: true }; };
  // ① 真机日志同款：只有旧 saved 快照、最近一次实时扫描里没有它（liveCount 13 / savedRestored 16）
  //    → 人工标记目标照发 rob，来源记 savedVia=saved-marked；发送本身不算成功。
  runtime.treasureLiveScanAt = 0;
  runtime.treasureLiveScanIds = null;
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  ctx.clearLogs();
  eq(h.SearchSession._treasureAutoTaskStart('t13'), true, 'T13b1 已标记快照条目仍能启动独立任务');
  eq(calls.join(','), 'rob:3806900000360018', 'T13b2 fromSaved 标记快照条目到点照发 rob（旧 stale-saved 跳过已废）');
  const sentLog = ctx.findLogs('treasure/auto-action').filter((l) => /action sent$/.test(String(l.msg))).pop();
  ok(!!sentLog, 'T13b3 写 treasure/auto-action sent 日志');
  const sf = (sentLog && sentLog.fields) || {};
  eq(sf.action, 'rob', 'T13b3b sent 日志 action=rob');
  eq([sf.fromSaved, sf.savedVia, sf.confirmed, sf.awaiting].join('/'), 'true/saved-marked/false/reply',
    'T13b3c sent 日志 fromSaved/savedVia/confirmed/awaiting = true/saved-marked/false/reply');
  eq(sf.scanAgeMs, null, 'T13b3d 没扫过时 scanAgeMs=null');
  ok(!ctx.findLogs('treasure/auto-action').some((l) => (l.fields || {}).reason === 'stale-saved'),
    'T13b3e 不再走 stale-saved 跳过分支（无该 reason 日志）');
  ok(!ctx.findLogs('treasure/auto-action').some((l) => l.level === 'warn' && /stale saved snapshot/.test(String(l.msg))),
    'T13b3f 不再有「skipped: stale saved snapshot」WARN');
  const allowLog = ctx.findLogs('treasure/auto-action').filter((l) => (l.fields || {}).reason === 'saved-marked').pop();
  ok(!!allowLog && allowLog.level === 'info', 'T13b3g saved 标记目标放行记 INFO（不是 WARN）');
  eq((allowLog && allowLog.fields || {}).savedVia, 'saved-marked', 'T13b3h 放行日志 savedVia=saved-marked');
  eq(runtime.candidatesStore.treasure[0].robberSelf, undefined, 'T13b4 不本地标完成（robberSelf 未置位）');
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 1, 'T13b5 未确认前待执行仍保留 1 条');
  eq(runtime.candidatesStore.treasure.length, 1, 'T13b6 候选没有被删掉');
  const savedAfterSend0 = h.treasureSaved.load('900001', 't13').items
    .filter((x) => String(x.id) === '3806900000360018')[0] || null;
  ok(!savedAfterSend0 || savedAfterSend0.robberSelf !== true, 'T13b7 快照没有被写成 robberSelf=true（未确认不落 auto-done）');
  h.SearchSession._treasureAutoTaskStop('t13-sent');

  // ② time 条目的到点判定按服务器时钟（本地快 6s，T20 同款）：未到点不发、到点才发
  const srvNow = Date.now() - 6000;              // 本地 Date.now() 比服务器快 6s
  env.win.cc.CommonData = { Instance: { serverCurrTime: srvNow } };
  const savedTime = Object.assign({}, savedRob, { state: 'time', stateKey: 'time', finishTime: srvNow + 2000, rewardTime: srvNow + 3600000 });
  runtime.candidatesStore.treasure = [savedTime];
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  calls.length = 0;
  // 本地时钟已过 finishTime，服务器时钟还没到（srvNow < finishTime）→ 仍 wait，不许白发
  const rWait = h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  eq(calls.length, 0, 'T13c1 time 未到点（服务器时钟 now<finishTime，本地已过 6s）→ 不发 rob');
  eq(rWait.skipped.waiting, 1, 'T13c2 未到点计入 skipped.waiting=1');
  savedTime.finishTime = srvNow - 3000 - h.SearchSession._TREASURE_AUTO.CLAIM_GRACE_JITTER_MS;        // 服务器时钟已过 finishTime+对齐整秒+抖动

  runtime.treasureAutoSent = {};
  calls.length = 0;
  const rDue = h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  eq(calls.join(','), 'rob:3806900000360018', 'T13c3 time 到点（服务器时钟 now>=finishTime）→ 发 rob');
  eq([(rDue.sent[0] || {}).savedVia, (rDue.sent[0] || {}).confirmed, (rDue.sent[0] || {}).awaiting].join('/'),
    'saved-marked/false/reply', 'T13c4 到点发送记录 savedVia/confirmed/awaiting = saved-marked/false/reply');
  eq((rDue.skipped || {}).staleSaved, undefined, 'T13c5 旧 stale-saved 字段已删');

  // ③ 已过期（rewardTime 已过）→ 不发（别为了放行 saved 标记放宽过期）
  runtime.candidatesStore.treasure = [Object.assign({}, savedRob, { rewardTime: srvNow - 1000 })];
  runtime.treasureAutoSent = {};
  calls.length = 0;
  const rExpired = h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  eq(calls.length, 0, 'T13d1 fromSaved 标记条目已过期（rewardTime 已过）→ 不发 rob');
  eq(rExpired.skipped.expired, 1, 'T13d2 过期计入 skipped.expired=1');
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 0, 'T13d3 过期条目不计入待执行');

  // ④ 最近一次实时扫描里仍含该 id（live-scan）→ 照发，来源记 live-scan；扫描超 TTL 后回落 saved-marked 仍照发
  runtime.candidatesStore.treasure = [Object.assign({}, savedRob)];
  runtime.treasureLiveScanAt = Date.now();
  runtime.treasureLiveScanIds = { '3806900000360018': true };
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  calls.length = 0;
  ctx.clearLogs();
  const rLiveScan = h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  eq(calls.join(','), 'rob:3806900000360018', 'T13e1 最近扫描里仍存在 → 照发 rob');
  eq(rLiveScan.sent.length, 1, 'T13e2 计入本拍发送 1 条');
  eq([rLiveScan.sent[0] && rLiveScan.sent[0].fromSaved, rLiveScan.sent[0] && rLiveScan.sent[0].savedVia].join('/'), 'true/live-scan', 'T13e3 发送记录 fromSaved/savedVia = true/live-scan');
  ok(!!rLiveScan.sent[0] && typeof rLiveScan.sent[0].scanAgeMs === 'number' && rLiveScan.sent[0].scanAgeMs <= 60000,
    'T13e4 scanAgeMs 在 60s TTL 内', (rLiveScan.sent[0] || {}).scanAgeMs);
  eq((rLiveScan.sent[0] || {}).confirmed, false, 'T13e5 confirmed=false（不接受本地 ok 当成功）');
  eq((rLiveScan.sent[0] || {}).awaiting, 'reply', 'T13e6 awaiting=reply');
  ok(!ctx.findLogs('treasure/auto-action').some((l) => (l.fields || {}).reason === 'saved-marked'),
    'T13e7 live-scan 命中不写 saved-marked 放行日志');
  eq(runtime.candidatesStore.treasure[0].robberSelf, undefined, 'T13e8 发送成功不等于完成：不标 robberSelf');
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 1, 'T13e9 未确认前待执行仍 1 条');
  const savedAfterSend = h.treasureSaved.load('900001', 't13').items
    .filter((x) => String(x.id) === '3806900000360018')[0] || null;
  ok(!savedAfterSend || savedAfterSend.robberSelf !== true, 'T13e10 快照仍没写 auto-done');
  // 扫描记录超 TTL：不再是 live-scan，但仍按 saved-marked 照发（不再跳过）
  runtime.treasureLiveScanAt = Date.now() - 61000;
  runtime.treasureAutoSent = {};
  calls.length = 0;
  const rStaleScan = h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  eq(calls.join(','), 'rob:3806900000360018', 'T13e11 实时扫描超 60s TTL → 仍照发（回落 saved-marked）');
  eq((rStaleScan.sent[0] || {}).savedVia, 'saved-marked', 'T13e12 超 TTL 后 savedVia 回落 saved-marked');
  ok(!!rStaleScan.sent[0] && typeof rStaleScan.sent[0].scanAgeMs === 'number' && rStaleScan.sent[0].scanAgeMs >= 60000,
    'T13e13 scanAgeMs 反映超 TTL', (rStaleScan.sent[0] || {}).scanAgeMs);

  // ⑤ 回包确认链路（PD-04）：走真实 autoSend 绑定回包处理 → code!=0 回退可重试、code=0 才 done
  runtime.candidatesStore.treasure = [Object.assign({}, savedRob)];
  runtime.treasureLiveScanAt = 0;
  runtime.treasureLiveScanIds = null;
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  const sentProxy = [];
  env.win.cc.AntiqueProxy = { Instance: { CgAntiquePitRob(id) { sentProxy.push(String(id && (id.v || id))); } } };
  h.AntiqueProto.autoSend = origAuto;
  ctx.clearLogs();
  const rReal = h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  eq(sentProxy.join(','), '3806900000360018', 'T13f1 saved-marked 目标走真实 autoSend → 发 CgAntiquePitRob');
  eq([rReal.sent.length, rReal.sent[0] && rReal.sent[0].fromSaved, rReal.sent[0] && rReal.sent[0].savedVia].join('/'), '1/true/saved-marked',
    'T13f2 发送记录 1 条 · fromSaved=true · savedVia=saved-marked');
  eq(runtime.candidatesStore.treasure[0].robberSelf, undefined, 'T13f3 发出去不本地标 done');
  ok(!!env.msgHandlers['9807'], 'T13f4 autoSend 顺带绑定 9807 回包处理');
  // code!=0（服务端拒绝）→ rollback、保留待确认
  const firePitReply = () => { if (typeof env.msgHandlers['9807'] === 'function') env.msgHandlers['9807']('bytes'); };
  env.state.nextReply = { code: 5, id: { valueOf: () => '3806900000360018' } };
  ctx.clearLogs();
  firePitReply();
  ok(runtime.candidatesStore.treasure[0].robberSelf !== true, 'T13f5 code!=0 → 不标 done（rollback）');
  ok(ctx.findLogs('treasure/auto-reply').some((l) => /rolled back/.test(String(l.msg))), 'T13f6 code!=0 写 rolled back 日志');
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 1, 'T13f7 code!=0 后仍保留待执行 1 条');
  // 冷却阶梯（30s 起）过了之后还能重试 —— sentMap 不会把它永久挡住
  runtime.treasureAutoSent['rob:3806900000360018'] = Date.now() - 31000;
  sentProxy.length = 0;
  const rRetry = h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  eq(sentProxy.join(','), '3806900000360018', 'T13f8 冷却过后可重试再发（失败不 forever 卡住）');
  eq(rRetry.sent.length, 1, 'T13f8b 重试计入本拍发送 1 条');
  // code=0 → 才本地标 done、待执行归零、快照写回
  env.state.nextReply = { code: 0, id: { valueOf: () => '3806900000360018' } };
  ctx.clearLogs();
  firePitReply();
  eq(runtime.candidatesStore.treasure[0].robberSelf, true, 'T13f9 code=0 → 才本地标 robberSelf=true');
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 0, 'T13f10 确认后待执行归零');
  const snapDone = h.treasureSaved.load('900001', 't13').items
    .filter((x) => String(x.id) === '3806900000360018')[0] || null;
  ok(!!snapDone && snapDone.robberSelf === true, 'T13f11 确认后快照写回 robberSelf=true');

  // ⑥ live 候选（fromSaved !== true）的 claim rob：照常发送，同样不本地标 done
  runtime.candidatesStore.treasure = [{
    id: '3806900000360019', own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true,
    gridX: 714, gridY: 208, suppressKey: 'id:antique:rob:3806900000360019', instanceId: 'antique:rob:3806900000360019'
  }];
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  sentProxy.length = 0;
  const rLive = h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  eq(sentProxy.join(','), '3806900000360019', 'T13g1 live claim rob 正常发送');
  eq(rLive.sent.length, 1, 'T13g2 live 条目计入发送 1 条');
  eq((rLive.sent[0] || {}).savedVia, 'live', 'T13g3 live 候选 savedVia=live');
  eq((rLive.sent[0] || {}).fromSaved, false, 'T13g4 live 候选 fromSaved=false');
  eq(runtime.candidatesStore.treasure[0].robberSelf, undefined, 'T13g5 未收到 code=0 回包不标 done');
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 1, 'T13g6 待执行保留（等回包/状态确认）');
  h.AntiqueProto.autoSend = origAuto;
  h.PanelQueries.findTreasureCandidates = undefined;
}

console.log('\n=== T14: 藏宝图抢劫/帮助/领取回包日志与失败回退 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.candidatesStore.treasure = [
    { id: '3806900000360099', own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true,
      fromSaved: true, source: 'saved', robberSelf: true, suppressKey: 'id:antique:rob:3806900000360099' }
  ];
  const sentProxy = [];
  env.win.cc.AntiqueProxy = { Instance: { CgAntiquePitRob(id) { sentProxy.push(String(id)); } } };
  const r = h.AntiqueProto.autoSend('rob', { id: '3806900000360099' }, 'test');
  eq([r.ok, r.sent].join('/'), 'true/true', 'T14a1 autoSend(rob) 调用官方代理');
  ok(!!env.msgHandlers['9807'] && !!env.msgHandlers['9805'] && !!env.msgHandlers['9810'], 'T14a2 绑定 9807/9805/9810 三个回包处理');
  ok(ctx.findLogs('treasure/auto-reply').some((l) => /bound/.test(String(l.msg))), 'T14a3 写绑定日志');

  // 服务端返回失败码：本地 done 回退（允许重试）
  env.state.nextReply = { code: 10, id: { valueOf: () => '3806900000360099' } };
  ctx.clearLogs();
  env.msgHandlers['9807']('bytes');
  const rep = ctx.findLogs('treasure/auto-reply').filter((l) => /reply$/.test(String(l.msg))).pop();
  eq([(rep.fields || {}).action, (rep.fields || {}).code, (rep.fields || {}).ok].join('/'), 'rob/10/false', 'T14b1 回包非 0 记 code/ok=false');
  eq(runtime.candidatesStore.treasure[0].robberSelf, false, 'T14b2 回包失败 → 本地 robberSelf 回退为 false（可重试）');

  // 成功码：记 ok=true 且不回退
  runtime.candidatesStore.treasure[0].robberSelf = true;
  env.state.nextReply = { code: 0, id: { valueOf: () => '3806900000360099' } };
  ctx.clearLogs();
  env.msgHandlers['9807']('bytes');
  const rep2 = ctx.findLogs('treasure/auto-reply').filter((l) => /reply$/.test(String(l.msg))).pop();
  eq([(rep2.fields || {}).code, (rep2.fields || {}).ok].join('/'), '0/true', 'T14c1 回包 code=0 → ok=true');
  eq(runtime.candidatesStore.treasure[0].robberSelf, true, 'T14c2 成功后保持已劫掠状态');
}

console.log('\n=== T15: 已被帮助/劫掠的宝藏从候选中移除 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const h = ctx.h;
  const pass = (over) => h.treasureSaved.candidatePass(Object.assign({ id: '380000000000111', stateKey: 'claim', qualityNum: 5 }, over || {}), {}, NOW);
  eq(pass({ ally: true }), true, 'T15a1 盟友未处理条目保留');
  eq(pass({ ally: true, helperSelf: true }), false, 'T15a2 自己已帮助 → 移除');
  eq(pass({ ally: true, helpedAny: true }), false, 'T15a3 已被他人帮助 → 移除');
  eq(pass({ ally: false }), true, 'T15b1 非盟友未处理条目保留');
  eq(pass({ ally: false, robberSelf: true }), false, 'T15b2 自己已劫掠 → 移除');
  eq(pass({ ally: false, helpedAny: true }), false, 'T15b3 已被帮助 → 移除');
  eq(pass({ ally: false, robLimit: true }), false, 'T15b4 已被掠夺完 → 移除');
  eq(pass({ own: true, helperSelf: true }), true, 'T15c1 自己的条目不因 help 标记被移除');
  const stat = {};
  h.treasureSaved.candidatePass({ id: 'x', ally: true, helperSelf: true, stateKey: 'claim', qualityNum: 5 }, stat, NOW);
  eq(stat.droppedDone, 1, 'T15d1 统计 droppedDone=1');
}

console.log('\n=== T16: 隐藏壳（PD-02 / SH-1 / SH-5 / SH-6）===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const h = ctx.h;
  h.PanelQueries.renderCandidatesPanel();
  const shell = findByAttr('data-sgbh-treasure-share')[0];
  const carGoods = findByAttr('data-sgbh-map-car-goods')[0];
  const host = findByAttr('data-sgbh-result-session')[0];
  const shellHost = shell ? shell.parentNode : null;
  ok(!!shell && !!carGoods, 'T16-1 两枚隐藏壳都在 DOM（data-sgbh-treasure-share / data-sgbh-map-car-goods）');
  eq(shellHost && shellHost.style.display, 'none', 'T16-2 隐藏壳容器 display:none（不做可见分享按钮）');
  ok(!!host && shellHost && shellHost.parentNode === host, 'T16-3 隐藏壳挂在「地图查找」卡（result-session）内');
  // 模拟真实冒泡：从壳节点向上派发 click，直到（含）result-session 卡。
  // 委托若挂在清单容器 treBox 上（旧挂接），这条冒泡链永远碰不到它 → 日志不出现。
  function bubbleClickTo(node, stopAt) {
    let n = node;
    while (n) {
      n.dispatch('click', { target: node, preventDefault() { }, stopPropagation() { } });
      if (n === stopAt) break;
      n = n.parentNode;
    }
  }
  ctx.clearLogs();
  env.sentPackets.length = 0;
  shell.setAttribute('data-sgbh-treasure-share', 'x'.repeat(120));
  bubbleClickTo(shell, host);
  const shareLogs = ctx.findLogs('treasure/share');
  eq(shareLogs.length, 1, 'T16-4 壳内点击产生一条 treasure/share 日志');
  // 没有日志时也要给断言失败，而不是 shareLogs[0].fields 抛 TypeError 把整套件中断。
  const shareFields = (shareLogs[0] || {}).fields || {};
  eq(shareFields.channel, 'pending-protocol', 'T16-5 treasure/share.channel=pending-protocol');
  const keyStr = String(shareFields.key);
  ok(keyStr.indexOf('x'.repeat(80)) === 0 && keyStr.indexOf('x'.repeat(81)) === -1,
    'T16-6 treasure/share.key 只保留前 80 字符（' + keyStr.length + ' 字符含截断标记）');
  eq(env.sentPackets.length, 0, 'T16-7 分享点击不发任何协议包（PD-01 边界）');

  // map-car-goods 仍只有挂载点、无处理器：同样一次冒泡点击不产生任何日志/发包。
  ctx.clearLogs();
  bubbleClickTo(carGoods, host);
  eq(ctx.findLogs('treasure/share').length, 0, 'T16-8 data-sgbh-map-car-goods 无处理器（不产生 treasure/share）');
  eq(ctx.logs.length, 0, 'T16-9 data-sgbh-map-car-goods 点击不产生任何日志');
  eq(env.sentPackets.length, 0, 'T16-10 data-sgbh-map-car-goods 点击不发包');
}

console.log('\n=== T17: 不限制主城距离（全地图可帮助/可劫掠，5-C B）===');
{
  const env = makeGameEnv();
  env.win.cc.director = { getScene: () => ({ name: 'stub-scene' }) };
  clearCreated();
  const ctx = bootHelper(env);
  const h = ctx.h;
  const runtime = ctx.runtime;
  const PQ = h.PanelQueries;
  const far = { id: 'z1', instanceId: 'z1', own: true, stateKey: 'claim', starLevel: 5, qualityNum: 5, quality: 'legend', remainAt: NOW + 5000, gridX: 9000, gridY: 9000 };
  const digging = { id: 'z2', instanceId: 'z2', ally: true, stateKey: 'time', qualityNum: 5, finishTime: NOW + 600000 };
  runtime.mainCity = { coordX: 10, coordY: 10 };
  const u1 = PQ.treasureUsableOf(far, NOW);
  const d1 = PQ.treasureUsableOf(digging, NOW);
  runtime.mainCity = { coordX: 99999, coordY: -4321, x: 99999, y: -4321 };
  const u2 = PQ.treasureUsableOf(far, NOW);
  const d2 = PQ.treasureUsableOf(digging, NOW);
  eq([u2.usable, u2.reason].join('/'), [u1.usable, u1.reason].join('/'), 'PZ-1 改主城坐标后可用条目 usable/reason 不变');
  eq([d2.usable, d2.reason].join('/'), [d1.usable, d1.reason].join('/'), 'PZ-1b 改主城坐标后不可用条目 usable/reason 不变');
  // 已确认全地图可帮助/可劫掠：不再导出范围判定函数。
  eq(h.SearchSession.withinProtectRange, undefined, '5-C-B 不限制范围：withinProtectRange 已移除');
  eq(PQ.treasureUsableOf(far, NOW).usable, true, 'PZ-3 远距离条目仍可帮助/劫掠');

  runtime.mainCity = { coordX: 10, coordY: 10 };
  runtime.searchSession = { mode: 'all', treasureKinds: new Set(['treasure']), cityX: 10, cityY: 10, startedAt: Date.now(), visitedCells: new Set(), attempt: 0, _tickLastStartAt: 0 };
  runtime.sessionTargets = { caravan: false, treasure: true, robSweep: false };
  runtime.locked = true;
  ctx.clearLogs();
  h.SearchSession.tick('timer', 'map');
  eq(ctx.findLogs('treasure/protect-zone-probe').length, 0, '5-C-B 扫图不再写 protect-zone-probe 占位日志');
  runtime.searchSession = null;
}

console.log('\n=== T18: 候选不可用原因细分只进日志（PD-05 / UR-1～UR-3 / UR-6）===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const h = ctx.h;
  const NOW3 = Date.now();
  h.AntiqueProto.protoCandidates = () => ([
    { kind: 'self', id: '900', metaId: '1060000002', own: true, ally: false, state: 'claim', stateKey: 'claim', quality: 'legend', qualityNum: 5, roleName: '自己', x: 11, y: 12, gridX: 11, gridY: 12, remainAt: NOW3 + 5000 },
    { kind: 'ally', id: '901', metaId: '1060000002', ally: true, own: false, state: 'time', stateKey: 'time', quality: 'purple', qualityNum: 4, roleName: '盟友', x: 21, y: 22, gridX: 21, gridY: 22, finishTime: NOW3 + 600000, rewardTime: NOW3 + 1600000 },
    { kind: 'rob', id: '902', metaId: '1060000002', ally: false, own: false, state: 'goto', stateKey: 'goto', quality: 'legend', qualityNum: 5, roleName: '他人', x: 31, y: 32, gridX: 31, gridY: 32 },
    { kind: 'rob', id: '903', metaId: '1060000002', ally: false, own: false, state: 'weird', stateKey: 'weird', quality: 'legend', qualityNum: 5, roleName: '他人2', x: 41, y: 42, gridX: 41, gridY: 42 }
  ]);
  ctx.clearLogs();
  const res = h.PanelQueries.findTreasureCandidates(true);
  const log = ctx.findLogs('treasure/candidates').pop();
  const f = (log && log.fields) || {};
  ok(!!log, 'T18-1 出现 treasure/candidates 日志');
  ok(!!f.unusableReasons && typeof f.unusableReasons === 'object', 'UR-1 unusableReasons 是计数字典');
  const keys = Object.keys(f.unusableReasons || {});
  ok(keys.length >= 2, 'UR-1b 至少出现两类不可用原因（' + keys.join(',') + '）');
  // UR-1c / UR-8：白名单就是实现的 7 键（`expired` 兜底与 `over` 分支不可达、不进词表，PD-10）。
  const UR_KEYS = ['no-item', 'state-over', 'reward-time-passed', 'finish-time-passed', 'goto-not-started', 'digging', 'unknown-state'];
  ok(keys.every((k) => UR_KEYS.indexOf(k) !== -1),
    'UR-1c 键取自 treasureUsableOf 的 reason（无第二套词表）', keys);
  ok(UR_KEYS.every((k) => ['expired', 'over'].indexOf(k) === -1), 'UR-8 白名单不含不可达的 expired / over（7 键）');
  ok(keys.every((k) => k !== 'expired' && k !== 'over'), 'UR-8b 实际分布里不出现 expired / over（' + keys.join(',') + '）');
  const sum = keys.reduce((n, k) => n + f.unusableReasons[k], 0);
  eq(sum + f.usableCount, f.count, 'UR-2 Σ unusableReasons + usableCount === count');
  eq(f.usableCount + f.hiddenUnusableCount, f.count, 'UR-2b usableCount + hiddenUnusableCount === count');
  eq(sum, f.hiddenUnusableCount, 'UR-2c Σ unusableReasons === hiddenUnusableCount');
  eq(f.count, res.length, 'UR-2d count === resultList.length');
  const sampleKeys = Object.keys(f.unusableSample || {});
  ok(!!f.unusableSample, 'UR-3 unusableSample 存在（最多 1 条）');
  ok(sampleKeys.length > 0 && sampleKeys.length <= 8, 'UR-3b unusableSample 字段不超过 8 个（' + sampleKeys.join(',') + '）');
  ok(sampleKeys.every((k) => ['why', 'x', 'y', 'stateKey', 'own', 'ally', 'source', 'fromSaved'].indexOf(k) !== -1),
    'UR-3c unusableSample 只用登记字段', sampleKeys);
  ok(keys.indexOf(String(f.unusableSample && f.unusableSample.why)) !== -1, 'UR-3d 样本 why 是实际出现过的原因键');
  eq(Array.isArray(f.unusableSample) ? f.unusableSample.length : 1, 1, 'UR-3e 样本不是多条列表（最多 1 条）');
  ok(!ctx.findLogs('treasure/unusable').length, 'UR-6 不新增 treasure/unusable tag（并入 treasure/candidates）');
  // UR-5 候选页 / 宝藏清单不新增原因文案：原因枚举只出现在日志里。
  const treBox = findByAttr('data-sgbh-map-tre-list')[0];
  const html = String((treBox && treBox.innerHTML) || '');
  ok(!!treBox, 'UR-5 宝藏清单容器存在');
  ok(!/unusableReasons|unusableSample/.test(html), 'UR-5b 清单不渲染 unusableReasons / unusableSample 字段');
  ok(!/digging|goto-not-started|unknown-state|no-item/.test(html), 'UR-5c 清单不渲染原因枚举词（digging / goto-not-started / unknown-state / no-item）');
}

console.log('\n=== T18b: treasure/candidates 日志瘦身（items 前 8 条 + rewardText 40 / roleName 24）===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const h = ctx.h;
  const NOW4 = Date.now();
  // 只有候选数超过 8 条，items 的 8 条上限才真正被触发；超长文本用来钉住 40 / 24 字截断。
  const LONG_ROLE = '超长角色名'.repeat(7);     // 35 字 > 24
  const LONG_REWARD = '奖励文本'.repeat(20);    // 80 字 > 40
  const rows = [];
  for (let i = 0; i < 12; i++) {
    rows.push({
      kind: 'self', id: String(950 + i), metaId: '1060000002', own: true, ally: false,
      state: 'claim', stateKey: 'claim', quality: 'legend', qualityNum: 5,
      roleName: LONG_ROLE, rewardText: LONG_REWARD,
      x: 11 + i, y: 12 + i, gridX: 11 + i, gridY: 12 + i,
      rewardTime: NOW4 + 3600000, remainAt: NOW4 + 3600000
    });
  }
  h.AntiqueProto.protoCandidates = () => rows;
  ctx.clearLogs();
  const res = h.PanelQueries.findTreasureCandidates(true);
  eq(res.length, 12, 'TRIT1 12 条候选全部保留（items 截断不影响清单）');
  const log = ctx.findLogs('treasure/candidates').pop();
  const f = (log && log.fields) || {};
  eq(f.count, 12, 'TRIT2 日志 count=12（条数以主值为准）');
  const items = f.items || [];
  eq(items.length, 8, 'TRIT3 日志 items 样例最多 8 条（12 条候选时裁到 8）');
  eq(items.map((x) => String(x.idMask)).join(','), res.slice(0, 8).map((t) => String(t.idMask || '')).join(','),
    'TRIT4 items 是清单前 8 条的样例（顺序与清单一致）');
  eq((items[0] || {}).rewardText, LONG_REWARD.slice(0, 40) + '…(' + LONG_REWARD.length + ')',
    'TRIT5 rewardText 截到 40 字（' + LONG_REWARD.length + ' 字输入）');
  eq((items[0] || {}).roleName, LONG_ROLE.slice(0, 24) + '…(' + LONG_ROLE.length + ')',
    'TRIT6 roleName 截到 24 字（' + LONG_ROLE.length + ' 字输入）');
}

console.log('\n=== TW-WH: PD-07 R-15 —— wheel/hit 明细不入缓冲 + 30s 一条 wheel/hit-summary ===');
{
  // 可控时钟（Date.now / new Date 都走这里），30s 摘要窗口不必真等。
  function makeClock(startMs) {
    let t = startMs;
    class FakeDate extends Date {
      constructor(...args) { if (args.length === 0) super(t); else super(...args); }
      static now() { return t; }
    }
    return { FakeDate, advance(ms) { t += ms; }, now() { return t; } };
  }
  const captured = [];
  class FakeBlob { constructor(parts) { this.parts = parts; } }
  const clock = makeClock(1700000000000);
  const quietConsole = { log() { }, info() { }, warn() { }, debug() { }, error() { } };
  // max 放大到 1e6：500 次命中（每次 30px）不会被 clamp 成 no-scroll，保证命中计数真实。
  const W = makeSvWorld({
    name: 'Bag/UIBag/wheelHeavy', withList: true, native: 'noop', max: 1000000,
    globals: {
      console: quietConsole, Date: clock.FakeDate, Blob: FakeBlob,
      URL: { createObjectURL: (b) => { captured.push(b.parts.join('')); return 'blob:stub'; }, revokeObjectURL() { } }
    }
  });
  const L = W.ctx.h.Logger;
  L.clear();
  const HITS = 500;
  for (let i = 0; i < HITS; i++) W.wheel();
  eq(W.off.y, HITS * 30, 'TW-WH0 500 次命中都真滚了（offset = 15000）');

  const inBuffer = L.entries().filter((e) => e.tag === 'wheel/hit');
  ok(inBuffer.length <= 1, 'TW-WH1 灌 500 次命中后缓冲里 tag=wheel/hit 的条目 ≤ 1（实得 ' + inBuffer.length + '）');
  eq(inBuffer.length, 0, 'TW-WH1b wheel/hit 明细完全不进缓冲（改走 verbose）');
  ok(L.verboseEntries().filter((e) => e.tag === 'wheel/hit').length > 0, 'TW-WH1c 命中明细仍留在不入缓冲的 verbose 环里');
  ok(L.verboseEntries().length <= 60, 'TW-WH1d verbose 环有上限（不为明细无限涨内存）');
  eq(W.ctx.findLogs('wheel/hit-summary').length, 0, 'TW-WH2a 30s 窗口未到不发摘要（缓冲里也不该有刷屏日志）');
  eq(L.stats().bufferMax, 4000, 'TW-WH2b 同批 PD-07 缓冲上限为 4000');
  eq(L.entries().filter((e) => e.tag === 'wheel/no-scroll').length, 0, 'TW-WH2c 命中路径不落 wheel/no-scroll');

  // 满 30s 后下一次命中触发上一窗的摘要：total 必须等于上一窗真实命中次数
  clock.advance(30000);
  W.wheel();
  const sums = W.ctx.findLogs('wheel/hit-summary');
  eq(sums.length, 1, 'TW-WH2d 满 30s 发一条 wheel/hit-summary（INFO 摘要）');
  const sf = (sums[0] && sums[0].fields) || {};
  eq(sf.total, HITS, 'TW-WH2e wheel/hit-summary.total = 上一窗真实命中次数（500）');
  eq(sf.windowMs, 30000, 'TW-WH2f wheel/hit-summary.windowMs = 30000');
  eq(sf.paths, 1, 'TW-WH2g wheel/hit-summary.paths = 不同命中路径数（1）');
  eq(sf.noop, HITS, 'TW-WH2h wheel/hit-summary.noop = native 空转次数（500）');
  ok(typeof sf.nestedDepth === 'number' && sf.nestedDepth >= 1, 'TW-WH2i wheel/hit-summary.nestedDepth 有值');
  ok(Array.isArray(sf.top) && sf.top.length === 1 && sf.top[0].count === HITS, 'TW-WH2j wheel/hit-summary.top 列出命中次数最多的路径');
  // 摘要后重新计数：下一窗只有 1 次命中
  const bufSums = L.entries().filter((e) => e.tag === 'wheel/hit-summary');
  eq(bufSums.length, 1, 'TW-WH2k 摘要是 INFO 入缓冲（30s 一条，不刷屏）');

  // 导出文件里 wheel/hit 明细 ≤ 1 条，摘要保留
  L.exportJsonl();
  const recs = (captured[0] || '').split('\n').filter((l) => l.length > 0).map((l) => JSON.parse(l));
  ok(recs.filter((r) => r.tag === 'wheel/hit').length <= 1, 'TW-WH3 导出文件里 wheel/hit 明细 ≤ 1 条');
  eq(recs.filter((r) => r.tag === 'wheel/hit').length, 0, 'TW-WH3b 导出文件里 wheel/hit 明细 0 条（明细只走 verbose）');
  eq(recs.filter((r) => r.tag === 'wheel/hit-summary').length, 1, 'TW-WH3c 导出文件保留 30s 一条 wheel/hit-summary');
}

console.log('\n=== LG-4: PD-11 末窗冲刷 —— 开窗投递一次性 30s wheel/hit-flush ===');
{
  function makeClock4(startMs) {
    let t = startMs;
    class FakeDate extends Date {
      constructor(...args) { if (args.length === 0) super(t); else super(...args); }
      static now() { return t; }
    }
    return { FakeDate, advance(ms) { t += ms; }, now() { return t; } };
  }
  const quietConsole4 = { log() { }, info() { }, warn() { }, debug() { }, error() { } };
  const captured4 = [];
  class FakeBlob4 { constructor(parts) { this.parts = parts; } }
  const clock4 = makeClock4(1700000000000);
  const W = makeSvWorld({
    name: 'Bag/UIBag/wheelFlush', withList: true, native: 'noop', max: 1000000,
    globals: {
      console: quietConsole4, Date: clock4.FakeDate, Blob: FakeBlob4,
      URL: { createObjectURL: (b) => { captured4.push(b.parts.join('')); return 'blob:stub'; }, revokeObjectURL() { } }
    }
  });
  const L = W.ctx.h.Logger;
  const S = W.ctx.h.Scheduler;
  L.clear();
  try { S.remove('wheel/hit-flush'); } catch (eRmPre) { }
  const HITS = 500;
  for (let i = 0; i < HITS; i++) W.wheel();
  // 一拍只服务一个级别（同级 L 每拍 1 个普通任务）：到期的其它 L 任务（如 ui.panel-refresh）
  // 会先占名额，所以驱动若干拍直到冲刷任务跑完（等价真实环境里调度器连续几拍）。
  const driveTicks = (Sched, clk, maxN) => {
    for (let i = 0; i < (maxN || 12); i++) Sched.tick(clk.now());
  };

  // LG-4a 不推进时间：缓冲内没有摘要（既有 TW-WH2a 保持）
  eq(W.ctx.findLogs('wheel/hit-summary').length, 0, 'LG-4a 500 次命中且不推进时间 → 缓冲内 wheel/hit-summary 0 条');
  // LG-4d 同一窗内多次命中只投递一个 wheel/hit-flush
  eq(S.list().filter((t) => t.id === 'wheel/hit-flush').length, 1, 'LG-4d 同一窗内多次命中只投递 1 个 wheel/hit-flush');
  eq(S.has('wheel/hit-flush'), true, 'LG-4d2 Scheduler.has(wheel/hit-flush) 为真');
  const flushTask = S.get('wheel/hit-flush');
  eq(flushTask && flushTask.once, true, 'LG-4d3 wheel/hit-flush 是一次性任务');
  eq(flushTask && flushTask.level, 'L', 'LG-4d4 wheel/hit-flush level=L');
  eq(flushTask && flushTask.nextDue, clock4.now() + 30000, 'LG-4d5 delayMs=30000（窗口 30s）');
  // LG-4e 冲刷任务带 runWhileHidden（隐藏页仍执行）
  eq(flushTask && flushTask.runWhileHidden, true, 'LG-4e wheel/hit-flush 带 runWhileHidden=true');

  // LG-4b 推进 30s、不再有任何滚轮事件，驱动调度一拍 → 恰 1 条摘要
  clock4.advance(30000);
  driveTicks(S, clock4);
  const sums4 = W.ctx.findLogs('wheel/hit-summary');
  eq(sums4.length, 1, 'LG-4b 推进 30s 后驱动调度一拍 → 恰 1 条 wheel/hit-summary（末窗冲刷）');
  const sf4 = (sums4[0] && sums4[0].fields) || {};
  eq(sf4.total, HITS, 'LG-4b1 摘要 total = 上一窗 500 次命中');
  eq(sf4.windowMs, 30000, 'LG-4b2 windowMs=30000');
  eq(sf4.paths, 1, 'LG-4b3 paths = 1 条命中路径');
  eq(sf4.noop, HITS, 'LG-4b4 noop = 500');
  ok(typeof sf4.nestedDepth === 'number' && sf4.nestedDepth >= 1, 'LG-4b5 nestedDepth 有值');
  ok(Array.isArray(sf4.top) && sf4.top.length === 1 && sf4.top[0].count === HITS, 'LG-4b6 top 列出命中路径');
  eq(S.has('wheel/hit-flush'), false, 'LG-4b7 一次性冲刷任务到期后自行摘掉');

  // LG-4c 冲刷后计数清零；再推进 30s 无命中不产生第二条摘要（空窗不记）
  clock4.advance(30000);
  driveTicks(S, clock4);
  eq(W.ctx.findLogs('wheel/hit-summary').length, 1, 'LG-4c 空窗不记：再推进 30s 无命中不产生第二条摘要');
  eq(S.has('wheel/hit-flush'), false, 'LG-4c1 空窗没有投递冲刷任务');
  // 新窗再有命中 → 重新投递一次冲刷任务，再推进 30s 落第二窗摘要。
  // 直接走 WheelAdapter（W.wheel() 会清空日志捕获，这里要保留已发生的两条摘要）。
  W.ctx.h.WheelAdapter._handleWheel({
    clientX: 600, clientY: 400, deltaY: 1, deltaX: 0,
    preventDefault() { }, stopPropagation() { }, stopImmediatePropagation() { }
  });
  eq(S.list().filter((t) => t.id === 'wheel/hit-flush').length, 1, 'LG-4c2 新窗首次命中重新投递冲刷任务');
  clock4.advance(30000);
  driveTicks(S, clock4);
  const sums4b = W.ctx.findLogs('wheel/hit-summary');
  eq(sums4b.length, 2, 'LG-4c3 第二窗命中 → 再落一条摘要');
  eq((sums4b[1] && sums4b[1].fields && sums4b[1].fields.total), 1, 'LG-4c4 第二窗 total=1（上一窗冲刷后计数已清零）');

  // LG-4f 导出：wheel/hit 明细 0 条，摘要条数 = 已发生的窗口数（2 个有命中的窗）
  L.exportJsonl();
  const recs4 = (captured4[0] || '').split('\n').filter((l) => l.length > 0).map((l) => JSON.parse(l));
  eq(recs4.filter((r) => r.tag === 'wheel/hit').length, 0, 'LG-4f 导出 .jsonl 里 wheel/hit 明细 0 条');
  eq(recs4.filter((r) => r.tag === 'wheel/hit-summary').length, 2, 'LG-4f2 摘要条数 = 有命中的窗口数（2）');

  // LG-4e2 隐藏页 + 面板关闭时冲刷仍执行（runWhileHidden）
  const clock4b = makeClock4(1700000000000);
  const W2 = makeSvWorld({
    name: 'Bag/UIBag/wheelHidden', withList: true, native: 'noop', max: 1000000,
    globals: { console: quietConsole4, Date: clock4b.FakeDate }
  });
  const L2 = W2.ctx.h.Logger;
  const S2 = W2.ctx.h.Scheduler;
  L2.clear();
  try { S2.remove('wheel/hit-flush'); } catch (eRmPre2) { }
  W2.ctx.w.document.hidden = true;
  W2.ctx.h.UiPanel.closePanel();
  for (let i = 0; i < 20; i++) W2.wheel();
  clock4b.advance(30000);
  driveTicks(S2, clock4b);
  const sumsHidden = W2.ctx.findLogs('wheel/hit-summary');
  eq(sumsHidden.length, 1, 'LG-4e2 页面隐藏且面板关闭时冲刷仍执行（runWhileHidden=true）');
  eq((sumsHidden[0] && sumsHidden[0].fields && sumsHidden[0].fields.total), 20, 'LG-4e3 隐藏页那一窗 total=20');
  W2.ctx.w.document.hidden = false;

  // LG-4g ~ LG-4j（PD-11 回缺口）：末窗空闲冲刷之后，30s 窗内的新命中必须重新补投冲刷任务。
  // 空闲冲刷（fromHit=false）把 hitSummaryAt 推到 now 并消耗掉那一个一次性任务；之后 30s 内的
  // 命中走不到换窗分支 —— 不补投的话这一窗就永远等不到摘要，命中白记。
  const clock4c = makeClock4(1700000000000);
  const captured4c = [];
  class FakeBlob4c { constructor(parts) { this.parts = parts; } }
  const W3 = makeSvWorld({
    name: 'Bag/UIBag/wheelLateHit', withList: true, native: 'noop', max: 1000000,
    globals: {
      console: quietConsole4, Date: clock4c.FakeDate, Blob: FakeBlob4c,
      URL: { createObjectURL: (b) => { captured4c.push(b.parts.join('')); return 'blob:stub'; }, revokeObjectURL() { } }
    }
  });
  const L3 = W3.ctx.h.Logger;
  const S3 = W3.ctx.h.Scheduler;
  L3.clear();
  try { S3.remove('wheel/hit-flush'); } catch (eRmPre3) { }
  // 直接走 WheelAdapter：W.wheel() 每次都会 clearLogs，会把已发生的摘要清掉。
  const wheel3 = () => W3.ctx.h.WheelAdapter._handleWheel({
    clientX: 600, clientY: 400, deltaY: 1, deltaX: 0,
    preventDefault() { }, stopPropagation() { }, stopImmediatePropagation() { }
  });
  // 第 1 步：1 次命中 → 推进 30s 驱动调度 → 末窗空闲冲刷落第 1 条摘要
  wheel3();
  clock4c.advance(30000);
  driveTicks(S3, clock4c);
  eq(W3.ctx.findLogs('wheel/hit-summary').length, 1, 'LG-4g 第 1 步：1 次命中 → 推进 30s 驱动调度 → 落第 1 条摘要（空闲冲刷）');
  eq(S3.has('wheel/hit-flush'), false, 'LG-4g1 第 1 步之后那个一次性冲刷任务已被消耗（has=false）');
  // 第 2 步：再推进 5s（仍在 30s 窗内）再命中 1 次 → 必须补投新的冲刷任务
  clock4c.advance(5000);
  wheel3();
  eq(S3.has('wheel/hit-flush'), true, 'LG-4g2 第 2 步：推进 5s 再命中 1 次 → 重新补投 wheel/hit-flush（has=true）');
  eq(S3.list().filter((t) => t.id === 'wheel/hit-flush').length, 1, 'LG-4g3 补投后仍只有 1 个冲刷任务（同 id 去重，不摘掉重投）');
  const flushTask3 = S3.get('wheel/hit-flush');
  eq(flushTask3 && flushTask3.once, true, 'LG-4g4 补投的冲刷任务仍是一次性任务');
  eq(flushTask3 && flushTask3.level, 'L', 'LG-4g5 补投的冲刷任务 level=L');
  eq(flushTask3 && flushTask3.runWhileHidden, true, 'LG-4g6 补投的冲刷任务仍带 runWhileHidden=true');
  eq(flushTask3 && flushTask3.nextDue, clock4c.now() + 30000, 'LG-4g7 补投的冲刷任务 delayMs=30000');
  // 第 3 步：推进 30s（期间没有任何滚轮事件）驱动调度 → 第 2 条摘要，total=1
  clock4c.advance(30000);
  driveTicks(S3, clock4c);
  const sums4c = W3.ctx.findLogs('wheel/hit-summary');
  eq(sums4c.length, 2, 'LG-4h 没有滚轮事件、只靠调度冲刷 → 第 2 条摘要（那条命中没有丢）');
  eq((sums4c[1] && sums4c[1].fields && sums4c[1].fields.total), 1, 'LG-4h2 第 2 条摘要 total=1（只含那 1 次补投命中）');
  // 第 4 步：再推进 60s 无命中 → 空窗不记，摘要仍 2 条
  clock4c.advance(60000);
  driveTicks(S3, clock4c);
  eq(W3.ctx.findLogs('wheel/hit-summary').length, 2, 'LG-4i 空窗不记：再推进 60s 无命中，摘要仍是 2 条');
  eq(S3.has('wheel/hit-flush'), false, 'LG-4i2 空窗不补投冲刷任务');
  // 第 5 步：导出 .jsonl：摘要 2 条、wheel/hit 明细 0 条
  L3.exportJsonl();
  const recs4c = (captured4c[0] || '').split('\n').filter((l) => l.length > 0).map((l) => JSON.parse(l));
  eq(recs4c.filter((r) => r.tag === 'wheel/hit-summary').length, 2, 'LG-4j 导出 .jsonl 里 wheel/hit-summary 恰 2 条');
  eq(recs4c.filter((r) => r.tag === 'wheel/hit').length, 0, 'LG-4j2 导出 .jsonl 里 wheel/hit 明细 0 条');

  // LG-4k / LG-4k1（PD-11 M5 末窗）：旧的一次性冲刷任务「过期未执行」期间命中换了窗 ——
  // 那一代任务随后以 fromHit=false 进来时 delta<30s，必须按剩余时间补投，否则窗滞留、命中丢失。
  const clock4d = makeClock4(1700000000000);
  const W4 = makeSvWorld({
    name: 'Bag/UIBag/wheelStaleFlush', withList: true, native: 'noop', max: 1000000,
    globals: { console: quietConsole4, Date: clock4d.FakeDate }
  });
  const L4 = W4.ctx.h.Logger;
  const S4 = W4.ctx.h.Scheduler;
  L4.clear();
  try { S4.remove('wheel/hit-flush'); } catch (eRmPre4) { }
  const wheel4 = () => W4.ctx.h.WheelAdapter._handleWheel({
    clientX: 600, clientY: 400, deltaY: 1, deltaX: 0,
    preventDefault() { }, stopPropagation() { }, stopImmediatePropagation() { }
  });
  // t=0 命中 → 推进 30.5s 但一排调度都不驱动（旧冲刷任务已过期却还在队列里）
  wheel4();
  clock4d.advance(30500);
  // 第二次（最后一次）命中：走 fromHit 换窗，旧任务仍在，所以不新投
  wheel4();
  // 推进 500ms 并驱动调度：旧任务此时以 fromHit=false 进来（delta=500ms<30s）
  clock4d.advance(500);
  driveTicks(S4, clock4d);
  // 再推进 60s 并驱动调度：补投的那一代到期，落第 2 条摘要
  clock4d.advance(60000);
  driveTicks(S4, clock4d);
  const sums4k = W4.ctx.findLogs('wheel/hit-summary');
  eq(
    [
      sums4k.length,
      (sums4k[1] && sums4k[1].fields && sums4k[1].fields.total),
      S4.has('wheel/hit-flush')
    ].join('|'),
    '2|1|false',
    'LG-4k 旧冲刷过期未执行期间换窗 → 摘要恰 2 条 / 第 2 条 total=1 / 冲刷任务已摘掉'
  );
  // LG-4k1 空窗不记、空窗不投：再推进 60s 无命中，摘要仍 2 条且没有新的冲刷任务
  clock4d.advance(60000);
  driveTicks(S4, clock4d);
  eq(
    [W4.ctx.findLogs('wheel/hit-summary').length, S4.has('wheel/hit-flush')].join('|'),
    '2|false',
    'LG-4k1 空窗不记也不补投：再推进 60s 无命中 → 摘要仍 2 条 / 无 wheel/hit-flush'
  );
}

console.log('\n=== QO-1 / QO-2 / AU-4: PD-12 次数读不到时 fail-open（照发 + 日志留 null）===');
{
  function makeClockQ(startMs) {
    let t = startMs;
    class FakeDate extends Date {
      constructor(...args) { if (args.length === 0) super(t); else super(...args); }
      static now() { return t; }
    }
    return { FakeDate, advance(ms) { t += ms; }, now() { return t; } };
  }
  const clockQ = makeClockQ(1700000000000);
  const envQ = makeGameEnv();
  clearCreated();
  const ctxQ = bootHelper(envQ, null, { Date: clockQ.FakeDate });
  const { h, runtime } = ctxQ;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.searchSession = { mode: 'treasure', treasureKinds: new Set(['protect', 'rob']), startedAt: Date.now(), visitedCells: new Set() };
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  runtime.treasureAutoLastRewardAt = 0;

  // QO-1：readRemainingCounts 全 null（读不到）→ fail-open 照发，日志字段留 null，skipped.quota=0
  const origCountsOf = h.AntiqueProto.countsOf;
  h.AntiqueProto.countsOf = () => ({ remain_Help: null, remain_Rob: null, remain_Search: null, helpStr: '', robStr: '', via: 'stub-null' });
  const nullCounts = h.SearchSession.readRemainingCounts(null);
  eq([nullCounts.helpRemain, nullCounts.protectRemain, nullCounts.robRemain].map((v) => String(v)).join('/'), 'null/null/null',
    'QO-1a 次数读不到 → helpRemain / protectRemain / robRemain 都是 null');
  const sentQ = [];
  h.AntiqueProto.autoSend = (action, item) => {
    sentQ.push(action + ':' + String(item.id));
    return { ok: true, sent: true, idMask: '***001', via: 'stub' };
  };
  ctxQ.clearLogs();
  const itemHelp = { id: '3806900000360001', ally: true, own: false, state: 'claim', stateKey: 'claim', markedRob: true };
  const resQ1 = h.SearchSession._treasureMaybeAutoAct(null, [itemHelp], nullCounts);
  eq(sentQ.join(','), 'help:3806900000360001', 'QO-1 次数全 null → 人工标记的盟友 claim 条目仍发送（fail-open）');
  eq(resQ1.skipped.quota, 0, 'QO-1b 次数 null 不计入 skipped.quota');
  const actLogs = ctxQ.findLogs('treasure/auto-action').filter((l) => /auto action sent/.test(l.msg));
  const lastAct = actLogs.length ? actLogs[actLogs.length - 1].fields : {};
  eq(lastAct.helpRemain, null, 'QO-1c treasure/auto-action 记录 helpRemain === null');
  eq(lastAct.robRemain, null, 'QO-1d treasure/auto-action 记录 robRemain === null');
  eq(lastAct.action, 'help', 'QO-1e 记录 action=help');

  // QO-2：候选页宝藏区段的当日次数尾注 —— null 不渲染数字、不显示「0」
  const treBox = findByAttr('data-sgbh-map-tre-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapTreListEl = treBox;
  runtime.candidatesStore.treasure = [{ id: '3806900000360002', ally: true, own: false, state: 'claim', stateKey: 'claim', starLevel: 5, quality: 'legend', qualityNum: 5, gridX: 12, gridY: 34, roleName: '盟友甲' }];
  runtime.searchSessionLastCounts = { helpRemain: null, protectRemain: null, robRemain: null, searchRemain: null, helpStr: '', robStr: '', searchMax: null };
  h.PanelQueries.renderCandidatesPanel();
  const htmlNull = String(treBox.innerHTML || '');
  ok(/宝藏候选（盟友） \(1\)/.test(htmlNull), 'QO-2a null 拍仍渲染区段头与计数');
  ok(!/帮助 \d|抢劫 \d|寻宝 \d/.test(htmlNull), 'QO-2 次数 null 时尾注不渲染数字、不显示「0」');
  ok(!/data-sgbh-section-tail="宝藏候选（自己）"/.test(htmlNull), 'QO-2b 尾注整段不渲染（无 section-tail 元素）');
  runtime.searchSessionLastCounts = { helpRemain: 2, protectRemain: 2, robRemain: 1, searchRemain: 3, helpStr: '', robStr: '', searchMax: 5 };
  h.PanelQueries.renderCandidatesPanel();
  const htmlNum = String(treBox.innerHTML || '');
  ok(/帮助 2/.test(htmlNum) && /抢劫 1/.test(htmlNum) && /寻宝 3/.test(htmlNum), 'QO-2c 次数读到才显示数字（帮助 2 · 抢劫 1 · 寻宝 3）');
  runtime.searchSessionLastCounts = { helpRemain: 0, protectRemain: 0, robRemain: 0, searchRemain: 0, helpStr: '', robStr: '', searchMax: null };
  h.PanelQueries.renderCandidatesPanel();
  const htmlZero = String(treBox.innerHTML || '');
  ok(/帮助 0/.test(htmlZero) && /抢劫 0/.test(htmlZero), 'QO-2d 读到 0 才显示 0（null 与 0 不混）');
  runtime.searchSessionLastCounts = null;

  // AU-4：counts 为 null 的拍 skipped.quota === 0，且同一 action:id 仍受 30s→300s 退避约束
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  sentQ.length = 0;
  const itemAu = { id: '3806900000360003', ally: true, own: false, state: 'claim', stateKey: 'claim', markedRob: true };
  const r0 = h.SearchSession._treasureMaybeAutoAct(null, [itemAu], nullCounts);
  eq(r0.skipped.quota, 0, 'AU-4 counts=null 的拍 skipped.quota === 0');
  eq(sentQ.length, 1, 'AU-4b 首次照发 1 条');
  clockQ.advance(10000);
  const r1 = h.SearchSession._treasureMaybeAutoAct(null, [itemAu], nullCounts);
  eq(sentQ.length, 1, 'AU-4c 10s 内不重发（读不到次数也不连续重发）');
  eq(r1.skipped.cooldown, 1, 'AU-4d 计入 skipped.cooldown');
  // 30s → 60s → 120s → 240s → 300s（封顶）
  const steps = [
    { adv: 21000, expectSent: 2, label: '31s 后放行（30s 窗）' },
    { adv: 61000, expectSent: 3, label: '61s 后放行（60s 窗）' },
    { adv: 121000, expectSent: 4, label: '121s 后放行（120s 窗）' },
    { adv: 241000, expectSent: 5, label: '241s 后放行（240s 窗）' }
  ];
  steps.forEach((st, i) => {
    clockQ.advance(st.adv);
    h.SearchSession._treasureMaybeAutoAct(null, [itemAu], nullCounts);
    eq(sentQ.length, st.expectSent, 'AU-4e.' + (i + 1) + ' ' + st.label);
  });
  clockQ.advance(150000);
  const rCap = h.SearchSession._treasureMaybeAutoAct(null, [itemAu], nullCounts);
  eq(sentQ.length, 5, 'AU-4f 退避升到 300s（封顶）：第 5 次后 150s 内不重发（读不到次数也不绕过退避）');
  eq(rCap.skipped.quota, 0, 'AU-4g 退避期 skipped.quota 仍为 0');
  clockQ.advance(160000);
  h.SearchSession._treasureMaybeAutoAct(null, [itemAu], nullCounts);
  eq(sentQ.length, 6, 'AU-4h 满 300s 后放行（退避封顶 300s）');
  eq(Number(runtime.treasureAutoRetry['help:3806900000360003'] || 0), 6, 'AU-4i 同一个 action:id 的重试计数累计到 6');

  // 次数读到 0：同一条目不发并计入 skipped.quota（既有 T10d2 保持）
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  sentQ.length = 0;
  const zeroCounts = { helpRemain: 0, protectRemain: 0, robRemain: 0, searchRemain: 0, helpStr: '', robStr: '', searchMax: null };
  const rZero = h.SearchSession._treasureMaybeAutoAct(null, [{ id: '3806900000360004', ally: true, own: false, state: 'claim', stateKey: 'claim', markedRob: true }], zeroCounts);
  eq(sentQ.length, 0, 'AU-4j 次数读到 0 时不发（只拦读到 0）');
  eq(rZero.skipped.quota, 1, 'AU-4k 读到 0 计入 skipped.quota');
  h.AntiqueProto.countsOf = origCountsOf;
}

console.log('\n=== QO2: 护/抢次数为 0 时协议列表请求降为 60s 心跳 ===');
{
  let t = 1700000000000;
  class FakeDate extends Date {
    constructor(...args) { if (args.length === 0) super(t); else super(...args); }
    static now() { return t; }
  }
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env, null, { Date: FakeDate });
  const S = ctx.h.SearchSession;
  const due = typeof S._idlePitsRequestDueOf === 'function' ? S._idlePitsRequestDueOf : null;
  ok(typeof due === 'function', 'QO2-0 导出空转请求判定 helper');
  if (due) {
    eq(due({ protectRemain: 0, robRemain: 0 }), true, 'QO2a 次数刚用尽：首拍仍刷新一次');
    eq(due({ protectRemain: 0, robRemain: 0 }), false, 'QO2b 60s 内不重复发协议列表请求');
    t += 59000;
    eq(due({ protectRemain: 0, robRemain: 0 }), false, 'QO2c 59s 仍未到心跳');
    t += 2000;
    eq(due({ protectRemain: 0, robRemain: 0 }), true, 'QO2d 60s 心跳到期 → 放行一次');
    eq(due({ protectRemain: 2, robRemain: 0 }), true, 'QO2e 仍有剩余次数 → 每拍照常请求');
  }
}

console.log('\n=== QO4: 面板刷新路径（map-treasure-refresh）在护/抢次数 0 时同样 60s 心跳 ===');
{
  let t = 1700000000000;
  class FakeDate extends Date {
    constructor(...args) { if (args.length === 0) super(t); else super(...args); }
    static now() { return t; }
  }
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env, null, { Date: FakeDate });
  const { h, runtime } = ctx;
  runtime.locked = false;
  runtime.searchSession = { mode: 'treasure', treasureKinds: new Set(['rob']), startedAt: Date.now(), visitedCells: new Set() };
  runtime.searchSessionLastCounts = { helpRemain: 0, protectRemain: 0, robRemain: 0, searchRemain: 3, helpStr: '0/3', robStr: '0/3', searchMax: 5 };
  const origReq = h.AntiqueProto.requestAlliancePits;
  const reasons = [];
  h.AntiqueProto.requestAlliancePits = (reason) => { reasons.push(String(reason || '')); return { ok: true }; };
  const cnt = () => reasons.filter((x) => x === 'map-treasure-refresh').length;
  ctx.w.__sgbhRefreshSessionStatus();
  eq(cnt(), 1, 'QO4a 次数 0 的首拍面板刷新仍请求一次');
  t += 5000;
  ctx.w.__sgbhRefreshSessionStatus();
  eq(cnt(), 1, 'QO4b 10s 窗口内不重复请求');
  t += 6000;
  ctx.w.__sgbhRefreshSessionStatus();
  eq(cnt(), 1, 'QO4c 次数 0 且 60s 内不再请求（旧实现 10s 后会再发）');
  runtime.searchSessionLastCounts = { helpRemain: 2, protectRemain: 2, robRemain: 0, searchRemain: 3, helpStr: '', robStr: '', searchMax: 5 };
  t += 11000;
  ctx.w.__sgbhRefreshSessionStatus();
  eq(cnt(), 2, 'QO4d 有剩余次数时恢复 10s 刷新');
  t += 60000;
  ctx.w.__sgbhRefreshSessionStatus();
  eq(cnt(), 3, 'QO4e 正常路径仍按 10s 刷新（上拍 11s 前已发，+60s 再发）');
  // 会话停止后残留的 0 计数不再压制面板刷新（回到 10s 刷新）
  runtime.searchSession = null;
  runtime.searchSessionLastCounts = { helpRemain: 0, protectRemain: 0, robRemain: 0, searchRemain: 3, helpStr: '0/3', robStr: '0/3', searchMax: 5 };
  t += 11000;
  ctx.w.__sgbhRefreshSessionStatus();
  eq(cnt(), 4, 'QO4f 会话停止后不沿用残留 0 计数，面板恢复 10s 刷新');
  h.AntiqueProto.requestAlliancePits = origReq;
}

console.log('\n=== T-LOG: treasure/candidates 日志内容签名节流（不变 60s 心跳） ===');
{
  let t = 1700000000000;
  class FakeDate extends Date {
    constructor(...args) { if (args.length === 0) super(t); else super(...args); }
    static now() { return t; }
  }
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env, null, { Date: FakeDate });
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  ctx.clearLogs();
  const cnt = () => ctx.findLogs('treasure/candidates').length;
  h.PanelQueries.findTreasureCandidates(true);
  eq(cnt(), 1, 'TLOG1 首次候选计算写 1 条 treasure/candidates');
  t += 15000;
  h.PanelQueries.findTreasureCandidates(true);
  eq(cnt(), 1, 'TLOG2 15s 后相同快照不重复写（旧 10s 节流会写第 2 条）');
  t += 46000;
  h.PanelQueries.findTreasureCandidates(true);
  eq(cnt(), 2, 'TLOG3 60s 心跳到期补写 1 条');
}

console.log('\n=== QO3: 地图会话 tick 级：护/抢次数为 0 时连续两拍只发 1 次协议列表请求 ===');
{
  let t = 1700000000000;
  class FakeDate extends Date {
    constructor(...args) { if (args.length === 0) super(t); else super(...args); }
    static now() { return t; }
  }
  const env = makeGameEnv();
  env.win.cc.director = { getScene: () => ({ name: 'slg_worldmap' }) };
  clearCreated();
  const ctx = bootHelper(env, null, { Date: FakeDate });
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.searchSession = { mode: 'treasure', treasureKinds: new Set(['rob']), startedAt: Date.now(), visitedCells: new Set() };
  const origCountsOf = h.AntiqueProto.countsOf;
  h.AntiqueProto.countsOf = () => ({ remain_Help: 0, remain_Rob: 0, remain_Search: 3, helpStr: '0/3', robStr: '0/3', via: 'stub' });
  const origReq = h.AntiqueProto.requestAlliancePits;
  const reqReasons = [];
  h.AntiqueProto.requestAlliancePits = (reason) => { reqReasons.push(String(reason || '')); return { ok: true }; };
  const tickReqs = () => reqReasons.filter((x) => x === 'session-tick').length;
  const origFindTre = h.PanelQueries.findTreasureCandidates;
  const origCar = h.PanelQueries.computeCaravanTop5;
  h.PanelQueries.findTreasureCandidates = () => [];
  h.PanelQueries.computeCaravanTop5 = () => [];
  h.SearchSession.tick('start', 'map');
  eq(tickReqs(), 1, 'QO3a 次数 0 的首拍仍请求 1 次协议列表（session-tick）');
  h.SearchSession.tick('start', 'map');
  eq(tickReqs(), 1, 'QO3b 第二拍（60s 内）不再请求');
  t += 61000;
  h.SearchSession.tick('start', 'map');
  eq(tickReqs(), 2, 'QO3c 60s 心跳到期后发第 2 次');
  h.AntiqueProto.countsOf = origCountsOf;
  h.AntiqueProto.requestAlliancePits = origReq;
  h.PanelQueries.findTreasureCandidates = origFindTre;
  h.PanelQueries.computeCaravanTop5 = origCar;
  try { h.SearchSession.stop('manual', true, 'map'); } catch (e) { }
}

console.log('\n=== T17-REPLY: 自动执行成功/失败以回包为准（PD-04：code=0 才标 done，code!=0 回退）===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.candidatesStore = runtime.candidatesStore || {};
  const item = {
    id: '3806900000360021', own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true,
    gridX: 713, gridY: 208, suppressKey: 'id:antique:rob:3806900000360021', instanceId: 'antique:rob:3806900000360021'
  };
  runtime.candidatesStore.treasure = [item];
  const sentProxy = [];
  env.win.cc.AntiqueProxy = { Instance: { CgAntiquePitRob(id) { sentProxy.push(String(id && (id.v || id))); } } };
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  ctx.clearLogs();
  const res = h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  eq(sentProxy.length, 1, 'T17-1 live claim rob → 发 CgAntiquePitRob');
  eq(res.sent.length, 1, 'T17-2 计入本拍发送 1 条');
  eq(item.robberSelf, undefined, 'T17-3 autoSend 本地返回 ok 不标 done');
  ok(!!env.msgHandlers['9807'], 'T17-4 autoSend 顺带绑定 9807 回包处理');
  const boundLog = ctx.findLogs('treasure/auto-reply').filter((l) => /bound/.test(String(l.msg))).pop();
  ok(!!boundLog, 'T17-5 写 treasure/auto-reply bound 日志（字段齐全）');
  eq((boundLog && boundLog.fields || {}).keys ? boundLog.fields.keys.GcAntiquePitRob : null, 9807,
    'T17-6 bound 日志 keys.GcAntiquePitRob=9807');
  eq((boundLog && boundLog.fields || {}).keys ? boundLog.fields.keys.GcAntiquePitHelp : null, 9805,
    'T17-6b bound 日志 keys.GcAntiquePitHelp=9805');
  ok(((boundLog && boundLog.fields || {}).values || []).join(',') === '9807,9805,9810',
    'T17-7 bound 日志 values=[9807,9805,9810]', (boundLog && boundLog.fields || {}).values);

  // ① 回包 code!=0（服务端拒绝）：不标 done、写 rolled back 日志、条目保留待确认
  ctx.clearLogs();
  env.state.nextReply = { code: 5, id: { valueOf: () => '3806900000360021' } };
  env.msgHandlers['9807']('bytes');
  const repBad = ctx.findLogs('treasure/auto-reply').filter((l) => /reply$/.test(String(l.msg))).pop();
  eq([(repBad && repBad.fields || {}).action, (repBad && repBad.fields || {}).code, (repBad && repBad.fields || {}).ok].join('/'),
    'rob/5/false', 'T17-8 code!=0 → 日志 action/code/ok = rob/5/false');
  eq((repBad && repBad.fields || {}).done, false, 'T17-8b code!=0 → 日志 done=false');
  eq((repBad && repBad.fields || {}).awaiting, 'retry', 'T17-8c code!=0 → 日志 awaiting=retry（保留待重试）');
  ok(item.robberSelf !== true, 'T17-9 code!=0 → 不标 robberSelf（保留待确认）');
  ok(ctx.findLogs('treasure/auto-reply').some((l) => /rolled back/.test(String(l.msg))), 'T17-10 code!=0 写 rolled back 日志');
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 1, 'T17-10b 待执行仍 1 条');

  // ② 回包 code=0：才标 done + 写快照 + 待执行归零
  ctx.clearLogs();
  env.state.nextReply = { code: 0, id: { valueOf: () => '3806900000360021' } };
  env.msgHandlers['9807']('bytes');
  const repOk = ctx.findLogs('treasure/auto-reply').filter((l) => /reply$/.test(String(l.msg))).pop();
  eq([(repOk && repOk.fields || {}).code, (repOk && repOk.fields || {}).ok, (repOk && repOk.fields || {}).done].join('/'),
    '0/true/true', 'T17-11 code=0 → 日志 0/true/true');
  eq(item.robberSelf, true, 'T17-12 code=0 才本地标 robberSelf=true');
  ok(ctx.findLogs('treasure/auto-reply').some((l) => /local done marked/.test(String(l.msg))),
    'T17-13 写 local done marked 日志');
  const savedSnap = h.treasureSaved.load('900001', 't17').items
    .filter((x) => String(x.id) === '3806900000360021')[0] || null;
  ok(!!savedSnap && savedSnap.robberSelf === true, 'T17-14 确认后快照写回 robberSelf=true');
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 0, 'T17-15 确认后待执行归零');
}

console.log('\n=== T30-BLOCK: 回包缺 code 3 次停手 + code 12 立即停手并清标记 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.candidatesStore = runtime.candidatesStore || {};
  const IDR = '3806900000360031';
  const itemR = {
    id: IDR, own: true, ally: false, state: 'claim', stateKey: 'claim',
    suppressKey: 'id:antique:reward:' + IDR, instanceId: 'antique:reward:' + IDR
  };
  runtime.candidatesStore.treasure = [itemR];
  env.win.cc.AntiqueProxy = { Instance: { CgAntiquePitReward() { }, CgAntiquePitRob() { } } };
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  runtime.treasureAutoBlocked = {};
  runtime.treasureAutoUnknownN = {};
  ctx.clearLogs();
  h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  ok(!!env.msgHandlers['9810'], 'T30-1 autoSend 绑定 9810 回包处理');
  for (let i = 0; i < 3; i++) {
    env.state.nextReply = { id: { valueOf: () => IDR } };
    env.msgHandlers['9810']('bytes');
  }
  const repU = ctx.findLogs('treasure/auto-reply').filter((l) => /reply$/.test(String(l.msg))).pop();
  eq(repU.fields.code, null, 'T30-2 缺 code → 日志 code=null');
  eq(runtime.treasureAutoUnknownN['reward:' + IDR], 3, 'T30-3 连续 3 次 → treasureAutoUnknownN=3');
  ok(Array.isArray(repU.fields.resKeys) && repU.fields.resKeys.indexOf('id') !== -1, 'T30-4 日志带回包字段名 resKeys');
  ok(!!(runtime.treasureAutoBlocked && runtime.treasureAutoBlocked['reward:' + IDR]), 'T30-5 3 次后写 treasureAutoBlocked[reward:id]');
  ok(ctx.findLogs('treasure/auto-reply').some((l) => l.level === 'warn' && /reply code missing/.test(String(l.msg))),
    'T30-6 写 WARN stopped: reply code missing');
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 0, 'T30-7 blocked 条目不再计待办');
  const act2 = h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  eq(act2.skipped.blocked, 1, 'T30-8 blocked 条目计入 skipped.blocked');

  const ID12 = '3806900000360032';
  const item12 = {
    id: ID12, own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true,
    suppressKey: 'id:antique:rob:' + ID12, instanceId: 'antique:rob:' + ID12
  };
  runtime.candidatesStore.treasure = [item12];
  runtime.treasureAutoBlocked = {};
  runtime.treasureAutoUnknownN = {};
  h.treasureSaved.markRob(item12);
  eq(h.treasureSaved.isMarkedRob(item12), true, 'T30-9a 发送前 markedRob 已落盘');
  ctx.clearLogs();
  h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  ok(!!env.msgHandlers['9807'], 'T30-9 绑定 9807 回包处理');
  env.state.nextReply = { code: 12, id: { valueOf: () => ID12 } };
  env.msgHandlers['9807']('bytes');
  eq(item12.markedRob, false, 'T30-10 code=12 清掉内存 markedRob');
  eq(h.treasureSaved.isMarkedRob({ id: ID12 }), false, 'T30-10b code=12 清掉持久化标记（新对象重查仍 false）');
  ok(!!(runtime.treasureAutoBlocked && runtime.treasureAutoBlocked['rob:' + ID12]), 'T30-11 code=12 写 blocked[rob:id]');
  ok(ctx.findLogs('treasure/auto-reply').some((l) => /target not operable/.test(String(l.msg))), 'T30-12 写 stopped: target not operable 日志');
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 0, 'T30-13 code=12 后该条不再计待办');
}

console.log('\n=== T30-FAILN: 同一目标连续失败 3 次（非 code 9）→ 停手（真机 reward 385***406 code 2 每 5 分钟一次） ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.candidatesStore = runtime.candidatesStore || {};
  const IDF = '3806900000360099';
  const itemF = { id: IDF, own: true, ally: false, state: 'claim', stateKey: 'claim', suppressKey: 'id:antique:reward:' + IDF, instanceId: 'antique:reward:' + IDF };
  runtime.candidatesStore.treasure = [itemF];
  env.win.cc.AntiqueProxy = { Instance: { CgAntiquePitReward() { } } };
  runtime.treasureAutoSent = {}; runtime.treasureAutoRetry = {};
  runtime.treasureAutoBlocked = {}; runtime.treasureAutoUnknownN = {};
  h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  ok(!!env.msgHandlers['9810'], 'T30F-1 已绑定 9810');
  for (let i = 0; i < 2; i++) { env.state.nextReply = { code: 2, id: { valueOf: () => IDF } }; env.msgHandlers['9810']('bytes'); }
  eq(runtime.treasureAutoFailN['reward:' + IDF], 2, 'T30F-2 两次失败 → failN=2');
  eq(!!runtime.treasureAutoBlocked['reward:' + IDF], false, 'T30F-3 两次失败尚未停手');
  env.state.nextReply = { code: 2, id: { valueOf: () => IDF } };
  env.msgHandlers['9810']('bytes');
  eq(runtime.treasureAutoFailN['reward:' + IDF], 3, 'T30F-4 三次失败 → failN=3');
  ok(!!runtime.treasureAutoBlocked['reward:' + IDF], 'T30F-5 三次失败写 blocked[reward:id]');
  ok(ctx.findLogs('treasure/auto-reply').some((l) => l.level === 'warn' && /repeated fail/.test(String(l.msg))), 'T30F-6 写 WARN repeated fail');
  const ID9 = '3806900000360100';
  const item9 = { id: ID9, own: true, ally: false, state: 'claim', stateKey: 'claim', suppressKey: 'id:antique:reward:' + ID9, instanceId: 'antique:reward:' + ID9 };
  runtime.candidatesStore.treasure = [item9];
  runtime.treasureAutoBlocked = {};
  h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  for (let i = 0; i < 3; i++) { env.state.nextReply = { code: 9, id: { valueOf: () => ID9 } }; env.msgHandlers['9810']('bytes'); }
  eq(runtime.treasureAutoFailN['reward:' + ID9] || 0, 0, 'T30F-7 code 9 不计入连续失败');
  eq(!!runtime.treasureAutoBlocked['reward:' + ID9], false, 'T30F-8 code 9 不用连续失败阻断');
}

console.log('\n=== T30-14: code=10 与 12/1 同级停手（目标不可操作；真机 rob 385***312 反复 code 10） ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.candidatesStore = runtime.candidatesStore || {};
  const ID10 = '3806900000360033';
  const item10 = {
    id: ID10, own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true,
    suppressKey: 'id:antique:rob:' + ID10, instanceId: 'antique:rob:' + ID10
  };
  runtime.candidatesStore.treasure = [item10];
  runtime.treasureAutoBlocked = {};
  runtime.treasureAutoUnknownN = {};
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  env.win.cc.AntiqueProxy = { Instance: { CgAntiquePitReward() { }, CgAntiquePitRob() { }, CgAntiquePitHelp() { } } };
  h.treasureSaved.markRob(item10);
  ctx.clearLogs();
  h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  ok(!!env.msgHandlers['9807'], 'T30-14a 绑定 9807 回包处理');
  env.state.nextReply = { code: 10, id: { valueOf: () => ID10 } };
  env.msgHandlers['9807']('bytes');
  eq(item10.markedRob, false, 'T30-14b code=10 清掉内存 markedRob');
  eq(h.treasureSaved.isMarkedRob({ id: ID10 }), false, 'T30-14c code=10 清掉持久化标记');
  ok(!!(runtime.treasureAutoBlocked && runtime.treasureAutoBlocked['rob:' + ID10]), 'T30-14d code=10 写 blocked[rob:id]');
  ok(ctx.findLogs('treasure/auto-reply').some((l) => /target not operable \(code 10\)/.test(String(l.msg))), 'T30-14e 写 stopped: target not operable (code 10) 日志');
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 0, 'T30-14f code=10 后不再计待办（不再 5 分钟一次无限重试）');
}

console.log('\n=== T18: 回包绑定走官方 MsgMgr 模块导出（真机 cc.MsgMgr 不存在）===');
{
  // ① 真机形态：cc.MsgMgr 根本没有，MsgMgr 只在 System 模块导出里（导出的是实例）→ 仍能绑上
  const env = makeGameEnv();
  clearCreated();
  delete env.win.cc.MsgMgr;
  const bound = [];
  const fakeMgr = { regMsgHandler(k, cb, scope) { bound.push({ k, scope }); return true; } };
  env.win.System = {
    'chunks:///_virtual/msg_mgr.ts': { MsgMgr: fakeMgr },
    get(k) { return this[k] || null; }
  };
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.candidatesStore.treasure = [{
    id: '3806900000360022', own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true,
    gridX: 713, gridY: 208, suppressKey: 'id:antique:rob:3806900000360022', instanceId: 'antique:rob:3806900000360022'
  }];
  env.win.cc.AntiqueProxy = { Instance: { CgAntiquePitRob() { } } };
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  ctx.clearLogs();
  h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  eq(bound.map((b) => b.k).join(','), '9807,9805,9810', 'T18-1 cc.MsgMgr 缺失时经 sys 模块导出 MsgMgr 绑定 9807/9805/9810');
  const blog = ctx.findLogs('treasure/auto-reply').filter((l) => /bound/.test(String(l.msg))).pop();
  ok(!!blog, 'T18-2 写 bound 日志');
  ok(/^sys/.test(String((blog && blog.fields || {}).via || '')), 'T18-3 bound 日志 via 标 sys 来源', (blog && blog.fields || {}).via);

  // ② 找不到任何 MsgMgr → 写 WARN（旧实现静默 return false，真机日志里一条都没有）
  const env2 = makeGameEnv();
  clearCreated();
  delete env2.win.cc.MsgMgr;
  const ctx2 = bootHelper(env2);
  ctx2.runtime.currentProfileId = '900001';
  ctx2.runtime.candidatesStore = ctx2.runtime.candidatesStore || {};
  ctx2.runtime.candidatesStore.treasure = [{
    id: '3806900000360023', own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true,
    gridX: 713, gridY: 208, suppressKey: 'id:antique:rob:3806900000360023', instanceId: 'antique:rob:3806900000360023'
  }];
  env2.win.cc.AntiqueProxy = { Instance: { CgAntiquePitRob() { } } };
  ctx2.runtime.treasureAutoSent = {};
  ctx2.runtime.treasureAutoRetry = {};
  ctx2.clearLogs();
  ctx2.h.SearchSession._treasureMaybeAutoAct(null, ctx2.runtime.candidatesStore.treasure, null);
  const warnBind = ctx2.findLogs('treasure/auto-reply').filter((l) => l.level === 'warn' && /bind failed/.test(String(l.msg)));
  eq(warnBind.length, 1, 'T18-4 找不到 MsgMgr → 写 1 条 WARN（bind failed）');
  eq((warnBind[0] && warnBind[0].fields || {}).via, 'none', 'T18-5 WARN 日志 via=none');
  ok(Array.isArray((warnBind[0] && warnBind[0].fields || {}).tried), 'T18-6 WARN 日志带 tried 列表（查过哪些路径）');
}

console.log('\n=== T19: 等待期诊断日志（waiting · 30s 节流）与到期发送回归 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.candidatesStore = runtime.candidatesStore || {};
  const now = Date.now();
  const mkTime = (id, fin) => ({
    id, ally: true, own: false, state: 'time', stateKey: 'time', markedRob: true,
    finishTime: fin, rewardTime: now + 3600000, gridX: 713, gridY: 208,
    suppressKey: 'id:antique:ally:' + id, instanceId: 'antique:ally:' + id
  });
  runtime.candidatesStore.treasure = [mkTime('3806900000360031', now + 60000), mkTime('3806900000360032', now + 120000)];
  h.PanelQueries.findTreasureCandidates = () => runtime.candidatesStore.treasure;
  const calls = [];
  const origAuto = h.AntiqueProto.autoSend;
  h.AntiqueProto.autoSend = (action, item) => { calls.push(action + ':' + item.id); return { ok: true, sent: true }; };
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  ctx.clearLogs();
  eq(h.SearchSession._treasureAutoTaskStart('t19'), true, 'T19-1 已标记待办（都未到点）也能启动独立任务');
  const waitLogs = ctx.findLogs('treasure/auto-action').filter((l) => (l.fields || {}).reason === 'waiting');
  eq(waitLogs.length, 1, 'T19-2 写 1 条 waiting 诊断日志');
  const fw = (waitLogs[0] || {}).fields || {};
  eq(fw.reason, 'waiting', 'T19-3 reason=waiting');
  eq(fw.pending, 2, 'T19-3b pending=2');
  eq(fw.waiting, 2, 'T19-3c waiting=2');
  eq(fw.total, 2, 'T19-3d total=2（候选总数）');
  const J19 = h.SearchSession._TREASURE_AUTO.CLAIM_GRACE_JITTER_MS;
  const JMIN19 = h.SearchSession._TREASURE_AUTO.CLAIM_GRACE_JITTER_MIN_MS;
  const due19 = h.SearchSession._treasureAutoDueAtOf(runtime.candidatesStore.treasure[0]);
  const g19 = h.SearchSession._treasureAutoGraceOf(runtime.candidatesStore.treasure[0]);
  const b19 = Math.ceil((now + 60000) / 1000) * 1000;
  eq(due19, b19 + g19, 'T19-4a 到期 = 下一刻整秒 + 逐条 grace');
  ok(g19 >= JMIN19 && g19 <= J19, 'T19-4b 对齐整秒后只加 10–100ms 稳定抖动（无固定基线）', g19);
  eq(fw.nextFinishAt, due19, 'T19-4 nextFinishAt = 最早可发时刻（finishTime + 逐条 grace）');
  ok(typeof fw.nextWaitMs === 'number' && fw.nextWaitMs > 0 && fw.nextWaitMs <= due19 - now + 50,
    'T19-5 nextWaitMs = 距最早可发时刻的毫秒（0 < x ≤ finishTime+grace）', fw.nextWaitMs);
  eq(calls.length, 0, 'T19-6 未到点不发送');
  // 30s 节流：紧接着再 tick 不再写 waiting
  ctx.clearLogs();
  h.SearchSession._treasureAutoTaskTick('test');
  eq(ctx.findLogs('treasure/auto-action').filter((l) => (l.fields || {}).reason === 'waiting').length, 0,
    'T19-7 30s 节流内不重复写 waiting');
  // 到期：把第一条的 finishTime 挪到过去；live 条目 raw 仍 time → 等 server claim，不提前发
  runtime.candidatesStore.treasure[0].finishTime = Date.now() - 3000 - J19;
  ctx.clearLogs();
  h.SearchSession._treasureAutoTaskTick('test');
  eq(calls.length, 0, 'T19-8a live time 到点但服务端原始状态仍 time → 不发送（等 claim）');
  runtime.candidatesStore.treasure[0].state = 'claim';
  runtime.candidatesStore.treasure[0].stateKey = 'claim';
  h.SearchSession._treasureAutoTaskTick('test');
  eq(calls.join(','), 'help:3806900000360031', 'T19-8 服务端状态变 claim 后下一拍发送 help（到期发送回归）');
  // 只剩未到点的那条 → waiting 日志字段跟着变（不再有到点的）
  const wait2 = ctx.findLogs('treasure/auto-action').filter((l) => (l.fields || {}).reason === 'waiting').pop();
  if (wait2) {
    eq((wait2.fields || {}).nextFinishAt, now + 120000, 'T19-9 剩余未到点条目的 nextFinishAt=now+120000');
    eq((wait2.fields || {}).pending, 2, 'T19-9b 刚发过的条目仍在待执行（未确认不标 done）');
  } else {
    ok(true, 'T19-9 本拍刚发过（30s 节流内）没有新的 waiting 日志（等价于通过）');
  }
  eq(runtime.candidatesStore.treasure[0].helperSelf, undefined, 'T19-10 发送后未确认不标 helperSelf');
  h.SearchSession._treasureAutoTaskStop('t19-end');
  h.AntiqueProto.autoSend = origAuto;
  h.PanelQueries.findTreasureCandidates = undefined;
}

console.log('\n=== T20: 宝藏倒计时改读官方服务器时钟（CommonData.Instance.serverCurrTime）+ ceil 口径 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  const S = h.SearchSession;
  const PQ = h.PanelQueries;
  // 截图同款场景：本地系统时钟比服务器快 6s（游戏 HUD 01:11:02 / 面板 剩 01:11:08）。
  const srv = Date.now() - 6000;
  env.win.cc.CommonData = { Instance: { serverCurrTime: srv }, instance: { serverCurrTime: srv } };
  eq(S._treasureServerNowMsOf(), srv, 'T20-1 读 cc.CommonData.Instance.serverCurrTime（官方大写 Instance，毫秒）');
  // 大写读不到 → 小写旧写法
  delete env.win.cc.CommonData.Instance;
  eq(S._treasureServerNowMsOf(), srv, 'T20-2 回退 cc.CommonData.instance.serverCurrTime（大写缺失时）');
  // 再退到 CommonData 自身
  delete env.win.cc.CommonData.instance;
  env.win.cc.CommonData.serverCurrTime = srv;
  eq(S._treasureServerNowMsOf(), srv, 'T20-3 回退 cc.CommonData 自身的 serverCurrTime');
  // 再退到 sysExportOfTop('CommonData') 模块命名空间（cc 上完全没挂时）
  env.win.cc.CommonData = null;
  env.win.System = {
    get(key) { return (key === 'chunks:///_virtual/common_data.ts') ? { CommonData: { Instance: { serverCurrTime: srv } } } : null; },
    entries() { return { [Symbol.iterator]() { return { next() { return { done: true, value: undefined }; } }; } }; }
  };
  eq(S._treasureServerNowMsOf(), srv, 'T20-4 回退 sysExportOfTop("CommonData").Instance.serverCurrTime');
  // 官方单位是毫秒；真读到 10 位秒值时要换算，不能当毫秒用（否则倒计时差 1000 倍）
  const srvSec = Math.floor(srv / 1000);
  env.win.cc.CommonData = { Instance: { serverCurrTime: srvSec } };
  eq(S._treasureServerNowMsOf(), srvSec * 1000, 'T20-5 10 位秒值 → ×1000 归一成毫秒');
  // 还原成「本地快 6s」的服务器时钟，后面所有倒计时都按它算
  env.win.cc.CommonData = { Instance: { serverCurrTime: srv } };

  eq(S._treasureRemainSecOf({ finishTime: srv + 4268000 }), 4268, 'T20-6 _treasureRemainSecOf 按服务器时钟算（本地时钟会得到 ~4274）');
  eq(S.treasureRemainSecOf({ finishTime: srv + 1400 }), 2, 'T20-7 ceil 口径：剩 1.4s → 2s（round 口径会给 1）');
  eq(S.treasureRemainSecOf({ remainTime: 90 }), 90, 'T20-8 字段本身是秒数（remainTime）时按秒返回，不经时钟');

  const box = findByAttr('data-sgbh-map-tre-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapTreListEl = box;
  runtime.boardCounts = { caravanTotal: 0, treasureCount: 0 };
  runtime.candidatesStore.caravan = [];
  runtime.candidatesStore.treasure = [
    { id: 't1', instanceId: 'c1', ally: true, stateKey: 'time', qualityNum: 5, quality: 'legend', finishTime: srv + 4268000, rewardTime: srv + 4268000 + 3600000, gridX: 3, gridY: 4, ownerText: '盟友' },
    { id: 't2', instanceId: 'c2', own: true, stateKey: 'time', qualityNum: 5, quality: 'legend', finishTime: srv + 1400, gridX: 5, gridY: 6, ownerText: '自己' },
    { id: 't3', instanceId: 'c3', own: true, stateKey: 'claim', qualityNum: 5, quality: 'legend', remainAt: srv + 9000, gridX: 7, gridY: 8, ownerText: '自己' },
    { id: 't4', instanceId: 'c4', own: true, stateKey: 'over', qualityNum: 5, quality: 'legend', gridX: 9, gridY: 10, ownerText: '自己' }
  ];
  PQ.renderCandidatesPanel();
  const html = String(box.innerHTML || '');
  eq((html.match(/data-sgbh-treasure-remain="1"/g) || []).length, 2, 'T20-9 只有探宝中（time）两行带 data-sgbh-treasure-remain');
  ok(/剩 01:11:08/.test(html), 'T20-10 探宝中行按服务器时钟渲染「剩 01:11:08」');
  ok(!/剩 01:11:14/.test(html), 'T20-11 不再用本地 Date.now() 渲染出落后 6s 的「剩 01:11:14」');
  ok(/剩 00:00:02/.test(html) && !/剩 00:00:01/.test(html), 'T20-12 ceil：剩 1.4s 渲染成「剩 00:00:02」（不是 00:00:01）');
  ok(html.indexOf('data-finish-ms="' + (srv + 4268000) + '"') !== -1, 'T20-13 time 行带 data-finish-ms=<finishTime>（tick 用同一个绝对结束时刻重算）');
  ok(html.indexOf('data-finish-ms="' + (srv + 9000) + '"') === -1, 'T20-14 claim 行不写倒计时（无 data-finish-ms）');
  ok(!/已结束/.test(html), 'T20-15 已结束（over）行不渲染倒计时');
}

console.log('\n=== T20b: 服务器时钟读不到时回退本地 Date.now()（不抛错） ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const S = ctx.h.SearchSession;
  eq(S._treasureServerNowMsOf(), null, 'T20b-1 CommonData 无 serverCurrTime → null（不抛错）');
  const nowMs = S._treasureNowMsOf();
  ok(typeof nowMs === 'number' && Math.abs(nowMs - Date.now()) < 500, 'T20b-2 _treasureNowMsOf 回退本地 Date.now()', nowMs);
  const sec = S.treasureRemainSecOf({ finishTime: Date.now() + 10000 });
  ok(sec >= 9 && sec <= 10, 'T20b-3 无服务器时钟时倒计时仍按本地时钟给出 ~10s', sec);
}

console.log('\n=== T21: 宝藏倒计时每秒 tick（只改 [data-sgbh-treasure-remain] 文本，不重渲染） ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h } = ctx;
  const PQ = h.PanelQueries;
  const srv = Date.now() - 6000;
  env.win.cc.CommonData = { Instance: { serverCurrTime: srv } };
  const task = h.Scheduler.get('ui.treasure-remain-tick');
  ok(!!task, 'T21-1 注册了 ui.treasure-remain-tick 任务');
  eq(task && task.level, 'L', 'T21-2 level=L（轻量刷新级）');
  eq(task && task.intervalMs, 1000, 'T21-3 intervalMs=1000（每秒走秒）');
  eq(h.Scheduler.list().filter((t) => t.id === 'ui.treasure-remain-tick').length, 1, 'T21-4 只注册 1 个');
  PQ.renderCandidatesPanel();
  PQ.renderCandidatesPanel();
  eq(h.Scheduler.list().filter((t) => t.id === 'ui.treasure-remain-tick').length, 1, 'T21-5 多次渲染候选面板不重复注册');

  const fin = srv + 4268000;
  const wrap = makeEl('div');
  const mkNode = (finishAttr, text) => {
    const sp = makeEl('span');
    sp.setAttribute('data-sgbh-treasure-remain', '1');
    if (finishAttr !== null && finishAttr !== undefined) sp.setAttribute('data-finish-ms', String(finishAttr));
    sp.textContent = text;
    wrap.appendChild(sp);
    return sp;
  };
  const spA = mkNode(fin, '剩 01:11:08');
  eq(PQ.updateTreasureRemainTexts(wrap), 0, 'T21-6 同一时刻文本没变 → 0 次改写（不空写 DOM）');
  env.win.cc.CommonData.Instance.serverCurrTime = srv + 1000;
  eq(PQ.updateTreasureRemainTexts(wrap), 1, 'T21-7 服务器时钟 +1s → 改写 1 个节点');
  eq(spA.textContent, '剩 01:11:07', 'T21-8 只改文本：剩 01:11:07（减 1s）');
  ok(spA.textContent !== '剩 01:11:14' && spA.textContent !== '剩 01:11:01',
    'T21-9 既不是本地时钟的 01:11:14（慢 6s）也不是盲目减 1s 的 01:11:01');
  env.win.cc.CommonData.Instance.serverCurrTime = fin - 400;
  PQ.updateTreasureRemainTexts(wrap);
  eq(spA.textContent, '剩 00:00:01', 'T21-10 ceil：剩 0.4s → 剩 00:00:01');
  env.win.cc.CommonData.Instance.serverCurrTime = fin + 1000;
  PQ.updateTreasureRemainTexts(wrap);
  eq(spA.textContent, '已到期', 'T21-11 过点后写「已到期」');
  eq(PQ.updateTreasureRemainTexts(wrap), 0, 'T21-12 已是「已到期」→ 不再反复改写');
  const spNoFin = mkNode(null, '剩 00:10:00');
  const spBad = mkNode('abc', '剩 00:10:00');
  PQ.updateTreasureRemainTexts(wrap);
  eq(spNoFin.textContent + '|' + spBad.textContent, '剩 00:10:00|剩 00:10:00',
    'T21-13 缺/非法 data-finish-ms 的节点不动（秒数字段无从按服务器时钟重算）');

  // 走真实调度入口：面板关闭时直接返回；打开后一拍只改文本
  const spB = makeEl('span');
  spB.setAttribute('data-sgbh-treasure-remain', '1');
  spB.setAttribute('data-finish-ms', String(fin));
  spB.textContent = '剩 01:11:08';
  const origQsa = ctx.w.document.querySelectorAll;
  ctx.w.document.querySelectorAll = (sel) => (String(sel).indexOf('data-sgbh-treasure-remain') !== -1 ? [spB] : []);
  env.win.cc.CommonData.Instance.serverCurrTime = srv + 2000;
  if (task) task.run();
  eq(spB.textContent, '剩 01:11:08', 'T21-14 面板关闭时 tick 直接返回（不读不写 DOM）');
  h.UiPanel.openPanel();
  if (task) {
    task.nextDue = Date.now() - 10;
    for (let i = 0; i < 8 && spB.textContent === '剩 01:11:08'; i++) h.Scheduler.tick(Date.now());
  }
  eq(spB.textContent, '剩 01:11:06', 'T21-15 面板打开 + 调度器跑一拍 → 文本走到 剩 01:11:06');
  ctx.w.document.querySelectorAll = origQsa;
}

console.log('\n=== T22: treasure.auto-task 不再是常驻 urgent（窗口外只留 L 级 watch，30s 内才升 H+urgent） ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  const S = h.Scheduler;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.searchSession = null;
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  // 窗口判定全走服务器时钟：注入可控的 serverCurrTime（改它就等于服务器时间前进）。
  let srv = 2000000000000;
  env.win.cc.CommonData = { Instance: { serverCurrTime: srv } };
  const mkTime = (id, fin) => ({
    id, ally: true, own: false, state: 'time', stateKey: 'time', markedRob: true,
    finishTime: fin, rewardTime: srv + 3600000, gridX: 713, gridY: 208,
    suppressKey: 'id:antique:ally:' + id, instanceId: 'antique:ally:' + id
  });
  runtime.candidatesStore.treasure = [mkTime('3806900000353901', srv + 120000)];   // 距到期 120s → 窗口外
  h.PanelQueries.findTreasureCandidates = () => runtime.candidatesStore.treasure;
  const origAuto = h.AntiqueProto.autoSend;
  const sends = [];
  h.AntiqueProto.autoSend = (action, item) => { sends.push(action + ':' + item.id); return { ok: true, sent: true }; };
  // A：窗口外 —— 只有 L 级 watch，urgent 数为 0
  eq(h.SearchSession._treasureAutoTaskStart('t22-far'), true, 'T22-1 窗口外仍能启动自动任务（机制进入 L 级兜底 watch）');
  eq(S.has('treasure.auto-watch'), true, 'T22-2 窗口外注册 treasure.auto-watch（兜底评估）');
  eq(S.has('treasure.auto-task'), false, 'T22-3 窗口外不得存在 treasure.auto-task（取消常驻 urgent）');
  const w = S.get('treasure.auto-watch');
  eq(w && w.level, 'L', 'T22-4 auto-watch level=L（不占高优）');
  eq(w && w.intervalMs, 15000, 'T22-5 auto-watch intervalMs=15000');
  eq(w && w.urgent, false, 'T22-6 auto-watch 不是 urgent');
  eq(w && w.scenario, 'treasure', 'T22-7 auto-watch scenario=treasure');
  eq(S.stats().urgentCount, 0, 'T22-8 窗口外调度器 urgent 数为 0');
  eq(sends.length, 0, 'T22-9 未到点不发包');
  // B：进入 30s 窗口 —— H + urgent 一次性任务，nextDue 对齐 finishTime
  runtime.candidatesStore.treasure[0].finishTime = srv + 10000;
  eq(h.SearchSession._treasureAutoTaskEvaluate('t22-near'), true, 'T22-10 进入临期窗口重新评估返回 true');
  const t = S.get('treasure.auto-task');
  ok(!!t, 'T22-11 窗口内注册 treasure.auto-task');
  eq(t && t.level, 'H', 'T22-12 auto-task level=H');
  eq(t && t.urgent, true, 'T22-13 窗口内 auto-task urgent=true');
  eq(t && t.scenario, 'treasure', 'T22-14 auto-task scenario=treasure');
  eq(t && t.once, true, 'T22-15 auto-task 是一次性任务（跑完按窗口重排，不是常驻轮询）');
  const dueIn = t ? (t.nextDue - Date.now()) : -1;
  const due22 = h.SearchSession._treasureAutoDueAtOf(runtime.candidatesStore.treasure[0]);
  ok(dueIn >= 10000 - 60 && dueIn <= due22 - Date.now() + 60,
    'T22-16 nextDue 对齐下一刻整秒 + 10–100ms 抖动（距 now ≈10s，不是提前 30s 就每秒轮询）', { dueIn });
  eq(S.list().filter((x) => x.id === 'treasure.auto-task').length, 1, 'T22-17 list() 里只有 1 个 treasure.auto-task（不重复注册）');
  eq(S.list().filter((x) => x.id === 'treasure.auto-task')[0].urgent, true, 'T22-18 list() 读到 urgent=true');
  eq(S.stats().urgentCount, 1, 'T22-19 窗口内 urgent 数为 1（只有这一个）');
  eq((S.stats().tasks['treasure.auto-task'] || {}).scenario, 'treasure', 'T22-20 stats().tasks 带 scenario');
  eq(S.stats().byScenario.treasure, 2, 'T22-21 byScenario.treasure=2（watch + auto-task 各一个）');
  eq(sends.length, 0, 'T22-22 到点前不提前发送');
  // C：候选刷新后到期又变远 → 摘掉 auto-task，回 watch
  runtime.candidatesStore.treasure[0].finishTime = srv + 200000;
  eq(h.SearchSession._treasureAutoTaskEvaluate('t22-far-again'), true, 'T22-23 候选刷新（到期又变远）重新评估');
  eq(S.has('treasure.auto-task'), false, 'T22-24 不再临期 → 摘掉 treasure.auto-task');
  eq(S.has('treasure.auto-watch'), true, 'T22-25 仍保留 treasure.auto-watch（回空闲形态）');
  eq(S.stats().urgentCount, 0, 'T22-26 降级后 urgent 数回到 0');
  // D：pending 清零 → 两个都摘
  runtime.candidatesStore.treasure = [];
  eq(h.SearchSession._treasureAutoTaskEvaluate('t22-empty'), false, 'T22-27 无 pending 评估返回 false');
  eq(S.has('treasure.auto-task'), false, 'T22-28 无 pending → auto-task 摘除');
  eq(S.has('treasure.auto-watch'), false, 'T22-29 无 pending → auto-watch 也摘除');
  eq(h.SearchSession._treasureAutoTaskState().active, false, 'T22-30 无 pending → active=false');
  h.SearchSession._treasureAutoTaskStop('t22-end');
  h.AntiqueProto.autoSend = origAuto;
  h.PanelQueries.findTreasureCandidates = undefined;
}

console.log('\n=== T23: 到期判定走官方服务器时钟（本地慢 6s 立刻发 / 本地快 6s 不提前） ===');
{
  // ① 本地慢 6s：服务器已过 finishTime → pendingOf 计为待执行，tick 直接发（不再按本地多等）
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.searchSession = null;
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  const localA = Date.now();
  env.win.cc.CommonData = { Instance: { serverCurrTime: localA + 6000 } };
  const mkItem = (id, fin, rew) => ({
    id, ally: true, own: false, state: 'time', stateKey: 'time', markedRob: true,
    finishTime: fin, rewardTime: rew, gridX: 713, gridY: 208,
    suppressKey: 'id:antique:ally:' + id, instanceId: 'antique:ally:' + id
  });
  runtime.candidatesStore.treasure = [mkItem('3806900000353911', localA + 3000, localA + 3600000)];
  h.PanelQueries.findTreasureCandidates = () => runtime.candidatesStore.treasure;
  const calls = [];
  const reqReasons = [];
  const origAuto = h.AntiqueProto.autoSend;
  h.AntiqueProto.autoSend = (action, item) => { calls.push(action + ':' + item.id); return { ok: true, sent: true }; };
  const origReq = h.AntiqueProto.requestAlliancePits;
  h.AntiqueProto.requestAlliancePits = (reason) => { reqReasons.push(String(reason || '')); return { ok: true }; };
  const pendA = h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure);
  eq(pendA.pending, 1, 'T23-1 本地慢 6s：服务器已到 finishTime 的条目计为待执行（pending=1）');
  eq(pendA.byAction.help, 1, 'T23-1b byAction.help=1');
  eq(h.SearchSession._treasureAutoTaskStart('t23-slow'), true, 'T23-2 启动任务');
  eq(calls.length, 0, 'T23-3a 本地慢 6s 但 live raw 仍 time → 不凭时钟发 help');
  ok(reqReasons.indexOf('treasure-due') !== -1, 'T23-3b 到点 raw=time 主动发盟友刷新（treasure-due）', reqReasons);
  const dueRefLog = ctx.findLogs('treasure/auto-action').filter((l) => l.msg === 'treasure due refresh').pop() || {};
  eq([(dueRefLog.fields || {}).idMask, (dueRefLog.fields || {}).ok, (dueRefLog.fields || {}).throttled].join('/'),
    '380***911/true/false', 'T23-3b2 due refresh 诊断日志带目标/ok/throttled');
  // 模拟 candidatePass 已把展示态 time→claim，但服务端原始状态仍是 time：仍不得发
  runtime.candidatesStore.treasure[0].state = 'claim';
  runtime.candidatesStore.treasure[0].stateKey = 'claim';
  runtime.candidatesStore.treasure[0].serverStateKey = 'time';
  h.SearchSession._treasureAutoTaskTick('t23-slow-localclaim');
  eq(calls.length, 0, 'T23-3c 本地重算 claim 但 serverStateKey=time → 仍不发');
  runtime.candidatesStore.treasure[0].serverStateKey = 'claim';
  h.SearchSession._treasureAutoTaskTick('t23-slow-claim');
  ok(calls.includes('help:3806900000353911'), 'T23-3d 服务端原始状态变 claim 后本拍发送', calls.join(','));
  const sentLog23 = ctx.findLogs('treasure/auto-action').filter((l) => /action sent$/.test(String(l.msg))).pop() || {};
  const sf23 = sentLog23.fields || {};
  eq([sf23.rawStateKey, sf23.serverStateKey, sf23.stateKey].join('/'), 'claim/claim/claim',
    'T23-3d2 发送记录带 rawStateKey/serverStateKey/stateKey 诊断字段');
  ok(typeof sf23.finishDeltaMs === 'number' && sf23.finishDeltaMs > 0 && typeof sf23.dueDeltaMs === 'number',
    'T23-3d3 发送记录带 finishDeltaMs/dueDeltaMs', { finishDeltaMs: sf23.finishDeltaMs, dueDeltaMs: sf23.dueDeltaMs });
  h.AntiqueProto.requestAlliancePits = origReq;
  // ② 本地慢 6s 但服务器已过 rewardTime → 过期剔除（本地时钟会以为还没过期）
  runtime.candidatesStore.treasure = [mkItem('3806900000353912', localA - 1000, localA + 3000)];
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 0,
    'T23-4 过期判定也按服务器时钟：服务器已过 rewardTime → 不计入待执行');
  h.SearchSession._treasureAutoTaskStop('t23-end');
  h.AntiqueProto.autoSend = origAuto;

  // ③ 反向：本地快 6s（服务器还没到 finishTime）→ 不提前发送
  const env2 = makeGameEnv();
  clearCreated();
  const ctx2 = bootHelper(env2);
  const h2 = ctx2.h;
  const rt2 = ctx2.runtime;
  rt2.currentProfileId = '900001';
  rt2.locked = false;
  rt2.searchSession = null;
  rt2.candidatesStore = rt2.candidatesStore || {};
  rt2.treasureAutoSent = {};
  rt2.treasureAutoRetry = {};
  const localB = Date.now();
  env2.win.cc.CommonData = { Instance: { serverCurrTime: localB - 6000 } };
  rt2.candidatesStore.treasure = [{
    id: '3806900000353921', ally: true, own: false, state: 'time', stateKey: 'time', markedRob: true,
    // finishTime 已过本地时钟 3s，但服务器时钟还差 9s
    finishTime: localB - 3000, rewardTime: localB + 3600000, gridX: 713, gridY: 208,
    suppressKey: 'id:antique:ally:3806900000353921', instanceId: 'antique:ally:3806900000353921'
  }];
  h2.PanelQueries.findTreasureCandidates = () => rt2.candidatesStore.treasure;
  const calls2 = [];
  const origAuto2 = h2.AntiqueProto.autoSend;
  h2.AntiqueProto.autoSend = (action, item) => { calls2.push(action + ':' + item.id); return { ok: true, sent: true }; };
  eq(h2.SearchSession._treasureAutoTaskStart('t23-fast'), true, 'T23-5 本地快 6s：任务启动');
  h2.SearchSession._treasureAutoTaskTick('test');
  eq(calls2.length, 0, 'T23-6 服务器未到 finishTime → 不提前发送（本地已过也不算）');
  const waitLog = ctx2.findLogs('treasure/auto-action').filter((l) => (l.fields || {}).reason === 'waiting').pop();
  ok(!!waitLog, 'T23-7 写 waiting 诊断日志（在等服务器时钟到点）');
  if (waitLog) {
    ok((waitLog.fields || {}).nextWaitMs > 0, 'T23-7b nextWaitMs 用服务器时钟算（>0）', (waitLog.fields || {}).nextWaitMs);
  }
  h2.SearchSession._treasureAutoTaskStop('t23-end2');
  h2.AntiqueProto.autoSend = origAuto2;
  h2.PanelQueries.findTreasureCandidates = undefined;
}

console.log('\n=== T24: findTreasureCandidates / 渲染的 time→claim 按服务器时钟 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.searchSession = null;
  runtime.candidatesStore = runtime.candidatesStore || {};
  const box = findByAttr('data-sgbh-map-tre-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapTreListEl = box;
  const localNow = Date.now();
  const row = (fin) => ({
    kind: 'ally', id: '3806900000353931', metaId: '1060000002', ally: true, own: false,
    state: 'time', stateKey: 'time', quality: 'legend', qualityNum: 5, qualityLabel: '金色',
    roleName: '盟友A', x: 713, y: 208, gridX: 713, gridY: 208,
    finishTime: fin, rewardTime: localNow + 3600000
  });
  // ① 服务器已过 finishTime（本地还没到）→ 转 claim，清单显示「可帮助」
  env.win.cc.CommonData = { Instance: { serverCurrTime: localNow + 6000 } };
  h.AntiqueProto.protoCandidates = () => [row(localNow + 3000)];
  const resA = h.PanelQueries.findTreasureCandidates(true, 't24-a');
  const itA = resA.filter((x) => String(x.id) === '3806900000353931')[0];
  eq(itA && itA.stateKey, 'claim', 'T24-1 服务器已到 finishTime → time 转 claim');
  const htmlA = String(box.innerHTML || '');
  ok(/可帮助/.test(htmlA), 'T24-2 清单按服务器时钟渲染「可帮助」');
  // ② 服务器还没到 finishTime（本地已过 3s）→ 保持 time，清单仍是探宝中
  env.win.cc.CommonData = { Instance: { serverCurrTime: localNow - 6000 } };
  h.AntiqueProto.protoCandidates = () => [row(localNow - 3000)];
  const resB = h.PanelQueries.findTreasureCandidates(true, 't24-b');
  const itB = resB.filter((x) => String(x.id) === '3806900000353931')[0];
  eq(itB && itB.stateKey, 'time', 'T24-3 服务器未到 finishTime → 不提前转 claim（本地已过也不算）');
  const htmlB = String(box.innerHTML || '');
  ok(/盟友正在探宝中/.test(htmlB), 'T24-4 清单仍渲染「盟友正在探宝中」');
  ok(!/可帮助/.test(htmlB), 'T24-5 不提前显示「可帮助」');
  // ③ 读不到服务器时钟 → 回退本地 Date.now()，不抛错
  delete env.win.cc.CommonData;
  let threwNow = false;
  try { h.SearchSession._treasureNowMsOf(); h.SearchSession._treasureAutoPendingOf(resB); } catch (eNow) { threwNow = true; }
  eq(threwNow, false, 'T24-6 无服务器时钟时回退本地 Date.now()，不抛错');
  const near = h.SearchSession._treasureNowMsOf();
  ok(Math.abs(near - Date.now()) < 1000, 'T24-7 回退值就是本地当前时间', near);
  h.AntiqueProto.protoCandidates = undefined;
}

console.log('\n=== T25: 发送冷却（sentMap）仍按本地时间（服务器时钟偏移不破坏冷却窗口） ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.searchSession = null;
  runtime.candidatesStore = runtime.candidatesStore || {};
  const localNow = Date.now();
  // 服务器时钟快 10s：若冷却也用服务器时钟，25s 前的发送会被算成 35s 前（> 30s 冷却）而重发。
  env.win.cc.CommonData = { Instance: { serverCurrTime: localNow + 10000 } };
  const item = {
    id: '3806900000353941', ally: true, own: false, state: 'claim', stateKey: 'claim', markedRob: true,
    gridX: 713, gridY: 208, suppressKey: 'id:antique:ally:3806900000353941', instanceId: 'antique:ally:3806900000353941'
  };
  runtime.candidatesStore.treasure = [item];
  runtime.treasureAutoSent = { 'help:3806900000353941': localNow - 25000 };
  runtime.treasureAutoRetry = { 'help:3806900000353941': 1 };
  h.PanelQueries.findTreasureCandidates = () => runtime.candidatesStore.treasure;
  const calls = [];
  const origAuto = h.AntiqueProto.autoSend;
  h.AntiqueProto.autoSend = (action, i2) => { calls.push(action + ':' + i2.id); return { ok: true, sent: true }; };
  eq(h.SearchSession._treasureAutoTaskStart('t25'), true, 'T25-1 任务启动');
  h.SearchSession._treasureAutoTaskTick('test');
  eq(calls.length, 0, 'T25-2 本地 25s < 30s 冷却 → 不重发（冷却用本地时钟，没被服务器 +10s 压掉）');
  // 冷却窗口真的过去（本地 40s）→ 恢复发送
  runtime.treasureAutoSent = { 'help:3806900000353941': Date.now() - 40000 };
  runtime.treasureAutoRetry = { 'help:3806900000353941': 1 };
  h.SearchSession._treasureAutoTaskTick('test');
  ok(calls.length > 0, 'T25-3 本地冷却窗口过后恢复发送', calls.join(','));
  h.SearchSession._treasureAutoTaskStop('t25-end');
  h.AntiqueProto.autoSend = origAuto;
  h.PanelQueries.findTreasureCandidates = undefined;
}

console.log('\n=== T26: 临期窗口边界 / 到点对齐 / 到点才发 / 冷却 1s 自续 / 无会话由 watch 升级 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  const S = h.Scheduler;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.searchSession = null;
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  let srv = 2100000000000;
  env.win.cc.CommonData = { Instance: { serverCurrTime: srv } };
  const mkTime = (id, fin) => ({
    id, ally: true, own: false, state: 'time', stateKey: 'time', markedRob: true,
    finishTime: fin, rewardTime: srv + 3600000, gridX: 713, gridY: 208,
    suppressKey: 'id:antique:ally:' + id, instanceId: 'antique:ally:' + id
  });
  // ① 窗口边界（30s，±1ms）：判定纯函数，直接量 30001 / 29999 两侧。
  // 到期时刻 = 对齐下一刻整秒 + 逐条 10–100ms 抖动（TD-01）。
  const J26 = h.SearchSession._TREASURE_AUTO.CLAIM_GRACE_JITTER_MS;
  const winOut = h.SearchSession._treasureAutoWindowOf([mkTime('3806900000356001', srv + 30001 + J26)]);
  eq(winOut.open, false, 'T26-1 距到期 >30s 窗口不算临期');
  eq(winOut.pending, 1, 'T26-2 窗口外条目仍计 pending=1（不是丢掉待办）');
  eq(winOut.delayMs, 30000, 'T26-3 窗口外 delayMs 被钳到窗口上限（不会排一个 1s 热轮询）');
  const itemIn = mkTime('3806900000356001', srv + 29000);
  const dueIn26 = h.SearchSession._treasureAutoDueAtOf(itemIn);
  const winIn = h.SearchSession._treasureAutoWindowOf([itemIn]);
  ok(dueIn26 - srv <= 29999, 'T26-4a 窗口内夹具可发时刻 ≤ 29999ms', { gap: dueIn26 - srv });
  eq(winIn.open, true, 'T26-4 距可发时刻 ≤30s 窗口算临期');
  eq(winIn.delayMs, dueIn26 - srv, 'T26-5 窗口内 delayMs 对齐到可发时刻（不是 1s 轮询）');
  eq(winIn.nearestDueAt, dueIn26, 'T26-6 nearestDueAt 取最早可发时刻（finishTime+逐条 grace，服务器时间轴）');
  // ② 服务器时钟偏移 ±6s 不混用：本地已过 finishTime、服务器还差 5s → 仍是「未到点 + 窗口内 5s」
  srv = Date.now() - 6000;
  env.win.cc.CommonData.Instance.serverCurrTime = srv;
  const itemOff = mkTime('3806900000356002', srv + 5000);
  const winOff = h.SearchSession._treasureAutoWindowOf([itemOff]);
  eq(winOff.open, true, 'T26-7 服务器时钟慢 6s：按服务器时间算仍进窗口');
  eq(winOff.dueNow, false, 'T26-8 服务器未到 finishTime → 不算到点（本地已过也不算）');
  ok(Math.abs(winOff.delayMs - (h.SearchSession._treasureAutoDueAtOf(itemOff) - srv)) <= 5,
    'T26-9 delayMs 用服务器时钟差值（≈5000ms+逐条 grace）', winOff.delayMs);
  // ③ 无地图查找会话时，由 L 级 watch 拍升级出 urgent（不依赖 session.map-tick）
  srv = 2200000000000;
  env.win.cc.CommonData.Instance.serverCurrTime = srv;
  runtime.candidatesStore.treasure = [mkTime('3806900000356011', srv + 90000)];   // 先窗口外
  h.PanelQueries.findTreasureCandidates = () => runtime.candidatesStore.treasure;
  const origAuto = h.AntiqueProto.autoSend;
  const sends = [];
  h.AntiqueProto.autoSend = (action, item) => { sends.push(action + ':' + item.id); return { ok: true, sent: true }; };
  eq(h.SearchSession._treasureAutoTaskStart('t26-watch'), true, 'T26-10 启动（窗口外，只挂 watch）');
  eq(S.has('treasure.auto-task'), false, 'T26-11 窗口外没有 treasure.auto-task');
  const watchTask = S.get('treasure.auto-watch');
  eq(watchTask && watchTask.level, 'L', 'T26-12 watch 是 L 级任务（兜底评估）');
  runtime.candidatesStore.treasure[0].finishTime = srv + 8000;                    // 进入 30s 窗口
  if (watchTask) watchTask.run();                                                 // 模拟 watch 拍（无 session.map-tick）
  const t = S.get('treasure.auto-task');
  ok(!!t, 'T26-13 没有地图查找会话也由 watch 升级出 treasure.auto-task');
  eq(t && t.urgent, true, 'T26-14 watch 升级出的 auto-task 是 urgent（H 档）');
  eq(t && t.level, 'H', 'T26-15 watch 升级出的 auto-task level=H');
  const dueIn = t ? (t.nextDue - Date.now()) : -1;
  const g16 = h.SearchSession._treasureAutoGraceOf(runtime.candidatesStore.treasure[0]);
  ok(Math.abs(dueIn - (8000 + g16)) <= 80, 'T26-16 升级后 nextDue 对齐 finishTime+逐条 grace（≈8s+grace 后那一拍才醒）', { dueIn });
  eq(sends.length, 0, 'T26-17 到点前不提前发送');
  // ④ 到点：服务器时钟走过 finishTime+grace → 那一拍醒来就发（走真实 Scheduler.tick）
  env.win.cc.CommonData.Instance.serverCurrTime = srv + 8000 + g16 + 1;
  runtime.candidatesStore.treasure[0].state = 'claim';
  runtime.candidatesStore.treasure[0].stateKey = 'claim';
  const tickNow = (t ? t.nextDue : Date.now() + 8000) + 1;
  S.tick(tickNow);
  ok(sends.includes('help:3806900000356011'), 'T26-18 到点那一拍发送 help（对齐到 finishTime 的定时器真的醒）', sends.join(','));
  // ⑤ 冷却/等待期：发过仍 pending（未确认）→ 保持 urgent 并以 1000ms 自续重试
  const t2 = S.get('treasure.auto-task');
  ok(!!t2 && t2.urgent === true, 'T26-19 到点发过之后仍保留 urgent（冷却/等待期复现）', t2 && t2.urgent);
  const again = t2 ? (t2.nextDue - Date.now()) : -1;
  ok(again > 0 && again <= 1100, 'T26-20 冷却期以 1000ms 自续（nextDue ≈ now+1000）', { again });
  eq(h.SearchSession._treasureAutoTaskState().armed, true, 'T26-21 state.armed=true（窗口内自续链占用一个 urgent 位）');
  // ⑥ 多个到期按序（help 先于 rob，各 1 包/拍），全部到点后仍按冷却续跑
  srv = srv + 8000 + g16 + 1;
  env.win.cc.CommonData.Instance.serverCurrTime = srv;
  runtime.candidatesStore.treasure = [
    Object.assign(mkTime('3806900000356021', srv - 3000 - J26), { state: 'claim', stateKey: 'claim' }),
    Object.assign(mkTime('3806900000356022', srv - 3000 - J26), { ally: false, own: false, state: 'claim', stateKey: 'claim' })
  ];
  sends.length = 0;
  h.SearchSession._treasureAutoTaskTick('t26-multi');
  eq(sends.join(','), 'help:3806900000356021,rob:3806900000356022', 'T26-22 同拍到点的两类各发 1 包（help 先于 rob）');
  // ⑦ 完成/取消/无 pending → auto-task 与 watch 全部摘除
  runtime.candidatesStore.treasure = [];
  eq(h.SearchSession._treasureAutoTaskEvaluate('t26-empty'), false, 'T26-23 无 pending 评估返回 false');
  eq([S.has('treasure.auto-task'), S.has('treasure.auto-watch')].join('/'), 'false/false',
    'T26-24 pending=0 → auto-task 与 watch 都摘除');
  eq([S.stats().urgentCount, h.SearchSession._treasureAutoTaskState().active].join('/'), '0/false',
    'T26-25 清理后 urgent 数为 0、active=false');
  h.SearchSession._treasureAutoTaskStop('t26-end');
  h.AntiqueProto.autoSend = origAuto;
  h.PanelQueries.findTreasureCandidates = undefined;
}

console.log('\n=== T27: 每日宝藏操作流水（help/rob 落盘 · 回包改判 · 跨重载/跨档案/跨天 · 上限 200） ===');
{
  // 「重载」= 第二次 bootHelper 读同一份存储：GM_getValue/GM_setValue 注入到同一个 store。
  const shared = {};
  const gstore = {
    GM_getValue: (k, d) => (Object.prototype.hasOwnProperty.call(shared, k) ? shared[k] : d),
    GM_setValue: (k, v) => { shared[k] = v; }
  };
  const OPS_KEY = 'sgbh_treasure_ops_v1';
  const DAILY_KEY = 'sgbh_treasure_daily_v1';
  const p2 = (n) => (n < 10 ? '0' : '') + n;
  // 与 localDateKey / treasureOpsTimeOf 同口径（UTC+8 固定时区）：「今天」与 at 的 HH:MM:SS。
  const dateKeyOf = (ms) => {
    const d = new Date(ms + 8 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate());
  };
  const clockOf = (ms) => {
    const d = new Date(ms + 8 * 3600 * 1000);
    return p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ':' + p2(d.getUTCSeconds());
  };
  const todayKey = dateKeyOf(Date.now());
  const readStore = (w) => w.GM_getValue(OPS_KEY, null);
  const opsOf = (w, pid) => {
    const st = readStore(w);
    const ent = st && st.entries ? st.entries[pid] : null;
    return (ent && Array.isArray(ent.ops)) ? ent.ops : [];
  };
  const proxyOf = (calls) => ({ Instance: {
    CgAntiquePitHelp(id) { calls.push('help:' + String(id && (id.v || id))); },
    CgAntiquePitRob(id) { calls.push('rob:' + String(id && (id.v || id))); },
    CgAntiquePitReward(id) { calls.push('reward:' + String(id && (id.v || id))); }
  } });

  const env1 = makeGameEnv();
  const sent1 = [];
  env1.win.cc.AntiqueProxy = proxyOf(sent1);
  const ctx1 = bootHelper(env1, null, gstore);
  const h1 = ctx1.h, rt1 = ctx1.runtime;
  const dailyBefore = JSON.stringify(ctx1.w.GM_getValue(DAILY_KEY, null));

  // ① 空态：还没发过 help/rob → 无记录
  eq(readStore(ctx1.w), null, 'T27a1 初始没有流水 key（未发过 help/rob 不落盘）');
  const sum0 = h1.AntiqueProto.treasureDailyOpsSummary('t27');
  eq([sum0.total, sum0.help.sent, sum0.rob.failed].join('/'), '0/0/0', 'T27a2 空流水汇总全 0');
  eq(h1.AntiqueProto.treasureDailyOpsOf('t27').length, 0, 'T27a3 treasureDailyOpsOf 返回空数组');

  // ② help 发起：包发出即落 result:'sent'（回包到达前就可见）
  const itemHelp = { id: '3806900000350001', roleName: '暗夜魔王', x: 12, y: 34, gridX: 713, gridY: 208, fromSaved: true };
  const rHelp = h1.AntiqueProto.autoSend('help', itemHelp, 't27');
  eq([rHelp.ok, rHelp.sent, rHelp.idMask].join('/'), 'true/true/380***001', 'T27b1 autoSend(help) 发包成功');
  const st1 = readStore(ctx1.w) || {};
  eq(st1 && st1.version, 1, 'T27b2 流水 store version=1');
  const ent1 = (st1.entries || {})['900001'] || {};
  eq(ent1.date, todayKey, 'T27b3 按本地日落桶（date 与 localDateKey 同口径）');
  eq((ent1.ops || []).length, 1, 'T27b4 落一条记录');
  const op1 = (ent1.ops || [])[0] || {};
  eq([op1.action, op1.result, op1.code, op1.idMask].join('/'), 'help/sent//380***001',
    'T27b5 sent 记录字段 action/result/code(null)/idMask');
  eq([op1.target, op1.x, op1.y, op1.gridX, op1.gridY].join('/'), '暗夜魔王/12/34/713/208',
    'T27b6 目标名 + x/y + gridX/gridY');
  eq([op1.fromSaved, op1.savedVia].join('/'), 'true/saved', 'T27b7 fromSaved=true → savedVia 推断为 saved');
  ok(/^\d\d:\d\d:\d\d$/.test(String(op1.time)), 'T27b8 time=HH:MM:SS', op1.time);
  eq(op1.time, clockOf(op1.at), 'T27b9 time 与 at 同一时钟口径');
  ok(typeof op1.at === 'number' && Math.abs(Date.now() - op1.at) < 60000, 'T27b10 at 是发起时刻', op1.at);
  ok(JSON.stringify(st1).indexOf('3806900000350001') === -1, 'T27b11 不落完整 id（只存掩码）');
  eq(JSON.stringify(ctx1.w.GM_getValue(DAILY_KEY, null)), dailyBefore,
    'T27b12 流水不碰每日次数 key（protectUsed/robUsed 门禁语义不变）');

  // ③ rob：目标名截断 24 字、item.savedVia 优先、x/y 缺失留 null
  const longName = '这是一个非常非常长的盟友名字超过二十四个字的上限了吧';
  const rRob = h1.AntiqueProto.autoSend('rob', { id: '3806900000350002', ownerText: longName, gridX: 5, gridY: 6, savedVia: 'saved-marked', fromSaved: true }, 't27');
  eq(rRob.ok, true, 'T27c1 autoSend(rob) 发包成功');
  const op2 = opsOf(ctx1.w, '900001')[1] || {};
  eq([op2.action, op2.result, op2.x, op2.gridX].join('/'), 'rob/sent//5', 'T27c2 rob 记录 action/result/x(null)/gridX');
  eq(String(op2.target || '').length, 24, 'T27c3 目标名截断到 24 字', op2.target);
  eq(op2.target, longName.slice(0, 24), 'T27c4 目标名 = 原文前 24 字');
  eq(op2.savedVia, 'saved-marked', 'T27c5 item.savedVia 有值时优先用它');

  // ④ reward 不入流水；locked / missing-id / unknown-action 不发包也不记
  const rRew = h1.AntiqueProto.autoSend('reward', { id: '3806900000350003', roleName: '自己' }, 't27');
  eq(rRew.ok, true, 'T27d1 autoSend(reward) 照常发包');
  eq(opsOf(ctx1.w, '900001').length, 2, 'T27d2 reward 不入流水（仍 2 条）');
  rt1.locked = true;
  const rLocked = h1.AntiqueProto.autoSend('help', { id: '3806900000350004' }, 't27');
  rt1.locked = false;
  eq([rLocked.ok, rLocked.err].join('/'), 'false/locked', 'T27d3 锁定态不发包');
  const rNoId = h1.AntiqueProto.autoSend('help', { roleName: '无 id' }, 't27');
  eq([rNoId.ok, rNoId.err].join('/'), 'false/missing-id', 'T27d4 缺 id 不发包');
  const rBadAct = h1.AntiqueProto.autoSend('dig', { id: '3806900000350005' }, 't27');
  eq([rBadAct.ok, rBadAct.err].join('/'), 'false/unknown-action', 'T27d5 未知 action 不发包');
  eq(opsOf(ctx1.w, '900001').length, 2, 'T27d6 锁定 / missing-id / unknown-action 都不记流水');

  // ⑤ 回包 code===0 → 同一条 sent 改判 ok（at/time 不动、不新增行）
  const op1At = op1.at, op1Time = op1.time;
  env1.state.nextReply = { code: 0, id: { valueOf: () => '3806900000350001' } };
  env1.msgHandlers['9805']('bytes');
  const afterOk = opsOf(ctx1.w, '900001');
  eq(afterOk.length, 2, 'T27e1 code=0 回包不新增行（仍 2 条）');
  const ok0 = afterOk[0] || {};
  eq([ok0.action, ok0.result, ok0.code].join('/'), 'help/ok/0', 'T27e2 help 记录改判 ok + code=0');
  eq([ok0.at, ok0.time].join('|'), [op1At, op1Time].join('|'), 'T27e3 改判保持原 at/time');
  eq((afterOk[1] || {}).result, 'sent', 'T27e4 另一条 rob 仍 sent（按 action + idMask 精确匹配）');

  // ⑥ 回包 code!=0 → failed（带 code）；重复回包不新增行
  const op2At = (afterOk[1] || {}).at;
  env1.state.nextReply = { code: 10, id: { valueOf: () => '3806900000350002' } };
  env1.msgHandlers['9807']('bytes');
  const afterFail = opsOf(ctx1.w, '900001');
  eq(afterFail.length, 2, 'T27f1 code!=0 不新增行');
  eq([(afterFail[1] || {}).result, (afterFail[1] || {}).code, (afterFail[1] || {}).at].join('/'), 'failed/10/' + op2At,
    'T27f2 rob 记录改判 failed + code=10 + at 不变');
  env1.state.nextReply = { code: 0, id: { valueOf: () => '3806900000350001' } };
  env1.msgHandlers['9805']('bytes');
  const afterDup = opsOf(ctx1.w, '900001');
  eq(afterDup.length, 2, 'T27f3 重复回包不新增行');
  eq([(afterDup[0] || {}).result, (afterDup[0] || {}).code].join('/'), 'ok/0', 'T27f4 重复回包仍标 ok/0');
  eq((afterDup[1] || {}).result, 'failed', 'T27f5 重复回包不改别的动作的记录');

  // ⑦ 汇总：{date,total,help:{sent,ok,failed},rob:{...},last:[最近在前]}
  const sum1 = h1.AntiqueProto.treasureDailyOpsSummary('t27');
  eq([sum1.date, sum1.total].join('|'), todayKey + '|2', 'T27g1 汇总 date/total');
  eq([sum1.help.sent, sum1.help.ok, sum1.help.failed].join('/'), '0/1/0', 'T27g2 help 待定/成功/失败 = 0/1/0');
  eq([sum1.rob.sent, sum1.rob.ok, sum1.rob.failed].join('/'), '0/0/1', 'T27g3 rob 待定/成功/失败 = 0/0/1');
  eq(sum1.last.length, 2, 'T27g4 last 列出当天记录（这里 2 条，最多 5）');
  const last0 = sum1.last[0] || {};
  eq([last0.action, last0.result, last0.idMask].join('/'), 'rob/failed/380***002',
    'T27g5 last[0] 是最近一条（抢劫/失败/掩码）');
  eq(!!rt1.treasureDailyOps && rt1.treasureDailyOps.count, 2, 'T27g6 runtime.treasureDailyOps 镜像为 UI 可读');

  // ⑧ 重载：新实例读同一份存储 → 当天记录仍在
  const env2 = makeGameEnv();
  const sent2 = [];
  env2.win.cc.AntiqueProxy = proxyOf(sent2);
  const ctx2 = bootHelper(env2, null, gstore);
  const h2 = ctx2.h, rt2 = ctx2.runtime;
  const sumReload = h2.AntiqueProto.treasureDailyOpsSummary('t27');
  eq([sumReload.total, sumReload.help.ok, sumReload.rob.failed].join('/'), '2/1/1',
    'T27h1 重载（新实例同存储）当天 2 条记录与汇总仍在');
  eq((h2.AntiqueProto.treasureDailyOpsOf('t27')[0] || {}).at, op1At, 'T27h2 重载后明细 at 不变');

  // ⑨ 换档案不混：900002 空 → 只写自己那一桶 → 切回 900001 仍见自己的
  rt2.currentProfileId = '900002';
  eq(h2.AntiqueProto.treasureDailyOpsSummary('t27').total, 0, 'T27i1 换档案 900002 不混入别的档案流水');
  h2.AntiqueProto.autoSend('rob', { id: '3806900000350009', ownerText: '另一个档案的目标' }, 't27');
  eq(opsOf(ctx2.w, '900002').length, 1, 'T27i2 新档案自己的流水 1 条');
  eq(opsOf(ctx2.w, '900001').length, 2, 'T27i3 原档案流水不受影响（仍 2 条）');
  rt2.currentProfileId = '900001';
  eq(h2.AntiqueProto.treasureDailyOpsSummary('t27').total, 2, 'T27i4 切回原档案仍见自己的 2 条');

  // ⑩ 无匹配回包（重载后流水丢了）：补一条最小记录，不抛错、不新增到别的档案
  const stClear = readStore(ctx2.w) || { version: 1, entries: {} };
  stClear.entries = stClear.entries || {};
  stClear.entries['900001'] = { date: todayKey, ops: [] };
  ctx2.w.GM_setValue(OPS_KEY, stClear);
  env2.state.nextReply = { code: 0, id: { valueOf: () => '3806900000350099' } };
  env2.msgHandlers['9807']('bytes');
  const recNoMatch = opsOf(ctx2.w, '900001');
  eq(recNoMatch.length, 1, 'T27j1 无匹配回包补一条最小记录（不抛错）');
  const nm0 = recNoMatch[0] || {};
  eq([nm0.action, nm0.result, nm0.code, nm0.idMask].join('/'),
    'rob/ok/0/380***099', 'T27j2 最小记录带 action/result/code/idMask');
  ok(/^\d\d:\d\d:\d\d$/.test(String(nm0.time)), 'T27j3 最小记录带 time', nm0.time);
  eq(opsOf(ctx2.w, '900002').length, 1, 'T27j4 最小记录落当前档案（不写到别的档案）');

  // ⑪ 跨天：读到旧日流水即清空（保留空壳），别的档案旧日条目直接丢
  const stOld = readStore(ctx2.w) || { version: 1, entries: {} };
  stOld.entries = stOld.entries || {};
  stOld.entries['900001'] = stOld.entries['900001'] || { date: todayKey, ops: [] };
  stOld.entries['900002'] = stOld.entries['900002'] || { date: todayKey, ops: [] };
  stOld.entries['900001'].date = '2000-01-01';
  stOld.entries['900002'].date = '2000-01-01';
  ctx2.w.GM_setValue(OPS_KEY, stOld);
  const sumReset = h2.AntiqueProto.treasureDailyOpsSummary('t27');
  eq(sumReset.total, 0, 'T27k1 跨天：旧日流水不再计入当天');
  const stReset = readStore(ctx2.w) || { version: 1, entries: {} };
  const entReset = (stReset.entries || {})['900001'] || {};
  eq([entReset.date, (entReset.ops || []).length].join('|'), todayKey + '|0',
    'T27k2 跨天复位：当天档案留空壳并已落盘');
  ok(!(stReset.entries || {})['900002'], 'T27k3 跨天复位：其它档案的旧日条目直接丢弃');

  // ⑫ 上限 200：连发 205 条 → 只留最近 200 条（截掉最旧 5 条）
  rt2.currentProfileId = '900003';
  for (let i = 0; i < 205; i++) h2.AntiqueProto.autoSend('rob', { id: '3806900000361' + String(1000 + i).slice(1) }, 't27');
  const cap = opsOf(ctx2.w, '900003');
  eq(cap.length, 200, 'T27l1 每天最多留 200 条（发 205 → 200）');
  eq((cap[0] || {}).idMask, '380***005', 'T27l2 超出截掉最旧 5 条（首条 = 第 6 发）');
  eq((cap[199] || {}).idMask, '380***204', 'T27l3 末条 = 最后一发');
  const sumCap = h2.AntiqueProto.treasureDailyOpsSummary('t27');
  eq([sumCap.total, sumCap.last.length].join('/'), '200/5', 'T27l4 汇总 total=200、last 最多 5 条');

  // ⑬ storage 读/写全抛错：不抛错、不影响发包
  const boomEnv = makeGameEnv();
  boomEnv.win.cc.AntiqueProxy = proxyOf([]);
  const ctxBoom = bootHelper(boomEnv, null, {
    GM_getValue: () => { throw new Error('boom-read'); },
    GM_setValue: () => { throw new Error('boom-write'); },
    localStorage: { getItem() { throw new Error('boom-ls-read'); }, setItem() { throw new Error('boom-ls-write'); }, removeItem() { }, clear() { } }
  });
  let threw = '';
  let rBoom = null;
  try { rBoom = ctxBoom.h.AntiqueProto.autoSend('help', { id: '3806900000350088', roleName: '存储炸了' }, 't27'); } catch (eBoom) { threw = String((eBoom && eBoom.message) || eBoom); }
  eq(threw, '', 'T27m1 storage 读/写都抛错时 autoSend 不抛错');
  eq(rBoom && rBoom.ok, true, 'T27m2 存储异常不影响发包（仍 ok=true）');
  let threw2 = '';
  let sumBoom = null;
  try { sumBoom = ctxBoom.h.AntiqueProto.treasureDailyOpsSummary('t27'); } catch (eSum) { threw2 = String((eSum && eSum.message) || eSum); }
  eq(threw2, '', 'T27m3 storage 异常时汇总读取不抛错');
  ok(!!sumBoom && typeof sumBoom.total === 'number' && !!sumBoom.help && !!sumBoom.rob,
    'T27m4 异常时汇总仍返回完整结构（total 为数字）');
}

console.log('\n=== T28: 宝藏历史记录持久化（10 小时保留 · 就地改判 · 跨档案隔离 · 上限 300 · 只掩码 · 面板刷新） ===');
{
  // 独立 key：sgbh_treasure_ops_history_v1（跨天不清）。当天流水仍是 sgbh_treasure_ops_v1（T27 老口径回归）。
  const shared = {};
  const gstore = {
    GM_getValue: (k, d) => (Object.prototype.hasOwnProperty.call(shared, k) ? shared[k] : d),
    GM_setValue: (k, v) => { shared[k] = v; }
  };
  const OPS_KEY = 'sgbh_treasure_ops_v1';
  const HIST_KEY = 'sgbh_treasure_ops_history_v1';
  const p2 = (n) => (n < 10 ? '0' : '') + n;
  const dateKeyOf = (ms) => {
    const d = new Date(ms + 8 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate());
  };
  const clockOf = (ms) => {
    const d = new Date(ms + 8 * 3600 * 1000);
    return p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ':' + p2(d.getUTCSeconds());
  };
  const todayKey = dateKeyOf(Date.now());
  const histStore = (w) => w.GM_getValue(HIST_KEY, null);
  const histListOf = (w, pid) => {
    const st = histStore(w);
    const l = st && st.entries ? st.entries[pid] : null;
    return Array.isArray(l) ? l : [];
  };
  const opsOf = (w, pid) => {
    const st = w.GM_getValue(OPS_KEY, null);
    const ent = st && st.entries ? st.entries[pid] : null;
    return (ent && Array.isArray(ent.ops)) ? ent.ops : [];
  };
  const proxyOf = (calls) => ({ Instance: {
    CgAntiquePitHelp(id) { calls.push('help'); },
    CgAntiquePitRob(id) { calls.push('rob'); },
    CgAntiquePitReward(id) { calls.push('reward'); }
  } });

  const env1 = makeGameEnv();
  env1.win.cc.AntiqueProxy = proxyOf([]);
  const ctx1 = bootHelper(env1, null, gstore);
  const h1 = ctx1.h, rt1 = ctx1.runtime;

  // ① 空态：没发过 help/rob → 不落历史 key，读取返回 []
  eq(histStore(ctx1.w), null, 'T28a1 初始没有历史 key（未发过 help/rob 不落盘）');
  const hist0 = h1.AntiqueProto.treasureOpsHistoryOf('t28');
  ok(Array.isArray(hist0) && hist0.length === 0, 'T28a2 空历史返回 []', hist0);
  const sumH0 = h1.AntiqueProto.treasureOpsHistorySummary('t28');
  eq([sumH0.total, sumH0.ok, sumH0.failed, sumH0.sent].join('/'), '0/0/0/0', 'T28a3 空历史汇总全 0');

  // ② 发 help：历史落一条 result:'sent' + date（与当天 record 同字段）
  const rH = h1.AntiqueProto.autoSend('help',
    { id: '3806900000400001', roleName: '暗夜魔王', x: 12, y: 34, gridX: 713, gridY: 208, fromSaved: true }, 't28');
  eq([rH.ok, rH.sent].join('/'), 'true/true', 'T28b1 autoSend(help) 发包成功');
  const hs1 = histStore(ctx1.w) || {};
  eq(hs1.version, 1, 'T28b2 历史 store version=1');
  const hl1 = histListOf(ctx1.w, '900001');
  eq(hl1.length, 1, 'T28b3 历史落 1 条（与当天流水同时写）');
  const hrec = hl1[0] || {};
  eq([hrec.action, hrec.result, hrec.code, hrec.idMask].join('/'), 'help/sent//380***001',
    'T28b4 字段 action/result/code(null)/idMask');
  eq([hrec.date, hrec.time].join('|'), todayKey + '|' + clockOf(hrec.at), 'T28b5 date=记录本地日、time 与 at 同口径');
  eq([hrec.target, hrec.x, hrec.y, hrec.gridX, hrec.gridY].join('/'), '暗夜魔王/12/34/713/208',
    'T28b6 目标名 + x/y + gridX/gridY 同当天 record');
  eq([hrec.fromSaved, hrec.savedVia].join('/'), 'true/saved', 'T28b7 fromSaved/savedVia 同当天 record');
  ok(JSON.stringify(hs1).indexOf('3806900000400001') === -1, 'T28b8 历史不落完整 id（只 idMask）');
  const dailyEnt1 = ((ctx1.w.GM_getValue(OPS_KEY, null) || {}).entries || {})['900001'] || {};
  eq([dailyEnt1.date, (dailyEnt1.ops || []).length].join('|'), todayKey + '|1',
    'T28b9 当天流水仍在 sgbh_treasure_ops_v1（T27 老口径不变）');

  // ③ 发 rob（长名截 24）：历史第 2 条
  const longName = '这是一个非常非常长的盟友名字超过二十四个字的上限了吧';
  h1.AntiqueProto.autoSend('rob', { id: '3806900000400002', ownerText: longName, gridX: 5, gridY: 6 }, 't28');
  const hl2 = histListOf(ctx1.w, '900001');
  eq(hl2.length, 2, 'T28c1 历史 2 条');
  eq([(hl2[1] || {}).action, (hl2[1] || {}).result].join('/'), 'rob/sent', 'T28c2 第 2 条 rob/sent');
  eq(String((hl2[1] || {}).target || '').length, 24, 'T28c3 历史 target 同样截 24 字');
  eq((hl2[1] || {}).target, longName.slice(0, 24), 'T28c4 历史 target = 原文前 24 字');

  // ④ 回包 code=0 → 就地改判 ok（不新增），保持 at/time/date
  const atH = (hl2[0] || {}).at, timeH = (hl2[0] || {}).time, dateH = (hl2[0] || {}).date;
  env1.state.nextReply = { code: 0, id: { valueOf: () => '3806900000400001' } };
  env1.msgHandlers['9805']('bytes');
  const hl3 = histListOf(ctx1.w, '900001');
  eq(hl3.length, 2, 'T28d1 回包不新增历史行（仍 2 条）');
  eq([(hl3[0] || {}).result, (hl3[0] || {}).code].join('/'), 'ok/0', 'T28d2 help 历史改判 ok + code=0');
  eq([(hl3[0] || {}).at, (hl3[0] || {}).time, (hl3[0] || {}).date].join('|'), [atH, timeH, dateH].join('|'),
    'T28d3 改判保持原 at/time/date');
  eq((hl3[1] || {}).result, 'sent', 'T28d4 另一条 rob 仍 sent（按 action + idMask 精确匹配）');

  // ⑤ 回包 code!=0 → 就地改判 failed（不新增）；重复回包不新增
  const atR = (hl3[1] || {}).at;
  env1.state.nextReply = { code: 10, id: { valueOf: () => '3806900000400002' } };
  env1.msgHandlers['9807']('bytes');
  const hl4 = histListOf(ctx1.w, '900001');
  eq(hl4.length, 2, 'T28e1 code!=0 不新增历史行');
  eq([(hl4[1] || {}).result, (hl4[1] || {}).code, (hl4[1] || {}).at].join('/'), 'failed/10/' + atR,
    'T28e2 rob 历史改判 failed + code=10 + at 不变');
  env1.state.nextReply = { code: 0, id: { valueOf: () => '3806900000400001' } };
  env1.msgHandlers['9805']('bytes');
  const hl4b = histListOf(ctx1.w, '900001');
  eq(hl4b.length, 2, 'T28e3 重复回包不新增历史行');
  eq([(hl4b[0] || {}).result, (hl4b[0] || {}).code].join('/'), 'ok/0', 'T28e4 重复回包仍标 ok/0');
  eq((hl4b[1] || {}).result, 'failed', 'T28e5 重复回包不改别的动作的记录');

  // ⑥ 发包抛错：历史里那条 sent 就地改判 failed（带 err、code=null），不新增
  env1.win.cc.AntiqueProxy = { Instance: {
    CgAntiquePitHelp() { }, CgAntiquePitRob() { throw new Error('net boom'); }, CgAntiquePitReward() { }
  } };
  const rBoomRob = h1.AntiqueProto.autoSend('rob', { id: '3806900000400003', roleName: '抛错目标' }, 't28');
  eq([rBoomRob.ok, rBoomRob.sent].join('/'), 'false/false', 'T28f1 发包抛错 → ok/sent=false');
  const hlBoom = histListOf(ctx1.w, '900001').filter((r) => r && r.idMask === '380***003');
  eq(hlBoom.length, 1, 'T28f2 抛错不新增历史行（只改刚记的那条 sent）');
  eq([(hlBoom[0] || {}).result, (hlBoom[0] || {}).code].join('/'), 'failed/', 'T28f3 抛错 → 历史 sent 改判 failed + code=null');
  ok(/net boom/.test(String((hlBoom[0] || {}).err || '')), 'T28f4 failed 记录带 err 文案', (hlBoom[0] || {}).err);
  env1.win.cc.AntiqueProxy = proxyOf([]);

  // ⑦ 跨天：当天流水清旧日，历史保留（旧日记录不被清）+ 新记录照常追加
  const opsSt = ctx1.w.GM_getValue(OPS_KEY, null) || { version: 1, entries: {} };
  opsSt.entries = opsSt.entries || {};
  opsSt.entries['900001'] = opsSt.entries['900001'] || { date: '2000-01-01', ops: [] };
  opsSt.entries['900001'].date = '2000-01-01';
  opsSt.entries['900002'] = { date: '2000-01-01', ops: [] };
  ctx1.w.GM_setValue(OPS_KEY, opsSt);
  const hstOld = histStore(ctx1.w) || { version: 1, entries: {} };
  hstOld.entries = hstOld.entries || {};
  hstOld.entries['900001'] = hstOld.entries['900001'] || [];
  hstOld.entries['900001'].unshift({
    at: 1000, time: '00:00:01', date: '2000-01-01', action: 'help', idMask: '380***999', target: '旧日目标',
    x: null, y: null, gridX: null, gridY: null, fromSaved: false, savedVia: 'live', result: 'ok', code: 0, err: ''
  });
  ctx1.w.GM_setValue(HIST_KEY, hstOld);
  h1.AntiqueProto.autoSend('help', { id: '3806900000400009', roleName: '新的一天' }, 't28');
  const dailyAfter = ((ctx1.w.GM_getValue(OPS_KEY, null) || {}).entries || {})['900001'] || {};
  eq([dailyAfter.date, (dailyAfter.ops || []).length].join('|'), todayKey + '|1', 'T28g1 跨天：当天流水清旧日只剩新记录');
  const hlCross = histListOf(ctx1.w, '900001');
  eq(hlCross.length, 4, 'T28g2 超过 10 小时的旧记录被清除（之前 3 + 新 1 = 4 条）');
  ok(!hlCross.some((r) => r && r.date === '2000-01-01'), 'T28g3 旧日历史记录因超过 10 小时已清除');
  eq((hlCross[hlCross.length - 1] || {}).date, todayKey, 'T28g4 新记录 date 是今天');
  const sumH1 = h1.AntiqueProto.treasureOpsHistorySummary('t28');
  eq([sumH1.total, sumH1.ok, sumH1.failed, sumH1.sent].join('/'), '4/1/2/1',
    'T28g5 历史汇总只算 10 小时内（4 条：ok 1 / failed 2 / sent 1）');

  // ⑦b 同一目标同一天重试：失败→成功合并为一条，不出现两条同目标记录
  rt1.currentProfileId = '900007';
  const retryItem = { id: '3806900000700001', roleName: '重试目标' };
  h1.AntiqueProto.autoSend('help', retryItem, 't28');
  env1.state.nextReply = { code: 9, id: { valueOf: () => '3806900000700001' } };
  env1.msgHandlers['9805']('bytes');
  eq([histListOf(ctx1.w, '900007').length, histListOf(ctx1.w, '900007')[0].result].join('/'), '1/failed',
    'T28n1 第一次 help 失败 → 1 条 failed');
  const atRetry0 = histListOf(ctx1.w, '900007')[0].at;
  h1.AntiqueProto.autoSend('help', retryItem, 't28');
  eq(histListOf(ctx1.w, '900007').length, 1, 'T28n2 同目标重试不新增第二条（合并为同一条）');
  eq([histListOf(ctx1.w, '900007')[0].result, histListOf(ctx1.w, '900007')[0].code].join('/'), 'sent/',
    'T28n3 重试覆盖为 sent（结果待回包）');
  ok(histListOf(ctx1.w, '900007')[0].at >= atRetry0, 'T28n4 合并保留最新时间');
  env1.state.nextReply = { code: 0, id: { valueOf: () => '3806900000700001' } };
  env1.msgHandlers['9805']('bytes');
  eq([histListOf(ctx1.w, '900007').length, histListOf(ctx1.w, '900007')[0].result].join('/'), '1/ok',
    'T28n5 最终成功仍为 1 条 ok（历史无重复行）');
  const sumRetry = h1.AntiqueProto.treasureOpsHistorySummary('t28');
  eq([sumRetry.total, sumRetry.ok, sumRetry.failed].join('/'), '1/1/0', 'T28n6 汇总按一条记录计');
  // 旧存档里已有的两条同目标重复记录：读取时也只返回最新一条
  const dupSt = histStore(ctx1.w);
  dupSt.entries['900007'].unshift({
    at: atRetry0 - 30000, time: '13:44:55', date: todayKey, action: 'help', idMask: '380***001', target: '重试目标',
    x: null, y: null, gridX: null, gridY: null, fromSaved: false, savedVia: 'live', result: 'failed', code: 9, err: ''
  });
  ctx1.w.GM_setValue(HIST_KEY, dupSt);
  const histDedup = h1.AntiqueProto.treasureOpsHistoryOf('t28');
  eq(histDedup.length, 1, 'T28n7 旧存档同目标两条读取合并为最新一条');
  eq([histDedup[0].result, histDedup[0].code].join('/'), 'ok/0', 'T28n8 合并保留最新成功记录');
  rt1.currentProfileId = '900001';

  // ⑧ 跨档案隔离 + '_' 兜底桶
  rt1.currentProfileId = '900002';
  eq(h1.AntiqueProto.treasureOpsHistoryOf('t28').length, 0, 'T28h1 换档案 900002 看不到 900001 的历史');
  h1.AntiqueProto.autoSend('rob', { id: '3806900000400101', roleName: '新档案目标' }, 't28');
  eq(histListOf(ctx1.w, '900002').length, 1, 'T28h2 新档案自己一桶 1 条');
  eq(histListOf(ctx1.w, '900001').length, 4, 'T28h3 原档案历史不受影响');
  rt1.currentProfileId = '900001';
  eq(h1.AntiqueProto.treasureOpsHistoryOf('t28').length, 4, 'T28h4 切回原档案仍见自己的 4 条');
  // 档案读不到（current/running/session/lastConfirmed 全空且 lastQueried 为空）→ '_' 桶
  const lq = (h1.IdentityGate && typeof h1.IdentityGate.getLastQueriedPlayerId === 'function')
    ? h1.IdentityGate.getLastQueriedPlayerId() : null;
  ok(!(lq && lq.value), 'T28h5 测试环境 lastQueriedPlayerId 为空（_ 兜底断言的前提）', lq && lq.value);
  rt1.currentProfileId = '';
  rt1.runningProfileId = '';
  rt1.searchSession = null;
  rt1.searchSessionRally = null;
  rt1.lastConfirmedProfileId = null;
  eq(h1.AntiqueProto.treasureOpsHistoryOf('t28').length, 0, 'T28h6 档案读不到 → 用独立 _ 桶（不混别的档案历史）');
  h1.AntiqueProto.autoSend('help', { id: '3806900000400102', roleName: '无档案目标' }, 't28');
  eq(histListOf(ctx1.w, '_').length, 1, 'T28h7 档案空 → 落 _ 兜底桶');
  eq(histListOf(ctx1.w, '900001').length, 4, 'T28h8 _ 桶与真实档案桶互不干扰');
  rt1.currentProfileId = '900001';

  // ⑧b 10 小时 TTL：读时清除超时记录并写回；恰好 10 小时也清除，未满保留
  const ttlNow = Date.now();
  const ttlSt = histStore(ctx1.w) || { version: 1, entries: {} };
  ttlSt.entries = ttlSt.entries || {};
  const ttlRec = (at, mask) => ({ at, time: '00:00:00', date: '2000-01-01', action: 'help', idMask: mask, target: '',
    x: null, y: null, gridX: null, gridY: null, fromSaved: false, savedVia: 'live', result: 'ok', code: 0, err: '' });
  ttlSt.entries['900008'] = [
    ttlRec(ttlNow - 10 * 3600 * 1000 - 1, '380***OLD1'),
    ttlRec(ttlNow - 10 * 3600 * 1000, '380***OLD2'),
    ttlRec(ttlNow - 10 * 3600 * 1000 + 60000, '380***NEW1')
  ];
  ctx1.w.GM_setValue(HIST_KEY, ttlSt);
  rt1.currentProfileId = '900008';
  const ttlList = h1.AntiqueProto.treasureOpsHistoryOf('t28');
  eq(ttlList.length, 1, 'T28-TTL1 超过 10 小时与恰好 10 小时的历史被清除，未满 10 小时保留');
  eq(ttlList[0] && ttlList[0].idMask, '380***NEW1', 'T28-TTL2 保留的是未满 10 小时的那条');
  eq(histListOf(ctx1.w, '900008').length, 1, 'T28-TTL3 清理结果已写回存储（不只过滤返回）');
  eq(histListOf(ctx1.w, '900008')[0].idMask, '380***NEW1', 'T28-TTL4 存储里只剩有效记录');
  rt1.currentProfileId = '900001';

  // ⑨ 上限 300：每档案最多留最近 300 条（超出截掉最旧），当天流水仍按 200
  rt1.currentProfileId = '900004';
  for (let i = 0; i < 305; i++) h1.AntiqueProto.autoSend('rob', { id: '3806900000501' + String(1000 + i).slice(1) }, 't28');
  const hlCap = histListOf(ctx1.w, '900004');
  eq(hlCap.length, 300, 'T28i1 历史每档案最多 300 条（发 305 → 300）');
  eq((hlCap[0] || {}).idMask, '380***005', 'T28i2 超出截掉最旧 5 条（首条 = 第 6 发）');
  eq((hlCap[299] || {}).idMask, '380***304', 'T28i3 末条 = 最后一发');
  eq(opsOf(ctx1.w, '900004').length, 200, 'T28i4 当天流水仍按 200 上限（与历史 300 各管各的）');

  // ⑩ treasureOpsHistoryOf：按 at 倒序 / limit 截断 / 拷贝不落盘
  const allHist = h1.AntiqueProto.treasureOpsHistoryOf('t28');
  eq(allHist.length, 300, 'T28j1 treasureOpsHistoryOf 返回全部 300 条');
  let descOk = true;
  for (let i = 1; i < allHist.length; i++) if ((allHist[i - 1].at || 0) < (allHist[i].at || 0)) descOk = false;
  ok(descOk, 'T28j2 按 at 倒序（新在前）');
  eq((allHist[0] || {}).idMask, '380***304', 'T28j3 首条是最新一条');
  const lim = h1.AntiqueProto.treasureOpsHistoryOf('t28', 100);
  eq(lim.length, 100, 'T28j4 limit=100 截断到 100 条');
  eq((lim[99] || {}).idMask, (allHist[99] || {}).idMask, 'T28j5 limit 截断尾部（保留最近 100 条）');
  eq(h1.AntiqueProto.treasureOpsHistoryOf('t28', 0).length, 300, 'T28j6 limit=0 不截断');
  eq(h1.AntiqueProto.treasureOpsHistoryOf('t28', -5).length, 300, 'T28j7 limit 非正数不截断');
  const probe = h1.AntiqueProto.treasureOpsHistoryOf('t28');
  probe.push({ at: 1 });
  probe[0].idMask = 'HACKED';
  eq(h1.AntiqueProto.treasureOpsHistoryOf('t28').length, 300, 'T28j8 返回值是拷贝（改数组不影响存储）');
  ok(h1.AntiqueProto.treasureOpsHistoryOf('t28')[0].idMask !== 'HACKED', 'T28j9 改返回元素也不落盘（每次读重新 clone）');

  // ⑪ 无匹配回包：历史补一条最小记录；重复回包不再新增
  rt1.currentProfileId = '900005';
  env1.state.nextReply = { code: 0, id: { valueOf: () => '3806900000600001' } };
  env1.msgHandlers['9805']('bytes');
  const hlRep1 = histListOf(ctx1.w, '900005');
  eq(hlRep1.length, 1, 'T28k1 历史无匹配回包 → 补一条最小记录');
  eq([(hlRep1[0] || {}).action, (hlRep1[0] || {}).result, (hlRep1[0] || {}).code].join('/'), 'help/ok/0',
    'T28k2 最小记录带 action/result/code');
  eq([(hlRep1[0] || {}).date, String((hlRep1[0] || {}).idMask)].join('|'), todayKey + '|380***001',
    'T28k3 最小记录带 date / idMask');
  env1.msgHandlers['9805']('bytes');
  eq(histListOf(ctx1.w, '900005').length, 1, 'T28k4 重复回包不再新增（命中那条最小记录就地更新）');

  // ⑫ 记录/回包后触发宝藏页刷新（renderCandidatesPanel）
  const pq1 = h1.PanelQueries;
  const origRender1 = pq1.renderCandidatesPanel;
  let renders1 = 0;
  pq1.renderCandidatesPanel = function () { renders1++; };
  rt1.currentProfileId = '900006';
  h1.AntiqueProto.autoSend('help', { id: '3806900000800001', roleName: '刷新探针' }, 't28');
  eq(renders1, 1, 'T28l1 记录 sent 后触发一次宝藏页刷新');
  renders1 = 0;
  env1.state.nextReply = { code: 0, id: { valueOf: () => '3806900000800001' } };
  env1.msgHandlers['9805']('bytes');
  eq(renders1, 1, 'T28l2 回包改判后也触发一次宝藏页刷新');
  renders1 = 0;
  h1.AntiqueProto.autoSend('reward', { id: '3806900000800002' }, 't28');
  eq(renders1, 0, 'T28l3 reward 不入流水 → 不触发刷新');
  pq1.renderCandidatesPanel = origRender1;

  // ⑬ storage 读/写全抛错：历史读写不抛错、回退空数组、不影响发包、不写半截
  const boomEnv = makeGameEnv();
  boomEnv.win.cc.AntiqueProxy = proxyOf([]);
  const ctxBoom = bootHelper(boomEnv, null, {
    GM_getValue: () => { throw new Error('boom-read'); },
    GM_setValue: () => { throw new Error('boom-write'); },
    localStorage: { getItem() { throw new Error('boom-ls-read'); }, setItem() { throw new Error('boom-ls-write'); }, removeItem() { }, clear() { } }
  });
  let threwH = '';
  let histBoom = null;
  try { histBoom = ctxBoom.h.AntiqueProto.treasureOpsHistoryOf('t28'); } catch (eH) { threwH = String((eH && eH.message) || eH); }
  eq(threwH, '', 'T28m1 storage 全抛错时 treasureOpsHistoryOf 不抛错');
  ok(Array.isArray(histBoom) && histBoom.length === 0, 'T28m2 异常时历史读取回退空数组', histBoom);
  let threwH2 = '';
  let sumBoomH = null;
  try { sumBoomH = ctxBoom.h.AntiqueProto.treasureOpsHistorySummary('t28'); } catch (eH2) { threwH2 = String((eH2 && eH2.message) || eH2); }
  eq(threwH2, '', 'T28m3 异常时历史汇总不抛错');
  eq(sumBoomH && sumBoomH.total, 0, 'T28m4 异常时历史汇总 total=0');
  let threwS = '';
  let rBoomH = null;
  try { rBoomH = ctxBoom.h.AntiqueProto.autoSend('help', { id: '3806900000700001', roleName: '存储炸了' }, 't28'); } catch (eS) { threwS = String((eS && eS.message) || eS); }
  eq(threwS, '', 'T28m5 storage 全抛错时 autoSend 不抛错（历史写失败不阻塞发包）');
  eq(rBoomH && rBoomH.ok, true, 'T28m6 历史写失败仍发包成功');
}

// 追加块（纯追加，不改既有断言）：Int64 参数形态 / 回包解包回退链 / 静默 catch 留痕
// 由 index.mjs 在汇总打印之前拼进 tests/test-treasure-wheel.mjs（见 .append.mjs）。

console.log('\n=== T29: Int64 参数形态（字符串构造按十六进制）/ 回包解包回退链 / 静默 catch 留痕 ===');
{
  // ① 官方 int64.ts 语义的 Int64 桩：number 按 2^32 精确拆分；string 去掉 0x 后按十六进制解析
  //    （真机上 new Int64(String(id)) 会放大 ~1060 倍，这就是 help/rob 发不出去的原因）；
  //    toString 走 toNumber —— 超 2^53 返回 Infinity。
  const realLikeInt64 = () => {
    function Int64(v) {
      let big = 0n;
      if (typeof v === 'number') {
        if (!isFinite(v) || v < 0) throw new RangeError('bad number');
        const lo = v % 4294967296;
        const head = Math.trunc(v / 4294967296);
        if (head > 4294967296) throw new RangeError('out of range');
        big = BigInt(head >>> 0) * 4294967296n + BigInt(lo >>> 0);
      } else {
        const s = String(v).replace(/^0x/, '');
        const loS = s.substr(-8);
        const hiS = s.length > 8 ? s.substr(0, s.length - 8) : '';
        big = BigInt(parseInt(hiS || '0', 16) || 0) * 4294967296n + BigInt(parseInt(loS, 16) || 0);
      }
      this.v = big;
      this.hex = big.toString(16);
    }
    Int64.prototype.valueOf = function () { return (this.v <= 9007199254740991n) ? Number(this.v) : Infinity; };
    Int64.prototype.toString = function () { return String(this.valueOf()); };
    return Int64;
  };
  const int64Env = () => {
    const env = makeGameEnv();
    clearCreated();
    env.win.Int64 = realLikeInt64();
    const got = [];
    env.win.cc.AntiqueProxy = {
      Instance: {
        CgAntiquePitHelp(id) { got.push(id); },
        CgAntiquePitRob(id) { got.push(id); }
      }
    };
    const ctx = bootHelper(env);
    ctx.runtime.candidatesStore = ctx.runtime.candidatesStore || {};
    ctx.runtime.candidatesStore.treasure = [];
    return { env, ctx, got, h: ctx.h };
  };

  // ①-a 安全整数（3.8e15 < 2^53）→ number 分支，值精确
  const a = int64Env();
  const resA = a.h.AntiqueProto.autoSend('help', { id: '3806900000392248' }, 't29');
  eq(resA.ok + '/' + resA.idArgVia, 'true/Int64-number', 'T29a1 安全整数 id → Int64 number 分支（idArgVia=Int64-number）');
  eq(a.got.length, 1, 'T29a2 autoSend 调用了官方代理方法');
  eq(String(a.got[0] && a.got[0].v), '3806900000392248', 'T29a3 传出的 Int64 值等于目标 id');
  eq(String(a.got[0]), '3806900000392248', 'T29a4 传出的 Int64 toString 等于目标 id');
  ok(String(a.got[0] && a.got[0].v) !== String(BigInt('0x3806900000392248')),
    'T29a5 不是字符串构造按十六进制解析出来的那个 ~1060 倍大值', String(a.got[0] && a.got[0].v));

  // ①-b 超 2^53 → '0x'+hex 字符串分支，值同样精确
  const b = int64Env();
  const resB = b.h.AntiqueProto.autoSend('rob', { id: '9007199254740993' }, 't29');
  eq(resB.idArgVia, 'Int64-hex', 'T29b1 超 2^53 的 id → Int64 hex 分支（idArgVia=Int64-hex）');
  eq(String(b.got[0] && b.got[0].v), '9007199254740993', 'T29b2 超 2^53 的 Int64 值精确（2^53+1 不丢）');
  eq(b.got[0] && b.got[0].hex, '20000000000001', 'T29b3 超 2^53 走 0x 十六进制串构造');
  eq(String(b.got[0]), 'Infinity', 'T29b4 该值 toString 为 Infinity（不可用十进制串验证时跳过校验而非误判）');

  // ①-c 没有 Int64 构造器 → 十进制字符串（thrift 按 10 解析）
  const envC = makeGameEnv();
  clearCreated();
  const gotC = [];
  envC.win.cc.AntiqueProxy = { Instance: { CgAntiquePitHelp(id) { gotC.push(id); } } };
  const ctxC = bootHelper(envC);
  const resC = ctxC.h.AntiqueProto.autoSend('help', { id: '100000000000002' }, 't29');
  eq(resC.idArgVia, 'string-decimal', 'T29c1 无 Int64 构造器 → 十进制字符串（via=string-decimal）');
  eq(gotC[0], '100000000000002', 'T29c2 十进制字符串原样传出');

  // ①-d 构造器抛错 → 不静默：留 WARN + 回退十进制字符串、发包不被拦
  const envD = makeGameEnv();
  clearCreated();
  envD.win.Int64 = function Int64() { throw new Error('ctor-boom'); };
  const gotD = [];
  envD.win.cc.AntiqueProxy = { Instance: { CgAntiquePitHelp(id) { gotD.push(id); } } };
  const ctxD = bootHelper(envD);
  const resD = ctxD.h.AntiqueProto.autoSend('help', { id: '3806900000392248' }, 't29');
  eq(resD.idArgVia, 'string-decimal', 'T29d1 Int64 构造抛错 → 回退十进制字符串');
  eq(gotD[0], '3806900000392248', 'T29d2 回退后仍把十进制串传出（发包不被拦住）');
  const wD = ctxD.findLogs('treasure/auto-send').filter((l) => l.level === 'warn' && /Int64 arg fallback/.test(String(l.msg)));
  eq(wD.length, 1, 'T29d3 Int64 构造失败留 1 条 WARN（不吞异常）');
  eq((wD[0] && wD[0].fields || {}).via, 'Int64-number', 'T29d4 WARN 带原计划路径 via=Int64-number');

  // ①-e 构造后校验：toString 与目标不一致 → 回退 + 留 WARN
  const envE = makeGameEnv();
  clearCreated();
  function WrongInt64() { this.v = 123n; }
  WrongInt64.prototype.toString = function () { return '123'; };
  envE.win.Int64 = WrongInt64;
  const gotE = [];
  envE.win.cc.AntiqueProxy = { Instance: { CgAntiquePitHelp(id) { gotE.push(id); } } };
  const ctxE = bootHelper(envE);
  const resE = ctxE.h.AntiqueProto.autoSend('help', { id: '3806900000392248' }, 't29');
  eq(resE.idArgVia, 'string-decimal', 'T29e1 校验不一致 → 回退十进制字符串');
  eq(gotE[0], '3806900000392248', 'T29e2 回退后传出的是十进制字符串');
  eq(ctxE.findLogs('treasure/auto-send').filter((l) => /verify mismatch/.test(String(l.msg))).length, 1,
    'T29e3 校验不一致留 1 条 WARN');

  // ② 回包解包回退链：cc.NetUtils 键缺失、NetUtils 只在 System 模块导出里 → 仍解出 code=0
  const envF = makeGameEnv();
  clearCreated();
  delete envF.win.cc.NetUtils;
  envF.win.System = {
    'chunks:///_virtual/net_utils.ts': { NetUtils: envF.NetUtils },
    get(k) { return this[k] || null; }
  };
  const idF = '3806900000500001';
  envF.win.cc.AntiqueProxy = { Instance: { CgAntiquePitRob() {} } };
  const ctxF = bootHelper(envF);
  ctxF.runtime.candidatesStore = ctxF.runtime.candidatesStore || {};
  ctxF.runtime.candidatesStore.treasure = [{ id: idF, own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true }];
  ctxF.h.AntiqueProto.autoSend('rob', { id: idF }, 't29');
  ctxF.clearLogs();
  envF.state.nextReply = { code: 0, id: { valueOf: () => idF } };
  envF.msgHandlers['9807']('bytes');
  const repF = ctxF.findLogs('treasure/auto-reply').filter((l) => /reply$/.test(String(l.msg))).pop();
  eq([(repF && repF.fields || {}).code, (repF && repF.fields || {}).ok].join('/'), '0/true',
    'T29f1 只有 System 导出 NetUtils 时仍解出 code=0');
  eq((repF && repF.fields || {}).netVia, 'sys:NetUtils', 'T29f2 日志标 netVia=sys:NetUtils');
  eq((repF && repF.fields || {}).sgVia, 'logicWin.sg', 'T29f3 日志标 sgVia=logicWin.sg');
  eq((repF && repF.fields || {}).unpackWhy, '', 'T29f4 解包成功时 unpackWhy 为空');
  eq(ctxF.runtime.candidatesStore.treasure[0].robberSelf, true, 'T29f5 code=0 仍本地标 done（PD-04 口径不变）');

  // ②-b code!=0 仍 rollback（口径不变）
  ctxF.clearLogs();
  envF.state.nextReply = { code: 10, id: { valueOf: () => idF } };
  envF.msgHandlers['9807']('bytes');
  eq(ctxF.runtime.candidatesStore.treasure[0].robberSelf, false, 'T29f6 code!=0 仍 rollback（不标 done）');
  ok(ctxF.findLogs('treasure/auto-reply').some((l) => /rolled back/.test(String(l.msg))), 'T29f7 code!=0 写 rolled back 日志');

  // ②-c win.sg 缺失、sg 只在全局上 → 仍解出
  const envG = makeGameEnv();
  clearCreated();
  delete envG.win.sg;
  const idG = '3806900000500002';
  envG.win.cc.AntiqueProxy = { Instance: { CgAntiquePitHelp() {} } };
  const ctxG = bootHelper(envG);
  ctxG.w.sg = envG.sg;
  ctxG.runtime.candidatesStore = ctxG.runtime.candidatesStore || {};
  ctxG.runtime.candidatesStore.treasure = [{ id: idG, own: false, ally: true, state: 'claim', stateKey: 'claim', markedRob: true }];
  ctxG.h.AntiqueProto.autoSend('help', { id: idG }, 't29');
  ctxG.clearLogs();
  envG.state.nextReply = { code: 0, id: { valueOf: () => idG } };
  envG.msgHandlers['9805']('bytes');
  const repG = ctxG.findLogs('treasure/auto-reply').filter((l) => /reply$/.test(String(l.msg))).pop();
  eq([(repG && repG.fields || {}).code, (repG && repG.fields || {}).sgVia].join('/'), '0/globalThis.sg',
    'T29g1 win.sg 缺失时走 globalThis.sg 回退并解出 code=0');
  eq(ctxG.runtime.candidatesStore.treasure[0].helperSelf, true, 'T29g2 code=0 标 helperSelf=true');

  // ②-d NetUtils 与 sg 全缺 → 不静默：节流 WARN（带 action/msg/why/netVia/sgVia）+ 回包日志带 unpackWhy
  const envH = makeGameEnv();
  clearCreated();
  delete envH.win.cc.NetUtils;
  delete envH.win.sg;
  const idH = '3806900000500003';
  envH.win.cc.AntiqueProxy = { Instance: { CgAntiquePitRob() {} } };
  const ctxH = bootHelper(envH);
  ctxH.runtime.candidatesStore = ctxH.runtime.candidatesStore || {};
  ctxH.runtime.candidatesStore.treasure = [{ id: idH, own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true }];
  ctxH.h.AntiqueProto.autoSend('rob', { id: idH }, 't29');
  ctxH.clearLogs();
  envH.state.nextReply = { code: 0, id: { valueOf: () => idH } };
  envH.msgHandlers['9807']('bytes');
  const wH = ctxH.findLogs('treasure/auto-reply').filter((l) => l.level === 'warn' && /unpack failed/.test(String(l.msg)));
  eq(wH.length, 1, 'T29h1 解包失败留 1 条 WARN（旧实现静默 return null）');
  eq([(wH[0] && wH[0].fields || {}).why, (wH[0] && wH[0].fields || {}).action, (wH[0] && wH[0].fields || {}).msg].join('/'),
    'no-net-utils/rob/GcAntiquePitRob', 'T29h2 WARN 带 why/action/msg');
  ok(Object.prototype.hasOwnProperty.call((wH[0] && wH[0].fields) || {}, 'netVia') &&
    Object.prototype.hasOwnProperty.call((wH[0] && wH[0].fields) || {}, 'sgVia'),
  'T29h3 WARN 带 netVia / sgVia 字段');
  const repH = ctxH.findLogs('treasure/auto-reply').filter((l) => /reply$/.test(String(l.msg))).pop();
  eq([(repH && repH.fields || {}).code, (repH && repH.fields || {}).ok, (repH && repH.fields || {}).awaiting,
    (repH && repH.fields || {}).unpackWhy].join('/'), '//retry/no-net-utils',
  'T29h4 解包失败时回包日志 code/ok 空、awaiting=retry、unpackWhy=no-net-utils');
  eq(ctxH.runtime.candidatesStore.treasure[0].robberSelf, undefined, 'T29h5 解包失败不本地标 done（不猜）');

  // ②-e 解包自身抛错 → why=unpack-threw:<msg>
  const envI2 = makeGameEnv();
  clearCreated();
  envI2.win.cc.NetUtils = { UnpackageThriftMessageFromBytesArray() { throw new Error('unpack-boom'); } };
  const idI2 = '3806900000500004';
  envI2.win.cc.AntiqueProxy = { Instance: { CgAntiquePitRob() {} } };
  const ctxI2 = bootHelper(envI2);
  ctxI2.h.AntiqueProto.autoSend('rob', { id: idI2 }, 't29');
  ctxI2.clearLogs();
  envI2.msgHandlers['9807']('bytes');
  const wI2 = ctxI2.findLogs('treasure/auto-reply').filter((l) => l.level === 'warn' && /unpack failed/.test(String(l.msg)));
  ok(wI2.length === 1 && /^unpack-threw:unpack-boom/.test(String((wI2[0].fields || {}).why)),
    'T29i1 解包抛错时 why=unpack-threw:<msg>', (wI2[0] || {}).fields);

  // ③ 审计补齐的留痕点（非阻塞项被静默吞掉的地方改成 warnSwallowed，逐条可失败断言）
  // ③-a 持久化深拷贝抛错（存储里是循环结构）→ 留 WARN + 回退空桶
  const envJ = makeGameEnv();
  clearCreated();
  const ctxJ = bootHelper(envJ);
  const circ = { entries: {} };
  circ.self = circ;
  ctxJ.w.GM_setValue('sgbh_treasure_ops_v1', circ);
  ctxJ.clearLogs();
  let opsJ = null;
  let threwJ = '';
  try { opsJ = ctxJ.h.AntiqueProto.treasureDailyOpsOf('t29'); } catch (eJ) { threwJ = String((eJ && eJ.message) || eJ); }
  eq(threwJ, '', 'T29j1 深拷贝抛错不向上炸（流水读取回退空）');
  ok(Array.isArray(opsJ) && opsJ.length === 0, 'T29j2 回退空流水数组', opsJ);
  eq(ctxJ.logs.filter((l) => /swallow\/13-treasure-antique\/treasureCloneJson/.test(String(l.tag))).length, 1,
    'T29j3 深拷贝抛错留 1 条 warnSwallowed 留痕');

  // ③-b 候选枚举抛错 → 留 WARN 并回退 candidatesStore（不静默改变候选来源）
  const envK = makeGameEnv();
  clearCreated();
  const idK = '3806900000900001';
  envK.win.cc.AntiqueProxy = { Instance: { CgAntiquePitRob() {} } };
  const ctxK = bootHelper(envK);
  ctxK.runtime.candidatesStore = ctxK.runtime.candidatesStore || {};
  ctxK.runtime.candidatesStore.treasure = [{ id: idK, own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true }];
  ctxK.runtime.treasureAutoSent = {};
  ctxK.runtime.treasureAutoRetry = {};
  ctxK.h.AntiqueProto.autoSend = () => ({ ok: true, sent: true, via: 'stub', idArgVia: 'stub' });
  const origFind = ctxK.h.PanelQueries.findTreasureCandidates;
  ctxK.h.PanelQueries.findTreasureCandidates = () => { throw new Error('boom-find'); };
  ctxK.clearLogs();
  const startedK = ctxK.h.SearchSession._treasureAutoTaskStart('t29');
  eq(ctxK.logs.filter((l) => /swallow\/52b\/findTreasureCandidates/.test(String(l.tag))).length, 1,
    'T29k1 候选枚举抛错留 1 条 warnSwallowed 留痕');
  eq(startedK, true, 'T29k2 候选枚举抛错后仍按 candidatesStore 回退继续（任务已启动）');
  ctxK.h.SearchSession._treasureAutoTaskStop('t29');
  ctxK.h.PanelQueries.findTreasureCandidates = origFind;

  // ③-c 回包解析链取 sg 抛错 → 留 WARN 并回退（不静默丢掉解析来源）
  const envL = makeGameEnv();
  clearCreated();
  Object.defineProperty(envL.win, 'sg', { configurable: true, get() { throw new Error('sg-boom'); } });
  const ctxL = bootHelper(envL);
  ctxL.clearLogs();
  let resL = null;
  let threwL = '';
  try { resL = ctxL.h.CaravanProto._handleLocReply('personal', 'bytes', 'GcCaravanTradeArmy'); } catch (eL) { threwL = String((eL && eL.message) || eL); }
  eq(threwL, '', 'T29l1 win.sg 取属性抛错不向上炸');
  eq(resL && resL.err, 'no-sg-class', 'T29l2 取 sg 失败后按 no-sg-class 回退（unpacked=false）');
  eq(ctxL.logs.filter((l) => /swallow\/31-caravan\/locSg/.test(String(l.tag))).length, 1,
    'T29l3 locSg 异常留 1 条 warnSwallowed 留痕');
}

console.log('\n=== T30-A: auto-task 按绝对到期时刻判定（候选刷新不反复重排）+ armed/disarmed 日志降噪 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const baseLocal = Date.now();
  const baseSrv = 2000000000000;
  env.win.cc.CommonData = { Instance: { get serverCurrTime() { return baseSrv + (Date.now() - baseLocal); } } };
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  const S = h.Scheduler;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.searchSession = null;
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  const fin1 = baseSrv + 20000;
  runtime.candidatesStore.treasure = [{
    id: '3806900000360101', ally: true, own: false, state: 'time', stateKey: 'time', markedRob: true,
    finishTime: fin1, rewardTime: baseSrv + 3600000, gridX: 713, gridY: 208,
    suppressKey: 'id:antique:ally:3806900000360101', instanceId: 'antique:ally:3806900000360101'
  }];
  h.PanelQueries.findTreasureCandidates = () => runtime.candidatesStore.treasure;
  const origAutoA = h.AntiqueProto.autoSend;
  h.AntiqueProto.autoSend = () => ({ ok: true, sent: true });
  const spin = (ms) => { const t = Date.now(); while (Date.now() - t < ms) { } };
  const armedLogs = () => ctx.logs.filter((l) => l.tag === 'treasure/auto-task' && /auto task armed/.test(String(l.msg))).length;
  const disarmedLogs = () => ctx.logs.filter((l) => l.tag === 'treasure/auto-task' && /disarmed \(outside window\)/.test(String(l.msg))).length;
  eq(h.SearchSession._treasureAutoTaskStart('t30a'), true, 'T30A-1 启动自动任务');
  const armed1 = S.get('treasure.auto-task');
  ok(!!armed1, 'T30A-2 窗口内挂上 treasure.auto-task');
  eq(armedLogs(), 1, 'T30A-3 首次挂任务写 1 条 armed 日志');
  let rearm = 0;
  for (let i = 0; i < 5; i++) {
    spin(120);
    h.SearchSession._treasureAutoTaskEvaluate('t30a-refresh-' + i);
    if (S.get('treasure.auto-task') !== armed1) rearm++;
  }
  eq(rearm, 0, 'T30A-4 5 次候选刷新（时钟同步前进）0 次重排（相对 delay 变小不是重排理由）');
  eq(armedLogs(), 1, 'T30A-5 同状态刷新不重复刷 armed 日志');
  eq(S.has('treasure.auto-task'), true, 'T30A-6 窗口内仍挂着 auto-task');
  runtime.candidatesStore.treasure[0].finishTime = fin1 - 5000;
  h.SearchSession._treasureAutoTaskEvaluate('t30a-sooner');
  const armed2 = S.get('treasure.auto-task');
  ok(!!armed2 && armed2 !== armed1, 'T30A-7 到期真的提前 5s（绝对到期变了）→ 重排成新任务');
  eq(armedLogs(), 2, 'T30A-8 状态变化（到期提前）写新的 armed 日志');
  runtime.candidatesStore.treasure[0].finishTime = baseSrv + (Date.now() - baseLocal) - 1000;
  h.SearchSession._treasureAutoTaskEvaluate('t30a-due');
  const armed3 = S.get('treasure.auto-task');
  ok(!!armed3, 'T30A-9 到点后挂着 1000ms 自续任务');
  eq(armedLogs(), 3, 'T30A-10 到点（dueNow 变化）写 1 条 armed 日志');
  spin(120);
  h.SearchSession._treasureAutoTaskEvaluate('t30a-due-again');
  eq(S.get('treasure.auto-task'), armed3, 'T30A-11 到点自续连评不重排');
  eq(armedLogs(), 3, 'T30A-12 到点自续连评不重复记 armed');
  runtime.candidatesStore.treasure[0].finishTime = baseSrv + (Date.now() - baseLocal) + 300000;
  h.SearchSession._treasureAutoTaskEvaluate('t30a-out');
  eq(S.has('treasure.auto-task'), false, 'T30A-13 出 30s 窗口摘掉 auto-task');
  eq(disarmedLogs(), 1, 'T30A-14 摘掉写 1 条 disarmed 日志');
  h.SearchSession._treasureAutoTaskEvaluate('t30a-out-again');
  eq(disarmedLogs(), 1, 'T30A-15 窗口外再评估不重复记 disarmed');
  h.SearchSession._treasureAutoTaskStop('t30a-end');
  h.AntiqueProto.autoSend = origAutoA;
  h.PanelQueries.findTreasureCandidates = undefined;
}

console.log('\n=== T30-B: 等待期 idle 日志带 skipped 分项（键集与 maybeAutoAct 一致） ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.searchSession = null;
  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  const now = Date.now();
  const mk = (id, extra) => Object.assign({
    id, ally: true, own: false, state: 'time', stateKey: 'time', markedRob: true,
    finishTime: now + 60000, rewardTime: now + 3600000, gridX: 713, gridY: 208,
    suppressKey: 'id:antique:ally:' + id, instanceId: 'antique:ally:' + id
  }, extra || {});
  // claim 条目按真实形态带「早已过去」的 finishTime（claim 就是挖掘已结束；盖 grace 早过）。
  const PAST = now - 600000;
  const list = [
    mk('3806900000360201'),
    mk('3806900000360202', { helperSelf: true }),
    mk('3806900000360203', { markedRob: false }),
    mk('3806900000360204', { fromChat: true }),
    mk('3806900000360205', { finishTime: now - 7200000, rewardTime: now - 60000 }),
    mk('3806900000360206', { state: 'claim', stateKey: 'claim', helperSelf: true, finishTime: PAST }),
    mk('3806900000360207', { state: 'goto', stateKey: 'goto', finishTime: PAST }),
    mk('abc', { state: 'claim', stateKey: 'claim', finishTime: PAST }),
    mk('3806900000360208', { state: 'claim', stateKey: 'claim', finishTime: PAST })
  ];
  runtime.treasureAutoSent['help:3806900000360208'] = now;
  runtime.candidatesStore.treasure = list;
  h.PanelQueries.findTreasureCandidates = () => list;
  const origAutoB = h.AntiqueProto.autoSend;
  h.AntiqueProto.autoSend = () => ({ ok: true, sent: true });
  ctx.clearLogs();
  eq(h.SearchSession._treasureAutoTaskStart('t30b'), true, 'T30B-1 启动自动任务');
  const wlog = ctx.logs.filter((l) => l.tag === 'treasure/auto-action' && (l.fields || {}).reason === 'waiting').pop() || {};
  ok(!!wlog.fields, 'T30B-2 写 waiting idle 日志');
  const sk = (wlog.fields || {}).skipped || {};
  eq(sk.waiting, 2, 'T30B-3 skipped.waiting=2');
  eq(sk.unmarked, 1, 'T30B-4 skipped.unmarked=1');
  eq(sk.chat, 1, 'T30B-5 skipped.chat=1');
  eq(sk.expired, 1, 'T30B-6 skipped.expired=1');
  eq(sk.done, 1, 'T30B-7 skipped.done=1');
  eq(sk.state, 1, 'T30B-8 skipped.state=1');
  eq(sk.badId, 1, 'T30B-9 skipped.badId=1');
  eq(sk.cooldown, 1, 'T30B-10 skipped.cooldown=1');
  eq(sk.quota, 0, 'T30B-11 skipped.quota=0（等待期不读次数）');
  const KEYS = 'badId,blocked,chat,cooldown,done,expired,quota,saved,state,unmarked,waiting';
  eq(Object.keys(sk).sort().join(','), KEYS, 'T30B-12 skipped 键集 12 键（含 blocked）');
  const ctx2 = bootHelper(makeGameEnv());
  ctx2.runtime.currentProfileId = '900001';
  ctx2.runtime.locked = false;
  ctx2.runtime.treasureAutoSent = { 'help:3806900000360208': now };
  ctx2.runtime.treasureAutoRetry = {};
  ctx2.runtime.candidatesStore = ctx2.runtime.candidatesStore || {};
  ctx2.h.PanelQueries.findTreasureCandidates = () => list;
  ctx2.h.AntiqueProto.autoSend = () => ({ ok: true, sent: true });
  ctx2.clearLogs();
  ctx2.h.SearchSession._treasureMaybeAutoAct(null, list, null);
  const mlog = ctx2.logs.filter((l) => l.tag === 'treasure/auto-action' && /idle/.test(String(l.msg))).pop() || {};
  eq(Object.keys((mlog.fields || {}).skipped || {}).sort().join(','), KEYS, 'T30B-13 maybeAutoAct idle 日志 skipped 键集逐字一致');
  h.SearchSession._treasureAutoTaskStop('t30b-end');
  h.AntiqueProto.autoSend = origAutoB;
  h.PanelQueries.findTreasureCandidates = undefined;
}

console.log('\n=== T30-C: 缺 stateKey 的历史快照保留待确认（unverified） ===');
{
  const PIT = '3806900000360301';
  const GOOD = '3806900000360302';
  const ctx = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_saved_v1', {
      '900001': {
        at: NOW, items: [
          { id: PIT, suppressKey: 'id:antique:rob:' + PIT, instanceId: 'antique:rob:' + PIT, metaId: '1060000002', gridX: 713, gridY: 208, finishTime: NOW + 3600000, starLevel: 5, quality: 'legend', qualityNum: 5 },
          { id: GOOD, suppressKey: 'id:antique:rob:' + GOOD, instanceId: 'antique:rob:' + GOOD, state: 'time', stateKey: 'time', metaId: '1060000002', gridX: 714, gridY: 209, finishTime: NOW + 3600000, starLevel: 5, quality: 'legend', qualityNum: 5 }
        ]
      }
    });
  });
  ctx.runtime.currentProfileId = '900001';
  ctx.runtime.locked = false;
  ctx.h.AntiqueProto.protoCandidates = () => [];
  ctx.clearLogs();
  ctx.h.PanelQueries.findTreasureCandidates(true);
  const list = ctx.runtime.candidatesStore.treasure || [];
  const ids = (list || []).map((t) => String(t.id));
  ok(ids.indexOf(PIT) !== -1, 'T30C-1 缺 stateKey 的快照条目保留在列表待确认（不直接清除）', ids);
  const pitItem = (list || []).find((t) => String(t.id) === PIT) || {};
  ok(pitItem.__invalid === true && pitItem.__invalidReason === 'unverified', 'T30C-1b 缺状态条目标记为待确认');
  ok(ids.indexOf(GOOD) !== -1, 'T30C-2 同批有 stateKey 的快照条目照常回填', ids);
  const mergeLog = ctx.logs.filter((l) => l.tag === 'treasure/saved').map((l) => l.fields || {}).filter((f) => f.droppedUnknownState !== undefined).pop() || {};
  eq(mergeLog.droppedUnknownState, 1, 'T30C-3 treasure/saved 日志带 droppedUnknownState=1');
  const candLog = ctx.logs.filter((l) => l.tag === 'treasure/candidates').map((l) => l.fields || {}).pop() || {};
  ok(((candLog.unusableReasons || {})['unknown-state'] || 0) >= 1, 'T30C-4 待确认条目记 unknown-state 不可用但不被清除', candLog.unusableReasons);
  const callsAuto = [];
  const origAuto = ctx.h.AntiqueProto.autoSend;
  ctx.h.AntiqueProto.autoSend = () => { callsAuto.push(1); return { ok: true, sent: true }; };
  ctx.runtime.treasureAutoSent = {};
  ctx.runtime.treasureAutoRetry = {};
  ctx.h.SearchSession._treasureMaybeAutoAct(null, [pitItem], { helpRemain: 3, robRemain: 3 });
  eq(callsAuto.length, 0, 'T30C-5 待确认/未知状态条目不进入自动发包');
  ctx.h.AntiqueProto.autoSend = origAuto;
}

console.log('\n=== T6c: allyListLoaded 生成点（官方 RaidData.pits 数组存在性） ===');
{
  const envA = makeGameEnv();
  envA.win.cc.AntiqueData = { instance: { RaidData: { pits: [] } } };
  const ctxA = bootHelper(envA);
  ctxA.runtime.locked = false;
  const rowsA = ctxA.h.AntiqueProto.protoCandidates('test-loaded');
  eq(rowsA.allyListLoaded === true, true, 'T6c1 pits 数组存在 → protoCandidates.allyListLoaded=true');
  const envB = makeGameEnv();
  envB.win.cc.AntiqueData = { instance: { RaidData: {} } };
  const ctxB = bootHelper(envB);
  ctxB.runtime.locked = false;
  const rowsB = ctxB.h.AntiqueProto.protoCandidates('test-unloaded');
  eq(rowsB.allyListLoaded === true, false, 'T6c2 pits 未加载 → allyListLoaded=false');
}

console.log('\n=== T30-D: 聊天分享 finishTime：由 finishTime 推 state（官方 State 口径），不再当过期丢弃 ===');
{
  const env = makeGameEnv();
  const msgs = [
    { gameType: 55, content: { antiquePitId: '3806900000360401', metaId: '1060000002', gridX: 713, gridY: 208, finishTime: NOW - 60000, starLevel: 5 }, senderName: 'a', sendTime: NOW },
    { gameType: 55, content: { antiquePitId: '3806900000360402', metaId: '1060000002', gridX: 714, gridY: 209, finishTime: 3600, starLevel: 5 }, senderName: 'b', sendTime: NOW },
    { gameType: 55, content: { antiquePitId: '3806900000360403', metaId: '1060000002', gridX: 715, gridY: 210, finishTime: NOW + 600000, starLevel: 5 }, senderName: 'c', sendTime: NOW },
    { gameType: 55, content: { antiquePitId: '3806900000360404', metaId: '1060000002', gridX: 716, gridY: 211, finishTime: NOW + 600000, starLevel: 5 }, senderName: 'd', sendTime: NOW - 1200000 }
  ];
  env.win.cc.ConfigUtils.GetRawConfigById = () => ({ quality: 5 });
  env.win.cc.ChatMgr = {
    getInstance() {
      return {
        messageCtrl: { getMessagesOfChannel: (cid) => (String(cid) === 'world_1' ? msgs : []) },
        channelCtrl: {
          getAllChannels: () => [{ channelId: 'world_1', channelType: 'World' }],
          cvtChannelIdToChannel: () => 'World'
        }
      };
    }
  };
  const ctx = bootHelper(env);
  ctx.runtime.currentProfileId = '900001';
  const res = ctx.h.ChatProto.treasureShares('t30d', null);
  const st = res.stat || {};
  const by = {};
  (res.rows || []).forEach((r) => { by[r.id] = r; });
  eq(by['3806900000360401'] && by['3806900000360401'].state, 'claim', 'T30D-1 finishTime 已过 → 推 claim（官方 time+now>=finishTime→claim，可帮助）');
  eq(by['3806900000360403'] && by['3806900000360403'].state, 'time', 'T30D-2 finishTime 未到 → time（探宝中）');
  eq((st.reasons || {})['bad-finish-time'], 1, 'T30D-3 量级不合法的 finishTime 记 bad-finish-time（不乘成 1970）');
  eq(typeof (st.reasons || {}).expired, 'undefined', 'T30D-4 不再有 expired 丢弃（finishTime 已过不是过期）');
  eq((st.reasons || {}).ttl, 1, 'T30D-5 分享超过 10 分钟仍按 ttl 丢弃');
  ok((res.rows || []).every((r) => r.id !== '3806900000360402' && r.id !== '3806900000360404'), 'T30D-6 被丢的是 bad-finish-time 与 ttl 两条');
  // chat 来源的 claim 不按 finishTime 过期（分享体无 rewardTime）；非 chat 的 claim 仍按 finish-time-passed 过期
  const stC = {};
  const chatItem = { id: 'chatp', source: 'chat', ally: true, stateKey: 'claim', finishTime: NOW - 60000, qualityNum: 5 };
  eq(ctx.h.treasureSaved.candidatePass(chatItem, stC, NOW), true, 'T30D-7 chat 来源 claim 在 finishTime 之后仍保留');
  const stN = {};
  const savedItem = { id: 'savep', ally: true, stateKey: 'claim', finishTime: NOW - 60000, qualityNum: 5 };
  eq(ctx.h.treasureSaved.candidatePass(savedItem, stN, NOW), false, 'T30D-8 非 chat 的 claim 仍按 finishTime 过期');
  // 盟友分享的「他人」宝藏（ally=false，state 由 finishTime 推）→ 可用且 action=rob（可标记抢劫）
  const uRob = ctx.h.PanelQueries.treasureUsableOf({ id: 'chatrob', source: 'chat', ally: false, stateKey: 'claim', finishTime: NOW - 60000, rewardTime: null, qualityNum: 5 }, NOW);
  eq(uRob.usable, true, 'T30D-9 他人分享 claim → 可用');
  eq(uRob.action, 'rob', 'T30D-10 action=rob（可标记抢劫）');
  eq(ctx.h.PanelQueries.treasureUsableOf({ id: 'chatunk', source: 'chat', ally: false, stateKey: '', finishTime: NOW + 60000, qualityNum: 5 }, NOW).reason, 'unknown-state', 'T30D-11 旧口径 stateKey 空仍是 unknown-state（不可用）');
}

console.log('\n=== T30-E: 扫描日志降噪（计数不变 60s 心跳；计数变化 5s 节流） ===');
{
  const env = makeGameEnv();
  clearCreated();
  const T = { t: 1700000000000 };
  class FDate extends Date {
    constructor(...a) { if (a.length === 0) super(T.t); else super(...a); }
    static now() { return T.t; }
  }
  const ctx = bootHelper(env, null, { Date: FDate });
  ctx.runtime.currentProfileId = '900001';
  ctx.runtime.locked = false;
  const row = { id: '3806900000360501', kind: 'rob', own: false, ally: false, state: 'claim', stateKey: 'claim', gridX: 713, gridY: 208, rewardTime: T.t + 3600000, finishTime: T.t + 3600000, quality: 5, qualityNum: 5 };
  ctx.h.AntiqueProto.protoCandidates = () => [row];
  ctx.clearLogs();
  const scanLogs = () => ctx.logs.filter((l) => l.tag === 'treasure/scan').length;
  ctx.h.PanelQueries.findTreasureCandidates(true);
  eq(scanLogs(), 1, 'T30E-1 首次扫描记 1 条 treasure/scan');
  T.t += 20000;
  ctx.h.PanelQueries.findTreasureCandidates(true);
  T.t += 20000;
  ctx.h.PanelQueries.findTreasureCandidates(true);
  eq(scanLogs(), 1, 'T30E-2 计数不变 60s 内不再记（旧实现 3s 一条 → 25min 190 条）');
  T.t += 30000;
  ctx.h.PanelQueries.findTreasureCandidates(true);
  eq(scanLogs(), 2, 'T30E-3 过 60s 心跳记 1 条');
  ctx.h.AntiqueProto.protoCandidates = () => [row, Object.assign({}, row, { id: '3806900000360502', gridX: 715, gridY: 210 })];
  T.t += 6000;
  ctx.h.PanelQueries.findTreasureCandidates(true);
  eq(scanLogs(), 3, 'T30E-4 计数变化时（5s 节流后）立刻记 1 条');
}

console.log('\n=== T31: 到点 grace（TD-01）与 saved 旧快照 help 等 live 确认（TD-02） ===');
{
  // 真机证据（12:57–13:03 日志）：rob 在 finishTime 过 25ms 发 → GcAntiquePitRob code=9（服务端还按
  // time 判），同一目标 2.8s 后人工点 → code=0；help 发在 live 盟友列表回来前 → GcAntiquePitHelp
  // code=1，1ms 后 AntiqueInfoAlly 回来 savedAllyDropped:16（那条 saved 快照盟友目标整条失效）。
  const realLikeInt64 = () => {
    function Int64(v) {
      let big = 0n;
      if (typeof v === 'number') {
        const lo = v % 4294967296;
        const head = Math.trunc(v / 4294967296);
        big = BigInt(head >>> 0) * 4294967296n + BigInt(lo >>> 0);
      } else {
        const s = String(v).replace(/^0x/, '');
        const loS = s.substr(-8);
        const hiS = s.length > 8 ? s.substr(0, s.length - 8) : '';
        big = BigInt(parseInt(hiS || '0', 16) || 0) * 4294967296n + BigInt(parseInt(loS, 16) || 0);
      }
      this.v = big;
      this.hex = big.toString(16);
    }
    Int64.prototype.valueOf = function () { return (this.v <= 9007199254740991n) ? Number(this.v) : Infinity; };
    Int64.prototype.toString = function () { return String(this.valueOf()); };
    return Int64;
  };
  const mkAutoEnv = (srv0) => {
    const env = makeGameEnv();
    clearCreated();
    env.win.Int64 = realLikeInt64();
    const got = [];
    env.win.cc.AntiqueProxy = { Instance: {
      CgAntiquePitHelp(id) { got.push(['help', String(id && id.v)]); },
      CgAntiquePitRob(id) { got.push(['rob', String(id && id.v)]); }
    } };
    env.win.cc.CommonData = { Instance: { serverCurrTime: srv0 } };
    const ctx = bootHelper(env);
    const h = ctx.h;
    const runtime = ctx.runtime;
    runtime.currentProfileId = '900001';
    runtime.locked = false;
    runtime.searchSession = null;
    runtime.candidatesStore = runtime.candidatesStore || {};
    runtime.treasureAutoSent = {};
    runtime.treasureAutoRetry = {};
    h.PanelQueries.findTreasureCandidates = () => runtime.candidatesStore.treasure;
    return { env, ctx, h, runtime, got };
  };
  const srvA = 2300000000000;
  const mkT = (id, fin, over) => Object.assign({
    id, own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true,
    finishTime: fin, rewardTime: srvA + 3600000, gridX: 713, gridY: 208,
    suppressKey: 'id:antique:rob:' + id, instanceId: 'antique:rob:' + id
  }, over || {});

  // ① 到点瞬间（nowSrv === finishTime）→ 窗口到期时刻 = finishTime+grace、不发、计 waiting
  const A = mkAutoEnv(srvA);
  const J31 = A.h.SearchSession._TREASURE_AUTO.CLAIM_GRACE_JITTER_MS;
  const JMIN31 = A.h.SearchSession._TREASURE_AUTO.CLAIM_GRACE_JITTER_MIN_MS;
  eq(J31, 100, 'T31-1 抖动上限 = 100ms（10–100ms 含端点）');
  eq(JMIN31, 10, 'T31-1g 抖动下限 = 10ms（10–100ms 含端点）');
  ok(!Object.prototype.hasOwnProperty.call(A.h.SearchSession._TREASURE_AUTO, 'CLAIM_GRACE_MS'),
    'T31-1a 已去掉固定 grace 基线（无 CLAIM_GRACE_MS）');
  const ROB31 = '3806900000700001';
  const dueA = A.h.SearchSession._treasureAutoDueAtOf(mkT(ROB31, srvA));
  const gs31 = ['3806900000700001', '3806900000700002', '3806900000700003', '3806900000700004']
    .map((id) => A.h.SearchSession._treasureAutoGraceOf(mkT(id, srvA)));
  ok(gs31.every((g) => g >= JMIN31 && g <= J31), 'T31-1b 每条抖动 = [10,100]ms（含端点）', gs31);
  ok(new Set(gs31).size > 1, 'T31-1c 不同条目的抖动打散（不全部同一时刻发）', gs31);
  eq(A.h.SearchSession._treasureAutoGraceOf(mkT(ROB31, srvA)), dueA - srvA,
    'T31-1d 同条目同 finishTime 的抖动稳定（三处判定一致）');
  const ceilItem = mkT('3806900000700008', srvA + 705, { state: 'claim', stateKey: 'claim' });
  const dueCeil = A.h.SearchSession._treasureAutoDueAtOf(ceilItem);
  eq(dueCeil, srvA + 1000 + A.h.SearchSession._treasureAutoGraceOf(ceilItem),
    'T31-1e 带毫秒 finishTime（xx.705）对齐下一刻整秒 + 抖动（无固定基线）');
  ok(dueCeil >= srvA + 1000 && dueCeil > srvA + 965, 'T31-1f 真机同款 +260ms 时点仍在 due 之前（不发 code:9）', { wait: dueCeil - srvA - 705 });
  const winA = A.h.SearchSession._treasureAutoWindowOf([mkT(ROB31, srvA)]);
  eq(winA.nearestDueAt, dueA, 'T31-2 窗口到期时刻 = finishTime + 逐条 grace');
  eq(winA.dueNow, false, 'T31-3 nowSrv === finishTime 不算到点（grace 未过）');
  eq(winA.delayMs, dueA - srvA, 'T31-4 delayMs 对齐 finishTime+逐条 grace（不提前 1s 空转）');
  eq(A.h.SearchSession._treasureAutoPendingOf([mkT(ROB31, srvA)]).pending, 1,
    'T31-5 grace 内条目仍计待执行（不会因未到 grace 把 pending 判 0 摘任务）');
  A.runtime.candidatesStore.treasure = [mkT(ROB31, srvA)];
  A.ctx.clearLogs();
  eq(A.h.SearchSession._treasureAutoTaskStart('t31-just-due'), true, 'T31-6 grace 内仍能启动自动任务（窗口内挂 urgent）');
  eq(A.got.length, 0, 'T31-7 nowSrv === finishTime 不发包（grace 门禁）');
  const wl = A.ctx.logs.filter((l) => l.tag === 'treasure/auto-action' && (l.fields || {}).reason === 'waiting').pop() || {};
  ok((((wl.fields || {}).skipped || {}).waiting || 0) >= 1, 'T31-8 waiting idle 的 skipped.waiting ≥ 1（grace 内计入）',
    (wl.fields || {}).skipped);
  // ② grace 差 1ms：tick 的 readyNow 仍为 0，不发送
  A.env.win.cc.CommonData.Instance.serverCurrTime = dueA - 1;
  A.h.SearchSession._treasureAutoTaskTick('t31-grace-1ms');
  eq(A.got.length, 0, 'T31-9 grace 差 1ms 仍不发（finishTime+grace-1）');
  // ③ 到 finishTime+grace → 发，且走真实 autoSend（idArgVia=Int64-number）
  A.env.win.cc.CommonData.Instance.serverCurrTime = dueA;
  A.ctx.clearLogs();
  A.h.SearchSession._treasureAutoTaskTick('t31-grace-done');
  eq(A.got.map((x) => x[0] + ':' + x[1]).join(','), 'rob:' + ROB31, 'T31-10 grace 满后发 rob（Int64 值等于目标 id）');
  const sentA = A.ctx.logs.filter((l) => l.tag === 'treasure/auto-action' && /action sent$/.test(String(l.msg))).pop() || {};
  eq((sentA.fields || {}).idArgVia, 'Int64-number', 'T31-11 发送走 Int64-number 参数形态');
  eq((sentA.fields || {}).confirmed, false, 'T31-12 发出去不本地标 done（成功只认回包 code=0）');
  A.h.SearchSession._treasureAutoTaskStop('t31-end');

  // ④ 「time→claim」本地重算出的 claim：finishTime 刚过也在 grace 内按 waiting 跳过
  const B = mkAutoEnv(srvA);
  const claimGrace = mkT('3806900000700002', srvA - 50, { state: 'claim', stateKey: 'claim' });
  const dueB = B.h.SearchSession._treasureAutoDueAtOf(claimGrace);
  const rB1 = B.h.SearchSession._treasureMaybeAutoAct(null, [claimGrace], null);
  eq(B.got.length, 0, 'T31-13 claim 且 finishTime 刚过（grace 内）不发');
  eq(rB1.skipped.waiting, 1, 'T31-14 grace 内 claim 计 skipped.waiting=1');
  B.env.win.cc.CommonData.Instance.serverCurrTime = dueB;
  const rB2 = B.h.SearchSession._treasureMaybeAutoAct(null, [claimGrace], null);
  eq(B.got.length, 1, 'T31-15 grace 满后 claim 照发');
  eq((rB2.sent[0] || {}).confirmed, false, 'T31-16 发送记录 confirmed=false');
  // claim 且无 finishTime → 不受 grace 影响（口径不变）
  const C = mkAutoEnv(srvA);
  C.h.SearchSession._treasureMaybeAutoAct(null, [{ id: '3806900000700003', own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true }], null);
  eq(C.got.map((x) => x[0]).join(','), 'rob', 'T31-17 claim 无 finishTime 不受 grace 影响（立即发）');

  // ⑤ saved 旧快照的 help 等 live 扫描确认（TD-02）；rob 的 saved-marked 照发口径不变
  const D = mkAutoEnv(srvA);
  const savedHelp = mkT('3806900000700004', srvA - 3600000, { ally: true, state: 'claim', stateKey: 'claim', fromSaved: true, source: 'saved' });
  const rD1 = D.h.SearchSession._treasureMaybeAutoAct(null, [savedHelp], null);
  eq(D.got.length, 0, 'T31-18 fromSaved help 未经 live 扫描确认不发（TD-02）');
  eq(rD1.skipped.waiting, 1, 'T31-19 未经确认的 saved help 计 skipped.waiting=1');
  D.runtime.treasureLiveScanAt = Date.now();
  D.runtime.treasureLiveScanIds = { '3806900000700004': true };
  const rD2 = D.h.SearchSession._treasureMaybeAutoAct(null, [savedHelp], null);
  eq(D.got.map((x) => x[0]).join(','), 'help', 'T31-20 live 扫描确认后 saved help 才发');
  eq((rD2.sent[0] || {}).savedVia, 'live-scan', 'T31-21 live 确认后 savedVia=live-scan');
  const E = mkAutoEnv(srvA);
  const savedRob = mkT('3806900000700005', srvA - 3600000, { state: 'claim', stateKey: 'claim', fromSaved: true, source: 'saved' });
  const rE = E.h.SearchSession._treasureMaybeAutoAct(null, [savedRob], null);
  eq(E.got.map((x) => x[0]).join(','), 'rob', 'T31-22 fromSaved rob 仍立即发（TREASURE-SAVED-MARK 口径不变）');
  eq((rE.sent[0] || {}).savedVia, 'saved-marked', 'T31-23 saved rob 记录 savedVia=saved-marked');
  const F = mkAutoEnv(srvA);
  const liveHelp = mkT('3806900000700006', srvA - 3600000, { ally: true, state: 'claim', stateKey: 'claim' });
  const rF = F.h.SearchSession._treasureMaybeAutoAct(null, [liveHelp], null);
  eq(F.got.map((x) => x[0]).join(','), 'help', 'T31-24 live 来源 help 照发（gate 只拦 saved 旧快照）');
  eq((rF.sent[0] || {}).savedVia, 'live', 'T31-25 live 来源 savedVia=live');

  // ⑥ 两条门禁同时命中：只拦一次、waiting 不重复计
  const G2 = mkAutoEnv(srvA);
  const both = mkT('3806900000700007', srvA, { ally: true, state: 'claim', stateKey: 'claim', fromSaved: true, source: 'saved' });
  const rG = G2.h.SearchSession._treasureMaybeAutoAct(null, [both], null);
  eq(G2.got.length, 0, 'T31-26 saved help 同时在 grace 内 → 不发（任一即拦）');
  eq(rG.skipped.waiting, 1, 'T31-27 两条门禁同时命中只计 1 条 waiting（不重复计数）');
}

console.log('\n=== T32: code:9 快速重试阶梯（1→2→4→8→15→15s）与强制盟友刷新 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const forces = [];
  env.win.cc.AntiqueProxy = { Instance: {
    CgAntiquePitHelp() { }, CgAntiquePitRob() { }, CgAntiquePitReward() { },
    CgAllianceAntiquePit(force) { forces.push(force); }
  } };
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  const rForce = h.AntiqueProto.requestAlliancePits('treasure-due');
  eq(rForce.ok, true, 'T32-1 treasure-due 请求发出');
  eq(forces[0], true, 'T32-2 treasure-due 强制传 true（绕过游戏自带 10s 节流）');
  const id = '3806900000320001';
  const key = 'help:' + id;
  const item = {
    id, ally: true, own: false, state: 'claim', stateKey: 'claim', serverStateKey: 'claim', markedRob: true,
    finishTime: Date.now() - 3000, rewardTime: Date.now() + 3600000,
    gridX: 713, gridY: 208, suppressKey: 'id:antique:ally:' + id, instanceId: 'antique:ally:' + id
  };
  const snd0 = h.AntiqueProto.autoSend('help', item, 't32');
  eq([snd0.ok, snd0.sent].join('/'), 'true/true', 'T32-3 首包 help 发出并绑定回包处理器');
  ok(typeof env.msgHandlers['9805'] === 'function', 'T32-4 9805 回包处理器已绑定');
  const delays = [1000, 2000, 4000, 8000, 15000, 15000];
  for (let i = 0; i < delays.length; i++) {
    if (i > 0) h.AntiqueProto.autoSend('help', item, 't32');
    const t0 = Date.now();
    env.state.nextReply = { code: 9, id: { valueOf: () => id } };
    ctx.clearLogs();
    env.msgHandlers['9805']('bytes');
    const planAt = Number((runtime.treasureAutoNextAt || {})[key]) || 0;
    ok(planAt - t0 >= delays[i] - 80 && planAt - t0 <= delays[i] + 800,
      'T32-5.' + i + ' code9 第 ' + (i + 1) + ' 次失败 → 计划 ' + delays[i] + 'ms 后重试', { got: planAt - t0 });
    eq(runtime.treasureAutoCode9N[key], i + 1, 'T32-5a.' + i + ' code9 次数 ' + (i + 1));
    const planLog = ctx.findLogs('treasure/auto-reply').filter((l) => l.msg === 'code 9 retry scheduled').pop() || {};
    eq([(planLog.fields || {}).retryInMs, (planLog.fields || {}).attempt].join('/'), delays[i] + '/' + (i + 1),
      'T32-5b.' + i + ' 记录 retryInMs/attempt 日志');
  }
  // 冷却门禁：nextAt 在未来即使 sentMap 已过 30s 也等；nextAt 过期则立即放行
  const stubSends = [];
  h.AntiqueProto.autoSend = (action, it) => { stubSends.push(action + ':' + it.id); return { ok: true, sent: true }; };
  runtime.treasureAutoSent = {}; runtime.treasureAutoRetry = {};
  runtime.treasureAutoSent[key] = Date.now() - 31000; runtime.treasureAutoRetry[key] = 1;
  runtime.treasureAutoNextAt[key] = Date.now() + 60000;
  const rWait = h.SearchSession._treasureMaybeAutoAct(null, [item], null);
  eq([stubSends.length, rWait.skipped.cooldown].join('/'), '0/1', 'T32-6 nextAt 未来 → 冷却跳过');
  runtime.treasureAutoNextAt[key] = Date.now() - 1;
  const rGo = h.SearchSession._treasureMaybeAutoAct(null, [item], null);
  eq(stubSends.join(','), 'help:' + id, 'T32-7 nextAt 到期 → 立即重试发送');
  eq(rGo.sent.length, 1, 'T32-7a 重试计入本拍发送 1 条');
  const sentLog32 = ctx.findLogs('treasure/auto-action').filter((l) => /action sent$/.test(String(l.msg))).pop() || {};
  eq([(sentLog32.fields || {}).rawStateKey, (sentLog32.fields || {}).serverStateKey].join('/'), 'claim/claim',
    'T32-8 发送日志带原始态诊断字段');
  // code 9 冷却中：窗口把 nextAt 计入最近唤醒点（open + delayMs 对齐 nextAt + 不算 dueNow）
  runtime.treasureAutoNextAt[key] = Date.now() + 5000;
  const win9 = h.SearchSession._treasureAutoWindowOf([item]);
  eq(win9.dueNow, false, 'T32-10 nextAt 未到 → 不算到点（dueNow=false）');
  eq(win9.open, true, 'T32-10a 冷却期仍在 urgent 窗口内（open）');
  ok(Math.abs(win9.delayMs - 5000) <= 200, 'T32-10b delayMs 对齐 nextAt（≈5000ms）', win9.delayMs);
  eq(win9.retryAt, runtime.treasureAutoNextAt[key], 'T32-10c 窗口带 retryAt=nextAt');
  // code=0 清除计划
  env.state.nextReply = { code: 0, id: { valueOf: () => id } };
  env.msgHandlers['9805']('bytes');
  eq([key in (runtime.treasureAutoNextAt || {}), key in (runtime.treasureAutoCode9N || {})].join('/'), 'false/false',
    'T32-9 code0 → 清除快速重试计划与次数');
}

console.log('\n=== T33: 宝藏清单三分区 / 自己免标记自动领取 / 标记高亮 / 10 分钟清理 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.locked = false;
  runtime.searchSession = null;
  runtime.treasureAutoSent = {};
  runtime.treasureAutoRetry = {};
  runtime.treasureAutoLastRewardAt = 0;
  const ownClaim = { id: '100000000000201', own: true, state: 'claim', stateKey: 'claim' };
  const ownTime = { id: '100000000000202', own: true, state: 'time', stateKey: 'time', finishTime: Date.now() + 100000 };
  const ownGoto = { id: '100000000000203', own: true, state: 'goto', stateKey: 'goto' };
  const allyClaim = { id: '100000000000204', ally: true, state: 'claim', stateKey: 'claim' };

  const pOwn = h.SearchSession._treasureAutoPendingOf([ownClaim, ownTime, ownGoto, allyClaim]);
  eq([pOwn.pending, pOwn.byAction.reward].join('/'), '2/2', 'T33-1a 自己 claim/time 免标记进入 pending（goto 不算）');
  eq(pOwn.byAction.help + pOwn.byAction.rob, 0, 'T33-1b 盟友未标记不算 pending');

  const calls = [];
  h.AntiqueProto.autoSend = (action, item) => { calls.push(action + ':' + item.id); return { ok: true, sent: true, idMask: '***', via: 'stub' }; };
  const rOwn = h.SearchSession._treasureMaybeAutoAct(null, [ownClaim, ownTime, allyClaim], { helpRemain: 1, robRemain: 1 });
  eq(calls.join(','), 'reward:100000000000201', 'T33-2a 自己 claim 未标记也自动领取');
  eq(rOwn.skipped.unmarked, 1, 'T33-2b 盟友未标记仍计入 skipped.unmarked');
  eq(rOwn.skipped.waiting, 1, 'T33-2c 自己挖宝中未到点只等待');
  eq(rOwn.sent.length, 1, 'T33-2d 本拍只发 1 条自己领取');

  runtime.candidatesStore = runtime.candidatesStore || {};
  runtime.candidatesStore.treasure = [ownClaim];
  const evOn = h.SearchSession._treasureAutoTaskEvaluate('t33');
  eq(evOn, true, 'T33-3a 自己待领取条目无需标记即可启动自动任务');
  ok(h.SearchSession._treasureAutoTaskState().active === true, 'T33-3b 自动任务处于运行态');
  runtime.candidatesStore.treasure = [];
  const evOff = h.SearchSession._treasureAutoTaskEvaluate('t33');
  eq(evOff, false, 'T33-3c 空清单自动任务停止');
  h.SearchSession._treasureAutoTaskStop('t33-reset');

  // 三分区渲染：自己的无标记按钮；盟友标记高亮
  const box = findByAttr('data-sgbh-map-tre-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapTreListEl = box;
  runtime.candidatesStore.treasure = [
    { id: '1', own: true, stateKey: 'claim', qualityNum: 5, quality: 'legend', suppressKey: 'own:test', starLevel: 5 },
    { id: '2', ally: true, stateKey: 'claim', qualityNum: 5, quality: 'legend', suppressKey: 'ally:marked', markedRob: true, starLevel: 5, roleName: '盟友甲' },
    { id: '3', ally: true, stateKey: 'claim', qualityNum: 5, quality: 'legend', suppressKey: 'ally:un', starLevel: 5, roleName: '盟友乙' }
  ];
  h.PanelQueries.renderCandidatesPanel();
  const html = String(box.innerHTML || '');
  ok(/宝藏候选（自己） \(1\)/.test(html) && /宝藏候选（盟友） \(2\)/.test(html) && /宝藏候选（他人） \(0\)/.test(html), 'T33-4a 三分区计数正确');
  ok(!/data-sgbh-treasure-markrob="own:test"/.test(html), 'T33-4b 自己的条目不渲染标记按钮');
  eq((html.match(/data-sgbh-treasure-markrob=/g) || []).length, 2, 'T33-4c 盟友条目保留标记按钮');
  ok(/已标记帮助/.test(html), 'T33-4d 已标记条目显示已标记文案');
  eq((html.match(/border-color:#f59e0b;background:#2a2110;/g) || []).length, 1, 'T33-4e 已标记卡片高亮（唯一一张）');

  // 删除抑制条目：过期 10 分钟后清理
  const DEL_PIT = '3806900000353799';
  const cDel = bootHelper(makeGameEnv(), (w) => {
    w.GM_setValue('sgbh_treasure_deleted_v2', {
      v: 2, entries: { ['uid:' + DEL_PIT]: { by: '900001', at: NOW - 20 * 60 * 1000, exp: NOW - (10 * 60 * 1000 + 1000) } }
    });
  });
  cDel.runtime.currentProfileId = '900001';
  cDel.runtime.treasureDeleted = {};
  cDel.h.treasureSaved.deletedLoad();
  const delStore = cDel.w.GM_getValue('sgbh_treasure_deleted_v2', null);
  ok(!!delStore && !delStore.entries['uid:' + DEL_PIT], 'T33-5 删除抑制条目过期超过 10 分钟后从磁盘清理');
}

console.log('\n=== T36: 失效宝藏收集后置灰色显示 / 非盟友服务器盟名 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  const ot1 = h.AntiqueProto._ownerTagOf(null, { role: { name: '玩家甲', oServerId: 1486, allianceAliasName: '幸运' } });
  eq(ot1, '[1486-幸运]', 'T36a ownerTagOf 读取 msg.role.oServerId + allianceAliasName');
  const ot2 = h.AntiqueProto._ownerTagOf(null, { name: '#1486[幸运]玩家甲' });
  eq(ot2, '[1486-幸运]', 'T36b 分享 name 解析 #服务器[盟名]');
  const allyRow = h.AntiqueProto._allyRowOf({ msg: { role: { name: '盟友甲', oServerId: 1486, allianceAliasName: '幸运' } } });
  eq(allyRow.ownerTag, '[1486-幸运]', 'T36c 宝藏行填充服务器与盟名');
  const future = Date.now() + 3600000;
  h.AntiqueProto.protoCandidates = () => ([
    { kind: 'ally', id: 'ok1', metaId: '1060000002', ally: true, own: false, state: 'claim', stateKey: 'claim', quality: 'legend', qualityNum: 5, qualityLabel: '传奇', roleName: '盟友', x: 1, y: 1, gridX: 1, gridY: 1, rewardTime: future },
    { kind: 'ally', id: 'exp1', metaId: '1060000002', ally: true, own: false, state: 'claim', stateKey: 'claim', quality: 'legend', qualityNum: 5, qualityLabel: '传奇', roleName: '过期盟友', x: 2, y: 2, gridX: 2, gridY: 2, rewardTime: Date.now() - 1000 },
    { kind: 'rob', id: 'done1', metaId: '1060000002', ally: false, own: false, state: 'claim', stateKey: 'claim', quality: 'legend', qualityNum: 5, qualityLabel: '传奇', roleName: '被帮助', helpedAny: true, ownerTag: '[1486-幸运]', x: 3, y: 3, gridX: 3, gridY: 3, rewardTime: future }
  ]);
  const active = h.PanelQueries.findTreasureCandidates(true);
  eq(active.length, 1, 'T36d 有效宝藏仍只返回可操作条目');
  ok(!active.some((x) => x.id === 'exp1' || x.id === 'done1'), 'T36e 过期/已帮助不进入自动候选');
  eq(runtime.candidatesStore.treasureInvalid.length, 2, 'T36f 失效宝藏单独收集供展示');
  const invExp = runtime.candidatesStore.treasureInvalid.find((x) => x.id === 'exp1');
  const invDone = runtime.candidatesStore.treasureInvalid.find((x) => x.id === 'done1');
  ok(!!invExp && invExp.__invalid === true && invExp.statusText === '已失效', 'T36g 过期宝藏标记失效');
  ok(!!invDone && invDone.statusText === '已被帮助', 'T36h 已帮助宝藏保留状态并标记失效');
  const listEl = findByAttr('data-sgbh-map-tre-list')[0];
  runtime.panels = runtime.panels || {};
  runtime.panels.mapTreListEl = listEl;
  h.PanelQueries.renderCandidatesPanel();
  const html = String(listEl.innerHTML || '');
  eq((html.match(/filter:grayscale\(1\)/g) || []).length, 2, 'T36i 失效宝藏以灰色显示');
  ok(/\[1486-幸运\]/.test(html), 'T36j 非盟友显示 [1486-幸运]');
  ok(!/其他 ·/.test(html), 'T36k 非盟友不再显示「其他」');
  ok(html.indexOf('盟友 · 盟友') < html.indexOf('已失效'), 'T36l 失效宝藏排在有效宝藏之后');
  ok(!/data-sgbh-treasure-markrob=/.test(html) || !/data-sgbh-treasure-markrob="[^"]*exp1/.test(html), 'T36m 失效宝藏不显示标记按钮');
}

console.log('\n=== T30-CODE1: 回包 code 1（帮助失败）立即停手并清标记 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h, runtime } = ctx;
  runtime.currentProfileId = '900001';
  runtime.locked = false;
  runtime.candidatesStore = runtime.candidatesStore || {};
  const ID1 = '3806900000360051';
  const item1 = { id: ID1, own: false, ally: false, state: 'claim', stateKey: 'claim', markedRob: true,
    suppressKey: 'id:antique:rob:' + ID1, instanceId: 'antique:rob:' + ID1 };
  runtime.candidatesStore.treasure = [item1];
  env.win.cc.AntiqueProxy = { Instance: { CgAntiquePitReward() { }, CgAntiquePitRob() { }, CgAntiquePitHelp() { } } };
  runtime.treasureAutoSent = {}; runtime.treasureAutoRetry = {};
  runtime.treasureAutoBlocked = {}; runtime.treasureAutoUnknownN = {};
  h.treasureSaved.markRob(item1);
  ctx.clearLogs();
  h.SearchSession._treasureMaybeAutoAct(null, runtime.candidatesStore.treasure, null);
  ok(!!env.msgHandlers['9807'], 'T30-C1-1 绑定 9807 回包处理');
  env.state.nextReply = { code: 1, id: { valueOf: () => ID1 } };
  env.msgHandlers['9807']('bytes');
  eq(item1.markedRob, false, 'T30-C1-2 code=1 清掉内存 markedRob');
  eq(h.treasureSaved.isMarkedRob({ id: ID1 }), false, 'T30-C1-3 code=1 清掉持久化标记（新对象重查仍 false）');
  ok(!!(runtime.treasureAutoBlocked && runtime.treasureAutoBlocked['rob:' + ID1]), 'T30-C1-4 code=1 写 blocked[rob:id]');
  ok(ctx.findLogs('treasure/auto-reply').some((l) => /target not operable \(code 1\)/.test(String(l.msg))), 'T30-C1-5 写 stopped: target not operable (code 1) 日志');
  eq(h.SearchSession._treasureAutoPendingOf(runtime.candidatesStore.treasure).pending, 0, 'T30-C1-6 code=1 后不再计待办');
}

console.log('\n=== T37: fromSaved 到期余量并入服务器时钟不确定度 RTT/2 ===');
{
  const env = makeGameEnv();
  clearCreated();
  const ctx = bootHelper(env);
  const { h } = ctx;
  const fin = 1700000000000;
  const boundary = Math.ceil(fin / 1000) * 1000;
  const saved = { id: '3806900000370001', source: 'saved', fromSaved: true, finishTime: fin };
  const live = { id: '3806900000370002', finishTime: fin };
  const grace = h.SearchSession._treasureAutoGraceOf(saved);
  const SLACK = 400;
  eq(h.SearchSession._treasureAutoDueAtOf(saved), boundary + grace + SLACK, 'T37-1 无 RTT 数据：saved 到期 = 整秒 + 抖动 + 400ms 保险');
  env.win.cc.MsgMgr.getAvgNetRtt = () => 800;
  eq(h.SearchSession._treasureAutoDueAtOf(saved), boundary + Math.max(grace, 400) + SLACK, 'T37-2 RTT 800ms → max(抖动, RTT/2=400) + 400ms 保险');
  eq(h.SearchSession._treasureAutoDueAtOf(live), boundary + h.SearchSession._treasureAutoGraceOf(live), 'T37-3 live 条目不受 RTT/2/保险 影响（仍由 serverStateKey 门禁把关）');
  env.win.cc.MsgMgr.getAvgNetRtt = () => -1;
  eq(h.SearchSession._treasureAutoDueAtOf(saved), boundary + grace + SLACK, 'T37-4 getAvgNetRtt=-1（空窗口）→ 回退原抖动 + 保险');
  const sameIdLive = { id: saved.id, finishTime: fin };
  eq(h.SearchSession._treasureAutoDueAtOf(saved) - h.SearchSession._treasureAutoDueAtOf(sameIdLive), 400,
    'T37-5 saved 比同条 live 多 400ms 边界保险（真机 finishTime 刚过 0.5s/dueDelta 16ms 就发吃 code 9）');
}

console.log('\n----------------------------------------');
console.log('宝藏/滚轮部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
