    // 最强·保留预设：即使勾选也不参与自动加入，其预设兵要从可用兵力里扣掉，留给玩家自己发起最强队。
    function rallyStrongestPresetOf(pj) {
      var key = (pj && pj.strongestPresetKey) ? String(pj.strongestPresetKey).trim() : '';
      if (key === '') return { key: '', preset: null, via: 'no-strongest-key' };
      var cache = null;
      try { cache = rallyCacheLoad(); } catch (eC) { cache = null; }
      var presets = (cache && Array.isArray(cache.presets)) ? cache.presets : [];
      for (var i = 0; i < presets.length; i++) {
        var p = presets[i];
        if (!p || typeof p !== 'object') continue;
        var k = '';
        try { k = rallyPresetKeyOf(p); } catch (eK) { k = ''; }
        var pid = (p.presetId === undefined || p.presetId === null) ? '' : String(p.presetId);
        if (k === key || (pid !== '' && pid === key)) return { key: key, preset: p, via: 'cache' };
      }
      return { key: key, preset: null, via: 'strongest-not-in-cache' };
    }

    function rallyStrongestSoldierReserveOf(pj) {
      var out = { key: '', map: {}, total: 0, via: 'none' };
      try {
        var sp = rallyStrongestPresetOf(pj);
        out.key = sp.key;
        if (!sp.preset) { out.via = sp.via || 'no-strongest-preset'; return out; }
        var sm = normalPresetSoldierMapOf(sp.preset);
        out.map = (sm && sm.map) ? sm.map : {};
        out.total = (sm && typeof sm.total === 'number') ? sm.total : 0;
        out.via = 'strongest-preset:' + String((sm && sm.via) || 'none');
      } catch (e) { out.via = 'error'; }
      return out;
    }

    function rallyAvailSoldierMapPlainOf(availMap) {
      var out = {};
      try {
        var src = availMap || null;
        if (!src) return out;
        if (isMapLike(src)) {
          src.forEach(function (v, k) {
            var n = protoNum(v && typeof v === 'object' ? (v.count !== undefined ? v.count : v) : v) || 0;
            if (n > 0) out[String(k)] = (out[String(k)] || 0) + n;
          });
        } else if (typeof src === 'object') {
          Object.keys(src).forEach(function (k) {
            var v = src[k];
            var n = protoNum(v && typeof v === 'object' ? (v.count !== undefined ? v.count : v) : v) || 0;
            if (n > 0) out[k] = (out[k] || 0) + n;
          });
        }
      } catch (e) { warnSwallowed('51b-session-preset-reserve/rallyAvailSoldierMapPlainOf', e); }
      return out;
    }

    // 从可用兵力里扣除最强·保留预设的预设兵，返回扣减后的普通对象 map。
    // 其他预设按这个剩余量规划：够就按预设给，不够有多少给多少；只为零时才判不可用。
    function rallyReservedAvailOf(availMap, pj) {
      var out = {
        applied: false, map: availMap, beforeTotal: 0, afterTotal: 0,
        availableTotal: 0, reservedTotal: 0, reservedByKey: {}, key: '', via: ''
      };
      try {
        var reserve = rallyStrongestSoldierReserveOf(pj);
        out.key = reserve.key;
        out.via = reserve.via || '';
        if (!reserve.total || reserve.total <= 0) return out;
        var src = availMap;
        if (!src) {
          var asrc = availSoldierSourceOf();
          src = asrc ? asrc.map : null;
        }
        if (!src) { out.via = 'no-avail(' + (reserve.via || 'none') + ')'; return out; }
        var plain = rallyAvailSoldierMapPlainOf(src);
        var before = 0;
        Object.keys(plain).forEach(function (k) { before += plain[k]; });
        var afterMap = {};
        var after = 0;
        Object.keys(plain).forEach(function (k) {
          var r = protoNum(reserve.map[k]) || 0;
          var v = plain[k] - r;
          if (v < 0) v = 0;
          afterMap[k] = v;
          after += v;
        });
        out.applied = true;
        out.map = afterMap;
        out.beforeTotal = before;
        out.afterTotal = after;
        out.availableTotal = after;
        out.reservedTotal = before - after;
        out.reservedByKey = reserve.map;
        return out;
      } catch (e) { out.via = 'error'; return out; }
    }

    // 最强队武将集合：自动/人工发起、普通集结、营寨出征都不能占用这些武将。
    function rallyStrongestHeroSetOf(pj) {
      var out = { key: '', ids: {}, list: [], via: 'none' };
      try {
        var sp = rallyStrongestPresetOf(pj);
        out.key = sp.key || '';
        if (!sp.preset) { out.via = sp.via || 'no-strongest-preset'; return out; }
        var hids = Array.isArray(sp.preset.heroIds) ? sp.preset.heroIds : [];
        hids.forEach(function (hid) {
          var x = String(hid === null || hid === undefined ? '' : hid).trim();
          if (x === '' || x === '0') return;
          if (out.ids[x]) return;
          out.ids[x] = true;
          out.list.push(x);
        });
        out.via = 'strongest-preset:heroIds';
      } catch (e) { out.via = 'error'; }
      return out;
    }

    // 兵种归类：弓 / 骑 / 步。优先用配置里的 Soldier.type，读不到按 id 段/名称兜底。
    function rallySoldierClassOf(metaId, nameHint) {
      var n = protoNum(metaId);
      var cls = '';
      try {
        var win = logicWinOf();
        var cu = cfgUtilsTop(win);
        var table = 'CfgSoldier';
        try { table = cfgEnumKeyTop(win, 'Soldier'); } catch (eEn) { table = 'CfgSoldier'; }
        var row = null;
        if (cu && typeof cu.GetRawConfigById === 'function' && n !== null) {
          try { row = cu.GetRawConfigById(table, n); } catch (e0) { row = null; }
          if (!row) { try { row = cu.GetRawConfigById(table, String(metaId)); } catch (e1) { row = null; } }
        }
        if (row && typeof row === 'object') {
          var typeRaw = safeFieldOf(row, 'type');
          var typeTxt = String(typeRaw === null || typeRaw === undefined ? '' : typeRaw).trim();
          // 真机 CfgSoldier.type 是 SoldierType 数字枚举：1 Spearman/步，2 Cavalry/骑，3 Archer/弓；兼容名称字符串夹具。
          if (typeTxt === '3' || /ARCHER|弓/i.test(typeTxt)) cls = 'archer';
          else if (typeTxt === '2' || /CAVALRY|骑/i.test(typeTxt)) cls = 'cavalry';
          else if (typeTxt === '1' || /INFANTRY|SPEARMAN|步|枪/i.test(typeTxt)) cls = 'infantry';
        }
      } catch (eCfg) { warnSwallowed('51b-session-preset-reserve/rallySoldierClassOf', eCfg); }
      if (cls === '') {
        var txt = String(nameHint || '');
        if (/弓/.test(txt)) cls = 'archer';
        else if (/骑/.test(txt)) cls = 'cavalry';
        else if (/步|盾|枪/.test(txt)) cls = 'infantry';
      }
      if (cls === '') {
        // 兜底：常见兵种 id 段 11 开头为城内部队，无法确定时归其他（不强行算弓兵）。
        cls = 'other';
      }
      return cls;
    }

    // 按 步:骑:弓 = 1:1:8（可配置）的比例，从可用兵力里分配到一支队伍。
    // 弓兵优先，弓兵不足依次用骑兵、步兵补；总量同时受 capacity 与 avail 限制。
    // 大额优先：按可用兵力从多到少分配，凑够目标携带量就停（小兵种用来补零头）。
    function rallySoldierMapByNeed(availMap, capacity, allowedMapOpt) {
      var out = {};
      var avail = rallyAvailSoldierMapPlainOf(availMap);
      var allowed = rallyAvailSoldierMapPlainOf(allowedMapOpt);
      if (Object.keys(allowed).length > 0) {
        Object.keys(avail).forEach(function (k) { if (!hasOwnOf(allowed, k)) delete avail[k]; });
      }
      var cap = (typeof capacity === 'number' && isFinite(capacity) && capacity > 0) ? Math.floor(capacity) : null;
      var left = cap;
      Object.keys(avail).sort(function (a, b) { return avail[b] - avail[a]; }).forEach(function (k) {
        if (left !== null && left <= 0) return;
        var take = (left === null) ? avail[k] : Math.min(avail[k], left);
        if (take <= 0) return;
        out[k] = take;
        if (left !== null) left -= take;
      });
      var total = 0;
      Object.keys(out).forEach(function (k) { total += out[k]; });
      return { map: out, total: total, capacity: cap, remain: (left === null ? null : left) };
    }

    function rallySoldierMapByRatio(availMap, capacity, ratioOpt, allowedMapOpt) {
      var out = {};
      var avail = rallyAvailSoldierMapPlainOf(availMap);
      // 只允许预设里实际存在的兵种，避免把预设没有的兵种发出去。
      var allowed = rallyAvailSoldierMapPlainOf(allowedMapOpt);
      if (Object.keys(allowed).length > 0) {
        Object.keys(avail).forEach(function (k) {
          if (!hasOwnOf(allowed, k)) delete avail[k];
        });
      }
      var ratio = ratioOpt || { infantry: 1, cavalry: 1, archer: 8 };
      var cap = (typeof capacity === 'number' && isFinite(capacity) && capacity > 0) ? Math.floor(capacity) : null;
      var groups = { infantry: [], cavalry: [], archer: [], other: [] };
      Object.keys(avail).forEach(function (k) {
        var c = rallySoldierClassOf(k, '');
        (groups[c] || groups.other).push({ id: k, count: avail[k] });
      });
      var totalAvail = 0;
      Object.keys(avail).forEach(function (k) { totalAvail += avail[k]; });
      var budget = (cap === null) ? totalAvail : Math.min(cap, totalAvail);
      var sumR = Math.max(1, (ratio.infantry || 0) + (ratio.cavalry || 0) + (ratio.archer || 0));
      var want = {
        archer: Math.floor(budget * (ratio.archer || 0) / sumR),
        cavalry: Math.floor(budget * (ratio.cavalry || 0) / sumR),
        infantry: Math.floor(budget * (ratio.infantry || 0) / sumR)
      };
      var left = budget;
      function takeGroup(g) {
        var got = 0;
        groups[g].forEach(function (it) {
          if (left <= 0) return;
          var w = Math.min(it.count, want[g] - got, left);
          if (w <= 0) return;
          out[it.id] = (out[it.id] || 0) + w;
          got += w;
          left -= w;
        });
        return got;
      }
      takeGroup('archer');
      takeGroup('cavalry');
      takeGroup('infantry');
      // 还有剩余额度（某类不够）：按 other → 弓 → 骑 → 步 补。
      ['other', 'archer', 'cavalry', 'infantry'].forEach(function (g) {
        if (left <= 0) return;
        groups[g].forEach(function (it) {
          if (left <= 0) return;
          var already = out[it.id] || 0;
          var room = it.count - already;
          if (room <= 0) return;
          var w = Math.min(room, left);
          out[it.id] = already + w;
          left -= w;
        });
      });
      var total = 0;
      Object.keys(out).forEach(function (k) { total += out[k]; });
      return { map: out, total: total, budget: budget, want: want, byClass: (function () {
        var b = { archer: 0, cavalry: 0, infantry: 0, other: 0 };
        Object.keys(out).forEach(function (k) { var c = rallySoldierClassOf(k, ''); b[c] = (b[c] || 0) + out[k]; });
        return b;
      })() };
    }

    // 剩余队列补满：勾选的预设不足系统参与名额时，按「可用武将 + 可出征兵力」从预设缓存里补队。
    // 最强队的武将与预设兵始终排除；每队按兵种比例（默认 1:1:8）分配士兵。
    function rallyFillPresetListOf(pj, usedKeysArg, maxCountOpt) {
      var out = { list: [], filled: 0, scanned: 0, skipped: [], cap: 0, reason: '' };
      try {
        var cfg = pj || protoCfgOf(null);
        var cap = (typeof maxCountOpt === 'number' && isFinite(maxCountOpt)) ? Math.max(0, Math.floor(maxCountOpt)) : 0;
        out.cap = cap;
        if (cap <= 0) { out.reason = 'no-slot'; return out; }
        var cache = null;
        try { cache = rallyCacheLoad(); } catch (eC) { cache = null; }
        var presets = (cache && Array.isArray(cache.presets)) ? cache.presets : [];
        out.scanned = presets.length;
        if (presets.length === 0) { out.reason = 'preset-cache-empty'; return out; }
        var used = (usedKeysArg && typeof usedKeysArg === 'object') ? usedKeysArg : {};
        var strong = rallyStrongestHeroSetOf(cfg);
        var avail = rallyReservedAvailOf(null, cfg);
        var availSrc = (avail && avail.applied) ? avail.map : (function () {
          try { var asrc = availSoldierSourceOf(); return asrc ? asrc.map : null; } catch (eA) { return null; }
        })();
        // 复制一份再递减，绝不改动游戏真实的可用兵力对象。
        var availMap = rallyAvailSoldierMapPlainOf(availSrc);
        var usedHeroes = {};
        Object.keys(strong.ids || {}).forEach(function (hid) { usedHeroes[hid] = true; });
        presets.forEach(function (p) {
          if (!p || typeof p !== 'object' || out.list.length >= cap) return;
          var key = '';
          try { key = rallyPresetKeyOf(p); } catch (eK) { key = ''; }
          if (key === '' || used[key]) return;
          if (strong.key && key === strong.key) { out.skipped.push({ presetKey: key, reason: 'strongest-preset' }); return; }
          var hids = (Array.isArray(p.heroIds) ? p.heroIds : []).filter(function (x) { return String(x).trim() !== '' && String(x).trim() !== '0'; });
          if (hids.length < 3) { out.skipped.push({ presetKey: key, reason: 'heroes-incomplete' }); return; }
          var shared = hids.filter(function (x) { return usedHeroes[String(x)] === true; });
          if (shared.length > 0) { out.skipped.push({ presetKey: key, reason: 'hero-shared', heroIdsMasked: shared.slice(0, 4).map(function (x) { return protoMaskId(x); }) }); return; }
          var hb = { busy: 0, missing: 0, unknown: 0, via: 'none' };
          try {
            var sysH = null;
            try {
              var meH = null;
              try { if (typeof globalThis !== 'undefined' && globalThis && globalThis.ME) meH = globalThis.ME; } catch (eMe0) { meH = null; }
              if (!meH) { var winH = logicWinOf(); if (winH && winH.ME) meH = winH.ME; }
              sysH = meH ? (meH.heroSystem || null) : null;
            } catch (eSysH) { sysH = null; }
            if (sysH) {
              hb.via = 'heroSystem';
              hids.forEach(function (hid) {
                var hero = null;
                try { hero = (typeof sysH.getHero === 'function') ? (sysH.getHero(Number(hid)) || sysH.getHero(hid)) : null; } catch (eGh) { hero = null; }
                if (!hero) { hb.missing++; return; }
                var hs = topNumOf(safeFieldOf(hero, 'heroStates'));
                var stt = topNumOf(safeFieldOf(hero, 'state'));
                if (hs === null) { hb.unknown++; return; }
                if (stt !== null && stt !== 1) { hb.busy++; return; }
                if (hs !== 0) hb.busy++;
              });
            }
          } catch (eB) { hb.via = 'error'; }
          if (hb.busy > 0 || hb.missing > 0 || hb.unknown > 0) {
            out.skipped.push({ presetKey: key, reason: 'hero-busy', heroBusyCount: hb.busy, heroMissingCount: hb.missing, heroUnknownCount: hb.unknown, heroVia: hb.via });
            return;
          }
          var ratioPlan = null;
          var capLeft = null;
          try { capLeft = rallySystemQueueLimitNow(); } catch (eCl) { capLeft = null; }
          var pm0 = null;
          try { pm0 = normalPresetSoldierMapOf(p); } catch (ePm0) { pm0 = null; }
          try { ratioPlan = rallySoldierMapByRatio(availMap, (pm0 && pm0.total) ? pm0.total : null, { infantry: 1, cavalry: 1, archer: 8 }, (pm0 && pm0.map) ? pm0.map : null); } catch (eRp) { ratioPlan = null; }
          if (!ratioPlan || ratioPlan.total <= 0) { out.skipped.push({ presetKey: key, reason: 'no-soldiers-left' }); return; }
          // 该队只拿它自己需要/能带的兵；按预设兵种上限与剩余兵力取小。
          var presetMap = null;
          try { presetMap = normalPresetSoldierMapOf(p); } catch (ePm) { presetMap = null; }
          var finalMap = {};
          var finalTotal = 0;
          var pm = (presetMap && presetMap.map) ? presetMap.map : {};
          Object.keys(ratioPlan.map).forEach(function (sid) {
            var want = ratioPlan.map[sid] || 0;
            var lim = (pm[sid] !== undefined) ? protoNum(pm[sid]) : null;
            var take = (lim === null) ? want : Math.min(want, lim);
            if (take > 0) { finalMap[sid] = take; finalTotal += take; }
          });
          if (finalTotal <= 0) { out.skipped.push({ presetKey: key, reason: 'soldiers-not-matching' }); return; }
          out.list.push({ preset: p, presetKey: key, heroIds: hids.slice(), soldiers: finalMap, soldierTotal: finalTotal, ratioByClass: ratioPlan.byClass });
          hids.forEach(function (x) { usedHeroes[String(x)] = true; });
          // 共享可用兵力逐队递减，避免补队合计超过实际可用。
          try {
            if (availMap && typeof availMap === 'object') {
              Object.keys(finalMap).forEach(function (sid) {
                var cur = protoNum(availMap[sid]);
                if (cur === null) return;
                availMap[sid] = Math.max(0, cur - finalMap[sid]);
              });
            }
          } catch (eDec) { warnSwallowed('51b-session-preset-reserve/rallyFillPresetListOf', eDec); }
        });
        out.filled = out.list.length;
        if (out.filled === 0 && out.reason === '') out.reason = 'no-fillable-preset';
      } catch (eAll) { out.reason = 'error:' + errMsgOf(eAll); }
      return out;
    }

    var RALLY_DYNAMIC_HERO_HOLD_MS = 5000;
    // 动态补队共用：武将在行军状态 + 已动态派出但客户端状态尚未反映的武将账本。
    function rallyHeroRuntimeStateOf() {
      var out = { available: false, map: {}, via: 'unavailable' };
      try {
        var win = logicWinOf();
        var me = null;
        try { if (win && win.ME) me = win.ME; } catch (e0) { me = null; }
        if (!me) {
          try { if (typeof globalThis !== 'undefined' && globalThis && globalThis.ME) me = globalThis.ME; } catch (e1) { me = null; }
        }
        var sys = me && me.heroSystem ? me.heroSystem : null;
        if (!sys || typeof sys.getAllHasHero !== 'function') return out;
        var arr = null;
        try { arr = sys.getAllHasHero(); } catch (e2) { arr = null; }
        if (!Array.isArray(arr)) return out;
        out.available = true;
        out.via = 'heroSystem.getAllHasHero';
        arr.forEach(function (h) {
          try {
            if (!h) return;
            var rawId = safeFieldOf(h, 'id');
            var hid = String(rawId === null || rawId === undefined ? '' : rawId).trim();
            if (hid === '' || hid === '0') return;
            var hs = topNumOf(safeFieldOf(h, 'heroStates'));
            var st = topNumOf(safeFieldOf(h, 'state'));
            var v = 'free';
            if (hs === null) v = 'unknown';
            else if (hs !== 0 || (st !== null && st !== 1)) v = 'busy';
            if (out.map[hid] === 'busy') return;
            out.map[hid] = v;
          } catch (eH) { warnSwallowed('51b-session-preset-reserve/rallyHeroRuntimeStateOf#hero', eH); }
        });
      } catch (eAll) { warnSwallowed('51b-session-preset-reserve/rallyHeroRuntimeStateOf', eAll); out.available = false; out.map = {}; }
      return out;
    }

    function rallyDynamicHeroLedgerOf() {
      var pid = '';
      try { pid = rallyCachePid(); } catch (e0) { pid = ''; }
      var led = runtime.rallyDynamicHeroLedger;
      if (!led || led.pid !== pid || !led.entries || typeof led.entries !== 'object') {
        led = runtime.rallyDynamicHeroLedger = { pid: pid, entries: {} };
      }
      return led;
    }

    function rallyDynamicHeroExcludeOf(nowMs) {
      var led = rallyDynamicHeroLedgerOf();
      var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
      var state = rallyHeroRuntimeStateOf();
      var out = {};
      Object.keys(led.entries).forEach(function (hid) {
        var e = led.entries[hid];
        if (!e || typeof e !== 'object') { delete led.entries[hid]; return; }
        var age = now - (e.at || 0);
        if (!state.available) {
          if (age >= RALLY_DYNAMIC_HERO_HOLD_MS) { delete led.entries[hid]; return; }
        } else {
          var st = state.map[hid] || 'missing';
          if (st === 'free') {
            if (e.seenBusy === true || age >= RALLY_DYNAMIC_HERO_HOLD_MS) { delete led.entries[hid]; return; }
          } else if (st === 'busy') {
            e.seenBusy = true;
          } else if (age >= RALLY_DYNAMIC_HERO_HOLD_MS) {
            // 状态为 unknown/missing（无法反映是否回城）时最多保底 5 秒释放。
            delete led.entries[hid]; return;
          }
        }
        out[hid] = true;
      });
      return out;
    }

    function rallyDynamicHeroRecordSent(heroIds) {
      var led = rallyDynamicHeroLedgerOf();
      var at = Date.now();
      (Array.isArray(heroIds) ? heroIds : []).forEach(function (hid) {
        var s = String(hid === null || hid === undefined ? '' : hid).trim();
        if (s === '' || s === '0') return;
        led.entries[s] = { at: at, seenBusy: false };
      });
    }

    function rallyAutoSoldierLedgerOf() {
      var pid = '';
      try { pid = rallyCachePid(); } catch (e0) { pid = ''; }
      var led = runtime.rallyAutoSoldierLedger;
      if (!led || led.pid !== pid || !led.pending || typeof led.pending !== 'object') {
        led = runtime.rallyAutoSoldierLedger = { pid: pid, base: null, pending: {} };
      }
      return led;
    }

    // 扣除最强预留与「刚发出但游戏可用兵力还没减」的账本后，得到本次可规划兵力。
    function rallyAutoSoldierAvailOf(pj, reserveOpt) {
      var out = { map: {}, raw: {}, pending: {}, total: 0, via: '' };
      try {
        var reserve = reserveOpt || rallyReservedAvailOf(null, pj);
        var src = (reserve && reserve.applied) ? reserve.map : null;
        if (!src) { try { src = availSoldierSourceOf().map; } catch (eSrc) { src = null; } }
        var cur = rallyAvailSoldierMapPlainOf(src);
        var led = rallyAutoSoldierLedgerOf();
        if (!led.base || typeof led.base !== 'object') {
          led.base = cur;
        } else {
          var prevBase = led.base;
          Object.keys(led.pending || {}).forEach(function (k) {
            var prev = (prevBase[k] === undefined) ? 0 : Number(prevBase[k]) || 0;
            var nowV = (cur[k] === undefined) ? 0 : Number(cur[k]) || 0;
            var drop = prev > nowV ? (prev - nowV) : 0;
            if (drop > 0) {
              var left = (Number(led.pending[k]) || 0) - drop;
              if (left > 0) led.pending[k] = left;
              else delete led.pending[k];
            }
          });
          led.base = cur;
        }
        var eff = {};
        var total = 0;
        Object.keys(cur).forEach(function (k) {
          var pend = (led.pending && led.pending[k]) ? Number(led.pending[k]) || 0 : 0;
          var v = (Number(cur[k]) || 0) - pend;
          if (v > 0) { eff[k] = v; total += v; }
        });
        out.map = eff;
        out.raw = cur;
        out.pending = led.pending || {};
        out.total = total;
        out.via = (reserve && reserve.via) ? String(reserve.via) : 'availSoldierSource';
      } catch (e0) { warnSwallowed('51b-session-preset-reserve/rallyAutoSoldierAvailOf', e0); }
      return out;
    }

    function rallyAutoSoldierRecordSent(soldiers) {
      try {
        var plain = rallyAvailSoldierMapPlainOf(soldiers);
        var led = rallyAutoSoldierLedgerOf();
        Object.keys(plain).forEach(function (k) {
          var n = Number(plain[k]) || 0;
          if (n > 0) led.pending[k] = (Number(led.pending[k]) || 0) + n;
        });
      } catch (e0) { warnSwallowed('51b-session-preset-reserve/rallyAutoSoldierRecordSent', e0); }
    }

    function rallyFixedHeroExcludeOf(cfg) {
      var out = {};
      try {
        var strong = rallyStrongestHeroSetOf(cfg);
        (strong.list || []).forEach(function (hid) {
          var s = String(hid === null || hid === undefined ? '' : hid).trim();
          if (s !== '' && s !== '0') out[s] = true;
        });
      } catch (eS) { warnSwallowed('51b-session-preset-reserve/rallyFixedHeroExcludeOf#strongest', eS); }
      try {
        var allowed = (cfg && Array.isArray(cfg.allowedPresetKeys)) ? cfg.allowedPresetKeys.map(function (x) { return String(x); }) : [];
        if (allowed.length > 0) {
          var cache = rallyCacheLoad();
          var presets = (cache && Array.isArray(cache.presets)) ? cache.presets : [];
          presets.forEach(function (p) {
            if (!p || typeof p !== 'object') return;
            var key = '';
            try { key = rallyPresetKeyOf(p); } catch (eK) { key = ''; }
            var pid = (p.presetId === undefined || p.presetId === null) ? '' : String(p.presetId);
            if (allowed.indexOf(key) === -1 && (pid === '' || allowed.indexOf(pid) === -1)) return;
            (p.heroIds || []).forEach(function (hid) {
              var s = String(hid === null || hid === undefined ? '' : hid).trim();
              if (s !== '' && s !== '0') out[s] = true;
            });
          });
        }
      } catch (eA) { warnSwallowed('51b-session-preset-reserve/rallyFixedHeroExcludeOf#allowed', eA); }
      return out;
    }

    function rallyDynamicCapacityOf(heroIds) {
      var out = { cap: null, via: 'none' };
      try {
        var fn = (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession.rallyFormationCapacityExport === 'function') ? SearchSession.rallyFormationCapacityExport : null;
        var r = fn ? fn({ heroIds: heroIds }) : rallyFormationCapacityOf({ heroIds: heroIds });
        if (r && typeof r.cap === 'number' && isFinite(r.cap) && r.cap > 0) {
          out.cap = Math.floor(r.cap);
          out.via = String(r.via || 'rallyFormationCapacityOf');
        } else if (r && r.via) out.via = String(r.via);
      } catch (e0) { out.via = 'error'; }
      return out;
    }

    // 优先 soldierType 1(枪/步) / 2(骑) / 3(弓) 各一名（同兵种取战力最高）；
    // 缺兵种时用其他兵种（含兵种配置读不到的武将）按战力补足 3 人，兵种不设硬限制。
    function rallyDynamicHeroPickOf(exclude, stateInfo) {
      var out = { ids: [], types: [], reason: '', pool: 0, via: 'none' };
      try {
        var win = logicWinOf();
        var me = (win && win.ME) ? win.ME : null;
        if (!me) {
          try { if (typeof globalThis !== 'undefined' && globalThis && globalThis.ME) me = globalThis.ME; } catch (eMe) { me = null; }
        }
        var sys = me && me.heroSystem ? me.heroSystem : null;
        if (!sys || typeof sys.getAllHasHero !== 'function') { out.reason = 'no-hero-system'; return out; }
        var list = null;
        try { list = sys.getAllHasHero(); } catch (eList) { list = null; }
        if (!Array.isArray(list)) { out.reason = 'no-hero-list'; return out; }
        var best = {};
        var all = [];
        var fallbackWin = win;
        function heroRowOf(hid) {
          try {
            var cr = (typeof cfgHeroRowTop === 'function') ? cfgHeroRowTop(fallbackWin, hid) : null;
            if (cr && cr.row) return cr.row;
          } catch (eRow0) { warnSwallowed('51b-session-preset-reserve/rallyDynamicHeroPickOf#heroRowTop', eRow0); }
          try {
            var cu = cfgUtilsTop(fallbackWin);
            if (cu && typeof cu.GetRawConfigById === 'function') {
              var table = 'CfgHeroN';
              try { table = cfgEnumKeyTop(fallbackWin, 'HeroN'); } catch (eEnum) { table = 'CfgHeroN'; }
              var r = cu.GetRawConfigById(table, hid);
              if (r) return r;
              var n = topNumOf(hid);
              if (n !== null) { r = cu.GetRawConfigById(table, n); if (r) return r; }
            }
          } catch (eRow1) { warnSwallowed('51b-session-preset-reserve/rallyDynamicHeroPickOf#heroCfg', eRow1); }
          return null;
        }
        list.forEach(function (h) {
          try {
            if (!h) return;
            var rawId = safeFieldOf(h, 'id');
            var hid = String(rawId === null || rawId === undefined ? '' : rawId).trim();
            if (hid === '' || hid === '0') return;
            if (exclude && exclude[hid]) return;
            if (topNumOf(safeFieldOf(h, 'heroStates')) !== 0) return;
            if (stateInfo && stateInfo.available && stateInfo.map && stateInfo.map[hid] && stateInfo.map[hid] !== 'free') return;
            out.pool++;
            var row = heroRowOf(rawId);
            var st = row ? topNumOf(safeFieldOf(row, 'soldierType')) : null;
            if (st !== 1 && st !== 2 && st !== 3) st = 0;
            var pw = topNumOf(safeFieldOf(h, 'battlePower')) || 0;
            var entry = { id: hid, pw: pw, type: st, num: Number(hid) || 0 };
            all.push(entry);
            if (st !== 0) {
              var cur = best[st];
              if (!cur || pw > cur.pw || (pw === cur.pw && entry.num > cur.num)) best[st] = entry;
            }
          } catch (eH) { warnSwallowed('51b-session-preset-reserve/rallyDynamicHeroPickOf#scan', eH); }
        });
        out.via = 'heroCfg.soldierType';
        var used = {};
        var picked = [];
        [1, 2, 3].forEach(function (st) {
          if (best[st]) { picked.push(best[st]); used[best[st].id] = true; }
        });
        all.sort(function (a, b) { return (b.pw - a.pw) || (b.num - a.num); });
        for (var i = 0; i < all.length && picked.length < 3; i++) {
          if (used[all[i].id]) continue;
          used[all[i].id] = true;
          picked.push(all[i]);
        }
        if (picked.length < 3) {
          out.reason = 'not-enough-heroes-' + picked.length;
          out.types = picked.map(function (x) { return x.type; });
          return out;
        }
        out.ids = picked.slice(0, 3).map(function (x) { return x.id; });
        out.types = picked.slice(0, 3).map(function (x) { return x.type; });
        return out;
      } catch (eAll) {
        warnSwallowed('51b-session-preset-reserve/rallyDynamicHeroPickOf', eAll);
        out.reason = 'error';
        return out;
      }
    }

    // 固定预设（最强预留 + 勾选预设）之外的剩余名额：动态选 3 名空闲武将，按带兵上限与 1:1:8 配兵，不足则补满总兵量。
    function rallyDynamicTeamPickOf(cfg, opts) {
      var o = (opts && typeof opts === 'object') ? opts : {};
      var skipOut = Array.isArray(o.skipped) ? o.skipped : null;
      function noteSkip(reason, extra) {
        if (!skipOut) return;
        var row = { presetKey: 'dynamic', reason: String(reason || '') };
        if (extra && typeof extra === 'object') Object.keys(extra).forEach(function (k) { row[k] = extra[k]; });
        skipOut.push(row);
      }
      try {
        var now = Date.now();
        var exclude = {};
        var fixedEx = rallyFixedHeroExcludeOf(cfg);
        Object.keys(fixedEx).forEach(function (id) { exclude[id] = true; });
        var dynEx = rallyDynamicHeroExcludeOf(now);
        Object.keys(dynEx).forEach(function (id) { exclude[id] = true; });
        var hState = rallyHeroRuntimeStateOf();
        if (hState.available) {
          Object.keys(hState.map).forEach(function (id) {
            if (hState.map[id] !== 'free') exclude[id] = true;
          });
        }
        var hp = rallyDynamicHeroPickOf(exclude, hState);
        var heroPool = hp ? (hp.pool || 0) : 0;
        if (!hp || hp.ids.length < 3) {
          noteSkip('dynamic-no-heroes', { heroPool: heroPool, heroTypes: (hp && hp.types) || [], via: (hp && hp.reason) || 'none' });
          return null;
        }
        var heroIds = hp.ids.slice(0, 3);
        var heroTypes = (hp.types || []).slice();
        var availInfo = (o.availInfo && typeof o.availInfo === 'object') ? o.availInfo : rallyAutoSoldierAvailOf(cfg, o.reserveInfo || null);
        if (!availInfo || !availInfo.map || !(availInfo.total > 0)) {
          noteSkip('dynamic-no-soldiers', { heroPool: heroPool });
          return null;
        }
        var capInfo = rallyDynamicCapacityOf(heroIds);
        if (!capInfo || capInfo.cap === null || !(capInfo.cap > 0)) {
          noteSkip('dynamic-capacity-unknown', { heroPool: heroPool, heroIds: heroIds.slice(), capacityVia: capInfo ? capInfo.via : 'none' });
          return null;
        }
        var ratio = null;
        try { ratio = rallySoldierMapByRatio(availInfo.map, capInfo.cap, { infantry: 1, cavalry: 1, archer: 8 }, null); } catch (eR) { ratio = null; }
        if (!ratio || !(ratio.total > 0)) {
          noteSkip('dynamic-no-soldiers', { heroPool: heroPool, capacity: capInfo.cap, availTotal: availInfo.total });
          return null;
        }
        var pseudo = {
          groupId: 'dynamic', presetId: 'dynamic', presetKey: 'dynamic',
          heroIds: heroIds.slice(), heroNames: heroIds.map(function () { return '动态选择'; }), heroTypes: heroTypes.slice(),
          soldiers: ratio.map, soldierDetails: [], presetSoldierCount: ratio.total
        };
        return {
          preset: pseudo,
          presetKey: 'dynamic',
          presetIdx: 'dynamic|dynamic',
          heroIds: heroIds.slice(),
          plan: {
            sendMap: ratio.map,
            sendTotal: ratio.total,
            availTotal: availInfo.total,
            availByKey: availInfo.map,
            planVia: 'dynamic-fill',
            ratioPlan: { want: ratio.want, byClass: ratio.byClass, budget: ratio.budget }
          },
          heroCheck: null,
          dynamic: true,
          via: 'dynamic',
          order: null,
          presetOrderList: [],
          reserveInfo: o.reserveInfo || null,
          dynamicInfo: {
            capacity: capInfo.cap, capacityVia: capInfo.via,
            heroPool: heroPool, heroIds: heroIds.slice(), heroTypes: heroTypes.slice(),
            budget: ratio.budget, ratioByClass: ratio.byClass, availTotal: availInfo.total
          }
        };
      } catch (eAll) {
        warnSwallowed('51b-session-preset-reserve/rallyDynamicTeamPickOf', eAll);
        noteSkip('dynamic-error', { error: errMsgOf(eAll) });
        return null;
      }
    }

    function rallyOwnHeroesBusyOf() {
      var out = { busy: false, masked: [] };
      try {
        var strongSet = rallyStrongestHeroSetOf(protoCfgOf(null));
        if (strongSet.list.length === 0) return out;
        var arr = Array.isArray(runtime.armyDatas) ? runtime.armyDatas : null;
        if (!arr) {
          var winA = logicWinOf();
          var adA = null;
          try {
            var mma = null;
            try { if (winA && winA.cc && winA.cc.MapArmyManager) mma = winA.cc.MapArmyManager; } catch (eAc0) { mma = null; }
            if (!mma) mma = sysExportOfTop(winA, 'MapArmyManager', protoPathHintsOf('MapArmyManager'));
            adA = mma ? (mma.armyDatas || (mma.instance && mma.instance.armyDatas) || null) : null;
          } catch (eA) { adA = null; }
          arr = Array.isArray(adA) ? adA : null;
        }
        if (!arr) return out;
        arr.forEach(function (a0) {
          if (!a0 || out.busy) return;
          var a = (a0.marchData && typeof a0.marchData === 'object') ? a0.marchData : a0;
          if (!a || typeof a !== 'object') return;
          // 只认「我方正在出征」的队伍：有 heros 字段，或有 endTime/totalTime/remainTime 的行军数据。
          var ownMarch = false;
          try {
            var hasHeroField = (a.heros !== undefined && a.heros !== null) || (a.heroIds !== undefined && a.heroIds !== null);
            var marchT = (a.endTime !== undefined && a.endTime !== null) || (a.totalTime !== undefined && a.totalTime !== null) || (a.remainTime !== undefined && a.remainTime !== null);
            var wt = safeFieldOf(a, 'workType');
            ownMarch = !!(hasHeroField || marchT) && String(wt === undefined || wt === null ? '' : wt).indexOf('RETURN') === -1;
          } catch (eOm) { ownMarch = false; }
          if (!ownMarch) return;
          var hids = [];
          try { hids = Array.isArray(a.heros) ? a.heros : (Array.isArray(a.heroIds) ? a.heroIds : []); } catch (eH) { hids = []; }
          hids.forEach(function (hid) {
            var x = String(hid === null || hid === undefined ? '' : hid).trim();
            if (x === '' || !strongSet.ids[x]) return;
            out.busy = true;
            var mk = protoMaskId(x);
            if (out.masked.length < 4 && out.masked.indexOf(mk) === -1) out.masked.push(mk);
          });
        });
      } catch (eOwnBusy) { warnSwallowed('51b-session-preset-reserve/rallyOwnHeroesBusyOf', eOwnBusy); }
      return out;
    }

    // 过滤掉最强队武将（自动/人工、托管回退都走这一处）。
    function rallyStrongestFilteredHeroesOf(heroIds, pj) {
      var list = Array.isArray(heroIds) ? heroIds.slice() : [];
      try {
        var strong = rallyStrongestHeroSetOf(pj);
        if (!strong || !strong.ids) return list;
        return list.filter(function (x) { return strong.ids[String(x)] !== true; });
      } catch (e) { return list; }
    }

    // ---- 官方采集口径（ui_map_search.sendMarchMsg 及其调用的静态方法）----
    // 1) 武将：严格复刻 getDefaultHeroFormation(true, false)：
    //    遍历已拥有英雄，跳过 heroStates != 0；槽位 0 同英雄不重复；
    //    后续槽位同 troopsId 不重复；t=true 时「保留战力更低者」。
    //    excludeIds（数组 / 对象表 / Set）里的武将视为**已被占用**（本轮已派 + 已在行军），
    //    选将时直接跳过 —— 官方每派一队后靠回包刷新客户端状态才选下一队，我们不等回包连派，
    //    不排除就会 5 连发同一组武将，游戏报「没足够的队伍」。可用不足时与官方一致：返回 1–2 人，0 人就返回空。
    function rallyDefaultHeroesOf(excludeIds) {
      var out = { ids: [], via: 'none', heroes: [], excluded: 0, poolSize: 0 };
      var excl = {};
      try {
        if (excludeIds && typeof excludeIds === 'object') {
          var addExcl = function (v) {
            var s = String(v === null || v === undefined ? '' : v).trim();
            if (s !== '') excl[s] = true;
          };
          if (Array.isArray(excludeIds)) excludeIds.forEach(addExcl);
          else if (typeof excludeIds.forEach === 'function' && typeof excludeIds.get === 'function') excludeIds.forEach(function (v) { addExcl(v); });
          else if (typeof excludeIds.has === 'function') excludeIds.forEach(addExcl);
          else Object.keys(excludeIds).forEach(function (k) { if (excludeIds[k]) addExcl(k); });
        }
      } catch (eEx) { excl = {}; }
      try {
        var win = logicWinOf();
        var cc = win && win.cc ? win.cc : null;
        var me = (cc && cc.ME) ? cc.ME : (win ? win.ME : null);
        var sys = me && me.heroSystem ? me.heroSystem : null;
        if (!sys) return out;
        var list = [];
        try { list = (typeof sys.getAllHasHero === 'function') ? (sys.getAllHasHero() || []) : []; } catch (e0) { list = []; }
        if (!Array.isArray(list) || list.length === 0) return out;
        var byId = {};
        list.forEach(function (hero) {
          if (!hero) return;
          if (topNumOf(safeFieldOf(hero, 'heroStates')) !== 0) return;
          var hid = String(safeFieldOf(hero, 'id') || '');
          if (hid === '') return;
          out.poolSize++;
          if (excl[hid]) { out.excluded++; return; }
          byId[hid] = hero;
        });
        function heroCfgOf(hid) {
          try {
            var cu = cfgUtilsTop(win);
            if (!cu || typeof cu.GetRawConfigById !== 'function') return null;
            var table = 'CfgHeroN';
            try { table = cfgEnumKeyTop(win, 'HeroN'); } catch (eEn) { table = 'CfgHeroN'; }
            var row = null;
            try { row = cu.GetRawConfigById(table, hid); } catch (e1) { row = null; }
            if (!row) { try { row = cu.GetRawConfigById(table, Number(hid)); } catch (e2) { row = null; } }
            return row;
          } catch (e3) { return null; }
        }
        function powerOf(hid) { var hh = byId[String(hid)]; return hh ? (topNumOf(safeFieldOf(hh, 'battlePower')) || 0) : 0; }
        var slots = [0, 0, 0];
        for (var a = 0; a < 3; a++) {
          Object.keys(byId).forEach(function (hid) {
            for (var td = 0; td < slots.length; td++) {
              if (td !== a && slots[td] !== 0 && String(slots[td]) === hid) return;
            }
            var pow = powerOf(hid);
            var cfg = heroCfgOf(hid);
            var troopsId = cfg ? String(safeFieldOf(cfg, 'troopsId') || '') : '';
            if (a > 0) {
              var conflict = false;
              for (var t1 = 0; t1 < slots.length; t1++) {
                if (t1 === a || slots[t1] === 0) continue;
                var oCfg = heroCfgOf(String(slots[t1]));
                var oTroops = oCfg ? String(safeFieldOf(oCfg, 'troopsId') || '') : '';
                if (troopsId !== '' && oTroops !== '' && troopsId === oTroops) { conflict = true; break; }
              }
              if (conflict) return;
            }
            if (slots[a] !== 0) {
              if (powerOf(slots[a]) > pow) slots[a] = Number(hid);
            } else slots[a] = Number(hid);
          });
        }
        out.ids = slots.filter(function (x) { return x !== 0; }).map(String);
        out.heroes = out.ids.map(function (hid) {
          var hh = byId[hid] || {};
          return { id: hid, level: topNumOf(safeFieldOf(hh, 'level')) || 1, star: topNumOf(safeFieldOf(hh, 'star')) || 0, pw: topNumOf(safeFieldOf(hh, 'battlePower')) || 0 };
        });
        out.via = 'heroSystem.getAllHasHero+getDefaultHeroFormation(true,false)';
      } catch (eAll) { warnSwallowed('51b-session-preset-reserve/rallyDefaultHeroesOf', eAll); }
      return out;
    }

    // 2) 士兵：官方 getSoldierData(AUTORECOMMEDSETOUT) = 城内兵（Map soldierMetaId → {count, lv}）；
    //    sendMarchMsg 里 `for (t of r.keys()) { e=r.get(t); o.set(e.lv, (o.get(e.lv)||0)+e.count) }`
    //    —— 等级取自每条 SoldierData 自己的 lv，绝不把全部兵压成 0 级（那会让「按等级运力分配」失效）。
    //    value 是裸数字（老快照/纯数量表）时没有 lv 可用，才按 0 级记。
    function rallyCitySoldiersByLevelOf() {
      var out = { byLevel: {}, total: 0, via: 'none', source: null, lvSource: 'none' };
      try {
        var src = availSoldierSourceOf();
        var map = src ? src.map : null;
        out.source = src ? src.source : 'none';
        var bits = [];
        var addBit = function (b) { if (b && bits.indexOf(b) === -1) bits.push(b); };
        var take = function (k, v) {
          var sv = soldierCntLvTop(v);
          if (sv.cnt === null || !(sv.cnt > 0)) return;
          if (sv.lvMissing) addBit(v && typeof v === 'object' ? 'lv-missing->0' : 'plain-number->0');
          else addBit('SoldierData.lv');
          var key = String(sv.lv);
          var n = Math.floor(sv.cnt);
          out.byLevel[key] = (out.byLevel[key] || 0) + n;
          out.total += n;
        };
        if (map && typeof map === 'object') {
          if (isMapLike(map)) map.forEach(function (v, k) { take(k, v); });
          else Object.keys(map).forEach(function (k) { take(k, map[k]); });
        }
        out.lvSource = bits.length > 0 ? bits.join('+') : 'none';
        if (out.total > 0) out.via = 'availSoldierSourceOf';
      } catch (e0) { warnSwallowed('51b-session-preset-reserve/rallyCitySoldiersByLevelOf', e0); }
      return out;
    }

    // 官方每级运力：`CfgSoldier.find(x => x.era === lv).carry`（sendMarchMsg 的 getResCollectDefaultAllocation）。
    // 读不到该级的 carry 就**不分配**该等级（官方 `a && i.set(...)` 同理），绝不默认成 1 —— 默认 1 会让
    // 「运力×兵数」严重低估，进而把兵按目标运力超发。
    function rallySoldierCarryByLevelOf() {
      var out = { byLevel: {}, count: 0, via: 'none', table: '' };
      try {
        var win = logicWinOf();
        var res = cfgRawListTop(win, 'Soldier');
        out.table = res.table || '';
        var rows = Array.isArray(res.rows) ? res.rows : [];
        rows.forEach(function (row) {
          if (!row || typeof row !== 'object') return;
          var era = topNumOf(safeFieldOf(row, 'era'));
          var carry = topNumOf(safeFieldOf(row, 'carry'));
          if (era === null || carry === null) return;
          era = Math.floor(era);
          if (!(era >= 0) || !(carry > 0)) return;
          out.byLevel[String(era)] = carry;
        });
        out.count = Object.keys(out.byLevel).length;
        out.via = (out.count > 0) ? (res.via || 'CfgSoldier') : 'no-carry-rows';
      } catch (e0) { warnSwallowed('51b-session-preset-reserve/rallySoldierCarryByLevelOf', e0); out.via = 'error'; }
      return out;
    }

    // 3) 官方 getResCollectDefaultAllocation(targetCarry, capacity, levelToCount) 复刻：
    //    · 第二参是**总兵量上限**(capacity)，不是等级表；
    //    · 第三参是 Map(兵等级 → 兵数)（或普通对象）——即 rallyCitySoldiersByLevelOf().byLevel；
    //    · 每级运力取 CfgSoldier[era === lv].carry（读不到就跳过该级）；
    //    · ① 运力降序尽量装，但总兵数不超过 capacity；若总运力 ≤ targetCarry 就用这份返回；
    //      ② 否则按运力升序反向补，`ceil((目标 - 已得运力)/carry)` 且不超 capacity；
    //      ③ 还差运力时做换兵：低运力换高运力（兵数不变、仍不超 capacity）。
    //    返回富对象：{ map:{lv:count}, total, capacity, carryTarget, carryGot, via, carryVia, table, dropped }。
    //    total 恒 ≤ capacity；capacity 读不到 → 空分配（绝不拿可用兵全带上）。
    function rallyResCollectAllocationOf(targetCarry, capacity, cityByLevel) {
      var out = {
        map: {}, total: 0, capacity: null, carryTarget: null, carryGot: 0,
        via: 'none', carryVia: 'none', table: '', dropped: []
      };
      try {
        var capRaw = topNumOf(capacity);
        var cap = (capRaw !== null && capRaw > 0) ? Math.floor(capRaw) : null;
        out.capacity = cap;
        if (cap === null) { out.via = 'capacity-unknown'; return out; }
        var tgtRaw = topNumOf(targetCarry);
        var target = (tgtRaw !== null && tgtRaw > 0) ? tgtRaw : null;
        out.carryTarget = target;
        if (target === null) { out.via = 'target-unknown'; return out; }
        var carryTable = rallySoldierCarryByLevelOf();
        out.carryVia = carryTable.via;
        out.table = carryTable.table;
        var levels = (cityByLevel && typeof cityByLevel === 'object') ? cityByLevel : null;
        if (!levels) { out.via = 'no-city-soldiers'; return out; }
        var rows = [];
        Object.keys(levels).forEach(function (lvKey) {
          var count = topNumOf(levels[lvKey]);
          if (count === null || !(count > 0)) return;
          var lvNum = topNumOf(lvKey);
          if (lvNum === null) return;
          lvNum = Math.floor(lvNum);
          var carry = topNumOf(carryTable.byLevel[String(lvNum)]);
          if (carry === null || !(carry > 0)) {
            if (out.dropped.length < 8) out.dropped.push({ level: lvNum, reason: 'no-carry' });
            return;
          }
          rows.push({ level: lvNum, count: Math.floor(count), carry: carry });
        });
        if (rows.length === 0) { out.via = 'no-rows'; return out; }

        var map = {};
        var finish = function (viaName) {
          var total = 0;
          var carryGot = 0;
          Object.keys(map).forEach(function (k) {
            var c = map[k] || 0;
            if (!(c > 0)) { delete map[k]; return; }
            total += c;
            var ca = topNumOf(carryTable.byLevel[String(k)]);
            if (ca !== null) carryGot += ca * c;
          });
          out.map = map;
          out.total = total;
          out.carryGot = carryGot;
          out.via = viaName;
          return out;
        };

        // ① 运力降序、capacity 额度内尽量装
        var desc = rows.slice().sort(function (a, b) {
          return (b.carry - a.carry) || (b.count - a.count) || (a.level - b.level);
        });
        var r = cap;
        var totalCarry = 0;
        for (var i = 0; i < desc.length; i++) {
          if (r <= 0) break;
          var row = desc[i];
          if (r <= row.count) {
            map[row.level] = (map[row.level] || 0) + r;
            totalCarry += row.carry * r;
            r = 0;
            break;
          }
          map[row.level] = (map[row.level] || 0) + row.count;
          r -= row.count;
          totalCarry += row.carry * row.count;
        }
        if (totalCarry <= target) return finish('desc-capacity');

        // ② 运力升序反向补到 targetCarry（仍不超 capacity）
        map = {};
        r = cap;
        var asc = rows.slice().sort(function (a, b) {
          return (a.carry - b.carry) || (a.count - b.count) || (a.level - b.level);
        });
        var got = 0;
        var stopAt = 0;
        for (var j = 0; j < asc.length; j++) {
          var a = asc[j];
          var take = Math.min(a.count, r, Math.ceil((target - got) / a.carry));
          if (take > 0) {
            map[a.level] = (map[a.level] || 0) + take;
            got += a.carry * take;
            r -= take;
          }
          if (got >= target || r <= 0) { stopAt = j; break; }
        }
        if (got >= target) return finish('asc-fill');

        // ③ 换兵微调：低运力换高运力补运力差（换的是兵种，兵数不变，照样不超 capacity）
        var gap = target - got;
        for (var ti = stopAt; ti < asc.length; ti++) {
          var hi = asc[ti];
          var hiHave = map[hi.level] || 0;
          for (var ri = 0; ri < ti; ri++) {
            var lo = asc[ri];
            var loHave = map[lo.level] || 0;
            if (loHave <= 0) continue;
            var hiRoom = hi.count - hiHave;
            if (hiRoom <= 0) break;
            var diff = hi.carry - lo.carry;
            if (diff <= 0) continue;
            var need = Math.ceil(gap / diff);
            var f = Math.min(loHave, hiRoom);
            if (need <= f) {
              map[lo.level] = loHave - need;
              map[hi.level] = hiHave + need;
              return finish('asc-swap');
            }
            map[lo.level] = loHave - f;
            map[hi.level] = hiHave + f;
            loHave -= f;
            hiHave += f;
            gap -= diff * f;
          }
        }
        return finish('asc-partial');
      } catch (e0) {
        warnSwallowed('51b-session-preset-reserve/rallyResCollectAllocationOf', e0);
        out.map = {}; out.total = 0; out.via = 'error';
        return out;
      }
    }

    // 4) 官方 getSoldierFormation(allocation, soldiersByMeta) 复刻：把 {兵等级: 兵数} 摊到
    //    **同一等级**的具体兵种上（`getSameLevelSoldierNum` 只取 lv 相等且 count>0 的兵），
    //    同级多种兵平均分，超过该兵种可用 count 的部分继续在还有余量的兵种里摊。
    //    · 不跨等级派兵：该等级没有兵就不发（不拿别的等级顶替）；
    //    · 每个兵种不超过它自己的可用 count（net 后的净额）；
    //    · soldiersByMeta 每条读不到 lv 时按 0 级（老数据兜底）。
    function rallySoldierFormationOf(allocation, soldiersByMeta) {
      var outMap = {};
      try {
        var allocMap = (allocation && typeof allocation === 'object' && allocation.map && typeof allocation.map === 'object')
          ? allocation.map : allocation;
        if (!allocMap || typeof allocMap !== 'object') return outMap;
        var rows = (soldiersByMeta && typeof soldiersByMeta === 'object') ? soldiersByMeta : {};
        var byLevel = {};
        Object.keys(rows).forEach(function (k) {
          var sv = soldierCntLvTop(rows[k]);
          if (sv.cnt === null || !(sv.cnt > 0)) return;
          var key = String(sv.lv);
          if (!byLevel[key]) byLevel[key] = [];
          byLevel[key].push({ id: String(k), count: Math.floor(sv.cnt), got: 0 });
        });
        Object.keys(allocMap).forEach(function (lvKey) {
          var want = topNumOf(allocMap[lvKey]);
          if (want === null || !(want > 0)) return;
          want = Math.floor(want);
          var lvNum = topNumOf(lvKey);
          if (lvNum === null) return;
          var list = byLevel[String(Math.floor(lvNum))];
          if (!list || list.length === 0) return;
          var n = want;
          var each = Math.floor(n / list.length);
          var left = [];
          list.forEach(function (it) {
            it.got = 0;
            if (it.count > each) { it.got = each; n -= each; left.push(it); }
            else { it.got = it.count; n -= it.count; }
          });
          var guard = 0;
          while (n > 0 && left.length > 0 && guard++ < 64) {
            var round = left;
            var step = Math.floor(n / round.length);
            left = [];
            if (step < 1) {
              for (var i = 0; i < round.length && n > 0; i++) {
                if (round[i].got >= round[i].count) continue;
                round[i].got += 1;
                n -= 1;
              }
            } else {
              for (var j = 0; j < round.length && n > 0; j++) {
                var room = round[j].count - round[j].got;
                if (room > step) { round[j].got += step; n -= step; left.push(round[j]); }
                else { n -= room; round[j].got = round[j].count; }
              }
            }
          }
          list.forEach(function (it) {
            if (it.got > 0) outMap[it.id] = (outMap[it.id] || 0) + it.got;
          });
        });
      } catch (e0) { warnSwallowed('51b-session-preset-reserve/rallySoldierFormationOf', e0); }
      return outMap;
    }
    // ---- 加星名单 ↔ 当前同盟成员核对（真机：离盟后仍显示「未知用户名（…）· 本地」）----
    // 名单来自 AllianceData.data.MemberData.memberItemDataList / memberItemDataMap 的 roleId 集合。
    // known 判定：名单读到且非空，并且（自己的 roleId 未知 或 名单里含自己）；否则 unknown —— 绝不删任何条目。
    function rallyFollowAllianceRosterOf() {
      var out = { known: false, ids: {}, count: 0, via: '' };
      try {
        var win = logicWinOf();
        var cc = (typeof antiqueCc === 'function') ? antiqueCc() : (win && win.cc ? win.cc : null);
        var ad = null;
        try { if (cc && cc.AllianceData) ad = cc.AllianceData; } catch (e0) { ad = null; }
        if (!ad && win) {
          try { ad = sysExportOfTop(win, 'AllianceData', ['chunks:///_virtual/alliance_data.ts', 'alliance_data.ts', 'alliance_data']); } catch (e1) { ad = null; }
        }
        if (!ad) { out.via = 'no-alliance-data'; return out; }
        var data = null;
        try { data = ad.data || ad.Data || ad; } catch (e2) { data = null; }
        var md = null;
        try { md = data && (data.MemberData || data.memberData) ? (data.MemberData || data.memberData) : null; } catch (e3) { md = null; }
        if (!md) { out.via = 'no-member-data'; return out; }
        var ids = {};
        function addId(v) {
          if (v === null || v === undefined) return;
          var s = '';
          try { s = String(typeof v === 'object' && typeof v.valueOf === 'function' ? v.valueOf() : v).trim(); } catch (eId0) { s = ''; }
          if (/^\d{5,20}$/.test(s)) ids[s] = true;
        }
        function addItem(it) {
          if (!it || typeof it !== 'object') return;
          addId(safeFieldOf(it, 'roleId') || safeFieldOf(it, 'RoleId') || safeFieldOf(it, 'id'));
        }
        var list = null;
        try { list = md.memberItemDataList || null; } catch (e4) { list = null; }
        if (list && typeof list.forEach === 'function') { try { list.forEach(addItem); } catch (e5) { } }
        else if (list && typeof list.length === 'number') { for (var i = 0; i < list.length; i++) addItem(list[i]); }
        if (Object.keys(ids).length === 0) {
          var map = null;
          try { map = md.memberItemDataMap || md.map || null; } catch (e6) { map = null; }
          if (map && typeof map.forEach === 'function') map.forEach(function (it, k) { addId(k); addItem(it); });
          else if (map && typeof map === 'object') Object.keys(map).forEach(function (k) { addId(k); addItem(map[k]); });
        }
        out.count = Object.keys(ids).length;
        if (out.count === 0) { out.via = 'roster-empty'; return out; }
        var own = followStarOwnRoleIdTop();
        if (own !== '' && ids[own] !== true) { out.via = 'roster-missing-self'; return out; }
        out.known = true;
        out.ids = ids;
        out.via = 'AllianceData.MemberData';
        return out;
      } catch (eAll) {
        out.via = 'error';
        return out;
      }
    }
    // 枚举游戏 localStorage 里的加星键（<own>_alliance_war_collect<roleId> 与 alliance_war_collect<roleId>）。
    function rallyFollowStorageEntriesOf() {
      var out = [];
      var ls = null;
      try {
        var win = logicWinOf();
        if (win && win.localStorage && typeof win.localStorage.key === 'function') ls = win.localStorage;
      } catch (e0) { ls = null; }
      if (!ls) { try { if (window.localStorage && typeof window.localStorage.key === 'function') ls = window.localStorage; } catch (e1) { ls = null; } }
      if (!ls) return out;
      try {
        var n = 0;
        try { n = Number(ls.length) || 0; } catch (e2) { n = 0; }
        for (var i = 0; i < n; i++) {
          var k = '';
          try { k = String(ls.key(i) || ''); } catch (e3) { k = ''; }
          if (k === '' || k.indexOf(FOLLOW_STAR_KEY_PREFIX) < 0) continue;
          var rid = followStarRoleIdFromKey(k);
          if (rid === '') continue;
          out.push({ key: k, roleId: rid });
        }
      } catch (e4) { warnSwallowed('51b-session-preset-reserve/rallyFollowStorageEntriesOf', e4); }
      return out;
    }
    // 登录/刷新时按当前同盟成员名单清理加星键：非本盟成员的键 removeItem（优先删键而不是置 0），
    // 名单未知时一条都不动。返回 { known, removed, kept, skipped, via, removedMasks }。
    function rallyFollowStarCleanupForAlliance(reason) {
      var rsn = String(reason || '');
      var out = { ok: false, known: false, reason: rsn, removed: 0, kept: 0, skipped: 0, checked: 0, via: '', rosterCount: 0, removedMasks: [] };
      var roster = rallyFollowAllianceRosterOf();
      out.rosterCount = roster.count || 0;
      out.via = roster.via || '';
      if (roster.known !== true) {
        // 名单未知：宁可不删也不误删（只记一条 INFO 留痕）
        out.skipped = 1;
        try {
          Logger.info('rally/follow-star-clean', 'star cleanup: no roster', {
            reason: rsn, known: false, rosterCount: out.rosterCount, via: out.via,
            checked: 0, removed: 0, kept: 0, skipped: 1, removedMasks: []
          });
        } catch (eL0) { warnSwallowed('51b-session-preset-reserve/rallyFollowStarCleanupForAlliance', eL0); }
        return out;
      }
      out.known = true;
      var ls = null;
      try {
        var win = logicWinOf();
        if (win && win.localStorage && typeof win.localStorage.removeItem === 'function') ls = win.localStorage;
      } catch (e0) { ls = null; }
      if (!ls) { try { if (window.localStorage && typeof window.localStorage.removeItem === 'function') ls = window.localStorage; } catch (e1) { ls = null; } }
      var entries = rallyFollowStorageEntriesOf();
      entries.forEach(function (en) {
        out.checked++;
        if (roster.ids[en.roleId] === true) { out.kept++; return; }
        var okRm = false;
        try { if (ls) { ls.removeItem(en.key); okRm = true; } } catch (e2) { okRm = false; }
        if (okRm) {
          out.removed++;
          if (out.removedMasks.length < 8) out.removedMasks.push(protoMaskId(en.roleId));
        } else out.skipped++;
      });
      out.ok = true;
      try {
        Logger.info('rally/follow-star-clean', 'rally follow star cleanup', {
          reason: rsn, known: true, removed: out.removed, kept: out.kept, skipped: out.skipped,
          checked: out.checked, via: out.via, rosterCount: out.rosterCount, removedMasks: out.removedMasks
        });
      } catch (eL1) { warnSwallowed('51b-session-preset-reserve/rallyFollowStarCleanupForAlliance', eL1); }
      return out;
    }

    // 加星导入：对当前 massDatas 里 attacker.roleId 相同的条目调用官方 setCollectTime（不直接写游戏 Storage）；
    // 并集合并——已有加星 / 不在当前集结列表 / 不在本盟（名单已知时）各自计数跳过。
    function rallyStarApplyIds(ids) {
      var out = { applied: 0, existed: 0, missing: 0, invalid: 0, rosterSkipped: 0 };
      var px = null; try { px = protoProxy(); } catch (e0) { px = null; }
      var list = (px && Array.isArray(px.massDatas)) ? px.massDatas : [];
      var roster = null; try { roster = rallyFollowAllianceRosterOf(); } catch (e1) { roster = null; }
      var now = treasureServerNowMsOf();
      if (!(now > 0)) now = Date.now();
      var seen = {};
      (ids || []).forEach(function (raw) {
        var s = starIdOf(raw);
        if (s === '' || seen[s]) { out.invalid++; return; }
        seen[s] = true;
        if (roster && roster.known === true && roster.ids[s] !== true) { out.rosterSkipped++; return; }
        var hit = null;
        for (var i = 0; i < list.length && !hit; i++) {
          var att = list[i] && list[i].rallyInfo && list[i].rallyInfo.attacker;
          var rid = att && att.roleId;
          if ((rid === null || rid === undefined ? '' : String(rid.valueOf ? rid.valueOf() : rid)) === s) hit = list[i];
        }
        if (!hit) { out.missing++; return; }
        if ((Number(hit.collectTime) || 0) > 0) { out.existed++; return; }
        try {
          if (typeof hit.setCollectTime !== 'function') { out.missing++; return; }
          hit.setCollectTime(now); out.applied++;
        } catch (e3) { out.missing++; warnSwallowed('51b-session-preset-reserve/rallyStarApplyIds', e3); }
      });
      return out;
    }

    function rallyFollowStarListOf(proxy) {
      var px = proxy || null;
      if (!px) { try { px = protoProxy(); } catch (e0) { px = null; } }
      var live = [];
      try { live = rallyFollowRoleIdsFromProxy(px) || []; } catch (e1) { live = []; }
      var names = rallyFollowNameCacheOf(px);
      var extra = live.slice();
      try {
        var cand = (runtime.candidatesStore && Array.isArray(runtime.candidatesStore.rally)) ? runtime.candidatesStore.rally : [];
        cand.forEach(function (c) { if (c && c.initiatorRoleIdRaw) extra.push(String(c.initiatorRoleIdRaw)); });
      } catch (e2) { warnSwallowed('51b-session-preset-reserve/rallyFollowStarListOf', e2); }
      var storage = [];
      try { storage = rallyFollowStarRoleIdsFromStorage(extra) || []; } catch (e3) { storage = []; }
      var byId = {};
      var out = [];
      function add(src, rid) {
        var s = String(rid === null || rid === undefined ? '' : rid).trim();
        if (s === '') return;
        if (!byId[s]) {
          byId[s] = { roleId: s, name: String(names[s] || '').trim(), nameKnown: String(names[s] || '').trim() !== '', sources: {} };
          out.push(byId[s]);
        }
        byId[s].sources[src] = true;
      }
      storage.forEach(function (rid) { add('starStorage', rid); });
      live.forEach(function (rid) { add('starLive', rid); });
      // 同盟名单已知时过滤掉已不在本盟的加星条目（显示层同步过滤；本地键由 cleanup 删）。
      var roster = rallyFollowAllianceRosterOf();
      if (roster.known === true) {
        var kept = out.filter(function (e) { return roster.ids[e.roleId] === true; });
        if (kept.length !== out.length) {
          out.forEach(function (e) {
            if (roster.ids[e.roleId] === true) return;
            delete byId[e.roleId];
          });
          out = kept;
        }
        // 用户名缓存里非本盟的 roleId 一并清掉（不只是当前名单里出现过的那些）。
        try {
          var nmMap = (runtime.rallyFollowNames && typeof runtime.rallyFollowNames === 'object') ? runtime.rallyFollowNames : null;
          if (nmMap) Object.keys(nmMap).forEach(function (ridKey) { if (roster.ids[ridKey] !== true) delete nmMap[ridKey]; });
        } catch (ePrune) { warnSwallowed('51b-session-preset-reserve/rallyFollowStarListOf', ePrune); }
      }
      var stat = { live: 0, storage: 0 };
      out.forEach(function (e) {
        if (e.sources.starLive) stat.live++;
        if (e.sources.starStorage) stat.storage++;
      });
      return { at: Date.now(), list: out, count: out.length, byId: byId, bySource: stat, nameKnownCount: out.filter(function (e) { return e.nameKnown; }).length };
    }
