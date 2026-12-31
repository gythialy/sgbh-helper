  // 单 ID 档案：未命中绑定时写 defaultProfile 模板，不得以 __default__ 作为 profiles 键
  function defaultProfile() {
    return {
      masterEnabled: true,
      wheel: { enabled: true, step: 30 },
      chatAt: { enabled: false },
      // 马车候选不再设数量上限（topN 已废弃）：旧存档里的 caravan.topN 一律忽略、不再落盘。
      caravan: { enabled: false },
      treasure: {
        enabled: false, autoCollectOwn: false, autoProtectAlly: false,
        protect: { enabled: false, autoExecute: false, radius: 200, marginMultiple: 1.5, autoCollectOwn: false, autoProtectAlly: false, dailyLimit: 3 },
        rob: { enabled: false, autoExecute: false, valueKeywords: [], reserveCount: 0, coexistWithProtect: false, dailyLimit: 3 }
      },
      rally: { enabled: false, autoJoin: false, minRemainSec: 0, maxRemainSec: null, pollMs: 5000, minBonusPercent: null, manualOverride: {}, protocolJoin: { enabled: false, allowedPresetKeys: [], strongestPresetKey: '', autoLaunchStrongest: false, weakPeriodEnabled: false, fillRemainingSlots: true }, normalJoin: { enabled: false, targetTypes: ['world_boss', 'explore_rally', 'seven_capture', 'pve_whisperer'], heroRallyHeroIds: [], presetKey: '' }, summonRally: defaultSummonRally() },
      mobHunt: { enabled: false, autoExecute: false, level: 1, presetIds: [] },
      campRaid: { enabled: false, autoExecute: false, level: 1, presetIds: [] }
    };
  }

  // 「自动召唤孙策/华佗 + 自动集结」配置。没有启用开关（与流寇/山贼营寨同口径）：
  // 候选页「集结监控」卡的「开始」按钮（SearchSession.start('rally', [])）即唯一的运行前提，
  // 因此这里只留「选哪个首领」「带哪一支队伍」与几个内部节拍/超时常量。
  function defaultSummonRally() {
    return {
      targetBossId: '',          // 目标首领（CfgPveEventGroup.bossId = CfgWorldBoss id）单选；'' = 未选
      presetKey: '',             // 出征预设队伍单选（单值，'' = 未选）
      pollMs: 3000,              // 本功能节拍（夹取 500–5000）
      bossWaitMs: 8000,          // 召唤后等 Boss 出现的窗口
      launchCooldownMs: 15000,   // 发起集结的冷却
      itemPollMs: 30000          // Boss 消失后下一轮的等待间隔
    };
  }
  function summonRallyIdOf(v) {
    if (typeof v === 'number' && isFinite(v)) return String(v).trim().slice(0, 60);
    if (typeof v === 'string') return v.trim().slice(0, 60);
    return '';
  }
  function normalizeSummonRally(raw, base) {
    perfBump('normalizeCalls');
    var d = defaultSummonRally();
    var b = (base && typeof base === 'object') ? base : d;
    var r = {
      targetBossId: summonRallyIdOf(b.targetBossId),
      presetKey: normalizePresetKeyOf(b.presetKey),
      pollMs: clampSummonNum(b.pollMs, d.pollMs, 500, 5000),
      bossWaitMs: clampSummonNum(b.bossWaitMs, d.bossWaitMs, 3000, 30000),
      launchCooldownMs: clampSummonNum(b.launchCooldownMs, d.launchCooldownMs, 5000, 60000),
      itemPollMs: clampSummonNum(b.itemPollMs, d.itemPollMs, 5000, 300000)
    };
    if (!raw || typeof raw !== 'object') return r;
    if (raw.targetBossId !== undefined) r.targetBossId = summonRallyIdOf(raw.targetBossId);
    if (raw.presetKey !== undefined) r.presetKey = normalizePresetKeyOf(raw.presetKey);
    r.pollMs = clampSummonNum(raw.pollMs, r.pollMs, 500, 5000);
    r.bossWaitMs = clampSummonNum(raw.bossWaitMs, r.bossWaitMs, 3000, 30000);
    r.launchCooldownMs = clampSummonNum(raw.launchCooldownMs, r.launchCooldownMs, 5000, 60000);
    r.itemPollMs = clampSummonNum(raw.itemPollMs, r.itemPollMs, 5000, 300000);
    return r;
  }
  function clampSummonNum(v, base, lo, hi) {
    var n = topNumOf(v);
    if (n === null || !isFinite(n)) return base;
    n = Math.round(n);
    if (n < lo) n = lo;
    if (n > hi) n = hi;
    return n;
  }

  function normalizeNpcRaid(raw, base) {
    var r = base || { enabled: false, autoExecute: false, level: 1, presetIds: [] };
    if (!r || typeof r !== 'object') r = { enabled: false, autoExecute: false, level: 1, presetIds: [] };
    if (typeof r.level !== 'number' || !isFinite(r.level)) r.level = 1;
    if (!Array.isArray(r.presetIds)) r.presetIds = [];
    if (!raw || typeof raw !== 'object') return r;
    if (typeof raw.enabled === 'boolean') r.enabled = raw.enabled;
    if (typeof raw.autoExecute === 'boolean') r.autoExecute = raw.autoExecute;
    if (typeof raw.level === 'number' && isFinite(raw.level)) r.level = clampNpcRaidLevel(raw.level);
    else if (typeof raw.level === 'string' && raw.level !== '') {
      var lv = parseInt(raw.level, 10);
      if (isFinite(lv)) r.level = clampNpcRaidLevel(lv);
    }
    if (Array.isArray(raw.presetIds)) {
      var seen = {};
      var list = [];
      raw.presetIds.forEach(function (x) {
        var s = String(x === null || x === undefined ? '' : x).trim();
        if (s === '' || seen[s]) return;
        seen[s] = true;
        list.push(s);
      });
      r.presetIds = list.slice(0, 50);
    }
    r.level = clampNpcRaidLevel(r.level);
    if (!Array.isArray(r.presetIds)) r.presetIds = [];
    return r;
  }

  // 流寇（mobHunt）与山贼营寨（campRaid）共用一份出征队列：两份 presetIds 永远相同。
  // campRaid.presetIds 是「源」，mobHunt 的旧值并入（并集/优先非空），
  // 由 normalizeProfile 写回两份（同一份数组）。
  function npcSharedPresetIdsOf(prof) {
    var mob = (prof && prof.mobHunt && Array.isArray(prof.mobHunt.presetIds)) ? prof.mobHunt.presetIds : [];
    var camp = (prof && prof.campRaid && Array.isArray(prof.campRaid.presetIds)) ? prof.campRaid.presetIds : [];
    var out = [];
    var seen = {};
    function pushAll(list) {
      (list || []).forEach(function (x) {
        var s = String(x === null || x === undefined ? '' : x).trim();
        if (s === '' || seen[s]) return;
        seen[s] = true;
        out.push(s);
      });
    }
    pushAll(camp);
    pushAll(mob);
    return out.slice(0, 50);
  }

  function clampNpcRaidLevel(v) {
    var n = topNumOf(v);
    if (n === null) return 1;
    n = Math.floor(n);
    if (n < 1) n = 1;
    if (n > 35) n = 35;
    return n;
  }

  // 目标类型白名单过滤：按 keys 的顺序输出命中的 key；raw 非法（非数组/字符串）时回退 base 或默认值
  function normalizeTargetKeysOf(raw, base, keys, defKeys) {
    var def = Array.isArray(base) ? base.slice() : defKeys.slice();
    var list = null;
    if (Array.isArray(raw)) list = raw;
    else if (typeof raw === 'string') list = [raw];
    else return def;
    var out = [];
    keys.forEach(function (k) {
      for (var i = 0; i < list.length; i++) {
        var s = String(list[i] === null || list[i] === undefined ? '' : list[i]).trim();
        if (s === k) { out.push(k); return; }
      }
    });
    return out;
  }

  function normalizeTargetTypes(raw, base) {
    return normalizeTargetKeysOf(raw, base, PROTO_JOIN_TARGET_KEYS, PROTO_JOIN_TARGET_DEFAULT);
  }

  function normalizeNormalTargetTypes(raw, base) {
    return normalizeTargetKeysOf(raw, base, NORMAL_JOIN_TARGET_KEYS, NORMAL_JOIN_TARGET_DEFAULT);
  }

  function defaultNormalJoin() {
    return {
      enabled: false,
      targetTypes: NORMAL_JOIN_TARGET_DEFAULT.slice(),
      heroRallyHeroIds: [],
      presetKey: ''
    };
  }
  function normalizePresetKeyOf(v) {
    if (typeof v === 'string') return v.trim().slice(0, 60);
    if (typeof v === 'number' && isFinite(v)) return String(v).trim().slice(0, 60);
    return '';
  }
  function normalizeNormalJoin(raw, base) {
    perfBump('normalizeCalls');
    var b = base && typeof base === 'object' ? base : defaultNormalJoin();
    var r = {
      enabled: typeof b.enabled === 'boolean' ? b.enabled : false,
      targetTypes: normalizeNormalTargetTypes(b.targetTypes, NORMAL_JOIN_TARGET_DEFAULT),
      heroRallyHeroIds: (Array.isArray(b.heroRallyHeroIds) ? b.heroRallyHeroIds : []).slice(),
      presetKey: normalizePresetKeyOf(b.presetKey)
    };
    if (raw && typeof raw === 'object') {
      if (typeof raw.enabled === 'boolean') r.enabled = raw.enabled;
      if (raw.targetTypes !== undefined) r.targetTypes = normalizeNormalTargetTypes(raw.targetTypes, r.targetTypes);
      if (Array.isArray(raw.heroRallyHeroIds)) {
        var seenH = {};
        var hList = [];
        raw.heroRallyHeroIds.forEach(function (x) {
          var s = String(x === null || x === undefined ? '' : x).trim();
          if (s === '' || seenH[s]) return;
          seenH[s] = true;
          hList.push(s);
        });
        r.heroRallyHeroIds = hList.slice(0, 200);
      }
      if (raw.presetKey !== undefined) r.presetKey = normalizePresetKeyOf(raw.presetKey);
    }
    r.targetTypes = normalizeNormalTargetTypes(r.targetTypes, NORMAL_JOIN_TARGET_DEFAULT);
    if (!Array.isArray(r.heroRallyHeroIds)) r.heroRallyHeroIds = [];
    if (typeof r.presetKey !== 'string') r.presetKey = '';
    return r;
  }

  function normalizeProtocolJoin(raw, base) {
    perfBump('normalizeCalls');
    var pj = base || { enabled: false, allowedPresetKeys: [], strongestPresetKey: '' };
    if (!raw || typeof raw !== 'object') return pj;
    if (typeof raw.enabled === 'boolean') pj.enabled = raw.enabled;
    if (Array.isArray(raw.allowedPresetKeys)) {
      var seenPK = {};
      var pkList = [];
      raw.allowedPresetKeys.forEach(function (x) {
        var s = String(x === null || x === undefined ? '' : x).trim();
        if (s === '' || seenPK[s]) return;
        seenPK[s] = true;
        pkList.push(s);
      });
      pj.allowedPresetKeys = pkList.slice(0, 100);
    }
    if (!Array.isArray(pj.allowedPresetKeys)) pj.allowedPresetKeys = [];
    if (typeof raw.strongestPresetKey === 'string') pj.strongestPresetKey = raw.strongestPresetKey.trim().slice(0, 60);
    else if (typeof raw.strongestPresetKey === 'number') pj.strongestPresetKey = String(raw.strongestPresetKey);
    if (!pj.strongestPresetKey) pj.strongestPresetKey = '';
    if (typeof raw.autoLaunchStrongest === 'boolean') pj.autoLaunchStrongest = raw.autoLaunchStrongest;
    else if (typeof pj.autoLaunchStrongest !== 'boolean') pj.autoLaunchStrongest = false;
    if (typeof raw.weakPeriodEnabled === 'boolean') pj.weakPeriodEnabled = raw.weakPeriodEnabled;
    else if (typeof pj.weakPeriodEnabled !== 'boolean') pj.weakPeriodEnabled = false;
    if (typeof raw.fillRemainingSlots === 'boolean') pj.fillRemainingSlots = raw.fillRemainingSlots;
    else if (typeof pj.fillRemainingSlots !== 'boolean') pj.fillRemainingSlots = true;
    // 吕布「最强队伍」的己方集结改为人工发起 —— 自动发起开关已删除，
    // 旧存档里的 protocolJoin.autoLaunch 一律丢弃（不再读取、不再生效）。
    try { delete pj.autoLaunch; } catch (eAl) { }
    return pj;
  }

  function normalizeRally(raw, base) {
    perfBump('normalizeCalls');
    var r = base || { enabled: false, autoJoin: false, minRemainSec: 0, maxRemainSec: null, pollMs: 5000, minBonusPercent: null, manualOverride: {}, protocolJoin: { enabled: false, allowedPresetKeys: [], strongestPresetKey: '', autoLaunchStrongest: false, weakPeriodEnabled: false, fillRemainingSlots: true }, normalJoin: { enabled: false, targetTypes: ['world_boss', 'explore_rally', 'seven_capture', 'pve_whisperer'], heroRallyHeroIds: [], presetKey: '' }, summonRally: defaultSummonRally() };
    if (!raw || typeof raw !== 'object') {
      r.summonRally = normalizeSummonRally(null, r.summonRally);
      return r;
    }
    if (typeof raw.enabled === 'boolean') r.enabled = raw.enabled;
    if (typeof raw.autoJoin === 'boolean') r.autoJoin = raw.autoJoin;
    if (typeof raw.minRemainSec === 'number' && isFinite(raw.minRemainSec) && raw.minRemainSec >= 0) r.minRemainSec = raw.minRemainSec;
    if (raw.maxRemainSec === null) r.maxRemainSec = null;
    else if (typeof raw.maxRemainSec === 'number' && isFinite(raw.maxRemainSec) && raw.maxRemainSec >= 0) r.maxRemainSec = raw.maxRemainSec;
    else if (raw.maxRemainSec !== undefined) r.maxRemainSec = null;
    if (raw.minBonusPercent === null) r.minBonusPercent = null;
    else if (typeof raw.minBonusPercent === 'number' && isFinite(raw.minBonusPercent) && raw.minBonusPercent >= 0) r.minBonusPercent = raw.minBonusPercent;
    else if (raw.minBonusPercent !== undefined) r.minBonusPercent = null;
    if (typeof raw.pollMs === 'number' && isFinite(raw.pollMs)) {
      var pm = Math.round(raw.pollMs);
      if (pm < 1000) pm = 1000;
      if (pm > 60000) pm = 60000;
      r.pollMs = pm;
    }
    if (raw.manualOverride && typeof raw.manualOverride === 'object') {
      r.manualOverride = {
        minRemainSec: typeof raw.manualOverride.minRemainSec === 'boolean' ? raw.manualOverride.minRemainSec : !!r.manualOverride.minRemainSec,
        maxRemainSec: typeof raw.manualOverride.maxRemainSec === 'boolean' ? raw.manualOverride.maxRemainSec : !!r.manualOverride.maxRemainSec,
        minBonusPercent: typeof raw.manualOverride.minBonusPercent === 'boolean' ? raw.manualOverride.minBonusPercent : !!r.manualOverride.minBonusPercent,
        pollMs: typeof raw.manualOverride.pollMs === 'boolean' ? raw.manualOverride.pollMs : !!r.manualOverride.pollMs
      };
    }
    if (!r.manualOverride || typeof r.manualOverride !== 'object') r.manualOverride = {};
    if (raw.protocolJoin && typeof raw.protocolJoin === 'object') r.protocolJoin = normalizeProtocolJoin(raw.protocolJoin, r.protocolJoin || normalizeProtocolJoin(null, null));
    r.normalJoin = normalizeNormalJoin(raw.normalJoin, r.normalJoin);
    r.summonRally = normalizeSummonRally(raw.summonRally, r.summonRally);
    return r;
  }

  // 缓存值只读：调用方不得改写，要改就改 raw 再 saveConfig
  var NORM_CACHE_SLOTS = 4;
  var _normCache = { rally: [], proto: [], normal: [] };
  function cfgSigOf(raw) {
    if (raw === null || raw === undefined) return 'nil';
    if (typeof raw !== 'object') return 'v:' + String(raw);
    try {
      var s = JSON.stringify(raw);
      return (typeof s === 'string') ? s : 'opaque';
    } catch (e0) { return 'opaque'; }
  }
  function clearConfigNormCache() {
    _normCache.rally = [];
    _normCache.proto = [];
    _normCache.normal = [];
  }
  function cfgRevNow() {
    return (runtime && typeof runtime.configRev === 'number' && isFinite(runtime.configRev)) ? runtime.configRev : 0;
  }
  function normCacheGet(kind, raw, sig, rev) {
    var arr = _normCache[kind];
    for (var i = 0; i < arr.length; i++) {
      var e = arr[i];
      if (e.raw === raw && e.rev === rev && e.sig === sig && e.val) return e.val;
    }
    return null;
  }
  function normCachePut(kind, raw, sig, rev, val) {
    var arr = _normCache[kind];
    arr.unshift({ raw: raw, sig: sig, rev: rev, val: val });
    if (arr.length > NORM_CACHE_SLOTS) arr.length = NORM_CACHE_SLOTS;
  }
  function normalizeRallyCached(raw) {
    var sig = cfgSigOf(raw);
    var rev = cfgRevNow();
    if (sig !== 'opaque') {
      var hitR = normCacheGet('rally', raw, sig, rev);
      if (hitR) { perfBump('normalizeCacheHits'); return hitR; }
    }
    var valR = normalizeRally(raw, normalizeRally(null, null));
    if (sig !== 'opaque') normCachePut('rally', raw, sig, rev, valR);
    return valR;
  }
  function normalizeNormalJoinCached(raw) {
    var sig = cfgSigOf(raw);
    var rev = cfgRevNow();
    if (sig !== 'opaque') {
      var hitN = normCacheGet('normal', raw, sig, rev);
      if (hitN) { perfBump('normalizeCacheHits'); return hitN; }
    }
    var valN = normalizeNormalJoin(raw, null);
    if (sig !== 'opaque') normCachePut('normal', raw, sig, rev, valN);
    return valN;
  }
  function localDateKey(ts) {
    var ms = (typeof ts === 'number' && isFinite(ts)) ? ts : Date.now();
    var d = new Date(ms + 8 * 3600 * 1000);
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate());
  }

  function normalizeTreasure(raw) {
    var base = {
      protect: { enabled: false, autoExecute: false, radius: 200, marginMultiple: 1.5, autoCollectOwn: false, autoProtectAlly: false, dailyLimit: 3 },
      rob: { enabled: false, autoExecute: false, valueKeywords: [], reserveCount: 0, coexistWithProtect: false, dailyLimit: 3 }
    };
    if (raw && typeof raw === 'object') {
      if (raw.protect && typeof raw.protect === 'object') {
        if (typeof raw.protect.enabled === 'boolean') base.protect.enabled = raw.protect.enabled;
        if (typeof raw.protect.autoExecute === 'boolean') base.protect.autoExecute = raw.protect.autoExecute;
        if (typeof raw.protect.radius === 'number' && isFinite(raw.protect.radius) && raw.protect.radius > 0) base.protect.radius = raw.protect.radius;
        if (typeof raw.protect.marginMultiple === 'number' && isFinite(raw.protect.marginMultiple) && raw.protect.marginMultiple >= 1) base.protect.marginMultiple = raw.protect.marginMultiple;
        if (typeof raw.protect.autoCollectOwn === 'boolean') base.protect.autoCollectOwn = raw.protect.autoCollectOwn;
        if (typeof raw.protect.autoProtectAlly === 'boolean') base.protect.autoProtectAlly = raw.protect.autoProtectAlly;
        if (typeof raw.protect.dailyLimit === 'number' && isFinite(raw.protect.dailyLimit)) {
          var dlP = Math.floor(raw.protect.dailyLimit);
          base.protect.dailyLimit = dlP < 0 ? 0 : (dlP > 20 ? 20 : dlP);
        }
      }
      if (raw.rob && typeof raw.rob === 'object') {
        if (typeof raw.rob.enabled === 'boolean') base.rob.enabled = raw.rob.enabled;
        if (typeof raw.rob.autoExecute === 'boolean') base.rob.autoExecute = raw.rob.autoExecute;
        if (Array.isArray(raw.rob.valueKeywords)) base.rob.valueKeywords = raw.rob.valueKeywords.map(function (x) { return String(x); }).filter(function (s) { return s !== ''; });
        if (typeof raw.rob.reserveCount === 'number' && isFinite(raw.rob.reserveCount) && raw.rob.reserveCount >= 0) base.rob.reserveCount = Math.floor(raw.rob.reserveCount);
        if (typeof raw.rob.coexistWithProtect === 'boolean') base.rob.coexistWithProtect = raw.rob.coexistWithProtect;
        if (typeof raw.rob.dailyLimit === 'number' && isFinite(raw.rob.dailyLimit)) {
          var dlR = Math.floor(raw.rob.dailyLimit);
          base.rob.dailyLimit = dlR < 0 ? 0 : (dlR > 20 ? 20 : dlR);
        }
      }
      base.autoCollectOwn = base.protect.autoCollectOwn;
      base.autoProtectAlly = base.protect.autoProtectAlly;
    }
    base.enabled = base.protect.enabled || base.rob.enabled;
    return base;
  }

  function treasureCfgOf(profile) {
    if (!profile || typeof profile !== 'object') return normalizeTreasure(null);
    return normalizeTreasure(profile.treasure);
  }

  function normalizeProfile(raw) {
    var p = defaultProfile();
    if (!raw || typeof raw !== 'object') return p;
    if (typeof raw.masterEnabled === 'boolean') p.masterEnabled = raw.masterEnabled;
    if (raw.wheel && typeof raw.wheel === 'object') {
      if (typeof raw.wheel.enabled === 'boolean') p.wheel.enabled = raw.wheel.enabled;
      if (typeof raw.wheel.step === 'number' && isFinite(raw.wheel.step) && raw.wheel.step > 0) p.wheel.step = raw.wheel.step;
    }
    if (raw.chatAt && typeof raw.chatAt === 'object' && typeof raw.chatAt.enabled === 'boolean') p.chatAt.enabled = raw.chatAt.enabled;
    // 马车候选已不设数量上限：旧存档的 caravan.topN 直接忽略（不再读进档案，也不再写回）。
    if (raw.caravan && typeof raw.caravan === 'object') {
      if (typeof raw.caravan.enabled === 'boolean') p.caravan.enabled = raw.caravan.enabled;
    }
    p.treasure = normalizeTreasure(raw.treasure);
    if (raw.rally && typeof raw.rally === 'object') p.rally = normalizeRally(raw.rally, p.rally);
    if (raw.mobHunt && typeof raw.mobHunt === 'object') p.mobHunt = normalizeNpcRaid(raw.mobHunt, p.mobHunt);
    else p.mobHunt = normalizeNpcRaid(p.mobHunt, p.mobHunt);
    if (raw.campRaid && typeof raw.campRaid === 'object') p.campRaid = normalizeNpcRaid(raw.campRaid, p.campRaid);
    else p.campRaid = normalizeNpcRaid(p.campRaid, p.campRaid);
    // 旧存档合并策略：两份 presetIds 取并集（campRaid 为源、mobHunt 并进来；一方为空直接用另一方），
    // 写回两份同一个数组 —— 流寇 / 山贼营寨永远共用一份出征队列。
    var _npcShared = npcSharedPresetIdsOf(p);
    p.mobHunt.presetIds = _npcShared;
    p.campRaid.presetIds = _npcShared;
    return p;
  }

  function defaultConfig() {
    return {
      masterEnabled: true,
      logLevel: 'INFO',
      netLatency: { showInDebug: true, logChanges: false },
      quickGather: { resLevel: 1, unMinedOnly: true, resOrder: ['FOOD', 'WOOD', 'WATER', 'IRON'], pollMs: 3000, searchGapMs: 1500, searchCacheTtlMs: 10000, searchTimeoutMs: 5000, confirmTimeoutMs: 3000, rejectCooldownMs: 60000, maxPerRun: null },
      sessionTargets: { caravan: true, treasure: true, robSweep: false },
      bindings: [],
      rally: { enabled: false, autoJoin: false, minRemainSec: 0, maxRemainSec: null, pollMs: 5000, minBonusPercent: null, manualOverride: {}, protocolJoin: { enabled: false, allowedPresetKeys: [], strongestPresetKey: '', autoLaunchStrongest: false, weakPeriodEnabled: false, fillRemainingSlots: true }, normalJoin: { enabled: false, targetTypes: ['world_boss', 'explore_rally', 'seven_capture', 'pve_whisperer'], heroRallyHeroIds: [], presetKey: '' }, summonRally: defaultSummonRally() },
      treasure: normalizeTreasure(null),
      // 马车候选不设数量上限（topN 已废弃，旧配置值不再落盘）。
      caravan: { enabled: false },
      mobHunt: { enabled: false, autoExecute: false, level: 1, presetIds: [] },
      campRaid: { enabled: false, autoExecute: false, level: 1, presetIds: [] },
      profiles: {},
      defaultProfile: defaultProfile()
    };
  }

  // 读写失败不再静默：调用方（如宝藏选中）会因此丢数据，至少要能在日志里看到键名与原因。
  // 键名本身就是存储标识、不是凭据，可以整名打印；值一律不打印。
  // 同一个键 30s 内只报一次，避免每次 tick 刷屏。
  var _storageFailAt = {};
  function storageFailWarn(kind, key, fields) {
    var k = kind + '|' + String(key);
    var now = Date.now();
    if (_storageFailAt[k] && (now - _storageFailAt[k]) < 30000) return;
    _storageFailAt[k] = now;
    Logger.warn('storage/' + kind, 'storage ' + (kind === 'write' ? 'write' : 'read') + ' failed', fields);
  }

  function storageGet(key, fallback) {
    try {
      if (typeof GM_getValue === 'function') {
        var v = GM_getValue(key, undefined);
        if (v !== undefined && v !== null) return v;
      }
    } catch (e) {
      storageFailWarn('read', key, { key: String(key), via: 'gm', error: errMsgOf(e) });
    }
    try {
      var raw = window.localStorage.getItem(key);
      if (raw !== null && raw !== undefined) {
        try { return JSON.parse(raw); } catch (e2) { return raw; }
      }
    } catch (e3) {
      storageFailWarn('read', key, { key: String(key), via: 'localStorage', error: errMsgOf(e3) });
    }
    return fallback;
  }

  // 返回是否写入成功：调用方据此判断「落盘了」还是「只在内存里」。
  function storageSet(key, value) {
    var gmVia = 'none';
    try {
      if (typeof GM_setValue === 'function') {
        gmVia = 'gm';
        GM_setValue(key, value);
        return true;
      }
    } catch (e) {
      storageFailWarn('write', key, { key: String(key), via: 'gm', error: errMsgOf(e) });
    }
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e2) {
      storageFailWarn('write', key, { key: String(key), via: gmVia, error: errMsgOf(e2) });
    }
    return false;
  }

  function normalizeConfig(raw) {
    var cfg = defaultConfig();
    if (!raw || typeof raw !== 'object') return cfg;
    if (typeof raw.masterEnabled === 'boolean') cfg.masterEnabled = raw.masterEnabled;
    if (raw.logLevel && LEVELS[String(raw.logLevel).toUpperCase()] !== undefined) cfg.logLevel = String(raw.logLevel).toUpperCase();
    if (Array.isArray(raw.bindings)) cfg.bindings = raw.bindings.filter(function (b) { return b && b.key && b.path; });
    // 全局（非档案）设置：netLatency / quickGather。
    if (raw.netLatency && typeof raw.netLatency === 'object') {
      if (typeof raw.netLatency.showInDebug === 'boolean') cfg.netLatency.showInDebug = raw.netLatency.showInDebug;
      if (typeof raw.netLatency.logChanges === 'boolean') cfg.netLatency.logChanges = raw.netLatency.logChanges;
    }
    if (raw.sessionTargets && typeof raw.sessionTargets === 'object') {
      var stRaw = raw.sessionTargets;
      if (typeof stRaw.caravan === 'boolean') cfg.sessionTargets.caravan = stRaw.caravan;
      if (typeof stRaw.treasure === 'boolean') cfg.sessionTargets.treasure = stRaw.treasure;
      if (typeof stRaw.robSweep === 'boolean') cfg.sessionTargets.robSweep = stRaw.robSweep;
    }
    if (raw.quickGather && typeof raw.quickGather === 'object') {
      var qg = raw.quickGather;
      var dq = cfg.quickGather;
      // 旧存档的 quickGather.enabled 已废弃（卡片不再有启用开关）：直接忽略，不参与门禁也不落盘。
      if (typeof qg.resLevel === 'number' && isFinite(qg.resLevel)) dq.resLevel = Math.max(1, Math.floor(qg.resLevel));
      if (typeof qg.unMinedOnly === 'boolean') dq.unMinedOnly = qg.unMinedOnly;
      if (Array.isArray(qg.resOrder)) {
        var ord = qg.resOrder.map(String).filter(function (x) { return ['FOOD', 'WOOD', 'WATER', 'IRON'].indexOf(x) !== -1; });
        if (ord.length > 0) dq.resOrder = ord;
      }
      ['pollMs', 'searchGapMs', 'searchCacheTtlMs', 'searchTimeoutMs', 'confirmTimeoutMs', 'rejectCooldownMs'].forEach(function (k) {
        if (typeof qg[k] === 'number' && isFinite(qg[k]) && qg[k] > 0) dq[k] = Math.floor(qg[k]);
      });
      dq.maxPerRun = (typeof qg.maxPerRun === 'number' && isFinite(qg.maxPerRun) && qg.maxPerRun > 0) ? Math.floor(qg.maxPerRun) : null;
    }
    if (raw.rally && typeof raw.rally === 'object') cfg.rally = normalizeRally(raw.rally, cfg.rally);
    if (raw.mobHunt && typeof raw.mobHunt === 'object') cfg.mobHunt = normalizeNpcRaid(raw.mobHunt, cfg.mobHunt);
    if (raw.campRaid && typeof raw.campRaid === 'object') cfg.campRaid = normalizeNpcRaid(raw.campRaid, cfg.campRaid);
    // 顶层旧存档同样统一成一份共享出征队列。
    var _npcSharedCfg = npcSharedPresetIdsOf(cfg);
    cfg.mobHunt.presetIds = _npcSharedCfg;
    cfg.campRaid.presetIds = _npcSharedCfg;
    if (raw.treasure && typeof raw.treasure === 'object') cfg.treasure = normalizeTreasure(raw.treasure);
    // 马车候选已不设数量上限：旧顶层配置里的 caravan.topN 同样忽略。
    if (raw.caravan && typeof raw.caravan === 'object') {
      if (typeof raw.caravan.enabled === 'boolean') cfg.caravan.enabled = raw.caravan.enabled;
    }
    cfg.profiles = {};
    if (raw.profiles && typeof raw.profiles === 'object' && !Array.isArray(raw.profiles)) {
      Object.keys(raw.profiles).forEach(function (k) {
        if (/^\d{6,20}$/.test(k)) cfg.profiles[k] = normalizeProfile(raw.profiles[k]);
      });
    }
    cfg.defaultProfile = normalizeProfile(raw.defaultProfile);
    return cfg;
  }

  var lastQueriedPlayerId = null;

  function profileForCurrentId(id) {
    if (!runtime.config || !runtime.config.profiles) return null;
    var key = (id === null || id === undefined) ? '' : String(id);
    if (!key) return null;
    return hasOwnOf(runtime.config.profiles, key) ? runtime.config.profiles[key] : null;
  }

  function activeProfile() {
    var vc = runtime.verifiedCandidate;
    if (vc && vc.value) {
      var p1 = profileForCurrentId(vc.value);
      if (p1) return p1;
    }
    if (lastQueriedPlayerId && lastQueriedPlayerId.value) {
      var p2 = profileForCurrentId(lastQueriedPlayerId.value);
      if (p2) return p2;
    }
    if (runtime.currentProfileId) {
      var p3 = profileForCurrentId(runtime.currentProfileId);
      if (p3) return p3;
    }
    if (runtime.lastConfirmedProfileId) {
      var p4 = profileForCurrentId(runtime.lastConfirmedProfileId);
      if (p4) return p4;
    }
    return null;
  }

