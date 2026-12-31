  var LAST_CONFIRMED_KEY = 'sgbh_last_confirmed_id_v1';
  function sysRegsOfTop(win) {
    var regs = [];
    try { if (win && win.System) regs.push(win.System); } catch (e2) { }
    try { if (win && win.cc && win.cc.System) regs.push(win.cc.System); } catch (e) { }
    try { if (win && win.cc && win.cc.cclegacy && win.cc.cclegacy.System) regs.push(win.cc.cclegacy.System); } catch (e3) { }
    return regs;
  }
  // Cocos 3.7 无参 getComponents() 恒返回空数组，故直接读 node._components / components getter
  function nodeComponentsOf(node) {
    if (!node) return [];
    try { var c = node._components; if (c && typeof c.length === 'number') return c; } catch (e0) { }
    try { var c2 = node.components; if (c2 && typeof c2.length === 'number') return c2; } catch (e1) { }
    return [];
  }
  var PROTO_EXPORT_PATH_HINTS = {
    AllianceWarProxy: ['chunks:///_virtual/alliance_war_proxy.ts', 'alliance_war_proxy.ts', 'alliance_war_proxy'],
    MsgMgr: ['chunks:///_virtual/msg_mgr.ts', 'msg_mgr.ts', 'msg_mgr'],
    MsgType: ['chunks:///_virtual/msg_type.ts', 'msg_type.ts', 'msg_type'],
    CommonData: ['chunks:///_virtual/common_data.ts', 'common_data.ts', 'common_data'],
    UserTroopsData: ['chunks:///_virtual/user_troops_data.ts', 'user_troops_data.ts', 'user_troops_data'],
    MapArmyManager: ['chunks:///_virtual/MapArmyManager.ts', 'MapArmyManager.ts', 'MapArmyManager'],
    SLGUIUtils: ['chunks:///_virtual/slg_ui_utils.ts', 'slg_ui_utils.ts', 'SLGUIUtils'],
    NetUtils: ['chunks:///_virtual/net_utils.ts', 'net_utils.ts', 'net_utils'],
    MapUtils: ['chunks:///_virtual/MapUtils.ts', 'MapUtils.ts', 'MapUtils'],
    Notifier: ['chunks:///_virtual/notifier_center.ts', 'notifier_center.ts', 'Notifier'],
    RecruitDataMgr: ['chunks:///_virtual/recruit_data_mgr.ts', 'recruit_data_mgr.ts', 'recruit_data_mgr'],
    SeasonData: ['chunks:///_virtual/season_data.ts', 'season_data.ts', 'season_data'],
    RECRUIT_TYPE: ['chunks:///_virtual/recruit_const.ts', 'recruit_const.ts', 'recruit_const'],
    AntiqueData: ['chunks:///_virtual/antique_data.ts', 'antique_data.ts', 'antique_data'],
    AntiqueRaidItemData_Self_StateType: ['chunks:///_virtual/antique_data.ts', 'antique_data.ts', 'antique_data'],
    AntiqueSetting: ['chunks:///_virtual/antique_setting_config.ts', 'antique_setting_config.ts', 'antique_setting_config'],
    MapNodeAntiqueData: ['chunks:///_virtual/MapNodeAntiqueData.ts', 'MapNodeAntiqueData.ts', 'MapNodeAntiqueData'],
    SimEventType: ['chunks:///_virtual/sim_const.ts', 'sim_const.ts', 'sim_const', 'chunks:///_virtual/sim_const2.ts', 'sim_const2.ts', 'sim_const2'],
    ItemUtils: ['chunks:///_virtual/item_utils.ts', 'item_utils.ts', 'item_utils'],
    formation_preset_data: ['chunks:///_virtual/formation_preset_data.ts', 'formation_preset_data.ts'],
    BagData: ['chunks:///_virtual/bag_data.ts', 'bag_data.ts', 'bag_data'],
    SevenCaptureMenghuoProxy: ['chunks:///_virtual/Seven_Capture_Menghuo_proxy.ts', 'Seven_Capture_Menghuo_proxy.ts', 'Seven_Capture_Menghuo_proxy'],
    DeliverGoodsSysManager: ['chunks:///_virtual/deliver_goods_system_manager.ts', 'deliver_goods_system_manager.ts', 'deliver_goods_system_manager'],
    DeliverGoodsAllianceManager: ['chunks:///_virtual/deliver_goods_alliance_manager.ts', 'deliver_goods_alliance_manager.ts', 'deliver_goods_alliance_manager'],
    NotifierCenter: ['chunks:///_virtual/notifier_center.ts', 'notifier_center.ts', 'notifier_center']
  };
  function protoPathHintsOf(name) {
    var n = String(name || '');
    var hit = null;
    try { hit = PROTO_EXPORT_PATH_HINTS[n] || null; } catch (e0) { hit = null; }
    if (hit && hit.length > 0) return hit.slice();
    return ['chunks:///_virtual/' + n + '.ts', n + '.ts', n];
  }
  var SCRIPT_VERSION = '1.0.11';
  var _modLogThrottleAt = {};
  function logThrottleOk(key, gapMs) {
    var nowMs = Date.now();
    var k = String(key || '');
    var gap = (typeof gapMs === 'number' && isFinite(gapMs)) ? gapMs : 5000;
    var last = _modLogThrottleAt[k] || 0;
    if ((nowMs - last) < gap) return false;
    _modLogThrottleAt[k] = nowMs;
    return true;
  }
  var _sysCacheByWin = {};
  var _sysWinIds = [];
  function sysWinIdOf(win) {
    if (!win) return '';
    try {
      if (win.__sgbhWinId) return win.__sgbhWinId;
      var _wid = 'w' + (_sysWinIds.length + 1);
      Object.defineProperty(win, '__sgbhWinId', { value: _wid, configurable: true });
      _sysWinIds.push(_wid);
      return _wid;
    } catch (e) { return ''; }
  }
  function sysCacheKeyOf(win, exportName, chunkKey) {
    return sysWinIdOf(win) + '|' + String(exportName || '') + '|' + String(chunkKey || '');
  }
  function sysChunkKeyOf(win, exportName, pathHints) {
    var hints = pathHints || [];
    for (var _ci = 0; _ci < hints.length; _ci++) {
      var _h = String(hints[_ci] || '');
      var _regs0 = sysRegsOfTop(win);
      for (var _ri0 = 0; _ri0 < _regs0.length; _ri0++) {
        try {
          var _ns0 = (typeof _regs0[_ri0].get === 'function') ? _regs0[_ri0].get(_h) : _regs0[_ri0][_h];
          if (_ns0 !== null && _ns0 !== undefined) return _h;
        } catch (e0) { warnSwallowed('12-sys-bridge/sysChunkKeyOf', e0); }
      }
    }
    return '';
  }
  function sysPickFrom(ns, exportName) {
    if (!ns || (typeof ns !== 'object' && typeof ns !== 'function')) return null;
    try {
      if (ns[exportName] !== undefined && ns[exportName] !== null) return ns[exportName];
      if (ns.default && ns.default[exportName] !== undefined && ns.default[exportName] !== null) return ns.default[exportName];
      if (typeof ns === 'function' && ns.name === exportName) return ns;
    } catch (e) { return null; }
    return null;
  }
  function sysImportExportTop(win, exportName, pathHints) {
    if (!win) return null;
    var sysObj = null;
    try { sysObj = win.System || null; } catch (e) { sysObj = null; }
    if (!sysObj) {
      try { sysObj = (win.cc && win.cc.System) ? win.cc.System : null; } catch (e2) { sysObj = null; }
    }
    if (!sysObj || typeof sysObj.import !== 'function') return null;
    var keys = (pathHints || []).concat([exportName + '.ts', exportName]);
    var chain = null;
    keys.forEach(function (k) {
      var one = null;
      try { one = sysObj.import(k); } catch (e3) { one = null; }
      if (!one || typeof one.then !== 'function') return;
      var step = one.then(function (ns) {
        if (!ns || (typeof ns !== 'object' && typeof ns !== 'function')) return null;
        try {
          var _hit = sysPickFrom(ns, exportName);
          if (_hit !== null) { _sysCacheByWin[sysCacheKeyOf(win, exportName, k)] = _hit; return _hit; }
        } catch (e4) { return null; }
        return null;
      }).catch(function () { return null; });
      chain = chain ? chain.then(function (prev) { return prev !== null && prev !== undefined ? prev : step; }) : step;
    });
    return chain;
  }
  function sysExportOfTop(win, exportName, pathHints) {
    if (!win) return null;
    var _chunk = sysChunkKeyOf(win, exportName, pathHints || []);
    var _ckey = sysCacheKeyOf(win, exportName, _chunk);
    if (_sysCacheByWin[_ckey] !== undefined && _sysCacheByWin[_ckey] !== null) return _sysCacheByWin[_ckey];
    var regs = sysRegsOfTop(win);
    function pickFrom(ns) { return sysPickFrom(ns, exportName); }
    function getFrom(reg, key) {
      try { return (typeof reg.get === 'function') ? reg.get(key) : reg[key]; } catch (e) { return null; }
    }
    var hints = pathHints || [];
    var hit = null;
    for (var ri = 0; ri < regs.length && hit === null; ri++) {
      var reg = regs[ri];
      for (var hi = 0; hi < hints.length; hi++) {
        var v = pickFrom(getFrom(reg, hints[hi]));
        if (v !== null) { hit = v; break; }
      }
    }
    if (hit === null) {
      try {
        var _cc = win && win.cc ? win.cc : null;
        if (_cc && _cc.js) {
          var _byName = null;
          try { _byName = (typeof _cc.js.getClassByName === 'function') ? _cc.js.getClassByName(exportName) : null; } catch (e8) { _byName = null; }
          if (_byName !== null && _byName !== undefined) hit = _byName;
          if (hit === null) {
            try {
              var _regNames = _cc.js._registeredClassNames || null;
              if (_regNames && _regNames[exportName] !== undefined && _regNames[exportName] !== null) hit = _regNames[exportName];
            } catch (e9) { warnSwallowed('12-sys-bridge/sysExportOfTop', e9); }
          }
        }
      } catch (e11) { warnSwallowed('12-sys-bridge/sysExportOfTop', e11); }
    }
    if (hit === null) {
      hit = sysEntriesFindTop(win, exportName, hints);
    }
    if (hit !== null) {
      _sysCacheByWin[_ckey] = hit;
      sysExportOfTop._lastVia = 'sys';
      return hit;
    }
    return null;
  }
  var _sysEntriesMissAt = {};
  function sysEntriesFindTop(win, exportName, pathHints) {
    var name = String(exportName || '');
    if (!name) return null;
    var missKey = sysWinIdOf(win) + '|' + name;
    var nowMs = Date.now();
    if (_sysEntriesMissAt[missKey] && nowMs - _sysEntriesMissAt[missKey] < 3000) return null;
    var allowScan = name !== 'default' && name !== 'default2' && name !== 'cclegacy' && name !== 'cc' && name.length >= 4;
    var hints = pathHints || [];
    var regs = sysRegsOfTop(win);
    for (var ri = 0; ri < regs.length; ri++) {
      var reg = regs[ri];
      if (!reg || typeof reg.entries !== 'function') continue;
      for (var pass = 0; pass < 2; pass++) {
        if (pass === 1 && !allowScan) continue;
        try {
          var it = reg.entries();
          var steps = 0;
          var stepOne = function () {
            if (Array.isArray(it)) {
              if (steps >= it.length) return { done: true };
              var pv = it[steps];
              steps++;
              return { done: false, value: pv };
            }
            if (!it || typeof it.next !== 'function') return { done: true };
            steps++;
            return it.next();
          };
          while (steps < 20000) {
            var nx = stepOne();
            if (!nx || nx.done) break;
            var pair = nx.value;
            if (!pair || pair.length < 2) continue;
            var ns = pair[1];
            if (!ns || (typeof ns !== 'object' && typeof ns !== 'function')) continue;
            var id = String(pair[0] === null || pair[0] === undefined ? '' : pair[0]);
            var idMatch = false;
            for (var hi = 0; hi < hints.length; hi++) {
              var h = String(hints[hi] || '');
              if (!h) continue;
              if (id === h || (id.length > h.length && id.slice(-h.length) === h)) { idMatch = true; break; }
            }
            var hit = null;
            try { hit = sysPickFrom(ns, name); } catch (ePk) { hit = null; }
            if (hit === null || hit === undefined) continue;
            if (pass === 0) {
              if (!idMatch) continue;
              sysEntriesFindTop._via = 'entries-id';
              return hit;
            }
            sysEntriesFindTop._via = 'entries-scan';
            return hit;
          }
        } catch (eIt) { warnSwallowed('12-sys-bridge/sysEntriesFindTop', eIt); }
      }
    }
    _sysEntriesMissAt[missKey] = nowMs;
    return null;
  }
  var CFG_NAME_FALLBACK_PREFIX = { HeroN: '武将', Soldier: '兵种', Item: '物品' };
  var _cfgNameMemo = {};
  function cfgUtilsTop(win) {
    if (!win) return null;
    try { if (win.cc && win.cc.ConfigUtils) return win.cc.ConfigUtils; } catch (e0) { }
    try { return sysExportOfTop(win, 'ConfigUtils', ['chunks:///_virtual/config_utils2.ts', 'config_utils2.ts', 'config_utils']); } catch (e1) { return null; }
  }
  function cfgEnumKeyTop(win, enumKey) {
    try {
      var cc = win && win.cc ? win.cc : null;
      if (cc && cc.CfgName && cc.CfgName[enumKey] !== undefined && cc.CfgName[enumKey] !== null) return String(cc.CfgName[enumKey]);
    } catch (e0) { warnSwallowed('12-sys-bridge/cfgEnumKeyTop', e0); }
    try {
      var em = sysExportOfTop(win, 'CfgName', ['chunks:///_virtual/config_enum.ts', 'config_enum.ts', 'config_enum']);
      if (em && em[enumKey] !== undefined && em[enumKey] !== null) return String(em[enumKey]);
    } catch (e1) { warnSwallowed('12-sys-bridge/cfgEnumKeyTop', e1); }
    return 'Cfg' + enumKey;
  }
  function cfgLangInstTop(win) {
    try {
      var hints = ['chunks:///_virtual/lang.ts', 'lang.ts', 'lang'];
      var l = sysExportOfTop(win, 'lang', hints);
      if (l && typeof l.getCustom === 'function') return { o: l, via: 'sys-mod:lang' };
      var ex = antiqueExportOf('lang', hints);
      if (ex && ex.found && ex.value && typeof ex.value.getCustom === 'function') return { o: ex.value, via: 'export.lang' };
    } catch (e) { warnSwallowed('12-sys-bridge/cfgLangInstTop', e); }
    return null;
  }
  function cfgLangCustomTop(win, raw) {
    var out = { value: '', via: '' };
    var key = (raw === null || raw === undefined) ? '' : String(raw).trim();
    if (key === '') return out;
    var lg = cfgLangInstTop(win);
    if (!lg) return out;
    var cands = [key];
    if (key.charAt(0) === '#') cands.push(key.replace(/^#+/, ''));
    else cands.push('#' + key);
    for (var i = 0; i < cands.length; i++) {
      for (var up = 0; up < 2; up++) {
        var v = '';
        try { v = lg.o.getCustom(cands[i], up === 1); } catch (e0) { v = ''; }
        var sv = (v === null || v === undefined) ? '' : String(v).trim();
        if (sv !== '' && sv !== cands[i]) {
          out.value = sv;
          out.via = lg.via + '.getCustom' + (up ? '(upper)' : '') + (i ? '(no-#)' : '');
          return out;
        }
      }
    }
    return out;
  }
  function cfgHeroRowTop(win, id) {
    var out = { row: null, via: '' };
    try {
      var hints = ['chunks:///_virtual/hero_config2.ts', 'hero_config2.ts', 'hero_config2'];
      var hc = sysExportOfTop(win, 'heroCfg', hints);
      if (!hc) {
        var ex = antiqueExportOf('heroCfg', hints);
        hc = (ex && ex.found) ? ex.value : null;
      }
      if (hc && typeof hc.getHero === 'function') {
        var n = Number(id);
        var arg = (isFinite(n) && String(id).trim() !== '') ? n : id;
        var row = null;
        try { row = hc.getHero(arg); } catch (e0) { row = null; }
        if (!row) { try { row = hc.getHero(id); } catch (e1) { row = null; } }
        if (row) { out.row = row; out.via = 'heroCfg.getHero'; }
      }
    } catch (eAll) { warnSwallowed('12-sys-bridge/cfgHeroRowTop', eAll); }
    return out;
  }
  function cfgOwnedHeroNameTop(win, id) {
    var out = { value: '', via: '' };
    try {
      var me = null;
      try { if (typeof globalThis !== 'undefined' && globalThis && globalThis.ME) me = globalThis.ME; } catch (e0) { }
      if (!me && win && win.ME) me = win.ME;
      var sys = me && me.heroSystem ? me.heroSystem : null;
      if (sys && typeof sys.getHero === 'function') {
        var n = Number(id);
        var arg = (isFinite(n) && String(id).trim() !== '') ? n : id;
        var h = null;
        try { h = sys.getHero(arg); } catch (e1) { h = null; }
        if (h) {
          var fs = ['name', 'heroName', 'nickName'];
          for (var i = 0; i < fs.length; i++) {
            var v = safeFieldOf(h, fs[i]);
            var sv = (v === null || v === undefined) ? '' : String(v).trim();
            if (sv !== '') { out.value = sv; out.via = 'heroSystem.getHero.' + fs[i]; return out; }
          }
        }
      }
    } catch (eAll) { warnSwallowed('12-sys-bridge/cfgOwnedHeroNameTop', eAll); }
    return out;
  }
  function cfgRowLangTextTop(win, cu, raw) {
    var s = '';
    try {
      if (cu && typeof cu.GetLangContent === 'function') s = cu.GetLangContent(raw);
      else if (cu && typeof cu.GetLangCustom === 'function') s = cu.GetLangCustom(raw);
    } catch (eL) { s = ''; }
    s = (s === null || s === undefined) ? '' : String(s).trim();
    if (s !== '' && !(typeof raw === 'string' && s === raw)) return { value: s, via: 'ConfigUtils' };
    var lc = cfgLangCustomTop(win, raw);
    if (lc.value !== '') return { value: lc.value, via: lc.via };
    return { value: '', via: '' };
  }
  function cfgDisplayNameCore(win, enumKey, id, fieldCands) {
    if (!win) {
      try { win = (runtime && runtime.discovered && runtime.discovered.logicWin) ? runtime.discovered.logicWin : null; } catch (eW) { win = null; }
    }
    if (!win || id === null || id === undefined || String(id).trim() === '') return '';
    var wid = '';
    try { wid = sysWinIdOf(win); } catch (eWi) { wid = ''; }
    var memoKey = wid + '|' + enumKey + '|' + String(id);
    if (hasOwnOf(_cfgNameMemo, memoKey)) return _cfgNameMemo[memoKey];
    var name = '';
    var fs = fieldCands || ['lName', 'name', 'nameKey'];
    try {
      var cu = cfgUtilsTop(win);
      var row = null;
      if (cu && (typeof cu.GetRawConfigById === 'function' || typeof cu.GetConfigByIdIgnoreKServer === 'function')) {
        var key = cfgEnumKeyTop(win, enumKey);
        var idNum = Number(id);
        var _idArg = (isFinite(idNum) && String(id).trim() !== '') ? idNum : id;
        try {
          if (typeof cu.GetConfigByIdIgnoreKServer === 'function') row = cu.GetConfigByIdIgnoreKServer(key, _idArg, false);
          else row = cu.GetRawConfigById(key, _idArg);
        } catch (eRow0) { row = null; }
        if (!row) {
          try {
            if (typeof cu.GetConfigByIdIgnoreKServer === 'function') row = cu.GetConfigByIdIgnoreKServer(key, id, false);
            else row = cu.GetRawConfigById(key, id);
          } catch (eRow1) { row = null; }
        }
      }
      if (row) {
        for (var i = 0; i < fs.length && !name; i++) {
          var raw = null;
          try { raw = row[fs[i]]; } catch (eF) { raw = null; }
          if (raw === null || raw === undefined || raw === '') continue;
          var t = cfgRowLangTextTop(win, cu, raw);
          if (t.value !== '') name = t.value;
        }
      }
    } catch (eAll) { name = ''; }
    if (!name && enumKey === 'HeroN') {
      try {
        var hr = cfgHeroRowTop(win, id);
        if (hr.row) {
          for (var j = 0; j < fs.length && !name; j++) {
            var raw2 = safeFieldOf(hr.row, fs[j]);
            if (raw2 === null || raw2 === undefined || raw2 === '') continue;
            var t2 = cfgRowLangTextTop(win, cfgUtilsTop(win), raw2);
            if (t2.value !== '') name = t2.value;
          }
        }
      } catch (eHc) { warnSwallowed('12-sys-bridge/cfgDisplayNameCore', eHc); }
      if (!name) {
        try {
          var oh = cfgOwnedHeroNameTop(win, id);
          if (oh.value !== '') name = oh.value;
        } catch (eOh) { warnSwallowed('12-sys-bridge/cfgDisplayNameCore', eOh); }
      }
    }
    // 只缓存成功结果：空串入缓存会永远显示原始编号
    if (name !== '') _cfgNameMemo[memoKey] = name;
    return name;
  }
  function cfgDisplayNameTop(win, enumKey, id, fieldCands) {
    if (id === null || id === undefined || String(id).trim() === '') return '';
    var name = cfgDisplayNameCore(win, enumKey, id, fieldCands);
    if (name !== '') return name;
    var pre = CFG_NAME_FALLBACK_PREFIX[enumKey] || '编号';
    return pre + '#' + String(id).trim();
  }
  function heroNameTop(win, heroId) { return cfgDisplayNameTop(win, 'HeroN', heroId, ['lName', 'name', 'nameKey']); }
  function soldierNameTop(win, soldierId) { return cfgDisplayNameTop(win, 'Soldier', soldierId, ['name', 'lName', 'nameKey']); }

  // ---- 全量配置表只读读取（PveEventGroup / WorldBoss 等，含后续赛季行） ----
  function cfgRawListTop(win, enumKey) {
    var out = { rows: [], via: '', table: '' };
    try {
      var cu = cfgUtilsTop(win);
      if (!cu || typeof cu.GetCfgRawList !== 'function') return out;
      var key = '';
      try { key = cfgEnumKeyTop(win, enumKey); } catch (eKey) { key = 'Cfg' + String(enumKey || ''); }
      out.table = String(key || '');
      var rows = null;
      try { rows = cu.GetCfgRawList(key); } catch (e0) { rows = null; }
      if (!Array.isArray(rows)) {
        var alt = 'Cfg' + String(enumKey || '');
        if (alt !== out.table) { try { rows = cu.GetCfgRawList(alt); } catch (e1) { rows = null; } if (Array.isArray(rows)) out.table = alt; }
      }
      if (Array.isArray(rows)) { out.rows = rows; out.via = 'ConfigUtils.GetCfgRawList(' + out.table + ')'; }
    } catch (e) { warnSwallowed('12-sys-bridge/cfgRawListTop', e); }
    return out;
  }
  // WorldBoss 配置行 name 经 GetLangContent 得名称；读不到返回 ''（不带「编号#」兜底，方便上层回退）
  function worldBossNameTop(win, bossId) {
    if (bossId === null || bossId === undefined || String(bossId).trim() === '') return '';
    return cfgDisplayNameCore(win, 'WorldBoss', bossId, ['name', 'lName', 'nameKey']);
  }

  // ---- 活动/赛季数据单例只读探测（MengHuoData / ActivityZhuJiuData 等） ----
  // 这两个单例上有关键只读数据：当前赛季首领名、当前赛季可召唤英雄、煮酒活动是否开启。
  // 只读字段，不调用任何发送/控制方法。
  var SYS_DATA_INST_KEYS = ['Ins', 'Instance', 'instance', '_instance', 'current', 'default'];
  function sysFieldOf(obj, key) {
    if (!obj) return undefined;
    if (typeof obj !== 'object' && typeof obj !== 'function') return undefined;
    try { return obj[key]; } catch (e) { return undefined; }
  }
  function sysBoolOf(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return isFinite(v) ? (v !== 0) : null;
    if (typeof v === 'string') {
      var s = v.trim();
      if (s === '') return null;
      if (/^(true|1)$/i.test(s)) return true;
      if (/^(false|0)$/i.test(s)) return false;
      return null;
    }
    return null;
  }
  // 依次在 win / cc / globalThis(.ME) / sys 导出 / antiqueExport 里找导出的单例（找到即停，不白跑后面的探测）
  function sysDataInstTop(win, exportName, pathHints) {
    var out = { inst: null, via: '' };
    var name = String(exportName || '');
    if (!name) return out;
    var getters = [
      { tag: 'win.' + name, fn: function () { return sysFieldOf(win, name); } },
      { tag: 'win.ME.' + name, fn: function () { var me = sysFieldOf(win, 'ME'); return me ? sysFieldOf(me, name) : null; } },
      { tag: 'cc.' + name, fn: function () { var cc = sysFieldOf(win, 'cc'); return cc ? sysFieldOf(cc, name) : null; } },
      { tag: 'globalThis.' + name, fn: function () { return (typeof globalThis !== 'undefined' && globalThis) ? sysFieldOf(globalThis, name) : null; } },
      { tag: 'globalThis.ME.' + name, fn: function () { var me = (typeof globalThis !== 'undefined' && globalThis) ? sysFieldOf(globalThis, 'ME') : null; return me ? sysFieldOf(me, name) : null; } },
      { tag: 'sys-mod:' + name, fn: function () { return win ? sysExportOfTop(win, name, pathHints) : null; } },
      { tag: 'export.' + name, fn: function () { var ex = antiqueExportOf(name, pathHints); return (ex && ex.found) ? ex.value : null; } }
    ];
    for (var i = 0; i < getters.length && !out.inst; i++) {
      var o = null;
      try { o = getters[i].fn(); } catch (e0) { o = null; }
      if (!o || (typeof o !== 'object' && typeof o !== 'function')) continue;
      for (var k = 0; k < SYS_DATA_INST_KEYS.length; k++) {
        var v = null;
        try { v = sysFieldOf(o, SYS_DATA_INST_KEYS[k]); } catch (eK) { v = null; }
        if (v && typeof v === 'object') { out.inst = v; out.via = getters[i].tag + '.' + SYS_DATA_INST_KEYS[k]; break; }
      }
      if (!out.inst) { out.inst = o; out.via = getters[i].tag; }
    }
    return out;
  }
  function mengHuoInstTop(win) {
    return sysDataInstTop(win, 'MengHuoData', ['chunks:///_virtual/menghuo_data.ts', 'menghuo_data.ts', 'menghuo_data']);
  }
  // 当前赛季首领名（官方自动加集结 UI 直接显示 currentSeaconCanBossName，逗号拼接，形如「首领A,首领B,首领C」）
  function mengHuoBossNameTop(win) {
    var out = { name: '', via: '' };
    try {
      var r = mengHuoInstTop(win);
      if (!r.inst) return out;
      var raw = sysFieldOf(r.inst, 'currentSeaconCanBossName');
      if (typeof raw === 'function') return out;
      var s = (raw === null || raw === undefined) ? '' : String(raw).trim();
      if (s !== '') { out.name = s; out.via = r.via + '.currentSeaconCanBossName'; }
    } catch (e) { warnSwallowed('12-sys-bridge/mengHuoBossNameTop', e); }
    return out;
  }
  function zhuJiuInstTop(win) {
    return sysDataInstTop(win, 'ActivityZhuJiuData', ['chunks:///_virtual/zhujiu_data.ts', 'zhujiu_data.ts', 'zhujiu_data']);
  }
  // ---- 行囊 / 七擒孟获代理 只读桥接 ----
  // BagData 是静态单例（`BagData.data` 是静态 getter），所以不能走 sysDataInstTop 的 Ins/instance 探测；
  // 只读：只调 getItemCountByMetaId，不发 CgBagInfo 之类的查询包。
  function bagDataInstTop(win) {
    var out = { bag: null, via: '' };
    var holders = [];
    try { var ccB = win && win.cc ? win.cc : null; if (ccB && ccB.BagData) holders.push({ o: ccB.BagData, tag: 'cc.BagData' }); } catch (eB0) { }
    try { if (win && win.BagData) holders.push({ o: win.BagData, tag: 'win.BagData' }); } catch (eB1) { }
    try {
      var exB = sysExportOfTop(win, 'BagData', protoPathHintsOf('BagData'));
      if (exB) holders.push({ o: exB, tag: 'export.BagData' });
    } catch (eB2) { warnSwallowed('12-sys-bridge/bagDataInstTop', eB2); }
    for (var i = 0; i < holders.length; i++) {
      var o = holders[i].o;
      if (!o) continue;
      var d = null;
      try { d = sysFieldOf(o, 'data'); } catch (eB3) { d = null; }
      if (d && typeof d.getItemCountByMetaId === 'function') { out.bag = d; out.via = holders[i].tag + '.data'; return out; }
      if (typeof o.getItemCountByMetaId === 'function') { out.bag = o; out.via = holders[i].tag; return out; }
    }
    if (out.via === '') out.via = 'no-bag-data';
    return out;
  }
  // 按道具 metaId 读库存；读不到返回 count=null（不猜 0，上层据此保守不发）
  function bagItemCountTop(win, metaId) {
    var out = { count: null, via: '' };
    if (metaId === null || metaId === undefined || String(metaId).trim() === '') { out.via = 'no-meta-id'; return out; }
    try {
      var b = bagDataInstTop(win);
      out.via = b.via || '';
      if (!b.bag) { out.via = out.via || 'no-bag-data'; return out; }
      var n = null;
      try { n = Number(b.bag.getItemCountByMetaId(metaId)); } catch (eBc) { n = null; }
      if (n !== null && isFinite(n)) { out.count = n; out.via = out.via + '.getItemCountByMetaId'; }
    } catch (e) { warnSwallowed('12-sys-bridge/bagItemCountTop', e); }
    return out;
  }
  // 官方七擒孟获代理（SevenCaptureMenghuoProxy.Ins）：只用它的 requireSummonSevenCapture 作召唤兜底路径
  function sevenCaptureProxyTop(win) {
    var out = { proxy: null, via: '' };
    var cands = [];
    try { var cc7 = win && win.cc ? win.cc : null; if (cc7 && cc7.SevenCaptureMenghuoProxy) cands.push({ o: cc7.SevenCaptureMenghuoProxy, tag: 'cc.SevenCaptureMenghuoProxy' }); } catch (eC0) { }
    try { if (win && win.SevenCaptureMenghuoProxy) cands.push({ o: win.SevenCaptureMenghuoProxy, tag: 'win.SevenCaptureMenghuoProxy' }); } catch (eC1) { }
    try {
      var ex7 = sysExportOfTop(win, 'SevenCaptureMenghuoProxy', protoPathHintsOf('SevenCaptureMenghuoProxy'));
      if (ex7) cands.push({ o: ex7, tag: 'export.SevenCaptureMenghuoProxy' });
    } catch (eC2) { warnSwallowed('12-sys-bridge/sevenCaptureProxyTop', eC2); }
    for (var i = 0; i < cands.length && !out.proxy; i++) {
      var ins = null;
      for (var k = 0; k < SYS_DATA_INST_KEYS.length && !ins; k++) {
        try { ins = sysFieldOf(cands[i].o, SYS_DATA_INST_KEYS[k]); } catch (eC3) { ins = null; }
      }
      if (!ins) ins = cands[i].o;
      if (ins && typeof sysFieldOf(ins, 'requireSummonSevenCapture') === 'function') {
        out.proxy = ins;
        out.via = cands[i].tag + '.Ins';
      }
    }
    if (out.via === '') out.via = 'no-seven-capture-proxy';
    return out;
  }
  // 煮酒活动是否在开启时间内；读不到给 null（不猜）
  function zhuJiuActiveTop(win) {
    var out = { active: null, via: '' };
    try {
      var r = zhuJiuInstTop(win);
      if (!r.inst) return out;
      var raw = sysFieldOf(r.inst, 'isInActTime');
      if (typeof raw === 'function') { try { raw = raw.call(r.inst); } catch (eC) { raw = null; } }
      var b = sysBoolOf(raw);
      if (b !== null) { out.active = b; out.via = r.via + '.isInActTime'; }
    } catch (e) { warnSwallowed('12-sys-bridge/zhuJiuActiveTop', e); }
    return out;
  }

  function caravanQualityLabelTop(q) {
    try {
      var win = (runtime && runtime.discovered) ? runtime.discovered.logicWin : null;
      var cu = cfgUtilsTop(win);
      if (cu && typeof cu.GetLangContent === 'function') {
        var key = 'caravan_Quality0' + q;
        var v = cu.GetLangContent(key);
        v = (v === null || v === undefined) ? '' : String(v).trim();
        if (v !== '' && v !== key) return v;
      }
    } catch (e) { warnSwallowed('12-sys-bridge/caravanQualityLabelTop', e); }
    return '';
  }
  // ---- 地图边界（宽高）只读探测 ----
  // 优先 WorldMap 静态 getter mapWidth/mapHeight；退回 PlayerUserInfo/UserUserInfo singleton；
  // 再退回 MapData / 地图配置可读字段；都读不到时 via='unknown'、known=false（不写死，
  // 由 mapGridOutOfBoundsTop 按「保守只用 x<0 / y<0 判越界」处理）。
  // 有效范围：x 0..width-1，y 0..height-1。
  var MAP_BOUNDS_FIELDS = [['mapWidth', 'mapHeight'], ['MapWidth', 'MapHeight'], ['width', 'height'], ['mapW', 'mapH']];
  function mapBoundsNumOfTop(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'function') return null;
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return null;
    return Math.floor(n);
  }
  function mapBoundsFromObjTop(obj) {
    if (!obj || (typeof obj !== 'object' && typeof obj !== 'function')) return null;
    for (var i = 0; i < MAP_BOUNDS_FIELDS.length; i++) {
      var w = null;
      var h = null;
      try { w = mapBoundsNumOfTop(sysFieldOf(obj, MAP_BOUNDS_FIELDS[i][0])); } catch (e0) { w = null; }
      if (w === null) continue;
      try { h = mapBoundsNumOfTop(sysFieldOf(obj, MAP_BOUNDS_FIELDS[i][1])); } catch (e1) { h = null; }
      if (h === null) continue;
      return { width: w, height: h, fields: MAP_BOUNDS_FIELDS[i][0] + '/' + MAP_BOUNDS_FIELDS[i][1] };
    }
    return null;
  }
  function sysMapExportTop(win, name, pathHints) {
    try {
      var cc = win && win.cc ? win.cc : null;
      if (cc && cc[name] !== undefined && cc[name] !== null) return cc[name];
    } catch (e0) { warnSwallowed('12-sys-bridge/sysMapExportTop', e0); }
    try {
      var w = sysFieldOf(win, name);
      if (w !== undefined && w !== null) return w;
    } catch (e1) { warnSwallowed('12-sys-bridge/sysMapExportTop', e1); }
    try {
      var v = sysExportOfTop(win, name, pathHints);
      if (v !== undefined && v !== null) return v;
    } catch (e2) { warnSwallowed('12-sys-bridge/sysMapExportTop', e2); }
    try {
      var ex = antiqueExportOf(name, pathHints);
      if (ex && ex.found && ex.value) return ex.value;
    } catch (e3) { warnSwallowed('12-sys-bridge/sysMapExportTop', e3); }
    return null;
  }
  function mapBoundsTop() {
    var out = { width: null, height: null, via: 'unknown', known: false, tried: [] };
    var win = (runtime && runtime.discovered) ? runtime.discovered.logicWin : null;
    if (!win) return out;
    function take(obj, via) {
      out.tried.push(via);
      var got = null;
      try { got = mapBoundsFromObjTop(obj); } catch (e0) { got = null; }
      if (got) {
        out.width = got.width; out.height = got.height; out.via = via + '.' + got.fields; out.known = true;
        return true;
      }
      return false;
    }
    try {
      if (take(sysMapExportTop(win, 'WorldMap', ['chunks:///_virtual/world_map.ts', 'world_map.ts', 'world_map', 'WorldMap']), 'WorldMap')) return out;
    } catch (eWm) { }
    try {
      var uiNames = ['PlayerUserInfo', 'UserPlayerInfo'];
      var uiHints = ['chunks:///_virtual/player_user_info.ts', 'player_user_info.ts', 'player_user_info', 'UserPlayerInfo'];
      for (var i = 0; i < uiNames.length; i++) {
        var r = sysDataInstTop(win, uiNames[i], uiHints);
        if (r && r.inst && take(r.inst, uiNames[i] + '(' + (r.via || 'inst') + ')')) return out;
        var rawUi = sysMapExportTop(win, uiNames[i], uiHints);
        if (rawUi && take(rawUi, uiNames[i])) return out;
      }
    } catch (eUi) { warnSwallowed('12-sys-bridge/mapBoundsTop', eUi); }
    try {
      var cfgNames = ['MapData', 'MapConfig', 'MapSetting'];
      for (var j = 0; j < cfgNames.length; j++) {
        var rm = sysDataInstTop(win, cfgNames[j], protoPathHintsOf(cfgNames[j]));
        if (rm && rm.inst && take(rm.inst, cfgNames[j] + '(' + (rm.via || 'inst') + ')')) return out;
        var rawMap = sysMapExportTop(win, cfgNames[j], protoPathHintsOf(cfgNames[j]));
        if (rawMap && take(rawMap, cfgNames[j])) return out;
      }
    } catch (eMap) { warnSwallowed('12-sys-bridge/mapBoundsTop', eMap); }
    return out;
  }
  // 地图格是否越界：bounds 已知 → x<0 || y<0 || x>width-1 || y>height-1；
  // bounds 未知 → 保守只拒负坐标（负坐标游戏侧一定提示坐标不存在）。
  function mapGridOutOfBoundsTop(x, y, bounds) {
    if (typeof x !== 'number' || !isFinite(x) || typeof y !== 'number' || !isFinite(y)) return true;
    var b = bounds || mapBoundsTop();
    if (b && b.known && b.width > 0 && b.height > 0) {
      return (x < 0 || y < 0 || x > (b.width - 1) || y > (b.height - 1));
    }
    return (x < 0 || y < 0);
  }

  var MAP_JUMP_INTENT_MS = 1500;
  var MAP_JUMP_RESULT = { at: 0, x: null, y: null, jumped: false, via: '', err: '', intent: false };
  var MAP_JUMP_LAST_PROMISE = null;
  function mapJumpLastPromiseTop() { return MAP_JUMP_LAST_PROMISE; }
  function mapJumpIntentMark() {
    try { window.__sgbhIntentJumpAt = Date.now(); } catch (e0) { }
  }
  function mapJumpIntentActive() {
    try {
      var at = Number(window.__sgbhIntentJumpAt || 0);
      if (!isFinite(at) || at <= 0) return false;
      return (Date.now() - at) < MAP_JUMP_INTENT_MS;
    } catch (e1) { return false; }
  }
  function mapJumpToGridTop(x, y) {
    var res = { at: Date.now(), x: (typeof x === 'number' ? x : null), y: (typeof y === 'number' ? y : null), jumped: false, via: '', err: '', intent: false };
    MAP_JUMP_LAST_PROMISE = null;
    try {
      var win = logicWinOf();
      if (!win) { res.err = 'no-logic-win'; MAP_JUMP_RESULT = res; return false; }
      // 越界保护：边界可读时按 0..width-1 / 0..height-1 校验；边界读不到时保守拒负坐标。
      // 越界直接拒绝，绝不把不存在的地图坐标交给游戏（会弹「坐标不存在」）。
      var _bndJ = mapBoundsTop();
      res.mapBounds = { width: _bndJ.width, height: _bndJ.height, via: _bndJ.via };
      res.boundsVia = _bndJ.via;
      if (mapGridOutOfBoundsTop(x, y, _bndJ)) {
        res.err = 'out-of-bounds';
        res.jumped = false;
        res.via = '';
        MAP_JUMP_RESULT = res;
        try {
          Logger.info('map/jump', 'jump skipped: out of bounds', {
            x: x, y: y, jumped: false, skipped: 'out-of-bounds', err: 'out-of-bounds',
            mapBounds: { width: _bndJ.width, height: _bndJ.height, via: _bndJ.via },
            boundsVia: _bndJ.via, boundsKnown: !!_bndJ.known, intent: false
          });
        } catch (eBndLog) { warnSwallowed('12-sys-bridge/mapJumpToGridTop', eBndLog); }
        return false;
      }
      var cc = win.cc || null;
      var utils = null;
      var utilsVia = '';
      try {
        var expJ = (typeof antiqueExportOf === 'function') ? antiqueExportOf('MapJumpUtils', ['chunks:///_virtual/MapJumpUtils.ts', 'MapJumpUtils.ts', 'MapJumpUtils']) : null;
        if (expJ && expJ.found && expJ.value) { utils = expJ.value; utilsVia = 'antiqueExportOf:' + (expJ.via || 'sys'); }
      } catch (e0) { utils = null; }
      if (!utils) {
        try { utils = sysExportOfTop(win, 'MapJumpUtils', ['chunks:///_virtual/MapJumpUtils.ts', 'MapJumpUtils.ts', 'MapJumpUtils']); if (utils) utilsVia = 'sysExportOfTop'; } catch (e0b) { utils = null; }
      }
      if (!utils) {
        try {
          var d = (cc && (cc.MapJumpUtils || cc.map_jump_utils)) || null;
          if (d) { utils = d; utilsVia = 'cc.MapJumpUtils'; }
        } catch (e1) { warnSwallowed('12-sys-bridge/mapJumpToGridTop', e1); }
      }
      try {
        if (utils && typeof utils === 'object' && typeof utils.jumpToMapPos !== 'function' && typeof utils.jumpToMapByWPos !== 'function') {
          if (utils.MapJumpUtils && (typeof utils.MapJumpUtils.jumpToMapPos === 'function' || typeof utils.MapJumpUtils.jumpToMapByWPos === 'function')) { utils = utils.MapJumpUtils; utilsVia += '/.MapJumpUtils'; }
          else if (utils.default && (typeof utils.default.jumpToMapPos === 'function' || typeof utils.default.jumpToMapByWPos === 'function')) { utils = utils.default; utilsVia += '/.default'; }
        }
      } catch (e1b) { warnSwallowed('12-sys-bridge/mapJumpToGridTop', e1b); }
      if (!utils || (typeof utils.jumpToMapPos !== 'function' && typeof utils.jumpToMapByWPos !== 'function')) { res.err = 'no-jump-utils'; MAP_JUMP_RESULT = res; return false; }
      res.utilsVia = utilsVia;
      mapJumpIntentMark();
      res.intent = true;
      // jumpToMapPos 的 ortho 缺省落到 2.6：带上当前 ortho，避免每次跳转顺带改缩放。
      var _jumpOrtho = 0;
      try { _jumpOrtho = (typeof utils.getCameraOrthoHeight === 'function') ? (Number(utils.getCameraOrthoHeight()) || 0) : 0; } catch (eOhJ) { _jumpOrtho = 0; }
      if (typeof utils.jumpToMapPos === 'function') {
        try {
          var jpRet = utils.jumpToMapPos(x, y, 0.2, null, false, _jumpOrtho > 0 ? _jumpOrtho : undefined, undefined);
          MAP_JUMP_LAST_PROMISE = (jpRet && typeof jpRet.then === 'function') ? jpRet : null;
          if (jpRet && typeof jpRet.catch === 'function') {
            jpRet.catch(function (eJp) {
              try { Logger.warn('map/jump', 'jump rejected', { x: x, y: y, err: truncText(errMsgOf(eJp), 80), via: utilsVia }); } catch (eL) { }
            });
          }
          res.jumped = true;
          res.via = 'MapJumpUtils.jumpToMapPos(' + utilsVia + ')';
          MAP_JUMP_RESULT = res;
          try { Logger.info('map/jump', 'map jump dispatched', { x: x, y: y, via: res.via, intent: true, mapBounds: { width: _bndJ.width, height: _bndJ.height, via: _bndJ.via }, boundsVia: _bndJ.via }); } catch (eLJ) { }
          return true;
        } catch (eJumpPos) {
          res.err = truncText(errMsgOf(eJumpPos), 60);
        }
      }
      if (typeof utils.jumpToMapByWPos === 'function') {
        var wpos = null;
        try {
          var mu = (cc && cc.MapUtils) || sysExportOfTop(win, 'MapUtils', protoPathHintsOf('MapUtils'));
          if (mu && typeof mu.gridPosToWorldPos === 'function') {
            var w = mu.gridPosToWorldPos(x, y);
            if (w && typeof w.x === 'number') wpos = { x: w.x, z: (typeof w.z === 'number' ? w.z : -(w.y || 0)) };
          }
        } catch (e2) { wpos = null; }
        if (!wpos) wpos = { x: x + 0.5, z: -(y + 0.5) };
        try {
          utils.jumpToMapByWPos(wpos, 0.2);
          res.jumped = true;
          res.via = 'MapJumpUtils.jumpToMapByWPos';
          MAP_JUMP_RESULT = res;
          return true;
        } catch (eJumpW) {
          res.err = truncText(errMsgOf(eJumpW), 60);
        }
      }
      if (!res.jumped) {
        try {
          var muF = (cc && cc.MapUtils) || sysExportOfTop(win, 'MapUtils', protoPathHintsOf('MapUtils'));
          var camCls = null;
          try { camCls = sysExportOfTop(win, 'slgMapCameraManager', protoPathHintsOf('slg_map_camera').concat(['slgMapCameraManager'])); } catch (eCam0) { camCls = null; }
          var camInst = camCls ? (camCls.instance || camCls.Instance || camCls._instance || camCls) : null;
          var wposF = null;
          if (muF && typeof muF.gridPosToWorldPos === 'function') {
            var wF = muF.gridPosToWorldPos(x, y);
            if (wF && typeof wF.x === 'number') wposF = wF;
          }
          if (!wposF) wposF = { x: x + 0.5, z: -(y + 0.5) };
          if (camInst && typeof camInst.cameraMoveToPos === 'function') {
            camInst.cameraMoveToPos(wposF, false, _jumpOrtho > 0 ? _jumpOrtho : undefined, 0.2, null);
            res.jumped = true;
            res.via = 'slgMapCameraManager.cameraMoveToPos';
            MAP_JUMP_RESULT = res;
            try { Logger.info('map/jump', 'map jump (fallback)', { x: x, y: y, via: res.via, intent: true }); } catch (eLJ2) { }
            return true;
          }
        } catch (eCamF) { res.err = truncText(errMsgOf(eCamF), 60); }
      }
    } catch (e3) {
      res.err = truncText(errMsgOf(e3), 60);
    }
    MAP_JUMP_RESULT = res;
    return false;
  }
  // 平滑相机移动（遍历/定位用）：cameraMoveToPos(world, false, 当前 ortho, dur, cb, curve)。
  // 不用 jumpToMapPos（0.2s 瞬移、缺省 ortho 2.6 改缩放）；MapUtils / slgMapCameraManager 每拍重取，不跨帧缓存。
  function mapCameraInstTop(win) {
    var cc = win ? win.cc : null;
    var camCls = (cc && cc.slgMapCameraManager) || null;
    if (!camCls) {
      try { camCls = sysExportOfTop(win, 'slgMapCameraManager', ['chunks:///_virtual/slg_map_camera.ts', 'slg_map_camera.ts', 'slgMapCameraManager']); } catch (eC) { camCls = null; }
    }
    return camCls ? (camCls.instance || camCls.Instance || camCls._instance || camCls) : null;
  }
  function mapPanToGridTop(x, y, durSec, orthoIn) {
    var res = { at: Date.now(), x: x, y: y, ok: false, via: '', err: '', dur: 0 };
    try {
      if (mapGridOutOfBoundsTop(x, y, mapBoundsTop())) { res.err = 'out-of-bounds'; return res; }
      var win = logicWinOf();
      if (!win) { res.err = 'no-logic-win'; return res; }
      var cc = win.cc || null;
      var mu = (cc && cc.MapUtils) || null;
      if (!mu || typeof mu.gridPosToWorldPos !== 'function') {
        try { mu = sysExportOfTop(win, 'MapUtils', protoPathHintsOf('MapUtils')); } catch (eM) { mu = null; }
      }
      var inst = mapCameraInstTop(win);
      if (!inst || typeof inst.cameraMoveToPos !== 'function') { res.err = 'no-camera-api'; return res; }
      if (!mu || typeof mu.gridPosToWorldPos !== 'function') { res.err = 'no-map-utils'; return res; }
      var w = mu.gridPosToWorldPos(x, y);
      if (!w || typeof w.x !== 'number') { res.err = 'no-world-pos'; return res; }
      var ortho = Number(orthoIn) || 0;
      if (!(ortho > 0)) {
        try { ortho = Number(inst.currentCamera && inst.currentCamera.orthoHeight) || 0; } catch (eO) { ortho = 0; }
      }
      var dur = Math.min(1.8, Math.max(0.6, Number(durSec) || 0.6));
      inst.cameraMoveToPos(w, false, ortho > 0 ? ortho : undefined, dur, null);
      res.ok = true; res.via = 'cameraMoveToPos'; res.dur = dur;
    } catch (eP) { res.err = truncText(errMsgOf(eP), 60); }
    return res;
  }
  // 当前相机所在格：用来判断用户是否动了相机（偏离扫格目标即让路）。
  function mapCameraGridTop() {
    try {
      var win = logicWinOf();
      if (!win) return null;
      var cc = win.cc || null;
      var mu = (cc && cc.MapUtils) || null;
      if (!mu || typeof mu.worldPosToGridPos !== 'function') mu = sysExportOfTop(win, 'MapUtils', protoPathHintsOf('MapUtils'));
      var inst = mapCameraInstTop(win);
      var p = inst && inst.currentCamera && inst.currentCamera.node && inst.currentCamera.node.position;
      if (!p || typeof p.x !== 'number' || !mu || typeof mu.worldPosToGridPos !== 'function') return null;
      var g = mu.worldPosToGridPos(p);
      if (!g || typeof g.x !== 'number' || typeof g.y !== 'number') return null;
      return { x: Math.round(g.x), y: Math.round(g.y) };
    } catch (eG) { warnSwallowed('12-sys-bridge/mapCameraGridTop', eG); return null; }
  }
  function mapJumpLastResult() {
    var r = MAP_JUMP_RESULT || {};
    return {
      at: r.at || 0, x: (r.x === null ? null : r.x), y: (r.y === null ? null : r.y),
      jumped: !!r.jumped, via: r.via || '', err: r.err || '', intent: !!r.intent,
      intentActive: mapJumpIntentActive(),
      mapBounds: r.mapBounds || null, boundsVia: r.boundsVia || ''
    };
  }
  // 越界跳转统一入口（treasure/caravan 等所有调用方）：越界/坐标未知都不发跳转，写 skipped 日志。
  function mapSafeJumpTop(x, y, meta) {
    var out = { x: null, y: null, jumped: false, via: '', err: '', skipped: '', boundsVia: '', mapBounds: null };
    var bnd = mapBoundsTop();
    out.mapBounds = { width: bnd.width, height: bnd.height, via: bnd.via };
    out.boundsVia = bnd.via;
    if (typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) {
      out.err = 'no-coords';
      out.skipped = 'no-coords';
      return out;
    }
    out.x = x; out.y = y;
    if (mapGridOutOfBoundsTop(x, y, bnd)) {
      out.err = 'out-of-bounds';
      out.skipped = 'out-of-bounds';
      return out;
    }
    var ok = false;
    try { ok = mapJumpToGridTop(x, y); } catch (e0) { ok = false; }
    var jr = {};
    try { jr = mapJumpLastResult(); } catch (e1) { jr = {}; }
    out.jumped = !!ok;
    out.via = jr.via || '';
    out.err = jr.err || '';
    if (!ok && out.err === 'out-of-bounds') out.skipped = 'out-of-bounds';
    void meta;
    return out;
  }

  function registerRegistryKeysTop(win, extraHints) {
    void extraHints;
    var out = [];
    var seen = {};
    function push(k) {
      var s = String(k === null || k === undefined ? '' : k);
      if (s === '' || seen[s]) return;
      seen[s] = true;
      out.push(s);
    }
    try {
      var regs = sysRegsOfTop(win);
      regs.forEach(function (reg) {
        try {
          if (reg && typeof reg.keys === 'function') { Array.from(reg.keys()).forEach(push); return; }
        } catch (e) { }
        try { if (reg && typeof reg === 'object') Object.keys(reg).forEach(push); } catch (e2) { }
      });
      var cc = win && win.cc ? win.cc : null;
      try {
        var rn = cc && cc.js ? (cc.js._registeredClassNames || null) : null;
        if (rn) Object.keys(rn).forEach(push);
      } catch (e3) { warnSwallowed('12-sys-bridge/registerRegistryKeysTop', e3); }
    } catch (e4) { warnSwallowed('12-sys-bridge/registerRegistryKeysTop', e4); }
    return out;
  }
  function sysKeysHintTop(win, frag) {
    var out = [];
    registerRegistryKeysTop(win, []).forEach(function (k) { if (String(k).indexOf(frag) !== -1) out.push(String(k)); });
    return out.slice(0, 10);
  }
  function isMapLike(v) {
    if (!v || typeof v !== 'object') return false;
    try { if (Object.prototype.toString.call(v) === '[object Map]') return true; } catch (eM) { }
    try { return typeof v.size === 'number' && typeof v.forEach === 'function' && typeof v.get === 'function'; } catch (eM2) { return false; }
  }
  function mapSizeOf(v) {
    if (!v) return 0;
    try { if (typeof v.size === 'number') return v.size; } catch (e) { return 0; }
    return 0;
  }

