  var AntiqueProto = (function () {
    var PROTO_PENDING = {
      list: [
        'CgAntiquePitDig', 'CgAntiquePitUpgrade', 'CgAntiquePitUpgradeBatch', 'CgAntiquePitSummon'
      ],
      autoEnabled: ['CgAntiquePitReward', 'CgAntiquePitHelp', 'CgAntiquePitRob'],
      args: {
        CgAntiquePitDig: 'id,heros(heroId 数组)',
        CgAntiquePitHelp: 'id',
        CgAntiquePitRob: 'id(Int64 世界地图节点 uid)',
        CgAntiquePitReward: 'id'
      },
      sendEnabled: true,
      note: 'auto: 宝藏会话自动 Reward/Help/Rob；Dig/Upgrade/Summon 不发'
    };

    function maskIdOf(v) {
      try { return maskMiddle(v === null || v === undefined ? '' : (typeof v === 'object' && typeof v.valueOf === 'function' ? v.valueOf() : v)); } catch (e) { warnSwallowed('30-antique-chat/maskIdOf', e); return ''; }
    }

    // Int64（Long / {low,high} / {valueOf}）统一走 idTextOf：裸 String() 会得到 '[object Object]'，
    // 同一个节点就会有两种 key。
    function strOf(v) {
      if (v === null || v === undefined) return '';
      var s = idTextOf(v);
      if (s !== '') return s;
      try { return String(v); } catch (e1) { return ''; }
    }

    function rowOf(kind) {
      return {
        kind: kind,
        source: 'antique.' + kind,
        id: '',
        id64: '',
        metaId: '',
        quality: '',
        qualityNum: null,
        qualityLabel: '',
        state: '',
        stateKey: '',
        stateRaw: null,
        stateVia: '',
        finishTime: null,
        rewardTime: null,
        starLevel: null,
        x: null,
        y: null,
        gridX: null,
        gridY: null,
        gridVia: '',
        rewardText: '',
        own: kind === 'self',
        ally: kind === 'ally',
        roleName: '',
        ownerTag: '',
        roleId: '',
        roleIdMask: '',
        allianceId: '',
        path: '',
        node: null,
        helpersCount: 0,
        helperSelf: false,
        helpedAny: false,
        robbersCount: 0,
        robberSelf: false,
        robLimit: false
      };
    }

    function idListOf(v) {
      var out = [];
      if (!v) return out;
      try {
        var n = Number(v.length);
        if (isFinite(n) && n > 0) {
          for (var i = 0; i < n && i < 2000; i++) {
            var s = strOf(v[i]);
            if (s !== '') out.push(s);
          }
        }
      } catch (e0) { warnSwallowed('30-antique-chat/idListOf', e0); }
      return out;
    }

    function ownRoleIdOf() {
      try {
        if (typeof treasureProfileId === 'function') {
          var pid = treasureProfileId();
          if (pid) return String(pid).trim();
        }
      } catch (e0) { warnSwallowed('30-antique-chat/ownRoleIdOf', e0); }
      return strOf(runtime.currentProfileId || runtime.runningProfileId || runtime.lastConfirmedProfileId);
    }

    function fillHelpRobFlags(row, item, msg) {
      var helpers = [];
      var robbers = [];
      try { helpers = idListOf(msg ? safeFieldOf(msg, 'helpers') : null); } catch (e0) { warnSwallowed('30-antique-chat/fillHelpRobFlags', e0); }
      if (helpers.length === 0) { try { helpers = idListOf(item ? safeFieldOf(item, 'helpers') : null); } catch (e1) { warnSwallowed('30-antique-chat/fillHelpRobFlags', e1); } }
      try { robbers = idListOf(msg ? safeFieldOf(msg, 'robbers') : null); } catch (e2) { warnSwallowed('30-antique-chat/fillHelpRobFlags', e2); }
      if (robbers.length === 0) { try { robbers = idListOf(item ? safeFieldOf(item, 'robbers') : null); } catch (e3) { warnSwallowed('30-antique-chat/fillHelpRobFlags', e3); } }
      var ownId = ownRoleIdOf();
      var helperSelf = false;
      var robberSelf = false;
      for (var i = 0; i < helpers.length; i++) if (ownId && helpers[i] === ownId) helperSelf = true;
      for (var j = 0; j < robbers.length; j++) if (ownId && robbers[j] === ownId) robberSelf = true;
      var helpedAny = helpers.length > 0;
      try { if (safeFieldOf(item, 'IsHelped') === true) helpedAny = true; } catch (e4) { warnSwallowed('30-antique-chat/fillHelpRobFlags', e4); }
      try { if (safeFieldOf(item, 'IsHelped_Self') === true) helperSelf = true; } catch (e5) { warnSwallowed('30-antique-chat/fillHelpRobFlags', e5); }
      try { if (safeFieldOf(item, 'IsRaided_Self') === true) robberSelf = true; } catch (e6) { warnSwallowed('30-antique-chat/fillHelpRobFlags', e6); }
      var robLimit = false;
      try { if (safeFieldOf(item, 'IsRaided_Limit') === true) robLimit = true; } catch (e7) { warnSwallowed('30-antique-chat/fillHelpRobFlags', e7); }
      row.helpersCount = helpers.length;
      row.helperSelf = helperSelf;
      row.helpedAny = helpedAny;
      row.robbersCount = robbers.length;
      row.robberSelf = robberSelf;
      row.robLimit = robLimit;
      return row;
    }

    function stateOf(item, msg, row) {
      var stVal;
      try { stVal = item.State; } catch (e0) { stVal = undefined; }
      if (stVal !== undefined && stVal !== null) {
        var k = antiqueStateKeyOf(stVal, false);
        if (k) {
          row.state = k;
          row.stateKey = k;
          row.stateVia = 'State';
          row.stateRaw = topNumOf(stVal);
          return;
        }
      }
      var rawState = msg ? safeFieldOf(msg, 'state') : undefined;
      var k2 = antiqueStateKeyOf(rawState, true);
      if (k2) {
        row.state = k2;
        row.stateKey = k2;
        row.stateVia = 'msg.state';
        row.stateRaw = topNumOf(rawState);
      }
    }

    // 角色名：协议 schema 是 msg.role.name（HC 结构，另有 allianceAliasName 等）。
    // 兼容 role 为字符串 / roleInfo / 直接字段（roleName / ownerName / nickName / playerName）。
    function roleNameOf(msg) {
      if (!msg) return '';
      var role = safeFieldOf(msg, 'role');
      if (typeof role === 'string') return truncText(role, 40);
      if (role && typeof role === 'object') {
        var fRole = ['name', 'playerName', 'nickName', 'roleName', 'allianceAliasName'];
        for (var i = 0; i < fRole.length; i++) {
          var rv = strOf(safeFieldOf(role, fRole[i]));
          if (rv !== '') return truncText(rv, 40);
        }
      }
      var fDirect = ['roleName', 'ownerName', 'nickName', 'playerName'];
      for (var j = 0; j < fDirect.length; j++) {
        var dv = strOf(safeFieldOf(msg, fDirect[j]));
        if (dv !== '') return truncText(dv, 40);
      }
      var roleInfo = safeFieldOf(msg, 'roleInfo') || safeFieldOf(msg, 'owner');
      if (roleInfo && typeof roleInfo === 'object') {
        var fInfo = ['name', 'playerName', 'nickName', 'roleName'];
        for (var k = 0; k < fInfo.length; k++) {
          var iv = strOf(safeFieldOf(roleInfo, fInfo[k]));
          if (iv !== '') return truncText(iv, 40);
        }
      }
      return '';
    }

    // decode: MapNodeAntiqueData.name_des() = msg.role.name + allianceInfo.aliasName + msg.role.oServerId；
    // 官方分享包 name 为 GetFullName 输出（#server[alias]name），兼容解析取服务器号与盟名。
    function ownerTagOf(data, msg) {
      var sv = '', an = '';
      function take(o) {
        if (!o || typeof o !== 'object') return;
        if (!sv) { var n = topNumOf(safeFieldOf(o, 'oServerId')); if (n === null) n = topNumOf(safeFieldOf(o, 'serverId')); if (n !== null && n > 0) sv = String(n); }
        if (!an) { var a = strOf(safeFieldOf(o, 'allianceAliasName')) || strOf(safeFieldOf(o, 'aliasName')) || strOf(safeFieldOf(o, 'allianceName')); if (a) an = truncText(a, 40); }
      }
      function takeName(t) {
        var m = /^#(\d+)\s*\[([^\]]+)\]/.exec(String(t || '').trim()) || /^\[(\d+)-([^\]]+)\]/.exec(String(t || '').trim());
        if (m) { if (!sv) sv = m[1]; if (!an) an = truncText(m[2], 40); }
      }
      try {
        var mm = msg || {};
        take(safeFieldOf(mm, 'role'));
        if (data) {
          take(safeFieldOf(data, 'allianceInfo')); take(data);
          var dm = safeFieldOf(data, 'msg') || {};
          take(safeFieldOf(dm, 'role')); take(dm); takeName(safeFieldOf(dm, 'name'));
        }
        take(mm); takeName(safeFieldOf(mm, 'name'));
      } catch (eOwn) { warnSwallowed('30-antique-chat/ownerTagOf', eOwn); }
      return (sv || an) ? ('[' + (sv || '未获取到') + '-' + (an || '未获取到') + ']') : '';
    }

    function metaIdOf(msg) {
      if (!msg) return '';
      return truncText(strOf(safeFieldOf(msg, 'metaId')), 40);
    }

    // 单条行数据填充（self / ally 共用）：
    // 字段优先级 item 派生字段 → msg schema 字段（1 id / 2 metaId / 3 finishTime / 4 rewardTime /
    // 5 x / 6 y / 7 level / 8 rewards / 9 role / 10 state）。
    function qualityFallbackOf(metaId) {
      if (metaId === null || metaId === undefined || String(metaId).trim() === '') return null;
      try {
        var win = logicWinOf();
        var cu = cfgUtilsTop(win);
        if (!cu || typeof cu.GetRawConfigById !== 'function') return null;
        var table = 'CfgAntiqueSearch';
        try { table = cfgEnumKeyTop(win, 'AntiqueSearch'); } catch (eEn) { table = 'CfgAntiqueSearch'; }
        var idNum = Number(metaId);
        var args = (isFinite(idNum) && String(metaId).trim() !== '') ? [idNum, String(metaId)] : [String(metaId)];
        for (var i = 0; i < args.length; i++) {
          var row = null;
          try { row = cu.GetRawConfigById(table, args[i]); } catch (e0) { row = null; }
          if (!row) continue;
          var q = antiqueQualityOf(row);
          if (q && q.num !== null) return q;
        }
      } catch (eAll) { warnSwallowed('30-antique-chat/qualityFallbackOf', eAll); }
      return null;
    }

    function antiqueRowFill(row, item, kind) {
      if (!item || typeof item !== 'object') return row;
      var msg = safeFieldOf(item, 'msg') || null;
      row.id64 = strOf(safeFieldOf(item, 'id_64'));
      row.id = row.id64 || strOf(safeFieldOf(item, 'id')) || (msg ? strOf(safeFieldOf(msg, 'id')) : '');
      if (row.id64 === '') row.id64 = row.id;
      row.metaId = metaIdOf(msg) || truncText(strOf(safeFieldOf(item, 'metaId')), 40);
      row.roleName = roleNameOf(msg) || roleNameOf(item) ||
        truncText(strOf(safeFieldOf(item, 'ownerName')), 40) ||
        truncText(strOf(safeFieldOf(item, 'roleName')), 40);
      row.ownerTag = ownerTagOf(item, msg);
      var cfgIn = safeFieldOf(item, 'cfg') || safeFieldOf(item, 'antiqueCfg') || null;
      var q = antiqueQualityOf(cfgIn);
      if ((!q || q.num === null) && row.metaId) {
        var qfb = qualityFallbackOf(row.metaId);
        if (qfb && qfb.num !== null) q = qfb;
      }
      row.quality = q.key;
      row.qualityNum = q.num;
      row.qualityLabel = q.label;
      stateOf(item, msg, row);
      var fin = topNumOf(safeFieldOf(item, 'finishTime'));
      if (fin === null && msg) fin = topNumOf(safeFieldOf(msg, 'finishTime'));
      var rew = topNumOf(safeFieldOf(item, 'rewardTime'));
      if (rew === null && msg) rew = topNumOf(safeFieldOf(msg, 'rewardTime'));
      row.finishTime = fin;
      row.rewardTime = rew;
      var lv = topNumOf(safeFieldOf(item, 'StarLevel'));
      if (lv === null && msg) lv = topNumOf(safeFieldOf(msg, 'level'));
      if (lv === null) lv = topNumOf(safeFieldOf(item, 'level'));
      row.starLevel = lv;
      row.rewardText = antiqueRewardTextOf(item, msg);
      var coords = [
        { x: topNumOf(safeFieldOf(msg, 'x')), y: topNumOf(safeFieldOf(msg, 'y')), via: 'msg.x/y' },
        { x: topNumOf(safeFieldOf(item, 'X')), y: topNumOf(safeFieldOf(item, 'Y')), via: 'item.X/Y' },
        { x: topNumOf(safeFieldOf(msg, 'gridX')), y: topNumOf(safeFieldOf(msg, 'gridY')), via: 'msg.gridX/Y' },
        { x: topNumOf(safeFieldOf(item, 'gridX')), y: topNumOf(safeFieldOf(item, 'gridY')), via: 'item.gridX/Y' }
      ];
      for (var i = 0; i < coords.length; i++) {
        if (coords[i].x !== null && coords[i].y !== null) {
          row.x = coords[i].x;
          row.y = coords[i].y;
          row.gridX = coords[i].x;
          row.gridY = coords[i].y;
          row.gridVia = coords[i].via;
          break;
        }
      }
      fillHelpRobFlags(row, item, msg);
      void kind;
      return row;
    }

    function selfRowOf(item) {
      return antiqueRowFill(rowOf('self'), item, 'self');
    }

    function allyRowOf(item) {
      return antiqueRowFill(rowOf('ally'), item, 'ally');
    }

    function listOf(bag) {
      var out = [];
      if (!bag) return out;
      try {
        if (typeof bag.length === 'number') {
          for (var i = 0; i < bag.length && out.length < 200; i++) out.push(bag[i]);
        }
      } catch (e) { warnSwallowed('30-antique-chat/listOf', e); }
      return out;
    }

    function selfRowsOf(raid) {
      var out = [];
      if (!raid) return out;
      var list = [];
      try { list = listOf(raid.itemDataList_Self || raid._itemDataList_Self); } catch (e0) { list = []; }
      list.forEach(function (it) { out.push(selfRowOf(it)); });
      return out;
    }

    function allyRowsOf(raid) {
      var out = [];
      if (!raid) return out;
      var list = [];
      try { list = listOf(raid.itemDataList_Ally || raid._itemDataList_Ally); } catch (e0) { list = []; }
      list.forEach(function (it) { out.push(allyRowOf(it)); });
      return out;
    }

    function isAntiqueDataLike(d) {
      if (!d || typeof d !== 'object') return false;
      try {
        if (d.antiqueCfg !== undefined || d.IsSelfAlliance !== undefined || d.MaxRaidCount !== undefined) return true;
        var msg = d.msg;
        if (msg && typeof msg === 'object') {
          if (safeFieldOf(msg, 'role') !== undefined || safeFieldOf(msg, 'allianceId') !== undefined) return true;
        }
      } catch (e) { warnSwallowed('30-antique-chat/isAntiqueDataLike', e); }
      return false;
    }

    function antiqueDataOfNode(node) {
      if (!node) return null;
      var d = null;
      try { d = node._data || null; } catch (e0) { d = null; }
      if (isAntiqueDataLike(d)) return d;
      var comps = [];
      try { comps = nodeComponentsOf(node); } catch (e1) { comps = []; }
      for (var i = 0; i < comps.length; i++) {
        var c = comps[i];
        if (!c || typeof c !== 'object') continue;
        var cn = '';
        try { cn = (c.constructor && c.constructor.name) ? String(c.constructor.name) : ''; } catch (e2) { cn = ''; }
        if (cn === 'MapNodeAntiqueData') return c;
        if (isAntiqueDataLike(c)) return c;
      }
      return null;
    }

    function mapUtilsOf() {
      var cc = antiqueCc();
      try { if (cc && cc.MapUtils) return cc.MapUtils; } catch (e0) { }
      var exp = antiqueExportOf('MapUtils', protoPathHintsOf('MapUtils'));
      return exp.found ? exp.value : null;
    }

    // 场景节点上的角色名兜底：node._data / occupyData 的 role / owner / roleName 字段。
    function roleNameOfNode(node) {
      if (!node) return '';
      var cands = [];
      try { cands.push(node._data); } catch (e0) { }
      try { cands.push(safeFieldOf(node._data, 'occupyData')); } catch (e1) { }
      try { cands.push(safeFieldOf(node, 'occupyData')); } catch (e2) { }
      for (var i = 0; i < cands.length; i++) {
        var d = cands[i];
        if (!d || typeof d !== 'object') continue;
        var r = roleNameOf(d) || strOf(safeFieldOf(d, 'ownerName')) || strOf(safeFieldOf(d, 'roleName')) || strOf(safeFieldOf(d, 'owner'));
        if (r !== '') return truncText(r, 40);
      }
      return '';
    }

    function gridOfNode(node, data) {
      var out = { x: null, y: null, via: '' };
      var gx = topNumOf(safeFieldOf(data, 'gridX'));
      var gy = topNumOf(safeFieldOf(data, 'gridY'));
      if (gx !== null && gy !== null) { out.x = gx; out.y = gy; out.via = 'data.gridX/Y'; return out; }
      var wp = null;
      try { wp = node.worldPosition || node.position || null; } catch (e0) { wp = null; }
      if (wp && typeof wp === 'object') {
        var mu = mapUtilsOf();
        if (mu && typeof mu.worldPosToGridPos === 'function') {
          try {
            var g = mu.worldPosToGridPos(wp);
            if (g && typeof g === 'object') {
              out.x = topNumOf(g.x);
              out.y = topNumOf(g.y);
              if (out.x !== null && out.y !== null) out.via = 'worldPosToGridPos';
            }
          } catch (e1) { warnSwallowed('30-antique-chat/gridOfNode', e1); }
        }
      }
      return out;
    }

    var SCENE_ANTIQUE_COMP_SCAN_MAX = 4000;
    var _sceneScanStats = { lastAt: 0, compScanned: 0, byName: 0, byCompName: 0, byCompData: 0 };

    function antiqueNodeProbe(node) {
      if (!node) return null;
      try {
        var selfData = node._data || null;
        if (isAntiqueDataLike(selfData)) return { data: selfData, via: 'node._data' };
      } catch (e0) {
        // 非藏宝图节点的属性 getter 可能对空串 JSON.parse 抛 SyntaxError：属探测预期，不写 swallow。
        if (!(e0 && e0.name === 'SyntaxError')) warnSwallowed('30-antique-chat/antiqueNodeProbe', e0);
      }
      var comps = [];
      try { comps = nodeComponentsOf(node); } catch (e1) { comps = []; }
      for (var i = 0; i < comps.length; i++) {
        var c = comps[i];
        if (!c || typeof c !== 'object') continue;
        var cn = '';
        try { cn = (c.constructor && c.constructor.name) ? String(c.constructor.name) : ''; } catch (e2) { cn = ''; }
        if (/MapNodeAntique/i.test(cn)) {
          if (isAntiqueDataLike(c)) return { data: c, via: 'comp-name:' + cn };
          try {
            var cd = c._data || null;
            if (isAntiqueDataLike(cd)) return { data: cd, via: 'comp-name-data:' + cn };
          } catch (e3) { if (!(e3 && e3.name === 'SyntaxError')) warnSwallowed('30-antique-chat/antiqueNodeProbe', e3); }
          continue;
        }
        if (isAntiqueDataLike(c)) return { data: c, via: 'comp-data:' + (cn || 'anonymous') };
        try {
          var od = c._data || c.data || null;
          if (od && typeof od === 'object' && isAntiqueDataLike(od)) return { data: od, via: 'comp-_data:' + (cn || 'anonymous') };
        } catch (e4) { if (!(e4 && e4.name === 'SyntaxError')) warnSwallowed('30-antique-chat/antiqueNodeProbe', e4); }
      }
      return null;
    }

    function mapContentAntiqueDatas(errors) {
      var list = [];
      try {
        var exp = antiqueExportOf('MapNodeContent', ['chunks:///_virtual/MapNodeContent.ts', 'MapNodeContent.ts', 'MapNodeContent']);
        var cls = (exp && exp.found) ? exp.value : null;
        if (!cls) return list;
        var inst = cls.instance || cls.Instance || cls._instance || null;
        if (!inst) return list;
        var containers = [];
        try { if (typeof inst.getContainer === 'function') { var c43 = inst.getContainer(43); if (c43) containers.push(c43); } } catch (eC0) { }
        try {
          var dm = inst._dataContainers || inst.dataContainers || null;
          if (dm && typeof dm.forEach === 'function') dm.forEach(function (c) { if (c && containers.indexOf(c) < 0) containers.push(c); });
        } catch (eC1) { warnSwallowed('30-antique-chat/mapContentAntiqueDatas', eC1); }
        var seenUid = {};
        containers.forEach(function (c) {
          if (!c) return;
          var nodes = null;
          try { nodes = c.nodes || c._nodes || null; } catch (eC2) { nodes = null; }
          if (!nodes || typeof nodes.forEach !== 'function') return;
          nodes.forEach(function (d) {
            if (!d || typeof d !== 'object') return;
            var dt = null;
            try { dt = topNumOf(safeFieldOf(d, 'dataType')); } catch (eC3) { dt = null; }
            if (dt !== 45 && !isAntiqueDataLike(d)) return;
            var uid = strOf(safeFieldOf(d, 'uid'));
            if (uid !== '' && seenUid[uid]) return;
            if (uid !== '') seenUid[uid] = true;
            list.push(d);
          });
        });
      } catch (eM) {
        if (errors && typeof errors.push === 'function') errors.push('mapContentAntiqueDatas: ' + errMsgOf(eM));
      }
      return list;
    }

    function sceneRowsOf(ctx, errors, idxOut) {
      var out = [];
      var idx = (idxOut && typeof idxOut.push === 'function') ? idxOut : null;
      var seen = {};
      var seenIdx = {};
      var compScanned = 0;
      var statByName = 0;
      var statByCompName = 0;
      var statByCompData = 0;
      var statContent = 0;
      function consume(node, data, path, nm) {
        if (!data || out.length >= 400) return;
        var isSelf = false;
        var isSelfAlliance = false;
        try { isSelf = (safeFieldOf(data, 'IsSelf') === true); } catch (e2) { isSelf = false; }
        try { isSelfAlliance = (safeFieldOf(data, 'IsSelfAlliance') === true); } catch (e3) { isSelfAlliance = false; }
        var msg = safeFieldOf(data, 'msg') || null;
        var uidS = strOf(safeFieldOf(data, 'uid'));
        if (uidS === '' && msg) uidS = strOf(safeFieldOf(msg, 'uid'));
        var metaS = metaIdOf(msg) || truncText(strOf(safeFieldOf(data, 'metaId')), 40);
        var roleS = roleNameOf(msg) || roleNameOfNode(node) || roleNameOf(data);
        var g = gridOfNode(node, data);
        if (idx && idx.length < 400) {
          var ik = uidS || ('grid:' + g.x + ',' + g.y + '|' + metaS + '|' + roleS);
          if (!seenIdx[ik]) {
            seenIdx[ik] = true;
            idx.push({
              uid: uidS, metaId: metaS, roleName: roleS,
              roleId: strOf(safeFieldOf(data, 'roleId')),
              allianceId: strOf(safeFieldOf(data, 'allianceId')),
              gridX: g.x, gridY: g.y, gridVia: g.via || '',
              isSelf: isSelf === true, isSelfAlliance: isSelfAlliance === true,
              path: truncText(path || nm, 120)
            });
          }
        }
        if (isSelf || isSelfAlliance) return;
        var row = rowOf('rob');
        row.node = node;
        row.path = truncText(path || nm, 120);
        row.id = uidS;
        row.id64 = row.id;
        row.metaId = metaS;
        row.roleName = roleS;
        row.ownerTag = ownerTagOf(data, msg);
        row.roleId = strOf(safeFieldOf(data, 'roleId'));
        row.roleIdMask = maskIdOf(row.roleId);
        row.allianceId = strOf(safeFieldOf(data, 'allianceId'));
        var q = antiqueQualityOf(safeFieldOf(data, 'antiqueCfg'));
        row.quality = q.key;
        row.qualityNum = q.num;
        row.qualityLabel = q.label;
        stateOf(data, msg, row);
        row.finishTime = topNumOf(safeFieldOf(data, 'finishTime'));
        row.rewardTime = topNumOf(safeFieldOf(data, 'rewardTime'));
        row.starLevel = topNumOf(safeFieldOf(data, 'StarLevel'));
        row.rewardText = antiqueRewardTextOf(data);
        fillHelpRobFlags(row, data, msg);
        row.x = g.x;
        row.y = g.y;
        row.gridX = g.x;
        row.gridY = g.y;
        row.gridVia = g.via;
        if (row.id === '' && g.x !== null && g.y !== null) row.id = 'grid:' + g.x + ':' + g.y;
        var key = row.id || ('scene|' + g.x + ',' + g.y);
        if (seen[key]) return;
        seen[key] = true;
        out.push(row);
      }
      try {
        var contentDatas = mapContentAntiqueDatas(errors);
        for (var ci = 0; ci < contentDatas.length; ci++) {
          statContent++;
          consume(null, contentDatas[ci], 'MapNodeContent', 'MapNodeContent');
        }
        if (ctx) SceneWalker.walkActiveScene(ctx, function (node) {
          if (!idx && out.length >= 200) return;
          if (idx && out.length >= 200 && idx.length >= 400) return;
          var path = '';
          try { path = SceneWalker.pathOf(node); } catch (e0) { path = ''; }
          var nm = '';
          try { nm = String(node.name || ''); } catch (e1) { nm = ''; }
          var hay = path + ' ' + nm;
          var data = null;
          if (/MapNodeAntique|antique_?node/i.test(hay)) {
            data = antiqueDataOfNode(node);
            if (data) statByName++;
          }
          if (!data && compScanned < SCENE_ANTIQUE_COMP_SCAN_MAX) {
            compScanned++;
            var probe = antiqueNodeProbe(node);
            if (probe && probe.data) {
              data = probe.data;
              if (/^comp-name/.test(String(probe.via || ''))) statByCompName++;
              else if (/^comp-/.test(String(probe.via || ''))) statByCompData++;
            }
          }
          if (!data) return;
          consume(node, data, path, nm);
        });
      } catch (e4) {
        if (errors && typeof errors.push === 'function') errors.push('sceneRowsOf: ' + errMsgOf(e4));
      }
      _sceneScanStats = {
        lastAt: Date.now(), compScanned: compScanned,
        byName: statByName, byCompName: statByCompName, byCompData: statByCompData,
        content: statContent, robCount: out.length
      };
      return out;
    }

    function fillGridFromNodeIndex(rows, idx) {
      var out = { resolved: 0, considered: 0, byUid: 0, byMetaRole: 0, roleFilled: 0 };
      if (!rows || rows.length === 0 || !idx || idx.length === 0) return out;
      var byUid = {};
      var byMetaRole = {};
      idx.forEach(function (e) {
        if (!e) return;
        if (typeof e.gridX !== 'number' || typeof e.gridY !== 'number') return;
        if (e.uid) byUid[String(e.uid)] = e;
        if (e.metaId && e.roleName) byMetaRole[String(e.metaId) + '|' + String(e.roleName)] = e;
      });
      rows.forEach(function (row) {
        if (!row) return;
        var hasGrid = (typeof row.gridX === 'number' && typeof row.gridY === 'number');
        if (hasGrid) {
          fillRoleFromIdx(row, null);
          return;
        }
        out.considered++;
        var hit = null;
        var viaKind = '';
        if (row.id64 && byUid[String(row.id64)]) { hit = byUid[String(row.id64)]; viaKind = 'uid'; }
        if (!hit && row.id && byUid[String(row.id)]) { hit = byUid[String(row.id)]; viaKind = 'uid'; }
        if (!hit && row.metaId && row.roleName) {
          var mk = String(row.metaId) + '|' + String(row.roleName);
          if (byMetaRole[mk]) { hit = byMetaRole[mk]; viaKind = 'metaRole'; }
        }
        if (!hit) {
          fillRoleFromIdx(row, null);
          return;
        }
        row.x = hit.gridX;
        row.y = hit.gridY;
        row.gridX = hit.gridX;
        row.gridY = hit.gridY;
        row.gridVia = 'sceneNode' + (viaKind === 'metaRole' ? ':meta+role' : ':uid');
        out.resolved++;
        if (viaKind === 'uid') out.byUid++;
        else out.byMetaRole++;
        fillRoleFromIdx(row, hit);
      });
      function fillRoleFromIdx(row, hit) {
        if (row.roleName) return;
        var e = hit || (row.id64 && byUid[String(row.id64)]) || (row.id && byUid[String(row.id)]) || null;
        if (!e && typeof row.gridX === 'number') {
          // 同坐标节点：从 idx 里找同格且带角色名的条目
          for (var i = 0; i < idx.length; i++) {
            var cand = idx[i];
            if (!cand || !cand.roleName) continue;
            if (cand.gridX === row.gridX && cand.gridY === row.gridY) { e = cand; break; }
          }
        }
        if (!e || !e.roleName) return;
        row.roleName = e.roleName;
        out.roleFilled++;
      }
      return out;
    }

    function countOfBag(bag) {
      if (bag === null || bag === undefined) return null;
      if (Array.isArray(bag)) return bag.length;
      if (isMapLike(bag)) return mapSizeOf(bag);
      if (typeof bag === 'object') { try { return Object.keys(bag).length; } catch (e) { return null; } }
      return null;
    }

    function countsOf() {
      var out = {
        via: '',
        daily_Search: null, daily_Rob: null, daily_Help: null,
        remain_Search: null, remain_Rob: null, remain_Help: null,
        maxSearchDaily: null, maxRobDaily: null, maxHelpDaily: null,
        helpStr: '', robStr: '',
        pitListCount: null, pitsCount: null,
        errors: []
      };
      var ad = antiqueDataOf();
      out.via = ad.via || '';
      out.errors = (ad.errors || []).slice();
      var raid = ad.raid;
      if (!raid) return out;
      function readNum(obj, key, sink, name) {
        try {
          var v = obj[key];
          var n = topNumOf(v);
          if (n !== null) sink[name] = n;
        } catch (e) { out.errors.push(name + ': ' + errMsgOf(e)); }
      }
      readNum(raid, 'dailyCount_Search', out, 'daily_Search');
      readNum(raid, 'dailyCount_Rob', out, 'daily_Rob');
      readNum(raid, 'dailyCount_Help', out, 'daily_Help');
      readNum(raid, 'RemainCount_Search', out, 'remain_Search');
      readNum(raid, 'RemainCount_Rob', out, 'remain_Rob');
      readNum(raid, 'RemainCount_Help', out, 'remain_Help');
      out.helpStr = '';
      out.robStr = '';
      try { out.helpStr = String(raid.dailyCount_HelpStr || ''); } catch (eHs) { out.helpStr = ''; }
      try { out.robStr = String(raid.dailyCount_RobStr || ''); } catch (eRs) { out.robStr = ''; }
      try { if (out.maxHelpDaily !== null && out.daily_Help !== null && out.remain_Help === null) out.remain_Help = Math.max(0, out.maxHelpDaily - out.daily_Help); } catch (eRh) { }
      try { if (out.maxRobDaily !== null && out.daily_Rob !== null && out.remain_Rob === null) out.remain_Rob = Math.max(0, out.maxRobDaily - out.daily_Rob); } catch (eRr) { }
      try { out.pitListCount = countOfBag(raid.pitList || raid._pitList); } catch (eP0) { out.pitListCount = null; }
      try { out.pitsCount = countOfBag(raid.pits || raid._pits); } catch (eP1) { out.pitsCount = null; }
      try {
        var set = antiqueSingletonOf('AntiqueSetting', PROTO_EXPORT_PATH_HINTS.AntiqueSetting);
        if (set.found && set.inst) {
          readNum(set.inst, 'maxSearchDaily', out, 'maxSearchDaily');
          readNum(set.inst, 'maxRobDaily', out, 'maxRobDaily');
          readNum(set.inst, 'maxHelpDaily', out, 'maxHelpDaily');
        }
      } catch (eS) { out.errors.push('AntiqueSetting: ' + errMsgOf(eS)); }
      try {
        if (out.maxHelpDaily !== null && out.daily_Help !== null) {
          var rh = Math.max(0, out.maxHelpDaily - out.daily_Help);
          if (out.remain_Help === null || !isFinite(out.remain_Help)) out.remain_Help = rh;
          if (!out.helpStr) out.helpStr = rh + '/' + out.maxHelpDaily;
        }
      } catch (eRh2) { warnSwallowed('30-antique-chat/countsOf', eRh2); }
      try {
        if (out.maxRobDaily !== null && out.daily_Rob !== null) {
          var rr = Math.max(0, out.maxRobDaily - out.daily_Rob);
          if (out.remain_Rob === null || !isFinite(out.remain_Rob)) out.remain_Rob = rr;
          if (!out.robStr) out.robStr = rr + '/' + out.maxRobDaily;
        }
      } catch (eRr2) { warnSwallowed('30-antique-chat/countsOf', eRr2); }
      return out;
    }

    var _lastCollect = { self: [], ally: [], rob: [], errors: [], sceneCount: 0, sceneNodeLookupCount: 0, allyGridResolvedCount: 0, msgXYCount: 0 };
    function sceneScanEnabledNow() {
      try {
        var ss = runtime.searchSession;
        if (ss && ss.mode !== 'rally') {
          var st = runtime.sessionTargets;
          if (st && st.robSweep === true) return true;
        }
      } catch (eSs) { warnSwallowed('30-antique-chat/sceneScanEnabledNow', eSs); }
      try {
        if (runtime.treasureSweep && runtime.treasureSweep.active === true) return true;
      } catch (eSw) { }
      return false;
    }
    function collect(reason) {
      var needScene = sceneScanEnabledNow();
      var errors = [];
      var ad = antiqueDataOf();
      errors = errors.concat(ad.errors || []);
      var allyListLoaded = false;
      try { if (ad.raid && Array.isArray(safeFieldOf(ad.raid, 'pits'))) allyListLoaded = true; } catch (eAllyLd) { warnSwallowed('30-antique-chat/collect', eAllyLd); }
      var selfRows = [];
      var allyRows = [];
      var robRows = [];
      try { selfRows = selfRowsOf(ad.raid); } catch (e0) { errors.push('selfRowsOf: ' + errMsgOf(e0)); }
      try { allyRows = allyRowsOf(ad.raid); } catch (e1) { errors.push('allyRowsOf: ' + errMsgOf(e1)); }
      var ctx = null;
      try { ctx = FrameDiscovery.getLogicCtx(); } catch (e2) { ctx = null; }
      var nodeIdx = [];
      if (needScene) {
        try { robRows = sceneRowsOf(ctx, errors, nodeIdx); } catch (e3) { errors.push('sceneRowsOf: ' + errMsgOf(e3)); }
      } else {
        robRows = [];
      }
      var allyFill = { resolved: 0, considered: 0, byUid: 0, byMetaRole: 0 };
      var selfFill = { resolved: 0, considered: 0, byUid: 0, byMetaRole: 0 };
      try { allyFill = fillGridFromNodeIndex(allyRows, nodeIdx); } catch (eAF) { errors.push('fillAlly: ' + errMsgOf(eAF)); }
      try { selfFill = fillGridFromNodeIndex(selfRows, nodeIdx); } catch (eSF) { errors.push('fillSelf: ' + errMsgOf(eSF)); }
      var _msgXYCount = 0;
      var _allyGridResolvedCount = 0;
      var _gridViaCount = {};
      allyRows.concat(selfRows).forEach(function (r) {
        if (!r) return;
        var viaS = String(r.gridVia || '');
        if (/^msg\./.test(viaS)) _msgXYCount++;
        if (typeof r.gridX === 'number' && typeof r.gridY === 'number') {
          if (/^sceneNode/.test(viaS)) _allyGridResolvedCount++;
          _gridViaCount[viaS || 'unknown'] = (_gridViaCount[viaS || 'unknown'] || 0) + 1;
        }
      });
      var _scanStats = { compScanned: (_sceneScanStats && _sceneScanStats.compScanned) || 0, byName: (_sceneScanStats && _sceneScanStats.byName) || 0, byCompName: (_sceneScanStats && _sceneScanStats.byCompName) || 0, byCompData: (_sceneScanStats && _sceneScanStats.byCompData) || 0 };
      _lastCollect = {
        self: selfRows, ally: allyRows, rob: robRows, errors: errors, allyListLoaded: allyListLoaded, sceneCount: robRows.length,
        sceneAntiqueCount: robRows.length,
        sceneNodeLookupCount: nodeIdx.length,
        allyGridResolvedCount: _allyGridResolvedCount,
        msgXYCount: _msgXYCount,
        allyFill: allyFill, selfFill: selfFill,
        gridViaCount: _gridViaCount,
        scan: _scanStats
      };
      return {
        self: selfRows, ally: allyRows, rob: robRows, errors: errors, allyListLoaded: allyListLoaded, sceneCount: robRows.length, dataOf: ad,
        sceneAntiqueCount: robRows.length,
        sceneNodeLookupCount: nodeIdx.length,
        allyGridResolvedCount: _allyGridResolvedCount,
        msgXYCount: _msgXYCount,
        allyFill: allyFill, selfFill: selfFill, gridViaCount: _gridViaCount,
        scan: _scanStats
      };
    }

    function sampleOf(row) {
      return {
        id: row && row.id ? maskIdOf(row.id) : '',
        metaId: row ? (row.metaId || '') : '',
        quality: row ? (row.qualityNum !== null && row.qualityNum !== undefined ? row.qualityNum : (row.quality || '')) : '',
        state: row ? (row.state || '') : '',
        finishTime: row ? row.finishTime : null,
        x: row ? row.x : null,
        y: row ? row.y : null,
        gridX: row ? row.gridX : null,
        gridY: row ? row.gridY : null,
        gridVia: row ? (row.gridVia || '') : '',
        roleName: row ? (row.roleName || '') : ''
      };
    }

    function sampleLog(reason) {
      var c = _lastCollect;
      Logger.info('antique/sample-self', 'antique self rows', {
        reason: String(reason || ''), count: c.self.length, sample: c.self.slice(0, 5).map(sampleOf)
      });
      Logger.info('antique/sample-ally', 'antique ally rows', {
        reason: String(reason || ''), count: c.ally.length, sample: c.ally.slice(0, 5).map(sampleOf)
      });
      Logger.info('antique/sample-rob', 'antique world-node rows', {
        reason: String(reason || ''), count: c.rob.length, sample: c.rob.slice(0, 5).map(function (r) {
          var s = sampleOf(r);
          s.roleIdMask = r.roleIdMask || '';
          s.allianceIdMask = maskIdOf(r.allianceId || '');
          s.gridVia = r.gridVia || '';
          return s;
        })
      });
    }

    function protoProbe(reason) {
      if (runtime.locked) {
        Logger.warn('antique/proto-probe', 'antique probe locked', { reason: String(reason || ''), locked: true });
        return { ok: false, locked: true };
      }
      var c = collect('proto-probe');
      var ad = c.dataOf;
      var counts = countsOf();
      Logger.info('antique/proto-probe', 'antique (藏宝图) reachability', {
        reason: String(reason || ''),
        moduleKey: ANTIQUE_MODULE_KEY,
        via: ad.via || '',
        dataVia: ad.dataVia || '',
        exportVia: ad.exportVia || '',
        dataFound: !!ad.found,
        raidFound: !!ad.raid,
        stateEnumFound: !!antiqueStateEnumOf(),
        selfCount: c.self.length,
        allyCount: c.ally.length,
        pitListCount: counts.pitListCount,
        pitsCount: counts.pitsCount,
        daily_Search: counts.daily_Search,
        daily_Rob: counts.daily_Rob,
        daily_Help: counts.daily_Help,
        remain_Search: counts.remain_Search,
        remain_Rob: counts.remain_Rob,
        remain_Help: counts.remain_Help,
        helpStr: counts.helpStr || '',
        robStr: counts.robStr || '',
        maxSearchDaily: counts.maxSearchDaily,
        maxRobDaily: counts.maxRobDaily,
        maxHelpDaily: counts.maxHelpDaily,
        sceneAntiqueCount: c.sceneCount,
        sceneNodeLookupCount: c.sceneNodeLookupCount || 0,
        allyGridResolvedCount: c.allyGridResolvedCount || 0,
        msgXYCount: c.msgXYCount || 0,
        allyFill: c.allyFill || null,
        selfFill: c.selfFill || null,
        gridViaCount: c.gridViaCount || {},
        savedCount: (function () {
          try { return treasureSavedLoad(null, 'proto-probe').items.length; } catch (eSvC) { warnSwallowed('30-antique-chat/protoProbe', eSvC); return 0; }
        })(),
        selfSample: c.self.slice(0, 5).map(sampleOf),
        allySample: c.ally.slice(0, 5).map(sampleOf),
        robSample: c.rob.slice(0, 5).map(function (r) {
          var s = sampleOf(r);
          s.roleIdMask = r.roleIdMask || '';
          s.allianceIdMask = maskIdOf(r.allianceId || '');
          s.gridVia = r.gridVia || '';
          return s;
        }),
        protoPending: PROTO_PENDING.list.slice(),
        protoSendEnabled: true,
        protoAutoEnabled: PROTO_PENDING.autoEnabled.slice(),
        errors: (c.errors || []).concat(counts.errors || []).slice(0, 12)
      });
      sampleLog('proto-probe');
      return { ok: true, rows: c };
    }

    var _antiqueScanLogSig = '';
    function protoCandidates(reason) {
      if (runtime.locked) return [];
      var c = collect(reason || 'candidates');
      // 扫描日志降噪（同 treasure/scan）：计数签名变了立刻记（5s 节流），没变化 60s 心跳一条。
      var scanSig = [c.self.length, c.ally.length, c.rob.length, c.sceneCount || 0, (c.errors || []).length].join('/');
      if (logThrottleOk('antique/scan', scanSig === _antiqueScanLogSig ? 60000 : 5000)) {
        _antiqueScanLogSig = scanSig;
        Logger.debug('antique/scan', 'antique scan', {
          reason: String(reason || ''),
          scene: runtime.lastSceneName || '',
          self: c.self.length, ally: c.ally.length, rob: c.rob.length,
          sceneAntiqueCount: c.sceneCount || 0,
          sceneNodeLookupCount: c.sceneNodeLookupCount || 0,
          compScanned: (_sceneScanStats && _sceneScanStats.compScanned) || 0,
          identBy: { name: (_sceneScanStats && _sceneScanStats.byName) || 0, compName: (_sceneScanStats && _sceneScanStats.byCompName) || 0, compData: (_sceneScanStats && _sceneScanStats.byCompData) || 0, content: (_sceneScanStats && _sceneScanStats.content) || 0 },
          errors: (c.errors || []).length
        });
      }
      var outRows = c.self.concat(c.ally, c.rob);
      try { outRows.allyListLoaded = c.allyListLoaded === true; } catch (eAllyProp) { warnSwallowed('30-antique-chat/protoCandidates', eAllyProp); }
      return outRows;
    }

    function antiqueProxyInstOf() {
      var win = logicWinOf();
      var inst = null;
      var via = '';
      try {
        var exp = sysExportOfTop(win, 'AntiqueProxy', ['chunks:///_virtual/antique_proxy.ts', 'antique_proxy.ts', 'AntiqueProxy']);
        var cls = null;
        if (exp) {
          try { cls = exp.AntiqueProxy || exp; } catch (eC) { cls = exp; }
        }
        if (cls) {
          try { inst = cls.Instance || cls.instance || null; } catch (eI) { inst = null; }
          if (inst) via = 'sys-mod:AntiqueProxy';
        }
      } catch (e0) { inst = null; }
      if (!inst) {
        try { if (win && win.cc && win.cc.AntiqueProxy) { inst = win.cc.AntiqueProxy.Instance || win.cc.AntiqueProxy.instance || win.cc.AntiqueProxy; via = 'cc-direct'; } } catch (e1) { inst = null; }
      }
      return { inst: inst, via: via, win: win };
    }

    function antiqueInt64ArgOf(idText) {
      var txt = String((idText === null || idText === undefined) ? '' : idText).trim();
      var r = int64ArgOfTop(idText);
      if (r.via === 'string-decimal' && r.triedVia) {
        if (r.got) {
          if (logThrottleOk('antique/int64-verify', 10000)) {
            Logger.warn('treasure/auto-send', 'antique Int64 arg verify mismatch', { via: r.triedVia, got: truncText(r.got, 20), want: truncText(txt, 20) });
          }
        } else if (logThrottleOk('antique/int64-ctor', 10000)) {
          Logger.warn('treasure/auto-send', 'antique Int64 arg fallback decimal', { via: r.triedVia || 'none', idLen: txt.length });
        }
      }
      return { arg: r.arg, via: r.via };
    }

    var _lastAlliancePitReqAt = 0;
    function requestAlliancePits(reason) {
      var now = Date.now();
      var reasonStr = String(reason || '');
      var force = reasonStr === 'treasure-due';
      var gapMs = force ? 1500 : 10000;
      if (now - _lastAlliancePitReqAt < gapMs) return { ok: false, throttled: true };
      _lastAlliancePitReqAt = now;
      var px = antiqueProxyInstOf();
      var inst = px.inst;
      var via = px.via;
      var ok = false;
      var err = '';
      if (inst && typeof inst.CgAllianceAntiquePit === 'function') {
        try {
          if (force) inst.CgAllianceAntiquePit(true);
          else inst.CgAllianceAntiquePit();
          ok = true;
        } catch (e2) { err = String(e2 && e2.message || e2 || ''); }
      }
      Logger.info('antique/alliance-request', 'alliance pits request', {
        reason: reasonStr, ok: ok, forced: force, via: via, found: !!inst, err: truncText(err, 60)
      });
      return { ok: ok, via: via, found: !!inst, err: err };
    }

    var _pitReplyState = { bound: null, at: 0, via: '', keys: null };
    function pitMsgTypeKeyOf(name, fallbackNum) {
      try {
        var cc = antiqueCc();
        if (cc && cc.MsgType && cc.MsgType[name] !== undefined && cc.MsgType[name] !== null) {
          var n0 = topNumOf(cc.MsgType[name]);
          if (n0 !== null) return n0;
        }
        var mt = sysExportOfTop(antiqueLogicWin(), 'MsgType', protoPathHintsOf('MsgType'));
        if (mt && mt[name] !== undefined && mt[name] !== null) {
          var n1 = topNumOf(mt[name]);
          if (n1 !== null) return n1;
        }
      } catch (e0) { warnSwallowed('30-antique-chat/pitMsgTypeKeyOf', e0); }
      return fallbackNum;
    }
    // 官方 msg_mgr 模块导出的是「实例」（System.register 末尾 e("MsgMgr", A.Instance)），
    // 真机上 cc.MsgMgr 不存在 —— 只查 cc 会一直拿到 null，于是 ensurePitReplyBound 静默返回 false、
    // 一条回包处理都没登记（整份真机日志里既没有 bound 也没有 reply 就是这个原因）。
    // 解析顺序：模块导出（instance/Instance/自身）→ cc.MsgMgr / cc.MsgMgr.Instance。
    function pitMsgMgrProbe() {
      var out = { inst: null, via: '' };
      try {
        var exp = antiqueExportOf('MsgMgr', protoPathHintsOf('MsgMgr'));
        var v = (exp && exp.found) ? exp.value : null;
        if (v) {
          var i1 = null;
          try { if (v.Instance) i1 = v.Instance; } catch (e0) { i1 = null; }
          if (!i1) { try { if (v.instance) i1 = v.instance; } catch (e1) { i1 = null; } }
          if (!i1 && typeof v.regMsgHandler === 'function') i1 = v;
          if (i1 && typeof i1.regMsgHandler === 'function') {
            out.inst = i1; out.via = String((exp && exp.via) || 'export') + ':MsgMgr';
            return out;
          }
        }
      } catch (e2) { warnSwallowed('30-antique-chat/pitMsgMgrProbe', e2); }
      try {
        var win = antiqueLogicWin();
        var cc = win && win.cc ? win.cc : null;
        if (cc && cc.MsgMgr) {
          if (typeof cc.MsgMgr.regMsgHandler === 'function') { out.inst = cc.MsgMgr; out.via = 'cc.MsgMgr'; return out; }
          var i2 = null;
          try { if (cc.MsgMgr.Instance) i2 = cc.MsgMgr.Instance; } catch (e3) { i2 = null; }
          if (!i2) { try { if (cc.MsgMgr.instance) i2 = cc.MsgMgr.instance; } catch (e4) { i2 = null; } }
          if (i2 && typeof i2.regMsgHandler === 'function') { out.inst = i2; out.via = 'cc.MsgMgr.Instance'; return out; }
        }
      } catch (e5) { warnSwallowed('30-antique-chat/pitMsgMgrProbe', e5); }
      return out;
    }
    // 回包解包：官方 NetUtils 与 sg 都可能只在 System 模块导出 / 全局上（真机 cc.NetUtils、win.sg
    // 不一定存在）。旧实现只查 cc.NetUtils 与 win.sg、失败静默 return null —— 回包到了却读不到 code，
    // 日志里只剩 code:null。这里按 31-caravan 的同级回退链找，并把解不出来的原因交给上层留痕。
    function pitUnpackOf(name, bytes, action) {
      var out = { msg: null, why: '', netVia: '', sgVia: '' };
      var win = antiqueLogicWin();
      var cc = antiqueCc();
      var nu = (cc && cc.NetUtils && typeof cc.NetUtils.UnpackageThriftMessageFromBytesArray === 'function') ? cc.NetUtils : null;
      if (nu) out.netVia = 'cc.NetUtils';
      if (!nu) {
        var sv = null;
        try { sv = sysExportOfTop(win, 'NetUtils', ['chunks:///_virtual/net_utils.ts', 'net_utils.ts', 'NetUtils']); } catch (eN) { warnSwallowed('30-antique-chat/pitUnpackOf', eN); }
        if (sv && typeof sv.UnpackageThriftMessageFromBytesArray === 'function') { nu = sv; out.netVia = 'sys:NetUtils'; }
      }
      var sgCands = [
        ['logicWin.sg', (win && win.sg) ? win.sg : null],
        ['globalThis.sg', (typeof globalThis !== 'undefined' && globalThis && globalThis.sg) ? globalThis.sg : null],
        ['window.sg', (typeof window !== 'undefined' && window && window.sg) ? window.sg : null],
        ['cc.sg', (cc && cc.sg) ? cc.sg : null]
      ];
      var cls = null;
      for (var i = 0; i < sgCands.length && !cls; i++) {
        if (sgCands[i][1] && typeof sgCands[i][1][name] === 'function') { cls = sgCands[i][1][name]; out.sgVia = sgCands[i][0]; }
      }
      if (!nu) out.why = 'no-net-utils';
      else if (!cls) out.why = 'no-sg';
      else {
        try {
          out.msg = nu.UnpackageThriftMessageFromBytesArray(bytes, cls);
          if (!out.msg) out.why = 'empty-reply';
        } catch (eU) {
          out.msg = null;
          out.why = 'unpack-threw:' + truncText(errMsgOf(eU), 60);
        }
      }
      if (out.why !== '' && logThrottleOk('treasure/auto-reply|unpack', 5000)) {
        Logger.warn('treasure/auto-reply', 'pit reply unpack failed', {
          action: String(action || ''), msg: String(name || ''), why: out.why, netVia: out.netVia, sgVia: out.sgVia
        });
      }
      return out;
    }
    function pitCandidateById(idText) {
      var want = String(idText || '').trim();
      if (want === '') return null;
      var list = (runtime.candidatesStore && runtime.candidatesStore.treasure) ? runtime.candidatesStore.treasure : [];
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        if (!it) continue;
        var have = String(it.id || it.id64 || '').trim();
        if (have === '') continue;
        if (have === want || have.replace(/^0+/, '') === want.replace(/^0+/, '')) return it;
      }
      return null;
    }
    function pitSavedPersist(reason) {
      try {
        var pid = (typeof treasureProfileId === 'function') ? treasureProfileId() : '';
        if (!pid || typeof treasureSavedWrite !== 'function') return;
        var nowP = Date.now();
        if ((nowP - (runtime.treasureAutoSavedAt || 0)) >= TREASURE_SAVED_MIN_WRITE_GAP_MS) {
          runtime.treasureAutoSavedAt = nowP;
          treasureSavedWrite(pid, (runtime.candidatesStore && runtime.candidatesStore.treasure) || [], String(reason || 'auto-done'));
        } else {
          runtime.treasureSavedDirty = true;
        }
      } catch (e0) { warnSwallowed('30-antique-chat/pitSavedPersist', e0); }
    }
    // PD-04：只有回包 code===0 才算成功 —— 本地标 done 写在这里（不是 autoSend 返回 ok 的地方）。
    function pitConfirmAutoDone(action, idText) {
      var hit = pitCandidateById(idText);
      if (!hit) return { marked: false, why: 'candidate-missing' };
      if (action === 'rob') hit.robberSelf = true;
      else if (action === 'help') hit.helperSelf = true;
      else if (action === 'reward') { hit.state = 'over'; hit.stateKey = 'over'; hit.completed = false; }
      pitSavedPersist('auto-done');
      Logger.info('treasure/auto-reply', 'reply confirmed: local done marked', {
        action: action, idMask: maskIdOf(idText), done: true, via: 'code-0', write: 'saved-snapshot'
      });
      try { if (typeof PanelQueries !== 'undefined' && PanelQueries && typeof PanelQueries.renderCandidatesPanel === 'function') PanelQueries.renderCandidatesPanel(); } catch (eR) { }
      return { marked: true };
    }
    function pitRollbackAutoDone(action, idText) {
      if (!idText) return;
      var hit = pitCandidateById(idText);
      if (!hit) return;
      if (action === 'rob') hit.robberSelf = false;
      else if (action === 'help') hit.helperSelf = false;
      else if (action === 'reward' && hit.stateKey === 'over') { hit.stateKey = 'claim'; hit.state = 'claim'; }
      Logger.info('treasure/auto-reply', 'reply fail: rolled back', {
        action: action, idMask: maskIdOf(idText), kept: 'pending'
      });
      try { if (typeof PanelQueries !== 'undefined' && PanelQueries && typeof PanelQueries.renderCandidatesPanel === 'function') PanelQueries.renderCandidatesPanel(); } catch (eR) { }
    }
    // 宝藏流水发生变化后让「宝藏」页刷新（历史区跟着更新）。带重入保护：渲染过程里若又触发
    // autoSend，不会递归回调；没装面板（测试 / 未注入）时静默跳过。
    var _opsPanelRefreshing = false;
    function refreshTreasureOpsPanel(reason) {
      if (_opsPanelRefreshing) return;
      try {
        if (typeof PanelQueries === 'undefined' || !PanelQueries || typeof PanelQueries.renderCandidatesPanel !== 'function') return;
        _opsPanelRefreshing = true;
        try { PanelQueries.renderCandidatesPanel(); } finally { _opsPanelRefreshing = false; }
      } catch (eRf) { warnSwallowed('30-antique-chat/refreshTreasureOpsPanel', eRf); }
    }
    // 回包缺 code 连续 3 次就停手（旧口径无上限：30s→…→300s，每 5 分钟一包空转）。
    var TREASURE_AUTO_UNKNOWN_MAX = 3;
    function handlePitReply(action, name, bytes) {
      var pack = pitUnpackOf(name, bytes, action);
      var res = pack.msg;
      var code = null;
      try { if (res && res.code !== undefined && res.code !== null) code = topNumOf(res.code); } catch (e0) { code = null; }
      var ok = (code === null) ? null : (code === 0);
      var idText = '';
      try { if (res && res.id !== undefined && res.id !== null) idText = String(res.id.valueOf ? res.id.valueOf() : res.id); } catch (e1) { idText = ''; }
      var resKeys = (res && typeof res === 'object') ? Object.keys(res).slice(0, 12) : null;
      var unknownN = 0;
      if (ok === null && idText !== '') {
        var unKey = action + ':' + idText;
        runtime.treasureAutoUnknownN = runtime.treasureAutoUnknownN || {};
        unknownN = (Number(runtime.treasureAutoUnknownN[unKey]) || 0) + 1;
        runtime.treasureAutoUnknownN[unKey] = unknownN;
      }
      var doneRes = null;
      if (ok === true) doneRes = pitConfirmAutoDone(action, idText);
      Logger.info('treasure/auto-reply', 'antique pit reply', {
        action: action, msg: name, code: code, ok: ok, idMask: idText ? maskIdOf(idText) : '',
        done: (ok === true) ? !!(doneRes && doneRes.marked) : false,
        awaiting: (ok === true) ? '' : 'retry', via: 'MsgMgr.regMsgHandler',
        unpackWhy: pack.why || '', netVia: pack.netVia || '', sgVia: pack.sgVia || '', resKeys: resKeys
      });
      if (ok === true) {
        var okKey = action + ':' + idText;
        if (runtime.treasureAutoBlocked) delete runtime.treasureAutoBlocked[okKey];
        if (runtime.treasureAutoUnknownN) delete runtime.treasureAutoUnknownN[okKey];
        if (runtime.treasureAutoFailN) delete runtime.treasureAutoFailN[okKey];
      }
      if (ok === false && idText !== '' && code !== 9) {
        // 同一 action:id 连续失败 3 次（code 9 走自己的重试阶梯）→ 停手，避免每 5 分钟无限重发。
        var failKey = action + ':' + idText;
        runtime.treasureAutoFailN = runtime.treasureAutoFailN || {};
        var failN = (Number(runtime.treasureAutoFailN[failKey]) || 0) + 1;
        runtime.treasureAutoFailN[failKey] = failN;
        if (failN >= TREASURE_AUTO_UNKNOWN_MAX) {
          runtime.treasureAutoBlocked = runtime.treasureAutoBlocked || {};
          runtime.treasureAutoBlocked[failKey] = 1;
          Logger.warn('treasure/auto-reply', 'auto stopped: repeated fail', { action: action, code: code, idMask: maskIdOf(idText), failN: failN });
        }
      }
      if (ok === null && idText !== '' && unknownN >= TREASURE_AUTO_UNKNOWN_MAX) {
        // 一直缺 code → 停止对该目标的自动重试。
        runtime.treasureAutoBlocked = runtime.treasureAutoBlocked || {};
        runtime.treasureAutoBlocked[action + ':' + idText] = 1;
        Logger.warn('treasure/auto-reply', 'auto stopped: reply code missing', {
          action: action, idMask: maskIdOf(idText), unknownN: unknownN
        });
      }
      if (ok === false) pitRollbackAutoDone(action, idText);
      if (ok === false && (code === 12 || code === 1 || code === 10)) {
        // code 10/12：官方 GcAntiquePitHelp 映射 COLLECTION_HELP_OTHER（目标不可操作，真机 rob 反复 code 10）；
        // code 1：COLLECTION_HELP_FAIL → 都立即停手并清标记。
        var goneHit = null;
        try { goneHit = pitCandidateById(idText); } catch (eGh) { goneHit = null; }
        if (goneHit && action === 'rob') goneHit.markedRob = false;
        if (action === 'rob') {
          try { unmarkTreasureRobCandidate(goneHit || { id: idText }); } catch (eUm) { warnSwallowed('30-antique-chat/handlePitReply#unmark', eUm); }
        }
        runtime.treasureAutoBlocked = runtime.treasureAutoBlocked || {};
        runtime.treasureAutoBlocked[action + ':' + idText] = 1;
        try { pitSavedPersist('code-' + code); } catch (eSp12) { warnSwallowed('30-antique-chat/handlePitReply#code12', eSp12); }
        Logger.info('treasure/auto-reply', 'auto stopped: target not operable (code ' + code + ')', {
          action: action, code: code, idMask: idText ? maskIdOf(idText) : ''
        });
      }
      try {
        if (idText !== '') {
          var planKey = action + ':' + idText;
          if (ok === true) {
            if (runtime.treasureAutoNextAt) delete runtime.treasureAutoNextAt[planKey];
            if (runtime.treasureAutoCode9N) delete runtime.treasureAutoCode9N[planKey];
          } else if (ok === false && code === 9) {
            var RETRY_MS = [1000, 2000, 4000, 8000, 15000];
            runtime.treasureAutoCode9N = runtime.treasureAutoCode9N || {};
            runtime.treasureAutoNextAt = runtime.treasureAutoNextAt || {};
            var n9 = Number(runtime.treasureAutoCode9N[planKey] || 0);
            var wait9 = RETRY_MS[Math.min(n9, RETRY_MS.length - 1)];
            runtime.treasureAutoCode9N[planKey] = n9 + 1;
            runtime.treasureAutoNextAt[planKey] = Date.now() + wait9;
            Logger.info('treasure/auto-reply', 'code 9 retry scheduled', {
              action: action, idMask: maskIdOf(idText), retryInMs: wait9, attempt: n9 + 1
            });
            // 收包后立刻重排 auto-task，按 nextAt 把任务 arm 回来（否则窗口不看 nextAt → 重试丢失）。
            try {
              if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession._treasureAutoTaskEvaluate === 'function') SearchSession._treasureAutoTaskEvaluate('code9');
            } catch (eEval9) { warnSwallowed('30-antique-chat/handlePitReply#code9', eEval9); }
          }
        }
      } catch (ePlan) { warnSwallowed('30-antique-chat/handlePitReply#retry-plan', ePlan); }
      // 每日操作流水：code===0 → ok、code!=0 → failed。只改同一条 sent（at/time 不动、不新增行）；
      // 重复回包只改最近一条 matching；code 读不到（ok===null）不猜、保持 sent。
      if (ok === true || ok === false) {
        try { treasureDailyOpsRecordReply(action, idText ? maskIdOf(idText) : '', ok, code); } catch (eOps) { warnSwallowed('30-antique-chat/handlePitReply#ops', eOps); }
        refreshTreasureOpsPanel('reply');
      }
    }
    function ensurePitReplyBound(reason) {
      var now = Date.now();
      if (_pitReplyState.bound && (now - (_pitReplyState.at || 0)) < 10000) return true;
      var probe = pitMsgMgrProbe();
      var mm = probe.inst;
      if (!mm) {
        _pitReplyState.bound = null;
        _pitReplyState.at = now;
        _pitReplyState.via = 'none';
        // 绑定失败必须留痕（旧实现静默 return false，真机日志里连一条都没有）。
        if (logThrottleOk('treasure/auto-reply|bind-failed', 10000)) {
          Logger.warn('treasure/auto-reply', 'pit reply bind failed', {
            reason: String(reason || ''), via: 'none',
            tried: ['export:MsgMgr', 'cc.MsgMgr', 'cc.MsgMgr.Instance']
          });
        }
        return false;
      }
      var defs = [
        { name: 'GcAntiquePitRob', fb: 9807, action: 'rob' },
        { name: 'GcAntiquePitHelp', fb: 9805, action: 'help' },
        { name: 'GcAntiquePitReward', fb: 9810, action: 'reward' }
      ];
      var keys = {};
      var values = [];
      var failed = [];
      defs.forEach(function (d) {
        try {
          var k = pitMsgTypeKeyOf(d.name, d.fb);
          keys[d.name] = k;
          values.push(k);
          mm.regMsgHandler(k, function (bytes) { handlePitReply(d.action, d.name, bytes); }, null);
        } catch (e2) {
          failed.push(d.name + ':' + String((e2 && e2.message) ? e2.message : e2));
        }
      });
      _pitReplyState.bound = mm;
      _pitReplyState.at = now;
      _pitReplyState.via = probe.via || 'msgMgr.regMsgHandler';
      _pitReplyState.keys = keys;
      if (failed.length > 0) {
        Logger.warn('treasure/auto-reply', 'pit bind partial', {
          reason: String(reason || ''), via: _pitReplyState.via, keys: keys, values: values,
          failed: failed, registered: values.length - failed.length
        });
        return false;
      }
      Logger.info('treasure/auto-reply', 'pit handlers bound', {
        reason: String(reason || ''), keys: keys, values: values, registered: values.length,
        via: _pitReplyState.via
      });
      return true;
    }

    function autoSend(action, item, reason) {
      var act = String(action || '').toLowerCase();
      var method = act === 'reward' ? 'CgAntiquePitReward' : (act === 'help' ? 'CgAntiquePitHelp' : (act === 'rob' ? 'CgAntiquePitRob' : ''));
      var out = { ok: false, sent: false, action: act, method: method, reason: String(reason || ''), id: '', idMask: '', via: '', idArgVia: '', err: '' };
      if (!method) { out.err = 'unknown-action'; return out; }
      var rawId = '';
      try { rawId = String(item && (item.id || item.id64) ? (item.id || item.id64) : '').trim(); } catch (eId) { rawId = ''; }
      out.id = rawId;
      out.idMask = maskIdOf(rawId);
      if (rawId === '') { out.err = 'missing-id'; return out; }
      if (runtime.locked) { out.err = 'locked'; return out; }
      var px = antiqueProxyInstOf();
      var inst = px.inst;
      out.via = px.via || '';
      if (!inst || typeof inst[method] !== 'function') { out.err = inst ? 'method-missing' : 'proxy-missing'; return out; }
      var argInfo = antiqueInt64ArgOf(rawId);
      out.idArgVia = argInfo.via;
      try { ensurePitReplyBound(reason || 'auto-send'); } catch (eBindPit) { warnSwallowed('30-antique-chat/autoSend#bind', eBindPit); }
      // 每日操作流水：真要发包了才记一条 result:'sent'（响应到达前就可见）；reward 不记。
      // 上面的 unknown-action / missing-id / locked / proxy-missing 早退路径都不记。
      var opsRec = null;
      try { opsRec = treasureDailyOpsRecordSent(act, item, out.idMask, reason); } catch (eOps) { warnSwallowed('30-antique-chat/autoSend#ops', eOps); }
      try {
        inst[method](argInfo.arg);
        out.ok = true;
        out.sent = true;
      } catch (eCall) {
        out.err = truncText(errMsgOf(eCall), 80);
        // 发包调用自己抛错：把刚记的 sent 改判 failed（带 err），不新增行、不遮住原始错误。
        try { treasureDailyOpsRecordSendFailed(act, opsRec ? opsRec.at : null, out.idMask, out.err); } catch (eOpsF) { warnSwallowed('30-antique-chat/autoSend#ops-fail', eOpsF); }
      }
      // 流水变了：让宝藏面板的「宝藏历史记录」区跟着刷新（只一条路径、不重复刷）。
      try { if (opsRec) refreshTreasureOpsPanel('send'); } catch (eOpsRf) { warnSwallowed('30-antique-chat/autoSend#ops-refresh', eOpsRf); }
      return out;
    }

    return {
      PROTO_PENDING: PROTO_PENDING,
      protoProbe: protoProbe,
      protoCandidates: protoCandidates,
      requestAlliancePits: requestAlliancePits,
      autoSend: autoSend,
      // 每日宝藏操作流水（帮助 / 抢劫）读取面：当天当前档案的明细 + 汇总（UI / 测试共用）。
      treasureDailyOpsOf: function (reason) { return treasureDailyOpsOf(reason); },
      treasureDailyOpsSummary: function (reason) { return treasureDailyOpsSummary(reason); },
      // 宝藏历史（跨天保留，独立 key sgbh_treasure_ops_history_v1）读取面：倒序明细 + 汇总。
      treasureOpsHistoryOf: function (reason, limit) { return treasureOpsHistoryOf(reason, limit); },
      treasureOpsHistorySummary: function (reason) { return treasureOpsHistorySummary(reason); },
      collect: collect,
      countsOf: countsOf,
      sampleLog: sampleLog,
      _fillGridFromNodeIndex: fillGridFromNodeIndex,
      _ownerTagOf: ownerTagOf,
      _allyRowOf: allyRowOf,
      _sceneRowsOf: sceneRowsOf,
      _antiqueNodeProbe: antiqueNodeProbe,
      _sceneScanStats: function () { return _sceneScanStats; },
      _SCENE_ANTIQUE_COMP_SCAN_MAX: SCENE_ANTIQUE_COMP_SCAN_MAX,
      _samples: function () { return { self: _lastCollect.self.slice(0, 5).map(sampleOf), ally: _lastCollect.ally.slice(0, 5).map(sampleOf), rob: _lastCollect.rob.slice(0, 5).map(sampleOf), errors: _lastCollect.errors.slice(), sceneNodeLookupCount: _lastCollect.sceneNodeLookupCount || 0, allyGridResolvedCount: _lastCollect.allyGridResolvedCount || 0, msgXYCount: _lastCollect.msgXYCount || 0 }; }
    };
  })();

  // 只读边界：只调 getMessagesOfChannel / getAllChannels，不点击、不发送、不标记已读
  var ChatProto = (function () {
    var CHAT_SHARE_TTL_MS = 600000;
    var CHAT_SCAN_MIN_GAP_MS = 3000;
    var CHAT_MAX_SHARES = 200;
    var GAME_TYPES = { 55: 'Treasure_Hunt', 57: 'DELIVER_GOODS_ALLIANCE_SHARE', 23: 'CARAVAN', 27: 'CARVAN_POSITION' };
    var GT_TREASURE = 55;
    var GT_DELIVER_SHARE = 57;
    var GT_CARAVAN = 23;
    var GT_CARAVAN_POS = 27;

    var _state = {
      at: 0, via: '', err: '',
      channelCount: 0, channels: [],
      messageCount: 0, byGameType: {}, parsedCount: 0, failedCount: 0,
      failedReasons: {}, samples: [],
      treasureRaw: 0, treasureValid: 0, treasureDropped: 0,
      caravanRaw: 0, caravanValid: 0, caravanDropped: 0,
      dedupDropped: 0, ttlDropped: 0, sameAllianceDropped: 0
    };
    function logicWin0() {
      try { return logicWinOf(); } catch (e0) { return null; }
    }
    function chatMgrOf() {
      var out = { mgr: null, via: '' };
      try {
        var win = logicWin0();
        var cc = win && win.cc ? win.cc : null;
        var cand = null;
        var via = '';
        try { if (cc && cc.ChatMgr) { cand = cc.ChatMgr; via = 'cc.ChatMgr'; } } catch (e0) { cand = null; }
        if (!cand) {
          try {
            var ex = sysExportOfTop(win, 'ChatMgr', ['chunks:///_virtual/chat_session.ts', 'chat_session.ts', 'chat_session']);
            if (ex) { cand = ex; via = 'sys-mod:chat_session'; }
          } catch (e1) { cand = null; }
        }
        if (!cand) { out.via = 'none'; return out; }
        var inst = null;
        try { inst = cand.getInstance ? cand.getInstance() : (cand.Instance || cand.instance || cand.Ins || cand._instance || null); } catch (e2) { inst = null; }
        if (!inst && (cand.messageCtrl || cand.channelCtrl)) inst = cand;
        out.mgr = inst || null;
        out.via = out.mgr ? via : 'no-instance';
      } catch (eAll) { out.via = 'error'; }
      return out;
    }
    function messageCtrlOf(mgr) {
      try { if (mgr && mgr.messageCtrl) return mgr.messageCtrl; } catch (e0) { }
      try { if (mgr && mgr._messageCtrl) return mgr._messageCtrl; } catch (e1) { }
      return null;
    }
    function channelCtrlOf(mgr) {
      try { if (mgr && mgr.channelCtrl) return mgr.channelCtrl; } catch (e0) { }
      try { if (mgr && mgr._channelCtrl) return mgr._channelCtrl; } catch (e1) { }
      return null;
    }
    function channelKindOf(channelId, ch, ctrl) {
      var text = '';
      try {
        if (ctrl && typeof ctrl.cvtChannelIdToChannel === 'function') {
          var cv = ctrl.cvtChannelIdToChannel(channelId);
          if (cv !== null && cv !== undefined) text += String(cv);
        }
      } catch (e0) { warnSwallowed('30-antique-chat/channelKindOf', e0); }
      try { if (ch && ch.channelType !== undefined && ch.channelType !== null) text += ' ' + String(ch.channelType); } catch (e1) { }
      try { if (ch && ch.type !== undefined && ch.type !== null) text += ' ' + String(ch.type); } catch (e2) { }
      text += ' ' + String(channelId || '');
      if (/guild|alliance|同盟|legion/i.test(text)) return 'alliance';
      if (/world|世界/i.test(text)) return 'world';
      return '';
    }
    function channelsOf(mgr) {
      var out = [];
      var ctrl = channelCtrlOf(mgr);
      if (!ctrl || typeof ctrl.getAllChannels !== 'function') return out;
      var list = null;
      try { list = ctrl.getAllChannels(); } catch (e0) { list = null; }
      if (!list) return out;
      var arr = [];
      try {
        if (Array.isArray(list)) arr = list;
        else if (isMapLike(list)) { list.forEach(function (v, k) { arr.push(v); }); }
        else if (typeof list === 'object') arr = Object.keys(list).map(function (k) { return list[k]; });
      } catch (e1) { arr = []; }
      arr.forEach(function (ch) {
        if (!ch || typeof ch !== 'object') return;
        var cid = '';
        try {
          var raw = (ch.channelId !== undefined && ch.channelId !== null) ? ch.channelId : ch.id;
          cid = (raw === undefined || raw === null) ? '' : String(raw.valueOf ? raw.valueOf() : raw);
        } catch (e2) { cid = ''; }
        if (cid === '') return;
        var kind = channelKindOf(cid, ch, ctrl);
        if (kind === '') return;
        out.push({ channelId: cid, kind: kind });
      });
      return out;
    }
    function bodyOf(msg) {
      var fields = ['content', 'text', 'msg', 'body', 'params', 'ext', 'extra', 'json', 'data', 'gameParams'];
      for (var i = 0; i < fields.length; i++) {
        var v = null;
        try { v = safeFieldOf(msg, fields[i]); } catch (e0) { v = null; }
        if (v === null || v === undefined) continue;
        if (typeof v === 'object') return { obj: v, via: 'msg.' + fields[i] + ':object' };
        var s = '';
        try { s = String(v); } catch (e1) { s = ''; }
        s = s.trim();
        if (s === '') continue;
        var brace = s.indexOf('{');
        if (brace >= 0) s = s.slice(brace);
        try {
          var parsed = JSON.parse(s);
          if (parsed && typeof parsed === 'object') return { obj: parsed, via: 'msg.' + fields[i] + ':json' };
        } catch (e2) { warnSwallowed('30-antique-chat/bodyOf', e2); }
      }
      return { obj: null, via: 'no-body' };
    }
    function senderNameOf(msg) {
      var fields = ['senderName', 'roleName', 'name', 'nick', 'fromName', 'fromRoleName', 'sendName'];
      for (var i = 0; i < fields.length; i++) {
        var v = null;
        try { v = safeFieldOf(msg, fields[i]); } catch (e0) { v = null; }
        if (v === null || v === undefined || v === '') continue;
        var s = '';
        try { s = String(v.valueOf ? v.valueOf() : v).trim(); } catch (e1) { s = ''; }
        if (s !== '') return s;
      }
      try {
        var sender = safeFieldOf(msg, 'sender');
        if (sender && typeof sender === 'object') {
          var nm = safeFieldOf(sender, 'name') || safeFieldOf(sender, 'nickName') || safeFieldOf(sender, 'roleName');
          if (nm) return String(nm).trim();
        }
      } catch (e2) { warnSwallowed('30-antique-chat/senderNameOf', e2); }
      return '';
    }
    function sharedAtOf(msg) {
      var fields = ['serverTime', 'sendTime', 'time', 'timestamp', 'createTime'];
      for (var i = 0; i < fields.length; i++) {
        var v = null;
        try { v = safeFieldOf(msg, fields[i]); } catch (e0) { v = null; }
        if (v === null || v === undefined) continue;
        var n = null;
        try { n = topNumOf(v); } catch (e1) { n = null; }
        if (n === null || !isFinite(n) || n <= 0) continue;
        if (n < 100000000000) n = n * 1000;
        return n;
      }
      return Date.now();
    }
    function gameTypeOf(msg) {
      try {
        var gt = topNumOf(safeFieldOf(msg, 'gameType'));
        if (gt !== null) return gt;
      } catch (e0) { warnSwallowed('30-antique-chat/gameTypeOf', e0); }
      try {
        var gt2 = topNumOf(safeFieldOf(msg, 'game_type'));
        if (gt2 !== null) return gt2;
      } catch (e1) { warnSwallowed('30-antique-chat/gameTypeOf', e1); }
      return null;
    }
    function nowMs() { return Date.now(); }
    function chatMaskId(v) {
      try { return maskMiddle(v); } catch (e0) { warnSwallowed('30-antique-chat/chatMaskId', e0); return ''; }
    }
    function ownAllianceId() {
      try {
        var win = logicWin0();
        var cc = win && win.cc ? win.cc : null;
        var ad = null;
        try { if (cc && cc.AllianceData) ad = cc.AllianceData; } catch (e0) { ad = null; }
        if (!ad) { try { ad = sysExportOfTop(win, 'AllianceData', ['chunks:///_virtual/alliance_data.ts', 'alliance_data.ts', 'alliance_data']); } catch (e1) { ad = null; } }
        if (!ad) return '';
        var data = null;
        try { data = ad.data || ad.Data || ad; } catch (e2) { data = null; }
        var aid = null;
        try { aid = (data && data.allianceId !== undefined && data.allianceId !== null) ? data.allianceId : null; } catch (e3) { aid = null; }
        if (aid === null || aid === undefined) {
          try { var self0 = data && data.selfAllianceData ? data.selfAllianceData : null; if (self0) aid = safeFieldOf(self0, 'id'); } catch (e4) { aid = null; }
        }
        if (aid === null || aid === undefined) return '';
        return String(aid.valueOf ? aid.valueOf() : aid).trim();
      } catch (eAll) { return ''; }
    }
    function antiqueQualityOf(metaId) {
      if (metaId === null || metaId === undefined || String(metaId).trim() === '') return null;
      try {
        var win = logicWin0();
        var cu = cfgUtilsTop(win);
        if (!cu || typeof cu.GetRawConfigById !== 'function') return null;
        var table = 'CfgAntiqueSearch';
        try { table = cfgEnumKeyTop(win, 'AntiqueSearch'); } catch (eEn) { table = 'CfgAntiqueSearch'; }
        var idNum = Number(metaId);
        var args = (isFinite(idNum) && String(metaId).trim() !== '') ? [idNum, String(metaId)] : [String(metaId)];
        for (var i = 0; i < args.length; i++) {
          var row = null;
          try { row = cu.GetRawConfigById(table, args[i]); } catch (e1) { row = null; }
          if (row) {
            var q = topNumOf(safeFieldOf(row, 'quality'));
            return (q === null) ? null : q;
          }
        }
      } catch (eAll) { warnSwallowed('30-antique-chat/antiqueQualityOf', eAll); }
      return null;
    }
    function caravanQualityOf(metaId, preferAlliance) {
      try {
        if (typeof CaravanProto !== 'undefined' && CaravanProto && typeof CaravanProto._goodsQualityOf === 'function') {
          return CaravanProto._goodsQualityOf(metaId, preferAlliance);
        }
      } catch (e0) { warnSwallowed('30-antique-chat/caravanQualityOf', e0); }
      return null;
    }
    function sameAllianceOf(allianceId) {
      var own = ownAllianceId();
      if (!own || allianceId === null || allianceId === undefined) return false;
      return String(allianceId).trim() === own;
    }

    var _scanCache = { at: 0, sig: '', out: null };
    function channelMsgsSigOf(chans, mctrl) {
      var parts = [];
      for (var i = 0; i < chans.length; i++) {
        var msgs = null;
        try { msgs = mctrl.getMessagesOfChannel(chans[i].channelId) || []; } catch (e0) { msgs = []; }
        if (!Array.isArray(msgs)) msgs = [];
        var lid = '';
        try {
          var last = msgs.length ? msgs[msgs.length - 1] : null;
          if (last) {
            var raw = (last.msgId !== undefined && last.msgId !== null) ? last.msgId
              : ((last.id !== undefined && last.id !== null) ? last.id
                : ((last.serverTime !== undefined && last.serverTime !== null) ? last.serverTime
                  : ((last.sendTime !== undefined && last.sendTime !== null) ? last.sendTime : last.time)));
            lid = (raw === undefined || raw === null) ? '' : String(raw.valueOf ? raw.valueOf() : raw);
          }
        } catch (e1) { lid = ''; }
        parts.push(String(chans[i].channelId) + ':' + msgs.length + ':' + lid);
      }
      return parts.join('|');
    }
    function scanCacheReset() { _scanCache = { at: 0, sig: '', out: null }; }

    function scan(reason) {
      var out = {
        ok: false, reason: String(reason || ''), via: '', err: '',
        channelCount: 0, channels: [], messageCount: 0, byGameType: {}, parsed: {}, failed: 0,
        failedReasons: {}, samples: [], hits: []
      };
      var mgr = chatMgrOf();
      out.via = mgr.via || '';
      if (!mgr.mgr) { out.err = 'no-chat-mgr'; return out; }
      var mctrl = messageCtrlOf(mgr.mgr);
      if (!mctrl || typeof mctrl.getMessagesOfChannel !== 'function') { out.err = 'no-message-ctrl'; return out; }
      var chans = channelsOf(mgr.mgr);
      out.channelCount = chans.length;
      out.channels = chans.map(function (c) { return { channelIdMask: chatMaskId(String(c.channelId)), kind: c.kind }; });
      if (chans.length === 0) { out.err = 'no-channel'; return out; }
      var sigC = channelMsgsSigOf(chans, mctrl);
      var nowC = nowMs();
      if (_scanCache.out && _scanCache.sig === sigC && (nowC - (_scanCache.at || 0)) < CHAT_SCAN_MIN_GAP_MS) {
        perfBump('chatCacheHits');
        return _scanCache.out;
      }
      perfBump('chatScans');
      chans.forEach(function (ch) {
        var msgs = null;
        try { msgs = mctrl.getMessagesOfChannel(ch.channelId) || []; } catch (e0) { msgs = []; }
        if (!Array.isArray(msgs)) return;
        out.messageCount += msgs.length;
        msgs.forEach(function (msg) {
          if (!msg || typeof msg !== 'object') return;
          var gt = gameTypeOf(msg);
          var gtKey = (gt === null) ? 'none' : String(gt);
          out.byGameType[gtKey] = (out.byGameType[gtKey] || 0) + 1;
          if (gt === null || GAME_TYPES[gt] === undefined) return;
          var body = bodyOf(msg);
          if (!body.obj) {
            out.failed++;
            out.failedReasons['body:' + body.via] = (out.failedReasons['body:' + body.via] || 0) + 1;
            return;
          }
          out.parsed[gtKey] = (out.parsed[gtKey] || 0) + 1;
          var hit = {
            gameType: gt, gameTypeName: GAME_TYPES[gt],
            channelKind: ch.kind, channelIdMask: chatMaskId(String(ch.channelId)),
            senderName: truncText(senderNameOf(msg), 60),
            sharedAt: sharedAtOf(msg),
            body: body.obj, bodyVia: body.via
          };
          out.hits.push(hit);
          if (out.samples.length < 8) {
            out.samples.push({
              gameType: gt, gameTypeName: GAME_TYPES[gt], channelKind: ch.kind,
              senderName: hit.senderName, sharedAt: hit.sharedAt, bodyVia: body.via,
              bodyKeys: Object.keys(body.obj).slice(0, 16)
            });
          }
        });
      });
      out.ok = true;
      _scanCache = { at: nowC, sig: sigC, out: out };
      return out;
    }

    function validGridOf(obj) {
      var x = topNumOf(safeFieldOf(obj, 'gridX'));
      var y = topNumOf(safeFieldOf(obj, 'gridY'));
      if (x === null) x = topNumOf(safeFieldOf(obj, 'x'));
      if (y === null) y = topNumOf(safeFieldOf(obj, 'y'));
      if (x === null || y === null || !isFinite(x) || !isFinite(y)) return null;
      if (x < 0 || y < 0 || x > 100000 || y > 100000) return null;
      return { x: x, y: y };
    }
    // 秒/毫秒归一（与 13-treasure-antique 的 treasureTimeMsOf 同尺度）：不在这两个量级里的值
    // 不是 epoch 时间（例如「剩余秒数」这类相对值），返回 null 让别人判非法，别乘成 1970 当过期。
    function tsLess(n) {
      if (n === null || n === undefined || !(n > 0)) return null;
      if (n > 100000000000) return n;
      if (n > 1000000000) return n * 1000;
      return null;
    }

    function treasureShares(reason, opts) {
      var o = opts || {};
      var now = nowMs();
      var stat = { raw: 0, valid: 0, dropped: 0, dedupDropped: 0, expired: 0, sameAlliance: 0, reasons: {}, liveIds: (o.liveIds || []).slice(0, 200) };
      var sc = scan(reason || 'treasure-shares');
      var rows = [];
      if (!sc.ok) { stat.reason = sc.err; return { rows: rows, stat: stat, scan: sc }; }
      var liveIds = {};
      (o.liveIds || []).forEach(function (x) { liveIds[String(x)] = true; });
      var byKey = {};
      sc.hits.forEach(function (h) {
        if (h.gameType !== GT_TREASURE) return;
        stat.raw++;
        var b = h.body || {};
        // antiquePitId 也可能是 Int64：统一正规化，否则同一个坑位会按 '[object Object]' 去重。
        var pitId = idTextOf(safeFieldOf(b, 'antiquePitId')) || idTextOf(safeFieldOf(b, 'pitId'));
        var metaId = String(safeFieldOf(b, 'metaId') || '').trim();
        if (pitId === '') { stat.dropped++; stat.reasons['no-antique-pit-id'] = (stat.reasons['no-antique-pit-id'] || 0) + 1; return; }
        if (metaId === '') { stat.dropped++; stat.reasons['no-meta-id'] = (stat.reasons['no-meta-id'] || 0) + 1; return; }
        var grid = validGridOf(b);
        if (!grid) { stat.dropped++; stat.reasons['bad-grid'] = (stat.reasons['bad-grid'] || 0) + 1; return; }
        var quality = antiqueQualityOf(metaId);
        if (quality === null) { stat.dropped++; stat.reasons['quality-unknown'] = (stat.reasons['quality-unknown'] || 0) + 1; return; }
        if (!treasureQualityGoldPurpleNumOf(quality)) { stat.dropped++; stat.reasons['quality-not-gold-purple'] = (stat.reasons['quality-not-gold-purple'] || 0) + 1; return; }
        var finishRaw = topNumOf(safeFieldOf(b, 'finishTime'));
        if (finishRaw === null) { stat.dropped++; stat.reasons['no-finish-time'] = (stat.reasons['no-finish-time'] || 0) + 1; return; }
        var finishMs = tsLess(finishRaw);
        if (finishMs === null) { stat.dropped++; stat.reasons['bad-finish-time'] = (stat.reasons['bad-finish-time'] || 0) + 1; return; }
        if (now - h.sharedAt > CHAT_SHARE_TTL_MS) { stat.dropped++; stat.reasons['ttl'] = (stat.reasons['ttl'] || 0) + 1; return; }
        if (liveIds[pitId]) { stat.dedupDropped++; stat.dropped++; stat.reasons['live-wins'] = (stat.reasons['live-wins'] || 0) + 1; return; }
        var allianceId = String(safeFieldOf(b, 'allianceId') || '').trim();
        var same = sameAllianceOf(allianceId);
        if (same) stat.sameAlliance++;
        var key = pitId;
        if (byKey[key]) {
          stat.dedupDropped++;
          var prev = byKey[key];
          if (h.sharedAt >= prev.sharedAt) {
            prev.sharedAt = h.sharedAt;
            prev.senderName = h.senderName || prev.senderName;
            prev.chatChannel = h.channelKind || prev.chatChannel;
          }
          if (prev.chatChannels.indexOf(h.channelKind) === -1) prev.chatChannels.push(h.channelKind);
          if (h.senderName && prev.senders.indexOf(h.senderName) === -1) prev.senders.push(h.senderName);
          return;
        }
        var row = {
          kind: same ? 'ally' : 'rob',
          ally: same,
          // 分享体没有 state：按官方 AntiqueRaidItemData_Ally.State 口径由 finishTime 推
          // （time 且 serverCurrTime >= finishTime → claim）；finishTime 已过是可帮助，不是过期。
          state: now >= finishMs ? 'claim' : 'time',
          id: pitId,
          metaId: metaId,
          gridX: grid.x, gridY: grid.y,
          starLevel: topNumOf(safeFieldOf(b, 'starLevel')),
          finishTime: finishRaw,
          allianceId: allianceId,
          qualityNum: quality,
          roleName: h.senderName || '',
          ownerTag: AntiqueProto._ownerTagOf(null, b),
          source: 'chat',
          fromChat: true,
          chatChannel: h.channelKind || '',
          chatChannels: [h.channelKind || ''],
          senderName: h.senderName || '',
          senders: h.senderName ? [h.senderName] : [],
          sharedAt: h.sharedAt
        };
        byKey[key] = row;
        rows.push(row);
        stat.valid++;
      });
      rows.sort(function (a, b) { return (b.sharedAt || 0) - (a.sharedAt || 0); });
      if (rows.length > CHAT_MAX_SHARES) rows = rows.slice(0, CHAT_MAX_SHARES);
      return { rows: rows, stat: stat, scan: sc };
    }

    function caravanShares(reason, opts) {
      var o = opts || {};
      var now = nowMs();
      var stat = { raw: 0, valid: 0, dropped: 0, dedupDropped: 0, sameAllianceDropped: 0, expired: 0, reasons: {} };
      var sc = scan(reason || 'caravan-shares');
      var rows = [];
      if (!sc.ok) { stat.reason = sc.err; return { rows: rows, stat: stat, scan: sc }; }
      var byKey = {};
      sc.hits.forEach(function (h) {
        if (h.gameType !== GT_DELIVER_SHARE && h.gameType !== GT_CARAVAN && h.gameType !== GT_CARAVAN_POS) return;
        stat.raw++;
        var b = h.body || {};
        var caravanId = String(safeFieldOf(b, 'caravanId') || safeFieldOf(b, 'wagonId') || '').trim();
        if (caravanId === '') { stat.dropped++; stat.reasons['no-caravan-id'] = (stat.reasons['no-caravan-id'] || 0) + 1; return; }
        var grid = validGridOf(b);
        if (!grid) { stat.dropped++; stat.reasons['bad-grid'] = (stat.reasons['bad-grid'] || 0) + 1; return; }
        if (now - h.sharedAt > CHAT_SHARE_TTL_MS) { stat.dropped++; stat.reasons['ttl'] = (stat.reasons['ttl'] || 0) + 1; return; }
        var allianceId = String(safeFieldOf(b, 'allianceId') || '').trim();
        if (sameAllianceOf(allianceId)) { stat.sameAllianceDropped++; stat.dropped++; stat.reasons['same-alliance'] = (stat.reasons['same-alliance'] || 0) + 1; return; }
        var metaId = String(safeFieldOf(b, 'metaId') || '').trim();
        var chatQuality = topNumOf(safeFieldOf(b, 'quality'));
        var quality = null;
        var qualitySource = 'unknown';
        if (metaId !== '') {
          quality = caravanQualityOf(metaId, false);
          if (quality !== null) qualitySource = 'config';
        }
        var key = caravanId;
        if (byKey[key]) {
          stat.dedupDropped++;
          var prev = byKey[key];
          if (h.sharedAt >= prev.sharedAt) {
            prev.sharedAt = h.sharedAt;
            prev.x = grid.x; prev.y = grid.y;
            if (h.senderName) prev.senderName = h.senderName;
            if (h.channelKind) prev.chatChannel = h.channelKind;
          }
          return;
        }
        var row = {
          caravanId: caravanId,
          wagonId: caravanId,
          tradeId: '',
          metaId: metaId,
          kind: 'personal',
          allianceId: allianceId,
          x: grid.x, y: grid.y,
          posVia: 'chat-share', posKind: 'chat',
          quality: quality,
          qualitySource: qualitySource,
          chatQuality: chatQuality,
          legendary: (Number(quality) === 5),
          bePlunderCount: null,
          personalRobLimit: null, personalRobCount: null,
          maxLootTime: null, remainRob: null, skipRob: false, robSkipReason: '',
          source: 'chatShare',
          fromChat: true,
          chatChannel: h.channelKind || '',
          senderName: h.senderName || '',
          sharedAt: h.sharedAt,
          title: truncText(String(safeFieldOf(b, 'title') || ''), 60),
          locationName: truncText(String(safeFieldOf(b, 'locationName') || ''), 60),
          armyType: ''
        };
        byKey[key] = row;
        rows.push(row);
        stat.valid++;
      });
      rows.sort(function (a, b) { return (b.sharedAt || 0) - (a.sharedAt || 0); });
      if (rows.length > CHAT_MAX_SHARES) rows = rows.slice(0, CHAT_MAX_SHARES);
      return { rows: rows, stat: stat, scan: sc };
    }

    function probe(kind, reason) {
      var k = (kind === 'caravan') ? 'caravan' : 'treasure';
      var res = (k === 'caravan') ? caravanShares('chat-probe', null) : treasureShares('chat-probe', null);
      var sc = res.scan || { ok: false, err: 'no-scan' };
      var tag = k + '/chat-probe';
      Logger.info(tag, k + ' chat share probe (read-only)', {
        reason: String(reason || ''),
        ok: !!sc.ok, err: sc.err || '', via: sc.via || '',
        channelCount: sc.channelCount || 0, channels: (sc.channels || []).slice(0, 8),
        messageCount: sc.messageCount || 0,
        byGameType: sc.byGameType || {},
        parsed: sc.parsed || {},
        failed: sc.failed || 0,
        failedReasons: sc.failedReasons || {},
        samples: (sc.samples || []).slice(0, 6),
        shareRaw: res.stat.raw, shareValid: res.stat.valid, shareDropped: res.stat.dropped,
        dedupDropped: res.stat.dedupDropped, reasons: res.stat.reasons || {},
        expiredAgeMs: (res.stat.expiredAgeMs === undefined ? null : res.stat.expiredAgeMs),
        readOnly: true, sent: false, clicked: false
      });
      return { ok: !!sc.ok, scan: sc, stat: res.stat, rows: res.rows };
    }

    return {
      probe: probe,
      scan: scan,
      treasureShares: treasureShares,
      caravanShares: caravanShares,
      _state: function () { return _state; },
      _scanCacheReset: scanCacheReset,
      _scanCacheState: function () { return _scanCache; },
      _chatMgrOf: chatMgrOf,
      _channelsOf: channelsOf,
      _bodyOf: bodyOf,
      _antiqueQualityOf: antiqueQualityOf,
      _sameAllianceOf: sameAllianceOf,
      TTL_MS: CHAT_SHARE_TTL_MS
    };
  })();

