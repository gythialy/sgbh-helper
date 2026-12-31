// 网络延时只读采样：不写游戏对象 / 不发包 / 未知文案 / 可信度 / 日志节流
import { makeGameEnv, bootHelper } from './env.mjs';
import { clearCreated, findByAttr } from './harness.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

function boot(opt) {
  clearCreated();
  const o = opt || {};
  const env = makeGameEnv();
  const win = env.win.cc;
  win.MsgMgr.netRttWindow = o.window || [];
  win.MsgMgr.getAvgNetRtt = () => {
    if (o.rttThrow) throw new Error('boom');
    if (o.rtt === undefined) return -1;
    return o.rtt;
  };
  win.CommonData.instance = Object.assign({}, win.CommonData.instance, {
    revHeartOffsetTime: (o.revOffset === undefined) ? 0 : o.revOffset,
    serverTimestamp: (o.serverTs === undefined) ? 1700000000000 : o.serverTs,
    c2sMsgOffsetTime: (o.c2s === undefined) ? 0 : o.c2s,
    serverCurrTime: 1700000000000
  });
  if (o.noMsgMgr) delete win.MsgMgr;
  const ctx = bootHelper(env);
  return { env, win, NL: ctx.h.NetLatency, ctx };
}

console.log('\n=== A: 只读与未知 ===');
{
  const a = boot({ window: [30, 50], rtt: 40, revOffset: 1500 });
  const before = a.win.MsgMgr.netRttWindow.join();
  const snap = a.NL.read();
  eq(a.win.MsgMgr.netRttWindow.join(), before, 'A1 读取前后 rtt 窗口不变');
  eq(snap.rttAvgMs, 40, 'A2 rttAvgMs=40');
  eq(snap.samples, 2, 'A3 samples=2');
  eq(snap.oneWayMs, 20, 'A4 oneWayMs=20');
  eq(snap.offsetUncMs, 20, 'A5 offsetUncMs=20');
  ok(snap.serverTimeAgeMs >= 1400 && snap.serverTimeAgeMs <= 1600, 'A6 serverTimeAgeMs ≈1500', snap.serverTimeAgeMs);
  eq(a.env.calls.sendMsg.length, 0, 'A7 不发任何包');
  const empty = boot({ window: [], rtt: -1 }).NL.read();
  eq(empty.rttAvgMs, null, 'A8 空窗口 → rttAvgMs=null');
  eq(empty.samples, 0, 'A9 空窗口 samples=0');
  eq(boot({ window: [1], rtt: NaN }).NL.read().rttAvgMs, null, 'A10 NaN → null');
  eq(boot({ window: [], rttThrow: true }).NL.read().via.indexOf('error:getAvgNetRtt') !== -1, true, 'A11 抛错时 via 记 error:getAvgNetRtt');
  eq(boot({ noMsgMgr: true, serverTs: 0 }).NL.read().via, 'none', 'A12 无 MsgMgr 且未同步服务器时间 → via=none');
  const noM = boot({ noMsgMgr: true }).NL.read();
  eq(noM.rttAvgMs, null, 'A12b 无 MsgMgr → rttAvgMs 未知');
  eq(noM.serverTimeAgeMs, 0, 'A12c 无 MsgMgr 但 CommonData 可用 → 服务器时刻仍可读');
  eq(boot({ serverTs: 0 }).NL.read().serverTimeAgeMs, null, 'A13 未同步服务器时间 → 年龄未知');
  eq(boot({ revOffset: 0 }).NL.read().serverTimeAgeMs, 0, 'A14 登录后 revHeartOffsetTime=0 合法（0 s 前）');
  const fb = boot({ window: [], rtt: -1, c2s: 30 }).NL.read();
  eq(fb.rttAvgMs, 60, 'A15 RTT 窗口为空时回退 c2sMsgOffsetTime：rttAvgMs=60');
  eq(fb.oneWayMs, 30, 'A15b 回退单程=30');
  eq(fb.offsetUncMs, 30, 'A15c 回退不确定度=30');
  ok(fb.via.indexOf('c2sMsgOffsetTime') !== -1, 'A15d via 带 c2sMsgOffsetTime 来源');
  const fb2 = boot({ window: [30, 50], rtt: 40, c2s: 30 }).NL.read();
  eq(fb2.rttAvgMs, 40, 'A16 RTT 窗口可用时不走回退');
  ok(fb2.via.indexOf('c2sMsgOffsetTime') === -1, 'A16b 可用时 via 不含 c2sMsgOffsetTime');
}

console.log('\n=== B: 可信度与文案 ===');
{
  const a = boot({});
  eq(a.NL.confidenceOf({ samples: 5, rttAvgMs: 100, serverTimeAgeMs: 1000 }), 'high', 'B1 高可信');
  eq(a.NL.confidenceOf({ samples: 2, rttAvgMs: 300, serverTimeAgeMs: 9000 }), 'medium', 'B2 中可信');
  eq(a.NL.confidenceOf({}), 'unknown', 'B3 全缺失 → unknown');
  const rows = a.NL.formatRows({}).join('\n');
  ok(/^延时\s+暂无/.test(rows), 'B4 未知文案显示「暂无」');
  ok(!/0 ms|-1(?!\d)|NaN|null|undefined/.test(rows), 'B5 未知文案不含 0 ms/-1/NaN/null/undefined');

  // NL-B6（R-21-5 / AC-61）：rowPairs 是 4 个 [标签, 值] 对；formatRows 改由它生成且逐字节不变。
  const pairs = (typeof a.NL.rowPairs === 'function') ? a.NL.rowPairs({}) : [];
  eq(pairs.length, 4, 'NL-B6a rowPairs({}).length === 4（导出缺失时为空数组 → 失败）');
  eq(pairs.map((p) => p[0]).join(','), '延时,单程估计,服务器时刻,数据来源', 'NL-B6b rowPairs 标签顺序固定');
  ok(pairs.every((p) => p.length === 2 && typeof p[1] === 'string'), 'NL-B6c 每个 pair 是 [标签, 值]');
  eq((pairs[0] || [])[1], '暂无', 'NL-B6d 未知值文案');
  eq(a.NL.formatRows({}).join('\n'),
    '延时            暂无\n'
    + '单程估计        暂无\n'
    + '服务器时刻      暂无\n'
    + '数据来源        未获取到',
    'NL-B6 formatRows({}) 输出与 rowPairs 新文案逐字节一致（补位到 16 显示列）');
  // NL-B7：服务器时刻行 = 时钟不确定度 ±RTT/2 + 心跳年龄（官方心跳周期 8s，年龄 0–8s 属正常，不是时钟误差）
  const rp = a.NL.rowPairs({ rttAvgMs: 160, samples: 4, oneWayMs: 80, offsetUncMs: 80, serverTimeAgeMs: 4126 });
  eq(rp[2][1], '± 80 ms（心跳 4.1 s 前）', 'NL-B7 服务器时刻行 = 误差 ±RTT/2 + 心跳年龄');
  eq(a.NL.rowPairs({ serverTimeAgeMs: 4126 })[2][1], '心跳 4.1 s 前', 'NL-B8 只有心跳年龄时显示心跳年龄');
  eq(a.NL.rowPairs({ offsetUncMs: 80 })[2][1], '± 80 ms', 'NL-B9 只有误差时显示误差');
  const snapR = a.NL.read();
  const pairsR = a.NL.rowPairs(snapR);
  eq(a.NL.formatRows(snapR).length, pairsR.length, 'NL-B6e formatRows 行数与 rowPairs 一致');
  ok(a.NL.formatRows(snapR).every((line, i) => {
    const pr = pairsR[i] || ['', ''];
    return line.indexOf(pr[0]) === 0 && line.slice(-pr[1].length) === pr[1];
  }), 'NL-B6f formatRows 每行 = 补位标签 + rowPairs 的值');
}

console.log('\n=== B2: 网络延时压缩成一行，并入「当前数据」卡（AC-21/22/48）===');
{
  const a = boot({ window: [30, 50], rtt: 40, revOffset: 1000 });
  const box = findByAttr('data-sgbh-net-latency')[0];
  ok(!!box, 'B2a 网络延时行存在');
  eq(findByAttr('data-sgbh-net-latency-card').length, 0, 'B2a2 不再单独成卡（无 data-sgbh-net-latency-card）');
  eq(findByAttr('data-sgbh-net-latency-off').length, 0, 'B2a3 无单独关闭说明节点（data-sgbh-net-latency-off 已删）');
  const txt = () => String((box && box.textContent) || '');
  a.ctx.h.UiPanel.refreshNetLatencyCard();
  ok(/^网络延时 40 ms（± 20 ms）/.test(txt()), 'B2b 默认开启 → 压缩文案含延时与不确定度', txt());
  ok(/心跳 1 s 前/.test(txt()), 'B2b2 含心跳年龄', txt());
  a.ctx.runtime.config.netLatency = Object.assign({ showInDebug: true, logChanges: false }, a.ctx.runtime.config.netLatency || {});
  a.ctx.runtime.config.netLatency.showInDebug = false;
  a.ctx.h.UiPanel.refreshNetLatencyCard();
  eq(txt(), '网络延时 已关闭（设置 → 网络延时）', 'B2c 关闭 → 同一行写关闭说明');
  a.ctx.runtime.config.netLatency.showInDebug = true;
  a.ctx.h.UiPanel.refreshNetLatencyCard();
  ok(/^网络延时 40 ms/.test(txt()), 'B2d 重新开启 → 恢复压缩文案', txt());
  const lgDetail = findByAttr('data-sgbh-login-cache-detail')[0];
  ok(!!lgDetail && box.parentNode === lgDetail, 'B2e 网络延时行挂在当前数据卡栅格内');
  const candPage = findByAttr('data-sgbh-tab-page').filter((p) => p.attrs['data-sgbh-tab-page'] === 'candidates')[0];
  const kids = (candPage && candPage.children) || [];
  eq(kids.filter((k) => k && k.attrs && k.attrs['data-sgbh-net-latency-card'] !== undefined).length, 0, 'B2e2 总览直接子节点里没有延时卡');
}

console.log('\n=== C: 开关与日志 ===');
{
  const a = boot({ window: [30, 50], rtt: 40, revOffset: 1000 });
  a.ctx.runtime.config.netLatency = { showInDebug: false, logChanges: false };
  eq(a.ctx.runtime.config.netLatency.showInDebug, false, 'C1 开关可关闭');
  eq(a.ctx.findLogs('net/latency').length, 0, 'C2 默认不写 net/latency 日志');
}

console.log('\n----------------------------------------');
console.log('网络延时部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
