  var WheelAdapter = (function () {
    function viewSizeOf(cc, canvasEl) {
      var w = 0;
      var h = 0;
      try {
        if (cc && cc.view && typeof cc.view.getVisibleSize === 'function') {
          var vs = cc.view.getVisibleSize();
          if (vs && vs.width > 0 && vs.height > 0) { w = vs.width; h = vs.height; }
        }
      } catch (e) { warnSwallowed('21-wheel-keybind/viewSizeOf', e); }
      if (!(w > 0)) { try { w = canvasEl.width || 0; } catch (e2) { w = 0; } }
      if (!(h > 0)) { try { h = canvasEl.height || 0; } catch (e3) { h = 0; } }
      return { width: w, height: h };
    }

    function dprOf(cc) {
      try {
        if (cc && cc.view && typeof cc.view.getDevicePixelRatio === 'function') {
          var d = cc.view.getDevicePixelRatio();
          if (d && isFinite(d) && d > 0) return d;
        }
      } catch (e) { warnSwallowed('21-wheel-keybind/dprOf', e); }
      try {
        var wd = window.devicePixelRatio;
        if (wd && isFinite(wd) && wd > 0) return wd;
      } catch (e2) { warnSwallowed('21-wheel-keybind/dprOf', e2); }
      return 1;
    }

    function convertClientToHitPoint(clientX, clientY, canvasEl, cc) {
      if (!canvasEl || typeof canvasEl.getBoundingClientRect !== 'function') return null;
      var rect;
      try { rect = canvasEl.getBoundingClientRect(); } catch (e) { return null; }
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null;
      var view = viewSizeOf(cc, canvasEl);
      var dpr = dprOf(cc);
      var enginePoint = {
        x: clientX * dpr,
        y: view.height - clientY * dpr
      };
      var bw = 0;
      var bh = 0;
      try { bw = canvasEl.width || 0; bh = canvasEl.height || 0; } catch (e2) { bw = 0; bh = 0; }
      if (!(bw > 0)) bw = rect.width;
      if (!(bh > 0)) bh = rect.height;
      var cssX = clientX - rect.left;
      var cssY = clientY - rect.top;
      var legacyPoint = {
        x: (cssX / rect.width) * bw,
        y: bh - (cssY / rect.height) * bh
      };
      var pointsRaw = [
        { name: 'engine', x: enginePoint.x, y: enginePoint.y },
        { name: 'legacy', x: legacyPoint.x, y: legacyPoint.y },
        { name: 'css', x: cssX, y: rect.height - cssY },
        { name: 'cssDpr', x: cssX * dpr, y: (rect.height - cssY) * dpr },
        { name: 'design', x: (cssX / rect.width) * view.width, y: (1 - cssY / rect.height) * view.height }
      ];
      var seenPts = new Set();
      var points = [];
      pointsRaw.forEach(function (pt) {
        var k = Math.round(pt.x) + ',' + Math.round(pt.y);
        if (seenPts.has(k)) return;
        seenPts.add(k);
        points.push({ name: pt.name, x: pt.x, y: pt.y });
      });
      return {
        x: enginePoint.x,
        y: enginePoint.y,
        legacyX: legacyPoint.x,
        legacyY: legacyPoint.y,
        points: points,
        scale: dpr,
        rectW: rect.width,
        rectH: rect.height,
        rectLeft: Math.round(rect.left),
        rectTop: Math.round(rect.top),
        viewW: view.width,
        viewH: view.height,
        canvasW: bw,
        canvasH: bh
      };
    }

    function isScrollViewComp(c) {
      if (!c || typeof c !== 'object') return false;
      var cn = '';
      try { cn = (c.constructor && c.constructor.name) ? String(c.constructor.name) : ''; } catch (e0) { cn = ''; }
      if (/ScrollView/i.test(cn)) return true;
      try {
        if (typeof c.getScrollOffset === 'function' && typeof c.scrollToOffset === 'function' && c.content) return true;
      } catch (e1) { }
      return false;
    }

    function getScrollViewOf(node, cc) {
      if (!node) return null;
      try {
        if (cc && cc.ScrollView && typeof node.getComponent === 'function') {
          var sv = node.getComponent(cc.ScrollView);
          if (sv) return sv;
        }
      } catch (e) { warnSwallowed('21-wheel-keybind/getScrollViewOf', e); }
      try {
        if (typeof node.getComponent === 'function') {
          var byName = node.getComponent('cc.ScrollView');
          if (byName) return byName;
        }
      } catch (e2) { warnSwallowed('21-wheel-keybind/getScrollViewOf', e2); }
      try {
        var comps = (typeof nodeComponentsOf === 'function') ? nodeComponentsOf(node) : [];
        for (var i = 0; i < comps.length; i++) {
          if (isScrollViewComp(comps[i])) return comps[i];
        }
      } catch (e3) { warnSwallowed('21-wheel-keybind/getScrollViewOf', e3); }
      return null;
    }

    function isEnabled(comp) {
      if (!comp) return false;
      try {
        if (typeof comp.enabled === 'boolean') return comp.enabled;
      } catch (e) { }
      try {
        if (typeof comp.enabledInHierarchy === 'boolean') return comp.enabledInHierarchy;
      } catch (e2) { }
      return true;
    }

    function uiTransformOfNode(node, cc) {
      if (!node) return null;
      var uit = null;
      try { if (cc && cc.UITransform) uit = node.getComponent(cc.UITransform); } catch (e) { uit = null; }
      if (!uit) {
        try { uit = node._uiProps && node._uiProps.uiTransformComp; } catch (e2) { uit = null; }
      }
      if (!uit) {
        try { if (node.getComponent) uit = node.getComponent('UITransform') || node.getComponent('cc.UITransform'); } catch (e3) { uit = null; }
      }
      return uit;
    }

    function scrollViewportNodeOf(sv, node, cc) {
      var tries = [];
      try { if (sv && sv.view) tries.push(sv.view); } catch (e0) { }
      try { if (sv && sv.content && sv.content.parent) tries.push(sv.content.parent); } catch (e1) { }
      for (var i = 0; i < tries.length; i++) {
        var n = tries[i];
        if (!n || n === node) continue;
        var uit = uiTransformOfNode(n, cc);
        if (!uit) continue;
        try {
          if (typeof uit.getBoundingBoxToWorld === 'function') {
            var b = uit.getBoundingBoxToWorld();
            if (b && b.width > 0 && b.height > 0) return n;
          }
        } catch (e2) { warnSwallowed('21-wheel-keybind/scrollViewportNodeOf', e2); }
      }
      return node;
    }

    function hitTestNode(node, cc, point) {
      if (!node) return false;
      var uit = uiTransformOfNode(node, cc);
      if (!uit || typeof uit.hitTest !== 'function') return false;
      try {
        var vec = null;
        if (cc && cc.Vec2) {
          try { vec = new cc.Vec2(point.x, point.y); } catch (e3) { vec = null; }
        }
        if (!vec) vec = { x: point.x, y: point.y };
        try { return !!uit.hitTest(vec, 0); } catch (eWin) { return !!uit.hitTest(vec); }
      } catch (e4) { return false; }
    }

    var hitCache = { at: 0, scene: null, items: null };
    var HIT_CACHE_MS = 1000;
    var HIT_FORCE_CACHE_MS = 250;
    // 可滚范围读数为 0 或内容高度变化时作废缓存：否则下一次滚轮还在用旧快照，
    // 表现为「命中是对的，但要等一会儿才滚得动」。
    function invalidateHitCache(reason, detail) {
      var had = !!(hitCache.items && hitCache.items.length);
      hitCache = { at: 0, scene: hitCache.scene, items: null };
      if (had) {
        Logger.debug('wheel/cache', 'scroll cache invalidated', Object.assign({ reason: String(reason || '') }, detail || {}));
      }
      return had;
    }
    function collectScrollViews(ctx, force) {
      var now = Date.now();
      var scene = ctx && ctx.scene ? ctx.scene : null;
      // 强制刷新只绕过 1s 缓存里的 250ms 窗口，不每次滚轮都全场景遍历。
      var ttl = force ? HIT_FORCE_CACHE_MS : HIT_CACHE_MS;
      // 强制刷新时即使命中短窗口也要重走，否则新增的滚动容器永远加不进来。
      if (!force && hitCache.items && hitCache.scene === scene && now - hitCache.at < ttl) return hitCache.items;
      var items = [];
      SceneWalker.walkActiveScene(ctx, function (node) {
        var sv = getScrollViewOf(node, ctx.cc);
        if (!sv) return;
        if (!isEnabled(sv)) return;
        items.push({ sv: sv, node: node });
      });
      hitCache = { at: now, scene: scene, items: items };
      return items;
    }

    function nodeDepthOf(node) {
      var d = 0;
      var cur = node ? node.parent : null;
      while (cur && d < 256) { d++; cur = cur.parent; }
      return d;
    }

    // 渲染层级：从根（场景/Canvas）到 node 的祖先链，根在前。
    function ancestorChainOf(node) {
      var chain = [];
      var cur = node;
      var guard = 0;
      while (cur && guard < 256) {
        chain.unshift(cur);
        var up = null;
        try { up = cur.parent || null; } catch (e) { up = null; }
        cur = up;
        guard++;
      }
      return chain;
    }

    function isAncestorOf(maybeAncestor, node) {
      if (!maybeAncestor || !node) return false;
      var cur = node;
      var guard = 0;
      while (cur && guard < 256) {
        if (cur === maybeAncestor) return true;
        var up = null;
        try { up = cur.parent || null; } catch (e) { up = null; }
        cur = up;
        guard++;
      }
      return false;
    }

    // 兄弟序号：Cocos 用 getSiblingIndex()；测试/老版本用父节点 children 下标。
    // 读不到返回 null（交给深度/遍历序兜底），不要拿 0 冒充「已知」。
    function siblingIndexOf(node) {
      if (!node) return null;
      try {
        if (typeof node.getSiblingIndex === 'function') {
          var si = node.getSiblingIndex();
          if (typeof si === 'number' && isFinite(si)) return si;
        }
      } catch (e) { warnSwallowed('21-wheel-keybind/siblingIndexOf', e); }
      try {
        var parent = node.parent || null;
        var kids = parent ? parent.children : null;
        if (kids && typeof kids.length === 'number' && typeof kids.indexOf === 'function') {
          var idx = kids.indexOf(node);
          if (idx >= 0) return idx;
        }
      } catch (e2) { warnSwallowed('21-wheel-keybind/siblingIndexOf', e2); }
      return null;
    }

    function siblingChainOf(node) {
      var chain = ancestorChainOf(node);
      var out = [];
      for (var i = 0; i < chain.length; i++) out.push({ node: chain[i], sib: siblingIndexOf(chain[i]) });
      return out;
    }

    // 日志依据：命中候选在「渲染层级排序」里的位次（0 = 最上层，最先吃到滚轮）、
    // 自身 siblingIndex、以及根→节点的兄弟序号链（'-' = 读不到，根节点恒为 '-'）。
    // 成员列表页滚轮跑到聊天 ScrollView 上时，这一行能直接看出是排序错了还是命中错了。
    function markDiagRank(diag, ordered) {
      if (!diag || !diag.length) return;
      for (var i = 0; i < diag.length; i++) {
        var d = diag[i];
        if (!d) continue;
        var dn = d.node || null;
        d.rank = -1;
        for (var o = 0; o < (ordered ? ordered.length : 0); o++) {
          if (ordered[o] && ordered[o].node === dn) { d.rank = o; break; }
        }
        d.sib = siblingIndexOf(dn);
        d.sibChain = siblingChainOf(dn).map(function (seg) {
          return (typeof seg.sib === 'number') ? String(seg.sib) : '-';
        }).join(',');
        delete d.node;
      }
    }

    // 渲染顺序比较：返回 1 = a 画在 b 之上（先吃到输入），-1 = a 在 b 之下，0 = 读不出层级。
    // Cocos 同一父节点下 siblingIndex 大的后画（在上）；祖先关系则后代在上。
    // 「越深越优先」只在层级完全读不出时才作兜底，不能拿深度替代渲染层级：
    // 覆盖在聊天页之上的成员列表层级更浅，按深度会输给后台的 ui_chat_channel/_scrollView。
    function compareRenderOrderOf(aNode, bNode) {
      if (!aNode && !bNode) return 0;
      if (!aNode) return -1;
      if (!bNode) return 1;
      if (aNode === bNode) return 0;
      var aAnc = isAncestorOf(aNode, bNode);
      var bAnc = isAncestorOf(bNode, aNode);
      if (aAnc && bAnc) return 0;
      if (aAnc) return -1;  // a 是 b 的祖先 → b（后代）在上
      if (bAnc) return 1;
      var ca = siblingChainOf(aNode);
      var cb = siblingChainOf(bNode);
      var n = Math.min(ca.length, cb.length);
      for (var i = 0; i < n; i++) {
        if (ca[i].node === cb[i].node) continue;
        var sa = ca[i].sib;
        var sb = cb[i].sib;
        if (typeof sa === 'number' && typeof sb === 'number' && sa !== sb) return sa > sb ? 1 : -1;
        return 0;  // 层级读不出 → 交给调用的兜底
      }
      // 链较短的是另一方的祖先（上面已处理）；这里只可能是同链异名，按 0 处理。
      return 0;
    }

    // 命中排序：渲染层级最上层（栈顶 UI）优先；同一节点/读不到层级时退回深度、再退回枚举序。
    // 旧实现（pickInnermostHit）纯粹按深度，后台聊天把成员列表挡掉了；多个滚动区层叠时，
    // 顶层滚到边界/不可滚后仍按 handleWheel 的 pass 逻辑轮到下一层。
    function compareHitOrder(a, b) {
      var c = compareRenderOrderOf(a ? a.node : null, b ? b.node : null);
      if (c !== 0) return c;
      var da = nodeDepthOf(a ? a.node : null);
      var db = nodeDepthOf(b ? b.node : null);
      if (da !== db) return da > db ? 1 : -1;
      var ia = (a && typeof a.seq === 'number') ? a.seq : 0;
      var ib = (b && typeof b.seq === 'number') ? b.seq : 0;
      if (ia !== ib) return ia > ib ? 1 : -1;
      return 0;
    }

    function pickTopmostHit(hits) {
      if (!hits || hits.length === 0) return null;
      var best = null;
      for (var i = 0; i < hits.length; i++) {
        var h = hits[i];
        if (!h) continue;
        if (!best) { best = h; continue; }
        if (compareHitOrder(h, best) >= 0) best = h;
      }
      return best;
    }

    function allHitOrder(hits) {
      var rest = [];
      if (hits && hits.length) {
        for (var i = 0; i < hits.length; i++) if (hits[i] && hits[i].scrollView) rest.push(hits[i]);
      }
      // 进排序前钉住原始枚举序：重排里 seq 缺失会让同层兜底变成无序。
      for (var s = 0; s < rest.length; s++) {
        if (typeof rest[s].seq !== 'number') rest[s].seq = s;
      }
      var out = [];
      var guard = 0;
      while (rest.length > 0 && guard < 64) {
        var best = pickTopmostHit(rest);
        if (!best) break;
        var idx = rest.indexOf(best);
        if (idx < 0) break;
        out.push(best);
        rest.splice(idx, 1);
        guard++;
      }
      return out;
    }

    function findHitScrollView(ctx, point) {
      var diag = [];
      var hits = [];
      var cached = collectScrollViews(ctx);
      for (var ci = 0; ci < cached.length; ci++) {
        var entry = cached[ci];
        var sv2 = entry.sv;
        var node2 = entry.node;
        if (!sv2 || !node2) continue;
        var active2 = false;
        try { active2 = !!node2.activeInHierarchy; } catch (e) { active2 = false; }
        if (!active2) continue;
        var hitNode2 = scrollViewportNodeOf(sv2, node2, ctx.cc);
        var hitOk2 = hitTestNode(hitNode2, ctx.cc, point);
        if (!hitOk2 && hitNode2 !== node2) hitOk2 = hitTestNode(node2, ctx.cc, point);
        if (diag.length < 14) {
          var pth2 = '';
          try { pth2 = SceneWalker.pathOf(node2); } catch (e2) { pth2 = ''; }
          var box2 = null;
          try {
            var uit2 = uiTransformOfNode(hitNode2, ctx.cc);
            if (uit2 && typeof uit2.getBoundingBoxToWorld === 'function') {
              var b2 = uit2.getBoundingBoxToWorld();
              if (b2 && isFinite(b2.x) && isFinite(b2.y) && isFinite(b2.width) && isFinite(b2.height)) {
                box2 = [Math.round(b2.x), Math.round(b2.y), Math.round(b2.width), Math.round(b2.height)];
              }
            }
          } catch (e3) { box2 = null; }
          diag.push({ path: pth2, hit: hitOk2, box: box2, active: true, hasList: listInfoOf(node2).hasList, svCtor: ctorNameOf(sv2), node: node2 });
        }
        if (!hitOk2) continue;
        hits.push({ scrollView: sv2, node: node2, seq: hits.length });
      }
      var best = pickTopmostHit(hits);
      var ordered = allHitOrder(hits);
      markDiagRank(diag, ordered);
      return { scrollView: best ? best.scrollView : null, node: best ? best.node : null, all: ordered, diag: diag, svCount: cached.length };
    }

    function findHitByWorldBox(ctx, points) {
      var found = null;
      var foundNode = null;
      var foundVia = null;
      var foundViaCam = -1;
      var foundWorldPt = '';
      var diag = [];
      var wbHits = [];
      var cams = [];
      try {
        var rawCams = ctx && ctx.scene && ctx.scene.renderScene ? ctx.scene.renderScene.cameras : null;
        if (rawCams && typeof rawCams.length === 'number') cams = rawCams;
      } catch (e0) { cams = []; }
      var pts = (points && points.length > 0) ? points : [];
      var cached = collectScrollViews(ctx);
      for (var cj = 0; cj < cached.length; cj++) {
        var entry2 = cached[cj];
        var sv3 = entry2.sv;
        var node3 = entry2.node;
        if (!sv3 || !node3) continue;
        var active3 = false;
        try { active3 = !!node3.activeInHierarchy; } catch (e7) { active3 = false; }
        if (!active3) continue;
        var hitNode3 = scrollViewportNodeOf(sv3, node3, ctx.cc);
        var boxRaw = null;
        var box3 = null;
        try {
          var uit3 = uiTransformOfNode(hitNode3, ctx.cc);
          if (!uit3 && hitNode3 !== node3) uit3 = uiTransformOfNode(node3, ctx.cc);
          if (uit3 && typeof uit3.getBoundingBoxToWorld === 'function') {
            var b3 = uit3.getBoundingBoxToWorld();
            if (b3 && isFinite(b3.x) && isFinite(b3.y) && isFinite(b3.width) && isFinite(b3.height)) {
              boxRaw = { x: b3.x, y: b3.y, width: b3.width, height: b3.height };
              box3 = [Math.round(b3.x), Math.round(b3.y), Math.round(b3.width), Math.round(b3.height)];
            }
          }
        } catch (e10) { boxRaw = null; box3 = null; }
        var nodeHit = false;
        var nodeVia = null;
        var nodeViaCam = -1;
        var nodeWorldPt = '';
        var nearestName = '';
        var nearestDist = Infinity;
        var nearestCam = -1;
        if (boxRaw) {
          var inRawBox = function (x, y) {
            return x >= boxRaw.x && x <= boxRaw.x + boxRaw.width && y >= boxRaw.y && y <= boxRaw.y + boxRaw.height;
          };
          var distToBox = function (x, y) {
            var dx = x < boxRaw.x ? boxRaw.x - x : (x > boxRaw.x + boxRaw.width ? x - (boxRaw.x + boxRaw.width) : 0);
            var dy = y < boxRaw.y ? boxRaw.y - y : (y > boxRaw.y + boxRaw.height ? y - (boxRaw.y + boxRaw.height) : 0);
            return Math.sqrt(dx * dx + dy * dy);
          };
          for (var pd = 0; pd < pts.length; pd++) {
            var ptd = pts[pd];
            if (!ptd || ptd.name !== 'design') continue;
            if (typeof ptd.x !== 'number' || typeof ptd.y !== 'number' || !isFinite(ptd.x) || !isFinite(ptd.y)) continue;
            var distD = distToBox(ptd.x, ptd.y);
            if (distD < nearestDist) { nearestDist = distD; nearestName = ptd.name; nearestCam = -1; }
            if (inRawBox(ptd.x, ptd.y)) {
              nodeHit = true;
              nodeVia = 'world-box-direct';
              nodeViaCam = -1;
              nodeWorldPt = ptd.name;
              break;
            }
          }
          if (!nodeHit) {
            var nodeLayer = 0;
            try {
              if (typeof node3.layer === 'number' && isFinite(node3.layer)) nodeLayer = node3.layer;
            } catch (eL) { nodeLayer = 0; }
            for (var camIdx = 0; camIdx < cams.length && !nodeHit; camIdx++) {
              var cam = cams[camIdx];
              if (!cam) continue;
              var swid = null;
              try { swid = cam.systemWindowId; } catch (eS) { swid = null; }
              if (swid !== 0) continue;
              if (typeof cam.screenToWorld !== 'function') continue;
              var camVis = 0;
              try {
                if (typeof cam.visibility === 'number' && isFinite(cam.visibility)) camVis = cam.visibility;
              } catch (eV) { camVis = 0; }
              // node.layer 读不到按 0 处理：否则交集恒为 0 会误杀全部相机
              if (nodeLayer === 0 ? camVis === 0 : ((camVis & nodeLayer) === 0)) continue;
              var camWin = null;
              try { camWin = cam.window || cam._window || null; } catch (eW) { camWin = null; }
              if (camWin && !camWin.swapchain) continue;
              for (var pp = 0; pp < pts.length; pp++) {
                var pt = pts[pp];
                if (!pt) continue;
                if (typeof pt.x !== 'number' || typeof pt.y !== 'number' || !isFinite(pt.x) || !isFinite(pt.y)) continue;
                var wpt = null;
                try {
                  var v = null;
                  if (ctx.cc && ctx.cc.Vec3) {
                    try { v = new ctx.cc.Vec3(pt.x, pt.y, 0); } catch (e3) { v = null; }
                  }
                  if (!v) v = { x: pt.x, y: pt.y, z: 0 };
                  var outp = null;
                  if (ctx.cc && ctx.cc.Vec3) { try { outp = new ctx.cc.Vec3(); } catch (e4) { outp = null; } }
                  if (!outp) outp = { x: 0, y: 0, z: 0 };
                  var res = cam.screenToWorld(outp, v);
                  var rp = res || outp;
                  if (rp && typeof rp.x === 'number' && typeof rp.y === 'number' && isFinite(rp.x) && isFinite(rp.y)) {
                    wpt = { x: rp.x, y: rp.y };
                  }
                } catch (e5) { wpt = null; }
                if (!wpt) continue;
                var distP = distToBox(wpt.x, wpt.y);
                if (distP < nearestDist) { nearestDist = distP; nearestName = pt.name || ''; nearestCam = camIdx; }
                if (inRawBox(wpt.x, wpt.y)) {
                  nodeHit = true;
                  nodeVia = 'world-box';
                  nodeViaCam = camIdx;
                  nodeWorldPt = pt.name || '';
                  break;
                }
              }
            }
          }
          if (!nodeHit && nearestName) {
            nodeWorldPt = nearestName;
            nodeViaCam = nearestCam;
          }
        }
        if (diag.length < 10) {
          var pth3 = '';
          try { pth3 = SceneWalker.pathOf(node3); } catch (e11) { pth3 = ''; }
          diag.push({ path: pth3, hit: nodeHit, box: box3, active: true, via: nodeVia, viaCam: nodeViaCam, worldPt: nodeWorldPt, hasList: listInfoOf(node3).hasList, svCtor: ctorNameOf(sv3), node: node3 });
        }
        if (!nodeHit) continue;
        wbHits.push({ scrollView: sv3, node: node3, via: nodeVia, viaCam: nodeViaCam, worldPt: nodeWorldPt, seq: wbHits.length });
      }
      var wbBest = pickTopmostHit(wbHits);
      if (wbBest) {
        found = wbBest.scrollView;
        foundNode = wbBest.node;
        foundVia = wbBest.via;
        foundViaCam = wbBest.viaCam;
        foundWorldPt = wbBest.worldPt;
      }
      var wbOrdered = allHitOrder(wbHits);
      markDiagRank(diag, wbOrdered);
      return { scrollView: found, node: foundNode, all: wbOrdered, diag: diag, via: foundVia, viaCam: foundViaCam, worldPt: foundWorldPt };
    }

    function clampOffset(current, delta, maxOffset, axis) {
      var next = { x: current.x, y: current.y };
      var raw = axis === 'x' ? current.x : current.y;
      var val = (typeof raw === 'number' && isFinite(raw) ? Math.abs(raw) : 0) + delta;
      if (maxOffset) {
        var maxAxis = axis === 'x' ? maxOffset.x : maxOffset.y;
        if (typeof maxAxis === 'number' && isFinite(maxAxis)) val = Math.max(0, Math.min(maxAxis, val));
      }
      if (axis === 'x') next.x = val;
      else next.y = val;
      return next;
    }

    function readMaxOffset(sv) {
      try {
        if (typeof sv.getMaxScrollOffset === 'function') {
          var m = sv.getMaxScrollOffset();
          if (m && typeof m.x === 'number' && typeof m.y === 'number') return { x: m.x, y: m.y };
        }
      } catch (e) { warnSwallowed('21-wheel-keybind/readMaxOffset', e); }
      return null;
    }

    // 读不到 offset 返回 null：必须区分「没动」与「读不到」，否则会把候选误判成 no-op 而错换
    function readOffsetOrNull(sv) {
      try {
        if (typeof sv.getScrollOffset === 'function') {
          var o = sv.getScrollOffset();
          if (o && typeof o.x === 'number' && typeof o.y === 'number' && isFinite(o.x) && isFinite(o.y)) return { x: o.x, y: o.y };
        }
      } catch (e) { warnSwallowed('21-wheel-keybind/readOffsetOrNull', e); }
      return null;
    }

    function uiTransformOf(cc, node) {
      if (!node) return null;
      try {
        if (node._uiProps && node._uiProps.uiTransformComp) return node._uiProps.uiTransformComp;
      } catch (e) { }
      try {
        if (cc && cc.UITransform && typeof node.getComponent === 'function') {
          var uit = node.getComponent(cc.UITransform);
          if (uit) return uit;
        }
      } catch (e2) { warnSwallowed('21-wheel-keybind/uiTransformOf', e2); }
      return null;
    }

    function sizeOfUITransform(uit) {
      if (!uit) return null;
      try {
        var cs = uit.contentSize;
        if (cs && typeof cs.width === 'number' && typeof cs.height === 'number' && isFinite(cs.width) && isFinite(cs.height)) {
          return { width: cs.width, height: cs.height };
        }
      } catch (e) { warnSwallowed('21-wheel-keybind/sizeOfUITransform', e); }
      try {
        if (typeof uit.width === 'number' && typeof uit.height === 'number' && isFinite(uit.width) && isFinite(uit.height)) {
          return { width: uit.width, height: uit.height };
        }
      } catch (e2) { warnSwallowed('21-wheel-keybind/sizeOfUITransform', e2); }
      return null;
    }

    function fmtOffset(o) {
      if (!o) return '';
      return Math.round(o.x) + ',' + Math.round(o.y);
    }

    function fmtSize(s) {
      if (!s) return null;
      return Math.round(s.width) + 'x' + Math.round(s.height);
    }

    function pathTailOf(path, n) {
      var full = path ? String(path) : '';
      var segs = full.split('/').filter(function (s) { return s !== ''; });
      var k = n || 3;
      if (segs.length <= k) return full || '';
      return segs.slice(segs.length - k).join('/');
    }

    function pathSegsOf(path, n) {
      var full = path ? String(path) : '';
      var segs = full.split('/').filter(function (s) { return s !== ''; });
      var k = n || 6;
      return segs.length <= k ? segs : segs.slice(segs.length - k);
    }

    function deltaForCandidate(cand, ev, step, invert, wheelHorizontalMap) {
      var horizontal = !!cand.horizontal;
      var vertical = !!cand.vertical;
      var inv = invert || 1;
      if (horizontal && !vertical) {
        if (ev.deltaX && ev.deltaX !== 0) return { axis: 'x', delta: (ev.deltaX > 0 ? 1 : -1) * step * inv };
        if (ev.deltaY && ev.deltaY !== 0) {
          if (wheelHorizontalMap === 'vertical' || wheelHorizontalMap === 'horizontal') {
            return { axis: 'x', delta: (ev.deltaY > 0 ? 1 : -1) * step * inv };
          }
          return { skip: 'h-passthrough' };
        }
        return { axis: 'x', delta: step * inv };
      }
      if (ev.deltaY && ev.deltaY !== 0) return { axis: 'y', delta: (ev.deltaY > 0 ? 1 : -1) * step * inv };
      if (ev.deltaX && ev.deltaX !== 0) {
        if (wheelHorizontalMap === 'passthrough') return { skip: 'v-passthrough' };
        return { axis: 'y', delta: (ev.deltaX > 0 ? 1 : -1) * step * inv };
      }
      return { axis: 'y', delta: step * inv };
    }

    function candRange(cand, axis) {
      var member = null;
      var comp = null;
      try {
        if (cand && cand.maxOffset && typeof cand.maxOffset[axis] === 'number' && isFinite(cand.maxOffset[axis])) member = cand.maxOffset[axis];
      } catch (e) { member = null; }
      try {
        if (cand && cand.maxComputed && typeof cand.maxComputed[axis] === 'number' && isFinite(cand.maxComputed[axis])) comp = cand.maxComputed[axis];
      } catch (e2) { comp = null; }
      if (member !== null && member > 0) return { max: member, source: 'member' };
      if (comp !== null && comp > 0) return { max: comp, source: 'content-view' };
      if (member !== null) return { max: member, source: 'member' };
      if (comp !== null) return { max: comp, source: 'content-view' };
      return { max: null, source: 'unknown' };
    }

    function nextOffsetFor(cur, delta, axis, rangeMax) {
      if (typeof rangeMax !== 'number' || !isFinite(rangeMax)) return clampOffset(cur, delta, null, axis);
      var maxPair = { x: axis === 'x' ? rangeMax : null, y: axis === 'y' ? rangeMax : null };
      return clampOffset(cur, delta, maxPair, axis);
    }

    function offsetMovedPx(axis, a, b) {
      if (!a || !b) return null;
      var d = (axis === 'x') ? (b.x - a.x) : (b.y - a.y);
      return isFinite(d) ? Math.abs(d) : null;
    }

    // List/List2 虚拟列表组件探测：List2 requireComponent(ScrollView)，节点上同时挂着 ScrollView + List，
    // List2 会把 node 上的 scrollView 记在自己的 this._scrollView / 对外暴露 comp.scrollView。
    function listInfoOf(node) {
      var out = { hasList: false, listScrollView: null, listCtor: '' };
      if (!node) return out;
      try {
        var comps = nodeComponentsOf(node);
        for (var i = 0; i < comps.length; i++) {
          var comp = comps[i];
          var cn = '';
          try { cn = (comp && comp.constructor && comp.constructor.name) ? String(comp.constructor.name) : ''; } catch (e8) { cn = ''; }
          if (!/List/i.test(cn) || /ScrollView/i.test(cn)) continue;
          out.hasList = true;
          out.listCtor = cn;
          try { if (comp.scrollView) out.listScrollView = comp.scrollView; } catch (e9) { }
          if (out.listScrollView) break;
        }
      } catch (e10) { out.hasList = false; }
      return out;
    }

    function ctorNameOf(obj) {
      if (!obj) return '';
      try { return (obj.constructor && obj.constructor.name) ? String(obj.constructor.name) : ''; } catch (e) { return ''; }
    }

    // List2 的 _init 在 slideMode=ADHERING/PAGE 时把 ScrollView._onMouseWheel 覆写成空函数，
    // native mouse-wheel 变成 no-op；这里只做「空函数」这一种可检测的判断，拿不到函数本体就返回 null。
    function nativeWheelDisabledFlag(sv) {
      try {
        if (!sv) return null;
        var fn = sv._onMouseWheel;
        if (typeof fn !== 'function') return null;
        var src = '';
        try { src = String(fn); } catch (e0) { src = ''; }
        var compact = src.replace(/\s+/g, '');
        if (!compact) return null;
        if (/^(function[A-Za-z0-9_$]*\([^)]*\)|\([^)]*\)=>)\{\}$/.test(compact)) return true;
        return false;
      } catch (e) { return null; }
    }

    // List2 只监听 node 的 'scrolling' 重排虚拟列表（node.on("scrolling", _onScrolling, this)）；
    // 不传参数，避免 List2._onScrolling(t) 的 updateRate 降频分支被误触发。
    function emitListScrolling(node) {
      if (!node) return false;
      try {
        if (typeof node.emit === 'function') { node.emit('scrolling'); return true; }
      } catch (e0) { }
      try {
        if (typeof node.dispatchEvent === 'function') {
          node.dispatchEvent({ type: 'scrolling', bubbles: false });
          return true;
        }
      } catch (e1) { warnSwallowed('21-wheel-keybind/emitListScrolling', e1); }
      return false;
    }

    function describeSvCandidate(ctx, entry) {
      if (!entry || !entry.scrollView) return null;
      var sv = entry.scrollView;
      var node = entry.node || null;
      var cc = ctx ? ctx.cc : null;
      var path = '';
      try { path = node ? SceneWalker.pathOf(node) : ''; } catch (e) { path = ''; }
      var svCtor = '';
      try { svCtor = (sv.constructor && sv.constructor.name) ? String(sv.constructor.name) : ''; } catch (e2) { svCtor = ''; }
      var horizontal = false;
      var vertical = false;
      try { horizontal = !!sv.horizontal; } catch (e3) { horizontal = false; }
      try { vertical = !!sv.vertical; } catch (e4) { vertical = false; }
      if (!horizontal && !vertical) {
        if (/horiz/i.test(path) || /_buffs_lists/.test(path)) horizontal = true;
        else vertical = true;
      }
      var contentNode = null;
      try { contentNode = sv.content || null; } catch (e5) { contentNode = null; }
      var contentName = '';
      try { contentName = contentNode && contentNode.name ? String(contentNode.name) : ''; } catch (e6) { contentName = ''; }
      var contentSize = sizeOfUITransform(uiTransformOf(cc, contentNode));
      var viewUit = null;
      try { viewUit = sv.view || null; } catch (e7) { viewUit = null; }
      var viewSize = sizeOfUITransform(viewUit) ||
        sizeOfUITransform(uiTransformOf(cc, contentNode ? contentNode.parent : null));
      var maxOffset = readMaxOffset(sv);
      var maxComputed = null;
      if (contentSize && viewSize) {
        maxComputed = {
          x: Math.max(0, contentSize.width - viewSize.width),
          y: Math.max(0, contentSize.height - viewSize.height)
        };
      }
      // contentChildren / contentHeight / viewHeight / maxOffset 一起回给日志：
      // 真机上「命中但滚不动」就靠这几项区分是内容没撑开还是 max 读不到。
      var contentChildren = null;
      try { contentChildren = contentNode && contentNode.children ? contentNode.children.length : null; } catch (eCc) { contentChildren = null; }
      var listInfo = listInfoOf(node);
      var hasList = listInfo.hasList;
      var listScrollView = listInfo.listScrollView;
      return {
        sv: sv,
        node: node,
        via: entry.via || null,
        path: path,
        svCtor: svCtor,
        horizontal: horizontal,
        vertical: vertical,
        contentName: contentName,
        contentSize: contentSize,
        contentChildren: contentChildren,
        viewSize: viewSize,
        maxOffset: maxOffset,
        maxComputed: maxComputed,
        hasList: hasList,
        listScrollView: listScrollView,
        listCtor: listInfo.listCtor,
        listSvCtor: ctorNameOf(listScrollView),
        nativeDisabled: nativeWheelDisabledFlag(sv)
      };
    }

    // 每个 ScrollView 上次看到的 content 高度：用于判断「内容撑开了」。
    var waitContentHeight = new Map();

    function tryScrollCandidate(ctx, cand, d, ev) {
      var sv = cand.sv;
      var node = cand.node;
      var range = candRange(cand, d.axis);
      // 可滚范围读不到（0 / unknown）→ 作废命中缓存，下一次滚轮立即重算，
      // 而不是等 1s 缓存过期才可能读到刚撑开的内容高度。
      if (range.max === null || !(range.max > 0)) {
        // 只在「之前读到过可滚范围、现在变 0」或距上次失效 ≥1s 时重扫，
        // 否则内容不满一屏的列表会让每次滚轮都全场景遍历。
        var svKey = cand.path || '';
        var prevMax = waitContentHeight.get(svKey + '|max');
        var lastInv = waitContentHeight.get(svKey + '|inv') || 0;
        var nowI = Date.now();
        if ((typeof prevMax === 'number' && prevMax > 0) || (nowI - lastInv) >= 1000) {
          waitContentHeight.set(svKey + '|inv', nowI);
          invalidateHitCache('no-range', {
            axis: d.axis, max: (range.max === null ? null : Math.round(range.max)), maxSrc: range.source,
            pathTail: pathTailOf(cand.path, 2), prevMax: (typeof prevMax === 'number' ? prevMax : null)
          });
        }
        waitContentHeight.set(svKey + '|max', (range.max === null ? 0 : range.max));
      } else {
        try { waitContentHeight.set((cand.path || '') + '|max', range.max); } catch (eSetMax) { }
      }
      var before = readOffsetOrNull(sv);
      var nativeRes = dispatchNativeWheel(ctx, node, d.axis, d.delta, ev);
      var afterNative = readOffsetOrNull(sv);
      var movedNative = offsetMovedPx(d.axis, before, afterNative);
      var mode = '';
      var nativeNoop = false;
      var nativeError = '';
      if (nativeRes && nativeRes.ok) {
        if (movedNative === null || movedNative >= 1) mode = 'native';
        else nativeNoop = true;
      } else {
        nativeError = truncText(nativeRes && nativeRes.error ? nativeRes.error : 'unknown', 80);
        warnDispatchThrottled('dispatch-failed', 'wheel native failed, fallback scroll', {
          error: nativeError,
          axis: d.axis,
          delta: d.delta,
          pathTail: pathTailOf(cand.path, 2)
        }, pathTailOf(cand.path, 2));
      }
      var predicted = nextOffsetFor(before || { x: 0, y: 0 }, d.delta, d.axis, range.max);
      var after = afterNative;
      if (!mode) {
        if (nativeNoop) {
          warnDispatchThrottled('native-noop', 'wheel native no-op, fallback scroll', {
            reason: 'native-noop',
            axis: d.axis,
            delta: d.delta,
            before: fmtOffset(before),
            afterNative: fmtOffset(afterNative),
            maxUsed: range.max === null ? null : Math.round(range.max),
            pathTail: pathTailOf(cand.path, 2)
          }, pathTailOf(cand.path, 2));
        }
        try {
          sv.scrollToOffset(makeOffsetVec(ctx.cc, predicted), 0, true);
        } catch (eNoopF) {
          try { sv.scrollToOffset(makeOffsetVec(ctx.cc, predicted)); } catch (eNoopF2) { }
        }
        after = readOffsetOrNull(sv);
        mode = nativeNoop ? 'fallback-offset-nonnop' : 'fallback-offset';
      }
      var moved = offsetMovedPx(d.axis, before, after);
      // 回读可用必须真动了（≥1px）才算成功；回读不可用按成功处理，以免空转
      var verified = (moved !== null);
      var ok = verified ? (moved >= 1) : true;
      // 内容高度在滚动后才撑开（列表异步加载）→ 作废缓存，下一次滚轮重算 max。
      if (cand.contentSize && typeof cand.contentSize.height === 'number') {
        var lastH = waitContentHeight.get(sv);
        if (lastH !== undefined && lastH !== cand.contentSize.height) {
          invalidateHitCache('content-height-changed', {
            from: Math.round(lastH), to: Math.round(cand.contentSize.height), pathTail: pathTailOf(cand.path, 2)
          });
        }
        waitContentHeight.set(sv, cand.contentSize.height);
      }
      // List/List2 虚拟列表同步：native mouse-wheel 成功时 cc.ScrollView 自己会 emit 'scrolling'，
      // 不能重复发；只有 fallback（native no-op / 派发失败）且 offset 真的动了才补发一次，
      // 否则虚拟列表不重排（行囊页 UIBag 的 List2 就是这种）。
      var listSync = null;
      if (cand.hasList) {
        if (mode === 'native') listSync = 'native';
        else if (moved === null || moved >= 1) {
          listSync = emitListScrolling(node) ? 'scrolling-emit' : 'scrolling-emit-failed';
        } else {
          listSync = 'no-move';
        }
      }
      return {
        ok: ok,
        verified: verified,
        axis: d.axis,
        delta: d.delta,
        mode: mode,
        nativeNoop: nativeNoop,
        nativeError: nativeError,
        scrollReported: (nativeRes && nativeRes.ok) ? (nativeRes.reportedScroll || 0) : 0,
        range: range,
        before: before,
        after: after,
        predicted: predicted,
        moved: moved,
        listSync: listSync
      };
    }

    function makeOffsetVec(cc, off) {
      if (cc && cc.Vec2) {
        try { return new cc.Vec2(off.x, off.y); } catch (e) { }
      }
      return { x: off.x, y: off.y };
    }

    function dispatchNativeWheel(ctx, node, deltaAxis, deltaValue, ev) {
      try {
        if (!ctx || !ctx.cc || !node || typeof node.dispatchEvent !== 'function') {
          return { ok: false, error: 'missing ctx/node', scroll: 0, engine: false, fallbackEvent: false };
        }
        var cc = ctx.cc;
        var type = 'mouse-wheel';
        try {
          if (cc.Node && cc.Node.EventType && cc.Node.EventType.MOUSE_WHEEL) type = cc.Node.EventType.MOUSE_WHEEL;
        } catch (e0) { }
        var scroll = Math.round(-10 * (deltaValue || 0));
        var scrollX = deltaAxis === 'x' ? scroll : 0;
        var scrollY = deltaAxis === 'x' ? 0 : scroll;
        var locX = 0;
        var locY = 0;
        var basePoint = null;
        try {
          if (ev && typeof ev.clientX === 'number' && typeof ev.clientY === 'number' && runtime.discovered && runtime.discovered.canvasEl) {
            basePoint = convertClientToHitPoint(ev.clientX, ev.clientY, runtime.discovered.canvasEl, cc);
          }
        } catch (e1) { basePoint = null; }
        if (basePoint && typeof basePoint.x === 'number' && typeof basePoint.y === 'number') {
          locX = basePoint.x;
          locY = basePoint.y;
        }
        var EventMouseCtor = null;
        try { EventMouseCtor = cc.EventMouse || (cc.Event && cc.Event.EventMouse) || null; } catch (e2) { EventMouseCtor = null; }
        var evt = null;
        var engineConstructed = false;
        if (typeof EventMouseCtor === 'function') {
          var _prevLoc = { x: locX, y: locY };
          try {
            if (cc.Vec2) { var _v2 = new cc.Vec2(locX, locY); if (_v2 && typeof _v2.x === 'number') _prevLoc = _v2; }
          } catch (eV2) { _prevLoc = { x: locX, y: locY }; }
          try {
            evt = new EventMouseCtor(type, false, _prevLoc, 0);
            engineConstructed = true;
          } catch (e3) { evt = null; engineConstructed = false; }
        }
        if (!evt) {
          evt = {
            type: type,
            bubbles: false,
            target: null,
            currentTarget: null,
            eventPhase: 0,
            propagationStopped: false,
            propagationImmediateStopped: false,
            preventSwallow: false,
            windowId: 0,
            _locX: locX,
            _locY: locY,
            _scrollX: scrollX,
            _scrollY: scrollY,
            getScrollX: function () { return this._scrollX; },
            getScrollY: function () { return this._scrollY; },
            setScrollData: function (x, y) { this._scrollX = x; this._scrollY = y; },
            setLocation: function (x, y) { this._locX = x; this._locY = y; },
            getLocation: function (out) {
              var o = out || {};
              o.x = this._locX;
              o.y = this._locY;
              return o;
            },
            getLocationX: function () { return this._locX; },
            getLocationY: function () { return this._locY; },
            getType: function () { return this.type; },
            isStopped: function () { return !!(this.propagationStopped || this.propagationImmediateStopped); },
            getCurrentTarget: function () { return this.currentTarget; }
          };
        }
        try {
          if (typeof evt.setLocation === 'function') evt.setLocation(locX, locY);
          else { evt._locX = locX; evt._locY = locY; }
        } catch (e4) { warnSwallowed('21-wheel-keybind/dispatchNativeWheel', e4); }
        try {
          if (typeof evt.setScrollData === 'function') evt.setScrollData(scrollX, scrollY);
          else { evt._scrollX = scrollX; evt._scrollY = scrollY; }
        } catch (e5) { warnSwallowed('21-wheel-keybind/dispatchNativeWheel', e5); }
        try {
          if (typeof evt.setButton === 'function') evt.setButton(-1);
        } catch (e6) { }
        if (!('bubbles' in evt)) evt.bubbles = false;
        evt.bubbles = false;
        node.dispatchEvent(evt);
        var reported = 0;
        try {
          if (typeof evt.getScrollY === 'function') reported = evt.getScrollY();
          else if (deltaAxis === 'x' && typeof evt.getScrollX === 'function') reported = evt.getScrollX();
        } catch (e7) { reported = scroll; }
        return {
          ok: true,
          scroll: deltaAxis === 'x' ? scrollX : scrollY,
          reportedScroll: reported,
          engine: engineConstructed,
          fallbackEvent: !engineConstructed
        };
      } catch (err) {
        return { ok: false, error: String((err && err.message) || err), scroll: Math.round(-10 * (deltaValue || 0)) * (deltaAxis === 'x' ? 0 : 1), engine: false, fallbackEvent: false };
      }
    }

    var lastWheelLogAt = 0;
    var lastPassLogAt = 0;
    var lastHitCount = null;
    var lastNoScrollLogAt = 0;
    var lastNoScrollPath = '';
    var WHEEL_CAND_MAX = 8;

    // PD-07（LG-2）：命中明细走不入缓冲的 verbose；缓冲里只留 30s 一条 wheel/hit-summary。
    var WHEEL_HIT_SUMMARY_MS = 30000;
    var hitSummaryAt = 0;
    var hitSummary = { total: 0, noop: 0, paths: {}, pathCount: 0, depth: 0 };

    function hitSummaryReset() {
      hitSummary = { total: 0, noop: 0, paths: {}, pathCount: 0, depth: 0 };
    }

    // PD-11：末窗冲刷。开窗（首次命中 / 满窗滚动换新窗）时用既有 Scheduler 投递一次性 30s
    // wheel/hit-flush（runWhileHidden，隐藏页也执行），到期调用同一条 hitSummaryFlush 产出摘要；
    // 同一窗只投递一个任务：已有同 id 任务就跳过（不摘掉重投，否则到期时间被一直往后推）；
    // 空窗不会被拉起（只在命中开窗时投递）。
    function hitSummaryArmed() {
      try {
        if (typeof Scheduler === 'undefined' || !Scheduler || typeof Scheduler.has !== 'function') return false;
        return !!Scheduler.has('wheel/hit-flush');
      } catch (eArmed) { return false; }
    }

    function hitSummaryArm() {
      try {
        if (typeof Scheduler === 'undefined' || !Scheduler || typeof Scheduler.after !== 'function') return;
        if (Scheduler.has('wheel/hit-flush')) return;
        Scheduler.after({
          id: 'wheel/hit-flush', level: 'L', scenario: 'ui', delayMs: WHEEL_HIT_SUMMARY_MS, runWhileHidden: true,
          run: function () { try { hitSummaryFlush(Date.now(), false); } catch (eFlushFl) { } }
        });
      } catch (eArm) { warnSwallowed('21-wheel-keybind/hitSummaryArm', eArm); }
    }

    // 是否另有「还没到期的一代」wheel/hit-flush：冲刷任务自己的回调返回前，正在执行的这一代
    // 仍挂在同名 id 上（runTask 要等回调结束才摘自己），所以用 nextDue 是否还在将来把它排除掉。
    function hitSummaryArmedAhead(nowMs) {
      try {
        if (typeof Scheduler === 'undefined' || !Scheduler || typeof Scheduler.get !== 'function') return false;
        var t = Scheduler.get('wheel/hit-flush');
        if (!t) return false;
        return t.nextDue > nowMs;
      } catch (eAhead) { return false; }
    }

    // PD-11（M5 末窗）：到期任务进来时窗还没满 30s，说明这期间换过窗 —— 旧的一次性任务过期
    // 未执行、命中路径又因 has=true 跳过投递，那一代被消耗后这个窗就滞留了。按剩余时间补投
    // 一代（add 同 id 覆盖已消耗的这代，仍只有一个 wheel/hit-flush）；空窗（total<=0）不投。
    function hitSummaryArmRemaining(remainingMs) {
      try {
        if (typeof Scheduler === 'undefined' || !Scheduler || typeof Scheduler.after !== 'function') return;
        Scheduler.after({
          id: 'wheel/hit-flush', level: 'L', scenario: 'ui', delayMs: Math.max(1, Math.round(remainingMs)), runWhileHidden: true,
          run: function () { try { hitSummaryFlush(Date.now(), false); } catch (eFlushRem) { } }
        });
      } catch (eArmRem) { warnSwallowed('21-wheel-keybind/hitSummaryArmRemaining', eArmRem); }
    }

    function hitSummaryOpenWindow(nowMs) {
      hitSummaryAt = nowMs;
      hitSummaryArm();
    }

    function hitSummaryFlush(nowMs, fromHit) {
      // 命中路径补投：空闲冲刷（fromHit=false）把 hitSummaryAt 推到 now 并消耗掉那一个一次性
      // 任务，之后 30s 内的新命中走不到换窗分支，不补投的话这一窗就永远等不到摘要（PD-11）。
      if (fromHit && !hitSummaryArmed()) hitSummaryArm();
      if (hitSummaryAt === 0) { hitSummaryOpenWindow(nowMs); return; }
      var deltaFlush = nowMs - hitSummaryAt;
      if (deltaFlush < WHEEL_HIT_SUMMARY_MS) {
        // 到期任务路径落在这里（fromHit=false）= 这一代任务过期未执行期间命中换过窗：窗已重置
        // 到新的起点，而这一代被消耗掉后没有别的任务接手，按剩余时间补投，命中不丢。
        // 空窗（total<=0）不补投，不会靠 30s 链把空窗无限拉起。
        if (!fromHit && hitSummary.total > 0 && !hitSummaryArmedAhead(nowMs)) {
          hitSummaryArmRemaining(WHEEL_HIT_SUMMARY_MS - deltaFlush);
        }
        return;
      }
      // 命中路径上「满 30s 先冲刷再计数」保留为兜底：换新窗时重新投递一次冲刷任务。
      // 冲刷任务自己到期进来时不再开新窗（否则空窗会被 30s 链无限拉起）。
      if (fromHit) hitSummaryOpenWindow(nowMs);
      else hitSummaryAt = nowMs;
      if (hitSummary.total <= 0) return;
      var top = Object.keys(hitSummary.paths)
        .map(function (p) { return { path: pathTailOf(p, 2), count: hitSummary.paths[p] }; })
        .sort(function (a, b) { return b.count - a.count; })
        .slice(0, 5);
      Logger.info('wheel/hit-summary', 'wheel hit summary', {
        windowMs: WHEEL_HIT_SUMMARY_MS,
        total: hitSummary.total,
        paths: hitSummary.pathCount,
        noop: hitSummary.noop,
        nestedDepth: hitSummary.depth,
        top: top
      });
      hitSummaryReset();
    }

    function hitSummaryCount(path, noop, depth) {
      var p = String(path || '');
      hitSummary.total += 1;
      if (noop) hitSummary.noop += 1;
      if (depth > hitSummary.depth) hitSummary.depth = depth;
      if (!hasOwnOf(hitSummary.paths, p)) {
        hitSummary.paths[p] = 0;
        hitSummary.pathCount += 1;
      }
      hitSummary.paths[p] += 1;
    }

    var dispatchWarnAt = {};
    function warnDispatchThrottled(reason, message, fields, pathTail) {
      var key = String(reason) + '|' + String(pathTail || '');
      var nowWd = Date.now();
      if (dispatchWarnAt[key] && nowWd - dispatchWarnAt[key] < 2000) return;
      if (Object.keys(dispatchWarnAt).length > 32) dispatchWarnAt = {};
      dispatchWarnAt[key] = nowWd;
      Logger.warn('wheel/dispatch-error', message, fields);
    }

    function diagShortOf(list) {
      return (list || []).map(function (d) {
        var fullPath = (d && d.path) ? String(d.path) : '';
        return {
          path: pathTailOf(fullPath, 2),
          hit: !!(d && d.hit),
          box: (d && d.box) ? d.box : null,
          active: !!(d && d.active),
          hasList: !!(d && d.hasList),
          svCtor: truncText(d && d.svCtor ? d.svCtor : '', 40),
          // 渲染层级依据：rank=0 是最上层（先吃到滚轮）；sib=自身 siblingIndex（读不到为 null）；
          // sibChain=根→节点的兄弟序号链（'-' = 读不到），排序就按这条链逐级比较。
          rank: (d && typeof d.rank === 'number') ? d.rank : -1,
          sib: (d && typeof d.sib === 'number') ? d.sib : null,
          sibChain: (d && typeof d.sibChain === 'string') ? d.sibChain : ''
        };
      });
    }
    // 场景里带 List/List2 的滚动视图清单：wheel 完全没命中时也能看出行囊页是不是这种节点
    function listSvSummary(ctx) {
      var out = [];
      try {
        var cached = collectScrollViews(ctx);
        for (var i = 0; i < cached.length && out.length < 6; i++) {
          var entry = cached[i];
          if (!entry || !entry.node) continue;
          var info = listInfoOf(entry.node);
          if (!info.hasList) continue;
          var nd = nativeWheelDisabledFlag(entry.sv);
          var p = '';
          try { p = SceneWalker.pathOf(entry.node); } catch (e0) { p = ''; }
          out.push({
            path: pathTailOf(p, 2),
            svCtor: truncText(ctorNameOf(entry.sv), 40),
            listCtor: truncText(info.listCtor, 40),
            listSvCtor: truncText(ctorNameOf(info.listScrollView), 40),
            nativeDisabled: nd === null ? null : !!nd
          });
        }
      } catch (e1) { warnSwallowed('21-wheel-keybind/listSvSummary', e1); }
      return out;
    }

    function handleWheel(ev) {
      var nowW = Date.now();
      var profile = (typeof activeProfile === 'function') ? activeProfile() : null;
      var effMode = (profile && profile.wheel && profile.wheel.enabled === false) ? 'off' : 'on';
      if (nowW - lastWheelLogAt > 1000) { lastWheelLogAt = nowW; Logger.info('wheel/event', 'wheel event', { locked: !!runtime.locked, mode: effMode, installed: !!runtime.wheelInstalled }); }
      if (!runtime.wheelInstalled) { }
      var cfg = runtime.config;
      if (!cfg) return;
      if (runtime.locked && !runtime.wheelOnlyLocked) return;
      var masterOn = (profile && typeof profile.masterEnabled === 'boolean') ? profile.masterEnabled : cfg.masterEnabled;
      if (!masterOn) return;
      if (profile && profile.wheel && profile.wheel.enabled === false) {
        Logger.debug('wheel/pass', 'wheel passed (disabled)', { reason: 'profile-wheel-disabled' });
        return;
      }
      var wheelStep = (profile && profile.wheel && typeof profile.wheel.step === 'number' && profile.wheel.step > 0) ? profile.wheel.step : ((defaultProfile().wheel && defaultProfile().wheel.step) || 30);
      var wheelInvert = false;
      var wheelHorizontalMap = 'vertical';
      var disc = runtime.discovered;
      if (!disc || !disc.canvasEl || !disc.canvasWin) return;
      var ctx = FrameDiscovery.getLogicCtx();
      if (!ctx) return;
      var canvasEl = disc.canvasEl;
      var point = convertClientToHitPoint(ev.clientX, ev.clientY, canvasEl, ctx.cc);
      if (!point) return;

      var candPoints = (point.points && point.points.length > 0)
        ? point.points
        : [{ name: 'engine', x: point.x, y: point.y }, { name: 'legacy', x: point.legacyX, y: point.legacyY }];
      var hit = null;
      var hitVia = null;
      var lastDiag = null;
      function tryCandidates() {
        for (var pi = 0; pi < candPoints.length; pi++) {
          var cp = candPoints[pi];
          var r = findHitScrollView(ctx, { x: cp.x, y: cp.y });
          if (r && r.diag) lastDiag = r.diag;
          if (r && typeof r.svCount === 'number') lastHitCount = r.svCount;
          if (r && r.scrollView) {
            hit = r;
            hitVia = cp.name;
            return true;
          }
        }
        var wb = findHitByWorldBox(ctx, candPoints);
        if (wb && wb.diag) lastDiag = wb.diag;
        if (wb && wb.scrollView) {
          hit = wb;
          hitVia = wb.via || 'world-box';
          return true;
        }
        return false;
      }
      if (!tryCandidates()) {
        try { collectScrollViews(ctx, true); } catch (e) { }
        tryCandidates();
      }
      if (!hit || !hit.scrollView) {
        // 未命中：对场景里所有可滚动容器按视口包含关系兜底，避免只认固定路径。
        try {
          var scAll = collectScrollViews(ctx, false) || [];
          var containHits = [];
          for (var si2 = 0; si2 < scAll.length; si2++) {
            var one = scAll[si2];
            if (!one || !one.sv) continue;
            var vb = null;
            try {
              // 视口节点 = ScrollView 的 content 父节点；用世界包围盒换算成命中点坐标。
              var vpNode = null;
              try { vpNode = (one.sv.content && one.sv.content.parent) ? one.sv.content.parent : null; } catch (eVp) { vpNode = null; }
              if (vpNode) {
                var wb2 = null;
                try {
                  // worldBoxOf 定义在 50-session-core 的 SearchSession 闭包里，必须走导出的 _worldBoxOf。
                  var _wbFn = (typeof SearchSession !== 'undefined' && SearchSession) ? SearchSession._worldBoxOf : null;
                  wb2 = (typeof _wbFn === 'function') ? _wbFn(ctx, vpNode) : null;
                } catch (eWb2) { wb2 = null; }
                if (wb2) {
                  var p1 = convertClientToHitPoint(0, 0, canvasEl, ctx.cc);
                  var p2 = convertClientToHitPoint(wb2.width, wb2.height, canvasEl, ctx.cc);
                  if (p1 && p2) vb = { x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y), width: Math.abs(p2.x - p1.x), height: Math.abs(p2.y - p1.y) };
                }
              }
            } catch (eBox) { vb = null; }
            if (!vb) continue;
            if (point.x >= vb.x && point.x <= vb.x + vb.width && point.y >= vb.y && point.y <= vb.y + vb.height) {
              var area = vb.width * vb.height;
              containHits.push({ sv: one.sv, scrollView: one.sv, node: one.node, area: area, via: 'viewport-contains', seq: containHits.length });
            }
          }
          // 面积最小只能当「同一层」内的次级判据：后台聊天的视口也可能包含该点，
          // 按面积会把覆盖在上面的成员列表判给聊天页，与命中的渲染层级规则打架。
          // 先渲染层级最上层，层级读不出（同层/异场景）再退回既有「面积最小」。
          var bestC = null;
          for (var chi = 0; chi < containHits.length; chi++) {
            var ch = containHits[chi];
            if (!bestC) { bestC = ch; continue; }
            var oc = compareRenderOrderOf(ch.node, bestC.node);
            if (oc > 0 || (oc === 0 && ch.area < bestC.area)) bestC = ch;
          }
          if (bestC) { hit = bestC; hitVia = bestC.via; }
        } catch (eFallbackHit) { warnSwallowed('21-wheel-keybind/tryCandidates', eFallbackHit); }
      }
      if (!hit || !hit.scrollView) {
        var nowP = Date.now();
        if (nowP - lastPassLogAt >= 2000) {
          lastPassLogAt = nowP;
          Logger.info('wheel/pass', 'wheel pass', {
            reason: 'no-hit',
            svCount: (typeof lastHitCount !== 'undefined' ? lastHitCount : null),
            candidates: candPoints.map(function (cp2) { return cp2.name + ':' + Math.round(cp2.x) + ',' + Math.round(cp2.y); }),
            point: Math.round(point.x) + ',' + Math.round(point.y),
            legacyPoint: Math.round(point.legacyX || 0) + ',' + Math.round(point.legacyY || 0),
            view: point.viewW + 'x' + point.viewH,
            canvas: point.canvasW + 'x' + point.canvasH,
            rectLeft: point.rectLeft,
            rectTop: point.rectTop,
            scale: Math.round(point.scale * 100) / 100,
            listScrollViews: listSvSummary(ctx),
            diag: diagShortOf(lastDiag)
          });
        }
        return;
      }
      var hitViaLogged = hitVia;

      var candEntries = [];
      (function () {
        var seenSv = [];
        function pushEntry(e) {
          if (!e || !e.scrollView) return;
          for (var i = 0; i < seenSv.length; i++) if (seenSv[i] === e.scrollView) return;
          seenSv.push(e.scrollView);
          candEntries.push(e);
        }
        pushEntry({ scrollView: hit.scrollView, node: hit.node, via: hit.via || null });
        var allHits = (hit && hit.all && hit.all.length) ? hit.all : [];
        for (var ai = 0; ai < allHits.length; ai++) pushEntry(allHits[ai]);
      })();
      var candidateTotal = candEntries.length;
      var candidates = [];
      for (var cb = 0; cb < candEntries.length && candidates.length < WHEEL_CAND_MAX; cb++) {
        var candDesc = describeSvCandidate(ctx, candEntries[cb]);
        if (!candDesc) continue;
        candidates.push(candDesc);
        if (candDesc.listScrollView && candDesc.listScrollView !== candDesc.sv && candidates.length < WHEEL_CAND_MAX) {
          var listDesc = describeSvCandidate(ctx, {
            scrollView: candDesc.listScrollView,
            node: candDesc.node,
            via: (candDesc.via ? candDesc.via + '+list' : 'list')
          });
          if (listDesc) candidates.push(listDesc);
        }
      }

      var step = wheelStep;
      var invert = wheelInvert ? -1 : 1;
      if (!(ev.deltaY && ev.deltaY !== 0) && !(ev.deltaX && ev.deltaX !== 0)) {
        Logger.debug('wheel/pass', 'wheel passed (zero delta)', { reason: 'zero-delta' });
        return;
      }

      var attempts = [];
      var chosen = null;
      var chosenIndex = -1;
      var chosenAttempt = null;
      var tried = {};
      for (var pass = 0; pass < 2 && !chosen; pass++) {
        for (var qi = 0; qi < candidates.length && !chosen; qi++) {
          if (tried[qi]) continue;
          var cand = candidates[qi];
          var d = deltaForCandidate(cand, ev, step, invert, wheelHorizontalMap);
          if (d.skip) {
            tried[qi] = true;
            attempts.push({ i: qi, skip: d.skip });
            continue;
          }
          var range = candRange(cand, d.axis);
          var scrollable = (range.max === null) || (range.max > 0);
          if (pass === 0 && !scrollable) {
            attempts.push({
              i: qi,
              pass: 0,
              skip: 'no-range',
              axis: d.axis,
              delta: d.delta,
              max: range.max === null ? null : Math.round(range.max),
              maxSrc: range.source
            });
            continue;
          }
          tried[qi] = true;
          var res = tryScrollCandidate(ctx, cand, d, ev);
          attempts.push({
            i: qi,
            axis: d.axis,
            delta: d.delta,
            pass: pass,
            ok: res.ok,
            moved: res.moved === null ? null : Math.round(res.moved),
            mode: res.mode,
            noop: res.nativeNoop,
            hasList: !!cand.hasList,
            listSync: res.listSync,
            nativeDisabled: cand.nativeDisabled === null ? null : !!cand.nativeDisabled,
            max: res.range.max === null ? null : Math.round(res.range.max),
            maxSrc: res.range.source,
            before: fmtOffset(res.before),
            after: fmtOffset(res.after)
          });
          if (res.ok) {
            chosen = cand;
            chosenIndex = qi;
            chosenAttempt = res;
          }
        }
      }

      if (candidates.length > 0) {
        try { ev.preventDefault(); } catch (e7) { }
        try { ev.stopPropagation(); } catch (e8) { }
        try { ev.stopImmediatePropagation(); } catch (e9) { }
      }

      var nowMs = Date.now();
      if (chosen && chosenAttempt) {
        var res2 = chosenAttempt;
        var hitFields = {
          path: truncText(chosen.path, 80),
          pathFull: truncText(chosen.path, 180),
          pathSegs: pathSegsOf(chosen.path, 8),
          pathTail: pathTailOf(chosen.path, 3),
          via: chosen.via || hitViaLogged,
          candidateIndex: chosenIndex,
          candidateCount: candidates.length,
          candidateTotal: candidateTotal,
          // 候选顺序（渲染层级最上层在前）：「滚错层」时先看这里是不是排反了
          candidateOrder: candidates.slice(0, 4).map(function (c9) { return pathTailOf(c9.path, 2); }),
          svCtor: truncText(chosen.svCtor, 60),
          hasList: !!chosen.hasList,
          listCtor: truncText(chosen.listCtor || '', 40),
          listSvCtor: truncText(chosen.listSvCtor || '', 60),
          listSync: res2.listSync,
          nativeDisabled: chosen.nativeDisabled === null ? null : !!chosen.nativeDisabled,
          dispatch: res2.mode,
          nativeNoop: res2.nativeNoop,
          fallbackReason: res2.nativeNoop ? 'native-noop' : (res2.nativeError || ''),
          scrollY: res2.scrollReported,
          deltaSign: res2.delta > 0 ? 1 : (res2.delta < 0 ? -1 : 0),
          before: fmtOffset(res2.before),
          after: fmtOffset(res2.after),
          predictedAfter: fmtOffset(res2.predicted),
          movedPx: res2.moved === null ? null : Math.round(res2.moved),
          verified: res2.verified,
          axis: res2.axis,
          delta: res2.delta,
          maxOffset: chosen.maxOffset ? [Math.round(chosen.maxOffset.x), Math.round(chosen.maxOffset.y)] : null,
          maxOffsetY: chosen.maxOffset ? Math.round(chosen.maxOffset.y) : null,
          maxUsed: res2.range.max === null ? null : Math.round(res2.range.max),
          maxSource: res2.range.source,
          contentName: truncText(chosen.contentName, 40),
          contentSize: fmtSize(chosen.contentSize),
          contentHeight: chosen.contentSize ? Math.round(chosen.contentSize.height) : null,
          contentChildren: chosen.contentChildren,
          viewHeight: chosen.viewSize ? Math.round(chosen.viewSize.height) : null,
          maxOffsetVec: chosen.maxOffset ? [Math.round(chosen.maxOffset.x), Math.round(chosen.maxOffset.y)] : null,
          viewSize: fmtSize(chosen.viewSize),
          horizontal: !!chosen.horizontal,
          vertical: !!chosen.vertical,
          attempts: attempts.length > 8 ? attempts.slice(attempts.length - 8) : attempts
        };
        // 汇总先落盘（窗口已过时输出上一条 30s 摘要），再计入本次命中。
        hitSummaryFlush(nowMs, true);
        hitSummaryCount(chosen.path, res2.nativeNoop, hitFields.pathSegs ? hitFields.pathSegs.length : 0);
        Logger.verbose('wheel/hit', 'wheel to scrollview', hitFields);
        return;
      }

      var noScrollPath = candidates.length > 0 ? candidates[0].path : '';
      if (noScrollPath !== lastNoScrollPath || nowMs - lastNoScrollLogAt > 2000) {
        lastNoScrollLogAt = nowMs;
        lastNoScrollPath = noScrollPath;
        var deltaLog = null;
        for (var da = 0; da < attempts.length; da++) {
          if (attempts[da] && typeof attempts[da].delta === 'number') { deltaLog = attempts[da].delta; break; }
        }
        var candSummary = [];
        for (var si = 0; si < candidates.length && si < 8; si++) {
          var sc = candidates[si];
          var sAxis = (sc.horizontal && !sc.vertical) ? 'x' : 'y';
          var sRange = candRange(sc, sAxis);
          var sAtt = null;
          for (var ta = 0; ta < attempts.length; ta++) {
            var at = attempts[ta];
            if (!at || at.i !== si) continue;
            if (!sAtt) sAtt = at;
            else if (sAtt.skip && !at.skip) sAtt = at;
          }
          candSummary.push({
            i: si,
            pathTail: pathTailOf(sc.path, 2),
            axis: sAxis,
            horizontal: !!sc.horizontal,
            vertical: !!sc.vertical,
            maxY: sc.maxOffset ? Math.round(sc.maxOffset.y) : null,
            maxX: sc.maxOffset ? Math.round(sc.maxOffset.x) : null,
            maxUsed: sRange.max === null ? null : Math.round(sRange.max),
            maxSrc: sRange.source,
            contentH: sc.contentSize ? Math.round(sc.contentSize.height) : null,
            contentW: sc.contentSize ? Math.round(sc.contentSize.width) : null,
            contentChildren: sc.contentChildren,
            viewH: sc.viewSize ? Math.round(sc.viewSize.height) : null,
            viewW: sc.viewSize ? Math.round(sc.viewSize.width) : null,
            contentName: truncText(sc.contentName, 40),
            hasList: !!sc.hasList,
            svCtor: truncText(sc.svCtor, 40),
            listCtor: truncText(sc.listCtor || '', 40),
            listSvCtor: truncText(sc.listSvCtor || '', 60),
            nativeDisabled: sc.nativeDisabled === null ? null : !!sc.nativeDisabled,
            attempt: sAtt ? (sAtt.skip ? ('skip:' + sAtt.skip) : (sAtt.mode + (sAtt.ok ? '' : '/no-move'))) : ''
          });
        }
        Logger.info('wheel/no-scroll', 'wheel no sv', {
          reason: candidates.length > 0 ? 'no-candidate-scrolled' : 'no-candidate',
          axis: (candidates.length && candidates[0].horizontal && !candidates[0].vertical) ? 'x' : 'y',
          delta: deltaLog,
          candidateCount: candidates.length,
          candidateTotal: candidateTotal,
          candidates: candSummary,
          attempts: attempts.length > 8 ? attempts.slice(attempts.length - 8) : attempts,
          pathFull: truncText(noScrollPath, 180),
          pathSegs: pathSegsOf(noScrollPath, 8),
          pathTail: pathTailOf(noScrollPath, 3),
          via: hitViaLogged,
          svCount: (typeof lastHitCount === 'number' ? lastHitCount : null),
          point: Math.round(point.x) + ',' + Math.round(point.y),
          view: point.viewW + 'x' + point.viewH,
          canvas: point.canvasW + 'x' + point.canvasH,
          diag: diagShortOf(lastDiag)
        });
      }
    }

    var installedCanvasDoc = null;
    function install() {
      if (runtime.wheelInstalled) return;
      if (runtime.locked && !runtime.wheelOnlyLocked) return;
      var disc = FrameDiscovery.discover();
      if (!disc.canvasEl || !disc.canvasWin) {
        // 画布可能晚于身份解锁才出现：稍后重试，不要静默放弃。
        if (!Scheduler.has('wheel.install-retry')) {
          Scheduler.after({ id: 'wheel.install-retry', level: 'L', delayMs: 1000, run: function () { try { install(); } catch (eR) { } } });
        }
        return;
      }
      var doc = null;
      try { doc = disc.canvasWin.document; } catch (e) { return; }
      if (!doc) return;
      var attached = false;
      try { disc.canvasEl.addEventListener('wheel', handleWheel, { capture: true, passive: false }); attached = true; } catch (e0) { attached = false; }
      try {
        doc.addEventListener('wheel', handleWheel, { capture: true, passive: false });
        attached = true;
      } catch (e2) {
        try { doc.addEventListener('wheel', handleWheel, true); attached = true; } catch (e3) { }
      }
      if (!attached) return;
      installedCanvasDoc = doc;
      runtime.wheelInstalled = true;
      Logger.info('wheel/install', 'wheel installed', { canvas: (disc.canvasEl ? (disc.canvasEl.width + 'x' + disc.canvasEl.height) : '?') });
    }

    function uninstall() {
      if (!runtime.wheelInstalled) return;
      var doc = installedCanvasDoc;
      var disc = runtime.discovered;
      var altDoc = null;
      try { altDoc = disc && disc.canvasWin ? disc.canvasWin.document : null; } catch (e) { altDoc = null; }
      [doc, altDoc].forEach(function (d) {
        if (!d) return;
        try { d.removeEventListener('wheel', handleWheel, true); } catch (e2) { }
        try { d.removeEventListener('wheel', handleWheel, { capture: true }); } catch (e3) { }
      });
      try {
        var cel = (disc && disc.canvasEl) || null;
        if (cel && typeof cel.removeEventListener === 'function') cel.removeEventListener('wheel', handleWheel, true);
      } catch (e4) { warnSwallowed('21-wheel-keybind/uninstall', e4); }
      installedCanvasDoc = null;
      runtime.wheelInstalled = false;
      Logger.info('wheel/uninstall', 'wheel removed', {});
    }

    return {
      install: install,
      uninstall: uninstall,
      convertClientToHitPoint: convertClientToHitPoint,
      _handleWheel: handleWheel,
      _findHit: findHitScrollView,
      _hitTestNode: hitTestNode
    };
  })();

  var KeyBindings = (function () {
    function isEditableTarget(target) {
      if (!target) return false;
      try {
        var tag = (target.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
        if (target.isContentEditable) return true;
        return false;
      } catch (e) { return false; }
    }

    function isInPanel(target) {
      if (!target || !runtime.panels || !runtime.panels.root) return false;
      try { return runtime.panels.root.contains(target); } catch (e) { return false; }
    }

    function formatCombo(e) {
      var parts = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.altKey) parts.push('Alt');
      if (e.shiftKey) parts.push('Shift');
      if (e.metaKey) parts.push('Meta');
      var code = e.code || e.key || '';
      parts.push(code);
      return parts.join('+');
    }

    function matchesCombo(combo, e) {
      if (!combo || !e) return false;
      var want = String(combo).split('+').map(function (s) { return s.trim(); });
      var code = want[want.length - 1];
      if (!code) return false;
      if ((e.code || '') !== code && (e.key || '') !== code) return false;
      var hasCtrl = want.indexOf('Ctrl') !== -1;
      var hasAlt = want.indexOf('Alt') !== -1;
      var hasShift = want.indexOf('Shift') !== -1;
      var hasMeta = want.indexOf('Meta') !== -1;
      if (!!e.ctrlKey !== hasCtrl) return false;
      if (!!e.altKey !== hasAlt) return false;
      if (!!e.shiftKey !== hasShift) return false;
      if (!!e.metaKey !== hasMeta) return false;
      return true;
    }

    function dispatchClickToCanvas(canvasEl, cx, cy) {
      if (!canvasEl || typeof canvasEl.dispatchEvent !== 'function') return false;
      var win = null;
      try { win = canvasEl.ownerDocument.defaultView; } catch (e) { win = null; }
      var MouseEventCtor = (win && win.MouseEvent) || window.MouseEvent;
      function fire(type) {
        var ev;
        try {
          ev = new MouseEventCtor(type, {
            bubbles: true, cancelable: true, view: win || window,
            clientX: cx, clientY: cy, button: 0, buttons: type === 'mousedown' ? 1 : 0
          });
        } catch (e2) {
          ev = document.createEvent('MouseEvents');
          ev.initMouseEvent(type, true, true, win || window, 0, cx, cy, cx, cy, false, false, false, false, 0, null);
        }
        try { Object.defineProperty(ev, 'clientX', { value: cx }); } catch (e3) { }
        try { Object.defineProperty(ev, 'clientY', { value: cy }); } catch (e4) { }
        canvasEl.dispatchEvent(ev);
      }
      try {
        fire('mousedown');
        fire('mouseup');
        fire('click');
        return true;
      } catch (e5) {
        Logger.warn('action/click', 'synthetic click fail', { error: String(e5 && e5.message || e5) });
        return false;
      }
    }

    function bboxCenterClient(node, ctx) {
      if (!node || !ctx || !ctx.cc) return null;
      var uit = null;
      try { uit = node.getComponent(ctx.cc.UITransform); } catch (e) { uit = null; }
      if (!uit) {
        try { uit = node._uiProps && node._uiProps.uiTransformComp; } catch (e2) { uit = null; }
      }
      if (!uit || typeof uit.getBoundingBoxToWorld !== 'function') return null;
      var bb = null;
      try { bb = uit.getBoundingBoxToWorld(); } catch (e3) { return null; }
      if (!bb) return null;
      var cx = 0, cy = 0;
      try {
        var xmin = typeof bb.xmin === 'number' ? bb.xmin : (typeof bb.x === 'number' ? bb.x : 0);
        var ymin = typeof bb.ymin === 'number' ? bb.ymin : (typeof bb.y === 'number' ? bb.y : 0);
        var w = typeof bb.width === 'number' ? bb.width : 0;
        var h = typeof bb.height === 'number' ? bb.height : 0;
        if (!(w > 0) || !(h > 0)) return null;
        cx = xmin + w / 2;
        cy = ymin + h / 2;
      } catch (e4) { return null; }
      try {
        var view = ctx.cc.view;
        var vis = view && typeof view.getVisibleSize === 'function' ? view.getVisibleSize() : null;
        var scaleX = view && typeof view.getScaleX === 'function' ? view.getScaleX() : 1;
        var scaleY = view && typeof view.getScaleY === 'function' ? view.getScaleY() : 1;
        var dpr = 1;
        try {
          if (view && typeof view.getDevicePixelRatio === 'function') dpr = view.getDevicePixelRatio() || 1;
        } catch (e5) { dpr = 1; }
        if (!vis || !scaleX || !scaleY) return null;
        var disc = runtime.discovered;
        var canvasEl = disc ? disc.canvasEl : null;
        if (!canvasEl) return null;
        var rect = canvasEl.getBoundingClientRect();
        if (!rect || !(rect.width > 0)) return null;
        var originX = 0, originY = 0;
        try {
          var org = view && typeof view.getVisibleOrigin === 'function' ? view.getVisibleOrigin() : null;
          if (org) { originX = org.x || 0; originY = org.y || 0; }
        } catch (e6) { warnSwallowed('21-wheel-keybind/bboxCenterClient', e6); }
        var px = (cx - originX) * scaleX * dpr + (rect.width * dpr - vis.width * scaleX * dpr) / 2;
        var py = (cy - originY) * scaleY * dpr + (rect.height * dpr - vis.height * scaleY * dpr) / 2;
        var clientX = rect.left + px / dpr;
        var clientY = rect.top + rect.height - py / dpr;
        if (!isFinite(clientX) || !isFinite(clientY)) return null;
        return { clientX: clientX, clientY: clientY, worldX: cx, worldY: cy };
      } catch (e7) { return null; }
    }

    function runBinding(binding) {
      if (!binding) return;
      var ctx = FrameDiscovery.getLogicCtx();
      if (!ctx) {
        Logger.warn('action/click', 'bind no logic ctx', { key: binding.key, path: truncText(binding.path, 80) });
        return;
      }
      var target = null;
      try { target = SceneWalker.findByPath(ctx.scene, binding.path, binding.rel); } catch (e) { target = null; }
      if (!target) {
        Logger.warn('action/click', 'bind path missing', { key: binding.key, path: truncText(binding.path, 80) });
        return;
      }
      var active = true;
      try { active = !!target.activeInHierarchy; } catch (e2) { active = false; }
      if (!active) {
        Logger.warn('action/click', 'bind inactive', { key: binding.key, path: truncText(binding.path, 80) });
        return;
      }
      var center = bboxCenterClient(target, ctx);
      if (!center) {
        Logger.warn('action/click', 'binding bbox unavailable', { key: binding.key, path: truncText(binding.path, 80) });
        return;
      }
      var disc = runtime.discovered;
      var canvasEl = disc ? disc.canvasEl : null;
      if (!canvasEl) {
        Logger.warn('action/click', 'binding canvas unavailable', { key: binding.key });
        return;
      }
      var ok = dispatchClickToCanvas(canvasEl, center.clientX, center.clientY);
      Logger.info('action/click', ok ? 'synthetic click dispatched' : 'synthetic click fail', {
        key: binding.key,
        path: truncText(binding.path, 80),
        name: truncText(binding.name || '', 80),
        label: truncText(binding.label || '', 80),
        clientX: Math.round(center.clientX),
        clientY: Math.round(center.clientY)
      });
      if (runtime.confirmTimer !== null) { try { Scheduler.remove('wheel.action-recheck'); } catch (eC0) { } }
      runtime.confirmTimer = Scheduler.after({
        id: 'wheel.action-recheck', level: 'H', scenario: 'ui', delayMs: ACTION_RECHECK_MS,
        run: function () {
        runtime.confirmTimer = null;
        var ctx2 = FrameDiscovery.getLogicCtx();
        if (!ctx2) {
          Logger.warn('action/unconfirmed', 'recheck: no logic ctx', { key: binding.key });
          return;
        }
        var again = null;
        try { again = SceneWalker.findByPath(ctx2.scene, binding.path, binding.rel); } catch (e3) { again = null; }
        var still = false;
        try { still = !!(again && again.activeInHierarchy); } catch (e4) { still = false; }
        if (again) {
          Logger.info('action/confirmed', 'binding target rechecked', {
            key: binding.key, path: truncText(binding.path, 80), stillActive: still ? 'yes' : 'no'
          });
        } else {
          Logger.warn('action/unconfirmed', 'binding target gone', { key: binding.key, path: truncText(binding.path, 80) });
        }
        }
      });
    }

    function onKeyDown(e) {
      if (!e || e.repeat) return;
      if (isEditableTarget(e.target) && !isInPanel(e.target)) {
        if (e.key === 'Escape' || e.code === 'Escape') {
          try { UiPanel.closePanel(); } catch (err) { }
        }
        return;
      }
      if (e.key === 'Escape' || e.code === 'Escape') {
        try { UiPanel.closePanel(); } catch (err2) { }
        return;
      }
      if (runtime.locked) return;
      var cfg = runtime.config;
      var _kbP = (typeof activeProfile === 'function') ? activeProfile() : null;
      var _kbMaster = (_kbP && typeof _kbP.masterEnabled === 'boolean') ? _kbP.masterEnabled : (cfg && cfg.masterEnabled);
      if (!cfg || !_kbMaster) return;
      if (isInPanel(e.target)) return;
      var list = cfg.bindings || [];
      for (var i = 0; i < list.length; i++) {
        if (matchesCombo(list[i].key, e)) {
          try { e.preventDefault(); } catch (err3) { }
          runBinding(list[i]);
          return;
        }
      }
    }

    function onCanvasMouseDownForCapture(ev) {
      if (!runtime.pendingCapture) return;
      var combo = runtime.pendingCapture;
      var ctx = FrameDiscovery.getLogicCtx();
      if (!ctx) {
        Logger.warn('binding/capture', 'capture failed: no ctx', { key: combo });
        runtime.pendingCapture = null;
        refreshCaptureHint();
        return;
      }
      var disc = runtime.discovered;
      var canvasEl = disc ? disc.canvasEl : null;
      if (!canvasEl) return;
      var point = WheelAdapter.convertClientToHitPoint(ev.clientX, ev.clientY, canvasEl, ctx.cc);
      if (!point) {
        Logger.warn('binding/capture', 'capture convert fail', { key: combo });
        return;
      }
      var hitNode = null;
      SceneWalker.walkActiveScene(ctx, function (node) {
        if (WheelAdapter._hitTestNode(node, ctx.cc, point)) hitNode = node;
      });
      if (!hitNode) {
        Logger.warn('binding/capture', 'capture: no node hit', { key: combo });
        return;
      }
      var current = hitNode;
      var buttonNode = null;
      var depth = 0;
      while (current && depth < 32) {
        var hasBtn = false;
        try {
          hasBtn = !!(ctx.cc && ctx.cc.Button && typeof current.getComponent === 'function' && current.getComponent(ctx.cc.Button));
        } catch (e) { hasBtn = false; }
        if (!hasBtn) {
          try { hasBtn = !!(typeof current.getComponent === 'function' && current.getComponent('cc.Button')); } catch (e2) { hasBtn = false; }
        }
        if (hasBtn) { buttonNode = current; break; }
        try { current = current.parent; } catch (e3) { current = null; }
        depth++;
      }
      if (!buttonNode) {
        Logger.warn('binding/capture', 'capture: no Button ancestor', { key: combo, path: truncText(SceneWalker.pathOf(hitNode), 80) });
        return;
      }
      var rel = 0;
      try { rel = SceneWalker.siblingIndex(buttonNode); } catch (e4) { rel = 0; }
      var nm = '';
      try { nm = buttonNode.name || ''; } catch (e5) { nm = ''; }
      var label = '';
      try { label = SceneWalker.labelTextOf(buttonNode, ctx.cc); } catch (e6) { label = ''; }
      var binding = { key: combo, path: SceneWalker.pathOf(buttonNode), name: nm, label: label, rel: rel };
      if (!runtime.config) runtime.config = defaultConfig();
      runtime.config.bindings = runtime.config.bindings || [];
      var replaced = false;
      for (var i = 0; i < runtime.config.bindings.length; i++) {
        if (runtime.config.bindings[i].key === combo) { runtime.config.bindings[i] = binding; replaced = true; break; }
      }
      if (!replaced) runtime.config.bindings.push(binding);
      saveConfig();
      Logger.info('binding/capture', replaced ? 'binding replaced' : 'binding saved', {
        key: combo, path: truncText(binding.path, 80), name: truncText(nm, 80), label: truncText(label, 80), rel: rel
      });
      runtime.pendingCapture = null;
      refreshCaptureHint();
      refreshBindingListUi();
      try { ev.preventDefault(); ev.stopPropagation(); } catch (e7) { }
    }

    function refreshCaptureHint() {
      if (!runtime.panels || !runtime.panels.captureHint) return;
      runtime.panels.captureHint.textContent = runtime.pendingCapture
        ? ('请按下快捷键…' + runtime.pendingCapture)
        : '未在采集';
      runtime.panels.captureHint.style.color = runtime.pendingCapture ? '#d97706' : '';
    }

    function refreshBindingListUi() {
      if (!runtime.panels || !runtime.panels.bindingList) return;
      var list = (runtime.config && runtime.config.bindings) || [];
      if (list.length === 0) {
        runtime.panels.bindingList.innerHTML = '<div class="empty">暂无绑定</div>';
        return;
      }
      var html = '';
      list.forEach(function (b, idx) {
        html += '<div style="display:flex;gap:6px;align-items:center;margin:3px 0;">'
          + '<span style="flex:1;word-break:break-all;">' + escapeHtml(b.key + ' → ' + (b.label || b.name || '未命名功能')) + '</span>'
          + '<button data-del-bind="' + idx + '" style="padding:2px 8px;">删除</button>'
          + '</div>';
      });
      runtime.panels.bindingList.innerHTML = html;
      var btns = runtime.panels.bindingList.querySelectorAll('button[data-del-bind]');
      for (var i = 0; i < btns.length; i++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            var di = Number(btn.getAttribute('data-del-bind'));
            if (!runtime.config || !Array.isArray(runtime.config.bindings)) return;
            var removed = runtime.config.bindings.splice(di, 1)[0];
            saveConfig();
            Logger.info('binding/delete', 'binding deleted', { key: removed ? removed.key : '' });
            refreshBindingListUi();
          });
        })(btns[i]);
      }
    }

    function startCaptureFlow() {
      function onceKey(e) {
        try { window.removeEventListener('keydown', onceKey, true); } catch (err) { }
        if (e.key === 'Escape' || e.code === 'Escape') {
          Logger.debug('binding/capture', 'capture cancelled', {});
          runtime.pendingCapture = null;
          refreshCaptureHint();
          return;
        }
        var combo = formatCombo(e);
        runtime.pendingCapture = combo;
        Logger.info('binding/capture', 'capture key, click canvas', { key: combo });
        try { e.preventDefault(); e.stopPropagation(); } catch (err2) { }
        refreshCaptureHint();
      }
      try { window.addEventListener('keydown', onceKey, true); } catch (e) { return; }
      Logger.info('binding/capture', 'press key combo', {});
      if (runtime.panels && runtime.panels.captureHint) {
        runtime.panels.captureHint.textContent = '请按一个快捷键组合（Esc 取消）…';
      }
    }

    function cancelCapture() {
      runtime.pendingCapture = null;
      refreshCaptureHint();
    }

    function install() {
      if (runtime.keyInstalled || runtime.locked) return;
      try { window.addEventListener('keydown', onKeyDown, true); } catch (e) { return; }
      runtime.keyInstalled = true;
      Logger.debug('key/install', 'key bindings installed', {});
      attachCaptureListener();
    }

    function attachCaptureListener() {
      var disc = runtime.discovered;
      if (!disc || !disc.canvasWin) return;
      try {
        disc.canvasWin.document.addEventListener('mousedown', onCanvasMouseDownForCapture, true);
      } catch (e) { }
      try {
        if (disc.canvasEl && typeof disc.canvasEl.addEventListener === 'function') disc.canvasEl.addEventListener('mousedown', onCanvasMouseDownForCapture, true);
      } catch (e2) { }
    }

    function uninstall() {
      if (!runtime.keyInstalled) return;
      try { window.removeEventListener('keydown', onKeyDown, true); } catch (e) { }
      var disc = runtime.discovered;
      if (disc && disc.canvasWin && disc.canvasWin.document) {
        try { disc.canvasWin.document.removeEventListener('mousedown', onCanvasMouseDownForCapture, true); } catch (e2) { }
      }
      runtime.keyInstalled = false;
      Logger.debug('key/uninstall', 'key bindings removed', {});
    }

    return {
      install: install,
      uninstall: uninstall,
      runBinding: runBinding,
      startCaptureFlow: startCaptureFlow,
      cancelCapture: cancelCapture,
      refreshBindingListUi: refreshBindingListUi,
      refreshCaptureHint: refreshCaptureHint,
      formatCombo: formatCombo,
      matchesCombo: matchesCombo,
      dispatchClickToCanvas: dispatchClickToCanvas
    };
  })();

