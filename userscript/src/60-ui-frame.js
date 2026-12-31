  var UiPanel = (function () {
    var root = null;
    var fab = null;
    var fabBadge = null;
    var bodyEl = null;
    var scrollWrapEl = null;
    var open = false;
    var currentTab = 'candidates';

    var TW = {
      btnP: 'px-3 py-1.5 text-[13px] font-semibold leading-[1.4] rounded-lg border border-sky-600 bg-sky-700 text-sky-50 whitespace-nowrap cursor-pointer transition-colors hover:bg-sky-600 disabled:opacity-50 disabled:cursor-not-allowed',
      btn: 'px-3 py-1.5 text-[13px] leading-[1.4] rounded-lg border border-slate-700 bg-slate-800 text-slate-100 whitespace-nowrap cursor-pointer transition-colors hover:bg-[#273449] active:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed',
      btnSm: 'px-2.5 py-1 text-xs leading-[1.5] rounded-md border border-slate-700 bg-slate-800 text-slate-100 whitespace-nowrap cursor-pointer transition-colors hover:bg-[#273449] active:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed sgbh-hit',
      btnD: 'px-3 py-1.5 text-[13px] font-semibold leading-[1.4] rounded-lg border border-red-900 bg-[#7f1d1d] text-red-100 whitespace-nowrap cursor-pointer transition-colors hover:bg-red-900 disabled:opacity-50 disabled:cursor-not-allowed',
      btnA: 'px-3 py-1.5 text-[13px] font-semibold leading-[1.4] rounded-lg border border-amber-700 bg-[#451a03] text-amber-100 whitespace-nowrap cursor-pointer transition-colors hover:bg-amber-900 disabled:opacity-50 disabled:cursor-not-allowed',
      inp: 'bg-slate-950 text-slate-100 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[13px] outline-none min-w-0 focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed',
      sel: 'bg-slate-950 text-slate-100 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[13px] outline-none min-w-0 focus:border-sky-400 disabled:opacity-50 disabled:cursor-not-allowed',
      // 两级卡底色：主卡 #111c2e，辅卡 #0f172a；圆角只用 12（卡）/ 8（子盒）/ 6（小件）+ 9999（圆钮）。
      card: 'rounded-xl border border-slate-800 bg-[#111c2e] p-2.5 my-2',
      subBox: 'rounded-lg border border-slate-800 bg-slate-950 p-2 my-2',
      warnBox: 'mt-2 px-2.5 py-2 rounded-lg border border-amber-700 bg-[#451a03]',
      dangerBox: 'mt-2 px-2.5 py-2 rounded-lg border border-red-900 bg-[#450a0a]',
      note: 'text-xs leading-[1.55] text-slate-500',
      meta: 'text-xs leading-[1.6] text-slate-400 break-words',
      warn: 'text-xs leading-relaxed text-amber-400',
      empty: 'rounded-lg border border-slate-800 bg-slate-950 px-2 py-1.5 text-xs leading-[1.55] text-slate-400 break-words',
      chip: 'whitespace-nowrap rounded-md border border-slate-600 px-1.5 py-px text-[11px] text-slate-400',
      chipA: 'whitespace-nowrap rounded-md border border-amber-600 px-1.5 py-px text-[11px] text-amber-400',
      sw: 'sgbh-sw',
      swRow: 'flex items-center gap-2 my-1.5 text-[13px] text-slate-200 sgbh-hit',
      chk: 'flex items-center gap-2 my-1.5 text-[13px] text-slate-200 cursor-pointer break-words sgbh-hit',
      actRow: 'flex flex-wrap gap-2 mt-1.5',
      cardT: 'm-0 mb-1.5 whitespace-nowrap text-[13px] font-bold text-slate-100',
      // 标签一律块级堆叠（独立一行、可换行、不固定 px 宽），窄屏不会被挤压成竖排。
      lab: 'block w-full mb-1 text-[13px] text-slate-400 leading-[1.5] break-words'
    };
    var FALLBACK_CSS_ID = 'sgbh-fallback-css';
    var FALLBACK_CSS_VARIANTS = { hover: ':hover', focus: ':focus', active: ':active', disabled: ':disabled' };
    var FALLBACK_CSS_UTILS = [
      ['fixed', 'position:fixed'],
      ['absolute', 'position:absolute'],
      ['relative', 'position:relative'],
      ['block', 'display:block'],
      ['inline-block', 'display:inline-block'],
      ['flex', 'display:flex'],
      ['grid', 'display:grid'],
      ['flex-1', 'flex:1 1 0%'],
      ['flex-none', 'flex:none'],
      ['flex-col', 'flex-direction:column'],
      ['flex-wrap', 'flex-wrap:wrap'],
      ['items-center', 'align-items:center'],
      ['items-baseline', 'align-items:baseline'],
      ['justify-between', 'justify-content:space-between'],
      ['overflow-hidden', 'overflow:hidden'],
      ['w-10', 'width:40px'],
      ['w-11', 'width:44px'],
      ['w-20', 'width:80px'],
      ['w-24', 'width:96px'],
      ['w-28', 'width:112px'],
      ['w-36', 'width:144px'],
      ['w-44', 'width:176px'],
      ['w-full', 'width:100%'],
      ['w-[110px]', 'width:110px'],
      ['w-[440px]', 'width:440px'],
      ['h-10', 'height:40px'],
      ['h-[72vh]', 'height:72vh'],
      ['max-w-[94vw]', 'max-width:94vw'],
      ['min-w-0', 'min-width:0px'],
      ['right-4', 'right:16px'],
      ['bottom-4', 'bottom:16px'],
      ['bottom-14', 'bottom:56px'],
      ['z-[2147483647]', 'z-index:2147483647'],
      ['p-0', 'padding:0px'],
      ['p-2', 'padding:8px'],
      ['p-2.5', 'padding:10px'],
      ['px-1', 'padding-left:4px;padding-right:4px'],
      ['px-1.5', 'padding-left:6px;padding-right:6px'],
      ['px-2', 'padding-left:8px;padding-right:8px'],
      ['px-2.5', 'padding-left:10px;padding-right:10px'],
      ['px-3', 'padding-left:12px;padding-right:12px'],
      ['py-1', 'padding-top:4px;padding-bottom:4px'],
      ['py-1.5', 'padding-top:6px;padding-bottom:6px'],
      ['py-2', 'padding-top:8px;padding-bottom:8px'],
      ['py-px', 'padding-top:1px;padding-bottom:1px'],
      ['pb-1', 'padding-bottom:4px'],
      ['py-[11px]', 'padding-top:11px;padding-bottom:11px'],
      ['pt-0.5', 'padding-top:2px'],
      ['m-0', 'margin:0px'],
      ['my-0', 'margin-top:0px;margin-bottom:0px'],
      ['my-1', 'margin-top:4px;margin-bottom:4px'],
      ['my-1.5', 'margin-top:6px;margin-bottom:6px'],
      ['my-2', 'margin-top:8px;margin-bottom:8px'],
      ['mb-0', 'margin-bottom:0px'],
      ['mb-1', 'margin-bottom:4px'],
      ['mb-1.5', 'margin-bottom:6px'],
      ['mb-2', 'margin-bottom:8px'],
      ['mb-3', 'margin-bottom:12px'],
      ['mt-1', 'margin-top:4px'],
      ['mt-1.5', 'margin-top:6px'],
      ['mt-2', 'margin-top:8px'],
      ['mt-3', 'margin-top:12px'],
      ['mt-4', 'margin-top:16px'],
      ['gap-2', 'gap:8px'],
      ['gap-3', 'gap:12px'],
      ['border', 'border-width:1px;border-style:solid'],
      ['border-b', 'border-bottom-width:1px;border-bottom-style:solid'],
      ['border-b-2', 'border-bottom-width:2px;border-bottom-style:solid'],
      ['border-transparent', 'border-color:transparent'],
      ['rounded', 'border-radius:4px'],
      ['rounded-md', 'border-radius:6px'],
      ['rounded-lg', 'border-radius:8px'],
      ['rounded-xl', 'border-radius:12px'],
      ['rounded-full', 'border-radius:9999px'],
      ['shadow-lg', 'box-shadow:0 10px 15px -3px rgba(0,0,0,.1),0 4px 6px -4px rgba(0,0,0,.1)'],
      ['shadow-2xl', 'box-shadow:0 25px 50px -12px rgba(0,0,0,.25)'],
      ['text-xs', 'font-size:12px;line-height:16px'],
      ['text-sm', 'font-size:14px;line-height:20px'],
      ['text-[11px]', 'font-size:11px'],
      ['text-[13px]', 'font-size:13px'],
      ['text-[14px]', 'font-size:14px'],
      ['font-medium', 'font-weight:500'],
      ['font-semibold', 'font-weight:600'],
      ['font-bold', 'font-weight:700'],
      ['leading-normal', 'line-height:1.5'],
      ['leading-relaxed', 'line-height:1.625'],
      ['leading-[1.4]', 'line-height:1.4'],
      ['leading-[1.5]', 'line-height:1.5'],
      ['leading-[1.55]', 'line-height:1.55'],
      ['leading-[1.6]', 'line-height:1.6'],
      ['whitespace-nowrap', 'white-space:nowrap'],
      ['whitespace-pre-wrap', 'white-space:pre-wrap'],
      ['break-words', 'overflow-wrap:break-word'],
      ['text-center', 'text-align:center'],
      ['text-slate-50', 'color:#f8fafc'],
      ['text-slate-100', 'color:#f1f5f9'],
      ['text-slate-200', 'color:#e2e8f0'],
      ['text-slate-300', 'color:#cbd5e1'],
      ['text-slate-400', 'color:#94a3b8'],
      ['text-slate-500', 'color:#64748b'],
      ['text-sky-50', 'color:#f0f9ff'],
      ['text-sky-300', 'color:#7dd3fc'],
      ['text-amber-100', 'color:#fef3c7'],
      ['text-amber-400', 'color:#fbbf24'],
      ['text-red-100', 'color:#fee2e2'],
      ['text-red-200', 'color:#fecaca'],
      ['bg-transparent', 'background-color:transparent'],
      ['bg-slate-800', 'background-color:#1e293b'],
      ['bg-slate-900', 'background-color:#0f172a'],
      ['bg-slate-950', 'background-color:#020617'],
      ['bg-sky-700', 'background-color:#0369a1'],
      ['bg-[#111c2e]', 'background-color:#111c2e'],
      ['bg-[#450a0a]', 'background-color:#450a0a'],
      ['bg-[#451a03]', 'background-color:#451a03'],
      ['bg-[#7f1d1d]', 'background-color:#7f1d1d'],
      ['border-slate-600', 'border-color:#475569'],
      ['border-slate-700', 'border-color:#334155'],
      ['border-slate-800', 'border-color:#1e293b'],
      ['border-slate-800/60', 'border-color:rgba(30,41,59,.6)'],
      ['border-sky-400', 'border-color:#38bdf8'],
      ['border-sky-600', 'border-color:#0284c7'],
      ['border-sky-700', 'border-color:#0369a1'],
      ['border-amber-600', 'border-color:#d97706'],
      ['border-amber-700', 'border-color:#b45309'],
      ['border-red-900', 'border-color:#7f1d1d'],
      ['hover:bg-slate-800', 'background-color:#1e293b'],
      ['hover:bg-[#273449]', 'background-color:#273449'],
      ['hover:bg-sky-600', 'background-color:#0284c7'],
      ['hover:bg-amber-900', 'background-color:#78350f'],
      ['hover:bg-red-900', 'background-color:#7f1d1d'],
      ['hover:text-slate-100', 'color:#f1f5f9'],
      ['active:bg-slate-700', 'background-color:#334155'],
      ['focus:border-sky-400', 'border-color:#38bdf8'],
      ['disabled:opacity-50', 'opacity:.5'],
      ['disabled:cursor-not-allowed', 'cursor:not-allowed'],
      ['cursor-pointer', 'cursor:pointer'],
      ['outline-none', 'outline:2px solid transparent;outline-offset:2px'],
      ['opacity-60', 'opacity:.6'],
      ['accent-sky-400', 'accent-color:#38bdf8'],
      ['transition-colors', 'transition-property:color,background-color,border-color,text-decoration-color,fill,stroke;transition-duration:.15s;transition-timing-function:cubic-bezier(.4,0,.2,1)']
    ];
    function fallbackCssSelectorFor(token) {
      var t = String(token || '');
      var pseudo = '';
      var m = /^(hover|focus|active|disabled):(.+)$/.exec(t);
      if (m && hasOwnOf(FALLBACK_CSS_VARIANTS, m[1])) {
        pseudo = FALLBACK_CSS_VARIANTS[m[1]];
        t = m[2];
      }
      // 字符类里的 `[` 不需要转义：去掉后 `[:/\[\]#.%()]` 与 `[:/[\]#.%()]` 的匹配集合完全一致
      //（都是 : / [ ] # . % ( ) 九个字符，`]` 由后面的 `\]` 提供），已逐串比对验证。
      var esc = t.replace(/[:/[\]#.%()]/g, function (c) { return '\\' + c; });
      return esc + pseudo;
    }
    function fallbackCssText() {
      var out = [];
      out.push('.tw-sgbh button,.tw-sgbh input:not([type=checkbox]):not([type=radio]):not([type=range]),.tw-sgbh select,.tw-sgbh textarea{font:inherit;color:inherit;-webkit-appearance:none;appearance:none}');
      out.push('.tw-sgbh input[type=checkbox]:not(.sgbh-sw),.tw-sgbh input[type=radio]:not(.sgbh-sw){-webkit-appearance:auto;appearance:auto;width:14px;height:14px;margin:0;flex:none;accent-color:#38bdf8;cursor:pointer}');
      out.push('.tw-sgbh input[type=range]{-webkit-appearance:auto;appearance:auto;margin:0;accent-color:#38bdf8;cursor:pointer}');
      out.push('.tw-sgbh button{background:none;border:0;padding:0;margin:0;cursor:pointer}');
      out.push('.tw-sgbh select{-webkit-appearance:auto;appearance:auto;background-color:#020617}');
      FALLBACK_CSS_UTILS.forEach(function (pair) {
        var sel = fallbackCssSelectorFor(pair[0]);
        var decl = pair[1];
        if (!/^(hover|focus|active|disabled):/.test(pair[0])) out.push('.tw-sgbh.' + sel + '{' + decl + '}');
        out.push('.tw-sgbh .' + sel + '{' + decl + '}');
      });
      return out.join('\n');
    }
    // 开关样式与兜底 CSS 一样：document-start 期 head/documentElement 可能为 null，跳过不报错，构建面板时补注入。
    function ensureSwitchCss() {
      try {
        if (document.getElementById('sgbh-sw-style')) return true;
        var _swStyle = document.createElement('style');
        _swStyle.id = 'sgbh-sw-style';
        _swStyle.textContent = '.sgbh-sw{appearance:none;-webkit-appearance:none;width:36px;height:20px;border-radius:9999px;border:1px solid #475569;background:#1e293b;position:relative;cursor:pointer;flex:none;margin:0;padding:0;vertical-align:middle}'
          + '.sgbh-sw::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#94a3b8;transition:left .15s,background .15s}'
          + '.sgbh-sw:checked{background:#0369a1;border-color:#0284c7}'
          + '.sgbh-sw:checked::after{left:18px;background:#f0f9ff}'
          + '.sgbh-sw:disabled{opacity:.45;cursor:not-allowed}';
        var _swHost = document.head || document.documentElement;
        if (!_swHost) return false;
        _swHost.appendChild(_swStyle);
        return true;
      } catch (eSw) { warnSwallowed('60-ui-frame/ensureSwitchCss', eSw); return false; }
    }
    function ensureFallbackCss() {
      try {
        ensureSwitchCss();
        if (document.getElementById(FALLBACK_CSS_ID)) return true;
        var st = document.createElement('style');
        st.id = FALLBACK_CSS_ID;
        st.textContent = fallbackCssText();
        var host = document.head || document.documentElement;
        if (!host) return false;
        host.appendChild(st);
        return true;
      } catch (eFb) { return false; }
    }
    ensureSwitchCss();
    function mkSwitch(hook) {
      var c = document.createElement('input');
      c.type = 'checkbox';
      c.className = 'sgbh-sw';
      if (hook) c.setAttribute(hook, '1');
      return c;
    }
    function swRowOf(chk, labelText) {
      var r = elc('label', TW.swRow + ' cursor-pointer', '');
      r.appendChild(chk);
      r.appendChild(elc('span', '', labelText));
      return r;
    }
    function elc(tag, cls, text) {
      var d = document.createElement(tag);
      if (cls) d.className = cls;
      if (text !== undefined && text !== null) d.textContent = String(text);
      if (tag === 'button') {
        d.addEventListener('mousedown', function () { if (!d.disabled) d.style.filter = 'brightness(1.25)'; });
        d.addEventListener('mouseup', function () { d.style.filter = ''; });
        d.addEventListener('mouseleave', function () { d.style.filter = ''; });
      }
      return d;
    }
    try { runtime.uiKit = { TW: TW, elc: elc, el: el, fieldRow: fieldRow, swRowOf: swRowOf }; } catch (eUiKit) { }

    function el(tag, style, text) {
      var d = document.createElement(tag);
      if (style) d.style.cssText = style;
      if (text !== undefined && text !== null) d.textContent = String(text);
      if (tag === 'button') {
        d.addEventListener('mousedown', function () { if (!d.disabled) d.style.filter = 'brightness(1.35)'; });
        d.addEventListener('mouseup', function () { d.style.filter = ''; });
        d.addEventListener('mouseleave', function () { d.style.filter = ''; });
      }
      return d;
    }
    function setBtnState(btn, disabled, reason) {
      if (!btn) return;
      btn.disabled = !!disabled;
      btn.title = disabled ? (reason || '当前不可用') : '';
      btn.style.opacity = disabled ? '0.45' : '';
    }

    function buildStyles() {
      return [
        'position:fixed;right:16px;bottom:16px;z-index:2147483647;',
        'font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;',
        'font-size:14px;line-height:1.5;color:#e2e8f0;background:transparent;',
        // R-21-8（AC-65）：尺寸口径一律 border-box（页签 52px、面板 94vw、日志框高度算术都按它算）。
        'box-sizing:border-box;'
      ].join('');
    }

    // ===== 悬浮球拖动 / 面板随浮球所在角落 / 位置持久化（FAB-DRAG，docs/fab-drag-spec.md）=====
    var FAB_SIZE = 40;
    var FAB_EDGE_MARGIN = 8;
    var FAB_DEFAULT_INSET = 16;
    var PANEL_ANCHOR = 16;
    var PANEL_EDGE_MARGIN = 8;
    var PANEL_GAP = 12;
    var DRAG_THRESHOLD_PX = 4;
    var FAB_POS_KEY = 'sgbh_fab_pos_v1';
    var FAB_DRAGGING_CLS = 'sgbh-fab-dragging';
    var fabPos = { x: 0, y: 0 };
    var fabDrag = null;
    var fabSuppressClick = false;
    var fabPersisted = null;

    function fabViewport() {
      var vw = Number(window.innerWidth);
      var vh = Number(window.innerHeight);
      return { w: (vw > 0 ? vw : 0), h: (vh > 0 ? vh : 0) };
    }

    // 8px 夹取：视口比 56px 还窄时下界优先，退化成 8（不出现负值）。
    function fabClamp(x, y) {
      var vs = fabViewport();
      var maxX = Math.max(FAB_EDGE_MARGIN, vs.w - FAB_EDGE_MARGIN - FAB_SIZE);
      var maxY = Math.max(FAB_EDGE_MARGIN, vs.h - FAB_EDGE_MARGIN - FAB_SIZE);
      var nx = Number(x);
      var ny = Number(y);
      if (!isFinite(nx)) nx = FAB_EDGE_MARGIN;
      if (!isFinite(ny)) ny = FAB_EDGE_MARGIN;
      return {
        x: Math.round(Math.min(Math.max(nx, FAB_EDGE_MARGIN), maxX)),
        y: Math.round(Math.min(Math.max(ny, FAB_EDGE_MARGIN), maxY))
      };
    }

    // 只走 window.localStorage：storageGet/storageSet 优先 GM_setValue，会让界面偏好键进 GM 存档面板。
    function fabPosStore() {
      try {
        var ls = window.localStorage;
        if (ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function') return ls;
      } catch (eLs) { warnSwallowed('60-ui-frame/fabPosStore', eLs); }
      return null;
    }

    // 只读一次（初始化）。脏数据一律回默认右下角；合法数值越界只夹取（不回默认）。
    function fabReadPos() {
      var vs = fabViewport();
      var def = fabClamp(vs.w - FAB_DEFAULT_INSET - FAB_SIZE, vs.h - FAB_DEFAULT_INSET - FAB_SIZE);
      var store = fabPosStore();
      if (!store) return def;
      var raw = null;
      try { raw = store.getItem(FAB_POS_KEY); } catch (eRd) { warnSwallowed('60-ui-frame/fabPosRead', eRd); return def; }
      if (raw === null || raw === undefined || raw === '') return def;
      var obj = null;
      try { obj = JSON.parse(String(raw)); } catch (eJs) { warnSwallowed('60-ui-frame/fabPosRead#json', eJs); return def; }
      if (!obj || typeof obj !== 'object' || Object.prototype.toString.call(obj) === '[object Array]') return def;
      if (obj.v !== 1) return def;
      if (typeof obj.x !== 'number' || typeof obj.y !== 'number' || !isFinite(obj.x) || !isFinite(obj.y)) return def;
      return fabClamp(obj.x, obj.y);
    }

    // 写盘只有一处（pointerup 且判定为拖动），同值去重。
    function fabWritePos() {
      var v = { v: 1, x: Math.round(fabPos.x), y: Math.round(fabPos.y) };
      if (fabPersisted && fabPersisted.x === v.x && fabPersisted.y === v.y) return;
      var store = fabPosStore();
      if (!store) return;
      try {
        store.setItem(FAB_POS_KEY, JSON.stringify(v));
        fabPersisted = { x: v.x, y: v.y };
      } catch (eWr) { warnSwallowed('60-ui-frame/fabPosWrite', eWr); }
    }

    // 只写单项样式属性：整体重写 root.style.cssText 会冲掉 box-sizing（U-P10）。
    function fabApplyPos(p) {
      fabPos.x = p.x;
      fabPos.y = p.y;
      if (!root) return;
      root.style.left = p.x + 'px';
      root.style.top = p.y + 'px';
      root.style.right = 'auto';
      root.style.bottom = 'auto';
    }

    // 拖动视觉用 className 字符串操作（测试桩的 classList.add/remove 是空实现、contains 恒 false）。
    function fabDragStyle(on) {
      if (!fab) return;
      fab.style.cursor = on ? 'grabbing' : '';
      var kept = String(fab.className || '').split(/\s+/).filter(function (c) {
        return !!c && c !== FAB_DRAGGING_CLS;
      });
      if (on) kept.push(FAB_DRAGGING_CLS);
      fab.className = kept.join(' ');
    }

    function fabCapture(drag, on) {
      if (!fab || !drag || drag.id === null) return;
      var fn = on ? fab.setPointerCapture : fab.releasePointerCapture;
      if (typeof fn !== 'function') return;
      try { fn.call(fab, drag.id); } catch (eCap) { warnSwallowed('60-ui-frame/fabPointerCapture', eCap); }
    }

    // 角落按 FAB 中心与视口中线比：等分点归右 / 下。
    function cornerOf(x, y) {
      var vs = fabViewport();
      var isRight = (x + FAB_SIZE / 2) >= (vs.w / 2);
      var isBottom = (y + FAB_SIZE / 2) >= (vs.h / 2);
      return (isBottom ? 'bottom' : 'top') + '-' + (isRight ? 'right' : 'left');
    }

    // 重算唯一入口：初始化 / 拖动结束 / resize / openPanel 四处都调它（幂等）。
    function reflowFabAndPanel() {
      var vs = fabViewport();
      var p = fabClamp(fabPos.x, fabPos.y);
      fabApplyPos(p);
      var corner = cornerOf(p.x, p.y);
      var isRight = corner.indexOf('right') !== -1;
      var isBottom = corner.indexOf('bottom') === 0;
      var panelW = Math.min(440, vs.w * 0.94);
      var panelH = vs.h * 0.72;
      var left = isRight ? (vs.w - PANEL_ANCHOR - panelW) : PANEL_ANCHOR;
      var top = isBottom ? (p.y - PANEL_GAP - panelH) : (p.y + FAB_SIZE + PANEL_GAP);
      var maxLeft = Math.max(PANEL_EDGE_MARGIN, vs.w - PANEL_EDGE_MARGIN - panelW);
      var maxTop = Math.max(PANEL_EDGE_MARGIN, vs.h - PANEL_EDGE_MARGIN - panelH);
      var panelLeft = Math.round(Math.min(Math.max(left, PANEL_EDGE_MARGIN), maxLeft));
      var panelTop = Math.round(Math.min(Math.max(top, PANEL_EDGE_MARGIN), maxTop));
      if (bodyEl) {
        bodyEl.style.left = panelLeft + 'px';
        bodyEl.style.top = panelTop + 'px';
        bodyEl.style.right = 'auto';
        bodyEl.style.bottom = 'auto';
        // mb-3 的 12px 已并入 PANEL_GAP，不能再叠一次。
        bodyEl.style.marginBottom = '0px';
      }
      return {
        corner: corner,
        fabX: p.x, fabY: p.y, panelLeft: panelLeft, panelTop: panelTop
      };
    }

    function fabOnDown(ev) {
      try {
        if (!ev) return;
        if (ev.button !== undefined && ev.button !== null && ev.button !== 0) return;
        if (ev.isPrimary === false) return;
        if (fabDrag !== null) return;
        // 标志在下一次按下时无条件复位：拖动后浏览器没发 click 也不会吃掉后续真实点击。
        fabSuppressClick = false;
        fabDrag = {
          id: (ev.pointerId === undefined ? null : ev.pointerId),
          x0: Number(ev.clientX) || 0,
          y0: Number(ev.clientY) || 0,
          fx0: fabPos.x,
          fy0: fabPos.y,
          moved: false
        };
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        fabCapture(fabDrag, true);
      } catch (eDown) { warnSwallowed('60-ui-frame/fabPointerDown', eDown); }
    }

    function fabOnMove(ev) {
      try {
        if (!ev || fabDrag === null) return;
        var dx = (Number(ev.clientX) || 0) - fabDrag.x0;
        var dy = (Number(ev.clientY) || 0) - fabDrag.y0;
        if (!fabDrag.moved) {
          // 阈值一次判定、不回退：判过之后指针回到起点附近仍是拖动。
          if (Math.sqrt(dx * dx + dy * dy) < DRAG_THRESHOLD_PX) return;
          fabDrag.moved = true;
          fabDragStyle(true);
        }
        fabApplyPos(fabClamp(fabDrag.fx0 + dx, fabDrag.fy0 + dy));
      } catch (eMove) { warnSwallowed('60-ui-frame/fabPointerMove', eMove); }
    }

    function fabOnUp() {
      try {
        if (fabDrag === null) return;
        var d = fabDrag;
        fabDrag = null;
        fabCapture(d, false);
        fabDragStyle(false);
        if (!d.moved) return;
        fabSuppressClick = true;
        fabWritePos();
        reflowFabAndPanel();
      } catch (eUp) { warnSwallowed('60-ui-frame/fabPointerUp', eUp); }
    }

    function fabOnCancel() {
      try {
        if (fabDrag === null) return;
        var d = fabDrag;
        fabDrag = null;
        fabCapture(d, false);
        fabDragStyle(false);
        // 取消即回退到按下前的位置，不写盘。
        fabApplyPos(fabClamp(d.fx0, d.fy0));
      } catch (eCancel) { warnSwallowed('60-ui-frame/fabPointerCancel', eCancel); }
    }

    function fabOnClick() {
      try {
        if (fabSuppressClick) { fabSuppressClick = false; return; }
        togglePanel();
      } catch (eClk) { warnSwallowed('60-ui-frame/fabClick', eClk); }
    }

    function fabOnResize() {
      try { reflowFabAndPanel(); } catch (eRz) { warnSwallowed('60-ui-frame/fabResize', eRz); }
    }

    function createPanelDOM() {
      root = document.createElement('div');
      root.id = 'sgbh-helper-root';
      root.className = 'tw-sgbh fixed right-4 bottom-4 z-[2147483647] text-sm leading-normal text-slate-100';
      root.style.cssText = buildStyles();

      fab = elc('button', 'w-10 h-10 rounded-full border border-slate-700 bg-slate-900 text-slate-100 text-xs font-semibold cursor-pointer shadow-lg p-0 transition-colors hover:bg-slate-800 sgbh-fab', 'sgbh');
      fab.title = 'sgbh-helper 面板';
      fabBadge = el('span', 'position:absolute;top:-2px;right:-2px;width:11px;height:11px;border-radius:9999px;background:#38bdf8;border:2px solid #0f172a;display:none;', '');
      fabBadge.setAttribute('data-sgbh-fab-badge', '1');
      fab.style.position = 'relative';
      // touch-action:none 否则触摸拖动会被页面滚动接管并触发 pointercancel；z-index:2 保证重叠时浮球恒可点。
      fab.style.touchAction = 'none';
      fab.style.zIndex = '2';
      fab.appendChild(fabBadge);
      fab.addEventListener('click', fabOnClick);
      fab.addEventListener('pointerdown', fabOnDown);
      fab.addEventListener('pointermove', fabOnMove);
      fab.addEventListener('pointerup', fabOnUp);
      fab.addEventListener('pointercancel', fabOnCancel);
      root.appendChild(fab);

      bodyEl = elc('div', 'fixed bottom-14 right-4 w-[440px] max-w-[94vw] h-[72vh] rounded-xl border border-slate-800 bg-slate-900 shadow-2xl flex-col overflow-hidden mb-3', '');
      bodyEl.style.display = 'none';
      bodyEl.setAttribute('role', 'dialog');
      bodyEl.setAttribute('aria-modal', 'true');
      bodyEl.setAttribute('aria-label', 'sgbh-helper 面板');
      ensureFallbackCss();
      try {
        if (!document.getElementById('sgbh-ui-classes')) {
          var _uiCls = document.createElement('style');
          _uiCls.id = 'sgbh-ui-classes';
          _uiCls.textContent = '.btnSm{padding:4px 9px;border:1px solid #1e293b;background:#1e293b;color:#f1f5f9;border-radius:6px;cursor:pointer;font-size:12px;white-space:nowrap;line-height:1.5;font-family:inherit}'
            + '.btnSm:hover{background:#273449}.btnSm:active{background:#334155}.btnSm:disabled{opacity:.45;cursor:not-allowed}'
            + '.btnDSm{padding:4px 9px;border:1px solid #991b1b;background:#7f1d1d;color:#fee2e2;border-radius:6px;cursor:pointer;font-size:12px;white-space:nowrap;line-height:1.5;font-family:inherit}'
            + '.btnDSm:hover{background:#991b1b}.btnDSm:disabled{opacity:.45;cursor:not-allowed}'
            + '.empty{border:1px solid #1e293b;border-radius:8px;padding:6px 8px;color:#94a3b8;font-size:12px;line-height:1.55;overflow-wrap:anywhere;background:#0f172a}'
            + '.sgbh-hit{min-height:28px}'
            // 页签行隐藏滚动条：经典滚动条会吃掉约 15px 行高，44px 行高算术随之失效（AC-57）。
            + '[data-sgbh-tabs-row]::-webkit-scrollbar{height:0}'
            + '[data-sgbh-tabs-row]{scrollbar-width:none}'
            // 浮球视觉（方案 B 双环徽章 + I1 六出冰花，docs/fab-drag-spec.md §9）：全部规则必须在拖动 hover 抑制规则之前。
            + '#sgbh-helper-root .sgbh-fab{display:flex;align-items:center;justify-content:center;position:relative;width:40px;height:40px;box-sizing:border-box;padding:0;border-radius:9999px;border:1px solid #334155;background-color:#0f172a;background-image:linear-gradient(180deg,rgba(255,255,255,.08) 0%,rgba(255,255,255,0) 55%);color:#f1f5f9;font-size:0;line-height:0;box-shadow:inset 0 1px 0 rgba(255,255,255,.10),inset 0 0 0 1px rgba(255,255,255,.04),0 0 0 1px rgba(2,6,23,.70),0 3px 8px rgba(2,6,23,.55);cursor:pointer;-webkit-user-select:none;user-select:none;transition:background-color .15s cubic-bezier(.4,0,.2,1),border-color .15s cubic-bezier(.4,0,.2,1),box-shadow .18s cubic-bezier(.4,0,.2,1),color .15s cubic-bezier(.4,0,.2,1),transform .12s cubic-bezier(.4,0,.2,1)}'
            + '#sgbh-helper-root .sgbh-fab::before{content:\'\';position:absolute;left:50%;top:50%;width:22px;height:22px;margin:-11px 0 0 -11px;display:block;background-repeat:no-repeat;background-position:center;background-size:22px 22px;background-image:url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%3E%3Cg%20fill=%27none%27%20stroke=%27%23f1f5f9%27%20stroke-width=%272.2%27%20stroke-linecap=%27round%27%3E%3Cpath%20transform=%27rotate(0%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(60%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(120%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(180%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(240%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3Cpath%20transform=%27rotate(300%2012%2012)%27%20d=%27M12%2012V2.8M12%206.2%209.9%204.4M12%206.2l2.1-1.8%27/%3E%3C/g%3E%3C/svg%3E");opacity:.94}'
            + '#sgbh-helper-root .sgbh-fab:hover{background-color:#273449;border-color:#475569;color:#f8fafc;box-shadow:inset 0 1px 0 rgba(255,255,255,.14),inset 0 0 0 1px rgba(255,255,255,.06),0 0 0 1px rgba(2,6,23,.70),0 6px 14px rgba(2,6,23,.60)}'
            + '#sgbh-helper-root .sgbh-fab:active{background-color:#334155;border-color:#64748b;transform:scale(.97);box-shadow:inset 0 2px 4px rgba(2,6,23,.45),0 0 0 1px rgba(2,6,23,.70),0 1px 3px rgba(2,6,23,.50)}'
            + '#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]{background-color:#0369a1;border-color:#38bdf8;color:#f8fafc;box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 0 0 1px rgba(2,6,23,.75),0 0 0 4px rgba(56,189,248,.22),0 4px 12px rgba(2,6,23,.60)}'
            + '#sgbh-helper-root .sgbh-fab[data-sgbh-fab-running="1"]:hover{box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 0 0 1px rgba(2,6,23,.75),0 0 0 5px rgba(56,189,248,.32),0 6px 16px rgba(2,6,23,.62)}'
            // 拖动中压平 hover 变色（选择器含 id，权重高于页面 Tailwind 与兜底 CSS；非 !important，运行态内联背景仍生效）。
            + '#sgbh-helper-root .sgbh-fab-dragging:hover{background-color:#0f172a;border-color:#334155;color:#f1f5f9}'
            // 面板根与后代补 box-sizing:border-box（等价 Tailwind preflight，R-21-8 / AC-65）。
            + '#sgbh-helper-root,#sgbh-helper-root *,#sgbh-helper-root *::before,#sgbh-helper-root *::after{box-sizing:border-box}';
          (document.head || document.documentElement).appendChild(_uiCls);
        }
      } catch (eUiCls) { warnSwallowed('60-ui-frame/createPanelDOM', eUiCls); }
      root.appendChild(bodyEl);

      buildPanelContent(bodyEl);

      document.body.appendChild(root);
      runtime.panels = {
        root: root,
        fab: fab,
        body: bodyEl,
        lockBanner: root.querySelector('[data-sgbh-lock-banner]'),
        lockText: root.querySelector('[data-sgbh-lock-text]'),
        bindCurrent: root.querySelector('[data-sgbh-bind-current]'),
        bindManualInput: root.querySelector('[data-sgbh-bind-manual-input]'),
        bindStatus: root.querySelector('[data-sgbh-bind-status]'),
        bindAccount: root.querySelector('[data-sgbh-bind-account]'),
        bindCurrentId: root.querySelector('[data-sgbh-bind-current-id]'),
        bindProfilesSummary: root.querySelector('[data-sgbh-bind-profiles-summary]'),
        bindProfilesToggle: root.querySelector('[data-sgbh-bind-profiles-toggle]'),
        profileList: root.querySelector('[data-sgbh-profile-list]'),
        profileSelect: root.querySelector('[data-sgbh-profile-select]'),
        profileCurrent: root.querySelector('[data-sgbh-profile-current]'),
        profileSavedAt: root.querySelector('[data-sgbh-profile-saved-at]'),
        invalidHint: root.querySelector('[data-sgbh-invalid-hint]'),
        sessionHint: root.querySelector('[data-sgbh-session-hint]'),
        blockSummaries: root.querySelectorAll('[data-sgbh-block-summary]'),
        editTarget: root.querySelector('[data-sgbh-edit-target]'),
        mapCarListEl: root.querySelector('[data-sgbh-map-car-list]'),
        mapTreListEl: root.querySelector('[data-sgbh-map-tre-list]'),
        logBox: root.querySelector('[data-sgbh-logbox]')
      };
      runtime.logDom = runtime.panels.logBox;
      // 位置读盘只在初始化一次（不放进 2s 刷新 / openPanel）；读完夹取并算一次面板几何。
      try {
        var fabInit = fabReadPos();
        fabPersisted = { x: fabInit.x, y: fabInit.y };
        fabApplyPos(fabInit);
        reflowFabAndPanel();
      } catch (eFabInit) { warnSwallowed('60-ui-frame/fabInit', eFabInit); }
      try {
        runtime.fabPos = fabPos;
        runtime.fabReflowFn = reflowFabAndPanel;
        runtime.refreshFabStateFn = refreshFabState;
      } catch (eFabExp) { warnSwallowed('60-ui-frame/fabExport', eFabExp); }
      try { window.addEventListener('resize', fabOnResize); } catch (eFabRz) { warnSwallowed('60-ui-frame/fabResizeBind', eFabRz); }
      try { refreshFabState(); } catch (eFab0) { }
    }

    // FAB 运行态：会话运行中给颜色 / title / 小角标，刷新时恢复；无会话回到静止态。
    function refreshFabState() {
      try {
        if (!fab) return;
        var ss = runtime.searchSession || runtime.searchSessionRally || null;
        var running = !!(ss && ss.mode);
        if (running) {
          fab.style.background = '#0369a1';
          fab.style.borderColor = '#38bdf8';
          fab.style.color = '#f8fafc';
          var _fabModeZh = { caravan: '马车查找', protect: '帮助查找', rob: '抢劫查找', all: '全部查找', treasure: '宝藏查找', rally: '集结监控' };
          fab.title = 'sgbh-helper 面板 · 运行中：' + (_fabModeZh[String(ss.mode || '')] || '未知模式');
        } else {
          fab.style.background = '';
          fab.style.borderColor = '';
          fab.style.color = '';
          fab.title = 'sgbh-helper 面板';
        }
        fab.setAttribute('data-sgbh-fab-running', running ? '1' : '0');
        if (fabBadge) fabBadge.style.display = running ? 'block' : 'none';
      } catch (eFab) { warnSwallowed('60-ui-frame/refreshFabState', eFab); }
    }

    var TAB_ALIAS = { debug: 'logs', overview: 'candidates' };
    function tabButton(label, tabName) {
      var b = elc('button',
        'flex-1 min-w-0 px-1 py-[11px] text-sm font-medium text-slate-400 bg-transparent border-b-2 border-transparent cursor-pointer whitespace-nowrap text-center transition-colors hover:text-slate-100',
        label);
      // 页签可横向滚动、绝不换行：空间不足时各自保留最小宽度。
      try { b.style.flex = '1 1 0'; b.style.minWidth = '52px'; b.style.whiteSpace = 'nowrap'; b.style.padding = '11px 4px'; b.style.textAlign = 'center'; b.style.boxSizing = 'border-box'; } catch (eTabStyle) { }
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', 'false');
      b.setAttribute('data-sgbh-tab-btn', tabName);
      b.addEventListener('click', function () { switchTab(tabName); });
      return b;
    }

    function fieldRow(labelText) {
      // 块级堆叠：标签独占一行（可换行、不固定 px 宽），控件换行排在下面。
      var row = elc('div', 'flex flex-wrap items-center gap-2 my-1.5 min-w-0', '');
      var lab = elc('div', TW.lab, labelText);
      row.appendChild(lab);
      return row;
    }

    var settingsRefreshFn = null;
    var settingsProfileSelectEl = null;
    function refreshSettingsControls() {
      if (settingsRefreshFn) {
        try { settingsRefreshFn(); return; } catch (e) { }
      }
      var et = null;
      try { et = bodyEl ? bodyEl.querySelector('[data-sgbh-edit-target]') : null; } catch (e2) { et = null; }
      if (et) et.textContent = '当前编辑：默认配置';
    }

    function refreshSettingsEditTarget() {
      refreshSettingsControls();
    }

function switchTab(name) {
    // 兼容别名：debug 并入 logs、overview 并入 candidates。
    var rawName = String(name || '');
    name = TAB_ALIAS[rawName] || rawName;
    // 未知页签不切页，只记一次警告。
    var known = { candidates: 1, caravan: 1, treasure: 1, rally: 1, settings: 1, logs: 1, bind: 1 };
    if (!known[name]) {
      try { Logger.warn('ui/tab', 'unknown tab', { tab: rawName }); } catch (eUnk) { }
      return;
    }
    currentTab = name;
    // 切页：滚动区回到顶部；所有待确认的内联确认块自动收起（会话变化/切页都不残留）。
    try { if (scrollWrapEl) scrollWrapEl.scrollTop = 0; } catch (eSc0) { }
    try {
      ['[data-sgbh-mob-toggle-confirm]', '[data-sgbh-camp-toggle-confirm]',
        '[data-sgbh-config-import-confirm]'].forEach(function (sel) {
        var cf = bodyEl ? bodyEl.querySelector(sel) : null;
        if (cf) cf.style.display = 'none';
      });
    } catch (eCf) { warnSwallowed('60-ui-frame/switchTab', eCf); }
    try {
      if (typeof IdentityGate !== 'undefined' && IdentityGate && typeof IdentityGate.clearPendingUnbind === 'function') {
        IdentityGate.clearPendingUnbind();
      }
    } catch (ePu) { warnSwallowed('60-ui-frame/switchTab', ePu); }
    var btns = bodyEl.querySelectorAll('[data-sgbh-tab-btn]');
    for (var i = 0; i < btns.length; i++) {
      var active = btns[i].getAttribute('data-sgbh-tab-btn') === name;
      btns[i].classList.toggle('text-slate-50', active);
      btns[i].classList.toggle('border-sky-400', active);
      btns[i].classList.toggle('font-semibold', active);
      btns[i].classList.toggle('text-slate-400', !active);
      btns[i].classList.toggle('border-transparent', !active);
      btns[i].classList.toggle('font-medium', !active);
      btns[i].setAttribute('aria-selected', active ? 'true' : 'false');
    }
    var pages = bodyEl.querySelectorAll('[data-sgbh-tab-page]');
    for (var j = 0; j < pages.length; j++) {
      var on = pages[j].getAttribute('data-sgbh-tab-page') === name;
      pages[j].style.display = on ? 'block' : 'none';
    }
    try {
      for (var bi = 0; bi < btns.length; bi++) {
        if (btns[bi].getAttribute('data-sgbh-tab-btn') !== name) continue;
        if (typeof btns[bi].scrollIntoView === 'function') btns[bi].scrollIntoView({ block: 'nearest', inline: 'nearest' });
        break;
      }
    } catch (eScrollTab) { warnSwallowed('60-ui-frame/switchTab', eScrollTab); }
    if (name === 'logs') {
      try { Logger.renderLogEntries(); } catch (e) { }
    }
    if (name === 'settings') {
      try { IdentityGate.renderIdentityPanel(); } catch (eId2) { }
      try { refreshSettingsControls(); } catch (eSet) { }
    }
    if (name === 'rally') {
      try { refreshSettingsControls(); } catch (eRallySet) { }
    }
    if (name === 'logs' || name === 'debug') {
      // 日志内容与调试分区分属「调试」页：切到 logs 时同步刷新。
      try { if (typeof runtime.refreshDebugViewFn === 'function') runtime.refreshDebugViewFn(); } catch (eDbg) { }
    }
    if (name === 'candidates' || name === 'caravan' || name === 'treasure') {
      try { PanelQueries.renderCandidatesPanel(); } catch (e3) { }
      // 原先这里裸调 refreshLoginCacheView()：该函数是 63-ui-candidates 内层作用域的，
      // 切页时每次都是 ReferenceError 被 catch 吞掉（等于空语句）。登录缓存卡的刷新由两处已经覆盖：
      // 63 的 ui.panel-refresh 每 2s 一次 + 登录卡按钮点击后立即刷新，所以这里删掉这次调用，
      // 不再跨作用域引用（否则接管成真调用会让「无档案时按钮置灰」的状态提前生效，切页行为跟着变）。
      try { if (window.__sgbhRefreshSessionStatus) window.__sgbhRefreshSessionStatus(); } catch (e3b) { }
    }
  }

  try { runtime.refreshSettingsControls = function () { try { UiPanel.refreshSettingsControls(); } catch (e) { } }; } catch (eRc) { }


    function buildPanelContent(container) {
      var cfg = runtime.config;

      var header = el('div',
        'display:flex;justify-content:space-between;align-items:center;padding:12px 16px;background:#020617;border-bottom:1px solid #1e293b;');
      var title = el('span', 'font-weight:bold;', 'sgbh-helper');
      var ver = el('span', 'color:#94a3b8;font-size:11px;', ' 1.0.11 · ' + runtime.runId);
      title.appendChild(ver);
      var closeBtn = elc('button', TW.btnSm + ' flex-none', '关闭');
      closeBtn.type = 'button';
      closeBtn.addEventListener('click', function () { closePanel(); });
      header.appendChild(title);
      header.appendChild(closeBtn);
      container.appendChild(header);

      var lockBanner = el('div',
        'display:none;margin:8px 10px 0;padding:6px 8px;border:1px solid #d97706;background:#451a03;color:#fbbf24;border-radius:8px;font-size:12px;',
        '');
      lockBanner.setAttribute('data-sgbh-lock-banner', '1');
      container.appendChild(lockBanner);

      var tabsRow = elc('div', 'flex w-full border-b border-slate-800 bg-slate-950 px-2', '');
      tabsRow.setAttribute('role', 'tablist');
      tabsRow.setAttribute('data-sgbh-tabs-row', '1');
      try { tabsRow.style.flexWrap = 'nowrap'; tabsRow.style.overflowX = 'auto'; tabsRow.style.overflowY = 'hidden'; tabsRow.style.boxSizing = 'border-box'; } catch (eTabsRow) { }
      tabsRow.appendChild(tabButton('总览', 'candidates'));
      tabsRow.appendChild(tabButton('马车', 'caravan'));
      tabsRow.appendChild(tabButton('宝藏', 'treasure'));
      tabsRow.appendChild(tabButton('集结', 'rally'));
      tabsRow.appendChild(tabButton('设置', 'settings'));
      tabsRow.appendChild(tabButton('调试', 'logs'));
      container.appendChild(tabsRow);
      var bindTabShell = tabButton('绑定', 'bind');
      bindTabShell.style.display = 'none';
      container.appendChild(bindTabShell);

      var scrollWrap = el('div', 'flex:1;overflow-y:auto;padding:4px 16px 16px;');
      scrollWrapEl = scrollWrap;
      container.appendChild(scrollWrap);

      var settingsPage = el('div', '');
      settingsPage.setAttribute('data-sgbh-tab-page', 'settings');

      var bindCard = elc('div', TW.card, '');
      bindCard.appendChild(elc('div', TW.cardT, '身份绑定'));
      var statusCard = el('div', 'border:1px solid #1e293b;border-radius:12px;padding:8px;margin:6px 0;background:#111c2e;');
      var bindStatus = el('div', 'display:flex;gap:6px;align-items:center;');
      bindStatus.setAttribute('data-sgbh-bind-status', '1');
      statusCard.appendChild(bindStatus);
      var bindAccount = el('div', 'color:#94a3b8;font-size:12px;margin-top:4px;word-break:break-all;', '账号：未获取到');
      bindAccount.setAttribute('data-sgbh-bind-account', '1');
      statusCard.appendChild(bindAccount);
      var bindCurrent = el('div', 'color:#94a3b8;font-size:12px;margin-top:4px;word-break:break-all;', '档案：(未绑定)');
      bindCurrent.setAttribute('data-sgbh-bind-current', '1');
      statusCard.appendChild(bindCurrent);
      bindCard.appendChild(statusCard);
      var lockText = el('div', 'display:none;', '');
      lockText.setAttribute('data-sgbh-lock-text', '1');
      bindCard.appendChild(lockText);
      var actionRow = elc('div', TW.actRow, '');
      var rescanBtn = elc('button', TW.btn, '重读ID');
      rescanBtn.type = 'button';
      rescanBtn.setAttribute('data-sgbh-bind-rescan', '1');
      rescanBtn.addEventListener('click', function () { IdentityGate.recheck('manual-scan'); });
      actionRow.appendChild(rescanBtn);
      bindCard.appendChild(actionRow);
      var bindCurrentId = el('div', 'color:#94a3b8;font-size:12px;line-height:1.6;margin:4px 0;word-break:break-all;', '角色ID：未获取到');
      bindCurrentId.setAttribute('data-sgbh-bind-current-id', '1');
      bindCard.appendChild(bindCurrentId);
      // 管理档案（档案列表 + 手工添加）默认折叠，摘要只写「已绑定 N 档」；行仍在 DOM 里。
      // 解绑只在档案行内做（顶部重复入口已删除），并走内联确认块。
      var bindProfilesHead = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0 2px;');
      bindProfilesHead.appendChild(elc('span', TW.meta, '管理档案'));
      var bindProfilesSummary = elc('span', TW.meta, '已绑定 0 档');
      bindProfilesSummary.setAttribute('data-sgbh-bind-profiles-summary', '1');
      bindProfilesHead.appendChild(bindProfilesSummary);
      var bindProfilesToggle = elc('button', TW.foldBtn, '展开');
      bindProfilesToggle.type = 'button';
      bindProfilesToggle.setAttribute('data-sgbh-bind-profiles-toggle', '1');
      bindProfilesHead.appendChild(bindProfilesToggle);
      bindCard.appendChild(bindProfilesHead);
      var bindProfilesWrap = el('div', '');
      bindProfilesWrap.setAttribute('data-sgbh-bind-profiles', '1');
      bindProfilesWrap.style.display = 'none';
      bindProfilesToggle.addEventListener('click', function () {
        var onNow = bindProfilesWrap.style.display === 'none';
        bindProfilesWrap.style.display = onNow ? 'block' : 'none';
        bindProfilesToggle.textContent = onNow ? '收起' : '展开';
      });
      var profileList = el('div', 'margin:4px 0 8px;');
      profileList.setAttribute('data-sgbh-profile-list', '1');
      bindProfilesWrap.appendChild(profileList);
      var manualRow = el('div', 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0;');
      var manualInput = document.createElement('input');
      manualInput.type = 'text';
      manualInput.inputMode = 'numeric';
      manualInput.placeholder = '角色ID';
      manualInput.setAttribute('aria-label', '角色ID');
      manualInput.setAttribute('data-sgbh-bind-manual-input', '1');
      manualInput.className = TW.inp + ' flex-1';
      manualRow.appendChild(manualInput);
      var manualBindBtn = elc('button', TW.btnP + ' flex-none', '添加绑定');
      manualBindBtn.type = 'button';
      manualRow.appendChild(manualBindBtn);
      manualBindBtn.addEventListener('click', function () {
        var v = String(manualInput.value || '').trim();
        if (!v) return;
        IdentityGate.bindIdentity('id', v);
        manualInput.value = '';
      });
      bindProfilesWrap.appendChild(manualRow);
      bindCard.appendChild(bindProfilesWrap);
      settingsPage.appendChild(bindCard);

      var profileCard = elc('div', TW.card, '');
      profileCard.appendChild(elc('div', TW.cardT, '配置与总开关'));
      var profileRow = elc('div', 'flex flex-wrap items-center gap-2 my-1.5 min-w-0', '');
      var profileSelect = document.createElement('select');
      profileSelect.className = TW.sel + ' flex-1';
      profileSelect.setAttribute('data-sgbh-profile-select', '1');
      profileSelect.setAttribute('aria-label', '配置对象');
      profileRow.appendChild(profileSelect);
      profileRow.appendChild(elc('div', TW.lab, '配置对象'));
      profileCard.appendChild(profileRow);
      var profileMasterChk = mkSwitch('data-sgbh-profile-master');
      profileMasterChk.setAttribute('aria-label', '启用本配置');
      profileCard.appendChild(swRowOf(profileMasterChk, '启用本配置'));
      profileCard.appendChild(elc('div', TW.note, '关闭后停止全部自动行为。'));
      var profileRunTargetEl = elc('div', TW.warn + ' my-1', '');
      profileRunTargetEl.setAttribute('data-sgbh-run-target', '1');
      profileRunTargetEl.style.display = 'none';
      profileCard.appendChild(profileRunTargetEl);
      var profileCurrentEl = elc('div', TW.meta + ' my-1', '当前编辑：未获取到');
      profileCurrentEl.setAttribute('data-sgbh-profile-current', '1');
      profileCard.appendChild(profileCurrentEl);
      var profileSavedAt = elc('div', TW.meta, '已保存 —（未获取到）');
      profileSavedAt.setAttribute('data-sgbh-profile-saved-at', '1');
      profileCard.appendChild(profileSavedAt);
      // 数值非法的提示独立一行（琥珀色），3 秒后自己消失，不再覆盖「已保存」时刻行。
      var invalidHint = elc('div', TW.warn, '');
      invalidHint.setAttribute('data-sgbh-invalid-hint', '1');
      invalidHint.style.display = 'none';
      profileCard.appendChild(invalidHint);
      var _resetRow = elc('div', TW.actRow, '');
      var profileResetBtn = elc('button', TW.btnA, '恢复本档案默认…');
      profileResetBtn.setAttribute('data-sgbh-profile-reset', '1');
      profileResetBtn.type = 'button';
      _resetRow.appendChild(profileResetBtn);
      profileCard.appendChild(_resetRow);
      var profileResetConfirm = elc('div', TW.warnBox + ' sg-confirm-amber', '');
      profileResetConfirm.style.display = 'none';
      profileResetConfirm.setAttribute('data-sgbh-profile-reset-confirm', '1');
      profileResetConfirm.appendChild(elc('div', 'text-xs leading-[1.55] text-amber-100 mb-1.5 break-words', '确认恢复所选档案为默认值？不可撤销。'));
      var _resetBtnsRow = elc('div', 'flex flex-wrap gap-2', '');
      var resetConfirmBtn = elc('button', TW.btnA, '确认恢复');
      resetConfirmBtn.type = 'button';
      resetConfirmBtn.setAttribute('data-sgbh-profile-reset-ok', '1');
      var resetCancelBtn = elc('button', TW.btn, '取消');
      resetCancelBtn.type = 'button';
      _resetBtnsRow.appendChild(resetConfirmBtn);
      _resetBtnsRow.appendChild(resetCancelBtn);
      profileResetConfirm.appendChild(_resetBtnsRow);
      profileCard.appendChild(profileResetConfirm);
      settingsPage.appendChild(profileCard);

