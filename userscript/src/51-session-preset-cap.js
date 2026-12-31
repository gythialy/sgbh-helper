    function rallySoldierPlanOf(preset, availMap, capacity) {
      var availTotal = 0;
      var availByKey = {};
      var availSource = 'none';
      var src = null;
      if (availMap && typeof availMap === 'object') { src = availMap; availSource = 'argument'; }
      else {
        var asrc = availSoldierSourceOf();
        src = asrc.map;
        availSource = asrc.source;
      }
      try {
        if (src && isMapLike(src)) {
          src.forEach(function (v, k) {
            var n = protoNum(v && typeof v === 'object' ? (v.count !== undefined ? v.count : v) : v) || 0;
            availByKey[String(k)] = n;
            availTotal += n;
          });
        } else if (src && typeof src === 'object') {
          Object.keys(src).forEach(function (k) {
            var v = src[k];
            var n = protoNum(v && typeof v === 'object' ? (v.count !== undefined ? v.count : v) : v) || 0;
            availByKey[k] = n;
            availTotal += n;
          });
        }
      } catch (e) { warnSwallowed('51-session-preset-cap/rallySoldierPlanOf', e); }
      var cap = null;
      var capacityVia = '';
      var capacityParts = null;
      var capacityErrors = [];
      var capHeroIds = (preset && Array.isArray(preset.heroIds)) ? preset.heroIds : [];
      if (typeof capacity === 'number' && isFinite(capacity) && capacity > 0) {
        cap = Math.floor(capacity);
        capacityVia = 'argument';
      } else if (capHeroIds.length > 0) {
        var capRes = null;
        try { capRes = rallyFormationCapacityOf(preset); } catch (eCap) { capRes = null; }
        if (capRes) {
          capacityParts = capRes.parts || null;
          capacityErrors = (capRes.errors || []).slice(0, 8);
          capacityVia = capRes.via || '';
          if (typeof capRes.cap === 'number' && isFinite(capRes.cap) && capRes.cap > 0) cap = Math.floor(capRes.cap);
        }
      } else {
        capacityVia = 'skipped(no-hero-ids)';
      }
      var presetSoldierCount = preset ? protoNum(preset.presetSoldierCount) : null;
      if (cap === null && presetSoldierCount !== null && presetSoldierCount > 0) {
        cap = Math.floor(presetSoldierCount);
        capacityVia = 'presetSoldierCount';
      }
      var sendMap = {};
      var sendTotal = 0;
      var availMissingKeys = [];
      var planVia = 'none';
      function eachPair(map, cb) {
        if (isMapLike(map)) { try { map.forEach(function (v, k) { cb(String(k), v); }); } catch (eP) { } }
        else if (map && typeof map === 'object') { Object.keys(map).forEach(function (k) { cb(k, map[k]); }); }
      }
      var presetSoldiers = preset ? preset.soldiers : null;
      var percents = preset ? preset.soldierPercents : null;
      var pctPairs = [];
      var pctOk = false;
      var pctSum = 0;
      if (percents && typeof percents === 'object') {
        eachPair(percents, function (k, v) {
          var n = protoNum(v && typeof v === 'object' ? (v.percent !== undefined ? v.percent : v) : v);
          pctPairs.push({ key: k, val: n });
        });
        if (pctPairs.length > 0) {
          var okEach = true;
          pctPairs.forEach(function (p) {
            if (String(p.key).trim() === '') okEach = false;
            if (p.val === null || !isFinite(p.val) || p.val < 0 || p.val > 1e9) okEach = false;
            else pctSum += p.val;
          });
          if (okEach && Math.abs(pctSum - 1e9) <= 1e-7) pctOk = true;
        }
      }
      if (pctOk) {
        if (cap === null) {
          planVia = 'soldierPercents-need-cap';
        } else {
          planVia = 'soldierPercents-1e9';
          var acc = 0;
          var prev = 0;
          pctPairs.forEach(function (p, idx) {
            acc += p.val;
            var share = (idx === pctPairs.length - 1) ? cap : Math.min(cap, Math.round(cap * acc / 1e9));
            var want = Math.max(0, share - prev);
            prev = share;
            if (want <= 0) return;
            if (!hasOwnOf(availByKey, p.key)) { availMissingKeys.push(p.key); return; }
            var send = Math.min(availByKey[p.key], want);
            if (send > 0) { sendMap[p.key] = send; sendTotal += send; }
          });
          if (sendTotal > cap) {
            var over = sendTotal - cap;
            var keys = Object.keys(sendMap);
            for (var oi = keys.length - 1; oi >= 0 && over > 0; oi--) {
              var kk2 = keys[oi];
              var cut = Math.min(sendMap[kk2], over);
              sendMap[kk2] = sendMap[kk2] - cut;
              sendTotal -= cut;
              over -= cut;
              if (sendMap[kk2] <= 0) delete sendMap[kk2];
            }
          }
        }
      } else {
        var hasAbs = !!(presetSoldiers && typeof presetSoldiers === 'object');
        if (hasAbs && cap === null) {
          planVia = 'soldiers-abs(cap-unknown)';
          eachPair(presetSoldiers, function (k, v) {
            var want = protoNum(v && typeof v === 'object' ? (v.count !== undefined ? v.count : v) : v);
            if (want === null || want <= 0) return;
            if (!hasOwnOf(availByKey, k)) { availMissingKeys.push(k); return; }
            var send = Math.min(want, availByKey[k]);
            if (send > 0) { sendMap[k] = send; sendTotal += send; }
          });
        } else if (hasAbs) {
          planVia = 'soldiers-abs';
          var absUsed = 0;
          eachPair(presetSoldiers, function (k, v) {
            var want = protoNum(v && typeof v === 'object' ? (v.count !== undefined ? v.count : v) : v);
            if (want === null || want <= 0) return;
            var room = Math.max(0, cap - absUsed);
            if (want > room) want = room;
            if (want <= 0) return;
            absUsed += want;
            if (!hasOwnOf(availByKey, k)) { availMissingKeys.push(k); return; }
            var send = Math.min(want, availByKey[k]);
            if (send > 0) { sendMap[k] = send; sendTotal += send; }
          });
        } else {
          planVia = 'none';
        }
      }
      return {
        sendMap: sendMap,
        sendTotal: sendTotal,
        availTotal: availTotal,
        availByKey: availByKey,
        availSource: availSource,
        availMissingKeys: availMissingKeys.slice(0, 20),
        availMissing: availMissingKeys.length,
        pctOk: pctOk,
        pctSum: pctSum,
        planVia: planVia,
        capacity: cap,
        capacityVia: capacityVia,
        capacityParts: capacityParts,
        capacityErrors: capacityErrors.slice(0, 8),
        capacityUnknown: cap === null,
        presetSoldierCount: presetSoldierCount,
        capacityLimited: cap !== null && sendTotal <= cap
      };
    }

    function rallyLeftSoldierCount(md) {
      var ri = (md && md.rallyInfo && typeof md.rallyInfo === 'object') ? md.rallyInfo : {};
      var maxS = protoNum(ri.maxRallySoldierNum);
      if (maxS === null) return null;
      var carry = protoNum(md && md.carry);
      if (carry === null) carry = 0;
      return Math.max(0, maxS - carry);
    }

    function clampSoldierMapToLimit(soldiers, limit) {
      var total = protoSoldierTotal(soldiers);
      if (total <= limit) return { map: soldiers, total: total, clamped: false };
      if (limit <= 0) return { map: {}, total: 0, clamped: true };
      var out = {};
      var acc = 0;
      var keys = Object.keys(soldiers);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var v = protoNum(soldiers[k] && typeof soldiers[k] === 'object' ? soldiers[k].count : soldiers[k]) || 0;
        var scaled = Math.floor(v * limit / total);
        if (i === keys.length - 1) scaled = Math.min(v, limit - acc);
        if (scaled > 0 && acc < limit) {
          var take = Math.min(scaled, limit - acc);
          out[k] = take;
          acc += take;
        }
      }
      return { map: out, total: acc, clamped: true };
    }

    function normalPresetSoldierMapOf(p) {
      var out = {};
      var total = 0;
      function addSoldier(id, cnt) {
        var k = String(id === null || id === undefined ? '' : id).trim();
        if (k === '') return;
        var n = protoNum(cnt && typeof cnt === 'object' ? (cnt.count !== undefined ? cnt.count : cnt) : cnt);
        if (n === null || n <= 0) return;
        var v = Math.floor(n);
        if (v <= 0) return;
        out[k] = (out[k] || 0) + v;
        total += v;
      }
      try {
        if (p && Array.isArray(p.soldierDetails)) {
          p.soldierDetails.forEach(function (d) {
            if (!d || typeof d !== 'object') return;
            addSoldier(d.id !== undefined ? d.id : d.soldierId, d.count !== undefined ? d.count : d.num);
          });
        }
      } catch (e0) { warnSwallowed('51-session-preset-cap/normalPresetSoldierMapOf', e0); }
      if (total > 0) return { map: out, total: total, via: 'soldierDetails' };
      try {
        var sm = p ? p.soldiers : null;
        if (sm && isMapLike(sm)) sm.forEach(function (v, k) { addSoldier(k, v); });
        else if (sm && typeof sm === 'object') Object.keys(sm).forEach(function (k) { addSoldier(k, sm[k]); });
      } catch (e1) { warnSwallowed('51-session-preset-cap/normalPresetSoldierMapOf', e1); }
      if (total > 0) return { map: out, total: total, via: 'soldiers' };
      var psc = p ? protoNum(p.presetSoldierCount) : null;
      return { map: {}, total: 0, via: (psc !== null && psc > 0) ? 'presetSoldierCount-only' : 'none' };
    }

    // 普通集结：预设里带英雄时查这些英雄忙不忙；预设没有英雄就跳过检查（照旧复用多目标）。
    // 判定口径与 MobCamp 42 的 HERO_STATE_HAS=1 一致：heroStates 数值 !== 0 或 state 数值 !== 1 即忙；
    // heroStates 读不到算 unknown，英雄不在 getAllHasHero 索引里算 missing。
    // heroSystem 读不到 / 抛错 / getAllHasHero 非数组 → 视为「无法检查」，不阻塞发送。
    // 返回字段：checked（是否真的查了）/ apply（检查结果是否被采用）/ busy（有英雄在忙）/
    // blocked（本次不放行，等价于 reason 非空）/ reason（hero-busy|hero-missing|hero-state-unknown|'')。
    var NORMAL_HERO_STATE_HAS = 1;
    function normalPresetHeroBusyOf(heroIds) {
      var ids = [];
      (Array.isArray(heroIds) ? heroIds : []).forEach(function (x) {
        var s = String(x === null || x === undefined ? '' : x).trim();
        if (s === '' || s === '0') return;
        if (ids.indexOf(s) === -1) ids.push(s);
      });
      var out = {
        checked: false, apply: false, skipCheck: false,
        busy: false, blocked: false, reason: '',
        heroCount: ids.length, heroBusyCount: 0, heroMissingCount: 0, heroUnknownCount: 0,
        via: '', heroIdsMasked: []
      };
      if (ids.length === 0) { out.skipCheck = true; out.via = 'no-heroes'; return out; }
      out.heroIdsMasked = ids.slice(0, 6).map(function (x) { return protoMaskId(x); });
      var sys = null;
      var via = 'unavailable';
      try {
        var me = null;
        try { if (typeof globalThis !== 'undefined' && globalThis && globalThis.ME) me = globalThis.ME; } catch (e0) { }
        if (!me) {
          try {
            var winM = logicWinOf();
            if (winM && winM.ME) me = winM.ME;
          } catch (e1) { warnSwallowed('51-session-preset-cap/normalPresetHeroBusyOf', e1); }
        }
        if (me && me.heroSystem) { sys = me.heroSystem; via = 'ME.heroSystem'; }
        if (!sys) {
          try {
            var winH = logicWinOf();
            if (winH && winH.heroSystem) { sys = winH.heroSystem; via = 'logicWin.heroSystem'; }
          } catch (e2) { warnSwallowed('51-session-preset-cap/normalPresetHeroBusyOf', e2); }
        }
        if (!sys) {
          try {
            if (typeof globalThis !== 'undefined' && globalThis && globalThis.heroSystem) {
              sys = globalThis.heroSystem; via = 'globalThis.heroSystem';
            }
          } catch (e3) { warnSwallowed('51-session-preset-cap/normalPresetHeroBusyOf', e3); }
        }
      } catch (eFind) { sys = null; }
      if (!sys || typeof sys.getAllHasHero !== 'function') { out.via = 'unavailable'; return out; }
      var arr = null;
      try { arr = sys.getAllHasHero(); } catch (eArr) { arr = null; }
      if (!Array.isArray(arr)) { out.via = 'unavailable'; return out; }
      var map = {};
      arr.forEach(function (h) {
        try {
          if (!h) return;
          var n = topNumOf(safeFieldOf(h, 'id'));
          var k = (n !== null) ? String(n) : String(safeFieldOf(h, 'id'));
          if (k === '' || k === 'null' || k === 'undefined') return;
          if (!hasOwnOf(map, k)) map[k] = h;
        } catch (eH) { warnSwallowed('51-session-preset-cap/normalPresetHeroBusyOf', eH); }
      });
      out.checked = true;
      out.apply = true;
      out.via = via + '.getAllHasHero';
      var busy = 0, missing = 0, unknown = 0;
      for (var i = 0; i < ids.length; i++) {
        var idKey = ids[i];
        var hero = null;
        if (hasOwnOf(map, idKey)) hero = map[idKey];
        else {
          var idNum = topNumOf(idKey);
          if (idNum !== null && hasOwnOf(map, String(idNum))) hero = map[String(idNum)];
        }
        if (!hero) { missing++; continue; }
        var hs = topNumOf(safeFieldOf(hero, 'heroStates'));
        var st = topNumOf(safeFieldOf(hero, 'state'));
        if (hs === null) { unknown++; continue; }
        if (st !== null && st !== NORMAL_HERO_STATE_HAS) { busy++; continue; }
        if (hs !== 0) busy++;
      }
      out.heroBusyCount = busy;
      out.heroMissingCount = missing;
      out.heroUnknownCount = unknown;
      out.busy = busy > 0;
      if (busy > 0) out.reason = 'hero-busy';
      else if (missing > 0) out.reason = 'hero-missing';
      else if (unknown > 0) out.reason = 'hero-state-unknown';
      out.blocked = out.reason !== '';
      return out;
    }

    function normalPickPresetOf(nj) {
      var out = {
        ok: false, reason: 'no-normal-preset',
        preset: null, presetKey: '', presetIdx: '',
        heroIds: [], soldiers: {}, soldierTotal: 0, soldierVia: 'none',
        heroCheck: null,
        scanned: 0, skipped: []
      };
      var key = normalizePresetKeyOf(nj && nj.presetKey);
      out.presetKey = key;
      if (key === '') { out.reason = 'no-normal-preset'; return out; }
      var cache = null;
      try { cache = rallyCacheLoad(); } catch (eC) { cache = null; }
      var presets = (cache && Array.isArray(cache.presets)) ? cache.presets : [];
      out.scanned = presets.length;
      if (presets.length === 0) { out.reason = 'no-normal-preset'; return out; }
      var hit = null;
      for (var i = 0; i < presets.length; i++) {
        var p0 = presets[i];
        if (!p0 || typeof p0 !== 'object') continue;
        var k0 = '';
        try { k0 = rallyPresetKeyOf(p0); } catch (eK) { k0 = ''; }
        if (k0 === key) { hit = p0; break; }
      }
      if (!hit) {
        out.skipped.push({ presetKey: key, reason: 'not-in-cache' });
        out.reason = 'no-normal-preset';
        return out;
      }
      var hids = [];
      try {
        (Array.isArray(hit.heroIds) ? hit.heroIds : []).forEach(function (x) {
          var s = String(x === null || x === undefined ? '' : x).trim();
          if (s === '' || s === '0') return;
          hids.push(s);
        });
      } catch (eH) { hids = []; }
      var sm = normalPresetSoldierMapOf(hit);
      if (sm.total <= 0) {
        out.skipped.push({ presetKey: key, reason: 'no-soldiers:' + String(sm.via || 'none') });
        out.reason = 'no-preset-soldiers';
        return out;
      }
      // 最强队的武将与预设兵始终保留：普通集结选队也要排除。
      try {
        var _pjRes = protoCfgOf(profile());
        var _strongHeroes = rallyStrongestHeroSetOf(_pjRes);
        var _sharedH = hids.filter(function (x) { return _strongHeroes.ids[String(x)] === true; });
        if (_sharedH.length > 0) {
          out.skipped.push({ presetKey: key, reason: 'strongest-hero-reserved', heroIdsMasked: _sharedH.slice(0, 4).map(function (x) { return protoMaskId(x); }) });
          out.reason = 'strongest-hero-reserved';
          return out;
        }

      } catch (eResN) { warnSwallowed('51-session-preset-cap/normalPickPresetOf', eResN); }
      // 有兵可派之后、确认可发之前查英雄忙：预设含英雄才查，无英雄预设跳过（不阻塞复用多目标）。
      var heroCheck = normalPresetHeroBusyOf(hids);
      out.heroCheck = heroCheck;
      if (heroCheck.blocked) {
        out.skipped.push({
          presetKey: key, reason: heroCheck.reason,
          heroBusyCount: heroCheck.heroBusyCount,
          heroMissingCount: heroCheck.heroMissingCount,
          heroUnknownCount: heroCheck.heroUnknownCount,
          via: heroCheck.via
        });
        out.reason = heroCheck.reason;
        out.heroIds = hids;
        out.soldiers = sm.map;
        out.soldierTotal = sm.total;
        out.soldierVia = sm.via;
        return out;
      }
      out.ok = true;
      out.reason = '';
      out.preset = hit;
      out.presetKey = key;
      out.presetIdx = String(hit.groupId === undefined || hit.groupId === null ? '' : hit.groupId) + '|' + String(hit.presetId === undefined || hit.presetId === null ? '' : hit.presetId);
      out.heroIds = hids;
      out.soldiers = sm.map;
      out.soldierTotal = sm.total;
      out.soldierVia = sm.via;
      out.pickIndex = 0;
      return out;
    }

    function rallyPickPresetOf(pj, usedKeys, opts) {
      var oPick = (opts && typeof opts === 'object') ? opts : {};
      var cache = rallyCacheLoad();
      var presets = (cache && Array.isArray(cache.presets)) ? cache.presets : [];
      var allowed = (pj && Array.isArray(pj.allowedPresetKeys)) ? pj.allowedPresetKeys : [];
      var strongest = (pj && pj.strongestPresetKey) ? String(pj.strongestPresetKey) : '';
      var used = null;
      if (usedKeys && typeof usedKeys === 'object') used = usedKeys;
      var reserveAvail = null;
      try { reserveAvail = rallyReservedAvailOf(null, pj); } catch (eRA) { reserveAvail = null; }
      var availLedger = null;
      try { availLedger = rallyAutoSoldierAvailOf(pj, reserveAvail); } catch (eAvl) { availLedger = null; }
      var availForPick = (availLedger && availLedger.map) ? availLedger.map : ((reserveAvail && reserveAvail.applied) ? reserveAvail.map : null);
      var strongestHeroes = null;
      try { strongestHeroes = rallyStrongestHeroSetOf(pj); } catch (eSH) { strongestHeroes = null; }
      var skipOut = Array.isArray(oPick.skipped) ? oPick.skipped : null;
      function notePresetSkip(key, reason, extra) {
        if (!skipOut) return;
        var row = { presetKey: String(key || ''), reason: String(reason || '') };
        if (extra && typeof extra === 'object') {
          Object.keys(extra).forEach(function (k) { row[k] = extra[k]; });
        }
        skipOut.push(row);
      }
      var byKey = {};
      presets.forEach(function (p) {
        if (!p || typeof p !== 'object') return;
        var k0 = '';
        try { k0 = rallyPresetKeyOf(p); } catch (eK0) { k0 = ''; }
        if (k0 !== '' && !hasOwnOf(byKey, k0)) byKey[k0] = p;
      });
      function presetUsableOf(p) {
        var pkOf = '';
        try { pkOf = rallyPresetKeyOf(p); } catch (ePk) { pkOf = ''; }
        var hids = (p.heroIds || []).filter(function (x) { return String(x).trim() !== '' && String(x).trim() !== '0'; });
        if (hids.length < 3) { notePresetSkip(pkOf, 'incomplete-heroes', { heroCount: hids.length }); return null; }
        if (strongestHeroes && strongestHeroes.ids) {
          var sharedS = hids.filter(function (x) { return strongestHeroes.ids[String(x)] === true; });
          if (sharedS.length > 0) {
            notePresetSkip(pkOf, 'strongest-hero-reserved', { heroIdsMasked: sharedS.slice(0, 4).map(function (x) { return protoMaskId(x); }) });
            return null;
          }
        }
        var plan = rallySoldierPlanOf(p, availForPick);
        if (plan.sendTotal <= 0) { notePresetSkip(pkOf, 'soldiers-empty', { availTotal: plan.availTotal }); return null; }
        var heroCheck = null;
        if (oPick.skipBusy === true) {
          heroCheck = normalPresetHeroBusyOf(hids);
          if (heroCheck && heroCheck.blocked) {
            notePresetSkip(pkOf, String(heroCheck.reason || 'hero-busy'), {
              heroCheckVia: String(heroCheck.via || ''),
              heroBusyCount: heroCheck.heroBusyCount || 0,
              heroMissingCount: heroCheck.heroMissingCount || 0,
              heroUnknownCount: heroCheck.heroUnknownCount || 0
            });
            return null;
          }
        }
        // 兵种比例（默认 步:骑:弓 = 1:1:8，弓优先；不够再补其他兵种）。
        try {
          var byRatio = rallySoldierMapByRatio(availForPick || plan.availByKey, plan.sendTotal, { infantry: 1, cavalry: 1, archer: 8 }, normalPresetSoldierMapOf(p).map);
          if (byRatio && byRatio.total > 0) {
            plan.sendMap = byRatio.map;
            plan.sendTotal = byRatio.total;
            plan.ratioPlan = { want: byRatio.want, byClass: byRatio.byClass, budget: byRatio.budget };
            plan.planVia = String(plan.planVia || '') + '+ratio1:1:8';
          }
        } catch (eRatio) { warnSwallowed('51-session-preset-cap/presetUsableOf', eRatio); }
        return { preset: p, presetKey: rallyPresetKeyOf(p), heroIds: hids.slice(), plan: plan, heroCheck: heroCheck };
      }
      var orderList = [];
      for (var ai = 0; ai < allowed.length; ai++) orderList.push(String(allowed[ai]));
      if (presets.length > 0 && orderList.length > 0) {
        for (var i = 0; i < orderList.length; i++) {
          var key = orderList[i];
          if (key === '') continue;
          if (strongest && key === strongest) { notePresetSkip(key, 'strongest-preset'); continue; }
          if (used && used[key]) { notePresetSkip(key, 'used-this-round'); continue; }
          if (!hasOwnOf(byKey, key)) { notePresetSkip(key, 'not-in-cache'); continue; }
          var picked = presetUsableOf(byKey[key]);
          if (!picked) continue;
          picked.via = 'allowed';
          picked.order = i + 1;
          picked.presetOrderList = orderList.slice();
          picked.reserveInfo = reserveAvail;
          return picked;
        }
      }
      if (oPick.dynamicFill === true && typeof rallyDynamicTeamPickOf === 'function') {
        var dynPick = null;
        try {
          dynPick = rallyDynamicTeamPickOf(pj, { skipped: skipOut, reserveInfo: reserveAvail, availInfo: availLedger });
        } catch (eDynPick) {
          warnSwallowed('51-session-preset-cap/rallyPickPresetOf#dynamic', eDynPick);
          dynPick = null;
        }
        if (dynPick) return dynPick;
      }
      return null;
    }

    function rallyPresetClassProbe(win) {
      var out = { ccHas: false, rfKeys: [], rfHasKey: false, sysHas: false, cls: null, via: '' };
      if (!win || !win.cc) return out;
      var cc = win.cc;
      try { out.ccHas = !!(cc.FormationPresetData !== undefined && cc.FormationPresetData !== null); } catch (e) { out.ccHas = false; }
      if (out.ccHas) { out.cls = cc.FormationPresetData; out.via = 'cc-name'; return out; }
      try {
        out.rfKeys = sysKeysHintTop(win, 'formation_preset');
        out.rfHasKey = out.rfKeys.length > 0;
        var sysCls = sysExportOfTop(win, 'FormationPresetData', ['chunks:///_virtual/formation_preset_data.ts', 'formation_preset_data.ts', 'formation_preset_data']);
        if (sysCls) { out.cls = sysCls; out.via = 'sys-mod:formation_preset_data'; out.sysHas = true; return out; }
      } catch (eRf) { warnSwallowed('51-session-preset-cap/rallyPresetClassProbe', eRf); }
      try {
        var sys = cc.System || win.System || null;
        if (sys && typeof sys.get === 'function') {
          var sHit = sys.get('FormationPresetData');
          out.sysHas = !!sHit;
          if (sHit) { out.cls = sHit.FormationPresetData || sHit; out.via = 'system'; return out; }
        }
      } catch (e5) { warnSwallowed('51-session-preset-cap/rallyPresetClassProbe', e5); }
      return out;
    }

    function rallyPresetCfgReadyNow() {
      try {
        var win = logicWinOf();
        if (!win || !win.cc) return false;
        var cu = null;
        try { if (win.cc.ConfigUtils) cu = win.cc.ConfigUtils; } catch (e0) { cu = null; }
        if (!cu) {
          try { cu = sysExportOfTop(win, 'ConfigUtils', ['chunks:///_virtual/config_utils2.ts', 'config_utils2.ts', 'config_utils']); } catch (e1) { cu = null; }
        }
        if (!cu || typeof cu.GetCfgRawList !== 'function') return false;
        var key = 'CfgPresetQueueUnlock';
        try {
          var cn = win.cc.CfgName || null;
          if (cn && cn.PresetQueueUnlock !== undefined && cn.PresetQueueUnlock !== null) key = String(cn.PresetQueueUnlock);
        } catch (e2) { warnSwallowed('51-session-preset-cap/rallyPresetCfgReadyNow', e2); }
        var rows = cu.GetCfgRawList(key);
        return Array.isArray(rows) && rows.length > 0;
      } catch (e3) { return false; }
    }
    var _presetRequeryAt = 0;
    var _presetRequeryCount = 0;
    function rallyPresetRequeryData() {
      var now = Date.now();
      if (now - _presetRequeryAt < 15000) return false;
      if (_presetRequeryCount >= 3) return false;
      _presetRequeryAt = now;
      _presetRequeryCount++;
      try {
        var win = logicWinOf();
        var cls = sysExportOfTop(win, 'FormationPresetProxy', ['chunks:///_virtual/formation_preset_proxy.ts', 'formation_preset_proxy.ts', 'formation_preset_proxy']);
        if (!cls) return false;
        var proxy = null;
        try { if (cls.Ins) proxy = cls.Ins; } catch (e1) { proxy = null; }
        if (!proxy) { try { proxy = cls._instance || null; } catch (e2) { proxy = null; } }
        if (!proxy) { try { proxy = cls.instance || null; } catch (e3) { proxy = null; } }
        if (proxy && typeof proxy.CgArmyPreprogrammedInfo === 'function') {
          proxy.CgArmyPreprogrammedInfo();
          return true;
        }
      } catch (e) { warnSwallowed('51-session-preset-cap/rallyPresetRequeryData', e); }
      return false;
    }

    function rallyPresetInsOf(cls) {
      if (!cls) return null;
      function _isRealIns(o) {
        if (!o || typeof o !== 'object') return false;
        if (o === cls) return false;
        try {
          if (typeof o.getPresetDataByID === 'function' && typeof o.getGroupData === 'function') return true;
          var gd = o._groupData;
          if (isMapLike(gd)) return true;
        } catch (eR) { return false; }
        return false;
      }
      var _cands = [];
      var _candVias = [];
      try { if (cls._instance) { _cands.push(cls._instance); _candVias.push('_instance'); } } catch (e2) { }
      try { if (cls.instance) { _cands.push(cls.instance); _candVias.push('instance'); } } catch (e3) { }
      try { if (cls.Instance) { _cands.push(cls.Instance); _candVias.push('Instance'); } } catch (e4) { }
      if (_cands.length === 0 && rallyPresetCfgReadyNow()) {
        try { if (cls.Ins) { _cands.push(cls.Ins); _candVias.push('Ins'); } } catch (eIns) { }
      }
      for (var _ci = 0; _ci < _cands.length; _ci++) {
        if (_isRealIns(_cands[_ci])) {
          rallyPresetInsOf._insVia = _candVias[_ci] || '';
          rallyPresetEnsureInit(_cands[_ci]);
          return _cands[_ci];
        }
      }
      if (rallyPresetCfgReadyNow()) {
        try {
          var _forced = cls.Ins;
          if (_forced && _isRealIns(_forced)) { rallyPresetInsOf._insVia = 'Ins-getter'; rallyPresetEnsureInit(_forced); return _forced; }
        } catch (eF) { warnSwallowed('51-session-preset-cap/rallyPresetInsOf', eF); }
      }
      rallyPresetInsOf._insVia = '';
      return null;
    }
    function rallyPresetReadyFlagsOf(ins) {
      var out = { groupReady: false, serverReady: false, groupCount: 0, itemCount: 0 };
      if (!ins || typeof ins !== 'object') return out;
      try {
        var gd = ins._groupData !== undefined ? ins._groupData : ins.groupData;
        var groups = [];
        if (isMapLike(gd)) { try { gd.forEach(function (v) { groups.push(v); }); } catch (e0) { } }
        else if (gd && typeof gd === 'object') Object.keys(gd).forEach(function (k) { groups.push(gd[k]); });
        out.groupCount = groups.length;
        out.groupReady = groups.length > 0;
        var items = 0;
        groups.forEach(function (grp) {
          if (!grp || typeof grp !== 'object') return;
          var im = null;
          try { im = grp.groupData || grp._groupData || null; } catch (e1) { im = null; }
          if (isMapLike(im)) items += mapSizeOf(im);
          else if (im && typeof im === 'object') items += Object.keys(im).length;
        });
        out.itemCount = items;
        out.serverReady = out.groupReady && items > 0;
      } catch (e2) { out.serverReady = false; }
      return out;
    }
    var _presetInitRetryAt = 0;
    var _presetInitLastErr = '';
    var _presetInitLastOk = false;
    function rallyPresetEnsureInit(ins) {
      if (!ins) return false;
      try {
        var gd = ins._groupData !== undefined ? ins._groupData : ins.groupData;
        if (isMapLike(gd) && mapSizeOf(gd) > 0) return false;
      } catch (e0) { warnSwallowed('51-session-preset-cap/rallyPresetEnsureInit', e0); }
      if (!rallyPresetCfgReadyNow()) { _presetInitLastErr = 'config-not-ready'; return false; }
      var now = Date.now();
      if (now - _presetInitRetryAt < 3000) return false;
      _presetInitRetryAt = now;
      try {
        if (typeof ins.init === 'function') {
          ins.init();
          var gd2 = ins._groupData !== undefined ? ins._groupData : ins.groupData;
          _presetInitLastOk = !!(isMapLike(gd2) && mapSizeOf(gd2) > 0);
          _presetInitLastErr = _presetInitLastOk ? '' : 'empty-after-init';
          if (_presetInitLastOk) rallyPresetRequeryData();
          return true;
        }
      } catch (e1) {
        _presetInitLastOk = false;
        _presetInitLastErr = truncText(errMsgOf(e1), 120);
      }
      return false;
    }

    function rallyPresetDataOf() {
      var win = logicWinOf();
      if (!win || !win.cc) return null;
      var probe = rallyPresetClassProbe(win);
      if (probe.cls) {
        var ins = rallyPresetInsOf(probe.cls);
        if (ins) return ins;
      }
      var names = ['FormationPresetData', 'formation_preset_data'];
      for (var i = 0; i < names.length; i++) {
        var exp = protoExport(win, names[i]);
        if (exp.found && exp.value) {
          var v = exp.value;
          try { if (v._instance) return v._instance; } catch (eI1) { }
          if (rallyPresetCfgReadyNow()) {
            try { if (v.Ins) return v.Ins; } catch (e) { }
          }
          try { if (v.instance) return v.instance; } catch (e2) { }
          if (v && typeof v !== 'function' && (v._groupData !== undefined || v.groupData !== undefined || typeof v.getPresetDataByID === 'function')) return v;
        }
      }
      try {
        if (rallyPresetCfgReadyNow() && win.cc.FormationPresetData && win.cc.FormationPresetData.Ins) return win.cc.FormationPresetData.Ins;
      } catch (e3) { }
      return null;
    }

    function rallyPresetProbeLog(reason, presetData, presets) {
      try {
        var _rf = rallyPresetReadyFlagsOf(presetData);
        if (_rf.groupReady && !_rf.serverReady) rallyPresetRequeryData();
      } catch (eP) { warnSwallowed('51-session-preset-cap/rallyPresetProbeLog', eP); }
      void reason; void presets;
    }

    // ---- 游戏内加星/关注（只读）----
    // 两个来源：① 实时 massDatas[].collectTime>0 的 attacker.roleId（游戏里点过加星）；
    // ② 游戏本地 Storage 的 alliance_war_collect<roleId>（值为非 0 即加星）。
    // 没有任何白名单（byNick/whitelist 全部移除，只留 roleId）。
    var FOLLOW_STAR_KEY_PREFIX = 'alliance_war_collect';
    function followStarFlagOn(v) {
      if (v === null || v === undefined) return false;
      var s = String(v).trim();
      if (s === '') return false;
      if (s === '0' || /^false$/i.test(s) || /^null$/i.test(s) || /^undefined$/i.test(s)) return false;
      return true;
    }
    function followStarOwnRoleIdTop() {
      var rid = '';
      try { rid = runtime.currentProfileId ? String(runtime.currentProfileId).trim() : ''; } catch (e0) { rid = ''; }
      if (rid === '') { try { rid = runtime.lastConfirmedProfileId ? String(runtime.lastConfirmedProfileId).trim() : ''; } catch (e1) { rid = ''; } }
      return /^\d{5,20}$/.test(rid) ? rid : '';
    }
    // 游戏 Storage 实际键：<自己的 roleId>_alliance_war_collect<被加星 roleId>（pf_storage.getKeyWithRoleId）；
    // 同时兼容无前缀的 alliance_war_collect<被加星 roleId>。返回被加星的 roleId，匹配不上返回 ''。
    function followStarRoleIdFromKey(k) {
      var key = String(k || '');
      var prefix = FOLLOW_STAR_KEY_PREFIX;
      var at = key.indexOf(prefix);
      if (at < 0) return '';
      var head = key.slice(0, at);
      if (head !== '') {
        var hm = /^(\d{5,20})_$/.exec(head);
        if (!hm) return '';
        var own = followStarOwnRoleIdTop();
        if (own !== '' && hm[1] !== own) return '';
      }
      var tail = key.slice(at + prefix.length);
      if (!/^\d{5,20}$/.test(tail)) return '';
      return tail;
    }
    function rallyFollowNameMapFromProxy(proxy) {
      var out = {};
      try {
        var list = proxy && Array.isArray(proxy.massDatas) ? proxy.massDatas : [];
        list.forEach(function (md) {
          try {
            var ri = md && md.rallyInfo && typeof md.rallyInfo === 'object' ? md.rallyInfo : {};
            var att = ri.attacker && typeof ri.attacker === 'object' ? ri.attacker : {};
            var rid = (att.roleId !== undefined && att.roleId !== null) ? String(att.roleId.valueOf ? att.roleId.valueOf() : att.roleId) : '';
            if (rid === '') return;
            var nm = String(att.name || att.roleName || att.nickName || '').trim();
            if (nm !== '') out[rid] = nm;
          } catch (e) { warnSwallowed('51-session-preset-cap/rallyFollowNameMapFromProxy', e); }
        });
      } catch (e2) { warnSwallowed('51-session-preset-cap/rallyFollowNameMapFromProxy', e2); }
      return out;
    }
    function rallyFollowAllianceNameMapOf() {
      var out = {};
      function ridOf(v) {
        if (v === null || v === undefined) return '';
        try { return String(typeof v === 'object' && typeof v.valueOf === 'function' ? v.valueOf() : v).trim(); } catch (e0) { return ''; }
      }
      function addItem(it) {
        if (!it || typeof it !== 'object') return;
        var rid = ridOf(safeFieldOf(it, 'roleId') || safeFieldOf(it, 'RoleId') || safeFieldOf(it, 'id'));
        var nm = String(safeFieldOf(it, 'name') || safeFieldOf(it, 'roleName') || safeFieldOf(it, 'nickName') || '').trim();
        if (rid !== '' && nm !== '') out[rid] = nm;
      }
      try {
        var win = logicWinOf();
        var cc = (typeof antiqueCc === 'function') ? antiqueCc() : (win && win.cc ? win.cc : null);
        var ad = null;
        try { if (cc && cc.AllianceData) ad = cc.AllianceData; } catch (e1) { ad = null; }
        if (!ad && win) {
          try { ad = sysExportOfTop(win, 'AllianceData', ['chunks:///_virtual/alliance_data.ts', 'alliance_data.ts', 'alliance_data']); } catch (e2) { ad = null; }
        }
        if (!ad) return out;
        var data = null;
        try { data = ad.data || ad.Data || ad; } catch (e3) { data = null; }
        var md = null;
        try { md = data && (data.MemberData || data.memberData) ? (data.MemberData || data.memberData) : null; } catch (e4) { md = null; }
        if (!md) return out;
        var list = null;
        try { list = md.memberItemDataList || null; } catch (e5) { list = null; }
        if (list && typeof list.forEach === 'function') {
          try { list.forEach(addItem); } catch (e6) { }
        } else if (list && typeof list.length === 'number') {
          for (var i = 0; i < list.length; i++) addItem(list[i]);
        }
        if (Object.keys(out).length === 0) {
          var map = null;
          try { map = md.memberItemDataMap || md.map || null; } catch (e7) { map = null; }
          if (map && typeof map.forEach === 'function') map.forEach(function (it) { addItem(it); });
        }
      } catch (eAll) { warnSwallowed('51-session-preset-cap/addItem', eAll); }
      return out;
    }

    // roleId→用户名缓存（跨 tick 累积；也写进 rally 本地缓存 cache.followNames 供下次会话用）。
    function rallyFollowNameCacheOf(proxy) {
      var out = {};
      try {
        var prev = runtime.rallyFollowNames && typeof runtime.rallyFollowNames === 'object' ? runtime.rallyFollowNames : {};
        Object.keys(prev).forEach(function (k) { if (String(prev[k] || '').trim() !== '') out[k] = String(prev[k]); });
      } catch (e0) { warnSwallowed('51-session-preset-cap/rallyFollowNameCacheOf', e0); }
      try {
        var cache = rallyCacheLoad();
        var cf = (cache && cache.followNames && typeof cache.followNames === 'object') ? cache.followNames : null;
        if (cf) Object.keys(cf).forEach(function (k) { if ((!out[k] || out[k] === '') && String(cf[k] || '').trim() !== '') out[k] = String(cf[k]); });
      } catch (e1) { warnSwallowed('51-session-preset-cap/rallyFollowNameCacheOf', e1); }
      try {
        var allyNames = rallyFollowAllianceNameMapOf();
        Object.keys(allyNames).forEach(function (k) { if (String(allyNames[k] || '').trim() !== '') out[k] = allyNames[k]; });
      } catch (eAllyN) { warnSwallowed('51-session-preset-cap/rallyFollowNameCacheOf', eAllyN); }
      try {
        var live = rallyFollowNameMapFromProxy(proxy);
        Object.keys(live).forEach(function (k) { out[k] = live[k]; });
      } catch (e2) { warnSwallowed('51-session-preset-cap/rallyFollowNameCacheOf', e2); }
      try { runtime.rallyFollowNames = out; } catch (e3) { }
      return out;
    }
    function rallyFollowStarRoleIdsFromStorage(extraIds) {
      var out = [];
      var seen = {};
      function add(rid) {
        var s = String(rid === null || rid === undefined ? '' : rid).trim();
        if (s === '' || seen[s]) return;
        seen[s] = true;
        out.push(s);
      }
      var ls = null;
      try {
        var win = logicWinOf();
        if (win && win.localStorage && typeof win.localStorage.getItem === 'function') ls = win.localStorage;
      } catch (e0) { ls = null; }
      if (!ls) { try { if (window.localStorage && typeof window.localStorage.getItem === 'function') ls = window.localStorage; } catch (e1) { ls = null; } }
      if (!ls) return out;
      // ① 全量枚举（localStorage 支持 length/key 时）
      try {
        var n = 0;
        try { n = Number(ls.length) || 0; } catch (e2) { n = 0; }
        for (var i = 0; i < n; i++) {
          var k = '';
          try { k = (typeof ls.key === 'function') ? String(ls.key(i) || '') : ''; } catch (e3) { k = ''; }
          var ridFromKey = followStarRoleIdFromKey(k);
          if (ridFromKey === '') continue;
          var v = null;
          try { v = ls.getItem(k); } catch (e4) { v = null; }
          if (!followStarFlagOn(v)) continue;
          add(ridFromKey);
        }
      } catch (e5) { warnSwallowed('51-session-preset-cap/rallyFollowStarRoleIdsFromStorage', e5); }
      // ② 已知 roleId 逐个探测（拿不到枚举能力时也能读到）
      var probeIds = [];
      try {
        var names = runtime.rallyFollowNames && typeof runtime.rallyFollowNames === 'object' ? runtime.rallyFollowNames : {};
        probeIds = probeIds.concat(Object.keys(names));
      } catch (e6) { warnSwallowed('51-session-preset-cap/rallyFollowStarRoleIdsFromStorage', e6); }
      try {
        (extraIds || []).forEach(function (x) { probeIds.push(String(x)); });
      } catch (e7) { }
      var ownId = followStarOwnRoleIdTop();
      probeIds.forEach(function (rid) {
        try {
          var rawKey = FOLLOW_STAR_KEY_PREFIX + String(rid);
          var probeKeys = [rawKey];
          if (ownId !== '') probeKeys.push(ownId + '_' + rawKey);
          for (var pi = 0; pi < probeKeys.length; pi++) {
            var v2 = ls.getItem(probeKeys[pi]);
            if (followStarFlagOn(v2)) { add(rid); break; }
          }
        } catch (e8) { warnSwallowed('51-session-preset-cap/add', e8); }
      });
      return out.slice(0, 200);
    }

    function rallyFollowRoleIdsFromProxy(proxy) {
      var out = [];
      var seen = {};
      try {
        var list = proxy && Array.isArray(proxy.massDatas) ? proxy.massDatas : [];
        list.forEach(function (md) {
          try {
            var ct = protoNum(md.collectTime);
            if (ct === null || ct <= 0) return;
            var ri = md.rallyInfo && typeof md.rallyInfo === 'object' ? md.rallyInfo : {};
            var att = ri.attacker && typeof ri.attacker === 'object' ? ri.attacker : {};
            var rid = (att.roleId !== undefined && att.roleId !== null) ? String(att.roleId.valueOf ? att.roleId.valueOf() : att.roleId) : '';
            if (rid === '' || seen[rid]) return;
            seen[rid] = true;
            out.push(rid);
          } catch (e) { warnSwallowed('51-session-preset-cap/rallyFollowRoleIdsFromProxy', e); }
        });
      } catch (e2) { return out; }
      return out.slice(0, 200);
    }

    function rallyCacheRefresh(reason) {
      if (runtime.locked) {
        Logger.warn('rally/cache-refresh', 'cache refresh: locked', { reason: String(reason || '') });
        return null;
      }
      var proxy = null;
      try { proxy = protoProxy(); } catch (e) { proxy = null; }
      // 每次刷新（含登录解锁 login-unlock）按当前同盟成员名单清理加星键：
      // 已不在本盟的加星条目删掉，名单读不到时一条都不动。
      try { rallyFollowStarCleanupForAlliance(String(reason || 'cache-refresh')); } catch (eFsc) { }
      var presetData = null;
      try { presetData = rallyPresetDataOf(); } catch (e2) { presetData = null; }
      var presets = rallyPresetListFromData(presetData);
      var follows = rallyFollowRoleIdsFromProxy(proxy);
      if ((presets.length === 0 || !proxy) && !rallyCacheRefresh._importRetried) {
        rallyCacheRefresh._importRetried = true;
        try {
          var _winR = logicWinOf();
          var _p1 = sysImportExportTop(_winR, 'FormationPresetData', ['chunks:///_virtual/formation_preset_data.ts', 'formation_preset_data.ts']);
          var _p2 = sysImportExportTop(_winR, 'AllianceWarProxy', ['chunks:///_virtual/alliance_war_proxy.ts', 'alliance_war_proxy.ts']);
          var _both = (_p1 && _p2) ? Promise.all([_p1, _p2]) : null;
          if (_both && typeof _both.then === 'function') {
            _both.then(function () {
              try { rallyCacheRefresh((reason || 'manual') + '-import-retry'); } catch (eReR) { }
            }).catch(function (eRej) { warnSwallowed('51-session-preset-cap/diag-import', eRej); });
          }
        } catch (eImpR2) { warnSwallowed('51-session-preset-cap/rallyCacheRefresh', eImpR2); }
        Scheduler.after({ id: 'rally.cache-import-retry', level: 'B', scenario: 'maintenance', delayMs: 30000, run: function () { rallyCacheRefresh._importRetried = false; } });
      }
      var prev = null;
      try { prev = rallyCacheLoad(); } catch (e3) { prev = null; }
      var _hasNewPresets = presets.length > 0;
      var _hasNewFollows = follows.length > 0;
      var nextPresets = _hasNewPresets ? presets : (prev ? prev.presets : []);
      var nextFollows = _hasNewFollows ? follows : (prev ? prev.follows : []);
      try {
        var _profR = profile();
        if (_profR && _profR.rally && _profR.rally.protocolJoin && _hasNewPresets) {
          var _pjR = _profR.rally.protocolJoin;
          var _keysNow = {};
          nextPresets.forEach(function (p2) { _keysNow[rallyPresetKeyOf(p2)] = true; });
          if (Array.isArray(_pjR.allowedPresetKeys)) {
            _pjR.allowedPresetKeys = _pjR.allowedPresetKeys.filter(function (k) { return !!_keysNow[String(k)]; });
          }
          if (_pjR.strongestPresetKey && !_keysNow[String(_pjR.strongestPresetKey)]) _pjR.strongestPresetKey = '';
          if (!_pjR.strongestPresetKey && nextPresets.length > 0) _pjR.strongestPresetKey = rallyPresetKeyOf(nextPresets[0]);
          _profR.rally = normalizeRally(_profR.rally, _profR.rally);
        }
      } catch (eKeep) { warnSwallowed('51-session-preset-cap/rallyCacheRefresh', eKeep); }
      var cache = {
        at: (_hasNewPresets || _hasNewFollows) ? Date.now() : (prev && prev.at ? prev.at : 0),
        source: String(reason || 'manual'),
        presets: nextPresets,
        follows: nextFollows,
        // roleId→用户名（来自 massDatas.attacker 的 name/roleName/nickName），供关注卡显示用户名。
        followNames: (function () { try { return rallyFollowNameCacheOf(proxy); } catch (eFn) { return {}; } })()
      };
      rallyCacheSave(cache);
      try {
        runtime.rallyDailyOfficial = null;
        var _odReason = String(reason || 'manual');
        if (typeof protoOfficialDetailRefresh === 'function') {
          protoOfficialDetailRefresh('cache-refresh:' + _odReason);
        }
      } catch (eOdR) { warnSwallowed('51-session-preset-cap/rallyCacheRefresh', eOdR); }
      try { rallyPresetProbeLog(reason || 'manual', presetData, presets); } catch (eProbe) { }
      Logger.info('rally/cache-refresh', 'local cache refreshed', {
        reason: String(reason || ''),
        cacheAt: cache.at || 0,
        armyQueueVia: (function () { try { var _q = runtime.rallyMarchQueue; return _q && _q.via !== undefined ? _q.via : null; } catch (eQv) { return null; } })(),
        armyQueueAt: (function () { try { var _q = runtime.rallyMarchQueue; return _q && _q.at !== undefined ? _q.at : null; } catch (eQa) { return null; } })(),
        massDatasLen: (function () { try { return proxy && Array.isArray(proxy.massDatas) ? proxy.massDatas.length : null; } catch (eM) { return null; } })(),
        autoRallyInfoPresent: (function () { try { return !!(proxy && proxy.autoRallyInfo); } catch (eA) { return false; } })(),
        armyQueueUsed: (function () { try { var _q = runtime.rallyMarchQueue; return _q && _q.used !== undefined ? _q.used : null; } catch (eQ) { return null; } })(),
        armyQueueMax: (function () { try { var _q2 = runtime.rallyMarchQueue; return _q2 && _q2.limit !== undefined ? _q2.limit : null; } catch (eQ2) { return null; } })(),
        presetCount: nextPresets.length,
        followCount: nextFollows.length,
        followMasked: nextFollows.slice(0, 20).map(function (x) { return protoMaskId(x); }),
        presetFound: !!presetData,
        proxyFound: !!proxy,
        keptStale: (presets.length === 0) || (follows.length === 0)
      });
      return cache;
    }

    function rallyIdOptions() {
      var heroMap = {};
      var heroIds = [];
      var heroPower = {};
      function addHero(hid, pw) {
        var id = String(hid === null || hid === undefined ? '' : hid).trim();
        if (id === '' || id === '0' || heroMap[id]) return;
        heroMap[id] = true;
        heroIds.push(id);
        if (pw !== null && pw !== undefined && isFinite(pw)) heroPower[id] = pw;
      }
      try {
        var byProd = protoProxy();
        var team = protoTeamHeroEntries(byProd);
        (team.heroIds || []).forEach(function (hid) {
          var pw = protoHeroPowerOf(null, hid);
          addHero(hid, pw ? pw.value : null);
        });
      } catch (e1) { warnSwallowed('51-session-preset-cap/rallyIdOptions', e1); }
      try {
        var cache = rallyCacheLoad();
        (cache.presets || []).forEach(function (pr) {
          ((pr && pr.heroIds) || []).forEach(function (hid) {
            var pw = protoHeroPowerOf(null, hid);
            addHero(hid, pw ? pw.value : null);
          });
        });
      } catch (e2) { warnSwallowed('51-session-preset-cap/rallyIdOptions', e2); }
      var follows = [];
      var seenF = {};
      try {
        var starIds = rallyFollowStarRoleIdsFromStorage([]);
        (starIds || []).forEach(function (rid) {
          var s = String(rid || '').trim();
          if (s === '' || seenF[s]) return;
          seenF[s] = true;
          follows.push(s);
        });
      } catch (e4) { warnSwallowed('51-session-preset-cap/rallyIdOptions', e4); }
      try {
        var px = protoProxy();
        var liveF = rallyFollowRoleIdsFromProxy(px);
        (liveF || []).forEach(function (rid) {
          var s2 = String(rid || '').trim();
          if (s2 === '' || seenF[s2]) return;
          seenF[s2] = true;
          follows.push(s2);
        });
      } catch (e6) { warnSwallowed('51-session-preset-cap/rallyIdOptions', e6); }
      Logger.info('rally/id-options', 'rally id options refreshed', {
        heroCount: heroIds.length,
        heroMasked: heroIds.slice(0, 20).map(function (x) { return protoMaskId(x); }),
        followCount: follows.length,
        followMasked: follows.slice(0, 20).map(function (x) { return protoMaskId(x); })
      });
      return { heroIds: heroIds, heroPower: heroPower, follows: follows };
    }

    function rallyAutoFilterOf(rcfg) {
      var marchSec = null;
      try { marchSec = rallyMarchSecOf(); } catch (e) { marchSec = null; }
      var autoMin = (marchSec !== null && isFinite(marchSec)) ? marchSec + 5 : null;
      rallyAutoFilterOf._marchTimeUnknown = (autoMin === null);
      rallyAutoFilterOf._marchSecVia = _marchSecLastVia || 'none';
      return { autoMinRemainSec: autoMin, autoMaxRemainSec: null, autoMinBonusPercent: null, marchSec: marchSec, marchTimeUnknown: (autoMin === null), marchSecVia: _marchSecLastVia || 'none' };
    }

    var _marchSecLastVia = 'none';
    function rallyMarchSecOf() {
      _marchSecLastVia = 'none';
      try {
        var px = protoProxy();
        var list = px && Array.isArray(px.massDatas) ? px.massDatas : [];
        for (var i = 0; i < list.length; i++) {
          var md = list[i];
          if (!md || typeof md !== 'object') continue;
          try {
            if (typeof md.getMarchTime === 'function') {
              var mt = protoNum(md.getMarchTime());
              if (mt !== null && isFinite(mt) && mt >= 0) { _marchSecLastVia = 'getMarchTime'; return mt; }
            }
          } catch (e0) { warnSwallowed('51-session-preset-cap/rallyMarchSecOf', e0); }
          try {
            var mf = protoNum(md.marchTime);
            if (mf !== null && isFinite(mf) && mf >= 0) { _marchSecLastVia = 'marchTime'; return mf; }
          } catch (e1) { warnSwallowed('51-session-preset-cap/rallyMarchSecOf', e1); }
        }
      } catch (e) { warnSwallowed('51-session-preset-cap/rallyMarchSecOf', e); }
      _marchSecLastVia = 'march-time-unknown';
      return null;
    }

    function joinTooFarAwayOf(md) {
      try {
        var ctxJ = FrameDiscovery.getLogicCtx();
        var ccJ = ctxJ && ctxJ.cc ? ctxJ.cc : null;
        var utils = null;
        try { if (ccJ && ccJ.MapUtils && typeof ccJ.MapUtils.gridPosToWorldPos === 'function') utils = ccJ.MapUtils; } catch (e0) { utils = null; }
        if (!utils) {
          try {
            var mu = sysExportOfTop(logicWinOf(), 'MapUtils', ['chunks:///_virtual/MapUtils.ts', 'map_utils.ts', 'MapUtils']);
            if (mu && typeof mu.gridPosToWorldPos === 'function') utils = mu;
          } catch (e1) { warnSwallowed('51-session-preset-cap/joinTooFarAwayOf', e1); }
        }
        if (!utils) return null;
        var cd = null;
        try { cd = (ccJ && ccJ.CommonData && ccJ.CommonData.instance) ? ccJ.CommonData.instance : null; } catch (e2) { cd = null; }
        if (!cd) return null;
        var sx = protoNum(cd.mapGridX);
        var sy = protoNum(cd.mapGridY);
        if (sx === null || sy === null) return null;
        var ri = (md && md.rallyInfo && typeof md.rallyInfo === 'object') ? md.rallyInfo : {};
        var nt = (md && md.nodeType !== undefined && md.nodeType !== null) ? String(md.nodeType) : '';
        var tgt = /TACTICAL/i.test(nt) ? ri.attacker : ri.defender;
        if (!tgt || typeof tgt !== 'object') return null;
        var tx = protoNum(tgt.x);
        var ty = protoNum(tgt.y);
        if (tx === null || ty === null) return null;
        var a = null;
        var b = null;
        try { a = utils.gridPosToWorldPos(sx, sy); } catch (e3) { a = null; }
        try { b = utils.gridPosToWorldPos(tx, ty); } catch (e4) { b = null; }
        if (!a || !b) return null;
        var dx = (protoNum(b.x) || 0) - (protoNum(a.x) || 0);
        var dz = (protoNum(b.z) !== null ? protoNum(b.z) : protoNum(b.y)) || 0;
        var dz0 = (protoNum(a.z) !== null ? protoNum(a.z) : protoNum(a.y)) || 0;
        var dzr = dz - dz0;
        var dist = Math.sqrt(dx * dx + dzr * dzr);
        return { tooFar: dist >= 100, distance: Math.round(dist * 100) / 100 };
      } catch (e5) { return null; }
    }

    function rallyEffectiveFilterOf(rcfg) {
      var auto = rallyAutoFilterOf(rcfg);
      var ov = (rcfg && rcfg.manualOverride && typeof rcfg.manualOverride === 'object') ? rcfg.manualOverride : {};
      var minRemain = ov.minRemainSec ? ((typeof rcfg.minRemainSec === 'number' && isFinite(rcfg.minRemainSec)) ? rcfg.minRemainSec : auto.autoMinRemainSec) : auto.autoMinRemainSec;
      var maxRemain = ov.maxRemainSec ? ((typeof rcfg.maxRemainSec === 'number' && isFinite(rcfg.maxRemainSec)) ? rcfg.maxRemainSec : null) : null;
      var minBonus = ov.minBonusPercent ? ((typeof rcfg.minBonusPercent === 'number' && isFinite(rcfg.minBonusPercent)) ? rcfg.minBonusPercent : null) : null;
      return { minRemainSec: minRemain, maxRemainSec: maxRemain, minBonusPercent: minBonus, auto: auto, manualOverride: ov };
    }

    function protoUidOf(md) {
      try {
        if (!md || typeof md !== 'object') return '';
        var u = md.uid;
        if (u === null || u === undefined) return '';
        return String(typeof u === 'object' && typeof u.valueOf === 'function' ? u.valueOf() : u);
      } catch (e) { return ''; }
    }

    function rallyJoinableLvBuOf(md, targetTypesOpt) {
      if (!md || typeof md !== 'object') return false;
      try {
        var tt = (targetTypesOpt === undefined || targetTypesOpt === null)
          ? protoEffectiveTargetTypesNow(null)
          : targetTypesOpt;
        if (!tt || tt.length === 0) return false;
        var jt = protoJoinTargetOf(md, tt);
        if (!jt || !jt.match) return false;
      } catch (e0) { return false; }
      try {
        if (md.selfJoin === true) return false;
      } catch (e1) { }
      var canJoin = false;
      try {
        canJoin = !!protoCanJoin(md);
      } catch (e2) { canJoin = false; }
      if (!canJoin) return false;
      try {
        var ri = md.rallyInfo && typeof md.rallyInfo === 'object' ? md.rallyInfo : {};
        var arr = Array.isArray(ri.rallyArmy) ? ri.rallyArmy : [];
        var maxNum = protoNum(ri.maxRallyNum);
        if (maxNum !== null && arr.length >= maxNum) return false;
      } catch (e3) { warnSwallowed('51-session-preset-cap/rallyJoinableLvBuOf', e3); }
      try {
        var uidKey = protoUidOf(md);
        if (uidKey !== '' && runtime.rallyProtoSeen && runtime.rallyProtoSeen[uidKey]) return false;
        if (uidKey !== '' && runtime.rallyProtoRetryAt) {
          var ra = runtime.rallyProtoRetryAt[uidKey] || 0;
          if (ra > Date.now()) return false;
        }
      } catch (e4) { warnSwallowed('51-session-preset-cap/rallyJoinableLvBuOf', e4); }
      return true;
    }

    var _rallyAutoPollBusy = false;
    function rallyAutoPollMsOf() {
      if (_rallyAutoPollBusy) return 3000;
      _rallyAutoPollBusy = true;
      try {
        var proxy = protoProxy();
        var list = proxy && Array.isArray(proxy.massDatas) ? proxy.massDatas : [];
        var hasJoinable = false;
        var nearest = null;
        var cands = [];
        try { cands = protoCandidatesCached(proxy, null) || []; } catch (eCands) { cands = []; }
        var nowMs = Date.now();
        for (var ci = 0; ci < cands.length; ci++) {
          var c = cands[ci];
          if (!c || !c.uid) continue;
          if (c.selfJoin) continue;
          if (c.slotsFull) continue;
          if (runtime.rallyProtoSeen && runtime.rallyProtoSeen[String(c.uid)]) continue;
          var raAt = (runtime.rallyProtoRetryAt && runtime.rallyProtoRetryAt[String(c.uid)]) || 0;
          if (raAt > nowMs) continue;
          hasJoinable = true;
          break;
        }
        for (var i = 0; i < list.length; i++) {
          var r = protoRemainSecOf(list[i]);
          if (r === null || !isFinite(r)) continue;
          if (nearest === null || r < nearest) nearest = r;
        }
        if (hasJoinable) return 500;
        if (nearest !== null) {
          if (nearest < 30) return 400;
          if (nearest <= 120) return 800;
          return 2000;
        }
        return 3000;
      } catch (e) { warnSwallowed('51-session-preset-cap/rallyAutoPollMsOf', e); } finally { _rallyAutoPollBusy = false; }
      return 3000;
    }

    function rallyEffectivePollMsOf(rcfg) {
      var ov = (rcfg && rcfg.manualOverride && typeof rcfg.manualOverride === 'object') ? rcfg.manualOverride : {};
      if (ov.pollMs && typeof rcfg.pollMs === 'number' && isFinite(rcfg.pollMs)) {
        var v = Math.round(rcfg.pollMs);
        return v < 300 ? 300 : (v > 60000 ? 60000 : v);
      }
      return rallyAutoPollMsOf();
    }

    function rallyFollowUnionOf(rcfg, proxy) {
      var byId = {};
      var out = [];
      function addId(src, rid) {
        var s = String(rid === null || rid === undefined ? '' : rid).trim();
        if (s === '') return;
        if (!byId[s]) { byId[s] = { roleId: s, nick: '', sources: {} }; out.push(byId[s]); }
        byId[s].sources[src] = true;
      }
      void rcfg;
      try {
        var px = proxy || protoProxy();
        var live = rallyFollowRoleIdsFromProxy(px);
        (live || []).forEach(function (rid) { addId('starLive', rid); });
      } catch (e) { warnSwallowed('51-session-preset-cap/rallyFollowUnionOf', e); }
      try {
        // 游戏内加星（本地 Storage <自己的roleId>_alliance_war_collect<被加星roleId>）
        (rallyFollowStarRoleIdsFromStorage([]) || []).forEach(function (rid) { addId('starStorage', rid); });
      } catch (eS) { warnSwallowed('51-session-preset-cap/rallyFollowUnionOf', eS); }
      return { byId: byId, byNick: {}, list: out, count: out.length };
    }

    function intPropertyOf(name) {
      try {
        var sg = protoSg();
        if (sg && sg.PsIntProperty && sg.PsIntProperty[name] !== undefined && sg.PsIntProperty[name] !== null) {
          var n = protoNum(sg.PsIntProperty[name]);
          if (n !== null) return n;
        }
      } catch (e0) { warnSwallowed('51-session-preset-cap/intPropertyOf', e0); }
      return null;
    }

    function ctorNameOf(o) {
      try { return (o && o.constructor && o.constructor.name) ? String(o.constructor.name) : ''; } catch (e) { return ''; }
    }

    var _rallyMarchQueueSig = '';
    function rallyMarchQueueOf() {
      var used = null;
      var limit = null;
      var via = '';
      var usedVia = '';
      var holderHit = '';
      var ownerCtor = '';
      var propEnum = null;
      try {
        var win = logicWinOf();
        var cc = win && win.cc ? win.cc : null;
        var holders = [];
        var names = [
          'UserTroopsData', 'user_troops_data',
          'MapArmyManager', 'map_army_manager', 'MapArmyManager.ts',
          'UserInfo', 'userInfo', 'UserData', 'PlayerInfo',
          'CommonData', 'common_data'
        ];
        names.forEach(function (nm) {
          try {
            var exp = protoExport(win, nm);
            if (exp.found && exp.value) {
              var v = exp.value;
              try { if (v.Instance) holders.push(v.Instance); } catch (e) { }
              try { if (v.instance) holders.push(v.instance); } catch (e2) { }
              try { if (v.Ins) holders.push(v.Ins); } catch (e3) { }
              try { if (v._instance) holders.push(v._instance); } catch (e3b) { }
              holders.push(v);
            }
          } catch (e4) { warnSwallowed('51-session-preset-cap/rallyMarchQueueOf', e4); }
          try { if (cc && cc[nm]) holders.push(cc[nm]); } catch (e5) { }
        });
        try {
          var slg = protoExport(win, 'SLGUIUtils');
          if (slg.found && slg.value) holders.push(slg.value);
        } catch (eSlg) { warnSwallowed('51-session-preset-cap/rallyMarchQueueOf', eSlg); }
        propEnum = intPropertyOf('MAX_ARMY_NUM');
        for (var hi = 0; hi < holders.length && (used === null || limit === null); hi++) {
          var h = holders[hi];
          if (!h || typeof h !== 'object') continue;
          var ctor = ctorNameOf(h);
          if (limit === null) {
            try {
              var mmn = protoNum(h.maxMarchNum !== undefined ? h.maxMarchNum : (h.maxMarchNumCount !== undefined ? h.maxMarchNumCount : null));
              if (mmn !== null && mmn > 0) {
                limit = mmn;
                via = 'field.maxMarchNum';
                if (!holderHit) { holderHit = 'maxMarchNum'; ownerCtor = ctor; }
              }
            } catch (eMax) { warnSwallowed('51-session-preset-cap/rallyMarchQueueOf', eMax); }
          }
          if (limit === null && propEnum !== null) {
            try {
              if (typeof h.getPropValue === 'function') {
                var lv = h.getPropValue(propEnum);
                var ln = protoNum(lv);
                if (ln !== null && ln > 0) {
                  limit = ln;
                  via = 'getPropValue(MAX_ARMY_NUM=' + propEnum + ')';
                  if (!holderHit) { holderHit = 'getPropValue'; ownerCtor = ctor; }
                }
              }
            } catch (e6) { warnSwallowed('51-session-preset-cap/rallyMarchQueueOf', e6); }
          }
          if (limit === null || used === null) {
            try {
              var qd = null;
              if (typeof h.getMarchQueueNumData === 'function') qd = h.getMarchQueueNumData();
              else if (h.marchQueueNumData && typeof h.marchQueueNumData === 'object') qd = h.marchQueueNumData;
              if (qd && typeof qd === 'object') {
                var un = protoNum(qd.unlockNum !== undefined ? qd.unlockNum : qd.unlockNumCount);
                var mx = protoNum(qd.maxNum !== undefined ? qd.maxNum : qd.maxMarchNum);
                if (limit === null && mx !== null && mx > 0) { limit = mx; via = 'SLGUIUtils.maxNum'; if (!holderHit) { holderHit = 'getMarchQueueNumData'; ownerCtor = ctor; } }
                if (used === null && un !== null && un > 0) { used = un; usedVia = 'SLGUIUtils.unlockNum'; if (!holderHit) { holderHit = 'getMarchQueueNumData'; ownerCtor = ctor; } }
              }
            } catch (eQg) { warnSwallowed('51-session-preset-cap/rallyMarchQueueOf', eQg); }
          }
          if (used === null) {
            try {
              var cmn = protoNum(h.curMarchNum !== undefined ? h.curMarchNum : null);
              if (cmn !== null && cmn >= 0) { used = cmn; usedVia = 'field.curMarchNum'; if (!holderHit) { holderHit = 'curMarchNum'; ownerCtor = ctor; } }
            } catch (eCur) { warnSwallowed('51-session-preset-cap/rallyMarchQueueOf', eCur); }
          }
          if (used === null) {
            try {
              var ad = h.armyDatas !== undefined ? h.armyDatas : h._armyDatas;
              var _adKey = h.armyDatas !== undefined ? 'armyDatas' : '_armyDatas';
              if (isMapLike(ad)) { used = mapSizeOf(ad); usedVia = _adKey + ':map-count'; }
              else if (Array.isArray(ad)) { used = ad.length; usedVia = _adKey + ':array-len'; }
              else if (ad && typeof ad === 'object') { used = Object.keys(ad).length; usedVia = _adKey + ':object-count'; }
              if (used !== null && !holderHit) { holderHit = _adKey; ownerCtor = ctor; }
            } catch (e8) { warnSwallowed('51-session-preset-cap/rallyMarchQueueOf', e8); }
          }
          if (used === null) {
            try {
              var cnt = h.armyCount !== undefined ? h.armyCount : (h.curArmyNum !== undefined ? h.curArmyNum : h.currentArmyNum);
              var _cntKey = h.armyCount !== undefined ? 'armyCount' : (h.curArmyNum !== undefined ? 'curArmyNum' : 'currentArmyNum');
              var cn = protoNum(cnt);
              if (cn !== null && cn >= 0) { used = cn; usedVia = _cntKey + ':field'; if (!holderHit) { holderHit = _cntKey; ownerCtor = ctor; } }
            } catch (e9) { warnSwallowed('51-session-preset-cap/rallyMarchQueueOf', e9); }
          }
        }
      } catch (e10) { warnSwallowed('51-session-preset-cap/rallyMarchQueueOf', e10); }
      // 己方吕布集结是独立集结，不占系统行军队列：队列读数保持原始 used/limit。
      var usedEff = used;
      var remain = (usedEff !== null && limit !== null) ? Math.max(0, limit - usedEff) : null;
      runtime.rallyMarchQueue = { used: usedEff, limit: limit, remain: remain, rawUsed: used, localOwnHold: 0, via: via, at: Date.now(), usedVia: usedVia, holderHit: holderHit, ownerCtor: ownerCtor, propEnum: propEnum };
      // 只在值变化时输出（同 rally/scan 的 scanSig）：每 5s 打印同一份 used/limit 只会淹没真正的变化。
      var mqSig = [used, limit, remain, via, usedVia, holderHit, ownerCtor].join('/');
      if (mqSig !== _rallyMarchQueueSig) {
        _rallyMarchQueueSig = mqSig;
        Logger.info('rally/march-queue', 'rally march queue read', { used: used, limit: limit, remain: remain, via: via, usedVia: usedVia, holderHit: holderHit, ownerCtor: ownerCtor, propEnum: propEnum, changed: true });
      }
      return runtime.rallyMarchQueue;
    }

    function rallyMaxJoinTeamsSystemOf() {
      var q = null;
      try { q = rallyMarchQueueOf(); } catch (e0) { q = null; }
      var limit = (q && q.limit !== null && q.limit !== undefined && isFinite(q.limit)) ? q.limit : null;
      var used = (q && q.used !== null && q.used !== undefined && isFinite(q.used)) ? q.used : null;
      var remain = (q && q.remain !== null && q.remain !== undefined && isFinite(q.remain)) ? q.remain : null;
      if (remain === null && limit !== null && used !== null) remain = Math.max(0, limit - used);
      return {
        ok: (limit !== null && used !== null),
        limit: limit,
        used: used,
        remain: remain,
        via: (q && q.via) ? String(q.via) : '',
        usedVia: (q && q.usedVia) ? String(q.usedVia) : '',
        source: 'system'
      };
    }

    var OWN_RALLY_SLOT_MAX = 1;
    var OWN_RALLY_GRACE_MS = 30000;
    var OWN_RALLY_ACTIVE_MAX_MS = 600000;
    function ownRallySlotStateOf() {
      return {
        slotMax: OWN_RALLY_SLOT_MAX,
        separate: true,
        active: _lvbuLaunchState.ownRallyActive === true,
        launchAt: _lvbuLaunchState.ownRallyLaunchAt || 0,
        seen: _lvbuLaunchState.ownRallySeen === true,
        seenAt: _lvbuLaunchState.ownRallySeenAt || 0,
        maxAgeMs: OWN_RALLY_ACTIVE_MAX_MS
      };
    }
    function rallyJoinCardOf(cardOrKind) {
      if (cardOrKind === true) return 'lvbu';
      var s = String(cardOrKind === null || cardOrKind === undefined ? '' : cardOrKind).trim().toLowerCase();
      return s === 'lvbu' ? 'lvbu' : 'normal';
    }
    function rallySystemQueueLimitNow() {
      var q = null;
      try { q = rallyMaxJoinTeamsSystemOf(); } catch (e0) { q = null; }
      if (q && typeof q.limit === 'number' && isFinite(q.limit)) return q.limit;
      var mq = runtime.rallyMarchQueue || null;
      if (mq && typeof mq.limit === 'number' && isFinite(mq.limit)) return mq.limit;
      return null;
    }
    function rallyJoinTeamLimitOf(cardOrKind, sysQueueLimit) {
      var card = rallyJoinCardOf(cardOrKind);
      var isLvbu = (card === 'lvbu');
      var lim = null;
      if (typeof sysQueueLimit === 'number' && isFinite(sysQueueLimit)) lim = sysQueueLimit;
      else if (arguments.length < 2) lim = rallySystemQueueLimitNow();
      var own = isLvbu ? OWN_RALLY_SLOT_MAX : 0;
      var _ownBusy = { busy: false, masked: [] };
      try { _ownBusy = rallyOwnHeroesBusyOf(); } catch (eOwnBusy0) { _ownBusy = { busy: false, masked: [] }; }
      return {
        joinCard: card,
        joinTeamsLimit: lim,
        ownRallySlotMax: own,
        ownRallySlotSeparate: true,
        ownRallySlotAutoLaunch: !!(isLvbu && protoCfgOf(null).autoLaunchStrongest === true),
        ownRallyActive: isLvbu ? (_lvbuLaunchState.ownRallyActive === true) : false,
        ownRallyLaunchAt: isLvbu ? (_lvbuLaunchState.ownRallyLaunchAt || 0) : 0,
        ownRallyHeroesBusy: _ownBusy.busy === true,
        ownRallyHeroesBusyMasked: (_ownBusy.masked || []).slice(),
        totalTeamLimit: (lim === null) ? null : (lim + own)
      };
    }
    function rallyTeamLimitsOf(sysQueueLimit, cardOrKind) {
      var card = (cardOrKind === undefined || cardOrKind === null || cardOrKind === '') ? 'lvbu' : cardOrKind;
      return rallyJoinTeamLimitOf(card, sysQueueLimit);
    }
    function withTeamLimitFields(fields, sysQueueLimit, cardOrKind) {
      var lim = rallyTeamLimitsOf(sysQueueLimit, cardOrKind);
      if (fields && typeof fields === 'object') {
        Object.keys(lim).forEach(function (k) { fields[k] = lim[k]; });
      }
      return fields;
    }

    function protoTeamHeroEntries(proxy) {
      var out = { heroIds: [], byId: {}, source: 'none', powerField: '' };
      var info = null;
      try { info = proxy && proxy.autoRallyInfo ? proxy.autoRallyInfo : null; } catch (e) { info = null; }
      if (!info || typeof info !== 'object') return out;
      var raw = null;
      try { raw = info.heroInfo; } catch (e2) { raw = null; }
      if (raw === null || raw === undefined) return out;
      out.source = 'autoRallyInfo.heroInfo';
      var addOne = function (hid) {
        var s = String(hid === null || hid === undefined ? '' : hid).trim();
        if (s === '' || s === '0') return;
        if (out.byId[s]) return;
        out.byId[s] = true;
        out.heroIds.push(s);
      };
      if (Array.isArray(raw)) {
        raw.forEach(function (it) {
          if (typeof it === 'number' || typeof it === 'string') addOne(it);
          else if (it && typeof it === 'object') {
            var hid = (it.heroId !== undefined ? it.heroId : (it.id !== undefined ? it.id : (it.metaId !== undefined ? it.metaId : it.heroMetaId)));
            addOne(hid);
          }
        });
        return out;
      }
      if (typeof raw === 'object') {
        var mapLike = null;
        try {
          if (isMapLike(raw)) mapLike = raw;
          else if (raw.forEach && typeof raw.get === 'function') mapLike = raw;
        } catch (e3) { mapLike = null; }
        if (mapLike) {
          try {
            mapLike.forEach(function (v, k) { addOne(k); });
          } catch (e4) { }
          return out;
        }
        Object.keys(raw).forEach(function (k) {
          var v = raw[k];
          if (v && typeof v === 'object') {
            var hid2 = (v.heroId !== undefined ? v.heroId : (v.id !== undefined ? v.id : (v.metaId !== undefined ? v.metaId : k)));
            addOne(hid2);
          } else addOne(k);
        });
      }
      return out;
    }

    function protoReserveCompute(proxy, pj) {
      var cfg = pj || protoCfgOf(null);
      var _pickR = null;
      try { _pickR = rallyPickPresetOf(cfg); } catch (ePickR) { _pickR = null; }
      var team = null;
      var heroIds = [];
      var presetSoldiers = null;
      var presetPick = null;
      if (_pickR && _pickR.preset) {
        presetPick = _pickR.preset;
        heroIds = (_pickR.heroIds || []).slice();
        presetSoldiers = _pickR.preset.soldiers;
        team = { heroIds: heroIds.slice(), byId: {}, source: 'preset-cache', powerField: '' };
        heroIds.forEach(function (hid) { team.byId[hid] = true; });
      } else {
        team = protoTeamHeroEntries(proxy);
        heroIds = team.heroIds.slice();
      }
      var info = null;
      try { info = proxy && proxy.autoRallyInfo ? proxy.autoRallyInfo : null; } catch (e) { info = null; }
      var powerField = '';
      var teamRawList = [];
      try {
        var rawH = info ? info.heroInfo : null;
        if (Array.isArray(rawH)) teamRawList = rawH;
      } catch (e2) { teamRawList = []; }
      heroIds.forEach(function (hid) {
        var item = null;
        for (var ti = 0; ti < teamRawList.length; ti++) {
          var cand = teamRawList[ti];
          if (cand && typeof cand === 'object') {
            var cid = (cand.heroId !== undefined ? cand.heroId : (cand.id !== undefined ? cand.id : cand.metaId));
            if (String(cid) === hid) { item = cand; break; }
          }
        }
        var pw = protoHeroPowerOf(item, hid);
        if (pw && !powerField) powerField = pw.field;
      });
      var reserved = [];
      var strongestKey = cfg.strongestPresetKey ? String(cfg.strongestPresetKey) : '';
      var pickKey = presetPick ? (String(presetPick.groupId || '') + '|' + String(presetPick.presetId || '')) : '';
      var pickKeyNoGroup = presetPick ? String(presetPick.presetId || '') : '';
      if (strongestKey && (pickKey === strongestKey || pickKeyNoGroup === strongestKey)) {
        reserved = heroIds.slice();
      }
      var teamAfter = heroIds.filter(function (x) { return reserved.indexOf(x) === -1; });
      var basis = 'no-reserve';
      if (strongestKey !== '' && presetPick) {
        basis = (String(presetPick.groupId || '') + '|' + String(presetPick.presetId || '') === strongestKey || String(presetPick.presetId || '') === strongestKey)
          ? 'strongest-team' : 'strongest-team-excluded';
      }
      // 剩余队列补满：fillPlan 仍只做预设缓存补队规划/诊断（写日志/供界面展示）；
      // 真实发送的动态补队见 51b 的 rallyDynamicTeamPickOf（由 rallyPickPresetOf 的 dynamicFill 调用）。
      var fillInfo = null;
      try {
        if (cfg.fillRemainingSlots !== false) {
          var limFill = rallySystemQueueLimitNow();
          var usedFill = {};
          if (_pickR && _pickR.presetKey) usedFill[String(_pickR.presetKey)] = true;
          fillInfo = rallyFillPresetListOf(cfg, usedFill, limFill);
        }
      } catch (eFill0) { fillInfo = null; }
      return {
        teamHeroIds: heroIds,
        teamAfterReserve: teamAfter,
        reservedHeroIds: reserved,
        powerField: powerField,
        basis: basis,
        source: team.source,
        presetSoldiers: presetSoldiers,
        fillPlan: fillInfo
      };
    }

    function protoEnumNumOf(enumObj, name) {
      try {
        if (!enumObj) return null;
        if (enumObj[name] === undefined || enumObj[name] === null) return null;
        return protoNum(enumObj[name]);
      } catch (e0) { return null; }
    }
    function protoEnumNameOf(enumObj, num) {
      try {
        if (!enumObj || num === null || num === undefined) return '';
        var keys = Object.keys(enumObj);
        for (var i = 0; i < keys.length; i++) {
          var v = protoNum(enumObj[keys[i]]);
          if (v !== null && v === num) return String(keys[i]);
        }
      } catch (e1) { warnSwallowed('51-session-preset-cap/protoEnumNameOf', e1); }
      return '';
    }

    function protoIsLvBuMass(md) {
      var out = { isLvBu: false, via: 'none', nodeTypeNum: null, armyTypeNum: null, nodeTypeName: '', armyTypeName: '' };
      if (!md || typeof md !== 'object') { out.via = 'not-object'; return out; }
      var sg = protoSg();
      var ntRaw = safeFieldOf(md, 'nodeType');
      var ntRaw2 = safeFieldOf(md, 'battleMapNodeType');
      var atRaw = safeFieldOf(md, 'armyType');
      out.nodeTypeNum = protoNum(ntRaw);
      if (out.nodeTypeNum === null) out.nodeTypeNum = protoNum(ntRaw2);
      out.armyTypeNum = protoNum(atRaw);
      var ntStr = (ntRaw === null || ntRaw === undefined) ? '' : String(ntRaw.valueOf ? ntRaw.valueOf() : ntRaw);
      var ntStr2 = (ntRaw2 === null || ntRaw2 === undefined) ? '' : String(ntRaw2.valueOf ? ntRaw2.valueOf() : ntRaw2);
      try { out.nodeTypeName = protoEnumNameOf(sg && sg.PsMapNodeType, out.nodeTypeNum); } catch (e0) { out.nodeTypeName = ''; }
      try { out.armyTypeName = protoEnumNameOf(sg && sg.PsArmyType, out.armyTypeNum); } catch (e1) { out.armyTypeName = ''; }
      try { if (md.isLvBuRally === true) { out.isLvBu = true; out.via = 'flag:isLvBuRally'; return out; } } catch (e2) { }
      var sgAllianceBoss = protoEnumNumOf(sg && sg.PsMapNodeType, 'ALLIANCE_BOSS');
      var sgWorldBoss = protoEnumNumOf(sg && sg.PsMapNodeType, 'WORLD_BOSS');
      var worldBossNums = [];
      if (sgWorldBoss !== null) worldBossNums.push(sgWorldBoss);
      if (worldBossNums.indexOf(6) === -1) worldBossNums.push(6);
      if (String(ntStr).toUpperCase().indexOf('ALLIANCE_BOSS') !== -1 || String(ntStr2).toUpperCase().indexOf('ALLIANCE_BOSS') !== -1) {
        out.isLvBu = true; out.via = 'nodeType-name:ALLIANCE_BOSS'; return out;
      }
      if (sgAllianceBoss !== null && (out.nodeTypeNum === sgAllianceBoss)) {
        out.isLvBu = true; out.via = 'sg.PsMapNodeType.ALLIANCE_BOSS(' + sgAllianceBoss + ')'; return out;
      }
      if (out.nodeTypeNum === 31) { out.isLvBu = true; out.via = 'fallback-nodeType31'; return out; }
      if (out.nodeTypeNum !== null && worldBossNums.indexOf(out.nodeTypeNum) !== -1) {
        out.via = 'world-boss-nodeType(' + out.nodeTypeNum + ')'; return out;
      }
      var sgArmyAllianceBoss = protoEnumNumOf(sg && sg.PsArmyType, 'RALLY_ALLIANCE_BOSS');
      if (sgArmyAllianceBoss !== null && out.armyTypeNum === sgArmyAllianceBoss) {
        out.isLvBu = true; out.via = 'sg.PsArmyType.RALLY_ALLIANCE_BOSS(' + sgArmyAllianceBoss + ')'; return out;
      }
      if (out.armyTypeNum === 77) { out.isLvBu = true; out.via = 'fallback-armyType77'; return out; }
      var attackArmyTypeCamp = 19;
      try {
        if (typeof MobCampProto !== 'undefined' && MobCampProto && typeof MobCampProto._ATTACK_ARMY_TYPE_CAMP === 'number') {
          attackArmyTypeCamp = MobCampProto._ATTACK_ARMY_TYPE_CAMP;
        }
      } catch (eAtc) { warnSwallowed('51-session-preset-cap/protoIsLvBuMass', eAtc); }
      if (out.armyTypeNum !== null && (out.armyTypeNum === attackArmyTypeCamp || out.armyTypeNum === 1)) {
        out.via = 'attack-armyType(' + out.armyTypeNum + ')'; return out;
      }
      out.via = 'not-lvbu';
      return out;
    }

    function protoJoinTargetOf(md, targetTypes) {
      var list = normalizeTargetTypes(targetTypes, PROTO_JOIN_TARGET_DEFAULT);
      var out = {
        match: false, key: '', via: '',
        targetTypes: list.slice(), matchedKeys: [],
        nodeTypeNum: null, armyTypeNum: null, nodeTypeName: '', armyTypeName: ''
      };
      if (!md || typeof md !== 'object') { out.via = 'not-object'; return out; }
      if (list.length === 0) { out.via = 'no-target-type'; return out; }
      var sg = protoSg();
      var ntRaw = safeFieldOf(md, 'nodeType');
      if (ntRaw === null || ntRaw === undefined) ntRaw = safeFieldOf(md, 'battleMapNodeType');
      var atRaw = safeFieldOf(md, 'armyType');
      out.nodeTypeNum = protoNum(ntRaw);
      out.armyTypeNum = protoNum(atRaw);
      try { out.nodeTypeName = protoEnumNameOf(sg && sg.PsMapNodeType, out.nodeTypeNum); } catch (e0) { out.nodeTypeName = ''; }
      try { out.armyTypeName = protoEnumNameOf(sg && sg.PsArmyType, out.armyTypeNum); } catch (e1) { out.armyTypeName = ''; }
      var lvbuCls = null;
      try { lvbuCls = protoIsLvBuMass(md); } catch (eLv) { lvbuCls = null; }
      var wbArmy = protoEnumNumOf(sg && sg.PsArmyType, 'WORLD_BOSS_ATTACK');
      if (wbArmy === null) wbArmy = 19;
      var wbNode = protoEnumNumOf(sg && sg.PsMapNodeType, 'WORLD_BOSS');
      if (wbNode === null) wbNode = 6;
      var exArmy = protoEnumNumOf(sg && sg.PsArmyType, 'WORLD_EXPLORE_EVENT_RALLY');
      if (exArmy === null) exArmy = 81;
      var exNode = protoEnumNumOf(sg && sg.PsMapNodeType, 'NPC');
      if (exNode === null) exNode = 2;
      var sevenArmy = protoEnumNumOf(sg && sg.PsArmyType, 'RALLY_SEVEN_CAPTURE');
      var whispererArmy = protoEnumNumOf(sg && sg.PsArmyType, 'RALLY_PVE_WHISPERER');
      for (var ti = 0; ti < PROTO_JOIN_TARGET_KEYS.length; ti++) {
        var k = PROTO_JOIN_TARGET_KEYS[ti];
        if (list.indexOf(k) === -1) continue;
        var via = '';
        if (k === 'lvbu') {
          if (lvbuCls && lvbuCls.isLvBu) via = 'lvbu:' + String(lvbuCls.via || '');
        } else if (k === 'world_boss') {
          if (out.armyTypeNum !== null && out.armyTypeNum === wbArmy) via = 'armyType:WORLD_BOSS_ATTACK(' + wbArmy + ')';
          else if (out.nodeTypeNum !== null && out.nodeTypeNum === wbNode) via = 'nodeType:WORLD_BOSS(' + wbNode + ')';
        } else if (k === 'explore_rally') {
          if (out.armyTypeNum !== null && out.armyTypeNum === exArmy) via = 'armyType:WORLD_EXPLORE_EVENT_RALLY(' + exArmy + ')';
          else if (out.armyTypeNum === null && out.nodeTypeNum !== null && out.nodeTypeNum === exNode) via = 'nodeType:NPC(' + exNode + ')';
        } else if (k === 'seven_capture') {
          if (sevenArmy === null) protoTargetEnumMissingLog('RALLY_SEVEN_CAPTURE', k);
          else if (out.armyTypeNum !== null && out.armyTypeNum === sevenArmy) via = 'armyType:RALLY_SEVEN_CAPTURE(' + sevenArmy + ')';
        } else if (k === 'pve_whisperer') {
          if (whispererArmy === null) protoTargetEnumMissingLog('RALLY_PVE_WHISPERER', k);
          else if (out.armyTypeNum !== null && out.armyTypeNum === whispererArmy) via = 'armyType:RALLY_PVE_WHISPERER(' + whispererArmy + ')';
        }
        if (via === '') continue;
        out.matchedKeys.push(k);
        if (!out.match) { out.match = true; out.key = k; out.via = via; }
      }
      if (!out.match) out.via = 'no-match';
      return out;
    }

    function protoTargetEnumMissingLog(enumName, targetKey) {
      logThrottled('rally/target-enum-missing|' + String(enumName || ''), 10000, function () {
        Logger.warn('rally/target-enum-missing', 'target enum missing', {
          enumName: String(enumName || ''), targetType: String(targetKey || ''),
          sgVia: String((protoSg && protoSg._via) || '')
        });
      });
      return false;
    }

    // 特殊英雄集结（nodeType=SEVEN_CAPTURE）的目标 id 是 rallyInfo.defender.metaId
    // （每个目标首领各有自己的 WorldBoss 配置 id），不是 heroSystem 的 heroId。
    // 旧字段别名保留作 fallback，defender.metaId 优先。
    var HERO_RALLY_FIELD_CANDS = ['metaId', 'heroId', 'targetHeroId', 'heroMetaId', 'npcMetaId', 'raceLimit', 'roleHeroId', 'heroCfgId'];
    function protoHeroRallyTargetOf(md) {
      var out = { id: '', via: '', keys: [], defenderMetaId: '', defenderMetaVia: '' };
      if (!md || typeof md !== 'object') { out.via = 'not-object'; return out; }
      var containers = [];
      var ri0 = null;
      try { ri0 = (md.rallyInfo && typeof md.rallyInfo === 'object') ? md.rallyInfo : null; } catch (eRi0) { ri0 = null; }
      try {
        var def0 = ri0 && ri0.defender && typeof ri0.defender === 'object' ? ri0.defender : null;
        if (def0) containers.push({ o: def0, tag: 'rallyInfo.defender' });
      } catch (eDef0) { warnSwallowed('51-session-preset-cap/protoHeroRallyTargetOf', eDef0); }
      try {
        var atk0 = ri0 && ri0.attacker && typeof ri0.attacker === 'object' ? ri0.attacker : null;
        if (atk0) containers.push({ o: atk0, tag: 'rallyInfo.attacker' });
      } catch (eAtk0) { warnSwallowed('51-session-preset-cap/protoHeroRallyTargetOf', eAtk0); }
      containers.push({ o: md, tag: 'md' });
      try { if (ri0) containers.push({ o: ri0, tag: 'rallyInfo' }); } catch (e0) { }
      try { if (md.heroInfo && typeof md.heroInfo === 'object' && !Array.isArray(md.heroInfo)) containers.push({ o: md.heroInfo, tag: 'heroInfo' }); } catch (e1) { }
      for (var ci = 0; ci < containers.length; ci++) {
        var c = containers[ci];
        for (var fi = 0; fi < HERO_RALLY_FIELD_CANDS.length; fi++) {
          var f = HERO_RALLY_FIELD_CANDS[fi];
          var raw = safeFieldOf(c.o, f);
          if (raw === null || raw === undefined) continue;
          if (f === 'raceLimit') { out.keys.push(c.tag + '.' + f + '[list]'); continue; }
          var s = '';
          try { s = String(raw.valueOf ? raw.valueOf() : raw).trim(); } catch (e2) { s = ''; }
          if (s === '' || s === '0') continue;
          out.keys.push(c.tag + '.' + f + '=' + protoMaskId(s));
          if (c.tag === 'rallyInfo.defender' && f === 'metaId' && out.defenderMetaId === '') {
            out.defenderMetaId = s;
            out.defenderMetaVia = c.tag + '.' + f;
          }
          if (out.id === '') { out.id = s; out.via = c.tag + '.' + f; }
        }
      }
      if (out.id === '') out.via = out.keys.length > 0 ? ('no-hero-id(' + out.keys.join(',') + ')') : 'no-field';
      return out;
    }

    function protoTargetTypesNow(pjOpt) {
      var pj = pjOpt || protoCfgOf(profile());
      return normalizeTargetTypes(pj && pj.targetTypes, PROTO_JOIN_TARGET_DEFAULT);
    }

    function protoEffectiveTargetTypesOf(rcfg) {
      var out = [];
      var r = (rcfg && typeof rcfg === 'object') ? normalizeRallyCached(rcfg) : rallyCfgOf(null);
      var pj = (r.protocolJoin && typeof r.protocolJoin === 'object') ? r.protocolJoin : normalizeProtocolJoin(null, null);
      if (pj && pj.enabled === true && out.indexOf('lvbu') === -1) out.push('lvbu');
      var nj = (r.normalJoin && typeof r.normalJoin === 'object') ? r.normalJoin : normalizeNormalJoin(null, null);
      if (nj.enabled === true) {
        (nj.targetTypes || []).forEach(function (k) {
          if (out.indexOf(k) === -1) out.push(k);
        });
      }
      return out;
    }
    function protoEffectiveTargetTypesNow(rcfgOpt) {
      var r = (rcfgOpt && typeof rcfgOpt === 'object') ? rcfgOpt : rallyCfgOf(null);
      return protoEffectiveTargetTypesOf(r);
    }
