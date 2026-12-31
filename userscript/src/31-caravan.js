  var CaravanProto = (function () {
    function exportOf(name) {
      var win = logicWinOf();
      var out = { found: false, value: null, via: '' };
      try {
        var cc = win && win.cc ? win.cc : null;
        if (cc && cc[name] !== undefined && cc[name] !== null) { out.found = true; out.value = cc[name]; out.via = 'cc-name'; return out; }
        var sv = sysExportOfTop(win, name, protoPathHintsOf(name));
        if (sv !== null) { out.found = true; out.value = sv; out.via = 'sys-mod:' + name; return out; }
      } catch (e4) { warnSwallowed('31-caravan/exportOf', e4); }
      return out;
    }
    function mgrOf() {
      var names = ['DeliverGoodsSysManager', 'deliver_goods_system_manager', 'DeliverGoodsSystemManager'];
      for (var i = 0; i < names.length; i++) {
        var exp = exportOf(names[i]);
        if (exp.found && exp.value) {
          var v = exp.value;
          var cand = null;
          var _insVia = '';
          try { cand = v.instance || null; if (cand) _insVia = 'instance'; } catch (e) { cand = null; }
          if (!cand) { try { cand = v.Instance || null; if (cand) _insVia = 'Instance'; } catch (e2) { cand = null; } }
          if (!cand) { try { cand = v._instance || null; if (cand) _insVia = '_instance'; } catch (e3) { cand = null; } }
          if (!cand) { try { cand = v.Ins || null; if (cand) _insVia = 'Ins'; } catch (e4) { cand = null; } }
          if (!cand && (v.otherWagonDatas !== undefined || typeof v.getOtherWagonDatas === 'function')) { cand = v; _insVia = 'self'; }
          if (cand) return { mgr: cand, via: exp.via || '', name: names[i], insVia: _insVia };
        }
      }
      return { mgr: null, via: '', name: '', insVia: '' };
    }
    var _lastListReqAt = 0;
    var _listReqSeq = 0;
    function requestList(reason) {
      if (runtime.locked) return false;
      var winRL = logicWinOf();
      if (!winRL || !winRL.sg) return false;
      var now = Date.now();
      if (now - _lastListReqAt < CARAVAN_LIST_REQ_GAP_MS) return false;
      var found = mgrOf();
      if (!found.mgr) return false;
      var mgr = found.mgr;
      try {
        if (typeof mgr.requestOtherGoodsWagonDatas === 'function') {
          mgr.requestOtherGoodsWagonDatas(false);
          _lastListReqAt = now;
          _listReqSeq += 1;
          if (logThrottleOk('caravan/list-request', 30000)) {
            Logger.info('caravan/list-request', 'caravan list requested', { reason: String(reason || ''), via: found.via || '', reqSeq: _listReqSeq });
          }
          return true;
        }
      } catch (e) { warnSwallowed('31-caravan/requestList', e); }
      return false;
    }
    var _qualityMemo = {};
    function caravanListEnums(win) {
      return { personal: cfgEnumKeyTop(win, 'CaravanList'), alliance: cfgEnumKeyTop(win, 'AllianceCaravanList') };
    }

    var _goodsRowMemo = {};
    function goodsRowOf(metaId, preferAlliance) {
      if (metaId === null || metaId === undefined || metaId === '') return null;
      var key = String(metaId) + (preferAlliance ? 'A' : 'P');
      if (hasOwnOf(_goodsRowMemo, key)) return _goodsRowMemo[key];
      var row = null;
      try {
        var win = logicWinOf(), cc = win && win.cc;
        var cu = (cc && cc.ConfigUtils) || sysExportOfTop(win, 'ConfigUtils', ['config_utils2.ts', 'config_utils']);
        var en = caravanListEnums(win), ens = preferAlliance ? [en.alliance, en.personal] : [en.personal, en.alliance];
        for (var i = 0; i < ens.length && !row; i++) {
          row = cu && cu.GetRawConfigById ? (cu.GetRawConfigById(ens[i], Number(metaId)) || cu.GetRawConfigById(ens[i], String(metaId))) : null;
        }
      } catch (e3) { warnSwallowed('31-c/rw', e3); }
      _goodsRowMemo[key] = row;
      return row;
    }
    function goodsQualityOf(metaId, preferAlliance) {
      var row = goodsRowOf(metaId, preferAlliance), q = row && Number(row.quality);
      return isFinite(q) ? q : null;
    }
    // decode 依据：alliance_caravan.ts / deliver_goods proxy · onPlunderLocationLost / getGoodsLocalData
    // —— bePlunderCount >= caravanPlunderCount（回退 CaravanSetting.maxLootTime / 2）即不可再被掠夺。
    function plunderCapOf(metaId) {
      var v = parseInt(String((goodsRowOf(metaId, true) || {}).caravanPlunderCount), 10);
      return v > 0 ? v : 2;
    }
    function listOf(mgr) {
      if (!mgr) return { other: [], alliance: null };
      var other = [];
      try { if (typeof mgr.getOtherWagonDatas === 'function') other = mgr.getOtherWagonDatas() || []; } catch (e) { other = []; }
      if (!Array.isArray(other) || other.length === 0) {
        try { if (Array.isArray(mgr.otherWagonDatas)) other = mgr.otherWagonDatas; } catch (e2) { other = []; }
      }
      var alliance = null;
      try { if (typeof mgr.getAllianceWagonDatas === 'function') alliance = mgr.getAllianceWagonDatas(); } catch (e3) { alliance = null; }
      if (!alliance) { try { alliance = mgr.allianceWagonDatas || null; } catch (e4) { alliance = null; } }
      return { other: Array.isArray(other) ? other : [], alliance: alliance };
    }
    function localSettingNumOf(mgr, name) {
      var win = logicWinOf();
      var cu = cfgUtilsTop(win);
      var key = cfgEnumKeyTop(win, 'CaravanSetting');
      var rows = null;
      try { rows = (cu && typeof cu.GetCfgRawList === 'function') ? cu.GetCfgRawList(key) : null; } catch (e3) { rows = null; }
      // 游戏 getLocalSettingValue 内部直接读 CaravanSetting 表；表未加载（启动期 getCfgRawList 为 null）会抛 null.length，先判可用。
      if (!Array.isArray(rows)) return null;
      try {
        if (mgr && typeof mgr.getLocalSettingValue === 'function') {
          var v = protoNum(mgr.getLocalSettingValue(name));
          if (v !== null) return v;
        }
      } catch (e0) { warnSwallowed('31-caravan/localSettingNumOf', e0); }
      try {
        for (var i = 0; i < rows.length; i++) {
          var r = rows[i];
          if (!r) continue;
          if (String(r.name) === String(name)) {
            var n = protoNum(r.value);
            if (n !== null) return n;
          }
        }
      } catch (e4) { warnSwallowed('31-caravan/localSettingNumOf', e4); }
      return null;
    }

    var POS_INTERP_VIA = { mapUtils: 'interp+MapUtils', linear: 'interp-linear' };

    function caravanLogicWin() { return logicWinOf(); }

    function serverNowMsCaravan() {
      var out = { ms: null, via: 'none' };
      function fromHolder(h, tag) {
        if (!h) return null;
        var v = safeFieldOf(h, 'serverCurrTime');
        var n = protoNum(v);
        if (n === null || !isFinite(n) || n <= 0) return null;
        out.via = tag + (n < 1e11 ? '(s->ms)' : '(ms)');
        return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
      }
      try {
        var cc = antiqueCc();
        if (cc && cc.CommonData) {
          var cd = null;
          try { cd = cc.CommonData.instance || cc.CommonData.Instance || cc.CommonData; } catch (e0) { cd = null; }
          var v1 = fromHolder(cd, 'cc.CommonData.instance.serverCurrTime');
          if (v1 !== null) { out.ms = v1; return out; }
        }
      } catch (e1) { warnSwallowed('31-caravan/serverNowMsCaravan', e1); }
      try {
        var ex = exportOf('CommonData');
        if (ex.found && ex.value) {
          var ins = null;
          try { ins = ex.value.instance || ex.value.Instance || ex.value._instance || ex.value; } catch (e2) { ins = null; }
          var v2 = fromHolder(ins, 'export.CommonData.instance.serverCurrTime');
          if (v2 !== null) { out.ms = v2; return out; }
        }
      } catch (e3) { warnSwallowed('31-caravan/serverNowMsCaravan', e3); }
      try {
        var cc2 = antiqueCc();
        var sM = (cc2 && cc2.S) ? cc2.S : null;
        var sIns = null;
        try { sIns = sM ? (sM.Instance || sM.instance || null) : null; } catch (e4) { sIns = null; }
        var v3 = fromHolder(sIns, 'cc.S.Instance.serverCurrTime');
        if (v3 !== null) { out.ms = v3; return out; }
      } catch (e5) { warnSwallowed('31-caravan/serverNowMsCaravan', e5); }
      return out;
    }

    function mapUtilsCaravan() {
      try {
        var cc = antiqueCc();
        if (cc && cc.MapUtils && typeof cc.MapUtils.gridPosToWorldPos === 'function') return cc.MapUtils;
      } catch (e0) { warnSwallowed('31-caravan/mapUtilsCaravan', e0); }
      try {
        var ex = exportOf('MapUtils');
        if (ex.found && ex.value && typeof ex.value.gridPosToWorldPos === 'function') return ex.value;
      } catch (e1) { warnSwallowed('31-caravan/mapUtilsCaravan', e1); }
      return null;
    }

    function armyMarchOf(a, a0, nowOverride) {
      function n(v) { return protoNum(v); }
      var o = { sx: null, sy: null, ex: null, ey: null, endT: null, totalT: null, startT: null, src: '', remainTime: null, remainSrc: '' };
      try {
        o.sx = n(a && a.startX); o.sy = n(a && a.startY);
        o.ex = n(a && a.endX); o.ey = n(a && a.endY);
        if (o.sx !== null && o.sy !== null && o.ex !== null && o.ey !== null) o.src = 'PsMapArmy.startX/endX';
      } catch (e0) { warnSwallowed('31-caravan/armyMarchOf', e0); }
      if (o.sx === null || o.sy === null || o.ex === null || o.ey === null) {
        try {
          var s2 = n(a && a.startGridX), s3 = n(a && a.startGridY), e2 = n(a && a.endGridX), e3 = n(a && a.endGridY);
          if (s2 === null || s3 === null || e2 === null || e3 === null) {
            var s4 = n(a0 && a0.startGridX), s5 = n(a0 && a0.startGridY), e4 = n(a0 && a0.endGridX), e5 = n(a0 && a0.endGridY);
            if (s2 === null && s4 !== null) { s2 = s4; s3 = s5; }
            if (e2 === null && e4 !== null) { e2 = e4; e3 = e5; }
          }
          if (s2 !== null && s3 !== null && e2 !== null && e3 !== null) {
            o.sx = s2; o.sy = s3; o.ex = e2; o.ey = e3; o.src = 'startGridX/endGridX';
          }
        } catch (e1) { warnSwallowed('31-caravan/armyMarchOf', e1); }
      }
      try {
        o.endT = n(a && a.endTime);
        if (o.endT === null) o.endT = n(a0 && a0.endTime);
        o.totalT = n(a && a.totalTime);
        if (o.totalT === null) o.totalT = n(a0 && a0.totalTime);
        o.startT = n(a && a.startTime);
        if (o.startT === null) o.startT = n(a0 && a0.startTime);
        // 服务端时间字段可能是秒（< 1e11）或毫秒；统一成毫秒，避免与 totalTime 混单位。
        if (o.endT !== null && o.endT > 0 && o.endT < 1e11) o.endT = o.endT * 1000;
        if (o.startT !== null && o.startT > 0 && o.startT < 1e11) o.startT = o.startT * 1000;
        // 真机 PsMapArmy（GcCaravanTradeArmy.mapArmy）没有 endTime/startTime，只有
        // remainTime（剩余毫秒）+ totalTime（总时长毫秒）。此时用「现在 + 剩余」反推 endT：
        //   endT = nowServerMs + remainTime；startT = endT - totalT
        // 这样 ratio = (now - startT) / totalT = 1 - remainTime / totalT，与真机日志
        // computed ratio（.9227 = 1 - 180000/2325545 一类）同口径。
        o.remainTime = n(a && a.remainTime);
        if (o.remainTime === null) o.remainTime = n(a0 && a0.remainTime);
        if (o.endT === null && o.remainTime !== null && o.totalT !== null && o.totalT > 0) {
          var endNowMs = (typeof nowOverride === 'number' && isFinite(nowOverride)) ? nowOverride : serverNowMsCaravan().ms;
          if (endNowMs === null || endNowMs === undefined || !isFinite(endNowMs)) endNowMs = Date.now();
          // 个别字段来源可能是秒（remainTime 远小于总时长），此时按秒换算；正常毫秒不动。
          var remainMs = o.remainTime;
          if (o.totalT !== null && remainMs > 0 && remainMs < (o.totalT / 100)) remainMs = remainMs * 1000;
          o.remainTimeMs = remainMs;
          o.endT = endNowMs + remainMs;
          o.remainSrc = 'endT=now+remainTime(ms-normalized)';
          o.src = (o.src ? (o.src + '+') : '') + 'remainTime/totalTime';
        }
        if (o.startT === null && o.endT !== null && o.totalT !== null) o.startT = o.endT - o.totalT;
      } catch (e2) { warnSwallowed('31-caravan/n', e2); }
      return o;
    }

    // 沿路线插值：m 可以是 armyMarchOf 的结果，也可以是 locCachePutRoute 存下来的 route 快照。
    function armyGridAtMarch(m, nowOverride) {
      var out = { x: null, y: null, via: '', ratio: null };
      if (!m || m.sx === null || m.sy === null || m.ex === null || m.ey === null) return out;
      var nowMs = (typeof nowOverride === 'number' && isFinite(nowOverride)) ? nowOverride : serverNowMsCaravan().ms;
      if (nowMs === null || nowMs === undefined || m.endT === null || m.totalT === null || !(m.totalT > 0)) return out;
      var startTs = m.endT - m.totalT;
      var raw = (nowMs - startTs) / m.totalT;
      var ratio = raw < 0 ? 0 : (raw > 1 ? 1 : raw);
      out.ratio = ratio;
      var mu = mapUtilsCaravan();
      if (mu && typeof mu.gridPosToWorldPos === 'function' && typeof mu.worldPosToGridPos === 'function') {
        try {
          var ws = mu.gridPosToWorldPos(m.sx, m.sy);
          var we = mu.gridPosToWorldPos(m.ex, m.ey);
          if (ws && we && typeof ws.x === 'number' && typeof we.x === 'number') {
            var wy1 = (typeof ws.z === 'number') ? ws.z : -(protoNum(ws.y) || 0);
            var wy2 = (typeof we.z === 'number') ? we.z : -(protoNum(we.y) || 0);
            var wp = { x: ws.x + (we.x - ws.x) * ratio, y: 0, z: wy1 + (wy2 - wy1) * ratio };
            var g = mu.worldPosToGridPos(wp);
            if (g) {
              var gx = protoNum(g.x), gy = protoNum(g.y);
              if (gx !== null && gy !== null) {
                out.x = Math.floor(gx); out.y = Math.floor(gy); out.via = POS_INTERP_VIA.mapUtils;
                return out;
              }
            }
          }
        } catch (eMu0) { warnSwallowed('31-caravan/armyGridAtMarch', eMu0); }
      }
      out.x = Math.floor(m.sx + (m.ex - m.sx) * ratio);
      out.y = Math.floor(m.sy + (m.ey - m.sy) * ratio);
      out.via = POS_INTERP_VIA.linear;
      return out;
    }

    function armyCurrentGridOf(a, a0, nowOverride) {
      var m = armyMarchOf(a, a0, nowOverride);
      return armyGridAtMarch(m, nowOverride);
    }

    // 路线快照：马车的位置不是身份，路线才是。存下来后每次读取用当前 serverNow 重算坐标。
    function locRouteOf(a, a0, nowMsOverride) {
      var m = armyMarchOf(a, a0, nowMsOverride);
      if (m.sx === null || m.sy === null || m.ex === null || m.ey === null) return null;
      if (m.endT === null || m.totalT === null || !(m.totalT > 0)) return null;
      return {
        sx: m.sx, sy: m.sy, ex: m.ex, ey: m.ey,
        endT: m.endT, totalT: m.totalT, startT: m.endT - m.totalT,
        remainTime: m.remainTime, remainSrc: m.remainSrc || '',
        src: m.src || ''
      };
    }

    function armyStaticGridOf(a, a0) {
      var out = { x: null, y: null, via: '' };
      function take(nx, ny, via) {
        var px = protoNum(nx), py = protoNum(ny);
        if (px === null || py === null) return false;
        out.x = Math.round(px); out.y = Math.round(py); out.via = via;
        return true;
      }
      try { if (take(a && a.gridX, a && a.gridY, 'army.gridX/Y')) return out; } catch (e0) { }
      try { if (take(a0 && a0.gridX, a0 && a0.gridY, 'MapArmy.gridX/Y')) return out; } catch (e1) { }
      try { if (take(a0 && a0.startGridX, a0 && a0.startGridY, 'MapArmy.startGridX/Y')) return out; } catch (e2) { }
      try { if (take(a && a.startGridX, a && a.startGridY, 'march.startGridX/Y')) return out; } catch (e3) { }
      try { if (take(a && a.startX, a && a.startY, 'startX/Y')) return out; } catch (e4) { }
      try { if (take(a0 && a0.startX, a0 && a0.startY, 'MapArmy.startX/Y')) return out; } catch (e5) { }
      try { if (take(a && a.endGridX, a && a.endGridY, 'march.endGridX/Y')) return out; } catch (e6) { }
      try { if (take(a && a.endX, a && a.endY, 'endX/Y')) return out; } catch (e7) { }
      return out;
    }

    function armyPositionsOf() {
      var out = {};
      var diag = { total: 0, wagonRows: 0, interp: 0, staticPos: 0, noPos: 0, routeSaved: 0 };
      function put(keysArg, px, py, via, extra) {
        var nx = protoNum(px);
        var ny = protoNum(py);
        if (nx === null || ny === null) return;
        (keysArg || []).forEach(function (kv) {
          if (kv === null || kv === undefined) return;
          // 统一正规化：Int64（{low,high} / Long）不能走裸 String()，否则键是 '[object Object]'。
          var ks = idTextOf(kv);
          if (ks === '' || ks === '0' || ks === 'undefined') return;
          if (!out[ks]) {
            out[ks] = { x: Math.round(nx), y: Math.round(ny), via: via, posKind: 'army' };
            if (extra) {
              if (typeof extra.ratio === 'number') out[ks].ratio = Math.round(extra.ratio * 1000) / 1000;
              if (extra.wagonId) out[ks].wagonId = extra.wagonId;
            }
          }
        });
      }
      try {
        var win = logicWinOf();
        var cls = sysExportOfTop(win, 'MapArmyManager', ['chunks:///_virtual/MapArmyManager.ts', 'MapArmyManager.ts', 'MapArmyManager']);
        var inst = null;
        if (cls) {
          try { inst = cls.instance || cls.Instance || cls._instance || null; } catch (e0) { inst = null; }
          if (!inst) inst = cls;
        }
        if (!inst) { try { if (win && win.cc && win.cc.MapArmyManager) inst = win.cc.MapArmyManager.instance || win.cc.MapArmyManager; } catch (e1) { inst = null; } }
        var ad = inst ? (inst.armyDatas || inst._armyDatas || null) : null;
        if (!ad) return out;
        var nowMs = serverNowMsCaravan().ms;
        var each = function (a0) {
          if (!a0 || typeof a0 !== 'object') return;
          diag.total++;
          var a = (a0.marchData && typeof a0.marchData === 'object') ? a0.marchData : a0;
          var cur = armyCurrentGridOf(a, a0, nowMs);
          var pos = cur;
          if (pos.x === null || pos.y === null) pos = armyStaticGridOf(a, a0);
          if (pos.x === null || pos.y === null) { diag.noPos++; return; }
          if (cur.x !== null && cur.y !== null) diag.interp++; else diag.staticPos++;
          var ids = [];
          try { ids.push(a.uid, a.id, a.armyId, a.caravanId, a.marchQueueId, a0.uid, a0.id, a0.armyId, a0.caravanId, a0.marchQueueId); } catch (eIds0) { }
          var allyKeys = [];
          var wagonIds = [];
          var wagonId = '';
          try { wagonIds.push(a.caravanId, a0.caravanId); } catch (eWid0) { }
          try {
            var ct = (a.caravanTrade && typeof a.caravanTrade === 'object' ? a.caravanTrade : (a0.caravanTrade || null));
            var at2 = (a.allianceCaravanTrade && typeof a.allianceCaravanTrade === 'object' ? a.allianceCaravanTrade : (a0.allianceCaravanTrade || null));
            var cp = (a.caravanPlunder && typeof a.caravanPlunder === 'object' ? a.caravanPlunder : (a0.caravanPlunder || null));
            var ap = (a.allianceCaravanPlunder && typeof a.allianceCaravanPlunder === 'object' ? a.allianceCaravanPlunder : (a0.allianceCaravanPlunder || null));
            var hasWagon = !!(ct || at2 || cp || ap);
            if (hasWagon) diag.wagonRows++;
            [ct, cp].forEach(function (obj) {
              if (!obj || typeof obj !== 'object') return;
              ids.push(obj.id, obj.caravanId, obj.wagonId);
              wagonIds.push(obj.id, obj.caravanId, obj.wagonId);
              if (obj.trade && typeof obj.trade === 'object') { ids.push(obj.trade.id, obj.trade.caravanId); wagonIds.push(obj.trade.id, obj.trade.caravanId); }
            });
            [at2, ap].forEach(function (obj) {
              if (!obj || typeof obj !== 'object') return;
              ids.push(obj.caravanId, obj.id);
              wagonIds.push(obj.caravanId, obj.id);
              var aidS = '';
              try { aidS = String(protoNum(obj.allianceId) !== null ? protoNum(obj.allianceId) : (obj.allianceId || '')); } catch (eAid) { aidS = ''; }
              var metaS = '';
              try { metaS = String(obj.metaId === undefined || obj.metaId === null ? '' : obj.metaId); } catch (eMid) { metaS = ''; }
              if (aidS !== '' && metaS !== '') allyKeys.push('alliance|' + aidS + '|' + metaS);
            });
            if (ct && ct.id !== undefined && ct.id !== null) wagonId = idTextOf(ct.id);
          } catch (eCp) { warnSwallowed('31-caravan/put', eCp); }
          put(ids, pos.x, pos.y, pos.via, { ratio: cur.ratio, wagonId: wagonId });
          if (allyKeys.length > 0) put(allyKeys, pos.x, pos.y, pos.via, { ratio: cur.ratio, wagonId: wagonId });
          // 马车行按 caravanId 另存路线快照，后续读取用当前 serverNow 重算（不是只存这一拍的 x/y）。
          if (wagonIds.length > 0) {
            var routeA = null;
            try { routeA = locRouteOf(a, a0, nowMs); } catch (eRouteA) { routeA = null; }
            if (routeA) {
              var savedAny = 0;
              wagonIds.forEach(function (wv) {
                var wk = idTextOf(wv);
                if (wk === '' || wk === '0' || wk === 'undefined' || wk === 'null' || wk === 'NaN') return;
                if (locCachePutRoute(wk, routeA, 'armyDatas-route', '')) savedAny++;
              });
              if (savedAny > 0) diag.routeSaved++;
            }
          }
        };
        if (isMapLike(ad)) ad.forEach(function (v) { each(v); });
        else if (ad && typeof ad === 'object') Object.keys(ad).forEach(function (k) { each(ad[k]); });
      } catch (eAll) { warnSwallowed('31-caravan/put', eAll); }
      try { out.__diag = diag; } catch (eD) { }
      return out;
    }

    var LOC_MSG_KEYS = {
      CgCaravanTradeArmy: 7033, GcCaravanTradeArmy: 7034,
      CgTradeDetailInfo: 7037, GcTradeDetailInfo: 7038,
      CgAllianceCaravanTradeArmy: 10371, GcAllianceCaravanTradeArmy: 10372
    };
    var LOC_ID_MIN_GAP_MS = 4000;
    var LOC_GLOBAL_MIN_GAP_MS = 400;
    var LOC_MAX_PER_ROUND = 20;
    var LOC_CACHE_TTL_MS = 20000;
    // 位置回包失败却拿不到 caravanId 时（status!=0 且 caravanId 为空），旧的 invalidIds 记不上，
    // 只能按「最近一次发出的请求」归属失败并退避，否则同一马车会每拍重发。
    var LOC_FAIL_BACKOFF_MS = 60000;
    var LOC_FAIL_PENDING_MS = 15000;
    // 有路线快照时不再按 20s 丢——路线到终点后再留 120s，且至少留 10 分钟
    // （不然马车开出去几十秒就从候选里「找不到」了）。
    var LOC_ROUTE_END_GRACE_MS = 120000;
    var LOC_ROUTE_MIN_TTL_MS = 600000;
    var CARAVAN_LIST_REQ_GAP_MS = 10000;
    var caravanLoc = {
      cache: {},
      sentAt: {},
      sent: 0, replies: 0, cacheHits: 0,
      lastSendAt: 0, lastReplyAt: 0,
      skipped: 0, lastSkip: '', roundCap: 0,
      failUntil: {}, lastReqId: '', lastReqAt: 0,
      bound: false, bindVia: '', bindKeys: {}, bindErr: '', bindAt: 0, handlers: [],
      lastReply: null, lastErr: '', lastReadKeys: 0,
      statusCounts: { zero: 0, one: 0, other: 0 }
    };

    function caravanProfileIdOf() {
      try { return runtime.currentProfileId ? String(runtime.currentProfileId) : ''; } catch (e) { return ''; }
    }

    // 重新登录 / 切档后，旧的路线锚点（endT 基于旧登录的服务器时间）必须丢弃，否则位置会停/偏。
    function resetLocCache(reason) {
      var pidNow = caravanProfileIdOf();
      var prevPid = runtime.caravanLocProfileId;
      runtime.caravanLocProfileId = pidNow;
      // 登录复检会因场景切换反复触发：同一档案不重复清缓存，只有换档/首次/强制才清。
      if (String(reason || '') !== 'force' && prevPid !== undefined && String(prevPid) === String(pidNow)) {
        return 0;
      }
      var n = 0;
      try { n = Object.keys(caravanLoc.cache || {}).length; } catch (e0) { n = 0; }
      caravanLoc.cache = {};
      caravanLoc.sentAt = {};
      caravanLoc.lastSendAt = 0;
      caravanLoc.lastReplyAt = 0;
      caravanLoc.failUntil = {};
      caravanLoc.lastReqId = '';
      caravanLoc.lastReqAt = 0;
      caravanLoc.statusCounts = { zero: 0, one: 0, other: 0 };
      Logger.info('caravan/loc-reset', 'caravan loc cache reset', { reason: String(reason || ''), cleared: n });
      return n;
    }

    function locMaskId(v) {
      var s = '';
      try { s = (v === null || v === undefined) ? '' : String(typeof v === 'object' && typeof v.valueOf === 'function' ? v.valueOf() : v); } catch (e0) { s = ''; }
      return maskMiddle(s);
    }

    function locIdStr(v) {
      if (v === null || v === undefined) return '';
      if (typeof v === 'string') return /Infinity/.test(v) ? '' : v;
      if (typeof v === 'number') return isFinite(v) ? String(v) : '';
      try {
        if (typeof v.toString === 'function') {
          var s = String(v.toString());
          if (s !== '' && s !== '[object Object]' && s.indexOf('NaN') === -1 && s.indexOf('Infinity') === -1 && s !== 'undefined' && s !== 'null') return s;
        }
      } catch (e0) { warnSwallowed('31-caravan/locIdStr', e0); }
      var n = protoNum(v);
      return (n !== null) ? String(n) : '';
    }

    function locRawKindOf(v) {
      if (v === null || v === undefined) return 'null';
      if (typeof v === 'string') return 'string';
      if (typeof v === 'number') return 'number';
      if (typeof v === 'object') {
        try {
          var cn = (v.constructor && v.constructor.name) ? String(v.constructor.name) : '';
          if (cn) return 'object:' + cn;
        } catch (e0) { warnSwallowed('31-caravan/locRawKindOf', e0); }
        return 'object';
      }
      return typeof v;
    }

    function locRawUsable(v) {
      if (v === null || v === undefined) return false;
      if (typeof v === 'object') return true;
      if (typeof v === 'number') return isFinite(v);
      return false;
    }

    function locSg() {
      try { var win = caravanLogicWin(); if (win && win.sg) { locSg._via = 'logicWin.sg'; return win.sg; } } catch (e0) { warnSwallowed('31-caravan/locSg', e0); }
      try { if (typeof globalThis !== 'undefined' && globalThis && globalThis.sg) { locSg._via = 'globalThis.sg'; return globalThis.sg; } } catch (e1) { warnSwallowed('31-caravan/locSg', e1); }
      try { if (typeof window !== 'undefined' && window && window.sg) { locSg._via = 'window.sg'; return window.sg; } } catch (e2) { warnSwallowed('31-caravan/locSg', e2); }
      try { var cc = antiqueCc(); if (cc && cc.sg) { locSg._via = 'cc.sg'; return cc.sg; } } catch (e3) { warnSwallowed('31-caravan/locSg', e3); }
      locSg._via = 'none';
      return null;
    }

    function locMsgMgr() {
      try {
        var ex = exportOf('MsgMgr');
        if (ex.found && ex.value) {
          var v = ex.value;
          try { if (v.Instance && typeof v.Instance.sendMsg === 'function') return v.Instance; } catch (e0) { }
          try { if (v.instance && typeof v.instance.sendMsg === 'function') return v.instance; } catch (e1) { }
          try { if (typeof v.sendMsg === 'function') return v; } catch (e2) { }
        }
      } catch (e3) { warnSwallowed('31-caravan/locMsgMgr', e3); }
      try {
        var cc = antiqueCc();
        if (cc && cc.MsgMgr) {
          if (typeof cc.MsgMgr.sendMsg === 'function') return cc.MsgMgr;
          if (cc.MsgMgr.Instance && typeof cc.MsgMgr.Instance.sendMsg === 'function') return cc.MsgMgr.Instance;
        }
      } catch (e4) { warnSwallowed('31-caravan/locMsgMgr', e4); }
      return null;
    }

    function locNotifier() {
      try {
        var win = caravanLogicWin();
        var cc = antiqueCc();
        if (cc && cc.Notifier && typeof cc.Notifier.listen === 'function') return cc.Notifier;
        if (win && win.Notifier && typeof win.Notifier.listen === 'function') return win.Notifier;
      } catch (e0) { warnSwallowed('31-caravan/locNotifier', e0); }
      try {
        var ex = exportOf('Notifier');
        if (ex.found && ex.value && typeof ex.value.listen === 'function') return ex.value;
      } catch (e1) { warnSwallowed('31-caravan/locNotifier', e1); }
      return null;
    }

    function locMsgKey(name) {
      var out = { key: null, via: 'none' };
      try {
        var cc = antiqueCc();
        if (cc && cc.MsgType && cc.MsgType[name] !== undefined && cc.MsgType[name] !== null) {
          var n = protoNum(cc.MsgType[name]);
          if (n !== null) { out.key = n; out.via = 'cc.MsgType'; return out; }
        }
      } catch (e0) { warnSwallowed('31-caravan/locMsgKey', e0); }
      try {
        var ex = exportOf('MsgType');
        if (ex.found && ex.value && ex.value[name] !== undefined && ex.value[name] !== null) {
          var n2 = protoNum(ex.value[name]);
          if (n2 !== null) { out.key = n2; out.via = 'export.MsgType'; return out; }
        }
      } catch (e1) { warnSwallowed('31-caravan/locMsgKey', e1); }
      if (hasOwnOf(LOC_MSG_KEYS, name)) { out.key = LOC_MSG_KEYS[name]; out.via = 'fallback-number'; }
      return out;
    }

    function locInt64Ctor() {
      var out = { ctor: null, via: '' };
      try { var win = caravanLogicWin(); if (win && typeof win.Int64 === 'function') { out.ctor = win.Int64; out.via = 'logicWin.Int64'; return out; } } catch (e0) { }
      try { if (typeof globalThis !== 'undefined' && typeof globalThis.Int64 === 'function') { out.ctor = globalThis.Int64; out.via = 'globalThis.Int64'; return out; } } catch (e1) { }
      try { var cc = antiqueCc(); if (cc && typeof cc.Int64 === 'function') { out.ctor = cc.Int64; out.via = 'cc.Int64'; return out; } } catch (e2) { }
      try { var ex = exportOf('Int64'); if (ex.found && typeof ex.value === 'function') { out.ctor = ex.value; out.via = 'export.Int64'; return out; } } catch (e3) { }
      return out;
    }

    function ensureLocBound(reason) {
      var now = Date.now();
      if (caravanLoc.bound && (now - (caravanLoc.bindAt || 0)) < 10000) return true;
      var mm = null;
      try { mm = locMsgMgr(); } catch (e0) { warnSwallowed('31-caravan/ensureLocBound', e0); mm = null; }
      if (!mm) { caravanLoc.bindErr = 'no-msg-mgr'; return false; }
      var names = ['GcCaravanTradeArmy', 'GcAllianceCaravanTradeArmy'];
      var keys = {};
      var handlers = [];
      var via = '';
      var boundCount = 0;
      names.forEach(function (nm) {
        var k = null;
        try { k = locMsgKey(nm); } catch (e1) { warnSwallowed('31-caravan/ensureLocBound', e1); k = null; }
        if (!k || typeof k.key !== 'number') { keys[nm] = 'missing:' + (k && k.via ? k.via : 'none'); return; }
        keys[nm] = k.key;
        var kind = (nm === 'GcAllianceCaravanTradeArmy') ? 'alliance' : 'personal';
        var cb = function (bytes) { try { handleLocReply(kind, bytes, nm); } catch (e2) { warnSwallowed('31-caravan/handleLocReply#cb', e2); } };
        var one = false;
        if (typeof mm.regMsgHandler === 'function') {
          try { mm.regMsgHandler(k.key, cb, null); one = true; via = 'msgMgr.regMsgHandler'; } catch (e3) { warnSwallowed('31-caravan/ensureLocBound#reg', e3); }
        }
        if (!one) {
          var nf = null;
          try { nf = locNotifier(); } catch (e4) { warnSwallowed('31-caravan/ensureLocBound', e4); nf = null; }
          if (nf && typeof nf.listen === 'function') {
            try { nf.listen('MSG_' + k.key, cb); one = true; via = 'notifier-listen'; } catch (e5) { warnSwallowed('31-caravan/ensureLocBound#listen', e5); }
          }
        }
        if (one) { boundCount++; handlers.push(nm + '=' + k.key); }
      });
      caravanLoc.bound = boundCount > 0;
      caravanLoc.bindAt = now;
      caravanLoc.bindVia = via || '';
      caravanLoc.bindKeys = keys;
      caravanLoc.handlers = handlers;
      caravanLoc.bindErr = boundCount > 0 ? '' : 'no-msgkey-or-reg';
      if (logThrottleOk('caravan/loc-reply-bound', 60000)) Logger.debug('caravan/location-reply', 'caravan loc-reply bound', { reason: String(reason || ''), bound: boundCount > 0, via: caravanLoc.bindVia, err: caravanLoc.bindErr });
      return boundCount > 0;
    }

    // ---- 位置缓存：一律按 caravanId 存 ----
    // 有路线快照（route）→ 每次读取用当前 serverNow 沿路线重算坐标（马车会动）；
    // 没有路线 → 短 TTL（20s）静态点回退。
    function locCacheGet(id) {
      var key = (id === null || id === undefined) ? '' : String(id);
      if (key === '') return null;
      var e = caravanLoc.cache[key];
      if (!e) return null;
      var pidNow = caravanProfileIdOf();
      if (e.profileId !== undefined && String(e.profileId) !== String(pidNow)) {
        try { delete caravanLoc.cache[key]; } catch (ePid) { }
        return null;
      }
      var now = Date.now();
      var age = now - (e.at || 0);
      if (e.route) {
        var nowMs = serverNowMsCaravan().ms;
        if (nowMs === null || nowMs === undefined || !isFinite(nowMs)) nowMs = now;
        var routeAlive = (nowMs <= (e.route.endT + LOC_ROUTE_END_GRACE_MS)) || (age <= LOC_ROUTE_MIN_TTL_MS);
        if (!routeAlive) { try { delete caravanLoc.cache[key]; } catch (e0) { } return null; }
        var g = armyGridAtMarch(e.route, nowMs);
        if (typeof g.x !== 'number' || typeof g.y !== 'number') return null;
        var ratio = (typeof g.ratio === 'number') ? g.ratio : null;
        return {
          x: g.x, y: g.y, via: e.via || ('route:' + (g.via || 'interp')), ratio: ratio,
          kind: e.kind || '', keyedBy: 'caravanId', isRoute: true,
          moving: (ratio !== null && ratio > 0 && ratio < 1),
          routeEndT: e.route.endT, routeTotalT: e.route.totalT, routeStartT: e.route.startT,
          routeSrc: e.route.src || '', routeRemainingSec: Math.max(0, Math.round((e.route.endT - nowMs) / 1000)),
          at: e.at || 0, ageMs: age, src: 'route'
        };
      }
      if (age > LOC_CACHE_TTL_MS) { try { delete caravanLoc.cache[key]; } catch (e1) { } return null; }
      if (typeof e.x !== 'number' || typeof e.y !== 'number') return null;
      return {
        x: e.x, y: e.y, via: e.via || 'loc-query', ratio: (typeof e.ratio === 'number' ? e.ratio : null),
        kind: e.kind || '', keyedBy: 'caravanId', isRoute: false, moving: false,
        routeEndT: null, routeTotalT: null, routeStartT: null, routeSrc: '', routeRemainingSec: null,
        at: e.at || 0, ageMs: age, src: 'point'
      };
    }

    function locCachePut(id, x, y, via, ratio, kind) {
      var key = (id === null || id === undefined) ? '' : String(id);
      if (key === '') return false;
      caravanLoc.cache[key] = {
        keyedBy: 'caravanId', kind: kind || '', at: Date.now(), src: 'point',
        profileId: caravanProfileIdOf(),
        x: x, y: y, via: via || 'loc-query', ratio: (typeof ratio === 'number' ? ratio : null),
        route: null
      };
      return true;
    }

    function locCachePutRoute(id, route, via, kind) {
      var key = (id === null || id === undefined) ? '' : String(id);
      if (key === '') return false;
      if (!route || route.sx === null || route.sy === null || route.ex === null || route.ey === null) return false;
      if (route.endT === null || route.totalT === null || !(route.totalT > 0)) return false;
      // 同一条路线（起终点 + 总时长一致）的锚点只会「越来越近」：remainTime 是相对值，
      // 每次读取同一个 mapArmy 快照都会把 endT 重新往后推，那样马车就永远停在原地。
      // 所以只接受更早（或相等）的 endT，旧的更早锚点保留。
      var prev = caravanLoc.cache[key];
      var pidNow = caravanProfileIdOf();
      var samePid = !prev || prev.profileId === undefined || String(prev.profileId) === String(pidNow);
      // 同一份 mapArmy 快照会被反复读取：起终点/总时长/剩余时间都一样时，保留更早的 endT 锚点，
      // 避免每次读取都把「剩余时间」重新往后推。换了登录档案或剩余时间变化（新快照）则接受新锚点。
      if (samePid && prev && prev.route && prev.route.totalT === route.totalT
        && prev.route.sx === route.sx && prev.route.sy === route.sy
        && prev.route.ex === route.ex && prev.route.ey === route.ey
        && prev.route.remainTime !== undefined && route.remainTime !== undefined
        && prev.route.remainTime === route.remainTime
        && prev.route.endT <= route.endT) {
        return true;
      }
      caravanLoc.cache[key] = {
        keyedBy: 'caravanId', kind: kind || '', at: Date.now(), src: 'route',
        profileId: pidNow,
        via: via || 'route', x: null, y: null, ratio: null,
        route: {
          sx: route.sx, sy: route.sy, ex: route.ex, ey: route.ey,
          endT: route.endT, totalT: route.totalT,
          startT: (typeof route.startT === 'number' ? route.startT : route.endT - route.totalT),
          remainTime: (route.remainTime === undefined ? null : route.remainTime),
          src: route.src || ''
        }
      };
      return true;
    }

    function locNetUtilsLocal() {
      try { var cc = antiqueCc(); if (cc && cc.NetUtils && typeof cc.NetUtils.UnpackageThriftMessageFromBytesArray === 'function') return cc.NetUtils; } catch (e0) { warnSwallowed('31-caravan/locNetUtilsLocal', e0); }
      try { var ex = exportOf('NetUtils'); if (ex.found && ex.value && typeof ex.value.UnpackageThriftMessageFromBytesArray === 'function') return ex.value; } catch (e1) { warnSwallowed('31-caravan/locNetUtilsLocal', e1); }
      return null;
    }

    function handleLocReply(kind, bytes, msgName) {
      var now = Date.now();
      var res = {
        kind: String(kind || ''), msgName: String(msgName || ''),
        unpacked: false, unpackVia: '', err: '',
        caravanId: '', allianceId: '', caravanIdMask: '', allianceIdMask: '',
        status: null, serverId: null, mapArmyKeys: [], mapArmyCount: 0,
        computedX: null, computedY: null, ratio: null, via: '',
        cached: false, cameraMoved: false, readOnly: true, at: now,
        // 位置一律按 caravanId 存路线快照（地图 x/y 只是瞬时派生坐标）
        keyedBy: 'caravanId', routeSaved: false, routeSrc: '', routeEndT: null,
        routeTotalT: null, routeRemainingSec: null, moving: false,
        positionAtReply: null, routeCleared: false
      };
      try {
        var sg = locSg();
        var cls = sg ? sg[msgName] : null;
        var nu = locNetUtilsLocal();
        var msg = null;
        if (!cls) res.err = 'no-sg-class';
        else if (!nu) res.err = 'no-net-utils';
        else {
          try {
            msg = nu.UnpackageThriftMessageFromBytesArray(bytes, cls);
            res.unpacked = !!msg;
            res.unpackVia = 'NetUtils.UnpackageThriftMessageFromBytesArray';
          } catch (e0) {
            res.err = truncText(errMsgOf(e0), 80);
          }
        }
        if (msg) {
          var cidRaw = safeFieldOf(msg, 'caravanId');
          var cidS = locIdStr(cidRaw);
          if (cidS === '' || cidS === 'undefined' || cidS === 'null' || cidS.indexOf('Infinity') !== -1) {
            var cidNum = protoNum(cidRaw);
            cidS = (cidNum !== null) ? String(cidNum) : '';
          }
          res.caravanId = cidS;
          res.caravanIdMask = locMaskId(res.caravanId);
          res.allianceId = locIdStr(safeFieldOf(msg, 'allianceId'));
          res.allianceIdMask = locMaskId(res.allianceId);
          res.status = protoNum(safeFieldOf(msg, 'status'));
          try {
            if (!caravanLoc.statusCounts) caravanLoc.statusCounts = { zero: 0, one: 0, other: 0 };
            if (res.status === 0) caravanLoc.statusCounts.zero++;
            else if (res.status === 1) caravanLoc.statusCounts.one++;
            else caravanLoc.statusCounts.other++;
          } catch (eSc) { warnSwallowed('31-caravan/handleLocReply', eSc); }
          res.serverId = protoNum(safeFieldOf(msg, 'serverId'));
          var mapArmy = safeFieldOf(msg, 'mapArmy') || null;
          res.mapArmyCount = mapArmy ? 1 : 0;
          try { res.mapArmyKeys = mapArmy ? Object.keys(mapArmy).slice(0, 12) : []; } catch (eMk) { res.mapArmyKeys = []; }
          if (res.status === 0 && mapArmy) {
            var g = { x: null, y: null, via: '', ratio: null };
            try { g = armyCurrentGridOf(mapArmy, mapArmy); } catch (eG) { g = { x: null, y: null, via: '', ratio: null }; }
            res.computedX = g.x; res.computedY = g.y; res.ratio = g.ratio; res.via = g.via || '';
            var nowMsLoc = serverNowMsCaravan().ms;
            if (nowMsLoc === null || nowMsLoc === undefined || !isFinite(nowMsLoc)) nowMsLoc = Date.now();
            var routeLoc = null;
            try { routeLoc = locRouteOf(mapArmy, mapArmy, nowMsLoc); } catch (eRt) { routeLoc = null; }
            var viaTxtLoc = 'loc-query:' + (g.via || 'interp');
            if (routeLoc && locCachePutRoute(res.caravanId, routeLoc, viaTxtLoc, res.kind)) {
              res.routeSaved = true;
              res.routeSrc = routeLoc.src || '';
              res.routeEndT = routeLoc.endT;
              res.routeTotalT = routeLoc.totalT;
              res.routeRemainRaw = (routeLoc.remainTime === undefined ? null : routeLoc.remainTime);
              res.routeRemainSrc = routeLoc.remainSrc || '';
              res.routeRemainingSec = Math.max(0, Math.round((routeLoc.endT - nowMsLoc) / 1000));
              res.moving = (typeof g.ratio === 'number' && g.ratio > 0 && g.ratio < 1);
            }
            if (g.x !== null && g.y !== null) {
              if (!res.routeSaved) {
                // 读不到完整路线（缺起终点/时长）→ 只能存一个短 TTL 静态点。
                locCachePut(res.caravanId, g.x, g.y, viaTxtLoc, g.ratio, res.kind);
              }
              res.cached = true;
              res.positionAtReply = { x: g.x, y: g.y, ratio: g.ratio, via: g.via || '', moving: res.moving === true };
            } else if (!res.err) {
              res.err = 'no-computed-grid';
            }
          } else if (!res.err) {
            res.err = res.status === 0 ? 'no-mapArmy' : ('status-' + String(res.status));
          }
          // status != 0 → 这个 caravanId 当前没有可用位置：清掉旧路线，免得继续拿已经过期的坐标。
          if (res.caravanId !== '') {
            runtime.caravanInvalidIds = runtime.caravanInvalidIds || {};
            if (res.status !== 0) {
              try { delete caravanLoc.cache[String(res.caravanId)]; } catch (eDel) { }
              res.routeCleared = true;
              runtime.caravanInvalidIds[String(res.caravanId)] = Date.now();
            } else {
              try { delete runtime.caravanInvalidIds[String(res.caravanId)]; } catch (eDel2) { warnSwallowed('31-caravan/handleLocReply', eDel2); }
            }
          }
        }
      } catch (eAll) {
        res.err = truncText(errMsgOf(eAll), 80);
      }
      // 失败归属：回包 status!=0 且 caravanId 为空时上面记不上 invalidIds，
      // 按最近一次发出的请求（仍在窗口内）认定失败者并退避。
      if (res.status !== 0 || res.caravanId === '') {
        if (caravanLoc.lastReqId !== '' && (now - caravanLoc.lastReqAt) <= LOC_FAIL_PENDING_MS) {
          res.failBackoffMs = LOC_FAIL_BACKOFF_MS;
          res.failBackoffIdMask = locMaskId(caravanLoc.lastReqId);
          caravanLoc.failUntil[caravanLoc.lastReqId] = now + LOC_FAIL_BACKOFF_MS;
          caravanLoc.lastReqId = '';
        }
      } else {
        delete caravanLoc.failUntil[res.caravanId];
        if (caravanLoc.lastReqId === res.caravanId) caravanLoc.lastReqId = '';
      }
      caravanLoc.replies++;
      caravanLoc.lastReplyAt = now;
      if (res.err) caravanLoc.lastErr = res.err;
      caravanLoc.lastReply = res;
      // 只有不在途时才可比：移动中静态点只是起点，拿它当基准必然 mismatch。
      if (!res.moving && res.positionAtReply && res.positionAtReply.x !== null && res.positionAtReply.y !== null) {
        try {
          var staticG = armyStaticGridOf(mapArmy, mapArmy);
          if (staticG && staticG.x !== null && staticG.y !== null) {
            var nowCmp = serverNowMsCaravan().ms;
            if (nowCmp === null || nowCmp === undefined || !isFinite(nowCmp)) nowCmp = Date.now();
            ServerCompare.record('caravan-grid-x', 'caravan ' + res.caravanIdMask + ' x', res.positionAtReply.x, staticG.x, {
              tol: 1, localVia: res.positionAtReply.via || '', serverVia: staticG.via || '',
              extra: { caravanIdMask: res.caravanIdMask, status: res.status, ratio: res.ratio }
            });
            ServerCompare.record('caravan-grid-y', 'caravan ' + res.caravanIdMask + ' y', res.positionAtReply.y, staticG.y, {
              tol: 1, localVia: res.positionAtReply.via || '', serverVia: staticG.via || '',
              extra: { caravanIdMask: res.caravanIdMask, status: res.status, ratio: res.ratio }
            });
          }
        } catch (eCmp) { warnSwallowed('31-caravan/handleLocReply', eCmp); }
      }
      Logger.info('caravan/location-reply', 'caravan loc reply', res);
      return res;
    }

    function requestLocations(rows, reason) {
      var out = { at: Date.now(), sent: 0, throttled: 0, skipped: 0, roundCap: 0, reasons: {}, ids: [], bound: false, bindVia: '', int64Via: '' };
      var now = Date.now();
      var pending = (rows || []).filter(function (r) { return r && !(typeof r.x === 'number' && typeof r.y === 'number'); });
      if (pending.length === 0) return out;
      function bump(map, k) { map[k] = (map[k] || 0) + 1; }
      var bound = false;
      try { bound = ensureLocBound(reason || 'location-request'); } catch (eB) { bound = false; }
      out.bound = !!bound;
      out.bindVia = caravanLoc.bindVia || '';
      if (!bound) {
        out.skipped = pending.length;
        bump(out.reasons, 'no-reply-bound');
        Logger.info('caravan/location-request', 'loc req skipped: unbound', {
          reason: String(reason || ''), bound: false, bindVia: caravanLoc.bindVia || '',
          keys: caravanLoc.bindKeys || {}, err: caravanLoc.bindErr || ''
        });
        return out;
      }
      var sg = locSg();
      var i64 = locInt64Ctor();
      out.int64Via = i64.via || 'none';
      for (var i = 0; i < pending.length; i++) {
        var r = pending[i];
        var kind = (r.kind === 'alliance') ? 'alliance' : 'personal';
        var wagonId = String(r.wagonId || r.caravanId || r.tradeId || '');
        var allianceId = String(r.allianceId || '');
        var cidRaw = (kind === 'alliance')
          ? (locRawUsable(r.caravanIdRaw) ? r.caravanIdRaw : (locRawUsable(r.tradeIdRaw) ? r.tradeIdRaw : (locRawUsable(r.idRaw) ? r.idRaw : null)))
          : (locRawUsable(r.idRaw) ? r.idRaw : (locRawUsable(r.caravanIdRaw) ? r.caravanIdRaw : (locRawUsable(r.tradeIdRaw) ? r.tradeIdRaw : null)));
        var aidRaw = (kind === 'alliance') ? (locRawUsable(r.allianceIdRaw) ? r.allianceIdRaw : null) : null;
        if (wagonId === '') { out.skipped++; bump(out.reasons, 'no-wagon-id'); continue; }
        if (kind === 'alliance' && allianceId === '') { out.skipped++; bump(out.reasons, 'no-alliance-id'); continue; }
        if (kind === 'alliance' && String(r.caravanId || '') === '') { out.skipped++; bump(out.reasons, 'no-alliance-caravan-id'); continue; }
        if ((caravanLoc.failUntil[wagonId] || 0) > now) { out.throttled++; bump(out.reasons, 'fail-backoff'); continue; }
        if ((now - (caravanLoc.sentAt[wagonId] || 0)) < LOC_ID_MIN_GAP_MS) { out.throttled++; bump(out.reasons, 'id-gap'); continue; }
        if (out.sent >= LOC_MAX_PER_ROUND) { out.roundCap++; bump(out.reasons, 'round-cap'); continue; }
        if ((now - (caravanLoc.lastSendAt || 0)) < LOC_GLOBAL_MIN_GAP_MS) { out.throttled++; bump(out.reasons, 'global-gap'); break; }
        var pktName = (kind === 'alliance') ? 'CgAllianceCaravanTradeArmy' : 'CgCaravanTradeArmy';
        var cls = sg ? sg[pktName] : null;
        if (!cls) { out.skipped++; bump(out.reasons, 'no-sg-class:' + pktName); continue; }
        if (!cidRaw && !i64.ctor) { out.skipped++; bump(out.reasons, 'no-int64-ctor'); continue; }
        var mm = null;
        try { mm = locMsgMgr(); } catch (eM) { mm = null; }
        if (!mm || typeof mm.sendMsg !== 'function') { out.skipped++; bump(out.reasons, 'no-msg-mgr'); continue; }
        var mk = locMsgKey(pktName);
        if (!mk || typeof mk.key !== 'number') { out.skipped++; bump(out.reasons, 'msgkey-missing'); continue; }
        var pkt = null;
        try { pkt = new cls(); } catch (eC) { pkt = null; }
        if (!pkt) { out.skipped++; bump(out.reasons, 'ctor-failed'); continue; }
        // 无 raw Int64 时不能把十进制串直接交给 Int64 构造器（int64.ts 按十六进制解析）→ 走 int64ArgOfTop。
        var cidArg = cidRaw ? null : int64ArgOfTop(wagonId);
        var aidArg = (kind === 'alliance' && !aidRaw) ? int64ArgOfTop(allianceId) : null;
        var cidVia = cidRaw ? ('raw:' + locRawKindOf(cidRaw)) : ('int64:' + (cidArg.via || 'none'));
        var aidVia = aidRaw ? ('raw:' + locRawKindOf(aidRaw)) : (kind === 'alliance' ? ('int64:' + (aidArg.via || 'none')) : 'none');
        try {
          pkt.caravanId = cidRaw || cidArg.arg;
          if (kind === 'alliance') pkt.allianceId = aidRaw || aidArg.arg;
        } catch (eFill) {
          out.skipped++; bump(out.reasons, 'fill-failed:' + truncText(errMsgOf(eFill), 40));
          continue;
        }
        var sentOk = false;
        var sendErr = '';
        try {
          mm.sendMsg(pkt, mk.key);
          sentOk = true;
        } catch (eSend) {
          sendErr = truncText(errMsgOf(eSend), 80);
        }
        if (!sentOk) { out.skipped++; bump(out.reasons, 'send-failed'); continue; }
        now = Date.now();
        caravanLoc.sentAt[wagonId] = now;
        caravanLoc.lastReqId = wagonId;
        caravanLoc.lastReqAt = now;
        caravanLoc.lastSendAt = now;
        caravanLoc.sent++;
        out.sent++;
        out.ids.push(locMaskId(wagonId));
        Logger.info('caravan/location-request', 'caravan location request (read-only)', {
          reason: String(reason || ''), kind: kind, packet: pktName,
          wagonIdMask: locMaskId(wagonId), allianceIdMask: locMaskId(allianceId),
          metaId: r.metaId || '', msgKey: mk.key, keyVia: mk.via,
          int64Via: i64.via, sgVia: locSg._via || '',
          caravanIdVia: cidVia, allianceIdVia: aidVia,
          rawMissing: (!cidRaw || (kind === 'alliance' && !aidRaw)),
          rawKinds: { idRaw: locRawKindOf(r.idRaw), caravanIdRaw: locRawKindOf(r.caravanIdRaw), tradeIdRaw: locRawKindOf(r.tradeIdRaw), allianceIdRaw: locRawKindOf(r.allianceIdRaw) },
          sent: caravanLoc.sent, replies: caravanLoc.replies,
          err: sendErr
        });
      }
      if (out.skipped > 0 || out.throttled > 0 || out.roundCap > 0) {
        if (logThrottleOk('caravan/location-request:summary', 5000)) Logger.debug('caravan/location-request', 'caravan location request summary', { reason: String(reason || ''), sent: out.sent, throttled: out.throttled, skipped: out.skipped, roundCap: out.roundCap, reasons: out.reasons });
      }
      return out;
    }

    function sceneNodeKeyOf(node, path) { return nodeKeyOfTop(node, 'path:', path); }

    function sceneCaravanIdOf(ally, pers, trade, md) {
      var vals = [
        trade && trade.id, trade && trade.caravanId,
        pers && pers.id, pers && pers.caravanId,
        ally && ally.id, ally && ally.caravanId,
        md && md.caravanId, md && md.wagonId, md && md.id
      ];
      for (var i = 0; i < vals.length; i++) {
        var s = locIdStr(vals[i]);
        if (s !== '' && s !== '0' && s !== 'undefined' && s !== 'null' && s.indexOf('Infinity') === -1) return s;
      }
      return '';
    }

    function sceneWagons(ctx) {
      var out = [];
      if (!ctx) return out;
      var CARAVAN_RE = /CARAVAN|WAGON|TRADE/i;
      try {
        SceneWalker.walkActiveScene(ctx, function (node) {
          var path = '';
          try { path = SceneWalker.pathOf(node); } catch (e0) { path = ''; }
          if (/_pool|_template/i.test(path)) return;
          var comps = [];
          try { comps = nodeComponentsOf(node); } catch (e1) { comps = []; }
          var md = null;
          var viaKind = '';
          var pathHit = CARAVAN_RE.test(path);
          for (var i = 0; i < comps.length; i++) {
            var c = comps[i];
            if (!c || typeof c !== 'object') continue;
            var cn = '';
            try { cn = (c.constructor && c.constructor.name) ? String(c.constructor.name) : ''; } catch (e2) { cn = ''; }
            var d = (c.marchData && typeof c.marchData === 'object') ? c.marchData : null;
            if (d && (d.caravanPlunder || d.allianceCaravanPlunder)) { md = d; viaKind = 'scene-walk'; break; }
            if (d) {
              var dt = '';
              try { dt = (d.armyType === undefined || d.armyType === null) ? '' : String(d.armyType.valueOf ? d.armyType.valueOf() : d.armyType); } catch (eAtD) { dt = ''; }
              if (CARAVAN_RE.test(dt)) { md = d; viaKind = 'scene-walk:armyType'; break; }
            }
            if (/MapWorldMarchArmyContent|Caravan|Wagon|TradeArmy/i.test(cn)) {
              if (d) { md = d; viaKind = 'scene-walk:component'; break; }
              try {
                var own = c.data || c._data || null;
                if (own && typeof own === 'object' && (own.caravanPlunder || own.allianceCaravanPlunder || CARAVAN_RE.test(String(own.armyType || '')))) {
                  md = own; viaKind = 'scene-walk:component-data'; break;
                }
              } catch (eOwn) { warnSwallowed('31-caravan/sceneWagons', eOwn); }
            }
            if (pathHit && d) { md = d; viaKind = 'scene-walk:path'; break; }
          }
          if (!md) return;
          var at = (md.armyType !== undefined && md.armyType !== null) ? String(md.armyType.valueOf ? md.armyType.valueOf() : md.armyType) : '';
          var ally = (md.allianceCaravanPlunder && typeof md.allianceCaravanPlunder === 'object') ? md.allianceCaravanPlunder : null;
          var pers = (md.caravanPlunder && typeof md.caravanPlunder === 'object') ? md.caravanPlunder : null;
          var trade = (pers && pers.trade && typeof pers.trade === 'object') ? pers.trade : ((md.trade && typeof md.trade === 'object') ? md.trade : null);
          var metaId = '';
          var metaSrc = ally || trade || pers || md;
          try {
            if (metaSrc && metaSrc.metaId !== undefined && metaSrc.metaId !== null) metaId = String(metaSrc.metaId.valueOf ? metaSrc.metaId.valueOf() : metaSrc.metaId);
          } catch (eMid) { metaId = ''; }
          if (metaId === '') return;
          var sceneOwner = '';
          try {
            var oc0 = (md && md.ownerId !== undefined && md.ownerId !== null) ? md.ownerId : null;
            if (oc0 === null && ally && ally.roleInfo && ally.roleInfo.roleId !== undefined && ally.roleInfo.roleId !== null) oc0 = ally.roleInfo.roleId;
            if (oc0 === null && trade && trade.roleId !== undefined && trade.roleId !== null) oc0 = trade.roleId;
            if (oc0 !== null) sceneOwner = idTextOf(oc0) || String(oc0);
          } catch (eScOwn) { warnSwallowed('31-caravan/sceneWagons#owner', eScOwn); }
          out.push({
            x: protoNum(md && md.gridX), y: protoNum(md && md.gridY),
            caravanId: sceneCaravanIdOf(ally, pers, trade, md),
            ownerId: sceneOwner,
            nodeKey: sceneNodeKeyOf(node, path),
            path: path,
            metaId: metaId,
            kind: /ALLIANCE_CARAVAN_TRADE/i.test(at) ? 'alliance' : 'personal',
            armyType: at,
            bePlunderCount: protoNum(ally ? ally.bePlunderCount : (trade ? trade.bePlunderCount : (pers ? pers.bePlunderCount : null))),
            via: viaKind || 'scene-walk'
          });
        });
      } catch (e3) { warnSwallowed('31-caravan/sceneWagons', e3); }
      return out;
    }

    function wagonMapArmyLocOf(w, caravanId, kind) {
      if (!w || !caravanId) return null;
      var ma = null;
      try { ma = w.mapArmy || (w.trade && w.trade.mapArmy) || null; } catch (e0) { ma = null; }
      if (!ma || typeof ma !== 'object') return null;
      var g = { x: null, y: null, via: '', ratio: null };
      try { g = armyCurrentGridOf(ma, ma); } catch (e1) { g = { x: null, y: null, via: '', ratio: null }; }
      if (typeof g.x !== 'number' || typeof g.y !== 'number') return null;
      // 按 caravanId 存路线快照（有路线就能随移动重算），没有路线才退回静态点。
      var routeW = null;
      try { routeW = locRouteOf(ma, ma); } catch (eRw) { routeW = null; }
      if (routeW) locCachePutRoute(String(caravanId), routeW, 'wagon-mapArmy', kind);
      else locCachePut(String(caravanId), g.x, g.y, 'wagon-mapArmy', g.ratio, kind);
      return { x: g.x, y: g.y, ratio: g.ratio, via: 'wagon-mapArmy', moving: (typeof g.ratio === 'number' && g.ratio > 0 && g.ratio < 1) };
    }

    var caravanDetail = {
      cache: {},
      sentAt: {},
      sent: 0, replies: 0, lastSendAt: 0, lastReplyAt: 0,
      bound: false, bindVia: '', bindKeys: {}, bindErr: '', bindAt: 0,
      skipped: 0, lastSkip: '', lastErr: '', lastReply: null
    };
    var DETAIL_ID_GAP_MS = 20000;
    var DETAIL_GLOBAL_GAP_MS = 1500;
    var DETAIL_MAX_PER_ROUND = 5;
    var DETAIL_CACHE_TTL_MS = 60000;

    function detailCacheGet(caravanId) {
      var e = caravanDetail.cache[String(caravanId || '')];
      if (!e) return null;
      if ((Date.now() - (e.at || 0)) > DETAIL_CACHE_TTL_MS) return null;
      return e;
    }
    function ensureDetailBound(reason) {
      var now = Date.now();
      if (caravanDetail.bound && (now - (caravanDetail.bindAt || 0)) < 10000) return true;
      var mm = null;
      try { mm = locMsgMgr(); } catch (e0) { warnSwallowed('31-caravan/ensureLocBound', e0); mm = null; }
      if (!mm) { caravanDetail.bindErr = 'no-msg-mgr'; return false; }
      var k = null;
      try { k = locMsgKey('GcTradeDetailInfo'); } catch (e1) { k = null; }
      if (!k || typeof k.key !== 'number') { caravanDetail.bindErr = 'msgkey-missing'; return false; }
      var cb = function (bytes) { try { handleDetailReply(bytes); } catch (e2) { caravanDetail.lastErr = truncText(errMsgOf(e2), 60); } };
      var one = false;
      var via = '';
      if (typeof mm.regMsgHandler === 'function') {
        try { mm.regMsgHandler(k.key, cb, null); one = true; via = 'msgMgr.regMsgHandler'; } catch (e3) { }
      }
      if (!one) {
        var nf = null;
        try { nf = locNotifier(); } catch (e4) { nf = null; }
        if (nf && typeof nf.listen === 'function') {
          try { nf.listen('MSG_' + k.key, cb); one = true; via = 'notifier-listen'; } catch (e5) { }
        }
      }
      caravanDetail.bound = one;
      caravanDetail.bindVia = via;
      caravanDetail.bindKeys = { GcTradeDetailInfo: k.key, keyVia: k.via || '' };
      caravanDetail.bindAt = now;
      caravanDetail.bindErr = one ? '' : 'no-reg-entry';
      return one;
    }
    // decode: 官方 ui_map_interaction_tips_wagon.refreshRewardItems() 读 caravanPlunder.trade
    // 的 resRewards/itemRewards 并扣 bePlunder*Rewards；只输出去敏后的货物摘要。
    function cargoTextOf(root, nested) {
      var out = [], defs = [['resRewards', 'bePlunderResRewards'], ['itemRewards', 'bePlunderItemRewards']];
      for (var k = 0; k < 2; k++) {
        var arr = null, rob = null, os = [nested, root];
        for (var oi = 0; oi < 2; oi++) {
          var o = os[oi]; if (!o || typeof o !== 'object') continue;
          if (!arr) { var v = safeFieldOf(o, defs[k][0]); if (v && typeof v.length === 'number') arr = v; }
          if (!rob) { var rv = safeFieldOf(o, defs[k][1]); if (rv && typeof rv.length === 'number') rob = rv; }
        }
        if (!arr) continue;
        for (var i = 0; i < arr.length; i++) {
          var it = arr[i]; if (!it || typeof it !== 'object') continue;
          var id = locIdStr(safeFieldOf(it, 'metaId')), cnt = protoNum(safeFieldOf(it, 'count'));
          if (cnt === null || !(cnt > 0)) continue;
          var rn = 0;
          if (rob) for (var j = 0; j < rob.length; j++) {
            var r = rob[j]; if (!r || typeof r !== 'object') continue;
            if (k ? protoNum(safeFieldOf(r, 'type')) === i : locIdStr(safeFieldOf(r, 'metaId')) === id) rn += protoNum(safeFieldOf(r, 'count')) || 0;
          }
          if (cnt - rn <= 0) continue;
          var nm = ''; try { nm = antiqueRewardItemNameOf(id); } catch (eCn) { warnSwallowed('31-caravan/cargoTextOf', eCn); }
          out.push((nm || '未获取到') + '×' + (cnt - rn));
        }
      }
      return truncText(out.join(' / '), 120);
    }
    function handleDetailReply(bytes) {
      var sg = locSg();
      var res = null;
      try {
        var nu = locNetUtilsLocal();
        if (nu && typeof nu.UnpackageThriftMessageFromBytesArray === 'function' && sg && sg.GcTradeDetailInfo) {
          res = nu.UnpackageThriftMessageFromBytesArray(bytes, sg.GcTradeDetailInfo);
        }
      } catch (e0) { res = null; }
      caravanDetail.replies++;
      caravanDetail.lastReplyAt = Date.now();
      var out = { ok: false, err: '', caravanIdMask: '', roleName: '', roleLevel: null, allianceAliasName: '', rolePower: null, heroesCount: null, durationTime: null, personalRobLimit: null, personalRobCount: null, bePlunderCount: null, resRewards: null, itemRewards: null, cargoText: '', keys: [] };
      try {
        var root = (res && typeof res === 'object') ? (res.trade && typeof res.trade === 'object' ? res.trade : res) : null;
        if (!root) { out.err = 'no-trade'; }
        else {
          out.keys = Object.keys(root).slice(0, 24);
          var nested = (root.trade && typeof root.trade === 'object') ? root.trade : null;
          var cidRaw = safeFieldOf(root, 'id');
          out.caravanIdMask = locMaskId(locIdStr(cidRaw));
          function numFrom(fields) {
            var objs = [root, nested];
            for (var oi = 0; oi < objs.length; oi++) {
              var o = objs[oi];
              if (!o || typeof o !== 'object') continue;
              for (var i = 0; i < fields.length; i++) {
                var v = protoNum(safeFieldOf(o, fields[i]));
                if (v !== null) return v;
              }
            }
            return null;
          }
          out.rolePower = numFrom(['rolePower']);
          // 真机 detail 回包带 roleName / roleLevel / allianceAliasName（马车归属玩家），一并解析出来。
          try {
            var rnObjs = [root, nested];
            for (var ri = 0; ri < rnObjs.length && out.roleName === ''; ri++) {
              var rnO = rnObjs[ri];
              if (!rnO || typeof rnO !== 'object') continue;
              var rnV = safeFieldOf(rnO, 'roleName');
              if (rnV === null || rnV === undefined) continue;
              var rnS = String(rnV).trim();
              if (rnS !== '') out.roleName = truncText(rnS, 60);
            }
            var aaV = safeFieldOf(root, 'allianceAliasName');
            if (aaV === null || aaV === undefined) aaV = nested ? safeFieldOf(nested, 'allianceAliasName') : null;
            if (aaV !== null && aaV !== undefined) out.allianceAliasName = truncText(String(aaV).trim(), 40);
          } catch (eRn) { warnSwallowed('31-caravan/handleDetailReply', eRn); }
          out.roleLevel = numFrom(['roleLevel']);
          out.durationTime = numFrom(['durationTime', 'duration', 'tradeTime']);
          out.personalRobLimit = numFrom(['personalRobLimit']);
          out.personalRobCount = numFrom(['personalRobCount']);
          out.bePlunderCount = numFrom(['bePlunderCount']);
          var hObj = null;
          try {
            hObj = (root.heroes !== undefined ? root.heroes
              : (root.heros !== undefined ? root.heros : (nested ? (nested.heroes !== undefined ? nested.heroes : nested.heros) : null)));
          } catch (eH) { hObj = null; }
          if (Array.isArray(hObj)) out.heroesCount = hObj.length;
          else if (hObj && typeof hObj === 'object') out.heroesCount = isMapLike(hObj) ? mapSizeOf(hObj) : Object.keys(hObj).length;
          try { out.resRewards = (safeFieldOf(root, 'resRewards') !== null && safeFieldOf(root, 'resRewards') !== undefined) || (safeFieldOf(root, 'bePlunderResRewards') !== null && safeFieldOf(root, 'bePlunderResRewards') !== undefined); } catch (eRr) { out.resRewards = null; }
          try { out.itemRewards = (safeFieldOf(root, 'itemRewards') !== null && safeFieldOf(root, 'itemRewards') !== undefined); } catch (eIr) { out.itemRewards = null; }
          out.cargoText = cargoTextOf(root, nested);
          out.ok = true;
          var cidStr = locIdStr(cidRaw);
          if (cidStr !== '') {
            caravanDetail.cache[cidStr] = {
              at: Date.now(), roleName: out.roleName, roleLevel: out.roleLevel,
              allianceAliasName: out.allianceAliasName,
              rolePower: out.rolePower, heroesCount: out.heroesCount,
              durationTime: out.durationTime, personalRobLimit: out.personalRobLimit,
              personalRobCount: out.personalRobCount, bePlunderCount: out.bePlunderCount,
              resRewards: out.resRewards, itemRewards: out.itemRewards, cargoText: out.cargoText
            };
          }
        }
      } catch (eAll) { out.err = truncText(errMsgOf(eAll), 80); }
      caravanDetail.lastReply = out;
      if (out.err) caravanDetail.lastErr = out.err;
      Logger.info('caravan/detail-reply', 'caravan trade detail reply', {
        ok: out.ok, err: out.err || '', caravanIdMask: out.caravanIdMask, roleName: out.roleName,
        rolePower: out.rolePower, heroesCount: out.heroesCount, bePlunderCount: out.bePlunderCount,
        cargoText: out.cargoText, keys: out.keys, replies: caravanDetail.replies
      });
      return out;
    }
    function requestDetails(rows, reason) {
      var out = { sent: 0, throttled: 0, skipped: 0, reasons: {}, ids: [], bound: false, bindVia: '', int64Via: '' };
      var list = (rows || []).filter(function (r) { return r && String(r.caravanId || r.wagonId || '') !== '' && !detailCacheGet(String(r.caravanId || r.wagonId || '')); });
      if (list.length === 0) return out;
      function bump(k) { out.reasons[k] = (out.reasons[k] || 0) + 1; }
      var sg = locSg();
      var cls = sg ? sg.CgTradeDetailInfo : null;
      if (!cls) { out.skipped = list.length; bump('no-sg-class:CgTradeDetailInfo'); return out; }
      var mm = null;
      try { mm = locMsgMgr(); } catch (e0) { warnSwallowed('31-caravan/ensureLocBound', e0); mm = null; }
      if (!mm || typeof mm.sendMsg !== 'function') { out.skipped = list.length; bump('no-msg-mgr'); return out; }
      var mk = null;
      try { mk = locMsgKey('CgTradeDetailInfo'); } catch (e1) { mk = null; }
      if (!mk || typeof mk.key !== 'number') { out.skipped = list.length; bump('msgkey-missing'); return out; }
      var bound = false;
      try { bound = ensureDetailBound(reason || 'detail-request'); } catch (eB) { bound = false; }
      out.bound = !!bound;
      out.bindVia = caravanDetail.bindVia || '';
      if (!bound) { out.skipped = list.length; bump('no-reply-bound'); return out; }
      var i64 = locInt64Ctor();
      out.int64Via = i64.via || 'none';
      var now = Date.now();
      for (var i = 0; i < list.length; i++) {
        var r = list[i];
        var cid = String(r.caravanId || r.wagonId || '');
        if ((now - (caravanDetail.sentAt[cid] || 0)) < DETAIL_ID_GAP_MS) { out.throttled++; bump('id-gap'); continue; }
        if (out.sent >= DETAIL_MAX_PER_ROUND) { bump('round-cap'); continue; }
        if ((now - (caravanDetail.lastSendAt || 0)) < DETAIL_GLOBAL_GAP_MS) { out.throttled++; bump('global-gap'); break; }
        var rawObj = (r.caravanIdRaw && locRawUsable(r.caravanIdRaw)) ? r.caravanIdRaw : ((r.idRaw && locRawUsable(r.idRaw)) ? r.idRaw : null);
        if (!rawObj && !i64.ctor) { out.skipped++; bump('no-int64-ctor'); continue; }
        var pkt = null;
        try { pkt = new cls(); } catch (e2) { pkt = null; }
        if (!pkt) { out.skipped++; bump('ctor-failed'); continue; }
        try { pkt.caravanId = rawObj || int64ArgOfTop(cid).arg; } catch (e3) { out.skipped++; bump('fill-failed'); continue; }
        var okSend = false;
        var errS = '';
        try { mm.sendMsg(pkt, mk.key); okSend = true; } catch (e4) { errS = truncText(errMsgOf(e4), 60); }
        if (!okSend) { out.skipped++; bump('send-failed'); continue; }
        now = Date.now();
        caravanDetail.sentAt[cid] = now;
        caravanDetail.lastSendAt = now;
        caravanDetail.sent++;
        out.sent++;
        out.ids.push(locMaskId(cid));
      }
      return out;
    }
    function candidates(reason) {
      if (runtime.locked) return [];
      var found = mgrOf();
      if (!found.mgr) {
        if (!candidates._importRetried) {
          candidates._importRetried = true;
          try {
            var _winC = logicWinOf();
            var _pc = sysImportExportTop(_winC, 'DeliverGoodsSysManager', ['chunks:///_virtual/deliver_goods_system_manager.ts', 'deliver_goods_system_manager.ts']);
            if (_pc && typeof _pc.then === 'function') {
              _pc.then(function (cls) {
              }).catch(function () { });
            } else {
            }
          } catch (eImpC) { warnSwallowed('31-caravan/candidates', eImpC); }
          Scheduler.after({ id: 'caravan.candidates-import-retry', level: 'B', scenario: 'maintenance', delayMs: 30000, run: function () { candidates._importRetried = false; } });
        }
        return [];
      }
      var lists = listOf(found.mgr);
      var out = [];
      var maxLootTime = localSettingNumOf(found.mgr, 'maxLootTime');
      var mapArmyCached = 0;
      var selfSkipped = 0;
      function pushOne(w, kind) {
        try {
          if (!w) return;
          var trade = w.trade && typeof w.trade === 'object' ? w.trade : w;
          var metaId = trade && trade.metaId !== undefined && trade.metaId !== null ? String(trade.metaId.valueOf ? trade.metaId.valueOf() : trade.metaId) : '';
          var wagonIdRaw = (w && w.id !== undefined && w.id !== null) ? String(w.id.valueOf ? w.id.valueOf() : w.id) : '';
          var tradeIdRaw = (trade && trade.id !== undefined && trade.id !== null) ? String(trade.id.valueOf ? trade.id.valueOf() : trade.id) : '';
          var caravanId = wagonIdRaw !== '' ? wagonIdRaw : tradeIdRaw;
          var idRawObj = (w && w.id !== undefined && w.id !== null) ? w.id : null;
          var tradeIdRawObj = (trade && trade.id !== undefined && trade.id !== null) ? trade.id : null;
          var caravanIdRawObj = (trade && trade.caravanId !== undefined && trade.caravanId !== null) ? trade.caravanId
            : ((w && w.caravanId !== undefined && w.caravanId !== null) ? w.caravanId : null);
          var allianceIdRawObj = (w && w.allianceId !== undefined && w.allianceId !== null) ? w.allianceId : null;
          var caravanIdStr = locIdStr(idRawObj) || locIdStr(caravanIdRawObj) || locIdStr(tradeIdRawObj) || caravanId;
          wagonIdRaw = locIdStr(idRawObj) || wagonIdRaw;
          tradeIdRaw = locIdStr(tradeIdRawObj) || tradeIdRaw;
          caravanId = caravanIdStr || caravanId;
          var _armyType = '';
          try { _armyType = (w && w.armyType !== undefined && w.armyType !== null) ? String(w.armyType.valueOf ? w.armyType.valueOf() : w.armyType) : ''; } catch (eAt) { _armyType = ''; }
          // 归属：个人行取 row.roleId（decode UIDeliverGoodsMainView.showOtherWagons 用 e[r].roleId 判名），同盟取 roleInfo.roleId。
          var ownerRaw = '';
          try {
            var ownerCand = (w && w.roleId !== undefined && w.roleId !== null) ? w.roleId : ((trade && trade.roleId !== undefined && trade.roleId !== null) ? trade.roleId : null);
            if (ownerCand === null && w && w.roleInfo && typeof w.roleInfo === 'object' && w.roleInfo.roleId !== undefined && w.roleInfo.roleId !== null) ownerCand = w.roleInfo.roleId;
            if (ownerCand !== null) ownerRaw = idTextOf(ownerCand) || String(ownerCand);
          } catch (eOwn) { warnSwallowed('31-caravan/pushOne#owner', eOwn); }
          if (selfIdTextOf() !== '' && ownerRaw !== '' && ownerRaw === selfIdTextOf()) { selfSkipped++; return; }
          var preferAlliance = (kind === 'alliance') || /ALLIANCE_CARAVAN_TRADE/i.test(_armyType);
          var q = goodsQualityOf(metaId, preferAlliance);
          var _qs = (q !== null && q !== undefined) ? 'config' : 'unknown';
          var bePlunder = (trade && trade.bePlunderCount !== undefined && trade.bePlunderCount !== null) ? protoNum(trade.bePlunderCount) : null;
          var robLimit = (w && w.personalRobLimit !== undefined && w.personalRobLimit !== null) ? protoNum(w.personalRobLimit) : null;
          var robCount = (w && w.personalRobCount !== undefined && w.personalRobCount !== null) ? protoNum(w.personalRobCount) : null;
          var remainRob = null;
          var remainRobParts = [];
          var plCap = plunderCapOf(metaId);
          if (maxLootTime !== null && bePlunder !== null) remainRobParts.push(maxLootTime - bePlunder);
          if (robLimit !== null && robLimit > 0 && robCount !== null) remainRobParts.push(robLimit - robCount);
          if (remainRobParts.length > 0) remainRob = Math.min.apply(null, remainRobParts);
          var skipRob = (remainRob !== null && remainRob <= 0);
          var allianceIdRaw = '';
          try {
            allianceIdRaw = locIdStr(allianceIdRawObj);
            if (allianceIdRaw === '') {
              var aidV = (w && w.allianceId !== undefined && w.allianceId !== null) ? protoNum(w.allianceId) : null;
              allianceIdRaw = (aidV !== null) ? String(aidV) : '';
            }
          } catch (eAid2) { allianceIdRaw = ''; }
          out.push({
            caravanId: caravanId,
            wagonId: wagonIdRaw,
            tradeId: tradeIdRaw,
            allianceId: allianceIdRaw,
            idRaw: idRawObj,
            tradeIdRaw: tradeIdRawObj,
            caravanIdRaw: caravanIdRawObj,
            allianceIdRaw: allianceIdRawObj,
            idRawKinds: { id: locRawKindOf(idRawObj), caravanId: locRawKindOf(caravanIdRawObj), tradeId: locRawKindOf(tradeIdRawObj), allianceId: locRawKindOf(allianceIdRawObj) },
            metaId: metaId,
            ownerId: ownerRaw,
            kind: kind,
            armyType: truncText(_armyType, 60),
            quality: q,
            qualitySource: _qs,
            // 金色/传奇只认 quality === 5（CfgCaravanList：5=金色/传奇，4=史诗/紫色）；
            // 4 不再算金色（修正：之前 q>=4 让史诗也进金色候选）。
            legendary: (q !== null && q === 5),
            gold: (q !== null && q === 5),
            bePlunderCount: bePlunder,
            personalRobLimit: robLimit,
            personalRobCount: robCount,
            maxLootTime: maxLootTime,
            remainRob: remainRob,
            skipRob: skipRob,
            robSkipReason: skipRob ? 'no-remain-rob' : '',
            cargoText: '',
            source: 'protoList'
          });
          try {
            var maLoc = wagonMapArmyLocOf(w, caravanId, kind);
            if (maLoc) mapArmyCached++;
          } catch (eMaLoc) { warnSwallowed('31-caravan/pushOne', eMaLoc); }
        } catch (e) { warnSwallowed('31-caravan/pushOne', e); }
      }
      (lists.other || []).forEach(function (w) { pushOne(w, 'personal'); });
      if (lists.alliance) {
        // decode: GcCaravanPlunderList.alliancePlunder 是单个 struct ([12, ut])，不是数组；
        // 按对象字段枚举会把 roleInfo 之类的嵌套对象当成多辆商队。
        if (Array.isArray(lists.alliance)) lists.alliance.forEach(function (w) { pushOne(w, 'alliance'); });
        else if (typeof lists.alliance.forEach === 'function') lists.alliance.forEach(function (w) { pushOne(w, 'alliance'); });
        else pushOne(lists.alliance, 'alliance');
      }
      runtime.caravanListCount = out.length;
      runtime.caravanListParsedAt = Date.now();
      var sceneRows = [];
      try { sceneRows = sceneWagons(FrameDiscovery.getLogicCtx()); } catch (eSw) { sceneRows = []; }
      var _haveCarId = {};
      out.forEach(function (x) { if (x && x.caravanId) _haveCarId[String(x.caravanId)] = true; });
      var _haveSceneNode = {};
      sceneRows.forEach(function (sr) {
        if (!sr || !sr.metaId) return;
        if (selfIdTextOf() !== '' && sr.ownerId && String(sr.ownerId) === selfIdTextOf()) return;
        var sid = String(sr.caravanId || '');
        var ske = String(sr.nodeKey || sr.path || '');
        if (sid !== '' && _haveCarId[sid]) return;
        if (ske !== '' && _haveSceneNode[ske]) return;
        if (sid !== '') _haveCarId[sid] = true;
        if (ske !== '') _haveSceneNode[ske] = true;
        var preferAlliance = (sr.kind === 'alliance') || /ALLIANCE_CARAVAN_TRADE/i.test(sr.armyType || '');
        var q = goodsQualityOf(sr.metaId, preferAlliance);
        out.push({
          x: sr.x, y: sr.y, caravanId: sid,
          wagonId: '',
          tradeId: '',
          nodeKey: ske,
          path: String(sr.path || ''),
          metaId: String(sr.metaId),
          ownerId: String(sr.ownerId || ''),
          kind: sr.kind,
          armyType: truncText(sr.armyType || '', 60),
          quality: q,
          qualitySource: (q !== null && q !== undefined) ? 'config' : 'unknown',
          legendary: (q !== null && q === 5),
          gold: (q !== null && q === 5),
          bePlunderCount: sr.bePlunderCount === undefined ? null : sr.bePlunderCount,
          personalRobLimit: null,
          personalRobCount: null,
          maxLootTime: maxLootTime,
          remainRob: null,
          skipRob: false,
          robSkipReason: '',
          source: 'scene-walk'
        });
      });
      // 聊天分享行先并进候选，再统一走「按 caravanId 的路线缓存」解算实时坐标：
      // 分享里的 gridX/gridY 只是分享那一刻的快照，绝不当作实时位置。
      var chatCarStat = { chatShareCount: 0, chatAdded: 0, chatDropped: 0, dedupDropped: 0, chatReasons: {}, chatChannel: { alliance: 0, world: 0 }, chatErr: '' };
      try {
        if (typeof ChatProto !== 'undefined' && ChatProto && typeof ChatProto.caravanShares === 'function') {
          var _haveCar = {};
          out.forEach(function (x4) { if (x4 && x4.caravanId) _haveCar[String(x4.caravanId)] = true; });
          var _chatCar = ChatProto.caravanShares('caravan-candidates', null);
          chatCarStat.chatShareCount = (_chatCar.stat && _chatCar.stat.raw) || 0;
          chatCarStat.chatDropped = (_chatCar.stat && _chatCar.stat.dropped) || 0;
          chatCarStat.chatReasons = (_chatCar.stat && _chatCar.stat.reasons) || {};
          chatCarStat.chatErr = ((_chatCar.scan && _chatCar.scan.err) || (_chatCar.stat && _chatCar.stat.reason) || '');
          (_chatCar.rows || []).forEach(function (cr) {
            if (!cr) return;
            if (cr.chatChannel === 'world') chatCarStat.chatChannel.world++;
            else if (cr.chatChannel === 'alliance') chatCarStat.chatChannel.alliance++;
            if (_haveCar[String(cr.caravanId)]) { chatCarStat.dedupDropped++; return; }
            _haveCar[String(cr.caravanId)] = true;
            chatCarStat.chatAdded++;
            cr.shareGridX = (typeof cr.x === 'number' ? cr.x : null);
            cr.shareGridY = (typeof cr.y === 'number' ? cr.y : null);
            cr.x = null; cr.y = null;
            cr.posVia = ''; cr.posKind = '';
            cr.instanceId = String(cr.caravanId || '');
            cr.keyedBy = 'caravanId';
            cr.moving = false;
            out.push(cr);
          });
        }
      } catch (eChatCar) { chatCarStat.chatErr = truncText(errMsgOf(eChatCar), 60); }
      var posDiag = { byArmy: 0, byQueryCache: 0, byRouteCache: 0, unknown: 0, locQuery: null };
      try {
        var _posMapC = armyPositionsOf();
        out.forEach(function (x2) {
          if (!x2) return;
          x2.posVia = ''; x2.posKind = '';
          x2.moving = false;
          x2.ratio = null;
          x2.instanceId = String(x2.instanceId || x2.caravanId || '');
          x2.keyedBy = 'caravanId';
          var _keys = [x2.caravanId, x2.wagonId, x2.tradeId];
          if (x2.kind === 'alliance' && x2.allianceId && x2.metaId) _keys.push('alliance|' + String(x2.allianceId) + '|' + String(x2.metaId));
          var hitP = null;
          for (var ki2 = 0; ki2 < _keys.length && !hitP; ki2++) {
            var kk2 = _keys[ki2];
            if (kk2 !== '' && kk2 !== undefined && kk2 !== null && _posMapC[String(kk2)]) hitP = _posMapC[String(kk2)];
          }
          if (hitP) {
            x2.x = hitP.x; x2.y = hitP.y;
            x2.posVia = hitP.via || 'armyDatas';
            x2.posKind = hitP.posKind || 'army';
            if (typeof hitP.ratio === 'number') {
              x2.ratio = hitP.ratio;
              x2.moving = (hitP.ratio > 0 && hitP.ratio < 1);
            }
            posDiag.byArmy++;
          } else {
            var candIds = [x2.caravanId, x2.wagonId, x2.tradeId];
            var hitQ = null;
            for (var qi = 0; qi < candIds.length && !hitQ; qi++) {
              var qk = candIds[qi];
              if (qk === '' || qk === undefined || qk === null) continue;
              var qe = locCacheGet(String(qk));
              if (qe) hitQ = qe;
            }
            if (hitQ) {
              x2.x = hitQ.x; x2.y = hitQ.y;
              x2.posVia = hitQ.via || 'loc-query';
              x2.posKind = hitQ.isRoute ? 'route' : 'query';
              x2.keyedBy = hitQ.keyedBy || 'caravanId';
              x2.isRoute = hitQ.isRoute === true;
              x2.moving = hitQ.moving === true;
              if (typeof hitQ.ratio === 'number') x2.ratio = hitQ.ratio;
              if (hitQ.isRoute) {
                x2.routeEndT = hitQ.routeEndT;
                x2.routeRemainingSec = hitQ.routeRemainingSec;
                posDiag.byRouteCache++;
              } else {
                posDiag.byQueryCache++;
              }
            }
          }
          if (!(typeof x2.x === 'number' && typeof x2.y === 'number')) {
            posDiag.unknown++;
            x2.x = null; x2.y = null;
            x2.posKind = ''; x2.posVia = '';
            x2.moving = false;
          }
        });
      } catch (ePos) { warnSwallowed('31-caravan/pushOne', ePos); }
      try {
        var needLoc = out.filter(function (x3) {
          if (!x3 || (typeof x3.x === 'number' && typeof x3.y === 'number')) return false;
          return String(x3.caravanId || x3.wagonId || x3.tradeId || '') !== '';
        });
        needLoc.sort(function (a3, b3) {
          var la3 = a3.legendary ? 0 : 1;
          var lb3 = b3.legendary ? 0 : 1;
          if (la3 !== lb3) return la3 - lb3;
          var qa3 = (typeof a3.quality === 'number') ? a3.quality : -1;
          var qb3 = (typeof b3.quality === 'number') ? b3.quality : -1;
          return qb3 - qa3;
        });
        if (needLoc.length > 0) {
          // 无路线的候选（含聊天分享行）→ 按 caravanId 发只读 CgCaravanTradeArmy/CgAllianceCaravanTradeArmy 刷新
          posDiag.locQuery = requestLocations(needLoc, 'caravan-candidates');
        }
      } catch (eLoc) { posDiag.locQuery = { err: truncText(errMsgOf(eLoc), 60) }; }
      var detailDiag = { filled: 0, sent: 0, throttled: 0, skipped: 0, reasons: {}, bound: false, bindVia: '', presetPower: null, presetPowerVia: '' };
      try {
        if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._presetPowerRef === 'function') {
          var _pp = SearchSession._presetPowerRef();
          if (_pp && typeof _pp.power === 'number') { detailDiag.presetPower = _pp.power; detailDiag.presetPowerVia = _pp.source || ''; }
          else if (_pp) detailDiag.presetPowerVia = _pp.source || '';
        }
      } catch (ePp0) { warnSwallowed('31-caravan/candidates', ePp0); }
      try {
        out.forEach(function (x5) {
          if (!x5) return;
          var cid = String(x5.caravanId || x5.wagonId || '');
          if (cid === '') return;
          var d = detailCacheGet(cid);
          if (!d) return;
          detailDiag.filled++;
          x5.rolePower = d.rolePower;
          x5.heroesCount = d.heroesCount;
          x5.durationTime = d.durationTime;
          x5.roleName = d.roleName || x5.roleName || '';
          x5.roleLevel = (typeof d.roleLevel === 'number' ? d.roleLevel : (x5.roleLevel === undefined ? null : x5.roleLevel));
          x5.allianceAliasName = d.allianceAliasName || x5.allianceAliasName || '';
          if (d.cargoText) x5.cargoText = d.cargoText;
          x5.detailAt = d.at;
          if (typeof d.personalRobLimit === 'number' && d.personalRobLimit > 0 && typeof d.personalRobCount === 'number') {
            x5.personalRobRemain = d.personalRobLimit - d.personalRobCount;
          } else x5.personalRobRemain = null;
          x5.durationRemain = (typeof d.durationTime === 'number') ? d.durationTime : null;
          x5.detailSkips = [];
          if (typeof x5.personalRobRemain === 'number' && x5.personalRobRemain <= 0) x5.detailSkips.push('personal-rob-0');
          if (typeof x5.durationRemain === 'number' && x5.durationRemain <= 0) x5.detailSkips.push('duration-short');
          if (typeof x5.rolePower === 'number' && typeof detailDiag.presetPower === 'number' && x5.rolePower > detailDiag.presetPower) x5.detailSkips.push('too-strong');
        });
        // 详情只补金色候选（候选/地图清单只展示金色）；非金色不再每轮重复请求详情。
        var needDetail = out.filter(function (x6) {
          return x6 && x6.legendary === true && String(x6.caravanId || '') !== '' && !detailCacheGet(String(x6.caravanId || ''));
        });
        needDetail.sort(function (a6, b6) {
          var la6 = a6.legendary ? 0 : 1;
          var lb6 = b6.legendary ? 0 : 1;
          if (la6 !== lb6) return la6 - lb6;
          var qa6 = (typeof a6.quality === 'number') ? a6.quality : -1;
          var qb6 = (typeof b6.quality === 'number') ? b6.quality : -1;
          return qb6 - qa6;
        });
        if (needDetail.length > 0) {
          var dreq = requestDetails(needDetail.slice(0, 8), 'caravan-candidates');
          detailDiag.sent = dreq.sent || 0;
          detailDiag.throttled = dreq.throttled || 0;
          detailDiag.skipped = dreq.skipped || 0;
          detailDiag.reasons = dreq.reasons || {};
          detailDiag.bound = !!dreq.bound;
          detailDiag.bindVia = dreq.bindVia || '';
        }
      } catch (eDet) { detailDiag.reasons = { error: truncText(errMsgOf(eDet), 60) }; }
      out.sort(function (a, b) {
        var ra = (typeof a.remainRob === 'number') ? a.remainRob : -Infinity;
        var rb = (typeof b.remainRob === 'number') ? b.remainRob : -Infinity;
        if (rb !== ra) return rb - ra;
        var qa = (typeof a.quality === 'number') ? a.quality : -1;
        var qb = (typeof b.quality === 'number') ? b.quality : -1;
        if (qb !== qa) return qb - qa;
        var pa = (typeof a.rolePower === 'number') ? a.rolePower : null;
        var pb = (typeof b.rolePower === 'number') ? b.rolePower : null;
        if (pa !== null && pb !== null && pa !== pb) return pa - pb;
        if (pa !== null && pb === null) return -1;
        if (pa === null && pb !== null) return 1;
        return 0;
      });
      return out;
    }
    return {
      protoCandidates: candidates,
      requestList: requestList,
      _mgrOf: mgrOf,
      _goodsQualityOf: goodsQualityOf,
      _armyPositionsOf: armyPositionsOf,
      _armyCurrentGridOf: armyCurrentGridOf,
      _armyMarchOf: armyMarchOf,
      _requestLocations: requestLocations,
      _locState: function () { return caravanLoc; },
      _LOC: {
        ID_GAP_MS: LOC_ID_MIN_GAP_MS,
        GLOBAL_GAP_MS: LOC_GLOBAL_MIN_GAP_MS,
        MAX_PER_ROUND: LOC_MAX_PER_ROUND,
        CACHE_TTL_MS: LOC_CACHE_TTL_MS,
        FAIL_BACKOFF_MS: LOC_FAIL_BACKOFF_MS,
        ROUTE_END_GRACE_MS: LOC_ROUTE_END_GRACE_MS,
        ROUTE_MIN_TTL_MS: LOC_ROUTE_MIN_TTL_MS,
        LIST_REQ_GAP_MS: CARAVAN_LIST_REQ_GAP_MS
      },
      _locIdStr: locIdStr,
      _locRawKindOf: locRawKindOf,
      _serverNowMs: serverNowMsCaravan,
      _serverCompare: ServerCompare,
      _handleLocReply: handleLocReply,
      _ensureLocBound: ensureLocBound,
      _locCacheGet: locCacheGet,
      _locCachePut: locCachePut,
      _locCachePutRoute: locCachePutRoute,
      _resetLocCache: resetLocCache,
      _locRouteOf: locRouteOf,
      _armyGridAtMarch: armyGridAtMarch,
      _requestDetails: requestDetails,
      _detailState: function () { return caravanDetail; },
      _detailCacheGet: detailCacheGet,
      _handleDetailReply: handleDetailReply,
      _ensureDetailBound: ensureDetailBound,
      _DETAIL: {
        ID_GAP_MS: DETAIL_ID_GAP_MS,
        GLOBAL_GAP_MS: DETAIL_GLOBAL_GAP_MS,
        MAX_PER_ROUND: DETAIL_MAX_PER_ROUND,
        CACHE_TTL_MS: DETAIL_CACHE_TTL_MS
      }
    };
  })();

