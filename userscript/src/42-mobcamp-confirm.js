    // 出征确认（含批量）—— 发送前状态快照、集结自加入快照、状态确认判定、确认轮询。
    // 从 43-mobcamp-attack.js 分出，保持单片段 ≤ 2000 行；同一 IIFE 闭包内，函数声明照旧全局可见。
    function mobConfirmPreSendOf(kind, picked, team) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var out = {
        at: Date.now(), kind: k,
        queueUsed: null, queueLimit: null, queueVia: '',
        heroStates: {}, heroIdleCount: null, heroVia: '',
        preArmyHeroHits: null, armyHeroVia: '',
        preMassCount: null, preMassSelfJoin: null, preMassKeys: null, massVia: '',
        lastSetOutTime: null, serverCurrTime: null
      };
      try {
        var q = mobArmyQueueOf();
        out.queueUsed = q.used; out.queueLimit = q.limit; out.queueVia = q.via || '';
      } catch (e0) { warnSwallowed('42-mobcamp-confirm/mobConfirmPreSendOf', e0); }
      try {
        var hids = (picked && picked.heroIds) ? picked.heroIds.slice() : [];
        var idx = mobHeroIndexOf();
        var idle = 0, known = 0;
        hids.forEach(function (hid) {
          var hv = mobHeroOf(idx, hid);
          out.heroVia = out.heroVia || (hv.via || '');
          if (!hv.hero) { out.heroStates[String(hid)] = null; return; }
          var hs = topNumOf(safeFieldOf(hv.hero, 'heroStates'));
          out.heroStates[String(hid)] = hs;
          if (hs === null) return;
          known++;
          if (hs === 0) idle++;
        });
        out.heroIdleCount = known > 0 ? idle : null;
        var ah = mobArmyHeroHitsOf(hids);
        if (ah && ah.checked) { out.preArmyHeroHits = ah.hits; out.armyHeroVia = ah.via || ''; }
      } catch (e1) { warnSwallowed('42-mobcamp-confirm/mobConfirmPreSendOf', e1); }
      try {
        var snap = mobMassSnapshotOf();
        out.preMassCount = snap.count;
        out.preMassSelfJoin = snap.selfJoinCount;
        out.preMassKeys = snap.keys;
        out.massVia = snap.via || '';
      } catch (e2) { warnSwallowed('42-mobcamp-confirm/mobConfirmPreSendOf', e2); }
      return out;
    }

    function mobMassSnapshotOf() {
      var out = { count: 0, selfJoinCount: 0, keys: {}, entries: [], via: 'none', proxy: false };
      var proxy = null;
      try {
        var names = ['AllianceWarProxy', 'alliance_war_proxy'];
        for (var i = 0; i < names.length && !proxy; i++) {
          try {
            var cc = antiqueCc();
            if (cc && cc[names[i]]) {
              var cv = cc[names[i]];
              proxy = cv.Instance || cv.instance || cv._instance || (cv.massDatas !== undefined ? cv : null);
            }
          } catch (e0) { warnSwallowed('42-mobcamp-confirm/mobMassSnapshotOf', e0); }
          if (proxy) { out.via = 'cc.' + names[i]; break; }
          try {
            var exp = antiqueExportOf(names[i], protoPathHintsOf(names[i]));
            if (exp && exp.found && exp.value) {
              var ev = exp.value;
              proxy = ev.Instance || ev.instance || ev._instance || ev.Ins || (ev.massDatas !== undefined ? ev : null);
              if (proxy) { out.via = 'export.' + names[i]; break; }
            }
          } catch (e1) { warnSwallowed('42-mobcamp-confirm/mobMassSnapshotOf', e1); }
        }
      } catch (e2) { warnSwallowed('42-mobcamp-confirm/mobMassSnapshotOf', e2); }
      if (!proxy) return out;
      out.proxy = true;
      var list = null;
      try { list = Array.isArray(proxy.massDatas) ? proxy.massDatas : null; } catch (e3) { list = null; }
      if (!list) { out.via += '.no-massDatas'; return out; }
      var cap = Math.min(list.length, 500);
      for (var li = 0; li < cap; li++) {
        var md = list[li];
        if (!md || typeof md !== 'object') continue;
        out.count++;
        var uidRaw = safeFieldOf(md, 'uid');
        var uidS = '';
        try { uidS = (uidRaw === null || uidRaw === undefined) ? '' : String(typeof uidRaw.valueOf === 'function' ? uidRaw.valueOf() : uidRaw); } catch (e4) { uidS = ''; }
        var typeV = topNumOf(safeFieldOf(md, 'type'));
        var stateV = topNumOf(safeFieldOf(md, 'state'));
        var key = uidS + '|' + (typeV === null ? '' : typeV) + '|' + (stateV === null ? '' : stateV);
        out.keys[key] = true;
        var selfJoin = safeFieldOf(md, 'selfJoin') === true;
        if (selfJoin) out.selfJoinCount++;
        var ri = safeFieldOf(md, 'rallyInfo');
        var attacker = ri ? safeFieldOf(ri, 'attacker') : null;
        var defender = ri ? safeFieldOf(ri, 'defender') : null;
        out.entries.push({
          key: key, uidS: uidS, selfJoin: selfJoin,
          armyType: topNumOf(safeFieldOf(md, 'armyType')),
          nodeType: topNumOf(safeFieldOf(md, 'nodeType')),
          atkNodeType: topNumOf(safeFieldOf(md, 'atkNodeType')),
          attackerX: attacker ? topNumOf(safeFieldOf(attacker, 'x')) : null,
          attackerY: attacker ? topNumOf(safeFieldOf(attacker, 'y')) : null,
          defenderX: defender ? topNumOf(safeFieldOf(defender, 'x')) : null,
          defenderY: defender ? topNumOf(safeFieldOf(defender, 'y')) : null
        });
      }
      return out;
    }

    function mobConfirmCheckOf(kind, conf) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var out = { confirmed: false, via: '', detail: {}, queueUsedNow: null };
      var wantSent = topNumOf(conf.batchSent);
      if (wantSent === null || wantSent < 1) wantSent = 1;
      out.detail.batchSize = topNumOf(conf.batchSize) === null ? wantSent : topNumOf(conf.batchSize);
      out.detail.batchSent = wantSent;
      try {
        var q = mobArmyQueueOf();
        out.queueUsedNow = q.used;
        out.detail.queueUsedNow = q.used;
        out.detail.preQueueUsed = conf.preQueueUsed === undefined ? null : conf.preQueueUsed;
        out.detail.queueVia = q.via || '';
        // 批量发送后要看到队列已用数至少增加 batchSent 才算确认
        if (q.used !== null && conf.preQueueUsed !== null && conf.preQueueUsed !== undefined &&
          q.used >= (conf.preQueueUsed + wantSent)) {
          out.confirmed = true;
          out.via = 'state-confirmed:queue-used-increased';
          return out;
        }
      } catch (e0) { warnSwallowed('42-mobcamp-confirm/mobConfirmCheckOf', e0); }
      try {
        var hids = Object.keys(conf.heroStates || {});
        if (hids.length > 0) {
          var idx = mobHeroIndexOf();
          var busy = [];
          hids.forEach(function (hid) {
            var hv = mobHeroOf(idx, hid);
            if (!hv.hero) return;
            var hs = topNumOf(safeFieldOf(hv.hero, 'heroStates'));
            var pre = conf.heroStates[hid];
            if (hs === null) return;
            if (hs !== 0 && (pre === 0 || pre === null || pre === undefined)) busy.push({ hero: maskIdOf(hid), heroStates: hs, pre: pre });
          });
          out.detail.heroBusyNow = busy.slice(0, 4);
          out.detail.heroBusyCount = busy.length;
          if (busy.length > 0) {
            out.confirmed = true;
            out.via = 'state-confirmed:hero-busy';
            return out;
          }
        }
      } catch (e1) { warnSwallowed('42-mobcamp-confirm/mobConfirmCheckOf', e1); }
      if (k === 'camp') {
        try {
          var snap = mobMassSnapshotOf();
          out.detail.massCountNow = snap.count;
          out.detail.massSelfJoinNow = snap.selfJoinCount;
          var pre = conf.preMassKeys || {};
          var wantX = conf.x, wantY = conf.y;
          var amyType = conf.setoutType === undefined || conf.setoutType === null ? ATTACK_ARMY_TYPE_CAMP : conf.setoutType;
          var campAtNow = null;
          try { campAtNow = mobArmyTypeOf('camp').value; } catch (eAtNow) { campAtNow = null; }
          var typeHits = [amyType, campAtNow, ATTACK_ARMY_TYPE_CAMP];
          var hits = [];
          snap.entries.forEach(function (en) {
            if (!en || !en.selfJoin) return;
            if (pre[en.key]) return;
            var coordHit = (wantX !== null && wantX !== undefined && ((en.defenderX !== null && en.defenderX === wantX && en.defenderY === wantY) ||
              (en.attackerX !== null && en.attackerX === wantX && en.attackerY === wantY)));
            var typeHit = (en.armyType !== null && typeHits.indexOf(en.armyType) !== -1);
            if (coordHit || typeHit) hits.push({ key: en.key, uid: maskIdOf(en.uidS), coordHit: coordHit, typeHit: typeHit, armyType: en.armyType, nodeType: en.nodeType });
          });
          out.detail.massHits = hits.slice(0, 4);
          if (hits.length > 0) {
            out.confirmed = true;
            out.via = 'state-confirmed:mass-selfjoin';
            return out;
          }
        } catch (e2) { warnSwallowed('42-mobcamp-confirm/mobConfirmCheckOf', e2); }
      }
      try {
        var hids2 = Object.keys(conf.heroStates || {});
        if (hids2.length > 0) {
          var ah = mobArmyHeroHitsOf(hids2);
          if (ah && ah.checked) {
            out.detail.armyHeroHitsNow = ah.hits;
            out.detail.armyHeroHitsPre = conf.preArmyHeroHits;
            if (conf.preArmyHeroHits !== null && conf.preArmyHeroHits !== undefined && ah.hits > conf.preArmyHeroHits) {
              out.confirmed = true;
              out.via = 'state-confirmed:army-hero-added';
              return out;
            }
          }
        }
      } catch (e3) { warnSwallowed('42-mobcamp-confirm/mobConfirmCheckOf', e3); }
      out.via = 'no-state-change';
      return out;
    }

    function attackConfirmTick(kind, seq) {
      var k = (kind === 'camp') ? 'camp' : 'mob';
      var rt = attackRt[k];
      rt.confirmTimer = null;
      if (!rt.attacking || !rt.confirm || rt.pending === null) return;
      if (rt.pending.seq !== seq) return;
      var conf = rt.confirm;
      var now = Date.now();
      conf.polls = (conf.polls || 0) + 1;
      var chk = null;
      try { chk = mobConfirmCheckOf(k, conf); } catch (e0) { chk = null; }
      if (chk && chk.confirmed) {
        settleAttack(k, true, {
          via: chk.via, detail: chk.detail, polls: conf.polls,
          queueUsedNow: chk.queueUsedNow
        });
        return;
      }
      var elapsed = now - (conf.sentAt || now);
      if (elapsed >= ATTACK_CONFIRM_TIMEOUT_MS) {
        settleAttack(k, false, {
          via: 'no-state-change', error: 'no-state-change', polls: conf.polls,
          queueUsedNow: chk ? chk.queueUsedNow : null, detail: chk ? chk.detail : null
        });
        return;
      }
      rt.confirmTimer = Scheduler.after({
        id: 'mobcamp.attack-confirm:' + k, level: 'H', scenario: 'mobcamp', delayMs: ATTACK_CONFIRM_POLL_MS,
        run: function () { try { attackConfirmTick(k, seq); } catch (e1) { } }
      });
    }

