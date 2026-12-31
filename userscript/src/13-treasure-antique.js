  function loadConfig() {
    var raw = storageGet(CONFIG_KEY, null);
    runtime.configRev = cfgRevNow() + 1;
    clearConfigNormCache();
    runtime.config = normalizeConfig(raw);
    runtime.sessionTargets = {
      caravan: runtime.config.sessionTargets.caravan !== false,
      treasure: runtime.config.sessionTargets.treasure !== false,
      robSweep: runtime.config.sessionTargets.robSweep === true
    };
    try {
      var _lc = storageGet(LAST_CONFIRMED_KEY, null);
      if (typeof _lc === 'string' && /^\d{6,20}$/.test(_lc) && runtime.config && runtime.config.profiles && hasOwnOf(runtime.config.profiles, _lc)) {
        runtime.lastConfirmedProfileId = _lc;
      }
    } catch (eLc) { warnSwallowed('13-treasure-antique/loadConfig', eLc); }
    seedLastConfirmedId();
    return runtime.config;
  }
  function persistLastConfirmedId(id) {
    try {
      var v = (id === null || id === undefined) ? '' : String(id);
      if (/^\d{6,20}$/.test(v)) storageSet(LAST_CONFIRMED_KEY, v);
    } catch (eP) { warnSwallowed('13-treasure-antique/persistLastConfirmedId', eP); }
  }
  function seedLastConfirmedId() {
    if (runtime.lastConfirmedProfileId) return runtime.lastConfirmedProfileId;
    var cfg = runtime.config;
    if (!cfg || !cfg.profiles) return '';
    var cands = [];
    var keys = Object.keys(cfg.profiles);
    if (keys.length === 1) cands.push(keys[0]);
    for (var i = 0; i < cands.length; i++) {
      if (hasOwnOf(cfg.profiles, cands[i])) {
        runtime.lastConfirmedProfileId = cands[i];
        persistLastConfirmedId(cands[i]);
        return cands[i];
      }
    }
    return '';
  }

  function saveConfig() {
    runtime.configRev = cfgRevNow() + 1;
    clearConfigNormCache();
    try {
      storageSet(CONFIG_KEY, runtime.config);
    } catch (e) {
      Logger.warn('config/save', 'save config failed', { error: String(e && e.message || e) });
    }
    try {
      var savedEl = null;
      try { savedEl = document.querySelector('[data-sgbh-profile-saved-at]'); } catch (e2) { savedEl = null; }
      if (savedEl) {
        var nowD = new Date();
        var p2s = function (n) { return (n < 10 ? '0' : '') + n; };
        savedEl.textContent = '已保存 ' + p2s(nowD.getHours()) + ':' + p2s(nowD.getMinutes()) + ':' + p2s(nowD.getSeconds());
        try { savedEl._savedBaseText = savedEl.textContent; } catch (eSb) { }
      }
    } catch (e3) { warnSwallowed('13-treasure-antique/saveConfig', e3); }
  }

  function treasureSuppressKey(candidate) {
    if (!candidate) return '';
    if (candidate.suppressKey) return String(candidate.suppressKey);
    if (candidate.gridKey) return String(candidate.gridKey);
    if (candidate.instanceId) return 'id:' + candidate.instanceId;
    var own = candidate.ownerText ? String(candidate.ownerText) : '';
    var locked = candidate.locked ? '1' : '0';
    if (own || candidate.quality) return 'own:' + own + '|q:' + (candidate.quality || '') + '|x:' + (candidate.x || '') + '|y:' + (candidate.y || '') + '|lock:' + locked;
    return 'coord:' + (candidate.x || '') + ',' + (candidate.y || '');
  }

  function treasureProfileId() {
    if (runtime.searchSession && runtime.searchSession.profileId) return String(runtime.searchSession.profileId);
    if (runtime.runningProfileId) return String(runtime.runningProfileId);
    return runtime.currentProfileId || (lastQueriedPlayerId && lastQueriedPlayerId.value ? String(lastQueriedPlayerId.value) : '') || (runtime.lastConfirmedProfileId ? String(runtime.lastConfirmedProfileId) : '');
  }

  // ---- 选中 / 删除持久化：按条目身份（地图节点 uid），不按「坐标 + 本地日期」 ----
  // 身份来源：30-antique-chat.js sceneRowsOf 把 MapNodeContent 的 uid 写进 row.id / row.id64，
  // antiqueRowFill 用 item.id_64 / item.id / msg.id，autoSend 发包用的也是 item.id（CgAntiquePitRob 的 id 即节点 uid）。
  // 所以 uid 就是「同一个坑」的稳定身份：换天、换坐标、换档案都不变。
  function treasureEntryKey(candidate) {
    if (!candidate || typeof candidate !== 'object') return '';
    var raw = [candidate.uid, candidate.id64, candidate.id];
    for (var i = 0; i < raw.length; i++) {
      // Int64 必须走统一正规化：裸 String() 会把同一个 uid 写成 '[object Object]'。
      var s = idTextOf(raw[i]);
      // 'grid:x:y' 是 sceneRowsOf 缺 uid 时合成的坐标 id，不是身份。
      if (s === '' || !/^\d+$/.test(s)) continue;
      return 'uid:' + s;
    }
    // 聊天分享 / 明细快照可能只有 suppressKey 或 instanceId：从里面解析出同一个 uid。
    var fromLegacy = treasureEntryKeyFromLegacyKey(candidate.suppressKey || (candidate.instanceId ? ('id:' + candidate.instanceId) : ''));
    if (fromLegacy) return fromLegacy;
    // 完全没有节点 id 时才退回 metaId + 坐标：同一张藏宝图的不同坑位仍然可分。
    var meta = idTextOf(candidate.metaId);
    var gx = (typeof candidate.gridX === 'number') ? candidate.gridX : topNumOf(candidate.x);
    var gy = (typeof candidate.gridY === 'number') ? candidate.gridY : topNumOf(candidate.y);
    if (meta !== '' && gx !== null && gy !== null) return 'meta:' + meta + '@' + gx + ',' + gy;
    return '';
  }

  // 旧 suppressKey 形如 'id:antique:<kind>:<uid>'（antiqueItemOf 的 instanceId 口径）或 'id:<uid>'。
  // kind 段必须显式吃掉：用 (.+) 会把 'antique:rob:<uid>' 整段当成 uid。
  function treasureEntryKeyFromLegacyKey(legacyKey) {
    var s = idTextOf(legacyKey);
    if (s === '') return '';
    var tail = '';
    var m = /^id:antique:[a-z]+:(\d+)$/.exec(s);
    if (m) tail = m[1];
    else {
      var m2 = /^id:(\d+)$/.exec(s);
      if (m2) tail = m2[1];
      else {
        // 兜底：前缀必须是纯标识段（id/antique/rob…）才认最后一段数字。
        // 否则 'own:盟友|q:legend|x:1|y:2|lock:0' 会被解析成 uid:0。
        var parts = s.split(':');
        var lastS = parts.length ? parts[parts.length - 1] : '';
        var prefixOk = parts.slice(0, -1).every(function (p) { return /^[A-Za-z_][A-Za-z_-]*$/.test(p); });
        if (prefixOk && /^\d+$/.test(lastS)) tail = lastS;
      }
    }
    if (tail === '') return '';
    return 'uid:' + tail;
  }

  // 日志用：'uid:3806900000353710' → 'uid:380***710'，与档案掩码同口径。
  function treasureKeyMask(key) {
    var s = (key === null || key === undefined) ? '' : String(key);
    if (s === '') return '';
    var i = s.indexOf(':');
    if (i < 0) return maskMiddle(s);
    return s.slice(0, i + 1) + maskMiddle(s.slice(i + 1));
  }

  var TREASURE_ANON_PROFILE = 'anon';
  // 档案只用于审计与日志：读不到时用稳定兜底标识，绝不把条目写进之后永远读不回的键。
  function treasureProfileScope() {
    var pid = treasureProfileId();
    var s = (pid === null || pid === undefined) ? '' : String(pid).trim();
    if (/^\d{6,20}$/.test(s)) return { pid: s, fallback: false, bucket: s };
    return { pid: '', fallback: true, bucket: TREASURE_ANON_PROFILE };
  }

  function treasureProfileMask(scope) {
    var s = scope || treasureProfileScope();
    if (s.fallback) return TREASURE_ANON_PROFILE;
    return maskMiddle(s.pid);
  }

  // ---- 按条目身份的持久化（选中 / 删除共用一套 key、正规化、迁移、掩码、过期清理） ----
  // store = { v: 2, entries: { 'uid:<uid>': { by, at, exp } }, migratedFrom: { key, sig } }。
  // 档案只写进 by 作审计：读不到档案也照常读写，绝不按档案分桶（否则换档案就丢）。
  var TREASURE_ID_STORES = {
    mark: { name: 'mark', key: TREASURE_MARK_KEY, legacyKey: TREASURE_MARK_LEGACY_KEY, mapField: 'treasureMarked', cacheField: 'treasureMarkMigrate', tag: 'treasure/selection', label: 'selection', keepUnmapped: false },
    del: { name: 'del', key: TREASURE_DELETE_KEY, legacyKey: TREASURE_DELETE_LEGACY_KEY, mapField: 'treasureDeleted', cacheField: 'treasureDeleteMigrate', tag: 'treasure/delete', label: 'deletion', keepUnmapped: true }
  };

  // 深拷贝一份再改：GM_getValue 在真实环境返回反序列化的副本，但 stub / 某些实现会返回同一个对象，
  // 直接改会把「未落盘」的改动留在存储里，写失败也就看不出来了。
  function treasureCloneJson(v, fallback) {
    try {
      var s = JSON.stringify(v);
      if (typeof s !== 'string') return fallback;
      var back = JSON.parse(s);
      return (back && typeof back === 'object') ? back : fallback;
    } catch (e) { warnSwallowed('13-treasure-antique/treasureCloneJson', e); return fallback; }
  }

  // copy=true 才深拷贝：读路径（isMarkedRob 等）只读不写，不必每次全量 JSON 往返。
  function treasureIdStoreRead(def, copy) {
    var raw = storageGet(def.key, null);
    if (raw && typeof raw === 'object' && raw.entries && typeof raw.entries === 'object') {
      if (copy === false) return raw;
      var clone = treasureCloneJson(raw, null);
      if (clone && clone.entries && typeof clone.entries === 'object') return clone;
    }
    return { v: 2, entries: {} };
  }

  // 迁移留下的 sk:<旧键> 是「解析不出身份」的兜底标记：带 owner/quality 的旧键是精确身份，
  // 不参与 TTL；只有坐标的（sk:coord:x,y / sk:grid:x:y）不构成身份，必须短期保留，
  // 否则一条 sk:coord:77,88 会永久压掉之后同坐标的所有新宝藏。
  var TREASURE_COORD_ONLY_TTL_MS = 24 * 3600 * 1000;
  function treasureIdKeyWeakCoord(k) { return /^sk:(coord|grid):/.test(String(k)); }
  function treasureIdKeyPinned(k) {
    var s = String(k);
    return s.indexOf('sk:') === 0 && !treasureIdKeyWeakCoord(s);
  }

  // 过期只看条目自身的时间：rewardTime 到期后坑位就不在了，不再「按日期清零」。
  function treasureMarkExpiryOf(candidate) {
    if (!candidate || typeof candidate !== 'object') return 0;
    return treasureTimeMsOf(candidate.rewardTime) || treasureTimeMsOf(candidate.finishTime) || 0;
  }

  function treasureIdEntryLive(e, nowMs) {
    if (!e || typeof e !== 'object') return false;
    var exp = topNumOf(e.exp);
    var at = topNumOf(e.at);
    // 有条目自身时间就以它为准；没有时间字段的才按最后标记时间兜底，免得长寿条目被 TTL 误删。
    if (exp !== null && exp > 0) return !(nowMs > exp + TREASURE_MARK_EXPIRE_GRACE_MS);
    if (at !== null && at > 0) return (nowMs - at) <= TREASURE_MARK_TTL_MS;
    return true;
  }

  function treasureIdEntryLiveOf(k, e, nowMs) {
    // sk: 兜底标记不参与 TTL：它没有身份、也不会再被迁移一次，按时间清掉就是永久丢失。
    if (treasureIdKeyPinned(k)) return true;
    // 坐标-only 的 sk: 只短期保留：它压制的是「同坐标的下一个宝藏」，留久了就是误伤。
    if (treasureIdKeyWeakCoord(k)) {
      var sat = topNumOf(e && e.at);
      return !(sat !== null && sat > 0 && (nowMs - sat) > TREASURE_COORD_ONLY_TTL_MS);
    }
    return treasureIdEntryLive(e, nowMs);
  }

  // 条目「最后见到」的时刻：有 exp 用 exp（条目自身的寿命），否则用 at（最后一次写入）。
  function treasureIdEntryRank(e) {
    if (!e || typeof e !== 'object') return 0;
    var exp = topNumOf(e.exp);
    if (exp !== null && exp > 0) return exp;
    var at = topNumOf(e.at);
    return (at !== null && at > 0) ? at : 0;
  }

  // 上限淘汰的排序：最先过期 / 最旧在前。同刻必须按 key 稳定排序：
  // 排序器恒返回 0 时结果依赖引擎实现，同一份 store 两次淘汰会留下不同条目。
  function treasureIdStoreCapOrder(store, pinned) {
    var wantPinned = !!pinned;
    var keys = Object.keys(store.entries).filter(function (k) { return treasureIdKeyPinned(k) === wantPinned; });
    keys.sort(function (a, b) {
      var ra = treasureIdEntryRank(store.entries[a]);
      var rb = treasureIdEntryRank(store.entries[b]);
      if (ra !== rb) return ra - rb;
      // 同刻：先按 key 字典序，保证结果可复现。
      return (a < b) ? -1 : (a > b ? 1 : 0);
    });
    return keys;
  }

  // 只算「要做什么」，不改 store：读路径据此决定要不要拷贝 + 写盘。
  // 返回 drop（要删的 key 列表）与 refresh（要续期的 key），语义与 treasureIdStorePrune 完全一致。
  function treasureIdStorePlan(store, nowMs, keep) {
    var out = { drop: [], refresh: null, pinned: 0, pinnedDropped: 0 };
    if (!store || !store.entries) return out;
    var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : treasureNowMsDefault();
    Object.keys(store.entries).forEach(function (k) {
      var e = store.entries[k];
      if (treasureIdKeyPinned(k)) { out.pinned++; return; }
      if (treasureIdEntryLiveOf(k, e, now)) return;
      if (keep && keep.key === k && keep.exp > now) { out.refresh = k; return; }
      out.drop.push(k);
    });
    // 上限：先删已过期的，再按最先过期淘汰到上限为止。
    var keys = treasureIdStoreCapOrder(store, false);
    var aliveCount = keys.length - out.drop.length;
    var over = aliveCount - TREASURE_ID_STORE_MAX;
    for (var i = 0; i < keys.length && over > 0; i++) {
      var k = keys[i];
      if (out.drop.indexOf(k) !== -1) continue;
      if (keep && k === keep.key) continue;
      out.drop.push(k);
      over--;
    }
    // pinned（sk:<旧键>）走独立上限：它们不参与 TTL，不设上限就会无限增长，
    // 且一次迁移就能写入上千条。按「最近使用」淘汰最久没见到的旧键。
    var pKeys = treasureIdStoreCapOrder(store, true);
    var pOver = pKeys.length - TREASURE_PINNED_STORE_MAX;
    for (var j = 0; j < pKeys.length && pOver > 0; j++) {
      var pk = pKeys[j];
      if (keep && pk === keep.key) continue;
      out.drop.push(pk);
      out.pinnedDropped++;
      pOver--;
    }
    return out;
  }

  // keep：调用方刚看到了这个条目还活着（带更新的到期时间）→ 续期而不是当成过期丢掉。
  // 只在真的需要改 store 时才调用（store 必须是可写副本）。
  function treasureIdStorePrune(store, nowMs, keep) {
    var plan = treasureIdStorePlan(store, nowMs, keep);
    if (!store || !store.entries) return { removed: 0, refreshed: 0, capped: 0, pinnedCapped: 0 };
    var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : treasureNowMsDefault();
    var expired = 0;
    var pinnedGone = 0;
    plan.drop.forEach(function (k) {
      if (!treasureIdEntryLiveOf(k, store.entries[k], now)) expired++;
      if (treasureIdKeyPinned(k)) pinnedGone++;
      delete store.entries[k];
    });
    var out = {
      removed: expired,
      refreshed: 0,
      capped: plan.drop.length - expired - pinnedGone,
      pinnedCapped: pinnedGone
    };
    if (plan.refresh !== null) {
      var e = store.entries[plan.refresh];
      if (e) {
        e.exp = keep.exp;
        e.at = now;
        out.refreshed = 1;
      }
    }
    return out;
  }

  // pinned 的「最近使用」续期写盘节流：同一个 key 在这段时间内只写一次。
  // pinned 上限只有 100 条、单次写盘也就几 KB，但读路径可能每秒被调很多次（每帧扫面板），不节流就会写爆。
  var TREASURE_PINNED_TOUCH_GAP_MS = 60 * 1000;
  var TREASURE_PINNED_TOUCH_STEP_MS = 1000;
  var _pinnedTouchedAt = {};
  function treasurePinnedTouchReset() { _pinnedTouchedAt = {}; }

  // pinned 条目只被读到时也续期 at：否则淘汰顺序退化成「最后一次写入时间」，
  // 一个每天都用、但迁移之后再没写过的旧键会被当成最久没用的丢掉。
  // 窗口内重复访问只把 at 抬一个台阶（TREASURE_PINNED_TOUCH_STEP_MS）而不写盘：
  // 既保住「越常访问排名越靠前」，也不会让每帧都读的路径写爆存储。
  // 返回值 = 本次是否需要落盘（true 表示 at 被抬到 now）。
  function treasureIdStoreTouchPinned(def, store, key, now) {
    if (!store || !store.entries || !key) return false;
    var e = store.entries[key];
    if (!e || typeof e !== 'object') return false;
    if (!treasureIdKeyPinned(key)) return false;
    var stamp = def.name + '|' + key;
    var last = _pinnedTouchedAt[stamp];
    if (typeof last === 'number' && (now - last) < TREASURE_PINNED_TOUCH_GAP_MS) {
      // 同一毫秒内的多次访问也至少前进一格：否则 at 相同、淘汰顺序又退回 key 字典序。
      var prevAt = topNumOf(e.at) || 0;
      e.at = Math.max(prevAt + TREASURE_PINNED_TOUCH_STEP_MS, now);
      return false;
    }
    _pinnedTouchedAt[stamp] = now;
    e.at = now;
    return true;
  }

  // 读时也清理：只在写时清理的话，过期条目会一直留在磁盘上被判为「已标记」。
  // 读路径本身不深拷贝：先在不写副本上算计划，确有要删 / 续期 / 续 LRU 的条目才拷贝 + 落盘。
  // touchKey：本次真正被查到的 key（默认就是 candidate 的身份 key）。
  // 删除标记会先查身份 key、再退回 'sk:<suppressKey>'，命中后者时被访问的是后者，LRU 必须记在它头上。
  function treasureIdStoreLoad(def, candidate, touchKey) {
    // exp 取的是条目自身的 finishTime / rewardTime（服务器时间轴），判定「现在」也用服务器时钟。
    var now = treasureNowMsDefault();
    var key = candidate ? treasureEntryKey(candidate) : '';
    var touchOf = (typeof touchKey === 'string' && touchKey) ? touchKey : key;
    var keep = null;
    if (key) {
      var keepExp = treasureMarkExpiryOf(candidate);
      if (keepExp > now) keep = { key: key, exp: keepExp };
    }
    treasureIdStoreMigrate(def, false);
    var scope = treasureProfileScope();
    var raw = treasureIdStoreRead(def, false);
    var plan = treasureIdStorePlan(raw, now, keep);
    // 被读到的 pinned 条目是否需要续期：先在不写副本上判断（节流命中就不必拷贝）。
    var touch = false;
    if (touchOf && raw.entries && raw.entries[touchOf] && treasureIdKeyPinned(touchOf)) {
      var stamp = def.name + '|' + touchOf;
      var lastTouch = _pinnedTouchedAt[stamp];
      touch = !(typeof lastTouch === 'number' && (now - lastTouch) < TREASURE_PINNED_TOUCH_GAP_MS);
    }
    var entries = raw.entries;
    if (plan.drop.length > 0 || plan.refresh !== null || touch) {
      var store = treasureIdStoreRead(def, true);
      var pr = treasureIdStorePrune(store, now, keep);
      // LRU 续期与本次清理合并成一次写盘。
      treasureIdStoreTouchPinned(def, store, touchOf, now);
      // 写失败也要在内存里当它不存在；下次读会再试一次。
      // 但绝不能写「已清理」的成功日志：磁盘上其实没变，日志会误导排障。
      // 只续 LRU 不清理时也不打 prune 日志：那条日志会被读成「又清掉了东西」。
      var pruned = plan.drop.length > 0 || plan.refresh !== null;
      if (storageSet(def.key, store)) {
        if (pruned) Logger.info('treasure/prune', 'treasure ' + def.label + ' pruned expired entries', {
          removed: pr.removed, refreshed: pr.refreshed, capped: pr.capped, pinnedCapped: pr.pinnedCapped,
          left: Object.keys(store.entries).length, profile: treasureProfileMask(scope)
        });
      } else if (pruned) {
        Logger.warn('treasure/prune', 'treasure ' + def.label + ' prune not persisted', {
          removed: pr.removed, refreshed: pr.refreshed, capped: pr.capped, pinnedCapped: pr.pinnedCapped,
          left: Object.keys(store.entries).length, profile: treasureProfileMask(scope)
        });
      }
      entries = store.entries;
    }
    var map = {};
    Object.keys(entries).forEach(function (k) {
      if (treasureIdEntryLiveOf(k, entries[k], now)) map[k] = true;
    });
    runtime[def.mapField] = map;
    try {
      var count = Object.keys(map).length;
      var sigUi = count + '|' + scope.bucket;
      if (sigUi !== def._sig) {
        def._sig = sigUi;
        Logger.info(def.tag, 'treasure ' + def.label + ' restored', {
          count: count, entries: Object.keys(entries).length,
          profile: treasureProfileMask(scope), profileFallback: scope.fallback
        });
      }
    } catch (eSel) { warnSwallowed('13-treasure-antique/treasureIdStoreLoad', eSel); }
    return map;
  }

  function treasureMarkedLoad(candidate) { return treasureIdStoreLoad(TREASURE_ID_STORES.mark, candidate); }
  function treasureDeletedLoad(candidate, touchKey) { return treasureIdStoreLoad(TREASURE_ID_STORES.del, candidate, touchKey); }

  function markTreasureRobCandidate(candidate) {
    var key = treasureEntryKey(candidate);
    if (!key) {
      Logger.warn('treasure/mark', 'mark no id', {
        hasId: !!(candidate && (candidate.id || candidate.id64)),
        hasGrid: !!(candidate && (typeof candidate.gridX === 'number' || topNumOf(candidate.x) !== null))
      });
      return false;
    }
    treasureIdStoreLoad(TREASURE_ID_STORES.mark);
    var scope = treasureProfileScope();
    var store = treasureIdStoreRead(TREASURE_ID_STORES.mark);
    var now = treasureNowMsDefault();
    treasureIdStorePrune(store, now);
    var prev = store.entries[key] || null;
    store.entries[key] = {
      // fallback 时也记下兜底桶名：by 为 '' 的条目事后无法判断是谁写的。
      by: scope.fallback ? ((prev && prev.by) ? String(prev.by) : TREASURE_ANON_PROFILE) : scope.pid,
      at: now,
      exp: treasureMarkExpiryOf(candidate) || topNumOf(prev && prev.exp) || 0
    };
    if (!storageSet(TREASURE_MARK_KEY, store)) {
      // 不更新内存：否则界面显示已标记，重载后却消失。
      Logger.warn('treasure/mark', 'mark not persisted', { key: treasureKeyMask(key), profile: treasureProfileMask(scope) });
      return false;
    }
    runtime.treasureMarked[key] = true;
    Logger.info('treasure/mark', 'rob marked', { key: treasureKeyMask(key), profile: treasureProfileMask(scope), profileFallback: scope.fallback });
    Logger.info('treasure/selection', 'sel saved', {
      count: Object.keys(runtime.treasureMarked || {}).length, entries: Object.keys(store.entries).length,
      key: treasureKeyMask(key), profile: treasureProfileMask(scope), profileFallback: scope.fallback
    });
    return true;
  }

  function unmarkTreasureRobCandidate(candidate) {
    var key = treasureEntryKey(candidate);
    if (!key) return false;
    treasureIdStoreLoad(TREASURE_ID_STORES.mark);
    var scope = treasureProfileScope();
    var store = treasureIdStoreRead(TREASURE_ID_STORES.mark);
    var had = !!store.entries[key];
    if (had) {
      delete store.entries[key];
      if (!storageSet(TREASURE_MARK_KEY, store)) {
        // 磁盘里还在：内存态保持为已标记，避免「看起来取消了、重载又回来」。
        Logger.warn('treasure/mark', 'unmark not saved', { key: treasureKeyMask(key), profile: treasureProfileMask(scope) });
        return false;
      }
    }
    try { if (runtime.treasureMarked) delete runtime.treasureMarked[key]; } catch (eM) { warnSwallowed('13-treasure-antique/treasureMarkRemove', eM); }
    Logger.info('treasure/mark', 'mark removed', { key: treasureKeyMask(key), had: had, profile: treasureProfileMask(scope), profileFallback: scope.fallback });
    return true;
  }

  function isTreasureMarkedRob(candidate) {
    var key = treasureEntryKey(candidate);
    if (!key) return false;
    treasureMarkedLoad(candidate);
    return !!runtime.treasureMarked[key];
  }

  // 旧键 v1 = { <profileId>: { date, keys: [旧 suppressKey] } }：旧 key 含坐标/归属/品质且每天清零。
  // 幂等：只补齐缺失身份、不删旧键（写失败或回滚都不丢数据），丢弃项与原因写日志。
  // 迁移完成后把旧键签名记进新 store：否则每次 boot 都要重跑一遍全量迁移。
  function treasureLegacySigOf(legacy) {
    if (!legacy || typeof legacy !== 'object') return '';
    var profiles = Object.keys(legacy);
    var hash = 0;
    var total = 0;
    profiles.forEach(function (pid) {
      var e = legacy[pid];
      var ks = (e && Array.isArray(e.keys)) ? e.keys : [];
      total += ks.length;
      ks.forEach(function (k) {
        var s = String(k);
        for (var i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) | 0;
      });
    });
    return profiles.length + '|' + total + '|' + hash;
  }

  function treasureIdStoreMigrate(def, force) {
    var cache = runtime[def.cacheField];
    if (!cache) cache = runtime[def.cacheField] = { at: 0, stat: null, sig: '' };
    if (!force && cache.stat && (Date.now() - cache.at) < 10000) return cache.stat;
    var stat = {
      migrated: 0, dropped: 0, already: 0, kept: 0, profiles: 0, legacyKeys: 0, reasons: {}, skipped: false,
      fromKey: def.legacyKey, toKey: def.key, writeFailed: false
    };
    var legacy = storageGet(def.legacyKey, null);
    if (legacy && typeof legacy === 'object') {
      var store = treasureIdStoreRead(def);
      var legacySig = treasureLegacySigOf(legacy);
      var done = store.migratedFrom && store.migratedFrom.key === def.legacyKey && store.migratedFrom.sig === legacySig;
      if (done && !force) {
        stat.skipped = true;
      } else {
        var map = treasureLegacyKeyMap();
        var now = treasureNowMsDefault();
        Object.keys(legacy).forEach(function (pid) {
          var entry = legacy[pid];
          if (!entry || typeof entry !== 'object') return;
          var keys = Array.isArray(entry.keys) ? entry.keys : [];
          if (keys.length === 0) return;
          stat.profiles++;
          keys.forEach(function (lk) {
            stat.legacyKeys++;
            var id = map[String(lk)] || treasureEntryKeyFromLegacyKey(String(lk));
            if (!id && def.keepUnmapped) {
              // 删除标记宁可留一个更具体的旧键，也不让用户刚删掉的条目第二天又冒出来。
              id = 'sk:' + String(lk);
              stat.kept++;
            }
            if (!id) {
              stat.dropped++;
              stat.reasons['no-identity'] = (stat.reasons['no-identity'] || 0) + 1;
              return;
            }
            if (store.entries[id]) { stat.already++; return; }
            // sk: 兜底标记写 pinned：它不参与 TTL 清理，也不会被上限淘汰。
            store.entries[id] = { by: /^\d{6,20}$/.test(String(pid)) ? String(pid) : '', at: now, exp: 0 };
            if (id.indexOf('sk:') === 0) store.entries[id].pinned = true;
            stat.migrated++;
          });
        });
        if (stat.migrated > 0 || stat.kept > 0 || stat.already > 0) {
          store.migratedFrom = { key: def.legacyKey, sig: legacySig, at: now };
          if (!storageSet(def.key, store)) stat.writeFailed = true;
        }
      }
    }
    cache.at = Date.now();
    cache.stat = stat;
    var sig = stat.migrated + '|' + stat.already + '|' + stat.dropped + '|' + stat.kept;
    if (stat.legacyKeys > 0 && sig !== cache.sig) {
      cache.sig = sig;
      Logger.info(def.tag, 'treasure ' + def.label + ' migrated', {
        migrated: stat.migrated, already: stat.already, dropped: stat.dropped, kept: stat.kept, reasons: stat.reasons,
        profiles: stat.profiles, legacyKeys: stat.legacyKeys,
        fromKey: stat.fromKey, toKey: stat.toKey, writeFailed: stat.writeFailed
      });
    }
    return stat;
  }

  function treasureMarkMigrate(force) { return treasureIdStoreMigrate(TREASURE_ID_STORES.mark, force); }
  function treasureDeleteMigrate(force) { return treasureIdStoreMigrate(TREASURE_ID_STORES.del, force); }

  // 旧 suppressKey → 身份：明细快照里同时存了旧 suppressKey / instanceId 与 id，可以直接对上。
  function treasureLegacyKeyMap() {
    var map = {};
    try {
      var saved = storageGet(TREASURE_SAVED_KEY, null);
      if (!saved || typeof saved !== 'object') return map;
      Object.keys(saved).forEach(function (pid) {
        var e = saved[pid];
        var items = (e && Array.isArray(e.items)) ? e.items : [];
        items.forEach(function (it) {
          if (!it || typeof it !== 'object') return;
          var id = treasureEntryKey(it);
          if (!id) return;
          if (it.suppressKey) map[String(it.suppressKey)] = id;
          if (it.instanceId) map['id:' + it.instanceId] = id;
        });
      });
    } catch (eMap) { warnSwallowed('13-treasure-antique/treasureLegacyKeyMap', eMap); }
    return map;
  }

  // 删除标记的身份：优先节点 uid；没有 uid 时才退回更具体的旧 suppressKey。
  function treasureDeleteKey(candidate) {
    var id = treasureEntryKey(candidate);
    if (id) return id;
    var sk = treasureSuppressKey(candidate);
    return sk ? ('sk:' + sk) : '';
  }

  function suppressTreasureCandidate(candidate) {
    var key = treasureDeleteKey(candidate);
    if (!key) return false;
    treasureDeletedLoad();
    var scope = treasureProfileScope();
    var store = treasureIdStoreRead(TREASURE_ID_STORES.del);
    var now = treasureNowMsDefault();
    treasureIdStorePrune(store, now);
    var prev = store.entries[key] || null;
    store.entries[key] = {
      by: scope.fallback ? ((prev && prev.by) ? String(prev.by) : TREASURE_ANON_PROFILE) : scope.pid,
      at: now,
      exp: treasureMarkExpiryOf(candidate) || topNumOf(prev && prev.exp) || 0
    };
    if (!storageSet(TREASURE_DELETE_KEY, store)) {
      Logger.warn('treasure/delete', 'treasure deletion not persisted', { key: treasureKeyMask(key), profile: treasureProfileMask(scope) });
      return false;
    }
    runtime.treasureDeleted[key] = true;
    Logger.info('treasure/delete', 'treasure suppressed', { key: treasureKeyMask(key), profile: treasureProfileMask(scope), profileFallback: scope.fallback });
    return true;
  }

  function isTreasureSuppressed(candidate) {
    var key = treasureDeleteKey(candidate);
    if (!key) return false;
    // 传 key 作为本次真正被访问的条目：treasureDeleteKey 在没有 uid 时本身就返回 sk: 兜底标记，
    // 正是下面 map 查询会命中的那个。LRU 续期必须记在它头上，否则 pinned 永远得不到续期。
    treasureDeletedLoad(candidate, key);
    var map = runtime.treasureDeleted || {};
    if (map[key]) return true;
    var sk = treasureSuppressKey(candidate);
    return !!(sk && map['sk:' + sk]);
  }

  var TREASURE_SAVED_FIELDS = [
    'id', 'idMask', 'metaId', 'metaVia', 'instanceId', 'suppressKey', 'own', 'ally', 'locked', 'completed',
    'state', 'stateKey', 'stateLabel', 'stateRaw', 'stateVia', 'status', 'statusText',
    'quality', 'qualityNum', 'qualityLabel', 'rewardText', 'owner', 'ownerText', 'roleName', 'ownerTag',
    'x', 'y', 'mapX', 'mapY', 'gridX', 'gridY', 'gridVia',
    'finishTime', 'rewardTime', 'remainAt', 'starLevel',
    'roleIdMask', 'allianceIdMask', 'source', 'sourceOrig', 'path',
    'treasureKind', 'treasureType', 'markedRob', 'structured', 'lastSeen', 'savedAt', 'fromSaved', 'posVia', 'posKind',
    'helperSelf', 'helpedAny', 'robberSelf', 'robLimit'
  ];

  function treasureSavedSnapshotOf(item) {
    if (!item || typeof item !== 'object') return null;
    var out = {};
    TREASURE_SAVED_FIELDS.forEach(function (k) {
      if (!hasOwnOf(item, k)) return;
      var v = item[k];
      if (v === null || v === undefined) return;
      var t = typeof v;
      if (t === 'number') { if (isFinite(v)) out[k] = v; return; }
      if (t === 'string' || t === 'boolean') { out[k] = v; return; }
    });
    if (out.lastSeen === undefined) out.lastSeen = Date.now();
    return out;
  }

  function treasureSavedStore() {
    var raw = storageGet(TREASURE_SAVED_KEY, null);
    return (raw && typeof raw === 'object') ? raw : {};
  }

  function treasureSavedMask(pid) {
    return maskMiddle(pid);
  }

  function treasureSavedLoad(profileId, reason) {
    var pid = profileId || treasureProfileId();
    var out = { pid: pid, at: 0, items: [], profile: treasureSavedMask(pid), reason: String(reason || '') };
    if (!pid) return out;
    var store = treasureSavedStore();
    var entry = store[pid];
    if (!entry || typeof entry !== 'object') return out;
    out.at = topNumOf(entry.at) || 0;
    var list = Array.isArray(entry.items) ? entry.items : [];
    out.items = list.slice(0, TREASURE_SAVED_MAX).filter(function (it) { return it && typeof it === 'object'; });
    return out;
  }

  function treasureSavedWrite(profileId, items, reason) {
    var pid = profileId || treasureProfileId();
    var out = { ok: false, why: '', count: 0, pid: pid, profile: treasureSavedMask(pid), reason: String(reason || ''), key: TREASURE_SAVED_KEY };
    if (!pid) { out.why = 'no-profile'; return out; }
    var list = [];
    var seen = {};
    (items || []).forEach(function (it) {
      var snap = treasureSavedSnapshotOf(it);
      if (!snap) return;
      var k = snap.suppressKey || (snap.instanceId ? ('id:' + snap.instanceId) : '');
      if (k === '' || seen[k]) return;
      seen[k] = true;
      list.push(snap);
    });
    list = list.slice(0, TREASURE_SAVED_MAX);
    var store = treasureSavedStore();
    store[pid] = { at: Date.now(), items: list };
    storageSet(TREASURE_SAVED_KEY, store);
    out.ok = true;
    out.count = list.length;
    return out;
  }

  function treasureTimeMsOf(v) {
    var n = topNumOf(v);
    if (n === null || !(n > 0)) return null;
    if (n > 100000000000) return n;
    if (n > 1000000000) return n * 1000;
    return null;
  }

  // 到期/状态判定的缺省「现在」：finishTime / rewardTime 都是官方服务器时间轴上的值，
  // 调用方没显式传 nowMs 时优先用服务器时钟（SearchSession._treasureNowMsOf），
  // 读不到才回退本地 Date.now()。本地时钟慢几秒时会白白把「已到点」判成「还没到」。
  function treasureNowMsDefault() {
    try {
      if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._treasureNowMsOf === 'function') {
        var v = SearchSession._treasureNowMsOf();
        if (typeof v === 'number' && isFinite(v) && v > 0) return v;
      }
    } catch (eNowT) { warnSwallowed('13-treasure-antique/treasureNowMsDefault', eNowT); }
    return Date.now();
  }

  // 宝藏状态提前改判留痕（SC-05）：两侧统一为「是否可操作 claim」二值（枚举不进两侧，原串进 extra）；
  // 只在本地把 time 提前改判为 claim（recomputed === true）时记录，tol 0。
  function treasureStateRecomputeCompare(item, rawKey, pass) {
    var raw = (rawKey === null || rawKey === undefined) ? '' : String(rawKey);
    var passKey = String((pass && pass.stateKey) || '');
    var itemKey = '';
    try { itemKey = truncText(String((item && (item.id || item.uid || item.instanceId)) || ''), 40); } catch (e0) { itemKey = ''; }
    ServerCompare.record('treasure-state-recompute', 'treasure state recompute ' + raw,
      (passKey === 'claim' ? 1 : 0), (raw === 'claim' ? 1 : 0), {
        tol: 0, throttleMs: 30000,
        localVia: 'treasureStatePass.recompute', serverVia: 'packet.stateKey',
        extra: { rawStateKey: raw, passKey: passKey, itemKey: itemKey }
      });
  }

  function treasureStatePass(item, nowMs) {
    var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : treasureNowMsDefault();
    var out = { expired: false, why: '', stateKey: '', recomputed: false, remainAt: null };
    if (!item || typeof item !== 'object') { out.expired = true; out.why = 'no-item'; return out; }
    out.stateKey = String(item.stateKey || item.state || '');
    if (out.stateKey === 'over') { out.expired = true; out.why = 'state-over'; return out; }
    var fin = treasureTimeMsOf(item.finishTime);
    var rew = treasureTimeMsOf(item.rewardTime);
    if (out.stateKey === 'time') {
      if (fin !== null && now >= fin) {
        out.stateKey = 'claim';
        out.recomputed = true;
        out.remainAt = (rew !== null) ? rew : fin;
        try { treasureStateRecomputeCompare(item, String(item.stateKey || item.state || ''), out); } catch (eCmpS) { warnSwallowed('13-treasure-antique/treasureStatePass', eCmpS); }
      } else {
        out.remainAt = fin;
      }
      if (rew !== null && now >= rew) { out.expired = true; out.why = 'reward-time-passed'; }
      return out;
    }
    if (out.stateKey === 'claim') {
      if (rew !== null) {
        out.remainAt = rew;
        if (now >= rew) { out.expired = true; out.why = 'reward-time-passed'; }
        return out;
      }
      if (fin !== null) {
        out.remainAt = fin;
        if (now >= fin && String(item.source || '') !== 'chat') { out.expired = true; out.why = 'finish-time-passed'; }
        return out;
      }
      return out;
    }
    if (out.stateKey === 'goto') { out.remainAt = null; return out; }
    return out;
  }

  function treasureSavedStale(item, nowMs) {
    var pass = treasureStatePass(item, nowMs);
    return !!pass.expired;
  }

  // 藏宝图品质按 decode 的官方筛选口径只有 5（金）与 4（紫）；聊天分享与候选过滤共用这一套。
  function treasureQualityGoldPurpleNumOf(n) {
    var v = topNumOf(n);
    return v === 4 || v === 5;
  }

  function treasureQualityNumOf(item) {
    if (!item || typeof item !== 'object') return null;
    var n = topNumOf(item.qualityNum);
    if (n !== null && isFinite(n) && n > 0) return n;
    var q = String(item.quality || '').toLowerCase();
    if (q === 'legend' || q === 'gold') return 5;
    if (q === 'purple') return 4;
    return null;
  }

  function treasureQualityGoldPurpleOf(item) {
    if (!item || typeof item !== 'object') return false;
    var n = treasureQualityNumOf(item);
    return treasureQualityGoldPurpleNumOf(n);
  }

  function treasureUsableOf(item, nowMs) {
    var out = { usable: false, stateKey: '', action: '', reason: '' };
    if (!item || typeof item !== 'object') { out.reason = 'no-item'; return out; }
    var pass = treasureStatePass(item, nowMs);
    out.stateKey = String(pass.stateKey || '');
    if (pass.expired) { out.reason = pass.why || 'expired'; return out; }
    if (out.stateKey === 'claim') {
      out.usable = true;
      out.action = (item.own === true) ? 'claim' : ((item.ally === true) ? 'help' : 'rob');
      out.reason = 'claim';
      return out;
    }
    if (out.stateKey === 'goto') {
      if (item.own === true) { out.usable = true; out.action = 'dispatch'; out.reason = 'own-goto'; return out; }
      out.reason = 'goto-not-started';
      return out;
    }
    if (out.stateKey === 'time') { out.reason = 'digging'; return out; }
    if (out.stateKey === 'over') { out.reason = 'over'; return out; }
    out.reason = 'unknown-state';
    return out;
  }

  function treasureLevelOf(item) {
    if (!item || typeof item !== 'object') return -1;
    var keys = ['starLevel', 'star_level', 'level', 'starLv'];
    for (var i = 0; i < keys.length; i++) {
      var n = topNumOf(item[keys[i]]);
      if (n !== null && isFinite(n) && n > 0) return n;
    }
    return -1;
  }

  function treasureQualitySortOf(item) {
    if (!item || typeof item !== 'object') return -1;
    var n = topNumOf(item.qualityNum);
    if (n !== null && isFinite(n) && n > 0) return n;
    var q = String(item.quality || '').toLowerCase();
    if (q === 'legend' || q === 'gold' || q === 'golden') return 5;
    if (q === 'purple') return 4;
    if (q === 'blue') return 3;
    if (q === 'green') return 2;
    if (q === 'white') return 1;
    var n2 = topNumOf(item.quality);
    if (n2 !== null && isFinite(n2) && n2 > 0) return n2;
    return -1;
  }

  function treasureRemainSortOf(item) {
    if (!item || typeof item !== 'object') return null;
    var n = topNumOf(item.remainAt);
    if (n !== null && isFinite(n) && n > 0) return n;
    var f = treasureTimeMsOf(item.finishTime);
    if (f !== null) return f;
    var r = treasureTimeMsOf(item.rewardTime);
    if (r !== null) return r;
    return null;
  }

  // 列表顺序：盟友 → 非盟友；同组按到期时间升序（未知最后），最后按稳定键。
  function treasureSortGroupOf(item) {
    if (!item || typeof item !== 'object') return 1;
    return (item.ally === true) ? 0 : 1;
  }
  function treasureSortCompare(a, b) {
    var ia = (a && a.__invalid === true) ? 1 : 0;
    var ib = (b && b.__invalid === true) ? 1 : 0;
    if (ia !== ib) return ia - ib;
    var ga = treasureSortGroupOf(a);
    var gb = treasureSortGroupOf(b);
    if (ga !== gb) return ga - gb;
    var ra = treasureRemainSortOf(a);
    var rb = treasureRemainSortOf(b);
    if (ra !== rb) {
      if (ra === null) return 1;
      if (rb === null) return -1;
      return ra - rb;
    }
    var ka = String((a && (a.suppressKey || a.id || a.instanceId)) || '');
    var kb = String((b && (b.suppressKey || b.id || b.instanceId)) || '');
    if (ka < kb) return -1;
    if (ka > kb) return 1;
    return 0;
  }

  function treasureMarkInactive(item, reason) {
    item.__invalid = true;
    item.__invalidReason = String(reason || '');
    if (reason === 'expired') item.statusText = '已失效';
    else if (!item.statusText) item.statusText = antiqueStatusTextOf(item.stateKey || item.state || '', item.own === true, item.ally === true, item);
    item.status = item.statusText;
    item.stateLabel = item.statusText;
    return item;
  }

  function treasureCandidatePass(item, stat, nowMs, inactiveOut) {
    var st = (stat && typeof stat === 'object') ? stat : {};
    if (!item || typeof item !== 'object') return false;
    if (item.own === true && (item.stateKey === 'goto' || item.state === 'goto')) {
      st.ownGotoSkipped = (st.ownGotoSkipped || 0) + 1;
      return false;
    }
    if (item.serverStateKey === undefined || item.serverStateKey === null || item.serverStateKey === '') {
      item.serverStateKey = String(item.stateKey || item.state || '');
    }
    var pass = treasureStatePass(item, nowMs);
    if (pass.recomputed) {
      st.stateRecomputed = (st.stateRecomputed || 0) + 1;
      item.state = pass.stateKey;
      item.stateKey = pass.stateKey;
      item.statusText = antiqueStatusTextOf(pass.stateKey, item.own === true, item.ally === true);
      item.status = item.statusText;
      item.stateLabel = item.statusText;
      item.completed = (pass.stateKey === 'claim');
    }
    if (pass.expired) {
      st.droppedExpired = (st.droppedExpired || 0) + 1;
      if (Array.isArray(inactiveOut) && !isTreasureSuppressed(item)) inactiveOut.push(treasureMarkInactive(item, 'expired'));
      return false;
    }
    if (pass.remainAt !== null) item.remainAt = pass.remainAt;
    // 已被帮助 / 已被劫掠（含自己已操作、他人已帮助、掠夺次数用尽）的条目不再展示与自动执行。
    var doneSkip = '';
    if (item.own !== true) {
      if (item.ally === true) {
        if (item.helperSelf === true) doneSkip = 'helped-self';
        else if (item.helpedAny === true) doneSkip = 'helped-any';
      } else {
        if (item.robberSelf === true) doneSkip = 'raided-self';
        else if (item.helpedAny === true) doneSkip = 'helped-any';
        else if (item.robLimit === true) doneSkip = 'raid-limit';
      }
    }
    if (doneSkip !== '') {
      st.droppedDone = (st.droppedDone || 0) + 1;
      if (Array.isArray(inactiveOut) && !isTreasureSuppressed(item)) inactiveOut.push(treasureMarkInactive(item, doneSkip));
      return false;
    }
    if (isTreasureSuppressed(item)) {
      st.suppressed = (st.suppressed || 0) + 1;
      st.droppedSuppressed = (st.droppedSuppressed || 0) + 1;
      return false;
    }
    var goldPurple = treasureQualityGoldPurpleOf(item);
    if (item.ally === true && item.own !== true) {
      if (!goldPurple) {
        st.allyQualityFiltered = (st.allyQualityFiltered || 0) + 1;
        st.qualityFiltered = (st.qualityFiltered || 0) + 1;
        return false;
      }
      return true;
    }
    if (item.own !== true) {
      if (!goldPurple && !item.markedRob) {
        st.robQualityFiltered = (st.robQualityFiltered || 0) + 1;
        st.qualityFiltered = (st.qualityFiltered || 0) + 1;
        return false;
      }
      return true;
    }
    return true;
  }

  function treasureFilterCandidates(items, nowMs, stat) {
    var st = (stat && typeof stat === 'object') ? stat : { suppressed: 0, qualityFiltered: 0 };
    var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : treasureNowMsDefault();
    var out = [];
    (items || []).forEach(function (it) {
      if (treasureCandidatePass(it, st, now)) out.push(it);
    });
    return { items: out, stat: st };
  }

  function treasureDailyToday() {
    var today = localDateKey();
    var raw = storageGet(TREASURE_DAILY_KEY, null);
    var store = (raw && typeof raw === 'object') ? raw : {};
    var pid = treasureProfileId();
    var entry = pid && store[pid] && typeof store[pid] === 'object' ? store[pid] : {};
    if (entry.date !== today) {
      entry = { date: today, protectUsed: 0, robUsed: 0 };
      runtime.treasureDaily = { date: today, protectUsed: 0, robUsed: 0 };
      if (pid) {
        store[pid] = entry;
        storageSet(TREASURE_DAILY_KEY, store);
      }
    } else {
      runtime.treasureDaily = {
        date: today,
        protectUsed: (typeof entry.protectUsed === 'number' && isFinite(entry.protectUsed)) ? entry.protectUsed : 0,
        robUsed: (typeof entry.robUsed === 'number' && isFinite(entry.robUsed)) ? entry.robUsed : 0
      };
    }
    return runtime.treasureDaily;
  }

  // ---- 每日宝藏操作流水（帮助 / 抢劫）：按「档案 + 本地日」落盘，跨重载保留 ----
  // 与 TREASURE_DAILY_KEY 分开：那个是「今天还能做几次」的门禁计数（protectUsed/robUsed），
  // 这个是「今天做过什么」的流水 —— 动作 / 掩码 / 目标 / 坐标 / 来源 / 结果。
  // 结果先落 sent（autoSend 发包即记），回包到了再改同一条为 ok（code===0）或 failed（code!=0）。
  // 结构：{ version: 1, entries: { [profileId]: { date: 'YYYY-MM-DD', ops: [...] } } }。
  // 只记 help / rob（reward 领取不入流水）；跨天第一次读写即清空旧日记录（保留空数组）；
  // 每天最多留最近 TREASURE_OPS_MAX 条（超出截掉最旧）；id 只存掩码，不落全量 id。
  var TREASURE_OPS_KEY = 'sgbh_treasure_ops_v1';
  var TREASURE_OPS_MAX = 200;
  var TREASURE_OPS_TARGET_MAX = 24;
  var TREASURE_OPS_ACTIONS = { help: true, rob: true };
  // 跨天复位的「已尝试落盘」标记：同一天同一档案只写一次，写失败也不每拍重试。
  var _treasureOpsResetStamp = '';

  function treasureOpsProfileKey() {
    var pid = '';
    try { pid = String(treasureProfileId() || '').trim(); } catch (ePid) { pid = ''; }
    // 档案读不到时用固定兜底桶：换账号绝不混账，也不把流水丢掉。
    return pid !== '' ? pid : '_';
  }

  function treasureOpsStoreRead() {
    var raw = null;
    try { raw = storageGet(TREASURE_OPS_KEY, null); } catch (eR) { warnSwallowed('13-treasure-antique/treasureOpsStoreRead', eR); }
    // GM_getValue 某些实现返回同一对象引用：深拷贝一份再改，避免「没落盘却已在内存里生效」。
    var clone = (raw && typeof raw === 'object') ? treasureCloneJson(raw, null) : null;
    if (clone && clone.entries && typeof clone.entries === 'object') {
      if (typeof clone.version !== 'number') clone.version = 1;
      return clone;
    }
    return { version: 1, entries: {} };
  }

  function treasureOpsStoreWrite(store) {
    try {
      return storageSet(TREASURE_OPS_KEY, store) === true;
    } catch (eW) {
      // 写失败不影响发包：storageSet 自带节流 WARN，这里只兜住异常本身。
      warnSwallowed('13-treasure-antique/treasureOpsStoreWrite', eW);
      return false;
    }
  }

  // ---- 宝藏操作历史（跨天保留）：独立 key，结构 { version: 1, entries: { [profileKey]: [record,...] } } ----
  // 与当天流水（TREASURE_OPS_KEY）分开：那个跨天清旧日，这个跨天不清，供宝藏面板看历史。
  // 每档案最多留最近 TREASURE_OPS_HISTORY_MAX 条（超出截掉最旧），记录在当天 record 基础上多一个
  // date（记录本地日），隐私口径同当天流水（只落 idMask / target 截 24 字）。
  var TREASURE_OPS_HISTORY_KEY = 'sgbh_treasure_ops_history_v1';
  var TREASURE_OPS_HISTORY_MAX = 300;
  var TREASURE_OPS_HISTORY_TTL_MS = 10 * 60 * 60 * 1000;

  function treasureOpsHistoryStoreRead() {
    var raw = null;
    try { raw = storageGet(TREASURE_OPS_HISTORY_KEY, null); } catch (eR) { warnSwallowed('13-treasure-antique/treasureOpsHistoryStoreRead', eR); }
    var clone = (raw && typeof raw === 'object') ? treasureCloneJson(raw, null) : null;
    if (clone && clone.entries && typeof clone.entries === 'object' && !Array.isArray(clone.entries)) {
      if (typeof clone.version !== 'number') clone.version = 1;
      return clone;
    }
    return { version: 1, entries: {} };
  }

  function treasureOpsHistoryStoreWrite(store) {
    try {
      return storageSet(TREASURE_OPS_HISTORY_KEY, store) === true;
    } catch (eW) {
      warnSwallowed('13-treasure-antique/treasureOpsHistoryStoreWrite', eW);
      return false;
    }
  }

  function treasureOpsHistoryPruneList(list, nowMs) {
    var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (!o || typeof o !== 'object') continue;
      var at = (typeof o.at === 'number' && isFinite(o.at)) ? o.at : NaN;
      if (!isFinite(at) || at <= 0) continue;
      if ((now - at) < TREASURE_OPS_HISTORY_TTL_MS) out.push(o);
    }
    return out;
  }

  function treasureOpsHistoryPruneStore(store, nowMs) {
    if (!store || !store.entries || typeof store.entries !== 'object') return false;
    var changed = false;
    Object.keys(store.entries).forEach(function (pid) {
      var list = store.entries[pid];
      if (!Array.isArray(list)) { delete store.entries[pid]; changed = true; return; }
      var next = treasureOpsHistoryPruneList(treasureOpsHistoryDedupe(list), nowMs);
      if (next.length !== list.length) changed = true;
      if (next.length === 0) { delete store.entries[pid]; changed = true; }
      else store.entries[pid] = next;
    });
    return changed;
  }

  // 所有历史写路径走这里：读最新 → 清理超过 10 小时的旧记录 → 只动当前档案那一桶 → 超上限截掉最旧 → 写盘。
  // 回调返回 false 且没有清理变化时：不落盘、也不给当前档案建空桶。
  function treasureOpsHistoryMutate(fn) {
    var pid = treasureOpsProfileKey();
    var store = treasureOpsHistoryStoreRead();
    var pruned = treasureOpsHistoryPruneStore(store, Date.now());
    var list = store.entries[pid];
    if (!Array.isArray(list)) list = [];
    var keep = fn(list, pid);
    if (keep === false && !pruned) return list;
    if (list.length > TREASURE_OPS_HISTORY_MAX) list = list.slice(list.length - TREASURE_OPS_HISTORY_MAX);
    if (list.length > 0 || Array.isArray(store.entries[pid]) || keep !== false) store.entries[pid] = list;
    treasureOpsHistoryStoreWrite(store);
    return list;
  }

  // 当天 record → 历史 record：浅拷一份 + 补 date（记录时刻的本地日）。
  function treasureOpsHistoryRecOf(rec, dateStr) {
    var copy = null;
    try { copy = treasureCloneJson(rec, null); } catch (eCp) { copy = null; }
    if (!copy || typeof copy !== 'object') copy = {};
    copy.date = String(dateStr || localDateKey());
    return copy;
  }

  function treasureOpsHistoryKeyOf(o) {
    if (!o || typeof o !== 'object') return '';
    var act = String(o.action || '');
    var mask = String(o.idMask || '');
    if (!act || !mask) return '';
    return String(o.date || '') + '|' + act + '|' + mask;
  }

  // 同一天同一动作同一目标只保留最新一条（重试合并为一条；旧存档重复读时合并）。
  function treasureOpsHistoryDedupe(list) {
    var last = {};
    var i, k;
    for (i = 0; i < list.length; i++) { k = treasureOpsHistoryKeyOf(list[i]); if (k) last[k] = i; }
    var out = [];
    for (i = 0; i < list.length; i++) {
      k = treasureOpsHistoryKeyOf(list[i]);
      if (!k || last[k] === i) out.push(list[i]);
    }
    return out;
  }

  // 当前档案的历史记录：按 at 倒序（新在前）；limit 是正整数才截断；无记录返回 []。
  // 读时清理超过 10 小时的记录并写回（过期清理）；其余字段只读。
  function treasureOpsHistoryOf(reason, limit) {
    var out = [];
    try {
      var pid = treasureOpsProfileKey();
      var store = treasureOpsHistoryStoreRead();
      var pruned = treasureOpsHistoryPruneStore(store, Date.now());
      if (pruned) treasureOpsHistoryStoreWrite(store);
      var list = store.entries[pid];
      if (!Array.isArray(list)) return [];
      list = treasureOpsHistoryDedupe(list);
      for (var i = list.length - 1; i >= 0; i--) {
        var o = list[i];
        if (!o || typeof o !== 'object') continue;
        out.push(o);
      }
      // 先倒序再按 at 稳定排序：同 at 时后写入的排前面。
      out.sort(function (a, b) { return (Number(b.at) || 0) - (Number(a.at) || 0); });
      if (typeof limit === 'number' && isFinite(limit) && limit > 0) out = out.slice(0, Math.floor(limit));
    } catch (eOf) {
      warnSwallowed('13-treasure-antique/treasureOpsHistoryOf', eOf);
      return [];
    }
    return out;
  }

  // 历史汇总（当前档案全量，不受 UI 只显示最近 100 条影响）：
  // { total, ok, failed, sent, help:{sent,ok,failed}, rob:{...}, last:[最近在前，最多 5] }。
  function treasureOpsHistorySummary(reason) {
    var recs = treasureOpsHistoryOf(reason);
    var out = {
      total: recs.length, ok: 0, failed: 0, sent: 0,
      help: treasureOpsEmptyBucket(), rob: treasureOpsEmptyBucket(), last: []
    };
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (!r || typeof r !== 'object') continue;
      var res = (r.result === 'ok') ? 'ok' : ((r.result === 'failed') ? 'failed' : 'sent');
      out[res]++;
      var b = (r.action === 'rob') ? out.rob : ((r.action === 'help') ? out.help : null);
      if (b) b[res]++;
    }
    out.last = recs.slice(0, 5);
    return out;
  }

  function treasureOpsMirror(ent, today, pid) {
    runtime.treasureDailyOps = {
      date: (ent && ent.date) ? ent.date : today,
      profile: pid,
      count: (ent && ent.ops) ? ent.ops.length : 0,
      ops: (ent && ent.ops) ? ent.ops.slice() : []
    };
  }

  // 所有写路径都走这里：读最新 → 改 → 剪旧日 / 超上限 → 写盘 → 刷镜像。
  // 回调拿到的一定是「当天 + 当前档案」的条目（不存在就建空壳）。
  function treasureOpsMutate(fn) {
    var today = localDateKey();
    var pid = treasureOpsProfileKey();
    var store = treasureOpsStoreRead();
    var keys = Object.keys(store.entries);
    for (var i = 0; i < keys.length; i++) {
      var other = store.entries[keys[i]];
      if (other && typeof other === 'object' && other.date === today) continue;
      // 跨天：当前档案留一个空壳，其余档案的旧日流水直接丢掉（不随账号数膨胀）。
      if (keys[i] === pid) store.entries[keys[i]] = { date: today, ops: [] };
      else delete store.entries[keys[i]];
    }
    var ent = store.entries[pid];
    if (!ent || typeof ent !== 'object') ent = store.entries[pid] = { date: today, ops: [] };
    if (ent.date !== today) ent.date = today;
    if (!Array.isArray(ent.ops)) ent.ops = [];
    fn(ent, today, pid);
    if (ent.ops.length > TREASURE_OPS_MAX) ent.ops = ent.ops.slice(ent.ops.length - TREASURE_OPS_MAX);
    treasureOpsStoreWrite(store);
    treasureOpsMirror(ent, today, pid);
    return ent;
  }

  // 当天当前档案的流水（读路径）：日期不是今天就在此复位成空（同一档案同一天只尝试写一次）。
  function treasureDailyOpsOf(reason) {
    var today = localDateKey();
    var pid = treasureOpsProfileKey();
    var store = treasureOpsStoreRead();
    var ent = store.entries[pid];
    if (ent && typeof ent === 'object' && ent.date === today && Array.isArray(ent.ops)) {
      treasureOpsMirror(ent, today, pid);
      return ent.ops.slice();
    }
    var stamp = today + '|' + pid;
    if (_treasureOpsResetStamp !== stamp) {
      _treasureOpsResetStamp = stamp;
      try {
        var reset = treasureOpsMutate(function () { });
        return (reset.ops || []).slice();
      } catch (eReset) { warnSwallowed('13-treasure-antique/treasureDailyOpsOf', eReset); }
    }
    treasureOpsMirror(null, today, pid);
    return [];
  }

  function treasureOpsEmptyBucket() { return { sent: 0, ok: 0, failed: 0 }; }

  // 当天当前档案的汇总：{ date, total, help:{sent,ok,failed}, rob:{...}, last:[最近在前] }。
  function treasureDailyOpsSummary(reason) {
    var ops = treasureDailyOpsOf(reason);
    var out = {
      date: localDateKey(),
      profile: treasureOpsProfileKey(),
      total: ops.length,
      help: treasureOpsEmptyBucket(),
      rob: treasureOpsEmptyBucket(),
      last: []
    };
    for (var i = 0; i < ops.length; i++) {
      var o = ops[i];
      if (!o || typeof o !== 'object') continue;
      var b = (o.action === 'rob') ? out.rob : ((o.action === 'help') ? out.help : null);
      if (!b) continue;
      if (o.result === 'ok') b.ok++;
      else if (o.result === 'failed') b.failed++;
      else b.sent++;
    }
    var tail = ops.slice(-5);
    for (var j = tail.length - 1; j >= 0; j--) {
      var t = tail[j];
      if (!t || typeof t !== 'object') continue;
      out.last.push({
        at: (typeof t.at === 'number' && isFinite(t.at)) ? t.at : 0,
        time: String(t.time || ''), action: String(t.action || ''),
        idMask: String(t.idMask || ''), target: String(t.target || ''),
        result: String(t.result || ''), code: (typeof t.code === 'number') ? t.code : null
      });
    }
    return out;
  }

  // 时间戳 → HH:MM:SS，与 localDateKey 同口径（UTC+8 固定时区），保证「日期 + 时刻」永远自洽。
  function treasureOpsTimeOf(ms) {
    var d = new Date(((typeof ms === 'number' && isFinite(ms)) ? ms : Date.now()) + 8 * 3600 * 1000);
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    return p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ':' + p2(d.getUTCSeconds());
  }

  // 目标名只留前 24 字（roleName → ownerText → owner 依次回落），绝不落完整 id。
  function treasureOpsTargetOf(item) {
    if (!item || typeof item !== 'object') return '';
    var keys = ['roleName', 'ownerText', 'owner', 'ownerName', 'name'];
    for (var i = 0; i < keys.length; i++) {
      var v = null;
      try { v = item[keys[i]]; } catch (eF) { v = null; }
      if (v === null || v === undefined) continue;
      var s = '';
      try { s = String(v).trim(); } catch (eS) { s = ''; }
      if (s === '') continue;
      return s.length > TREASURE_OPS_TARGET_MAX ? s.slice(0, TREASURE_OPS_TARGET_MAX) : s;
    }
    return '';
  }

  function treasureOpsNumOf(item, key) {
    if (!item || typeof item !== 'object') return null;
    var v = null;
    try { v = item[key]; } catch (eF) { v = null; }
    if (typeof v === 'number' && isFinite(v)) return v;
    var n = null;
    try { n = topNumOf(v); } catch (eT) { n = null; }
    return (typeof n === 'number' && isFinite(n)) ? n : null;
  }

  function treasureOpsFromSavedOf(item) {
    if (!item || typeof item !== 'object') return false;
    if (item.fromSaved === true) return true;
    var src = '';
    try { src = String(item.source || ''); } catch (eSrc) { src = ''; }
    return src === 'saved';
  }

  // 来源：调用方（52b）若把 savedVia 放进 item 就用它；否则按 fromSaved 推断（saved / live）。
  function treasureOpsSavedViaOf(item, fromSaved) {
    var raw = '';
    try {
      var v = (item && typeof item === 'object') ? item.savedVia : null;
      if (v !== null && v !== undefined) raw = String(v).slice(0, 24);
    } catch (eV) { raw = ''; }
    if (raw !== '') return raw;
    return fromSaved ? 'saved' : 'live';
  }

  // 从尾部找「还是 sent 状态」的同类记录（回包/抛错都只改这一条，不新增行）。
  function treasureOpsIndexOfSent(ops, act, idMask, at) {
    for (var i = ops.length - 1; i >= 0; i--) {
      var o = ops[i];
      if (!o || o.action !== act || o.result !== 'sent') continue;
      if (at !== null && at !== undefined && o.at !== at) continue;
      if (idMask !== '' && String(o.idMask || '') !== idMask) continue;
      return i;
    }
    return -1;
  }

  // autoSend 真要发包了才记：发出去即落一条 result:'sent'（响应到达前就可见），
  // 返回 { ok, at, idMask }；reward / 未知 action 直接返回 null（不入流水）。
  function treasureDailyOpsRecordSent(action, item, idMask, reason) {
    var act = String(action || '').toLowerCase();
    if (!TREASURE_OPS_ACTIONS[act]) return null;
    var now = Date.now();
    var fromSaved = treasureOpsFromSavedOf(item);
    var rawId = '';
    try { rawId = (item && typeof item === 'object') ? idTextOf(item.id !== undefined && item.id !== null ? item.id : item.id64) : ''; } catch (eId) { rawId = ''; }
    var mask = String(idMask || '');
    if (mask === '' && rawId !== '') mask = maskMiddle(rawId);
    var rec = {
      at: now,
      time: treasureOpsTimeOf(now),
      action: act,
      idMask: mask,
      target: treasureOpsTargetOf(item),
      x: treasureOpsNumOf(item, 'x'),
      y: treasureOpsNumOf(item, 'y'),
      gridX: treasureOpsNumOf(item, 'gridX'),
      gridY: treasureOpsNumOf(item, 'gridY'),
      fromSaved: fromSaved,
      savedVia: treasureOpsSavedViaOf(item, fromSaved),
      result: 'sent',
      code: null,
      err: ''
    };
    var out = { ok: false, at: now, idMask: mask };
    try {
      treasureOpsMutate(function (ent) {
        ent.ops.push(rec);
        out.ok = true;
      });
    } catch (eSent) {
      // 流水写失败不影响发包（调用方已把包发出去）。
      warnSwallowed('13-treasure-antique/treasureDailyOpsRecordSent', eSent);
    }
    // 历史（跨天保留）：同一份记录 + date，独立 key；写失败同样不影响发包。
    try {
      var hrec = treasureOpsHistoryRecOf(rec, localDateKey());
      treasureOpsHistoryMutate(function (list) {
        var k = treasureOpsHistoryKeyOf(hrec);
        for (var i = list.length - 1; i >= 0; i--) {
          if (k && treasureOpsHistoryKeyOf(list[i]) === k) { list[i] = hrec; return true; }
        }
        list.push(hrec);
        return true;
      });
    } catch (eHist) { warnSwallowed('13-treasure-antique/treasureDailyOpsRecordSent#history', eHist); }
    return out;
  }

  // 发包那一调用抛错：把刚记的 sent 改判 failed（带 err），保持 at/time 不变。
  function treasureDailyOpsRecordSendFailed(action, at, idMask, err) {
    var act = String(action || '').toLowerCase();
    if (!TREASURE_OPS_ACTIONS[act]) return false;
    var text = (err === null || err === undefined) ? '' : String(err).slice(0, 80);
    var hit = false;
    var atVal = (typeof at === 'number' && isFinite(at)) ? at : null;
    try {
      treasureOpsMutate(function (ent) {
        var i = treasureOpsIndexOfSent(ent.ops, act, String(idMask || ''), atVal);
        if (i < 0) return;
        ent.ops[i].result = 'failed';
        ent.ops[i].code = null;
        ent.ops[i].err = text;
        hit = true;
      });
    } catch (eF) { warnSwallowed('13-treasure-antique/treasureDailyOpsRecordSendFailed', eF); }
    // 历史同步改判：按 action + idMask + at 找那条 sent；找不到就什么也不做（不新增、不建桶）。
    try {
      treasureOpsHistoryMutate(function (list) {
        var i = treasureOpsIndexOfSent(list, act, String(idMask || ''), atVal);
        if (i < 0) return false;
        list[i].result = 'failed';
        list[i].code = null;
        list[i].err = text;
        return true;
      });
    } catch (eHf) { warnSwallowed('13-treasure-antique/treasureDailyOpsRecordSendFailed#history', eHf); }
    return hit;
  }

  // 回包更新：code===0 → ok、code 非 0 → failed，只改同一条 sent（at/time 不动、不新增行）。
  // 重复回包只改最近一条 matching；连 matching 都没有（重载后 / 流水被截掉）才补一条最小记录。
  function treasureDailyOpsRecordReply(action, idMask, ok, code) {
    var act = String(action || '').toLowerCase();
    if (!TREASURE_OPS_ACTIONS[act]) return { updated: false, added: false };
    var mask = String(idMask || '');
    var res = (ok === true) ? 'ok' : 'failed';
    var codeVal = (typeof code === 'number' && isFinite(code)) ? code : null;
    var out = { updated: false, added: false };
    var now = Date.now();
    try {
      treasureOpsMutate(function (ent) {
        var i = treasureOpsIndexOfSent(ent.ops, act, mask, null);
        if (i < 0) {
          for (var j = ent.ops.length - 1; j >= 0; j--) {
            var o = ent.ops[j];
            if (!o || o.action !== act) continue;
            if (mask !== '' && String(o.idMask || '') !== mask) continue;
            i = j;
            break;
          }
        }
        if (i >= 0) {
          ent.ops[i].result = res;
          ent.ops[i].code = codeVal;
          if (res === 'failed') ent.ops[i].err = String(ent.ops[i].err || '');
          out.updated = true;
          return;
        }
        // 没有任何 matching：补一条最小记录（时间取回包时刻），保证回包结果仍记进当天。
        ent.ops.push({
          at: now, time: treasureOpsTimeOf(now), action: act, idMask: mask, target: '',
          x: null, y: null, gridX: null, gridY: null, fromSaved: false, savedVia: '',
          result: res, code: codeVal, err: '', replyOnly: true
        });
        out.added = true;
      });
    } catch (eRep) { warnSwallowed('13-treasure-antique/treasureDailyOpsRecordReply', eRep); }
    // 历史同步改判：优先把最近一条 sent 改 ok/failed（at/time/date 不动）；没有 sent 就找最近一条
    // 同 action+idMask 的记录更新；再没有（历史空 / 旧记录已被截掉）才补一条最小记录 ——
    // 补出来的那条之后会被重复回包命中，所以不会无限新增。
    try {
      treasureOpsHistoryMutate(function (list) {
        var i = treasureOpsIndexOfSent(list, act, mask, null);
        if (i < 0) {
          for (var j = list.length - 1; j >= 0; j--) {
            var o = list[j];
            if (!o || o.action !== act) continue;
            if (mask !== '' && String(o.idMask || '') !== mask) continue;
            i = j;
            break;
          }
        }
        if (i >= 0) {
          list[i].result = res;
          list[i].code = codeVal;
          if (res === 'failed') list[i].err = String(list[i].err || '');
          return true;
        }
        list.push({
          at: now, time: treasureOpsTimeOf(now), date: localDateKey(), action: act, idMask: mask, target: '',
          x: null, y: null, gridX: null, gridY: null, fromSaved: false, savedVia: '',
          result: res, code: codeVal, err: '', replyOnly: true
        });
        return true;
      });
    } catch (eHr) { warnSwallowed('13-treasure-antique/treasureDailyOpsRecordReply#history', eHr); }
    return out;
  }

  // 宝藏会话内自动执行 Reward/Help/Rob；Dig/Upgrade/Summon 仍待放开（AntiqueProto.PROTO_PENDING）
  var ANTIQUE_MODULE_KEY = 'chunks:///_virtual/antique_data.ts';
  var ANTIQUE_STATE_ENUM_CACHE = { read: false, value: null };

  function antiqueLogicWin() {
    var disc = runtime.discovered;
    return (disc && disc.logicWin) ? disc.logicWin : null;
  }

  function antiqueCc() {
    try {
      var win = antiqueLogicWin();
      if (win && win.cc) return win.cc;
    } catch (e0) { warnSwallowed('13-treasure-antique/antiqueCc', e0); }
    try {
      var ctx = FrameDiscovery.getLogicCtx();
      if (ctx && ctx.cc) return ctx.cc;
    } catch (e1) { warnSwallowed('13-treasure-antique/antiqueCc', e1); }
    return null;
  }

  function safeFieldOf(obj, key) {
    if (!obj || typeof obj !== 'object') return undefined;
    try { return obj[key]; } catch (e) { return undefined; }
  }

  function antiqueExportOf(name, hints) {
    var out = { found: false, value: null, via: '' };
    var win = antiqueLogicWin();
    if (!win) return out;
    try {
      var cc = antiqueCc();
      if (cc && cc[name] !== undefined && cc[name] !== null) {
        out.found = true; out.value = cc[name]; out.via = 'cc-name';
        return out;
      }
    } catch (e0) { warnSwallowed('13-treasure-antique/antiqueExportOf', e0); }
    try {
      var v = sysExportOfTop(win, name, hints || protoPathHintsOf(name));
      if (v !== null && v !== undefined) {
        out.found = true; out.value = v; out.via = 'sys';
        return out;
      }
    } catch (e1) { warnSwallowed('13-treasure-antique/antiqueExportOf', e1); }
    return out;
  }

  function antiqueSingletonOf(name, hints) {
    var exp = antiqueExportOf(name, hints);
    var out = { found: false, inst: null, via: '', exportVia: exp.via || '', name: String(name || '') };
    if (!exp.found) return out;
    var cls = exp.value;
    var viaKey = '';
    var inst = null;
    try { if (cls && cls._data !== undefined && cls._data !== null) { inst = cls._data; viaKey = '_data'; } } catch (e0) { inst = null; }
    if (!inst) { try { if (cls && cls.data !== undefined && cls.data !== null) { inst = cls.data; viaKey = 'data'; } } catch (e1) { inst = null; } }
    if (!inst) { try { if (cls && cls.Instance !== undefined && cls.Instance !== null) { inst = cls.Instance; viaKey = 'Instance'; } } catch (e2) { inst = null; } }
    if (!inst) { try { if (cls && cls.instance !== undefined && cls.instance !== null) { inst = cls.instance; viaKey = 'instance'; } } catch (e3) { inst = null; } }
    if (!inst) { try { if (cls && cls._instance !== undefined && cls._instance !== null) { inst = cls._instance; viaKey = '_instance'; } } catch (e4) { inst = null; } }
    if (!inst) { inst = cls; viaKey = 'export-self'; }
    out.found = true;
    out.inst = inst;
    out.via = (exp.via || '') + '/' + viaKey;
    return out;
  }

  function antiqueDataOf() {
    var out = {
      found: false, data: null, raid: null,
      moduleKey: ANTIQUE_MODULE_KEY, via: '', dataVia: '', exportVia: '',
      errors: []
    };
    try {
      var sing = antiqueSingletonOf('AntiqueData', PROTO_EXPORT_PATH_HINTS.AntiqueData);
      out.via = sing.via || '';
      out.dataVia = sing.via || '';
      out.exportVia = sing.exportVia || '';
      if (!sing.found || !sing.inst) {
        out.errors.push('AntiqueData export not found');
        return out;
      }
      out.found = true;
      out.data = sing.inst;
      try { out.raid = sing.inst.RaidData || sing.inst._RaidData || null; } catch (eR) {
        out.errors.push('RaidData read failed: ' + errMsgOf(eR));
        out.raid = null;
      }
      return out;
    } catch (e) {
      out.errors.push('antiqueDataOf: ' + errMsgOf(e));
      return out;
    }
  }

  function antiqueStateEnumOf() {
    if (ANTIQUE_STATE_ENUM_CACHE.read) return ANTIQUE_STATE_ENUM_CACHE.value;
    ANTIQUE_STATE_ENUM_CACHE.read = true;
    try {
      var exp = antiqueExportOf('AntiqueRaidItemData_Self_StateType', PROTO_EXPORT_PATH_HINTS.AntiqueRaidItemData_Self_StateType);
      if (exp.found && exp.value && typeof exp.value === 'object') ANTIQUE_STATE_ENUM_CACHE.value = exp.value;
    } catch (e) { warnSwallowed('13-treasure-antique/antiqueStateEnumOf', e); ANTIQUE_STATE_ENUM_CACHE.value = null; }
    return ANTIQUE_STATE_ENUM_CACHE.value;
  }

  function antiqueStateKeyOf(v, rawMsgState) {
    if (v === null || v === undefined) return '';
    var s = '';
    try { s = (typeof v === 'string') ? v : String(v); } catch (e0) { s = ''; }
    if (/^(claim|goto|time|over)$/i.test(s)) return s.toLowerCase();
    var n = topNumOf(v);
    if (n === null) return '';
    if (!rawMsgState) {
      var en = antiqueStateEnumOf();
      if (en) {
        try {
          var back = en[n];
          if (typeof back === 'string' && /^(claim|goto|time|over)$/i.test(back)) return back.toLowerCase();
        } catch (e1) { warnSwallowed('13-treasure-antique/antiqueStateKeyOf', e1); }
      }
      switch (n) {
        case 0: return 'claim';
        case 1: return 'goto';
        case 2: return 'time';
        case 3: return 'over';
        default: return '';
      }
    }
    switch (n) {
      case 0: case 1: return 'goto';
      case 2: return 'time';
      case 3: return 'claim';
      case 4: return 'over';
      default: return '';
    }
  }

  function antiqueQualityOf(input) {
    var out = { num: null, key: '', label: '', via: '', cfg: null };
    if (input === null || input === undefined) return out;
    var num = null;
    if (typeof input === 'object') {
      out.cfg = input;
      num = topNumOf(safeFieldOf(input, 'quality'));
      if (num === null) {
        var inner = safeFieldOf(input, 'cfg');
        if (inner && typeof inner === 'object') num = topNumOf(safeFieldOf(inner, 'quality'));
      }
    } else {
      num = topNumOf(input);
    }
    if (num === null || !isFinite(num) || num <= 0) return out;
    out.num = num;
    out.via = 'cfg.quality';
    out.key = (num >= 6) ? 'legend' : (num === 5 ? 'gold' : (num === 4 ? 'purple' : ''));
    try {
      var cc = antiqueCc();
      var cu = (cc && cc.ConfigUtils) ? cc.ConfigUtils : antiqueExportOf('ConfigUtils', protoPathHintsOf('ConfigUtils')).value;
      if (cu && typeof cu.GetLangContent === 'function') {
        var t = String(cu.GetLangContent('EQUIP_QUALITY_' + Math.round(num)) || '');
        if (t && !/EQUIP_QUALITY/i.test(t)) out.label = truncText(t, 12);
      }
    } catch (e0) { warnSwallowed('13-treasure-antique/antiqueQualityOf', e0); }
    return out;
  }

  // 奖励物品名：配置表名优先（CfgItem.name / lName），读不到返回 ''（不带「物品#id」兜底）。
  function antiqueRewardItemNameOf(metaId) {
    var id = (metaId === null || metaId === undefined) ? '' : String(metaId).trim();
    if (id === '') return '';
    try {
      var win = antiqueLogicWin();
      var cu = win ? cfgUtilsTop(win) : null;
      var key = win ? cfgEnumKeyTop(win, 'Item') : '';
      var row = null;
      if (cu && key && typeof cu.GetRawConfigById === 'function') {
        var idNum = Number(id);
        row = cu.GetRawConfigById(key, isFinite(idNum) ? idNum : id);
      }
      if (row) {
        var fs = ['name', 'lName', 'nameKey'];
        for (var i = 0; i < fs.length; i++) {
          var raw = safeFieldOf(row, fs[i]);
          if (raw === null || raw === undefined || raw === '') continue;
          var t = cfgRowLangTextTop(win, cu, raw);
          if (t.value !== '') return truncText(t.value, 16);
        }
      }
      // 资源/货币奖励（resRewards）：官方 reward_data.ts · RewardData.getRewardType 按 metaId 去前导零后的位数
      // 分类型（RewardTypeMap：1|2 → Resource），资源走 ResStatistics（GetResStatisticsConfigByCurrType → row.key）。
      var digits = id.replace(/^0+/, '');
      if (digits.length === 1 || digits.length === 2) {
        var rsKey = cfgEnumKeyTop(win, 'ResStatistics');
        var rows = null;
        try { if (cu && rsKey && typeof cu.GetCfgRawList === 'function') rows = cu.GetCfgRawList(rsKey); } catch (eRs) { rows = null; }
        if (rows && typeof rows.length === 'number') {
          for (var ri = 0; ri < rows.length; ri++) {
            var rr = rows[ri];
            if (!rr || typeof rr !== 'object') continue;
            if (String(safeFieldOf(rr, 'currencyType')) !== String(Number(digits))) continue;
            var lk = safeFieldOf(rr, 'key');
            if (lk === null || lk === undefined || lk === '') continue;
            var rt = cfgRowLangTextTop(win, cu, lk);
            if (rt.value !== '') return truncText(rt.value, 16);
          }
        }
      }
    } catch (e0) { warnSwallowed('13-treasure-antique/antiqueRewardItemNameOf', e0); }
    return '';
  }

  // msg.rewards 项（{baseItem:{metaId,count},robCount,protectCount}）→ 与游戏一致的数量：count - robCount，>0 才留。
  function antiqueRewardsOfMsg(msg) {
    var out = [];
    if (!msg || typeof msg !== 'object') return out;
    var list = safeFieldOf(msg, 'rewards');
    if (!list || typeof list.length !== 'number') return out;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || typeof it !== 'object') continue;
      var base = safeFieldOf(it, 'baseItem');
      var metaId = '';
      var count = null;
      if (base && typeof base === 'object') {
        metaId = String(safeFieldOf(base, 'metaId') === null || safeFieldOf(base, 'metaId') === undefined ? '' : safeFieldOf(base, 'metaId'));
        count = topNumOf(safeFieldOf(base, 'count'));
      } else {
        metaId = String(safeFieldOf(it, 'metaId') === null || safeFieldOf(it, 'metaId') === undefined ? '' : safeFieldOf(it, 'metaId'));
        count = topNumOf(safeFieldOf(it, 'count'));
      }
      var rob = topNumOf(safeFieldOf(it, 'robCount'));
      var protect = topNumOf(safeFieldOf(it, 'protectCount'));
      var left = (count === null) ? null : (count - (rob === null ? 0 : rob));
      if (left !== null && !(left > 0)) continue;
      out.push({
        metaId: metaId, count: left, total: count,
        robCount: (rob === null ? 0 : rob), protectCount: (protect === null ? 0 : protect)
      });
    }
    return out;
  }

  // 奖励文本：优先 item.rewardDatas（游戏 getter，已减 robCount），退回 msg.rewards / item.rewards（自行减 robCount）。
  function antiqueRewardTextOf(item, msg) {
    if (!item || typeof item !== 'object') return '';
    var out = [];
    var list = null;
    try { list = item.rewardDatas || null; } catch (e0) { list = null; }
    if (list && typeof list.length === 'number') {
      for (var i = 0; i < list.length && out.length < 4; i++) {
        var it = list[i];
        if (!it || typeof it !== 'object') continue;
        var nm = '';
        try { nm = String(safeFieldOf(it, 'resName') || safeFieldOf(it, 'name') || ''); } catch (e1) { nm = ''; }
        var cnt = topNumOf(safeFieldOf(it, 'count'));
        if (cnt !== null && !(cnt > 0)) continue;
        var tail = (cnt !== null && cnt > 0) ? ('×' + cnt) : '';
        if (nm) { out.push(truncText(nm, 16) + tail); continue; }
        var mid = '';
        try { mid = String(safeFieldOf(it, 'metaId') || ''); } catch (e2) { mid = ''; }
        if (mid) out.push(truncText(antiqueRewardItemNameOf(mid) || mid, 16) + tail);
      }
    }
    if (out.length === 0) {
      var fallbackMsg = msg || safeFieldOf(item, 'msg') || null;
      var rows = antiqueRewardsOfMsg(fallbackMsg);
      if (rows.length === 0) rows = antiqueRewardsOfMsg(item);
      for (var j = 0; j < rows.length && out.length < 4; j++) {
        var r = rows[j];
        var label = truncText(antiqueRewardItemNameOf(r.metaId) || r.metaId, 16);
        if (label === '') continue;
        out.push(label + ((r.count !== null && r.count > 0) ? ('×' + r.count) : ''));
      }
    }
    return truncText(out.join(' / '), 80);
  }

  function antiqueStatusTextOf(stateKey, own, ally, flags) {
    var st = String(stateKey || '');
    if (st === 'claim') {
      var f = flags || null;
      if (!own) {
        if (ally) {
          if (f && f.helperSelf === true) return '已帮助';
          if (f && f.helpedAny === true) return '已被帮助';
        } else {
          if (f && f.robberSelf === true) return '已劫掠';
          if (f && f.helpedAny === true) return '已被帮助';
          if (f && f.robLimit === true) return '已被掠夺完';
        }
      }
      return own ? '可收取' : (ally ? '可帮助' : '可抢劫');
    }
    if (st === 'goto') return own ? '可派遣' : '未开始';
    if (st === 'time') return own ? '挖掘中' : (ally ? '盟友正在探宝中' : '正在探宝中');
    if (st === 'over') return '已结束';
    return '状态未知';
  }

  // 宝藏候选来源文案（只给界面展示，不暴露内部 source 代号）：
  // 大地图扫描 / 盟友分享 / 世界分享 / 本地缓存；读不到来源时按既有口径显示未获取到。
  function treasureSourceLabelOf(item) {
    if (!item || typeof item !== 'object') return '未获取到';
    var raw = '';
    try { raw = String(item.source || '').trim(); } catch (eRaw) { raw = ''; }
    var cached = (item.fromSaved === true || raw === 'saved');
    var orig = '';
    try { orig = String(item.sourceOrig || '').trim(); } catch (eOrig) { orig = ''; }
    var base = (raw === 'saved') ? orig : raw;
    var label = '';
    if (item.fromChat === true || base === 'chat' || base === 'chatShare') {
      var ch = String(item.chatChannel || '');
      label = ch === 'alliance' ? '盟友分享' : (ch === 'world' ? '世界分享' : '聊天分享');
    } else if (base === 'antique.rob' || base === 'antique') {
      label = '大地图遍历';
    } else if (base === 'antique.ally') {
      label = '盟友列表';
    } else if (base === 'antique.self') {
      label = '自己列表';
    } else if (base === 'panel' || base === 'scene-walk') {
      label = '大地图遍历';
    } else if (base === 'protoList') {
      label = '游戏列表';
    }
    if (label === '') return cached ? '本地缓存' : '未获取到';
    return cached ? (label + '（缓存）') : label;
  }

  // 倒计时统一口径：HH:MM:SS（≥1 天用「X天 HH:MM:SS」）；已到期返回「已到期」。
  function treasureRemainTextOf(sec) {
    if (sec === null || sec === undefined) return '';
    var n = Number(sec);
    if (!isFinite(n)) return '';
    if (n < 0) return '已到期';
    var total = Math.max(0, Math.floor(n));
    var days = Math.floor(total / 86400);
    var hh = Math.floor((total % 86400) / 3600);
    var mm = Math.floor((total % 3600) / 60);
    var ss = total % 60;
    var p2 = function (v) { return (v < 10 ? '0' : '') + v; };
    var hms = p2(hh) + ':' + p2(mm) + ':' + p2(ss);
    return (days > 0) ? (days + '天 ' + hms) : hms;
  }

  // 倒计时标签文案（「剩 HH:MM:SS」/「已到期」）：整表渲染与每秒 tick 共用同一份，
  // 否则 tick 会把已到期的文本又写回 HH:MM:SS（两处口径必须一致）。
  function treasureRemainLabelOf(sec) {
    var txt = treasureRemainTextOf(sec);
    if (!txt) return '';
    return (txt === '已到期') ? txt : ('剩 ' + txt);
  }

