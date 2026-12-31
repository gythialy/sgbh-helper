  // 聊天 @ 盟友：游戏内 ChatAtList 在部分频道/功能开关下不会因输入 @ 自动弹出。
  // 这里在开启「聊天 @ 盟友」开关后，监听聊天输入框的 @ 输入并复用游戏自己的 ChatAtList。
  //
  // 官方实现（chat_rich.js / chat_session.js）：
  //   UIChatView.onEditboxTextChanged：@ → blur → emit(ShowAllianceAtMemberList)
  //   UIChatView.onShowAtMemberList → q.showView('ChatAtList', {channel:t})
  //   ChatAtList.onLoad：register(AddAllianceAtMember, closePage)
  //   ChatAtListItem.onClick：emit(AddAllianceAtMember, atUsers, atAll)
  //   UIChatView.addAtMember：把名字拼进 content.string 并 saveInput
  // 也就是说 @ 是玩家敲进输入框的，回填靠事件总线；我们抢在字符提交前打开列表，
  // 就必须自己补 @、自己订阅回填事件、自己把焦点还回去。
  var ChatAtProto = (function () {
    var st = {
      installed: false, via: '', doc: null, keyBound: false,
      lastOpenAt: 0, openCount: 0, lastChannel: null, lastReason: '', lastErr: '',
      lastPath: '', lastLayer: null, editBoxNode: null, editComp: null,
      atBus: null, atBusCb: null, atListNode: null, atWatchTimer: null, atWatchTicks: 0,
      lastWrite: '', lastFocus: '',
      atListRaised: false,
      // 真机定位用：视图组件名（UIChatView/…）、凭哪条信号认定、editComp 从哪来。
      viewCompName: '', viewCompVia: '', editBoxVia: '',
      focusRetryTimers: [], lastFocusRetry: '',
      // 原生 @ 的 keydown 去抖：同一时刻只留一个待触发的打开动作（keyTimer 非 null 即有 pending）。
      keyTimer: null, keyOpens: 0,
      // 真机 keydown 的 target（原生 input/textarea）：选人后聚焦与末尾光标优先用它，
      // 避免 EditBox 包装层字段名未知时找不到真正接收键盘的 DOM 输入框。
      nativeInput: null,
      nativeLost: false,
      ownerComp: null,
      officialRestoreVia: ''
    };
    var MIN_OPEN_GAP_MS = 800;
    // keydown 不能同步打开列表：此刻原生 @ 还没落进输入框，官方 onEditboxTextChanged 也还没跑。
    // 抢跑就得自己 blur + 手动写 @（破坏原生输入 / IME / previousText 状态）。
    // 延后 ~80ms 让「@ 落盘 + 官方那条路径」先走完，再由 openAtList 决定「接管」还是「自己开」。
    var KEY_OPEN_DELAY_MS = 80;
    // 官方 IMEventKeys.AddAllianceAtMember 是字符串常量：订阅它就能同时收到点选与列表关闭。
    var AT_EVENT_KEY = 'AddAllianceAtMember';
    // 官方恢复输入是 scheduleOnce(() => content.focus(), 0)：立即 focus 之后还要补一拍，
    // 因为 ChatAtList closePage / touch 会把刚抢回来的焦点又 blur 掉。
    var FOCUS_RETRY_MS = 0;
    var FOCUS_RETRY_LATE_MS = 120;
    // 列表 closePage / 动画收尾可能在 120ms 之后才真正 blur；再补两拍（只在确实没焦点时动手）。
    var FOCUS_RETRY_RECOVER_MS = [350, 800];
    // 列表关闭后要还焦点：轮询列表节点存活，200ms × 300 拍（约 60s）覆盖长名单。
    // PC 版聊天是行内 EditBox；blur 会销毁原生 textarea，官方 focus() 在 PC 上无法重建。
    // 手机版输入弹窗必须先 blur 收起，再走官方 onInputBoxTouchEnd 恢复。
    function isDesktopBrowserUa() {
      try {
        var ua = (typeof navigator !== 'undefined' && navigator && navigator.userAgent) ? String(navigator.userAgent) : '';
        if (ua === '') return false;
        if (/Mobile|Android|iPhone|iPad|iPod|HarmonyOS/i.test(ua)) return false;
        return /Windows NT|Macintosh|X11|CrOS|Linux x86_64/i.test(ua);
      } catch (e0) { return false; }
    }
    var WATCH_MS = 200;
    var WATCH_MAX_TICKS = 300;
    // 官方只在同盟类频道弹列表（UIChatView.onEditboxTextChanged 的频道条件）。
    var AT_CHANNEL_NAMES = ['Guild', 'AllianceLeadership', 'AllianceGroup', 'GVGAlliance'];

    function cfgEnabled() {
      try {
        var p = (typeof activeProfile === 'function') ? activeProfile() : null;
        return !!(p && p.chatAt && p.chatAt.enabled === true);
      } catch (e0) { return false; }
    }


    // 官方的输入视图组件是 **UIChatView**（content EditBox / _showChannel / addAtMember /
    // _setContentText / saveInput / onShowAtMemberList），而同名场景里的 **UIChatChannel**
    // 是频道消息列表（scrollView / _tableView / _chatItems…），既没有 content 也没有
    // _showChannel。取错组件 → st.editComp 为 undefined → 选完 @ 对象没有任何东西可
    // focus，玩家看到的就是「输入框点不动、键盘不回来」。
    function chatViewSignalOf(c, cn) {
      if (!c || typeof c !== 'object') return '';
      // 名字命中 UIChatChannel 的一律跳过：下面任何一条信号都不能让它冒充输入视图。
      if (cn === 'UIChatChannel') return '';
      var content = null;
      try { content = c.content || null; } catch (e0) { content = null; }
      if (!content) return '';
      if (cn === 'UIChatView') return 'ctor:UIChatView';
      try { if (typeof c.onShowAtMemberList === 'function') return 'fn:onShowAtMemberList'; } catch (e1) { }
      try { if (typeof c.addAtMember === 'function') return 'fn:addAtMember'; } catch (e2) { }
      try { if (typeof c._setContentText === 'function') return 'fn:_setContentText'; } catch (e3) { }
      try { if (typeof c.saveInput === 'function') return 'fn:saveInput'; } catch (e4) { }
      try { if (c._showChannel !== undefined) return 'prop:_showChannel'; } catch (e5) { }
      return '';
    }

    // 多个候选（不同频道页各挂一份 UIChatView）时按「像不像当前这份输入视图」打分：
    // 名字是 UIChatView、带 _showChannel、content 挂在 active 节点上且有 focus 的优先。
    function chatViewScoreOf(c, cn, signal) {
      var score = 1;
      if (cn === 'UIChatView') score += 8;
      if (signal && signal.indexOf('fn:') === 0) score += 2;
      try { if (c._showChannel !== undefined) score += 4; } catch (e0) { }
      try {
        var content = c.content || null;
        var n = content && content.node ? content.node : null;
        if (n && n.activeInHierarchy === true) score += 3;
        if (content && typeof content.focus === 'function') score += 2;
      } catch (e1) { warnSwallowed('32-chat-at/chatViewScoreOf', e1); }
      return score;
    }

    function chatChannelComponentOf() {
      var best = null, bestScore = -1, bestSignal = '', bestName = '';
      try {
        var win = logicWinOf();
        var cc = win && win.cc ? win.cc : null;
        var scene = cc && cc.director && typeof cc.director.getScene === 'function' ? cc.director.getScene() : null;
        if (!scene) return null;
        SceneWalker.walkActiveScene({ scene: scene, cc: cc }, function (node) {
          var comps = [];
          try { comps = nodeComponentsOf(node); } catch (e0) { comps = []; }
          for (var i = 0; i < comps.length; i++) {
            var c = comps[i];
            if (!c || typeof c !== 'object') continue;
            var cn = ctorNameOfComp(c);
            var sig = chatViewSignalOf(c, cn);
            if (!sig) continue;
            var sc = chatViewScoreOf(c, cn, sig);
            if (sc > bestScore) { best = c; bestScore = sc; bestSignal = sig; bestName = cn; }
          }
        });
      } catch (eAll) { st.lastErr = truncText(errMsgOf(eAll), 80); }
      if (best) { st.viewCompName = bestName; st.viewCompVia = bestSignal; }
      return best;
    }

    // 把「视图组件 → 输入框组件/节点」这一步显式化：接管的日志与还焦点都只认这里绑好的 st.editComp。
    function bindEditBoxOf(comp) {
      var out = { comp: comp || null, editComp: null, editNode: null, editBox: '', via: '', compName: '' };
      try { out.compName = comp ? (ctorNameOfComp(comp) || 'comp') : 'no-comp'; } catch (e0) { out.compName = ''; }
      try { out.editComp = comp ? (comp.content || null) : null; } catch (e1) { out.editComp = null; }
      try { out.editNode = out.editComp ? (out.editComp.node || null) : null; } catch (e2) { out.editNode = null; }
      if (!comp) out.via = 'no-view-comp';
      else if (!out.editComp) out.via = 'comp-no-content';
      else out.via = out.editNode ? 'comp.content+node' : 'comp.content';
      out.editBox = out.editComp ? editBoxNameOf(out.editComp) : 'no-editbox-comp';
      // 还焦点全靠 st.editComp / st.editBoxNode，任何入口都必须先经过这里。
      st.editComp = out.editComp || null;
      st.editBoxNode = out.editNode;
      st.editBoxVia = out.via;
      return out;
    }

    // 官方处理器挂在 UIChatView 上（不是 UIChatChannel）。先沿节点的父链找，
    // 再从聊天类组件往上找（Edibox 节点不一定挂在 UIChatView 的子树上）。
    function atHandlerOwnerOf(startNode, methodName) {
      var visited = [];
      function scan(from, maxDepth, startDepth) {
        var cur = from || null;
        var depth = startDepth || 0;
        while (cur && depth < maxDepth) {
          if (visited.indexOf(cur) >= 0) return null;
          visited.push(cur);
          var comps = [];
          try { comps = nodeComponentsOf(cur); } catch (e0) { comps = []; }
          for (var i = 0; i < comps.length; i++) {
            var c = comps[i];
            if (!c || typeof c !== 'object') continue;
            try { if (typeof c[methodName] === 'function') return { comp: c, node: cur, depth: depth }; } catch (e1) { }
          }
          try { cur = cur.parent; } catch (e2) { cur = null; }
          depth++;
        }
        return null;
      }
      var r1 = scan(startNode, 24, 0);
      if (r1) return r1;
      var comp = chatChannelComponentOf();
      if (comp) {
        // 组件自身就带处理器（部分版本 UIChatChannel 直接暴露）→ 直接用它。
        try { if (typeof comp[methodName] === 'function') return { comp: comp, node: comp.node || null, depth: 0 }; } catch (e3) { }
        var n = null;
        try { n = comp.node || null; } catch (e4) { n = null; }
        if (n) {
          var r2 = scan(n, 40, 0);
          if (r2) return r2;
        }
      }
      return null;
    }
    function ctorNameOfComp(c) {
      try { return (c && c.constructor && c.constructor.name) ? String(c.constructor.name) : ''; } catch (e0) { return ''; }
    }

    // 日志/状态里给输入框组件一个稳定名字（真机是 EditBox，压缩产物或纯对象桩退化成 EditBox）。
    function editBoxNameOf(comp) {
      var n = ctorNameOfComp(comp);
      if (!n || n === 'Object' || n === 'Object]') return 'EditBox';
      return n;
    }

    function currentChannelOf(comp) {
      try {
        if (comp && comp._showChannel !== undefined && comp._showChannel !== null) return comp._showChannel;
      } catch (e0) { }
      try {
        if (comp && typeof comp.showChannel !== 'undefined' && comp.showChannel !== null) return comp.showChannel;
      } catch (e1) { }
      return 2; // emChatChannel.Guild 兜底
    }

    function atChannelOk(channel) {
      // 频道值是数字枚举时按名字集合判断；读不到名字映射就放行（不因未知而拒绝）。
      try {
        var win = logicWinOf();
        var cc = win && win.cc ? win.cc : null;
        var en = null;
        try { en = (cc && cc.emChatChannel) || null; } catch (e0) { en = null; }
        if (!en && cc && cc.ChatMgr && cc.ChatMgr.emChatChannel) en = cc.ChatMgr.emChatChannel;
        if (!en || typeof en !== 'object') return { ok: true, via: 'unknown-enum', name: '' };
        for (var i = 0; i < AT_CHANNEL_NAMES.length; i++) {
          var nm = AT_CHANNEL_NAMES[i];
          var v = en[nm];
          if (v === undefined || v === null) continue;
          if (String(v) === String(channel)) return { ok: true, via: 'emChatChannel', name: nm };
        }
        return { ok: false, via: 'emChatChannel', name: '' };
      } catch (e1) { return { ok: true, via: 'probe-error', name: '' }; }
    }

    // 日志用：节点名 / 同级序号 / 父路径（真机上据此判断列表到底在哪一层）。
    function layerInfoOf(node) {
      if (!node) return { nodeName: '', siblingIndex: null, parentPath: '', childCount: null };
      var nm = '';
      try { nm = String(node.name || ''); } catch (e0) { nm = ''; }
      var si = null;
      try { si = SceneWalker.siblingIndex(node); } catch (e1) { si = null; }
      var pp = '';
      try { pp = node.parent ? SceneWalker.pathOf(node.parent) : ''; } catch (e2) { pp = ''; }
      var n = null;
      try { n = (node.parent && node.parent.children) ? node.parent.children.length : null; } catch (e3) { n = null; }
      return { nodeName: truncText(nm, 60), siblingIndex: si, parentPath: truncText(pp, 120), childCount: n };
    }

    // 视图工厂实例：先读 cc 上的直挂对象（真机常见），再走 System 导出表。
    function viewFactoryOf() {
      var win = logicWinOf();
      var cc = win && win.cc ? win.cc : null;
      var tries = [];
      try { if (cc && cc.MainViewFactory) tries.push(cc.MainViewFactory); } catch (e0) { }
      try { if (cc && cc.ViewFactory) tries.push(cc.ViewFactory); } catch (e1) { }
      if (tries.length === 0 && typeof sysExportOfTop === 'function') {
        try { var a = sysExportOfTop(win, 'MainViewFactory', ['chunks:///_virtual/main_view_factory.ts', 'main_view_factory.ts', 'MainViewFactory']); if (a) tries.push(a); } catch (e2) { }
        try { var b = sysExportOfTop(win, 'ViewFactory', ['chunks:///_virtual/view_factory.ts', 'view_factory.ts', 'ViewFactory']); if (b) tries.push(b); } catch (e3) { }
      }
      for (var i = 0; i < tries.length; i++) {
        var v = tries[i];
        if (!v) continue;
        if (typeof v.showView === 'function') return v;
        try {
          var inst = v.instance || v.Instance || v._instance || null;
          if (inst && typeof inst.showView === 'function') return inst;
        } catch (e4) { warnSwallowed('32-chat-at/viewFactoryOf', e4); }
        try {
          if (v.default && typeof v.default.showView === 'function') return v.default;
        } catch (e5) { }
      }
      return null;
    }

    function findByPathNow(path) {
      try {
        var win = logicWinOf();
        var scene = win && win.cc && win.cc.director ? win.cc.director.getScene() : null;
        if (!scene || !path) return null;
        return SceneWalker.findByPath(scene, path);
      } catch (e0) { return null; }
    }

    // 打开 ChatAtList 后把它提到父节点的最后一个兄弟位（渲染在最上层），并回报前后层级。
    function raiseToListTop(pathBefore) {
      var out = { raised: false, via: '', nodeName: '', siblingIndex: null, parentPath: '', childCount: null };
      var node = null;
      if (pathBefore) node = findByPathNow(pathBefore);
      if (!node) {
        try { node = chatAtListNodeOf(); } catch (e1) { node = null; }
      }
      if (!node) { out.via = 'not-found'; return out; }
      var li = layerInfoOf(node);
      out.nodeName = li.nodeName;
      out.siblingIndex = li.siblingIndex;
      out.parentPath = li.parentPath;
      out.childCount = li.childCount;
      try {
        var cur = node;
        var moved = 0;
        var sawKids = false;
        while (cur && cur.parent && cur.parent.parent) {
          var parent = cur.parent;
          var kids = parent && parent.children ? parent.children : null;
          if (!kids) break;
          sawKids = true;
          var idx = kids.indexOf(cur);
          if (kids.length > 1 && idx !== kids.length - 1 && typeof cur.setSiblingIndex === 'function') {
            // 输入弹窗可能挂在更高的容器里；仅提升列表自身所在层不够，祖先链逐级提到末尾。
            cur.setSiblingIndex(kids.length - 1);
            moved++;
          }
          cur = parent;
        }
        out.movedLevels = moved;
        if (moved > 0) out.via = 'ancestor.setSiblingIndex(last)x' + moved;
        else if (sawKids) out.via = 'already-last';
        else out.via = 'no-parent-children';
        out.raised = false;
      } catch (e2) { out.via = 'raise-error:' + truncText(errMsgOf(e2), 40); }
      var after = layerInfoOf(node);
      out.siblingIndexAfter = after.siblingIndex;
      // 以真实前后索引判定是否提升成功，不靠 via 字符串推断。
      out.raised = (typeof out.siblingIndex === 'number' && typeof out.siblingIndexAfter === 'number')
        ? (out.siblingIndexAfter > out.siblingIndex || (out.via === 'already-last'))
        : false;
      return out;
    }

    // 官方先开（玩家敲 @ → UIChatView.onEditboxTextChanged 自己 blur + emit(ShowAllianceAtMemberList)
    // → showView('ChatAtList')）时列表已经在场景里：不重复打开、不再 blur、不写 @，
    // 只把「选中/关闭后还焦点」这件事接过来。官方 addAtMember 只做 _setContentText +
    // saveInput + recalculateHeight，不调 focus，不接管回来输入框就一直保持 blur
    // —— 玩家看到的就是「选完 @ 对象输入框依旧不可用」。
    function attachExistingAtList(existing, comp, channel, now, reason) {
      var out = { ok: false, err: '', subResult: '', editBox: '', editBoxVia: '', compName: '', layer: null };
      try {
        // 还焦点全靠 st.editComp / st.editBoxNode，接管时必须先记下来。
        var bound = bindEditBoxOf(comp);
        out.editBox = bound.editBox;
        out.editBoxVia = bound.via;
        out.compName = bound.compName;
        st.atListNode = existing;
        // 订阅回填事件（与官方 addAtMember 同一个键，我们只观察不写文本）+ 起 watcher 等列表消失。
        var sub = subscribeAtResult();
        out.subResult = sub.ok ? sub.via : ('failed:' + sub.err);
        startAtWatch();
        st.lastOpenAt = now;
        st.openCount++;
        st.lastChannel = channel;
        st.lastReason = String(reason || '');
        st.lastWrite = 'skipped:official-first';
        var li = layerInfoOf(existing);
        out.layer = {
          raised: false, via: 'already-open',
          nodeName: li.nodeName, siblingIndex: li.siblingIndex,
          parentPath: li.parentPath, childCount: li.childCount
        };
        st.lastLayer = out.layer;
        out.ok = true;
      } catch (eAll) {
        out.err = truncText(errMsgOf(eAll), 80);
      }
      return out;
    }

    // 场景里是否已存在游戏的 @ 列表节点（避免重复打开第二个输入框）。
    // 真机 prefab 名是 ui_chat_at_list（节点名也可能带 ChatAtList），两种都认。
    function chatAtListNodeOf() {
      var found = null;
      try {
        var win = logicWinOf();
        var scene = win && win.cc && win.cc.director && typeof win.cc.director.getScene === 'function' ? win.cc.director.getScene() : null;
        if (!scene) return null;
        SceneWalker.walkActiveScene({ scene: scene, cc: win.cc }, function (node) {
          if (found) return;
          var nm = '';
          try { nm = String(node.name || ''); } catch (e0) { nm = ''; }
          if (/ChatAtList|chat_at_list|ui_chat_at/i.test(nm)) { found = node; return; }
          // 运行时类名可能被压缩成单字母：按 ChatAtList 独有字段识别。
          var comps = [];
          try { comps = nodeComponentsOf(node); } catch (eC) { comps = []; }
          for (var i = 0; i < comps.length; i++) {
            var c = comps[i];
            if (!c || typeof c !== 'object') continue;
            try {
              if (c.returnButton && c.atAllNode && typeof c.closePage === 'function') { found = node; return; }
            } catch (eF) { }
          }
        });
      } catch (eAll) { found = null; }
      return found;
    }

    function textOf(comp) {
      try { return comp && typeof comp.string === 'string' ? comp.string : ''; } catch (e0) { return ''; }
    }

    // 官方 _setContentText 同时管 content.string 与内联输入框的原生文本；
    // 它不负责 previousText / ChatMgr 缓存，所以写完还要 saveInput，否则切频道会把 @ 丢掉。
    function setEditText(owner, editComp, next) {
      var out = { ok: false, via: '', before: textOf(editComp), after: '', labelSynced: false, saved: false };
      try {
        if (owner && typeof owner._setContentText === 'function') {
          owner._setContentText(next);
          out.via = 'UIChatView._setContentText';
        } else if (editComp && typeof editComp === 'object') {
          editComp.string = next;
          out.via = 'EditBox.string';
        } else {
          out.via = 'no-editbox';
          return out;
        }
        // 官方在超长分支里手写 textLabel.string，说明 string 不保证回写标签：这里对齐一次。
        try {
          var lbl = editComp ? editComp.textLabel : null;
          if (lbl && typeof lbl === 'object' && lbl.string !== next) { lbl.string = next; out.labelSynced = true; }
        } catch (eL) { warnSwallowed('32-chat-at/setEditText', eL); }
        try {
          if (owner && typeof owner.saveInput === 'function') { owner.saveInput(); out.saved = true; }
        } catch (eS) { }
        out.after = textOf(editComp);
        out.ok = out.after === next;
      } catch (e) { out.via = 'throw:' + truncText(errMsgOf(e), 40); }
      return out;
    }

    function langContentOf(key) {
      try {
        var win = logicWinOf();
        var cfg = cfgUtilsTop(win);
        if (cfg && typeof cfg.GetLangContent === 'function') return String(cfg.GetLangContent(key) || '');
      } catch (e0) { warnSwallowed('32-chat-at/langContentOf', e0); }
      return '';
    }

    // 事件总线 = 官方 IMEvent 单例（UIChatView 里就是 Gt.getInstance()）。
    function atEventBusOf() {
      if (st.atBus) return st.atBus;
      var win = logicWinOf();
      var tries = [];
      try { if (win && win.cc && win.cc.IMEventMgr) tries.push(win.cc.IMEventMgr); } catch (e0) { }
      try { if (win && win.cc && win.cc.IMEvent) tries.push(win.cc.IMEvent); } catch (e1) { }
      if (tries.length === 0 && typeof sysExportOfTop === 'function') {
        try { var mgr = sysExportOfTop(win, 'IMEventMgr', ['chunks:///_virtual/IMEvent.js', 'IMEvent.js', 'IMEvent']); if (mgr) tries.push(mgr); } catch (e2) { }
        try { var cls = sysExportOfTop(win, 'IMEvent', ['chunks:///_virtual/IMEvent.js', 'IMEvent.js', 'IMEvent']); if (cls) tries.push(cls); } catch (e3) { }
      }
      for (var i = 0; i < tries.length; i++) {
        var v = tries[i];
        if (!v) continue;
        if (typeof v.register === 'function' && typeof v.unregister === 'function') return v;
        try {
          var inst = (typeof v.getInstance === 'function') ? v.getInstance() : (v.instance || v.Instance || null);
          if (inst && typeof inst.register === 'function') return inst;
        } catch (e4) { warnSwallowed('32-chat-at/atEventBusOf', e4); }
      }
      return null;
    }

    // 点选与关闭都会走 AddAllianceAtMember：订阅它就能同时拿到回填结果和「列表已关」的信号。
    // 注意：官方的 UIChatView.onLoad 已经订阅了同一个事件去调 addAtMember，
    // 所以这里不能再调 addAtMember（否则名字写两遍），我们只负责列表关闭时的清理。
    function subscribeAtResult() {
      var out = { ok: false, via: '', err: '' };
      if (st.atBusCb) { out.ok = true; out.via = 'already-subscribed'; return out; }
      var bus = atEventBusOf();
      if (!bus) { out.err = 'no-event-bus'; return out; }
      var cb = function (atUsers, atAll) {
        try { onAtResult(atUsers, atAll); } catch (eCb) { }
      };
      try {
        bus.register(AT_EVENT_KEY, cb, st);
        st.atBus = bus;
        st.atBusCb = cb;
        out.ok = true;
        out.via = 'IMEvent.register(' + AT_EVENT_KEY + ')';
      } catch (e) { out.err = truncText(errMsgOf(e), 40); }
      return out;
    }

    function unsubscribeAtResult() {
      if (!st.atBusCb || !st.atBus) return { ok: true, already: true };
      try { st.atBus.unregister(AT_EVENT_KEY, st.atBusCb, st); } catch (e0) { }
      st.atBusCb = null;
      return { ok: true };
    }

    // 订阅只在「列表开着」的这段时间里需要：关掉列表就退订，避免状态和回调一直留到 uninstall。
    function releaseAtSession() {
      var un = unsubscribeAtResult();
      stopAtWatch();
      st.atListNode = null;
      st.atListRaised = false;
      st.atWatchTicks = 0;
      return un;
    }

    // 真机 EditBox 的原生输入框字段名随版本/包装层不同（_nativeInput 只是其中一种），
    // 这里先按已知字段名在 editComp / _impl / _editBoxImpl 上逐个试，再退化到这三个容器自身
    // own keys 的浅扫（只看值本身带 setSelectionRange 的，不递归进 node / cc 大对象）。
    var CARET_CONTAINERS = ['', '_impl', '_editBoxImpl'];
    var CARET_INPUT_FIELDS = [
      '_nativeInput', '_inputElement', '_editableInput', '_input', '_textarea',
      '_textArea', '_domInput', '_domInputEle', 'nativeInput', 'inputElement'
    ];

    function caretContainerOf(editComp, key) {
      if (!editComp) return null;
      try {
        var v = (key === '') ? editComp : editComp[key];
        return (v && (typeof v === 'object' || typeof v === 'function')) ? v : null;
      } catch (e0) { return null; }
    }

    function caretContainerName(key) { return (key === '') ? 'EditBox' : ('EditBox.' + key); }

    function captureNativeInputOf(node) {
      try {
        if (!node || !node.tagName) return;
        if (!/^(input|textarea)$/i.test(String(node.tagName))) return;
        st.nativeInput = node;
        st.nativeLost = false;
      } catch (e0) { warnSwallowed('32-chat-at/captureNativeInputOf', e0); }
    }

    function nativeInputOfCaptured() {
      var n = st.nativeInput || null;
      if (!n) return null;
      try { if (n.isConnected === false) { st.nativeInput = null; st.nativeLost = true; return null; } } catch (e0) { }
      return n;
    }

    // 选人后游戏会销毁旧 textarea 并在 focus() 后重建；旧节点 isConnected=false。
    // 必须重新找当前活着的输入框（activeElement → 活动 iframe → 文档中非助手面板的 input/textarea）。
    function liveNativeInputOf() {
      var cur = nativeInputOfCaptured();
      if (cur) return cur;
      var doc = null;
      try { doc = (typeof document !== 'undefined') ? document : null; } catch (e0) { doc = null; }
      if (!doc) return null;
      var helperRoot = null;
      try { helperRoot = (runtime && runtime.panels && runtime.panels.root) ? runtime.panels.root : null; } catch (eR) { helperRoot = null; }
      function selectable(el) {
        if (!el || el.disabled) return false;
        if (helperRoot && helperRoot.contains && helperRoot.contains(el)) return false;
        var tag = String(el.tagName || '').toUpperCase();
        if (tag === 'TEXTAREA') return true;
        if (tag !== 'INPUT') return false;
        var tp = String(el.type || 'text').toLowerCase();
        return tp === 'text' || tp === 'search' || tp === 'tel' || tp === 'url' || tp === 'password' || tp === 'email';
      }
      function lastMatch(d, sel) {
        try {
          var list = d.querySelectorAll ? d.querySelectorAll(sel) : null;
          for (var i = list ? list.length - 1 : -1; i >= 0; i--) {
            if (selectable(list[i])) return list[i];
          }
        } catch (eQ) { warnSwallowed('32-chat-at/liveNativeInputOf#query', eQ); }
        return null;
      }
      function pickFromDoc(d) {
        if (!d) return null;
        try {
          var ae = d.activeElement;
          if (selectable(ae)) return ae;
          // 优先 textarea（游戏聊天 EditBox 的原生输入是 textarea），再考虑可选中文本的 input
          var ta = lastMatch(d, 'textarea');
          if (ta) return ta;
          var inp = lastMatch(d, 'input');
          if (inp) return inp;
          if (ae && String(ae.tagName || '').toUpperCase() === 'IFRAME') {
            try {
              var cd = ae.contentDocument;
              var ae2 = cd && cd.activeElement;
              if (selectable(ae2)) return ae2;
              if (cd) {
                var ta2 = lastMatch(cd, 'textarea');
                if (ta2) return ta2;
                var inp2 = lastMatch(cd, 'input');
                if (inp2) return inp2;
              }
            } catch (eIf) { warnSwallowed('32-chat-at/liveNativeInputOf#iframe', eIf); }
          }
        } catch (eAe) { warnSwallowed('32-chat-at/liveNativeInputOf#active', eAe); }
        return null;
      }
      var got = pickFromDoc(doc);
      if (got) { st.nativeInput = got; st.nativeLost = false; return got; }
      try {
        var ifr = doc.querySelectorAll ? doc.querySelectorAll('iframe') : null;
        for (var j = 0; ifr && j < ifr.length; j++) {
          try {
            var g2 = pickFromDoc(ifr[j].contentDocument);
            if (g2) { st.nativeInput = g2; st.nativeLost = false; return g2; }
          } catch (eF) { warnSwallowed('32-chat-at/liveNativeInputOf#frame', eF); }
        }
      } catch (eF2) { warnSwallowed('32-chat-at/liveNativeInputOf#frames', eF2); }
      return null;
    }

    // EditBox 的程序化回填只改 Cocos string/label；原生 DOM input 的 value 可能还停在旧值（如 "@" 或空）。
    // 焦点回去了但用户继续输入时，Cocos 从旧 value 读起会立刻覆盖刚插入的 @名字 —— 先把 value 同步成当前文本。
    function syncNativeInputValueOf(editComp) {
      var n = liveNativeInputOf();
      if (!n || !editComp) return '';
      try {
        if (typeof n.value !== 'string') return '';
        var txt = textOf(editComp);
        if (n.value === txt) return 'match';
        n.value = txt;
        return 'synced';
      } catch (e0) { return 'err'; }
    }

    // 原生 DOM 层面的真实焦点：有 activeElement 且是我们捕获的 input 才算；读不到返回 null 交回旧口径。
    function nativeInputFocusedState() {
      var n = liveNativeInputOf();
      try {
        var doc = (typeof document !== 'undefined') ? document : null;
        var ae = doc && doc.activeElement ? doc.activeElement : null;
        if (!n) return null;
        if (ae === n) return true;
        try {
          if (n.ownerDocument && n.ownerDocument.activeElement === n) return true;
        } catch (eOwn) { }
        return (ae && String(ae.tagName || '').toUpperCase() === 'IFRAME') ? null : false;
      } catch (e0) { return null; }
    }

    function caretInputOf(editComp) {
      // 0) 优先用 keydown 捕到的真实输入框（浏览器键盘事件目标），最贴近用户正在输入的 DOM 节点。
      var captured = nativeInputOfCaptured();
      if (captured) {
        try {
          if (typeof captured.setSelectionRange === 'function') return { el: captured, via: 'keyTarget' };
        } catch (eCap) { }
      }
      var live = liveNativeInputOf();
      if (live) {
        try {
          if (typeof live.setSelectionRange === 'function') return { el: live, via: 'liveInput' };
        } catch (eLive) { }
      }
      // 1) 已知字段名（顺序稳定，日志里能直接看出是哪一种包装）
      for (var ci = 0; ci < CARET_CONTAINERS.length; ci++) {
        var key = CARET_CONTAINERS[ci];
        var holder = caretContainerOf(editComp, key);
        if (!holder) continue;
        for (var fi = 0; fi < CARET_INPUT_FIELDS.length; fi++) {
          var field = CARET_INPUT_FIELDS[fi];
          var v = null;
          try { v = holder[field]; } catch (eV) { v = null; }
          if (!v || typeof v !== 'object') continue;
          var viaField = caretContainerName(key) + '.' + field;
          try { if (typeof v.setSelectionRange === 'function') return { el: v, via: viaField }; } catch (eFn) { }
        }
      }
      // 2) 浅扫兜底：字段名又换了也能找到（只看 own keys 的值，不往 node / cc 里钻）
      for (var cj = 0; cj < CARET_CONTAINERS.length; cj++) {
        var key2 = CARET_CONTAINERS[cj];
        var holder2 = caretContainerOf(editComp, key2);
        if (!holder2) continue;
        var keys = null;
        try { keys = Object.keys(holder2); } catch (eK) { keys = null; }
        if (!keys) continue;
        for (var i = 0; i < keys.length; i++) {
          var kk = keys[i];
          var val = null;
          try { val = holder2[kk]; } catch (eVal) { val = null; }
          if (!val || typeof val !== 'object') continue;
          var viaScan = caretContainerName(key2) + '.' + kk + '(scan)';
          try { if (typeof val.setSelectionRange === 'function') return { el: val, via: viaScan }; } catch (eFn2) { }
        }
      }
      return null;
    }

    function caretToEndOf(editComp) {
      var len = textOf(editComp).length;
      var cands = [];
      try {
        if (nativeInputOfCaptured()) cands.push(['keyTarget.setSelectionRange', nativeInputOfCaptured()]);
        if (editComp) {
          cands.push(['EditBox.setSelectionRange', editComp]);
          cands.push(['EditBox._impl', editComp._impl]);
          cands.push(['EditBox._editBoxImpl', editComp._editBoxImpl]);
          cands.push(['EditBox._nativeInput', editComp._nativeInput]);
        }
      } catch (e0) { warnSwallowed('32-chat-at/caretToEndOf', e0); }
      for (var i = 0; i < cands.length; i++) {
        var tgt = cands[i][1];
        try {
          if (tgt && typeof tgt.setSelectionRange === 'function') { tgt.setSelectionRange(len, len); return cands[i][0]; }
        } catch (e1) { }
      }
      var found = null;
      try { found = caretInputOf(editComp); } catch (e2) { found = null; }
      if (found && found.el) {
        try { found.el.setSelectionRange(len, len); return found.via; } catch (e3) { }
      }
      return 'no-caret-api';
    }

    // 组件 focus() 只把 cc 侧的编辑态点起来：真机里原生 input 可能还没拿到焦点（回到输入框
    // 点不动 / 光标不在末尾）。找到真实原生 input 就再对补一次 focus()（有就调、没有就跳过）。
    function focusNativeInputOf(nativeInput, out) {
      if (!nativeInput || !nativeInput.el) return;
      try {
        if (typeof nativeInput.el.focus !== 'function') return;
        nativeInput.el.focus();
        out.nativeFocus = 'called:' + nativeInput.via;
      } catch (eNf) {
        out.nativeFocus = 'throw:' + truncText(errMsgOf(eNf), 40);
      }
    }

    function chatViewOwnerCompOf() {
      var start = st.editBoxNode || (st.editComp && st.editComp.node) || null;
      if (!st.ownerComp || typeof st.ownerComp.onInputBoxTouchEnd !== 'function') {
        var o1 = null;
        try { o1 = atHandlerOwnerOf(start, 'onInputBoxTouchEnd') || atHandlerOwnerOf(start, 'onClickSwitchToKeyboard'); } catch (eO1) { o1 = null; }
        if (o1 && o1.comp) st.ownerComp = o1.comp;
      }
      return st.ownerComp || null;
    }

    function restoreInputViaOfficial() {
      var oc = chatViewOwnerCompOf();
      if (!oc) return 'no-chat-view';
      try {
        if (typeof oc.onInputBoxTouchEnd === 'function') {
          oc.onInputBoxTouchEnd();
          return 'chatView.onInputBoxTouchEnd';
        }
        if (typeof oc.onClickSwitchToKeyboard === 'function') {
          oc.onClickSwitchToKeyboard();
          return 'chatView.onClickSwitchToKeyboard';
        }
      } catch (eRestore) {
        warnSwallowed('32-chat-at/restoreInputViaOfficial', eRestore);
        return 'throw';
      }
      return 'no-official-method';
    }

    function syncAfterOfficialRestore() {
      var out = { focused: false, via: '', skipped: '', caret: 'no-caret-api', nativeFocus: '', sync: '' };
      var editComp = st.editComp;
      if (!editComp) { out.skipped = 'no-edit-comp'; return out; }
      var live = liveNativeInputOf();
      if (!live) { out.skipped = 'no-native-input'; return out; }
      out.sync = syncNativeInputValueOf(editComp);
      focusNativeInputOf({ el: live, via: 'officialRestore.nativeInput' }, out);
      out.caret = caretToEndOf(editComp);
      out.focused = true;
      out.via = 'officialRestore';
      return out;
    }

    function focusEditBox() {
      var out = { ok: false, via: '', caret: '', err: '', comp: '', nativeFocus: '', sync: '' };
      var editComp = st.editComp;
      out.comp = editComp ? editBoxNameOf(editComp) : 'no-editbox-comp';
      try {
        // 官方恢复输入的写法就是 content.focus()（refillRecallMessage / _switchToKeyboardFromEmojiOrIdle）。
        // 这里必须作用在真正的 EditBox 上：拿不到 content 的组件（UIChatChannel）不算成功。
        if (editComp && typeof editComp.focus === 'function') {
          editComp.focus();
          out.via = 'EditBox.focus';
        } else if (editComp && editComp._impl && typeof editComp._impl.focus === 'function') {
          // content.focus 不存在时才退到包装层（_impl / _editBoxImpl）自己的 focus。
          editComp._impl.focus();
          out.via = 'EditBox._impl.focus';
        } else if (editComp && editComp._editBoxImpl && typeof editComp._editBoxImpl.focus === 'function') {
          editComp._editBoxImpl.focus();
          out.via = 'EditBox._editBoxImpl.focus';
        } else if (st.editBoxNode && typeof st.editBoxNode.focus === 'function') {
          st.editBoxNode.focus();
          out.via = 'node.focus';
        } else {
          out.err = editComp ? 'no-focus-method' : 'no-editbox-comp';
        }
        // focus() 之后再找当前活着的原生输入框：旧 keyTarget 可能已被游戏移除（conn0），
        // Cocos 会重建一个新 textarea；对活节点同步 value、聚焦并把光标移到末尾。
        var live = liveNativeInputOf();
        if (!live && st.nativeLost && editComp && typeof editComp.blur === 'function' && typeof editComp.focus === 'function') {
          // Cocos 仍记着 focused=true 时 focus() 不会重建原生输入框；先 blur 再 focus 逼它重建。
          try {
            editComp.blur();
            editComp.focus();
            out.via = 'EditBox.focus+blurFocus';
            live = liveNativeInputOf();
            if (live) st.nativeLost = false;
          } catch (eForce) { warnSwallowed('32-chat-at/focusEditBox#force', eForce); }
        }
        if (!live && st.nativeLost && st.ownerComp) {
          try {
            var oc = st.ownerComp;
            if (typeof oc.onClickSwitchToKeyboard === 'function') {
              oc.onClickSwitchToKeyboard();
              out.via = 'chatView.onClickSwitchToKeyboard';
              live = liveNativeInputOf();
            } else if (typeof oc._switchToKeyboardFromEmojiOrIdle === 'function') {
              oc._switchToKeyboardFromEmojiOrIdle();
              out.via = 'chatView._switchToKeyboardFromEmojiOrIdle';
              live = liveNativeInputOf();
            }
          } catch (eSw) { warnSwallowed('32-chat-at/focusEditBox#switch', eSw); }
        }
        var pre = null;
        if (live) {
          try { pre = caretInputOf(editComp); } catch (ePre) { pre = null; }
          out.sync = syncNativeInputValueOf(editComp);
          focusNativeInputOf({ el: live, via: (pre && pre.el === live) ? pre.via : 'liveInput' }, out);
        } else {
          // 没有活 DOM 输入时退回组件包装层候选（单测/包装字段场景）
          try { pre = caretInputOf(editComp); } catch (ePre2) { pre = null; }
          if (pre && pre.el) focusNativeInputOf(pre, out);
        }
        if (!out.via && !live && !pre) {
          out.err = editComp ? 'no-focus-method' : 'no-editbox-comp';
        }
        out.caret = caretToEndOf(editComp);
        out.ok = !!out.via;
      } catch (e) { out.err = truncText(errMsgOf(e), 40); }
      st.lastFocus = out.via ? (out.via + '|caret:' + out.caret) : ('failed:' + out.err);
      return out;
    }

    // EditBox 还在不在可聚焦的节点上：节点被销毁/失活就别再抢焦点了。
    function editCompAlive(editComp) {
      if (!editComp) return false;
      try {
        var n = editComp.node || null;
        if (!n) return true;
        if (n.isValid === false) return false;
        if (n.activeInHierarchy === false) return false;
      } catch (e0) { return true; }
      return true;
    }

    // 焦点是否已被别的输入框占着（玩家自己去点了别的 input 就别抢回来）。
    function otherInputFocused(target) {
      try {
        var doc = (typeof document !== 'undefined') ? document : null;
        var ae = doc && doc.activeElement ? doc.activeElement : null;
        if (!ae || ae === target) return false;
        return /^(input|textarea)$/i.test(String(ae.tagName || ''));
      } catch (e0) { return false; }
    }

    // 官方 addAtMember 只写文本不还焦点，ChatAtList.closePage 又和我们挂在同一个事件上
    // （顺序可能让我们先跑）；而且我们立即 focus 之后，列表的 touch/销毁还会再 blur 一次
    // —— 所以重试不能因为 isFocused() 恰好为 true 就跳过（那正是「选完还是点不动」的来源）。
    // 官方恢复输入的写法就是 scheduleOnce(() => content.focus(), 0)：无条件补一拍。
    function retryFocusOnce() {
      var out = { focused: false, via: '', skipped: '' };
      var editComp = st.editComp;
      if (!editComp) { out.skipped = 'no-edit-comp'; return out; }
      if (!editCompAlive(editComp)) { out.skipped = 'edit-comp-gone'; return out; }
      if (otherInputFocused(editComp.node || null)) { out.skipped = 'other-input-focused'; return out; }
      if (st.officialRestoreVia) {
        var so = syncAfterOfficialRestore();
        if (!so.focused) restoreInputViaOfficial();
        out.focused = so.focused; out.via = so.via || ''; out.skipped = so.skipped || '';
        return out;
      }
      var f = focusEditBox();
      out.focused = !!f.ok;
      out.via = f.via || ('failed:' + f.err);
      if (!f.ok) out.skipped = out.via;
      return out;
    }

    // 第二拍（约 120ms）：专治「0ms 补焦之后列表 closePage 才真正收尾，又把焦点 blur 掉」。
    // 此时若 isFocused() 明确为 true 就说明焦点已经回来了，不必再动。
    function retryFocusLate() {
      var out = { focused: false, via: '', skipped: '' };
      var editComp = st.editComp;
      if (!editComp) { out.skipped = 'no-edit-comp'; return out; }
      if (!editCompAlive(editComp)) { out.skipped = 'edit-comp-gone'; return out; }
      if (otherInputFocused(editComp.node || null)) { out.skipped = 'other-input-focused'; return out; }
      var focused = null;
      var nativeState = nativeInputFocusedState();
      if (nativeState === true) focused = true;
      else if (nativeState === false) focused = false; // DOM 明确不在我们输入框上：即使 Cocos isFocused 为 true 也要补焦
      else {
        try { if (typeof editComp.isFocused === 'function') focused = !!editComp.isFocused(); } catch (eF) { focused = null; }
      }
      // Cocos isFocused()=true 但原生 input 已被游戏销毁时仍要继续补焦（否则选人后无法继续输入）。
      if (st.officialRestoreVia) {
        var so = syncAfterOfficialRestore();
        if (!so.focused) restoreInputViaOfficial();
        out.focused = so.focused; out.via = so.via || ''; out.skipped = so.skipped || '';
        return out;
      }
      if (focused === true && !st.nativeLost) { out.skipped = 'already-focused'; return out; }
      var f = focusEditBox();
      out.focused = !!f.ok;
      out.via = f.via || ('failed:' + f.err);
      if (!f.ok) out.skipped = out.via;
      return out;
    }

    function clearFocusRetryTimers() {
      var list = st.focusRetryTimers || [];
      for (var i = 0; i < list.length; i++) { try { clearTimeout(list[i]); } catch (e0) { } }
      st.focusRetryTimers = [];
    }

    function scheduleFocusRetry() {
      var out = { scheduled: false, skipped: '', focused: false, via: '', tag: '', late: '' };
      if (!st.editComp) { out.skipped = 'no-edit-comp'; return out; }
      if (!editCompAlive(st.editComp)) { out.skipped = 'edit-comp-gone'; return out; }
      clearFocusRetryTimers();
      var timers = [];
      try {
        timers.push(setTimeout(function () {
          try {
            var r = retryFocusOnce();
            if (r.focused) { out.focused = true; out.via = r.via; out.tag = 't0'; st.lastFocusRetry = 't0:' + r.via; }
            else { out.skipped = r.skipped; st.lastFocusRetry = 't0:skipped:' + r.skipped; }
            Logger.info('chat/at', 'focus retry', {
              tick: 't0', focused: r.focused, via: r.via, skipped: r.skipped,
              compName: st.viewCompName, editComp: st.editComp ? editBoxNameOf(st.editComp) : 'none',
              editBoxVia: st.editBoxVia
            });
          } catch (eAll) { out.skipped = 'throw'; }
        }, FOCUS_RETRY_MS));
        timers.push(setTimeout(function () {
          try {
            var r2 = retryFocusLate();
            out.late = r2.focused ? ('focused:' + r2.via) : ('skipped:' + r2.skipped);
            if (r2.focused) out.focused = true;
            st.lastFocusRetry = 'late:' + (r2.focused ? r2.via : ('skipped:' + r2.skipped));
            Logger.info('chat/at', 'focus retry', {
              tick: 'late', ms: FOCUS_RETRY_LATE_MS, focused: r2.focused, via: r2.via, skipped: r2.skipped,
              compName: st.viewCompName, editBoxVia: st.editBoxVia
            });
          } catch (eLate) { warnSwallowed('32-chat-at/retryFocusLate', eLate); }
        }, FOCUS_RETRY_LATE_MS));
        FOCUS_RETRY_RECOVER_MS.forEach(function (msR) {
          timers.push(setTimeout(function () {
            try {
              if (!st.editComp || !editCompAlive(st.editComp)) return;
              var rr = retryFocusLate();
              if (rr.focused) {
                st.lastFocusRetry = 'recover+' + msR + ':' + rr.via;
                Logger.info('chat/at', 'focus retry', {
                  tick: 'recover', ms: msR, focused: true, via: rr.via, skipped: rr.skipped,
                  compName: st.viewCompName, editBoxVia: st.editBoxVia
                });
              }
            } catch (eRec) { warnSwallowed('32-chat-at/focusRecover', eRec); }
          }, msR));
        });
        st.focusRetryTimers = timers;
        out.scheduled = true;
      } catch (e0) { out.skipped = 'no-timer'; }
      return out;
    }

    // 官方 addAtMember 的全部副作用：atUserIds（去重累加）、atAll、saveInput、recalculateHeight。
    // 只有在我们接管回填（拿不到官方处理器）时才需要自己补，避免与官方重复执行。
    function mirrorAtSideEffects(users, atAll) {
      var out = { via: '', ids: 0, atAll: false, saved: false, height: false };
      var owner = atHandlerOwnerOf(st.editBoxNode, 'saveInput');
      if (!owner || !owner.comp) owner = atHandlerOwnerOf(st.editBoxNode, 'addAtMember');
      var comp = owner ? owner.comp : null;
      if (!comp) return out;
      out.via = ctorNameOfComp(comp) || 'owner';
      try {
        if (!comp.atUserIds || typeof comp.atUserIds.push !== 'function') comp.atUserIds = [];
        for (var i = 0; i < users.length; i++) {
          var u = users[i];
          if (!u) continue;
          var dup = false;
          for (var j = 0; j < comp.atUserIds.length; j++) {
            if (comp.atUserIds[j] && comp.atUserIds[j].userId === u.userId) { dup = true; break; }
          }
          if (!dup) { comp.atUserIds.push(u); out.ids++; }
        }
      } catch (e0) { warnSwallowed('32-chat-at/mirrorAtSideEffects', e0); }
      try { if (atAll) { comp.atAll = true; out.atAll = true; } } catch (e1) { }
      try { if (typeof comp.saveInput === 'function') { comp.saveInput(); out.saved = true; } } catch (e2) { }
      try {
        var eb = comp._expandableEditBox;
        if (eb && typeof eb.recalculateHeight === 'function') { eb.recalculateHeight(); out.height = true; }
      } catch (e3) { warnSwallowed('32-chat-at/mirrorAtSideEffects', e3); }
      return out;
    }

    // 点选回调：官方 UIChatView 已经订阅同一事件并完成回填（addAtMember → _setContentText +
    // saveInput + recalculateHeight），这里再调一次就是双写（"@张三 张三 "）。
    // 所以我们只观察、不写文本：有官方处理器时把「已由官方回填」记下来，
    // 只有拿不到官方处理器时才自己兜底拼一次，并补齐官方的副作用。
    function onAtResult(atUsers, atAll) {
      var out = { users: 0, atAll: !!atAll, refill: '', focus: '', caret: '', focusRetry: '', atAllText: '', sides: '' };
      try {
        var list = (atUsers && typeof atUsers.length === 'number') ? atUsers : [];
        out.users = list.length;
        var owner = atHandlerOwnerOf(st.editBoxNode, 'addAtMember');
        // 只有「我们确实订阅到了总线」且「官方处理器存在」时才认定官方会回填：
        // 没有总线时官方也收不到事件，必须由我们兜底，否则点选后什么都不发生。
        if (st.atBusCb && owner && owner.comp && typeof owner.comp.addAtMember === 'function') {
          // 官方已在总线上完成回填：不重复调用，只标注来源。
          out.refill = 'official:addAtMember';
        } else {
          var cur = textOf(st.editComp);
          var prefix = cur.length && cur.charAt(cur.length - 1) === '@' ? cur : (cur + '@');
          var add = '';
          for (var i = 0; i < list.length; i++) {
            var nm = list[i] && list[i].userName ? String(list[i].userName) : '';
            if (nm) add += nm + ' ';
          }
          if (atAll) {
            var allTxt = langContentOf('ChannelToAll');
            out.atAllText = allTxt ? 'found' : 'empty';
            add += allTxt + ' ';
          }
          if (add) {
            var w = setEditText(null, st.editComp, prefix + add);
            out.refill = 'manual:' + w.via + (w.ok ? '' : ':failed');
            var s = mirrorAtSideEffects(list, !!atAll);
            out.sides = s.via + (s.ids ? '+ids:' + s.ids : '') + (s.atAll ? '+all' : '')
              + (s.saved ? '+save' : '') + (s.height ? '+height' : '');
          } else out.refill = 'nothing-to-add';
        }
        out.restoreVia = restoreInputViaOfficial();
        st.officialRestoreVia = (out.restoreVia.indexOf('chatView.') === 0) ? out.restoreVia : '';
        if (st.officialRestoreVia) {
          var s0 = syncAfterOfficialRestore();
          out.focus = st.officialRestoreVia;
          out.caret = s0.caret;
          out.nativeFocus = s0.nativeFocus || '';
          out.sync = s0.sync || '';
        } else {
          var f = focusEditBox();
          out.focus = f.via || ('failed:' + f.err);
          out.caret = f.caret;
          out.nativeFocus = f.nativeFocus || '';
          out.sync = f.sync || '';
        }
        var retry = scheduleFocusRetry();
        out.focusRetry = retry.scheduled ? 'scheduled' : ('skipped:' + retry.skipped);
        // 点选后列表不一定已经销毁：不当场停表/退订，交给 tickAtWatch 统一按「节点消失」判关闭。
        // 但玩家点完通常马上就选了，这里补一拍，让关闭（或仍在开）立刻反映到状态上。
        tickAtWatch();
      } catch (eAll) { out.refill = 'throw:' + truncText(errMsgOf(eAll), 40); }
      Logger.info('chat/at', 'at member selected', {
        users: out.users, atAll: out.atAll, refill: out.refill, atAllText: out.atAllText,
        sides: out.sides, focus: out.focus, focusRetry: out.focusRetry, caret: out.caret,
        compName: st.viewCompName, compVia: st.viewCompVia,
        editBox: st.editComp ? editBoxNameOf(st.editComp) : 'no-editbox-comp',
        editBoxVia: st.editBoxVia,
        text: truncText(textOf(st.editComp), 40)
      });
      return out;
    }

    // 列表被取消/关闭也要还焦点：blur 过之后不还，输入框就点不动了。
    // 关闭的唯一判据是「列表节点消失」（或超时）：点选回调里不能直接停表，
    // 否则残留的 ChatAtList 会让下一次 @ 被判成 list-already-open。
    function tickAtWatch() {
      st.atWatchTicks++;
      var node = chatAtListNodeOf();
      if (node) {
        st.atListNode = node;
        if (!st.atListRaised) {
          var rr = raiseToListTop('');
          st.atListRaised = !!rr.raised;
        }
        return 'open';
      }
      if (st.atWatchTicks > WATCH_MAX_TICKS) { releaseAtSession(); return 'timeout'; }
      // 列表可能还没实例化：先给 10 拍宽限，见过之后再消失才算关闭。
      if (!st.atListNode && st.atWatchTicks < 10) return 'pending';
      releaseAtSession();
      // 关闭（含取消选择）也统一走官方入口，避免回到旧的 EditBox.focus 路径导致无法输入。
      var rvClose = restoreInputViaOfficial();
      var useOfficialClose = (rvClose.indexOf('chatView.') === 0);
      var fClose = null;
      if (useOfficialClose) {
        st.officialRestoreVia = rvClose;
        fClose = syncAfterOfficialRestore();
        if (!fClose.focused) scheduleFocusRetry();
      } else {
        fClose = focusEditBox();
      }
      Logger.info('chat/at', 'at list closed', {
        focus: useOfficialClose ? rvClose : (fClose.via || ('failed:' + fClose.err)), ok: useOfficialClose ? true : fClose.ok,
        caret: fClose.caret, ticks: st.atWatchTicks, seenList: !!st.atListNode
      });
      return 'closed';
    }

    function startAtWatch() {
      stopAtWatch();
      st.atWatchTicks = 0;
      st.atListNode = chatAtListNodeOf();
      try { st.atWatchTimer = setInterval(tickAtWatch, WATCH_MS); } catch (e0) { st.atWatchTimer = null; }
    }

    function stopAtWatch() {
      if (st.atWatchTimer !== null) { try { clearInterval(st.atWatchTimer); } catch (e0) { } }
      st.atWatchTimer = null;
    }

    function openAtList(reason) {
      var out = {
        opened: false, attached: false, reason: String(reason || ''), channel: null, via: '', err: '',
        blurResult: '', layer: null, channelName: '', atResult: '', subResult: ''
      };
      try {
        var now = Date.now();
        if (!cfgEnabled()) { out.err = 'disabled'; return out; }
        if ((now - (st.lastOpenAt || 0)) < MIN_OPEN_GAP_MS) { out.err = 'throttled'; return out; }
        var comp = chatChannelComponentOf();
        var channel = currentChannelOf(comp);
        out.channel = channel;
        var chk = atChannelOk(channel);
        out.channelName = chk.name || '';
        if (!chk.ok) {
          out.err = 'channel-not-alliance';
          if (logThrottleAtOk('chat/at:ch', 30000)) {
            Logger.info('chat/at', 'at list: non-alliance', { reason: out.reason, channel: channel, channelVia: chk.via, channelName: '' });
          }
          return out;
        }
        // 官方那条路径（输入 @ 触发 onEditboxTextChanged）已经开过列表时不再开第二个。
        //   · 我们自己的会话还活着（watcher + 订阅）→ 跳过（防重复打开 / 防重复订阅）；
        //   · 不是我们开的（官方自己 blur + showView 弹的）→ 接管：补 editComp / 订阅 / watcher，
        //     否则选中或取消关闭后没有任何代码还焦点，输入框会一直保持 blur。
        var existing = chatAtListNodeOf();
        if (existing) {
          if (st.atWatchTimer !== null && st.atBusCb) {
            out.err = 'list-already-open';
            if (logThrottleAtOk('chat/at:dup', 30000)) {
              Logger.info('chat/at', 'at list already open, skip', { reason: out.reason, channel: channel });
            }
            return out;
          }
          var att = attachExistingAtList(existing, comp, channel, now, out.reason);
          out.opened = true;
          out.attached = att.ok;
          out.via = 'existing-list-attach';
          // 官方已经 blur 过、@ 也是玩家自己敲进去的：这两步一律不做（做了就是重复写 / 二次失焦）。
          out.blurResult = 'skipped:official-first';
          out.atResult = 'skipped:official-first';
          out.subResult = att.subResult;
          out.layer = att.layer;
          if (att.ok) {
            if (logThrottleAtOk('chat/at:attach', 30000)) {
              Logger.info('chat/at', 'at list already open, attached (official path)', {
                reason: out.reason, channel: channel, channelName: out.channelName, via: out.via,
                compName: att.compName || st.viewCompName, compVia: st.viewCompVia,
                editBox: att.editBox, editBoxVia: att.editBoxVia || st.editBoxVia,
                sub: out.subResult, at: out.atResult,
                nodeName: att.layer ? att.layer.nodeName : '',
                siblingIndex: att.layer ? att.layer.siblingIndex : null,
                parentPath: att.layer ? att.layer.parentPath : '',
                childCount: att.layer ? att.layer.childCount : null,
                watching: st.atWatchTimer !== null
              });
            }
          } else {
            out.err = 'attach-failed:' + att.err;
            Logger.warn('chat/at', 'at attach failed', {
              reason: out.reason, err: out.err, channel: channel, channelName: out.channelName
            });
          }
          return out;
        }
        var bound = bindEditBoxOf(comp);
        var editComp = bound.editComp;
        var editNode = bound.editNode;
        // blur 前先记下当前真正持焦的 DOM 输入框（keydown target 之外的二次兜底；
        // Cocos 某些包装下 keydown target 不是实际接收键盘的 input）。
        try {
          var aeNow = (typeof document !== 'undefined') ? document.activeElement : null;
          captureNativeInputOf(aeNow);
          if (!st.nativeInput && editNode) {
            try { captureNativeInputOf(editNode); } catch (eN2) { }
          }
        } catch (eAe) { warnSwallowed('32-chat-at/openAtList', eAe); }
        var owner = atHandlerOwnerOf(editNode || (comp && comp.node), 'onShowAtMemberList');
        var cvOwner = atHandlerOwnerOf(editNode || (comp && comp.node), 'onInputBoxTouchEnd')
          || atHandlerOwnerOf(editNode || (comp && comp.node), 'onClickSwitchToKeyboard');
        st.ownerComp = (cvOwner && cvOwner.comp) ? cvOwner.comp : ((owner && owner.comp) ? owner.comp : null);
        // 先订阅回填事件，避免列表刚开就被点选时漏掉结果。
        var sub = subscribeAtResult();
        out.subResult = sub.ok ? sub.via : ('failed:' + sub.err);
        // PC 上必须 blur 才能收起游戏输入弹窗，否则弹窗盖住 @ 列表；选人后再走官方入口恢复。
        // PC 行内输入 blur 后原生 textarea 被销毁，Cocos 官方 focus 无法重建（PC 真机日志确认）；
        // 所以 PC 保留焦点，靠把 ChatAtList 提到输入框之上避免遮挡；手机保持 blur + 官方恢复。
        if (isDesktopBrowserUa()) {
          out.blurResult = 'skipped:pc-keep-native';
        } else try {
          if (editComp && typeof editComp.blur === 'function') {
            editComp.blur();
            out.blurResult = 'called:EditBox.blur';
          } else if (editNode && typeof editNode.blur === 'function') {
            editNode.blur();
            out.blurResult = 'called:node.blur';
          } else out.blurResult = editComp ? 'no-blur-method' : 'no-editbox-comp';
        } catch (eBlur) { out.blurResult = 'throw:' + truncText(errMsgOf(eBlur), 40); }
        // 必须在 blur 之后写：EditBox 失焦时会用原生输入框的值覆盖 string，先写会被冲掉。
        var cur = textOf(editComp);
        if (cur.length && cur.charAt(cur.length - 1) === '@') {
          out.atResult = 'already:@';
        } else {
          var w = setEditText(owner ? owner.comp : null, editComp, cur + '@');
          out.atResult = (w.ok ? 'written' : 'failed') + ':' + w.via + (w.labelSynced ? '+label' : '') + (w.saved ? '+save' : '');
        }

        // 1) 官方事件路径：UIChatView.onShowAtMemberList 才是 ChatAtList 的真正打开点。
        if (owner && owner.comp) {
          try {
            owner.comp.onShowAtMemberList(null, channel);
            out.opened = true;
            out.via = 'UIChatView.onShowAtMemberList';
          } catch (eHandler) {
            out.err = 'handler-throw:' + truncText(errMsgOf(eHandler), 40);
          }
        }
        // 2) 回退：直接开 ChatAtList 视图（与官方 onShowAtMemberList 内 showView 的参数一致）。
        if (!out.opened) {
          var vfInst = viewFactoryOf();
          if (vfInst && typeof vfInst.showView === 'function') {
            vfInst.showView('ChatAtList', { channel: channel });
            out.opened = true;
            out.via = 'ViewFactory.showView(ChatAtList)';
          } else if (!out.err) out.err = 'no-view-factory';
        }
        if (out.opened) {
          st.lastOpenAt = now;
          st.openCount++;
          st.lastChannel = channel;
          st.lastReason = out.reason;
          st.lastWrite = out.atResult;
          // 无论走哪条路径，都把列表提到最上层并记录真实层级。
          // 官方会先 t.blur() 再 emit：拿到处理器前先记下输入框节点路径，列表打开后按它定位再提升。
          var ebPath = '';
          try { ebPath = editNode ? SceneWalker.pathOf(editNode) : ''; } catch (eP) { ebPath = ''; }
          out.layer = raiseToListTop('');
          st.lastLayer = out.layer;
          st.lastPath = ebPath;
          startAtWatch();
          Logger.info('chat/at', 'alliance at list opened', {
            reason: out.reason, channel: channel, channelName: out.channelName, via: out.via, opened: true,
            compName: st.viewCompName, compVia: st.viewCompVia,
            editBox: bound.editBox, editBoxVia: bound.via,
            blurResult: out.blurResult, at: out.atResult, sub: out.subResult,
            nodeName: out.layer ? out.layer.nodeName : '', siblingIndex: out.layer ? out.layer.siblingIndex : null,
            parentPath: out.layer ? out.layer.parentPath : '', childCount: out.layer ? out.layer.childCount : null,
            siblingIndexAfter: out.layer ? out.layer.siblingIndexAfter : null,
            raiseVia: out.layer ? out.layer.via : ''
          });
        } else {
          // 打开失败：没有列表可等，退订并还焦点（前面已经 blur 过）。
          releaseAtSession();
          var fFail = focusEditBox();
          if (logThrottleAtOk('chat/at:fail|' + out.err, 30000)) {
            Logger.warn('chat/at', 'at list open failed', {
              reason: out.reason, err: out.err, channel: channel, channelName: out.channelName,
              blurResult: out.blurResult, at: out.atResult, sub: out.subResult, focus: fFail.via || ('failed:' + fFail.err)
            });
          }
        }
      } catch (eAll) {
        out.err = truncText(errMsgOf(eAll), 80);
        st.lastErr = out.err;
        Logger.warn('chat/at', 'at list open error', { reason: out.reason, err: out.err });
      }
      return out;
    }

    // 与 logThrottleOk 同语义，但节流表留在本模块内（测试里也能观察到）。
    var _atLogAt = {};
    function logThrottleAtOk(key, gapMs) {
      var k = String(key || '');
      var now = Date.now();
      var last = _atLogAt[k] || 0;
      if (now - last < (gapMs || 5000)) return false;
      _atLogAt[k] = now;
      return true;
    }

    function shouldHandleAt(e) {
      if (!cfgEnabled()) return false;
      var key = e && e.key ? String(e.key) : '';
      if (key !== '@') return false;
      var tgt = e && e.target ? e.target : null;
      var tag = tgt && tgt.tagName ? String(tgt.tagName).toLowerCase() : '';
      if (tag !== 'input' && tag !== 'textarea') return false;
      // helper 面板自己的输入框不触发游戏成员列表（例如手工绑定角色 ID）。
      try {
        var proot = runtime.panels ? runtime.panels.root : null;
        if (proot && typeof proot.contains === 'function' && proot.contains(tgt)) return false;
      } catch (ePanel) { warnSwallowed('32-chat-at/shouldHandleAt', ePanel); }
      return !!chatChannelComponentOf();
    }

    // 去抖：连敲 / 按住 @ 重复触发 keydown 时只留一个待触发的打开动作（老的先清掉）。
    function clearPendingKeyOpen() {
      if (st.keyTimer === null) return false;
      var t = st.keyTimer;
      st.keyTimer = null;
      try { clearTimeout(t); } catch (e0) { }
      return true;
    }

    // 结算待触发的 @：延时窗口到了（或测试直接驱动）才会真的去开列表。
    function flushPendingKeyOpen() {
      if (st.keyTimer === null) return { ran: false, reason: 'no-pending-key', out: null };
      var t = st.keyTimer;
      st.keyTimer = null;
      try { clearTimeout(t); } catch (e0) { }
      var out = null;
      try { out = openAtList('key:@'); } catch (e1) { warnSwallowed('32-chat-at/flushPendingKeyOpen', e1); }
      st.keyOpens = (st.keyOpens || 0) + 1;
      return { ran: true, reason: 'flushed', out: out };
    }

    function onKeyDown(e) {
      try {
        if (!shouldHandleAt(e)) return;
        captureNativeInputOf(e && e.target ? e.target : null);
        // 不 preventDefault：@ 必须由游戏/浏览器原生写进输入框（自己 blur + 写字符串会破坏
        // 原生输入、IME 与官方 previousText 状态）。这里只排一个延迟打开。
        clearPendingKeyOpen();
        st.keyTimer = setTimeout(function () {
          try { flushPendingKeyOpen(); } catch (e0) { warnSwallowed('32-chat-at/onKeyDown', e0); }
        }, KEY_OPEN_DELAY_MS);
      } catch (eAll) { warnSwallowed('32-chat-at/onKeyDown', eAll); }
    }

    function install(reason) {
      if (st.installed) return { ok: true, via: st.via, already: true };
      var out = { ok: false, via: '', reason: String(reason || ''), err: '' };
      try {
        window.addEventListener('keydown', onKeyDown, true);
        st.keyBound = true;
        st.installed = true;
        st.via = 'window.addEventListener(keydown,capture)';
        out.ok = true;
        out.via = st.via;
        Logger.info('chat/at', 'chat at helper installed', { reason: out.reason, via: st.via });
      } catch (e) {
        out.err = truncText(errMsgOf(e), 80);
        st.lastErr = out.err;
        Logger.warn('chat/at', 'chat at install failed', { reason: out.reason, err: out.err });
      }
      return out;
    }

    function uninstall(reason) {
      // 哪怕当前没装上，也不留待触发的 @（半装/半关状态下会漏开一次列表）。
      clearPendingKeyOpen();
      if (!st.installed) return { ok: true, already: true };
      try { window.removeEventListener('keydown', onKeyDown, true); } catch (e0) { }
      clearFocusRetryTimers();
      releaseAtSession();
      st.nativeInput = null;
      st.nativeLost = false;
      st.ownerComp = null;
      st.officialRestoreVia = '';
      st.keyBound = false;
      st.installed = false;
      st.via = '';
      Logger.info('chat/at', 'chat at helper removed', { reason: String(reason || '') });
      return { ok: true };
    }

    function syncWithConfig(reason) {
      if (cfgEnabled()) return install(reason || 'config');
      return uninstall(reason || 'config');
    }

    function state() {
      return {
        enabled: cfgEnabled(), installed: st.installed, via: st.via,
        openCount: st.openCount, lastOpenAt: st.lastOpenAt,
        lastChannel: st.lastChannel, lastReason: st.lastReason, lastErr: st.lastErr,
        lastLayer: st.lastLayer, lastWrite: st.lastWrite, lastFocus: st.lastFocus,
        // 真机定位：输入视图组件名 / 认定信号 / editComp 来源 / 最近一次补焦结果。
        compName: st.viewCompName, compVia: st.viewCompVia, editBoxVia: st.editBoxVia,
        lastFocusRetry: st.lastFocusRetry,
        editBox: st.editComp ? editBoxNameOf(st.editComp) : 'no-editbox-comp',
        subscribed: !!st.atBusCb, watching: st.atWatchTimer !== null,
        // keydown 去抖窗口：keyPending=延时中（还没开列表），keyOpens=已结算次数。
        keyPending: st.keyTimer !== null, keyOpens: st.keyOpens || 0
      };
    }

    return {
      install: install, uninstall: uninstall, syncWithConfig: syncWithConfig,
      state: state, _enabled: cfgEnabled, _openAtList: openAtList, _shouldHandleAt: shouldHandleAt,
      _chatChannelComponentOf: chatChannelComponentOf, _atHandlerOwnerOf: atHandlerOwnerOf,
      _chatAtListNodeOf: chatAtListNodeOf, _chatViewSignalOf: chatViewSignalOf,
      _attachExistingAtList: attachExistingAtList, _scheduleFocusRetry: scheduleFocusRetry,
      _layerInfoOf: layerInfoOf, _raiseToListTop: raiseToListTop,
      _subscribeAtResult: subscribeAtResult, _unsubscribeAtResult: unsubscribeAtResult,
      _releaseAtSession: releaseAtSession, _onAtResult: onAtResult, _focusEditBox: focusEditBox,
      _tickAtWatch: tickAtWatch, _startAtWatch: startAtWatch, _stopAtWatch: stopAtWatch,
      _setEditText: setEditText, _AT_EVENT_KEY: AT_EVENT_KEY,
      _AT_CHANNEL_NAMES: AT_CHANNEL_NAMES,
      _FOCUS_RETRY_MS: FOCUS_RETRY_MS, _FOCUS_RETRY_LATE_MS: FOCUS_RETRY_LATE_MS,
      _KEY_OPEN_DELAY_MS: KEY_OPEN_DELAY_MS, _onKeyDown: onKeyDown,
      _flushPendingKeyOpen: flushPendingKeyOpen, _clearPendingKeyOpen: clearPendingKeyOpen,
      _caretToEndOf: caretToEndOf, _caretInputOf: caretInputOf,
      _CARET_INPUT_FIELDS: CARET_INPUT_FIELDS
    };
  })();
