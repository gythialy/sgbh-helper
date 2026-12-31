  var MapSampler = (function () {
    var NAME_RE = /caravan|mapWagon|camp|bandit|马车|营寨/i;

    function detectType(pathLower, nameLower, nodeName) {
      var hay = ((pathLower || '') + ' ' + (nameLower || '') + ' ' + (nodeName || '')).toLowerCase();
      if (/caravantrade|caravan_trade|caravanplunder|alliancecaravan|mapwagon|caravan/.test(hay)) return 'caravan';
      if (/caravan|马车/.test(hay)) return 'caravan';
      if (/bandit/.test(hay)) return 'bandit';
      if (/camp|营寨/.test(hay)) return 'camp';
      return 'other';
    }

    function compsOf(node) {
      var comps = [];
      try { comps = nodeComponentsOf(node); } catch (e) { comps = []; }
      return comps;
    }

    function findCompField(node, fieldRes) {
      var out = {};
      compsOf(node).forEach(function (comp) {
        if (!comp || typeof comp !== 'object') return;
        Object.keys(comp).forEach(function (k) {
          if (!fieldRes.test(k)) return;
          if (out[k] !== undefined) return;
          var v;
          try { v = comp[k]; } catch (e) { return; }
          if (typeof v === 'number' && isFinite(v)) out[k] = v;
          else if (typeof v === 'string' && v.trim()) out[k] = truncText(v.trim(), 40);
          else if (v && typeof v === 'object' && typeof v.x === 'number' && typeof v.y === 'number') out[k] = { x: v.x, y: v.y };
          else if (v && typeof v === 'object') {
            var sub = {};
            Object.keys(v).slice(0, 12).forEach(function (sk) {
              var sv;
              try { sv = v[sk]; } catch (e2) { return; }
              if (typeof sv === 'number' && isFinite(sv)) sub[sk] = sv;
              else if (typeof sv === 'string' && sv.trim()) sub[sk] = truncText(sv.trim(), 40);
              else if (sv && typeof sv === 'object') {
                var sub2 = {};
                Object.keys(sv).slice(0, 8).forEach(function (sk2) {
                  var sv2;
                  try { sv2 = sv[sk2]; } catch (e3) { return; }
                  if (typeof sv2 === 'number' && isFinite(sv2)) sub2[sk2] = sv2;
                  else if (typeof sv2 === 'string' && sv2.trim()) sub2[sk2] = truncText(sv2.trim(), 40);
                });
                if (Object.keys(sub2).length > 0) sub[sk] = sub2;
              }
            });
            if (Object.keys(sub).length > 0) out[k] = sub;
          }
        });
      });
      return out;
    }

    function marchDataOf(node) {
      var cur = node, hop = 0;
      while (cur && hop++ < 4) {
        var found = null;
        compsOf(cur).forEach(function (comp) {
          if (found || !comp || typeof comp !== 'object') return;
          try {
            if (comp.marchData && typeof comp.marchData === 'object') found = comp.marchData;
          } catch (e) { }
        });
        if (found) return found;
        try { cur = cur.parent || null; } catch (e2) { cur = null; }
      }
      return null;
    }

    function nestedNum(obj, path) {
      var cur = obj;
      for (var i = 0; i < path.length; i++) {
        if (!cur || typeof cur !== 'object') return null;
        cur = cur[path[i]];
      }
      return (typeof cur === 'number' && isFinite(cur)) ? cur : null;
    }

    function nestedStr(obj, path) {
      var cur = obj;
      for (var i = 0; i < path.length; i++) {
        if (!cur || typeof cur !== 'object') return '';
        cur = cur[path[i]];
      }
      return (cur === null || cur === undefined) ? '' : String(cur);
    }

    function idStrOf(v) {
      if (v === null || v === undefined) return '';
      if (typeof v === 'string') {
        var ss = v.trim();
        return (ss === '0' || ss === 'undefined' || ss === 'null' || ss.indexOf('Infinity') !== -1) ? '' : ss;
      }
      if (typeof v === 'number') return (isFinite(v) && v !== 0) ? String(v) : '';
      try {
        if (typeof v.toString === 'function') {
          var s = String(v.toString());
          if (s !== '' && s !== '[object Object]' && s !== '0' && s !== 'undefined' && s !== 'null' && s.indexOf('NaN') === -1 && s.indexOf('Infinity') === -1) return s;
        }
      } catch (e0) { warnSwallowed('22-map-sampler/idStrOf', e0); }
      return '';
    }

    function caravanIdOfMd(md) {
      if (!md || typeof md !== 'object') return '';
      var paths = [
        ['caravanPlunder', 'trade', 'id'], ['caravanPlunder', 'trade', 'caravanId'],
        ['allianceCaravanPlunder', 'id'], ['allianceCaravanPlunder', 'caravanId'],
        ['caravanPlunder', 'id'], ['caravanPlunder', 'caravanId'],
        ['caravanTrade', 'id'], ['caravanTrade', 'caravanId'],
        ['allianceCaravanTrade', 'id'], ['allianceCaravanTrade', 'caravanId'],
        ['caravanId'], ['wagonId'], ['id']
      ];
      for (var i = 0; i < paths.length; i++) {
        var cur = md;
        var ok = true;
        for (var j = 0; j < paths[i].length; j++) {
          if (!cur || typeof cur !== 'object') { ok = false; break; }
          cur = cur[paths[i][j]];
        }
        if (!ok) continue;
        var id = idStrOf(cur);
        if (id !== '') return id;
      }
      return '';
    }

    function mapNodeKeyOf(node, path) { return nodeKeyOfTop(node, 'path:', path); }

    function caravanStructuredOf(node, labelsArr) {
      var md = marchDataOf(node);
      var out = {
        caravanId: '',
        armyType: '',
        armyKind: '',
        ownerId: '',
        ownerIdMask: '',
        ownerName: '',
        allianceAlias: '',
        metaId: '',
        cargoQuality: null,
        bePlunderCount: null,
        plunderLimit: null,
        fireActive: null,
        wagonCount: 0,
        gridKey: '',
        endGridX: null,
        endGridY: null,
        gridX: null,
        gridY: null,
        remainTime: null,
        endTime: null,
        screenDirect: null
      };
      if (md) {
        out.caravanId = caravanIdOfMd(md);
        var at = '';
        try { at = (md.armyType !== undefined && md.armyType !== null) ? String(md.armyType) : ''; } catch (e) { at = ''; }
        out.armyType = truncText(at, 60);
        if (/ALLIANCE_CARAVAN_TRADE/i.test(at)) out.armyKind = 'alliance';
        else if (/CARAVAN_TRADE/i.test(at)) out.armyKind = 'personal';
        // 归属原始 id（用于排除「自己的」马车）；idTextOf 兼容 Int64/number 形态。
        var oidTxt = '';
        try {
          var oidRaw = md.ownerId;
          if (oidRaw !== undefined && oidRaw !== null) oidTxt = idTextOf(oidRaw) || String(oidRaw);
        } catch (eOidRaw) { oidTxt = ''; }
        if (oidTxt === '' || oidTxt === '[object Object]') oidTxt = nestedStr(md, ['ownerId']);
        if (oidTxt) { out.ownerId = oidTxt; out.ownerIdMask = maskMiddle(oidTxt); }
        out.ownerName = truncText(nestedStr(md, ['ownerName']), 40);
        out.allianceAlias = truncText(nestedStr(md, ['allianceAliasName']), 40);
        out.endGridX = nestedNum(md, ['endGridX']);
        out.endGridY = nestedNum(md, ['endGridY']);
        out.gridX = nestedNum(md, ['gridX']);
        out.gridY = nestedNum(md, ['gridY']);
        out.remainTime = nestedNum(md, ['remainTime']);
        // decode: MapWorldMarchArmyData.ts · remainTime=t.remainTime.toNumber(), startTime=t.endTime-remainTime → 与 endTime 同为毫秒。
        out.endTime = nestedNum(md, ['endTime']);
        out.screenDirect = nestedNum(md, ['screenDirect']);
        var allyPlunder = md.allianceCaravanPlunder && typeof md.allianceCaravanPlunder === 'object' ? md.allianceCaravanPlunder : null;
        var persTrade = md.caravanPlunder && typeof md.caravanPlunder === 'object' && md.caravanPlunder.trade && typeof md.caravanPlunder.trade === 'object' ? md.caravanPlunder.trade : null;
        if (allyPlunder) {
          out.metaId = truncText(nestedStr(allyPlunder, ['metaId']), 40);
          out.bePlunderCount = nestedNum(allyPlunder, ['bePlunderCount']);
        } else if (persTrade) {
          out.metaId = truncText(nestedStr(persTrade, ['metaId']), 40);
          out.bePlunderCount = nestedNum(md.caravanPlunder, ['trade', 'bePlunderCount']);
          if (out.bePlunderCount === null) out.bePlunderCount = nestedNum(md.caravanPlunder, ['bePlunderCount']);
        }
      }
      var fieldBag = findCompField(node, /armyType|caravanPlunder|allianceCaravanPlunder|ownerId|ownerName|allianceAlias|metaId|bePlunderCount|endGrid|remainTime|screenDirect/i);
      if (!out.armyType && fieldBag.armyType !== undefined) out.armyType = truncText(String(fieldBag.armyType), 60);
      if (!out.armyKind && /ALLIANCE_CARAVAN_TRADE/i.test(out.armyType)) out.armyKind = 'alliance';
      if (!out.armyKind && /CARAVAN_TRADE/i.test(out.armyType)) out.armyKind = 'personal';
      if (!out.metaId) {
        var cp = md && md.caravanPlunder && md.caravanPlunder.trade ? md.caravanPlunder.trade : null;
        if (cp && cp.metaId) out.metaId = truncText(String(cp.metaId), 40);
      }
      try {
        if (out.metaId) {
          // 网页版 cc.ConfigUtils 取不到，必须走 cfgUtilsTop 的 sys 模块导出回退（真机回退路径为 sys-mod:ConfigUtils）。
          var _winQ = logicWinOf();
          var _cu = _winQ ? cfgUtilsTop(_winQ) : null;
          if (_cu && typeof _cu.GetRawConfigById === 'function') {
            var _carEn = cfgEnumKeyTop(_winQ, 'CaravanList');
            var _allyEn = cfgEnumKeyTop(_winQ, 'AllianceCaravanList');
            var _enums = out.armyKind === 'alliance' ? [_allyEn, _carEn] : [_carEn, _allyEn];
            var _idTry = [];
            var _metaNum = Number(out.metaId);
            if (isFinite(_metaNum)) _idTry.push(_metaNum);
            _idTry.push(out.metaId);
            for (var _ei = 0; _ei < _enums.length && out.cargoQuality === null; _ei++) {
              for (var _ii = 0; _ii < _idTry.length && out.cargoQuality === null; _ii++) {
                var _row = null;
                try { _row = _cu.GetRawConfigById(_enums[_ei], _idTry[_ii]); } catch (eQ) { warnSwallowed('22-map-sampler/caravanStructuredOf#quality', eQ); }
                if (_row) {
                  var _q = protoNum(_row.quality);
                  if (_q !== null) out.cargoQuality = _q;
                  break;
                }
              }
            }
          }
        }
      } catch (e4) { warnSwallowed('22-map-sampler/caravanStructuredOf', e4); }
      var wagonCount = 0;
      var fireActive = null;
      try {
        if (node && typeof node.getChildByName === 'function') {
          for (var wi = 0; wi < 5; wi++) {
            var child = null;
            try { child = node.getChildByName('mapWagon_' + wi); } catch (e2) { child = null; }
            if (child) {
              wagonCount++;
              var fc = null;
              try { fc = child.getChildByName('fire'); } catch (e3) { fc = null; }
              if (fc) {
                var fa = false;
                try { fa = !!fc.active; } catch (e4) { fa = false; }
                if (fireActive === null) fireActive = fa;
                else if (fa) fireActive = true;
              }
            }
          }
          if (fireActive === null) {
            var f0 = null;
            try { f0 = node.getChildByName('fire'); } catch (e5) { f0 = null; }
            if (f0) {
              try { fireActive = !!f0.active; } catch (e6) { fireActive = null; }
            }
          }
        }
      } catch (e7) { warnSwallowed('22-map-sampler/caravanStructuredOf', e7); }
      out.wagonCount = wagonCount;
      out.fireActive = fireActive;
      var gx = out.gridX;
      var gy = out.gridY;
      if (gx === null || gy === null) {
        var nm2 = '';
        try { nm2 = node.name || ''; } catch (e8) { nm2 = ''; }
        var wagM = String(nm2).match(/mapWagon(?:_team)?_(\d+)/i);
        if (wagM) { }
      } else {
        out.gridKey = 'caravan|' + gx + ':' + gy;
      }
      if (!out.gridKey && gx === null && out.endGridX !== null) out.gridKey = 'caravan-end|' + out.endGridX + ':' + out.endGridY;
      return out;
    }

    function collectLabels(ctx, node, limit) {
      var out = [];
      var stack = [node];
      var guard = 0;
      while (stack.length > 0 && out.length < limit && guard < 300) {
        var cur = stack.pop();
        guard++;
        if (!cur) continue;
        var comp = null;
        try { comp = SceneWalker.getLabelComponent(ctx.cc, cur); } catch (e) { comp = null; }
        if (comp) {
          var t = '';
          try { t = comp.string || ''; } catch (e2) { t = ''; }
          t = String(t || '').replace(/\s+/g, ' ').trim();
          if (t) out.push(truncText(t, 80));
        } else if (cur !== node) {
          var txt = '';
          try { txt = SceneWalker.labelTextOf(cur, ctx.cc); } catch (e3) { txt = ''; }
          if (txt && out.indexOf(txt) === -1) out.push(txt);
        }
        var kids = [];
        try { kids = cur.children || []; } catch (e4) { kids = []; }
        for (var i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
      }
      return out.slice(0, limit);
    }

    function numericFieldCandidates(ctx, node, fieldRes) {
      var fields = {};
      var comps = [];
      try {
        comps = nodeComponentsOf(node);
      } catch (e0) { comps = []; }
      comps.forEach(function (comp) {
        if (!comp || typeof comp !== 'object') return;
        Object.keys(comp).forEach(function (k) {
          if (!fieldRes.test(k)) return;
          var v;
          try { v = comp[k]; } catch (e) { return; }
          if (typeof v === 'number' && isFinite(v)) fields[k] = v;
          else if (v && typeof v === 'object' && typeof v.x === 'number' && typeof v.y === 'number') {
            fields[k] = { x: v.x, y: v.y };
          } else if (typeof v === 'string' && v.trim()) {
            fields[k] = truncText(v.trim(), 40);
          }
        });
      });
      return fields;
    }

    function worldPositionOf(node) {
      try {
        if (typeof node.getWorldPosition === 'function') {
          var wp = node.getWorldPosition();
          if (wp && typeof wp.x === 'number' && typeof wp.y === 'number') return { x: wp.x, y: wp.y };
        }
      } catch (e) { warnSwallowed('22-map-sampler/worldPositionOf', e); }
      return null;
    }

    function coordCandidates(ctx, node, labels) {
      var candidates = [];
      try {
        if (typeof node.getComponents === 'function') {
          var comps = nodeComponentsOf(node);
          comps.forEach(function (comp) {
            if (!comp || typeof comp !== 'object') return;
            Object.keys(comp).forEach(function (k) {
              if (!/coord|grid/i.test(k)) return;
              var v;
              try { v = comp[k]; } catch (e) { return; }
              if (typeof v === 'number' && isFinite(v)) candidates.push(k + '=' + v);
              else if (v && typeof v === 'object' && typeof v.x === 'number' && typeof v.y === 'number') {
                candidates.push(k + '=' + Math.round(v.x) + ',' + Math.round(v.y));
              } else if (typeof v === 'string' && v.trim()) {
                candidates.push(k + '=' + truncText(v.trim(), 40));
              }
            });
          });
        }
      } catch (e2) { warnSwallowed('22-map-sampler/coordCandidates', e2); }
      labels.forEach(function (t) {
        var m = t.match(/X\s*[:：]?\s*(-?\d+)\s*[,，/]?\s*Y\s*[:：]?\s*(-?\d+)/i);
        if (m) candidates.push('X:' + m[1] + ' Y:' + m[2]);
      });
      try {
        if (typeof node.getWorldPosition === 'function') {
          var wp = node.getWorldPosition();
          if (wp && typeof wp.x === 'number') candidates.push('world=' + Math.round(wp.x) + ',' + Math.round(wp.y || 0));
        }
      } catch (e3) { warnSwallowed('22-map-sampler/coordCandidates', e3); }
      return candidates.slice(0, 8);
    }

    function isExcludedBranch(path) {
      return /_pool|_template/i.test(path);
    }

    function isCaravanEnabled() {
      var p = (typeof activeProfile === 'function') ? activeProfile() : null;
      return !!(p && p.masterEnabled !== false);
    }
    function isTreasureEnabled() {
      var p = (typeof activeProfile === 'function') ? activeProfile() : null;
      return !!(p && p.masterEnabled !== false);
    }

    // 采样约 10 次/秒，逐拍写 INFO 会把导出日志灌满：10s 一条，窗口内的 added/updated 累计到下一次。
    var _mapSampleLogPending = { added: 0, updated: 0 };
    function scanOnce() {
      var _smProf = (typeof activeProfile === 'function') ? activeProfile() : null;
      if (_smProf && typeof _smProf.masterEnabled === 'boolean' && _smProf.masterEnabled === false) return 0;
      if (!isCaravanEnabled() && !isTreasureEnabled()) return 0;
      var ctx = FrameDiscovery.getLogicCtx();
      if (!ctx) return 0;
      var now = Date.now();
      var added = 0;
      var updated = 0;
      SceneWalker.walkActiveScene(ctx, function (node) {
        var nm = '';
        try { nm = node.name || ''; } catch (e2) { nm = ''; }
        if (!nm) return;
        if (!NAME_RE.test(nm)) return;
        var path = '';
        try { path = SceneWalker.pathOf(node); } catch (e) { path = ''; }
        if (!NAME_RE.test(path) && path.indexOf(nm) === -1) return;
        if (!path) return;
        if (isExcludedBranch(path)) return;
        var type = detectType(path.toLowerCase(), nm.toLowerCase(), nm);
        if (type === 'caravan' && !isCaravanEnabled()) return;
        if (type === 'treasure' && !isTreasureEnabled()) return;
        var labels = collectLabels(ctx, node, 12);
        var coords = coordCandidates(ctx, node, labels);
        var coordText = coords.join(' | ');
        var firstLabel = labels.length > 0 ? labels[0] : '';
        var carStruct = (type === 'caravan') ? caravanStructuredOf(node, labels) : null;
        var idFields = numericFieldCandidates(ctx, node, /id|instance|entity|object|uid/i);
        Object.keys(idFields).forEach(function (k) {
          if (/owner|role|alliance|player|server|meta|user|team|guild/i.test(k)) delete idFields[k];
        });
        var instanceId = '';
        if (carStruct && carStruct.caravanId) instanceId = String(carStruct.caravanId);
        if (!instanceId) {
          Object.keys(idFields).forEach(function (k) {
            if (!instanceId) instanceId = idStrOf(idFields[k]);
          });
        }
        var mapFields = numericFieldCandidates(ctx, node, /coord|grid|map/i);
        var world = worldPositionOf(node);
        var mapX = null;
        var mapY = null;
        var mapMatch = coordText.match(/X\s*[:：]?\s*(-?\d+).*?Y\s*[:：]?\s*(-?\d+)/i);
        if (mapMatch) { mapX = parseInt(mapMatch[1], 10); mapY = parseInt(mapMatch[2], 10); }
        if (carStruct && typeof carStruct.gridX === 'number' && typeof carStruct.gridY === 'number') {
          if (mapX === null) mapX = carStruct.gridX;
          if (mapY === null) mapY = carStruct.gridY;
        }
        var gridKey = '';
        if (carStruct && carStruct.gridKey) gridKey = carStruct.gridKey;
        var nodeKey = (type === 'caravan') ? mapNodeKeyOf(node, path) : '';
        var key = '';
        if (type === 'caravan') key = (instanceId ? ('caravan|id:' + instanceId) : ('caravan|node:' + nodeKey));
        else if (instanceId) key = type + '|' + coordText + '|' + firstLabel;
        else key = type + '|' + coordText + '|' + firstLabel;
        var existing = null;
        var existingKey = '';
        if (instanceId) {
          runtime.mapRegistry.forEach(function (v, k) {
            if (!existing && v.instanceId && String(v.instanceId) === instanceId) { existing = v; existingKey = k; }
          });
        }
        if (!existing && type === 'caravan' && nodeKey) {
          runtime.mapRegistry.forEach(function (v, k) {
            if (!existing && v.type === 'caravan' && v.nodeKey && String(v.nodeKey) === nodeKey) { existing = v; existingKey = k; }
          });
        }
        if (!existing) {
          var direct = runtime.mapRegistry.get(key);
          if (direct) { existing = direct; existingKey = key; }
        }
        if (existing) {
          existing.lastSeen = now;
          existing.labels = labels;
          existing.coords = coords;
          existing.name = nm;
          existing.path = path;
          existing.instanceId = instanceId || existing.instanceId || '';
          existing.nodeKey = nodeKey || existing.nodeKey || '';
          existing.fields = idFields;
          existing.mapFields = mapFields;
          existing.world = world;
          existing.mapX = mapX !== null ? mapX : existing.mapX;
          existing.mapY = mapY !== null ? mapY : existing.mapY;
          existing.gridKey = gridKey || existing.gridKey || '';
          existing.caravanStructured = carStruct || existing.caravanStructured || null;
          existing.samples = existing.samples || [];
          existing.samples.push({ at: now, x: world ? world.x : mapX, y: world ? world.y : mapY, mapX: mapX, mapY: mapY, path: path });
          if (existing.samples.length > 12) existing.samples = existing.samples.slice(-12);
          updated++;
        } else {
          if (runtime.mapRegistry.size >= MAP_REGISTRY_MAX) {
            var oldestKey = null;
            var oldestTs = Infinity;
            runtime.mapRegistry.forEach(function (v, k) {
              if (v.lastSeen < oldestTs) { oldestTs = v.lastSeen; oldestKey = k; }
            });
            if (oldestKey !== null) runtime.mapRegistry.delete(oldestKey);
          }
          runtime.mapRegistry.set(key, {
            type: type,
            path: path,
            name: nm,
            coords: coords,
            labels: labels,
            firstSeen: now,
            lastSeen: now,
            key: key,
            instanceId: instanceId,
            nodeKey: nodeKey,
            fields: idFields,
            mapFields: mapFields,
            world: world,
            mapX: mapX,
            mapY: mapY,
            gridKey: gridKey,
            caravanStructured: carStruct,
            samples: [{ at: now, x: world ? world.x : mapX, y: world ? world.y : mapY, mapX: mapX, mapY: mapY, path: path }]
          });
          added++;
        }
      });
      var sessionActive = !!runtime.searchSession;
      var toDelete = [];
      runtime.mapRegistry.forEach(function (v, k) {
        if (v.type !== 'caravan' && now - v.lastSeen > 1800000) toDelete.push(k);
      });
      toDelete.forEach(function (k) { runtime.mapRegistry.delete(k); });
      if (added > 0 || updated > 0) {
        _mapSampleLogPending.added += added;
        _mapSampleLogPending.updated += updated;
        if (logThrottleOk('map/sample', 10000)) {
          Logger.info('map/sample', 'map sampled', { added: _mapSampleLogPending.added, updated: _mapSampleLogPending.updated, total: runtime.mapRegistry.size, session: sessionActive ? (runtime.searchSession.mode || '') : 'none' });
          _mapSampleLogPending.added = 0;
          _mapSampleLogPending.updated = 0;
        }
        try { persistRegistry(false); } catch (ePst) { }
      }
      try { if (toDelete.length > 0) persistRegistry(true); } catch (ePst2) { }
      return added + updated;
    }

    function mapEventNamesOf() {
      var out = ['GET_OTHER_GOODS_WAGON_DATAS'];
      var antiqueEvents = ['AntiqueInfo', 'AntiqueInfoSelf', 'AntiqueInfoAlly'];
      var et = null;
      try {
        var win = logicWinOf();
        if (win) et = sysExportOfTop(win, 'SimEventType', PROTO_EXPORT_PATH_HINTS.SimEventType);
      } catch (e0) { et = null; }
      antiqueEvents.forEach(function (nm) {
        var v = null;
        try { if (et && et[nm] !== undefined && et[nm] !== null) v = et[nm]; } catch (e1) { v = null; }
        out.push(v !== null ? v : nm);
      });
      return out;
    }
    var _eventSubState = { via: '', subscribed: [], failed: [] };

    // 只读：不调 requestOtherGoodsWagonDatas(true)（会消耗刷新次数），requestList 只带 false
    var _caravanEventRefreshAt = 0;
    function caravanEventRefresh(ev) {
      if (runtime.locked) return false;
      var nowMs = Date.now();
      runtime.caravanListVerifiedAt = nowMs;
      if ((nowMs - _caravanEventRefreshAt) < 1000) { perfBump('caravanEventMerged'); return false; }
      _caravanEventRefreshAt = nowMs;
      perfBump('caravanEventRefresh');
      if (logThrottleOk('caravan/event-refresh', 30000)) {
        Logger.info('caravan/event-refresh', 'caravan list event', {
          event: String(ev || 'GET_OTHER_GOODS_WAGON_DATAS'),
          readOnly: true, refreshRequested: false, consumedRefreshCount: false,
          listReqUsesFalse: true
        });
      }
      try {
        if (typeof CaravanProto !== 'undefined' && CaravanProto && typeof CaravanProto.protoCandidates === 'function') {
          CaravanProto.protoCandidates('event:' + String(ev || 'wagon-datas'));
        }
      } catch (e0) { warnSwallowed('22-map-sampler/caravanEventRefresh', e0); }
      try {
        if (typeof PanelQueries !== 'undefined' && PanelQueries && typeof PanelQueries.computeCaravanTop5 === 'function') {
          PanelQueries.computeCaravanTop5(true);
        }
      } catch (e1) { warnSwallowed('22-map-sampler/caravanEventRefresh', e1); }
      return true;
    }

    var _antiqueEventRefreshAt = 0;
    function antiqueEventRefresh(ev) {
      if (runtime.locked) return false;
      var ss = runtime.searchSession;
      if (ss && ss.mode !== 'rally') return false;
      var nowMs = Date.now();
      if ((nowMs - _antiqueEventRefreshAt) < 500) return false;
      _antiqueEventRefreshAt = nowMs;
      if (logThrottleOk('treasure/event-refresh', 5000)) {
        Logger.info('treasure/event-refresh', 'antique event → refresh', {
          event: String(ev || ''), readOnly: true
        });
      }
      try {
        if (typeof PanelQueries !== 'undefined' && PanelQueries && typeof PanelQueries.findTreasureCandidates === 'function') {
          PanelQueries.findTreasureCandidates(true);
        }
      } catch (eTreEv) { warnSwallowed('22-map-sampler/antiqueEventRefresh', eTreEv); }
      return true;
    }

    function markDirty(reason) {
      runtime.mapDirty = true;
      runtime.mapDirtyReason = String(reason || '');
      try { scheduleMapChangeTick(reason); } catch (eMd) { }
    }

    var _mapChangeTickAt = 0;
    var _mapChangeTickTimer = null;
    var MAP_CHANGE_TICK_MIN_GAP_MS = 500;
    function clearMapChangeTickTimerTop() {
      if (_mapChangeTickTimer !== null && _mapChangeTickTimer !== undefined) {
        try { Scheduler.remove('map.change-tick'); } catch (e0) { }
        _mapChangeTickTimer = null;
        return true;
      }
      return false;
    }
    function scheduleMapChangeTick(reason) {
      if (_mapChangeTickTimer !== null && _mapChangeTickTimer !== undefined) return false;
      var ss = runtime.searchSession;
      if (!ss || ss.mode === 'rally') return false;
      if (runtime.locked || document.hidden) return false;
      var nowMs = Date.now();
      if ((nowMs - _mapChangeTickAt) < MAP_CHANGE_TICK_MIN_GAP_MS) return false;
      var lastStart = Number(ss._tickLastStartAt || 0);
      var sinceTick = lastStart > 0 ? (nowMs - lastStart) : MAP_CHANGE_TICK_MIN_GAP_MS;
      var delayMs = (sinceTick < 400) ? MAP_CHANGE_TICK_MIN_GAP_MS : 0;
      _mapChangeTickTimer = Scheduler.after({
        id: 'map.change-tick', level: 'M', scenario: 'session', delayMs: delayMs,
        run: function () {
        _mapChangeTickTimer = null;
        _mapChangeTickAt = Date.now();
        var s2 = runtime.searchSession;
        if (!s2 || s2.mode === 'rally') return;
        if (runtime.locked || document.hidden) return;
        if (logThrottleOk('session/tick:map-change', 3000)) {
          Logger.verbose('session/tick', 'map change tick', { source: 'map-change', mode: s2.mode, reason: String(reason || ''), throttleMs: 500, delayMs: delayMs });
        }
        try {
          if (typeof SearchSession !== 'undefined' && SearchSession && typeof SearchSession.tick === 'function') {
            SearchSession.tick('map-change', 'map');
          }
        } catch (eTk) { warnSwallowed('22-map-sampler/run', eTk); }
        }
      });
      return true;
    }

    function notifierForEvents() {
      try {
        var win = logicWinOf();
        var cc = win && win.cc ? win.cc : null;
        try { if (cc && cc.Notifier) return { o: cc.Notifier, via: 'cc.Notifier' }; } catch (e0) { }
        try { if (win && win.Notifier) return { o: win.Notifier, via: 'win.Notifier' }; } catch (e1) { }
        try {
          var nf = sysExportOfTop(win, 'Notifier', protoPathHintsOf('Notifier'));
          if (nf) return { o: nf, via: 'sys-mod:Notifier' };
        } catch (e2) { warnSwallowed('22-map-sampler/notifierForEvents', e2); }
      } catch (e3) { warnSwallowed('22-map-sampler/notifierForEvents', e3); }
      return null;
    }

    function attachEventSubscriptions() {
      _eventSubState = { via: '', subscribed: [], failed: [] };
      var found = notifierForEvents();
      var evNames = [];
      try { evNames = mapEventNamesOf(); } catch (eEv) { evNames = []; }
      if (!found || !found.o) {
        _eventSubState.via = 'none';
        Logger.debug('map/install', 'map event sub unavailable', { via: 'none', events: evNames.slice() });
        return;
      }
      var nf = found.o;
      _eventSubState.via = found.via;
      evNames.forEach(function (ev) {
        var ok = false;
        var handler = function () {
          try {
            if (String(ev) === 'GET_OTHER_GOODS_WAGON_DATAS') caravanEventRefresh(ev);
            else antiqueEventRefresh(ev);
          } catch (eCev) { warnSwallowed('22-map-sampler/handler', eCev); }
          markDirty(ev);
        };
        try {
          if (typeof nf.listen === 'function') { nf.listen(ev, handler, null); ok = true; }
          else if (typeof nf.on === 'function') { nf.on(ev, handler, null); ok = true; }
          else if (typeof nf.addEventListener === 'function') { nf.addEventListener(ev, handler, null); ok = true; }
        } catch (e4) { ok = false; }
        if (ok) _eventSubState.subscribed.push(ev);
        else _eventSubState.failed.push(ev);
      });
      Logger.debug('map/install', 'map events attached', { via: _eventSubState.via, subscribed: _eventSubState.subscribed.slice(), failed: _eventSubState.failed.slice() });
    }

    function onCanvasActivity() {
      runtime.lastCanvasActivity = Date.now();
    }

    function attachActivityListeners() {
      var disc = runtime.discovered;
      if (!disc || !disc.canvasWin || !disc.canvasWin.document) return;
      try {
        disc.canvasWin.document.addEventListener('mousedown', onCanvasActivity, true);
        disc.canvasWin.document.addEventListener('mousemove', onCanvasActivity, true);
        disc.canvasWin.document.addEventListener('wheel', onCanvasActivity, { capture: true, passive: true });
      } catch (e) { warnSwallowed('22-map-sampler/attachActivityListeners', e); }
    }

    function registryPid() {
      try {
        return runtime.currentProfileId || (lastQueriedPlayerId && lastQueriedPlayerId.value ? String(lastQueriedPlayerId.value) : '');
      } catch (e0) { return ''; }
    }
    var _lastRegistryPersistAt = 0;
    function caravanSnapOf(c) {
      if (!c || typeof c !== 'object') return null;
      var n = function (v) { return (typeof v === 'number' && isFinite(v)) ? v : null; };
      return {
        caravanId: String(c.caravanId || c.instanceId || ''), _nodeKey: String(c._nodeKey || c.nodeKey || ''),
        metaId: String(c.metaId || ''), labels: (c.labels || []).slice(0, 4),
        quality: Number(c.quality) || 0, qualitySource: String(c.qualitySource || ''),
        legendary: c.legendary === true, armyKind: String(c.armyKind || ''),
        armyType: truncText(String(c.armyType || ''), 60), path: truncText(String(c.path || ''), 80),
        roleName: truncText(String(c.roleName || ''), 40), rolePower: n(c.rolePower),
        heroesCount: n(c.heroesCount), personalRobRemain: n(c.personalRobRemain),
        remainRob: n(c.remainRob), bePlunderCount: n(c.bePlunderCount),
        cargoText: truncText(String(c.cargoText || ''), 120), ownerId: String(c.ownerId || ''), mapX: n(c.mapX), mapY: n(c.mapY),
        x: n(c.x), y: n(c.y), lastSeen: n(c.lastSeen) || 0, source: String(c.source || 'saved')
      };
    }
    function persistRegistry(force) {
      var pid = runtime.currentProfileId ? String(runtime.currentProfileId) : '';
      if (!pid || runtime.locked) return false;
      var now = Date.now();
      if (!force && now - _lastRegistryPersistAt < 5000) return false;
      try {
        var raw = storageGet(REGISTRY_PERSIST_KEY, null);
        var store = (raw && typeof raw === 'object') ? raw : {};
        var prevCavs = (raw && raw[pid] && Array.isArray(raw[pid].caravans)) ? raw[pid].caravans : [];
        var arr = [];
        runtime.mapRegistry.forEach(function (v, k) {
          if (!v || typeof v !== 'object') return;
          if (arr.length >= 300) return;
          arr.push({
            key: String(k), type: v.type, page: v.page, path: v.path, name: v.name,
            labels: (v.labels || []).slice(0, 8), coords: (v.coords || []).slice(0, 4),
            instanceId: v.instanceId || '', nodeKey: v.nodeKey || '', fields: v.fields || {},
            mapX: (typeof v.mapX === 'number' ? v.mapX : null),
            mapY: (typeof v.mapY === 'number' ? v.mapY : null),
            gridKey: v.gridKey || '', firstSeen: v.firstSeen || 0, lastSeen: v.lastSeen || 0,
            caravanStructured: v.caravanStructured || null
          });
        });
        var cavs = prevCavs;
        if (runtime._caravanListComputedPid === pid) {
          cavs = [];
          try {
            var cc0 = runtime.candidatesStore && runtime.candidatesStore.caravan;
            if (Array.isArray(cc0)) cc0.slice(0, 60).forEach(function (c) { var sn = caravanSnapOf(c); if (sn) cavs.push(sn); });
          } catch (eCavP) { warnSwallowed('22-map-sampler/persistRegistry', eCavP); }
        }
        store[pid] = { at: now, entries: arr, caravans: cavs };
        storageSet(REGISTRY_PERSIST_KEY, store);
        _lastRegistryPersistAt = now;
        return true;
      } catch (e) { return false; }
    }
    function restoreRegistry() {
      var pid = registryPid();
      var now = Date.now();
      try {
        if (pid && runtime._registryPid && runtime._registryPid !== pid) {
          runtime.mapRegistry.clear();
          runtime.caravanSavedList = [];
          if (runtime.candidatesStore) runtime.candidatesStore.caravan = [];
          runtime._caravanListComputedPid = null;
          runtime._caravanSavedLoaded = false;
          runtime._caravanRestoreDirty = true;
          runtime.caravanListVerifiedAt = 0;
          runtime.caravanListCount = 0;
          runtime.caravanListParsedAt = 0;
          runtime.caravanInvalidIds = {};
        }
        if (pid) runtime._registryPid = pid;
      } catch (e0) { warnSwallowed('22-map-sampler/restoreRegistry', e0); }
      if (!pid) return 0;
      var kept = 0;
      try {
        var raw = storageGet(REGISTRY_PERSIST_KEY, null);
        if (!raw || typeof raw !== 'object') return 0;
        var entry = raw[pid];
        if (!entry || typeof entry !== 'object') return 0;
        if (!runtime._caravanSavedLoaded) {
          runtime._caravanSavedLoaded = true;
          runtime.caravanSavedList = Array.isArray(entry.caravans) ? entry.caravans.filter(function (c) { return c && typeof c === 'object'; }).slice(0, 60) : [];
          if (runtime.caravanSavedList.length > 0) runtime._caravanRestoreDirty = true;
        }
        if (!Array.isArray(entry.entries)) return 0;
        entry.entries.forEach(function (v) {
          try {
            if (!v || !v.key || runtime.mapRegistry.has(String(v.key))) return;
            if (v.type !== 'caravan' && now - (v.lastSeen || 0) > 1800000) return;
            runtime.mapRegistry.set(String(v.key), v);
            if (v.type === 'caravan') runtime._caravanRestoreDirty = true;
            kept++;
          } catch (e1) { warnSwallowed('22-map-sampler/restoreRegistry', e1); }
        });
      } catch (e2) { kept = 0; }
      return kept;
    }
    function start() {
      if (runtime.samplerInstalled) {
        try { var _rest0 = restoreRegistry(); if (_rest0 > 0) Logger.info('map/install', 'sampler restored', { restored: _rest0, total: runtime.mapRegistry.size }); } catch (eR0) { }
        return;
      }
      runtime.samplerInstalled = true;
      var _restored = 0;
      try { _restored = restoreRegistry(); } catch (eRest) { _restored = 0; }
      if (_restored > 0 || runtime._caravanRestoreDirty) {
        runtime._caravanRestoreDirty = false;
        try { if (typeof PanelQueries !== 'undefined' && PanelQueries && typeof PanelQueries.computeCaravanTop5 === 'function') PanelQueries.computeCaravanTop5(true); } catch (eCarR) { warnSwallowed('22-map-sampler/start', eCarR); }
      }
      attachActivityListeners();
      attachEventSubscriptions();
      runtime.samplerTimer = Scheduler.add({
        id: 'map.sampler', level: 'L', scenario: 'session', intervalMs: Math.max(5000, MAP_SCAN_MS),
        run: function () {
        if (!runtime.searchSession) return;
        if (document.hidden || runtime.locked) return;
        var _smP = (typeof activeProfile === 'function') ? activeProfile() : null;
        var _smMaster = (_smP && typeof _smP.masterEnabled === 'boolean') ? _smP.masterEnabled : (runtime.config && runtime.config.masterEnabled);
        if (!runtime.config || !_smMaster) return;
        var dirty = !!runtime.mapDirty;
        if (dirty) { runtime.mapDirty = false; }
        var idle = Date.now() - (runtime.lastCanvasActivity || 0);
        if (!dirty && idle > MAP_ACTIVE_MS) return;
        if (dirty) {
          var _reason = runtime.mapDirtyReason;
          Logger.verbose('map/sample', 'dirty event scan', { dirtyReason: _reason, events: _eventSubState.subscribed.slice() });
        }
        scanOnce();
        }
      });
      Logger.debug('map/install', 'map sampler started', { eventVia: _eventSubState.via, subscribed: _eventSubState.subscribed.slice(), failed: _eventSubState.failed.slice(), restored: _restored });
    }

    function stop() {
      try { persistRegistry(true); } catch (ePst3) { }
      if (!runtime.samplerInstalled) return;
      if (runtime.samplerTimer !== null) {
        try { Scheduler.remove('map.sampler'); } catch (eRm) { }
        runtime.samplerTimer = null;
      }
      runtime.samplerInstalled = false;
      Logger.debug('map/uninstall', 'map sampler stopped', {});
    }

    function sampleHash() {
      var parts = [];
      try {
        runtime.mapRegistry.forEach(function (v, k) {
          parts.push(String(k) + ':' + String(v.lastSeen || 0) + ':' + String((v.labels || [])[0] || '') + ':' + String(v.mapX === null || v.mapX === undefined ? '' : v.mapX) + ',' + String(v.mapY === null || v.mapY === undefined ? '' : v.mapY));
        });
      } catch (e) { warnSwallowed('22-map-sampler/sampleHash', e); }
      parts.sort();
      var str = parts.join('|');
      var h = 0;
      for (var i = 0; i < str.length; i++) { h = ((h << 5) - h + str.charCodeAt(i)) | 0; }
      return h + ':' + parts.length;
    }

    return {
      start: start,
      stop: stop,
      scanOnce: scanOnce,
      _sampleHash: sampleHash,
      _caravanStructuredOf: caravanStructuredOf,
      _collectLabels: collectLabels,
      _registry: function () { return runtime.mapRegistry; },
      _persistRegistry: persistRegistry,
      _restoreRegistry: restoreRegistry,
      _markDirty: markDirty,
      // 会话停止时要摘掉地图变更 tick：这个 helper 在 MapSampler 闭包里，供 53-session-launch-sweep 调用。
      _clearMapChangeTickTimerTop: clearMapChangeTickTimerTop,
      _caravanEventRefresh: caravanEventRefresh,
      _eventState: function () { return _eventSubState; }
    };
  })();

  function topNumOf(v) {
    if (v === null || v === undefined) return null;
    try {
      var vv = (typeof v === 'object' || typeof v === 'function') && typeof v.valueOf === 'function' ? v.valueOf() : v;
      var n = Number(vv);
      return isFinite(n) ? n : null;
    } catch (e) { return null; }
  }

