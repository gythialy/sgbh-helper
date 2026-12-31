// 聊天 @ 盟友：独立开关 / @ 输入触发 / 复用游戏 ChatAtList / 登录同步 / 关闭卸载
import { makeGameEnv, bootHelper, sleep } from './env.mjs';
import { findByAttr, clearCreated } from './harness.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

function bootChatEnv(enabled) {
  clearCreated();
  const env = makeGameEnv();
  const opened = [];
  const viewFactory = { showView(name, arg) { opened.push({ name, channel: arg && arg.channel }); return { name }; } };
  env.win.cc.MainViewFactory = { instance: viewFactory };
  // 真机结构（analysis/decoded/chat_rich.js）：
  //   ui_chat_channel → UIChatChannel：频道消息列表（scrollView / _tableView），没有 content、没有 _showChannel；
  //   ui_chat_view    → UIChatView   ：输入视图（content EditBox / _showChannel / addAtMember /
  //                                    _setContentText / saveInput / onShowAtMemberList）。
  // 两者挂在同一个聊天根节点下，遍历顺序里 UIChatChannel 先出现。
  const content = { string: '@', node: null, focus() { }, blur() { } };
  const channelComp = { constructor: { name: 'UIChatChannel' }, scrollView: { node: null }, _tableView: null };
  const chatViewComp = {
    constructor: { name: 'UIChatView' }, content: content, _showChannel: '2',
    addAtMember() { }, _setContentText(t) { content.string = t; }, saveInput() { },
    onShowAtMemberList(e, t) { opened.push({ name: 'onShowAtMemberList', channel: this._showChannel, arg: t }); }
  };
  const channelNode = { name: 'ui_chat_channel', activeInHierarchy: true, children: [], _components: [channelComp], getAttribute() { return null; } };
  const editNode = { name: 'ui_chat_input', activeInHierarchy: true, children: [], _components: [], getAttribute() { return null; } };
  const chatViewNode = { name: 'ui_chat_view', activeInHierarchy: true, children: [editNode], _components: [chatViewComp], getAttribute() { return null; } };
  const chatRoot = { name: 'ui_chat_root', activeInHierarchy: true, children: [channelNode, chatViewNode], getAttribute() { return null; } };
  const sceneNode = { name: 'slg_worldmap', activeInHierarchy: true, children: [chatRoot], getAttribute() { return null; } };
  content.node = editNode;
  editNode.parent = chatViewNode;
  chatViewNode.parent = chatRoot;
  channelNode.parent = chatRoot;
  chatRoot.parent = sceneNode;
  chatViewComp.node = chatViewNode;
  env.win.cc.director = { getScene: () => sceneNode };
  const ctx = bootHelper(env, (w, h) => {
    const p = h.runtime.config.profiles['900001'];
    p.chatAt = { enabled: !!enabled };
    h.runtime.config.defaultProfile = p;
  });
  return { env, ctx, opened, channelComp, chatViewComp, content, sceneNode, channelNode, chatViewNode };
}

// 可控时钟：Date.now 走这里，用来跨过 800ms 打开节流而不真等。
function makeClock(startMs) {
  let t = startMs;
  class FakeDate extends Date {
    constructor(...args) { if (args.length === 0) super(t); else super(...args); }
    static now() { return t; }
  }
  return { FakeDate, advance(ms) { t += ms; }, set(ms) { t = ms; }, now() { return t; } };
}

// F 段专用：EditBox / UIChatView / UIChatChannel / IMEvent 都按真机形态建模。
//   ui_chat_channel → UIChatChannel：频道消息列表（scrollView / _tableView），**没有 content、
//                                     没有 _showChannel、没有 addAtMember**；
//   ui_chat_view    → UIChatView   ：输入视图（content EditBox / _showChannel / addAtMember /
//                                     _setContentText / saveInput / onShowAtMemberList /
//                                     _switchToKeyboardFromEmojiOrIdle）。
// 两者挂在同一个聊天根节点下，遍历顺序里 UIChatChannel 先出现（真机也是先有列表再有输入视图）。
function bootFullChatEnv(opts = {}) {
  clearCreated();
  const env = makeGameEnv();
  const calls = { focus: 0, blur: 0, show: [], register: [], unregister: [], addAtMember: [], setContent: [] };
  // 与真机 cc.EventTarget 一致：同一个 key 可以有多个回调，按注册顺序依次调用，this = 注册时的 target。
  const handlers = {};
  const bus = {
    register(key, cb, tgt) {
      calls.register.push({ key: String(key), tgt });
      (handlers[String(key)] = handlers[String(key)] || []).push({ cb, tgt });
      return bus;
    },
    unregister(key, cb) {
      calls.unregister.push({ key: String(key) });
      const list = handlers[String(key)] || [];
      const i = list.findIndex((x) => x.cb === cb);
      if (i >= 0) list.splice(i, 1);
      return bus;
    },
    listenerCount(key) { return (handlers[String(key)] || []).length; },
    emit(key, a, b) {
      // 快照：回调里注册/退订不影响本次派发（cc 的行为）。
      (handlers[String(key)] || []).slice().forEach((h) => h.cb.call(h.tgt, a, b));
    }
  };
  env.win.cc.IMEventMgr = bus;
  const label = { string: '' };
  const nativeInput = { selection: null, setSelectionRange(a, b) { this.selection = [a, b]; } };
  const editComp = {
    node: null, string: '', textLabel: label, _nativeInput: nativeInput,
    focus() { calls.focus++; },
    blur() { calls.blur++; },
    isFocused() { return false; }
  };
  const atListHolder = { node: null };
  // 官方 UIChatChannel：只有消息列表相关的字段，没有 content / _showChannel。
  const channelComp = { constructor: { name: 'UIChatChannel' }, scrollView: { node: null }, _tableView: null, _chatItems: [] };
  const channelNode = { name: 'ui_chat_channel', activeInHierarchy: true, children: [], _components: [channelComp], getAttribute() { return null; } };
  const editNode = { name: 'ui_chat_input', activeInHierarchy: true, children: [], _components: [], getAttribute() { return null; } };
  const chatView = {
    constructor: { name: 'UIChatView' }, content: editComp, _showChannel: opts.channel === undefined ? '2' : opts.channel,
    atUserIds: [], atAll: false, node: null,
    onShowAtMemberList(e, t) {
      calls.show.push({ channel: t });
      // 真机 showView 会实例化 ChatAtList 节点；测试里按需生成，供「关闭」检测。
      if (opts.instantiateList !== false && !atListHolder.node) {
        atListHolder.node = { name: opts.listName || 'ChatAtList', activeInHierarchy: true, children: [], _components: [], parent: null };
        sceneNode.children.push(atListHolder.node);
      }
    },
    // opts.labelSync === false 模拟「官方 _setContentText 只改 string、不碰 textLabel」的变体。
    _setContentText(t) { calls.setContent.push(t); editComp.string = t; if (opts.labelSync !== false) label.string = t; },
    saveInput() { calls.saveInput = (calls.saveInput || 0) + 1; this.previousText = editComp.string; },
    // 官方切回键盘的入口（UIChatView._switchToKeyboardFromEmojiOrIdle）：存在只是为了对齐真机结构。
    _switchToKeyboardFromEmojiOrIdle() { calls.switchToKeyboard = (calls.switchToKeyboard || 0) + 1; this.content.focus(); },
    // 与官方 addAtMember 同形：把名字追加到现有文本后面（@ 已在文本里），
    // 并补 atUserIds / saveInput / recalculateHeight 这些副作用。
    addAtMember(users, atAll) {
      calls.addAtMember.push({ users, atAll });
      if (atAll) { this.atAll = true; }
      let add = '';
      (users || []).forEach((u) => {
        if (!this.atUserIds.some((x) => x.userId === u.userId)) this.atUserIds.push(u);
        add += (u && u.userName ? u.userName : '') + ' ';
      });
      this._setContentText(this.content.string + add);
      this.saveInput();
      if (this._expandableEditBox && typeof this._expandableEditBox.recalculateHeight === 'function') this._expandableEditBox.recalculateHeight();
    }
  };
  chatView._expandableEditBox = { height: 0, recalculateHeight() { this.height++; (calls.recalc = (calls.recalc || 0)); calls.recalc++; } };
  // 真机里 UIChatView 是 EditBox 的祖先节点：atHandlerOwnerOf 沿 parent 链才能找到官方处理器。
  if (opts.officialRestore) chatView.onInputBoxTouchEnd = function () { calls.official = (calls.official || 0) + 1; };
  const chatViewNode = { name: 'ui_chat_view', activeInHierarchy: true, children: [editNode], _components: [chatView], getAttribute() { return null; } };
  const chatRootNode = { name: 'ui_chat_root', activeInHierarchy: true, children: [channelNode, chatViewNode], getAttribute() { return null; } };
  const sceneNode = { name: 'slg_worldmap', activeInHierarchy: true, children: [chatRootNode], getAttribute() { return null; } };
  editComp.node = editNode;
  editNode.parent = chatViewNode;
  chatViewNode.parent = chatRootNode;
  channelNode.parent = chatRootNode;
  chatRootNode.parent = sceneNode;
  chatView.node = chatViewNode;
  env.win.cc.director = { getScene: () => sceneNode };
  // 官方先开路径（真机常态）：玩家敲 @ 时 UIChatView.onEditboxTextChanged 自己 t.blur() +
  // emit(ShowAllianceAtMemberList) → showView('ChatAtList')。进到我们这里时列表节点已经在场景里、
  // 输入框已经失焦、@ 已在输入框里 —— 用 opts.preOpenList 复现这个起始状态。
  if (opts.preOpenList) {
    editComp.string = opts.officialText === undefined ? '@' : String(opts.officialText);
    editComp.blur();
    atListHolder.node = { name: opts.listName || 'ChatAtList', activeInHierarchy: true, children: [], _components: [], parent: sceneNode };
    sceneNode.children.push(atListHolder.node);
  }
  const clock = makeClock(1700000000000);
  const ctx = bootHelper(env, (w, h) => {
    const p = h.runtime.config.profiles['900001'];
    p.chatAt = { enabled: true };
    h.runtime.config.defaultProfile = p;
    h.runtime.discovered.logicWin = env.win;
  }, { Date: clock.FakeDate });
  // 真机 UIChatView.onLoad 也订阅同一个事件去回填（这是双写的根因），桩必须照做，
  // 否则「我们又订阅一次」根本不可见。
  if (opts.officialSubscribed !== false) {
    bus.register('AddAllianceAtMember', function (users, atAll) { chatView.addAtMember(users, atAll); }, chatView);
  }
  const CAP = ctx.w.__sgbhHelper.ChatAtProto;
  return {
    env, ctx, CAP, calls, bus, handlers, editComp, label, channelComp, chatView, atListHolder, nativeInput,
    sceneNode, chatRootNode, chatViewNode, channelNode, editNode, clock
  };
}

console.log('\n=== A: 设置页独立开关 ===');
{
  const { env, ctx } = bootChatEnv(false);
  const h = ctx.h, runtime = ctx.runtime;
  const sel = findByAttr('data-sgbh-profile-select')[0];
  sel.value = '900001';
  h.UiPanel.refreshSettingsControls();
  const card = findByAttr('data-sgbh-chat-at-card')[0];
  ok(!!card, 'A1 设置页有「聊天」卡');
  const chk = findByAttr('data-sgbh-chat-at-enabled')[0];
  ok(!!chk, 'A2 有「聊天 @ 盟友」开关');
  eq(chk.checked, false, 'A3 默认关闭');
  chk.checked = true; chk.dispatch('change');
  eq(runtime.config.profiles['900001'].chatAt.enabled, true, 'A4 打开开关写 chatAt.enabled=true');
  eq(!!ctx.w.__sgbhHelper.ChatAtProto.state().installed, true, 'A5 打开后立即安装 @ 监听');
  chk.checked = false; chk.dispatch('change');
  eq(runtime.config.profiles['900001'].chatAt.enabled, false, 'A6 关闭开关写 false');
  eq(ctx.w.__sgbhHelper.ChatAtProto.state().installed, false, 'A7 关闭后卸载监听');
}

console.log('\n=== B: 输入 @ 打开游戏 ChatAtList ===');
{
  const { ctx, opened, chatViewComp, channelComp } = bootChatEnv(true);
  const CAP = ctx.w.__sgbhHelper.ChatAtProto;
  eq(CAP._enabled(), true, 'B1 开关开启');
  const res = CAP._openAtList('unit-test');
  eq(res.opened, true, 'B2 打开成功');
  // 官方处理器属于 UIChatView（chat_rich.js: onShowAtMemberList → showView('ChatAtList')），不是 UIChatChannel。
  eq(res.via, 'UIChatView.onShowAtMemberList', 'B3 复用游戏 UIChatView.onShowAtMemberList（官方打开点）');
  eq(res.channel, '2', 'B4 使用当前频道（同盟频道）');
  ok(opened.some((o) => o.name === 'onShowAtMemberList'), 'B5 实际触发 @ 成员列表');
  // 真机修复：UIChatChannel 是频道消息列表组件（无 content / 无 _showChannel），
  // 只有 UIChatView 才是带输入框的聊天视图 —— 定位必须落在 UIChatView 上。
  const comp = CAP._chatChannelComponentOf();
  eq(comp === chatViewComp, true, 'B6 能定位到 UIChatView 组件（输入视图，不是 UIChatChannel 消息列表）');
  ok(comp !== channelComp, 'B7 定位结果不是 UIChatChannel（无 content 的列表组件被跳过）');
  eq(CAP.state().compName, 'UIChatView', 'B8 状态里记下视图组件名 UIChatView');
  eq(CAP.state().editBox, 'EditBox', 'B9 状态里记下输入框组件为 EditBox（不是 no-editbox-comp）');
  ok(!!channelComp, 'B10 场景里确实同时存在 UIChatChannel（对照）');
}

console.log('\n=== C: @ 键监听 / 节流 / 关闭不触发 ===');
{
  const { ctx, opened } = bootChatEnv(true);
  const CAP = ctx.w.__sgbhHelper.ChatAtProto;
  // 模拟捕获阶段监听：通过 window keydown 监听器无法直接取到；直接调用内部入口验证节流逻辑
  const r1 = CAP._openAtList('key:@');
  const r2 = CAP._openAtList('key:@');
  eq(r1.opened, true, 'C1 第一次打开');
  eq(r2.err, 'throttled', 'C2 800ms 内第二次被节流');
  const { ctx: ctx2, opened: opened2 } = bootChatEnv(false);
  const CAP2 = ctx2.w.__sgbhHelper.ChatAtProto;
  const r3 = CAP2._openAtList('key:@');
  eq(r3.err, 'disabled', 'C3 开关关闭时不打开');
  eq(opened2.length, 0, 'C4 关闭时没有调用游戏列表');
}

console.log('\n=== E: helper 面板输入框不触发 ===');
{
  const { ctx } = bootChatEnv(true);
  ctx.h.UiPanel.openPanel();
  const CAP = ctx.w.__sgbhHelper.ChatAtProto;
  const root = ctx.runtime.panels && ctx.runtime.panels.root;
  const inPanel = { tagName: 'INPUT' };
  ok(!!root, 'E0 面板打开后有 root');
  if (root) root.contains = (n) => n === inPanel;
  // 通过公开入口验证门控：面板内输入框应被排除；面板外输入框照常。
  const resIn = CAP._shouldHandleAt({ key: '@', target: inPanel });
  eq(resIn, false, 'E1 面板内输入框的 @ 不处理');
  const outside = { tagName: 'INPUT' };
  const resOut = CAP._shouldHandleAt({ key: '@', target: outside });
  eq(resOut, true, 'E2 面板外聊天输入框的 @ 仍处理');
}


{
  const { ctx } = bootChatEnv(false);
  const CAP = ctx.w.__sgbhHelper.ChatAtProto;
  CAP.syncWithConfig('login-unlock');
  eq(CAP.state().installed, false, 'D1 关闭时同步保持未安装');
  ctx.runtime.config.profiles['900001'].chatAt = { enabled: true };
  CAP.syncWithConfig('login-unlock');
  eq(CAP.state().installed, true, 'D2 开启时同步安装');
  eq(/keydown/.test(String(CAP.state().via)), true, 'D3 安装方式为 keydown 捕获监听');
}

console.log('\n=== F: 写 @ / 订阅回填 / 还焦点 ===');
{
  const { CAP, calls, bus, editComp, label, chatView, nativeInput } = bootFullChatEnv();
  editComp.string = '';
  label.string = '';
  const r = CAP._openAtList('unit-test');
  eq(r.opened, true, 'F1 列表打开');
  eq(editComp.string, '@', 'F2 打开列表前 @ 已写入输入框');
  eq(label.string, '@', 'F3 textLabel 同步为 @');
  eq(calls.setContent[calls.setContent.length - 1], '@', 'F4 走官方 _setContentText 写文本');
  eq(r.atResult.indexOf('written'), 0, 'F5 日志字段 at 记为 written');
  eq(r.subResult, 'IMEvent.register(AddAllianceAtMember)', 'F6 已订阅 AddAllianceAtMember');
  ok(calls.register.some((x) => x.key === 'AddAllianceAtMember'), 'F7 事件总线上有订阅记录');

  // 点选成员：官方 UIChatView 的订阅负责回填，我们不能再写一遍（否则 "@张三 张三 "）。
  eq(calls.addAtMember.length, 0, 'F8 点选前官方订阅未触发');
  bus.emit('AddAllianceAtMember', [{ userId: 1, userName: '张三' }], false);
  eq(calls.addAtMember.length, 1, 'F9 点选后官方 addAtMember 只被调用一次');
  eq(calls.addAtMember[0].users[0].userName, '张三', 'F10 回填参数是 atUsers 列表');
  eq(editComp.string, '@张三 ', 'F11 输入框严格等于 "@张三 "（不双写）');
  eq(label.string, '@张三 ', 'F12 textLabel 与输入框一致');
  ok(calls.focus >= 1, 'F13 回填后重新 focus 输入框');
  ok(!!nativeInput.selection && nativeInput.selection[0] === editComp.string.length, 'F14 光标移到末尾');
  eq(CAP.state().lastFocus.indexOf('EditBox.focus') === 0, true, 'F15 状态里记录聚焦结果');
  eq(chatView.atUserIds.length, 1, 'F16 官方副作用 atUserIds 由官方订阅完成（不重复）');
  eq(chatView.previousText, '@张三 ', 'F17 官方副作用 saveInput 由官方订阅完成');

}

{
  // 取消关闭：不点任何成员，列表节点消失后 tick 也应还焦点（否则输入框点不动）。
  const { CAP, calls, atListHolder, sceneNode, editComp } = bootFullChatEnv();
  editComp.string = '';
  CAP._openAtList('unit-test');
  ok(!!atListHolder.node, 'F13 列表已实例化');
  const before = calls.focus;
  const idx = sceneNode.children.indexOf(atListHolder.node);
  if (idx >= 0) sceneNode.children.splice(idx, 1);
  atListHolder.node = null;
  const tick = CAP._tickAtWatch();
  eq(tick, 'closed', 'F14 列表节点消失后判定为关闭');
  ok(calls.focus > before, 'F15 取消关闭后也恢复聚焦');
}

{
  const { CAP, editComp } = bootFullChatEnv();
  editComp.string = 'hi';
  const r = CAP._openAtList('unit-test');
  eq(editComp.string, 'hi@', 'F16 已有文本时 @ 追加在末尾');
  eq(r.atResult.indexOf('written'), 0, 'F17 日志字段 at 记为 written');
}

{
  // 没有事件总线时也要能兜底：自己拼 @名字 并聚焦。
  const env2 = bootFullChatEnv();
  delete env2.env.win.cc.IMEventMgr;
  env2.editComp.string = '';
  const r2 = env2.CAP._openAtList('unit-test');
  eq(r2.subResult, 'failed:no-event-bus', 'F18 无事件总线时记录失败原因');
  env2.CAP._onAtResult([{ userId: 2, userName: '李四' }], false);
  eq(env2.editComp.string, '@李四 ', 'F19 兜底拼接 @名字 写回输入框');
  ok(env2.calls.focus >= 1, 'F20 兜底路径也聚焦');
}

{
  // 频道不匹配：不打开、不写 @。枚举缺失时代码故意放行，所以这里必须注入真实枚举。
  const { CAP, calls, editComp, env } = bootFullChatEnv({ channel: '1' });
  env.win.cc.emChatChannel = { Private: 1, Guild: 2, AllianceLeadership: 3, AllianceGroup: 4, GVGAlliance: 5 };
  const r = CAP._openAtList('unit-test');
  eq(r.err, 'channel-not-alliance', 'F21 非同盟频道不打开');
  eq(editComp.string, '', 'F22 非同盟频道不写 @');
  eq(calls.show.length, 0, 'F23 非同盟频道不调官方打开点');
}

console.log('\n=== F2: 官方先开列表（onEditboxTextChanged 自己 blur）→ 接管订阅/watcher/还焦点 ===');
{
  // 真机常态：玩家敲 @ → 官方 t.blur() + emit(ShowAllianceAtMemberList) → showView('ChatAtList')，
  // 我们的 keydown 是 setTimeout(0) 才跑的，看到列表已经在场景里。此时必须「接管」而不是跳过，
  // 否则官方 addAtMember 不调 focus，选中后输入框一直保持 blur（玩家看到的就是不可用）。
  const { CAP, calls, bus, editComp, label, atListHolder, sceneNode } = bootFullChatEnv({ preOpenList: true });
  eq(calls.blur, 1, 'F24 起始：官方已 blur 过一次');
  eq(editComp.string, '@', 'F25 起始：@ 由玩家自己敲进输入框');
  ok(!!atListHolder.node, 'F26 起始：ChatAtList 节点已由官方 showView 实例化');
  const showBefore = calls.show.length;
  const setBefore = calls.setContent.length;
  const r = CAP._openAtList('key:@');
  eq(r.opened, true, 'F27 接管已有列表记为已打开');
  eq(r.attached, true, 'F28 走「接管已有列表」分支');
  eq(r.via, 'existing-list-attach', 'F29 via=existing-list-attach');
  eq(r.err, '', 'F30 接管不报错');
  eq(calls.blur, 1, 'F31 接管不再 blur（blur 次数不变）');
  eq(calls.setContent.length, setBefore, 'F32 接管不写输入内容（不重复写 @）');
  eq(editComp.string, '@', 'F33 输入框仍是单个 @');
  eq(calls.show.length, showBefore, 'F34 接管不调 onShowAtMemberList（列表已经在）');
  eq(sceneNode.children.filter((n) => /ChatAtList/.test(n.name)).length, 1, 'F35 场景里只有一个 ChatAtList');
  eq(CAP.state().subscribed, true, 'F36 已订阅 AddAllianceAtMember');
  eq(CAP.state().watching, true, 'F37 watcher 已启动');
  eq(bus.listenerCount('AddAllianceAtMember'), 2, 'F38 总线上只有官方 + 我们各一条订阅（不重复）');
  const atLog = CAP.state().lastWrite;
  eq(atLog, 'skipped:official-first', 'F39 状态记录：本轮没有自己写 @');

  // 点选成员：官方 addAtMember 写一次文本，我们只负责把焦点还回去。
  const focusBefore = calls.focus;
  bus.emit('AddAllianceAtMember', [{ userId: 1, userName: '张三' }], false);
  eq(calls.addAtMember.length, 1, 'F40 官方 addAtMember 只被调用一次');
  eq(editComp.string, '@张三 ', 'F41 文本严格等于 "@张三 "（官方写一次，我们不双写）');
  eq(label.string, '@张三 ', 'F42 textLabel 与输入框一致');
  ok(calls.focus > focusBefore, 'F43 选中后重新 focus 输入框（输入框恢复可用）');
  eq(CAP.state().lastFocus.indexOf('EditBox.focus') === 0, true, 'F44 状态里记录聚焦结果');
  eq(CAP.state().watching, true, 'F45 列表节点仍在 → watcher 不早停');

  // 列表真正关掉（节点消失）：退订 + 停表 + 再还一次焦点。
  const focusBeforeClose = calls.focus;
  const idx = sceneNode.children.indexOf(atListHolder.node);
  sceneNode.children.splice(idx, 1);
  atListHolder.node = null;
  eq(CAP._tickAtWatch(), 'closed', 'F46 列表节点消失 → 判定关闭');
  ok(calls.focus > focusBeforeClose, 'F47 关闭后再还一次焦点');
  eq(CAP.state().subscribed, false, 'F48 关闭后退订');
  eq(CAP.state().watching, false, 'F49 关闭后 watcher 停');
}

{
  // 官方先开 + 直接取消（不选任何成员）：列表节点消失后也要还焦点。
  const { CAP, calls, atListHolder, sceneNode } = bootFullChatEnv({ preOpenList: true });
  const r = CAP._openAtList('key:@');
  eq(r.attached, true, 'F50 官方先开 → 接管成功');
  const before = calls.focus;
  const idx = sceneNode.children.indexOf(atListHolder.node);
  sceneNode.children.splice(idx, 1);
  atListHolder.node = null;
  eq(CAP._tickAtWatch(), 'closed', 'F51 取消关闭判定为 closed');
  ok(calls.focus > before, 'F52 取消关闭也还焦点（否则输入框点不动）');
  eq(CAP.state().subscribed, false, 'F53 取消关闭后退订');
  eq(CAP.state().watching, false, 'F54 取消关闭后 watcher 停');
}

console.log('\n=== G: 点选后 watcher 不早停 / 订阅不残留 ===');
{
  // 列表仍开着（节点还在）时点选：不能再被判 list-already-open，也不能留下订阅。
  const { CAP, calls, bus, atListHolder, sceneNode, clock } = bootFullChatEnv();
  CAP._openAtList('unit-test');
  ok(!!atListHolder.node, 'G1 列表已实例化');
  bus.emit('AddAllianceAtMember', [{ userId: 1, userName: '张三' }], false);
  eq(CAP.state().watching, true, 'G2 点选后列表仍在 → watcher 继续跑（不早停）');
  eq(CAP.state().subscribed, true, 'G3 列表仍在 → 订阅保持');
  clock.advance(2000);
  const again = CAP._openAtList('key:@');
  eq(again.err, 'list-already-open', 'G4 列表确实还开着时第二次 @ 被跳过');
  eq(sceneNode.children.filter((n) => /ChatAtList/.test(n.name)).length, 1, 'G5 不会出现第二个列表');

  // 真正的关闭：节点消失 → watcher 停、订阅退、焦点还。
  const before = calls.focus;
  const idx = sceneNode.children.indexOf(atListHolder.node);
  if (idx >= 0) sceneNode.children.splice(idx, 1);
  atListHolder.node = null;
  eq(CAP._tickAtWatch(), 'closed', 'G6 节点消失后判定关闭');
  eq(CAP.state().watching, false, 'G7 关闭后 watcher 已停');
  eq(CAP.state().subscribed, false, 'G8 关闭后已退订（不残留到 uninstall）');
  ok(calls.focus > before, 'G9 关闭后还焦点');
  eq(calls.unregister.some((x) => x.key === 'AddAllianceAtMember'), true, 'G10 退订走的是同一个事件键');

  // 关闭之后再 @ 能重新打开（不会因为残留节点被永久拦住）。
  clock.advance(2000);
  const reopen = CAP._openAtList('key:@');
  eq(reopen.opened, true, 'G11 关闭后可以重新打开');
}

console.log('\n=== G2: 官方先开路径的回归（已有会话仍跳过 / 订阅不重复） ===');
{
  const { CAP, bus, calls, atListHolder, sceneNode, clock } = bootFullChatEnv({ preOpenList: true });
  const first = CAP._openAtList('key:@');
  eq(first.attached, true, 'G12 首次：官方先开 → 接管');
  eq(bus.listenerCount('AddAllianceAtMember'), 2, 'G13 订阅只有官方 + 我们各一条');
  clock.advance(2000); // 跨过 800ms 打开节流
  const regBefore = calls.register.length;
  const second = CAP._openAtList('key:@');
  eq(second.err, 'list-already-open', 'G14 我们已有活动会话 → 再次触发仍 list-already-open（防重复）');
  eq(second.opened, false, 'G15 跳过时记 opened=false');
  eq(second.attached, false, 'G16 跳过时不重新接管');
  eq(bus.listenerCount('AddAllianceAtMember'), 2, 'G17 重复触发不新增订阅');
  eq(calls.register.length, regBefore, 'G18 重复触发没有新的 register 调用');
  eq(CAP.state().watching, true, 'G19 watcher 仍在跑（没有被跳过一次打乱）');
  eq(CAP.state().subscribed, true, 'G20 订阅仍保持');
  eq(sceneNode.children.filter((n) => /ChatAtList/.test(n.name)).length, 1, 'G21 不会出现第二个列表');
  ok(!!atListHolder.node, 'G22 列表节点没有被替换');

  // 收尾：节点消失仍能正常关闭。
  const idx = sceneNode.children.indexOf(atListHolder.node);
  sceneNode.children.splice(idx, 1);
  atListHolder.node = null;
  eq(CAP._tickAtWatch(), 'closed', 'G23 接管后的会话照常按节点消失关闭');
  eq(bus.listenerCount('AddAllianceAtMember'), 1, 'G24 关闭后只剩官方那条订阅');
}

console.log('\n=== H: 订阅带 owner（this 正确） ===');
{
  const { CAP, calls, bus, handlers } = bootFullChatEnv();
  CAP._subscribeAtResult();
  const reg = calls.register.filter((x) => x.key === 'AddAllianceAtMember');
  const mine = reg[reg.length - 1];
  ok(!!mine.tgt, 'H1 订阅时传了 owner（不是 undefined）');
  eq(mine.tgt && mine.tgt.atBusCb ? 'state' : String(mine.tgt && mine.tgt.constructor), 'state', 'H2 owner 是 @ 模块自己的状态对象');
  // 真 EventTarget 语义：回调里的 this 就是注册时传的 owner。
  let seenThis = null;
  const list = handlers['AddAllianceAtMember'] || [];
  const entry = list.find((x) => x.tgt === mine.tgt);
  ok(!!entry, 'H3 总线上能找到我们注册的那一条');
  const origCb = entry.cb;
  entry.cb = function (...args) { seenThis = this; return origCb.apply(this, args); };
  bus.emit('AddAllianceAtMember', [{ userId: 3, userName: '王五' }], false);
  eq(seenThis === mine.tgt, true, 'H4 回调收到的 this 就是注册时的 owner');
  entry.cb = origCb;
}

console.log('\n=== I: textLabel 同步（官方只改 string 的变体） ===');
{
  const { CAP, editComp, label } = bootFullChatEnv({ labelSync: false });
  editComp.string = '';
  label.string = '';
  const r = CAP._openAtList('unit-test');
  eq(editComp.string, '@', 'I1 官方变体只写了 string');
  eq(label.string, '@', 'I2 我们额外同步了 textLabel');
  ok(/\+label/.test(r.atResult), 'I3 日志里标注了 label 同步');
}

console.log('\n=== J: 兜底路径补官方副作用（saveInput / atUserIds / 高度） ===');
{
  const { CAP, calls, chatView, editComp } = bootFullChatEnv();
  editComp.string = '';
  CAP._openAtList('unit-test');
  const saveBefore = calls.saveInput || 0;
  // 让官方处理器「不可见」：临时把 addAtMember 收起来，模拟拿不到官方订阅的情况。
  const savedAdd = chatView.addAtMember;
  delete chatView.addAtMember;
  const r = CAP._onAtResult([{ userId: 7, userName: '赵六' }], false);
  chatView.addAtMember = savedAdd;
  eq(editComp.string, '@赵六 ', 'J1 兜底拼接只写一次');
  ok((calls.saveInput || 0) > saveBefore, 'J2 兜底时自己调了 saveInput（M9）');
  eq(chatView.previousText, '@赵六 ', 'J3 previousText 已更新');
  eq(chatView.atUserIds.some((u) => u.userId === 7), true, 'J4 兜底时补了 atUserIds');
  ok((calls.recalc || 0) >= 1, 'J5 兜底时补了 recalculateHeight');
  ok(/\+save/.test(String(r.sides)), 'J6 日志记录副作用');
}

console.log('\n=== K: watcher 的 10 拍宽限（M10） ===');
{
  const { CAP, calls, editComp } = bootFullChatEnv({ instantiateList: false });
  // watcher 还焦点用的是打开时记下的 EditBox，这里先跑一次打开把它填进状态
  // （列表故意不实例化，用来单独观察 10 拍宽限）。
  CAP._openAtList('unit-test');
  CAP._startAtWatch();
  const before = calls.focus;
  for (let i = 1; i <= 9; i++) eq(CAP._tickAtWatch(), 'pending', 'K' + i + ' 第 ' + i + ' 拍：列表未实例化 → pending');
  eq(calls.focus, before, 'K10 宽限期内不还焦点');
  eq(CAP.state().watching, true, 'K11 宽限期内 watcher 仍在');
  eq(CAP._tickAtWatch(), 'closed', 'K12 第 10 拍起按关闭处理');
  ok(calls.focus > before, 'K13 关闭后才还焦点');
}

console.log('\n=== L: 重复打开不建第二个列表（M12） ===');
{
  const { CAP, atListHolder, sceneNode, clock } = bootFullChatEnv();
  CAP._openAtList('unit-test');
  const first = atListHolder.node;
  ok(!!first, 'L1 第一次打开实例化列表');
  clock.advance(2000);
  const r2 = CAP._openAtList('key:@');
  eq(r2.err, 'list-already-open', 'L2 已有列表时再次触发被跳过');
  eq(atListHolder.node, first, 'L3 列表节点没有被替换');
  eq(sceneNode.children.filter((n) => n === first).length, 1, 'L4 场景里只有一个列表节点');
}

console.log('\n=== N: 选中后的补焦重试（真机修复：不再因 isFocused=true 跳过） ===');
{
  // 真机修复（0.2.118 反馈）：
  //   · 之前 we 立即 focus 之后 isFocused() 已经为 true，重试被 'already-focused' 跳过；
  //     但 ChatAtList closePage / touch 会再把输入框 blur 掉 → 输入框再也点不动。
  //   · 官方恢复输入的模式是 scheduleOnce(() => content.focus(), 0)，不依赖 isFocused() 跳过。
  // 所以：0ms 那一拍无条件补焦（只保留 otherInput 守卫）；约 120ms 再补一拍，
  // 仅在 isFocused() 不是明确 true 时才补（已经聚焦就不用再动）。
  const { CAP, ctx, calls, bus, editComp } = bootFullChatEnv({ preOpenList: true });
  CAP._openAtList('key:@');
  const beforeEmit = calls.focus;
  bus.emit('AddAllianceAtMember', [{ userId: 1, userName: '张三' }], false);
  const afterEmit = calls.focus;
  ok(afterEmit > beforeEmit, 'N1 选中后立即还焦点');
  eq(editComp.string, '@张三 ', 'N2 文本只由官方 addAtMember 写一次');
  await sleep(0);
  const afterT0 = calls.focus;
  ok(afterT0 > afterEmit, 'N3 延迟一拍（0ms）重试再补一次 focus');
  await sleep((CAP._FOCUS_RETRY_LATE_MS || 120) + 60);
  const afterLate = calls.focus;

  // isFocused() 已经为 true：0ms 那一拍照样补焦（不再跳过），120ms 那一拍不再动焦点。
  editComp.isFocused = () => true;
  CAP._scheduleFocusRetry();
  await sleep(0);
  const afterT0Focused = calls.focus;
  ok(afterT0Focused > afterLate, 'N4 isFocused=true 时 0ms 重试仍补焦（旧实现这里会跳过 → 真机 bug）');
  await sleep((CAP._FOCUS_RETRY_LATE_MS || 120) + 60);
  eq(calls.focus, afterT0Focused, 'N5 isFocused=true 时 120ms 那一拍不重复 focus');

  // 玩家自己把焦点移到别的输入框 → 两拍都不抢焦点。
  editComp.isFocused = () => false;
  ctx.w.document.activeElement = { tagName: 'INPUT' };
  const schedule1 = CAP._scheduleFocusRetry();
  eq(schedule1.scheduled, true, 'N6 仍然调度了重试（守卫在 tick 里判）');
  await sleep(0);
  eq(calls.focus, afterT0Focused, 'N7 焦点在别的 input 上时 0ms 重试不抢焦点');
  await sleep((CAP._FOCUS_RETRY_LATE_MS || 120) + 60);
  eq(calls.focus, afterT0Focused, 'N8 焦点在别的 input 上时 120ms 重试也不抢焦点');
  delete ctx.w.document.activeElement;

  // isFocused 读不到（真机部分版本没有）→ 0ms 照常补焦，120ms 也不因为读不到就放弃。
  const savedIsFocused = editComp.isFocused;
  delete editComp.isFocused;
  CAP._scheduleFocusRetry();
  await sleep(0);
  ok(calls.focus > afterT0Focused, 'N9 isFocused 不可用时 0ms 重试照常补焦');
  const afterT0NoIsFocused = calls.focus;
  await sleep((CAP._FOCUS_RETRY_LATE_MS || 120) + 60);
  ok(calls.focus > afterT0NoIsFocused, 'N10 isFocused 不可用时 120ms 那一拍也补焦（不猜也不放弃）');
  editComp.isFocused = savedIsFocused;

  // 没有真 EditBox（从没接管过）→ 直接跳过，不排空定时器。
  const fresh = bootFullChatEnv();
  eq(fresh.CAP._scheduleFocusRetry().skipped, 'no-edit-comp', 'N11 没有 editComp 时重试直接跳过');
  await sleep((CAP._FOCUS_RETRY_LATE_MS || 120) + 60);
  eq(fresh.calls.focus, 0, 'N12 没有 editComp 时不 focus 任何东西');
}

console.log('\n=== M: 真机结构（UIChatChannel 无 content → 必须取 UIChatView.content） ===');
{
  // 真机：官方先开列表（onEditboxTextChanged 自己 blur + showView('ChatAtList')），
  // 场景里 ui_chat_channel(UIChatChannel) 与 ui_chat_view(UIChatView) 并存且前者先被遍历到。
  // 旧实现按 cn==='UIChatChannel' 命中 → st.editComp 为 undefined → 选完 @ 对象无法 focus。
  const { CAP, ctx, calls, bus, editComp, editNode, chatView, channelComp, label, atListHolder, sceneNode } = bootFullChatEnv({ preOpenList: true });
  eq(CAP._chatChannelComponentOf() === chatView, true, 'M1 定位到 UIChatView（不是 UIChatChannel）');
  ok(CAP._chatChannelComponentOf() !== channelComp, 'M2 没被 UIChatChannel 截胡');
  eq(channelComp.content, undefined, 'M3 fixture：UIChatChannel 没有 content（与官方解码一致）');
  eq(channelComp._showChannel === undefined, true, 'M4 fixture：UIChatChannel 没有 _showChannel');

  const r = CAP._openAtList('key:@');
  eq(r.via, 'existing-list-attach', 'M5 官方先开 → 走接管分支');
  eq(CAP.state().editBox, 'EditBox', 'M6 接管后状态里 editComp 是 EditBox（不是 no-editbox-comp）');
  eq(CAP.state().editBoxVia, 'comp.content+node', 'M7 接管记录 editComp 来自 UIChatView.content');
  eq(CAP.state().compName, 'UIChatView', 'M8 状态记录视图组件名');
  const focusBeforeAttach = calls.focus;
  const fAttach = CAP._focusEditBox();
  eq(fAttach.via, 'EditBox.focus', 'M9 接管后 _focusEditBox 走真实 EditBox.focus（旧结构这里是 no-editbox-comp）');
  ok(calls.focus > focusBeforeAttach, 'M9b 接管后可聚焦的 EditBox 确实被 focus 了');

  // attach 日志要能直接看出「editBox=EditBox」和组件名，便于真机定位。
  const attachLog = ctx.findLogs('chat/at').find((l) => l.msg === 'at list already open, attached (official path)');
  ok(!!attachLog, 'M10 打了 attach 日志');
  eq(attachLog && attachLog.fields.editBox, 'EditBox', 'M11 attach 日志 editBox 字段是 EditBox（不再是 no-editbox-comp）');
  eq(attachLog && attachLog.fields.compName, 'UIChatView', 'M12 attach 日志带 compName=UIChatView');
  eq(attachLog && attachLog.fields.editBoxVia, 'comp.content+node', 'M13 attach 日志带 editBoxVia');

  // 选中成员：官方 addAtMember 单写 "@三大爷 "，focus 次数必须增加（键盘回来）。
  const focusBefore = calls.focus;
  const setBefore = calls.setContent.length;
  bus.emit('AddAllianceAtMember', [{ userId: 9, userName: '三大爷' }], false);
  eq(calls.addAtMember.length, 1, 'M14 官方 addAtMember 只被调用一次');
  eq(editComp.string, '@三大爷 ', 'M15 文本严格等于 "@三大爷 "（官方写一次，我们不双写）');
  eq(label.string, '@三大爷 ', 'M16 textLabel 与输入框一致');
  eq(calls.setContent.length, setBefore + 1, 'M17 _setContentText 只被官方调用一次');
  ok(calls.focus > focusBefore, 'M18 选中后 EditBox.focus 被调用（输入框恢复可用）');
  eq(CAP.state().lastFocus.indexOf('EditBox.focus') === 0, true, 'M19 状态记录焦点还给了 EditBox');
  await sleep(0);
  const selLog = ctx.findLogs('chat/at').filter((l) => l.msg === 'at member selected').pop();
  ok(!!selLog, 'M20 打了 at member selected 日志');
  eq(selLog && selLog.fields.compName, 'UIChatView', 'M21 选中日志带 compName=UIChatView');
  eq(selLog && selLog.fields.editBox, 'EditBox', 'M22 选中日志带 editBox=EditBox');
  ok(editComp.node === editNode, 'M23 还焦点的就是 UIChatView.content 那个 EditBox 节点');

  // 列表关闭后仍要还焦点（官方 closePage 会把焦点弄掉）。
  const focusBeforeClose = calls.focus;
  const idx = sceneNode.children.indexOf(atListHolder.node);
  sceneNode.children.splice(idx, 1);
  atListHolder.node = null;
  eq(CAP._tickAtWatch(), 'closed', 'M24 列表节点消失 → 判定关闭');
  ok(calls.focus > focusBeforeClose, 'M25 关闭后仍把焦点还回 EditBox');
  eq(CAP.state().subscribed, false, 'M26 关闭后退订');
}

console.log('\n=== O: 真机列表节点名 ui_chat_at_list 也能识别 ===');
{
  const { CAP, calls, bus, editComp, atListHolder, sceneNode } = bootFullChatEnv({ preOpenList: true, listName: 'ui_chat_at_list' });
  ok(!!CAP._chatAtListNodeOf(), 'O1 chatAtListNodeOf 认 ui_chat_at_list 节点');
  eq(CAP._chatAtListNodeOf().name, 'ui_chat_at_list', 'O2 命中的就是这个节点');
  const r = CAP._openAtList('key:@');
  eq(r.via, 'existing-list-attach', 'O3 官方先开（ui_chat_at_list）→ 走接管而不是再开第二个');
  eq(r.attached, true, 'O4 接管成功');
  eq(sceneNode.children.filter((n) => /chat_at_list/i.test(n.name)).length, 1, 'O5 没有出现第二个列表');
  const focusBefore = calls.focus;
  bus.emit('AddAllianceAtMember', [{ userId: 9, userName: '三大爷' }], false);
  eq(editComp.string, '@三大爷 ', 'O6 选中后文本仍单写 "@三大爷 "');
  ok(calls.focus > focusBefore, 'O7 选中后仍还焦点');
  const idx = sceneNode.children.indexOf(atListHolder.node);
  sceneNode.children.splice(idx, 1);
  atListHolder.node = null;
  eq(CAP._tickAtWatch(), 'closed', 'O8 ui_chat_at_list 消失后也判定关闭');
}

console.log('\n=== P: keydown 延后原生 @（不再抢跑手动写 @）===');
{
  // 真机实测：keydown 同步/0ms 打开时，原生 @ 还没落进输入框、官方 onEditboxTextChanged
  // 也还没跑，我们只能自己 blur + 写 @ —— 破坏原生输入 / IME / previousText 状态。
  const a = bootFullChatEnv();
  const CAP = a.CAP;
  ok(CAP._KEY_OPEN_DELAY_MS > 0, 'P1 keydown 打开延时 KEY_OPEN_DELAY_MS > 0（' + CAP._KEY_OPEN_DELAY_MS + 'ms）');
  ok(CAP._KEY_OPEN_DELAY_MS <= 150, 'P2 延时在合理范围内（<=150ms，实际 ' + CAP._KEY_OPEN_DELAY_MS + '）');
  let prevented = 0;
  const ev = { key: '@', target: { tagName: 'INPUT' }, preventDefault() { prevented++; }, stopPropagation() { } };
  CAP._onKeyDown(ev);
  eq(a.calls.show.length, 0, 'P3 _onKeyDown 同步不调 showView（不抢在原生 @ 之前）');
  eq(a.calls.blur, 0, 'P4 _onKeyDown 同步不 blur 输入框');
  eq(a.editComp.string, '', 'P5 _onKeyDown 不自己写 @');
  eq(prevented, 0, 'P6 不 preventDefault（@ 仍由原生写进输入框）');
  eq(CAP.state().keyPending, true, 'P7 记下 pending keydown');
  // 原生 @ 落盘（官方那条 onEditboxTextChanged 没弹列表的兜底路径）
  a.editComp.string = '@';
  const fl = CAP._flushPendingKeyOpen();
  eq(fl.ran, true, 'P8 延时到点才去开列表');
  ok(!!fl.out && fl.out.opened === true, 'P9 列表最终打开了');
  eq(a.editComp.string, '@', 'P10 输入框仍是单个 @（不重复写）');
  eq(String((fl.out || {}).atResult || '').indexOf('already:@'), 0, 'P11 atResult 前缀 already:@（不自写 @）');
  eq(CAP.state().keyPending, false, 'P12 结算后不再 pending');
  eq(a.calls.blur, 1, 'P13 真正开列表时 blur 一次（收起输入弹窗，露出 @ 列表）');
  eq(CAP._flushPendingKeyOpen().ran, false, 'P14 没有 pending 时 flush 什么都不做');

  // 官方路径已经把列表弹出来了：延后一拍看到列表 → 只接管，不重复 blur / showView / 写 @。
  const b = bootFullChatEnv({ preOpenList: true });
  const CB = b.CAP;
  eq(b.calls.blur, 1, 'P15 夹具：官方已 blur 过一次');
  CB._onKeyDown({ key: '@', target: { tagName: 'INPUT' }, preventDefault() { } });
  eq(b.calls.show.length, 0, 'P16 官方已开时同步也不重复 showView');
  const flb = CB._flushPendingKeyOpen();
  eq(flb.ran, true, 'P17 延时到点结算');
  eq((flb.out || {}).attached, true, 'P18 走 attachExisting（接管官方列表）');
  eq((flb.out || {}).via, 'existing-list-attach', 'P19 via=existing-list-attach');
  eq(b.calls.blur, 1, 'P20 接管不再 blur（不二次失焦）');
  eq(b.calls.show.length, 0, 'P21 接管不重复调 onShowAtMemberList');
  eq(b.calls.setContent.length, 0, 'P22 接管不写输入内容');
  eq(b.editComp.string, '@', 'P23 输入框仍是单个 @');
  eq(String((flb.out || {}).atResult || '').indexOf('skipped:official-first'), 0, 'P24 atResult=skipped:official-first');
}

console.log('\n=== Q: 延时窗口真等到点也会打开（真实计时器）===');
{
  const a = bootFullChatEnv();
  const CAP = a.CAP;
  CAP._onKeyDown({ key: '@', target: { tagName: 'INPUT' }, preventDefault() { } });
  a.editComp.string = '@';
  eq(a.calls.show.length, 0, 'Q1 刚敲下时还没开');
  await sleep(CAP._KEY_OPEN_DELAY_MS + 25);
  eq(CAP.state().keyPending, false, 'Q2 延时到点后 pending 已清');
  eq(CAP.state().openCount, 1, 'Q3 延时到点后真的打开了 1 次列表');
  eq(a.editComp.string, '@', 'Q4 输入框仍只有单个 @');
}

console.log('\n=== R: 光标回末尾（真实原生 input 候选 / impl / 浅扫兜底）===');
// 先把 st.editComp 绑上（_openAtList 内部 bindEditBoxOf 才会设），再改造成各种真机形态。
function boundChatEnv() {
  const a = bootFullChatEnv();
  a.CAP._openAtList('key:@');
  return a;
}
{
  // (1) 真机字段是 _editableInput 这种非常规名字：老实现只认 4 个候选 → no-caret-api。
  const a = boundChatEnv();
  delete a.editComp._nativeInput;
  const inp = {
    selection: null, focusCount: 0,
    setSelectionRange(x, y) { this.selection = [x, y]; },
    focus() { this.focusCount++; }
  };
  a.editComp._editableInput = inp;
  a.editComp.string = '@张三 ';
  const f = a.CAP._focusEditBox();
  eq(f.caret, 'EditBox._editableInput', 'R1 caret 来源记下 EditBox._editableInput（不再 no-caret-api）');
  eq(String(inp.selection), String([a.editComp.string.length, a.editComp.string.length]), 'R2 光标移到末尾 [len,len]');
  eq(inp.focusCount, 1, 'R3 原生 input 的 focus() 也补调了一次');
  eq(f.via, 'EditBox.focus', 'R4 仍优先 content/组件自身 focus');
  eq(f.nativeFocus, 'called:EditBox._editableInput', 'R5 nativeFocus 留痕便于真机定位');
  eq(a.CAP.state().lastFocus, 'EditBox.focus|caret:EditBox._editableInput', 'R6 lastFocus 带新 caret 来源');
}
{
  // (2) 包装层里的 _inputElement
  const b = boundChatEnv();
  delete b.editComp._nativeInput;
  const inp2 = { selection: null, setSelectionRange(x, y) { this.selection = [x, y]; } };
  b.editComp._impl = { _inputElement: inp2 };
  b.editComp.string = '@abc';
  const f2 = b.CAP._focusEditBox();
  eq(f2.caret, 'EditBox._impl._inputElement', 'R7 命中 EditBox._impl._inputElement');
  eq(String(inp2.selection), '4,4', 'R8 光标移到末尾');
}
{
  // (3) 字段名又不认识了：own keys 浅扫兜底（不递归进 node/cc）
  const c = boundChatEnv();
  delete c.editComp._nativeInput;
  const inp3 = { selection: null, setSelectionRange(x, y) { this.selection = [x, y]; } };
  c.editComp._impl = { whateverNativeThing: inp3, node: { children: [], _components: [] } };
  c.editComp.string = '@x';
  const f3 = c.CAP._focusEditBox();
  ok(String(f3.caret).indexOf('EditBox._impl.whateverNativeThing') === 0, 'R9 浅扫命中未知字段名（' + f3.caret + '）');
  ok(/\(scan\)$/.test(String(f3.caret)), 'R10 浅扫来源带 (scan) 后缀');
  eq(String(inp3.selection), '2,2', 'R11 光标同样移到末尾');
}
{
  // (4) 老路径回归：_nativeInput 仍优先，且完全没有 caret API 时不抛异常
  const d = boundChatEnv();
  d.editComp.string = '@hi';
  const f4 = d.CAP._focusEditBox();
  eq(f4.caret, 'EditBox._nativeInput', 'R12 老路径 _nativeInput 仍命中（标签不变）');
  eq(String(d.nativeInput.selection), '3,3', 'R13 老路径光标也回末尾');
  const e2 = boundChatEnv();
  delete e2.editComp._nativeInput;
  e2.editComp.string = '@hi';
  const f5 = e2.CAP._focusEditBox();
  eq(f5.caret, 'no-caret-api', 'R14 真的没有 caret API 时仍报 no-caret-api（不抛异常）');
  eq(f5.ok, true, 'R15 没有 caret API 也不影响 focus 成功判定');
}

console.log('\n=== S: 不重复写 @ ===');
{
  // 空输入框 → 只写一个 @
  const a = bootFullChatEnv();
  a.editComp.string = '';
  const r1 = a.CAP._openAtList('key:@');
  eq(a.editComp.string, '@', 'S1 空输入框打开列表只写一个 @');
  eq(String(r1.atResult).indexOf('written'), 0, 'S2 atResult=written:…');
  // 列表关掉、过掉节流，再开一次：已有 @ 时不再追加
  const idx = a.sceneNode.children.indexOf(a.atListHolder.node);
  if (idx >= 0) a.sceneNode.children.splice(idx, 1);
  a.atListHolder.node = null;
  a.CAP._releaseAtSession();
  a.clock.advance(900);
  const r2 = a.CAP._openAtList('key:@');
  eq(a.editComp.string, '@', 'S3 已有 @ 时再开不再追加（仍单 @）');
  eq(r2.atResult, 'already:@', 'S4 atResult=already:@');
}

console.log('\n=== T: 卸载清掉待触发的 keydown ===');
{
  const a = bootFullChatEnv();
  const CAP = a.CAP;
  CAP.syncWithConfig('test-install');
  eq(CAP.state().installed, true, 'T1 已安装（keydown 监听在位）');
  CAP._onKeyDown({ key: '@', target: { tagName: 'INPUT' }, preventDefault() { } });
  eq(CAP.state().keyPending, true, 'T2 有一个待触发的 keydown');
  CAP.uninstall('test');
  eq(CAP.state().keyPending, false, 'T3 uninstall 清掉待触发的 timer');
  a.editComp.string = '@';
  await sleep(CAP._KEY_OPEN_DELAY_MS + 25);
  eq(CAP.state().openCount, 0, 'T4 卸载后延时窗口到点也不会开列表');
  eq(a.calls.show.length, 0, 'T5 卸载后一次 showView 都没有');
  eq(CAP._flushPendingKeyOpen().ran, false, 'T6 卸载后没有 pending 可结算');
}

console.log('\n=== U: keydown 目标原生 input 捕获（选人后优先聚焦/末尾光标） ===');
{
  const a = bootFullChatEnv();
  const CAP = a.CAP;
  CAP.syncWithConfig('test-install');
  const keyTarget = {
    tagName: 'INPUT', isConnected: true, selection: null, focusCount: 0, value: '',
    focus() { this.focusCount++; },
    setSelectionRange(x, y) { this.selection = [x, y]; }
  };
  CAP._onKeyDown({ key: '@', target: keyTarget, preventDefault() { } });
  await sleep(CAP._KEY_OPEN_DELAY_MS + 30);
  eq(a.editComp.string, '@', 'U1 keydown 目标被捕获后打开列表仍只补一个 @');
  a.bus.emit('AddAllianceAtMember', [{ userId: 9, userName: '盟友甲' }], false);
  eq(a.editComp.string, '@盟友甲 ', 'U2 官方回填 @盟友甲 ');
  ok(keyTarget.focusCount > 0, 'U3 选人后显式 focus 捕到的原生 input（' + keyTarget.focusCount + ' 次）');
  ok(!!keyTarget.selection && keyTarget.selection[0] === a.editComp.string.length && keyTarget.selection[1] === a.editComp.string.length,
    'U4 捕到的原生 input 光标移到文本末尾', keyTarget.selection);
  eq(keyTarget.value, '@盟友甲 ', 'U4b 原生 input.value 同步为回填后的文本（否则继续输入会从旧值覆盖）');
  CAP.uninstall('test');
  eq(CAP.state().installed, false, 'U5 卸载后 keydown 监听撤掉');
}

console.log('\n=== O: 选人后走官方 onInputBoxTouchEnd 恢复输入 ===');
{
  const a = bootFullChatEnv({ preOpenList: true, officialRestore: true });
  const { CAP, calls, bus } = a;
  CAP._openAtList('key:@');
  calls.official = 0;
  bus.emit('AddAllianceAtMember', [{ userId: 1, userName: '张三' }], false);
  eq(calls.official, 1, 'O1 选人后调用官方 UIChatView.onInputBoxTouchEnd 一次');
  eq(calls.focus, 0, 'O2 不再直接调 EditBox.focus 猜焦点');
  CAP.uninstall('test');
}

console.log('\n----------------------------------------');
console.log('聊天@部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
