    function mobStaminaDiscountOf(kind, rawCost, heroIds, heroNames) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var out = {
        kind: k, known: false, rawCost: null, cost: null, factor: 1, sum: 0,
        heroCount: 0, heroIds: [], heroIdsMasked: [], heroNames: [],
        heroObjs: 0, heroVia: '', heroUtilsVia: '',
        prop: null, propVia: '',
        via: 'not-computed(no-hero-ids)', err: ''
      };
      var raw = topNumOf(rawCost);
      if (raw === null || raw < 0) { out.via = 'not-computed(no-raw-cost)'; out.err = 'no-raw-cost'; return out; }
      out.rawCost = raw;
      out.cost = raw;
      var ids = [];
      (heroIds || []).forEach(function (x) {
        var s = String(x === null || x === undefined ? '' : x).trim();
        if (s === '' || s === '0' || ids.indexOf(s) >= 0) return;
        ids.push(s);
      });
      out.heroIds = ids.slice();
      out.heroIdsMasked = ids.map(function (x) { try { return maskIdOf(x); } catch (e0) { return '***'; } });
      var names = [];
      (heroNames || []).forEach(function (x) {
        var s = String(x === null || x === undefined ? '' : x).trim();
        if (s !== '' && names.indexOf(s) < 0) names.push(s);
      });
      out.heroNames = names.slice();
      out.heroCount = ids.length;
      var objs = [];
      if (ids.length > 0) {
        var idx = null;
        try { idx = mobHeroIndexOf(); } catch (e1) { idx = null; }
        for (var i = 0; i < ids.length; i++) {
          var hv = { hero: null, via: '' };
          try { hv = mobHeroOf(idx, ids[i]); } catch (e2) { hv = { hero: null, via: 'error' }; }
          out.heroVia = out.heroVia || (hv.via || '');
          if (hv.hero) objs.push(hv.hero);
        }
      }
      out.heroObjs = objs.length;
      try {
        var sg = mobSg();
        if (sg && sg.PsDoubleProperty && sg.PsDoubleProperty.STAMINA_COST_PERCENT !== undefined && sg.PsDoubleProperty.STAMINA_COST_PERCENT !== null) {
          var pn = topNumOf(sg.PsDoubleProperty.STAMINA_COST_PERCENT);
          if (pn !== null) { out.prop = pn; out.propVia = 'sg.PsDoubleProperty.STAMINA_COST_PERCENT'; }
        }
      } catch (e3) { warnSwallowed('43-mobcamp-attack/mobStaminaDiscountOf', e3); }
      if (out.prop === null) { out.prop = STAMINA_COST_PERCENT_FALLBACK; out.propVia = 'fallback-number:STAMINA_COST_PERCENT'; }
      var hu = null;
      try {
        var expH = antiqueExportOf('HeroUtils', HERO_UTILS_HINTS);
        if (expH && expH.found && expH.value) { hu = expH.value; out.heroUtilsVia = 'antiqueExportOf:' + (expH.via || ''); }
      } catch (e4) { warnSwallowed('43-mobcamp-attack/mobStaminaDiscountOf', e4); }
      if (!hu) {
        try {
          var vh = sysExportOfTop(logicWinOf(), 'HeroUtils', HERO_UTILS_HINTS);
          if (vh) { hu = vh; out.heroUtilsVia = 'sysExportOfTop'; }
        } catch (e5) { warnSwallowed('43-mobcamp-attack/mobStaminaDiscountOf', e5); }
      }
      if (hu && typeof hu.getAllHeroSkillEffectValueByProperty !== 'function') {
        try { if (hu.Instance && typeof hu.Instance.getAllHeroSkillEffectValueByProperty === 'function') hu = hu.Instance; } catch (e6) { }
      }
      if (hu && typeof hu.getAllHeroSkillEffectValueByProperty === 'function' && objs.length > 0) {
        try {
          var sum = topNumOf(hu.getAllHeroSkillEffectValueByProperty(objs, out.prop));
          if (sum !== null) {
            var factor = Math.max(1 + sum, 0);
            out.sum = sum;
            out.factor = factor;
            out.cost = Math.ceil(raw * factor);
            out.known = true;
            out.via = 'HeroUtils.STAMINA_COST_PERCENT';
            return out;
          }
          out.err = 'sum-not-number';
        } catch (e7) { out.err = 'hero-utils-error:' + truncText(errMsgOf(e7), 40); }
      }
      var hasZhurong = names.some(function (n) { return n.indexOf(STAMINA_ZHURONG_NAME) >= 0; });
      if (hasZhurong) {
        out.sum = STAMINA_ZHURONG_SUM;
        out.factor = STAMINA_ZHURONG_FACTOR;
        out.cost = Math.ceil(raw * STAMINA_ZHURONG_FACTOR);
        out.known = true;
        out.via = 'fallback:zhurong-0.8';
        return out;
      }
      out.via = 'not-computed(' + (out.err || (out.heroCount === 0 ? 'no-hero-ids'
        : (objs.length === 0 ? 'hero-object-missing' : (hu ? 'hero-utils-method-missing' : 'no-hero-utils')))) + ')';
      return out;
    }

    function mobStaminaCostOf(kind, row, opts) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var o = (opts && typeof opts === 'object') ? opts : {};
      var out = {
        cost: null, via: 'unknown', candidates: [],
        gridVia: '', metaId: '', metaIdVia: '', cfgVia: '', cfgRowKeys: [],
        bonusVia: 'not-computed(uses-raw-conservative)', bonusErr: '',
        rawCost: null, discountFactor: 1, discountSum: 0, discountHeroCount: 0,
        discountHeroIdsMasked: [], discountKnown: false,
        detailVia: '', detailMetaId: '', detailMetaIds: {}, detailRawKeys: [],
        detailRequested: false, detailSkipped: '', detailUnavailable: '',
        detailPending: false, detailAllowFallback: false,
        detailNoReply: false, detailRequestsForNode: 0, detailExhausted: false,
        fallbackRows: 0, fallbackMatched: 0, fallbackValues: [],
        fallbackTable: '', fallbackLevelRows: 0,
        fallbackTimeMetaId: '', fallbackTimeMetaVia: '',
        fallbackRallyTimeCandidates: [], fallbackRallyTimeVariants: 0
      };
      if (!row) { out.via = 'no-row'; return out; }
      var cands = [];
      function add(v, via, prio) {
        var n = topNumOf(v);
        if (n === null || !isFinite(n) || n < 0) return;
        cands.push({ value: Math.ceil(n), via: via, prio: (typeof prio === 'number') ? prio : 9 });
      }
      var gridRes = gridNodeOf(row.x, row.y);
      out.gridVia = gridRes.via || '';
      var nodeData = gridRes.data;
      var gridPrio = (k === 'camp') ? 3 : 1;
      var rowPhysPrio = 2;
      var cfgRallyPrio = (k === 'camp') ? 1 : 9;
      var cfgSCostPrio = (k === 'camp') ? 9 : 3;
      var energyPrio = (k === 'camp') ? 4 : 4;
      add(safeFieldOf(row, 'physicalExertion'), 'row.physicalExertion', rowPhysPrio);
      add(safeFieldOf(row, 'staminaCost'), 'row.staminaCost', rowPhysPrio);
      add(safeFieldOf(row, 'rallyCost'), 'row.rallyCost', cfgRallyPrio);
      add(safeFieldOf(row, 'sGCost'), 'row.sGCost', cfgSCostPrio);
      add(safeFieldOf(row, 'energyCost'), 'row.energyCost', energyPrio);
      var srcObjs = [{ o: row, via: 'row' }];
      if (nodeData) {
        add(safeFieldOf(nodeData, 'physicalExertion'), gridRes.via + '.physicalExertion', gridPrio);
        srcObjs.push({ o: nodeData, via: gridRes.via });
        ['serverData', 'localData', 'npcMeta'].forEach(function (f) {
          var sub = safeFieldOf(nodeData, f);
          if (sub && typeof sub === 'object') {
            add(safeFieldOf(sub, 'physicalExertion'), gridRes.via + '.' + f + '.physicalExertion', gridPrio);
            srcObjs.push({ o: sub, via: gridRes.via + '.' + f });
          }
        });
      }
      function cfgCostOf(metaId, viaTag) {
        var res = { costAdded: false, cfgVia: '', cfgRowKeys: [] };
        if (!metaId) return res;
        try {
          var winC = logicWinOf();
          var cu = cfgUtilsTop(winC);
          if (cu && typeof cu.GetRawConfigById === 'function') {
            var enumBase = (k === 'camp') ? 'WorldBoss' : 'Npc';
            var keys = [];
            try { keys.push(cfgEnumKeyTop(winC, enumBase)); } catch (e0) { }
            keys.push(enumBase, 'Cfg' + enumBase);
            var idStr = metaId;
            var idNum = Number(idStr);
            var idArg = (isFinite(idNum) && String(idStr).trim() !== '') ? idNum : idStr;
            var rowCfg = null;
            for (var ki = 0; ki < keys.length && !rowCfg; ki++) {
              try { rowCfg = cu.GetRawConfigById(keys[ki], idArg); } catch (e1) { rowCfg = null; }
              if (!rowCfg) { try { rowCfg = cu.GetRawConfigById(keys[ki], idStr); } catch (e2) { rowCfg = null; } }
            }
            if (rowCfg) {
              res.cfgRowKeys = safeKeysOf(rowCfg);
              var cfgName = 'Cfg' + enumBase;
              var before = cands.length;
              add(safeFieldOf(rowCfg, 'rallyCost'), cfgName + '.rallyCost:' + viaTag, cfgRallyPrio);
              add(safeFieldOf(rowCfg, 'sGCost'), cfgName + '.sGCost:' + viaTag, cfgSCostPrio);
              add(safeFieldOf(rowCfg, 'energyCost'), cfgName + '.energyCost:' + viaTag, energyPrio);
              res.costAdded = cands.length > before;
              res.cfgVia = cfgName;
            } else res.cfgVia = 'cfg-miss:' + viaTag;
          } else res.cfgVia = 'no-config-utils';
        } catch (eAll) { res.cfgVia = 'error'; }
        return res;
      }
      var metaP = { value: '', key: '', via: '' };
      for (var si = 0; si < srcObjs.length && metaP.value === ''; si++) {
        var got = textFrom([srcObjs[si].o], ['linkMetaId', 'metaId', 'npcMetaId', 'id', 'configId']);
        if (got.value) { metaP = { value: got.value, key: got.key, via: srcObjs[si].via + ':' + got.key }; }
      }
      if (metaP.value !== '') {
        out.metaId = metaP.value;
        out.metaIdVia = metaP.via;
        var cfgA = cfgCostOf(metaP.value, out.metaIdVia);
        out.cfgVia = cfgA.cfgVia;
        out.cfgRowKeys = cfgA.cfgRowKeys;
      }
      var needDetail = (metaP.value === '') || (cands.length === 0);
      if (needDetail) {
        var det = nodeDetailFor(k, row, { send: (o.sendDetail === true), reason: String(o.reason || 'stamina-cost') });
        out.detailVia = det.metaIdVia || '';
        out.detailMetaIds = det.metaIds || {};
        out.detailRawKeys = det.rawKeys || [];
        out.detailRequested = !!det.requested;
        out.detailSkipped = det.skipped || '';
        out.detailUnavailable = det.unavailable || '';
        out.detailPending = !!det.pending;
        out.detailAllowFallback = !!det.allowFallback;
        out.detailNoReply = !!det.noReply;
        out.detailRequestsForNode = det.requestsForNode || 0;
        out.detailExhausted = !!det.exhausted;
        if (det.metaId) {
          out.detailMetaId = det.metaId;
          if (metaP.value === '') {
            metaP = { value: det.metaId, key: 'metaId', via: 'nodeDetail:' + det.metaIdVia };
            out.metaId = det.metaId;
            out.metaIdVia = 'nodeDetail:' + det.metaIdVia;
            out.gridVia = out.gridVia || '';
          }
          var cfgB = cfgCostOf(det.metaId, 'nodeDetail:' + det.metaIdVia);
          if (cfgB.cfgVia) out.cfgVia = cfgB.cfgVia;
          if (cfgB.cfgRowKeys.length > 0) out.cfgRowKeys = cfgB.cfgRowKeys;
        }
        if (metaP.value === '' && !det.metaId) {
          out.metaIdVia = 'no-meta-id(' + (det.unavailable || det.skipped || gridRes.via || 'grid-unavailable') + ')';
        }
      }
      var best = null;
      cands.forEach(function (c) { if (best === null || c.prio < best.prio) best = c; });
      if (best === null || k === 'camp') {
        var fb = mobLevelFallbackCostOf(k, row.level);
        out.fallbackRows = fb.rows;
        out.fallbackMatched = fb.matched;
        out.fallbackLevelRows = fb.levelRows || 0;
        out.fallbackValues = fb.values;
        out.fallbackTable = fb.table || '';
        out.fallbackTimeMetaId = fb.timeMetaId || '';
        out.fallbackTimeMetaVia = fb.timeMetaVia || '';
        out.fallbackRallyTimeCandidates = fb.timeMetaCandidates || [];
        out.fallbackRallyTimeVariants = fb.variants || 0;
        if (best === null && fb.cost !== null) {
          add(fb.cost, fb.via, 8);
          out.cfgVia = (out.cfgVia ? out.cfgVia + ';' : '') + fb.via;
          out.detailVia = out.detailVia || 'level-fallback';
        } else if (best === null && fb.err) {
          out.detailVia = (out.detailVia ? out.detailVia + ';' : '') + 'level-fallback-empty:' + fb.err;
        }
      }
      best = null;
      cands.forEach(function (c) {
        if (best === null || c.prio < best.prio) best = c;
      });
      out.candidates = cands;
      out.rawCost = best ? best.value : null;
      out.cost = out.rawCost;
      out.via = best ? best.via : 'unknown';
      if (out.rawCost !== null && (((o.heroIds || []).length > 0) || ((o.heroNames || []).length > 0))) {
        var dis = mobStaminaDiscountOf(k, out.rawCost, o.heroIds, o.heroNames);
        out.discountFactor = dis.factor;
        out.discountSum = dis.sum;
        out.discountHeroCount = dis.heroCount;
        out.discountHeroIdsMasked = dis.heroIdsMasked || [];
        out.discountKnown = !!dis.known;
        out.bonusVia = dis.via || 'not-computed(uses-raw-conservative)';
        out.bonusErr = dis.err || '';
        if (dis.known && dis.cost !== null) out.cost = dis.cost;
      }
      return out;
    }

    function mobLevelFallbackCostOf(kind, level) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var out = {
        cost: null, timeMetaId: '', timeMetaVia: '', rallyTime: '',
        timeMetaCandidates: [], tokenRows: 0, variants: 0, levelRows: 0,
        rows: 0, matched: 0, values: [], via: '', err: '', table: ''
      };
      var lv = topNumOf(level);
      if (lv === null) { out.err = 'no-level'; return out; }
      try {
        var win = logicWinOf();
        var cu = cfgUtilsTop(win);
        if (!cu || typeof cu.GetCfgRawList !== 'function') { out.err = 'no-config-utils'; return out; }
        var enumBase = (k === 'camp') ? 'WorldBoss' : 'Npc';
        var keys = [];
        try { keys.push(cfgEnumKeyTop(win, enumBase)); } catch (e0) { }
        keys.push(enumBase, 'Cfg' + enumBase);
        var list = null;
        var usedKey = '';
        for (var ki = 0; ki < keys.length && !list; ki++) {
          try { list = cu.GetCfgRawList(keys[ki]); } catch (e1) { list = null; }
          if (list && typeof list.length === 'number') usedKey = keys[ki];
          else list = null;
        }
        if (!list) { out.err = 'no-cfg-list'; return out; }
        out.table = usedKey;
        out.rows = list.length;
        var vals = [];
        var tms = [];
        var tokens = [];
        var counts = {};
        var levelRows = 0;
        for (var i = 0; i < list.length; i++) {
          var rowF = list[i];
          if (!rowF || typeof rowF !== 'object') continue;
          var lvF = topNumOf(safeFieldOf(rowF, 'level'));
          if (lvF === null) lvF = topNumOf(safeFieldOf(rowF, 'lv'));
          if (lvF === null || lvF !== lv) continue;
          levelRows++;
          var rtF = safeFieldOf(rowF, 'rallyTime');
          var rtStr = (rtF === null || rtF === undefined) ? '' : String(rtF).trim();
          var rallyCostF = topNumOf(safeFieldOf(rowF, 'rallyCost'));
          if (k === 'camp' && rtStr === '' && rallyCostF === null) continue;
          out.matched++;
          if (rtStr !== '') {
            var tok = String(rtStr.split('|')[0] || '').trim();
            if (tok !== '') {
              tms.push(tok);
              if (!hasOwnOf(counts, tok)) { counts[tok] = 0; tokens.push(tok); }
              counts[tok]++;
            }
          }
          var fields = (k === 'camp')
            ? [rallyCostF, topNumOf(safeFieldOf(rowF, 'energyCost'))]
            : [topNumOf(safeFieldOf(rowF, 'sGCost')), topNumOf(safeFieldOf(rowF, 'energyCost')), topNumOf(safeFieldOf(rowF, 'physicalExertion'))];
          for (var ci = 0; ci < fields.length; ci++) {
            var cv = fields[ci];
            if (cv !== null && isFinite(cv) && cv >= 0) { vals.push(Math.ceil(cv)); break; }
          }
        }
        out.levelRows = levelRows;
        out.tokenRows = tms.length;
        out.variants = tokens.length;
        out.values = vals.slice(0, 8);
        out.via = 'level-fallback(max):' + usedKey + '(level=' + lv + ',rows=' + out.matched + ')';
        if (k === 'camp') {
          var candList = tokens.map(function (tk) { return { token: tk, count: counts[tk] || 0 }; });
          candList.sort(function (a, b) {
            if (b.count !== a.count) return b.count - a.count;
            return tokens.indexOf(a.token) - tokens.indexOf(b.token);
          });
          out.timeMetaCandidates = candList.slice(0, 8);
          if (candList.length === 0) {
            out.timeMetaVia = 'level-fallback(no-token,rows=' + out.matched + ',matched=' + out.tokenRows + ',variants=0)';
            out.err = 'no-rally-time-token';
          } else {
            var winTok = candList[0].token;
            out.timeMetaId = winTok;
            out.rallyTime = winTok;
            out.timeMetaVia = 'level-fallback(mode=' + winTok + ',rows=' + out.matched +
              ',matched=' + out.tokenRows + ',variants=' + out.variants + ')';
          }
        }
        if (vals.length === 0) { out.err = out.err || 'no-row-cost'; return out; }
        var mx = vals[0];
        for (var vi = 1; vi < vals.length; vi++) if (vals[vi] > mx) mx = vals[vi];
        out.cost = mx;
      } catch (eAll) {
        out.err = 'error:' + truncText(errMsgOf(eAll), 40);
      }
      return out;
    }

    function mobArmyTypeOf(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var name = ARMY_TYPE_NAME_OF[k] || 'ATTACK';
      var out = { value: null, via: 'none', name: name, kind: k };
      try {
        var sg = mobSg();
        if (sg && sg.PsArmyType && sg.PsArmyType[name] !== undefined && sg.PsArmyType[name] !== null) {
          var n = topNumOf(sg.PsArmyType[name]);
          if (n !== null) { out.value = n; out.via = 'sg.PsArmyType.' + name; return out; }
        }
      } catch (e0) { warnSwallowed('43-mobcamp-attack/mobArmyTypeOf', e0); }
      if (hasOwnOf(ARMY_TYPE_FALLBACK, name)) {
        out.value = ARMY_TYPE_FALLBACK[name];
        out.via = 'fallback-number:' + name;
      }
      return out;
    }

    function mobNodeTypeOf(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var name = NODE_TYPE_NAME_OF[k] || 'NPC';
      var out = { value: null, via: 'none', name: name, kind: k };
      try {
        var sg = mobSg();
        if (sg && sg.PsMapNodeType && sg.PsMapNodeType[name] !== undefined && sg.PsMapNodeType[name] !== null) {
          var n = topNumOf(sg.PsMapNodeType[name]);
          if (n !== null) { out.value = n; out.via = 'sg.PsMapNodeType.' + name; return out; }
        }
      } catch (e0) { warnSwallowed('43-mobcamp-attack/mobNodeTypeOf', e0); }
      if (hasOwnOf(NODE_TYPE_FALLBACK, name)) {
        out.value = NODE_TYPE_FALLBACK[name];
        out.via = 'fallback-number:' + name;
      }
      return out;
    }

    function mobServerTypeOf() {
      var out = { value: undefined, via: 'none', scene: '', name: '' };
      try {
        var sg0 = mobSg();
        if (sg0 && sg0.serverTypeByCurBattleScene !== undefined && sg0.serverTypeByCurBattleScene !== null) {
          var n0 = topNumOf(sg0.serverTypeByCurBattleScene);
          if (n0 !== null) { out.value = n0; out.via = 'sg.serverTypeByCurBattleScene'; return out; }
        }
      } catch (e0) { warnSwallowed('43-mobcamp-attack/mobServerTypeOf', e0); }
      var scene = '';
      try {
        var cc = antiqueCc();
        var scn = (cc && cc.director && typeof cc.director.getScene === 'function') ? cc.director.getScene() : null;
        if (scn && scn.name) scene = String(scn.name);
      } catch (e1) { warnSwallowed('43-mobcamp-attack/mobServerTypeOf', e1); }
      if (!scene) scene = String(runtime.lastSceneName || '');
      out.scene = scene;
      var name = '';
      if (scene === 'slg_worldmap_gvg') name = 'GVG_BATTLE';
      else if (scene === 'slg_worldmap_pubg') name = 'PUBG_BATTLE';
      else if (scene === 'slg_worldmap_eft') name = 'PUBC_BATTLE';
      else if (scene === 'slg_worldmap_jgzz') name = 'JGZZ_BATTLE';
      out.name = name;
      if (!name) { out.via = 'scene-plain(' + (scene || 'unknown') + ')'; return out; }
      try {
        var sg1 = mobSg();
        if (sg1 && sg1.PsServerType && sg1.PsServerType[name] !== undefined && sg1.PsServerType[name] !== null) {
          var n1 = topNumOf(sg1.PsServerType[name]);
          if (n1 !== null) { out.value = n1; out.via = 'sg.PsServerType.' + name; return out; }
        }
      } catch (e2) { warnSwallowed('43-mobcamp-attack/mobServerTypeOf', e2); }
      if (hasOwnOf(SERVER_TYPE_FALLBACK, name)) {
        out.value = SERVER_TYPE_FALLBACK[name];
        out.via = 'fallback-number:' + name;
      }
      return out;
    }

    var attackMsgRt = { mgrs: [], bound: false, via: '', key: null, keyVia: '', at: 0, failAt: 0, err: '', replies: 0, lastReply: null, broadcastLogs: 0, broadcastMuted: 0 };
    var ATTACK_BIND_RETRY_MS = 10000;
    // 417 广播日志的节流窗口（按 setoutType 分桶，首次必写）。
    var ARMY_SETOUT_BROADCAST_LOG_GAP_MS = 3000;
    function ensureAttackReplyBound() {
      var mm = null;
      try { mm = mobMsgMgr(); } catch (e0) { mm = null; }
      if (!mm) { attackMsgRt.err = 'no-msg-mgr'; return false; }
      try { if (attackMsgRt.mgrs.indexOf(mm) >= 0 && attackMsgRt.bound) return true; } catch (e1) { }
      var now = Date.now();
      if (attackMsgRt.bound && (now - (attackMsgRt.at || 0)) < ATTACK_BIND_RETRY_MS) return true;
      // 绑定失败按窗口节流重试：不能因为「上次试过」就当成绑好了（必须修-1），
      // 也不能每拍都刷一条失败日志。
      if (attackMsgRt.failAt && (now - attackMsgRt.failAt) < ATTACK_BIND_RETRY_MS) return false;
      // mgrs 已经堆了 6 台不同 MsgMgr：不再继续累加重试，但也不能假报「已绑定」——
      // 没绑上就是没绑上（返回 false，交给调用方按未绑定处理）。
      if ((attackMsgRt.mgrs || []).length >= 6) return false;
      var k = mobMsgKey('GcArmySetout');
      attackMsgRt.key = k.key;
      attackMsgRt.keyVia = k.via;
      if (typeof k.key !== 'number' || !isFinite(k.key)) { attackMsgRt.err = 'msgkey-missing'; return false; }
      var cb = function (bytes) { try { handleAttackReply(bytes); } catch (e2) { return false; } return false; };
      var bound = false;
      try {
        // 417 是广播：走 observe 通道（每条回包都调用、不参与认领）。用 on 注册时，
        // 谁先绑定谁先认领 —— 集结先认领就把营寨的广播留痕与一键采集确认吃掉了（必须修-3）。
        bound = (MsgBus.observe(k.key, 'mobcamp.attack', cb) === true);
        if (bound) { attackMsgRt.via = 'MsgBus.observe'; attackMsgRt.err = ''; }
        else { attackMsgRt.err = 'msgbus-observe-false'; }
      } catch (e3) { attackMsgRt.err = truncText(errMsgOf(e3), 60); }
      if (!bound) {
        var nf = mobNotifier();
        if (nf && typeof nf.listen === 'function') {
          try { nf.listen('MSG_' + k.key, cb); bound = true; attackMsgRt.via = 'notifier-listen'; } catch (e4) { attackMsgRt.err = truncText(errMsgOf(e4), 60); }
        }
      }
      if (bound) {
        try { attackMsgRt.mgrs.push(mm); } catch (e5) { }
        attackMsgRt.bound = true;
        attackMsgRt.at = now;
        attackMsgRt.failAt = 0;
        attackMsgRt.err = '';
      } else {
        if (!attackMsgRt.err) attackMsgRt.err = 'no-reg-entry';
        // 未绑定：不留「已绑定」的记录（mgrs 是假绑定被判定的依据），记失败时刻用于窗口重试。
        attackMsgRt.mgrs = [];
        attackMsgRt.bound = false;
        attackMsgRt.at = 0;
        attackMsgRt.via = '';
        attackMsgRt.failAt = now;
        if (logThrottleOk('mobcamp/attack-bind-fail', 10000)) {
          Logger.warn(TAGS.sessionState, 'attack reply handler bind failed', {
            msgKey: k.key, owner: 'mobcamp.attack', err: attackMsgRt.err || 'no-reg-entry', retryInMs: ATTACK_BIND_RETRY_MS
          });
        }
      }
      Logger.info(TAGS.sessionState, 'attack reply handler bind', {
        bound: bound, via: attackMsgRt.via || 'none', msgKey: k.key, keyVia: k.via, err: attackMsgRt.err || '',
        note: 'GcArmySetout(417) 广播，仅记 mobcp/army-setout-broadcast，不做成功判定'
      });
      return bound;
    }

    // 会话停止时摘掉出征回包处理器，避免反复启停累积旧闭包（B5）。
    function unbindAttackReply(reason) {
      try {
        if (typeof MsgBus === 'undefined' || !MsgBus || typeof MsgBus.off !== 'function') return false;
        var k = mobMsgKey('GcArmySetout');
        var off = MsgBus.off(k.key, 'mobcamp.attack') === true;
        if (off) {
          attackMsgRt.bound = false;
          attackMsgRt.at = 0;
          attackMsgRt.via = '';
          Logger.info(TAGS.sessionState, 'attack reply handler unbound', { reason: String(reason || ''), msgKey: k.key, via: 'MsgBus.off' });
        }
        return off;
      } catch (e0) { return false; }
    }

    function attackClear(kind, why) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var rt = attackRt[k];
      if (rt.confirmTimer !== null) {
        try { Scheduler.remove('mobcamp.attack-confirm:' + k); } catch (e0) { }
        rt.confirmTimer = null;
      }
      var was = !!rt.attacking;
      rt.attacking = false;
      rt.confirming = false;
      rt.pending = null;
      rt.confirm = null;
      if (was) rt.lastError = rt.lastError || String(why || 'cleared');
      rt.nextAttemptAt = 0;
      return was;
    }

    function campPeekCameraMoved(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      if (k !== 'camp') return false;
      var l = campPeekRt.last;
      return !!(campPeekRt.active || (l && l.jumped));
    }

    function attackWait(kind, reason, extra) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var rt = attackRt[k];
      var now = Date.now();
      var why = String(reason || 'wait');
      rt.lastWaitReason = why;
      rt.lastWaitAt = now;
      rt.nextAttemptAt = now + ATTACK_MIN_GAP_MS;
      if (why !== rt.lastWaitReasonLogged || (now - rt.lastWaitLogAt) >= ATTACK_WAIT_LOG_MIN_MS) {
        rt.lastWaitReasonLogged = why;
        rt.lastWaitLogAt = now;
        var f = {
          kind: k, label: KIND_LABEL[k], reason: why, sent: false, cameraMoved: campPeekCameraMoved(k), attempts: rt.attempts,
          batchReadyCount: rt.lastTeam ? (rt.lastTeam.batchReadyCount || 0) : 0,
          batchSentCount: rt.lastBatch ? (rt.lastBatch.sent || 0) : 0,
          batchSize: rt.lastBatch ? (rt.lastBatch.size || 0) : 0,
          presetSelected: (cfgOf(k).cfg.presetIds || []).length,
          presetScanned: rt.lastTeam ? (rt.lastTeam.presetScanned || 0) : 0,
          disappearedCount: rt.disappearedCount || 0
        };
        if (extra && typeof extra === 'object') Object.keys(extra).forEach(function (x) { f[x] = extra[x]; });
        Logger.info(attackTagOf(k, 'wait'), KIND_LABEL[k] + ' attack wait: ' + why, f);
      }
      notifyPanel();
    }

    function attackStop(kind, why, hint) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var ss = sessions[k];
      var rt = attackRt[k];
      var reason = String(why || 'stopped');
      attackClear(k, 'attack-stop:' + reason);
      ss.lastHint = hint || ('已停止（' + reason + '）');
      Logger.info(attackTagOf(k, 'stop'), KIND_LABEL[k] + ' attack stop', (function () {
        var stopF = {
          kind: k, label: KIND_LABEL[k], why: reason, hint: ss.lastHint,
          attempts: rt.attempts, failStreak: rt.failStreak,
          costUnknownStreak: rt.costUnknownStreak, staminaUnknownStreak: rt.staminaUnknownStreak,
          noStateChangeStreak: rt.noStateChangeStreak,
          disappearedCount: rt.disappearedCount || 0,
          lastBatch: rt.lastBatch,
          noticeBound: !!mobDiagRt.noticeBound.bound,
          noticeBoundVia: mobDiagRt.noticeBound.via || '',
          noticeBoundErr: mobDiagRt.noticeBound.err || '',
          noticeBoundKeys: mobDiagRt.noticeBound.keys || {},
          lastServerReject: rt.lastServerReject,
          lastResult: rt.lastResult, lastError: rt.lastError,
          campPeek: campPeekInfoOf(k, null, null),
          cameraMoved: campPeekCameraMoved(k), sendEnabled: true
        };
        var stopDis = mobStaminaDiscountFields(null, rt);
        stopF.stamina = rt.lastStamina;
        Object.keys(stopDis).forEach(function (sk2) { stopF[sk2] = stopDis[sk2]; });
        return stopF;
      })());
      stop(k, 'attack-' + reason, reason);
      return { ok: true, why: reason };
    }

    function settleAttack(kind, ok, opt) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var rt = attackRt[k];
      var ss = sessions[k];
      var now = Date.now();
      var o = (opt && typeof opt === 'object') ? opt : {};
      var pend = rt.pending || {};
      var batch = rt.batch || null;
      var sentAt = Number(pend.sentAt || pend.at || 0);
      var dur = sentAt ? Math.max(0, now - sentAt) : 0;
      var key = String(pend.key || '');
      var batchSize = batch ? (batch.size || 0) : 0;
      var batchSent = batch ? (batch.sent || 0) : 0;
      var batchPresetKeys = batch ? (batch.presetKeys || []).slice() : [];
      var batchCandidateKeys = batch ? (batch.candidateKeys || []).slice() : [];
      if (batchCandidateKeys.length === 0 && key !== '') batchCandidateKeys = [key];
      if (batchPresetKeys.length === 0 && pend.presetKey) batchPresetKeys = [String(pend.presetKey)];
      if (batchSize <= 0) batchSize = Math.max(1, batchSent || 1);
      if (batchSent <= 0) batchSent = Math.max(1, batchCandidateKeys.length);
      if (rt.confirmTimer !== null) {
        try { Scheduler.remove('mobcamp.attack-confirm:' + k); } catch (e0) { }
        rt.confirmTimer = null;
      }
      rt.attacking = false;
      rt.confirming = false;
      rt.pending = null;
      rt.confirm = null;
      rt.batch = null;
      rt.lastBatch = {
        at: now, size: batchSize, sent: batchSent, ok: !!ok,
        presetKeys: batchPresetKeys, candidateKeys: batchCandidateKeys,
        preQueueUsed: batch ? batch.preQueueUsed : null
      };
      rt.lastAt = now;
      rt.lastCandidateKey = batchCandidateKeys.length > 0 ? String(batchCandidateKeys[0]) : key;
      // 兼容单队口径：批次存在时取第 1 队的预设键
      rt.lastPresetKey = batchPresetKeys.length > 0 ? String(batchPresetKeys[0]) : String(pend.presetKey || rt.lastPresetKey || '');
      var row = pend.row || null;
      var rule = String(o.via || (ok ? 'state-confirmed' : 'no-state-change'));
      var via = ok ? 'state-confirmed' : 'no-state-change';
      var _srvNotice = (!ok && o.detail && o.detail.noticeCode) ? o.detail : null;
      var rejectReason = String(o.rejectReason || '');
      var targetGone = (!ok) && (!!o.targetGone || mobNoticeIsTargetGone(
        _srvNotice ? _srvNotice.noticeCode : '', _srvNotice ? _srvNotice.noticeTextZh : ''));
      // 确认超时无状态变化时，先校验目标还在不在；网格已经空了/uid 变了就别再重试同一节点。
      var timeoutGone = null;
      if (!ok && !targetGone && !_srvNotice && row && (rule === 'no-state-change')) {
        try {
          var tvS = mobPreSendVerifyOf(k, { row: row, key: key });
          if (tvS && tvS.available && tvS.exists === false) {
            targetGone = true;
            timeoutGone = tvS;
            rejectReason = 'server-rejected:target-gone';
          }
        } catch (eTvS) { timeoutGone = null; }
      }
      var goneMarks = [];
      if (ok) {
        rt.lastResult = 'success';
        rt.lastError = '';
        rt.lastOkAt = now;
        rt.failStreak = 0;
        rt.noStateChangeStreak = 0;
        try { var cS1 = mobCampCountsOf(k); cS1.lastResult = 'success'; mobCampCountsMirror(); } catch (eCS1) { }
        // 批次里每个候选都进冷却（同一候选只发一次；多队打同一目标也不再重复）
        batchCandidateKeys.forEach(function (ck) { if (ck) rt.cooldown[ck] = now + ATTACK_COOLDOWN_MS; });
        if (key !== '') rt.cooldown[key] = now + ATTACK_COOLDOWN_MS;
        try {
          var rowsS = candidatesOf(k);
          rowsS.forEach(function (r0) {
            if (!r0) return;
            if (batchCandidateKeys.indexOf(attackKeyOf(r0)) < 0) return;
            try {
              r0.attackedAt = now;
              r0.attackCooldownUntil = now + ATTACK_COOLDOWN_MS;
              r0.attackResult = 'success';
            } catch (eRow) { warnSwallowed('43-mobcamp-attack/settleAttack', eRow); }
          });
        } catch (eRows) { warnSwallowed('43-mobcamp-attack/settleAttack', eRows); }
        if (row) {
          try {
            row.attackedAt = now;
            row.attackCooldownUntil = now + ATTACK_COOLDOWN_MS;
            row.attackResult = 'success';
          } catch (e1) { warnSwallowed('43-mobcamp-attack/settleAttack', e1); }
        }
        rt.nextAttemptAt = now + ATTACK_SUCCESS_GUARD_MS;
        if (ss.running) {
          ss.lastHint = batchSent > 1
            ? ('攻击已确认 ' + batchSent + ' 队 · 等待队伍返回')
            : '攻击已确认 · 等待队伍返回';
        }
      } else {
        rt.lastResult = 'unconfirmed';
        rt.lastError = String(o.error || (targetGone ? 'server-rejected:target-gone' : 'no-state-change'));
        try { var cS2 = mobCampCountsOf(k); cS2.lastResult = 'unconfirmed'; mobCampCountsMirror(); } catch (eCS2) { }
        if (targetGone) {
          // 一次目标消失不停整个会话：单独计数 + 候选标 gone + 催新搜索，不进 noStateChangeStreak
          try {
            batchCandidateKeys.forEach(function (ck) {
              if (!ck) return;
              var g = mobMarkCandidateGone(k, ck, rejectReason || 'target-gone:' + (rule || ''), {
                via: via, noticeCode: _srvNotice ? _srvNotice.noticeCode : '',
                gridVia: timeoutGone ? (timeoutGone.gridVia || '') : ''
              });
              goneMarks.push({ key: ck, result: g });
            });
          } catch (eGone) { warnSwallowed('43-mobcamp-attack/settleAttack', eGone); }
          rt.nextAttemptAt = now + ATTACK_MIN_GAP_MS;
          attackWait(k, 'candidate-gone', {
            candidateKey: key,
            rejectReason: rejectReason || 'target-gone',
            noticeCode: _srvNotice ? _srvNotice.noticeCode : '',
            noticeTextZh: _srvNotice ? (_srvNotice.noticeTextZh || '') : '',
            disappearedCount: rt.disappearedCount || 0,
            cooldownMs: CANDIDATE_GONE_COOLDOWN_MS,
            batchSize: batchSize, batchSent: batchSent,
            batchCandidateKeys: batchCandidateKeys, batchPresetKeys: batchPresetKeys,
            gridVia: timeoutGone ? (timeoutGone.gridVia || '') : '',
            verifyVia: timeoutGone ? (timeoutGone.via || '') : ''
          });
          if (ss.running) {
            ss.lastHint = '目标已消失（' + (rejectReason || 'BattleTip30') + '）· 已换目标，稍后自动重新搜索';
          }
        } else {
          rt.noStateChangeStreak++;
          rt.nextAttemptAt = now + ATTACK_RETRY_AFTER_UNACCEPTED_MS;
          if (ss.running) {
            ss.lastHint = '发送后未看到状态变化（' + rt.lastError + '）· 已 ' + rt.noStateChangeStreak +
              '/' + ATTACK_NO_CHANGE_MAX + ' 次，稍后重试同一候选';
          }
        }
      }
      var f = {
        kind: k, label: KIND_LABEL[k], ok: !!ok,
        via: via,
        confirmRule: rule,
        durationMs: dur,
        candidateKey: batchCandidateKeys.length > 0 ? String(batchCandidateKeys[0]) : key,
        candidateNodeId: row ? maskIdOf(row.nodeId || '') : '',
        x: row ? row.x : null,
        y: row ? row.y : null,
        level: row ? row.level : null,
        presetKey: rt.lastPresetKey,
        batchSize: batchSize,
        batchSent: batchSent,
        batchPresetKeys: batchPresetKeys,
        batchCandidateKeys: batchCandidateKeys,
        batchCandidateMasked: batchCandidateKeys.slice(0, 8).map(function (ck) { return maskIdOf(String(ck).split('|')[0]); }),
        preQueueUsed: pend.preQueueUsed === undefined ? (batch ? batch.preQueueUsed : null) : pend.preQueueUsed,
        queueUsedNow: o.queueUsedNow === undefined ? null : o.queueUsedNow,
        confirmPolls: o.polls === undefined ? null : o.polls,
        confirmDetail: o.detail || null,
        noStateChangeStreak: rt.noStateChangeStreak,
        noStateChangeMax: ATTACK_NO_CHANGE_MAX,
        failStreak: rt.failStreak,
        disappearedCount: rt.disappearedCount || 0,
        cooldownMs: ok ? ATTACK_COOLDOWN_MS : 0,
        retryMs: ok ? ATTACK_SUCCESS_GUARD_MS : (targetGone ? ATTACK_MIN_GAP_MS : ATTACK_RETRY_AFTER_UNACCEPTED_MS),
        campPeek: campPeekInfoOf(k, row, null),
        searchCount: mobCampCountsOf(k).searchCount,
        foundCount: mobCampCountsOf(k).foundCount,
        attackSentCount: mobCampCountsOf(k).attackSentCount,
        cameraMoved: campPeekCameraMoved(k),
        sendEnabled: true
      };
      if (!ok && rt.lastError) f.error = rt.lastError;
      if (_srvNotice) {
        f.serverNoticeCode = _srvNotice.noticeCode;
        f.serverNoticeTextZh = _srvNotice.noticeTextZh || '';
        f.serverNoticeAt = _srvNotice.noticeAt || 0;
      }
      if (!ok) {
        f.rejectReason = rejectReason || '';
        f.targetGone = !!targetGone;
        if (targetGone) {
          f.candidateGone = true;
          f.candidateGoneCooldownMs = CANDIDATE_GONE_COOLDOWN_MS;
          f.goneCandidateKeys = batchCandidateKeys.slice();
          if (timeoutGone) {
            f.gridVia = timeoutGone.gridVia || '';
            f.verifyVia = timeoutGone.via || '';
            f.uidMatch = timeoutGone.uidMatch === null ? null : !!timeoutGone.uidMatch;
            f.nodeTypeMatch = timeoutGone.nodeTypeMatch === null ? null : !!timeoutGone.nodeTypeMatch;
          }
        }
      }
      Logger.info(attackTagOf(k, 'result'), KIND_LABEL[k] + (ok
        ? ' attack state-confirmed'
        : (targetGone ? ' attack target gone (candidate marked gone, searching again)'
          : (_srvNotice ? ' attack rejected by server notice (' + _srvNotice.noticeCode + ')' : ' attack not accepted (no state change)'))), f);
      rt.lastConfirm = {
        at: now, ok: !!ok, via: via, confirmRule: rule, detail: o.detail || null,
        candidateKey: key, preQueueUsed: f.preQueueUsed, queueUsedNow: f.queueUsedNow,
        confirmPolls: f.confirmPolls, noStateChangeStreak: rt.noStateChangeStreak,
        batchSize: batchSize, batchSent: batchSent,
        batchPresetKeys: batchPresetKeys, batchCandidateKeys: batchCandidateKeys,
        targetGone: !!targetGone, rejectReason: rejectReason || ''
      };
      if (!ok && !targetGone && rt.noStateChangeStreak >= ATTACK_NO_CHANGE_MAX) {
        attackStop(k, 'send-not-accepted',
          '发送后连续 ' + rt.noStateChangeStreak + ' 次看不到出征变化，判定未被游戏接受，已停止（原因见日志）');
        return;
      }
      notifyPanel();
    }

    function handleAttackReply(bytes) {
      var res = mobUnpack(bytes, 'GcArmySetout');
      var msg = res.ok ? res.msg : null;
      var keys = rawKeysOf(msg);
      var sample = msg ? rawSampleOf(msg) : null;
      var st = msg ? topNumOf(safeFieldOf(msg, 'setoutType')) : null;
      var idV = msg ? safeFieldOf(msg, 'id') : null;
      var subV = msg ? safeFieldOf(msg, 'subId') : null;
      var hint = '';
      // 一键采集自己发的出征：由它消费确认。判定必须在循环外只做一次 —— 放在 forEach 里
      // 会按候选种类（mob / camp）重复调用 mobSelfSendTakeOf，第一次命中就把 8s 自发窗口
      // 消耗掉（consumed=true），后面的候选再问就再也认不出来。
      try {
        var qgWantsSetout = (typeof QuickGather !== 'undefined' && QuickGather && typeof QuickGather.noteSetoutReply === 'function'
          && typeof mobSelfSendTakeOf === 'function' && mobSelfSendTakeOf('GcArmySetout', res));
        if (qgWantsSetout && QuickGather.noteSetoutReply(res)) return;
      } catch (eQgSetout) { warnSwallowed('43-mobcamp-attack/handleAttackReply', eQgSetout); }
      ['mob', 'camp'].forEach(function (kk) {
        if (hint) return;
        var rt = attackRt[kk];
        if (!rt.attacking || !rt.pending) return;
        if (st !== null && rt.pending.setoutType !== undefined && rt.pending.setoutType !== null && st === rt.pending.setoutType) {
          hint = kk + ':setoutType-match';
        }
      });
      attackMsgRt.replies++;
      var at = Date.now();
      attackMsgRt.lastReply = {
        at: at, broadcast: true, setoutType: st, hint: hint,
        id: maskIdOf(idV === null || idV === undefined ? '' : String(sampleFieldOf(idV, 0))),
        subId: maskIdOf(subV === null || subV === undefined ? '' : String(sampleFieldOf(subV, 0))),
        rawKeys: keys, rawSample: sample, unpackErr: res.err || ''
      };
      // 广播日志节流（必须修-5）：417 是广播，高峰期每条都写 INFO 会把诊断缓冲刷满。
      // 首次一定写，之后按 setoutType 分桶 + 3s 窗口；被压掉的条数带进下一条。
      var bcKey = 'mobcamp/army-setout-broadcast|' + String(st);
      if (logThrottleOk(bcKey, ARMY_SETOUT_BROADCAST_LOG_GAP_MS)) {
        var mutedBc = attackMsgRt.broadcastMuted || 0;
        attackMsgRt.broadcastMuted = 0;
        attackMsgRt.broadcastLogs = (attackMsgRt.broadcastLogs || 0) + 1;
        Logger.info(TAGS.armySetoutBroadcast, 'GcArmySetout broadcast (not an ack)', {
          kindHint: hint, isAck: false, clearsPending: false,
          setoutType: st,
          id: attackMsgRt.lastReply.id, subId: attackMsgRt.lastReply.subId,
          chatShareParam: msg ? sampleFieldOf(safeFieldOf(msg, 'chatShareParam'), 1) : null,
          unpackVia: res.via || '', unpackErr: res.err || '',
          rawKeys: keys, rawSample: sample, replies: attackMsgRt.replies,
          suppressedBroadcasts: mutedBc, logGapMs: ARMY_SETOUT_BROADCAST_LOG_GAP_MS,
          msgKey: attackMsgRt.key, keyVia: attackMsgRt.keyVia,
          pendingMob: !!attackRt.mob.pending, pendingCamp: !!attackRt.camp.pending,
          cameraMoved: false
        });
      } else {
        attackMsgRt.broadcastMuted = (attackMsgRt.broadcastMuted || 0) + 1;
      }
    }

    function mobAttackSend(kind, cand, team, costInfo, staminaInfo, reason, limitInfo, peekInfoIn, batchMeta) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var rt = attackRt[k];
      var ss = sessions[k];
      var now = Date.now();
      var row = cand.row;
      var picked = team.picked;
      // 真正 sendMsg 之前的目标存活 + 候选新鲜度校验（真机日志：等了 95s 才发送，目标早已消失）
      var preVerify = null;
      try { preVerify = mobPreSendVerifyOf(k, cand); } catch (ePv) { preVerify = null; }
      var pvFields = {
        candidateKey: cand.key, candidateNodeId: maskIdOf(row.nodeId || ''),
        via: preVerify ? (preVerify.via || 'none') : 'error',
        verifyVia: preVerify ? (preVerify.via || 'none') : 'error',
        preSendVerifyVia: (preVerify && preVerify.available) ? String(preVerify.via || 'grid') : 'unavailable',
        verifyAvailable: preVerify ? !!preVerify.available : false,
        verifyExists: preVerify ? preVerify.exists : null,
        gridVia: preVerify ? (preVerify.gridVia || '') : '',
        gridExists: preVerify ? preVerify.gridExists : null,
        uidMatch: (preVerify && preVerify.uidMatch !== null && preVerify.uidMatch !== undefined) ? !!preVerify.uidMatch : null,
        nodeTypeMatch: (preVerify && preVerify.nodeTypeMatch !== null && preVerify.nodeTypeMatch !== undefined) ? !!preVerify.nodeTypeMatch : null,
        seenBefore: preVerify ? !!preVerify.seenBefore : false,
        foundAgeMs: preVerify ? preVerify.foundAgeMs : null,
        freshMs: preVerify ? preVerify.freshMs : CANDIDATE_FRESH_MS,
        disappearedCount: rt.disappearedCount || 0
      };
      if (preVerify && preVerify.stale) {
        // 候选太旧（来自旧搜索）：不直接发兵，先补一次新搜索（不消耗攻击次数与队列）
        attackWait(k, 'candidate-stale', pvFields);
        var staleSearch = mobKickSearch(k, 'candidate-stale');
        return { ok: false, reason: 'candidate-stale', skipped: 'candidate-stale', search: staleSearch };
      }
      if (preVerify && preVerify.available && preVerify.exists === false) {
        var goneRes = null;
        try {
          goneRes = mobMarkCandidateGone(k, cand.key, 'pre-send-verify:' + (preVerify.via || ''), pvFields);
        } catch (eGonePv) { goneRes = null; }
        var goneF = {};
        Object.keys(pvFields).forEach(function (x) { goneF[x] = pvFields[x]; });
        goneF.disappearedCount = rt.disappearedCount || 0;
        goneF.cooldownMs = CANDIDATE_GONE_COOLDOWN_MS;
        goneF.searchKicked = !!(goneRes && goneRes.search && goneRes.search.ok);
        goneF.searchSkip = (goneRes && goneRes.search && goneRes.search.skipped) ? String(goneRes.search.skipped) : '';
        attackWait(k, 'candidate-disappeared', goneF);
        return { ok: false, reason: 'candidate-disappeared', skipped: 'candidate-disappeared' };
      }
      var sg = mobSg();
      var cls = sg ? sg.CgArmySetout : null;
      if (!cls) { attackWait(k, 'no-sg-class', { stage: 'packet' }); return { ok: false, reason: 'no-sg-class' }; }
      var at = mobArmyTypeOf(k);
      var nt = mobNodeTypeOf(k);
      if (at.value === null) { attackWait(k, 'army-type-missing', { stage: 'packet' }); return { ok: false, reason: 'army-type-missing' }; }
      if (nt.value === null) { attackWait(k, 'node-type-missing', { stage: 'packet' }); return { ok: false, reason: 'node-type-missing' }; }
      var tm = null;
      if (k === 'camp') {
        tm = campTimeMetaOf(row, { sendDetail: true, reason: 'attack-send' });
        if (!tm || !tm.timeMetaId) {
          attackWait(k, 'time-meta-missing', {
            stage: 'packet', timeMetaVia: tm ? tm.via : '',
            timeMetaSource: tm ? (tm.timeMetaSource || '') : '',
            timeMetaCandidates: tm ? (tm.timeMetaCandidates || []).slice(0, 8) : [],
            timeMetaVariants: tm ? (tm.timeMetaVariants || 0) : 0,
            nodeDetailPending: !!(tm && tm.detailPending), nodeDetailVia: tm ? (tm.detailVia || '') : '',
            nodeDetailMetaId: tm ? (tm.detailMetaId || '') : '',
            nodeDetailNoReply: !!(tm && tm.detailNoReply),
            nodeDetailRequestsForNode: tm ? (tm.detailRequestsForNode || 0) : 0,
            nodeDetailExhausted: !!(tm && tm.detailExhausted),
            nodeDetailUnavailable: tm ? (tm.detailUnavailable || '') : '',
            fallbackRows: tm ? (tm.fallbackRows || 0) : 0, fallbackMatched: tm ? (tm.fallbackMatched || 0) : 0,
            fallbackTimeMetaId: tm ? (tm.fallbackTimeMetaId || '') : '',
            fallbackTimeMetaVia: tm ? (tm.fallbackTimeMetaVia || '') : '',
            fallbackErr: tm ? (tm.fallbackErr || '') : '',
            campPeek: campPeekInfoOf(k, row, tm),
            candidateKey: cand.key, candidateNodeId: maskIdOf(row.nodeId || '')
          });
          return { ok: false, reason: 'time-meta-missing' };
        }
      }
      var heroIds = (picked.heroIds || []).slice();
      var soldiers = picked.plan && picked.plan.sendMap ? picked.plan.sendMap : null;
      if (heroIds.length === 0) { attackWait(k, 'hero-empty', { stage: 'packet' }); return { ok: false, reason: 'hero-empty' }; }
      if (!soldiers || Object.keys(soldiers).length === 0) { attackWait(k, 'soldiers-empty', { stage: 'packet' }); return { ok: false, reason: 'soldiers-empty' }; }
      var pkt = null;
      try { pkt = new cls(); } catch (e0) { attackWait(k, 'ctor-failed', { stage: 'packet' }); return { ok: false, reason: 'ctor-failed' }; }
      var sType = mobServerTypeOf();
      var fields = [];
      try {
        pkt.setoutType = at.value;
        pkt.nodeType = nt.value;
        pkt.x = row.x;
        pkt.y = row.y;
        if (k === 'camp') pkt.timeMetaId = String(tm.timeMetaId);
        pkt.heroes = heroIds.slice();
        pkt.soldiers = soldiers;
        pkt.isTrusteeship = false;
        if (sType.value !== undefined && sType.value !== null) pkt.serverType = sType.value;
        pkt.enableRallyRecommend = false;
        fields = safeKeysOf(pkt);
      } catch (e1) {
        attackWait(k, 'fill-failed', { stage: 'packet', error: truncText(errMsgOf(e1), 60) });
        return { ok: false, reason: 'fill-failed' };
      }
      if (!rt || !ss) return { ok: false, reason: 'no-session' };
      var bound = false;
      try { bound = ensureAttackReplyBound(); } catch (e2) { bound = false; }
      var lim0 = limitInfo || null;
      if (!lim0) { try { lim0 = mobAttackLimitOf(k); } catch (eLim) { lim0 = null; } }
      var pre = null;
      try { pre = mobConfirmPreSendOf(k, picked, team); } catch (ePre) { pre = null; }
      var payload = mobSetoutPayloadOf(pkt);
      payload.constructedVia = 'sgbh:MobCampProto.' + (k === 'camp' ? 'camp' : 'mob') + '.CgArmySetout';
      var pktCheck = null;
      try { pktCheck = mobPacketCheckOf(pkt, k); } catch (ePkt) { pktCheck = null; }
      var preSendState = {
        queueUsed: pre ? pre.queueUsed : (team.queueUsed === undefined ? null : team.queueUsed),
        queueLimit: pre ? pre.queueLimit : (team.queueLimit === undefined ? null : team.queueLimit),
        queueVia: pre ? pre.queueVia : (team.queueVia || ''),
        heroIdleCount: pre ? pre.heroIdleCount : null,
        heroStates: pre ? pre.heroStates : null,
        heroVia: pre ? pre.heroVia : '',
        armyHeroHits: pre ? pre.preArmyHeroHits : null,
        lastSetOutTime: lim0 ? lim0.lastSetOutTime : null,
        serverCurrTime: lim0 ? lim0.serverCurrTime : null,
        attackLimitSec: lim0 ? lim0.sec : null,
        attackLimitRemainSec: lim0 ? lim0.remainSec : null,
        attackLimitVia: lim0 ? lim0.via : 'unknown(no-limit-info)',
        limitCfgFound: lim0 ? !!lim0.cfgFound : false
      };
      rt.attempts++;
      rt.seq++;
      var seq = rt.seq;
      rt.lastAttemptAt = now;
      // 出征窗口内确保 server notice 通道绑定好（否则 BattleTip30 这类拒绝收不到）
      try { ensureNoticeBound(); } catch (eNoticeW) { }
      var sent = mobSendPacket(pkt, 'CgArmySetout');
      var soldierTypes = Object.keys(soldiers || {}).length;
      var peekF = campPeekInfoOf(k, row, tm);
      if (peekInfoIn && typeof peekInfoIn === 'object' && peekInfoIn.state && peekF.state === '') peekF.state = peekInfoIn.state;
      var sendF = {
        kind: k, label: KIND_LABEL[k], reason: String(reason || ''),
        candidateKey: cand.key, candidateNodeId: maskIdOf(row.nodeId || ''),
        x: row.x, y: row.y, nodeTypeRaw: row.nodeType, level: row.level,
        presetKey: picked.presetKey, presetIdx: team.presetIdx,
        // 同批多队时每队一条 attack-send，带批次位置与批次内的预设键
        batchIndex: (batchMeta && topNumOf(batchMeta.index) !== null) ? topNumOf(batchMeta.index) : 0,
        batchTotal: (batchMeta && topNumOf(batchMeta.total) !== null) ? topNumOf(batchMeta.total) : 1,
        batchPresetKey: picked.presetKey,
        batchCandidateKey: cand.key,
        batchSentBefore: (batchMeta && topNumOf(batchMeta.sentBefore) !== null) ? topNumOf(batchMeta.sentBefore) : 0,
        batchReadyCount: (batchMeta && topNumOf(batchMeta.readyCount) !== null) ? topNumOf(batchMeta.readyCount) : 1,
        preSendVerifyVia: pvFields.preSendVerifyVia,
        verifyVia: pvFields.verifyVia,
        verifyExists: pvFields.verifyExists,
        gridVia: pvFields.gridVia,
        uidMatch: pvFields.uidMatch,
        nodeTypeMatch: pvFields.nodeTypeMatch,
        foundAgeMs: pvFields.foundAgeMs,
        freshMs: pvFields.freshMs,
        disappearedCount: pvFields.disappearedCount,
        heroCount: heroIds.length,
        soldierTypes: soldierTypes, soldierTotal: topNumOf(picked.sendTotal) || 0,
        soldierSendTotal: topNumOf(picked.plan ? picked.plan.sendTotal : null),
        soldierAvail: team.soldierAvailable, soldierPlanVia: team.soldierPlanVia,
        soldierCapacity: (picked.plan && picked.plan.capacity !== undefined) ? picked.plan.capacity : team.soldierCapacity,
        soldierCapacityVia: (picked.plan && picked.plan.capacityVia) ? picked.plan.capacityVia : (team.soldierCapacityVia || ''),
        soldierCapacityParts: (picked.plan && picked.plan.capacityParts) ? picked.plan.capacityParts : (team.soldierCapacityParts || null),
        soldierCapacityErrors: (picked.plan && picked.plan.capacityErrors) ? picked.plan.capacityErrors : (team.soldierCapacityErrors || []),
        stamina: staminaInfo.value, staminaVia: staminaInfo.via,
        staminaCost: costInfo.cost, staminaCostVia: costInfo.via, staminaCostCandidates: costInfo.candidates.slice(0, 6),
        staminaCostBonusVia: costInfo.bonusVia,
        staminaCostFallbackRows: costInfo.fallbackRows || 0,
        staminaCostFallbackMatched: costInfo.fallbackMatched || 0,
        staminaCostFallbackValues: (costInfo.fallbackValues || []).slice(0, 4),
        staminaCostFallbackTimeMetaId: costInfo.fallbackTimeMetaId || '',
        staminaCostFallbackTimeMetaVia: costInfo.fallbackTimeMetaVia || '',
        queueUsed: team.queueUsed, queueLimit: team.queueLimit, queueVia: team.queueVia,
        timeMetaId: tm ? tm.timeMetaId : '', timeMetaVia: tm ? tm.via : '',
        timeMetaSource: tm ? (tm.timeMetaSource || '') : '',
        timeMetaCandidates: tm ? (tm.timeMetaCandidates || []).slice(0, 8) : [],
        timeMetaVariants: tm ? (tm.timeMetaVariants || 0) : 0,
        timeMetaFallbackRows: tm ? (tm.fallbackRows || 0) : 0,
        timeMetaFallbackMatched: tm ? (tm.fallbackMatched || 0) : 0,
        timeMetaDetailMetaId: tm ? (tm.detailMetaId || '') : '',
        timeMetaDetailVia: tm ? (tm.detailVia || '') : '',
        timeMetaDetailNoReply: !!(tm && tm.detailNoReply),
        timeMetaDetailRequestsForNode: tm ? (tm.detailRequestsForNode || 0) : 0,
        timeMetaDetailExhausted: !!(tm && tm.detailExhausted),
        setoutType: at.value, setoutTypeName: at.name, setoutTypeVia: at.via,
        nodeType: nt.value, nodeTypeVia: nt.via,
        serverType: (sType.value === undefined || sType.value === null) ? null : sType.value,
        serverTypeVia: sType.via, scene: sType.scene || '',
        fields: fields, msgKey: sent.key, keyVia: sent.via,
        sent: !!sent.ok, err: sent.err || '', skipped: sent.skipped || '',
        searchCount: mobCampCountsOf(k).searchCount,
        foundCount: mobCampCountsOf(k).foundCount,
        attackSentCount: mobCampCountsOf(k).attackSentCount + (sent.ok ? 1 : 0),
        campPeek: peekF,
        seq: seq, attempt: rt.attempts, cameraMoved: (k === 'camp' && !!peekF.jumped), sendEnabled: true,
        payload: payload,
        preSendState: preSendState,
        packetCheck: pktCheck ? {
          success: !!pktCheck.success, bytesLen: pktCheck.bytesLen,
          keys_after: pktCheck.keys_after, rawKeys_before: pktCheck.rawKeys_before,
          x: pktCheck.x, y: pktCheck.y, heroCount: pktCheck.heroCount,
          heroKinds: pktCheck.heroKinds, soldierPairs: pktCheck.soldierPairs,
          soldierTotal: pktCheck.soldierTotal, timeMetaId: pktCheck.timeMetaId,
          setoutType: pktCheck.setoutType, nodeType: pktCheck.nodeType,
          err: pktCheck.err || '', packVia: pktCheck.packVia || '', unpackErr: pktCheck.unpackErr || ''
        } : null,
        replyBound: bound, replyBindVia: attackMsgRt.via || '',
        noticeBound: !!mobDiagRt.noticeBound.bound,
        noticeBoundVia: mobDiagRt.noticeBound.via || '',
        noticeBoundErr: mobDiagRt.noticeBound.err || '',
        noticeBoundKeys: mobDiagRt.noticeBound.keys || {},
        noticeBoundHandlers: (mobDiagRt.noticeBound.handlers || []).slice(0, 4),
        ackMode: 'state-confirm(pendingConfirm)'
      };
      var sendDis = mobStaminaDiscountFields(costInfo, null);
      Object.keys(sendDis).forEach(function (sk) { sendF[sk] = sendDis[sk]; });
      // 本地下发的 payload vs 官方 UI 上一次出征的 payload（只读快照，见 mobcp/official-setout）。
      // 同名键逐个比，不一致只留痕，不阻断发送。
      var off = mobDiagRt.lastOfficial;
      // 官方快照若来自别的出征类型（如集结加入 JOIN 11），字段必然全错位：只同 setoutType 才比。
      var offSameType = !!(off && off.payload && payload && off.payload.setoutType === payload.setoutType);
      if (off && off.payload && !offSameType) {
        sendF.officialCompare = { diffCount: null, diffs: [], officialAt: off.at, officialCount: off.count, note: 'setoutType-mismatch', officialSetoutType: off.payload.setoutType, localSetoutType: payload.setoutType };
      } else if (off && off.payload) {
        try {
          var cmpKeys = ['setoutType', 'nodeType', 'x', 'y', 'timeMetaId', 'heroCount', 'soldierTotal', 'isTrusteeship', 'enableRallyRecommend', 'serverType'];
          var diffs = [];
          for (var ci = 0; ci < cmpKeys.length; ci++) {
            var ck = cmpKeys[ci];
            var lv = payload[ck];
            var sv = off.payload[ck];
            var same = (lv === sv) || (lv === null && sv === null) || (lv === undefined && sv === undefined);
            if (typeof lv === 'number' && typeof sv === 'number') same = (lv === sv);
            if (!same) diffs.push(ck + ':' + String(lv) + '≠' + String(sv));
            ServerCompare.record('setout-' + ck, 'setout ' + ck, (typeof lv === 'number' ? lv : null), (typeof sv === 'number' ? sv : null), {
              tol: 0, localVia: 'sgbh:' + (k === 'camp' ? 'camp' : 'mob'), serverVia: 'official-ui',
              extra: { same: same, localRaw: lv === undefined ? '' : String(lv), serverRaw: sv === undefined ? '' : String(sv), candidateKey: cand.key, seq: seq }
            });
          }
          sendF.officialCompare = { diffCount: diffs.length, diffs: diffs.slice(0, 8), officialAt: off.at, officialCount: off.count };
        } catch (eCmpO) { sendF.officialCompare = { diffCount: null, diffs: [], err: truncText(errMsgOf(eCmpO), 60) }; }
      } else {
        sendF.officialCompare = { diffCount: null, diffs: [], officialAt: null, officialCount: mobDiagRt.officialCount, note: 'no official snapshot yet' };
      }
      Logger.info(attackTagOf(k, 'send'), KIND_LABEL[k] + ' attack send CgArmySetout', sendF);
      if (!sent.ok) {
        rt.lastResult = 'fail';
        rt.lastError = String(sent.err || sent.skipped || 'send-failed');
        rt.failStreak++;
        rt.nextAttemptAt = Date.now() + ATTACK_MIN_GAP_MS;
        if (ss.running) ss.lastHint = '出征发送失败 · 稍后重试（原因见日志）';
        if (rt.failStreak >= ATTACK_FAIL_STREAK_MAX) {
          attackStop(k, 'send-failed', '出征发送连续 ' + rt.failStreak + ' 次失败，已停止（原因见日志）');
        }
        notifyPanel();
        return { ok: false, reason: 'send-failed' };
      }
      rt.attacking = true;
      rt.confirming = true;
      rt.lastResult = 'sending';
      rt.lastError = '';
      rt.lastWaitReason = '';
      rt.lastWaitReasonLogged = '';
      try {
        var cA = mobCampCountsOf(k);
        cA.attackSentCount++;
        cA.lastAttackAt = Date.now();
        cA.lastResult = 'sending';
        mobCampCountsMirror();
      } catch (eCA) { warnSwallowed('43-mobcamp-attack/mobAttackSend', eCA); }
      var pendAt = Date.now();
      rt.pending = {
        seq: seq, key: cand.key, row: row, at: pendAt, sentAt: pendAt,
        setoutType: at.value, presetKey: picked.presetKey,
        x: row.x, y: row.y,
        preQueueUsed: pre ? pre.queueUsed : null,
        preQueueLimit: pre ? pre.queueLimit : null,
        batchIndex: (batchMeta && topNumOf(batchMeta.index) !== null) ? topNumOf(batchMeta.index) : 0,
        batchTotal: (batchMeta && topNumOf(batchMeta.total) !== null) ? topNumOf(batchMeta.total) : 1
      };
      // 批次累计（同批多队共用一个 confirm；pre-* 的快照只取第一队发出前的值）
      if (!rt.batch || (batchMeta && batchMeta.reset === true) || !rt.attacking) {
        rt.batch = {
          startedAt: pendAt, size: 0, sent: 0,
          candidateKeys: [], presetKeys: [], seqs: [],
          preQueueUsed: pre ? pre.queueUsed : null,
          preQueueLimit: pre ? pre.queueLimit : null,
          heroStates: {}, preArmyHeroHits: pre ? pre.preArmyHeroHits : null,
          preMassKeys: pre ? (pre.preMassKeys || {}) : {}, preMassCount: pre ? pre.preMassCount : null,
          heroIdleCount: pre ? pre.heroIdleCount : null
        };
      }
      var bNow = rt.batch;
      bNow.size = Math.max(bNow.size, (batchMeta && topNumOf(batchMeta.total) !== null) ? topNumOf(batchMeta.total) : 1, bNow.sent + 1);
      bNow.sent = bNow.sent + 1;
      bNow.candidateKeys.push(cand.key);
      bNow.presetKeys.push(picked.presetKey);
      bNow.seqs.push(seq);
      if (pre && pre.heroStates) {
        Object.keys(pre.heroStates).forEach(function (hid) {
          if (!hasOwnOf(bNow.heroStates, hid) || bNow.heroStates[hid] === null) bNow.heroStates[hid] = pre.heroStates[hid];
        });
      }
      if (pre && pre.preMassKeys) {
        Object.keys(pre.preMassKeys).forEach(function (mk) { bNow.preMassKeys[mk] = true; });
      }
      rt.confirm = {
        seq: seq, sentAt: bNow.startedAt || pendAt, polls: 0,
        candidateKey: cand.key, x: row.x, y: row.y, setoutType: at.value,
        preQueueUsed: bNow.preQueueUsed,
        preQueueLimit: bNow.preQueueLimit,
        heroStates: bNow.heroStates,
        heroIdleCount: pre ? pre.heroIdleCount : null,
        preArmyHeroHits: bNow.preArmyHeroHits,
        preMassKeys: bNow.preMassKeys,
        preMassCount: bNow.preMassCount,
        batchSize: bNow.size, batchSent: bNow.sent,
        batchCandidateKeys: bNow.candidateKeys.slice(),
        batchPresetKeys: bNow.presetKeys.slice(),
        batchSeqs: bNow.seqs.slice(),
        timeoutMs: ATTACK_CONFIRM_TIMEOUT_MS, pollMs: ATTACK_CONFIRM_POLL_MS
      };
      if (ss.running) {
        ss.lastHint = '攻击已发送' + (bNow.sent > 1 ? ('（' + bNow.sent + '/' + bNow.size + ' 队）') : '') +
          ' · 等状态变化确认（最多 ' + Math.round(ATTACK_CONFIRM_TIMEOUT_MS / 1000) + 's）';
      }
      var pendSeq = seq;
      if (rt.confirmTimer !== null) { try { Scheduler.remove('mobcamp.attack-confirm:' + k); } catch (eCt) { } }
      rt.confirmTimer = Scheduler.after({
        id: 'mobcamp.attack-confirm:' + k, level: 'H', scenario: 'mobcamp', delayMs: ATTACK_CONFIRM_POLL_MS,
        run: function () {
          try { attackConfirmTick(k, pendSeq); } catch (e3) { }
        }
      });
      Logger.info(attackTagOf(k, 'check'), KIND_LABEL[k] + ' pendingConfirm started', {
        kind: k, label: KIND_LABEL[k], seq: seq, candidateKey: cand.key,
        x: row.x, y: row.y, setoutType: at.value,
        preQueueUsed: rt.confirm.preQueueUsed, preQueueLimit: rt.confirm.preQueueLimit,
        heroIdleCount: rt.confirm.heroIdleCount, preArmyHeroHits: rt.confirm.preArmyHeroHits,
        preMassCount: rt.confirm.preMassCount,
        batchIndex: (batchMeta && topNumOf(batchMeta.index) !== null) ? topNumOf(batchMeta.index) : 0,
        batchTotal: (batchMeta && topNumOf(batchMeta.total) !== null) ? topNumOf(batchMeta.total) : 1,
        batchSize: rt.confirm.batchSize, batchSent: rt.confirm.batchSent,
        batchPresetKeys: rt.confirm.batchPresetKeys, batchCandidateKeys: rt.confirm.batchCandidateKeys,
        pollMs: ATTACK_CONFIRM_POLL_MS, timeoutMs: ATTACK_CONFIRM_TIMEOUT_MS,
        ackMode: 'state-confirm', campPeek: peekF, cameraMoved: (k === 'camp' && !!peekF.jumped), sendEnabled: true
      });
      notifyPanel();
      return { ok: true, seq: seq, batchSent: rt.confirm.batchSent, batchSize: rt.confirm.batchSize };
    }

    function attackRtCostSnapshot(kind, costInfo) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var rt = attackRt[k];
      var c = (costInfo && typeof costInfo === 'object') ? costInfo : {};
      rt.lastCost = (c.cost === undefined) ? null : c.cost;
      rt.lastCostVia = c.via || '';
      rt.lastRawCost = (c.rawCost === undefined) ? null : c.rawCost;
      rt.lastDiscountFactor = (typeof c.discountFactor === 'number' && isFinite(c.discountFactor)) ? c.discountFactor : 1;
      rt.lastDiscountSum = (typeof c.discountSum === 'number' && isFinite(c.discountSum)) ? c.discountSum : null;
      rt.lastDiscountHeroCount = (typeof c.discountHeroCount === 'number') ? c.discountHeroCount : 0;
      rt.lastBonusVia = String(c.bonusVia || '');
      rt.lastBonusErr = String(c.bonusErr || '');
    }

    function mobStaminaDiscountFields(costInfo, rtSnap) {
      var c = (costInfo && typeof costInfo === 'object') ? costInfo : null;
      var r = (rtSnap && typeof rtSnap === 'object') ? rtSnap : null;
      var raw = null, cost = null, factor = 1, sum = null, heroCount = 0, via = '', err = '';
      if (c) {
        raw = (c.rawCost === undefined) ? null : c.rawCost;
        cost = (c.cost === undefined) ? null : c.cost;
        factor = (typeof c.discountFactor === 'number' && isFinite(c.discountFactor)) ? c.discountFactor : 1;
        sum = (typeof c.discountSum === 'number' && isFinite(c.discountSum)) ? c.discountSum : null;
        heroCount = (typeof c.discountHeroCount === 'number') ? c.discountHeroCount : 0;
        via = String(c.bonusVia || '');
        err = String(c.bonusErr || '');
      } else if (r) {
        raw = (r.lastRawCost === undefined) ? null : r.lastRawCost;
        cost = (r.lastCost === undefined) ? null : r.lastCost;
        factor = (typeof r.lastDiscountFactor === 'number' && isFinite(r.lastDiscountFactor)) ? r.lastDiscountFactor : 1;
        sum = (typeof r.lastDiscountSum === 'number' && isFinite(r.lastDiscountSum)) ? r.lastDiscountSum : null;
        heroCount = (typeof r.lastDiscountHeroCount === 'number') ? r.lastDiscountHeroCount : 0;
        via = String(r.lastBonusVia || '');
        err = String(r.lastBonusErr || '');
      }
      var rn = topNumOf(raw), cn = topNumOf(cost);
      if (rn === null && cn !== null) rn = cn;
      if (cn === null && rn !== null) cn = rn;
      var pct = 0;
      if (rn !== null && cn !== null && rn > 0 && cn <= rn) pct = Math.round((1 - (cn / rn)) * 100);
      return {
        staminaCost: cn,
        staminaRawCost: rn,
        staminaCostBeforeDiscount: rn,
        staminaDiscountPct: pct + '%',
        staminaDiscountFactor: factor,
        staminaDiscountSum: sum,
        staminaDiscountVia: via || 'not-computed(uses-raw-conservative)',
        staminaHeroCount: heroCount,
        staminaDiscountErr: err
      };
    }

    function tryAttack(kind, reason) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var ss = sessions[k];
      var rt = attackRt[k];
      if (!ss.running) return { ok: false, skipped: 'not-running' };
      if (runtime.locked) return { ok: false, skipped: 'locked' };
      var pack = cfgOf(k);
      var cfg = pack.cfg;
      // 「自动执行」开关已删除：会话内始终自动出征（旧存档 autoExecute=false 不再阻止）。
      if (rt.attacking) return { ok: false, skipped: 'attack-in-flight' };
      var now = Date.now();
      if (now < rt.nextAttemptAt) return { ok: false, skipped: 'backoff' };
      var rows = candidatesOf(k);
      if (rows.length === 0) return { ok: false, skipped: 'no-candidate' };
      var cand = null;
      var cooling = 0;
      var goneSkips = 0;
      var readyList = [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (!r) continue;
        var ck = attackKeyOf(r);
        // 已判「目标消失」的候选在长冷却内不再作为目标（不重试同节点，等新搜索给不同节点）
        if (mobCandidateGoneOf(k, ck)) { goneSkips++; continue; }
        var coolUntil = rt.cooldown[ck] || 0;
        try { if (topNumOf(r.attackCooldownUntil) !== null) coolUntil = Math.max(coolUntil, topNumOf(r.attackCooldownUntil)); } catch (e0) { }
        if (coolUntil > now) { cooling++; continue; }
        if (typeof r.x !== 'number' || typeof r.y !== 'number' || !isFinite(r.x) || !isFinite(r.y)) continue;
        readyList.push({ row: r, key: ck });
        if (!cand) cand = { row: r, key: ck };
      }
      if (!cand) {
        var noCandReason = (goneSkips > 0 && cooling === 0) ? 'candidate-gone' : (cooling > 0 ? 'candidate-cooling' : 'candidate-no-coords');
        attackWait(k, noCandReason, {
          candidateCount: rows.length, coolingCount: cooling, goneCount: goneSkips,
          disappearedCount: rt.disappearedCount || 0, batchReadyCount: 0, batchSentCount: 0
        });
        if (goneSkips > 0) { try { mobKickSearch(k, 'candidate-gone-only'); } catch (eKg) { } }
        return { ok: false, skipped: 'no-candidate-ready' };
      }
      if (k === 'camp') {
        var peekRes = { state: 'skip', snapshot: null, info: null };
        try { peekRes = campPeekEnsure('camp', cand.row); } catch (ePeek) { peekRes = { state: 'skip', snapshot: null, info: null }; }
        rt.lastCampPeek = campPeekInfoOf('camp', cand.row, null);
        if (peekRes && peekRes.state === 'pending') {
          var peekInfoPending = (peekRes.info || {});
          attackWait(k, 'camp-peek-pending', {
            candidateKey: cand.key,
            cameraMoved: true,
            peek: {
              state: 'pending', targetX: cand.row.x, targetY: cand.row.y,
              jumpVia: peekInfoPending.jumpVia || '',
              originCamera: peekInfoPending.originCamera || null,
              timeoutMs: CAMP_PEEK_TIMEOUT_MS, pollMs: CAMP_PEEK_POLL_MS,
              attempt: peekInfoPending.attempts || 0, maxAttempts: CAMP_PEEK_MAX_ATTEMPTS
            }
          });
          rt.nextAttemptAt = Date.now() + CAMP_PEEK_WAIT_MS;
          return { ok: false, skipped: 'camp-peek-pending' };
        }
      }
      var peekInfo = campPeekInfoOf(k, cand.row, null);
      var moverMoved = (k === 'camp' && !!peekInfo.jumped);
      var checkKey = cand.key + '|' + (cfg.presetIds || []).join(',');
      var checkLogNow = (checkKey !== rt.lastCheckKey) || ((now - rt.lastCheckLogAt) >= ATTACK_WAIT_LOG_MIN_MS);
      if (checkLogNow) {
        rt.lastCheckKey = checkKey;
        rt.lastCheckLogAt = now;
        rt.lastCandidateKey = cand.key;
        var checkFields = {
          kind: k, label: KIND_LABEL[k], reason: String(reason || ''),
          candidateKey: cand.key, candidateNodeId: maskIdOf(cand.row.nodeId || ''),
          x: cand.row.x, y: cand.row.y, level: cand.row.level,
          candidateCount: rows.length, attempt: rt.attempts + 1,
          candidateReadyCount: readyList.length,
          presetSelected: (cfg.presetIds || []).length,
          presetScanned: rt.lastTeam ? (rt.lastTeam.presetScanned || 0) : 0,
          batchReadyCount: rt.lastTeam ? (rt.lastTeam.batchReadyCount || 0) : 0,
          batchSentCount: rt.lastBatch ? (rt.lastBatch.sent || 0) : 0,
          batchKeys: rt.lastTeam ? (rt.lastTeam.batchKeys || []) : [],
          disappearedCount: rt.disappearedCount || 0,
          soldierCapacity: rt.lastTeam ? rt.lastTeam.soldierCapacity : null,
          soldierCapacityVia: rt.lastTeam ? (rt.lastTeam.soldierCapacityVia || '') : '',
          soldierCapacityParts: rt.lastTeam ? rt.lastTeam.soldierCapacityParts : null,
          soldierTotal: rt.lastTeam ? rt.lastTeam.soldierSendTotal : 0,
          stamina: rt.lastStamina,
          campPeek: peekInfo,
          scene: runtime.lastSceneName || '', cameraMoved: moverMoved, sendEnabled: true
        };
        var checkDis = mobStaminaDiscountFields(null, rt);
        Object.keys(checkDis).forEach(function (ck2) { checkFields[ck2] = checkDis[ck2]; });
        Logger.info(attackTagOf(k, 'check'), KIND_LABEL[k] + ' attack check', checkFields);
      }
      var costInfo = mobStaminaCostOf(k, cand.row, { sendDetail: true, reason: 'attack-check:' + k });
      attackRtCostSnapshot(k, costInfo);
      rt.lastNodeDetailVia = costInfo.detailVia || '';
      if (costInfo.cost === null) {
        rt.costUnknownStreak++;
        attackWait(k, 'stamina-cost-unknown', {
          costUnknownStreak: rt.costUnknownStreak, max: ATTACK_COST_UNKNOWN_MAX,
          gridVia: costInfo.gridVia, metaIdVia: costInfo.metaIdVia, cfgVia: costInfo.cfgVia,
          nodeDetailVia: costInfo.detailVia || '', nodeDetailMetaId: costInfo.detailMetaId || '',
          nodeDetailMetaIds: costInfo.detailMetaIds || {}, nodeDetailRawKeys: costInfo.detailRawKeys || [],
          nodeDetailUnavailable: costInfo.detailUnavailable || '', nodeDetailSkipped: costInfo.detailSkipped || '',
          nodeDetailRequested: !!costInfo.detailRequested, nodeDetailNoReply: !!costInfo.detailNoReply,
          nodeDetailRequestsForNode: costInfo.detailRequestsForNode || 0,
          nodeDetailExhausted: !!costInfo.detailExhausted,
          fallbackRows: costInfo.fallbackRows || 0, fallbackMatched: costInfo.fallbackMatched || 0,
          fallbackValues: (costInfo.fallbackValues || []).slice(0, 4),
          fallbackTimeMetaId: costInfo.fallbackTimeMetaId || '',
          fallbackTimeMetaVia: costInfo.fallbackTimeMetaVia || '',
          candidateKey: cand.key, candidateNodeId: maskIdOf(cand.row.nodeId || '')
        });
        if (rt.costUnknownStreak >= ATTACK_COST_UNKNOWN_MAX) {
          attackStop(k, 'stamina-cost-unknown', '目标体力消耗连续 ' + rt.costUnknownStreak + ' 次读不到，已停止（读取来源见日志）');
        }
        return { ok: false, skipped: 'stamina-cost-unknown' };
      }
      rt.costUnknownStreak = 0;
      rt.lastTeam = null;
      rt.lastTeamAt = 0;
      var team = mobTeamCheckOf(k);
      var pickedNow = (team && team.picked) ? team.picked : null;
      if (pickedNow) {
        var presetNow = pickedNow.preset || null;
        var disNow = mobStaminaDiscountOf(k, costInfo.rawCost, pickedNow.heroIds,
          (presetNow && presetNow.heroNames) || []);
        costInfo.discountFactor = disNow.factor;
        costInfo.discountSum = disNow.sum;
        costInfo.discountHeroCount = disNow.heroCount;
        costInfo.discountHeroIdsMasked = disNow.heroIdsMasked || [];
        costInfo.discountKnown = !!disNow.known;
        costInfo.bonusVia = disNow.via || costInfo.bonusVia;
        costInfo.bonusErr = disNow.err || '';
        if (disNow.known && disNow.cost !== null) costInfo.cost = disNow.cost;
      }
      attackRtCostSnapshot(k, costInfo);
      var disFields = mobStaminaDiscountFields(costInfo, null);
      var stInfo = mobStaminaOf();
      rt.lastStamina = stInfo.value;
      if (stInfo.value === null) {
        rt.staminaUnknownStreak++;
        var wUnknown = {
          staminaUnknownStreak: rt.staminaUnknownStreak, max: ATTACK_STAMINA_UNKNOWN_MAX,
          staminaVia: stInfo.via, candidateKey: cand.key
        };
        Object.keys(disFields).forEach(function (fk) { wUnknown[fk] = disFields[fk]; });
        attackWait(k, 'stamina-unknown', wUnknown);
        if (rt.staminaUnknownStreak >= ATTACK_STAMINA_UNKNOWN_MAX) {
          attackStop(k, 'stamina-unknown', '体力连续 ' + rt.staminaUnknownStreak + ' 次读不到，已停止（读取来源见日志）');
        }
        return { ok: false, skipped: 'stamina-unknown' };
      }
      rt.staminaUnknownStreak = 0;
      if (costInfo.cost > 0 && stInfo.value < costInfo.cost) {
        attackStop(k, 'stamina-insufficient',
          '体力不足（当前' + stInfo.value + '，需要' + costInfo.cost + '），已停止');
        return { ok: false, skipped: 'stamina-insufficient' };
      }
      var limInfo = null;
      try { limInfo = mobAttackLimitOf(k); } catch (eLimA) { limInfo = null; }
      rt.lastAttackLimit = limInfo;
      if (limInfo && limInfo.blocked) {
        attackWait(k, 'attack-limit-cd', {
          remainSec: limInfo.remainSec, remainMs: limInfo.remainMs,
          limitSec: limInfo.sec, limitField: limInfo.limitField,
          armyType: limInfo.armyType, armyTypeVia: limInfo.armyTypeVia,
          armyTypeCfgVia: limInfo.via, cfgFound: !!limInfo.cfgFound, cfgTable: limInfo.cfgTable,
          serverType: limInfo.serverType, serverTypeVia: limInfo.serverTypeVia,
          lastSetOutTime: limInfo.lastSetOutTime, lastSetOutVia: limInfo.lastSetOutVia,
          serverCurrTime: limInfo.serverCurrTime, serverCurrTimeVia: limInfo.serverCurrTimeVia,
          candidateKey: cand.key
        });
        return { ok: false, skipped: 'attack-limit-cd' };
      }
      if (limInfo && limInfo.via && /^unknown\(/.test(String(limInfo.via))) {
        Logger.debug(attackTagOf(k, 'check'), KIND_LABEL[k] + ' attack limit CD unknown (not blocking)', {
          kind: k, attackLimitVia: limInfo.via, cfgFound: !!limInfo.cfgFound, cfgVia: limInfo.cfgVia,
          armyType: limInfo.armyType, serverType: limInfo.serverType,
          lastSetOutTime: limInfo.lastSetOutTime, serverCurrTime: limInfo.serverCurrTime,
          blocking: false, cameraMoved: false
        });
      }
      if (!team || !team.ok || !team.picked) {
        var whyTeam = (team && team.reason) ? team.reason : 'team-unavailable';
        var wTeam = {
          queueUsed: team ? team.queueUsed : null, queueLimit: team ? team.queueLimit : null,
          queueVia: team ? team.queueVia : '', queueUsedVia: team ? team.queueUsedVia : '',
          presetSelected: team ? team.presetSelected : 0, presetScanned: team ? team.presetScanned : 0,
          batchReadyCount: team ? (team.batchReadyCount || 0) : 0,
          batchMax: team ? (team.batchMax || 0) : 0,
          batchSentCount: rt.lastBatch ? (rt.lastBatch.sent || 0) : 0,
          batchKeys: team ? (team.batchKeys || []) : [],
          batchSkipped: team ? (team.batchSkipped || []).slice(0, 8) : [],
          heroBusyCount: team ? team.heroBusyCount : 0, heroMissingCount: team ? team.heroMissingCount : 0,
          heroUnknownCount: team ? team.heroUnknownCount : 0, heroVia: team ? team.heroVia : '',
          armyHeroHits: team ? team.armyHeroHits : null,
          soldierAvailable: team ? team.soldierAvailable : 0, soldierSendTotal: team ? team.soldierSendTotal : 0,
          soldierCapacity: team ? team.soldierCapacity : null,
          soldierCapacityVia: team ? (team.soldierCapacityVia || '') : '',
          soldierCapacityParts: team ? team.soldierCapacityParts : null,
          soldierVia: team ? team.soldierVia : '',
          stamina: stInfo.value, candidateKey: cand.key
        };
        Object.keys(disFields).forEach(function (fk2) { wTeam[fk2] = disFields[fk2]; });
        attackWait(k, whyTeam, wTeam);
        return { ok: false, skipped: whyTeam };
      }
      // 自动执行一轮批量发送 —— 勾选 N 队可用就发 N 个 CgArmySetout（最多系统行军队列余位），
      // 只勾 1 队就只发 1 次；同批内不被 rt.attacking / ATTACK_MIN_GAP_MS / nextAttemptAt 阻塞后续队伍。
      var batchList = (team.list && team.list.length > 0) ? team.list : (team.picked ? [team.picked] : []);
      var queueRemain = (team.queueUsed !== null && team.queueLimit !== null)
        ? Math.max(0, team.queueLimit - team.queueUsed) : null;
      var batchMax = (queueRemain === null) ? batchList.length : Math.min(batchList.length, queueRemain);
      if (batchMax <= 0) {
        attackWait(k, 'march-queue-full', {
          queueUsed: team.queueUsed, queueLimit: team.queueLimit, queueRemain: queueRemain,
          queueVia: team.queueVia, queueUsedVia: team.queueUsedVia,
          presetSelected: team.presetSelected, presetScanned: team.presetScanned,
          batchReadyCount: batchList.length, batchMax: 0, batchKeys: team.batchKeys || [],
          batchSkipped: (team.batchSkipped || []).slice(0, 8),
          candidateKey: cand.key, stage: 'batch-size'
        });
        return { ok: false, skipped: 'march-queue-full' };
      }
      var batchSent = 0;
      var batchPresetKeys = [];
      var batchCandidateKeys = [];
      var batchResults = [];
      var batchWaitReason = '';
      var batchSeq = 0;
      for (var bi = 0; bi < batchMax; bi++) {
        var entry = batchList[bi];
        if (!entry || !entry.presetKey) continue;
        // 目标分配：优先各队打各自的候选；候选不够就同批复用（发送前仍会校验目标还在）
        var candB = readyList[Math.min(bi, readyList.length - 1)] || cand;
        var teamB = team;
        var costB = costInfo;
        var stB = stInfo;
        if (bi > 0) {
          if (candB.key !== cand.key) {
            try {
              costB = mobStaminaCostOf(k, candB.row, { sendDetail: true, reason: 'attack-batch:' + k });
            } catch (eCb) { costB = costInfo; }
            if (!costB || costB.cost === null) {
              batchWaitReason = 'stamina-cost-unknown';
              batchResults.push({ index: bi, presetKey: entry.presetKey, candidateKey: candB.key, ok: false, reason: batchWaitReason });
              break;
            }
          }
          var disB = mobStaminaDiscountOf(k, costB.rawCost, entry.heroIds, (entry.preset && entry.preset.heroNames) || []);
          costB.discountFactor = disB.factor;
          costB.discountSum = disB.sum;
          costB.discountHeroCount = disB.heroCount;
          costB.discountHeroIdsMasked = disB.heroIdsMasked || [];
          costB.discountKnown = !!disB.known;
          costB.bonusVia = disB.via || costB.bonusVia;
          costB.bonusErr = disB.err || '';
          if (disB.known && disB.cost !== null) costB.cost = disB.cost;
          try { stB = mobStaminaOf(); } catch (eStB) { stB = { value: null, via: 'error' }; }
          if (!stB || stB.value === null) {
            batchWaitReason = 'stamina-unknown';
            batchResults.push({ index: bi, presetKey: entry.presetKey, candidateKey: candB.key, ok: false, reason: batchWaitReason });
            break;
          }
          if (costB.cost > 0 && stB.value < costB.cost) {
            batchWaitReason = 'stamina-insufficient-batch';
            attackWait(k, 'stamina-insufficient', {
              stamina: stB.value, staminaCost: costB.cost, staminaRawCost: costB.rawCost,
              batchIndex: bi, batchTotal: batchMax, batchSent: batchSent,
              presetKey: entry.presetKey, candidateKey: candB.key, batchStop: 'remaining'
            });
            batchResults.push({ index: bi, presetKey: entry.presetKey, candidateKey: candB.key, ok: false, reason: batchWaitReason });
            break;
          }
          var planB = entry.plan || null;
          teamB = {
            queueUsed: team.queueUsed, queueLimit: team.queueLimit, queueVia: team.queueVia,
            queueUsedVia: team.queueUsedVia,
            soldierAvailable: topNumOf(entry.soldierAvailable) || 0,
            soldierSendTotal: entry.sendTotal,
            soldierPlanVia: (planB && planB.planVia) ? String(planB.planVia) : (team.soldierPlanVia || 'none'),
            soldierCapacity: (planB && planB.capacity !== undefined) ? planB.capacity : team.soldierCapacity,
            soldierCapacityVia: (planB && planB.capacityVia) ? String(planB.capacityVia) : (team.soldierCapacityVia || ''),
            soldierCapacityParts: (planB && planB.capacityParts) ? planB.capacityParts : team.soldierCapacityParts,
            soldierCapacityErrors: (planB && planB.capacityErrors) ? planB.capacityErrors : team.soldierCapacityErrors,
            presetIdx: entry.presetIdx,
            picked: entry
          };
        }
        var rB = mobAttackSend(k, candB, teamB, costB, stB, reason, limInfo,
          (bi === 0) ? peekInfo : campPeekInfoOf(k, candB.row, null),
          { index: bi, total: batchMax, readyCount: batchList.length, sentBefore: batchSent, reset: bi === 0 });
        if (rB && rB.ok) {
          batchSent++;
          batchSeq = rB.seq || batchSeq;
          batchPresetKeys.push(entry.presetKey);
          batchCandidateKeys.push(candB.key);
          if (queueRemain !== null) queueRemain = Math.max(0, queueRemain - 1);
          batchResults.push({ index: bi, presetKey: entry.presetKey, candidateKey: candB.key, ok: true, seq: rB.seq || 0 });
          continue;
        }
        batchWaitReason = (rB && (rB.reason || rB.skipped)) ? String(rB.reason || rB.skipped) : 'send-failed';
        batchResults.push({ index: bi, presetKey: entry.presetKey, candidateKey: candB.key, ok: false, reason: batchWaitReason });
        // 目标消失 / 候选过期：同批后续队伍也要换目标，本批到此为止（下一轮用新搜索结果）
        if (batchWaitReason === 'candidate-disappeared' || batchWaitReason === 'candidate-stale') break;
        // 发送失败（rt.failStreak 已在 mobAttackSend 内累计，可能已停会话）
        if (batchWaitReason === 'send-failed') break;
      }
      if (batchSent === 0) {
        return { ok: false, skipped: batchWaitReason || 'batch-send-failed', batchSize: batchMax, batchSent: 0, batchResults: batchResults };
      }
      return {
        ok: true, seq: batchSeq, batchSize: batchMax, batchSent: batchSent,
        batchPresetKeys: batchPresetKeys, batchCandidateKeys: batchCandidateKeys,
        batchResults: batchResults
      };
    }

    function attackStatusOf(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var rt = attackRt[k];
      var now = Date.now();
      var st = null;
      try { st = mobStaminaOf(); } catch (e0) { st = { value: null, via: 'error' }; }
      var team = null;
      try { team = mobTeamCheckOf(k); } catch (e1) { team = null; }
      var rows = candidatesOf(k);
      var coolActive = 0;
      var coolUntil = 0;
      var goneActive = 0;
      rows.forEach(function (r) {
        if (!r) return;
        var key = attackKeyOf(r);
        if (mobCandidateGoneOf(k, key)) goneActive++;
        var until = rt.cooldown[key] || 0;
        try { if (topNumOf(r.attackCooldownUntil) !== null) until = Math.max(until, topNumOf(r.attackCooldownUntil)); } catch (e2) { }
        if (until > now) { coolActive++; coolUntil = Math.max(coolUntil, until); }
      });
      return {
        attempts: rt.attempts,
        attacking: !!rt.attacking,
        confirming: !!rt.confirming,
        lastResult: rt.lastResult,
        lastError: rt.lastError,
        lastWaitReason: rt.lastWaitReason,
        lastAt: rt.lastAt,
        lastOkAt: rt.lastOkAt,
        failStreak: rt.failStreak,
        costUnknownStreak: rt.costUnknownStreak,
        staminaUnknownStreak: rt.staminaUnknownStreak,
        noStateChangeStreak: rt.noStateChangeStreak,
        disappearedCount: rt.disappearedCount || 0,
        goneCount: goneActive,
        goneCooldownMs: CANDIDATE_GONE_COOLDOWN_MS,
        batchReadyCount: team ? (team.batchReadyCount || 0) : 0,
        batchMax: team ? (team.batchMax || 0) : 0,
        batchQueueRemain: team ? (team.batchQueueRemain === undefined ? null : team.batchQueueRemain) : null,
        batchKeys: team ? (team.batchKeys || []) : [],
        batchSentCount: rt.lastBatch ? (rt.lastBatch.sent || 0) : 0,
        batchSize: rt.lastBatch ? (rt.lastBatch.size || 0) : 0,
        lastBatch: rt.lastBatch,
        lastServerReject: rt.lastServerReject,
        nextAttemptAt: rt.nextAttemptAt,
        coolingCount: coolActive,
        coolingUntil: coolUntil,
        cooling: coolActive > 0,
        lastCandidateKey: rt.lastCandidateKey,
        lastPresetKey: rt.lastPresetKey,
        replyBound: !!attackMsgRt.bound,
        replyBindVia: attackMsgRt.via || '',
        replyBindErr: attackMsgRt.err || '',
        replyMsgKey: attackMsgRt.key,
        replyKeyVia: attackMsgRt.keyVia,
        replies: attackMsgRt.replies,
        lastReply: attackMsgRt.lastReply,
        pendingConfirm: rt.confirm ? {
          seq: rt.confirm.seq, sentAt: rt.confirm.sentAt, polls: rt.confirm.polls || 0,
          candidateKey: rt.confirm.candidateKey, x: rt.confirm.x, y: rt.confirm.y,
          setoutType: rt.confirm.setoutType,
          preQueueUsed: rt.confirm.preQueueUsed, preQueueLimit: rt.confirm.preQueueLimit,
          heroIdleCount: rt.confirm.heroIdleCount, preArmyHeroHits: rt.confirm.preArmyHeroHits,
          preMassCount: rt.confirm.preMassCount,
          batchSize: rt.confirm.batchSize || 1, batchSent: rt.confirm.batchSent || 1,
          batchPresetKeys: rt.confirm.batchPresetKeys || [],
          batchCandidateKeys: rt.confirm.batchCandidateKeys || [],
          elapsedMs: rt.confirm.sentAt ? Math.max(0, now - rt.confirm.sentAt) : 0,
          pollMs: ATTACK_CONFIRM_POLL_MS, timeoutMs: ATTACK_CONFIRM_TIMEOUT_MS,
          confirming: !!rt.confirming
        } : null,
        lastConfirm: rt.lastConfirm,
        attackLimit: rt.lastAttackLimit ? {
          sec: rt.lastAttackLimit.sec,
          remainSec: rt.lastAttackLimit.remainSec,
          remainMs: rt.lastAttackLimit.remainMs,
          blocked: !!rt.lastAttackLimit.blocked,
          via: rt.lastAttackLimit.via,
          cfgFound: !!rt.lastAttackLimit.cfgFound,
          cfgVia: rt.lastAttackLimit.cfgVia,
          cfgTable: rt.lastAttackLimit.cfgTable,
          limitField: rt.lastAttackLimit.limitField,
          serverType: rt.lastAttackLimit.serverType,
          serverTypeVia: rt.lastAttackLimit.serverTypeVia,
          lastSetOutTime: rt.lastAttackLimit.lastSetOutTime,
          lastSetOutVia: rt.lastAttackLimit.lastSetOutVia,
          serverCurrTime: rt.lastAttackLimit.serverCurrTime,
          serverCurrTimeVia: rt.lastAttackLimit.serverCurrTimeVia,
          armyType: rt.lastAttackLimit.armyType,
          armyTypeVia: rt.lastAttackLimit.armyTypeVia,
          errors: (rt.lastAttackLimit.errors || []).slice(0, 4)
        } : null,
        stamina: st ? st.value : null,
        staminaVia: st ? st.via : '',
        staminaCost: rt.lastCost,
        staminaCostVia: rt.lastCostVia,
        staminaRawCost: rt.lastRawCost,
        staminaDiscountFactor: rt.lastDiscountFactor,
        staminaDiscountSum: rt.lastDiscountSum,
        staminaDiscountHeroCount: rt.lastDiscountHeroCount,
        staminaDiscountVia: rt.lastBonusVia,
        staminaDiscountErr: rt.lastBonusErr,
        staminaCostNodeDetailVia: rt.lastNodeDetailVia || '',
        team: team ? {
          queueUsed: team.queueUsed, queueLimit: team.queueLimit, queueOk: team.queueOk,
          queueVia: team.queueVia, queueUsedVia: team.queueUsedVia,
          presetAvailable: !!team.presetAvailable, presetKey: team.presetKey, presetIdx: team.presetIdx,
          presetSelected: team.presetSelected, presetScanned: team.presetScanned,
          batchReadyCount: team.batchReadyCount || 0,
          batchMax: team.batchMax || 0,
          batchQueueRemain: team.batchQueueRemain === undefined ? null : team.batchQueueRemain,
          batchKeys: team.batchKeys || [],
          batchSkipped: (team.batchSkipped || []).slice(0, 8),
          heroCount: team.heroCount, heroBusyCount: team.heroBusyCount, heroMissingCount: team.heroMissingCount,
          heroUnknownCount: team.heroUnknownCount, heroVia: team.heroVia,
          armyHeroHits: team.armyHeroHits, armyHeroVia: team.armyHeroVia,
          soldierAvailable: team.soldierAvailable, soldierSendTotal: team.soldierSendTotal,
          soldierSendTypes: team.soldierSendTypes, soldierVia: team.soldierVia, soldierPlanVia: team.soldierPlanVia,
          soldierCapacity: team.soldierCapacity === undefined ? null : team.soldierCapacity,
          soldierCapacityVia: team.soldierCapacityVia || '',
          soldierCapacityParts: team.soldierCapacityParts || null,
          soldierCapacityErrors: (team.soldierCapacityErrors || []).slice(0, 8),
          soldierTotal: team.soldierSendTotal,
          ok: !!team.ok, reason: team.reason, via: team.heroVia || team.soldierVia || ''
        } : null,
        cameraMoved: false,
        sendEnabled: true
      };
    }

    function statusOf(kind) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var ss = sessions[k];
      var pack = cfgOf(k);
      var lim = searchLevelLimit(k);
      var reply = searchRt.replies[k] || null;
      return {
        kind: k,
        label: KIND_LABEL[k],
        running: !!ss.running,
        startedAt: ss.startedAt,
        tickCount: ss.tickCount,
        lastScanAt: ss.lastScanAt,
        tickMs: SESSION_TICK_MS,
        lastPendingAt: ss.lastPendingAt,
        hint: ss.lastHint || '',
        level: pack.cfg.level,
        enabled: !!pack.cfg.enabled,
        autoExecute: !!pack.cfg.autoExecute,
        presetCount: (pack.cfg.presetIds || []).length,
        candidateCount: candidatesOf(k).length,
        searchType: SEARCH_TYPE_NAME[k],
        searchId: SEARCH_ID[k],
        searchLevel: effectiveLevelOf(k),
        levelLimit: lim.max,
        limitVia: lim.via,
        npcLevelLimit: searchRt.npcLevelLimit,
        npcCanAttackLevel: searchRt.npcCanAttackLevel,
        lastRequestAt: ss.lastSearchAt || 0,
        lastRequestOk: !!ss.lastRequestOk,
        lastRequestSkip: ss.lastRequestSkip || '',
        lastReplyAt: reply ? reply.at : 0,
        lastReplyFound: reply ? !!reply.found : null,
        replyBound: !!searchRt.msgs.bindVia,
        bindVia: searchRt.msgs.bindVia || '',
        bindErr: searchRt.msgs.bindErr || '',
        searchMsgKey: searchRt.msgs.searchKey,
        infoMsgKey: searchRt.msgs.infoKey,
        counts: (function () {
          var c = mobCampCountsOf(k);
          return {
            searchCount: c.searchCount, foundCount: c.foundCount, notFoundCount: c.notFoundCount,
            attackSentCount: c.attackSentCount, lastFoundAt: c.lastFoundAt, lastFoundLevel: c.lastFoundLevel,
            lastFoundX: c.lastFoundX, lastFoundY: c.lastFoundY, lastFoundNodeMask: c.lastFoundNodeMask,
            lastAttackAt: c.lastAttackAt, lastResult: c.lastResult
          };
        })(),
        attack: attackStatusOf(k),
        block: startBlockOf(k)
      };
    }

    return {
      TAGS: TAGS,
      PROTO_PENDING: PROTO_PENDING,
      LEVEL_MIN: LEVEL_MIN,
      LEVEL_MAX: LEVEL_MAX,
      campMaxLevelInfo: campMaxLevelInfo,
      SESSION_TICK_MS: SESSION_TICK_MS,
      SEARCH_MIN_GAP_MS: SEARCH_MIN_GAP_MS,
      KIND_LABEL: KIND_LABEL,
      START_WORD: START_WORD,
      cfgOf: cfgOf,
      startBlockOf: startBlockOf,
      statusOf: statusOf,
      isRunning: isRunning,
      start: start,
      stop: stop,
      toggle: toggle,
      stopAll: stopAll,
      enforceGuards: enforceGuards,
      searchLevelLimit: searchLevelLimit,
      mobSearchLevelLimit: mobSearchLevelLimit,
      campSearchLevelLimit: campSearchLevelLimit,
      effectiveLevelOf: effectiveLevelOf,
      sendSearchInfo: sendSearchInfo,
      sendSearchRequest: sendSearchRequest,
      ensureReplyBound: ensureReplyBound,
      candidatesOf: candidatesOf,
      mobCampCounts: function () { return mobCampCountsMirror(); },
      campTimeMetaOf: campTimeMetaOf,
      searchSampleOf: searchSampleOf,
      nodeDetailState: nodeDetailStateOf,
      requestNodeDetail: requestNodeDetail,
      nodeDetailClearCache: nodeDetailClearCache,
      mobStaminaCostOf: mobStaminaCostOf,
      mobLevelFallbackCostOf: mobLevelFallbackCostOf,
      searchState: function () {
        return {
          npcLevelLimit: searchRt.npcLevelLimit,
          npcCanAttackLevel: searchRt.npcCanAttackLevel,
          levelLimit: searchRt.levelLimit,
          limitVia: searchRt.limitVia,
          limitAt: searchRt.limitAt,
          infoKeys: searchRt.infoKeys.slice(),
          infoSample: searchRt.infoSample,
          infoSentAt: searchRt.infoSentAt,
          infoReplies: searchRt.infoReplies,
          infoErr: searchRt.infoErr,
          seq: searchRt.seq,
          lastRequestAt: searchRt.lastRequestAt,
          pending: (searchRt.pending || []).slice(),
          lastReplyAt: searchRt.lastReplyAt,
          orphanReplies: searchRt.orphanReplies,
          lastOrphan: searchRt.lastOrphan,
          replies: searchRt.replies,
          msgs: {
            bindVia: searchRt.msgs.bindVia, bindAt: searchRt.msgs.bindAt, bindErr: searchRt.msgs.bindErr,
            searchKey: searchRt.msgs.searchKey, searchKeyVia: searchRt.msgs.searchKeyVia,
            infoKey: searchRt.msgs.infoKey, infoKeyVia: searchRt.msgs.infoKeyVia
          },
          levelLimitResolved: searchLevelLimit('mob'),
          mobLevelLimitResolved: mobSearchLevelLimit(),
          campLevelLimitResolved: campSearchLevelLimit(),
          infoWaitMs: SEARCH_INFO_WAIT_MS,
          infoKickPending: _searchInfoKickTimer !== null
        };
      },
      ATTACK_MIN_GAP_MS: ATTACK_MIN_GAP_MS,
      ATTACK_COOLDOWN_MS: ATTACK_COOLDOWN_MS,
      ATTACK_CONFIRM_POLL_MS: ATTACK_CONFIRM_POLL_MS,
      ATTACK_CONFIRM_TIMEOUT_MS: ATTACK_CONFIRM_TIMEOUT_MS,
      ATTACK_NO_CHANGE_MAX: ATTACK_NO_CHANGE_MAX,
      ATTACK_RETRY_AFTER_UNACCEPTED_MS: ATTACK_RETRY_AFTER_UNACCEPTED_MS,
      CAMERA_GUARD_WINDOW_MS: CAMERA_GUARD_WINDOW_MS,
      ATTACK_FAIL_STREAK_MAX: ATTACK_FAIL_STREAK_MAX,
      ATTACK_COST_UNKNOWN_MAX: ATTACK_COST_UNKNOWN_MAX,
      ATTACK_STAMINA_UNKNOWN_MAX: ATTACK_STAMINA_UNKNOWN_MAX,
      tryAttack: tryAttack,
      attackStatusOf: attackStatusOf,
      teamCheckOf: mobTeamCheckOf,
      teamBatchOf: mobTeamBatchOf,
      _mobTeamBatchOf: mobTeamBatchOf,
      _mobPreSendVerifyOf: mobPreSendVerifyOf,
      _mobTargetVerifyOf: mobTargetVerifyOf,
      _mobMarkCandidateGone: mobMarkCandidateGone,
      _mobKickSearch: mobKickSearch,
      _mobCandidateGoneOf: mobCandidateGoneOf,
      _mobGridSeenOf: mobGridSeenOf,
      _mobGridSeenReset: mobGridSeenReset,
      _CANDIDATE_FRESH_MS: CANDIDATE_FRESH_MS,
      _CANDIDATE_GONE_COOLDOWN_MS: CANDIDATE_GONE_COOLDOWN_MS,
      _ATTACK_MIN_GAP_MS_EXPORT: ATTACK_MIN_GAP_MS,
      staminaOf: mobStaminaOf,
      staminaCostOf: mobStaminaCostOf,
      armyQueueOf: mobArmyQueueOf,
      attackClear: attackClear,
      attackLimitOf: mobAttackLimitOf,
      _officialAttackLimitRemainSecOf: officialAttackLimitRemainSecOf,
      cameraGuardProbe: cameraGuardProbe,
      _cameraGuardArm: cameraGuardArm,
      ensureCameraGuard: ensureCameraGuard,
      cameraSuppressing: cameraGuardSuppressing,
      packetCheckOf: mobPacketCheckOf,
      payloadOf: mobSetoutPayloadOf,
      _recOff: recordOfficialSetout,
      diagState: function () {
        return {
          packetCheck: mobDiagRt.packetCheck, packetChecks: mobDiagRt.packetChecks,
          officialCount: mobDiagRt.officialCount, lastOfficial: mobDiagRt.lastOfficial,
          noticeCount: mobDiagRt.noticeCount, lastNotice: mobDiagRt.lastNotice,
          noticeBound: mobDiagRt.noticeBound, sendWrap: mobDiagRt.sendWrap,
          searchSkipReason: mobDiagRt.searchSkipReason || '',
          selfSendTakes: mobDiagRt.selfSendTakes || 0, selfSendHits: mobDiagRt.selfSendHits || 0
        };
      },
      storeKey: function (kind) { return STORE_KEY[(kind === 'camp') ? 'camp' : 'mob']; },
      _mobArmyTypeOf: mobArmyTypeOf,
      _mobNodeTypeOf: mobNodeTypeOf,
      _handleServerNotice: handleServerNotice,
      _handleAttackReply: handleAttackReply,
      _settleAttack: settleAttack,
      _mobAttackSend: mobAttackSend,
      _mobConfirmCheckOf: mobConfirmCheckOf,
      _attackRt: function () { return attackRt; },
      _serverNoticeBound: ensureNoticeBound,
      _noticeTextZhOf: mobNoticeTextZhOf,
      _ATK_SETOUT_FAIL_TEXT: ATK_SETOUT_FAIL_TEXT,
      _ATTACK_ARMY_TYPE_CAMP: ATTACK_ARMY_TYPE_CAMP,
      _ARMY_TYPE_FALLBACK: ARMY_TYPE_FALLBACK,
      _NODE_TYPE_FALLBACK: NODE_TYPE_FALLBACK,
      _ARMY_TYPE_NAME_OF: ARMY_TYPE_NAME_OF,
      _NODE_TYPE_NAME_OF: NODE_TYPE_NAME_OF,
      _mobMassSnapshotOf: mobMassSnapshotOf,
      _mobServerTypeOf: mobServerTypeOf,
      _mobUnpack: mobUnpack,
      // Notifier 查找（40-mobcamp-core 的 mobNotifier）：66-ui-overview-cards 在 UI 闭包外要用。
      _mobNotifier: mobNotifier,
      _mobNpcUnlocked: mobNpcUnlocked,
      _npcUnlockErrState: npcUnlockErrState,
      _campUnlockMemoReset: function () { _campUnlockMemo = { at: 0, info: null }; },
      _campMaxMemoReset: function () { _campMaxMemo = { at: 0, info: null }; },
      campPeekSupported: campPeekSupportedOf,
      campPeekActive: function () { return !!campPeekRt.active; },
      _campPeekEnsure: campPeekEnsure,
      _campPeekAbort: campPeekAbort,
      _campPeekNodeDataAt: campPeekNodeDataAt,
      _campPeekOriginOf: campPeekOriginOf,
      _campPeekGroundCenterOf: function () {
        var cam = campPeekCameraOf();
        return cam.inst ? campPeekGroundCenterOf(cam.inst) : null;
      },
      _campPeekRestoreCamera: campPeekRestoreCamera,
      _campPeekGridToWorld: campPeekGridToWorld,
      _campPeekWorldToGrid: campPeekWorldToGrid,
      _campPeekCameraOf: campPeekCameraOf,
      _campPeekInfoOf: campPeekInfoOf,
      _campPeekSupportedOf: campPeekSupportedOf,
      _campPeekState: function () { return campPeekRt; },
      _campPeekReset: function () { campPeekReset(); },
      _CAMP_PEEK: {
        TIMEOUT_MS: CAMP_PEEK_TIMEOUT_MS, POLL_MS: CAMP_PEEK_POLL_MS,
        CACHE_MS: CAMP_PEEK_CACHE_MS, MAX_ATTEMPTS: CAMP_PEEK_MAX_ATTEMPTS,
        WAIT_MS: CAMP_PEEK_WAIT_MS
      },
      _tryAttack: tryAttack,
      _stop: stop,
      _start: start,
      _mobSendPacket: mobSendPacket,
      _ensureAttackReplyBound: ensureAttackReplyBound,
      _attackMsgRt: function () { return attackMsgRt; },
      _quickSearchOf: quickSearchOf,
      _tick: tick,
      _sessions: function () { return sessions; },
      _campTimeMetaOf: campTimeMetaOf,
      _mobStaminaCostOf: mobStaminaCostOf,
      _mobStaminaDiscountOf: mobStaminaDiscountOf,
      _mobCampCounts: mobCampCountsOf,
      _mobCampCountsReset: mobCampCountsReset,
      _upsertCandidate: upsertCandidate,
      _clearCandidates: clearCandidates,
      _candidatesOf: candidatesOf,
      _handleSearchReply: handleSearchReply,
      _releaseSearchPendingOf: releaseSearchPendingOf,
      _attributePending: attributePending,
      _ensureReplyBound: ensureReplyBound,
      _quickReplyOwnerOk: quickReplyOwnerOk,
      _newNodeResNodeType: newNodeResNodeType,
      _nodeTypeOfReply: nodeTypeOfReply,
      _searchPending: function () { return searchRt.pending || []; },
      _sendSearchRequest: sendSearchRequest,
      _searchThrottleReset: function () { searchRt.lastRequestAt = 0; searchRt.lastRequestByOwner = {}; },
      _searchGapMsOf: searchGapMsOf,
      _searchRtOf: function () { return searchRt; },
      _ensureNodeDetailBound: ensureNodeDetailBound,
      _nodeDetailRt: function () { return nodeDetailRt; },
    };
  })();

