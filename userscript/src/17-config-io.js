  // 配置导入 / 导出（纯逻辑，无 DOM）。envelope 只承载单个档案的配置对象，
  // 全局键（logLevel/bindings/profiles/defaultProfile/netLatency/quickGather）永不进出。
  var ConfigIO = (function () {
    var KIND = 'sgbh-config';
    var SCHEMA = 1;
    var MAX_BYTES = 1024 * 1024;

    var ERR_TEXT = {
      E_EMPTY: '未选择文件或文件为空',
      E_TOO_LARGE: '文件过大（上限 1 MiB）',
      E_READ_FAILED: '文件读取失败',
      E_PARSE: '不是合法的 JSON',
      E_KIND: '不是 sgbh-helper 配置导出文件',
      E_SCHEMA_UNSUPPORTED: '配置版本不支持',
      E_CONFIG_MISSING: '缺少 config 对象',
      E_STARS: '加星列表无效',
      E_NOOP: '无变化，未写入'
    };
    function errTextOf(code) { return ERR_TEXT[String(code || '')] || ''; }
    function fail(code) {
      return { ok: false, code: String(code || ''), text: errTextOf(code), envelope: null, config: null };
    }

    function buildEnvelope(profileCfg, isDefault, meta) {
      var m = meta || {};
      var env = {
        kind: KIND,
        schema: SCHEMA,
        scriptVersion: String(m.scriptVersion || ''),
        exportedAt: (typeof m.exportedAt === 'number') ? m.exportedAt : Date.now(),
        profileKey: String(m.profileKey || ''),
        profileLabel: String(m.profileLabel || ''),
        isDefault: !!isDefault,
        config: (profileCfg && typeof profileCfg === 'object') ? profileCfg : {},
        rallyStars: starListOf(m.stars)
      };
      return JSON.stringify(env, null, 2);
    }

    function parseEnvelope(text) {
      var raw = (text === null || text === undefined) ? '' : String(text);
      if (raw.trim() === '') return fail('E_EMPTY');
      try { if (raw.length > MAX_BYTES) return fail('E_TOO_LARGE'); } catch (eLen) { }
      var env = null;
      try { env = JSON.parse(raw); } catch (eParse) { return fail('E_PARSE'); }
      if (!env || typeof env !== 'object' || Array.isArray(env)) return fail('E_PARSE');
      if (String(env.kind || '') !== KIND) return fail('E_KIND');
      // schema 必须是恰好等于 1 的 number：0/负数/小数/字符串/缺失/>1 全部拒绝。
      if (!(typeof env.schema === 'number' && isFinite(env.schema) && env.schema === SCHEMA)) return fail('E_SCHEMA_UNSUPPORTED');
      if (!env.config || typeof env.config !== 'object' || Array.isArray(env.config)) return fail('E_CONFIG_MISSING');
      var starIds = [];
      if (env.rallyStars !== undefined) {
        if (!Array.isArray(env.rallyStars)) return fail('E_STARS');
        starIds = starListOf(env.rallyStars).map(function (e) { return e.roleId; });
      }
      return { ok: true, code: '', text: '', envelope: env, config: env.config, starIds: starIds };
    }

    // 本地加星（收藏 / 星标）随配置 envelope 一起导出 / 导入：只带 roleId 与显示名；
    // 数据来自游戏（massDatas[].collectTime>0 与 Storage 键 <own>_alliance_war_collect<roleId>），不是 profile 配置。
    function starListOf(list) {
      var out = [];
      (Array.isArray(list) ? list : []).forEach(function (e) {
        var rid = starIdOf(e && e.roleId);
        if (rid !== '') out.push({ roleId: rid, name: String((e && e.name) || '').slice(0, 32) });
      });
      return out;
    }

    function isPlainObject(v) {
      return !!(v && typeof v === 'object' && !Array.isArray(v));
    }

    // merge：对象递归合并，数组与标量整体替换（导入值优先）；导入缺失的键保留本地。
    function deepMerge(base, incoming) {
      if (!isPlainObject(incoming)) return incoming;
      var out = isPlainObject(base) ? Object.assign({}, base) : {};
      Object.keys(incoming).forEach(function (k) {
        var iv = incoming[k];
        if (isPlainObject(iv) && isPlainObject(out[k])) out[k] = deepMerge(out[k], iv);
        else out[k] = iv;
      });
      return out;
    }

    function mergeInto(target, incoming, mode) {
      var modeStr = (String(mode || '') === 'replace') ? 'replace' : 'merge';
      if (!isPlainObject(incoming)) return { ok: false, code: 'E_CONFIG_MISSING', text: errTextOf('E_CONFIG_MISSING'), config: null, mode: modeStr };
      var tgt = isPlainObject(target) ? target : {};
      var merged = (modeStr === 'replace') ? incoming : deepMerge(tgt, incoming);
      // 唯一并集例外：出征队列共享。merge 时本地 + 导入的 presetIds 取并集，
      // 且两份必须是同一数组引用（replace 不做并集，整体替换）。
      try {
        var unionIds = [];
        if (modeStr !== 'replace') {
          var seenPid = {};
          [tgt, incoming].forEach(function (o) {
            var ids = [];
            try { ids = npcSharedPresetIdsOf(o) || []; } catch (eU) { ids = []; }
            ids.forEach(function (id) { var k = String(id); if (!seenPid[k]) { seenPid[k] = true; unionIds.push(id); } });
          });
        }
        merged = normalizeProfile(merged);
        if (merged && merged.mobHunt && merged.campRaid) {
          var shared = (unionIds.length > 0) ? unionIds.slice(0, 50) : npcSharedPresetIdsOf(merged);
          merged.mobHunt.presetIds = shared;
          merged.campRaid.presetIds = shared;
        }
      } catch (eNorm) { warnSwallowed('17-config-io/mergeInto', eNorm); }
      return { ok: true, code: '', text: '', config: merged, mode: modeStr };
    }

    return {
      KIND: KIND, SCHEMA: SCHEMA, MAX_BYTES: MAX_BYTES,
      ERROR_TEXT: ERR_TEXT, errTextOf: errTextOf,
      buildEnvelope: buildEnvelope, parseEnvelope: parseEnvelope,
      mergeInto: mergeInto, deepMerge: deepMerge
    };
  })();
