  // 网络延时只读采样（纯展示，不参与任何业务判定）。字段与阈值见 docs/net-latency-spec.md。
  var NetLatency = (function () {
    function numOf(v) {
      if (v === null || v === undefined) return null;
      var n = Number(v);
      return (isFinite(n)) ? n : null;
    }
    // 每日零点对照（SC-08 / AC-14）：local = 下一次本地零点（UTC+8 固定），server = CommonData.crossTime。
    // 只读；仅 crossTime 首次读到或与上次采样值不同才调用 record（采样状态存 runtime 内存字段，不落盘）。
    // CommonData 单例由本函数独立解析（与 read() 的既有取值链分开，不参与 read() 的输出与判据），
    // 命中路径串进 extra.source（SC-07：不留空串、不带前导点）。
    function dayZeroCdOf(cc, win) {
      var cd = (cc && cc.CommonData) ? (cc.CommonData.instance || cc.CommonData.Instance || cc.CommonData) : null;
      if (cd) return { cd: cd, via: 'cc.CommonData.instance' };
      try {
        var expCd = sysExportOfTop(win, 'CommonData', protoPathHintsOf('CommonData'));
        cd = expCd ? (expCd.instance || expCd.Instance || expCd) : null;
        if (cd) return { cd: cd, via: 'export.CommonData.instance' };
      } catch (eDz1) { warnSwallowed('16-net-latency/dayZeroCdOf', eDz1); }
      var holders = ['S', 'SeasonMgr', 'MsgMgr'];
      for (var hi = 0; hi < holders.length; hi++) {
        try {
          var exH = sysExportOfTop(win, holders[hi], protoPathHintsOf(holders[hi]));
          var insH = exH ? (exH.Instance || exH.instance || exH._instance || exH) : null;
          if (insH && safeFieldOf(insH, 'crossTime') !== undefined) return { cd: insH, via: 'export.' + holders[hi] + '.instance' };
        } catch (eH) { warnSwallowed('16-net-latency/dayZeroCdOf', eH); }
      }
      return { cd: null, via: '' };
    }
    function dayZeroCompare(cd, cdVia, nowMs) {
      if (!cd) return;
      var n = numOf(safeFieldOf(cd, 'crossTime'));
      if (n === null || n <= 0) return;
      var crossMs = (n < 1e11) ? Math.round(n * 1000) : Math.round(n);
      var last = runtime.dayZeroSample;
      if (last && last.crossTime === crossMs) return;
      runtime.dayZeroSample = { crossTime: crossMs, at: nowMs };
      var local = Math.floor((nowMs + 8 * 3600 * 1000) / 86400000 + 1) * 86400000 - 8 * 3600 * 1000;
      ServerCompare.record('day-zero', 'day zero', local, crossMs, {
        tol: 1, throttleMs: 60000,
        localVia: 'localDateKey+8(nextZero)', serverVia: 'CommonData.crossTime',
        extra: { nowMs: nowMs, source: cdVia + '.crossTime' }
      });
    }
    function read(nowOpt) {
      var now = (typeof nowOpt === 'number' && isFinite(nowOpt)) ? nowOpt : Date.now();
      var out = {
        rttAvgMs: null, samples: null, oneWayMs: null, offsetUncMs: null,
        serverTimeAgeMs: null, confidence: 'unknown', via: 'none', error: ''
      };
      var vias = [];
      var win = null;
      try { win = logicWinOf(); } catch (e0) { win = null; }
      var cc = (win && win.cc) ? win.cc : null;
      var msgMgr = null;
      try {
        if (cc && cc.MsgMgr) msgMgr = cc.MsgMgr.Instance || cc.MsgMgr.instance || cc.MsgMgr;
        if (!msgMgr && cc && cc.msg_mgr) msgMgr = cc.msg_mgr;
      } catch (e1) { msgMgr = null; }
      if (!msgMgr) {
        try { msgMgr = sysExportOfTop(win, 'MsgMgr', protoPathHintsOf('MsgMgr')); } catch (e2) { msgMgr = null; }
      }
      try {
        if (msgMgr && typeof msgMgr.getAvgNetRtt === 'function') {
          var avg = numOf(msgMgr.getAvgNetRtt());
          // 空窗口哨兵 -1、NaN、字符串一律算未知。
          if (avg !== null && avg >= 0) { out.rttAvgMs = avg; vias.push('cc.MsgMgr.instance.getAvgNetRtt'); }
          var arr = msgMgr.netRttWindow;
          // 分母用游戏的窗口上限（规格 §1 写明长度 10），不随当前样本数缩小。
          if (arr && typeof arr.length === 'number') {
            out.samples = arr.length;
            var capMax = numOf(msgMgr.netRttWindowMax) || numOf(msgMgr.NET_RTT_WINDOW) || numOf(msgMgr.rttWindowSize);
            out.sampleMax = (capMax !== null && capMax > 0) ? capMax : 10;
          }
        }
      } catch (eRtt) {
        out.error = 'error:getAvgNetRtt';
        vias.push(out.error);
      }
      if (out.rttAvgMs !== null) {
        out.oneWayMs = out.rttAvgMs / 2;
        out.offsetUncMs = out.rttAvgMs / 2;
      }
      try {
        var cd = (cc && cc.CommonData) ? (cc.CommonData.instance || cc.CommonData.Instance || cc.CommonData) : null;
        if (!cd) { var expCd = sysExportOfTop(win, 'CommonData', protoPathHintsOf('CommonData')); cd = expCd ? (expCd.instance || expCd.Instance || expCd) : null; }
        if (!cd) {
          // 回退：S.Instance / SeasonMgr 等持有 serverCurrTime 的单例（与 40-mobcamp-core 同口径）。
          var holders = ['S', 'SeasonMgr', 'MsgMgr'];
          for (var hi = 0; hi < holders.length && !cd; hi++) {
            try {
              var exH = sysExportOfTop(win, holders[hi], protoPathHintsOf(holders[hi]));
              var insH = exH ? (exH.Instance || exH.instance || exH._instance || exH) : null;
              if (insH && safeFieldOf(insH, 'serverCurrTime') !== undefined) cd = insH;
            } catch (eH) { warnSwallowed('16-net-latency/read', eH); }
          }
        }
        if (cd) {
          // 官方 common_data.ts 只有 getter：revHeartOffsetTime = dateNow - safeLastRevHeartBeatTime
          // （未收到过心跳返回 0）、c2sMsgOffsetTime = (lastRev - lastSend)/2（半程）、serverTimestamp（登录写入）；
          // 实例上没有 lastRevHeartBeatTime 字段 —— 旧代码读它做门禁 → 「服务器时刻」永远「暂无」。
          var revOff = numOf(safeFieldOf(cd, 'revHeartOffsetTime'));
          var srvTs = numOf(safeFieldOf(cd, 'serverTimestamp'));
          if (revOff != null && revOff >= 0 && srvTs > 0) {
            out.serverTimeAgeMs = revOff;
            vias.push('CommonData.revHeartOffsetTime');
          }
          // MsgMgr RTT 窗口读不到时回退官方半程偏移（c2sMsgOffsetTime，往返 = 2×半程）。
          if (out.rttAvgMs === null) {
            var c2s = numOf(safeFieldOf(cd, 'c2sMsgOffsetTime'));
            if (c2s > 0) {
              out.oneWayMs = out.offsetUncMs = c2s;
              out.rttAvgMs = Math.round(c2s * 2);
              vias.push('CommonData.c2sMsgOffsetTime');
            }
          }
        }
      } catch (eCd) { warnSwallowed('16-net-latency/read', eCd); }
      try {
        var dz = dayZeroCdOf(cc, win);
        dayZeroCompare(dz.cd, dz.via, now);
      } catch (eDz) { warnSwallowed('16-net-latency/read', eDz); }
      out.via = vias.length > 0 ? vias.join(' + ') : 'none';
      out.confidence = confidenceOf(out);
      return out;
    }
    function confidenceOf(s) {
      var v = s || {};
      if (v.rttAvgMs === null || v.rttAvgMs === undefined || v.samples === null || v.samples === undefined || v.serverTimeAgeMs === null || v.serverTimeAgeMs === undefined) return 'unknown';
      if (v.samples >= 5 && v.rttAvgMs <= 150 && v.serverTimeAgeMs <= 5000) return 'high';
      if (v.samples >= 1 && v.rttAvgMs <= 400 && v.serverTimeAgeMs <= 15000) return 'medium';
      return 'low';
    }
    var CONF_TEXT = { high: '高', medium: '中', low: '低', unknown: '未知' };
    // R-21-5（AC-61）：行内容 = 4 个 [标签, 值] 对，顺序固定（延时 RTT / 单程估计 / 服务器时刻 / 数据来源）。
    // 标签不带补位空格：DOM 侧按 flex 行排版；formatRows 只在标签后补空格到 16 显示列，输出逐字节不变。
    function rowPairs(s) {
      var v = s || {};
      var rows = [];
      rows.push(['延时', (v.rttAvgMs === null || v.rttAvgMs === undefined ? '暂无' : (Math.round(v.rttAvgMs) + ' ms'))]);
      rows.push(['单程估计', (v.oneWayMs === null || v.oneWayMs === undefined ? '暂无' : ('≈ ' + Math.round(v.oneWayMs) + ' ms（± ' + Math.round(v.offsetUncMs || 0) + ' ms）'))]);
      var ageTxt = (v.serverTimeAgeMs === null || v.serverTimeAgeMs === undefined) ? '' : ('心跳 ' + (Math.round(v.serverTimeAgeMs / 100) / 10) + ' s 前');
      var uncTxt = (v.offsetUncMs === null || v.offsetUncMs === undefined) ? '' : ('± ' + Math.round(v.offsetUncMs) + ' ms');
      rows.push(['服务器时刻', (uncTxt && ageTxt) ? (uncTxt + '（' + ageTxt + '）') : (uncTxt || ageTxt || '暂无')]);
      rows.push(['数据来源', ((v.rttAvgMs !== null && v.rttAvgMs !== undefined) || (v.serverTimeAgeMs !== null && v.serverTimeAgeMs !== undefined)) ? '游戏数据' : '未获取到']);
      return rows;
    }
    // 标签补位到 16 显示列（CJK 记 2 列），只给 formatRows 的纯文本口径用。
    function padLabel(label, cols) {
      var t = String(label || '');
      var width = 0;
      for (var i = 0; i < t.length; i++) {
        var code = t.charCodeAt(i);
        width += (code >= 0x1100 && (code <= 0x115f || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3) ||
          (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe30 && code <= 0xfe6f) || (code >= 0xff00 && code <= 0xff60) ||
          (code >= 0xffe0 && code <= 0xffe6))) ? 2 : 1;
      }
      var pad = cols - width;
      return pad > 0 ? (t + new Array(pad + 1).join(' ')) : t;
    }
    function formatRows(s) {
      return rowPairs(s).map(function (pr) { return padLabel(pr[0], 16) + pr[1]; });
    }
    // 总览「当前数据」卡内的一行压缩文案：延时（± 不确定度）· 心跳年龄；读不到写「暂无」。
    function summaryText(s) {
      var v = s || {};
      var hasRtt = (v.rttAvgMs !== null && v.rttAvgMs !== undefined);
      var out = '网络延时 ' + (hasRtt ? (Math.round(v.rttAvgMs) + ' ms') : '暂无');
      if (hasRtt && v.offsetUncMs !== null && v.offsetUncMs !== undefined) out += '（± ' + Math.round(v.offsetUncMs) + ' ms）';
      if (v.serverTimeAgeMs !== null && v.serverTimeAgeMs !== undefined) out += ' · 心跳 ' + (Math.round(v.serverTimeAgeMs / 100) / 10) + ' s 前';
      return out;
    }
    return { read: read, formatRows: formatRows, rowPairs: rowPairs, summaryText: summaryText, confidenceOf: confidenceOf, CONF_TEXT: CONF_TEXT };
  })();
