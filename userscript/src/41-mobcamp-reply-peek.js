    var SEARCH_BIND_RETRY_MS = 10000;
    function ensureReplyBound() {
      var mm = null;
      try { mm = mobMsgMgr(); } catch (e0) { mm = null; }
      if (!mm) { searchRt.msgs.bindErr = 'no-msg-mgr'; return false; }
      // 「已绑定」= mgrs 里有这台 MsgMgr **且** bindVia 非空：只记 mgrs 不记通道时，
      // 上一次的假绑定会把后面所有重试都短路掉。
      try { if (searchRt.msgs.mgrs.indexOf(mm) >= 0 && searchRt.msgs.bindVia) return true; } catch (e1) { }
      var nowBind = Date.now();
      if (searchRt.msgs.bindVia && (nowBind - (searchRt.msgs.bindAt || 0)) < SEARCH_BIND_RETRY_MS) return true;
      // 绑定失败按窗口节流重试：窗口内不刷日志，窗口一过必须能重绑（不能假绑定成功）。
      if (searchRt.msgs.bindFailAt && (nowBind - searchRt.msgs.bindFailAt) < SEARCH_BIND_RETRY_MS) return false;
      // mgrs 已经堆了 6 台不同 MsgMgr：不再继续累加重试，但也绝不假报「已绑定」——
      // 没真正绑上就是没绑上，返回 false 让调用方把回包按「收不到」处理。
      if ((searchRt.msgs.mgrs || []).length >= 6) return false;
      var kSearch = mobMsgKey('GcMapSearch');
      var kInfo = mobMsgKey('GcMapSearchInfo');
      searchRt.msgs.searchKey = kSearch.key;
      searchRt.msgs.searchKeyVia = kSearch.via;
      searchRt.msgs.infoKey = kInfo.key;
      searchRt.msgs.infoKeyVia = kInfo.via;
      // 回调的返回值就是「认领」：真正消费了回包才返回 true，否则 msg/dispatch 会
      // 一直记 claimedBy:(none)，把「谁在处理这条回包」变得不可追（必须修-3）。
      var cbSearch = function (bytes) {
        try { return handleSearchReply(bytes) === true; } catch (e2) { return false; }
      };
      var cbInfo = function (bytes) {
        try { handleSearchInfoReply(bytes); return true; } catch (e3) { return false; }
      };
      var bound = false;
      var via = '';
      if (typeof kSearch.key === 'number' && typeof kInfo.key === 'number') {
        try {
          // 统一总线：每个 msgKey 只注册一次，营寨与采集共用同一条回包入口。
          // 必须核对 MsgBus.on 的返回值：regMsgHandler 缺失/抛错时它返回 false，
          // 忽略返回值就等于「假绑定成功」（必须修-1）。
          var bS = (MsgBus.on(kSearch.key, 'mobcamp.search', cbSearch) === true);
          var bI = (MsgBus.on(kInfo.key, 'mobcamp.search-info', cbInfo) === true);
          if (bS && bI) { bound = true; via = 'MsgBus'; searchRt.msgs.bindErr = ''; }
          else searchRt.msgs.bindErr = (bS && bI) ? '' : ('msgbus-on-false:' + (bS ? '' : 'search,') + (bI ? '' : 'info'));
        } catch (e4) {
          searchRt.msgs.bindErr = truncText(errMsgOf(e4), 60);
        }
      }
      if (!bound) {
        var nf = mobNotifier();
        if (nf && typeof nf.listen === 'function' && typeof kSearch.key === 'number' && typeof kInfo.key === 'number') {
          try {
            nf.listen('MSG_' + kSearch.key, cbSearch);
            nf.listen('MSG_' + kInfo.key, cbInfo);
            bound = true;
            via = 'notifier-listen';
          } catch (e5) {
            searchRt.msgs.bindErr = truncText(errMsgOf(e5), 60);
          }
        }
      }
      if (bound) {
        try { searchRt.msgs.mgrs.push(mm); } catch (e6) { }
        searchRt.msgs.bindVia = via;
        searchRt.msgs.bindAt = nowBind;
        searchRt.msgs.bindFailAt = 0;
        searchRt.msgs.bindErr = '';
      } else {
        if (!searchRt.msgs.bindErr) searchRt.msgs.bindErr = 'no-reg-entry';
        // 未绑定：清掉「已绑定」的标记（mgrs/bindVia），并记失败时刻用于节流重试；
        // 绑不上就是绑不上，不能留下一条假记录让下一次 ensure 直接 return true。
        searchRt.msgs.mgrs = [];
        searchRt.msgs.bindVia = '';
        searchRt.msgs.bindFailAt = nowBind;
        if (logThrottleOk('mobcp/search-bind-fail', 10000)) {
          Logger.warn(TAGS.searchInfo, 'search reply handlers bind failed', {
            msgKey: kSearch.key, infoMsgKey: kInfo.key, owner: 'mobcamp.search',
            err: searchRt.msgs.bindErr || 'no-reg-entry', retryInMs: SEARCH_BIND_RETRY_MS
          });
        }
      }
      Logger.info(TAGS.searchInfo, 'search reply handlers bind', {
        bound: bound, via: via || 'none', msgMgrVia: 'antiqueExportOf:MsgMgr',
        searchMsgKey: kSearch.key, searchKeyVia: kSearch.via,
        infoMsgKey: kInfo.key, infoKeyVia: kInfo.via,
        err: searchRt.msgs.bindErr || ''
      });
      return bound;
    }

    // 会话停止时摘掉搜索回包处理器：MsgBus 的 handler 列表不会自动清，
    // 反复启停会累积同一 owner 的旧闭包（B5）。
    function unbindSearchReply(reason) {
      try {
        if (typeof MsgBus === 'undefined' || !MsgBus || typeof MsgBus.off !== 'function') return false;
        var ks = mobMsgKey('GcMapSearch').key;
        var ki = mobMsgKey('GcMapSearchInfo').key;
        var o1 = MsgBus.off(ks, 'mobcamp.search') === true;
        var o2 = MsgBus.off(ki, 'mobcamp.search-info') === true;
        // 绑定标记必须与 handler 一起清：ensureReplyBound 以 mgrs / bindVia / bindAt 判「已注册」，
        // 只摘 handler 不清标记，下一次启动就直接 return true —— MsgBus 上再没有 314/316 处理器，
        // 回包全丢（B1）。close 之后这些标记全部回到「未绑定」口径。
        searchRt.msgs.mgrs = [];
        searchRt.msgs.bindVia = '';
        searchRt.msgs.bindAt = 0;
        searchRt.msgs.bindFailAt = 0;
        if (!o1 && !o2) return false;
        Logger.info(TAGS.searchInfo, 'search reply handlers unbound', { reason: String(reason || ''), searchMsgKey: ks, offSearch: o1, offInfo: o2 });
        return true;
      } catch (e0) { return false; }
    }

    // CgMapNodeDetail(335)→GcMapNodeDetail(336)：nodeType 用回包原值（流寇 2 / 营寨 6），不覆盖
    var nodeDetailRt = {
      bound: false, bindVia: '', mgrs: [], at: 0, err: '',
      requests: 0, replies: 0, lastReqAt: 0, lastReplyAt: 0, lastErrLogAt: 0, lastErrLogged: '',
      firstReqAt: 0, maxPerNode: NODE_DETAIL_MAX_REQ_PER_NODE, noReplyReqs: 0,
      lastNodeId: '', lastNodeType: null, lastMetaId: '', lastMetaIds: {}, lastRawKeys: [], lastNodeKeys: [],
      lastKeys: [], lastReqSkipped: '', byKey: {}, byKeyOrder: [], pending: []
    };

    function mobInt64Ctor() {
      var out = { ctor: null, via: 'none' };
      try { var win = logicWinOf(); if (win && typeof win.Int64 === 'function') { out.ctor = win.Int64; out.via = 'logicWin.Int64'; return out; } } catch (e0) { }
      try { if (typeof globalThis !== 'undefined' && typeof globalThis.Int64 === 'function') { out.ctor = globalThis.Int64; out.via = 'globalThis.Int64'; return out; } } catch (e1) { }
      try { var cc = antiqueCc(); if (cc && typeof cc.Int64 === 'function') { out.ctor = cc.Int64; out.via = 'cc.Int64'; return out; } } catch (e2) { }
      try { var ex = antiqueExportOf('Int64'); if (ex && ex.found && typeof ex.value === 'function') { out.ctor = ex.value; out.via = 'export.Int64'; return out; } } catch (e3) { }
      return out;
    }

    function ensureNodeDetailBound() {
      var mm = null;
      try { mm = mobMsgMgr(); } catch (e0) { mm = null; }
      if (!mm) { nodeDetailRt.err = 'no-msg-mgr'; return false; }
      try { if (nodeDetailRt.mgrs.indexOf(mm) >= 0 && nodeDetailRt.bound) return true; } catch (e1) { }
      var now = Date.now();
      if (nodeDetailRt.bound && (now - (nodeDetailRt.at || 0)) < 10000) return true;
      // 同上：mgrs 满了只表示试过很多台 MsgMgr，不表示现在真的绑上了（不假报 true）。
      if ((nodeDetailRt.mgrs || []).length >= 6) return false;
      var k = mobMsgKey('GcMapNodeDetail');
      nodeDetailRt.lastKeys = [k.key];
      if (typeof k.key !== 'number' || !isFinite(k.key)) { nodeDetailRt.err = 'msgkey-missing'; return false; }
      var cb = function (bytes) {
        try { handleNodeDetailReply(bytes); } catch (e2) {
          nodeDetailRt.lastErr = truncText(errMsgOf(e2), 80);
          Logger.warn(TAGS.nodeDetailReply, 'map node detail reply handler error', {
            err: nodeDetailRt.lastErr, pending: (nodeDetailRt.pending || []).length, cameraMoved: false
          });
        }
      };
      var bound = false;
      var via = '';
      if (typeof mm.regMsgHandler === 'function') {
        try { mm.regMsgHandler(k.key, cb, null); bound = true; via = 'msgMgr.regMsgHandler'; } catch (e3) {
          nodeDetailRt.err = truncText(errMsgOf(e3), 60);
        }
      }
      if (!bound) {
        var nf = mobNotifier();
        if (nf && typeof nf.listen === 'function') {
          try { nf.listen('MSG_' + k.key, cb); bound = true; via = 'notifier-listen'; } catch (e4) {
            nodeDetailRt.err = truncText(errMsgOf(e4), 60);
          }
        }
      }
      if (bound) {
        try { nodeDetailRt.mgrs.push(mm); } catch (e5) { }
        nodeDetailRt.bound = true;
        nodeDetailRt.bindVia = via;
        nodeDetailRt.at = now;
        nodeDetailRt.err = '';
      } else if (!nodeDetailRt.err) nodeDetailRt.err = 'no-reg-entry';
      Logger.info(TAGS.nodeDetailRequest, 'map node detail handler bind', {
        bound: bound, via: via || 'none', msgMgrVia: 'antiqueExportOf:MsgMgr',
        replyMsgKey: k.key, replyKeyVia: k.via, err: nodeDetailRt.err || ''
      });
      return bound;
    }

    function nodeDetailCacheTrim() {
      var order = nodeDetailRt.byKeyOrder || [];
      while (order.length > NODE_DETAIL_CACHE_MAX) {
        var drop = order.shift();
        try { delete nodeDetailRt.byKey[drop]; } catch (e0) { }
      }
      nodeDetailRt.byKeyOrder = order;
    }

    function nodeDetailClearCache(reason) {
      nodeDetailRt.byKey = {};
      nodeDetailRt.byKeyOrder = [];
      nodeDetailRt.pending = [];
      nodeDetailRt.lastNodeId = '';
      nodeDetailRt.lastMetaId = '';
      nodeDetailRt.lastMetaIds = {};
      nodeDetailRt.lastRawKeys = [];
      nodeDetailRt.lastNodeKeys = [];
      nodeDetailRt.firstReqAt = 0;
      Logger.debug(TAGS.nodeDetailRequest, 'map node detail cache cleared', {
        reason: String(reason || ''), requests: nodeDetailRt.requests, replies: nodeDetailRt.replies
      });
    }

    function requestNodeDetail(kind, row, reason) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var now = Date.now();
      var out = {
        ok: false, skipped: '', err: '', nodeIdMask: '', nodeType: null,
        msgKey: null, keyVia: '', int64Via: '', requests: nodeDetailRt.requests,
        requestsForNode: 0, exhausted: false
      };
      var nodeId = String((row && row.nodeId) ? row.nodeId : '');
      out.nodeIdMask = maskIdOf(nodeId);
      var nodeType = null;
      try { if (row && row.nodeType !== null && row.nodeType !== undefined) nodeType = topNumOf(row.nodeType); } catch (eNt) { nodeType = null; }
      out.nodeType = nodeType;
      function skipLog(reason2, extra) {
        out.skipped = reason2;
        nodeDetailRt.lastReqSkipped = reason2;
        var structural = (reason2.indexOf('throttle') !== 0);
        if (structural) {
          if (nodeDetailRt.lastErrLogged === reason2 && (now - nodeDetailRt.lastErrLogAt) < NODE_DETAIL_ERR_LOG_MS) return;
          nodeDetailRt.lastErrLogged = reason2;
          nodeDetailRt.lastErrLogAt = now;
        }
        var f = {
          kind: k, reason: String(reason || ''), sent: false, skipped: reason2,
          nodeId: out.nodeIdMask, nodeType: nodeType, requests: nodeDetailRt.requests,
          replies: nodeDetailRt.replies, cameraMoved: false
        };
        if (extra && typeof extra === 'object') Object.keys(extra).forEach(function (x) { f[x] = extra[x]; });
        if (structural) Logger.info(TAGS.nodeDetailRequest, KIND_LABEL[k] + ' node detail request skipped: ' + reason2, f);
        else Logger.debug(TAGS.nodeDetailRequest, KIND_LABEL[k] + ' node detail request skipped: ' + reason2, f);
      }
      if (nodeId === '') { skipLog('no-node-id'); return out; }
      if (nodeType === null) { skipLog('no-node-type'); return out; }
      var ent = nodeDetailRt.byKey[nodeId] || null;
      out.requestsForNode = (ent && ent.requests) ? ent.requests : 0;
      out.exhausted = !!(ent && ent.exhausted);
      if (ent && ent.ok) { skipLog('already-have', { cachedMetaId: ent.metaId || '' }); return out; }
      if (ent && (ent.requests || 0) >= NODE_DETAIL_MAX_REQ_PER_NODE) {
        ent.exhausted = true;
        skipLog('max-requests', {
          requestsForNode: ent.requests || 0, maxPerNode: NODE_DETAIL_MAX_REQ_PER_NODE,
          firstReqAt: ent.firstReqAt || 0, noReply: !ent.ok
        });
        return out;
      }
      if (ent && (now - (ent.lastReqAt || 0)) < NODE_DETAIL_RETRY_MS) { skipLog('throttle-node', { gapMs: now - (ent.lastReqAt || 0), throttleMs: NODE_DETAIL_RETRY_MS }); return out; }
      if ((now - (nodeDetailRt.lastReqAt || 0)) < NODE_DETAIL_MIN_GAP_MS) { skipLog('throttle-global', { gapMs: now - (nodeDetailRt.lastReqAt || 0), throttleMs: NODE_DETAIL_MIN_GAP_MS }); return out; }
      var sg = mobSg();
      var cls = sg ? sg.CgMapNodeDetail : null;
      if (!cls) { skipLog('no-sg-class', { sgVia: mobSg._via || '' }); return out; }
      var i64 = mobInt64Ctor();
      out.int64Via = i64.via;
      if (!i64.ctor) { skipLog('no-int64-ctor'); return out; }
      var bound = false;
      try { bound = ensureNodeDetailBound(); } catch (eB) { bound = false; }
      var pkt = null;
      try { pkt = new cls(); } catch (e0) { pkt = null; }
      if (!pkt) { skipLog('ctor-failed'); return out; }
      try {
        pkt.nodeType = nodeType;
        pkt.nodeId = int64ArgOfTop(nodeId).arg;
      } catch (eFill) {
        skipLog('fill-failed', { err: truncText(errMsgOf(eFill), 60) });
        return out;
      }
      var send = mobSendPacket(pkt, 'CgMapNodeDetail');
      out.ok = !!send.ok;
      out.err = send.err || '';
      out.msgKey = send.key;
      out.keyVia = send.via;
      if (!send.ok) { skipLog(send.skipped || 'send-failed', { msgKey: send.key, keyVia: send.via, err: send.err || '' }); return out; }
      nodeDetailRt.requests++;
      nodeDetailRt.lastReqAt = now;
      if (!nodeDetailRt.firstReqAt) nodeDetailRt.firstReqAt = now;
      nodeDetailRt.lastReqSkipped = '';
      nodeDetailRt.pending.push({ nodeId: nodeId, nodeType: nodeType, kind: k, at: now, seq: nodeDetailRt.requests });
      if (nodeDetailRt.pending.length > NODE_DETAIL_PENDING_MAX) nodeDetailRt.pending = nodeDetailRt.pending.slice(-NODE_DETAIL_PENDING_MAX);
      if (!ent) {
        ent = { nodeId: nodeId, at: now, firstReqAt: now, lastReqAt: now, requests: 0, exhausted: false, replies: 0, ok: false, metaId: '', metaIdVia: '', metaIds: {}, rawKeys: [], x: null, y: null, nodeType: nodeType };
        nodeDetailRt.byKey[nodeId] = ent;
        nodeDetailRt.byKeyOrder.push(nodeId);
        nodeDetailCacheTrim();
      } else {
        ent.lastReqAt = now;
        if (!ent.at) ent.at = now;
        if (!ent.firstReqAt) ent.firstReqAt = now;
      }
      ent.requests = (ent.requests || 0) + 1;
      if (ent.requests >= NODE_DETAIL_MAX_REQ_PER_NODE) ent.exhausted = true;
      out.requestsForNode = ent.requests;
      out.exhausted = !!ent.exhausted;
      Logger.info(TAGS.nodeDetailRequest, KIND_LABEL[k] + ' node detail request (CgMapNodeDetail)', {
        kind: k, reason: String(reason || ''), sent: true,
        nodeId: out.nodeIdMask, nodeType: nodeType, requests: nodeDetailRt.requests,
        requestsForNode: ent.requests, maxPerNode: NODE_DETAIL_MAX_REQ_PER_NODE,
        exhausted: !!ent.exhausted, firstReqAt: ent.firstReqAt || 0,
        msgKey: send.key, keyVia: send.via, int64Via: out.int64Via,
        packetKeys: safeKeysOf(pkt), replyBound: bound, bindVia: nodeDetailRt.bindVia || '',
        pending: (nodeDetailRt.pending || []).length, cameraMoved: false, sendEnabled: true,
        blocking: false
      });
      return out;
    }

    function nodeDetailMetaIdsOf(node, kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var out = { metaIds: {}, primary: '', primaryVia: '' };
      if (!node || typeof node !== 'object') return out;
      function addAs(name, obj) {
        if (!obj || typeof obj !== 'object') return;
        var p = textFrom([obj], ['metaId', 'npcMetaId', 'linkMetaId', 'bossMetaId', 'monsterMetaId']);
        if (p.value) out.metaIds[name + '.' + p.key] = p.value;
      }
      ['npc', 'bossInfo', 'tacticalInfo', 'city', 'armyInfo', 'npcMeta', 'monsterInfo', 'serverData'].forEach(function (name) {
        addAs(name, safeFieldOf(node, name));
      });
      var keys = [];
      try { keys = Object.keys(node).slice(0, 24); } catch (e0) { keys = []; }
      keys.forEach(function (key) {
        var v = safeFieldOf(node, key);
        if (!v || typeof v !== 'object' || Array.isArray(v)) return;
        var p = textFrom([v], ['metaId']);
        if (p.value && !out.metaIds[key + '.metaId']) out.metaIds[key + '.metaId'] = p.value;
      });
      var top = textFrom([node], ['metaId']);
      if (top.value) out.metaIds['node.metaId'] = top.value;
      var pick = nodeDetailPickMetaId(out.metaIds, k);
      out.primary = pick.metaId;
      out.primaryVia = pick.via;
      return out;
    }

    function nodeDetailPickMetaId(metaIds, kind) {
      var out = { metaId: '', via: '' };
      if (!metaIds || typeof metaIds !== 'object') return out;
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var order = (k === 'camp')
        ? ['bossInfo.metaId', 'npc.metaId', 'tacticalInfo.metaId', 'city.metaId', 'armyInfo.metaId']
        : ['npc.metaId', 'bossInfo.metaId', 'tacticalInfo.metaId', 'city.metaId', 'armyInfo.metaId'];
      for (var i = 0; i < order.length && out.metaId === ''; i++) {
        if (metaIds[order[i]]) { out.metaId = metaIds[order[i]]; out.via = order[i]; }
      }
      if (out.metaId === '') {
        var ks = [];
        try { ks = Object.keys(metaIds); } catch (e0) { ks = []; }
        for (var j = 0; j < ks.length && out.metaId === ''; j++) {
          if (metaIds[ks[j]]) { out.metaId = metaIds[ks[j]]; out.via = ks[j]; }
        }
      }
      return out;
    }

    function nodeDetailNodeOf(node) {
      var out = { nodeId: '', nodeType: null, x: null, y: null };
      if (!node || typeof node !== 'object') return out;
      var rawId = safeFieldOf(node, 'nodeId');
      if (rawId && typeof rawId === 'object') {
        var inner = safeFieldOf(rawId, 'nodeId');
        if (inner !== undefined && inner !== null) {
          var nn = topNumOf(inner);
          out.nodeId = (nn !== null) ? String(nn) : String(inner);
        }
        out.nodeType = topNumOf(safeFieldOf(rawId, 'nodeType'));
      } else if (rawId !== undefined && rawId !== null) {
        var n2 = topNumOf(rawId);
        out.nodeId = (n2 !== null) ? String(n2) : String(rawId);
      }
      if (out.nodeId === '') {
        var idP = textFrom([node], ['id', 'uid']);
        if (idP.value) out.nodeId = idP.value;
      }
      if (out.nodeType === null) out.nodeType = topNumOf(safeFieldOf(node, 'nodeType'));
      out.x = topNumOf(safeFieldOf(node, 'x'));
      out.y = topNumOf(safeFieldOf(node, 'y'));
      return out;
    }

    function nodeDetailNodesOf(msg) {
      var out = [];
      if (!msg || typeof msg !== 'object') return out;
      var info = safeFieldOf(msg, 'detailInfo');
      if (info === undefined || info === null) info = safeFieldOf(msg, 'detailInfolList');
      if (info === undefined || info === null) return out;
      if (Array.isArray(info)) {
        info.forEach(function (it) { if (it && typeof it === 'object') out.push(it); });
        return out;
      }
      if (isMapLike(info)) {
        try { info.forEach(function (v) { if (v && typeof v === 'object') out.push(v); }); } catch (e0) { }
        if (out.length > 0) return out;
      }
      if (typeof info.length === 'number') {
        for (var i = 0; i < info.length; i++) {
          var it2 = safeFieldOf(info, String(i));
          if (it2 === undefined) it2 = safeFieldOf(info, i);
          if (it2 && typeof it2 === 'object') out.push(it2);
        }
        if (out.length > 0) return out;
      }
      if (typeof info === 'object') out.push(info);
      return out;
    }

    function handleNodeDetailReply(bytes) {
      var now = Date.now();
      var res = mobUnpack(bytes, 'GcMapNodeDetail');
      var msg = res.ok ? res.msg : null;
      nodeDetailRt.replies++;
      nodeDetailRt.lastReplyAt = now;
      nodeDetailRt.lastRawKeys = rawKeysOf(msg);
      nodeDetailRt.lastErr = res.err || '';
      var pend = (nodeDetailRt.pending || []).length > 0 ? nodeDetailRt.pending.shift() : null;
      var nodes = nodeDetailNodesOf(msg);
      var picked = null;
      var pickedVia = '';
      if (nodes.length > 0) {
        if (pend && pend.nodeId) {
          for (var i = 0; i < nodes.length; i++) {
            var nid = nodeDetailNodeOf(nodes[i]).nodeId;
            if (nid !== '' && nid === pend.nodeId) { picked = nodes[i]; pickedVia = 'pending-nodeId-match'; break; }
          }
        }
        if (!picked) { picked = nodes[0]; pickedVia = pend ? 'first-fallback' : 'first-orphan'; }
      }
      var ids = nodeDetailNodeOf(picked);
      var kindOfReply = pend ? pend.kind : '';
      var metaRes = nodeDetailMetaIdsOf(picked, kindOfReply);
      var key = (ids.nodeId !== '') ? ids.nodeId : (pend ? pend.nodeId : '');
      if (key !== '') {
        var ent = nodeDetailRt.byKey[key] || { nodeId: key, at: now, firstReqAt: 0, lastReqAt: 0, requests: 0, exhausted: false, replies: 0, ok: false, metaId: '', metaIdVia: '', metaIds: {}, rawKeys: [], x: null, y: null, nodeType: null };
        if (!ent.at) ent.at = now;
        ent.replies = (ent.replies || 0) + 1;
        ent.lastReplyAt = now;
        ent.ok = !!picked;
        ent.metaIds = metaRes.metaIds;
        ent.metaId = metaRes.primary;
        ent.metaIdVia = metaRes.primaryVia;
        ent.rawKeys = picked ? rawKeysOf(picked) : [];
        ent.x = ids.x;
        ent.y = ids.y;
        ent.nodeType = (ids.nodeType !== null) ? ids.nodeType : (pend ? pend.nodeType : null);
        ent.err = res.err || '';
        var existed = !!nodeDetailRt.byKey[key];
        nodeDetailRt.byKey[key] = ent;
        if (!existed) { nodeDetailRt.byKeyOrder.push(key); nodeDetailCacheTrim(); }
        nodeDetailRt.lastNodeId = maskIdOf(key);
      }
      nodeDetailRt.lastMetaId = metaRes.primary;
      nodeDetailRt.lastMetaIds = metaRes.metaIds;
      nodeDetailRt.lastNodeType = ids.nodeType !== null ? ids.nodeType : (pend ? pend.nodeType : null);
      nodeDetailRt.lastNodeKeys = picked ? rawKeysOf(picked) : [];
      Logger.info(TAGS.nodeDetailReply, (kindOfReply ? KIND_LABEL[kindOfReply] : 'mobcp') + ' node detail reply', {
        kind: kindOfReply, nodeId: maskIdOf(key), nodeType: nodeDetailRt.lastNodeType,
        parsed: !!msg, nodeCount: nodes.length, pickedVia: pickedVia,
        metaId: metaRes.primary, metaIdVia: metaRes.primaryVia, metaIds: metaRes.metaIds,
        detailX: ids.x, detailY: ids.y,
        replyKeys: nodeDetailRt.lastRawKeys, nodeKeys: nodeDetailRt.lastNodeKeys,
        nodeSample: picked ? rawSampleOf(picked) : null,
        unpackVia: res.via || '', unpackErr: res.err || '',
        class: ctorNameOf(msg), requests: nodeDetailRt.requests, replies: nodeDetailRt.replies,
        requestsForNode: (ent && ent.requests) ? ent.requests : 0,
        firstReqAt: (ent && ent.firstReqAt) ? ent.firstReqAt : 0,
        pending: (nodeDetailRt.pending || []).length, cameraMoved: false
      });
      try {
        if (kindOfReply) {
          var rtA = attackRt[kindOfReply];
          if (rtA && (rtA.lastWaitReason === 'node-detail-pending' || rtA.lastWaitReason === 'time-meta-missing' ||
            rtA.lastWaitReason === 'stamina-cost-unknown' || rtA.lastWaitReason === 'stamina-unknown')) rtA.nextAttemptAt = 0;
          var atkCfg = cfgOf(kindOfReply);
          if (atkCfg && atkCfg.cfg && sessions[kindOfReply] && sessions[kindOfReply].running) {
            tryAttack(kindOfReply, 'node-detail');
          }
        }
      } catch (eAtk) { warnSwallowed('41-mobcamp-reply-peek/handleNodeDetailReply', eAtk); }
      notifyPanel();
    }

    function nodeDetailFor(kind, row, opts) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var o = (opts && typeof opts === 'object') ? opts : {};
      var now = Date.now();
      var out = {
        nodeIdMask: '', metaId: '', metaIdVia: '', metaIds: {}, rawKeys: [], x: null, y: null,
        replied: false, pending: false, requested: false, skipped: '', err: '',
        unavailable: '', allowFallback: false,
        noReply: false, requestsForNode: 0, exhausted: false, firstReqAt: 0
      };
      var nodeId = String((row && row.nodeId) ? row.nodeId : '');
      out.nodeIdMask = maskIdOf(nodeId);
      if (nodeId === '') { out.unavailable = 'no-node-id'; out.allowFallback = true; return out; }
      var ent = nodeDetailRt.byKey[nodeId] || null;
      out.firstReqAt = (ent && ent.firstReqAt) ? ent.firstReqAt : 0;
      out.requestsForNode = (ent && ent.requests) ? ent.requests : 0;
      out.exhausted = !!(ent && ent.exhausted);
      if (ent && ent.ok) {
        out.replied = true;
        out.metaIds = ent.metaIds || {};
        out.rawKeys = ent.rawKeys || [];
        out.x = (typeof ent.x === 'number') ? ent.x : null;
        out.y = (typeof ent.y === 'number') ? ent.y : null;
        out.metaId = ent.metaId || '';
        out.metaIdVia = ent.metaIdVia || '';
        var pick2 = nodeDetailPickMetaId(out.metaIds, k);
        if (pick2.metaId !== '') { out.metaId = pick2.metaId; out.metaIdVia = pick2.via; }
        out.pending = false;
        return out;
      }
      if (o.send !== true) {
        out.skipped = 'read-only';
        out.pending = false;
        out.allowFallback = true;
        out.unavailable = ent ? 'no-reply' : 'not-requested';
        out.noReply = !!ent;
        return out;
      }
      var req = requestNodeDetail(k, row, o.reason || 'node-detail');
      out.requested = !!req.ok;
      out.skipped = req.skipped || '';
      out.err = req.err || '';
      out.requestsForNode = (req.requestsForNode !== undefined) ? req.requestsForNode : out.requestsForNode;
      out.exhausted = !!req.exhausted;
      out.pending = false;
      out.allowFallback = true;
      var hadReq = out.requestsForNode > 0;
      if (req.ok) {
        out.unavailable = 'no-reply-yet';
        out.noReply = true;
        nodeDetailRt.noReplyReqs++;
      } else if (out.exhausted || req.skipped === 'max-requests') {
        out.unavailable = 'no-reply';
        out.noReply = true;
      } else if (req.skipped === 'no-int64-ctor' || req.skipped === 'no-sg-class' || req.skipped === 'no-msg-mgr' ||
        req.skipped === 'msgkey-missing' || req.skipped === 'no-node-type' || req.skipped === 'ctor-failed' ||
        req.skipped === 'fill-failed') {
        out.unavailable = req.skipped;
        out.noReply = hadReq;
      } else {
        out.unavailable = req.skipped || 'request-skipped';
        out.noReply = hadReq;
      }
      return out;
    }

    function nodeDetailStateOf() {
      var keys = [];
      try { keys = Object.keys(nodeDetailRt.byKey || {}); } catch (e0) { keys = []; }
      var sample = null;
      var noReplyNodes = 0;
      var exhaustedNodes = 0;
      for (var ki = 0; ki < keys.length; ki++) {
        var eK = nodeDetailRt.byKey[keys[ki]];
        if (!eK) continue;
        if (!eK.ok) noReplyNodes++;
        if (eK.exhausted) exhaustedNodes++;
      }
      if (keys.length > 0) {
        var ent = nodeDetailRt.byKey[keys[0]];
        if (ent) {
          sample = {
            nodeId: maskIdOf(ent.nodeId || ''), nodeType: ent.nodeType,
            ok: !!ent.ok, metaId: ent.metaId || '', metaIdVia: ent.metaIdVia || '',
            metaIds: ent.metaIds || {}, rawKeys: (ent.rawKeys || []).slice(0, 8),
            x: ent.x, y: ent.y, replies: ent.replies || 0, err: ent.err || '',
            requests: ent.requests || 0, firstReqAt: ent.firstReqAt || 0,
            lastReqAt: ent.lastReqAt || 0, exhausted: !!ent.exhausted,
            noReply: !ent.ok
          };
        }
      }
      return {
        bound: !!nodeDetailRt.bound, bindVia: nodeDetailRt.bindVia || '', err: nodeDetailRt.err || '',
        requests: nodeDetailRt.requests, replies: nodeDetailRt.replies,
        noReply: !!(nodeDetailRt.requests > 0 && nodeDetailRt.replies === 0),
        noReplyReqs: nodeDetailRt.noReplyReqs || 0,
        noReplyNodes: noReplyNodes, exhaustedNodes: exhaustedNodes,
        maxPerNode: nodeDetailRt.maxPerNode || NODE_DETAIL_MAX_REQ_PER_NODE,
        firstReqAt: nodeDetailRt.firstReqAt || 0,
        fallbackMsRef: NODE_DETAIL_FALLBACK_MS,
        blocking: false,
        lastReqAt: nodeDetailRt.lastReqAt, lastReplyAt: nodeDetailRt.lastReplyAt,
        lastNodeId: nodeDetailRt.lastNodeId, lastNodeType: nodeDetailRt.lastNodeType,
        lastMetaId: nodeDetailRt.lastMetaId || '', lastMetaIds: nodeDetailRt.lastMetaIds || {},
        lastRawKeys: (nodeDetailRt.lastRawKeys || []).slice(0, RAW_KEY_MAX),
        lastNodeKeys: (nodeDetailRt.lastNodeKeys || []).slice(0, RAW_KEY_MAX),
        lastKeys: nodeDetailRt.lastKeys || [],
        lastErr: nodeDetailRt.lastErr || '', lastSkipped: nodeDetailRt.lastReqSkipped || '',
        cached: keys.length, pending: (nodeDetailRt.pending || []).length,
        sample: sample
      };
    }

    // 回包没有请求 id，无法从包内容反查是哪次请求的响应；归属只能靠「谁发的 + 何时发的」。
    // pending 条目记 owner 与发出时间，请求方放弃（超时/停止）时条目移入 abandoned 墓碑：
    // 它的迟到回包必须丢弃，绝不能顺延给下一条请求（日志里就是这样把采集回包算成营寨回包的）。
    // 一键采集自己在 searchTimeoutMs 后放弃，pending 的窗口必须与它一致，否则迟到的回包
    // 会在它放弃之后仍然占着队首、被下一条请求认领。
    function quickPendingTtlMs() {
      var ms = 0;
      try { ms = Number((runtime.config.quickGather || {}).searchTimeoutMs) || 0; } catch (eCfg) { ms = 0; }
      if (!isFinite(ms) || ms <= 0) ms = 5000;
      // 留一点余量给回包在途与调度抖动，超过就一定是迟到回包。
      return Math.max(1000, ms) + 2000;
    }

    function pendingAliveOf(p, now) {
      var ttl = (p && typeof p.ttlMs === 'number' && p.ttlMs > 0) ? p.ttlMs : SEARCH_PENDING_TTL_MS;
      return (now - (p.at || 0)) <= ttl;
    }

    // 每个 owner 一条通道的限流间隔：一键采集用配置里的 searchGapMs，营寨/流寇用默认。
    function searchGapMsOf(owner) {
      if (String(owner || '') !== 'quick') return SEARCH_MIN_GAP_MS;
      var ms = 0;
      try { ms = Number((runtime.config.quickGather || {}).searchGapMs) || 0; } catch (eGap) { ms = 0; }
      if (!isFinite(ms) || ms < 0) ms = 0;
      return ms > 0 ? ms : 1500;
    }

    function tombOf(p, owner, why) {
      return { seq: p.seq, kind: p.kind, owner: owner, level: p.level, type: p.type, id: p.id, at: p.at, why: String(why || '') };
    }
    function tombPush(t) {
      searchRt.abandoned = (searchRt.abandoned || []).concat([t]).slice(-8);
    }
    // 一次性丢弃：同一个 seq 既会因 TTL 过期入墓碑、又会因迟到回包命中墓碑，
    // 两处各记一次就是重复计数（B4）。所有丢弃都走这里，按 seq 只记账一次并统一留痕。
    function discardOnce(entry, reason, extra) {
      var sq = entry ? String(entry.seq || 0) : '0';
      searchRt.discarded = searchRt.discarded || {};
      if (searchRt.discarded[sq]) return false;
      searchRt.discarded[sq] = 1;
      var keys = Object.keys(searchRt.discarded);
      if (keys.length > 32) keys.slice(0, keys.length - 32).forEach(function (k) { delete searchRt.discarded[k]; });
      searchRt.expired = (searchRt.expired || 0) + 1;
      var f = { owner: entry ? (entry.owner || '') : '', seq: entry ? (entry.seq || 0) : 0, kind: entry ? (entry.kind || '') : '', reason: String(reason || ''), discarded: searchRt.expired };
      if (extra && typeof extra === 'object') Object.keys(extra).forEach(function (k) { f[k] = extra[k]; });
      Logger.info(TAGS.searchInfo, 'search request dropped (once per seq)', f);
      return true;
    }
    // 回包没有请求 id，但 nodeId.nodeType 能指出是谁的：流寇 2 / 营寨 6 / 资源(NEW_RES) 一键采集。
    // 识别不出来就返回空串，由调用方退回 FIFO 并记 ownerAmbiguous。
    function nodeTypeOfReply(msg) {
      if (!msg) return null;
      try {
        var rawId = safeFieldOf(msg, 'nodeId');
        if (!rawId) return null;
        if (typeof rawId !== 'object') return topNumOf(safeFieldOf(msg, 'nodeType'));
        var nt = safeFieldOf(rawId, 'nodeType');
        return (nt === undefined) ? null : topNumOf(nt);
      } catch (eNt) { return null; }
    }
    // 官方 PsMapNodeType.NEW_RES = 15：枚举读不到时用它兜底（固定协议值，不是猜的数据）。
    var NEW_RES_NODE_TYPE_FALLBACK = 15;
    function newNodeResNodeType() {
      var v = null;
      try { v = topNumOf(mobSg().PsMapNodeType.NEW_RES); } catch (e0) { v = null; }
      return (v === null) ? NEW_RES_NODE_TYPE_FALLBACK : v;
    }
    function ownerOfReplyNodeType(nodeType) {
      var nt = (typeof nodeType === 'number' && isFinite(nodeType)) ? nodeType : null;
      if (nt === null) return '';
      if (nt === 2) return 'mob';
      if (nt === 6) return 'camp';
      return (nt === newNodeResNodeType()) ? 'quick' : '';
    }
    // 回包归属核验（阻塞-1）：一键采集的搜索回包必须能核验为「归 quick」——
    // nodeType 判得出是 NEW_RES；给了 seq 时该 seq 在途/墓碑里也必须是 quick 的请求。
    // 两个入口（MsgBus 回包路径与 Notifier 事件路径）共用这一条规则。
    function quickReplyOwnerOk(msg, seqOpt) {
      var nt = nodeTypeOfReply(msg);
      var owner = ownerOfReplyNodeType(nt);
      if (owner !== 'quick') {
        return {
          ok: false, owner: owner, nodeType: nt, expectNodeType: newNodeResNodeType(),
          why: (nt === null) ? 'nodeType-unreadable' : (owner === '' ? 'nodeType-unmapped' : 'owner-' + owner)
        };
      }
      var sq = (typeof seqOpt === 'number' && isFinite(seqOpt) && seqOpt > 0) ? seqOpt : null;
      if (sq !== null) {
        var hit = false;
        (searchRt.pending || []).forEach(function (p) {
          if (p && p.seq === sq && String(p.owner || 'mob') === 'quick') hit = true;
        });
        (searchRt.abandoned || []).forEach(function (t) {
          if (t && t.seq === sq && String(t.owner || '') === 'quick') hit = true;
        });
        if (!hit) return { ok: false, owner: owner, nodeType: nt, expectNodeType: newNodeResNodeType(), why: 'seq-not-quick', seq: sq };
      }
      return { ok: true, owner: owner, nodeType: nt, expectNodeType: newNodeResNodeType(), why: '' };
    }
    function attributePending(nodeType) {
      var now = Date.now();
      var ntReadable = (typeof nodeType === 'number' && isFinite(nodeType));
      // 先按回包 nodeType 求 wantOwner：墓碑能不能消费也是看它（阻塞-2）。
      var wantOwner = ownerOfReplyNodeType(nodeType);
      // 清掉过期墓碑，TTL 内的留着。
      var tomb = [];
      (searchRt.abandoned || []).forEach(function (tb) {
        if (tb && pendingAliveOf(tb, now)) tomb.push(tb); else discardOnce(tb, 'tombstone-expired');
      });
      searchRt.abandoned = tomb;
      // 只消费与回包相容的墓碑：同 owner 的墓碑这条回包才可能是「被放弃那条」的迟到回包。
      // 不相容（别的 owner）的墓碑必须留着，不能「来一条消耗一条」把回包吞掉。
      // wantOwner 判不出时沿用旧语义：按最早的墓碑丢弃。
      if (tomb.length > 0) {
        var hitIdx = -1;
        if (wantOwner === '') hitIdx = 0;
        else {
          for (var ti = 0; ti < tomb.length; ti++) {
            if (String(tomb[ti].owner || '') === wantOwner) { hitIdx = ti; break; }
          }
        }
        if (hitIdx >= 0) {
          var goneT = tomb.splice(hitIdx, 1)[0];
          searchRt.abandoned = tomb;
          // 命中的墓碑就是这条回包的归属：丢弃只记一次（TTL 过期时已经记过就不再记）。
          discardOnce(goneT, goneT.why || 'abandoned', { hit: 'tombstone' });
          return { seq: goneT.seq, kind: goneT.kind, owner: goneT.owner, level: goneT.level, type: goneT.type, id: goneT.id, at: goneT.at, quick: goneT.owner === 'quick', abandoned: true };
        }
        searchRt.tombstoneSkipped = (searchRt.tombstoneSkipped || 0) + 1;
      }
      // TTL 过期与主动放弃同义：迟到回包一样必须丢弃，所以移进墓碑而不是删掉。
      var kept = [];
      (searchRt.pending || []).forEach(function (p) {
        if (!p) return;
        if (pendingAliveOf(p, now)) { kept.push(p); return; }
        tombPush(tombOf(p, p.owner || 'mob', 'ttl-expired'));
        discardOnce(p, 'ttl-expired', { ttlMs: p.ttlMs || SEARCH_PENDING_TTL_MS });
      });
      searchRt.pending = kept;
      if (kept.length === 0) return null;
      // nodeType 读得到但不是我们三种（2 流寇 / 6 营寨 / NEW_RES 采集）：
      // 这不是我们的搜索回包，按孤儿丢弃，绝不摘任何 pending（必须修-2）。
      if (ntReadable && wantOwner === '') {
        searchRt.ownerUnmapped = (searchRt.ownerUnmapped || 0) + 1;
        searchRt.lastOrphanReason = 'nodeType-unmapped:' + String(nodeType);
        searchRt.orphanReplies++;
        return { dropped: true, orphan: true, reason: 'nodeType-unmapped', nodeType: nodeType, owner: '', seq: 0 };
      }
      if (wantOwner) {
        // owner 匹配 + 发送时间窗：只在同一 owner 里取最早的那条，后发的 owner 不会抢先进回包。
        for (var mi = 0; mi < searchRt.pending.length; mi++) {
          if ((searchRt.pending[mi].owner || 'mob') === wantOwner) {
            searchRt.ownerMatched = (searchRt.ownerMatched || 0) + 1;
            return searchRt.pending.splice(mi, 1)[0];
          }
        }
        // 回包指向的 owner 没有在途请求：当成孤儿回包，绝不能交给别的 owner。
        searchRt.ownerMismatch = (searchRt.ownerMismatch || 0) + 1;
        return null;
      }
      searchRt.ownerAmbiguous = (searchRt.ownerAmbiguous || 0) + 1;
      // nodeType 完全读不到才保留 FIFO：回包顺序与服务端处理顺序一致。
      return searchRt.pending.shift();
    }

    // 请求方放弃时摘掉自己的 pending（留墓碑），避免空等把队列占满。
    function releaseSearchPendingOf(owner, seqOpt) {
      var own = String(owner || '');
      var list = searchRt.pending || [];
      var kept = [];
      var moved = null;
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (!p) continue;
        var sameOwner = (p.owner || 'mob') === own;
        var sameSeq = (seqOpt === undefined || seqOpt === null || p.seq === seqOpt);
        if (!moved && sameOwner && sameSeq) { moved = p; continue; }
        kept.push(p);
      }
      searchRt.pending = kept;
      if (!moved) return false;
      tombPush(tombOf(moved, own, 'released'));
      Logger.info(TAGS.searchInfo, 'search request released by owner (tombstoned)', {
        owner: own, seq: moved.seq || 0, kind: moved.kind || '', pendingCount: kept.length
      });
      return true;
    }

    function handleSearchInfoReply(bytes) {
      var res = mobUnpack(bytes, 'GcMapSearchInfo');
      var msg = res.ok ? res.msg : null;
      var npcLimit = msg ? topNumOf(safeFieldOf(msg, 'npcLevelLimit')) : null;
      var npcAttack = msg ? topNumOf(safeFieldOf(msg, 'npcCanAttackLevel')) : null;
      searchRt.infoReplies++;
      searchRt.limitAt = Date.now();
      searchRt.infoKeys = rawKeysOf(msg);
      searchRt.infoSample = msg ? rawSampleOf(msg) : null;
      searchRt.infoClass = ctorNameOf(msg);
      searchRt.infoErr = res.err || '';
      if (npcLimit !== null) searchRt.npcLevelLimit = npcLimit;
      if (npcAttack !== null) searchRt.npcCanAttackLevel = npcAttack;
      var limit = null;
      var via = '';
      if (searchRt.npcLevelLimit !== null && searchRt.npcCanAttackLevel !== null) {
        limit = Math.min(searchRt.npcLevelLimit, searchRt.npcCanAttackLevel);
        via = 'min(npcLevelLimit,npcCanAttackLevel)';
      } else if (searchRt.npcLevelLimit !== null) {
        limit = searchRt.npcLevelLimit;
        via = 'npcLevelLimit';
      } else if (searchRt.npcCanAttackLevel !== null) {
        limit = searchRt.npcCanAttackLevel;
        via = 'npcCanAttackLevel';
      }
      if (limit !== null && isFinite(limit) && limit > 0) {
        searchRt.levelLimit = limit;
        searchRt.limitVia = via;
      }
      var lim = searchLevelLimit('mob');
      Logger.info(TAGS.searchInfo, 'map search info reply', {
        parsed: !!msg, msgKey: searchRt.msgs.infoKey, keyVia: searchRt.msgs.infoKeyVia,
        unpackVia: res.via || '', unpackErr: res.err || '', class: searchRt.infoClass,
        npcLevelLimit: searchRt.npcLevelLimit, npcCanAttackLevel: searchRt.npcCanAttackLevel,
        levelLimit: searchRt.levelLimit, limitVia: searchRt.limitVia,
        searchLevelLimit: lim.max, searchLevelLimitVia: lim.via,
        campSearchLevelLimit: campSearchLevelLimit().max,
        campSearchLevelLimitVia: campSearchLevelLimit().via,
        rawKeys: searchRt.infoKeys, rawSample: searchRt.infoSample
      });
      try { searchInfoKickTick('search-info-reply'); } catch (eKick) { }
      notifyPanel();
    }

    var _searchInfoKickTimer = null;
    function searchInfoKickTick(reason) {
      if (_searchInfoKickTimer !== null) return false;
      _searchInfoKickTimer = Scheduler.after({
        id: 'mobcamp.search-info-kick', level: 'H', scenario: 'mobcamp', delayMs: SEARCH_INFO_KICK_MS,
        run: function () {
          _searchInfoKickTimer = null;
          ['mob', 'camp'].forEach(function (kk) {
            try {
              if (sessions[kk] && sessions[kk].running) tick(kk);
            } catch (eK) { }
          });
        }
      });
      try {
        Logger.debug(TAGS.searchInfo, 'search info kick scheduled', {
          reason: String(reason || ''), delayMs: SEARCH_INFO_KICK_MS,
          mobRunning: !!(sessions.mob && sessions.mob.running),
          campRunning: !!(sessions.camp && sessions.camp.running)
        });
      } catch (eLog) { warnSwallowed('41-mobcamp-reply-peek/searchInfoKickTick', eLog); }
      return true;
    }

    // 有界候选队列：上限 = 本次要派的出征队列数（配置几队就留几个候选）。
    // 不预先囤位置：目标可能被盟友打掉，出征前还会再搜索/校验；这里只保留最近发现的候选，
    // 让多队尽量各打一个目标，而不是全挤在同一个上。
    var CAND_QUEUE_HARD_CAP = 20;
    function candQueueCapOf(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var n = 0;
      try { n = (cfgOf(k).cfg.presetIds || []).length; } catch (e0) { n = 0; }
      if (!(n > 0)) n = 1;
      return Math.min(CAND_QUEUE_HARD_CAP, Math.floor(n));
    }
    function upsertCandidate(kind, row) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var storeKey = STORE_KEY[k];
      if (!row) {
        try { runtime.candidatesStore[storeKey] = []; } catch (eClr) { }
        return 0;
      }
      var cap = candQueueCapOf(k);
      var prev = [];
      try { prev = runtime.candidatesStore[storeKey] || []; } catch (ePrev) { prev = []; }
      var key = '';
      try { key = attackKeyOf(row); } catch (eK) { key = ''; }
      var fresh = [];
      var nowQ = Date.now();
      for (var i = 0; i < prev.length; i++) {
        var r0 = prev[i];
        if (!r0) continue;
        if (key !== '' && attackKeyOf(r0) === key) continue;
        if (typeof r0.foundAt === 'number' && (nowQ - r0.foundAt) > CANDIDATE_FRESH_MS) continue;
        fresh.push(r0);
      }
      fresh.unshift(row);
      var dropped = Math.max(0, fresh.length - cap);
      var final = fresh.slice(0, cap);
      try { runtime.candidatesStore[storeKey] = final; } catch (e0) { }
      if (dropped > 0 && logThrottleOk('mobcp/candidates:cap|' + k, 10000)) {
        Logger.debug('mobcp/candidates', 'candidate queue capped', {
          kind: k, cap: cap, kept: final.length, dropped: dropped,
          presetCount: (function () { try { return (cfgOf(k).cfg.presetIds || []).length; } catch (ePc) { return 0; } })()
        });
      }
      return final.length;
    }

    function clearCandidates(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      try { runtime.candidatesStore[STORE_KEY[k]] = []; } catch (e0) { }
      var c = mobCampCountsOf(k);
      c.lastClearedAt = Date.now();
      mobCampCountsMirror();
      return 0;
    }

    function newMobCampCounts() {
      return {
        searchCount: 0, foundCount: 0, notFoundCount: 0, attackSentCount: 0,
        lastFoundAt: 0, lastFoundLevel: null, lastFoundX: null, lastFoundY: null, lastFoundNodeMask: '',
        lastAttackAt: 0, lastResult: '', lastRequestAt: 0, lastNotFoundAt: 0, lastClearedAt: 0
      };
    }
    var mobCampCounts = { mob: newMobCampCounts(), camp: newMobCampCounts() };
    try { mobCampCountsMirror(); } catch (eCntInit) { }

    function mobCampCountsOf(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      if (!mobCampCounts[k]) mobCampCounts[k] = newMobCampCounts();
      return mobCampCounts[k];
    }

    function mobCampCountsMirror() {
      try {
        if (!runtime.mobCampCounts || typeof runtime.mobCampCounts !== 'object') runtime.mobCampCounts = { mob: null, camp: null };
        runtime.mobCampCounts.mob = mobCampCountsOf('mob');
        runtime.mobCampCounts.camp = mobCampCountsOf('camp');
      } catch (e0) { warnSwallowed('41-mobcamp-reply-peek/mobCampCountsMirror', e0); }
      return mobCampCounts;
    }

    function mobCampCountsReset(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      mobCampCounts[k] = newMobCampCounts();
      mobCampCountsMirror();
      return mobCampCounts[k];
    }

    function candidatesOf(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      try { return runtime.candidatesStore[STORE_KEY[k]] || []; } catch (e0) { return []; }
    }

    // 只读：不调 jumpToMapPos / cameraMoveToPos / setFocusGrid，玩家相机不动
    function handleSearchReply(bytes) {
      var now = Date.now();
      var res = mobUnpack(bytes, 'GcMapSearch');
      var msg = res.ok ? res.msg : null;
      // 原始回包留痕：先确认「回包到底有没有到」，再谈归属。
      try {
        var rawNid = msg ? safeFieldOf(msg, 'nodeId') : null;
        Logger.info('mobcp/search-reply-raw', 'GcMapSearch raw reply', {
          unpacked: !!res.ok, unpackErr: res.err || '',
          msgKeys: msg ? rawKeysOf(msg).slice(0, 20) : [],
          nodeId: (rawNid === null || rawNid === undefined) ? '' : String(typeof rawNid === 'object' && rawNid.nodeId !== undefined ? rawNid.nodeId : rawNid.nodeId !== undefined ? rawNid.nodeId : rawNid),
          x: msg ? topNumOf(safeFieldOf(msg, 'x')) : null,
          y: msg ? topNumOf(safeFieldOf(msg, 'y')) : null,
          pendingCount: (searchRt && Array.isArray(searchRt.pending)) ? searchRt.pending.length : 0
        });
      } catch (eRawLog) { warnSwallowed('41-mobcamp-reply-peek/handleSearchReply', eRawLog); }
      // 回包是异步的：一次性取出 pending，按 nodeId.nodeType 识别 owner（识别不到才退回 FIFO）。
      // 硬要求：带 quick 标记的回包只交给一键采集；它没在等（已超时/已停止）时直接丢弃，
      // 不能把这条回包再喂给营寨管线（否则会凭空造出营寨候选）。
      var pend = attributePending(nodeTypeOfReply(msg));
      // 不是我们的搜索回包（nodeType 读得到但不在 2/6/15）：attributePending 已按孤儿计数，
      // 回包丢弃、任何 pending 都不摘（必须修-2）。
      if (pend && pend.orphan === true) {
        try {
          Logger.info(TAGS.searchInfo, 'search reply not ours (orphan dropped)', {
            orphan: true, reason: pend.reason || '', nodeType: pend.nodeType,
            pendingCount: (searchRt && Array.isArray(searchRt.pending)) ? searchRt.pending.length : 0,
            orphanReplies: searchRt.orphanReplies, cameraMoved: false
          });
        } catch (eOrp) { warnSwallowed('41-mobcamp-reply-peek/handleSearchReply', eOrp); }
        return false;
      }
      // 已放弃请求的迟到回包：只留痕丢弃，不再顺延给别的 owner（否则营寨会凭空多一个候选）。
      if (pend && pend.abandoned === true) {
        try {
          Logger.info(TAGS.searchInfo, 'search reply for abandoned request (dropped)', {
            owner: pend.owner || '', seq: pend.seq || 0, requestAt: pend.at || 0,
            lateMs: pend.at ? Math.max(0, now - pend.at) : null,
            pendingCount: (searchRt && Array.isArray(searchRt.pending)) ? searchRt.pending.length : 0,
            cameraMoved: false
          });
        } catch (eAb) { warnSwallowed('41-mobcamp-reply-peek/handleSearchReply', eAb); }
        return false;
      }
      if (pend && pend.quick === true) {
        var consumed0 = false;
        try {
          if (typeof QuickGather !== 'undefined' && QuickGather && typeof QuickGather.noteSearchReply === 'function') {
            // 已经按 pending 归属核验过是 quick 的回包：把归属结论一并交过去，
            // 让两个入口走同一条校验（避免事件路径重复判定）。seq 一起传下去：
            // 18 用它识别「这份回包已被另一个入口消费过」（同一条回包会经两个入口各来一次），
            // 那种情况 18 直接认领（返回 true），这里就不会误写 reply-ignored/discarded。
            consumed0 = QuickGather.noteSearchReply(msg, { owner: 'quick', via: 'pending', seq: pend.seq }) === true;
          }
        } catch (eQgOwn0) { consumed0 = false; }
        try {
          Logger.info('quickgather/search', 'quick search reply attribution', {
            consumed: consumed0, resType: pend.id || '', level: pend.level,
            pendingCount: (searchRt && Array.isArray(searchRt.pending)) ? searchRt.pending.length : 0
          });
        } catch (eQgLog) { warnSwallowed('41-mobcamp-reply-peek/handleSearchReply', eQgLog); }
        // 采集认领了这条回包（含「已被另一个入口消费过」那种）：返回 true 让 msg/dispatch
        // 记到真实 owner（必须修-3），下面那条丢弃分支不再走。
        if (consumed0) return true;
        // 采集没在等（已停止 / 超时换下一个类型 / 换了资源）：这条回包带 quick 标记，只能丢弃。
        // 绝不能像以前那样「没认领就接着喂营寨管线」：那会把 nodeType=NEW_RES(15) 的资源回包
        // 当成营寨回包写 mob/search-result，在 mobHunt 候选里凭空造出一条伪流寇。
        // pending 已由 attributePending 按 owner 摘走（不再占位），这里只留丢弃痕迹。
        //
        // 节流键自成一桶（via=pending）：这条记录只有 41 写（18 的 pending 路径不再重复记），
        // 键名与 18 的 `|<via>|<why>` 同构但桶不同 —— 共用 `quickgather/reply-ignored|not-waiting`
        // 时会被 18 先写的那条吞掉，日志里就没有 expectNodeType、pendingSeq 恒为 null
        // （Evaluator 必须修-3）。
        try {
          if (logThrottleOk('quickgather/reply-ignored|pending|not-waiting', 3000)) {
            Logger.info('quickgather/reply-ignored', 'quick reply dropped', {
              ignored: true, discarded: true, why: 'not-waiting', owner: 'quick',
              nodeType: nodeTypeOfReply(msg), expectNodeType: newNodeResNodeType(),
              pendingSeq: (pend.seq === undefined ? null : pend.seq),
              resType: pend.id || '', level: pend.level, via: 'pending',
              pendingCount: (searchRt && Array.isArray(searchRt.pending)) ? searchRt.pending.length : 0,
              cameraMoved: false
            });
          }
        } catch (eQgDrop) { warnSwallowed('41-mobcamp-reply-peek/handleSearchReply', eQgDrop); }
        // 丢弃也算认领：这条回包只属于一键采集，别的 owner 不该再看到它（不能落到营寨管线）。
        return true;
      }
      var keys = rawKeysOf(msg);
      var sample = msg ? rawSampleOf(msg) : null;
      var nodeIdRaw = msg ? safeFieldOf(msg, 'nodeId') : null;
      var nodeIdV = nodeIdRaw;
      var nodeTypeV = null;
      var nodeIdKeys = [];
      if (nodeIdRaw && typeof nodeIdRaw === 'object') {
        nodeIdKeys = rawKeysOf(nodeIdRaw);
        var inner = safeFieldOf(nodeIdRaw, 'nodeId');
        if (inner !== undefined && inner !== null) nodeIdV = inner;
        nodeTypeV = topNumOf(safeFieldOf(nodeIdRaw, 'nodeType'));
      }
      var nodeIdStr = '';
      if (nodeIdV !== null && nodeIdV !== undefined) {
        var nn = topNumOf(nodeIdV);
        nodeIdStr = (nn !== null) ? String(nn) : String(nodeIdV);
      }
      var x = msg ? topNumOf(safeFieldOf(msg, 'x')) : null;
      var y = msg ? topNumOf(safeFieldOf(msg, 'y')) : null;
      var found = (nodeIdRaw !== null && nodeIdRaw !== undefined && nodeIdStr !== '');
      var kind = pend ? pend.kind : '';
      if (kind) { try { cameraGuardAfterReply(kind, 'search-reply'); } catch (eGuardR) { } }
      var metaP = textFrom([msg, nodeIdRaw], ['metaId', 'linkMetaId', 'npcMetaId']);
      var nameP = textFrom([msg], ['name', 'npcName', 'title']);
      var row = {
        kind: kind,
        source: 'GcMapSearch',
        level: pend ? pend.level : null,
        x: x, y: y,
        nodeId: nodeIdStr,
        nodeType: nodeTypeV,
        metaId: metaP.value,
        metaVia: metaP.key,
        name: nameP.value,
        foundAt: now,
        requestSeq: pend ? pend.seq : 0,
        requestAt: pend ? pend.at : 0,
        msgKey: searchRt.msgs.searchKey,
        rawKeys: keys
      };
      searchRt.lastReplyAt = now;
      var reply = {
        found: found, nodeId: nodeIdStr, nodeType: nodeTypeV, x: x, y: y,
        level: pend ? pend.level : null, type: pend ? pend.type : null, id: pend ? pend.id : '',
        at: now, msgKey: searchRt.msgs.searchKey, keyVia: searchRt.msgs.searchKeyVia,
        unpackVia: res.via || '', unpackErr: res.err || '', rawKeys: keys, rawSample: sample,
        class: ctorNameOf(msg)
      };
      if (!kind) {
        searchRt.orphanReplies++;
        searchRt.lastOrphan = reply;
        Logger.info(TAGS.searchInfo, 'search reply without pending request (ignored)', {
          orphan: true, found: found, nodeId: maskIdOf(nodeIdStr), x: x, y: y, nodeType: nodeTypeV,
          msgKey: reply.msgKey, keyVia: reply.keyVia, unpackVia: reply.unpackVia, unpackErr: reply.unpackErr,
          rawKeys: keys, nodeIdKeys: nodeIdKeys, rawSample: sample, orphanReplies: searchRt.orphanReplies,
          cameraMoved: false, cameraGuardHits: cameraGuard.hitsBlocked,
          cameraGuardSuppressing: cameraGuardSuppressing()
        });
        return false;
      }
      searchRt.replies[kind] = reply;
      var count = 0;
      if (found) count = upsertCandidate(kind, row);
      else count = clearCandidates(kind);
      var cR = mobCampCountsOf(kind);
      if (found) {
        cR.foundCount++;
        cR.lastFoundAt = now;
        cR.lastFoundLevel = reply.level;
        cR.lastFoundX = x;
        cR.lastFoundY = y;
        cR.lastFoundNodeMask = maskIdOf(nodeIdStr);
      } else {
        cR.notFoundCount++;
        cR.lastNotFoundAt = now;
      }
      mobCampCountsMirror();
      Logger.info((kind === 'camp') ? TAGS.campSearchResult : TAGS.mobSearchResult,
        KIND_LABEL[kind] + ' search result', {
          kind: kind, found: found, nodeId: maskIdOf(nodeIdStr), nodeType: nodeTypeV,
          x: x, y: y, level: reply.level, searchType: reply.type, searchId: reply.id,
          requestSeq: row.requestSeq, requestAt: row.requestAt,
          candidateCount: count, cleared: !found,
          searchCount: cR.searchCount, foundCount: cR.foundCount, notFoundCount: cR.notFoundCount,
          attackSentCount: cR.attackSentCount,
          metaId: metaP.value, metaVia: metaP.key, name: nameP.value,
          msgKey: reply.msgKey, keyVia: reply.keyVia, unpackVia: reply.unpackVia, unpackErr: reply.unpackErr,
          class: reply.class, rawKeys: keys, nodeIdKeys: nodeIdKeys, rawSample: sample,
          cameraMoved: false, cameraGuardHits: cameraGuard.hitsBlocked,
          cameraGuardSuppressing: cameraGuardSuppressing()
        });
      if (found) {
        try {
          if (!metaP.value) {
            var detReq = requestNodeDetail(kind, row, 'search-result');
            if (detReq.ok || detReq.skipped) {
              Logger.debug(TAGS.nodeDetailRequest, KIND_LABEL[kind] + ' node detail after search result', {
                kind: kind, nodeId: maskIdOf(nodeIdStr), nodeType: nodeTypeV,
                requested: !!detReq.ok, skipped: detReq.skipped || '', msgKey: detReq.msgKey,
                keyVia: detReq.keyVia, int64Via: detReq.int64Via || '', cameraMoved: false
              });
            }
          }
        } catch (eDetReq) { warnSwallowed('41-mobcamp-reply-peek/handleSearchReply', eDetReq); }
        try {
          var atkCfg = cfgOf(kind);
          if (atkCfg && atkCfg.cfg && sessions[kind] && sessions[kind].running) {
            tryAttack(kind, 'search-result');
          }
        } catch (eAtkR) { warnSwallowed('41-mobcamp-reply-peek/handleSearchReply', eAtkR); }
      }
      notifyPanel();
      // 回包已被营寨/流寇管线消费：如实认领，msg/dispatch 才能记到真实 owner（必须修-3）。
      return true;
    }

    function mobSendPacket(packet, msgName) {
      var out = { ok: false, key: null, via: '', err: '', skipped: '' };
      var k = mobMsgKey(msgName);
      out.key = k.key;
      out.via = k.via;
      if (typeof k.key !== 'number' || !isFinite(k.key)) { out.skipped = 'msgkey-missing'; out.err = 'msgkey-missing'; return out; }
      var mm = null;
      try { mm = mobMsgMgr(); } catch (e0) { mm = null; }
      if (!mm || typeof mm.sendMsg !== 'function') { out.skipped = 'no-msg-mgr'; out.err = 'no-msg-mgr'; return out; }
      mobSelfSendDepth++;
      try {
        // GcMapSearch 不登记 self-send 窗口：它由 pending 的 owner 归属（见 attributePending），
        // 两条通道同时管一份回包只会互相抢；GcArmySetout 仍走窗口，因为它是广播、没有 pending。
        if (typeof QuickGather !== 'undefined' && QuickGather && QuickGather.state && QuickGather.state().active && String(msgName) === 'CgArmySetout') {
          mobSelfSendExpectOf('GcArmySetout', null);
        }
        mm.sendMsg(packet, k.key);
        out.ok = true;
      } catch (e1) {
        out.err = truncText(errMsgOf(e1), 80);
      } finally {
        mobSelfSendDepth = Math.max(0, mobSelfSendDepth - 1);
      }
      return out;
    }

    function sendSearchInfo(reason) {
      var now = Date.now();
      var base = { reason: String(reason || ''), sgVia: mobSg._via || '' };
      if ((now - searchRt.infoSentAt) < SEARCH_INFO_MIN_GAP_MS) {
        Logger.debug(TAGS.searchInfo, 'map search info request throttled', {
          reason: base.reason, sent: false, skipped: 'throttle',
          gapMs: now - searchRt.infoSentAt, throttleMs: SEARCH_INFO_MIN_GAP_MS
        });
        return { ok: false, skipped: 'throttle' };
      }
      var sg = mobSg();
      var cls = sg ? sg.CgMapSearchInfo : null;
      if (!cls) {
        searchRt.infoErr = 'no-sg-class';
        Logger.info(TAGS.searchInfo, 'map search info request skipped', {
          reason: base.reason, sent: false, skipped: 'no-sg-class', err: searchRt.infoErr, sgVia: base.sgVia
        });
        return { ok: false, skipped: 'no-sg-class' };
      }
      var bound = false;
      try { bound = ensureReplyBound(); } catch (e0) { bound = false; }
      var pkt = null;
      try { pkt = new cls(); } catch (e1) { pkt = null; }
      if (!pkt) {
        searchRt.infoErr = 'ctor-failed';
        Logger.info(TAGS.searchInfo, 'map search info request skipped', {
          reason: base.reason, sent: false, skipped: 'ctor-failed', err: searchRt.infoErr
        });
        return { ok: false, skipped: 'ctor-failed' };
      }
      var r = mobSendPacket(pkt, 'CgMapSearchInfo');
      searchRt.infoSentAt = now;
      searchRt.infoErr = r.ok ? '' : (r.err || r.skipped || 'send-failed');
      Logger.info(TAGS.searchInfo, 'map search info request', {
        reason: base.reason, sent: !!r.ok, msgKey: r.key, keyVia: r.via, sgVia: base.sgVia,
        packetKeys: safeKeysOf(pkt), replyBound: bound, bindVia: searchRt.msgs.bindVia || '',
        err: r.err || '', skipped: r.skipped || ''
      });
      return r;
    }

    function sendSearchRequest(kind, level, reason, quickOpt) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var tag = (k === 'camp') ? TAGS.campSearchRequest : TAGS.mobSearchRequest;
      var now = Date.now();
      var typeInfo = mobSearchTypeOf(SEARCH_TYPE_NAME[k]);
      var cfgLv = clampNpcRaidLevel(level);
      var lim = searchLevelLimit(k);
      var lv = cfgLv;
      var clamped = false;
      if (lim && typeof lim.max === 'number' && isFinite(lim.max) && lv > lim.max) { lv = lim.max; clamped = true; }
      var idStr = SEARCH_ID[k];
      var quick = (quickOpt && quickOpt.quickRes === true) ? quickOpt : null;
      var quickEnumVia = '';
      if (quick) {
        // 一键采集：与资源搜索界面同一套包。官方 sendSearchResMsg 发的是 i.id = e + ""，
        // e 是 sg.PsCurrency 的枚举值（FOOD=3…），不是资源名字符串。
        typeInfo = mobSearchTypeOf('New_Res');
        var curSg = mobSg();
        var curEn = curSg ? curSg.PsCurrency : null;
        var curName = String(quick.resId || '').toUpperCase();
        var curVal = (curEn && curName && curEn[curName] !== undefined && curEn[curName] !== null) ? topNumOf(curEn[curName]) : null;
        if (curVal === null) {
          Logger.warn(tag, KIND_LABEL[k] + ' search request skipped: PsCurrency enum missing', {
            kind: k, reason: String(reason || ''), sent: false, skipped: 'no-currency-enum',
            resType: curName, sgVia: curSg ? (mobSg._via || '') : 'none'
          });
          return { ok: false, skipped: 'no-currency-enum', err: 'E_PROTO' };
        }
        idStr = String(curVal);
        quickEnumVia = 'sg.PsCurrency';
      }
      var base = {
        kind: k, reason: String(reason || ''),
        searchType: typeInfo.value, searchTypeName: SEARCH_TYPE_NAME[k], searchTypeVia: typeInfo.via,
        searchId: idStr, searchLevel: lv, levelClamped: clamped,
        levelLimit: lim ? lim.max : null, limitVia: lim ? lim.via : '',
        npcLevelLimit: searchRt.npcLevelLimit, npcCanAttackLevel: searchRt.npcCanAttackLevel,
        sgVia: mobSg._via || ''
      };
      // 按 owner 分通道限流：一键采集与营寨会话互不挤占（原来的全局 2s 会让 active 的一方饿死另一方）。
      var ownKey = quick ? 'quick' : k;
      var lastAt = searchRt.lastRequestByOwner[ownKey] || 0;
      var gapMs = searchGapMsOf(ownKey);
      if ((now - lastAt) < gapMs) {
        Logger.debug(tag, KIND_LABEL[k] + ' search request throttled', {
          kind: k, owner: ownKey, reason: base.reason, sent: false, skipped: 'throttle',
          gapMs: now - lastAt, throttleMs: gapMs
        });
        return { ok: false, skipped: 'throttle' };
      }
      if (k === 'camp') {
        var un = mobNpcUnlocked(lv);
        base.npcUnlocked = (un.checked === true) ? !!un.ok : null;
        base.unlockedVia = un.via || '';
        base.unlockedErr = un.err || '';
        if (un.checked === true && un.ok === false) {
          Logger.info(tag, KIND_LABEL[k] + ' search request skipped: npc locked', {
            kind: k, reason: base.reason, sent: false, skipped: 'npc-unlocked',
            searchType: base.searchType, searchTypeVia: base.searchTypeVia, searchId: idStr,
            searchLevel: lv, levelLimit: base.levelLimit, levelLimitVia: base.limitVia,
            npcUnlocked: false, unlockedVia: base.unlockedVia, unlockedErr: base.unlockedErr
          });
          return {
            ok: false, skipped: 'npc-unlocked',
            npcUnlocked: false, unlockedVia: base.unlockedVia, unlockedErr: base.unlockedErr
          };
        }
      }
      var sg = mobSg();
      var cls = sg ? sg.CgMapSearch : null;
      if (!cls) {
        Logger.info(tag, KIND_LABEL[k] + ' search request skipped: sg.CgMapSearch missing', {
          kind: k, reason: base.reason, sent: false, skipped: 'no-sg-class',
          searchType: base.searchType, searchTypeVia: base.searchTypeVia, searchId: idStr,
          searchLevel: lv, levelLimit: base.levelLimit, limitVia: base.limitVia, sgVia: base.sgVia
        });
        return { ok: false, skipped: 'no-sg-class' };
      }
      var bound = false;
      try { bound = ensureReplyBound(); } catch (e0) { bound = false; }
      var pkt = null;
      try { pkt = new cls(); } catch (e1) { pkt = null; }
      if (!pkt) {
        Logger.info(tag, KIND_LABEL[k] + ' search request skipped: ctor failed', {
          kind: k, reason: base.reason, sent: false, skipped: 'ctor-failed',
          searchType: base.searchType, searchId: idStr, searchLevel: lv
        });
        return { ok: false, skipped: 'ctor-failed' };
      }
      try {
        pkt.type = typeInfo.value;
        pkt.id = idStr;
        pkt.level = lv;
        if (quick) pkt.unMinedOnly = (quick.unMinedOnly !== false);
      } catch (eFill) {
        Logger.info(tag, KIND_LABEL[k] + ' search request skipped: fill failed', {
          kind: k, reason: base.reason, sent: false, skipped: 'fill-failed',
          err: truncText(errMsgOf(eFill), 60)
        });
        return { ok: false, skipped: 'fill-failed' };
      }
      var guardUntil = 0;
      try { guardUntil = cameraGuardArm(k, 'search-request'); } catch (eGuard) { guardUntil = 0; }
      var r = mobSendPacket(pkt, 'CgMapSearch');
      var seq = 0;
      if (r.ok) {
        searchRt.seq++;
        seq = searchRt.seq;
        searchRt.lastRequestAt = now;
        searchRt.lastRequestByOwner[ownKey] = now;
        // owner 决定归属：quick 的回包只给一键采集，营寨会话的回包只给营寨管线。
        // ttlMs 按 owner 的在途时间窗，超时后条目过期而不是无限占位。
        searchRt.pending.push({
          seq: seq, kind: k, level: lv, type: typeInfo.value, id: idStr, at: now,
          owner: quick ? 'quick' : k, quick: !!quick,
          ttlMs: quick ? quickPendingTtlMs() : SEARCH_PENDING_TTL_MS
        });
        // 截断必须留痕并给被丢的条目立墓碑：否则它的迟到回包会被下一条请求认领（串号）。
        if (searchRt.pending.length > 8) {
          var over = searchRt.pending.splice(0, searchRt.pending.length - 8);
          over.forEach(function (op) {
            tombPush(tombOf(op, op.owner || 'mob', 'pending-overflow'));
            Logger.warn(TAGS.searchInfo, 'search pending overflow, oldest dropped', {
              owner: op.owner || '', seq: op.seq || 0, kind: op.kind || '', kept: searchRt.pending.length
            });
          });
        }
        var cS = mobCampCountsOf(k);
        cS.searchCount++;
        cS.lastRequestAt = now;
        mobCampCountsMirror();
      }
      Logger.info(tag, KIND_LABEL[k] + ' search request', {
        kind: k, reason: base.reason, sent: !!r.ok,
        searchType: base.searchType, searchTypeName: base.searchTypeName, searchTypeVia: base.searchTypeVia,
        searchId: idStr, searchLevel: lv, levelClamped: clamped,
        levelLimit: base.levelLimit, limitVia: base.limitVia,
        npcLevelLimit: base.npcLevelLimit, npcCanAttackLevel: base.npcCanAttackLevel,
        npcUnlocked: base.npcUnlocked, unlockedVia: base.unlockedVia || '',
        unlockedErr: base.unlockedErr || '',
        msgKey: r.key, keyVia: r.via, seq: seq,
        searchCount: mobCampCountsOf(k).searchCount,
        foundCount: mobCampCountsOf(k).foundCount,
        notFoundCount: mobCampCountsOf(k).notFoundCount,
        attackSentCount: mobCampCountsOf(k).attackSentCount,
        packetKeys: safeKeysOf(pkt), sgVia: base.sgVia,
        replyBound: bound, bindVia: searchRt.msgs.bindVia || '',
        cameraGuardUntil: guardUntil,
        cameraGuardInstalled: !!cameraGuard.installed,
        cameraGuardVia: cameraGuardViaText(),
        cameraMoved: false,
        err: r.err || '', skipped: r.skipped || ''
      });
      return {
        ok: !!r.ok, seq: seq, skipped: r.skipped || '', err: r.err || '',
        npcUnlocked: (base.npcUnlocked === undefined) ? null : base.npcUnlocked,
        unlockedVia: base.unlockedVia || '', unlockedErr: base.unlockedErr || ''
      };
    }

    // 候选「网格节点」记忆。只有先在网格里读到过节点（或 campPeek 拿到过快照），
    // 再把网格读空才算「目标已消失」；从没读到过网格的坐标一律按「读不到」处理，不猜消失。
    var mobGridSeen = {};

    function mobGridSeenOf(key) {
      if (!key) return null;
      return mobGridSeen[key] || null;
    }

    function mobGridSeenReset() {
      mobGridSeen = {};
    }

    function mobNodeFieldOf(data, keys) {
      if (!data || typeof data !== 'object') return null;
      var objs = [data];
      try {
        var sd = safeFieldOf(data, 'serverData');
        if (sd && typeof sd === 'object') objs.push(sd);
      } catch (e0) { warnSwallowed('41-mobcamp-reply-peek/mobNodeFieldOf', e0); }
      try {
        var ld = safeFieldOf(data, 'localData');
        if (ld && typeof ld === 'object') objs.push(ld);
      } catch (e1) { warnSwallowed('41-mobcamp-reply-peek/mobNodeFieldOf', e1); }
      for (var oi = 0; oi < objs.length; oi++) {
        var o = objs[oi];
        for (var ki = 0; ki < keys.length; ki++) {
          var v = safeFieldOf(o, keys[ki]);
          if (v === null || v === undefined || v === '') continue;
          return { value: v, key: keys[ki], via: (oi === 0 ? 'occupyData' : (oi === 1 ? 'occupyData.serverData' : 'occupyData.localData')) + '.' + keys[ki] };
        }
      }
      return null;
    }

    function mobNodeUidOf(data) {
      // 只探 uid 语义的字段（不含 id：id 可能是配置 id，不是节点 uid）
      var f = mobNodeFieldOf(data, ['uid', 'nodeUid', 'nodeId', 'nodeUidStr', 'uidStr']);
      if (!f) return { value: '', via: '' };
      var n = topNumOf(f.value);
      var s = (n !== null) ? String(n) : String(sampleFieldOf(f.value, 0));
      return { value: String(s || '').trim(), via: f.via };
    }

    function mobNodeTypeFieldOf(data) {
      var f = mobNodeFieldOf(data, ['nodeType', 'nodeTypeRaw', 'type']);
      if (!f) return { value: null, via: '' };
      return { value: topNumOf(f.value), via: f.via };
    }

    // 发送前目标存活校验（只读）：读目标格的 occupyData，比 uid / nodeType。
    // available=false 表示「读不到，不猜」，调用方不得据此判消失。
    function mobTargetVerifyOf(kind, cand) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var out = {
        at: Date.now(), kind: k, key: '', available: false, exists: null,
        uidMatch: null, nodeTypeMatch: null, uid: '', uidVia: '', nodeTypeNow: null, nodeTypeVia: '',
        gridVia: '', gridExists: null, seenBefore: false, seenAt: 0, via: 'none', rowNodeId: '', rowNodeType: null
      };
      var row = cand && cand.row ? cand.row : null;
      if (!row) { out.via = 'no-row'; return out; }
      var key = String((cand && cand.key) || attackKeyOf(row) || '');
      out.key = key;
      out.rowNodeId = String(row.nodeId === null || row.nodeId === undefined ? '' : row.nodeId).trim();
      out.rowNodeType = topNumOf(row.nodeType);
      var seen = mobGridSeenOf(key);
      out.seenBefore = !!seen;
      out.seenAt = seen ? (seen.at || 0) : 0;
      var g = gridNodeOf(row.x, row.y);
      out.gridVia = g.via || '';
      if (g.data && typeof g.data === 'object') {
        var uidP = mobNodeUidOf(g.data);
        var ntP = mobNodeTypeFieldOf(g.data);
        out.uid = uidP.value; out.uidVia = uidP.via;
        out.nodeTypeNow = ntP.value; out.nodeTypeVia = ntP.via;
        if (out.uid !== '' && out.rowNodeId !== '') out.uidMatch = (out.uid === out.rowNodeId);
        if (out.nodeTypeNow !== null && out.rowNodeType !== null) out.nodeTypeMatch = (out.nodeTypeNow === out.rowNodeType);
        // 记忆表有上限：长会话里候选 key 会不断换，超过就整体丢弃重建（只影响判消失的举证，不猜消失）
        try {
          if (Object.keys(mobGridSeen).length > 200) mobGridSeen = {};
          mobGridSeen[key] = { at: out.at, uid: out.uid, nodeType: out.nodeTypeNow, nodeId: out.rowNodeId };
        } catch (eSeenCap) { warnSwallowed('41-mobcamp-reply-peek/mobTargetVerifyOf', eSeenCap); }
        out.gridExists = true;
        if (out.uidMatch === false || out.nodeTypeMatch === false) {
          out.available = true;
          out.exists = false;
          out.via = (out.uidMatch === false) ? 'grid-uid-mismatch' : 'grid-nodeType-mismatch';
          return out;
        }
        out.available = true;
        out.exists = true;
        out.via = 'grid-node';
        return out;
      }
      var gridEmpty = (g.via === 'no-occupy-data' || g.via === 'no-grid');
      if (gridEmpty) {
        out.gridExists = false;
        if (seen) {
          out.available = true;
          out.exists = false;
          out.via = 'grid-empty(seen-before)';
          return out;
        }
        out.available = false;
        out.via = 'grid-empty(no-prior-node:' + (g.via || '') + ')';
        return out;
      }
      out.available = false;
      out.via = 'grid-unavailable:' + (g.via || 'none');
      return out;
    }

    function mobCandidateGoneOf(kind, key) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var rt = null;
      try { rt = attackRt[k]; } catch (e0) { rt = null; }
      if (!rt || !rt.gone || typeof rt.gone !== 'object') return null;
      var g = rt.gone[String(key || '')];
      if (!g) return null;
      if ((g.until || 0) <= Date.now()) return null;
      return g;
    }

    // 候选失效：长冷却 + 从候选 store 删除 + 清 campPeek 缓存/在途 + 催一次新搜索
    function mobMarkCandidateGone(kind, key, reason, extra) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var rt = attackRt[k];
      var now = Date.now();
      var kk = String(key || '');
      if (!kk) return { ok: false, why: 'no-key' };
      if (!rt.gone || typeof rt.gone !== 'object') rt.gone = {};
      var prev = rt.gone[kk];
      var counted = !prev || (now - (prev.at || 0)) >= 1000;
      rt.gone[kk] = {
        at: now, until: now + CANDIDATE_GONE_COOLDOWN_MS, reason: String(reason || ''),
        count: ((prev && prev.count) || 0) + 1
      };
      if (counted) rt.disappearedCount = (rt.disappearedCount || 0) + 1;
      try { rt.cooldown[kk] = Math.max(rt.cooldown[kk] || 0, now + CANDIDATE_GONE_COOLDOWN_MS); } catch (eCd) { }
      var rows = candidatesOf(k);
      var keep = [];
      var removed = 0;
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (!r) continue;
        if (attackKeyOf(r) === kk) { removed++; continue; }
        keep.push(r);
      }
      if (removed > 0) {
        try { runtime.candidatesStore[STORE_KEY[k]] = keep; } catch (eStore) { }
      }
      try { if (campPeekRt.cache) delete campPeekRt.cache[kk]; } catch (ePk) { }
      try {
        if (campPeekRt.active && campPeekRt.key === kk) campPeekAbort('target-gone:' + String(reason || ''));
      } catch (ePkA) { }
      try { if (mobGridSeen) delete mobGridSeen[kk]; } catch (eSeen) { }
      var sk = mobKickSearch(k, 'candidate-gone:' + String(reason || ''));
      return {
        ok: true, key: kk, removed: removed, disappearedCount: rt.disappearedCount || 0,
        cooldownMs: CANDIDATE_GONE_COOLDOWN_MS, search: sk,
        extra: (extra && typeof extra === 'object') ? extra : null
      };
    }

    // 目标消失 / 候选过期时立刻补一次搜索（受 SEARCH_MIN_GAP_MS 节流，不消耗攻击次数与队列）
    function mobKickSearch(kind, reason) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var rt = null;
      try { rt = attackRt[k]; } catch (e0) { rt = null; }
      var ss = sessions[k];
      var now = Date.now();
      if (rt) rt.searchUrgentUntil = now + CANDIDATE_SEARCH_URGENT_MS;
      if (!ss || !ss.running) return { ok: false, skipped: 'not-running' };
      var r = null;
      try { r = sendSearchRequest(k, effectiveLevelOf(k), String(reason || 'target-gone')); } catch (e1) { r = { ok: false, skipped: 'error' }; }
      return {
        ok: !!(r && r.ok), skipped: (r && r.skipped) ? String(r.skipped) : '',
        err: (r && r.err) ? String(r.err) : '', seq: (r && r.seq) ? r.seq : 0
      };
    }

    function gridNodeOf(x, y) {
      var out = { data: null, via: '' };
      if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) { out.via = 'no-coords'; return out; }
      try {
        var win = logicWinOf();
        var hints = ['chunks:///_virtual/MapGridContent.ts', 'MapGridContent.ts', 'MapGridContent'];
        var cls = null;
        try { cls = sysExportOfTop(win, 'MapGridContent', hints); } catch (e0) { cls = null; }
        if (!cls) {
          try {
            var exp = antiqueExportOf('MapGridContent', hints);
            cls = (exp && exp.found) ? exp.value : null;
          } catch (e1) { cls = null; }
        }
        var inst = null;
        try { if (cls) inst = cls.instance || cls.Instance || cls._instance || null; } catch (e2) { inst = null; }
        if (!inst || typeof inst.getGrid !== 'function') { out.via = 'no-grid-mgr'; return out; }
        var grid = null;
        try { grid = inst.getGrid(x, y); } catch (e3) { grid = null; }
        if (!grid) { out.via = 'no-grid'; return out; }
        var d = safeFieldOf(grid, 'occupyData');
        if (d && typeof d === 'object') { out.data = d; out.via = 'MapGridContent.getGrid.occupyData'; return out; }
        out.via = 'no-occupy-data';
      } catch (e4) { out.via = 'error'; }
      return out;
    }

    function campTimeMetaOf(row, opts) {
      var o = (opts && typeof opts === 'object') ? opts : {};
      var out = {
        timeMetaId: '', rallyTime: '', rallyCost: null, via: '', metaIdVia: '',
        detailVia: '', detailPending: false, detailMetaId: '', fallbackRows: 0, fallbackMatched: 0,
        detailNoReply: false, detailRequestsForNode: 0, detailExhausted: false, detailUnavailable: '',
        fallbackLevelRows: 0, fallbackTimeMetaId: '', fallbackTimeMetaVia: '', fallbackErr: '',
        timeMetaCandidates: [], timeMetaVariants: 0, timeMetaSource: ''
      };
      if (!row) { out.via = 'no-row'; return out; }
      var direct = textFrom([row], ['rallyTime']);
      if (direct.value) {
        out.rallyTime = direct.value;
        var directTok = String(String(direct.value).split('|')[0] || '').trim();
        if (directTok !== '') {
          out.timeMetaId = directTok;
          out.via = 'row.rallyTime';
          out.timeMetaSource = row && row.campPeekMetaId ? 'node-peek' : 'row';
          out.rallyCost = topNumOf(safeFieldOf(row, 'rallyCost'));
          return out;
        }
        out.via = 'row.rallyTime-empty-first-token';
      }
      var gridRes = gridNodeOf(row.x, row.y);
      var nodeData = gridRes.data;
      var srcObjs = [{ obj: row, via: 'row' }];
      if (nodeData) {
        srcObjs.push({ obj: nodeData, via: gridRes.via });
        var sd = safeFieldOf(nodeData, 'serverData');
        if (sd && typeof sd === 'object') srcObjs.push({ obj: sd, via: gridRes.via + '.serverData' });
        var ld = safeFieldOf(nodeData, 'localData');
        if (ld && typeof ld === 'object') srcObjs.push({ obj: ld, via: gridRes.via + '.localData' });
        var nm = safeFieldOf(nodeData, 'npcMeta');
        if (nm && typeof nm === 'object') srcObjs.push({ obj: nm, via: gridRes.via + '.npcMeta' });
      }
      var idP = { value: '', key: '' };
      for (var si = 0; si < srcObjs.length && idP.value === ''; si++) {
        var got = textFrom([srcObjs[si].obj], ['linkMetaId', 'metaId', 'npcMetaId', 'id', 'configId']);
        if (got.value) { idP = got; out.metaIdVia = srcObjs[si].via + ':' + got.key; }
      }
      var det = null;
      if (idP.value === '') {
        det = nodeDetailFor('camp', row, { send: (o.sendDetail === true), reason: String(o.reason || 'camp-time-meta') });
        out.detailVia = det.metaIdVia || '';
        out.detailPending = !!det.pending;
        out.detailMetaId = det.metaId || '';
        out.detailNoReply = !!det.noReply;
        out.detailRequestsForNode = det.requestsForNode || 0;
        out.detailExhausted = !!det.exhausted;
        out.detailUnavailable = det.unavailable || det.skipped || '';
        if (det.metaId) {
          idP = { value: det.metaId, key: 'metaId' };
          out.metaIdVia = 'nodeDetail:' + det.metaIdVia;
          out.timeMetaSource = 'node-detail';
        }
      }
      if (idP.value === '') {
        var fb = mobLevelFallbackCostOf('camp', row.level);
        out.fallbackRows = fb.rows;
        out.fallbackMatched = fb.matched;
        out.fallbackLevelRows = fb.levelRows || 0;
        out.fallbackTimeMetaId = fb.timeMetaId || '';
        out.fallbackTimeMetaVia = fb.timeMetaVia || '';
        out.fallbackErr = fb.err || '';
        out.timeMetaCandidates = fb.timeMetaCandidates || [];
        out.timeMetaVariants = fb.variants || 0;
        if (fb.timeMetaId) {
          out.timeMetaId = fb.timeMetaId;
          out.rallyTime = fb.timeMetaId;
          out.via = fb.timeMetaVia;
          out.timeMetaSource = 'level-fallback';
          return out;
        }
        out.via = 'no-meta-id(' + (det ? (det.unavailable || det.skipped || gridRes.via || 'grid-unavailable') : (gridRes.via || 'grid-unavailable')) + ')' +
          (fb.timeMetaVia ? ';' + fb.timeMetaVia : '');
        out.timeMetaSource = 'none';
        return out;
      }
      try {
        var win = logicWinOf();
        var cu = cfgUtilsTop(win);
        if (!cu || typeof cu.GetRawConfigById !== 'function') { out.via = 'no-config-utils'; return out; }
        var keys = [];
        try { keys.push(cfgEnumKeyTop(win, 'WorldBoss')); } catch (e0) { }
        keys.push('WorldBoss', 'CfgWorldBoss');
        var idStr = idP.value;
        var idArg = idStr;
        var idNum = Number(idStr);
        if (isFinite(idNum) && String(idStr).trim() !== '') idArg = idNum;
        var cfgRow = null;
        for (var i = 0; i < keys.length && !cfgRow; i++) {
          try { cfgRow = cu.GetRawConfigById(keys[i], idArg); } catch (e1) { cfgRow = null; }
          if (!cfgRow) { try { cfgRow = cu.GetRawConfigById(keys[i], idStr); } catch (e2) { cfgRow = null; } }
        }
        if (!cfgRow) { out.via = 'cfg-miss:' + out.metaIdVia; return out; }
        out.rallyCost = topNumOf(safeFieldOf(cfgRow, 'rallyCost'));
        var rt = safeFieldOf(cfgRow, 'rallyTime');
        var rtStr = (rt === null || rt === undefined) ? '' : String(rt);
        out.rallyTime = truncText(rtStr, 40);
        if (rtStr !== '') {
          out.timeMetaId = String(rtStr.split('|')[0] || '').trim();
          out.via = 'CfgWorldBoss.rallyTime:' + out.metaIdVia;
          out.timeMetaSource = (out.timeMetaSource === 'node-detail') ? 'node-detail'
            : ((row && row.campPeekMetaId) ? 'node-peek' : 'cfg-row');
        } else out.via = 'CfgWorldBoss.rallyTime-empty:' + out.metaIdVia;
      } catch (eAll) { out.via = 'error'; }
      return out;
    }

    var campPeekRt = {
      active: false,
      key: '',
      row: null,
      startedAt: 0,
      timer: null,
      origin: null,
      attempts: {},
      cache: {},
      last: null,
      abortAt: 0,
      abortCount: 0
    };

    function campPeekMapUtilsOf() {
      try {
        var win = logicWinOf();
        var mu = sysExportOfTop(win, 'MapUtils', protoPathHintsOf('MapUtils'));
        if (mu && typeof mu.gridPosToWorldPos === 'function') return { obj: mu, via: 'sysExportOfTop' };
      } catch (e0) { warnSwallowed('41-mobcamp-reply-peek/campPeekMapUtilsOf', e0); }
      try {
        var cc = antiqueCc();
        if (cc && cc.MapUtils && typeof cc.MapUtils.gridPosToWorldPos === 'function') return { obj: cc.MapUtils, via: 'cc.MapUtils' };
      } catch (e1) { warnSwallowed('41-mobcamp-reply-peek/campPeekMapUtilsOf', e1); }
      try {
        var ex = antiqueExportOf('MapUtils', protoPathHintsOf('MapUtils'));
        if (ex && ex.found && ex.value && typeof ex.value.gridPosToWorldPos === 'function') return { obj: ex.value, via: 'export.MapUtils' };
      } catch (e2) { warnSwallowed('41-mobcamp-reply-peek/campPeekMapUtilsOf', e2); }
      return null;
    }

    function campPeekCameraOf() {
      var out = {
        inst: null, via: '',
        hasCameraManager: false, hasCurrentPos: false, hasMoveApi: false, hasImmediateApi: false,
        hasMapUtils: false, mapUtilsVia: ''
      };
      try {
        var cm = mobCameraManagerOf();
        if (cm && cm.inst) { out.inst = cm.inst; out.via = cm.via || ''; out.hasCameraManager = true; }
      } catch (e0) { warnSwallowed('41-mobcamp-reply-peek/campPeekCameraOf', e0); }
      try {
        if (out.inst) {
          var cur = out.inst.currentCamera;
          if (cur && cur.node && cur.node.position && typeof cur.node.position.x === 'number') out.hasCurrentPos = true;
        }
      } catch (e1) { warnSwallowed('41-mobcamp-reply-peek/campPeekCameraOf', e1); }
      try {
        if (out.inst) {
          if (typeof out.inst.cameraMoveToPos === 'function') out.hasMoveApi = true;
          if (typeof out.inst.onlyMoveCameraToPosImmediately === 'function') out.hasImmediateApi = true;
        }
      } catch (e2) { warnSwallowed('41-mobcamp-reply-peek/campPeekCameraOf', e2); }
      try {
        var mu = campPeekMapUtilsOf();
        if (mu) { out.hasMapUtils = true; out.mapUtilsVia = mu.via || ''; }
      } catch (e3) { warnSwallowed('41-mobcamp-reply-peek/campPeekCameraOf', e3); }
      return out;
    }

    function campPeekGridToWorld(x, y) {
      var mu = campPeekMapUtilsOf();
      if (mu && typeof mu.obj.gridPosToWorldPos === 'function') {
        try {
          var w = mu.obj.gridPosToWorldPos(x, y);
          if (w && typeof w.x === 'number') {
            return {
              x: w.x, y: (typeof w.y === 'number') ? w.y : 0,
              z: (typeof w.z === 'number') ? w.z : -(w.y || 0),
              via: 'MapUtils.gridPosToWorldPos(' + mu.via + ')'
            };
          }
        } catch (e0) { warnSwallowed('41-mobcamp-reply-peek/campPeekGridToWorld', e0); }
      }
      return { x: x + 0.5, y: 0, z: -(y + 0.5), via: 'linear-fallback' };
    }

    function campPeekWorldToGrid(wx, wz) {
      var mu = campPeekMapUtilsOf();
      if (mu && typeof mu.obj.worldPosToGridPos === 'function') {
        try {
          var g = mu.obj.worldPosToGridPos({ x: wx, y: 0, z: wz });
          if (g && typeof g.x === 'number') return { x: Math.round(g.x), y: Math.round(typeof g.y === 'number' ? g.y : 0), via: 'MapUtils.worldPosToGridPos' };
        } catch (e0) { warnSwallowed('41-mobcamp-reply-peek/campPeekWorldToGrid', e0); }
      }
      return null;
    }

    function campPeekPlayerGridOf() {
      try {
        var win = logicWinOf();
        var holders = [];
        try {
          var cls = sysExportOfTop(win, 'UserPlayerInfo', ['chunks:///_virtual/player_user_info.ts', 'player_user_info.ts', 'player_user_info', 'UserPlayerInfo']);
          if (cls) {
            try { if (cls.Instance) holders.push(cls.Instance); } catch (e0) { }
            try { if (cls.instance) holders.push(cls.instance); } catch (e1) { }
            try { if (cls._instance) holders.push(cls._instance); } catch (e2) { }
            if (holders.length === 0) holders.push(cls);
          }
        } catch (e3) { warnSwallowed('41-mobcamp-reply-peek/campPeekPlayerGridOf', e3); }
        try {
          var cc = antiqueCc();
          if (cc && cc.UserPlayerInfo) holders.push(cc.UserPlayerInfo.Instance || cc.UserPlayerInfo.instance || cc.UserPlayerInfo);
        } catch (e4) { warnSwallowed('41-mobcamp-reply-peek/campPeekPlayerGridOf', e4); }
        for (var hi = 0; hi < holders.length; hi++) {
          var hd = holders[hi];
          if (!hd) continue;
          var nx = topNumOf(safeFieldOf(hd, 'mapGridX'));
          var ny = topNumOf(safeFieldOf(hd, 'mapGridY'));
          if (nx !== null && ny !== null) return { x: Math.round(nx), y: Math.round(ny), via: 'UserPlayerInfo.mapGridX/Y' };
        }
      } catch (e5) { warnSwallowed('41-mobcamp-reply-peek/campPeekPlayerGridOf', e5); }
      return null;
    }

    function campPeekGroundToGrid(ground) {
      if (!ground || typeof ground.x !== 'number' || !isFinite(ground.x)) return null;
      var gy = (typeof ground.y === 'number' && isFinite(ground.y)) ? ground.y : 0;
      var gz = (typeof ground.z === 'number' && isFinite(ground.z)) ? ground.z : -gy;
      var mu = campPeekMapUtilsOf();
      if (mu && typeof mu.obj.worldPosToGridPos === 'function') {
        try {
          var g = mu.obj.worldPosToGridPos({ x: ground.x, y: gy, z: gz });
          if (g && typeof g.x === 'number') {
            return { x: Math.round(g.x), y: Math.round(typeof g.y === 'number' ? g.y : 0), via: 'MapUtils.worldPosToGridPos(ground)' };
          }
        } catch (e0) { warnSwallowed('41-mobcamp-reply-peek/campPeekGroundToGrid', e0); }
      }
      var g2 = campPeekWorldToGrid(ground.x, gz);
      if (g2) return { x: g2.x, y: g2.y, via: g2.via + '(ground)' };
      return null;
    }

    function campPeekScreenCenterOf(cc) {
      var out = { x: null, y: null, source: 'none' };
      // 官方 getMapPosByScreenPos 的入参是 windowSize 空间（jumpToMapUtils.getCenterPos：
      // new Vec2(windowSize.width/2, windowSize.height/2)），所以 windowSize 优先。
      try {
        var sc = (cc && cc.screen) || null;
        var ws = sc ? sc.windowSize : null;
        if (ws && typeof ws.width === 'number' && typeof ws.height === 'number' && ws.width > 0 && ws.height > 0) {
          out.x = ws.width / 2; out.y = ws.height / 2; out.source = 'cc.screen.windowSize';
          return out;
        }
      } catch (e1) { warnSwallowed('41-mobcamp-reply-peek/campPeekScreenCenterOf', e1); }
      try {
        var v = (cc && cc.view) || null;
        if (v && typeof v.getVisibleSize === 'function') {
          var s = v.getVisibleSize();
          if (s && typeof s.width === 'number' && typeof s.height === 'number' && s.width > 0 && s.height > 0) {
            out.x = s.width / 2; out.y = s.height / 2; out.source = 'cc.view.getVisibleSize()';
            return out;
          }
        }
      } catch (e0) { warnSwallowed('41-mobcamp-reply-peek/campPeekScreenCenterOf', e0); }
      try {
        var iw = (typeof window !== 'undefined' && window) ? Number(window.innerWidth || 0) : 0;
        var ih = (typeof window !== 'undefined' && window) ? Number(window.innerHeight || 0) : 0;
        if (iw > 0 && ih > 0) { out.x = iw / 2; out.y = ih / 2; out.source = 'window.innerSize'; return out; }
      } catch (e2) { warnSwallowed('41-mobcamp-reply-peek/campPeekScreenCenterOf', e2); }
      return out;
    }

    function campPeekGroundCenterOf(inst) {
      if (!inst) return null;
      var touch = null;
      var touchVia = '';
      try {
        if (inst.currentTouchCamera) { touch = inst.currentTouchCamera; touchVia = 'currentTouchCamera'; }
        else if (inst.cameraControl) { touch = inst.cameraControl; touchVia = 'cameraControl'; }
      } catch (e0) { touch = null; }
      if (!touch || typeof touch.getMapPosByScreenPos !== 'function') return null;
      var cc = null;
      try { cc = antiqueCc(); } catch (e1) { cc = null; }
      if (!cc) { try { cc = (logicWinOf() || {}).cc || null; } catch (e2) { cc = null; } }
      var ctr = campPeekScreenCenterOf(cc);
      if (ctr.x === null || ctr.y === null) return null;
      var arg = { x: ctr.x, y: ctr.y };
      try {
        var Vec2Ctor = (cc && typeof cc.Vec2 === 'function') ? cc.Vec2 : null;
        if (Vec2Ctor) arg = new Vec2Ctor(ctr.x, ctr.y);
      } catch (e3) { arg = { x: ctr.x, y: ctr.y }; }
      try {
        var gp = touch.getMapPosByScreenPos(arg);
        if (gp && typeof gp.x === 'number' && isFinite(gp.x)) {
          var gy = (typeof gp.y === 'number' && isFinite(gp.y)) ? gp.y : 0;
          var gz = (typeof gp.z === 'number' && isFinite(gp.z)) ? gp.z : -gy;
          return {
            x: gp.x, y: gy, z: gz,
            via: 'ground-center:getMapPosByScreenPos',
            touchVia: touchVia,
            screen: { x: ctr.x, y: ctr.y, source: ctr.source }
          };
        }
      } catch (e4) { warnSwallowed('41-mobcamp-reply-peek/campPeekGroundCenterOf', e4); }
      return null;
    }

    function campPeekOriginOf() {
      var out = {
        x: null, y: null, z: null, ortho: null, via: 'none',
        gridX: null, gridY: null, gridVia: '', camVia: '',
        ground: null, groundVia: '', screen: null, touchVia: '', fallbackCameraNode: false
      };
      var cam = campPeekCameraOf();
      out.camVia = cam.via || '';
      if (cam.inst) {
        try {
          var cur0 = cam.inst.currentCamera;
          var oh = cur0 ? cur0.orthoHeight : null;
          if (typeof oh === 'number' && isFinite(oh) && oh > 0) out.ortho = oh;
        } catch (eOh) { warnSwallowed('41-mobcamp-reply-peek/campPeekOriginOf', eOh); }
        var gc = null;
        try { gc = campPeekGroundCenterOf(cam.inst); } catch (eG) { gc = null; }
        if (gc) {
          out.x = gc.x; out.y = gc.y; out.z = gc.z;
          out.via = gc.via;
          out.groundVia = gc.via;
          out.ground = { x: gc.x, y: gc.y, z: gc.z };
          out.screen = gc.screen || null;
          out.touchVia = gc.touchVia || '';
        }
        if (out.x === null) {
          try {
            var cur = cam.inst.currentCamera;
            var pos = (cur && cur.node) ? cur.node.position : null;
            if (pos && typeof pos.x === 'number' && isFinite(pos.x)) {
              out.x = pos.x;
              out.y = (typeof pos.y === 'number' && isFinite(pos.y)) ? pos.y : 0;
              out.z = (typeof pos.z === 'number' && isFinite(pos.z)) ? pos.z : 0;
              out.via = 'fallback:camera-node-position';
              out.fallbackCameraNode = true;
            }
          } catch (e0) { warnSwallowed('41-mobcamp-reply-peek/campPeekOriginOf', e0); }
        }
      }
      if (out.x === null) {
        var pg = campPeekPlayerGridOf();
        if (pg) {
          var w = campPeekGridToWorld(pg.x, pg.y);
          if (w && typeof w.x === 'number') {
            out.x = w.x; out.y = w.y; out.z = w.z;
            out.gridX = pg.x; out.gridY = pg.y;
            out.via = 'player-grid-world(' + pg.via + '+' + w.via + ')';
          }
        }
      }
      if (out.gridX === null && out.ground) {
        var gg = campPeekGroundToGrid(out.ground);
        if (gg) { out.gridX = gg.x; out.gridY = gg.y; out.gridVia = gg.via; }
      }
      if (out.gridX === null && out.x !== null) {
        var g = campPeekWorldToGrid(out.x, out.z);
        if (g) { out.gridX = g.x; out.gridY = g.y; out.gridVia = out.gridVia || g.via; }
      }
      return out;
    }

    function campPeekCurrentPosOf() {
      var out = { x: null, y: null, z: null, ortho: null, via: 'none', ground: null, groundVia: '' };
      var cam = campPeekCameraOf();
      if (cam.inst) {
        try {
          var cur = cam.inst.currentCamera;
          var pos = (cur && cur.node) ? cur.node.position : null;
          if (pos && typeof pos.x === 'number') {
            out.x = pos.x;
            out.y = (typeof pos.y === 'number') ? pos.y : 0;
            out.z = (typeof pos.z === 'number') ? pos.z : 0;
            out.via = 'currentCamera.node.position';
          }
          try {
            var oh = cur ? cur.orthoHeight : null;
            if (typeof oh === 'number' && isFinite(oh)) out.ortho = oh;
          } catch (eOh) { warnSwallowed('41-mobcamp-reply-peek/campPeekCurrentPosOf', eOh); }
        } catch (e0) { warnSwallowed('41-mobcamp-reply-peek/campPeekCurrentPosOf', e0); }
        var cg = null;
        try { cg = campPeekGroundCenterOf(cam.inst); } catch (e1) { cg = null; }
        if (cg) {
          out.ground = { x: cg.x, y: cg.y, z: cg.z };
          out.groundVia = cg.via;
        }
      }
      return out;
    }

    function campPeekGroundDeltaOf(a, b) {
      if (!a || !b) return null;
      if (typeof a.x !== 'number' || typeof b.x !== 'number') return null;
      var dx = b.x - a.x;
      var az = (typeof a.z === 'number' && isFinite(a.z)) ? a.z : -(typeof a.y === 'number' ? a.y : 0);
      var bz = (typeof b.z === 'number' && isFinite(b.z)) ? b.z : -(typeof b.y === 'number' ? b.y : 0);
      var dz = bz - az;
      var dist = Math.sqrt(dx * dx + dz * dz);
      if (!isFinite(dist)) return null;
      return {
        deltaX: Math.round(dx * 100) / 100,
        deltaZ: Math.round(dz * 100) / 100,
        distance: Math.round(dist * 100) / 100
      };
    }

