// warnSwallowed：被吞异常的留痕 WARN 与按站点节流
import { makeGameEnv, bootHelper } from './env.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

function boot() {
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  return { ctx, L: ctx.h.Logger, W: ctx.h.warnSwallowed };
}

function entriesOf(L, site) {
  return L.entries().filter((e) => e.tag === 'swallow/' + site);
}

function waitMs(ms) {
  const t = Date.now();
  while (Date.now() - t < ms) { }
}

console.log('\n=== W-A: 记录与节流 ===');
{
  const { L, W } = boot();
  W('w-test/boom', new TypeError('boom'));
  const list = entriesOf(L, 'w-test/boom');
  eq(list.length, 1, 'W-A1 记录一条 WARN');
  eq(list[0].level, 'WARN', 'W-A2 级别为 WARN');
  ok(/TypeError: boom/.test(list[0].fields.err || ''), 'W-A3 err 字段含 name + message', list[0].fields.err);

  W('w-test/boom', new TypeError('boom-again'));
  eq(entriesOf(L, 'w-test/boom').length, 1, 'W-A4 同站点 5s 内再次调用被节流');

  W('w-test/other', new Error('other'));
  eq(entriesOf(L, 'w-test/other').length, 1, 'W-A5 不同站点各自记录，不受其他站点节流影响');

  waitMs(3);
  W('w-test/quick', new Error('q1'), 1);
  waitMs(3);
  W('w-test/quick', new Error('q2'), 1);
  eq(entriesOf(L, 'w-test/quick').length, 2, 'W-A6 过了 gapMs 之后再次记录');
}

console.log('\n=== W-B: 非 Error 入参与不抛错 ===');
{
  const { L, W } = boot();
  let threw = false;
  try {
    W('w-test/str', 'plain-string');
    W('w-test/null', null);
    W('w-test/obj', { code: 7 });
  } catch (e) { threw = true; }
  ok(!threw, 'W-B1 入参为字符串 / null / 普通对象时不抛错');
  ok(/plain-string/.test(entriesOf(L, 'w-test/str')[0].fields.err || ''), 'W-B2 字符串入参原样记录', entriesOf(L, 'w-test/str')[0]);
  eq(entriesOf(L, 'w-test/null')[0].fields.err, 'null', 'W-B3 null 入参记为 null');
  ok(entriesOf(L, 'w-test/obj').length === 1, 'W-B4 普通对象入参也记录一条');
}

console.log('\n=== W-D: 启动时序守卫（无 head/documentElement / 加星卡未构建） ===');
{
  const baseCtx = bootHelper(makeGameEnv());
  const bootSwallow = baseCtx.h.Logger.entries().filter((e) => /^swallow\/(62-ui-session-map\/refreshFollowStarCard|60-ui-frame\/ensureSwitchCss|60-ui-frame\/ensureFallbackCss)$/.test(String(e.tag || '')));
  eq(bootSwallow.length, 0, 'W-D1 正常启动无 refreshFollowStarCard/ensureFallbackCss swallow', bootSwallow.map((x) => x.tag));
  const doc = baseCtx.w.document;
  doc.head = null;
  doc.documentElement = null;
  const ctx2 = bootHelper(makeGameEnv(), null, { document: doc });
  eq(ctx2.h.Logger.entries().filter((e) => e.tag === 'swallow/60-ui-frame/ensureSwitchCss' || e.tag === 'swallow/60-ui-frame/ensureFallbackCss').length, 0, 'W-D2 head/documentElement 为 null 的启动期不写 swallow（样式跳过待构建面板补注入）');
  eq(ctx2.h.Logger.entries().filter((e) => e.tag === 'swallow/62-ui-session-map/refreshFollowStarCard').length, 0, 'W-D3 早期刷新加星卡不写 swallow');
}

console.log('\n=== W-E: 探针属性 getter 抛 SyntaxError 不留痕，其它错误照旧 ===');
{
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const probe = (ctx.h.AntiqueProto && typeof ctx.h.AntiqueProto._antiqueNodeProbe === 'function') ? ctx.h.AntiqueProto._antiqueNodeProbe : null;
  ok(typeof probe === 'function', 'W-E0 导出 _antiqueNodeProbe');
  if (probe) {
    const bad = { get _data() { throw new SyntaxError('Unexpected end of JSON input'); } };
    probe(bad);
    eq(entriesOf(ctx.h.Logger, '30-antique-chat/antiqueNodeProbe').length, 0, 'W-E1 SyntaxError 视为非藏宝图节点，不写 swallow');
    const other = { get _data() { throw new TypeError('boom'); } };
    probe(other);
    eq(entriesOf(ctx.h.Logger, '30-antique-chat/antiqueNodeProbe').length, 1, 'W-E2 TypeError 仍留痕 1 条');
  }
}

console.log('\n=== W-C: 跨源 document 读取的 SecurityError 不留痕，其它错误照旧留痕 ===');
{
  const env = makeGameEnv();
  const ctx = bootHelper(env);
  const L = ctx.h.Logger;
  const FD = ctx.h.FrameDiscovery;
  const site = '20-discovery-identity/discover';
  // 跨源 iframe 的 contentWindow：读 document 抛错，其余字段可读（与真机同形）。
  function withCrossOriginFrame(err) {
    const thrower = { get document() { throw err; } };
    const fakeIframe = { get contentWindow() { return thrower; } };
    const doc = ctx.w.document;
    const orig = doc.querySelectorAll;
    doc.querySelectorAll = (sel) => (String(sel) === 'iframe' ? [fakeIframe] : orig(sel));
    return () => { doc.querySelectorAll = orig; };
  }
  // ① SecurityError 属预期探测噪音：不写 swallow 日志。
  let restore = withCrossOriginFrame(Object.assign(new Error('Blocked a frame from accessing a cross-origin frame'), { name: 'SecurityError' }));
  const disc1 = FD.discover();
  restore();
  ok(!!disc1 && Array.isArray(disc1.frames), 'W-C1 discover 正常返回（探测路径真的跑到了）');
  eq(entriesOf(L, site).length, 0, 'W-C2 SecurityError 不写 swallow/' + site);
  // ② 同一站点抛普通 Error 仍留痕（静默分支不吞掉别的错误）。
  restore = withCrossOriginFrame(new Error('non-security boom'));
  FD.discover();
  restore();
  eq(entriesOf(L, site).length, 1, 'W-C3 同一探测路径抛普通 Error 仍写一条 swallow/' + site);
  const firstHit = entriesOf(L, site)[0] || { fields: {} };
  ok(/non-security boom/.test(firstHit.fields.err || ''), 'W-C4 留痕带原始错误信息', firstHit.fields.err);
}

console.log('\n----------------------------------------');
console.log('异常留痕部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
