// 统一消息总线：同一 msgKey 多处登记只绑定一次；按登记顺序分派；认领即停；不认领不丢。
import { makeGameEnv, bootHelper } from './env.mjs';
import { clearCreated } from './harness.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

function boot() {
  clearCreated();
  const env = makeGameEnv();
  const handlers = {};
  let bindCount = 0;
  env.win.cc.MsgMgr.regMsgHandler = (k, cb) => { handlers[String(k)] = cb; bindCount++; };
  const ctx = bootHelper(env);
  return { env, ctx, B: ctx.h.MsgBus, handlers, bindCount: () => bindCount };
}

console.log('\n=== A: 同一 key 只绑定一次 ===');
{
  const a = boot();
  const calls = [];
  a.B.on(417, 'mod-1', () => { calls.push('m1'); return false; });
  a.B.on(417, 'mod-2', () => { calls.push('m2'); return false; });
  a.B.on(417, 'mod-3', () => { calls.push('m3'); return false; });
  eq(a.bindCount(), 1, 'A1 三处登记只向 MsgMgr 注册一次');
  eq(Object.keys(a.handlers).join(','), '417', 'A2 只绑定 417');
  a.handlers['417']('bytes');
  eq(calls.join(','), 'm1,m2,m3', 'A3 无人认领时按登记顺序全部询问');
  const st = a.B.state().filter((x) => String(x.msgKey) === '417')[0];
  eq((st.handlers || []).join(','), 'mod-1,mod-2,mod-3', 'A4 状态里记录三个登记者');
}

console.log('\n=== B: 认领即停 ===');
{
  const a = boot();
  const calls = [];
  a.B.on(417, 'first', () => { calls.push('first'); return false; });
  a.B.on(417, 'claimer', () => { calls.push('claimer'); return true; });
  a.B.on(417, 'after', () => { calls.push('after'); return false; });
  a.handlers['417']('bytes');
  eq(calls.join(','), 'first,claimer', 'B1 认领后不再调用后面的处理器');
}

console.log('\n=== C: 集结与营寨共用 417 互不覆盖 ===');
{
  const a = boot();
  const seen = [];
  // 模拟集结加入确认与营寨攻击两条业务
  a.B.on(417, 'rally.join-confirm', (b) => { if (a.ctx.runtime.rallyWait !== true) return false; seen.push('rally'); return true; });
  a.B.on(417, 'mobcamp.attack', () => { seen.push('mob'); return true; });
  a.ctx.runtime.rallyWait = false;
  a.handlers['417']('bytes');
  eq(seen.join(','), 'mob', 'C1 集结未等待时由营寨认领');
  seen.length = 0;
  a.ctx.runtime.rallyWait = true;
  a.handlers['417']('bytes');
  eq(seen.join(','), 'rally', 'C2 集结等待时由集结认领，营寨不再处理');
  eq(a.bindCount(), 1, 'C3 全程仍只绑定一次');
}

console.log('\n=== D: 无人认领不丢包 ===');
{
  const a = boot();
  let called = 0;
  a.B.on(417, 'idle-mod', () => { called++; return false; });
  a.handlers['417']('bytes');
  eq(called, 1, 'D1 回包仍被交给已登记模块');
  const logs = a.ctx.findLogs('msg/dispatch');
  ok(logs.length >= 1, 'D2 无人认领的回包也写 msg/dispatch 日志');
  eq((logs[logs.length - 1].fields || {}).claimedBy, '(none)', 'D3 日志标明无人认领');
}

console.log('\n=== E: 真实模块同时绑定 417 只注册一次 ===');
{
  const a = boot();
  const S = a.ctx.h.SearchSession;
  const M = a.ctx.h.MobCampProto;
  // 真实路径：集结侧绑定 + 营寨攻击侧绑定
  try { S._bindSetoutReply(a.env.win.cc.MsgMgr, a.env.win.sg); } catch (e0) { }
  try { M._ensureAttackReplyBound(); } catch (e1) { }
  eq(a.bindCount(), 1, 'E1 两个真实模块绑定同一 417，MsgMgr 只注册一次');
  const st = a.B.state().filter((x) => String(x.msgKey) === '417')[0];
  // 营寨攻击侧现在走 observe 通道（广播留痕不参与认领），所以「两个业务都收到」= handlers + observers。
  ok(!!st && ((st.handlers || []).length + (st.observers || []).length) >= 2, 'E2 总线里记录了两个业务入口（认领 + 观察）', st);
  eq((st.handlers || []).join(','), 'rally.join-confirm', 'E2b 认领侧只有集结加入');
  eq((st.observers || []).join(','), 'mobcamp.attack', 'E2c 营寨攻击侧改为观察者（不参与认领）');
}

console.log('\n=== F: 重复 on 同一 owner 不重复登记 ===');
{
  const a = boot();
  a.B.on(417, 'owner-a', () => false);
  a.B.on(417, 'owner-a', () => false);
  a.B.on(417, 'owner-a', () => false);
  const st = a.B.state().filter((x) => String(x.msgKey) === '417')[0];
  eq((st.handlers || []).join(','), 'owner-a', 'F1 同一 owner 只保留一个处理器');
}

console.log('\n=== G: 注销与替换留痕 ===');
{
  const a = boot();
  const calls = [];
  a.B.on(417, 'owner-a', () => { calls.push('a'); return false; });
  a.B.on(417, 'owner-b', () => { calls.push('b'); return false; });
  eq(a.B.off(417, 'owner-a'), true, 'G1 off 摘掉指定 owner');
  eq(a.B.off(417, 'owner-a'), false, 'G2 重复 off 返回 false');
  a.handlers['417']('bytes');
  eq(calls.join(','), 'b', 'G3 已注销的 owner 不再收包');
  const st = a.B.state().filter((x) => String(x.msgKey) === '417')[0];
  eq((st.handlers || []).join(','), 'owner-b', 'G4 状态里只剩未注销者');
  a.ctx.clearLogs();
  a.B.on(417, 'owner-b', () => false);
  ok(a.ctx.findLogs('msg/bind').some((l) => /replaced/.test(String(l.msg))), 'G5 同 owner 替换写日志（不再静默）');
  a.ctx.clearLogs();
  a.B.off(417, 'owner-b');
  ok(a.ctx.findLogs('msg/bind').some((l) => /removed/.test(String(l.msg))), 'G6 注销写日志');
}

console.log('\n=== H: MsgBus.on 返回值不被忽略（必须修-1）===');
{
  // 可控时钟：绑定失败按 10s 窗口节流重试，测试不能真等 10s。
  function makeClock(startMs) {
    let t = startMs;
    class FakeDate extends Date {
      constructor(...args) { if (args.length === 0) super(t); else super(...args); }
      static now() { return t; }
    }
    return { FakeDate, advance(ms) { t += ms; }, now() { return t; }, set(v) { t = v; } };
  }
  // ① regMsgHandler 缺失 → MsgBus.on 返回 false；营寨侧不得写 bound=true
  {
    clearCreated();
    const env = makeGameEnv();
    const clock = makeClock(Date.now());
    delete env.win.cc.MsgMgr.regMsgHandler;
    const ctx = bootHelper(env, null, { Date: clock.FakeDate });
    const M = ctx.h.MobCampProto;
    const B = ctx.h.MsgBus;
    ctx.clearLogs();
    eq(M._ensureAttackReplyBound(), false, 'H1 regMsgHandler 缺失 → 417 绑定返回 false');
    eq(M._attackMsgRt().bound, false, 'H1a 模块不记「已绑定」（bound=false）');
    eq(M._attackMsgRt().err, 'msgbus-observe-false', 'H1b 记录绑定错误 msgbus-observe-false');
    eq(M._attackMsgRt().via, '', 'H1c via 仍为空');
    ok(ctx.findLogs('mobcp/session-state').some((l) => l.level === 'warn' && /bind failed/.test(String(l.msg))),
      'H1d 绑定失败写 WARN');
    const bus417 = B.state().filter((x) => String(x.msgKey) === '417')[0];
    ok(!bus417 || !bus417.bound, 'H1e 总线侧也未绑定', bus417);
    // 未绑定不得被 mgrs 短路：窗口内仍然返回 false（不是假成功）
    eq(M._ensureAttackReplyBound(), false, 'H1f 未绑定时第二次 ensure 仍返回 false（不被短路成 true）');

    // 恢复 regMsgHandler 后，过窗口重试必须能真正绑上
    env.win.cc.MsgMgr.regMsgHandler = (k, cb) => { env.msgHandlers[String(k)] = cb; };
    clock.advance(11000);
    ctx.clearLogs();
    eq(M._ensureAttackReplyBound(), true, 'H2 恢复后重试绑定成功');
    eq(M._attackMsgRt().bound, true, 'H2a bound=true');
    eq(M._attackMsgRt().via, 'MsgBus.observe', 'H2b via=MsgBus.observe');
    eq(M._attackMsgRt().err, '', 'H2c 绑定成功后清掉 err');
    eq(typeof env.msgHandlers['417'], 'function', 'H2d MsgMgr 上真的有 417 处理器');
    ok(ctx.findLogs('mobcp/session-state').some((l) => /attack reply handler bind/.test(String(l.msg)) && l.fields && l.fields.bound === true),
      'H2e 写 bind 日志（bound=true）');
    eq(B.dispatch(417, 'bytes') !== null, true, 'H2f 绑定后能分发 417');
  }
  // ② regMsgHandler 抛错 → 同样按失败处理
  {
    clearCreated();
    const env = makeGameEnv();
    const clock = makeClock(Date.now());
    env.win.cc.MsgMgr.regMsgHandler = () => { throw new Error('reg-broken'); };
    const ctx = bootHelper(env, null, { Date: clock.FakeDate });
    const M = ctx.h.MobCampProto;
    const msgs = () => M._searchRtOf().msgs;
    eq(M._ensureReplyBound(), false, 'H3 regMsgHandler 抛错 → 314/316 绑定返回 false');
    eq(msgs().bindVia, '', 'H3a 未绑定：bindVia 保持空（假绑定不留痕）');
    eq(msgs().mgrs.length, 0, 'H3b 未绑定：mgrs 不记这台 MsgMgr');
    ok(String(msgs().bindErr || '').indexOf('msgbus-on-false') === 0, 'H3c bindErr 记 msgbus-on-false*（' + msgs().bindErr + '）');
    ok(ctx.findLogs('mobcp/search-info').some((l) => l.level === 'warn' && /bind failed/.test(String(l.msg))), 'H3d 绑定失败写 WARN');
    // 窗口内重试被节流（不刷日志），窗口过后能真正绑上
    eq(M._ensureReplyBound(), false, 'H4 窗口内重试仍失败（未被 mgrs 短路成 true）');
    env.win.cc.MsgMgr.regMsgHandler = (k, cb) => { env.msgHandlers[String(k)] = cb; };
    clock.advance(11000);
    eq(M._ensureReplyBound(), true, 'H5 恢复后重试绑定成功');
    eq(msgs().bindVia, 'MsgBus', 'H5a bindVia=MsgBus');
    eq(msgs().bindErr, '', 'H5b 成功后清掉 bindErr');
    eq(typeof env.msgHandlers['314'], 'function', 'H5c MsgMgr 上真的有 314 处理器');
    eq(typeof env.msgHandlers['316'], 'function', 'H5d MsgMgr 上真的有 316 处理器');
  }
  // ③ 集结侧（52d）同样核对返回值
  {
    clearCreated();
    const env = makeGameEnv();
    delete env.win.cc.MsgMgr.regMsgHandler;
    const ctx = bootHelper(env);
    const S = ctx.h.SearchSession;
    const r = S._bindSetoutReply(env.win.cc.MsgMgr, env.win.sg);
    eq(r, false, 'H6 集结侧绑定失败返回 false（不再假绑定成功）');
    eq(S._setoutReplyBoundOf(), null, 'H6a 集结侧绑定标记保持 null（没被写成「已绑定」）');
    ctx.clearLogs();
    env.win.cc.MsgMgr.regMsgHandler = (k, cb) => { env.msgHandlers[String(k)] = cb; };
    eq(S._bindSetoutReply(env.win.cc.MsgMgr, env.win.sg), true, 'H6b 恢复后重新绑定成功');
    const st = ctx.h.MsgBus.state().filter((x) => String(x.msgKey) === '417')[0];
    ok(!!st && (st.handlers || []).indexOf('rally.join-confirm') >= 0, 'H6c 417 认领侧登记了 rally.join-confirm');
  }
}

console.log('\n=== I: observe 观察者通道（必须修-3）===');
{
  // 观察者与认领者谁先绑定、谁认领，观察者都要跑（429 广播链不再依赖注册顺序）
  for (const observeFirst of [true, false]) {
    const a = boot();
    const seen = [];
    const tag = observeFirst ? '先绑观察者' : '后绑观察者';
    const observeFn = () => { seen.push('observe'); };
    const claimFn = () => { seen.push('claim'); return true; };
    if (observeFirst) {
      eq(a.B.observe(417, 'mod.observe', observeFn), true, 'I1[' + tag + '] observe 返回 true（已绑定）');
      a.B.on(417, 'mod.claim', claimFn);
    } else {
      a.B.on(417, 'mod.claim', claimFn);
      eq(a.B.observe(417, 'mod.observe', observeFn), true, 'I1[' + tag + '] observe 返回 true（已绑定）');
    }
    a.handlers['417']('bytes');
    eq(seen.join(','), 'observe,claim', 'I2[' + tag + '] 认领者挡住别人时观察者仍被调用');
    const st = a.B.state().filter((x) => String(x.msgKey) === '417')[0];
    eq((st.observers || []).join(','), 'mod.observe', 'I3[' + tag + '] state 里列出观察者');
    eq((st.handlers || []).join(','), 'mod.claim', 'I4[' + tag + '] 观察者不进认领列表');
  }
  // 观察者抛错不影响认领，且不刷屏
  {
    const a = boot();
    const seen = [];
    a.B.observe(417, 'mod.boom', () => { throw new Error('observe-boom'); });
    a.B.on(417, 'mod.claim', () => { seen.push('claim'); return true; });
    a.ctx.clearLogs();
    for (let i = 0; i < 50; i++) a.handlers['417']('bytes');
    eq(seen.length, 50, 'I5 观察者抛错不影响认领链（50 次都认领）');
    eq(a.ctx.findLogs('msg/handler-error').length, 1, 'I5b 观察者持续抛错只写 1 条 WARN（节流）');
    eq((a.ctx.findLogs('msg/handler-error')[0].fields || {}).owner, 'mod.boom', 'I5c 错误日志带 owner');
  }
  // off 同时摘掉观察者
  {
    const a = boot();
    const seen = [];
    a.B.observe(417, 'mod.observe', () => { seen.push('observe'); });
    eq(a.B.off(417, 'mod.observe'), true, 'I6 off 摘掉观察者');
    a.handlers['417']('bytes');
    eq(seen.length, 0, 'I6b 摘掉后不再收到回包');
    const st = a.B.state().filter((x) => String(x.msgKey) === '417')[0];
    eq((st.observers || []).length, 0, 'I6c state 里观察者已清空');
  }
  // 真实模块：营寨广播观察者在「集结侧先认领」时也照常收到
  {
    const a = boot();
    const M = a.ctx.h.MobCampProto;
    a.B.on(417, 'test.claimer', () => true);   // 先绑一个总认领的处理器
    M._ensureAttackReplyBound();               // 营寨侧后绑观察者
    a.env.state.nextReply = { setoutType: 11, code: 0 };
    a.ctx.clearLogs();
    a.handlers['417']('bytes');
    eq(a.ctx.findLogs('mobcp/army-setout-broadcast').length, 1, 'I7 别人先认领也挡不住营寨广播留痕（observe）');
  }
  {
    const a = boot();
    const M = a.ctx.h.MobCampProto;
    M._ensureAttackReplyBound();               // 营寨侧先绑观察者
    a.B.on(417, 'test.claimer', () => true);   // 后绑认领者
    a.env.state.nextReply = { setoutType: 11, code: 0 };
    a.ctx.clearLogs();
    a.handlers['417']('bytes');
    eq(a.ctx.findLogs('mobcp/army-setout-broadcast').length, 1, 'I8 营寨先绑时同样收到（结果与注册顺序无关）');
    eq(a.B.dispatch(417, 'bytes'), 'test.claimer', 'I8b claim 仍只在认领者匹配时发生');
  }
}

console.log('\n=== J: msg/dispatch 的 claimedBy 显示真实 owner（必须修-3b）===');
{
  function bootSearch() {
    clearCreated();
    const env = makeGameEnv();
    env.win.sg.PsMapNodeType.NEW_RES = 5;
    const ctx = bootHelper(env);
    return { env, ctx, M: ctx.h.MobCampProto, B: ctx.h.MsgBus };
  }
  {
    const a = bootSearch();
    const M = a.M;
    while (M._searchPending().length) M._attributePending();
    eq(M._ensureReplyBound(), true, 'J0 314/316 绑定成功');
    M._searchThrottleReset();
    eq(M._sendSearchRequest('camp', 7, 'J1-camp').ok, true, 'J0b 营寨请求发出');
    a.env.state.nextReply = { nodeId: { nodeId: 314777, nodeType: 6 }, x: 731, y: 156, metaId: '100507' };
    a.ctx.clearLogs();
    eq(a.B.dispatch(314, 'bytes'), 'mobcamp.search', 'J1 营寨搜索回包被 mobcamp.search 认领');
    const dl = a.ctx.findLogs('msg/dispatch').pop();
    eq((dl.fields || {}).claimedBy, 'mobcamp.search', 'J2 msg/dispatch 记真实 claimedBy=mobcamp.search（不再是 (none)）');
  }
  {
    // 孤儿回包（没有 pending）不认领：claimedBy 为空
    const a = bootSearch();
    const M = a.M;
    while (M._searchPending().length) M._attributePending();
    M._ensureReplyBound();
    a.env.state.nextReply = { nodeId: { nodeId: 314888, nodeType: 6 }, x: 731, y: 156 };
    a.ctx.clearLogs();
    eq(a.B.dispatch(314, 'bytes'), '', 'J3 孤儿搜索回包不被认领（claimedBy 空）');
    const dl = a.ctx.findLogs('msg/dispatch').pop();
    eq((dl.fields || {}).claimedBy, '(none)', 'J3b 日志如实记 (none)');
  }
  {
    // 316 搜索信息回包被 mobcamp.search-info 认领
    const a = bootSearch();
    a.M._ensureReplyBound();
    a.env.state.nextReply = { npcLevelLimit: 30, npcCanAttackLevel: 20 };
    a.ctx.clearLogs();
    eq(a.B.dispatch(316, 'bytes'), 'mobcamp.search-info', 'J4 316 回包被 mobcamp.search-info 认领');
  }
}

console.log('\n=== K: msg/handler-error WARN 节流（必须修-5）===');
{
  const a = boot();
  let calls = 0;
  a.B.on(417, 'mod.boom', () => { calls++; throw new Error('handler-boom'); });
  a.ctx.clearLogs();
  for (let i = 0; i < 200; i++) a.handlers['417']('bytes');
  eq(calls, 200, 'K1 抛错的处理器仍每包都被调用（节流只压日志）');
  const errs = a.ctx.findLogs('msg/handler-error');
  eq(errs.length, 1, 'K2 200 条持续抛错只产生 1 条 WARN（按 key+owner 节流）');
  eq((errs[0].fields || {}).msgKey, 417, 'K2b WARN 带 msgKey');
  eq((errs[0].fields || {}).owner, 'mod.boom', 'K2c WARN 带 owner');
  ok(Number(errs[0].fields.throttleMs) >= 3000 && Number(errs[0].fields.throttleMs) <= 5000, 'K2d WARN 记节流窗口 3–5s（' + errs[0].fields.throttleMs + '）');
  // 不同 owner 各自成桶
  a.B.on(417, 'mod.boom2', () => { throw new Error('handler-boom2'); });
  a.ctx.clearLogs();
  a.handlers['417']('bytes');
  eq(a.ctx.findLogs('msg/handler-error').length, 1, 'K3 另一个 owner 抛错单独记一条');
  eq((a.ctx.findLogs('msg/handler-error')[0].fields || {}).owner, 'mod.boom2', 'K3b 记的是新 owner');
}

console.log('\n=== L: mgrs 堆积到 6 台时不假报「已绑定」（返回 false）===');
{
  // 「已绑定」只能是这一台 MsgMgr 真的绑上了：mgrs 里堆了 6 台别的 MsgMgr 只说明试过很多次，
  // 不是「现在有处理器」（旧实现 `(mgrs||[]).length >= 6 → return true` 就是假报）。
  clearCreated();
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const M = ctx.h.MobCampProto;
  const junk = () => [1, 2, 3, 4, 5, 6].map((i) => ({ __junkMsgMgr: i }));
  // ① 314/316 搜索回包处理器
  const msgs = M._searchRtOf().msgs;
  msgs.mgrs = junk();
  msgs.bindVia = '';
  msgs.bindAt = 0;
  msgs.bindFailAt = 0;
  eq(M._ensureReplyBound(), false, 'L1 mgrs 已有 6 台 → _ensureReplyBound 返回 false（不假报已绑定）');
  eq(msgs.bindVia, '', 'L1b bindVia 仍为空（没有记成已绑定）');
  // ② 417 出征广播观察者
  const art = M._attackMsgRt();
  art.mgrs = junk();
  art.bound = false;
  art.at = 0;
  art.failAt = 0;
  eq(M._ensureAttackReplyBound(), false, 'L2 mgrs 已有 6 台 → _ensureAttackReplyBound 返回 false（不假报已绑定）');
  eq(art.bound, false, 'L2b bound 仍为 false');
  // ③ 335 节点详情处理器
  const nrt = M._nodeDetailRt();
  nrt.mgrs = junk();
  nrt.bound = false;
  nrt.at = 0;
  eq(M._ensureNodeDetailBound(), false, 'L3 mgrs 已有 6 台 → _ensureNodeDetailBound 返回 false（不假报已绑定）');
  eq(nrt.bound, false, 'L3b nodeDetailRt.bound 仍为 false');
  // ④ 清掉堆积后能真正绑上（不是把重试能力也一起关掉）
  msgs.mgrs = []; art.mgrs = []; nrt.mgrs = [];
  eq(M._ensureReplyBound(), true, 'L4 清掉堆积后真正绑上（314/316）');
  eq(msgs.bindVia, 'MsgBus', 'L4b bindVia=MsgBus');
  eq(M._ensureAttackReplyBound(), true, 'L5 清掉堆积后真正绑上（417 观察者）');
  eq(art.bound, true, 'L5b attack bound=true');
  eq(M._ensureNodeDetailBound(), true, 'L6 清掉堆积后真正绑上（335 节点详情）');
  eq(nrt.bound, true, 'L6b nodeDetail bound=true');
}

console.log('\n=== M: off 摘空 → unregMsgHandler + bound 复位（0.2.118 清理轮）===');
{
  clearCreated();
  const env = makeGameEnv();
  const unregs = [];
  const origUnreg = env.win.cc.MsgMgr.unregMsgHandler;
  env.win.cc.MsgMgr.unregMsgHandler = (k, cb, scope) => { unregs.push({ key: String(k), cb, scope }); return origUnreg(k, cb, scope); };
  const ctx = bootHelper(env);
  const B = ctx.h.MsgBus;
  const boundOf = () => {
    const st = B.state().filter((x) => String(x.msgKey) === '417')[0];
    return st ? st.bound : null;
  };
  const calls = [];
  // ① 摘空最后一个 handler → 调官方 unregMsgHandler 并复位 bound
  eq(B.on(417, 'm.only', () => { calls.push('only'); return false; }), true, 'M0 on 成功绑定');
  eq(env.msgListenerCount(417), 1, 'M1 on 后 MsgMgr 上有 1 条监听');
  eq(boundOf(), true, 'M2 state().bound=true');
  eq(B.off(417, 'm.only'), true, 'M3 off 摘掉唯一 handler');
  eq(unregs.length, 1, 'M4 off 摘空 → 调 unregMsgHandler 一次');
  eq(unregs[0].key, '417', 'M4b unregMsgHandler 收到 msgKey=417');
  eq(typeof unregs[0].cb, 'function', 'M4c unregMsgHandler 收到当初登记的那个回调引用');
  eq(unregs[0].scope, null, 'M4d scope 与登记时一致（null）');
  eq(env.msgListenerCount(417), 0, 'M5 MsgMgr 侧监听已移除');
  eq(boundOf(), false, 'M6 bound 复位为 false');
  if (typeof env.msgHandlers['417'] === 'function') env.msgHandlers['417']('bytes');
  eq(calls.join(','), '', 'M7 摘空后回包不再进入旧 handler（回包到不了已注销的闭包）');
  // ② 再 on 会重新向 MsgMgr 登记，派发恢复
  eq(B.on(417, 'm.again', () => { calls.push('again'); return true; }), true, 'M8 重新 on 返回 true');
  eq(env.msgListenerCount(417), 1, 'M8b MsgMgr 上重新有 1 条监听');
  eq(boundOf(), true, 'M9 bound 又变 true');
  eq(B.dispatch(417, 'bytes'), 'm.again', 'M10 重新登记后可派发（认领成功）');
  // ③ 还有别的 handler → 不注销
  unregs.length = 0;
  B.on(417, 'm.keep', () => false);
  eq(B.off(417, 'm.again'), true, 'M11 off 其中一个（还剩另一个 handler）');
  eq(unregs.length, 0, 'M12 仍有别的 handler → 不注销');
  eq(env.msgListenerCount(417), 1, 'M12b MsgMgr 监听仍在');
  eq(boundOf(), true, 'M12c bound 仍 true');
  // ④ 还有 observer → 不注销；observer 也摘掉才注销
  B.observe(417, 'm.obs', () => { });
  eq(B.off(417, 'm.keep'), true, 'M13 off 最后一个 handler（observer 仍在）');
  eq(unregs.length, 0, 'M14 仍有 observer → 不注销');
  eq(boundOf(), true, 'M14b bound 仍 true');
  eq(env.msgListenerCount(417), 1, 'M14c MsgMgr 监听仍在');
  eq(B.off(417, 'm.obs'), true, 'M15 off 最后一个 observer');
  eq(unregs.length, 1, 'M16 handler 与 observer 都摘空 → 注销');
  eq(boundOf(), false, 'M16b bound 复位为 false');
  eq(env.msgListenerCount(417), 0, 'M16c MsgMgr 监听清零');
  // ⑤ 没有 unregMsgHandler 的 MsgMgr：不抛异常、保持现状（监听留着、bound 不复位）
  {
    clearCreated();
    const env2 = makeGameEnv();
    delete env2.win.cc.MsgMgr.unregMsgHandler;
    const ctx2 = bootHelper(env2);
    const B2 = ctx2.h.MsgBus;
    const bound2 = () => {
      const st = B2.state().filter((x) => String(x.msgKey) === '417')[0];
      return st ? st.bound : null;
    };
    B2.on(417, 'n.x', () => false);
    eq(bound2(), true, 'M17 无 unregMsgHandler 时仍能绑定');
    let threw = '';
    try { eq(B2.off(417, 'n.x'), true, 'M18 无 unregMsgHandler 时 off 照常返回 true'); } catch (e) { threw = String(e && e.message || e); }
    eq(threw, '', 'M18b off 不抛异常（resolver 无 unregMsgHandler）');
    eq(bound2(), true, 'M19 无 unregMsgHandler 时保持现状：bound 不复位');
    eq(env2.msgListenerCount(417), 1, 'M19b MsgMgr 监听保留（与改动前一致）');
    B2.on(417, 'n.y', () => false);
    eq(env2.msgListenerCount(417), 1, 'M20 仍只 1 条监听（bound 未复位 → 不重复登记）');
  }
}

console.log('\n=== N: MsgMgr 桩按官方累加语义（regMsgHandler = Notifier.listen）===');
{
  // 官方 regMsgHandler 委托给 Notifier：累加登记（不是后注册覆盖先注册）、同 (scope, handler 源文本)
  // 去重、unregMsgHandler 按 key+handler 摘除、触发时依序调用全部监听且单个抛错不中断后续。
  clearCreated();
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  void ctx;
  const MM = env.win.cc.MsgMgr;
  // ① 同一 msgKey 两个不同来源的 handler 并存，两个都被调用
  const calls = [];
  MM.regMsgHandler(9001, () => { calls.push('a'); }, null);
  MM.regMsgHandler(9001, () => { calls.push('b'); }, null);
  eq(env.msgListenerCount(9001), 2, 'N1 两个不同 handler 累加登记（不互相覆盖）');
  env.msgHandlers['9001']('bytes');
  eq(calls.join(','), 'a,b', 'N2 触发时依序调用全部监听');
  // ② 同 scope + 同 handler 源文本重复注册被去重
  const mkDup = () => () => calls.push('dup');
  MM.regMsgHandler(9002, mkDup(), null);
  MM.regMsgHandler(9002, mkDup(), null);
  eq(env.msgListenerCount(9002), 1, 'N3 同 scope + 同 handler 源文本重复注册被去重');
  calls.length = 0;
  env.msgHandlers['9002']('bytes');
  eq(calls.join(','), 'dup', 'N3b 去重后只调用一次');
  MM.regMsgHandler(9002, mkDup(), { tag: 'other' });
  eq(env.msgListenerCount(9002), 2, 'N3c scope 参与去重键：scope 不同不合并');
  // ③ unreg 一个不影响另一个
  const keepCalls = [];
  const hKeep = () => keepCalls.push('keep');
  const hDrop = () => keepCalls.push('drop');
  MM.regMsgHandler(9003, hKeep, null);
  MM.regMsgHandler(9003, hDrop, null);
  eq(env.msgListenerCount(9003), 2, 'N4 同 key 两个监听并存');
  eq(MM.unregMsgHandler(9003, hDrop, null), 1, 'N5 unregMsgHandler 按 key+handler 摘掉一条（返回 1）');
  eq(env.msgListenerCount(9003), 1, 'N5b 另一个监听仍在（unreg 只摘指定的那条）');
  env.msgHandlers['9003']('bytes');
  eq(keepCalls.join(','), 'keep', 'N6 摘掉后只调用留下的那条');
  // ④ 某个监听抛错不影响后面的监听（官方 Notifier 吞异常继续）
  const order = [];
  MM.regMsgHandler(9004, () => { order.push('boom'); throw new Error('boom-1'); }, null);
  MM.regMsgHandler(9004, () => { order.push('after'); }, null);
  const r4 = env.msgHandlers['9004']('bytes');
  eq(order.join(','), 'boom,after', 'N7 前一个监听抛错不影响后面的监听（官方语义）');
  ok(/boom-1/.test(String(r4 && r4.err)), 'N7b 触发结果保留错误简述', r4);
  // ⑤ 旧「覆盖」模型下会丢的那条，现在两个都在：MsgBus 走 regMsgHandler 时仍只登记一次
  eq(env.msgListenerCount(9001), 2, 'N8 加完之后 9001 仍是 2 条（没被后一条覆盖）');
}

console.log('\n----------------------------------------');
console.log('消息总线部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
