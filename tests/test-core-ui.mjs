// 当前 UI 关键契约（行为级）：顶层页签 / 设置页 / 候选页 / 集结页
//   只断言当前有效行为：页签顺序与切换、设置页三块（身份/档案/滚轮）无子页签无自动打卡、
//   候选页无「集结候选」区块、地图查找标题行（开始查找 all + 数据诊断 diagnose）、
//   无会话不写「未开始」、集结监控卡在关注发起人卡上方、关注卡的本地加星/实时来源与脱敏 ID、
//   流寇/山贼候选卡按钮「开始/停止」、普通集结只有参与集结队列、流寇/山贼营寨合并卡共享一份出征队列。
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeGameEnv, bootHelper } from './env.mjs';
import { findByAttr, clearCreated } from './harness.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

// ---------- DOM 工具 ----------
function walk(el, fn) { if (!el) return; fn(el); (el.children || []).forEach((c) => walk(c, fn)); }
function descendants(el) { const out = []; walk(el, (n) => { if (n !== el) out.push(n); }); return out; }
function attrOf(el, name) { return el && el.attrs && Object.prototype.hasOwnProperty.call(el.attrs, name) ? String(el.attrs[name]) : null; }
function textsOf(el) { const out = []; walk(el, (n) => { if (n.textContent) out.push(String(n.textContent)); }); return out; }
function byVal(name, value) { return findByAttr(name).filter((e) => attrOf(e, name) === value); }
function pageOf(key) { return byVal('data-sgbh-tab-page', key)[0]; }
function clickTab(key) { byVal('data-sgbh-tab-btn', key)[0].click(); }
function inputsOf(el, type) { return descendants(el).filter((n) => n.tagName === 'INPUT' && n.type === type); }
function switchesIn(el) { return descendants(el).filter((n) => /sgbh-sw/.test(String(n.className || ''))); }

clearCreated();
const env = makeGameEnv();
const ctx = bootHelper(env, null);
const { h, runtime, w } = ctx;
const prof = runtime.config.profiles['900001'];
function selectProfile() {
  const sel = findByAttr('data-sgbh-profile-select')[0];
  if (sel) sel.value = '900001';
  h.UiPanel.refreshSettingsControls();
}
selectProfile();

// =====================================================================
console.log('\n=== U-A: 顶层页签 IA（总览/马车/宝藏/集结/设置/日志） ===');
{
  // 按 id 断言主结构，不依赖页签文案宽度；新 IA 见 docs/panel-ia-and-config-io-spec.md §2.1。
  const EXPECT_BTNS = 'candidates,caravan,treasure,rally,settings,logs';
  const visible = findByAttr('data-sgbh-tab-btn').filter((b) => b.style.display !== 'none');
  eq(visible.map((b) => attrOf(b, 'data-sgbh-tab-btn')).join(','), EXPECT_BTNS,
    'U-A1 顶层页签顺序（总览/马车/宝藏/集结/设置/日志）');
  eq(visible.map((b) => b.textContent).join(','), '总览,马车,宝藏,集结,设置,调试', 'U-A2 页签文案（日志页改名调试）');
  const hidden = findByAttr('data-sgbh-tab-btn').filter((b) => b.style.display === 'none');
  eq(hidden.map((b) => attrOf(b, 'data-sgbh-tab-btn')).join(','), 'bind', 'U-A3 只有隐藏的 bind 壳（不显示页签）');
  EXPECT_BTNS.split(',').forEach((k) => {
    clickTab(k);
    eq(pageOf(k).style.display, 'block', 'U-A4 切到 ' + k + ' 页显示');
    const others = EXPECT_BTNS.split(',').filter((k2) => k2 !== k && pageOf(k2).style.display !== 'none');
    eq(others.join(','), '', 'U-A5 切到 ' + k + ' 时其它顶层页隐藏');
  });
  ok(!!findByAttr('data-sgbh-logbox')[0] && !!findByAttr('data-sgbh-log-clear')[0], 'U-A6 日志页仍有日志框 + 清空钮');
  // 兼容别名：debug → logs、overview → candidates（别名没有独立按钮，直接调 switchTab）
  h.UiPanel.switchTab('debug');
  eq(pageOf('logs').style.display, 'block', 'U-A7 debug 别名落到 logs 页');
  h.UiPanel.switchTab('overview');
  eq(pageOf('candidates').style.display, 'block', 'U-A8 overview 别名落到 candidates 页');
  // 调试内容已并入日志页，框架发现行仍在
  ok(textsOf(pageOf('logs')).some((t) => /框架发现/.test(t)), 'U-A9 日志页含合并后的「框架发现」调试行');
}

// =====================================================================
console.log('\n=== U-B: 设置页 = 身份 / 档案(启用本配置) / 滚轮启用，无子页签无自动打卡 ===');
{
  clickTab('settings');
  const sp = pageOf('settings');
  const st = textsOf(sp);
  eq(descendants(sp).filter((n) => attrOf(n, 'data-sgbh-tab-btn') !== null).length, 0, 'U-B1 设置页内无子页签');
  ok(st.includes('身份绑定') && !!findByAttr('data-sgbh-bind-status')[0] && !!findByAttr('data-sgbh-bind-current')[0],
    'U-B2 身份块（状态 + 当前档案）在设置页');
  ok(st.includes('配置对象') && st.includes('启用本配置') && !!findByAttr('data-sgbh-profile-select')[0],
    'U-B3 档案块（配置对象下拉 + 启用本配置）在设置页');
  {
    const ps = findByAttr('data-sgbh-profile-select')[0];
    const rowKids = (ps && ps.parentNode && ps.parentNode.children) || [];
    ok(rowKids[0] === ps && rowKids[1] && String(rowKids[1].textContent || '') === '配置对象',
      'U-B3b 配置对象下拉框排在「配置对象」文字前');
  }
  ok(st.includes('滚轮') && !!findByAttr('data-sgbh-wheel-card')[0], 'U-B4 滚轮卡在设置页');
  ok(!st.some((t) => /打卡/.test(t)), 'U-B5 设置页无自动打卡文案');

  // 滚轮启用：开关 ↔ config.wheel.enabled，关闭时步长禁用
  const wheelCard = findByAttr('data-sgbh-wheel-card')[0];
  const wSw = switchesIn(wheelCard)[0];
  const wStep = inputsOf(wheelCard, 'number')[0];
  eq(wSw && wSw.checked, true, 'U-B6 滚轮启用开关默认勾选（wheel.enabled=true）');
  wSw.checked = false; wSw.dispatch('change');
  eq(prof.wheel.enabled, false, 'U-B7 取消滚轮启用 → config.wheel.enabled=false');
  eq(wStep.disabled, true, 'U-B8 关闭滚轮启用 → 步长输入禁用');
  wSw.checked = true; wSw.dispatch('change');
  eq(prof.wheel.enabled, true, 'U-B9 重新启用滚轮 → config.wheel.enabled=true');
  eq(wStep.disabled, false, 'U-B10 重新启用 → 步长输入可用');
}

// =====================================================================
console.log('\n=== U-C: 候选页 —— 无「任务看板」；集结监控卡在地图查找上方 ===');
{
  clickTab('candidates');
  const candPage = pageOf('candidates');
  const kids = candPage.children;
  const idxOf = (attr) => kids.findIndex((k) => attrOf(k, attr) !== null);
  const monIdx = idxOf('data-sgbh-rally-monitor');
  const mapIdx = idxOf('data-sgbh-result-session');
  const loginWrap = byVal('data-sgbh-login-cache', '1')[0];
  const folNode = findByAttr('data-sgbh-follow-card')[0];
  const loginIdx = idxOf('data-sgbh-login-cache');
  const autoIdx = idxOf('data-sgbh-auto-card');
  ok(monIdx >= 0, 'U-C1 候选页有集结监控卡');
  ok(mapIdx >= 0, 'U-C1b 候选页有地图查找卡');
  ok(!!folNode, 'U-C2 候选页有「关注发起人（加星）」区');
  ok(!!folNode && !!loginWrap && folNode.parentNode === loginWrap, 'U-C2b 关注人区已合并进「当前数据」卡内');
  ok(loginIdx >= 0 && loginIdx === 1 && idxOf('data-sgbh-cand-head') === 0,
    'U-C2c 当前数据卡紧跟页头（cand-head 第 1、login-cache 第 2 个子节点）', { loginIdx, head: idxOf('data-sgbh-cand-head') });
  ok(autoIdx >= 0 && autoIdx > loginIdx, 'U-C2d 自动执行卡排在当前数据卡下方', { loginIdx, autoIdx });
  eq(findByAttr('data-sgbh-net-latency-card').length, 0, 'U-C2d2 网络延时不再单独成卡（并入当前数据卡）');
  ok(monIdx >= 0 && mapIdx >= 0 && monIdx < mapIdx, 'U-C3 集结监控卡在地图查找上方', { monIdx, mapIdx });
  ok(monIdx >= 0 && loginIdx >= 0 && loginIdx < monIdx, 'U-C3b 当前数据卡在集结监控卡上方（置顶于页头之下）', { monIdx, loginIdx });
  const _AC12 = ['cand-head', 'login-cache', 'rally-monitor', 'result-session', 'auto-card'];
  eq(kids.map((k) => _AC12.find((h) => attrOf(k, 'data-sgbh-' + h) !== null) || '?').join(','), _AC12.join(','),
    'U-C3c 总览子节点整串序列与 AC-12 一致（5 项固定顺序）');
  const _rowHooks = ['mob-card', 'camp-card', 'summon-cand-card', 'quick-gather-card'];
  const autoEl = findByAttr('data-sgbh-auto-card')[0];
  eq((autoEl && autoEl.children || []).map((c) => _rowHooks.find((h) => attrOf(c, 'data-sgbh-' + h) !== null) || '').filter(Boolean).join(','),
    _rowHooks.join(','), 'U-C3d 自动执行卡内四行顺序');
  eq(findByAttr('data-sgbh-auto-detail').length, 3, 'U-AUTO1 3 个明细容器');
  eq(findByAttr('data-sgbh-auto-detail-toggle').length, 3, 'U-AUTO1 3 个明细按钮');
  const dts = findByAttr('data-sgbh-auto-detail-toggle');
  const dts0 = findByAttr('data-sgbh-auto-detail')[0];
  eq(dts[0] && dts[0].textContent, '▸ 明细', 'U-AUTO1 明细按钮默认文案带 ▸ 图标');
  eq(dts0 && dts0.style.display, 'none', 'U-AUTO1 明细容器默认隐藏');
  dts[0].click();
  eq(dts0 && dts0.style.display, 'block', 'U-AUTO2 点明细后展开');
  eq(dts[0] && dts[0].textContent, '▾ 收起', 'U-AUTO2 展开后文案变 ▾ 收起');
  dts[0].click();
  eq(dts0 && dts0.style.display, 'none', 'U-AUTO2 再点收起');
  const mobStat = String((findByAttr('data-sgbh-mob-status')[0] || {}).textContent || '');
  ok(/^未运行 · 已选队伍 \d+ · 体力/.test(mobStat), 'U-AUTO3 mob 摘要模板');
  ok(!/搜索等级|上限|攻击/.test(mobStat), 'U-AUTO3 mob 摘要无搜索等级/上限/攻击');
  ctx.w.__sgbhRefreshMobCamp();
  const det0 = findByAttr('data-sgbh-auto-detail')[0];
  ok(/等级上限/.test(textsOf(det0).join('|')), 'U-AUTO4 明细含等级上限', textsOf(det0));
  ['mob', 'camp', 'summon-cand'].forEach((k) => {
    const row = findByAttr('data-sgbh-' + k + '-card')[0];
    const head = row && row.children && row.children[0];
    const seq = (head && head.children || []).map((c) => attrOf(c, 'data-sgbh-' + k + '-title') !== null ? 'title'
      : attrOf(c, 'data-sgbh-auto-detail-toggle') !== null ? 'detail'
        : attrOf(c, 'data-sgbh-' + k + '-toggle') !== null ? 'toggle' : '?');
    eq(seq.join(','), 'title,detail,toggle', 'U-AUTO6 ' + k + ' 行头顺序 title → detail → toggle', seq);
  });
  const qgRowEl = findByAttr('data-sgbh-quick-gather-card')[0];
  const qgHeadEl = qgRowEl && qgRowEl.children && qgRowEl.children[0];
  eq((qgHeadEl && qgHeadEl.children || []).map((c) => attrOf(c, 'data-sgbh-quick-gather-toggle') !== null ? 'toggle' : 'title').join(','),
    'title,toggle', 'U-AUTO6 一键采集行头顺序 title → toggle');

  // U-C2e 当前数据卡取消折叠：既无折叠按钮，也无摘要行
  eq(findByAttr('data-sgbh-login-cache-toggle').length, 0, 'U-C2e 无折叠按钮（data-sgbh-login-cache-toggle 已删除）');
  eq(findByAttr('data-sgbh-login-cache-summary').length, 0, 'U-C2e 无摘要行（data-sgbh-login-cache-summary 已删除）');
  ok(!textsOf(loginWrap && loginWrap.children[0]).some((t) => /展开|收起/.test(t)),
    'U-C2e 当前数据卡头部行不出现「展开」/「收起」（关注发起人子区的折叠按钮不在此行）',
    textsOf(loginWrap && loginWrap.children[0]));
  // U-C2f 详情区常显 + 4 格 flex 栅格
  const lgDetail = findByAttr('data-sgbh-login-cache-detail')[0];
  eq(lgDetail && lgDetail.style.display, 'flex', 'U-C2f detail 常显 display=flex（不再 display:none）');
  eq(lgDetail && lgDetail.style.flexWrap, 'wrap', 'U-C2f detail flexWrap=wrap');
  eq(lgDetail && lgDetail.style.gap, '4px 10px', 'U-C2f detail gap=4px 10px');
  const lgCells = ['login', 'rally', 'treasure', 'map'].map((k) => findByAttr('data-sgbh-login-cache-' + k)[0]);
  eq(lgCells.map((c) => c && c.style.flex).join('|'), '1 1 100%|1 1 100%|1 1 45%|1 1 45%',
    'U-C2f 4 格 flex 值（login / rally 满行，treasure / map 并排 45%）');
  eq((lgDetail && lgDetail.children || []).map((c) => attrOf(c, 'data-sgbh-login-cache-login') !== null ? 'login'
    : attrOf(c, 'data-sgbh-login-cache-rally') !== null ? 'rally'
      : attrOf(c, 'data-sgbh-login-cache-treasure') !== null ? 'treasure'
        : attrOf(c, 'data-sgbh-login-cache-map') !== null ? 'map'
          : attrOf(c, 'data-sgbh-net-latency') !== null ? 'net' : '?').join(','),
  'login,rally,treasure,map,net', 'U-C2f detail 直接子节点顺序 login → rally → treasure → map → net（网络延时压缩行）');
  eq((findByAttr('data-sgbh-net-latency')[0] || { style: {} }).style.flex, '1 1 100%', 'U-C2f 网络延时压缩行满行 flex:1 1 100%');
  ok(lgCells.every((c) => c && c.parentNode === lgDetail), 'U-C2f 4 格都直接挂在 detail 下');
  ['day-refresh', 'resample', 'reid'].forEach((k) => {
    const hb = findByAttr('data-sgbh-login-cache-' + k);
    ok(hb.length > 0 && hb.every((b) => b.style.display === 'none'), 'U-C2f 隐藏壳按钮 ' + k + ' 保持 display:none', hb.map((b) => b.style.display));
  });


  h.PanelQueries.renderCandidatesPanel();
  const carHtml = String((findByAttr('data-sgbh-map-car-list')[0] || {}).innerHTML || '');
  const treHtml = String((findByAttr('data-sgbh-map-tre-list')[0] || {}).innerHTML || '');
  ok(/data-sgbh-section-title="马车候选"/.test(carHtml), 'U-C4c 马车清单渲染在地图查找马车页');
  ok(/data-sgbh-section-title="宝藏候选（自己）"/.test(treHtml) && /data-sgbh-section-title="宝藏候选（盟友）"/.test(treHtml) && /data-sgbh-section-title="宝藏候选（他人）"/.test(treHtml), 'U-C4d 宝藏清单三个分区渲染在地图查找宝藏页');
  ok(!/集结候选/.test(carHtml + treHtml), 'U-C5 候选页 HTML 不含「集结候选」');
  ok(!/data-sgbh-board-section="rally"/.test(carHtml + treHtml), 'U-C6 没有集结候选区块容器');
  eq(findByAttr('data-sgbh-rally-follow').length, 0, 'U-C7 候选页无关注按钮（data-sgbh-rally-follow）');
}

// =====================================================================
console.log('\n=== U-D: 地图查找标题行 = 地图查找 + 开始查找(all) + 数据诊断(diagnose) ===');
{
  const row = findByAttr('data-sgbh-map-title-row')[0];
  eq(row && row.children[0] && row.children[0].textContent, '地图查找', 'U-D1 标题行标题文案');
  const acts = findByAttr('data-sgbh-map-title-actions')[0];
  eq(acts.children.map((c) => attrOf(c, 'data-sgbh-session-btn')).join(','), 'all',
    'U-D2 地图查找动作区只留 开始查找(all)');
  eq(acts.children.map((c) => c.textContent).join(','), '开始', 'U-D3 地图查找动作区按钮文案');
  const lgHeadRow = findByAttr('data-sgbh-login-cache')[0].children[0];
  eq(lgHeadRow.children.map((c) => String(c.textContent || '') || (c.querySelectorAll && c.querySelectorAll('[data-sgbh-login-cache-refresh]').length ? 'group' : '')).join(','), '当前数据,group', 'U-D3b 当前数据行头：标题 + 右侧按钮组');
  eq(lgHeadRow.children[1].children.map((c) => c.textContent).join(','), '数据诊断,刷新缓存', 'U-D3c 当前数据右侧按钮组顺序：数据诊断 → 刷新缓存');
}

// =====================================================================
console.log('\n=== U-E: 无会话不显示「未开始」=== ');
{
  runtime.searchSession = null;
  w.__sgbhRefreshSessionStatus();
  eq(findByAttr('data-sgbh-session-status').length, 0, 'U-E1 地图查找按钮下方不再有统计/状态框');
  eq(findByAttr('data-sgbh-session-status-box').length, 0, 'U-E2 统计文案节点已移除');
  const hint = findByAttr('data-sgbh-session-hint')[0];
  eq(hint.textContent, '', 'U-E3 未锁定且未选目标不成立时无提示文案');
  ok(!textsOf(pageOf('candidates')).some((t) => /未开始/.test(t)), 'U-E4 候选页整体不出现「未开始」');
}

// =====================================================================
console.log('\n=== U-F: 集结监控卡（四类独立开关 / 吕布无次数 / 开始↔停止 / 队列行） ===');
{
  h.UiPanel.openPanel();
  const sws = findByAttr('data-sgbh-rally-monitor-switch');
  eq(sws.map((s) => attrOf(s, 'data-sgbh-rally-monitor-switch')).join(','), 'lvbu,alliance_camp,hero_rally,zhujiu',
    'U-F1 四类独立开关（吕布/山贼营寨/英雄集结/煮酒模式）');
  eq(sws.map((s) => s.checked).join(','), 'false,false,false,false', 'U-F2 初始四类都未勾');
  eq(findByAttr('data-sgbh-rally-monitor-switch-label').map((l) => l.textContent).join(','), '吕布,山贼营寨,英雄集结,煮酒模式',
    'U-F3 开关文案一律通用标签');
  const counts = findByAttr('data-sgbh-rally-daily-count');
  eq(counts.map((c) => attrOf(c, 'data-sgbh-rally-daily-count')).join(','), 'alliance_camp,hero_rally,zhujiu',
    'U-F4 吕布不限次 → 不给吕布显示次数（只三类有次数行）');
  eq(counts.map((c) => c.textContent).join(','), '0/50,0/50,0/50', 'U-F5 三类次数行 = 0/50');

  const rallyBtn = byVal('data-sgbh-session-btn', 'rally')[0];
  eq(rallyBtn.textContent, '开始', 'U-F6 集结监控静止态按钮 = 开始');
  runtime.searchSessionRally = { mode: 'rally', treasureKinds: new Set(), startedAt: Date.now(), visitedCells: new Set(), attempt: 0 };
  w.__sgbhRefreshSessionStatus();
  eq(rallyBtn.textContent, '停止', 'U-F7 集结监控运行中按钮 = 停止');
  const allBtn = byVal('data-sgbh-session-btn', 'all')[0];
  eq(allBtn.textContent, '开始', 'U-F8 rally 运行时地图开始按钮仍为「开始」');
  eq(allBtn.disabled, false, 'U-F9 rally 运行时地图按钮不禁用');
  runtime.searchSessionRally = null;
  w.__sgbhRefreshSessionStatus();
  ok(!!findByAttr('data-sgbh-rally-queue')[0] && !!findByAttr('data-sgbh-rally-ally-info')[0], 'U-F10 队列行 + 盟友发起行在');
  // U-F10b（0.2.118 用户真机）：标题 / 开始·停止按钮 / 队列读数同排（原先是竖排三行）
  const monCard = findByAttr('data-sgbh-rally-monitor')[0];
  const headRow = findByAttr('data-sgbh-rally-monitor-head')[0];
  const qEl = findByAttr('data-sgbh-rally-queue')[0];
  const allyEl = findByAttr('data-sgbh-rally-ally-info')[0];
  ok(!!headRow && headRow.parentNode === monCard, 'U-F10b 集结监控卡内有 header 行（同一父节点）');
  ok(!!headRow && rallyBtn.parentNode === headRow, 'U-F10c 开始/停止按钮在 header 行内');
  ok(!!headRow && qEl && qEl.parentNode && qEl.parentNode.parentNode === headRow, 'U-F10d 队列读数也在同一 header 行内');
  eq(headRow && headRow.children.length, 3, 'U-F10e header 行恰 3 个子节点（标题 / 按钮 / 队列）');
  // stub DOM 的 textContent 不聚合子节点：取各子节点的内层文本比对
  const kidText = (c) => (c && c.children && c.children.length ? c.children[0].textContent : (c ? c.textContent : ''));
  eq(headRow && headRow.children.map(kidText).join('|'), '集结监控|行军队列未获取到，已暂停出征|开始',
    'U-F10f 同排顺序：标题 → 队列读数 → 开始按钮（靠最右）');
  eq(headRow && headRow.children[2] && headRow.children[2].style.marginLeft, 'auto', 'U-F10f2 开始按钮 marginLeft=auto 靠最右');
  eq(headRow && headRow.style.display, 'flex', 'U-F10g header 行 display=flex');
  eq(headRow && headRow.style.alignItems, 'center', 'U-F10h header 行 alignItems=center（纵向对齐）');
  eq(headRow && headRow.style.flexWrap, 'wrap', 'U-F10i header 行 flexWrap=wrap（窄屏可换行，不溢出）');
  eq(headRow && headRow.style.gap, '8px', 'U-F10j header 行 gap=8px');
  eq(headRow && headRow.children[0].style.margin, '0',
    'U-F10k 标题抵消 TW.cardT 的块级 margin（否则同排被撑成两行）');
  eq(headRow && headRow.children[0].style.flex, '0 0 auto', 'U-F10l 标题 flex=0 0 auto（不压缩）');
  ok(headRow && /^0 1 auto$/.test(String(headRow.children[1].style.flex)) && headRow.children[1].style.minWidth === '0',
    'U-F10m 队列读数 flex=0 1 auto + minWidth=0（跟在标题旁，可收缩不溢出）',
    headRow && [headRow.children[1].style.flex, headRow.children[1].style.minWidth]);
  ok(!!allyEl && allyEl.parentNode !== headRow, 'U-F10n 盟友发起行仍在下一行（不进 header）');
  ok(!!allyEl && allyEl.parentNode && allyEl.parentNode.parentNode === monCard, 'U-F10o 盟友发起行仍属集结监控卡');
}

// =====================================================================
console.log('\n=== U-G: 关注发起人（加星）卡：本地加星 + 实时来源 + 用户名/脱敏 ID，无白名单 ===');
{
  const card = findByAttr('data-sgbh-follow-card')[0];
  eq(card.children[0].textContent, '关注发起人（加星）', 'U-G1 卡片标题');
  const ct = textsOf(card);
  // 说明写用户可读的一句话：不出现本地 Storage 键名 / 协议字段名（内部细节只在源码注释与日志里）。
  ok(ct.some((t) => /只读游戏内加星/.test(t) && /吕布集结/.test(t))
    && !ct.some((t) => /alliance_war_collect|collectTime|Storage/.test(t)),
    'U-G2 说明是一句用户可读文案（无内部 Storage 键 / 字段名）', ct);
  ok(!ct.some((t) => /白名单/.test(t)), 'U-G3 关注卡无白名单文案');

  w.localStorage.setItem('alliance_war_collect880000001', '1');
  runtime.rallyFollowNames = { '880000001': '星标盟友' };
  findByAttr('data-sgbh-login-cache-refresh')[0].click();
  const echo = findByAttr('data-sgbh-rally-follow-echo')[0];
  eq(echo.textContent, '加星 1 人', 'U-G4 汇总行只写「加星 N 人」（来源分项只走数据钩子与行内标签）');
  eq([attrOf(echo, 'data-sgbh-rally-follow-count'), attrOf(echo, 'data-sgbh-rally-follow-live'),
    attrOf(echo, 'data-sgbh-rally-follow-storage')].join('/'), '1/0/1', 'U-G5 汇总字段 人数/实时/本地');
  const rows = findByAttr('data-sgbh-rally-follow-row');
  eq(rows.map((r) => attrOf(r, 'data-sgbh-rally-follow-row')).join(','), '880000001', 'U-G6 关注行按 roleId');
  eq(textsOf(rows[0]).join('|'), '星标盟友（880***001）|本地', 'U-G7 行内 用户名（脱敏 ID）+ 来源');
}

// =====================================================================
console.log('\n=== U-H: 流寇/山贼候寨候选卡：静止「开始」/ 运行「停止」 ===');
{
  w.__sgbhRefreshMobCamp();
  eq(findByAttr('data-sgbh-mob-title')[0].textContent, '流寇候选（0）', 'U-H1 流寇卡标题');
  eq(findByAttr('data-sgbh-camp-title')[0].textContent, '山贼营寨候选（0）', 'U-H2 山贼营寨卡标题');
  const mbtn = findByAttr('data-sgbh-mob-toggle')[0];
  const cbtn = findByAttr('data-sgbh-camp-toggle')[0];
  eq(mbtn.textContent, '开始', 'U-H3 流寇按钮静止态 = 开始');
  eq(cbtn.textContent, '开始', 'U-H4 山贼营寨按钮静止态 = 开始');
  // P1-3 统一：会话启停按钮直接开始/停止，不再内联确认；确认只留给不可逆写操作。
  mbtn.click();
  eq(mbtn.textContent, '停止', 'U-H5 点「开始」直接启动，运行中 = 停止');
  mbtn.click();
  eq(mbtn.textContent, '开始', 'U-H6 运行中点「停止」直接停止回到 = 开始');
  cbtn.click();
  eq(cbtn.textContent, '停止', 'U-H7 山贼营寨点「开始」直接启动 = 停止');
  cbtn.click();
  eq(cbtn.textContent, '开始', 'U-H8 山贼营寨停止后回到 = 开始');
}

// =====================================================================
console.log('\n=== U-LV: 总览各自卡内等级设置 + 写盘持久化（流寇/山贼营寨） ===');
{
  clickTab('candidates');
  const mobCard = findByAttr('data-sgbh-mob-card')[0];
  const campCard = findByAttr('data-sgbh-camp-card')[0];
  const mobSlider = findByAttr('data-sgbh-mob-level')[0];
  const campSlider = findByAttr('data-sgbh-camp-level')[0];
  ok(!!mobCard && !!campCard && mobSlider && campSlider, 'U-LV1 流寇/山贼营寨卡各有一枚等级滑块');
  eq(textsOf(mobCard).includes('流寇等级'), true, 'U-LV2 流寇卡内标签=流寇等级');
  eq(textsOf(campCard).includes('山贼营寨等级'), true, 'U-LV3 山贼营寨卡内标签=山贼营寨等级');
  ok(descendants(mobCard).indexOf(mobSlider) !== -1 && descendants(campCard).indexOf(campSlider) !== -1,
    'U-LV4 等级滑块就在各自总览启动卡内');
  eq(mobSlider.value, '7', 'U-LV5 流寇等级读取当前档案（7）');
  eq(campSlider.value, '7', 'U-LV6 山贼营寨等级读取当前档案（7）');
  const writes = [];
  const origSetN = w.GM_setValue;
  w.GM_setValue = (k, v) => { if (k === 'sgbh_config_v1') writes.push(v); return origSetN(k, v); };
  mobSlider.value = '3';
  mobSlider.dispatch('change');
  eq(prof.mobHunt.level, 3, 'U-LV7 改流寇等级 → 写当前档案 mobHunt.level=3');
  eq(mobSlider.value, '3', 'U-LV8 改后滑块同步 3');
  ok(writes.some((cfg) => cfg && cfg.profiles && cfg.profiles['900001'] && cfg.profiles['900001'].mobHunt.level === 3),
    'U-LV9 流寇等级已写入 sgbh_config_v1（下次登录可读回）', writes.length);
  campSlider.value = '4';
  campSlider.dispatch('change');
  eq(prof.campRaid.level, 4, 'U-LV10 改山贼营寨等级 → 写当前档案 campRaid.level=4');
  ok(writes.some((cfg) => cfg && cfg.profiles && cfg.profiles['900001'] && cfg.profiles['900001'].campRaid.level === 4),
    'U-LV11 山贼营寨等级已写入 sgbh_config_v1（下次登录可读回）');
  w.GM_setValue = origSetN;
  mobSlider.value = '7'; mobSlider.dispatch('change');
  campSlider.value = '7'; campSlider.dispatch('change');
}

// =====================================================================
console.log('\n=== U-K: 地图查找「本次目标」复选框初始可改，仅地图查找会话运行时禁用 ===');
{
  clickTab('candidates');
  const targetChks = () => findByAttr('data-sgbh-session-target');
  eq(targetChks().length, 2, 'U-K1 本次目标两枚勾选');
  const car = targetChks().find((n) => n.attrs['data-sgbh-session-target'] === 'caravan');
  const tre = targetChks().find((n) => n.attrs['data-sgbh-session-target'] === 'treasure');
  const sweep = findByAttr('data-sgbh-session-rob-sweep')[0];
  ok(!!car && !!tre && !!sweep, 'U-K2 马车 / 宝藏 / 扫描盟外宝藏三枚勾选存在');
  eq(car.disabled, false, 'U-K3 初始马车可改');
  eq(tre.disabled, false, 'U-K4 初始宝藏可改');
  eq(sweep.disabled, false, 'U-K5 初始扫描盟外宝藏可改');
  // 勾选选择写配置持久化（默认 马车/宝藏=true、扫描盟外宝藏=false）
  eq([car.checked, tre.checked, sweep.checked].join('/'), 'true/true/false', 'U-K5a 初始勾选来自持久化默认值');
  const writesK = [];
  const origSetK = w.GM_setValue;
  w.GM_setValue = (k, v) => { if (k === 'sgbh_config_v1') writesK.push(v); return origSetK(k, v); };
  sweep.checked = true; sweep.dispatch('change');
  eq(runtime.config.sessionTargets.robSweep, true, 'U-K5b 勾选扫描盟外宝藏 → 写入 config.sessionTargets.robSweep=true');
  ok(writesK.some((cfg) => cfg && cfg.sessionTargets && cfg.sessionTargets.robSweep === true),
    'U-K5c 扫描盟外宝藏勾选已写入 sgbh_config_v1');
  car.checked = false; car.dispatch('change');
  eq(runtime.config.sessionTargets.caravan, false, 'U-K5d 取消马车目标 → 写入 config.sessionTargets.caravan=false');
  tre.checked = false; tre.dispatch('change');
  eq(runtime.config.sessionTargets.treasure, false, 'U-K5e 取消宝藏目标 → 写入 config.sessionTargets.treasure=false');
  ok(writesK.some((cfg) => cfg && cfg.sessionTargets && cfg.sessionTargets.caravan === false && cfg.sessionTargets.treasure === false),
    'U-K5f 目标勾选变更已写入 sgbh_config_v1');
  w.GM_setValue = origSetK;
  car.checked = true; car.dispatch('change');
  tre.checked = true; tre.dispatch('change');
  sweep.checked = false; sweep.dispatch('change');
  runtime.locked = true;
  w.__sgbhRefreshSessionStatus();
  eq(car.disabled, false, 'U-K6 锁定未解锁时本次目标仍可改');
  runtime.locked = false;
  runtime.searchSessionRally = { mode: 'rally' };
  w.__sgbhRefreshSessionStatus();
  eq(car.disabled, false, 'U-K7 集结监控运行中不影响本次目标修改');
  eq(sweep.disabled, false, 'U-K8 集结监控运行中扫描盟外宝藏仍可改');
  runtime.searchSessionRally = null;
  runtime.searchSession = { mode: 'all' };
  w.__sgbhRefreshSessionStatus();
  eq(car.disabled, true, 'U-K9 地图查找运行中禁用马车勾选');
  eq(tre.disabled, true, 'U-K10 地图查找运行中禁用宝藏勾选');
  eq(sweep.disabled, true, 'U-K11 地图查找运行中禁用扫描盟外宝藏勾选');
  runtime.searchSession = null;
  w.__sgbhRefreshSessionStatus();
  eq(car.disabled, false, 'U-K12 停止后重新可改');
  eq(tre.disabled, false, 'U-K13 停止后宝藏重新可改');
  eq(sweep.disabled, false, 'U-K14 停止后扫描盟外宝藏重新可改');
}

// =====================================================================
console.log('\n=== U-I: 集结页 —— 普通集结只有参与集结队列；流寇/山贼营寨合并卡共享一份出征队列 ===');
{
  clickTab('rally');
  const rp = pageOf('rally');
  const pick = (attr) => descendants(rp).filter((n) => attrOf(n, attr) !== null)[0];
  const normal = pick('data-sgbh-normal-box');
  const nt = textsOf(normal);
  ok(nt.includes('普通集结') && nt.some((t) => /参与集结队列（下拉选择）/.test(t)), 'U-I1 普通集结卡 = 参与集结队列（下拉选择）', nt);
  ok(!nt.some((t) => /发起队列|发起集结队列/.test(t)), 'U-I2 普通集结无「发起队列」');
  ok(!nt.some((t) => /自动加入|自动执行/.test(t)), 'U-I3 集结页无自动加入/自动执行文案');
  eq(switchesIn(normal).length, 0, 'U-I4 普通集结卡内无任何开关（无启用/自动加入/自动执行）');

  const npc = pick('data-sgbh-mob-settings');
  ok(!!npc && attrOf(npc, 'data-sgbh-camp-settings') !== null && attrOf(npc, 'data-sgbh-npc-settings') !== null,
    'U-I5 流寇 / 山贼营寨合并为同一张卡');
  ok(findByAttr('data-sgbh-mob-preset-list')[0] === findByAttr('data-sgbh-camp-preset-list')[0],
    'U-I6 流寇与山贼营寨共用同一个出征队列容器');
  const nn = textsOf(npc);
  ok(nn.some((t) => /出征队列（多选/.test(t)), 'U-I7 合并卡只有一份「出征队列（多选）」', nn);
  ok(!nn.includes('流寇等级') && !nn.includes('山贼营寨等级') && nn.some((t) => /等级在「总览」页/.test(t)),
    'U-I8 等级控件已移出集结页合并卡（提示去总览页设置）', nn);
  eq(descendants(npc).filter((n) => attrOf(n, 'data-sgbh-mob-level') !== null || attrOf(n, 'data-sgbh-camp-level') !== null).length, 0,
    'U-I8b 集结页合并卡内不再有等级滑块');
  ok(!nn.some((t) => /自动加入|自动执行/.test(t)), 'U-I9 合并卡无自动加入/自动执行文案');
  eq(switchesIn(npc).length, 0, 'U-I10 合并卡内无启用/自动执行开关');
  eq(findByAttr('data-sgbh-rally-follow-card').filter((e) => descendants(rp).indexOf(e) >= 0).length, 0,
    'U-I11 集结页不再有「关注发起人」卡（已移到候选页）');
  const lvbuCard = pick('data-sgbh-proto-box');
  ok(!textsOf(lvbuCard).some((t) => /人工发起/.test(t)), 'U-I12 吕布集结卡无「人工发起」文案');
}

// =====================================================================
console.log('\n=== U-J: 主配置「启用本配置」保留（写 masterEnabled） ===');
{
  clickTab('settings');
  const master = findByAttr('data-sgbh-profile-master')[0];
  eq(master.checked, true, 'U-J1 启用本配置勾选（masterEnabled=true）');
  master.checked = false; master.dispatch('change');
  eq(prof.masterEnabled, false, 'U-J2 取消启用本配置 → masterEnabled=false');
  master.checked = true; master.dispatch('change');
  eq(prof.masterEnabled, true, 'U-J3 重新启用本配置 → masterEnabled=true');
  ok(!!findByAttr('data-sgbh-profile-current')[0] && !!findByAttr('data-sgbh-profile-saved-at')[0],
    'U-J4 当前编辑 / 已保存行仍在');
}

// =====================================================================
console.log('\n=== U-L: 清单 pane 在马车/宝藏页，不在「地图查找」卡内（总览只启动搜索）===');
{
  clickTab('candidates');
  const rs = findByAttr('data-sgbh-result-session')[0];
  const inResultSession = (node) => {
    let p = node && node.parentNode;
    while (p) { if (p === rs) return true; p = p.parentNode; }
    return false;
  };
  const carList = findByAttr('data-sgbh-map-car-list');
  const treList = findByAttr('data-sgbh-map-tre-list');
  eq(carList.length, 1, 'U-L1 马车清单容器唯一');
  eq(treList.length, 1, 'U-L2 宝藏清单容器唯一');
  eq(inResultSession(carList[0]), false, 'U-L3 马车清单祖先链不含 data-sgbh-result-session（AC-08）');
  eq(inResultSession(treList[0]), false, 'U-L4 宝藏清单祖先链不含 data-sgbh-result-session（AC-09）');
  const carAnc = [];
  for (let p = carList[0].parentNode; p; p = p.parentNode) carAnc.push(attrOf(p, 'data-sgbh-tab-page'));
  ok(carAnc.indexOf('caravan') !== -1, 'U-L5 马车清单祖先链含 data-sgbh-tab-page=caravan');
  const treAnc = [];
  for (let p = treList[0].parentNode; p; p = p.parentNode) treAnc.push(attrOf(p, 'data-sgbh-tab-page'));
  ok(treAnc.indexOf('treasure') !== -1, 'U-L6 宝藏清单祖先链含 data-sgbh-tab-page=treasure');
  // 地图查找卡只剩会话控制：卡内没有清单容器，也没有清单 pane。
  const rsDesc = descendants(rs);
  eq(rsDesc.filter((n) => attrOf(n, 'data-sgbh-map-car-list') !== null || attrOf(n, 'data-sgbh-map-tre-list') !== null).length, 0,
    'U-L7 地图查找卡内不再有清单容器');
  eq(rsDesc.filter((n) => attrOf(n, 'data-sgbh-map-list-pane') !== null).length, 0,
    'U-L8 地图查找卡内不再有清单 pane');
  eq(rsDesc.filter((n) => attrOf(n, 'data-sgbh-map-tre-quality') !== null).length, 0,
    'U-L9 品级筛选随宝藏清单一起移出地图查找卡');
  ok(!!attrOf(rs, 'data-sgbh-session-btn') === false && !!findByAttr('data-sgbh-map-title-row')[0], 'U-L10 地图查找卡仍有标题行（会话控制）');
  ok(descendants(rs).every((n) => attrOf(n, 'data-sgbh-session-status') === null), 'U-L11 地图查找卡不再有状态条/统计文案');
  // 页签切换后内容仍渲染在各自页。
  clickTab('caravan');
  eq(pageOf('caravan').style.display, 'block', 'U-L12 切到马车页显示');
  ok(byVal('data-sgbh-map-list-pane', 'caravan').length === 1 && descendants(pageOf('caravan')).indexOf(byVal('data-sgbh-map-list-pane', 'caravan')[0]) !== -1,
    'U-L13 马车 pane 是马车页的后代');
  clickTab('treasure');
  eq(pageOf('treasure').style.display, 'block', 'U-L14 切到宝藏页显示');
  ok(descendants(pageOf('treasure')).indexOf(byVal('data-sgbh-map-list-pane', 'treasure')[0]) !== -1,
    'U-L15 宝藏 pane 是宝藏页的后代');
  eq(byVal('data-sgbh-map-tre-quality', '5').length + byVal('data-sgbh-map-tre-quality', '4').length, 2,
    'U-L16 两枚品级勾选与宝藏清单同页（AC-14）');
  clickTab('candidates');
}

// =====================================================================
console.log('\n=== U-M: R-21-1 页签行隐藏滚动条 + 页签几何（AC-57 / 设计 §5.1） ===');
{
  // 选择器锚点是既有属性 data-sgbh-tabs-row（不新增钩子）；规则落在既有 sgbh-ui-classes 样式块里。
  const uiCls = (w.document.head.children || []).filter((c) => c && c.id === 'sgbh-ui-classes')[0] || null;
  const cssText = uiCls ? String(uiCls.textContent || '') : '';
  ok(!!uiCls, 'U-M1 存在 sgbh-ui-classes 样式元素');
  ok(cssText.indexOf('[data-sgbh-tabs-row]::-webkit-scrollbar{height:0}') !== -1,
    'U-M2 sgbh-ui-classes 含 [data-sgbh-tabs-row]::-webkit-scrollbar{height:0}');
  ok(cssText.indexOf('[data-sgbh-tabs-row]{scrollbar-width:none}') !== -1,
    'U-M3 sgbh-ui-classes 含 [data-sgbh-tabs-row]{scrollbar-width:none}');
  const row = findByAttr('data-sgbh-tabs-row')[0];
  ok(!!row, 'U-M4 页签行容器（data-sgbh-tabs-row）存在');
  eq(row && row.style.overflowX, 'auto', 'U-M5 页签行 style.overflowX=auto（横向滚动）');
  eq(row && row.style.flexWrap, 'nowrap', 'U-M6 页签行 style.flexWrap=nowrap（不换行）');
  const btns = findByAttr('data-sgbh-tab-btn').filter((b) => b.style.display !== 'none');
  eq(btns.length, 6, 'U-M7 六枚可见页签');
  eq(btns.every((b) => b.style.padding === '11px 4px'), true, 'U-M8 每枚页签 style.padding=11px 4px（行高 44px 的算术）');
  eq(btns.every((b) => b.style.boxSizing === 'border-box'), true, 'U-M9 每枚页签 style.boxSizing=border-box');
  eq(btns.every((b) => b.style.minWidth === '52px'), true, 'U-M10 每枚页签 style.minWidth=52px');
  eq(btns.every((b) => b.style.whiteSpace === 'nowrap'), true, 'U-M11 每枚页签 style.whiteSpace=nowrap');
  // 切页后激活页签滚入视野（窄屏 320px 横向滚动时唯一发现性手段）。
  const scrolls = [];
  btns.forEach((b) => { b.scrollIntoView = (arg) => scrolls.push({ key: attrOf(b, 'data-sgbh-tab-btn'), arg: arg }); });
  clickTab('rally');
  eq(scrolls.length, 1, 'U-M12 切页后恰有一枚页签收到 scrollIntoView');
  eq(scrolls[0] && scrolls[0].key, 'rally', 'U-M13 收到 scrollIntoView 的是激活页签');
  eq(JSON.stringify(scrolls[0] && scrolls[0].arg), JSON.stringify({ block: 'nearest', inline: 'nearest' }),
    'U-M14 scrollIntoView 参数 { block: nearest, inline: nearest }');
  clickTab('candidates');
}

// =====================================================================
console.log('\n=== U-N: R-21-3 日志框高度不变且无折叠钩子（AC-59 / 设计 §5.3） ===');
{
  const logsPage = pageOf('logs');
  const logBox = findByAttr('data-sgbh-logbox')[0];
  const dbgBody = findByAttr('data-sgbh-debug-body')[0];
  ok(!!logsPage && !!logBox && !!dbgBody, 'U-N1 日志页 / 日志框 / 调试分区都在');
  const kids = logsPage.children;
  ok(kids[kids.length - 1] === logBox, 'U-N2 日志框是 logs 页最后一个子元素');
  const iBox = kids.indexOf(logBox);
  const iDbg = kids.indexOf(dbgBody);
  ok(iDbg >= 0 && iBox >= 0 && iDbg < iBox, 'U-N3 调试分区排在日志框之前（文档序：工具栏 → 调试 → 日志框）');
  eq(logBox.style.height, 'calc(72vh - 210px)', 'U-N4 日志框 style.height=calc(72vh - 210px)');
  eq(logBox.style.minHeight, '180px', 'U-N5 日志框 style.minHeight=180px');
  h.UiPanel.switchTab('logs');
  const kidsAfter = logsPage.children;
  ok(kidsAfter[kidsAfter.length - 1] === logBox, 'U-N7 切到 logs 页后日志框仍是最后一个子元素');
  clickTab('candidates');
}

// =====================================================================
console.log('\n=== LG-1 / LG-3: PD-07 日志保留策略（缓冲 4000 + 钉住关键 tag/WARN + stats 字段） ===');
{
  const quietConsole = { log() { }, info() { }, warn() { }, debug() { }, error() { } };
  const env2 = makeGameEnv();
  const ctx2 = bootHelper(env2, null, { console: quietConsole });
  const L = ctx2.h.Logger;

  const st0 = L.stats();
  ok(!!st0, 'LG-3a Logger.stats() 存在');
  eq(st0.bufferMax, 4000, 'LG-1a stats().bufferMax = 4000（LOG_BUFFER_MAX 2000 → 4000）');
  ok(['buffer', 'bufferMax', 'warnRing', 'pinned'].every((k) => Object.prototype.hasOwnProperty.call(st0, k)),
    'LG-3b stats() 暴露 buffer / bufferMax / warnRing / pinned（实得 ' + Object.keys(st0).join(',') + '）');
  L.clear();
  eq(L.stats().buffer, 0, 'LG-3c clear() 后 stats().buffer = 0');
  eq(L.stats().pinned, 0, 'LG-3d 清空后 stats().pinned = 0');
  eq(L.stats().warnRing, 0, 'LG-3e 清空后 stats().warnRing = 0');

  // 6 条钉住条目：4 个关键 tag（含前缀匹配 sched/* / treasure/*）+ WARN + ERROR
  L.info('rally/proto-filter', 'proto filter kept', { total: 12 });
  L.info('rally/weak-probe', 'weak probe kept', { found: false });
  L.info('sched/quota-skip', 'quota skip kept', { task: 'rally.send' });
  L.info('treasure/candidates', 'candidates kept', { count: 3 });
  L.warn('rally/any-warn', 'warn kept', { tookMs: 900 });
  L.error('misc/any-error', 'error kept', { code: 1 });
  eq(L.stats().pinned, 6, 'LG-1b 6 条钉住条目全部计入 stats().pinned');
  eq(L.stats().warnRing, 2, 'LG-3f WARN/ERROR 进独立环形：warnRing = 2');

  // 灌 5000 条无关 INFO：钉住条目必须都还在，最旧的 INFO 被打掉
  for (let i = 0; i < 5000; i++) L.info('misc/noise', 'noise ' + i, { i: i });
  const st = L.stats();
  eq(st.buffer, 4000, 'LG-1c 灌 5000 条 INFO 后缓冲长度 = 4000');
  eq(st.buffer, st.bufferMax, 'LG-1d 缓冲长度顶到上限即停（不超 bufferMax）');
  eq(st.pinned, 6, 'LG-1e 灌 5000 条 INFO 后钉住条目仍是 6 条');
  eq(st.warnRing, 2, 'LG-3g WARN/ERROR 环形不受 INFO 灌注影响（warnRing = 2）');
  const ents = L.entries();
  eq(ents.length, st.buffer, 'LG-3h entries() 与 stats().buffer 一致');
  const tags = ents.map((e) => e.tag);
  ok(tags.indexOf('rally/proto-filter') !== -1, 'LG-1f rally/proto-filter 的 INFO 未被挤掉');
  ok(tags.indexOf('rally/weak-probe') !== -1, 'LG-1g rally/weak-probe 的 INFO 未被挤掉');
  ok(tags.indexOf('sched/quota-skip') !== -1, 'LG-1h sched/* 的 INFO 未被挤掉');
  ok(tags.indexOf('treasure/candidates') !== -1, 'LG-1i treasure/* 的 INFO 未被挤掉');
  ok(ents.some((e) => e.tag === 'rally/any-warn' && e.level === 'WARN'), 'LG-1j WARN 未被 INFO 挤掉');
  ok(ents.some((e) => e.tag === 'misc/any-error' && e.level === 'ERROR'), 'LG-1k ERROR 未被 INFO 挤掉');
  const noiseMsgs = ents.filter((e) => e.tag === 'misc/noise').map((e) => e.message);
  eq(noiseMsgs.length, 3994, 'LG-1l 无关 INFO 只剩 3994 条（4000 - 6 条钉住）');
  eq(noiseMsgs.indexOf('noise 0'), -1, 'LG-1m 最旧的 INFO（noise 0）已被淘汰');
  eq(noiseMsgs.indexOf('noise 1005'), -1, 'LG-1n 第 1006 条最旧 INFO（noise 1005）已被淘汰');
  ok(noiseMsgs.indexOf('noise 1006') !== -1, 'LG-1o 第 1007 条 INFO（noise 1006）仍在缓冲内');
  ok(noiseMsgs.indexOf('noise 4999') !== -1, 'LG-1p 最新一条 INFO（noise 4999）在缓冲内');
  eq(ents[ents.length - 1].message, 'noise 4999', 'LG-1q 缓冲尾部是最新一条日志');
  eq(Object.keys(ents[0]).join(','), 'ts,time,runId,level,levelNum,tag,message,fields',
    'LG-3i 缓冲条目字段与既有导出约定一致（无新增字段）');
}

console.log('\n=== LG-1(续) / LG-3: 钉住条目占满时 WARN 仍由独立环形保住 ===');
{
  const quietConsole = { log() { }, info() { }, warn() { }, debug() { }, error() { } };
  const env3 = makeGameEnv();
  const ctx3 = bootHelper(env3, null, { console: quietConsole });
  const L = ctx3.h.Logger;
  L.clear();
  L.warn('rally/warn-early', 'early warn', { tookMs: 1200 });
  // 钉住 tag 的 INFO 灌 4100 条：钉住上限 LOG_PIN_MAX=3000（75% 缓冲），超出丢最旧钉住，WARN 仍在 warnRing
  for (let i = 0; i < 4100; i++) L.info('sched/tick-slow', 'tick ' + i, { i: i });
  const st = L.stats();
  eq(st.buffer, 3000, 'LG-1r 钉住 tag 灌满 → 钉住上限 3000（不再占满 4000）');
  eq(st.warnRing, 1, 'LG-3j WARN 仍留在独立环形（warnRing = 1）');
  eq(st.pinned, 3000, 'LG-1s 缓冲内钉住条目 = LOG_PIN_MAX(3000)');
  const kept = L.entries().filter((e) => e.tag === 'rally/warn-early');
  eq(kept.length, 1, 'LG-1t 被挤出 buffer 的 WARN 仍出现在 entries()（warnRing 兜底）');
  ok(L.entries().some((e) => e.tag === 'sched/tick-slow'), 'LG-1u 关键 tag 仍保留最近 3000 条');
  L.info('misc/after-pin-flood', 'ordinary info kept', { ok: true });
  ok(L.entries().some((e) => e.tag === 'misc/after-pin-flood'), 'LG-1v 钉住灌满后普通 INFO 仍能留在缓冲（不被冲掉）');
}

console.log('\n=== LG-2 / LG-3: wheel/hit 明细不入缓冲、导出 .jsonl 每行一条记录 ===');
{
  const captured = [];
  class FakeBlob { constructor(parts, opts) { this.parts = parts; this.type = opts && opts.type; } }
  const quietConsole = { log() { }, info() { }, warn() { }, debug() { }, error() { } };
  const env4 = makeGameEnv();
  const ctx4 = bootHelper(env4, null, {
    console: quietConsole,
    Blob: FakeBlob,
    URL: { createObjectURL: (b) => { captured.push(b.parts.join('')); return 'blob:stub'; }, revokeObjectURL() { } }
  });
  const L4 = ctx4.h.Logger;
  L4.clear();
  L4.info('rally/proto-filter', 'exported pinned info', { total: 2 });
  L4.warn('sched/quota-skip', 'exported warn', { spentMs: 120 });
  L4.verbose('wheel/hit', 'wheel detail stays out of buffer', { path: 'Bag/List2' });
  L4.verbose('wheel/hit', 'wheel detail stays out of buffer', { path: 'Bag/List2' });
  eq(L4.stats().buffer, 2, 'LG-2a verbose 明细不进 buffer（buffer 仍为 2 条）');
  eq(L4.verboseEntries().length, 2, 'LG-2b verbose 明细留在内存环里（2 条）');
  ok(L4.entries().every((e) => e.tag !== 'wheel/hit'), 'LG-2c entries() 里没有 wheel/hit 明细');

  L4.exportJsonl();
  const text = captured[0] || '';
  const lines = text.split('\n').filter((l) => l.length > 0);
  const recs = lines.map((l) => JSON.parse(l));
  eq(lines.length, recs.length, 'LG-3k 导出 .jsonl 每行一条可解析记录（' + lines.length + ' 行）');
  eq(lines.length, 2, 'LG-3l 导出记录数 = 缓冲条数（verbose 明细不入导出）');
  eq(Object.keys(recs[0]).join(','), 'ts,time,runId,level,levelNum,tag,message,fields',
    'LG-3m 导出记录字段与既有约定一致');
  eq(recs.filter((r) => r.tag === 'wheel/hit').length, 0, 'LG-2d 导出文件里 wheel/hit 明细 0 条（≤ 1）');
  eq(recs.filter((r) => r.tag === 'rally/proto-filter').length, 1, 'LG-3n 导出保留关键 tag 记录');
  eq(recs.filter((r) => r.level === 'WARN').length, 1, 'LG-3o 导出保留 WARN 记录');
}

console.log('\n=== U-Q: 一键采集卡（无启用开关/确认块；点击即开始/停止；等级上限按官方 7/8/9）===');
{
  clickTab('candidates');
  // 协议齐全 + 队列/兵力可读：点一次卡片就能真的发出 CgMapSearch。
  env.win.sg.PsSearchType = Object.assign({}, env.win.sg.PsSearchType, { New_Res: 5 });
  env.win.sg.PsArmyType = Object.assign({}, env.win.sg.PsArmyType, { GATHER_NEW_RES: 35 });
  env.win.sg.PsMapNodeType = Object.assign({}, env.win.sg.PsMapNodeType, { NEW_RES: 15 });
  env.win.cc.CommonData.instance.stamina = 500;
  env.win.cc.CommonData.instance.maxMarchNum = 6;
  env.win.cc.CommonData.instance.curMarchNum = 0;
  env.win.cc.CommonData.instance.citySoldiersData = { '1': { count: 5000 } };
  env.win.cc.SLGUIUtils = { getMarchQueueNumData() { return { maxNum: 6 }; }, curMarchNum: 0 };
  env.win.ME = { heroSystem: { getAllHasHero() { return [{ id: 2304, heroesStates: 0, heroStates: 0, state: 1 }]; } } };
  // 官方赛季状态（SeasonMgr / ZFSeasonMgr 经 sys 模块导出解析，实例由 stub 提供；值实时读 seasonState）。
  const seasonState = { inK: true, id: 5 };
  function SeasonMgrStub() { }
  SeasonMgrStub.instance = { getIsInKServer() { return seasonState.inK; } };
  function ZFSeasonMgrStub() { }
  ZFSeasonMgrStub.instance = { getCurZFSeasonId() { return seasonState.id; } };
  env.win.System = {
    'chunks:///_virtual/SeasonMgr.ts': { SeasonMgr: SeasonMgrStub },
    'chunks:///_virtual/ZFSeasonMgr.ts': { ZFSeasonMgr: ZFSeasonMgrStub },
    get(k) { return this[k] || null; }
  };
  // normalizeConfig 的 quickGather 默认值（enabled 字段已废弃，不再出现在配置里）。
  runtime.config.quickGather = {
    resLevel: 1, unMinedOnly: true, resOrder: ['FOOD', 'WOOD', 'WATER', 'IRON'],
    pollMs: 3000, searchGapMs: 1500, searchCacheTtlMs: 10000, searchTimeoutMs: 5000,
    confirmTimeoutMs: 3000, rejectCooldownMs: 60000, maxPerRun: null
  };
  h.QuickGather._reset();
  h.MobCampProto._searchThrottleReset();
  h.UiPanel.refreshSettingsControls();
  const card = findByAttr('data-sgbh-quick-gather-card')[0];
  ok(!!card, 'U-Q0 一键采集卡存在');
  const inCard = (attr) => card.querySelectorAll('[' + attr + ']');
  const el1 = (attr) => inCard(attr)[0];
  const levelEl = el1('data-sgbh-quick-gather-level');
  const levelValEl = el1('data-sgbh-quick-gather-level-value');
  const unminedEl = el1('data-sgbh-quick-gather-unmined');
  const toggleBtn = el1('data-sgbh-quick-gather-toggle');
  const stateEl = el1('data-sgbh-quick-gather-state');

  ok(!Object.prototype.hasOwnProperty.call(runtime.config.quickGather, 'enabled'),
    'U-Q1c quickGather 配置里没有 enabled 字段（旧存档字段已移除）');

  // U-Q2 控件顺序固定：标题「一键采集」→ 资源等级行 → 只要未开采 → -toggle → -state
  const hasDesc = (root, target) => { let hit = false; walk(root, (n) => { if (n === target) hit = true; }); return hit; };
  const order = [];
  (card.children || []).forEach((c) => {
    if (c === toggleBtn || hasDesc(c, toggleBtn)) { if (order.indexOf('toggle') === -1) order.push('toggle'); }
    else if (hasDesc(c, levelEl)) order.push('level');
    else if (hasDesc(c, unminedEl)) order.push('unmined');
    else if (hasDesc(c, stateEl)) order.push('state');
  });
  eq(order.join(','), 'toggle,level,unmined,state',
    'U-Q2 控件顺序：行头 -toggle → 资源等级 → 只要未开采 → -state');

  // U-Q3 默认（未锁定、协议齐全）：直接可用、文案「开始采集」、状态行 = QuickGather.stateText()
  eq(toggleBtn.disabled, false, 'U-Q3a 默认（未锁定/协议齐）-toggle 可用（不再有启用开关门禁）');
  eq(toggleBtn.title, '', 'U-Q3b 门禁全开 → -toggle.title 空串');
  eq(toggleBtn.textContent, '开始', 'U-Q3c 空闲态按钮文案「开始」');
  eq(stateEl.textContent, h.QuickGather.stateText(), 'U-Q3d -state 与 QuickGather.stateText() 同源');
  ok(/^空闲/.test(String(stateEl.textContent)), 'U-Q3e 默认状态行是空闲行（QP-02：空闲 · 余 n 队）', stateEl.textContent);
  eq(h.QuickGather.state().active, false, 'U-Q3f 默认未运行');

  // U-Q4 点击一次：active=true 且真的发出搜索；不写任何 enabled 配置
  ctx.clearLogs();
  toggleBtn.click();
  eq(h.QuickGather.state().active, true, 'U-Q4a 点一次 → 本轮启动（active=true）');
  eq(toggleBtn.textContent, '停止', 'U-Q4b 运行中按钮文案「停止」');
  ok(ctx.findLogs('quickgather/search').some((l) => /quick gather search$/.test(String(l.msg))), 'U-Q4c 点击即发出搜索（quickgather/search）');
  eq(h.MobCampProto._searchPending().filter((p) => (p.owner || '') === 'quick').length, 1, 'U-Q4d 41 里挂着 1 条 quick 在途搜索');
  eq(h.QuickGather.state().phase, 'wait-result', 'U-Q4e 相位 wait-result');
  ok(!Object.prototype.hasOwnProperty.call(runtime.config.quickGather, 'enabled'), 'U-Q4f 点开始不写 enabled 配置');

  // U-Q5 再点一次：停止
  toggleBtn.click();
  eq(h.QuickGather.state().active, false, 'U-Q5a 再点一次 → 停止（active=false）');
  eq(toggleBtn.textContent, '开始', 'U-Q5b 停止后按钮文案「开始」');
  eq(h.MobCampProto._searchPending().filter((p) => (p.owner || '') === 'quick').length, 0, 'U-Q5c 停止同时摘掉 quick 在途 pending');
  eq(stateEl.textContent, h.QuickGather.stateText(), 'U-Q5d 停止后 -state 仍与 stateText() 同源');

  // U-Q6 协议缺失门禁：禁用 + title 给缺的名字
  const realSearchCtor = env.win.sg.CgMapSearch;
  delete env.win.sg.CgMapSearch;
  h.UiPanel.refreshSettingsControls();
  eq(toggleBtn.disabled, true, 'U-Q6a 协议缺失 → -toggle 禁用');
  eq(toggleBtn.title, '游戏功能暂未就绪，无法采集', 'U-Q6b 协议缺失 title 给出用户可读提示');
  toggleBtn.click();
  eq(h.QuickGather.state().active, false, 'U-Q6c 协议缺失时点击不启动');
  env.win.sg.CgMapSearch = realSearchCtor;
  h.UiPanel.refreshSettingsControls();
  eq(toggleBtn.disabled, false, 'U-Q6d 协议补齐 → -toggle 恢复可用');
  eq(toggleBtn.title, '', 'U-Q6e 协议补齐后 title 清空');

  // U-Q7 设成未开采复选框文案（勾选读写 unMinedOnly）
  eq(unminedEl && unminedEl.parentNode ? unminedEl.parentNode.textContent : null, '只要未开采',
    'U-Q7a -unmined 所在 label 文案 = 只要未开采');
  eq(unminedEl.checked, true, 'U-Q7b unMinedOnly=true → -unmined 勾选');
  unminedEl.checked = false;
  unminedEl.dispatch('change');
  eq(runtime.config.quickGather.unMinedOnly, false, 'U-Q7c 取消勾选写 unMinedOnly=false');
  unminedEl.checked = true;
  unminedEl.dispatch('change');

  // U-Q8 自动执行卡内一键采集 5 枚钩子各恰 1 个
  ['data-sgbh-quick-gather-level', 'data-sgbh-quick-gather-level-value',
    'data-sgbh-quick-gather-unmined', 'data-sgbh-quick-gather-toggle', 'data-sgbh-quick-gather-state']
    .forEach((attr) => { eq(inCard(attr).length, 1, 'U-Q8 自动执行卡内 ' + attr + ' 恰 1 个（QG-02）'); });

  // U-Q9 等级上限按官方公式（SeasonMgr.getIsInKServer / ZFSeasonMgr.getCurZFSeasonId）：7 / 8 / 9
  ok(/^official-/.test(String(h.QuickGather.levelLimitOf().via)), 'U-Q9a via 记官方公式来源', h.QuickGather.levelLimitOf());
  seasonState.inK = true; seasonState.id = 5;
  eq(h.QuickGather.levelLimitOf().max, 9, 'U-Q9b K 服且赛季 ≥3 → 9');
  eq(h.QuickGather.levelLimitOf().via, 'official-slider:kvk:3', 'U-Q9c via=official-slider:kvk:3');
  seasonState.inK = true; seasonState.id = 2;
  eq(h.QuickGather.levelLimitOf().max, 8, 'U-Q9d K 服赛季 <3 → 8');
  seasonState.inK = true; seasonState.id = null;
  eq(h.QuickGather.levelLimitOf().max, 8, 'U-Q9e K 服但赛季读不到 → 8（>=3 不成立）');
  seasonState.inK = false; seasonState.id = 5;
  eq(h.QuickGather.levelLimitOf().max, 7, 'U-Q9f 非 K 服 → 7');
  eq(h.QuickGather.levelLimitOf().via, 'official-slider:non-kvk', 'U-Q9g 非 K 服 via=official-slider:non-kvk');
  // 旧口径残留：MobCampProto.searchLevelLimit('mob') 不再影响资源上限（那是流寇搜索的上限）
  const origSearchLevelLimit = h.MobCampProto.searchLevelLimit;
  h.MobCampProto.searchLevelLimit = () => ({ max: 35, via: 'GcMapSearchInfo(limit)' });
  eq(h.QuickGather.levelLimitOf().max, 7, 'U-Q9h searchLevelLimit 的 35 不再影响资源等级上限（仍按官方公式 7）');
  h.MobCampProto.searchLevelLimit = origSearchLevelLimit;

  // U-Q10 滑块 max 跟随官方上限（缓存的导出类不变、值实时读 seasonState）
  seasonState.inK = true; seasonState.id = 5;
  h.UiPanel.refreshSettingsControls();
  eq(levelEl.min, '1', 'U-Q10a -level.min=1');
  eq(levelEl.max, '9', 'U-Q10b K 服赛季 ≥3 → -level.max=9');
  eq(levelEl.disabled, false, 'U-Q10c 读到上限 → -level 可用');
  ok(String(levelEl.title).indexOf('等级上限未知') === -1, 'U-Q10d title 不写「等级上限未知」', levelEl.title);
  seasonState.inK = true; seasonState.id = 1;
  h.UiPanel.refreshSettingsControls();
  eq(levelEl.max, '8', 'U-Q10e K 服赛季 <3 → -level.max=8');
  seasonState.inK = false;
  h.UiPanel.refreshSettingsControls();
  eq(levelEl.max, '7', 'U-Q10f 非 K 服 → -level.max=7');
  // 配置等级超过上限时钳制到上限
  runtime.config.quickGather.resLevel = 12;
  h.UiPanel.refreshSettingsControls();
  eq(levelEl.value, '7', 'U-Q10g resLevel=12 超过上限 7 → 钳到 7（clamp 跟随新上限）');
  eq(runtime.config.quickGather.resLevel, 7, 'U-Q10h 钳制写回配置');
  runtime.config.quickGather.resLevel = 1;
  seasonState.inK = true; seasonState.id = 5;
  h.UiPanel.refreshSettingsControls();

  // U-Q11 上限读不到（levelLimitOf 返回 null）→ 按官方默认 7 兜底、滑块仍可用、不写未知 tooltip（QG-LEVEL）
  const realLimitOf = h.QuickGather.levelLimitOf;
  h.QuickGather.levelLimitOf = () => ({ max: null, via: '' });
  h.UiPanel.refreshSettingsControls();
  eq(levelEl.max, '7', 'U-Q11a 上限读不到 → 按官方默认 7 兜底（不是 max=1）');
  eq(levelEl.disabled, false, 'U-Q11b 上限读不到 → -level 仍可用（不静默禁用）');
  eq(levelEl.title, '', 'U-Q11c 上限读不到 → 不显示内部未知 tooltip');
  h.QuickGather.levelLimitOf = realLimitOf;
  h.UiPanel.refreshSettingsControls();

  // U-Q10i 上限来源未定（official-default7，游戏帧尚未读到）时不覆盖已选等级，读到真实上限后恢复
  const realLimitQ10 = h.QuickGather.levelLimitOf;
  runtime.config.quickGather.resLevel = 9;
  h.QuickGather.levelLimitOf = () => ({ max: 7, via: 'official-default7' });
  h.UiPanel.refreshSettingsControls();
  eq(runtime.config.quickGather.resLevel, 9, 'U-Q10i 上限来源未定时不覆盖已选等级 9（避免刷新后配置被改小）');
  eq(levelValEl.textContent, 'Lv7', 'U-Q10j 未定上限时只按上限 7 显示');
  h.QuickGather.levelLimitOf = () => ({ max: 9, via: 'official-slider:kvk:3' });
  h.UiPanel.refreshSettingsControls();
  eq(levelEl.value, '9', 'U-Q10k 读到真实上限 9 后恢复已选等级 9');
  eq(levelValEl.textContent, 'Lv9', 'U-Q10l 恢复后文案 Lv9');
  h.QuickGather.levelLimitOf = realLimitQ10;
  runtime.config.quickGather.resLevel = 1;
  h.UiPanel.refreshSettingsControls();

  // U-Q12 等级值文案 Lv{n}（R-21-10 / AC-64）
  ok(/^Lv\d+$/.test(String(levelValEl.textContent)), 'U-Q12a -level-value 默认文案匹配 /^Lv\\d+$/', levelValEl.textContent);
  levelEl.value = '5';
  levelEl.dispatch('input');
  eq(levelValEl.textContent, 'Lv5', 'U-Q12 滑块拖到 5 → -level-value=Lv5');
  eq(levelEl.max, '9', 'U-Q12b 拖动不改上限');
  levelEl.value = '15';
  const writesQ = [];
  const origSetQ = w.GM_setValue;
  w.GM_setValue = (k, v) => { if (k === 'sgbh_config_v1') writesQ.push(v); return origSetQ(k, v); };
  levelEl.dispatch('change');
  w.GM_setValue = origSetQ;
  eq(runtime.config.quickGather.resLevel, 9, 'U-Q12c 拖过上限 → 钳到 9 并写回配置');
  eq(levelValEl.textContent, 'Lv9', 'U-Q12d 钳制后文案同步 Lv9');
  ok(writesQ.some((cfg) => cfg && cfg.quickGather && cfg.quickGather.resLevel === 9),
    'U-Q12e 一键采集选中的资源等级已写入 sgbh_config_v1（下次登录可读回）', writesQ.length);

  // U-Q13 锁定态：-toggle 禁用 + title「已锁定，无法采集」+ 状态行「已锁定 · 仅可查看」
  runtime.locked = true;
  h.UiPanel.refreshSettingsControls();
  eq(toggleBtn.disabled, true, 'U-Q13a 锁定态 -toggle 禁用');
  eq(toggleBtn.title, '已锁定，无法采集', 'U-Q13b 锁定态 -toggle.title 逐字「已锁定，无法采集」');
  eq(stateEl.textContent, '已锁定 · 仅可查看', 'U-Q13c -state 锁定文案 = 已锁定 · 仅可查看');
  toggleBtn.click();
  eq(h.QuickGather.state().active, false, 'U-Q13d 锁定态点击不启动');
  runtime.locked = false;
  h.UiPanel.refreshSettingsControls();
  eq(toggleBtn.disabled, false, 'U-Q13e 解锁后 -toggle 恢复可用');
  eq(toggleBtn.title, '', 'U-Q13f 解锁后 title 清空');
}

console.log('\n=== U-P: R-21-5 延时卡行结构 / R-21-7 调试子标题 / R-21-8① box-sizing（AC-61 / AC-62 / AC-65） ===');
{
  clickTab('candidates');
  const box = findByAttr('data-sgbh-net-latency')[0];
  ok(!!box, 'U-P0 网络延时行存在');
  const netTxt = String((box && box.textContent) || '');
  ok(/^网络延时 /.test(netTxt), 'U-P1 压缩成一行「网络延时 …」', netTxt);
  ok(/^网络延时 (暂无|\d+ ms)/.test(netTxt), 'U-P1b 延时值：N ms 或 暂无（不写 0/-1/NaN）', netTxt);
  ok(!/NaN|null|undefined|-1(?!\d)/.test(netTxt), 'U-P2 不出现 NaN/null/undefined/-1', netTxt);
  eq((box && box.children || []).length, 0, 'U-P3 单行文本节点（无 4 行子结构）');
  ok(box && box.style.flex === '1 1 100%', 'U-P4 满行 flex:1 1 100%', box && box.style.flex);
  ok(box && /text-xs/.test(String(box.className)), 'U-P5 用 TW.meta 弱化文本', box && box.className);

  // U-P7 / U-P8 / U-P9：调试分区子标题（R-21-7 / AC-62）
  const logsPage = pageOf('logs');
  const kids = logsPage.children;
  const idxOfText = (t) => { for (let i = 0; i < kids.length; i++) if (kids[i] && kids[i].textContent === t) return i; return -1; };
  const iDbgTitle = idxOfText('调试');
  const iTasksTitle = idxOfText('定时任务');
  const iDbgBody = kids.indexOf(findByAttr('data-sgbh-debug-body')[0]);
  ok(iTasksTitle >= 0, 'U-P7a logs 页有子标题「定时任务」');
  ok(iDbgTitle >= 0 && iTasksTitle > iDbgTitle, 'U-P7b 「定时任务」在「调试」之后', { iDbgTitle, iTasksTitle });
  ok(iDbgBody >= 0 && iTasksTitle < iDbgBody, 'U-P7 「定时任务」在 debug-body 之前（AC-62）', { iTasksTitle, iDbgBody });
  const clsOfText = (t) => { for (let i = 0; i < kids.length; i++) if (kids[i] && kids[i].textContent === t) return kids[i].className; return null; };
  const clsTasks = clsOfText('定时任务');
  const clsState = clsOfText('当前状态');
  const clsDbg = clsOfText('调试');
  // 两个子标题（定时任务 / 当前状态）共用同一子标题样式，与分区标题分层。
  ok(!!clsTasks && clsTasks === clsState, 'U-P9a 两个子标题 className 相同', { clsTasks, clsState });
  ok(clsTasks !== clsDbg, 'U-P9 分区标题与子标题分层（className 不同）', { clsTasks, clsDbg });

  // U-P10 / U-P11：box-sizing:border-box（R-21-8① / AC-65）
  eq(runtime.panels.root.style.boxSizing, 'border-box', 'U-P10 面板根 style.boxSizing=border-box');
  const uiCls = (w.document.head.children || []).filter((c) => c && c.id === 'sgbh-ui-classes')[0] || null;
  ok(!!uiCls && String(uiCls.textContent).indexOf('#sgbh-helper-root *,#sgbh-helper-root *::before,#sgbh-helper-root *::after{box-sizing:border-box}') !== -1,
    'U-P11 sgbh-ui-classes 含面板根与后代的 box-sizing 规则');
}

console.log('\n=== U-S: 日志页「调度任务详情」默认折叠 + 点击展开（新需求） ===');
{
  const Sc = h.Scheduler;
  clickTab('logs');
  const logsPage = pageOf('logs');
  const toggle = findByAttr('data-sgbh-debug-sched-toggle')[0];
  const schedBody = findByAttr('data-sgbh-debug-sched-body')[0];
  ok(!!toggle && !!schedBody, 'U-S1 新增钩子 data-sgbh-debug-sched-toggle / data-sgbh-debug-sched-body');

  // 文档序：定时任务块 → 调度任务详情（标题 + body）→ 当前状态
  const kids = logsPage.children;
  const iDbgBody = kids.indexOf(findByAttr('data-sgbh-debug-body')[0]);
  const iToggle = kids.indexOf(toggle);
  const iSchedBody = kids.indexOf(schedBody);
  const iStateTitle = kids.findIndex((k) => k && k.textContent === '当前状态');
  ok(iDbgBody >= 0 && iToggle === iDbgBody + 1, 'U-S2a 调度任务详情紧跟在「定时任务」块之后', { iDbgBody, iToggle });
  ok(iToggle >= 0 && iSchedBody === iToggle + 1, 'U-S2b 调度详情 body 紧跟标题', { iToggle, iSchedBody });
  ok(iStateTitle > iSchedBody, 'U-S3 「当前状态」区在调度详情之后', { iStateTitle, iSchedBody });
  ok(kids[kids.length - 1] === findByAttr('data-sgbh-logbox')[0], 'U-S4 日志框仍是 logs 页最后一个子元素');

  // ---- 默认折叠 ----
  eq(schedBody.style.display, 'none', 'U-S6 默认折叠：body style.display=none');
  eq(schedBody.children.length, 0, 'U-S7 默认折叠时不建任务行（0 行）');
  ok(/^▸/.test(String(toggle.textContent)) && String(toggle.textContent).indexOf('调度任务详情（') !== -1,
    'U-S8 默认标题带 ▸ 箭头 + 「调度任务详情（N）」', toggle.textContent);
  eq(attrOf(toggle, 'aria-expanded'), 'false', 'U-S9 默认 aria-expanded=false');

  // ---- 注册 fake 任务 → 折叠态刷新：标题计数更新、仍不建行 ----
  Sc.add({ id: 'fake.debug.demo', level: 'L', scenario: 'ui', intervalMs: 600000, run: () => { } });
  Sc.add({ id: 'fake.debug.urgent', level: 'H', scenario: 'treasure', urgent: true, deadlineAt: Date.now() + 4000, intervalMs: 600000, run: () => { } });
  runtime.refreshDebugViewFn();
  const n0 = Sc.list().length;
  ok(n0 >= 2, 'U-S10 Scheduler.list() 含已注册的 fake 任务', n0);
  ok(String(toggle.textContent).indexOf('调度任务详情（' + n0) !== -1,
    'U-S11 折叠标题计数 = Scheduler.list().length', toggle.textContent);
  ok(String(toggle.textContent).indexOf('urgent 1') !== -1, 'U-S12 有 urgent 任务时标题带「urgent M」', toggle.textContent);
  eq(schedBody.style.display, 'none', 'U-S13 2s 刷新不改变默认折叠态');
  eq(schedBody.children.length, 0, 'U-S14 折叠态刷新仍不建任务行（不碰 DOM）');

  // ---- 点击标题展开 ----
  toggle.click();
  eq(schedBody.style.display, 'block', 'U-S15 点击标题 → 展开（body display=block）');
  eq(attrOf(toggle, 'aria-expanded'), 'true', 'U-S16 展开态 aria-expanded=true');
  ok(/^▾/.test(String(toggle.textContent)), 'U-S17 展开后箭头变 ▾', toggle.textContent);
  const rowOf = (id) => schedBody.children.filter((r) => r && r.children && r.children[0] && r.children[0].textContent === id)[0];
  const detailOf = (id) => { const r = rowOf(id); return r && r.children[1] ? String(r.children[1].textContent) : ''; };
  ok(!!rowOf('fake.debug.demo'), 'U-S18 展开后逐任务一行：含 fake.debug.demo 行');
  const demoDetail = detailOf('fake.debug.demo');
  ok(/^L\/P3/.test(demoDetail), 'U-S19a demo 行详情以 level/priority（L/P3）开头', demoDetail);
  ok(/场景 界面/.test(demoDetail), 'U-S19b demo 行详情含中文场景', demoDetail);
  ok(/周期 \d/.test(demoDetail), 'U-S19c demo 行详情含周期（ms）', demoDetail);
  ok(/下次 /.test(demoDetail) && /(已过期|\+\d)/.test(demoDetail), 'U-S19d demo 行详情含下次到期（相对 now）', demoDetail);
  ok(/运行中/.test(demoDetail), 'U-S19e demo 行详情含 enabled', demoDetail);
  ok(/runs \d+/.test(demoDetail) && /errors \d+/.test(demoDetail), 'U-S19f demo 行详情含 runs / errors', demoDetail);
  ok(/avg /.test(demoDetail) && /max /.test(demoDetail) && /slow \d+/.test(demoDetail), 'U-S19g demo 行详情含 avgMs/maxMs/slow', demoDetail);
  ok(/顺延 \d+/.test(demoDetail) && /超限 \d+/.test(demoDetail), 'U-S19h demo 行详情含 deferred / capped', demoDetail);
  const urgentDetail = detailOf('fake.debug.urgent');
  ok(/^H\/P1/.test(urgentDetail), 'U-S20a urgent 行详情 level/priority = H/P1', urgentDetail);
  ok(/urgent/.test(urgentDetail) && /deadline 剩余 \d/.test(urgentDetail), 'U-S20b urgent 行带 urgent + deadline 相对剩余 ms', urgentDetail);
  ok(/场景 宝藏/.test(urgentDetail) && /deadline —/.test(demoDetail), 'U-S20c 无 deadline 的任务显示「deadline —」', { urgentDetail, demoDetail });
  eq(schedBody.children.length, n0, 'U-S21 展开后行数 = Scheduler.list().length');

  // ---- 展开态跨 2s 刷新保持 + 节点复用 ----
  const firstRowNode = schedBody.children[0];
  runtime.refreshDebugViewFn();
  eq(schedBody.style.display, 'block', 'U-S22 2s 刷新后仍保持展开');
  eq(schedBody.children.length, n0, 'U-S23 刷新后行数不变（增量同步）');
  ok(schedBody.children[0] === firstRowNode, 'U-S24 刷新复用既有行节点（不重建 DOM）');

  // ---- 折叠：不重建行；标题计数仍更新；再展开显示最新 ----
  toggle.click();
  eq(schedBody.style.display, 'none', 'U-S25 再点标题 → 折叠');
  eq(attrOf(toggle, 'aria-expanded'), 'false', 'U-S26 折叠后 aria-expanded=false');
  eq(schedBody.children.length, n0, 'U-S27 折叠时不清空既有行（不重建）');
  const frozen = textsOf(schedBody).join('|');
  Sc.add({ id: 'fake.debug.late', level: 'M', scenario: 'session', intervalMs: 600000, run: () => { } });
  runtime.refreshDebugViewFn();
  const n1 = Sc.list().length;
  ok(n1 === n0 + 1, 'U-S28 新增任务后 Scheduler.list() 计数 +1', { n0, n1 });
  ok(String(toggle.textContent).indexOf('调度任务详情（' + n1) !== -1,
    'U-S29 折叠时标题计数仍随 list() 更新', toggle.textContent);
  eq(textsOf(schedBody).join('|'), frozen, 'U-S30 折叠时任务行内容不重建（文本逐字不变）');
  eq(schedBody.children.length, n0, 'U-S31 折叠时新任务不落 DOM（行数不变）');
  toggle.click();
  eq(schedBody.style.display, 'block', 'U-S32 再次展开恢复显示');
  ok(!!rowOf('fake.debug.late'), 'U-S33 再次展开后列出新增任务（展开即渲染最新）');
  eq(schedBody.children.length, n1, 'U-S34 再次展开后行数 = 新的 list() 长度');

  // ---- 键盘 Enter / Space 与 click 等效 ----
  toggle.click();
  eq(schedBody.style.display, 'none', 'U-S35 折叠准备');
  toggle.dispatch('keydown', { key: 'Enter', preventDefault() { } });
  eq(schedBody.style.display, 'block', 'U-S36 Enter 展开');
  toggle.dispatch('keydown', { key: ' ', preventDefault() { } });
  eq(schedBody.style.display, 'none', 'U-S37 Space 折叠');

  // ---- 无任务时展开提示「当前没有调度任务」 ----
  Sc.removePrefix('fake.debug.');
  Sc.removePrefix('');
  eq(Sc.list().length, 0, 'U-S38 清空后 Scheduler.list() 为空');
  runtime.refreshDebugViewFn();
  ok(String(toggle.textContent).indexOf('调度任务详情（0') !== -1, 'U-S39 无任务时标题计数 0', toggle.textContent);
  toggle.click();
  eq(schedBody.style.display, 'block', 'U-S40 无任务时仍可展开');
  ok(textsOf(schedBody).some((t) => /当前没有调度任务/.test(t)), 'U-S41 无任务展开显示「当前没有调度任务」');
  eq(schedBody.children.length, 1, 'U-S42 无任务只建一行提示');

  // ---- 实现约束：新增代码不用 innerHTML / querySelector（热路径与安全扫描限制） ----
  const fragSrc = fs.readFileSync(
    fileURLToPath(new URL('../userscript/src/64-ui-log-debug.js', import.meta.url)), 'utf8');
  ok(!/\binnerHTML\b/.test(fragSrc), 'U-S43 64-ui-log-debug.js 无 innerHTML');
  ok(!/\bquerySelector(All)?\s*\(/.test(fragSrc), 'U-S44 64-ui-log-debug.js 无 querySelector/querySelectorAll');
  ok(/data-sgbh-debug-sched-toggle/.test(fragSrc) && /data-sgbh-debug-sched-body/.test(fragSrc),
    'U-S45 两个新钩子在片段源码里');
}

console.log('\n=== U-TH: 宝藏页「宝藏历史记录」区（跨天持久化 · 最近 100 条 · 只掩码） ===');
{
  const treBoxNow = () => findByAttr('data-sgbh-map-tre-list')[0] || null;
  const htmlOf = () => String((treBoxNow() || {}).innerHTML || '');
  const rowCountOf = (s) => (s.match(/data-sgbh-treasure-history-row="1"/g) || []).length;
  const histRowSegsOf = (s) => {
    const out = [];
    const key = 'data-sgbh-treasure-history-row="1"';
    let i = 0;
    while (true) {
      const k = s.indexOf(key, i);
      if (k < 0) break;
      const end = s.indexOf('</div>', k);
      out.push(s.slice(k, end > 0 ? end : s.length));
      i = end > 0 ? end : s.length;
    }
    return out;
  };

  // ① 空态：本套件此前没发过 help/rob → 历史区空态（不是不渲染）
  h.PanelQueries.renderCandidatesPanel();
  let html = htmlOf();
  ok(/data-sgbh-board-section="treasure-history"/.test(html), 'U-TH1 宝藏页有历史区块（board-section=treasure-history）');
  ok(/data-sgbh-section-title="宝藏历史记录"[^>]*>宝藏历史记录 \(0\)</.test(html),
    'U-TH2 空态标题「宝藏历史记录 (0)」', html.slice(-500));
  ok(/data-sgbh-board-empty="treasure-history"[^>]*>暂无宝藏历史记录。</.test(html),
    'U-TH3 无记录显示空态「暂无宝藏历史记录。」', html.slice(-500));
  ok(/成功 0 · 失败 0 · 待定 0/.test(html), 'U-TH4 空态 tail 计数全 0', html.slice(-500));
  ok(/data-sgbh-section-title="宝藏候选（自己）"/.test(html) &&
    html.indexOf('data-sgbh-section-title="宝藏候选（自己）"') < html.indexOf('data-sgbh-board-section="treasure-history"'),
    'U-TH5 历史区追加在宝藏候选分区之后（不遮候选）');
  eq(rowCountOf(html), 0, 'U-TH6 空态不建历史行');

  // ② 发 help + rob：记录即写 history，autoSend 里已触发面板刷新（不手动 render 也能看到）
  env.win.cc.AntiqueProxy = { Instance: {
    CgAntiquePitHelp() { }, CgAntiquePitRob() { }, CgAntiquePitReward() { }
  } };
  const longName = '这是一个非常非常长的盟友名字超过二十四个字的上限了吧';
  const rH = h.AntiqueProto.autoSend('help', { id: '3806900000350201', roleName: '盟友甲', gridX: 3, gridY: 4 }, 'ui-h');
  const rR = h.AntiqueProto.autoSend('rob', { id: '3806900000350202', ownerText: longName, gridX: 5, gridY: 6 }, 'ui-h');
  eq([rH.ok, rR.ok].join('/'), 'true/true', 'U-TH7 发包成功（流水落 sent）');
  html = htmlOf();
  ok(/data-sgbh-section-title="宝藏历史记录"[^>]*>宝藏历史记录 \(2\)</.test(html),
    'U-TH8 记录后自动刷新：历史区计数变 2（未手动重渲染）', html.slice(-500));
  eq(rowCountOf(html), 2, 'U-TH9 渲染 2 行历史记录');
  ok(/成功 0 · 失败 0 · 待定 2/.test(html), 'U-TH10 tail：发出未回包 → 成功 0 / 失败 0 / 待定 2', html.slice(-500));
  const segsSent = histRowSegsOf(html);
  ok(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/.test(segsSent[0] || ''), 'U-TH11 行内含 日期 时间（YYYY-MM-DD HH:MM:SS）', segsSent[0]);
  ok(/抢劫/.test(segsSent[0] || '') && /380\*\*\*202/.test(segsSent[0] || '') && /待定/.test(segsSent[0] || ''),
    'U-TH12 最新一行 = 抢劫 / 掩码 380***202 / 待定（倒序：新在前）', segsSent[0]);
  ok(/帮助/.test(segsSent[1] || '') && /盟友甲/.test(segsSent[1] || '') && /380\*\*\*201/.test(segsSent[1] || ''),
    'U-TH13 第二行 = 帮助 / 目标名 盟友甲 / 掩码 380***201', segsSent[1]);
  ok(html.indexOf('3806900000350201') === -1 && html.indexOf('3806900000350202') === -1,
    'U-TH14 HTML 不出现完整 id（只显示掩码）');
  ok(html.indexOf(longName) === -1 && html.indexOf(longName.slice(0, 24)) !== -1,
    'U-TH15 目标名截 24 字（完整长名不入页）', html.indexOf(longName.slice(0, 24)));
  ok(!/data-sgbh-treasure-history-row="1"[^>]*>(?:[^<]*<button)/.test(html),
    'U-TH16 历史行是只读文本（行内没有按钮 / 不跳格）');

  // ③ 回包改判：help code=0 → 成功、rob code=10 → 失败；行数不增、计数跟着变
  env.state.nextReply = { code: 0, id: { valueOf: () => '3806900000350201' } };
  env.msgHandlers['9805']('bytes');
  env.state.nextReply = { code: 10, id: { valueOf: () => '3806900000350202' } };
  env.msgHandlers['9807']('bytes');
  h.PanelQueries.renderCandidatesPanel();
  html = htmlOf();
  eq(rowCountOf(html), 2, 'U-TH17 回包后仍 2 行（就地改判、不新增）');
  ok(/成功 1 · 失败 1 · 待定 0/.test(html), 'U-TH18 tail：回包后 成功 1 / 失败 1 / 待定 0', html.slice(-500));
  const segsAfter = histRowSegsOf(html);
  ok(/>失败</.test(segsAfter[0] || ''), 'U-TH19 抢劫行改判「失败」', segsAfter[0]);
  ok(/>成功</.test(segsAfter[1] || ''), 'U-TH20 帮助行改判「成功」', segsAfter[1]);

  // ④ 只用既有 section 钩子 + 唯一新钩子 data-sgbh-treasure-history-row（不新增其它 data-sgbh-*）
  const histOnly = html.slice(html.indexOf('data-sgbh-board-section="treasure-history"'));
  const histHooks = Array.from(new Set(histOnly.match(/data-sgbh-[a-z0-9-]+/g) || [])).sort();
  eq(histHooks.join(','), 'data-sgbh-board-section,data-sgbh-section-tail,data-sgbh-section-title,data-sgbh-treasure-history-row',
    'U-TH21 历史区只用既有 section 钩子 + 唯一新钩子 data-sgbh-treasure-history-row');
  const carHtmlNow = String((findByAttr('data-sgbh-map-car-list')[0] || {}).innerHTML || '');
  ok(!/treasure-history/.test(carHtmlNow), 'U-TH22 马车区不受影响（carHtml 无 treasure-history）');

  // ⑤ 超过 100 条：头部计数用全量、只渲染最近 100 行、tail 注明「显示最近 100 / 共 N」
  const origRender = h.PanelQueries.renderCandidatesPanel;
  let renderCalls = 0;
  h.PanelQueries.renderCandidatesPanel = function () { renderCalls++; };
  for (let i = 0; i < 105; i++) h.AntiqueProto.autoSend('rob', { id: '3806900000361' + String(1000 + i).slice(1) }, 'ui-h');
  h.PanelQueries.renderCandidatesPanel = origRender;
  ok(renderCalls >= 105, 'U-TH23 每条流水写入后都触发一次宝藏页刷新（105 次记录 → 105 次刷新）', renderCalls);
  eq(h.AntiqueProto.treasureOpsHistoryOf('render').length, 107, 'U-TH24 历史全量 107 条（2 + 105，上限内不截断）');
  h.PanelQueries.renderCandidatesPanel();
  html = htmlOf();
  ok(/data-sgbh-section-title="宝藏历史记录"[^>]*>宝藏历史记录 \(107\)</.test(html),
    'U-TH25 标题计数用全量 107（不只当前显示）', html.slice(-600));
  eq(rowCountOf(html), 100, 'U-TH26 最多只渲染最近 100 行');
  ok(/显示最近 100 \/ 共 107/.test(html), 'U-TH27 tail 注明「显示最近 100 / 共 107」', html.slice(-600));
  ok(/成功 1 · 失败 1 · 待定 105/.test(html), 'U-TH28 tail 统计按全量（成功 1 / 失败 1 / 待定 105）', html.slice(-600));

  // ⑥ 再回包一条：内容随刷新更新（历史区不是一次性快照）
  env.state.nextReply = { code: 0, id: { valueOf: () => '3806900000361104' } };
  env.msgHandlers['9807']('bytes');
  h.PanelQueries.renderCandidatesPanel();
  html = htmlOf();
  ok(/成功 2 · 失败 1 · 待定 104/.test(html), 'U-TH29 新回包后 tail 跟着更新（成功 2 / 失败 1 / 待定 104）', html.slice(-600));
}

console.log('\n=== U-T: 调试页「当前状态」6 行与刷新稳定性 ===');
{
  const dbgState = findByAttr('data-sgbh-debug-state')[0];
  ok(!!dbgState, 'U-T1 「当前状态」表容器存在（data-sgbh-debug-state）');
  const stateRows = () => (dbgState && dbgState.children) || [];
  const rowLabels = () => stateRows().map((r) => (r && r.children[0] ? String(r.children[0].textContent) : ''));
  const rowOf = (label) => stateRows().filter((r) => r && r.children && r.children[0] && r.children[0].textContent === label)[0] || null;
  const valOf = (label) => { const r = rowOf(label); return (r && r.children[1]) ? String(r.children[1].textContent) : ''; };

  runtime.refreshDebugViewFn();
  eq(rowLabels().join(','), '锁定,登录档案,查找会话,已扫描格,地图登记,运行环境',
    'U-T2 「当前状态」6 行顺序固定');
  clickTab('logs');
  const logsPage = pageOf('logs');
  // DOM 序：调试 → 定时任务 → 定时任务表 → 调度详情标题 → 详情 body → 当前状态 → 状态表 → 日志框（最后）
  const kids = logsPage.children;
  const iDbg = kids.findIndex((k) => k && k.textContent === '调试');
  const iTasks = kids.findIndex((k) => k && k.textContent === '定时任务');
  const iBody = kids.indexOf(findByAttr('data-sgbh-debug-body')[0]);
  const iSchedT = kids.indexOf(findByAttr('data-sgbh-debug-sched-toggle')[0]);
  const iSchedB = kids.indexOf(findByAttr('data-sgbh-debug-sched-body')[0]);
  const iStateT = kids.findIndex((k) => k && k.textContent === '当前状态');
  const iStateB = kids.indexOf(dbgState);
  const iLogBox = kids.indexOf(findByAttr('data-sgbh-logbox')[0]);
  ok(iDbg >= 0 && iTasks > iDbg && iBody > iTasks && iSchedT > iBody && iSchedB > iSchedT &&
    iStateT > iSchedB && iStateB === iStateT + 1 && iLogBox === kids.length - 1,
    'U-T6 调试页 DOM 序：调试 → 定时任务 → 定时任务表 → 调度详情 → 当前状态 → 状态表 → 日志框（最后）',
    { iDbg, iTasks, iBody, iSchedT, iSchedB, iStateT, iStateB, iLogBox, n: kids.length });
  ok(kids[kids.length - 1] === findByAttr('data-sgbh-logbox')[0], 'U-T7 日志框仍是最后一个子元素');

  // 发过 help/rob 回包后刷新调试页：当前状态仍 6 行且复用原节点（不重建）
  const lockBefore = valOf('锁定');
  const profileBefore = valOf('登录档案');
  const rowNodes = stateRows().slice();
  env.win.cc.AntiqueProxy = { Instance: {
    CgAntiquePitHelp() { }, CgAntiquePitRob() { }, CgAntiquePitReward() { }
  } };
  h.AntiqueProto.autoSend('help', { id: '3806900000350101', roleName: '盟友甲', gridX: 3, gridY: 4 }, 'ui-t27');
  h.AntiqueProto.autoSend('rob', { id: '3806900000350102', ownerText: '路人乙', gridX: 5, gridY: 6 }, 'ui-t27');
  env.state.nextReply = { code: 0, id: { valueOf: () => '3806900000350101' } };
  env.msgHandlers['9805']('bytes');
  env.state.nextReply = { code: 10, id: { valueOf: () => '3806900000350102' } };
  env.msgHandlers['9807']('bytes');
  runtime.refreshDebugViewFn();
  eq(stateRows().length, 6, 'U-T8 发过帮助/抢劫并回包后「当前状态」仍 6 行');
  eq(rowLabels().join(','), '锁定,登录档案,查找会话,已扫描格,地图登记,运行环境', 'U-T9 6 行顺序不变');
  ok(stateRows().every((r, i) => r === rowNodes[i]), 'U-T10 刷新复用同一批行节点（不重建 DOM）');
  eq(valOf('锁定'), lockBefore, 'U-T11 锁定行内容不受影响');
  eq(valOf('登录档案'), profileBefore, 'U-T12 登录档案行内容不受影响');
}

console.log('\n=== U-CSS: 面板兜底样式覆盖新增工具类 / 未开采复选框风格 ===');
{
  const uiSrc = fs.readFileSync(fileURLToPath(new URL('../userscript/sgbh-helper.src.user.js', import.meta.url)), 'utf8');
  ok(uiSrc.includes("['w-36', 'width:144px']"), 'U-CSS1 调度详情标签列 w-36 已定义（144px）');
  ok(uiSrc.includes("['text-slate-300', 'color:#cbd5e1']"), 'U-CSS2 调试子标题 text-slate-300 已定义');
  ok(uiSrc.includes("['text-[14px]', 'font-size:14px']"), 'U-CSS3 调试一级标题 text-[14px] 已定义');
  ok(uiSrc.includes("['pb-1', 'padding-bottom:4px']"), 'U-CSS4 调试标题分隔线下间距 pb-1 已定义');
  ok(uiSrc.includes("['w-44', 'width:176px']"),
    'U-CSS7 重算对比标签列 w-44 已定义（176px，与 _cmpRow 的标签列同宽；兜底 CSS 缺它会退化成默认宽度）');
  ok(!/unmChk\.className\s*=\s*'sgbh-sw'/.test(uiSrc), 'U-CSS5 只要未开采使用原生复选框（与品级/集结开关同款，不用开关胶囊）');
  const unminedInSrc = findByAttr('data-sgbh-quick-gather-unmined')[0];
  ok(!!unminedInSrc && !/sgbh-sw/.test(String(unminedInSrc.className || '')), 'U-CSS6 DOM 中 -unmined 不带 sgbh-sw 类');
}

// =====================================================================
console.log('\n=== U-CMP: 调试页「重算对比」小节（AC-22～AC-27 / AC-37） ===');
{
  // 每个用例起一个新 ctx：panel 与 ServerCompare 统计都是全新的，避免受前面用例的累计影响。
  const fresh = () => {
    const e = makeGameEnv();
    const c = bootHelper(e, null);
    const page = findByAttr('data-sgbh-tab-page').filter((n) => attrOf(n, 'data-sgbh-tab-page') === 'logs').pop();
    const box = descendants(page).filter((n) => attrOf(n, 'data-sgbh-debug-compare') !== null).pop();
    return { env: e, ctx: c, h: c.h, w: c.w, runtime: c.runtime, page, box, C: c.h.CaravanProto._serverCompare };
  };
  const rowsOf = (box) => (box && box.children) || [];
  const labelsOf = (box) => rowsOf(box).map((r) => r.children[0].textContent);
  const valuesOf = (box) => rowsOf(box).map((r) => r.children[1].textContent);
  const sgbhAttrsIn = (el) => {
    const out = [];
    walk(el, (n) => { Object.keys(n.attrs || {}).forEach((k) => { if (/^data-sgbh-/.test(k)) out.push(k); }); });
    return out;
  };

  // ---------- AC-22：位置与钩子 ----------
  const f1 = fresh();
  const kids = f1.page.children;
  eq(descendants(f1.page).filter((n) => attrOf(n, 'data-sgbh-debug-compare') !== null).length, 1,
    'AC-22 logs 页内恰 1 枚 data-sgbh-debug-compare');
  eq(f1.box.parentNode === f1.page, true, 'AC-22 容器父节点是 data-sgbh-tab-page="logs"');
  const iBox = kids.indexOf(f1.box);
  const prev = kids[iBox - 1];
  eq(prev && prev.textContent, '重算对比', 'AC-22 容器前一个兄弟是静态子标题「重算对比」');
  const clsOfText = (t) => { for (let i = 0; i < kids.length; i++) if (kids[i] && kids[i].textContent === t) return kids[i].className; return null; };
  ok(!!prev && prev.className === clsOfText('定时任务') && prev.className === clsOfText('当前状态'),
    'AC-22 子标题 className 与「定时任务」「当前状态」逐字相同', { now: prev && prev.className, tasks: clsOfText('定时任务') });
  const iState = kids.indexOf(findByAttr('data-sgbh-debug-state').filter((n) => f1.page.children.indexOf(n) >= 0)[0]);
  const iLogBox = kids.indexOf(findByAttr('data-sgbh-logbox').filter((n) => f1.page.children.indexOf(n) >= 0)[0]);
  ok(iState >= 0 && iState < iBox - 1 && iBox - 1 < iBox && iBox < iLogBox,
    'AC-22 DOM 序：debug-state < 「重算对比」子标题 < 容器 < logbox', { iState, iBox, iLogBox });
  eq(iLogBox, kids.length - 1, 'AC-22 logbox 仍是 logs 页最后一个子节点');
  f1.runtime.refreshDebugViewFn();
  const stateBox = kids[iState];
  eq((stateBox.children || []).length, 6, 'AC-22 debug-state 仍恰 6 行');
  eq(stateBox.children.map((r) => r.children[0].textContent).join(','), '锁定,登录档案,查找会话,已扫描格,地图登记,运行环境',
    'AC-22 debug-state 标签序列不变');
  eq(sgbhAttrsIn(f1.box).join(','), 'data-sgbh-debug-compare', 'AC-22 容器子树只带 data-sgbh-debug-compare（标题与行都不带钩子）');
  eq([f1.box.getAttribute('role'), f1.box.getAttribute('tabindex')].join(','), ',', 'AC-22 容器不挂 role / tabindex');

  // ---------- AC-23：行结构与空态 ----------
  eq(f1.C.summary().total, 0, 'AC-23 新 ctx 的 summary().total === 0');
  f1.runtime.refreshDebugViewFn();
  eq(rowsOf(f1.box).length, 3, 'AC-23 空态容器恰 3 行');
  eq(labelsOf(f1.box).join(','), '累计,最近,最近失配', 'AC-23 行标签序列 累计,最近,最近失配');
  eq(valuesOf(f1.box)[0], '总 0 · 匹配 0 · 失配 0 · 未知 0', 'AC-23 第 1 行值逐字全 0');
  eq(valuesOf(f1.box)[1], '—', 'AC-23 第 2 行「最近」空态写 —');
  eq(valuesOf(f1.box)[2], '—', 'AC-23 第 3 行「最近失配」空态写 —');
  ok(rowsOf(f1.box).every((r) => (r.children || []).length === 2 &&
    /w-44/.test(String(r.children[0].className)) && /whitespace-nowrap/.test(String(r.children[0].className)) &&
    /flex-1/.test(String(r.children[1].className)) && /break-words/.test(String(r.children[1].className))),
    'AC-23 每行恰 2 子节点（标签列 w-44 + whitespace-nowrap，值列 flex-1 + break-words）');
  ok(!textsOf(f1.box).some((t) => /暂无/.test(String(t))), 'AC-23 容器内不写「暂无」这类空态提示行');

  // ---------- AC-24：有记录时的文案与排序 ----------
  const f2 = fresh();
  const C2 = f2.C;
  C2.record('b-kind', 'b label', 5, 5, { tol: 0 });
  C2.record('b-kind', 'b label', 5, 5, { tol: 0 });
  C2.record('b-kind', 'b label', 12, 10, { tol: 1 });
  C2.record('a-kind', 'a label', 1, 1, { tol: 0 });
  C2.record('c-kind', 'c label', null, 5, { tol: 0 });
  f2.runtime.refreshDebugViewFn();
  eq(rowsOf(f2.box).length, 6, 'AC-24 3 汇总行 + 3 明细行 = 6 行');
  eq(valuesOf(f2.box)[0], '总 5 · 匹配 3 · 失配 1 · 未知 1', 'AC-24 「累计」行值逐字');
  eq(labelsOf(f2.box).slice(3).join(','), 'b-kind,a-kind,c-kind', 'AC-24 明细排序：失配降序 → 共降序 → kind 名升序');
  eq(valuesOf(f2.box)[3], '匹配 2 · 失配 1 · 未知 0 · 共 3', 'AC-24 b-kind 行值逐字');
  const vLastMis = valuesOf(f2.box)[2];
  ok(/\d\d:\d\d:\d\d b-kind · b label · 差 2 · 本地 12 \/ 服务端 10/.test(vLastMis),
    'AC-24 「最近失配」行含时刻 / kind / label / 差 2 / 本地 12 / 服务端 10', vLastMis);
  const vLast = valuesOf(f2.box)[1];
  ok(/\d\d:\d\d:\d\d c-kind · 未知 · 差 —/.test(vLast), 'AC-24 「最近」行含 c-kind / 未知 / 差 —（unknown 的 absDiff 为 null）', vLast);
  eq(labelsOf(f2.box).indexOf('其余'), -1, 'AC-24 kind 数 ≤ 8 时不出现「其余」行');

  // ---------- AC-24b：kind 代号翻成业务中文描述 ----------
  const fzh = fresh();
  const kindsZh1 = [
    'rally-daily-alliance_camp', 'caravan-grid-y', 'rally-daily-hero_rally', 'caravan-grid-x',
    'treasure-state-recompute', 'rally-remain-sec', 'rally-daily-zhujiu', 'queue-remain'
  ];
  kindsZh1.forEach((k) => fzh.C.record(k, 'x label', 1, 1, { tol: 0 }));
  fzh.runtime.refreshDebugViewFn();
  const zhExpected1 = [
    '集结每日次数（山贼营寨）', '马车坐标 Y', '集结每日次数（英雄集结）', '马车坐标 X',
    '宝藏状态提前改判', '集结剩余秒数', '集结每日次数（煮酒模式）', '行军队列余位'
  ].sort();
  eq(labelsOf(fzh.box).slice(3).sort().join(','), zhExpected1.join(','),
    'AC-24b1 截图 8 个 kind 在左列显示中文业务描述（不显示代号）');
  ok(!textsOf(fzh.box).some((t) => /rally-daily-|caravan-grid-|treasure-state-recompute|rally-remain-sec|queue-remain/.test(String(t))),
    'AC-24b2 明细区整块不含上述 kind 原始代号');

  const fzh2 = fresh();
  const kindsZh2 = ['setout-setoutType', 'treasure-remain-sec', 'treasure-daily-remain', 'mobcamp-attack-limit-remain', 'stamina-now', 'day-zero'];
  kindsZh2.forEach((k) => fzh2.C.record(k, 'x label', 1, 1, { tol: 0 }));
  fzh2.runtime.refreshDebugViewFn();
  const zhExpected2 = [
    '出征参数·出征类型', '宝藏倒计时秒数', '宝藏每日剩余次数', '流寇营寨出征限制剩余秒数', '当前体力', '跨天零点时刻'
  ].sort();
  eq(labelsOf(fzh2.box).slice(3).sort().join(','), zhExpected2.join(','),
    'AC-24b3 其余已登记 kind 也翻成中文（setout/宝藏/体力/跨天）');

  const fzh3 = fresh();
  fzh3.C.record('caravan-grid-x', 'caravan 380***884 x', 10, 5, { tol: 0 });
  fzh3.runtime.refreshDebugViewFn();
  ok(/\d\d:\d\d:\d\d 马车坐标 X · 失配 · 差 5/.test(valuesOf(fzh3.box)[1]),
    'AC-24b4 「最近」行 kind 显示中文', valuesOf(fzh3.box)[1]);
  ok(/\d\d:\d\d:\d\d 马车坐标 X · 马车坐标 X（380\*\*\*884） · 差 5 · 本地 10 \/ 服务端 5/.test(valuesOf(fzh3.box)[2]),
    'AC-24b5 「最近失配」行 kind 与记录标签都显示中文', valuesOf(fzh3.box)[2]);
  ok(!/caravan-grid-x|caravan 380/.test(textsOf(fzh3.box).join('\n')), 'AC-24b6 「最近 / 最近失配」值区不残留 kind/英文标签代号');

  // ---------- AC-25：截断与上限 ----------
  const f3 = fresh();
  const C3 = f3.C;
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n <= 11 - i; n++) C3.record('k' + String(i).padStart(2, '0'), 'kk', 1, 1, { tol: 0 });
  }
  f3.runtime.refreshDebugViewFn();
  eq(rowsOf(f3.box).length, 12, 'AC-25 12 个 kind → 3 汇总 + 8 明细 + 1「其余」= 12 行（行上限）');
  eq(labelsOf(f3.box).slice(3, 11).join(','), 'k00,k01,k02,k03,k04,k05,k06,k07', 'AC-25 明细取排序前 8');
  eq(labelsOf(f3.box)[11], '其余', 'AC-25 末行标签为「其余」');
  eq(valuesOf(f3.box)[11], '其余 4 类 · 匹配 10 · 失配 0 · 未知 0 · 共 10', 'AC-25「其余」行值逐字（后 4 类求和）');

  const f4 = fresh();
  f4.C.record('y'.repeat(30), 'lbl', 1, 1, { tol: 0 });
  f4.runtime.refreshDebugViewFn();
  const longLabel = labelsOf(f4.box)[3];
  eq(longLabel, 'y'.repeat(22) + '…', 'AC-25 kind 名 30 字符 → 明细行标签为前 22 字符 + …');
  eq(longLabel.length, 23, 'AC-25 截断后标签长 23');

  const f5 = fresh();
  f5.C.record('big-label', 'z'.repeat(60), 20, 10, { tol: 1 });
  eq(f5.C.view().lastMismatch.label.length, 48, 'AC-25 label 60 字符 → 落盘（与 view）截到 48');
  f5.runtime.refreshDebugViewFn();
  ok(valuesOf(f5.box)[2].indexOf('z'.repeat(24) + '…') !== -1, 'AC-25 第 3 行 label 显示截到 24 字符 + …', valuesOf(f5.box)[2]);

  const f6 = fresh();
  f6.C.record('frac', 'frac', 1.23456, 0, { tol: 0 });
  f6.runtime.refreshDebugViewFn();
  ok(/差 1\.235/.test(valuesOf(f6.box)[2]) && /本地 1\.235/.test(valuesOf(f6.box)[2]),
    'AC-25 非整数量化到 3 位小数（1.23456 → 1.235）', valuesOf(f6.box)[2]);
  const f7 = fresh();
  f7.C.record('tiny', 'tiny', 0.0004, 0, { tol: 0 });
  f7.runtime.refreshDebugViewFn();
  ok(/差 0 ·/.test(valuesOf(f7.box)[2]), 'AC-25 0.0004 量化到 3 位小数 → 0', valuesOf(f7.box)[2]);
  const f8 = fresh();
  f8.C.record('int-kind', 'int', 12, 0, { tol: 0 });
  f8.runtime.refreshDebugViewFn();
  ok(/差 12 · 本地 12 \/ 服务端 0/.test(valuesOf(f8.box)[2]), 'AC-25 整数原样显示（12 → 12，不带小数）', valuesOf(f8.box)[2]);

  // ---------- AC-26：刷新接入与开销 ----------
  const f9 = fresh();
  f9.C.record('x-kind', 'x label', 3, 3, { tol: 0 });
  f9.runtime.refreshDebugViewFn();
  const beforeNodes = rowsOf(f9.box).slice();
  let created = 0;
  const origCreate = f9.w.document.createElement;
  f9.w.document.createElement = (tag) => { created++; return origCreate(tag); };
  let gets = 0;
  const origGet = f9.w.GM_getValue;
  f9.w.GM_getValue = (k, d) => { gets++; return origGet(k, d); };
  const origLsGet = f9.w.localStorage.getItem;
  f9.w.localStorage.getItem = (k) => { gets++; return origLsGet(k); };
  f9.runtime.refreshDebugViewFn();
  f9.w.document.createElement = origCreate;
  f9.w.GM_getValue = origGet;
  f9.w.localStorage.getItem = origLsGet;
  eq(rowsOf(f9.box).length, beforeNodes.length, 'AC-26 两次刷新后行数不变');
  ok(rowsOf(f9.box).every((r, i) => r === beforeNodes[i]), 'AC-26 两次刷新复用同一批行节点（_dbgSync 签名复用）');
  eq(created, 0, 'AC-26 第二次刷新不新建 DOM 元素');
  eq(gets, 0, 'AC-26 刷新期间 GM_getValue 与 localStorage.getItem 调用次数为 0（只读内存）');
  const dbgSrc = fs.readFileSync(fileURLToPath(new URL('../userscript/src/64-ui-log-debug.js', import.meta.url)), 'utf8');
  ok(!/\binnerHTML\b/.test(dbgSrc) && !/\bquerySelector(All)?\s*\(/.test(dbgSrc) &&
    !/\bgetBoundingClientRect\b/.test(dbgSrc) && !/\bgetComputedStyle\b/.test(dbgSrc),
    'AC-26 64-ui-log-debug.js 源码不含 innerHTML / querySelector(All) / getBoundingClientRect / getComputedStyle');
  const savedCmp = f9.h.CaravanProto._serverCompare;
  f9.h.CaravanProto._serverCompare = null;
  let threw = false;
  try { f9.runtime.refreshDebugViewFn(); } catch (eCmp6) { threw = true; }
  f9.h.CaravanProto._serverCompare = savedCmp;
  eq(threw, false, 'AC-26 view 不可用（_serverCompare 置 null）时刷新不抛错');
  eq(rowsOf(f9.box).length, 3, 'AC-26 view 不可用时降级为 3 行');
  eq(valuesOf(f9.box)[0], '总 0 · 匹配 0 · 失配 0 · 未知 0', 'AC-26 降级计数全 0');
  eq([valuesOf(f9.box)[1], valuesOf(f9.box)[2]].join(','), '—,—', 'AC-26 降级后两行「—」');

  // ---------- AC-27：调试区只读不变量 ----------
  const f10 = fresh();
  f10.C.record('ro-kind', 'ro label', 5, 5, { tol: 0 });
  f10.runtime.refreshDebugViewFn();
  const cfgBefore = JSON.stringify(f10.runtime.config);
  const logsBefore = f10.ctx.logs.length;
  const packetsBefore = f10.env.sentPackets.length;
  const tasksBefore = f10.h.Scheduler.list().map((t) => t.id).sort().join(',');
  let gmSets = 0;
  const origSet = f10.w.GM_setValue;
  f10.w.GM_setValue = (k, v) => { gmSets++; return origSet(k, v); };
  f10.runtime.refreshDebugViewFn();
  f10.runtime.refreshDebugViewFn();
  f10.w.GM_setValue = origSet;
  eq(JSON.stringify(f10.runtime.config), cfgBefore, 'AC-27 刷新前后 runtime.config 逐字相同');
  eq(f10.ctx.logs.length, logsBefore, 'AC-27 刷新不写日志（logs 增量为 0）');
  eq(f10.env.sentPackets.length, packetsBefore, 'AC-27 刷新不发包');
  eq(f10.h.Scheduler.list().map((t) => t.id).sort().join(','), tasksBefore, 'AC-27 刷新不改调度任务集合');
  eq(gmSets, 0, 'AC-27 刷新不写盘（GM_setValue 调用 0 次）');

  // ---------- AC-37：无清空按钮 ----------
  const f11 = fresh();
  f11.C.record('btn-kind', 'btn label', 5, 5, { tol: 0 });
  f11.runtime.refreshDebugViewFn();
  const pageTexts = textsOf(f11.page).map(String);
  ok(!pageTexts.some((t) => /^(清空对比|清空统计|重置统计)$/.test(t)), 'AC-37 调试页内无「清空对比 / 清空统计 / 重置统计」按钮');
  eq(descendants(f11.page).filter((n) => attrOf(n, 'data-sgbh-log-clear') !== null).length, 1,
    'AC-37 既有 data-sgbh-log-clear 仍恰 1 个（行为不变）');
  ok(descendants(f11.box).every((n) => !/^(BUTTON|INPUT|SELECT)$/.test(String(n.tagName))),
    'AC-37 容器内全为文本行，无 button / input / select 子节点');
  eq(sgbhAttrsIn(f11.box).join(','), 'data-sgbh-debug-compare', 'AC-37 容器内不新增其它 data-sgbh-* 属性');

  // ---------- D-10：document 级 [data-sgbh-*] 去重属性名集合 = 固定基线 + 1 枚 data-sgbh-debug-compare ----------
  // 基线是「不含 debug-compare 的全部 data-sgbh-* 属性名」（升序，182 枚），写死在此：
  // 任一新增钩子 —— 无论挂在容器、行，还是挂在别的文件的节点上 —— 都会让集合与基线不等而 FAIL。
  const HOOK_BASELINE = (
    'data-sgbh-auto-card data-sgbh-auto-detail data-sgbh-auto-detail-toggle ' +
    'data-sgbh-bind-account data-sgbh-bind-current data-sgbh-bind-current-id data-sgbh-bind-manual-input ' +
    'data-sgbh-bind-profiles data-sgbh-bind-profiles-summary data-sgbh-bind-profiles-toggle ' +
    'data-sgbh-bind-rescan data-sgbh-bind-status data-sgbh-btn-base-label data-sgbh-camp-card ' +
    'data-sgbh-camp-count data-sgbh-camp-hint data-sgbh-camp-level data-sgbh-camp-list ' +
    'data-sgbh-camp-preset-batch-note data-sgbh-camp-preset-list data-sgbh-camp-settings ' +
    'data-sgbh-camp-status data-sgbh-camp-title data-sgbh-camp-toggle ' +
    'data-sgbh-cand-head ' +
    'data-sgbh-chat-at-card data-sgbh-chat-at-enabled data-sgbh-config-export data-sgbh-config-import-apply ' +
    'data-sgbh-config-import-confirm data-sgbh-config-import-confirm-cancel ' +
    'data-sgbh-config-import-confirm-ok data-sgbh-config-import-file data-sgbh-config-import-mode ' +
    'data-sgbh-config-import-pick data-sgbh-config-import-preview data-sgbh-config-import-result ' +
    'data-sgbh-config-io-card data-sgbh-debug-body data-sgbh-debug-sched-body data-sgbh-debug-sched-toggle ' +
    'data-sgbh-debug-state data-sgbh-diag-progress data-sgbh-fab-badge data-sgbh-fab-running ' +
    'data-sgbh-follow-card data-sgbh-follow-collapsed data-sgbh-follow-toggle data-sgbh-invalid-hint ' +
    'data-sgbh-lock-banner data-sgbh-lock-text data-sgbh-log-clear data-sgbh-log-clear-confirm ' +
    'data-sgbh-logbox data-sgbh-login-cache data-sgbh-login-cache-day-refresh data-sgbh-login-cache-detail ' +
    'data-sgbh-login-cache-login data-sgbh-login-cache-map data-sgbh-login-cache-rally ' +
    'data-sgbh-login-cache-refresh data-sgbh-login-cache-reid data-sgbh-login-cache-resample ' +
    'data-sgbh-login-cache-treasure ' +
    'data-sgbh-map-car-goods data-sgbh-map-car-list data-sgbh-map-list-pane data-sgbh-map-title-actions ' +
    'data-sgbh-map-title-row data-sgbh-map-tre-list data-sgbh-map-tre-quality data-sgbh-mob-card ' +
    'data-sgbh-mob-count data-sgbh-mob-hint data-sgbh-mob-level data-sgbh-mob-list ' +
    'data-sgbh-mob-preset-batch-note data-sgbh-mob-preset-list data-sgbh-mob-settings data-sgbh-mob-status ' +
    'data-sgbh-mob-title data-sgbh-mob-toggle ' +
    'data-sgbh-net-latency ' +
    'data-sgbh-net-latency-log ' +
    'data-sgbh-net-latency-settings ' +
    'data-sgbh-net-latency-show data-sgbh-normal-box data-sgbh-normal-hero-box data-sgbh-normal-hero-count ' +
    'data-sgbh-normal-hero-list data-sgbh-normal-preset-box data-sgbh-normal-preset-count ' +
    'data-sgbh-normal-preset-detail data-sgbh-normal-preset-key data-sgbh-normal-preset-list ' +
    'data-sgbh-normal-preset-none data-sgbh-normal-preset-select data-sgbh-normal-preset-selected ' +
    'data-sgbh-npc-preset-batch-note data-sgbh-npc-preset-count data-sgbh-npc-preset-list ' +
    'data-sgbh-npc-preset-selected data-sgbh-npc-preset-selected-count data-sgbh-npc-settings ' +
    'data-sgbh-preset-channel data-sgbh-profile-current data-sgbh-profile-list data-sgbh-profile-master ' +
    'data-sgbh-profile-reset data-sgbh-profile-reset-confirm data-sgbh-profile-reset-ok ' +
    'data-sgbh-profile-saved-at data-sgbh-profile-select data-sgbh-proto-box data-sgbh-proto-preset-card ' +
    'data-sgbh-proto-preset-list data-sgbh-proto-preset-refresh data-sgbh-proto-preset-row ' +
    'data-sgbh-quick-gather-card data-sgbh-quick-gather-level data-sgbh-quick-gather-level-value ' +
    'data-sgbh-quick-gather-state data-sgbh-quick-gather-toggle data-sgbh-quick-gather-unmined ' +
    'data-sgbh-rally-ally-alliance_camp data-sgbh-rally-ally-hero_rally data-sgbh-rally-ally-info ' +
    'data-sgbh-rally-ally-lvbu data-sgbh-rally-ally-total data-sgbh-rally-ally-zhujiu ' +
    'data-sgbh-rally-cache-refresh data-sgbh-rally-daily-count data-sgbh-rally-daily-effective ' +
    'data-sgbh-rally-daily-full data-sgbh-rally-daily-local data-sgbh-rally-daily-official ' +
    'data-sgbh-rally-filter-advanced data-sgbh-rally-filter-restore data-sgbh-rally-filter-toggle ' +
    'data-sgbh-rally-follow-card data-sgbh-rally-follow-count data-sgbh-rally-follow-echo ' +
    'data-sgbh-rally-follow-list data-sgbh-rally-follow-live data-sgbh-rally-follow-storage ' +
    'data-sgbh-rally-monitor data-sgbh-rally-monitor-head data-sgbh-rally-monitor-item ' +
    'data-sgbh-rally-monitor-switch data-sgbh-rally-monitor-switch-label data-sgbh-rally-monitor-switches ' +
    'data-sgbh-rally-queue data-sgbh-result-session data-sgbh-run-target data-sgbh-session-btn ' +
    'data-sgbh-session-hint data-sgbh-session-rob-sweep data-sgbh-session-row ' +
    'data-sgbh-session-target data-sgbh-session-targets data-sgbh-summon-boss-box data-sgbh-summon-boss-count ' +
    'data-sgbh-summon-boss-list data-sgbh-summon-cand-card data-sgbh-summon-cand-hint ' +
    'data-sgbh-summon-cand-list data-sgbh-summon-cand-row data-sgbh-summon-cand-status ' +
    'data-sgbh-summon-cand-title data-sgbh-summon-cand-toggle ' +
    '' +
    'data-sgbh-summon-card data-sgbh-summon-preset data-sgbh-summon-preset-box data-sgbh-summon-preset-count ' +
    'data-sgbh-summon-preset-list data-sgbh-summon-status data-sgbh-tab-btn data-sgbh-tab-page ' +
    'data-sgbh-tab-page-legacy data-sgbh-tabs-row data-sgbh-treasure-share data-sgbh-wheel-card'
  ).split(' ');
  // 收集面 = document 树 ∪ 本次 boot 期间 createElement 出来的全部节点（含未挂载的），
  // 并先跑一次 refreshDebugView 让「当前状态」等动态行也建出来 —— 任一新增钩子都会被看见。
  const fSeed = fresh();
  const colEls = [];
  const baseDoc10 = fSeed.w.document;
  const colDoc10 = Object.create(baseDoc10);
  const createCollected = (tag) => {
    const el = baseDoc10.createElement(tag);
    colEls.push(el);
    return el;
  };
  colDoc10.createElement = createCollected;
  colDoc10.createElementNS = (ns, tag) => createCollected(tag);
  const fDoc = bootHelper(makeGameEnv(), null, { document: colDoc10 });
  fDoc.runtime.refreshDebugViewFn();
  const docAttrSet = new Set();
  const collectAttr = (el) => {
    if (!el) return;
    Object.keys(el.attrs || {}).forEach((a) => { if (/^data-sgbh-/.test(a)) docAttrSet.add(a); });
    (el.children || []).forEach(collectAttr);
  };
  colEls.forEach(collectAttr);
  ['documentElement', 'head', 'body'].forEach((k) => collectAttr(baseDoc10[k]));
  const docAttrs = [...docAttrSet].sort();
  const extraHooks = docAttrs.filter((n) => n !== 'data-sgbh-debug-compare' && HOOK_BASELINE.indexOf(n) === -1);
  const missingHooks = HOOK_BASELINE.filter((n) => docAttrs.indexOf(n) === -1);
  eq(colEls.length > 0, true, 'AC-22D10 收集面覆盖本次 boot 新建的全部节点', colEls.length);
  eq(extraHooks.concat(missingHooks.map((n) => '-' + n)).join(','), '',
    'AC-22D10 document 级 [data-sgbh-*] 去重属性名相对固定基线只多 data-sgbh-debug-compare（多/少均列出）');
  eq(docAttrs.length - HOOK_BASELINE.length, 1, 'AC-22D10 document 级去重属性名比基线恰多 1 枚');
  eq(docAttrs.indexOf('data-sgbh-debug-compare') !== -1, true, 'AC-22D10 多出的那一枚正是 data-sgbh-debug-compare');

  // ---------- D-11：_cmpNum 的非有限值分支（NaN / ±Infinity → —） ----------
  // 不改实现：临时替换 view 的返回值，让每一处「差 / 本地 / 服务端 / 计数」都拿到非有限值。
  const f12 = fresh();
  f12.C.view = () => ({
    total: NaN, match: Infinity, mismatch: -Infinity, unknown: NaN,
    byKind: { 'nan-kind': { total: NaN, match: NaN, mismatch: NaN, unknown: NaN, lastMismatch: null } },
    last: { at: 1700000000000, kind: 'nan-kind', label: 'nan', state: 'mismatch', absDiff: Infinity },
    lastMismatch: { at: 1700000000000, kind: 'nan-kind', label: 'nan', local: NaN, server: Infinity, diff: NaN, tol: 1 }
  });
  f12.runtime.refreshDebugViewFn();
  eq(valuesOf(f12.box)[0], '总 — · 匹配 — · 失配 — · 未知 —', 'AC-25④D11 「累计」行 NaN / ±Infinity 计数一律写 —');
  ok(valuesOf(f12.box)[1].indexOf('差 —') !== -1, 'AC-25④D11 「最近」行 absDiff = Infinity 写 差 —', valuesOf(f12.box)[1]);
  ok(valuesOf(f12.box)[2].indexOf('差 —') !== -1 && valuesOf(f12.box)[2].indexOf('本地 — / 服务端 —') !== -1,
    'AC-25④D11 「最近失配」行 diff = NaN / local = NaN / server = Infinity 一律写 —', valuesOf(f12.box)[2]);
  eq(valuesOf(f12.box)[3], '匹配 — · 失配 — · 未知 — · 共 —', 'AC-25④D11 明细行 NaN 计数写 —');

  // ---------- O-4：容器自身及其子树不挂事件监听（在 DOM 建好那一次 boot 内就计数） ----------
  // 用一个「建节点即包一层 addEventListener 计数」的 document 装载一次；共用的 document 行为由
  // Object.create(既有 document) 继承，只覆写 createElement / createElementNS。
  const listenHits = [];
  const baseDoc = fDoc.w.document;
  const countingDoc = Object.create(baseDoc);
  const mkCounting = (tag) => {
    const el = baseDoc.createElement(tag);
    const origAdd = el.addEventListener;
    el.addEventListener = function (type, fn) {
      listenHits.push({ el, type: String(type) });
      return origAdd.call(this, type, fn);
    };
    return el;
  };
  countingDoc.createElement = mkCounting;
  countingDoc.createElementNS = (ns, tag) => mkCounting(tag);
  bootHelper(makeGameEnv(), null, { document: countingDoc });
  const pageL = findByAttr('data-sgbh-tab-page').filter((n) => attrOf(n, 'data-sgbh-tab-page') === 'logs').pop();
  const boxL = descendants(pageL).filter((n) => attrOf(n, 'data-sgbh-debug-compare') !== null).pop();
  ok(!!boxL, 'O-4D10 计数 document 下仍建出 data-sgbh-debug-compare 容器');
  ok(listenHits.length > 0, 'O-4D10 监听计数有效（同一次 boot 内其它元素确实注册了监听，非 0 对 0）', listenHits.length);
  ok(listenHits.some((x) => x.el !== boxL && descendants(pageL).indexOf(x.el) !== -1),
    'O-4D10 监听计数覆盖到 logs 页内其它元素（证明计数没漏）');
  const boxListeners = listenHits.filter((h) => h.el === boxL || descendants(boxL).indexOf(h.el) !== -1);
  eq(boxListeners.map((h) => h.type).join(','), '', 'AC-22O4 data-sgbh-debug-compare 容器及其子树无任何 addEventListener 调用');

  // ---------- O-5：GM_getValue / localStorage.getItem 计数前置到第一次刷新之前（覆盖两次刷新窗口） ----------
  const f14 = fresh();
  f14.C.record('o5-kind', 'o5 label', 3, 3, { tol: 0 });
  let getsO5 = 0;
  const origGetO5 = f14.w.GM_getValue;
  const origLsGetO5 = f14.w.localStorage.getItem;
  f14.w.GM_getValue = (k, d) => { getsO5++; return origGetO5(k, d); };
  f14.w.localStorage.getItem = (k) => { getsO5++; return origLsGetO5(k); };
  f14.runtime.refreshDebugViewFn();
  f14.runtime.refreshDebugViewFn();
  f14.w.GM_getValue = origGetO5;
  f14.w.localStorage.getItem = origLsGetO5;
  eq(getsO5, 0, 'AC-26O5 两次刷新（含第一次）期间 GM_getValue / localStorage.getItem 调用次数为 0');
  eq(rowsOf(f14.box).length, 4, 'AC-26O5 两次刷新后仍为 3 汇总行 + 1 明细行');
}

console.log('\n=== U-FD: 悬浮球可拖动 + 面板随浮球所在角落弹出 + 位置持久化（AC-FD-01～AC-FD-47） ===');
{
  // 规格：docs/fab-drag-spec.md §7；决策 FD-01～FD-15。
  const FD_KEY = 'sgbh_fab_pos_v1';
  const ptr = (x, y, ex) => Object.assign({ clientX: x, clientY: y, pointerId: 1, button: 0, isPrimary: true, preventDefault() {} }, ex || {});
  const posOf = (c) => ({ x: c.runtime.fabPos.x, y: c.runtime.fabPos.y });
  const posStr = (c) => JSON.stringify(posOf(c));
  const fabDown = (c, x, y, ex) => c.fab.dispatch('pointerdown', ptr(x, y, ex));
  const fabMove = (c, x, y, ex) => c.fab.dispatch('pointermove', ptr(x, y, ex));
  const fabUp = (c, x, y, ex) => c.fab.dispatch('pointerup', ptr(x, y, ex));
  const fabCancel = (c, x, y, ex) => c.fab.dispatch('pointercancel', ptr(x, y, ex));
  const fabSets = (c) => c.rec.sets.filter((s) => s.key === FD_KEY);
  const fabGets = (c) => c.rec.gets.filter((k) => k === FD_KEY).length;

  // localStorage 计数桩（getItem/setItem 全量留痕）；GM_* 也包一层，供 AC-FD-42 用。
  function mkLs(seed) {
    const store = Object.assign({}, seed || {});
    const rec = { gets: [], sets: [], store };
    const ls = {
      getItem(k) { rec.gets.push(String(k)); return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem(k, v) { rec.sets.push({ key: String(k), value: String(v) }); store[k] = String(v); },
      removeItem(k) { delete store[k]; },
      clear() { Object.keys(store).forEach((k) => delete store[k]); },
      get length() { return Object.keys(store).length; },
      key(i) { return Object.keys(store)[i] || null; }
    };
    return { ls, rec };
  }
  function fdCtx(opt) {
    const o = opt || {};
    const L = mkLs(o.seed);
    const gmRec = { gets: [], sets: [] };
    const gmStore = {};
    const globals = Object.assign({
      localStorage: L.ls,
      GM_getValue: (k, d) => { gmRec.gets.push(String(k)); return Object.prototype.hasOwnProperty.call(gmStore, k) ? gmStore[k] : d; },
      GM_setValue: (k, v) => { gmRec.sets.push(String(k)); gmStore[k] = v; }
    }, o.globals || {});
    const e = makeGameEnv();
    const c = bootHelper(e, null, globals);
    const p = c.runtime.panels;
    return {
      env: e, ctx: c, h: c.h, w: c.w, runtime: c.runtime, fab: p.fab, root: p.root, body: p.body,
      logs: c.logs, ls: L.ls, rec: L.rec, gmRec
    };
  }

  // ---------- AC-FD-01 ～ AC-FD-04：初始化默认位置、只动 root、不破坏 fixed 包含块、FAB 内联样式 ----------
  const g1 = fdCtx();
  eq(g1.root.style.left, '1144px', 'AC-FD-01 无存档时 root.style.left = 1144px（W-16-40）');
  eq(g1.root.style.top, '744px', 'AC-FD-01 无存档时 root.style.top = 744px（H-16-40）');
  eq([g1.root.style.right, g1.root.style.bottom].join(','), 'auto,auto', 'AC-FD-01 root 的 right / bottom 置 auto');
  eq(posStr(g1), '{"x":1144,"y":744}', 'AC-FD-01 runtime.fabPos 深度等于 { x: 1144, y: 744 }');
  eq(g1.root.style.boxSizing, 'border-box', 'AC-FD-01 单项赋值不冲掉 box-sizing（U-P10 不翻红）');
  // 实现约束（规格 §6.1 第 5 条）：位移只做单项赋值，root.style.cssText 全片段只允许 buildStyles 那一处。
  const frag60 = fs.readFileSync(fileURLToPath(new URL('../userscript/src/60-ui-frame.js', import.meta.url)), 'utf8');
  eq(frag60.split('root.style.cssText =').length - 1, 1,
    'AC-FD-01 位移不重写 root.style.cssText（赋值全片段只 buildStyles 那一处；真实 DOM 里重写会冲掉 box-sizing）');
  eq([g1.body.parentNode === g1.root, g1.root.parentNode === g1.w.document.body].join(','), 'true,true',
    'AC-FD-02 bodyEl 仍在 root 内、root 仍在 document.body 上（只移 root）');
  ok(descendants(g1.body).some((n) => attrOf(n, 'data-sgbh-logbox') !== null), 'AC-FD-02 data-sgbh-logbox 仍在 bodyEl 子树内');
  const descBefore = descendants(g1.body).length;
  fabDown(g1, 1180, 780); fabMove(g1, 1080, 730); fabUp(g1, 1080, 730);
  eq(descendants(g1.body).length, descBefore, 'AC-FD-02 拖动前后 bodyEl 子树节点数相等（无 DOM 结构改动）');
  eq([g1.root.style.transform, g1.root.style.filter, g1.root.style.willChange, g1.root.style.contain].join(','), ',,,',
    'AC-FD-03 root 不带 transform / filter / will-change / contain（不改变 bodyEl 的 fixed 包含块）');
  eq(g1.fab.style.touchAction, 'none', 'AC-FD-04 FAB 内联 touchAction = none');
  eq(g1.fab.style.zIndex, '2', 'AC-FD-04 FAB 内联 zIndex = 2（重叠时恒在面板之上）');
  ok(!g1.body.style.zIndex, 'AC-FD-04 bodyEl 不设 z-index');

  // ---------- AC-FD-05 ～ AC-FD-08：4px 阈值、拖动判定、跟手、判定不回退 ----------
  const g2 = fdCtx();
  fabDown(g2, 1180, 780); fabMove(g2, 1183, 782);
  eq(posStr(g2), '{"x":1144,"y":744}', 'AC-FD-05 d≈3.6 < 4 不拖动：fabPos 不变');
  eq([g2.root.style.left, g2.root.style.top].join(','), '1144px,744px', 'AC-FD-05 位移 <4px 不改 root.style.left/top');
  ok(!/sgbh-fab-dragging/.test(String(g2.fab.className)) && !g2.fab.style.cursor,
    'AC-FD-05 位移 <4px 不加拖动类、不设 grabbing 光标');
  fabUp(g2, 1183, 782);
  const g3 = fdCtx();
  fabDown(g3, 1180, 780); fabMove(g3, 1184, 780);
  eq(g3.fab.style.cursor, 'grabbing', 'AC-FD-06 d = 4 判为拖动：cursor = grabbing');
  ok(/sgbh-fab-dragging/.test(String(g3.fab.className)), 'AC-FD-06 d = 4 判为拖动：className 追加 sgbh-fab-dragging');
  const g4 = fdCtx();
  fabDown(g4, 1180, 780); fabMove(g4, 1080, 730);
  eq(posStr(g4), '{"x":1044,"y":694}', 'AC-FD-07 拖动跟手：fabPos = 按下前位置 + 位移（-100 / -50）');
  eq([g4.root.style.left, g4.root.style.top].join(','), '1044px,694px', 'AC-FD-07 root.style.left/top 同步为 1044px / 694px');
  fabMove(g4, 901, 500);
  eq(posStr(g4), '{"x":865,"y":464}', 'AC-FD-08 越过阈值后指针回移仍按「按下前位置 + 位移」算（-279 / -280，不是取消拖动）');
  ok(/sgbh-fab-dragging/.test(String(g4.fab.className)), 'AC-FD-08 回移后仍处拖动（拖动类还在）');
  fabUp(g4, 901, 500);

  // ---------- AC-FD-09 ～ AC-FD-11：点击 / 拖动分流 ----------
  const g5 = fdCtx();
  const openBefore = g5.h.UiPanel.isOpen();
  fabDown(g5, 1180, 780); fabMove(g5, 1080, 730); fabUp(g5, 1080, 730);
  g5.fab.dispatch('click', ptr(1080, 730));
  eq(g5.h.UiPanel.isOpen(), openBefore, 'AC-FD-09 拖动后的那次 click 被吞掉：isOpen 与拖动前相同');
  fabDown(g5, 1160, 760); fabUp(g5, 1160, 760); g5.fab.dispatch('click', ptr(1160, 760));
  eq(g5.h.UiPanel.isOpen(), !openBefore, 'AC-FD-10 无位移点击仍能 toggle 面板（suppress 已被 pointerdown 复位）');
  const g6 = fdCtx();
  const setsBefore11 = g6.rec.sets.length;
  const openBefore11 = g6.h.UiPanel.isOpen();
  fabDown(g6, 1180, 780); fabMove(g6, 1182, 780); fabUp(g6, 1182, 780);
  g6.fab.dispatch('click', ptr(1182, 780));
  eq(g6.rec.sets.length - setsBefore11, 0, 'AC-FD-11 位移 <4px 的点击全过程 localStorage.setItem 0 次');
  eq(g6.h.UiPanel.isOpen(), !openBefore11, 'AC-FD-11 位移 <4px 仍是一次正常点击（面板 toggle）');

  // ---------- AC-FD-12 ～ AC-FD-17：hover 抑制规则、收尾复位、pointercancel、无捕获方法、守卫、非 pointer 路径 ----------
  const uiClsFd = (g6.w.document.head.children || []).filter((n) => n && n.id === 'sgbh-ui-classes')[0] || null;
  ok(!!uiClsFd && String(uiClsFd.textContent).indexOf(
    '#sgbh-helper-root .sgbh-fab-dragging:hover{background-color:#0f172a;border-color:#334155;color:#f1f5f9}') !== -1,
  'AC-FD-12 sgbh-ui-classes 含拖动中 hover 抑制规则（逐字）');
  const g7 = fdCtx();
  fabDown(g7, 1180, 780); fabMove(g7, 1080, 730); fabUp(g7, 1080, 730);
  eq(g7.fab.style.cursor, '', 'AC-FD-13 pointerup 后 cursor 复位为空');
  ok(!/sgbh-fab-dragging/.test(String(g7.fab.className)), 'AC-FD-13 pointerup 后拖动类已去掉');
  const g8 = fdCtx();
  const setsBefore14 = g8.rec.sets.length;
  fabDown(g8, 1180, 780); fabMove(g8, 1080, 730);
  eq(posStr(g8), '{"x":1044,"y":694}', 'AC-FD-14 pointercancel 前位置已跟随');
  fabCancel(g8, 1080, 730);
  eq(posStr(g8), '{"x":1144,"y":744}', 'AC-FD-14 pointercancel 回退到按下前位置');
  eq(g8.root.style.left, '1144px', 'AC-FD-14 pointercancel 后 root.style.left 回 1144px');
  ok(!/sgbh-fab-dragging/.test(String(g8.fab.className)), 'AC-FD-14 pointercancel 后拖动类已去掉');
  eq(g8.rec.sets.length - setsBefore14, 0, 'AC-FD-14 pointercancel 不写盘（setItem 0 次）');
  const g9 = fdCtx();
  eq(typeof g9.fab.setPointerCapture, 'undefined', 'AC-FD-15 桩元素确实没有 setPointerCapture（前置条件）');
  fabDown(g9, 1180, 780); fabMove(g9, 1080, 730); fabUp(g9, 1080, 730);
  eq(posStr(g9), '{"x":1044,"y":694}', 'AC-FD-15 无 setPointerCapture 时 pointerdown/move/up 仍正常工作');
  const g10 = fdCtx();
  fabDown(g10, 1180, 780, { button: 2 }); fabMove(g10, 1080, 730);
  eq(posStr(g10), '{"x":1144,"y":744}', 'AC-FD-16 button: 2 不进入会话（pointermove 不改位置）');
  ok(!/sgbh-fab-dragging/.test(String(g10.fab.className)), 'AC-FD-16 button: 2 不进入会话（不加拖动类）');
  const g11 = fdCtx();
  fabDown(g11, 1180, 780, { isPrimary: false }); fabMove(g11, 1080, 730);
  eq(posStr(g11), '{"x":1144,"y":744}', 'AC-FD-16 isPrimary: false 不进入会话');
  const g12 = fdCtx();
  fabDown(g12, 1180, 780); fabDown(g12, 1100, 700); fabMove(g12, 1170, 770);
  eq(posStr(g12), '{"x":1134,"y":734}', 'AC-FD-16 已有会话时第二次 pointerdown 不覆盖起点（位移仍按第一次算）');
  fabUp(g12, 1170, 770);
  const g13 = fdCtx();
  const openBefore17 = g13.h.UiPanel.isOpen();
  g13.fab.click();
  eq(g13.h.UiPanel.isOpen(), !openBefore17, 'AC-FD-17 直接 fab.click()（无 pointer 事件）仍 toggle 面板');
  g13.h.UiPanel.closePanel(); g13.h.UiPanel.openPanel(); g13.h.UiPanel.togglePanel();
  eq(posStr(g13), '{"x":1144,"y":744}', 'AC-FD-17 openPanel / closePanel / togglePanel 与拖动无关（位置不变）');

  // ---------- AC-FD-18 ～ AC-FD-21：夹取与视口变化 ----------
  const g14 = fdCtx();
  fabDown(g14, 1200, 800); fabMove(g14, -500, -500);
  eq(posStr(g14), '{"x":8,"y":8}', 'AC-FD-18 上左夹取到 8px 边距');
  eq([g14.root.style.left, g14.root.style.top].join(','), '8px,8px', 'AC-FD-18 夹取后 root.style.left/top = 8px');
  fabMove(g14, 9999, 9999);
  eq(posStr(g14), '{"x":1152,"y":752}', 'AC-FD-19 下右夹取到 W-8-40 / H-8-40');
  const g15 = fdCtx();
  g15.w.innerWidth = 40; g15.w.innerHeight = 40;
  const rf20 = g15.runtime.fabReflowFn();
  eq([rf20.fabX, rf20.fabY].join(','), '8,8', 'AC-FD-20 视口退化到 40×40 时下界优先（fabX/fabY 均为 8，不出现负值）');
  g15.w.innerWidth = 1200; g15.w.innerHeight = 800;
  const g16 = fdCtx();
  fabDown(g16, 500, 500); fabMove(g16, 9999, 9999); fabUp(g16, 9999, 9999);
  eq(posStr(g16), '{"x":1152,"y":752}', 'AC-FD-21 前置：位置夹到 (1152, 752)');
  g16.w.innerWidth = 800; g16.w.innerHeight = 600;
  const setsBefore21 = g16.rec.sets.length;
  g16.runtime.fabReflowFn();
  eq(posStr(g16), '{"x":752,"y":552}', 'AC-FD-21 resize 重夹：800×600 下夹到 (752, 552)');
  eq(g16.root.style.left, '752px', 'AC-FD-21 重夹后 root.style.left = 752px');
  eq(g16.rec.sets.length - setsBefore21, 0, 'AC-FD-21 resize 重夹不写盘（setItem 0 次）');

  // ---------- AC-FD-22 ～ AC-FD-30：角落判定与面板四角定位 ----------
  const g17 = fdCtx();
  const rf22 = g17.runtime.fabReflowFn();
  eq([rf22.corner, rf22.panelLeft, rf22.panelTop].join(','), 'bottom-right,744,156',
    'AC-FD-22 默认右下：corner=bottom-right、panelLeft=744、panelTop=156（与现状逐像素一致）');
  eq([g17.body.style.left, g17.body.style.top, g17.body.style.right, g17.body.style.bottom, g17.body.style.marginBottom].join(','),
    '744px,156px,auto,auto,0px', 'AC-FD-22 bodyEl 定位写法：left/top 写入、right/bottom=auto、mb-3 归零');
  const setFab = (c, x, y) => { c.runtime.fabPos.x = x; c.runtime.fabPos.y = y; return c.runtime.fabReflowFn(); };
  const rf23 = setFab(g17, 1144, 16);
  eq([rf23.corner, rf23.panelLeft, rf23.panelTop].join(','), 'top-right,744,68', 'AC-FD-23 右上：面板在 FAB 下方（744 / 68）');
  eq([g17.body.style.left, g17.body.style.top].join(','), '744px,68px', 'AC-FD-23 右上：bodyEl 写入 744px / 68px');
  const rf24 = setFab(g17, 16, 16);
  eq([rf24.corner, rf24.panelLeft, rf24.panelTop].join(','), 'top-left,16,68', 'AC-FD-24 左上：面板 16 / 68');
  eq([g17.body.style.left, g17.body.style.top].join(','), '16px,68px', 'AC-FD-24 左上：bodyEl 写入 16px / 68px');
  const rf25 = setFab(g17, 16, 744);
  eq([rf25.corner, rf25.panelLeft, rf25.panelTop].join(','), 'bottom-left,16,156', 'AC-FD-25 左下：面板 16 / 156');
  eq([g17.body.style.left, g17.body.style.top].join(','), '16px,156px', 'AC-FD-25 左下：bodyEl 写入 16px / 156px');
  eq(setFab(g17, 580, 380).corner, 'bottom-right', 'AC-FD-26 中线等分归右下（cx = 600 === W/2、cy = 400 === H/2）');
  eq(setFab(g17, 579, 379).corner, 'top-left', 'AC-FD-26 中线左侧一点归左上');
  // AC-FD-27：四角可放下情形下，面板与 FAB 垂直净空恰 12px
  const gaps = [];
  [[1144, 744, 'bottom-right'], [1144, 16, 'top-right'], [16, 16, 'top-left'], [16, 744, 'bottom-left']].forEach((t) => {
    const r = setFab(g17, t[0], t[1]);
    const gap = r.corner === 'bottom-right' || r.corner === 'bottom-left'
      ? (r.fabY - (r.panelTop + 576))
      : (r.panelTop - (r.fabY + 40));
    gaps.push(r.corner + ':' + gap);
  });
  eq(gaps.join(','), 'bottom-right:12,top-right:12,top-left:12,bottom-left:12',
    'AC-FD-27 四角可放下时面板与 FAB 垂直净空恰 12px（不重叠）');
  const rf28 = setFab(g17, 600, 400);
  eq([rf28.corner, rf28.panelLeft, rf28.panelTop].join(','), 'bottom-right,744,8',
    'AC-FD-28 中带位置夹取后允许重叠：候选 -188 被夹到 8');
  ok(rf28.panelTop + 576 > rf28.fabY, 'AC-FD-28 重叠属预期（面板底 584 > fabY 400）');
  eq(g17.fab.style.zIndex, '2', 'AC-FD-28 重叠时 FAB z-index = 2');
  const g18 = fdCtx();
  g18.w.innerWidth = 320; g18.w.innerHeight = 640;
  const rf29a = setFab(g18, 8, 8);
  eq(rf29a.panelLeft, 11, 'AC-FD-29 窄屏 320 左上角：panelLeft = 11（300.8 宽被 8px 边距夹到 11.2 取整）');
  ok(rf29a.panelLeft + 0.94 * 320 <= 320 - 8 + 1, 'AC-FD-29 窄屏面板不越过右边距');
  const rf29b = setFab(g18, 272, 8);
  eq(rf29b.panelLeft, 8, 'AC-FD-29 窄屏 320 右上角：prefer 3.2 被夹到 8');
  const g19 = fdCtx();
  eq(['w-[440px]', 'max-w-[94vw]', 'h-[72vh]'].map((k) => String(g19.body.className).indexOf(k) !== -1).join(','), 'true,true,true',
    'AC-FD-30 bodyEl 仍带 w-[440px] / max-w-[94vw] / h-[72vh]（尺寸口径不变）');
  ok(!g19.body.style.width && !g19.body.style.height, 'AC-FD-30 不给 bodyEl 写内联 width / height');
  eq(g19.runtime.panels.logBox.style.height, 'calc(72vh - 210px)', 'AC-FD-30 日志框高度仍 calc(72vh - 210px)（U-N4 不翻红）');

  // ---------- AC-FD-31 ～ AC-FD-35：重算时机 ----------
  const g20 = fdCtx();
  g20.h.UiPanel.openPanel();
  const snapLeft = g20.body.style.left;
  const snapTop = g20.body.style.top;
  eq([snapLeft, snapTop].join(','), '744px,156px', 'AC-FD-31 前置：面板开着时落点是右下角数值');
  fabDown(g20, 1200, 800); fabMove(g20, 72, 72);
  eq([g20.body.style.left, g20.body.style.top].join(','), [snapLeft, snapTop].join(','),
    'AC-FD-31 拖动中面板不动（跨中线 pointermove 后 bodyEl.left/top 与快照相等）');
  fabUp(g20, 72, 72);
  eq([g20.body.style.left, g20.body.style.top].join(','), '16px,68px', 'AC-FD-31 pointerup 后一次跳到新角落（左上 16 / 68）');
  const g21 = fdCtx();
  g21.h.UiPanel.closePanel();
  fabDown(g21, 1200, 800); fabMove(g21, 72, 72); fabUp(g21, 72, 72);
  g21.h.UiPanel.openPanel();
  eq([g21.body.style.left, g21.body.style.top].join(','), '16px,68px', 'AC-FD-32 openPanel() 重排到浮球所在角落（不是旧右下数值）');
  // 「外部直接调 openPanel()」：位置变了但没走任何重算时机，openPanel 自己必须把面板摆正。
  const g21b = fdCtx();
  g21b.h.UiPanel.closePanel();
  g21b.runtime.fabPos.x = 16; g21b.runtime.fabPos.y = 16;
  g21b.h.UiPanel.openPanel();
  eq([g21b.body.style.left, g21b.body.style.top].join(','), '16px,68px',
    'AC-FD-32 位置被外部改过、面板关着时直接 openPanel() 也重排到新角落（openPanel 自身的重算有效）');
  const g22 = fdCtx();
  g22.w.innerWidth = 900; g22.w.innerHeight = 700;
  const rf33 = g22.runtime.fabReflowFn();
  eq([rf33.fabX, rf33.fabY].join(','), '852,652', 'AC-FD-33 resize 后 FAB 先夹到 (852, 652)');
  eq(rf33.corner, 'bottom-right', 'AC-FD-33 resize 后角落按新视口中线重判（bottom-right）');
  eq([rf33.panelLeft, rf33.panelTop].join(','), '444,136', 'AC-FD-33 面板重排：panelLeft 444、panelTop 136');
  ok(rf33.panelTop + 0.72 * 700 <= 700 - 8, 'AC-FD-33 面板底 640 未越过 8px 下边距');
  const g23 = fdCtx();
  const bl23 = g23.body.style.left; const bt23 = g23.body.style.top;
  const rl23 = g23.root.style.left; const rt23 = g23.root.style.top;
  const getsBefore34 = fabGets(g23);
  // 监听 bodyEl / root 的 style 写入：刷新路径一次都不该碰（重算 / 重夹都只发生在四个时机）。
  let styleWrites23 = 0;
  const wrapStyle = (el) => {
    el.style = new Proxy(el.style, { set(t, k, v) { styleWrites23++; t[k] = v; return true; } });
  };
  wrapStyle(g23.body); wrapStyle(g23.root);
  g23.runtime.refreshFabStateFn(); g23.runtime.refreshDebugViewFn();
  g23.runtime.refreshFabStateFn(); g23.runtime.refreshDebugViewFn();
  eq([g23.body.style.left, g23.body.style.top].join(','), [bl23, bt23].join(','),
    'AC-FD-34 两次 2s 刷新后 bodyEl.left/top 不变（面板几何不重算）');
  eq([g23.root.style.left, g23.root.style.top].join(','), [rl23, rt23].join(','),
    'AC-FD-34 两次 2s 刷新后 root.style.left/top 不变');
  eq(styleWrites23, 0, 'AC-FD-34 两次 2s 刷新对 bodyEl / root 的 style 写入 0 次（不重算面板几何）');
  eq(fabGets(g23) - getsBefore34, 0, 'AC-FD-34 刷新路径不读盘（getItem 0 次）');
  const g24 = fdCtx();
  g24.h.UiPanel.openPanel();
  eq(g24.body.style.display, 'flex', 'AC-FD-35 openPanel 后 display = flex');
  g24.h.UiPanel.closePanel();
  eq(g24.body.style.display, 'none', 'AC-FD-35 closePanel 后 display = none');
  eq(posStr(g24), '{"x":1144,"y":744}', 'AC-FD-35 面板开合不动位置');

  // ---------- AC-FD-36 ～ AC-FD-39：持久化往返与脏数据 ----------
  const g25 = fdCtx();
  const setsBefore36 = g25.rec.sets.length;
  fabDown(g25, 1180, 780); fabMove(g25, 1100, 760); fabMove(g25, 1080, 730); fabUp(g25, 1080, 730);
  eq(g25.rec.sets.length - setsBefore36, 1, 'AC-FD-36 一次完整拖动期间 localStorage.setItem 恰 1 次');
  const wr25 = g25.rec.sets[g25.rec.sets.length - 1];
  eq(wr25.key, FD_KEY, 'AC-FD-36 写入键名是 sgbh_fab_pos_v1');
  eq(wr25.value, JSON.stringify({ v: 1, x: 1044, y: 694 }), 'AC-FD-36 写入值 { v:1, x, y } 且与 runtime.fabPos 一致');
  eq(wr25.value, JSON.stringify({ v: 1, x: g25.runtime.fabPos.x, y: g25.runtime.fabPos.y }),
    'AC-FD-36 落盘坐标等于 runtime.fabPos');
  const setsBefore36b = g25.rec.sets.length;
  fabDown(g25, 500, 500); fabMove(g25, 9999, 9999); fabUp(g25, 9999, 9999);
  eq(posStr(g25), '{"x":1152,"y":752}', 'AC-FD-36 前置：第二次拖动夹在下右边界 (1152, 752)');
  eq(g25.rec.sets.length - setsBefore36b, 1, 'AC-FD-36 位置变化时再写 1 次');
  const setsBefore36c = g25.rec.sets.length;
  fabDown(g25, 500, 500); fabMove(g25, 9999, 9999); fabUp(g25, 9999, 9999);
  eq(g25.rec.sets.length - setsBefore36c, 0, 'AC-FD-36 同值去重：边界上反复松手、位置未变则 setItem 0 次');
  const g26 = fdCtx({ seed: { [FD_KEY]: wr25.value } });
  eq(posStr(g26), '{"x":1044,"y":694}', 'AC-FD-37 往返：下一次 boot 的 fabPos 等于存值');
  eq([g26.root.style.left, g26.root.style.top].join(','), '1044px,694px', 'AC-FD-37 往返：root.style.left/top 等于存值的 px 串');
  eq(g26.runtime.fabReflowFn().corner, 'bottom-right', 'AC-FD-37 往返：corner 按存下的位置判定');
  eq(fabSets(g26).length, 0, 'AC-FD-37 读路径不写盘（boot 期间该键 setItem 0 次）');
  const DIRTY = [
    ['oops（非 JSON）', 'oops'],
    ['空串', ''],
    ['null', 'null'],
    ['数字', '123'],
    ['数组', '[]'],
    ['v: 2', '{"v":2,"x":10,"y":10}'],
    ['x 是字符串数字', '{"v":1,"x":"10","y":10}'],
    ['x 是 null', '{"v":1,"x":null,"y":10}']
  ];
  const dirtyPos = DIRTY.map((d) => {
    const c = fdCtx({ seed: { [FD_KEY]: d[1] } });
    return posStr(c);
  });
  eq(dirtyPos.join(' '), DIRTY.map(() => '{"x":1144,"y":744}').join(' '),
    'AC-FD-38 脏数据逐条回默认右下角 {1144,744}（8 种）');
  const g27 = fdCtx({ seed: { [FD_KEY]: '{"v":1,"x":1e9,"y":-1e9}' } });
  eq(posStr(g27), '{"x":1152,"y":8}', 'AC-FD-38 合法数值越界只夹取（不回默认）');
  const g28 = fdCtx();
  eq(fabGets(g28), 1, 'AC-FD-39 读盘只发生一次（boot 期间该键 getItem 恰 1 次）');
  g28.h.UiPanel.openPanel(); g28.h.UiPanel.togglePanel();
  g28.runtime.refreshFabStateFn(); g28.runtime.refreshFabStateFn();
  eq(fabGets(g28), 1, 'AC-FD-39 openPanel / togglePanel / 两次 refreshFabState 后仍只 1 次');

  // ---------- AC-FD-40 ～ AC-FD-43：隔离与回归 ----------
  const g29 = fdCtx();
  ok(JSON.stringify(g29.runtime.config).indexOf('fabPos') === -1 && JSON.stringify(g29.runtime.config).indexOf(FD_KEY) === -1,
    'AC-FD-40 runtime.config 里没有 fabPos / sgbh_fab_pos_v1');
  const envText = JSON.stringify(g29.h.ConfigIO.buildEnvelope(g29.runtime.config, '900001'));
  ok(envText.indexOf('fabPos') === -1 && envText.indexOf(FD_KEY) === -1,
    'AC-FD-40 配置导出 envelope 不含 fabPos / sgbh_fab_pos_v1');
  const parsedImp = g29.h.ConfigIO.parseEnvelope(JSON.stringify({
    kind: g29.h.ConfigIO.KIND, schema: g29.h.ConfigIO.SCHEMA, config: { fabPos: { x: 1, y: 1 } }
  }));
  const mergedImp = g29.h.ConfigIO.mergeInto(g29.runtime.config.profiles['900001'], parsedImp.config, 'merge');
  g29.runtime.config.profiles['900001'] = mergedImp.config;
  g29.runtime.refreshDebugViewFn();
  eq(posStr(g29), '{"x":1144,"y":744}', 'AC-FD-40 导入含 fabPos 的 envelope 不影响 FAB 位置（该键被忽略）');
  const g30 = fdCtx();
  fabDown(g30, 1180, 780); fabMove(g30, 1080, 730); fabUp(g30, 1080, 730);
  const keysBefore41 = Object.keys(g30.rec.store).filter((k) => /^sgbh_/.test(k)).sort().join(',');
  const sel30 = descendants(g30.root).filter((n) => attrOf(n, 'data-sgbh-profile-select') !== null)[0];
  sel30.value = '900002';
  g30.h.UiPanel.refreshSettingsControls();
  eq(posStr(g30), '{"x":1044,"y":694}', 'AC-FD-41 切档案后 fabPos 不变（单键全局共享、不分桶）');
  const sgbhKeys30 = Object.keys(g30.rec.store).filter((k) => /^sgbh_/.test(k)).sort();
  eq(sgbhKeys30.join(','), keysBefore41, 'AC-FD-41 切档案不新增任何 sgbh_* 键（位置键不分桶）');
  ok(sgbhKeys30.indexOf(FD_KEY) !== -1, 'AC-FD-41 localStorage 里确有 sgbh_fab_pos_v1', sgbhKeys30);
  eq(sgbhKeys30.filter((k) => /fab|pos/.test(k)).join(','), FD_KEY,
    'AC-FD-41 sgbh_ 前缀键里与位置相关的只有 sgbh_fab_pos_v1 一个');
  const g31 = fdCtx();
  fabDown(g31, 1180, 780); fabMove(g31, 1080, 730); fabUp(g31, 1080, 730);
  fdCtx({ seed: { [FD_KEY]: '{"v":1,"x":100,"y":100}' } });
  eq(g31.gmRec.gets.filter((k) => k === FD_KEY).length, 0, 'AC-FD-42 GM_getValue 对 sgbh_fab_pos_v1 调用 0 次');
  eq(g31.gmRec.sets.filter((k) => k === FD_KEY).length, 0, 'AC-FD-42 GM_setValue 对 sgbh_fab_pos_v1 调用 0 次');
  const g32 = fdCtx();
  const logsBefore43 = g32.logs.length;
  const sendsBefore43 = g32.env.calls.sendMsg.length;
  fabDown(g32, 1180, 780); fabMove(g32, 1080, 730); fabUp(g32, 1080, 730);
  g32.w.innerWidth = 900; g32.runtime.fabReflowFn();
  eq(g32.logs.length - logsBefore43, 0, 'AC-FD-43 拖动与 resize 重排路径不写日志（logs.length 不变）');
  eq(g32.env.calls.sendMsg.length - sendsBefore43, 0, 'AC-FD-43 拖动与重排路径不发包（sendMsg 0 次）');

  // ---------- AC-FD-44 ～ AC-FD-47：钩子 0 新增、无新调度、运行态徽标、既有断言 ----------
  const g33 = fdCtx();
  const sched33 = g33.h.Scheduler.list();
  eq(sched33.filter((t) => /fab/i.test(String(t.id))).length, 0, 'AC-FD-45 没有 fab 相关的新调度任务');
  const pr33 = sched33.filter((t) => t.id === 'ui.panel-refresh')[0];
  eq(pr33 && pr33.intervalMs, 2000, 'AC-FD-45 ui.panel-refresh 仍是 2000ms');
  g33.runtime.searchSessionRally = { mode: 'rally' };
  g33.runtime.refreshFabStateFn();
  eq(g33.fab.style.background, '#0369a1', 'AC-FD-46 运行态：FAB 背景 #0369a1');
  eq(attrOf(g33.fab, 'data-sgbh-fab-running'), '1', 'AC-FD-46 运行态：data-sgbh-fab-running = 1');
  eq(g33.runtime.panels.fab.children[0].style.display, 'block', 'AC-FD-46 运行态：徽标 display = block');
  eq([g33.root.style.left, g33.root.style.top].join(','), '1144px,744px', 'AC-FD-46 运行态刷新不动 FAB 位置');
  g33.runtime.searchSessionRally = null;
  g33.runtime.refreshFabStateFn();
  eq(g33.fab.style.background, '', 'AC-FD-46 退出运行态：背景回到空串');
  eq(g33.runtime.panels.fab.children[0].style.display, 'none', 'AC-FD-46 退出运行态：徽标 display = none');
  eq([g33.root.style.left, g33.root.style.top].join(','), '1144px,744px', 'AC-FD-46 退出运行态后 FAB 位置仍不变');
  // AC-FD-44：document 级 [data-sgbh-*] 去重属性名集合（含本次 boot 新建的全部节点），
  // 与 D-10 口径一致：基线 182 枚 + data-sgbh-debug-compare = 183 枚（新增 3 枚自动执行卡钩子）。
  const fdBaseDoc = fdCtx({}).w.document;
  const fdColEls = [];
  const fdColDoc = Object.create(fdBaseDoc);
  const fdCreate = (tag) => { const el = fdBaseDoc.createElement(tag); fdColEls.push(el); return el; };
  fdColDoc.createElement = fdCreate;
  fdColDoc.createElementNS = (ns, tag) => fdCreate(tag);
  const fdSeed = fdCtx({ globals: { document: fdColDoc } });
  fdSeed.runtime.refreshDebugViewFn();
  const fdAttrSet = new Set();
  const fdCollect = (el) => {
    if (!el) return;
    Object.keys(el.attrs || {}).forEach((a) => { if (/^data-sgbh-/.test(a)) fdAttrSet.add(a); });
    (el.children || []).forEach(fdCollect);
  };
  fdColEls.forEach(fdCollect);
  ['documentElement', 'head', 'body'].forEach((k) => fdCollect(fdBaseDoc[k]));
  const fdAttrs = [...fdAttrSet].sort();
  eq(fdAttrs.length, 183, 'AC-FD-44 document 级去重属性名集合 183 枚（基线 182 + data-sgbh-debug-compare）');
  ok(fdAttrs.indexOf('data-sgbh-debug-compare') !== -1 && fdAttrs.indexOf('data-sgbh-fab-running') !== -1
    && fdAttrs.indexOf('data-sgbh-fab-badge') !== -1, 'AC-FD-44 两枚既有 FAB 钩子 + debug-compare 都在，未新增');
  eq(fdAttrs.filter((n) => /fab/.test(n)).join(','), 'data-sgbh-fab-badge,data-sgbh-fab-running',
    'AC-FD-44 与 fab 相关的钩子仍只有 fab-badge 与 fab-running 两枚（拖动状态走 className，不是钩子）');
  eq(fdAttrs.filter((n) => /drag|fab-pos|fabpos/.test(n)).length, 0, 'AC-FD-44 没有 drag / fab-pos 类新钩子');
  const uiSrcFd = fs.readFileSync(fileURLToPath(new URL('../userscript/sgbh-helper.src.user.js', import.meta.url)), 'utf8');
  ok(uiSrcFd.indexOf('sgbh-fab-dragging') !== -1 && uiSrcFd.indexOf('data-sgbh-fab-dragging') === -1,
    'AC-FD-44 拖动状态类是普通 class sgbh-fab-dragging（不是 data-sgbh-* 钩子）');
  // AC-FD-47：既有 UI 断言不减少（此处复核与拖动改动最相关的几条）
  const g34 = fdCtx();
  eq(descendants(g34.root).filter((n) => attrOf(n, 'data-sgbh-tab-btn') === 'logs').length, 1,
    'AC-FD-47 顶层页签结构不变（本 ctx 内 logs 页签仍唯一）');
  eq(descendants(g34.root).filter((n) => attrOf(n, 'data-sgbh-tab-btn') !== null)
    .map((n) => attrOf(n, 'data-sgbh-tab-btn')).join(','), 'candidates,caravan,treasure,rally,settings,logs,bind',
  'AC-FD-47 顶层页签顺序不变（含隐藏 bind 壳）');
  eq(g34.runtime.panels.root.style.boxSizing, 'border-box', 'AC-FD-47 U-P10 仍成立');
  eq(g34.runtime.panels.logBox.style.height, 'calc(72vh - 210px)', 'AC-FD-47 U-N4 仍成立');
}

console.log('\n=== U-FV: 悬浮球视觉（AC-FV-01～AC-FV-30） ===');
{
  // 规格：docs/fab-drag-spec.md §9 / §10；决策 FV-01～FV-10（方案 B 双环徽章 + I1 六出冰花）。
  const FV_URI = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%3E%3Cg%20fill=%27none%27%20stroke=%27%23f1f5f9%27%20stroke-width=%272.2%27%20stroke-linecap=%27round%27%3E%3Cpath%20transform=%27rotate(0%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(60%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(120%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(180%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(240%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(300%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3C/g%3E%3C/svg%3E")';
  const FV_DRAG_RULE = '#sgbh-helper-root .sgbh-fab-dragging:hover{';
  const FV_DRAG_RULE_TEXT = '#sgbh-helper-root .sgbh-fab-dragging:hover{background-color:#0f172a;border-color:#334155;color:#f1f5f9}';
  const FV_BASE_SEL = '#sgbh-helper-root .sgbh-fab{';
  const FV_SEL = [
    FV_BASE_SEL,
    '#sgbh-helper-root .sgbh-fab::before{',
    '#sgbh-helper-root .sgbh-fab:hover{',
    '#sgbh-helper-root .sgbh-fab:active{',
    '#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]{',
    '#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]:hover{'
  ];
  const vPtr = (x, y) => ({ clientX: x, clientY: y, pointerId: 1, button: 0, isPrimary: true, preventDefault() {} });
  const vMiss = (list, text) => list.filter((s) => String(text).indexOf(s) === -1).join(' | ');

  function fvMkLs(seed) {
    const store = Object.assign({}, seed || {});
    const rec = { gets: [], sets: [], store };
    const ls = {
      getItem(k) { rec.gets.push(String(k)); return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem(k, v) { rec.sets.push({ key: String(k), value: String(v) }); store[k] = String(v); },
      removeItem(k) { delete store[k]; },
      clear() { Object.keys(store).forEach((k) => delete store[k]); },
      get length() { return Object.keys(store).length; },
      key(i) { return Object.keys(store)[i] || null; }
    };
    return { ls, rec };
  }
  function fvCtx(opt) {
    const o = opt || {};
    const L = fvMkLs(o.seed);
    const gmRec = { gets: [], sets: [] };
    const gmStore = {};
    const globals = Object.assign({
      localStorage: L.ls,
      GM_getValue: (k, d) => { gmRec.gets.push(String(k)); return Object.prototype.hasOwnProperty.call(gmStore, k) ? gmStore[k] : d; },
      GM_setValue: (k, v) => { gmRec.sets.push(String(k)); gmStore[k] = v; }
    }, o.globals || {});
    const e = makeGameEnv();
    const c = bootHelper(e, null, globals);
    const p = c.runtime.panels;
    return {
      env: e, ctx: c, h: c.h, w: c.w, runtime: c.runtime, fab: p.fab, root: p.root, body: p.body,
      logs: c.logs, ls: L.ls, rec: L.rec, gmRec
    };
  }

  const v1 = fvCtx();
  const vUiCls = (v1.w.document.head.children || []).filter((n) => n && n.id === 'sgbh-ui-classes')[0] || null;
  const vCss = String(vUiCls ? vUiCls.textContent : '');
  const vChunk = vCss.slice(vCss.indexOf(FV_BASE_SEL), vCss.indexOf(FV_DRAG_RULE));
  const vBefIdx = vChunk.indexOf('#sgbh-helper-root .sgbh-fab::before{');
  const vBefEnd = vChunk.indexOf('#sgbh-helper-root .sgbh-fab:hover{');
  const vBefore = (vBefIdx >= 0 && vBefEnd > vBefIdx) ? vChunk.slice(vBefIdx, vBefEnd) : '';
  const vFab = v1.fab;
  const vBadge = vFab.children[0];
  const vSrc = fs.readFileSync(fileURLToPath(new URL('../userscript/sgbh-helper.src.user.js', import.meta.url)), 'utf8');

  // ---------- AC-FV-01 ～ AC-FV-04：落点与顺序 ----------
  const vFabTokens = String(vFab.className).split(/\s+/);
  ok(vFabTokens.indexOf('sgbh-fab') !== -1, 'AC-FV-01 sgbh-fab 已挂上 fab.className（普通 class）');
  eq(['w-10', 'h-10', 'rounded-full', 'border-slate-700', 'bg-slate-900'].filter((t) => vFabTokens.indexOf(t) === -1).join(','), '',
    'AC-FV-01 既有 token 一个不删（w-10 / h-10 / rounded-full / border-slate-700 / bg-slate-900 均在）');
  ok(v1.runtime.panels.fab === v1.root.querySelector('[data-sgbh-fab-running]'),
    'AC-FV-01 runtime.panels.fab 就是 root.querySelector([data-sgbh-fab-running]) 那个元素');
  ok(!!vUiCls && vChunk.length > 0, 'AC-FV-02 视觉规则落在既有 #sgbh-ui-classes 且 chunk 非空');
  const vHeadIds = (v1.w.document.head.children || []).filter((n) => n && n.id).map((n) => n.id)
    .filter((x, i, a) => a.indexOf(x) === i).sort().join(',');
  eq(vHeadIds, 'sgbh-fallback-css,sgbh-sw-style,sgbh-ui-classes',
    'AC-FV-02 未新增 <style> 元素（head 里的 id 去重排序恰为三枚）');
  eq(vCss.split(FV_BASE_SEL).length - 1, 1, 'AC-FV-02 基础选择器 #sgbh-helper-root .sgbh-fab{ 在样式块里只出现 1 次');
  const vDragIdx = vCss.indexOf(FV_DRAG_RULE);
  eq(FV_SEL.filter((s) => vCss.indexOf(s) === -1 || vCss.indexOf(s) >= vDragIdx).join(' | '), '',
    'AC-FV-03 6 条新规则都在拖动抑制规则之前（靠源序让抑制规则赢）');
  eq(vChunk.indexOf('!important'), -1, 'AC-FV-04 新增规则 chunk 内 !important 出现 0 次');
  ok(vCss.indexOf(FV_DRAG_RULE_TEXT) !== -1, 'AC-FV-04 拖动抑制规则逐字仍在（与 AC-FD-12 同串）');

  // ---------- AC-FV-05 ～ AC-FV-12：逐态参数 ----------
  eq(vMiss(['display:flex', 'align-items:center', 'justify-content:center', 'position:relative', 'width:40px',
    'height:40px', 'box-sizing:border-box', 'padding:0', 'border-radius:9999px'], vChunk), '',
  'AC-FV-05 idle 底座：几何与布局（flex 居中、40×40、border-box、圆角）');
  eq(vMiss(['border:1px solid #334155', 'background-color:#0f172a', 'color:#f1f5f9', 'font-size:0',
    'line-height:0', 'cursor:pointer', 'user-select:none'], vChunk), '',
  'AC-FV-05 idle 底座：描边 / 底色 / 字色 + 字标隐藏（font-size:0）');
  eq(vMiss(['background-image:linear-gradient(180deg,rgba(255,255,255,.08) 0%,rgba(255,255,255,0) 55%)',
    'box-shadow:inset 0 1px 0 rgba(255,255,255,.10),inset 0 0 0 1px rgba(255,255,255,.04),0 0 0 1px rgba(2,6,23,.70),0 3px 8px rgba(2,6,23,.55)'], vChunk), '',
  'AC-FV-05 idle 底座：顶部 8% 渐变 + 双环阴影');
  eq(vChunk.indexOf('background:'), -1,
    'AC-FV-06 背景只走 background-color、渐变只走 background-image（chunk 内 background: 简写 0 次）');
  ok(vChunk.indexOf('#sgbh-helper-root .sgbh-fab:hover{background-color:#273449;border-color:#475569;color:#f8fafc;box-shadow:inset 0 1px 0 rgba(255,255,255,.14),inset 0 0 0 1px rgba(255,255,255,.06),0 0 0 1px rgba(2,6,23,.70),0 6px 14px rgba(2,6,23,.60)}') !== -1,
    'AC-FV-07 hover 规则逐字在 chunk 内');
  ok(vChunk.indexOf('#sgbh-helper-root .sgbh-fab:active{background-color:#334155;border-color:#64748b;transform:scale(.97);box-shadow:inset 0 2px 4px rgba(2,6,23,.45),0 0 0 1px rgba(2,6,23,.70),0 1px 3px rgba(2,6,23,.50)}') !== -1,
    'AC-FV-08 active 规则逐字在 chunk 内（含 transform:scale(.97)）');
  ok(vChunk.indexOf('#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]{background-color:#0369a1;border-color:#38bdf8;color:#f8fafc;box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 0 0 1px rgba(2,6,23,.75),0 0 0 4px rgba(56,189,248,.22),0 4px 12px rgba(2,6,23,.60)}') !== -1,
    'AC-FV-09 running 规则逐字在 chunk 内（含 0 0 0 4px rgba(56,189,248,.22) 光环）');
  ok(vChunk.indexOf('#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]:hover{box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 0 0 1px rgba(2,6,23,.75),0 0 0 5px rgba(56,189,248,.32),0 6px 16px rgba(2,6,23,.62)}') !== -1,
    'AC-FV-10 running + hover 规则逐字在 chunk 内（光环扩到 5px）');
  const vHoverIdx = vCss.indexOf('.sgbh-fab:hover{');
  const vRunIdx = vCss.indexOf('.sgbh-fab[data-sgbh-fab-running="1"]{');
  const vRunHoverIdx = vCss.indexOf('.sgbh-fab[data-sgbh-fab-running="1"]:hover{');
  ok(vHoverIdx > -1 && vRunIdx > -1 && vRunHoverIdx > -1 && vHoverIdx < vRunIdx && vRunIdx < vRunHoverIdx,
    'AC-FV-11 选择器次序 hover < running < running:hover（运行态 hover 不被 hover 规则吃掉）',
    { vHoverIdx, vRunIdx, vRunHoverIdx });
  ok(vChunk.indexOf('transition:background-color .15s cubic-bezier(.4,0,.2,1)') !== -1
    && vChunk.indexOf('transform .12s cubic-bezier(.4,0,.2,1)') !== -1, 'AC-FV-12 idle 规则含五条 CSS 过渡');
  eq([vChunk.indexOf('@keyframes'), vChunk.indexOf('animation:')].join(','), '-1,-1',
    'AC-FV-12 chunk 不含 @keyframes / animation:（只用 CSS 过渡）');
  eq((vSrc.match(/requestAnimationFrame/g) || []).length, 0, 'AC-FV-12 源文件 requestAnimationFrame 出现 0 次（既有基线）');
  const vSched = v1.h.Scheduler.list();
  eq(vSched.filter((t) => /fab/i.test(String(t.id))).length, 0, 'AC-FV-12 没有 /fab/i 的调度任务');
  eq((vSched.filter((t) => t.id === 'ui.panel-refresh')[0] || {}).intervalMs, 2000, 'AC-FV-12 ui.panel-refresh 仍是 2000ms');

  // ---------- AC-FV-13 ～ AC-FV-17：图标（::before 与 data URI） ----------
  ok(vBefore.indexOf("#sgbh-helper-root .sgbh-fab::before{content:'';") === 0,
    'AC-FV-13 ::before 规则在 chunk 内且以 content:\'\' 开头（未被拆散）', vBefore.slice(0, 60));
  eq(vMiss(['position:absolute', 'left:50%', 'top:50%', 'width:22px', 'height:22px', 'margin:-11px 0 0 -11px',
    'display:block', 'background-repeat:no-repeat', 'background-position:center', 'background-size:22px 22px',
    'opacity:.94'], vBefore), '', 'AC-FV-13 ::before 承载 22×22 图标（绝对定位 + 负 margin 居中，不靠 flex）');
  eq((vChunk.match(/url\(/g) || []).length, 1, 'AC-FV-14 chunk 里 url( 恰出现 1 次');
  ok(vChunk.indexOf('background-image:url("data:image/svg+xml,') !== -1, 'AC-FV-14 图标是 data:image/svg+xml URI');
  eq(vChunk.indexOf('@import'), -1, 'AC-FV-14 chunk 不含 @import');
  eq([vChunk.indexOf('url(http'), vChunk.indexOf('url("http'), vChunk.indexOf("url('http")].join(','), '-1,-1,-1',
    'AC-FV-14 chunk 不引外部资源（url(http*) 0 次）');
  const vUriM = vChunk.match(/background-image:url\("data:image\/svg\+xml,([^"]+)"\)/);
  const vSvg = vUriM ? decodeURIComponent(vUriM[1]) : '';
  eq(vSvg.indexOf("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'>"), 0,
    'AC-FV-15 解码后的 SVG 以 <svg xmlns viewBox=\'0 0 24 24\'> 开头');
  eq(vSvg.slice(-6), '</svg>', 'AC-FV-15 解码后的 SVG 以 </svg> 结尾');
  ok(vSvg.indexOf("<g fill='none' stroke='#f1f5f9' stroke-width='2.2' stroke-linecap='round'>") !== -1,
    'AC-FV-15 几何组含 g fill=none / stroke=#f1f5f9 / stroke-width=2.2 / round 端点');
  eq((vSvg.match(/<path /g) || []).length, 6, 'AC-FV-15 6 条 path（6 出冰花的 6 条主枝）');
  eq((vSvg.match(/rotate\(\d+ 12 12\)/g) || []).map((s) => String(s.match(/rotate\((\d+)/)[1]))
    .sort((a, b) => Number(a) - Number(b)).join(','), '0,60,120,180,240,300', 'AC-FV-15 6 个 rotate 角度排序后为 0,60,120,180,240,300');
  eq((vSvg.match(/d='M12 12V2\.8M12 6\.2 9\.9 4\.4M12 6\.2l2\.1-1\.8'/g) || []).length, 6,
    'AC-FV-15 6 条 path 的 d 完全一致（1 主枝 + 2 小叉）');
  ok(vChunk.indexOf(FV_URI) !== -1, 'AC-FV-16 扣掉引号的 899 字符 URI 逐字在 chunk 内', FV_URI.length);
  eq(FV_URI.length, 899, 'AC-FV-16 规格 §9.3 的 URI 逐字串长 899 字符');
  ok(vChunk.indexOf('stroke=%27%23f1f5f9%27') !== -1, 'AC-FV-17 图标颜色写死 #f1f5f9（%23f1f5f9），不跟内联 color 走');
  eq([vChunk.indexOf('currentColor'), vChunk.indexOf('mask-image'), vChunk.indexOf('mask:')].join(','), '-1,-1,-1',
    'AC-FV-17 chunk 不含 currentColor / mask-image / mask:');
  const vCssBefore17 = String(vUiCls.textContent);
  v1.runtime.refreshFabStateFn(); v1.runtime.refreshFabStateFn();
  eq(String(vUiCls.textContent), vCssBefore17, 'AC-FV-17 连续两次 refreshFabStateFn 前后 uiCls.textContent 全等（图标与 URI 原样在位）');

  // ---------- AC-FV-18 ～ AC-FV-20：徽标与 DOM ----------
  eq([vBadge.style.width, vBadge.style.height, vBadge.style.border].join('|'), '11px|11px|2px solid #0f172a',
    'AC-FV-18 徽标 11px / 11px / 2px 切边（非运行态）');
  eq([vBadge.style.position, vBadge.style.top, vBadge.style.right, vBadge.style.borderRadius,
    vBadge.style.background, vBadge.style.display].join('|'), 'absolute|-2px|-2px|9999px|#38bdf8|none',
  'AC-FV-18 徽标其余内联值不变（位置 / 圆角 / 颜色 / 显隐）');
  eq(vFab.children.length, 1, 'AC-FV-19 无新增 DOM 节点（fab.children.length 仍 1）');
  eq(attrOf(vBadge, 'data-sgbh-fab-badge'), '1', 'AC-FV-19 徽标仍带 data-sgbh-fab-badge=1');
  ok(vFab.children[0] === vBadge, 'AC-FV-19 徽标仍是 fab.children[0]（AC-FD-46 的取值路径不变）');
  eq(vFab.textContent, 'sgbh', 'AC-FV-19 字标节点仍在（textContent 仍 sgbh，隐藏靠 CSS font-size:0）');
  const v20 = fvCtx();
  v20.runtime.searchSessionRally = { mode: 'rally' };
  v20.runtime.refreshFabStateFn();
  eq(v20.fab.children[0].style.display, 'block', 'AC-FV-20 运行态：徽标 display = block（显隐逻辑不变）');
  v20.runtime.searchSessionRally = null;
  v20.runtime.refreshFabStateFn();
  eq(v20.fab.children[0].style.display, 'none', 'AC-FV-20 退出运行态：徽标 display 回到 none');

  // ---------- AC-FV-21：无新钩子（document 级去重属性名集合）----------
  const vBaseDoc = fvCtx({}).w.document;
  const vColEls = [];
  const vColDoc = Object.create(vBaseDoc);
  const vCreate = (tag) => { const el = vBaseDoc.createElement(tag); vColEls.push(el); return el; };
  vColDoc.createElement = vCreate;
  vColDoc.createElementNS = (ns, tag) => vCreate(tag);
  const vSeed = fvCtx({ globals: { document: vColDoc } });
  vSeed.runtime.refreshDebugViewFn();
  const vAttrSet = new Set();
  const vCollect = (el) => {
    if (!el) return;
    Object.keys(el.attrs || {}).forEach((a) => { if (/^data-sgbh-/.test(a)) vAttrSet.add(a); });
    (el.children || []).forEach(vCollect);
  };
  vColEls.forEach(vCollect);
  ['documentElement', 'head', 'body'].forEach((k) => vCollect(vBaseDoc[k]));
  const vAttrs = [...vAttrSet].sort();
  eq(vAttrs.length, 183, 'AC-FV-21 document 级去重属性名集合 183 枚（基线 182 + data-sgbh-debug-compare）');
  eq(vAttrs.filter((n) => /fab/.test(n)).join(','), 'data-sgbh-fab-badge,data-sgbh-fab-running',
    'AC-FV-21 FAB 相关钩子仍只有 fab-badge 与 fab-running 两枚');
  eq(vAttrs.filter((n) => /drag|fab-pos|fab-visual|fab-icon/.test(n)).length, 0,
    'AC-FV-21 没有 drag / fab-pos / fab-visual / fab-icon 类新钩子');
  ok(vSrc.indexOf('sgbh-fab') !== -1 && vSrc.indexOf('data-sgbh-fab-visual') === -1,
    'AC-FV-21 源文件含普通 class sgbh-fab 且不含 data-sgbh-fab-visual');

  // ---------- AC-FV-22 ～ AC-FV-25：尺寸 / 包含块 / 内联真源 ----------
  const v22 = fvCtx();
  ok((v22.fab.style.width === undefined || v22.fab.style.width === '')
    && (v22.fab.style.height === undefined || v22.fab.style.height === ''),
  'AC-FV-22 浮球不写内联尺寸（40×40 走 class 与视觉规则）');
  eq([v22.root.style.left, v22.root.style.top, v22.root.style.right, v22.root.style.bottom].join(','),
    '1144px,744px,auto,auto', 'AC-FV-22 root 位置不变（U-P10 不翻红）');
  eq(v22.root.style.boxSizing, 'border-box', 'AC-FV-22 root.style.boxSizing 仍 border-box');
  const vRf22 = v22.runtime.fabReflowFn();
  eq([vRf22.corner, vRf22.panelLeft, vRf22.panelTop].join(','), 'bottom-right,744,156',
    'AC-FV-22 四角定位不变（corner=bottom-right、panelLeft=744、panelTop=156）');
  eq([v22.root.style.transform, v22.root.style.filter, v22.root.style.willChange, v22.root.style.contain].join(','),
    ',,,', 'AC-FV-23 root 不带 transform / filter / will-change / contain（fixed 包含块不变）');
  eq(vChunk.indexOf('#sgbh-helper-root{'), -1, 'AC-FV-23 chunk 里不出现 #sgbh-helper-root{（不给 root 单独出规则）');
  eq((vChunk.match(/transform:scale/g) || []).length, 1,
    'AC-FV-23 chunk 里 transform 只出现在 .sgbh-fab:active 的 scale(.97)（1 次）');
  eq([vFab.style.background, vFab.style.borderColor, vFab.style.color].join('|'), '||',
    'AC-FV-24 idle 无内联底色 / 描边 / 字色（视觉层不写内联色）');
  ok(vFab.style.backgroundColor === undefined || vFab.style.backgroundColor === '',
    'AC-FV-24 fab.style.backgroundColor 空（背景真源只有 CSS 与运行态内联 background）');
  const v25 = fvCtx();
  v25.runtime.searchSessionRally = { mode: 'rally' };
  v25.runtime.refreshFabStateFn();
  eq([v25.fab.style.background, v25.fab.style.borderColor, v25.fab.style.color,
    v25.fab.getAttribute('data-sgbh-fab-running')].join('|'), '#0369a1|#38bdf8|#f8fafc|1',
  'AC-FV-25 运行态内联真源不变（#0369a1 / #38bdf8 / #f8fafc + data-sgbh-fab-running=1）');
  v25.runtime.searchSessionRally = null;
  v25.runtime.refreshFabStateFn();
  eq([v25.fab.style.background, v25.fab.style.borderColor, v25.fab.style.color,
    v25.fab.getAttribute('data-sgbh-fab-running')].join('|'), '|||0',
  'AC-FV-25 退出运行态后三色回到空串、属性回到 0');

  // ---------- AC-FV-26 ～ AC-FV-30：拖动共存 / 顺序 / 无外链 / 无副作用 / 既有断言 ----------
  const v26 = fvCtx();
  const vHasFabCls = (c) => /(^|\s)sgbh-fab(\s|$)/.test(String(c.fab.className));
  ok(vHasFabCls(v26), 'AC-FV-26 拖动前 sgbh-fab 在位');
  v26.fab.dispatch('pointerdown', vPtr(1180, 780));
  v26.fab.dispatch('pointermove', vPtr(1080, 730));
  ok(vHasFabCls(v26), 'AC-FV-26 拖动中 sgbh-fab 仍在（fabDragStyle 只滤掉 sgbh-fab-dragging）');
  eq((String(v26.fab.className).match(/sgbh-fab-dragging/g) || []).length, 1, 'AC-FV-26 拖动中 sgbh-fab-dragging 恰 1 枚');
  v26.fab.dispatch('pointerup', vPtr(1080, 730));
  eq((String(v26.fab.className).match(/sgbh-fab-dragging/g) || []).length, 0, 'AC-FV-26 pointerup 后 sgbh-fab-dragging 归 0');
  ok(vHasFabCls(v26), 'AC-FV-26 pointerup 后 sgbh-fab 仍在（拖一次视觉不回退）');
  ok(FV_SEL.every((s) => vCss.indexOf(s) >= 0 && vCss.indexOf(s) < vDragIdx),
    'AC-FV-27 抑制规则 index 大于全部 6 条新规则（仍是最后一条 FAB 规则）');
  ok(vDragIdx > vCss.indexOf('#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]:hover{'),
    'AC-FV-27 抑制规则排在 running:hover 之后');
  ok(vCss.indexOf(FV_DRAG_RULE_TEXT) !== -1, 'AC-FV-27 抑制规则逐字仍在（AC-FD-12 不翻红）');
  const vUrlBase = {
    'https://www.wanyiwan.top/': 1,
    'https://www.wanyiwan.top/game/*': 1,
    'https://github.com/gythialy/sgbh-helper/releases/latest/download/sgbh-helper.user.js': 2
  };
  const vUrlCounts = {};
  (vSrc.match(/https?:\/\/[^'"\s)<>]+/g) || []).forEach((u) => { vUrlCounts[u] = (vUrlCounts[u] || 0) + 1; });
  const vUrlExtra = Object.keys(vUrlCounts).filter((u) => !Object.prototype.hasOwnProperty.call(vUrlBase, u));
  eq(vUrlExtra.length, 1, 'AC-FV-28 源文件 URL 多重集相对改动前基线只多 1 条');
  eq(vUrlExtra.length === 1 && vUrlExtra[0].indexOf('http://www.w3.org/2000/svg') === 0, true,
    'AC-FV-28 多出的那条以 xmlns 命名空间串开头（data URI 里的 XML 命名空间，不是网络请求）',
    vUrlExtra[0] && vUrlExtra[0].slice(0, 40));
  eq(Object.keys(vUrlBase).every((u) => vUrlCounts[u] === vUrlBase[u]), true,
    'AC-FV-28 基线 3 条 URL 的计数不变（1 / 1 / 2）');
  const v29 = fvCtx();
  const v29SchedIds = v29.h.Scheduler.list().map((t) => t.id).sort().join(',');
  const v29Before = {
    logs: v29.logs.length, sends: v29.env.calls.sendMsg.length, lsGet: v29.rec.gets.length,
    lsSet: v29.rec.sets.length, gmGet: v29.gmRec.gets.length, gmSet: v29.gmRec.sets.length
  };
  v29.runtime.refreshFabStateFn(); v29.runtime.refreshFabStateFn();
  eq(v29.logs.length - v29Before.logs, 0, 'AC-FV-29 两次 refreshFabStateFn 不写日志（logs.length 不变）');
  eq(v29.env.calls.sendMsg.length - v29Before.sends, 0, 'AC-FV-29 两次 refreshFabStateFn 不发包（sendMsg 0 次）');
  eq([v29.rec.gets.length - v29Before.lsGet, v29.rec.sets.length - v29Before.lsSet].join(','), '0,0',
    'AC-FV-29 两次 refreshFabStateFn 的 localStorage getItem / setItem 调用次数不变');
  eq([v29.gmRec.gets.length - v29Before.gmGet, v29.gmRec.sets.length - v29Before.gmSet].join(','), '0,0',
    'AC-FV-29 两次 refreshFabStateFn 的 GM_getValue / GM_setValue 调用 0 次');
  eq(v29.h.Scheduler.list().map((t) => t.id).sort().join(','), v29SchedIds,
    'AC-FV-29 调度任务 id 集合不变（无 /fab/i 任务）');
  eq(v29.gmRec.sets.filter((k) => /fab|visual|icon/i.test(k)).length, 0,
    'AC-FV-29 视觉层不写 GM 存储（boot 全程无 fab / visual / icon 键的 GM_setValue）');
  const v30 = fvCtx();
  const vCss30 = String((((v30.w.document.head.children || []).filter((n) => n && n.id === 'sgbh-ui-classes')[0]) || {}).textContent || '');
  eq(vMiss(['[data-sgbh-tabs-row]::-webkit-scrollbar{height:0}', '[data-sgbh-tabs-row]{scrollbar-width:none}'], vCss30), '',
    'AC-FV-30 U-M2 / U-M3 两条页签行规则文字串仍在样式块');
  eq(v30.root.style.boxSizing, 'border-box', 'AC-FV-30 U-P10 仍成立（root style.boxSizing=border-box）');
  ok(vCss30.indexOf('#sgbh-helper-root,#sgbh-helper-root *,#sgbh-helper-root *::before,#sgbh-helper-root *::after{box-sizing:border-box}') !== -1,
    'AC-FV-30 U-P11 仍成立（面板根与后代的 box-sizing 规则仍在）');
  eq(v30.runtime.panels.logBox.style.height, 'calc(72vh - 210px)', 'AC-FV-30 U-N4 仍成立（日志框高度不变）');
  eq(vAttrs.length, 183, 'AC-FV-30 D-10 三条口径仍成立（document 级去重属性名 183 枚）');
}

console.log('\n=== U-C2g: 当前数据卡 4 格文案模板（空态占位 + 有档案刷新） ===');
{
  // 单独起一个新 ctx（放在全套断言的最后，避免新增节点影响前面的计数类断言）：
  // ① 建节点时就写空态模板；② 无运行档案时 refreshLoginCacheView 写同一组空态；
  // ③ 有档案时写四项计数。此 ctx 的「刷新缓存」尚未被 refreshLoginCacheView 关过，
  //    所以可以点两次（关掉仅滚轮禁用，保持 canRefresh=true，避免第二次点击被 disabled 吞掉）。
  const eG = makeGameEnv();
  const cG = bootHelper(eG, null);
  cG.runtime.wheelOnlyLocked = false;
  const cellOf = (k) => findByAttr('data-sgbh-login-cache-' + k).pop();
  const txtOf = (k) => String(cellOf(k).textContent || '');
  const wrapG = findByAttr('data-sgbh-login-cache').pop();
  eq(txtOf('login'), '登录 未获取到', 'U-C2g 空态 login = 「登录 未获取到」（半角空格，无冒号）');
  eq(txtOf('rally'), '集结预设队伍 暂无', 'U-C2g 空态 rally = 「集结预设队伍 暂无」');
  eq(txtOf('treasure'), '宝藏 暂无', 'U-C2g 空态 treasure = 「宝藏 暂无」');
  eq(txtOf('map'), '地图登记 暂无', 'U-C2g 空态 map = 「地图登记 暂无」');
  eq(textsOf(wrapG && wrapG.children[0]).join('|'), '当前数据|数据诊断|刷新缓存',
    'U-C2g 卡片头部行 = 「当前数据」+「数据诊断」「刷新缓存」（无折叠按钮）');
  const btnG = findByAttr('data-sgbh-login-cache-refresh').pop();
  // ① 有档案：四项计数模板
  btnG.click();
  eq(txtOf('login'), '登录 ***', 'U-C2g 有档案 login = 「登录 {脱敏ID}」（900001 掩码为 ***）');
  ok(/^集结预设队伍 \d+ 个 · 更新于 \d{2}:\d{2}:\d{2}$/.test(txtOf('rally')),
    'U-C2g 有档案 rally = 「集结预设队伍 N 个 · 更新于 hh:mm:ss」', txtOf('rally'));
  ok(!/加星/.test(txtOf('rally')), 'U-C2g rally 行不再写「加星 N」（加星只由关注发起人子区呈现）', txtOf('rally'));
  ok(/^宝藏 已删除 \d+ · 已标记 \d+$/.test(txtOf('treasure')),
    'U-C2g 有档案 treasure = 「宝藏 已删除 n · 已标记 m」', txtOf('treasure'));
  ok(/^地图登记 \d+ 条$/.test(txtOf('map')), 'U-C2g 有档案 map = 「地图登记 n 条」', txtOf('map'));
  // ② 无运行档案：refreshLoginCacheView 的空态分支写回与占位同一组文案
  cG.runtime.currentProfileId = '';
  btnG.click();
  eq(txtOf('rally'), '集结预设队伍 暂无', 'U-C2g 无运行档案 rally 回到空态「集结预设队伍 暂无」');
  eq(txtOf('treasure'), '宝藏 暂无', 'U-C2g 无运行档案 treasure 回到空态「宝藏 暂无」');
  eq(txtOf('map'), '地图登记 暂无', 'U-C2g 无运行档案 map 回到空态「地图登记 暂无」');
}

console.log('\n----------------------------------------');
console.log('核心 UI 部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
