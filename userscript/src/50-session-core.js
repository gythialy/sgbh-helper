  var SearchSession = (function () {
    var sessionTimer = null;
    var lastLayoutKey = '';
    var attempted = new Set();
    var lastValues = {};
    var _logThrottleAt = {};
    function logThrottled(key, gapMs, fn) {
      var nowMs = Date.now();
      var k = String(key || '');
      var last = _logThrottleAt[k] || 0;
      if ((nowMs - last) < gapMs) return false;
      _logThrottleAt[k] = nowMs;
      try { fn(); } catch (e) { }
      return true;
    }

    function profile() {
      return (typeof activeProfile === 'function') ? activeProfile() : null;
    }

    function rallyCfgOf(profOpt) {
      var prof = profOpt || profile();
      var raw = (prof && prof.rally) ? prof.rally : null;
      return normalizeRallyCached(raw);
    }

    function treasureOf(p) {
      return p ? treasureCfgOf(p) : normalizeTreasure(null);
    }

    function canvasRect() {
      var disc = runtime.discovered;
      var el = disc ? disc.canvasEl : null;
      if (!el || typeof el.getBoundingClientRect !== 'function') return null;
      try { return el.getBoundingClientRect(); } catch (e) { return null; }
    }

    function viewportProbe() {
      var disc = runtime.discovered;
      var el = disc ? disc.canvasEl : null;
      var rect = canvasRect();
      return {
        winW: window.innerWidth || 0,
        winH: window.innerHeight || 0,
        canvasCssW: rect ? Math.round(rect.width) : 0,
        canvasCssH: rect ? Math.round(rect.height) : 0,
        rectLeft: rect ? Math.round(rect.left) : 0,
        rectTop: rect ? Math.round(rect.top) : 0,
        backingW: el ? (el.width || 0) : 0,
        backingH: el ? (el.height || 0) : 0,
        dpr: window.devicePixelRatio || 1,
        orientation: (window.innerWidth || 0) >= (window.innerHeight || 0) ? 'landscape' : 'portrait'
      };
    }

    function engineProbe(ctx) {
      var out = { visibleW: 0, visibleH: 0, frameW: 0, frameH: 0, designW: 0, designH: 0, policy: '', cameraCount: 0, dpr: 0, engineVersion: '', gameVersion: '' };
      if (!ctx || !ctx.cc) return out;
      try {
        var cc0 = ctx.cc;
        var ev = typeof cc0.ENGINE_VERSION === 'string' ? cc0.ENGINE_VERSION : (cc0.ENGINE_VERSION !== null && cc0.ENGINE_VERSION !== undefined ? String(cc0.ENGINE_VERSION) : '');
        if (ev) out.engineVersion = truncText(ev, 40);
      } catch (eV) { warnSwallowed('50-session-core/engineProbe', eV); }
      try {
        var gv = '';
        if (ctx.cc.game && ctx.cc.game.config && typeof ctx.cc.game.config.version === 'string') gv = ctx.cc.game.config.version;
        else if (ctx.cc.game && typeof ctx.cc.game.version === 'string') gv = ctx.cc.game.version;
        if (gv) out.gameVersion = truncText(gv, 40);
      } catch (eV2) { warnSwallowed('50-session-core/engineProbe', eV2); }
      try {
        var view = ctx.cc.view;
        if (view && typeof view.getVisibleSize === 'function') {
          var vs = view.getVisibleSize();
          if (vs) { out.visibleW = Math.round(vs.width || 0); out.visibleH = Math.round(vs.height || 0); }
        }
      } catch (e0) { warnSwallowed('50-session-core/engineProbe', e0); }
      try {
        var view2 = ctx.cc.view;
        if (view2 && typeof view2.getFrameSize === 'function') {
          var fs = view2.getFrameSize();
          if (fs) { out.frameW = Math.round(fs.width || 0); out.frameH = Math.round(fs.height || 0); }
        }
      } catch (e1) { warnSwallowed('50-session-core/engineProbe', e1); }
      try {
        var view3 = ctx.cc.view;
        if (view3 && typeof view3.getDesignResolutionSize === 'function') {
          var ds = view3.getDesignResolutionSize();
          if (ds) { out.designW = Math.round(ds.width || 0); out.designH = Math.round(ds.height || 0); }
        }
      } catch (e2) { warnSwallowed('50-session-core/engineProbe', e2); }
      try {
        var s = ctx.scene && ctx.scene.renderScene ? ctx.scene.renderScene.cameras : null;
        if (s && typeof s.length === 'number') out.cameraCount = s.length;
      } catch (e3) { warnSwallowed('50-session-core/engineProbe', e3); }
      try {
        if (ctx.cc.view && typeof ctx.cc.view.getDevicePixelRatio === 'function') out.dpr = ctx.cc.view.getDevicePixelRatio() || 0;
      } catch (e4) { }
      return out;
    }

    function diagSnapshot(reason) {
      var ctx = FrameDiscovery.getLogicCtx();
      var vp = viewportProbe();
      var eng = engineProbe(ctx);
      var layoutKey = [vp.winW, vp.winH, vp.canvasCssW, vp.canvasCssH, vp.dpr, eng.visibleW, eng.visibleH].join('x');
      if (lastLayoutKey && lastLayoutKey !== layoutKey) {
        Logger.info('diag/layout-change', 'viewport layout changed', { reason: String(reason || ''), from: lastLayoutKey, to: layoutKey, viewport: vp, engine: eng });
      }
      lastLayoutKey = layoutKey;
      return { viewport: vp, engine: eng, ctx: ctx };
    }

    // 每拍只需要 viewport/engine 两个字段，完整探测（engineProbe 读一堆 cc.view 接口）不该进决策路径。
    // 这里只读 DOM 尺寸做布局签名：签名不变就复用上次快照，变了或过期才跑完整 diagSnapshot。
    var lastLight = { sig: '', at: 0, snap: null };
    var LIGHT_REFRESH_MS = 10000;
    function diagSnapshotLight(reason) {
      var nowL = Date.now();
      var sig = '';
      try {
        var disc = runtime.discovered;
        var el = disc ? disc.canvasEl : null;
        var rect = (el && typeof el.getBoundingClientRect === 'function') ? el.getBoundingClientRect() : null;
        sig = [window.innerWidth || 0, window.innerHeight || 0, rect ? Math.round(rect.width) : 0, rect ? Math.round(rect.height) : 0, window.devicePixelRatio || 1].join('x');
      } catch (eSig) { sig = ''; }
      if (lastLight.snap && sig && sig === lastLight.sig && (nowL - lastLight.at) < LIGHT_REFRESH_MS) return lastLight.snap;
      var snap = diagSnapshot(reason);
      lastLight = { sig: sig, at: nowL, snap: snap };
      return snap;
    }

    function componentFields(node, res) {
      var out = {};
      var comps = [];
      try { comps = nodeComponentsOf(node); } catch (e) { comps = []; }
      comps.forEach(function (c) {
        if (!c || typeof c !== 'object') return;
        Object.keys(c).forEach(function (k) {
          if (!res.test(k)) return;
          var v;
          try { v = c[k]; } catch (e2) { return; }
          if (typeof v === 'number' && isFinite(v)) out[k] = v;
          else if (typeof v === 'string' && v.trim()) {
            if (/ownerid|playerid|userid|roleid|armyid|uid/i.test(k) && /^\d+$/.test(v.trim())) {
              var _sv = v.trim();
              out[k] = maskMiddle(_sv);
            } else out[k] = truncText(v.trim(), 40);
          }
          else if (v && typeof v === 'object' && typeof v.x === 'number') out[k] = Math.round(v.x) + ',' + Math.round(v.y || 0);
        });
      });
      return out;
    }

    function compCtorNamesOf(node) {
      var names = [];
      var comps = [];
      try { comps = nodeComponentsOf(node); } catch (e) { comps = []; }
      comps.forEach(function (c) {
        if (!c || typeof c !== 'object') return;
        var cn = '';
        try { cn = c.constructor && c.constructor.name ? String(c.constructor.name) : ''; } catch (e2) { cn = ''; }
        if (cn && names.indexOf(cn) === -1) names.push(cn);
      });
      return names.slice(0, 10);
    }

    function marshalSensitiveKeys(node) {
      var keys = [];
      var comps = [];
      try { comps = nodeComponentsOf(node); } catch (e) { comps = []; }
      comps.forEach(function (c) {
        if (!c || typeof c !== 'object') return;
        Object.keys(c).forEach(function (k) {
          if (!/owner|player|user|role|march/i.test(k)) return;
          if (keys.indexOf(k) === -1) keys.push(k);
        });
      });
      return keys.slice(0, 16);
    }

    function subtreeLabels(ctx, node, limit) {
      return MapSampler._collectLabels(ctx, node, limit);
    }

    function parseCoordFromTexts(texts) {
      var hay = (texts || []).join(' ');
      var m = hay.match(/X\s*[:：]?\s*(-?\d+).*?Y\s*[:：]?\s*(-?\d+)/i);
      if (!m) return null;
      return { x: parseInt(m[1], 10), y: parseInt(m[2], 10) };
    }

    function worldBoxOf(ctx, node) {
      if (!ctx || !ctx.cc || !node) return null;
      var uit = null;
      try { uit = node.getComponent(ctx.cc.UITransform); } catch (e) { uit = null; }
      if (!uit) {
        try { uit = node._uiProps && node._uiProps.uiTransformComp; } catch (e2) { uit = null; }
      }
      if (!uit || typeof uit.getBoundingBoxToWorld !== 'function') return null;
      try {
        var bb = uit.getBoundingBoxToWorld();
        if (!bb) return null;
        var x = typeof bb.xmin === 'number' ? bb.xmin : bb.x;
        var y = typeof bb.ymin === 'number' ? bb.ymin : bb.y;
        var w = bb.width || 0;
        var h = bb.height || 0;
        if (!(isFinite(x) && isFinite(y) && w > 0 && h > 0)) return null;
        return { x: x, y: y, width: w, height: h };
      } catch (e3) { return null; }
    }

    function worldToClient(ctx, node) {
      var box = worldBoxOf(ctx, node);
      if (!box) return null;
      var cx = box.x + box.width / 2;
      var cy = box.y + box.height / 2;
      var rect = canvasRect();
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null;
      var eng = engineProbe(ctx);
      var view = ctx.cc && ctx.cc.view ? ctx.cc.view : null;
      var scaleX = 1;
      var scaleY = 1;
      try { if (view && typeof view.getScaleX === 'function') scaleX = view.getScaleX() || 1; } catch (e) { scaleX = 1; }
      try { if (view && typeof view.getScaleY === 'function') scaleY = view.getScaleY() || 1; } catch (e2) { scaleY = 1; }
      var dpr = 1;
      try { if (view && typeof view.getDevicePixelRatio === 'function') dpr = view.getDevicePixelRatio() || 1; } catch (e3) { dpr = 1; }
      if (!(dpr > 0)) dpr = window.devicePixelRatio || 1;
      var originX = 0;
      var originY = 0;
      try {
        var org = view && typeof view.getVisibleOrigin === 'function' ? view.getVisibleOrigin() : null;
        if (org) { originX = org.x || 0; originY = org.y || 0; }
      } catch (e4) { warnSwallowed('50-session-core/worldToClient', e4); }
      var visW = eng.visibleW || 0;
      var visH = eng.visibleH || 0;
      if (!(visW > 0) || !(visH > 0)) return null;
      var px = (cx - originX) * scaleX * dpr + (rect.width * dpr - visW * scaleX * dpr) / 2;
      var py = (cy - originY) * scaleY * dpr + (rect.height * dpr - visH * scaleY * dpr) / 2;
      var clientX = rect.left + px / dpr;
      var clientY = rect.top + rect.height - py / dpr;
      if (!isFinite(clientX) || !isFinite(clientY)) return null;
      return {
        clientX: clientX,
        clientY: clientY,
        worldX: cx,
        worldY: cy,
        box: [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)],
        scaleX: scaleX,
        scaleY: scaleY,
        dpr: dpr,
        visibleW: visW,
        visibleH: visH,
        formula: 'worldToClient(via:getScaleX/Y+getVisibleOrigin)'
      };
    }

    function buttonOf(ctx, node) {
      var out = null;
      try {
        if (ctx.cc && ctx.cc.Button && typeof node.getComponent === 'function') out = node.getComponent(ctx.cc.Button);
      } catch (e) { out = null; }
      if (!out) {
        try { out = typeof node.getComponent === 'function' ? node.getComponent('cc.Button') : null; } catch (e2) { out = null; }
      }
      return out;
    }

    function matchDetailFamily(path) {
      for (var fi = 0; fi < DETAIL_FAMILIES.length; fi++) {
        if (DETAIL_FAMILIES[fi].re.test(path)) return DETAIL_FAMILIES[fi];
      }
      return null;
    }

    var DETAIL_FAMILIES = [
      { key: 'lord_treasure', re: /ui_lord_treasure_detail/i, note: '藏品养成，非地图宝藏' },
      { key: 'pubg_tips', re: /ui_map_interaction_tips_pubg/i, note: 'deprecated: PUBG宝藏tips（藏宝图详情待确认）' },
      { key: 'pubg_building_info', re: /ui-worldmap-pubg-building-info/i, note: 'deprecated: PUBG建筑信息(含but_pick)（藏宝图详情待确认）' }
    ];

    function probeButtons(ctx, rootNode, rootPath, wantedTexts) {
      var wanted = wantedTexts && wantedTexts.length ? wantedTexts : ['收取', '协助保护', '保护', '掠夺', '抢夺'];
      var results = [];
      var stack = [rootNode];
      var guard = 0;
      while (stack.length > 0 && results.length < 12 && guard < 600) {
        var cur = stack.pop();
        guard++;
        if (!cur) continue;
        var btn = buttonOf(ctx, cur);
        if (btn) {
          var text = '';
          try { text = SceneWalker.labelTextOf(cur, ctx.cc); } catch (e) { text = ''; }
          if (!text) {
            var cname = '';
            try { cname = cur.name || ''; } catch (eN) { cname = ''; }
            if (/but_pick/i.test(cname)) text = 'but_pick';
          }
          var interactable = null;
          try { interactable = typeof btn.interactable === 'boolean' ? btn.interactable : null; } catch (e2) { interactable = null; }
          var active = false;
          try { active = !!cur.activeInHierarchy; } catch (e3) { active = false; }
          var box = worldBoxOf(ctx, cur);
          var matched = wanted.some(function (w) { return text && text.indexOf(w) !== -1; });
          results.push({
            text: truncText(text || '', 60),
            path: truncText(SceneWalker.pathOf(cur) || rootPath, 100),
            active: active,
            interactable: interactable,
            matched: matched,
            box: box ? [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)] : null,
            node: cur
          });
        }
        var kids = [];
        try { kids = cur.children || []; } catch (e4) { kids = []; }
        for (var i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
      }
      return results;
    }

    function diagnose(reason) {
      if (runtime._diagnosing) {
        Logger.warn('diag/search', 'diagnose running, skip', { reason: String(reason || '') });
        return { ok: false, running: true };
      }
      runtime._diagnosing = true;
      function _diagUi(si) {
        try {
          if (typeof runtime._diagProgressUi === 'function') runtime._diagProgressUi({ step: si + 1, total: 3, doneSteps: si, pct: Math.round(((si + 1) / 3) * 100), running: true });
        } catch (eUi) { }
      }
      function _diagYield() { return new Promise(function (res) { setTimeout(function () { res(null); }, 0); }); }
      function _diagFinish(result) {
        try { if (typeof runtime._diagProgressUi === 'function') runtime._diagProgressUi({ step: 3, total: 3, doneSteps: 3, pct: 100, running: false }); } catch (eF) { }
        runtime._diagnosing = false;
        return result;
      }
      return (async function () {
        try {
          var ctx = null;
          var snap = null;
          var nodes = 0;
          var samples = [];
          var mainCity = null;
          var legendarySeen = 0;
          var treasureSeen = 0;
          var homepageTexts = [];
          var familyHits = {};
          var detailHit = null;
          var pendingRallyNodes = [];
          // detail 在下面（probe 完详情面板后）才由 detailHit 赋一次，这里不再重复 var 声明。
          _diagUi(0);
          await _diagYield();
          ctx = FrameDiscovery.getLogicCtx();
          snap = diagSnapshot(reason || 'manual-diag');
          if (!ctx) {
            Logger.warn('diag/search', 'diagnose without logic ctx', { reason: String(reason || '') });
            return _diagFinish({ ok: false });
          }
          try {
            if (typeof IdentityGate !== 'undefined' && IdentityGate && typeof IdentityGate.diagnosePlayerIdCandidates === 'function') {
              IdentityGate.diagnosePlayerIdCandidates(ctx);
            }
          } catch (ePid) { warnSwallowed('50-session-core/_diagFinish', ePid); }
          _diagUi(1);
          await _diagYield();
        SceneWalker.walkActiveScene(ctx, function (node) {
          nodes++;
          var path = '';
          var nm = '';
          try { path = SceneWalker.pathOf(node); } catch (e) { warnSwallowed('50-session-core/walkPath', e); path = ''; }
          try { nm = node.name || ''; } catch (e2) { nm = ''; }
          var hay = path + ' ' + nm;
          if (!mainCity && /\/ui_layer\/|\/UILevelHUD\/|\/view\/|:but\b|_but_|Button|Btn/i.test(hay)) { }
          else if (!mainCity && /main.?city|my.?city|home.?city|own.?city|player.?city|主城|城池/i.test(hay)) {
            var fields = componentFields(node, /id|coord|grid|map|city/i);
            var box = worldBoxOf(ctx, node);
            var texts = subtreeLabels(ctx, node, 6);
            mainCity = { path: truncText(path, 100), name: truncText(nm, 60), fields: fields, box: box ? [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)] : null, texts: texts };
          }
          if (samples.length < 24 && /(caravan|carriage|马车|horse|march|mapWagon|MapNodeAntique|antique|treasure|宝藏)/i.test(hay)) {
            var labels = subtreeLabels(ctx, node, 8);
            var joined = labels.join(' ') + ' ' + path + ' ' + nm;
            var isGold = /gold|传奇|legend/i.test(joined);
            if (isGold) legendarySeen++;
            if (/MapNodeAntique|antique|treasure|宝藏/i.test(hay)) treasureSeen++;
            var fields2 = componentFields(node, /id|instance|entity|coord|grid|quality|level|speed|state|army|treasure|march/i);
            var box2 = worldBoxOf(ctx, node);
            samples.push({
              path: truncText(path, 120),
              name: truncText(nm, 80),
              fields: fields2,
              compNames: compCtorNamesOf(node),
              ownerKeys: marshalSensitiveKeys(node),
              hasTreasure: /treasure|宝藏/i.test(hay),
              hasMarch: /march|caravan|carriage|mapWagon|马车/i.test(hay),
              goldSignal: isGold,
              box: box2 ? [Math.round(box2.x), Math.round(box2.y), Math.round(box2.width), Math.round(box2.height)] : null,
              texts: labels.slice(0, 4)
            });
          }
          if (homepageTexts.length < 8 && /UiHomepage/i.test(path) && !/_player_id|_btn_copy_id/.test(path)) {
            var ht = '';
            try { ht = SceneWalker.labelTextOf(node, ctx.cc); } catch (eHt) { ht = ''; }
            ht = String(ht || '').trim();
            if (ht) homepageTexts.push({ path: truncText(path, 100), text: truncText(ht, 60) });
          }
          var famHit = matchDetailFamily(path);
          if (famHit && !familyHits[famHit.key]) familyHits[famHit.key] = { node: node, path: path };
          if (!detailHit && !/_pool|_template/i.test(path) && !/ui_lord_treasure_detail/i.test(path)) {
            if (/ui_map_interaction_tips_pubg|ui-worldmap-pubg-building-info/i.test(path)) detailHit = { node: node, path: path };
            else if (/treasure.*detail|宝藏.*详情/i.test(path) && !/lord_treasure/i.test(path)) detailHit = { node: node, path: path };
          }
          if (/ui_map_interaction_mass_slect|ui_worldmap_com_node_rally_info/i.test(path)) pendingRallyNodes.push({ node: node, path: path });
        });
        Logger.info('diag/maincity-probe', 'main city probe', { found: !!mainCity, city: mainCity, nodeCount: nodes, homepageTexts: homepageTexts });
        Logger.info('diag/caravan-probe', 'caravan/treasure probe', { samples: samples.length, legendarySignals: legendarySeen, treasureSignals: treasureSeen, items: samples.slice(0, 12) });
        (function logCaravanVerify() {
          try {
            var _carSamples = samples.filter(function (s) { return s && s.hasMarch; }).slice(0, 12);
            var _treSamples = samples.filter(function (s) { return s && s.hasTreasure; }).slice(0, 12);
            Logger.info('diag/caravan-verify', 'caravan verify', {
              caravanSamples: _carSamples.map(function (s) {
                var f = s.fields || {};
                return {
                  name: s.name,
                  path: s.path,
                  armyType: f.armyType !== undefined ? f.armyType : null,
                  metaId: f.metaId !== undefined ? f.metaId : null,
                  bePlunderCount: f.bePlunderCount !== undefined ? f.bePlunderCount : null,
                  gridX: f.gridX !== undefined ? f.gridX : null,
                  gridY: f.gridY !== undefined ? f.gridY : null,
                  endGridX: f.endGridX !== undefined ? f.endGridX : null,
                  endGridY: f.endGridY !== undefined ? f.endGridY : null,
                  remainTime: f.remainTime !== undefined ? f.remainTime : null,
                  compNames: s.compNames || []
                };
              }),
              treasureSamples: _treSamples.map(function (s) {
                var f = s.fields || {};
                return {
                  name: s.name,
                  path: s.path,
                  treasureType: f.treasureType !== undefined ? f.treasureType : null,
                  occupyStartTime: f.occupyStartTime !== undefined ? f.occupyStartTime : null,
                  occupyEndTime: f.occupyEndTime !== undefined ? f.occupyEndTime : null,
                  isPicked: f.isPicked !== undefined ? f.isPicked : null,
                  destroyTime: f.destroyTime !== undefined ? f.destroyTime : null,
                  metaId: f.metaId !== undefined ? f.metaId : null,
                  compNames: s.compNames || []
                };
              }),
              dryRun: true
            });
          } catch (eCv) { warnSwallowed('50-session-core/logCaravanVerify', eCv); }
        })();
        Logger.info('diag/engine-version', 'engine version probe', { engineVersion: snap.engine.engineVersion || '', gameVersion: snap.engine.gameVersion || '', engine: snap.engine });
        DETAIL_FAMILIES.forEach(function (fam) {
          var hit = familyHits[fam.key] || null;
          var famButtons = [];
          if (hit) {
            famButtons = probeButtons(ctx, hit.node, hit.path, null).map(function (b) {
              return { text: b.text, active: b.active, interactable: b.interactable, matched: b.matched, box: b.box, path: b.path };
            });
          }
          Logger.info('diag/button-probe', 'detail family probe', {
            family: fam.key,
            note: fam.note,
            open: !!hit,
            detailPath: hit ? truncText(hit.path, 120) : '',
            buttons: famButtons
          });
        });
        var detail = detailHit;
        if (detail) {
          var counts = readRemainingCounts(ctx);
          Logger.info('diag/count-probe', 'remaining counts probe', counts);
        } else {
          Logger.info('diag/count-probe', 'treasure detail not open', { open: false });
        }
        _diagUi(2);
        await _diagYield();
        try { protoDiag(reason || 'manual-diag'); } catch (eProtoDiag) { }
        try { AntiqueProto.protoProbe(reason || 'manual-diag'); AntiqueProto.protoCandidates(reason || 'manual-diag'); } catch (eAnt) { }
        try { CaravanProto.protoCandidates(reason || 'manual-diag'); } catch (eCar) { }
        try { if (typeof ChatProto !== 'undefined' && ChatProto) { ChatProto.probe('treasure', reason || 'manual-diag'); ChatProto.probe('caravan', reason || 'manual-diag'); } } catch (eChatP) { }
        try { protoLvbuLaunchProbe(reason || 'manual-diag'); } catch (eLvP) { }
        var rallySamples = [];
        var rallyButtonsAll = [];
        pendingRallyNodes.forEach(function (pendingRally) {
          if (rallySamples.length >= 8) return;
          var rTexts = subtreeLabels(ctx, pendingRally.node, 8);
          var rBtns = probeButtons(ctx, pendingRally.node, pendingRally.path, ['加入', '参加', '参与']);
          rallySamples.push({ path: truncText(pendingRally.path, 120), texts: rTexts.slice(0, 6), buttons: rBtns.map(function (b) { return { text: b.text, active: b.active, interactable: b.interactable }; }) });
          rBtns.forEach(function (b) { rallyButtonsAll.push(b.text); });
        });
        try {
          var _compSeen = {};
          var _compList = [];
          var _compFields = {};
          SceneWalker.walkActiveScene(ctx, function (node) {
            var comps = [];
            try { comps = nodeComponentsOf(node); } catch (eC0) { comps = []; }
            comps.forEach(function (c) {
              if (!c || typeof c !== 'object') return;
              var cn = '';
              try { cn = (c.constructor && c.constructor.name) ? String(c.constructor.name) : ''; } catch (eC1) { cn = ''; }
              if (!cn) return;
              if (!_compSeen[cn]) {
                _compSeen[cn] = true;
                var cpath = '';
                try { cpath = SceneWalker.pathOf(node); } catch (eC2) { cpath = ''; }
                _compList.push({ ctor: cn.slice(0, 60), path: truncText(cpath, 100) });
              }
              if (!_compFields[cn]) {
                var fields = [];
                try {
                  for (var k in c) {
                    if (!hasOwnOf(c, k)) continue;
                    var v = c[k];
                    var t = (v === null) ? 'null' : (typeof v);
                    if (t === 'function') continue;
                    fields.push(k + ':' + t);
                    if (fields.length >= 40) break;
                  }
                } catch (eF) { warnSwallowed('50-session-core/logCaravanVerify', eF); }
                if (fields.length > 0) _compFields[cn] = fields;
              }
            });
          });
          Logger.info('diag/component-probe', 'scene comps', { count: _compList.length, items: _compList });
          Logger.info('diag/component-fields', 'component field names', { count: Object.keys(_compFields).length, items: _compFields });
          try {
            var _dataSeen = {};
            var _dataList = [];
            var _nameRe = /Proxy|Manager|Data|SysManager|Preset/i;
            SceneWalker.walkActiveScene(ctx, function (node) {
              var comps = [];
              try { comps = nodeComponentsOf(node); } catch (eC0) { comps = []; }
              comps.forEach(function (c) {
                if (!c || typeof c !== 'object') return;
                var cn = '';
                try { cn = (c.constructor && c.constructor.name) ? String(c.constructor.name) : ''; } catch (eC1) { cn = ''; }
                if (!cn || !_nameRe.test(cn) || _dataSeen[cn]) return;
                _dataSeen[cn] = true;
                var cpath = '';
                try { cpath = SceneWalker.pathOf(node); } catch (eC2) { cpath = ''; }
                var fields = [];
                try {
                  for (var k in c) {
                    if (!hasOwnOf(c, k)) continue;
                    var v = c[k];
                    if (v === null || v === undefined) continue;
                    if (typeof v === 'function') continue;
                    var info = k + ':' + (Array.isArray(v) ? 'Array[' + v.length + ']' : (isMapLike(v) ? 'Map[' + mapSizeOf(v) + ']' : (typeof v === 'object' ? 'Object' : typeof v)));
                    fields.push(info);
                    if (fields.length >= 30) break;
                  }
                } catch (eF) { warnSwallowed('50-session-core/logCaravanVerify', eF); }
                _dataList.push({ ctor: cn.slice(0, 60), path: truncText(cpath, 100), fields: fields });
              });
            });
            Logger.info('diag/scene-data-probe', 'scene data components', { count: _dataList.length, items: _dataList });
          } catch (eData) { warnSwallowed('50-session-core/logCaravanVerify', eData); }
        } catch (eComp) { warnSwallowed('50-session-core/logCaravanVerify', eComp); }
        Logger.info('diag/rally-probe', 'rally panel probe', { samples: rallySamples, buttons: rallyButtonsAll.slice(0, 12) });
          return _diagFinish({ ok: true, mainCityFound: !!mainCity, detailOpen: !!detail });
        } catch (eDiagRun) {
          try { Logger.warn('diag/search', 'diagnose failed', { reason: String(reason || '') }); } catch (eDl) { }
          return _diagFinish({ ok: false });
        }
      })();
    }
    // 宝藏每日剩余次数对照（SC-01 / SC-03）：结构字段路（countsOf 的 remain_Help / remain_Rob）
    // 对照同拍场景文本路（(\d+)\s*/\s*(\d+) 取 total - used）。只读旁路：窗口内不遍历场景，
    // 任一侧读不到不记录，且不改变 readRemainingCounts 的任何返回字段。
    var _treasureDailyWalkAt = 0;
    // 次数行判定（真机文案：「可协助盟友次数：3/3」「可劫掠他人次数：2/3」——关键字在标签文本里，
    // 路径里没有英文关键字；旧实现只按 path 过滤，真机永远 0 条）。
    var TREASURE_DAILY_ROW_RE = /次数|协助|盟友|劫掠|他人|帮助|protect|rob|loot|assist|remain|剩余/i;

    function treasureDailyRemainCompare(ctx, counts) {
      var helpLocal = (counts && typeof counts.helpRemain === 'number' && isFinite(counts.helpRemain)) ? counts.helpRemain : null;
      var robLocal = (counts && typeof counts.robRemain === 'number' && isFinite(counts.robRemain)) ? counts.robRemain : null;
      if (helpLocal === null && robLocal === null) return;
      if (!ctx || !ctx.scene) return;
      var now = Date.now();
      if ((now - _treasureDailyWalkAt) < 60000) return;
      _treasureDailyWalkAt = now;
      var hits = [];
      SceneWalker.walkActiveScene(ctx, function (node) {
        // 命中条数上限按规格 §3.5 的 extra.hits 口径取 8（0–8）。
        if (hits.length >= 8) return;
        var path = '';
        try { path = SceneWalker.pathOf(node); } catch (eP) { warnSwallowed('50-session-core/walkPath', eP); path = ''; }
        // 先用「自身标签 + 路径」判本节点是不是次数行（只对命中节点取子树文本，避免全场景递归）。
        var own = '';
        try {
          var lc0 = SceneWalker.getLabelComponent(ctx.cc, node);
          own = lc0 ? String(lc0.string === undefined || lc0.string === null ? (lc0.text || '') : lc0.string) : '';
        } catch (eL) { warnSwallowed('50-session-core/walkLabel', eL); }
        var ownIsNumPair = /\d+\s*\/\s*\d+/.test(own);
        var rowHit = TREASURE_DAILY_ROW_RE.test(own + ' ' + path);
        if (!rowHit && !ownIsNumPair) {
          try {
            var kids0 = Array.isArray(node.children) ? node.children : [];
            var kidMatch = 0, kidSelfRows = 0, kidHasSlash = 0;
            for (var ki = 0; ki < kids0.length; ki++) {
              var kc0 = SceneWalker.getLabelComponent(ctx.cc, kids0[ki]);
              var kt0 = kc0 ? String(kc0.string === undefined || kc0.string === null ? (kc0.text || '') : kc0.string) : '';
              if (!TREASURE_DAILY_ROW_RE.test(kt0) && !/\d+\s*\/\s*\d+/.test(kt0)) continue;
              kidMatch++;
              if (/\d+\s*\/\s*\d+/.test(kt0)) kidHasSlash++;
              if (TREASURE_DAILY_ROW_RE.test(kt0) && /\d+\s*\/\s*\d+/.test(kt0)) kidSelfRows++;
            }
            rowHit = kidMatch > 0 && (kidMatch === 1 || (kidSelfRows === 0 && kidHasSlash > 0));
          } catch (eKid) { warnSwallowed('50-session-core/dailyRowChild', eKid); }
        }
        if (!rowHit) return;
        var texts = subtreeLabels(ctx, node, 4);
        for (var i = 0; i < texts.length && hits.length < 8; i++) {
          // 逐条文本匹配：祖先节点的子树会把「协助」「劫掠」两行一起收进来，取第一条正则命中
          // 会把两行算成同一个值（假对照），所以一行一条文本各算各的；分类优先本行关键字，
          // 标签/数值拆成两个兄弟节点时取唯一的纯标签兄弟做上下文。
          var t = String(texts[i] || '');
          // 次数行是短标签（如「可协助盟友次数：3/3」）；带句子标点/过长的文本是聊天或公告（如「…提供了加速帮助！18/50」），不是次数行。
          if (t.length > 24 || /[！!？?。]/.test(t)) continue;
          var m = t.match(/(\d+)\s*\/\s*(\d+)/);
          if (!m) continue;
          var used = parseInt(m[1], 10);
          var total = parseInt(m[2], 10);
          if (!(isFinite(used) && isFinite(total) && total > 0 && used >= 0 && used <= total)) continue;
          var ctxText = t;
          if (!TREASURE_DAILY_ROW_RE.test(t)) {
            if (own && TREASURE_DAILY_ROW_RE.test(own)) ctxText = own + ' ' + t;
            else {
              // 平铺兄弟（如 协助 | 3/5 | 劫掠 | 2/5）：数值配最近的纯关键字兄弟，靠得近者优先。
              var kwNear = '';
              var kwDist = 1e9;
              for (var ki2 = 0; ki2 < texts.length; ki2++) {
                if (ki2 === i) continue;
                var kt2 = String(texts[ki2] || '');
                if (!TREASURE_DAILY_ROW_RE.test(kt2) || /\d+\s*\/\s*\d+/.test(kt2)) continue;
                var d2 = Math.abs(ki2 - i);
                if (d2 < kwDist) { kwDist = d2; kwNear = kt2; }
              }
              ctxText = (kwNear ? kwNear + ' ' : '') + t + ' ' + path;
            }
          }
          if (!TREASURE_DAILY_ROW_RE.test(ctxText)) continue;
          hits.push({ text: truncText(ctxText, 80), used: used, total: total });
        }
      });
      if (hits.length === 0) return;
      var helpSrv = null;
      var robSrv = null;
      var helpSample = '';
      var robSample = '';
      hits.forEach(function (h) {
        if (helpSrv === null && /protect|assist|保护|协助|帮助|盟友/i.test(h.text)) {
          helpSrv = h.total - h.used;
          helpSample = h.text;
        }
        if (robSrv === null && /rob|loot|掠夺|抢夺|打劫|劫掠/i.test(h.text)) {
          robSrv = h.total - h.used;
          robSample = h.text;
        }
      });
      [['help', helpLocal, helpSrv, helpSample], ['rob', robLocal, robSrv, robSample]].forEach(function (row) {
        if (row[1] === null || row[2] === null) return;
        // 本 kind 每拍两条（help / rob），节流由上面的 60s 场景遍历窗口统一约束：
        // 若再传 opt.throttleMs 会让同拍第二条被同 kind 节流吞掉（规格 §3.5.1）。
        var sample = String(row[3] || '');
        if (sample.length > 80) sample = sample.slice(0, 80);
        ServerCompare.record('treasure-daily-remain', 'treasure daily remain ' + row[0], row[1], row[2], {
          tol: 0,
          localVia: 'antique.countsOf.remain_' + row[0], serverVia: 'scene-text:(\\d+)/(\\d+)',
          extra: { field: row[0], hits: hits.length, sample: sample }
        });
      });
    }

    function readRemainingCounts(ctx) {
      var out = { protectRemain: null, robRemain: null, searchRemain: null, helpRemain: null, helpStr: '', robStr: '', searchMax: null, paths: [], source: 'none' };
      try {
        if (typeof AntiqueProto !== 'undefined' && AntiqueProto && typeof AntiqueProto.countsOf === 'function') {
          var ac = AntiqueProto.countsOf();
          if (ac) {
            out.searchRemain = (typeof ac.remain_Search === 'number') ? ac.remain_Search : null;
            out.helpRemain = (typeof ac.remain_Help === 'number') ? ac.remain_Help : null;
            out.protectRemain = (typeof ac.remain_Help === 'number') ? ac.remain_Help : null;
            out.robRemain = (typeof ac.remain_Rob === 'number') ? ac.remain_Rob : null;
            out.helpStr = ac.helpStr || '';
            out.robStr = ac.robStr || '';
            out.searchMax = (typeof ac.maxSearchDaily === 'number') ? ac.maxSearchDaily : null;
            out.source = ac.via ? ('antique:' + ac.via) : 'antique';
            if (out.protectRemain !== null || out.robRemain !== null) {
              try { treasureDailyRemainCompare(ctx, out); } catch (eCmpD) { warnSwallowed('50-session-core/readRemainingCounts', eCmpD); }
            }
            if (out.protectRemain !== null && out.robRemain !== null) return out;
          }
        }
      } catch (eAc) { warnSwallowed('50-session-core/readRemainingCounts', eAc); }
      // 没有逻辑上下文就没有可读的场景：明确早退，不去 walk 一个空/未知场景。
      if (!ctx || !ctx.scene) {
        out.source = 'no-ctx';
        out.paths = [];
        return out;
      }
      var hits = [];
      SceneWalker.walkActiveScene(ctx, function (node) {
        if (hits.length >= 12) return;
        var path = '';
        try { path = SceneWalker.pathOf(node); } catch (e) { warnSwallowed('50-session-core/walkPath', e); path = ''; }
        if (!/protect|rob|loot|assist|remain|次数|剩余/i.test(path)) return;
        var texts = subtreeLabels(ctx, node, 4);
        var hay = texts.join(' ') + ' ' + path;
        var m = hay.match(/(\d+)\s*\/\s*(\d+)/);
        if (!m) return;
        hits.push({ path: truncText(path, 100), text: truncText(hay, 80), used: parseInt(m[1], 10), total: parseInt(m[2], 10) });
      });
      hits.forEach(function (h) {
        if (out.protectRemain === null && /protect|assist|保护|协助/i.test(h.path + h.text)) out.protectRemain = h.total - h.used;
        if (out.robRemain === null && /rob|loot|掠夺|抢夺|打劫/i.test(h.path + h.text)) out.robRemain = h.total - h.used;
      });
      out.paths = hits.slice(0, 8);
      return out;
    }

    function protoMainCityGridOf() {
      try {
        var win = logicWinOf();
        if (!win) return null;
        var holders = [];
        var cls = null;
        try { cls = sysExportOfTop(win, 'UserPlayerInfo', ['chunks:///_virtual/player_user_info.ts', 'player_user_info.ts', 'player_user_info', 'UserPlayerInfo']); } catch (e0) { cls = null; }
        if (cls) {
          try { if (cls.Instance) holders.push(cls.Instance); } catch (e1) { }
          try { if (cls.instance) holders.push(cls.instance); } catch (e2) { }
          try { if (cls._instance) holders.push(cls._instance); } catch (e3) { }
          if (holders.length === 0) holders.push(cls);
        }
        try { if (win.cc && win.cc.UserPlayerInfo) holders.push(win.cc.UserPlayerInfo.Instance || win.cc.UserPlayerInfo.instance || win.cc.UserPlayerInfo); } catch (e4) { }
        for (var hi = 0; hi < holders.length; hi++) {
          var hd = holders[hi];
          if (!hd) continue;
          var gx = null;
          var gy = null;
          try { gx = hd.mapGridX; } catch (e5) { gx = null; }
          try { gy = hd.mapGridY; } catch (e6) { gy = null; }
          var nx = protoNum(gx);
          var ny = protoNum(gy);
          if (nx !== null && ny !== null) return { x: Math.round(nx), y: Math.round(ny), via: 'UserPlayerInfo.mapGridX/Y', holderIdx: hi };
        }
      } catch (e7) { warnSwallowed('50-session-core/protoMainCityGridOf', e7); }
      return null;
    }

    function locateMainCity(ctx) {
      if (!ctx) return null;
      var found = null;
      try {
        var _pg = protoMainCityGridOf();
        if (_pg) {
          var _pgRec = {
            path: 'UserPlayerInfo.mapGridX/Y', name: '主城格', fields: {}, via: 'user-info',
            x: _pg.x, y: _pg.y, coordX: _pg.x, coordY: _pg.y, box: null, at: Date.now()
          };
          runtime.mainCity = _pgRec;
          return _pgRec;
        }
      } catch (ePc) { warnSwallowed('50-session-core/locateMainCity', ePc); }
      var myId = runtime.currentProfileId || (lastQueriedPlayerId && lastQueriedPlayerId.value ? String(lastQueriedPlayerId.value) : '');
      SceneWalker.walkActiveScene(ctx, function (node) {
        if (found) return;
        var path = '';
        var nm = '';
        try { path = SceneWalker.pathOf(node); } catch (e) { warnSwallowed('50-session-core/walkPath', e); path = ''; }
        try { nm = node.name || ''; } catch (e2) { nm = ''; }
        var hay = path + ' ' + nm;
        if (!/main.?city|my.?city|home.?city|own.?city|player.?city|主城|城池/i.test(hay)) return;
        if (/\/ui_layer\/|\/UILevelHUD\/|\/view\/|:but\b|_but_|Button|Btn/i.test(hay)) return;
        var fields = componentFields(node, /id|coord|grid|map|city/i);
        if (myId) {
          var hitId = false;
          Object.keys(fields).forEach(function (k) { if (String(fields[k]).indexOf(myId) !== -1) hitId = true; });
          if (!hitId && !/main|my|own|home|主城/i.test(hay)) return;
        }
        var box = worldBoxOf(ctx, node);
        var coord = null;
        var texts = subtreeLabels(ctx, node, 6);
        var pc = parseCoordFromTexts(texts);
        if (pc) coord = pc;
        else {
          Object.keys(fields).forEach(function (k) {
            if (coord) return;
            var v = fields[k];
            if (v && typeof v === 'object') return;
            var mm = String(v).match(/(-?\d+)[,\s]+(-?\d+)/);
            if (mm) coord = { x: parseInt(mm[1], 10), y: parseInt(mm[2], 10) };
          });
        }
        var wx = coord ? coord.x : (box ? box.x + box.width / 2 : null);
        var wy = coord ? coord.y : (box ? box.y + box.height / 2 : null);
        found = {
          path: truncText(path, 120),
          name: truncText(nm, 60),
          fields: fields,
          x: wx,
          y: wy,
          coordX: coord ? coord.x : null,
          coordY: coord ? coord.y : null,
          box: box ? [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)] : null,
          at: Date.now()
        };
      });
      runtime.mainCity = found;
      return found;
    }

    // 倒计时字段解析：绝对时间戳（毫秒，与官方 serverCurrTime 同量纲）优先，其次「本身就是秒数」的剩余值。
    // 返回 finishMs（绝对结束毫秒，可为 null）与 sec（已是秒数的剩余值，可为 null），渲染与求值共用一份解析。
    function treasureRemainFieldsOf(item) {
      var out = { finishMs: null, sec: null, field: '' };
      if (!item) return out;
      var names = ['remainAt', 'finishTime', 'rewardTime', 'destroyTime', 'occupyEndTime', 'endTime', 'remainTime'];
      for (var i = 0; i < names.length; i++) {
        var v = item[names[i]];
        if (typeof v === 'number' && isFinite(v) && v > 0) {
          if (v > 1000000000) { out.finishMs = v; out.field = names[i]; return out; }
          out.sec = Math.round(v); out.field = names[i];
          return out;
        }
      }
      return out;
    }

    // 剩余秒数：官方口径 Math.ceil((endTime - serverCurrTime) / 1e3)（HUD 与倒计时标签同一条式）。
    // 「现在」走服务器时钟（treasureNowMsOf），读不到才退回本地 Date.now()。
    function treasureRemainSecOf(item, nowMsOpt) {
      var f = treasureRemainFieldsOf(item);
      if (f.finishMs !== null) {
        var nowMs = (typeof nowMsOpt === 'number' && isFinite(nowMsOpt)) ? nowMsOpt : treasureNowMsOf();
        return Math.ceil((f.finishMs - nowMs) / 1000);
      }
      return f.sec;
    }

    function treasureNextIntervalMs(list) {
      var nearest = null;
      (list || []).forEach(function (it) {
        var r = treasureRemainSecOf(it);
        if (r === null || !isFinite(r)) return;
        if (nearest === null || r < nearest) nearest = r;
      });
      if (nearest === null) return SEARCH_REFRESH_MS;
      if (nearest < 30) return TREASURE_URGENT_MIN_MS;
      if (nearest <= 120) return 5000;
      return 15000;
    }

    function candidateKeyOf(item) {
      if (!item) return '';
      if (item.instanceId) return 'id:' + item.instanceId;
      var coord = item.coordText || ((item.x !== null && item.x !== undefined) ? (item.x + ',' + item.y) : '');
      return [item.path || '', coord, item.ownerText || '', item.quality || ''].join('|');
    }

    function cellOf(item) {
      if (!item) return '';
      var cx = (typeof item.mapX === 'number') ? item.mapX : (typeof item.x === 'number' ? item.x : (typeof item.gridX === 'number' ? item.gridX : null));
      var cy = (typeof item.mapY === 'number') ? item.mapY : (typeof item.y === 'number' ? item.y : (typeof item.gridY === 'number' ? item.gridY : null));
      if (typeof cx !== 'number' || typeof cy !== 'number') return '';
      return Math.floor(cx / MAP_CELL_SIZE) + ',' + Math.floor(cy / MAP_CELL_SIZE);
    }

    function rallyPollMsOf(p) {
      var prof = p || profile();
      var rcfg = rallyCfgOf(prof);
      return rallyEffectivePollMsOf(rcfg);
    }
    function sessionIntervalMs() {
      var ss = runtime.searchSessionRally || runtime.searchSession;
      if (ss && String(ss.mode || '') === 'rally') return rallyPollMsOf(null);
      return SEARCH_REFRESH_MS_ACTIVE;
    }
    function restartTimerIfRally() {
      var ss = runtime.searchSessionRally;
      if (!ss || String(ss.mode || '') !== 'rally') return false;
      startRallyTimer();
      return true;
    }

    function protoMaskId(v) { return maskMiddle(v); }

    function protoCfgOf(p) {
      var prof = p || profile();
      var rallyCfg = rallyCfgOf(prof);
      return rallyCfg.protocolJoin || normalizeProtocolJoin(null, null);
    }

    function protoLogic() {
      var disc = runtime.discovered;
      var win = disc && disc.logicWin ? disc.logicWin : null;
      if (!win) return null;
      try { return win.cc || null; } catch (e) { return null; }
    }

    function protoExport(win, name) {
      var out = { found: false, keys: [], value: null };
      try {
        var cc = win && win.cc ? win.cc : null;
        if (!cc) return out;
        if (cc[name] !== undefined && cc[name] !== null) {
          out.found = true;
          out.value = cc[name];
          try { out.keys = Object.keys(cc[name]).slice(0, 20); } catch (e0) { out.keys = []; }
          out.via = 'cc-name';
          return out;
        }
        var cands = [];
        try { if (cc.System) cands.push(cc.System); } catch (e2) { }
        try { if (win.System) cands.push(win.System); } catch (e3) { }
        for (var i = 0; i < cands.length; i++) {
          var reg = cands[i];
          if (!reg || typeof reg !== 'object') continue;
          var hit = null;
          try {
            if (typeof reg.get === 'function') hit = reg.get(name);
            else if (reg[name] !== undefined) hit = reg[name];
          } catch (e4) { hit = null; }
          if (hit !== null && hit !== undefined) {
            out.found = true;
            out.value = hit;
            try { out.keys = Object.keys(hit).slice(0, 20); } catch (e5) { out.keys = []; }
            out.via = 'system-get';
            return out;
          }
        }
        try {
          var _sysClsP = sysExportOfTop(win, name, protoPathHintsOf(name));
          if (_sysClsP !== null) {
            out.found = true;
            out.value = _sysClsP;
            try { out.keys = Object.keys(_sysClsP).slice(0, 20); } catch (e0s) { out.keys = []; }
            out.via = 'sys-mod:' + name;
            return out;
          }
        } catch (eSysP) { warnSwallowed('50-session-core/protoExport', eSysP); }
        try {
          var _probeKeys = protoPathHintsOf(name);
          for (var kk = 0; kk < cands.length && !out.found; kk++) {
            var _reg2 = cands[kk];
            if (!_reg2 || typeof _reg2 !== 'object') continue;
            for (var kj = 0; kj < _probeKeys.length; kj++) {
              var _ns2 = null;
              try { _ns2 = (typeof _reg2.get === 'function') ? _reg2.get(_probeKeys[kj]) : _reg2[_probeKeys[kj]]; } catch (e8) { _ns2 = null; }
              var _pick2 = sysPickFrom(_ns2, name);
              if (_pick2 !== null) {
                out.found = true;
                out.value = _pick2;
                try { out.keys = Object.keys(_pick2).slice(0, 20); } catch (e9) { out.keys = []; }
                out.via = 'sys-mod:' + _probeKeys[kj];
                return out;
              }
            }
          }
        } catch (e12) { warnSwallowed('50-session-core/protoExport', e12); }
      } catch (e6) { warnSwallowed('50-session-core/protoExport', e6); }
      return out;
    }

    function protoProxy() {
      var disc = runtime.discovered;
      var win = disc && disc.logicWin ? disc.logicWin : null;
      if (!win || !win.cc) return null;
      var names = ['AllianceWarProxy', 'alliance_war_proxy'];
      var inst = null;
      for (var i = 0; i < names.length; i++) {
        var exp = protoExport(win, names[i]);
        if (exp.found && exp.value) {
          var v = exp.value;
          try { if (v.Instance) { inst = v.Instance; break; } } catch (e) { inst = null; }
          try { if (!inst && v._instance) { inst = v._instance; break; } } catch (e1) { }
          try { if (!inst && v.Ins) { inst = v.Ins; break; } } catch (e1b) { }
          try { if (!inst && v.instance) { inst = v.instance; break; } } catch (e2) { }
          if (!inst && (v.massDatas !== undefined || v.massDataMap !== undefined || v.autoRallyInfo !== undefined)) inst = v;
        }
        if (inst) break;
      }
      if (!inst) return null;
      try { protoInstallMassHook(inst); } catch (eHook) { }
      return inst;
    }

    var PROTO_MASS_METHOD_CANDIDATES = ['setMassData', 'addMassData', 'updateMassData', 'pushMassData', 'insertMassData', 'onMassDataUpdate', 'onMassDataChange', 'refreshMassData'];
    var _massPushLastAt = 0;
    function protoScheduleMassPush(methodName) {
      var ss = runtime.searchSessionRally;
      if (!ss || String(ss.mode || '') !== 'rally') return false;
      if (runtime.locked || document.hidden) return false;
      if (runtime.massPushTimer !== null && runtime.massPushTimer !== undefined) return false;
      if ((Date.now() - _massPushLastAt) < 500) return false;
      runtime.massPushTimer = Scheduler.after({
        id: 'rally.mass-push', level: 'H', scenario: 'rally', delayMs: 0,
        run: function () {
          runtime.massPushTimer = null;
          _massPushLastAt = Date.now();
          var s2 = runtime.searchSessionRally;
          if (!s2 || String(s2.mode || '') !== 'rally') return;
          if (runtime.locked || document.hidden) return;
          Logger.debug('rally/wake', 'rally wake on mass push', { source: 'mass-push', method: String(methodName || '') });
          try { tick('mass-push', 'rally'); } catch (eMp) { }
        }
      });
      return true;
    }
    function protoInstallMassHook(inst) {
      if (!inst || typeof inst !== 'object') return false;
      try { if (inst.__sgbhMassHookPatched) return !!(runtime.rallyMassHook && runtime.rallyMassHook.installed); } catch (e0) { return false; }
      var hit = '';
      try { inst.__sgbhMassHookPatched = true; } catch (e1) { return false; }
      for (var i = 0; i < PROTO_MASS_METHOD_CANDIDATES.length && !hit; i++) {
        var nm = PROTO_MASS_METHOD_CANDIDATES[i];
        var fn = null;
        try { fn = inst[nm]; } catch (e2) { fn = null; }
        if (typeof fn !== 'function') continue;
        try {
          inst[nm] = (function (name, orig) {
            return function () {
              var ret = orig.apply(this, arguments);
              try { protoScheduleMassPush(name); } catch (e3) { }
              return ret;
            };
          })(nm, fn);
          hit = nm;
        } catch (e4) { hit = ''; }
      }
      runtime.rallyMassHook = { at: Date.now(), method: hit, installed: !!hit, probed: PROTO_MASS_METHOD_CANDIDATES.slice() };
      if (hit) Logger.info('rally/mass-hook', 'mass hooked', { method: hit, installed: true, eventDriven: true });
      else Logger.debug('rally/mass-hook', 'mass hook not found', { installed: false, probed: PROTO_MASS_METHOD_CANDIDATES.slice(), eventDriven: false });
      return !!hit;
    }

    function protoSg() {
      try {
        var win = logicWinOf();
        if (win && win.sg) { protoSg._via = 'window-sg'; return win.sg; }
      } catch (e0) { warnSwallowed('50-session-core/protoSg', e0); }
      try {
        if (typeof globalThis !== 'undefined' && globalThis && globalThis.sg) { protoSg._via = 'window-sg'; return globalThis.sg; }
      } catch (e1) { }
      try {
        if (typeof window !== 'undefined' && window && window.sg) { protoSg._via = 'window-sg'; return window.sg; }
      } catch (e2) { }
      var cc = protoLogic();
      if (cc) {
        try { if (cc.sg) { protoSg._via = 'cc-sg'; return cc.sg; } } catch (e3) { }
        try { if (cc._sg) { protoSg._via = 'cc-sg'; return cc._sg; } } catch (e4) { }
      }
      protoSg._via = 'none';
      return null;
    }

    function protoMsgMgr() {
      var win = logicWinOf();
      var exp = protoExport(win, 'MsgMgr');
      if (exp.found && exp.value) {
        var v = exp.value;
        try { if (v.Instance) return v.Instance; } catch (e) { }
        try { if (v.instance) return v.instance; } catch (e2) { }
        if (typeof v.sendMsg === 'function') return v;
        return null;
      }
      try {
        var cc = win && win.cc ? win.cc : null;
        if (cc && cc.MsgMgr && typeof cc.MsgMgr.sendMsg === 'function') return cc.MsgMgr;
        if (cc && cc.MsgMgr && cc.MsgMgr.Instance && typeof cc.MsgMgr.Instance.sendMsg === 'function') return cc.MsgMgr.Instance;
      } catch (e3) { warnSwallowed('50-session-core/protoMsgMgr', e3); }
      return null;
    }

    // serverCurrTime 归一成毫秒：官方 CommonData.Instance.serverCurrTime 是 Unix 毫秒
    // （analysis/decoded 里倒计时一律 `Math.ceil((endTime - X.Instance.serverCurrTime) / 1e3)`，
    //  endTime 就是毫秒时间戳）。读到 10 位秒值（< 1e12）时按秒换算，避免量纲搞错差 1000 倍。
    function serverNowMsFromHolder(h) {
      if (!h) return null;
      var raw = null;
      try { raw = h.serverCurrTime; } catch (eR) { return null; }
      var v = protoNum(raw);
      if (v === null || !isFinite(v) || v <= 0) return null;
      return (v < 1e12) ? (v * 1000) : v;
    }

    // 从一组候选持有者里读第一个可用的服务器时钟（毫秒）；都读不到返回 null。
    function serverNowMsFromHolders(holders) {
      for (var i = 0; i < holders.length; i++) {
        var ms = serverNowMsFromHolder(holders[i]);
        if (ms !== null) return ms;
      }
      return null;
    }

    // 服务器时钟的候选持有者（按官方优先级）：
    //   1) cc.CommonData.Instance —— 官方导出名（大写 I），HUD 与倒计时读的就是它；
    //   2) cc.CommonData.instance —— 旧版/桩里的小写写法；
    //   3) cc.CommonData 自身；
    //   4) sysExportOfTop('CommonData') 模块命名空间 / 类 / 实例（cc 上没有时的兜底）。
    // cc 这一组优先且单独成组：正常路径（真机）第一组就命中，不需要走 System 注册表查询，
    // 每秒 tick 不会因为兜底分支多花时间。
    function serverNowCCHoldersOf(win) {
      var holders = [];
      try {
        var cc = win && win.cc ? win.cc : null;
        if (cc && cc.CommonData) {
          try { if (cc.CommonData.Instance) holders.push(cc.CommonData.Instance); } catch (e1) { }
          try { if (cc.CommonData.instance) holders.push(cc.CommonData.instance); } catch (e2) { }
          holders.push(cc.CommonData);
        }
      } catch (e0) { warnSwallowed('50-session-core/serverNowCCHoldersOf', e0); }
      return holders;
    }

    function serverNowSysHoldersOf(win) {
      var holders = [];
      try {
        if (win && typeof sysExportOfTop === 'function') {
          var ex = sysExportOfTop(win, 'CommonData', ['chunks:///_virtual/common_data.ts', 'common_data.ts', 'CommonData']);
          if (ex) {
            try { if (ex.Instance) holders.push(ex.Instance); } catch (e3) { }
            try { if (ex.instance) holders.push(ex.instance); } catch (e4) { }
            holders.push(ex);
          }
        }
      } catch (e5) { warnSwallowed('50-session-core/serverNowSysHoldersOf', e5); }
      return holders;
    }

    // 服务器时钟（毫秒）；所有候选都读不到时返回 null（调用方退回 Date.now()）。
    function treasureServerNowMsOf() {
      try {
        var win = logicWinOf();
        var ms = serverNowMsFromHolders(serverNowCCHoldersOf(win));
        if (ms !== null) return ms;
        return serverNowMsFromHolders(serverNowSysHoldersOf(win));
      } catch (e6) { warnSwallowed('50-session-core/treasureServerNowMsOf', e6); }
      return null;
    }

    // 倒计时口径的「现在」：优先服务器时钟，读不到才退回本地 Date.now()。
    function treasureNowMsOf() {
      var ms = treasureServerNowMsOf();
      return (ms !== null) ? ms : Date.now();
    }

    function protoServerNow() {
      return treasureServerNowMsOf();
    }

    function protoHeroPowerOf(heroInfoItem, heroId) {
      if (!heroInfoItem || typeof heroInfoItem !== 'object') return null;
      var fields = ['battlePower', 'combatPower', 'fightPower', 'fightingCapacity', 'power', 'combat', 'attrPower'];
      for (var i = 0; i < fields.length; i++) {
        var v = protoNum(heroInfoItem[fields[i]]);
        if (v !== null) return { value: v, field: fields[i] };
      }
      try {
        var winHp = logicWinOf();
        var cu = cfgUtilsTop(winHp);
        if (cu && typeof cu.GetRawConfigById === 'function') {
          var enumKey = cfgEnumKeyTop(winHp, 'Hero');
          var row = cu.GetRawConfigById(enumKey, heroId);
          if (row) {
            for (var j = 0; j < fields.length; j++) {
              var w = protoNum(row[fields[j]]);
              if (w !== null) return { value: w, field: 'cfg.' + fields[j] };
            }
          }
        }
      } catch (e2) { warnSwallowed('50-session-core/protoHeroPowerOf', e2); }
      return null;
    }

    function rallyCachePid() {
      return runtime.currentProfileId || (lastQueriedPlayerId && lastQueriedPlayerId.value ? String(lastQueriedPlayerId.value) : '');
    }

    function rallyCacheLoad() {
      var pid = rallyCachePid();
      if (runtime.rallyLocalCache && runtime.rallyLocalCache._pid === pid) return runtime.rallyLocalCache;
      try {
        var raw = storageGet(RALLY_CACHE_KEY, null);
        var store = (raw && typeof raw === 'object') ? raw : {};
        var entry = (pid && store[pid] && typeof store[pid] === 'object') ? store[pid] : {};
        runtime.rallyLocalCache = {
          _pid: pid,
          at: (typeof entry.at === 'number' && isFinite(entry.at)) ? entry.at : 0,
          source: String(entry.source || ''),
          presets: Array.isArray(entry.presets) ? entry.presets.slice(0, 100) : [],
          follows: Array.isArray(entry.follows) ? entry.follows.slice(0, 200) : []
        };
        try {
          var _winL = logicWinOf();
          (runtime.rallyLocalCache.presets || []).forEach(function (p) {
            if (!p || typeof p !== 'object') return;
            var ids = Array.isArray(p.heroIds) ? p.heroIds : [];
            if (ids.length === 0) return;
            var names = Array.isArray(p.heroNames) ? p.heroNames.slice() : [];
            for (var i = 0; i < ids.length; i++) {
              var cur = String(names[i] === undefined || names[i] === null ? '' : names[i]).trim();
              var rawId = String(ids[i]);
              if (cur !== '' && cur !== rawId) continue;
              var nm = '';
              try { nm = heroNameTop(_winL, ids[i]) || ''; } catch (eHn) { nm = ''; }
              if (nm !== '') names[i] = nm;
            }
            p.heroNames = names;
          });
        } catch (eRehydrate) { warnSwallowed('50-session-core/rallyCacheLoad', eRehydrate); }
      } catch (e) {
        runtime.rallyLocalCache = { _pid: pid, at: 0, source: '', presets: [], follows: [] };
      }
      return runtime.rallyLocalCache;
    }

    function rallyCacheSave(cache) {
      var pid = rallyCachePid();
      if (!pid || !cache) return false;
      try {
        var raw = storageGet(RALLY_CACHE_KEY, null);
        var store = (raw && typeof raw === 'object') ? raw : {};
        store[pid] = {
          at: cache.at || Date.now(),
          source: String(cache.source || ''),
          presets: (cache.presets || []).slice(0, 100),
          follows: (cache.follows || []).slice(0, 200)
        };
        storageSet(RALLY_CACHE_KEY, store);
        runtime.rallyLocalCache = store[pid];
        try { runtime.rallyLocalCache._pid = pid; } catch (e2) { }
        return true;
      } catch (e) {
        return false;
      }
    }

    function rallyPresetListFromData(data) {
      var out = [];
      if (!data || typeof data !== 'object') return out;
      var _winPreset = (runtime && runtime.discovered && runtime.discovered.logicWin) ? runtime.discovered.logicWin : null;
      try {
        var gd = data._groupData || data.groupData;
        var groups = [];
        if (isMapLike(gd)) {
          gd.forEach(function (v, k) { groups.push({ gid: String(k), grp: v }); });
        } else if (gd && typeof gd === 'object') {
          Object.keys(gd).forEach(function (k) { groups.push({ gid: String(k), grp: gd[k] }); });
        }
        groups.forEach(function (g) {
          var grp = g.grp;
          if (!grp || typeof grp !== 'object') return;
          try {
            var _ownGid = (grp.groupId !== undefined && grp.groupId !== null) ? String(grp.groupId) : null;
            if (_ownGid !== null && _ownGid !== '') g.gid = _ownGid;
          } catch (eOg) { warnSwallowed('50-session-core/rallyPresetListFromData', eOg); }
          var _valid = null;
          try { if (grp.valid !== undefined && grp.valid !== null) _valid = !!grp.valid; } catch (eVd) { _valid = null; }
          if (_valid === false) return;
          var _groupName = '';
          try {
            _groupName = (grp.name !== undefined && grp.name !== null) ? String(grp.name)
              : ((grp.groupName !== undefined && grp.groupName !== null) ? String(grp.groupName) : '');
          } catch (eVn) { _groupName = ''; }
          var _unlockCount = null;
          try {
            var _uc = (grp.unlockCount !== undefined && grp.unlockCount !== null) ? grp.unlockCount : (grp.unLockCount !== undefined ? grp.unLockCount : null);
            if (_uc !== null) { var _ucn = protoNum(_uc); if (_ucn !== null) _unlockCount = _ucn; }
          } catch (eUc) { _unlockCount = null; }
          var _validUnknown = (_valid === null);
          var itemsMap = null;
          try { itemsMap = grp.groupData || grp._groupData || null; } catch (e) { itemsMap = null; }
          var items = [];
          if (isMapLike(itemsMap)) {
            itemsMap.forEach(function (v, k) { items.push({ id: String(k), item: v }); });
          } else if (itemsMap && typeof itemsMap === 'object') {
            Object.keys(itemsMap).forEach(function (k) { items.push({ id: String(k), item: itemsMap[k] }); });
          }
          items.forEach(function (it) {
            var item = it.item;
            var heroIds = [];
            var heroNames = [];
            var soldiers = null;
            var soldierPercents = null;
            try {
              var sd = item && item.serverData ? item.serverData : null;
              var rawHeroes = (sd && Array.isArray(sd.heroIds)) ? sd.heroIds : ((item && Array.isArray(item.heroIds)) ? item.heroIds : []);
              rawHeroes.forEach(function (h, hIdx) {
                var hid = '';
                var hname = '';
                if (h && typeof h === 'object') {
                  hid = String(h.heroId !== undefined ? h.heroId : (h.id !== undefined ? h.id : (h.metaId !== undefined ? h.metaId : ''))).trim();
                  hname = String(h.name || h.heroName || h.nickName || '').trim();
                } else {
                  var s = String(h === null || h === undefined ? '' : h).trim();
                  hid = s;
                }
                if (hid === '' || hid === '0') return;
                heroIds.push(hid);
                if (!hname) {
                  try { hname = heroNameTop(_winPreset, hid) || ''; } catch (eHn) { hname = ''; }
                }
                heroNames.push(hname || hid);
                void hIdx;
              });
              if (sd) {
                soldiers = (sd.soldiers !== undefined ? sd.soldiers : null);
                soldierPercents = (sd.soldierPercents !== undefined ? sd.soldierPercents : null);
              }
              if (soldiers === null && item && item.soldiers !== undefined) soldiers = item.soldiers;
              if (soldierPercents === null && item && item.soldierPercents !== undefined) soldierPercents = item.soldierPercents;
            } catch (e2) { warnSwallowed('50-session-core/rallyPresetListFromData', e2); }
            var soldierDetails = [];
            try {
              if (soldiers && typeof soldiers === 'object') {
                var _pushSold = function (k, v) {
                  var cnt = protoNum(v && typeof v === 'object' ? (v.count !== undefined ? v.count : v) : v);
                  if (cnt === null) cnt = 0;
                  var nm = '';
                  try { nm = soldierNameTop(_winPreset, k); } catch (eSn) { nm = ''; }
                  soldierDetails.push({ id: String(k), name: nm || ('兵种' + String(k)), count: cnt });
                };
                if (isMapLike(soldiers)) soldiers.forEach(function (v, k) { _pushSold(k, v); });
                else Object.keys(soldiers).forEach(function (k) { _pushSold(k, soldiers[k]); });
              }
            } catch (eSd) { soldierDetails = []; }
            out.push({
              groupId: g.gid,
              presetId: it.id,
              presetKey: (g.gid !== '' ? (g.gid + '|' + it.id) : String(it.id)),
              groupName: truncText(_groupName, 40),
              unlockCount: _unlockCount,
              groupValid: _valid,
              validUnknown: _validUnknown,
              heroIds: heroIds.slice(),
              heroNames: heroNames.slice(),
              soldierKeys: soldiers && typeof soldiers === 'object' ? Object.keys(soldiers).slice(0, 20) : [],
              soldiers: soldiers,
              soldierPercents: soldierPercents,
              soldierDetails: soldierDetails,
              presetSoldierCount: protoSoldierTotal(soldiers)
            });
          });
        });
      } catch (e3) { return out; }
      return out.slice(0, 100);
    }

    function rallyPresetKeyOf(p) {
      if (!p) return '';
      if (p.presetKey) return String(p.presetKey);
      var gid = String(p.groupId || '');
      var pid = String(p.presetId || '');
      return gid !== '' ? (gid + '|' + pid) : pid;
    }

    function availSoldierSourceOf() {
      function cntOf(v) {
        if (!v) return 0;
        if (isMapLike(v)) return mapSizeOf(v);
        if (Array.isArray(v)) return v.length;
        if (typeof v === 'object') { try { return Object.keys(v).length; } catch (e) { return 0; } }
        return 0;
      }
      try {
        var win = logicWinOf();
        var cc = win && win.cc ? win.cc : null;
        var holders = [];
        try {
          var cd = cc && cc.CommonData && cc.CommonData.instance ? cc.CommonData.instance : null;
          if (cd) holders.push({ o: cd, tag: 'city.CommonData' });
        } catch (e0) { warnSwallowed('50-session-core/availSoldierSourceOf', e0); }
        try {
          var exp = protoExport(win, 'UserTroopsData');
          if (exp.found && exp.value) {
            var v = exp.value;
            var utd = null;
            try { utd = v.Instance || v.instance || v.Ins || v._instance || v; } catch (eU) { utd = v; }
            if (utd) holders.push({ o: utd, tag: 'city.UserTroopsData' });
          }
        } catch (e1) { warnSwallowed('50-session-core/availSoldierSourceOf', e1); }
        try {
          var sdc = sysExportOfTop(win, 'default', ['chunks:///_virtual/soldiers_data.ts', 'soldiers_data.ts', 'soldiers_data']);
          if (sdc) {
            var sdi = null;
            try { sdi = sdc.Instance || sdc.instance || null; } catch (eSd0) { sdi = null; }
            if (sdi) {
              holders.push({ o: sdi, tag: 'soldiersData' });
            } else if (sdc.citySoldiersData) {
              holders.push({ o: sdc, tag: 'soldiersDataCls' });
            }
          }
        } catch (eSdAll) { warnSwallowed('50-session-core/availSoldierSourceOf', eSdAll); }
        var keys = ['citySoldiersData', 'citySoldier', 'citySoldierMap', 'citySoldiers', 'soldierMap', 'soldiers'];
        for (var i = 0; i < holders.length; i++) {
          for (var j = 0; j < keys.length; j++) {
            var vv = null;
            try { vv = holders[i].o[keys[j]]; } catch (eK) { vv = null; }
            if (vv && typeof vv === 'object' && cntOf(vv) > 0) {
              return { map: vv, source: holders[i].tag + '.' + keys[j] };
            }
          }
        }
      } catch (eA) { warnSwallowed('50-session-core/cntOf', eA); }
      try {
        var px = protoProxy();
        var info = px && px.autoRallyInfo ? px.autoRallyInfo : null;
        if (info && info.soldierMap && typeof info.soldierMap === 'object' && cntOf(info.soldierMap) > 0) {
          return { map: info.soldierMap, source: 'autoRallyInfo.soldierMap' };
        }
      } catch (eB) { warnSwallowed('50-session-core/availSoldierSourceOf', eB); }
      return { map: null, source: 'none' };
    }

    function rallyArmRaceSettingTop() {
      var out = { inst: null, via: '' };
      try {
        var win = logicWinOf();
        var hints = ['chunks:///_virtual/arm_race_setting_config.ts', 'arm_race_setting_config.ts', 'arm_race_setting_config'];
        var exp = null;
        try {
          var ex = protoExport(win, 'ArmRaceSetting');
          if (ex && ex.found && ex.value) { exp = ex.value; out.via = 'export.ArmRaceSetting' + (ex.via ? '(' + ex.via + ')' : ''); }
        } catch (e0) { exp = null; }
        if (!exp) {
          try {
            var s = sysExportOfTop(win, 'ArmRaceSetting', hints);
            if (s) { exp = s; out.via = 'sys-mod:arm_race_setting_config'; }
          } catch (e1) { exp = null; }
        }
        if (!exp) {
          try {
            var e2 = antiqueExportOf('ArmRaceSetting', hints);
            if (e2 && e2.found && e2.value) { exp = e2.value; out.via = 'export.ArmRaceSetting'; }
          } catch (e3) { exp = null; }
        }
        if (exp) {
          var inst = null;
          try { inst = exp.Instance || exp.instance || exp._instance || exp; } catch (e4) { inst = exp; }
          out.inst = inst;
        }
      } catch (eAll) { warnSwallowed('50-session-core/rallyArmRaceSettingTop', eAll); }
      return out;
    }

    function rallySettingConfigTop() {
      var out = { inst: null, via: '' };
      try {
        var win = logicWinOf();
        var hints = ['chunks:///_virtual/setting_config.ts', 'setting_config.ts', 'setting_config'];
        var names = ['Setting', 'SettingConfig', 'setting_config'];
        var exp = null;
        for (var ni = 0; ni < names.length && !exp; ni++) {
          var name = names[ni];
          try {
            var ex = protoExport(win, name);
            if (ex && ex.found && ex.value) { exp = ex.value; out.via = 'export.' + name + (ex.via ? '(' + ex.via + ')' : ''); }
          } catch (e0) { exp = null; }
          if (exp) break;
          try {
            var s = sysExportOfTop(win, name, hints);
            if (s) { exp = s; out.via = 'sys-mod:setting_config(' + name + ')'; }
          } catch (e1) { exp = null; }
          if (exp) break;
          try {
            var e2 = antiqueExportOf(name, hints);
            if (e2 && e2.found && e2.value) { exp = e2.value; out.via = 'export.' + name; }
          } catch (e3) { exp = null; }
        }
        if (exp) {
          var inst = null;
          try {
            if (typeof exp.GetValue === 'function') inst = exp;
            else inst = exp.Instance || exp.instance || exp._instance || exp;
          } catch (e4) { inst = exp; }
          out.inst = inst;
        }
      } catch (eAll) { warnSwallowed('50-session-core/rallySettingConfigTop', eAll); }
      return out;
    }

    function rallyCapNumOfRaw(raw) {
      if (raw === null || raw === undefined) return { value: null, note: '' };
      if (typeof raw === 'string' && raw.trim() === '') return { value: null, note: '' };
      var n = topNumOf(raw);
      if (n !== null && isFinite(n) && n >= 0) return { value: n, note: '' };
      var str = String(raw).trim();
      var segs = str.split(/[|,;]/);
      for (var i = 0; i < segs.length; i++) {
        var t = String(segs[i] || '').trim();
        if (t === '') continue;
        var n2 = topNumOf(t);
        if (n2 !== null && isFinite(n2) && n2 >= 0) return { value: n2, note: '(first-token)' };
      }
      return { value: null, note: '' };
    }

    function rallyCapReadFromInst(inst, base, numType, numTypeVia, tried, errors) {
      if (!inst) return null;
      var rawMap = null;
      var mapPresent = false;
      try {
        var mp = inst.map;
        if (mp && typeof mp.get === 'function') {
          rawMap = mp.get('initialTroopCapacity');
          mapPresent = (rawMap !== null && rawMap !== undefined && String(rawMap).trim() !== '');
        }
      } catch (eMap) { mapPresent = false; }
      if (typeof inst.GetValue === 'function') {
        try {
          var r1 = inst.GetValue('initialTroopCapacity', numType);
          var p1 = rallyCapNumOfRaw(r1);
          if (p1.value !== null && (p1.value > 0 || mapPresent)) {
            return { value: p1.value, via: base + '.GetValue(Number=' + numType + ',' + numTypeVia + ')' + p1.note };
          }
          tried.push('Number=' + truncText(String(r1), 24));
        } catch (e0) { errors.push('GetValue:Number'); }
        try {
          var r2 = inst.GetValue('initialTroopCapacity', 0);
          var p2 = rallyCapNumOfRaw(r2);
          if (p2.value !== null && (p2.value > 0 || mapPresent)) {
            return { value: p2.value, via: base + '.GetValue(Original)' + p2.note };
          }
          tried.push('Original=' + truncText(String(r2), 24));
        } catch (e1) { errors.push('GetValue:Original'); }
      } else errors.push('no-GetValue');
      try {
        var mp2 = inst.map;
        if (mp2 && typeof mp2.get === 'function') {
          var p3 = rallyCapNumOfRaw(mapPresent ? rawMap : null);
          if (p3.value !== null) return { value: p3.value, via: base + '.map.get' + p3.note };
          tried.push('map=' + truncText(String(mapPresent ? rawMap : null), 24));
        } else errors.push('no-map');
      } catch (e2) { errors.push('map.get'); }
      return null;
    }

    function rallyCapInitialTroopOf() {
      var out = { value: null, via: '', errors: [], sources: [] };
      var numType = 1;
      var numTypeVia = 'fallback-number(StrToType.Number=1)';
      try {
        var winT = logicWinOf();
        var stHint = ['chunks:///_virtual/str_utils.ts', 'str_utils.ts', 'str_utils'];
        var stExp = null;
        try { stExp = sysExportOfTop(winT, 'StrToType', stHint); } catch (eSt0) { stExp = null; }
        if (!stExp) {
          try { var stE1 = antiqueExportOf('StrToType', stHint); stExp = (stE1 && stE1.found) ? stE1.value : null; } catch (eSt1) { stExp = null; }
        }
        var stNum = topNumOf(safeFieldOf(stExp, 'Number'));
        if (stNum !== null) { numType = stNum; numTypeVia = 'StrToType.Number'; }
      } catch (eSt) { warnSwallowed('50-session-core/rallyCapInitialTroopOf', eSt); }
      var tried = [];
      var st = rallySettingConfigTop();
      if (st.inst) {
        out.sources.push('Setting');
        var r1c = rallyCapReadFromInst(st.inst, st.via || 'Setting', numType, numTypeVia, tried, out.errors);
        if (r1c && r1c.value !== null) { out.value = r1c.value; out.via = r1c.via; out.errors = []; return out; }
      } else out.errors.push('no-setting-config');
      var sx = rallyArmRaceSettingTop();
      if (sx.inst) {
        out.sources.push('ArmRaceSetting');
        var r2c = rallyCapReadFromInst(sx.inst, sx.via || 'ArmRaceSetting', numType, numTypeVia, tried, out.errors);
        if (r2c && r2c.value !== null) { out.value = r2c.value; out.via = r2c.via; out.errors = []; return out; }
      } else out.errors.push('no-arm-race-setting');
      out.errors.push('initialTroopCapacity-not-number' + (tried.length ? '(' + tried.join(';') + ')' : ''));
      return out;
    }

    function rallyHeroDataMapTop() {
      var out = { map: null, via: '', errors: [] };
      try {
        var me = null;
        try { if (typeof globalThis !== 'undefined' && globalThis && globalThis.ME) me = globalThis.ME; } catch (e0) { }
        if (!me) {
          try {
            var winM = logicWinOf();
            if (winM && winM.ME) me = winM.ME;
          } catch (e1) { warnSwallowed('50-session-core/rallyHeroDataMapTop', e1); }
        }
        var sys = me && me.heroSystem ? me.heroSystem : null;
        if (!sys) { out.errors.push('no-hero-system'); return out; }
        var arr = null;
        try { if (typeof sys.getAllHasHero === 'function') arr = sys.getAllHasHero(); } catch (e2) { arr = null; }
        if (!Array.isArray(arr)) { out.errors.push('no-getAllHasHero'); return out; }
        var M = (typeof Map === 'function') ? Map : null;
        if (!M) { out.errors.push('no-Map'); return out; }
        var map = new M();
        arr.forEach(function (h) {
          if (!h) return;
          var n = topNumOf(safeFieldOf(h, 'id'));
          if (n === null) return;
          map.set(n, h);
        });
        if (map.size === 0) { out.errors.push('hero-map-empty'); return out; }
        out.map = map;
        out.via = 'ME.heroSystem.getAllHasHero';
      } catch (e3) { out.errors.push('hero-map'); }
      return out;
    }

    function rallyHeroSoldierCapacityOf(heroIds) {
      var out = { value: null, via: '', errors: [] };
      var ids = [];
      (heroIds || []).forEach(function (x) {
        var n = topNumOf(x);
        if (n !== null && n > 0) ids.push(n);
      });
      if (ids.length === 0) { out.value = 0; out.via = 'no-heroes'; return out; }
      var hm = rallyHeroDataMapTop();
      var win = logicWinOf();
      try {
        var hints = ['chunks:///_virtual/ui_go_battle_utils.ts', 'ui_go_battle_utils.ts', 'ui_go_battle_utils'];
        var u = null;
        try { u = sysExportOfTop(win, 'UiGoBattleUtils', hints); } catch (e0) { u = null; }
        if (!u) {
          try { var e1 = antiqueExportOf('UiGoBattleUtils', hints); u = (e1 && e1.found) ? e1.value : null; } catch (e2) { u = null; }
        }
        if (u && typeof u.getHeroSoldierCapacity === 'function' && hm.map) {
          var v = topNumOf(u.getHeroSoldierCapacity(ids.slice(), hm.map));
          if (v !== null && isFinite(v) && v >= 0) {
            out.value = v;
            out.via = 'UiGoBattleUtils.getHeroSoldierCapacity';
            return out;
          }
          out.errors.push('getHeroSoldierCapacity-returned-null');
        } else if (!u) out.errors.push('no-UiGoBattleUtils');
      } catch (eU) { out.errors.push('UiGoBattleUtils'); }
      try {
        if (!hm.map) { out.errors.push('no-hero-data-map'); return out; }
        var cu = cfgUtilsTop(win);
        if (!cu || typeof cu.GetRawConfigById !== 'function') { out.errors.push('no-ConfigUtils'); return out; }
        var upKey = '';
        try { upKey = cfgEnumKeyTop(win, 'HeroUpgrade'); } catch (eK) { upKey = 'HeroUpgrade'; }
        var hc = null;
        try {
          var hHints = ['chunks:///_virtual/hero_config2.ts', 'hero_config2.ts', 'hero_config2'];
          hc = sysExportOfTop(win, 'heroCfg', hHints);
          if (!hc) {
            var ec = antiqueExportOf('heroCfg', hHints);
            hc = (ec && ec.found) ? ec.value : null;
          }
        } catch (eHc) { hc = null; }
        var sum = 0;
        for (var i = 0; i < ids.length; i++) {
          var hero = null;
          try { hero = hm.map.get(ids[i]) || null; } catch (eG) { hero = null; }
          if (!hero) { out.errors.push('hero-missing:' + ids[i]); return out; }
          var lvl = topNumOf(safeFieldOf(hero, 'level'));
          var star = topNumOf(safeFieldOf(hero, 'star'));
          if (lvl === null) { out.errors.push('hero-level-missing:' + ids[i]); return out; }
          var row = null;
          try { row = cu.GetRawConfigById(upKey || 'HeroUpgrade', lvl); } catch (eR) { row = null; }
          if (!row) { out.errors.push('HeroUpgrade-missing:' + lvl); return out; }
          var amt = topNumOf(safeFieldOf(row, 'soldierAmount'));
          if (amt === null) { out.errors.push('soldierAmount-missing:' + lvl); return out; }
          var add = 0;
          if (hc && typeof hc.getTroopsAddCount === 'function' && star !== null) {
            try {
              var av = topNumOf(hc.getTroopsAddCount(ids[i], star));
              if (av !== null && isFinite(av)) add = av;
            } catch (eAdd) { out.errors.push('getTroopsAddCount:' + ids[i]); }
          }
          sum += amt + add;
        }
        out.value = sum;
        out.via = 'hero-self-calc(HeroUpgrade.soldierAmount+getTroopsAddCount)';
        return out;
      } catch (eCalc) { out.errors.push('hero-self-calc'); }
      return out;
    }

    function rallyCapPropOf(isDouble, name, fallbackNum) {
      var out = { value: null, via: '', enumVia: '', errors: [] };
      var enumV = fallbackNum;
      try {
        var sg = protoSg();
        var en = null;
        if (sg) en = isDouble ? sg.PsDoubleProperty : sg.PsIntProperty;
        if (en && en[name] !== undefined && en[name] !== null) {
          var n = topNumOf(en[name]);
          if (n !== null) { enumV = n; out.enumVia = 'sg.' + (isDouble ? 'PsDoubleProperty' : 'PsIntProperty'); }
        }
      } catch (e0) { warnSwallowed('50-session-core/rallyCapPropOf', e0); }
      if (out.enumVia === '') out.enumVia = 'fallback-number';
      if (enumV === null || enumV === undefined) { out.errors.push('no-prop-enum:' + name); return out; }
      var holders = [];
      try {
        var win = logicWinOf();
        var cc = win && win.cc ? win.cc : null;
        if (cc && cc.CommonData) {
          var i0 = null;
          try { i0 = cc.CommonData.instance || cc.CommonData.Instance || null; } catch (e1) { i0 = null; }
          if (i0) holders.push({ o: i0, tag: 'cc.CommonData' });
        }
        var ex = protoExport(win, 'CommonData');
        if (ex && ex.found && ex.value) {
          var v0 = ex.value;
          var i1 = null;
          try { i1 = v0.instance || v0.Instance || v0._instance || v0; } catch (e2) { i1 = v0; }
          if (i1) holders.push({ o: i1, tag: 'export.CommonData' });
        }
      } catch (e3) { warnSwallowed('50-session-core/rallyCapPropOf', e3); }
      for (var hi = 0; hi < holders.length; hi++) {
        var h = holders[hi];
        if (!h || !h.o || typeof h.o.getPropValue !== 'function') continue;
        try {
          var pv = topNumOf(h.o.getPropValue(enumV));
          if (pv !== null && isFinite(pv)) {
            out.value = pv;
            out.via = h.tag + '.getPropValue(' + name + '=' + enumV + ')';
            return out;
          }
        } catch (e4) { out.errors.push('getPropValue:' + h.tag); }
      }
      if (holders.length === 0) out.errors.push('no-CommonData-holder');
      return out;
    }

    function rallyFormationCapacityOf(presetOrHeroIds) {
      var out = { cap: null, via: '', parts: null, errors: [] };
      var heroIds = [];
      try {
        if (Array.isArray(presetOrHeroIds)) heroIds = presetOrHeroIds.slice();
        else if (presetOrHeroIds && typeof presetOrHeroIds === 'object') heroIds = (presetOrHeroIds.heroIds || []).slice();
      } catch (e0) { heroIds = []; }
      var init = rallyCapInitialTroopOf();
      var hero = rallyHeroSoldierCapacityOf(heroIds);
      var maxSoldier = rallyCapPropOf(false, 'ARMY_MAX_SOLDIER_VALUE_12101', 12101);
      var ratio = rallyCapPropOf(true, 'TROOP_UNIT_CAPACITY_ADD_RATIO', 10669);
      var farmer = rallyCapPropOf(true, 'CAREER_FARMER_RALLY_SOLDIER_LIMIT_ADD_PERCENT', 102203);
      out.parts = {
        initialTroopCapacity: init.value, initialTroopCapacityVia: init.via,
        heroSoldierCapacity: hero.value, heroSoldierCapacityVia: hero.via,
        armyMaxSoldierValue: maxSoldier.value, armyMaxSoldierValueVia: maxSoldier.via,
        troopUnitCapacityAddRatio: ratio.value, troopUnitCapacityAddRatioVia: ratio.via,
        farmerRallySoldierLimitAddPercent: farmer.value, farmerRallySoldierLimitAddPercentVia: farmer.via,
        heroIds: heroIds.slice(0, 6)
      };
      out.errors = [].concat(init.errors || [], hero.errors || [], maxSoldier.errors || [], ratio.errors || [], farmer.errors || []).slice(0, 12);
      if (init.value === null || hero.value === null || maxSoldier.value === null || ratio.value === null || farmer.value === null) {
        out.via = 'incomplete';
        return out;
      }
      var base = init.value + hero.value + maxSoldier.value;
      var mult = 1 + ratio.value + farmer.value;
      var cap = Math.ceil(base * mult);
      if (!isFinite(cap) || cap <= 0) { out.errors.push('cap-not-positive'); out.via = 'invalid'; return out; }
      out.cap = cap;
      out.via = 'ui_go_battle.refreshTroopsCapacity';
      return out;
    }

