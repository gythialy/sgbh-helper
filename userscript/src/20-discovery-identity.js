  var FrameDiscovery = (function () {
    function collectFrames(win, out, seen) {
      if (!win || seen.has(win)) return;
      seen.add(win);
      out.push(win);
      var doc = null;
      try { doc = win.document; } catch (e) { return; }
      if (!doc) return;
      var children = [];
      try {
        for (var i = 0; i < win.frames.length; i++) children.push(win.frames[i]);
      } catch (e2) { }
      try {
        var iframes = doc.querySelectorAll('iframe');
        for (var j = 0; j < iframes.length; j++) {
          try {
            var cw = iframes[j].contentWindow;
            if (cw && children.indexOf(cw) === -1) children.push(cw);
          } catch (e3) { warnSwallowed('20-discovery-identity/collectFrames', e3); }
        }
      } catch (e4) { warnSwallowed('20-discovery-identity/collectFrames', e4); }
      children.forEach(function (child) { collectFrames(child, out, seen); });
    }

    function isLogicFrame(w) {
      try {
        return !!(w && w.cc && w.cc.director && typeof w.cc.director.getScene === 'function');
      } catch (e) { return false; }
    }

    function findCanvasFrame(w) {
      try {
        if (!w || !w.document) return null;
        var canvases = w.document.querySelectorAll('canvas');
        for (var i = 0; i < canvases.length; i++) {
          var c = canvases[i];
          try {
            var r = c.getBoundingClientRect();
            if (r && r.width > 0 && r.height > 0) return c;
          } catch (e) { warnSwallowed('20-discovery-identity/findCanvasFrame', e); }
        }
      } catch (e2) { warnSwallowed('20-discovery-identity/findCanvasFrame', e2); }
      return null;
    }

    function discover() {
      var frames = [];
      var seen = new Set();
      collectFrames(window, frames, seen);
      var logicWin = null;
      var canvasEl = null;
      var canvasWin = null;
      var bestArea = 0;
      for (var i = 0; i < frames.length; i++) {
        var w = frames[i];
        if (!logicWin && isLogicFrame(w)) logicWin = w;
        try {
          if (!w || !w.document) continue;
          var canvases = w.document.querySelectorAll('canvas');
          for (var ci = 0; ci < canvases.length; ci++) {
            var c = canvases[ci];
            var area = 0;
            try { area = (c.width || 0) * (c.height || 0); } catch (e) { area = 0; }
            if (area > bestArea) {
              var okSize = false;
              try { var r = c.getBoundingClientRect(); okSize = !!(r && r.width > 0 && r.height > 0); } catch (e2) { okSize = false; }
              if (okSize) { bestArea = area; canvasEl = c; canvasWin = w; }
            }
          }
        } catch (e3) {
          // 跨源 window 读 document 抛 SecurityError 属预期探测噪音，不算异常；其它错误照旧留痕。
          if (!(e3 && e3.name === 'SecurityError')) warnSwallowed('20-discovery-identity/discover', e3);
        }
      }
      var result = { logicWin: logicWin, canvasWin: canvasWin, canvasEl: canvasEl, frames: frames };
      runtime.discovered = result;
      return result;
    }

    function getLogicCtx() {
      // scene 每次重取：不要跨帧缓存 scene 对象（场景切换后失效）
      var disc = runtime.discovered;
      if (!disc || !disc.logicWin) return null;
      try {
        var cc = disc.logicWin.cc;
        if (!cc || !cc.director || typeof cc.director.getScene !== 'function') return null;
        var scene = cc.director.getScene();
        if (!scene) return null;
        return { win: disc.logicWin, cc: cc, scene: scene };
      } catch (e) {
        return null;
      }
    }

    function pollOnce() {
      var before = runtime.discovered;
      var after = discover();
      var readyBefore = !!(before && before.logicWin && before.canvasEl);
      var readyAfter = !!(after.logicWin && after.canvasEl);
      if (!readyBefore && readyAfter) {
        Logger.info('frame/ready', 'frames discovered', {
          hasLogic: !!after.logicWin,
          hasCanvas: !!after.canvasEl,
          frameCount: after.frames.length
        });
        onFramesReady();
      }
      return readyAfter;
    }

    function start() {
      if (runtime.framePollTimer !== null) return;
      pollOnce();
      runtime.framePollTimer = Scheduler.add({
        id: 'discovery.frame-poll', level: 'L', scenario: 'discovery', intervalMs: 1500,
        run: function () { pollOnce(); }
      });
    }

    function onFramesReady() {
      try { IdentityGate.recheck('frames-ready'); } catch (e) { }
      refreshSceneWatcher();
    }

    var sceneTimer = null;
    function refreshSceneWatcher() {
      if (sceneTimer !== null) return;
      sceneTimer = Scheduler.add({
        id: 'discovery.scene-watch', level: 'L', scenario: 'discovery', intervalMs: 2000,
        run: function () {
          var ctx = getLogicCtx();
          if (!ctx || !ctx.scene) return;
          var name = '';
          try { name = ctx.scene.name || ''; } catch (e) { name = ''; }
          if (name && name !== runtime.lastSceneName) {
            var prev = runtime.lastSceneName;
            runtime.lastSceneName = name;
            Logger.info('scene/changed', 'scene changed', { from: prev || '(none)', to: name });
            try { IdentityGate.recheck('scene-changed'); } catch (e2) { }
          }
        }
      });
    }

    return {
      discover: discover,
      getLogicCtx: getLogicCtx,
      start: start,
      isLogicFrame: isLogicFrame,
      findCanvasFrame: findCanvasFrame
    };
  })();

  var SceneWalker = (function () {
    function walkActiveScene(ctxOrScene, cb, shouldDescend) {
      var scene = null;
      var cc = null;
      if (ctxOrScene && ctxOrScene.scene) {
        scene = ctxOrScene.scene;
        cc = ctxOrScene.cc || null;
      } else {
        scene = ctxOrScene;
      }
      if (!scene || typeof cb !== 'function') return 0;
      var visited = 0;
      var stack = [scene];
      while (stack.length > 0) {
        var node = stack.pop();
        if (!node) continue;
        visited++;
        if (visited > WALK_MAX_NODES) {
          Logger.warn('scene/walk', 'walk budget exceeded', { visited: visited });
          break;
        }
        var active = true;
        try { active = !!node.activeInHierarchy; } catch (e) { active = false; }
        if (active) {
          try { cb(node); } catch (e2) { }
        }
        if (typeof shouldDescend === 'function') {
          var descend = true;
          try { descend = !!shouldDescend(node); } catch (e4) { descend = true; }
          if (!descend) continue;
        }
        var children = [];
        try { children = node.children || []; } catch (e3) { children = []; }
        for (var i = children.length - 1; i >= 0; i--) stack.push(children[i]);
      }
      return visited;
    }

    function getLabelComponent(cc, node) {
      if (!cc || !node || typeof node.getComponent !== 'function') return null;
      try {
        if (cc.Label) {
          var c = node.getComponent(cc.Label);
          if (c) return c;
        }
      } catch (e) { warnSwallowed('20-discovery-identity/getLabelComponent', e); }
      try {
        var byName = node.getComponent('cc.Label');
        if (byName) return byName;
      } catch (e2) { warnSwallowed('20-discovery-identity/getLabelComponent', e2); }
      return null;
    }

    function labelStringOf(labelComp) {
      if (!labelComp) return '';
      try {
        var t = labelComp.string;
        if (typeof t === 'string') return t;
        if (typeof t === 'number') return String(t);
      } catch (e) { warnSwallowed('20-discovery-identity/labelStringOf', e); }
      try {
        var t2 = labelComp.text;
        if (typeof t2 === 'string') return t2;
      } catch (e2) { warnSwallowed('20-discovery-identity/labelStringOf', e2); }
      return '';
    }

    function labelTextOf(node, cc) {
      if (!node) return '';
      var effectiveCc = cc || null;
      if (!effectiveCc) {
        var ctx = FrameDiscovery.getLogicCtx();
        effectiveCc = ctx ? ctx.cc : null;
      }
      if (!effectiveCc) return '';
      var selfComp = getLabelComponent(effectiveCc, node);
      if (selfComp) {
        var selfText = labelStringOf(selfComp);
        if (selfText) return truncText(selfText.replace(/\s+/g, ' ').trim(), LABEL_TEXT_MAX);
      }
      var stack = [{ n: node, d: 0 }];
      var guard = 0;
      while (stack.length > 0 && guard < 400) {
        var item = stack.pop();
        guard++;
        var cur = item.n;
        var curDepth = item.d;
        if (!cur || curDepth > LABEL_DEPTH_MAX) continue;
        if (cur !== node) {
          var c2 = getLabelComponent(effectiveCc, cur);
          if (c2) {
            var t2 = labelStringOf(c2);
            if (t2) return truncText(t2.replace(/\s+/g, ' ').trim(), LABEL_TEXT_MAX);
          }
        }
        var kids = [];
        try { kids = cur.children || []; } catch (e0) { kids = []; }
        for (var ki = kids.length - 1; ki >= 0; ki--) {
          stack.push({ n: kids[ki], d: curDepth + 1 });
        }
      }
      var current = node;
      var depth = 0;
      while (current && depth < LABEL_DEPTH_MAX) {
        var comp = getLabelComponent(effectiveCc, current);
        if (comp) {
          var text = labelStringOf(comp);
          if (text) return truncText(text.replace(/\s+/g, ' ').trim(), LABEL_TEXT_MAX);
        }
        try { current = current.parent; } catch (e) { current = null; }
        depth++;
      }
      return '';
    }

    function pathOf(node) {
      if (!node) return '';
      var parts = [];
      var current = node;
      var guard = 0;
      while (current && guard < 64) {
        var nm = '';
        try { nm = current.name || ''; } catch (e) { nm = ''; }
        var parent = null;
        try { parent = current.parent; } catch (e2) { parent = null; }
        if (!parent) {
          parts.unshift(nm || '(scene)');
          break;
        }
        parts.unshift(nm);
        current = parent;
        guard++;
      }
      return parts.join('/');
    }

    function siblingIndex(node) {
      try {
        var parent = node.parent;
        if (!parent || !parent.children) return 0;
        var idx = parent.children.indexOf(node);
        return idx >= 0 ? idx : 0;
      } catch (e) { return 0; }
    }

    function findByPath(scene, path, rel) {
      if (!scene || !path) return null;
      var segments = String(path).split('/').filter(function (s) { return s !== ''; });
      if (segments.length === 0) return null;
      var current = scene;
      var startName = '';
      try { startName = scene.name || ''; } catch (e) { startName = ''; }
      var segStart = 0;
      if (segments[0] === startName) segStart = 1;
      if (segStart >= segments.length) return scene;
      for (var s = segStart; s < segments.length; s++) {
        var want = segments[s];
        var found = null;
        var candidates = [];
        try {
          var kids = current.children || [];
          for (var i = 0; i < kids.length; i++) {
            var kid = kids[i];
            var kidName = '';
            try { kidName = kid.name || ''; } catch (e2) { kidName = ''; }
            if (kidName === want) candidates.push(kid);
          }
        } catch (e3) { return null; }
        if (candidates.length === 0) return null;
        if (candidates.length === 1) {
          found = candidates[0];
        } else if (typeof rel === 'number' && isFinite(rel)) {
          var clamped = Math.max(0, Math.min(candidates.length - 1, Math.floor(rel)));
          found = candidates[clamped];
        } else {
          found = candidates[0];
        }
        current = found;
        if (!current) return null;
      }
      return current;
    }

    return {
      walkActiveScene: walkActiveScene,
      labelTextOf: labelTextOf,
      pathOf: pathOf,
      findByPath: findByPath,
      siblingIndex: siblingIndex,
      getLabelComponent: getLabelComponent
    };
  })();

  var IdentityGate = (function () {
    var JUNK_NICK_RE = /未建造|未建|建造中|攻城大营|大营/;

    function isJunkNick(text) {
      var t = text === null || text === undefined ? '' : String(text).replace(/\s+/g, ' ').trim();
      if (t.length < 2) return true;
      if (/^\d+$/.test(t)) return true;
      if (JUNK_NICK_RE.test(t)) return true;
      return false;
    }

    var IDENTITY_SKIP_RE = /scene_view|NodeLayer_/i;
    function walkSelfUiNodes(ctx, cb) {
      var scene = ctx && ctx.scene ? ctx.scene : null;
      if (!scene) return 0;
      var visited = 0;
      var stack = [scene];
      while (stack.length > 0) {
        var node = stack.pop();
        if (!node) continue;
        visited++;
        if (visited > 30000) break;
        var nm = '';
        try { nm = node.name || ''; } catch (e) { nm = ''; }
        if (IDENTITY_SKIP_RE.test(nm)) continue;
        try { cb(node); } catch (e2) { }
        var children = [];
        try { children = node.children || []; } catch (e3) { children = []; }
        for (var i = children.length - 1; i >= 0; i--) stack.push(children[i]);
      }
      return visited;
    }

    var PLAYER_ID_VALUE_RE = /^\d{6,20}$/;
    var PLAYER_ID_NAME_RE = /_btn_copy_id|_player_id/;
    var PLAYER_ID_SKIP_RE = /scene_view|MapEntity|CachePool/;

    function maskPlayerId(value) {
      var v = value === null || value === undefined ? '' : String(value);
      return v ? maskMiddle(v) : '';
    }

    function readLabelStringOfNode(ctx, node) {
      if (!ctx || !node) return '';
      var comp = null;
      try { comp = SceneWalker.getLabelComponent(ctx.cc, node); } catch (e) { comp = null; }
      if (comp) {
        var text = '';
        try { text = comp.string; } catch (e2) { text = ''; }
        if (text === null || text === undefined || String(text).trim() === '') {
          try { text = comp._string; } catch (e3) { text = ''; }
        }
        if (text !== null && text !== undefined) return String(text);
      }
      return '';
    }

    function compCtorName(comp) {
      if (!comp) return '';
      try {
        if (comp.constructor && comp.constructor.name) return String(comp.constructor.name);
      } catch (e) { }
      return '';
    }

    function compBriefOf(node) {
      var names = [];
      var resourceFiles = [];
      var comps = [];
      try { comps = nodeComponentsOf(node); } catch (e) { comps = []; }
      comps.forEach(function (c) {
        if (!c || typeof c !== 'object') return;
        var cn = compCtorName(c);
        if (cn && names.indexOf(cn) === -1) names.push(cn);
        try {
          var rf = c.resourceFile;
          if (rf !== null && rf !== undefined && String(rf).trim() !== '') resourceFiles.push(truncText(String(rf), 80));
        } catch (e2) { warnSwallowed('20-discovery-identity/compBriefOf', e2); }
      });
      return { ctorNames: names.slice(0, 8), resourceFiles: resourceFiles.slice(0, 4) };
    }

    function ancestorChainOf(node, depth) {
      var chain = [];
      var cur = node;
      var max = typeof depth === 'number' && depth > 0 ? depth : 8;
      var guard = 0;
      while (cur && chain.length < max && guard < 16) {
        guard++;
        var nm = '';
        try { nm = cur.name || ''; } catch (e) { nm = ''; }
        var brief = compBriefOf(cur);
        var entry = { name: truncText(nm, 60), ctorNames: brief.ctorNames };
        if (brief.resourceFiles.length > 0) entry.resourceFiles = brief.resourceFiles;
        chain.push(entry);
        try { cur = cur.parent; } catch (e2) { cur = null; }
      }
      return chain;
    }

    var lastDiagPlayerIdKey = '';
    function diagnosePlayerIdCandidates(ctx) {
      var effectiveCtx = ctx || null;
      if (!effectiveCtx) {
        try { effectiveCtx = FrameDiscovery.getLogicCtx(); } catch (e0) { effectiveCtx = null; }
      }
      if (!effectiveCtx || !effectiveCtx.scene) return [];
      var items = [];
      walkSelfUiNodes(effectiveCtx, function (node) {
        if (items.length >= 24) return;
        var name = '';
        try { name = node.name || ''; } catch (e) { name = ''; }
        if (!PLAYER_ID_NAME_RE.test(name)) return;
        var active = false;
        try { active = !!node.activeInHierarchy; } catch (e2) { active = false; }
        var path = '';
        try { path = SceneWalker.pathOf(node); } catch (e3) { path = ''; }
        var text = readLabelStringOfNode(effectiveCtx, node);
        var rawText = (text === null || text === undefined ? '' : String(text)).trim();
        var digitMatch = rawText.match(/\d{6,20}/);
        var value = digitMatch ? digitMatch[0] : '';
        items.push({
          name: truncText(name, 80),
          path: truncText(path, 140),
          active: active,
          masked: value ? maskPlayerId(value) : '',
          valueLen: value ? value.length : 0,
          skipped: !!(path && PLAYER_ID_SKIP_RE.test(path)),
          ancestors: ancestorChainOf(node, 8)
        });
      });
      var key = items.map(function (it) { return it.path + '|' + it.masked + '|' + it.active; }).join(';');
      if (key !== lastDiagPlayerIdKey) {
        lastDiagPlayerIdKey = key;
        Logger.info('diag/player-id-candidates', 'pid candidates', { total: items.length, items: items });
      }
      return items;
    }

    var _lastProtoIdDiag = '';
    function protoPlayerIdOf() {
      try {
        var win = logicWinOf();
        if (!win) return null;
        var holders = [];
        try {
          var cls = null;
          try {
            var _regs = [];
            try { if (win.cc && win.cc.System) _regs.push(win.cc.System); } catch (eR0) { }
            try { if (win.System) _regs.push(win.System); } catch (eR1) { }
            try { if (win.cc && win.cc.cclegacy && win.cc.cclegacy.System) _regs.push(win.cc.cclegacy.System); } catch (eR2) { }
            var _hints = ['chunks:///_virtual/player_user_info.ts', 'player_user_info.ts', 'player_user_info', 'UserPlayerInfo'];
            for (var _ri = 0; _ri < _regs.length && !cls; _ri++) {
              var _reg = _regs[_ri];
              for (var _hi2 = 0; _hi2 < _hints.length && !cls; _hi2++) {
                var _ns = null;
                try { _ns = (typeof _reg.get === 'function') ? _reg.get(_hints[_hi2]) : _reg[_hints[_hi2]]; } catch (eR3) { _ns = null; }
                if (_ns && _ns.UserPlayerInfo !== undefined && _ns.UserPlayerInfo !== null) cls = _ns.UserPlayerInfo;
              }
              if (!cls) {
                try {
                  var _keys = (typeof _reg.keys === 'function') ? Array.from(_reg.keys()) : Object.keys(_reg);
                  for (var _ki2 = 0; _ki2 < _keys.length && !cls; _ki2++) {
                    if (String(_keys[_ki2]).indexOf('player_user_info') === -1) continue;
                    var _ns2 = null;
                    try { _ns2 = (typeof _reg.get === 'function') ? _reg.get(_keys[_ki2]) : _reg[_keys[_ki2]]; } catch (eR4) { _ns2 = null; }
                    if (_ns2 && _ns2.UserPlayerInfo !== undefined && _ns2.UserPlayerInfo !== null) cls = _ns2.UserPlayerInfo;
                  }
                } catch (eR5) { warnSwallowed('20-discovery-identity/protoPlayerIdOf', eR5); }
              }
            }
          } catch (eR6) { warnSwallowed('20-discovery-identity/protoPlayerIdOf', eR6); }
          if (cls) {
            try { if (cls.Instance) holders.push(cls.Instance); } catch (e0) { }
            try { if (cls.instance) holders.push(cls.instance); } catch (e1) { }
            try { if (cls._instance) holders.push(cls._instance); } catch (e2) { }
            if (holders.length === 0) holders.push(cls);
          }
        } catch (e3) { warnSwallowed('20-discovery-identity/protoPlayerIdOf', e3); }
        try { if (win.cc && win.cc.UserPlayerInfo) holders.push(win.cc.UserPlayerInfo.Instance || win.cc.UserPlayerInfo.instance || win.cc.UserPlayerInfo); } catch (e4) { }
        for (var hi = 0; hi < holders.length; hi++) {
          var hd = holders[hi];
          if (!hd) continue;
          var keys = ['playerId', 'roleId', 'player_id', 'role_id', 'uid', 'userId'];
          for (var ki = 0; ki < keys.length; ki++) {
            var raw = null;
            try { raw = hd[keys[ki]]; } catch (e5) { raw = null; }
            if (raw === null || raw === undefined) continue;
            var txt = '';
            try { txt = String(raw.valueOf ? raw.valueOf() : raw); } catch (e6) { continue; }
            var m = txt.match(/\d{6,20}/);
            if (m && PLAYER_ID_VALUE_RE.test(m[0])) {
              if (_lastProtoIdDiag !== ('hit:' + maskMiddle(m[0]))) {
                _lastProtoIdDiag = 'hit';
                Logger.info('identity/proto-id', 'player id source', { masked: maskPlayerId(m[0]), via: 'UserPlayerInfo.' + keys[ki], holderIdx: hi });
              }
              return { value: m[0], path: 'UserPlayerInfo.' + keys[ki] };
            }
          }
        }
        if (_lastProtoIdDiag !== 'miss') {
          _lastProtoIdDiag = 'miss';
          Logger.info('identity/proto-id-miss', 'no player id', { holders: holders.length });
        }
      } catch (e7) { warnSwallowed('20-discovery-identity/protoPlayerIdOf', e7); }
      return null;
    }

    function queryCurrentPlayerId(ctx) {
      try {
        var _protoHit = protoPlayerIdOf();
        if (_protoHit) { lastQueriedPlayerId = _protoHit; return _protoHit; }
      } catch (eProto) { warnSwallowed('20-discovery-identity/queryCurrentPlayerId', eProto); }
      var effectiveCtx = ctx || null;
      if (!effectiveCtx) {
        try { effectiveCtx = FrameDiscovery.getLogicCtx(); } catch (e0) { effectiveCtx = null; }
      }
      if (!effectiveCtx || !effectiveCtx.scene) return null;
      try { diagnosePlayerIdCandidates(effectiveCtx); } catch (eDiag) { }
      var found = null;
      walkSelfUiNodes(effectiveCtx, function (node) {
        if (found) return;
        var name = '';
        try { name = node.name || ''; } catch (e) { name = ''; }
        if (!PLAYER_ID_NAME_RE.test(name)) return;
        var active = false;
        try { active = !!node.activeInHierarchy; } catch (e2) { active = false; }
        if (!active) return;
        var path = '';
        try { path = SceneWalker.pathOf(node); } catch (e3) { path = ''; }
        if (path && PLAYER_ID_SKIP_RE.test(path)) return;
        var text = readLabelStringOfNode(effectiveCtx, node);
        var rawText = (text === null || text === undefined ? '' : String(text)).trim();
        var digitMatch = rawText.match(/\d{6,20}/);
        var value = digitMatch ? digitMatch[0] : '';
        if (!PLAYER_ID_VALUE_RE.test(value)) return;
        found = { value: value, path: path };
      });
      lastQueriedPlayerId = found;
      return found;
    }

    function collectCandidates() {
      var ctx = null;
      try { ctx = FrameDiscovery.getLogicCtx(); } catch (e) { ctx = null; }
      if (!ctx) {
        lastQueriedPlayerId = null;
        return [];
      }
      var hit = queryCurrentPlayerId(ctx);
      lastQueriedPlayerId = hit;
      if (!hit) return [];
      return [{ mode: 'id', value: hit.value, nickName: hit.value, allianceTag: '', source: 'player-id-label', path: hit.path, active: true }];
    }

    // 恒空转：解锁只认 queryCurrentPlayerId 命中，不读持久化标记（防误解锁）
    function latchFromConfig() {
      return;
    }

    function evaluate() {
      var _lqVal = (lastQueriedPlayerId && lastQueriedPlayerId.value) ? String(lastQueriedPlayerId.value) : '';
      var _vcVal = (runtime.verifiedCandidate && runtime.verifiedCandidate.value) ? String(runtime.verifiedCandidate.value) : '';
      if (_lqVal && _vcVal && _lqVal !== _vcVal) {
        runtime.sessionIdentityVerified = false;
        runtime.verifiedCandidate = null;
        runtime.currentProfileId = null;
      }
      var cfg = runtime.config;
      var ctx = null;
      try { ctx = FrameDiscovery.getLogicCtx(); } catch (e) { ctx = null; }
      var current = ctx ? queryCurrentPlayerId(ctx) : lastQueriedPlayerId;
      var candidates = current
        ? [{ mode: 'id', value: String(current.value), nickName: String(current.value), allianceTag: '', source: 'player-id-label', path: current.path || '', active: true }]
        : [];
      runtime.identityCandidates = candidates;
      var profiles = (cfg && cfg.profiles && typeof cfg.profiles === 'object') ? cfg.profiles : {};
      var profileIds = Object.keys(profiles);
      if (profileIds.length === 0) {
        runtime.verifiedCandidate = null;
        runtime.sessionIdentityVerified = false;
        runtime.currentProfileId = null;
        Logger.info('identity/query', 'pid query', {
          found: !!current,
          valueLen: current ? String(current.value).length : 0,
          masked: current ? maskPlayerId(current.value) : '',
          matched: false
        });
        return { locked: true, wheelOnly: true, reason: '未绑定身份，请在绑定页填写角色资料页的角色ID 后绑定。', candidates: candidates };
      }
      if (runtime.sessionIdentityVerified && runtime.currentProfileId && runtime.lastConfirmedProfileId === runtime.currentProfileId) {
        return { locked: false, reason: '', candidates: runtime.identityCandidates || [] };
      }
      if (!current) {
        seedLastConfirmedId();
        var _fbId = runtime.lastConfirmedProfileId ? String(runtime.lastConfirmedProfileId) : '';
        if (_fbId && hasOwnOf(profiles, _fbId)) {
          runtime.verifiedCandidate = { mode: 'id', value: _fbId, nickName: _fbId, allianceTag: '', source: 'last-confirmed', path: '', active: true };
          runtime.currentProfileId = _fbId;
          runtime.sessionIdentityVerified = true;
          Logger.info('identity/query-fallback', 'pid fallback', { masked: maskPlayerId(_fbId) });
          return { locked: false, reason: '', candidates: candidates };
        }
        runtime.verifiedCandidate = null;
        runtime.sessionIdentityVerified = false;
        runtime.currentProfileId = null;
        Logger.warn('identity/query-missing', 'no player id', {
          found: false,
          valueLen: 0,
          masked: '',
          matched: false
        });
        Logger.info('identity/query', 'pid query', {
          found: false,
          valueLen: 0,
          masked: '',
          matched: false
        });
        return { locked: true, wheelOnly: true, reason: '未找到角色ID节点（资料页/主页未加载），已锁定。', candidates: candidates };
      }
      var currentValue = String(current.value);
      var matchedProfile = hasOwnOf(profiles, currentValue) ? profiles[currentValue] : null;
      Logger.info('identity/query', 'pid query', {
        found: true,
        valueLen: currentValue.length,
        masked: maskPlayerId(currentValue),
        matched: !!matchedProfile
      });
      if (matchedProfile) {
        var hit = { mode: 'id', value: currentValue, nickName: currentValue, allianceTag: '', source: 'player-id-label', path: current.path || '', active: true };
        runtime.verifiedCandidate = hit;
        runtime.currentProfileId = currentValue;
        runtime.lastConfirmedProfileId = currentValue;
        runtime.sessionIdentityVerified = true;
        persistLastConfirmedId(currentValue);
        return { locked: false, reason: '', candidates: candidates };
      }
      runtime.verifiedCandidate = null;
      runtime.sessionIdentityVerified = false;
      runtime.currentProfileId = null;
      return { locked: true, wheelOnly: true, reason: '当前登录角色ID未绑定，已锁定。', candidates: candidates };
    }

    function applyLockState(result, source) {
      var wasLocked = runtime.locked;
      runtime.locked = !!result.locked;
      runtime.wheelOnlyLocked = !!(result.locked && result.wheelOnly);
      runtime.lockReason = result.reason || '';
      if (runtime.locked && !wasLocked) {
        Logger.warn('identity/locked', 'identity locked', { reason: truncText(runtime.lockReason, 80), source: String(source || '') });
        runtime.verifiedCandidate = null;
        runtime.sessionIdentityVerified = false;
        runtime.currentProfileId = null;
        try { if (!runtime.wheelOnlyLocked) WheelAdapter.uninstall(); } catch (e) { }
        try { KeyBindings.uninstall(); } catch (e2) { }
        try { MapSampler.stop(); } catch (e3) { }
        try { SearchSession.stop('locked', false); } catch (e4) { }
      }
      if (!runtime.locked && wasLocked) {
        Logger.info('identity/unlocked', 'identity verified', { source: String(source || '') });
        try { if (runtime.refreshSettingsControls) runtime.refreshSettingsControls(); } catch (eRs) { }
        try {
          if (typeof PanelQueries !== 'undefined' && PanelQueries && typeof PanelQueries.restoreTreasureCandidates === 'function') {
            PanelQueries.restoreTreasureCandidates('unlock');
          }
        } catch (eTreRst) { warnSwallowed('20-discovery-identity/applyLockState', eTreRst); }
      }
      updateLockUi();
      try {
        if (typeof window !== 'undefined' && typeof window.__sgbhRefreshSessionStatus === 'function') window.__sgbhRefreshSessionStatus();
      } catch (eRsUi) { }
    }

    var INITIAL_RETRY_MS = 1500;
    var INITIAL_RETRY_MAX = 120;
    var MISSING_ID_REASON_TOKEN = '未找到角色ID节点';

    function isMissingIdLocked() {
      return !!runtime.locked && String(runtime.lockReason || '').indexOf(MISSING_ID_REASON_TOKEN) !== -1;
    }

    function stopInitialRetry(reason) {
      if (runtime.identityRetryTimer === null) return false;
      try { Scheduler.remove('identity.initial-retry'); } catch (eRm) { }
      runtime.identityRetryTimer = null;
      Logger.info('identity/initial-retry-done', 'retry done', {
        attempts: runtime.initialRetryCount || 0,
        unlocked: !runtime.locked,
        reason: String(reason || '')
      });
      return true;
    }

    function finishInitialRetryIfConclusive() {
      if (runtime.identityRetryTimer === null) return;
      if (!runtime.locked) {
        stopInitialRetry('unlocked');
      } else if (!isMissingIdLocked()) {
        stopInitialRetry('conclusive');
      }
    }

    function startInitialRetry() {
      if (runtime.identityRetryTimer !== null) return;
      if (!isMissingIdLocked()) return;
      runtime.initialRetryCount = 0;
      Logger.info('identity/initial-retry-start', 'retry started', {
        intervalMs: INITIAL_RETRY_MS,
        maxAttempts: INITIAL_RETRY_MAX
      });
      runtime.identityRetryTimer = Scheduler.add({
        id: 'identity.initial-retry', level: 'L', scenario: 'identity', intervalMs: INITIAL_RETRY_MS,
        run: function () {
          runtime.initialRetryCount++;
          recheck('initial-retry');
          if (runtime.initialRetryCount % 10 === 0 && runtime.locked && isMissingIdLocked()) {
            Logger.info('identity/initial-retry-progress', 'identity retry', { attempts: runtime.initialRetryCount, maxAttempts: INITIAL_RETRY_MAX });
          }
          if (runtime.initialRetryCount >= INITIAL_RETRY_MAX) stopInitialRetry('exhausted');
        }
      });
    }

    function recheck(source) {
      latchFromConfig();
      var ctx = FrameDiscovery.getLogicCtx();
      if (!ctx) {
        var hasProfiles = !!(runtime.config && runtime.config.profiles && Object.keys(runtime.config.profiles).length > 0);
        if (runtime.config && !hasProfiles) {
          runtime.locked = true;
          runtime.wheelOnlyLocked = true;
          runtime.lockReason = '未绑定身份，请在绑定页填写角色资料页的角色ID 后绑定。';
          updateLockUi();
          renderIdentityPanel();
        } else if (runtime.config && hasProfiles) {
          lastQueriedPlayerId = null;
          runtime.identityCandidates = [];
          var noCtxResult = evaluate();
          applyLockState(noCtxResult, source || 'recheck');
          renderIdentityPanel();
        }
        finishInitialRetryIfConclusive();
        return runtime.locked;
      }
      runtime.identityCandidates = collectCandidates();
      var result = evaluate();
      applyLockState(result, source || 'recheck');
      if (runtime.locked && runtime.wheelOnlyLocked) {
        try { WheelAdapter.install(); } catch (eWheelOnly) { }
      } else if (runtime.locked) {
      } else {
        try { WheelAdapter.install(); } catch (e) { }
        try { KeyBindings.install(); } catch (e2) { }
        try { MapSampler.start(); } catch (e3) { }
        try { if (typeof CaravanProto !== 'undefined' && CaravanProto && typeof CaravanProto._resetLocCache === 'function') CaravanProto._resetLocCache('login-unlock'); } catch (eCarReset) { }
        try { if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession.rallyCacheRefresh === 'function') SearchSession.rallyCacheRefresh('login-unlock'); } catch (eRc) { }
        // 登录解锁：用当前同盟成员名单核对加星键，已不在本盟的条目清掉（名单读不到时不删）。
        try { if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._rallyFollowStarCleanupForAlliance === 'function') SearchSession._rallyFollowStarCleanupForAlliance('login-unlock'); } catch (eFsc) { }
        try { if (typeof ChatAtProto !== 'undefined' && ChatAtProto && typeof ChatAtProto.syncWithConfig === 'function') ChatAtProto.syncWithConfig('login-unlock'); } catch (eChatAt) { }
        try { treasureDeletedLoad(); } catch (e4) { }
      }
      renderIdentityPanel();
      finishInitialRetryIfConclusive();
      return runtime.locked;
    }

    function startPeriodic(source) {
      if (runtime.identityTimer !== null) return;
      recheck(source || 'init');
      startInitialRetry();
    }

    function bindIdentity(mode, value) {
      if (!runtime.config) return false;
      var v = String(value === null || value === undefined ? '' : value).trim();
      if (mode !== 'id' || !PLAYER_ID_VALUE_RE.test(v)) {
        Logger.warn('identity/bind-invalid', 'identity rejected', { mode: String(mode || ''), valueLen: v.length });
        return false;
      }
      if (!runtime.config.profiles || typeof runtime.config.profiles !== 'object') runtime.config.profiles = {};
      if (!hasOwnOf(runtime.config.profiles, v)) {
        runtime.config.profiles[v] = runtime.config.defaultProfile ? normalizeProfile(runtime.config.defaultProfile) : defaultProfile();
      }
      var currentIdStr = (lastQueriedPlayerId && lastQueriedPlayerId.value) ? String(lastQueriedPlayerId.value) : '';
      if (v === currentIdStr) {
        runtime.verifiedCandidate = null;
        runtime.sessionIdentityVerified = false;
        if (v !== runtime.currentProfileId) runtime.currentProfileId = null;
      }
      saveConfig();
      Logger.info('identity/profile-add', 'profile added', { masked: maskPlayerId(v), total: Object.keys(runtime.config.profiles).length });
      if (v !== runtime.currentProfileId && v !== currentIdStr) {
        Logger.info('identity/profile-add-not-current', 'profile added', { masked: maskPlayerId(v) });
      }
      return recheck('bind') === false;
    }

    // 待确认解绑的角色 ID（档案行内联确认块状态）；切页 / 档案消失时收起。
    var pendingUnbindPid = '';
    function clearPendingUnbind() {
      if (!pendingUnbindPid) return;
      pendingUnbindPid = '';
      try { renderIdentityPanel(); } catch (e) { }
    }

    function unbindIdentity(value) {
      if (!runtime.config) return;
      if (!runtime.config.profiles || typeof runtime.config.profiles !== 'object') runtime.config.profiles = {};
      var target = '';
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        target = String(value).trim();
      } else {
        target = runtime.currentProfileId
          || (runtime.verifiedCandidate && runtime.verifiedCandidate.value ? String(runtime.verifiedCandidate.value) : '')
          || ((lastQueriedPlayerId && lastQueriedPlayerId.value) ? String(lastQueriedPlayerId.value) : '');
      }
      if (!target || !PLAYER_ID_VALUE_RE.test(target)) return;
      if (hasOwnOf(runtime.config.profiles, target)) {
        delete runtime.config.profiles[target];
      }
      if (target === runtime.currentProfileId || (runtime.verifiedCandidate && String(runtime.verifiedCandidate.value) === target)) {
        runtime.verifiedCandidate = null;
        runtime.sessionIdentityVerified = false;
        runtime.currentProfileId = null;
      }
      saveConfig();
      Logger.warn('identity/profile-remove', 'profile removed', { masked: maskPlayerId(target) });
      recheck('unbind');
    }

    function updateLockUi() {
      if (!runtime.panels) return;
      try {
        if (runtime.panels.lockBanner) {
          runtime.panels.lockBanner.style.display = runtime.locked ? 'block' : 'none';
          runtime.panels.lockBanner.textContent = runtime.locked ? ('已锁定：' + runtime.lockReason + (runtime.wheelOnlyLocked ? '（仅滚轮操作可用）' : '')) : '';
        }
        if (runtime.panels.lockText) {
          runtime.panels.lockText.style.display = 'none';
          runtime.panels.lockText.textContent = '';
        }
      } catch (e) { warnSwallowed('20-discovery-identity/updateLockUi', e); }
    }

    function renderIdentityPanel() {
      if (!runtime.panels || !runtime.panels.bindCurrent) return;
      var cfg = runtime.config;
      var profiles = (cfg && cfg.profiles && typeof cfg.profiles === 'object') ? cfg.profiles : {};
      var profileIds = Object.keys(profiles);
      var hasProfiles = profileIds.length > 0;
      var locked = !!runtime.locked;
      // 待确认的解绑目标（内联确认块用）；档案已不在列表里就自动收起。
      if (pendingUnbindPid && !hasOwnOf(profiles, pendingUnbindPid)) pendingUnbindPid = '';
      try {
        var _sumEl = runtime.panels.bindProfilesSummary;
        if (_sumEl) _sumEl.textContent = '已绑定 ' + profileIds.length + ' 档';
      } catch (eSum) { warnSwallowed('20-discovery-identity/renderIdentityPanel', eSum); }
      var currentLoginId = (lastQueriedPlayerId && lastQueriedPlayerId.value) ? String(lastQueriedPlayerId.value) : (runtime.currentProfileId ? String(runtime.currentProfileId) : (runtime.lastConfirmedProfileId ? String(runtime.lastConfirmedProfileId) : ''));
      var liveLoginId = (lastQueriedPlayerId && lastQueriedPlayerId.value) ? String(lastQueriedPlayerId.value) : '';
      // 掩码 ID 只在「角色ID」行出现一次：账号行、档案行只写状态，不把同一掩码串写三遍。
      // 档案数量在「管理档案」摘要行（已绑定 N 档）里已有，这里不再重复。
      if (runtime.panels.bindAccount) {
        runtime.panels.bindAccount.textContent = liveLoginId ? '账号：当前登录' : '账号：未获取到';
      }
      if (runtime.panels.bindCurrent) {
        runtime.panels.bindCurrent.textContent = '档案：' + (!hasProfiles ? '(未绑定)'
          : (liveLoginId ? '跟随当前登录' : (currentLoginId ? '沿用上次登录' : '(未绑定)')));
      }
      var statusEl = runtime.panels.bindStatus;
      if (statusEl) {
        var statusText = '状态：' + (!currentLoginId ? '未获取到登录' : (locked ? (runtime.wheelOnlyLocked ? '未绑定（仅滚轮）' : '已锁定') : '运行中'));
        var chipText = !currentLoginId ? '等待游戏加载' : (locked ? '已锁定' : '已绑定');
        statusEl.innerHTML = '';
        var titleSpan = document.createElement('span');
        titleSpan.textContent = statusText;
        titleSpan.style.cssText = 'color:#e2e8f0;';
        titleSpan.className = 'flex-none';
        statusEl.appendChild(titleSpan);
        var chipSpan = document.createElement('span');
        chipSpan.textContent = chipText;
        chipSpan.className = 'whitespace-nowrap rounded border border-slate-600 px-1.5 py-px text-[11px] text-slate-400';
        statusEl.appendChild(chipSpan);
      }
      // 顶部解绑入口已删除（data-sgbh-bind-unbind）：解绑只在档案行内做，并走内联确认块。
      if (runtime.panels.bindCurrentId) {
        if (liveLoginId) {
          runtime.panels.bindCurrentId.textContent = '角色ID：' + maskPlayerId(liveLoginId);
        } else if (currentLoginId) {
          runtime.panels.bindCurrentId.textContent = '角色ID：未获取到（已按上次登录档案运行：' + maskPlayerId(currentLoginId) + '）';
        } else {
          runtime.panels.bindCurrentId.textContent = '角色ID：未获取到';
        }
      }
      var listEl = runtime.panels.profileList;
      if (listEl) {
        listEl.innerHTML = '';
        if (!hasProfiles) {
          var emptyEl = document.createElement('div');
          emptyEl.style.cssText = 'color:#64748b;font-size:12px;line-height:1.55;margin:4px 0;';
          emptyEl.textContent = '暂无已绑定档案';
          listEl.appendChild(emptyEl);
        } else {
          profileIds.forEach(function (pid) {
            var isCurrent = currentLoginId !== '' && pid === currentLoginId;
            var row = document.createElement('div');
            row.style.cssText = 'display:flex;gap:6px;align-items:center;margin:4px 0;border:1px solid ' + (isCurrent ? '#38bdf8' : '#1e293b') + ';border-radius:12px;padding:6px;background:#111c2e;cursor:pointer;';
            row.setAttribute('data-sgbh-profile-row', pid);
            row.title = '点击切换编辑对象';
            (function (rowPid) {
              row.addEventListener('click', function () {
                try {
                  var sel = document.querySelector('[data-sgbh-profile-select]');
                  if (sel) {
                    sel.value = rowPid;
                    sel.dispatchEvent(new Event('change', { bubbles: true }));
                  }
                  try { if (runtime.refreshSettingsControls) runtime.refreshSettingsControls(); } catch (e) { }
                } catch (e2) { warnSwallowed('20-discovery-identity/renderIdentityPanel', e2); }
              });
            })(pid);
            var badge = document.createElement('span');
            badge.style.cssText = 'flex:none;padding:1px 6px;border:1px solid #475569;border-radius:10px;font-size:11px;color:#cbd5e1;';
            badge.textContent = 'ID';
            row.appendChild(badge);
            var valSpan = document.createElement('span');
            valSpan.style.cssText = 'flex:1;min-width:0;word-break:break-all;color:#f1f5f9;';
            valSpan.textContent = maskPlayerId(pid) + (isCurrent ? ' · 当前登录' : '');
            row.appendChild(valSpan);
            var delBtn = document.createElement('button');
            delBtn.style.cssText = 'flex:none;padding:4px 10px;border:1px solid #7a3b12;background:transparent;color:#ff8a80;border-radius:8px;cursor:pointer;min-height:28px;';
            delBtn.textContent = '解除';
            delBtn.setAttribute('data-sgbh-profile-remove', pid);
            delBtn.addEventListener('click', function (ev) {
              try { if (ev && ev.stopPropagation) ev.stopPropagation(); } catch (e0) { }
              // 内联确认块：先展开，点确认才解绑（不再用 window.confirm）。
              pendingUnbindPid = pid;
              renderIdentityPanel();
            });
            row.appendChild(delBtn);
            listEl.appendChild(row);
            if (pendingUnbindPid === pid) {
              var cf = document.createElement('div');
              cf.style.cssText = 'border:1px solid #b45309;background:#451a03;border-radius:8px;padding:6px 8px;margin:2px 0 6px;';
              cf.setAttribute('data-sgbh-profile-unbind-confirm', pid);
              var cfText = document.createElement('div');
              cfText.style.cssText = 'color:#fef3c7;font-size:12px;line-height:1.55;margin-bottom:6px;overflow-wrap:anywhere;';
              cfText.textContent = '解除该角色ID的绑定（' + maskPlayerId(pid) + '）；若为当前登录ID将立即锁定。';
              cf.appendChild(cfText);
              var cfBtns = document.createElement('div');
              cfBtns.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;';
              var cfOk = document.createElement('button');
              cfOk.type = 'button';
              cfOk.textContent = '确认解除';
              cfOk.setAttribute('data-sgbh-profile-unbind-ok', pid);
              cfOk.style.cssText = 'padding:4px 12px;border:1px solid #7f1d1d;background:#7f1d1d;color:#fee2e2;border-radius:8px;cursor:pointer;font:inherit;font-size:13px;min-height:28px;';
              cfOk.addEventListener('click', function (ev2) {
                try { if (ev2 && ev2.stopPropagation) ev2.stopPropagation(); } catch (e1) { }
                pendingUnbindPid = '';
                unbindIdentity(pid);
                renderIdentityPanel();
              });
              var cfCancel = document.createElement('button');
              cfCancel.type = 'button';
              cfCancel.textContent = '取消';
              cfCancel.setAttribute('data-sgbh-profile-unbind-cancel', pid);
              cfCancel.style.cssText = 'padding:4px 12px;border:1px solid #1e293b;background:#1e293b;color:#f1f5f9;border-radius:8px;cursor:pointer;font:inherit;font-size:13px;min-height:28px;';
              cfCancel.addEventListener('click', function (ev3) {
                try { if (ev3 && ev3.stopPropagation) ev3.stopPropagation(); } catch (e2) { }
                pendingUnbindPid = '';
                renderIdentityPanel();
              });
              cfBtns.appendChild(cfOk);
              cfBtns.appendChild(cfCancel);
              cf.appendChild(cfBtns);
              listEl.appendChild(cf);
            }
          });
        }
      }
      try {
        var _mi = runtime.panels && runtime.panels.bindManualInput ? runtime.panels.bindManualInput : null;
        var _liveId = (lastQueriedPlayerId && lastQueriedPlayerId.value) ? String(lastQueriedPlayerId.value) : '';
        if (_mi && _liveId && /^\d{6,20}$/.test(_liveId) && !hasOwnOf(profiles, _liveId)) {
          if (!_mi.value || _mi.value === _liveId) _mi.value = _liveId;
        }
      } catch (eFill) { warnSwallowed('20-discovery-identity/renderIdentityPanel', eFill); }
      try {
        var _nowKeys = profileIds.slice().sort().join(',');
        if (renderIdentityPanel._lastProfileKeys !== _nowKeys) {
          var _first = (renderIdentityPanel._lastProfileKeys === undefined);
          renderIdentityPanel._lastProfileKeys = _nowKeys;
          if (!_first && runtime.refreshSettingsControls) runtime.refreshSettingsControls();
        }
      } catch (eRefresh) { warnSwallowed('20-discovery-identity/renderIdentityPanel', eRefresh); }
      updateLockUi();
    }

    return {
      collectCandidates: collectCandidates,
      diagnosePlayerIdCandidates: diagnosePlayerIdCandidates,
      queryCurrentPlayerId: queryCurrentPlayerId,
      recheck: recheck,
      startPeriodic: startPeriodic,
      startInitialRetry: startInitialRetry,
      bindIdentity: bindIdentity,
      unbindIdentity: unbindIdentity,
      clearPendingUnbind: clearPendingUnbind,
      latchFromConfig: latchFromConfig,
      isJunkNick: isJunkNick,
      evaluate: evaluate,
      renderIdentityPanel: renderIdentityPanel,
      updateLockUi: updateLockUi,
      profileForCurrentId: profileForCurrentId,
      activeProfile: activeProfile,
      maskPlayerId: maskPlayerId,
      getLastQueriedPlayerId: function () { return lastQueriedPlayerId; }
    };
  })();

