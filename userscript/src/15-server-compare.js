  // 本地推算值与服务器值的对比留痕：只读，不改任何业务状态。
  // 服务器值来自回包字段（serverCurrTime / mapArmy 快照），本地值是脚本自己的推算，
  // 两者并列写进同一条日志，差异用 diff 字段直接给出。
  var ServerCompare = (function () {
    var stats = { total: 0, match: 0, mismatch: 0, unknown: 0, byKind: {}, last: null };
    // 按 kind 的节流时刻表（内存，与 stats 同生命周期；reset 一并清空；不落盘）。
    var throttleAt = {};
    // 每 kind 最近一次失配（落盘，见 §9.2）。与 stats.byKind 分开存，summary() 输出逐字段不变。
    var lastMismatchByKind = {};
    var _loaded = false;
    var _persistAt = 0;

    function numOf(v) {
      if (v === null || v === undefined) return null;
      if (typeof v === 'number') return isFinite(v) ? v : null;
      var n = Number(v);
      return isFinite(n) ? n : null;
    }

    function finiteNumOf(v) {
      return (typeof v === 'number' && isFinite(v)) ? v : null;
    }

    function countOf(v) {
      var n = finiteNumOf(v);
      return n === null ? 0 : Math.max(0, Math.floor(n));
    }

    // opt.throttleMs（正有限数）窗口内的同 kind 调用直接跳过：不比对、不计数、不写日志、不动 last。
    // 窗口外放行并刷新时刻；不同 kind 各自一格；未传 / 非正数 / 非数值不节流。
    function throttled(kind, opt) {
      var gap = (opt && typeof opt.throttleMs === 'number') ? opt.throttleMs : null;
      if (gap === null || !isFinite(gap) || gap <= 0) return false;
      var now = Date.now();
      var last = hasOwnOf(throttleAt, kind) ? throttleAt[kind] : null;
      if (last !== null && (now - last) < gap) return true;
      throttleAt[kind] = now;
      return false;
    }

    // 两侧都有值才判对错；任一侧缺失记为 unknown，不当成相等。
    function compare(local, server, tol) {
      var l = numOf(local);
      var s = numOf(server);
      var t = (typeof tol === 'number' && tol >= 0) ? tol : 0;
      if (l === null || s === null) return { state: 'unknown', diff: null, absDiff: null, local: l, server: s, tol: t };
      var diff = l - s;
      var absDiff = Math.abs(diff);
      return { state: absDiff <= t ? 'match' : 'mismatch', diff: diff, absDiff: absDiff, local: l, server: s, tol: t };
    }

    // ---- 持久化（§9.2 / §9.3）：只落每 kind 三项计数与最近失配 ----

    // 落盘值：v 1 / at / byKind 三键。lastMismatch.label 已按 COMPARE_STORE_LABEL_MAX 截断。
    function storeOf(byKindMap, at) {
      return { v: 1, at: at, byKind: byKindMap };
    }

    // 逐字段归一化：非对象 / v !== 1 / byKind 非对象 → 整份丢弃；kind 键截断到 40 并合并重名；
    // 计数取非负整数；lastMismatch 任一必需字段不合法则整条丢弃（该 kind 计数保留）。
    function normalizeStore(raw) {
      var out = { byKind: {}, droppedKinds: 0, droppedMismatch: 0 };
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
      if (raw.v !== 1) return out;
      var bk = raw.byKind;
      if (!bk || typeof bk !== 'object' || Array.isArray(bk)) return out;
      var keys = Object.keys(bk);
      for (var i = 0; i < keys.length; i++) {
        var rawKey = keys[i];
        var src = bk[rawKey];
        if (typeof rawKey !== 'string' || rawKey === '') { out.droppedKinds++; continue; }
        if (!src || typeof src !== 'object' || Array.isArray(src)) { out.droppedKinds++; continue; }
        var k = rawKey.length > COMPARE_STORE_KIND_MAX ? rawKey.slice(0, COMPARE_STORE_KIND_MAX) : rawKey;
        var dst = out.byKind[k];
        if (!dst) { dst = out.byKind[k] = { match: 0, mismatch: 0, unknown: 0, lastMismatch: null }; }
        dst.match += countOf(src.match);
        dst.mismatch += countOf(src.mismatch);
        dst.unknown += countOf(src.unknown);
        var lm = src.lastMismatch;
        if (lm !== undefined && lm !== null) {
          var norm = normalizeMismatch(lm);
          if (norm === null) out.droppedMismatch++;
          else if (dst.lastMismatch === null || norm.at > dst.lastMismatch.at) dst.lastMismatch = norm;
        }
      }
      return out;
    }

    function normalizeMismatch(lm) {
      if (!lm || typeof lm !== 'object' || Array.isArray(lm)) return null;
      var at = finiteNumOf(lm.at);
      var local = finiteNumOf(lm.local);
      var server = finiteNumOf(lm.server);
      var diff = finiteNumOf(lm.diff);
      var tol = finiteNumOf(lm.tol);
      if (at === null || at < 0 || local === null || server === null || diff === null || tol === null) return null;
      var label = (typeof lm.label === 'string') ? lm.label : '';
      if (label.length > COMPARE_STORE_LABEL_MAX) label = label.slice(0, COMPARE_STORE_LABEL_MAX);
      return { at: at, label: label, local: local, server: server, diff: diff, tol: tol };
    }

    // kind 排序口径：total 降序 → mismatch 降序 → kind 名升序。
    function kindOrderOf(byKindMap) {
      return Object.keys(byKindMap).sort(function (a, b) {
        var sa = byKindMap[a], sb = byKindMap[b];
        var ta = countOf(sa.match) + countOf(sa.mismatch) + countOf(sa.unknown);
        var tb = countOf(sb.match) + countOf(sb.mismatch) + countOf(sb.unknown);
        if (ta !== tb) return tb - ta;
        var ma = countOf(sa.mismatch), mb = countOf(sb.mismatch);
        if (ma !== mb) return mb - ma;
        return a < b ? -1 : (a > b ? 1 : 0);
      });
    }

    // 三阶段裁剪（§9.3）：① 只留排序前 24 个；② label 截到 24 字符；③ 从排序末位整条移除。
    // 返回裁剪后的新 byKind 对象（不改入参）；裁剪不写日志。
    function cropStore(byKindMap, at) {
      var kept = kindOrderOf(byKindMap).slice(0, COMPARE_KIND_MAX);
      var staged = [{}, {}];
      for (var i = 0; i < kept.length; i++) {
        var src = byKindMap[kept[i]];
        var base = { match: countOf(src.match), mismatch: countOf(src.mismatch), unknown: countOf(src.unknown) };
        staged[0][kept[i]] = withMismatch(base, src.lastMismatch, COMPARE_STORE_LABEL_MAX);
        staged[1][kept[i]] = withMismatch(base, src.lastMismatch, 24);
      }
      if (JSON.stringify(storeOf(staged[0], at)).length <= COMPARE_PERSIST_MAX_CHARS) return staged[0];
      var trimmed = staged[1];
      if (JSON.stringify(storeOf(trimmed, at)).length <= COMPARE_PERSIST_MAX_CHARS) return trimmed;
      var names = kindOrderOf(trimmed);
      while (names.length > 0 && JSON.stringify(storeOf(trimmed, at)).length > COMPARE_PERSIST_MAX_CHARS) {
        delete trimmed[names.pop()];
      }
      return trimmed;
    }

    function withMismatch(base, lm, labelMax) {
      var entry = { match: base.match, mismatch: base.mismatch, unknown: base.unknown };
      if (lm) {
        entry.lastMismatch = {
          at: lm.at, label: String(lm.label || '').slice(0, labelMax),
          local: lm.local, server: lm.server, diff: lm.diff, tol: lm.tol
        };
      }
      return entry;
    }

    // 内存 → 落盘形状（kind 名截 40、label 截 48，重名合并计数）。
    function snapshotByKind() {
      var out = {};
      var keys = Object.keys(stats.byKind);
      for (var i = 0; i < keys.length; i++) {
        var rawKey = keys[i];
        var k = rawKey.length > COMPARE_STORE_KIND_MAX ? rawKey.slice(0, COMPARE_STORE_KIND_MAX) : rawKey;
        var s = stats.byKind[rawKey];
        var dst = out[k];
        if (!dst) { dst = out[k] = { match: 0, mismatch: 0, unknown: 0 }; }
        dst.match += countOf(s.match);
        dst.mismatch += countOf(s.mismatch);
        dst.unknown += countOf(s.unknown);
        var lm = lastMismatchByKind[rawKey];
        if (lm) {
          var label = String(lm.label || '').slice(0, COMPARE_STORE_LABEL_MAX);
          if (!dst.lastMismatch || lm.at > dst.lastMismatch.at) {
            dst.lastMismatch = { at: lm.at, label: label, local: lm.local, server: lm.server, diff: lm.diff, tol: lm.tol };
          }
        }
      }
      return out;
    }

    // 懒加载：只在首次 record / summary / view / reset 时真正读一次 storage（脚本初始化阶段不读）。
    function ensureLoaded() {
      if (_loaded) return;
      _loaded = true;
      try { loadStore(); } catch (e) { warnSwallowed('15-server-compare/ensureLoaded', e); }
    }

    function loadStore() {
      var norm = normalizeStore(storageGet(COMPARE_STATS_KEY, null));
      var srcKeys = Object.keys(norm.byKind);
      var cropped = cropStore(norm.byKind, Date.now());
      var keptKeys = Object.keys(cropped);
      var droppedMismatch = norm.droppedMismatch;
      for (var d = 0; d < srcKeys.length; d++) {
        var srcEntry = norm.byKind[srcKeys[d]];
        if (srcEntry && srcEntry.lastMismatch && !cropped[srcKeys[d]]) droppedMismatch++;
      }
      var droppedKinds = norm.droppedKinds + (srcKeys.length - keptKeys.length);
      for (var i = 0; i < keptKeys.length; i++) {
        var key = keptKeys[i];
        var e = cropped[key];
        var m = countOf(e.match), x = countOf(e.mismatch), u = countOf(e.unknown);
        stats.byKind[key] = { total: m + x + u, match: m, mismatch: x, unknown: u };
        stats.total += m + x + u;
        stats.match += m;
        stats.mismatch += x;
        stats.unknown += u;
        if (e.lastMismatch) lastMismatchByKind[key] = e.lastMismatch;
      }
      if (droppedKinds > 0 || droppedMismatch > 0) {
        Logger.debug('compare/store', 'compare stats load', {
          keptKinds: keptKeys.length, droppedKinds: droppedKinds, droppedMismatch: droppedMismatch
        });
      }
    }

    // 写盘只在两处被调用：record() 的成功路径（30s 节流）与 reset()（不受节流）。
    function persistAt(t) {
      var at = (typeof t === 'number' && isFinite(t)) ? t : Date.now();
      _persistAt = at;
      storageSet(COMPARE_STATS_KEY, storeOf(cropStore(snapshotByKind(), at), at));
    }

    function persistTick() {
      var now = Date.now();
      if (_persistAt && (now - _persistAt) < COMPARE_PERSIST_GAP_MS) return;
      persistAt(now);
    }

    function record(kind, label, local, server, opt) {
      ensureLoaded();
      var o = opt || {};
      if (throttled(kind, o)) return null;
      var cmp = compare(local, server, o.tol);
      stats.total++;
      if (cmp.state === 'match') stats.match++;
      else if (cmp.state === 'mismatch') stats.mismatch++;
      else stats.unknown++;
      stats.byKind[kind] = stats.byKind[kind] || { total: 0, match: 0, mismatch: 0, unknown: 0 };
      stats.byKind[kind].total++;
      stats.byKind[kind][cmp.state]++;
      var at = Date.now();
      var labelText = String(label || '');
      if (cmp.state === 'mismatch') {
        lastMismatchByKind[String(kind)] = {
          at: at, label: labelText.slice(0, COMPARE_STORE_LABEL_MAX),
          local: cmp.local, server: cmp.server, diff: cmp.diff, tol: cmp.tol
        };
      }
      var fields = {
        kind: kind, label: labelText,
        local: cmp.local, server: cmp.server,
        diff: cmp.diff, absDiff: cmp.absDiff, tol: cmp.tol, state: cmp.state,
        localVia: o.localVia || '', serverVia: o.serverVia || ''
      };
      if (o.extra && typeof o.extra === 'object') {
        Object.keys(o.extra).forEach(function (k) { fields[String(k)] = o.extra[k]; });
      }
      stats.last = { at: at, kind: kind, label: labelText, state: cmp.state, absDiff: cmp.absDiff };
      var tag = 'compare/' + String(kind || 'misc');
      if (cmp.state === 'mismatch') Logger.warn(tag, 'local vs server mismatch', fields);
      else Logger.debug(tag, 'local vs server compare', fields);
      persistTick();
      return fields;
    }

    function summary() {
      ensureLoaded();
      return {
        total: stats.total, match: stats.match, mismatch: stats.mismatch, unknown: stats.unknown,
        byKind: JSON.parse(JSON.stringify(stats.byKind)),
        last: stats.last ? { at: stats.last.at, kind: stats.last.kind, label: stats.last.label, state: stats.last.state, absDiff: stats.last.absDiff } : null
      };
    }

    // 展示数据契约（§9.5）：纯读内存，除首次 ensureLoaded() 外不碰 storage。
    function view() {
      ensureLoaded();
      var byKind = {};
      var top = null;
      var kinds = Object.keys(stats.byKind).sort();
      for (var i = 0; i < kinds.length; i++) {
        var k = kinds[i];
        var s = stats.byKind[k];
        var lm = lastMismatchByKind[k];
        var out = null;
        if (lm) {
          out = { at: lm.at, kind: k, label: lm.label, local: lm.local, server: lm.server, diff: lm.diff, tol: lm.tol };
          if (top === null || out.at > top.at) top = out;
        }
        byKind[k] = { total: s.total, match: s.match, mismatch: s.mismatch, unknown: s.unknown, lastMismatch: out };
      }
      return {
        total: stats.total, match: stats.match, mismatch: stats.mismatch, unknown: stats.unknown,
        byKind: byKind,
        last: stats.last ? { at: stats.last.at, kind: stats.last.kind, label: stats.last.label, state: stats.last.state, absDiff: stats.last.absDiff } : null,
        lastMismatch: top
      };
    }

    // 清空统计的唯一入口：清内存与节流表后立即写空记录（不受 30s 节流约束，键保留不删）。
    function reset() {
      ensureLoaded();
      stats = { total: 0, match: 0, mismatch: 0, unknown: 0, byKind: {}, last: null };
      throttleAt = {};
      lastMismatchByKind = {};
      persistAt(Date.now());
    }

    return { record: record, compare: compare, summary: summary, reset: reset, view: view };
  })();
