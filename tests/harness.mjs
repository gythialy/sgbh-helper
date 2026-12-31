// Stub harness: loads userscript/sgbh-helper.src.user.js in a Node vm with a minimal fake DOM.
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const SRC_PATH = fileURLToPath(new URL('../userscript/sgbh-helper.src.user.js', import.meta.url));

const created = [];

// 极简 CSS 选择器匹配：只支持 `[attr]` 与 `[attr="value"]`（脚本里用到的只有这两种），
// 用于 querySelector/querySelectorAll 走真实子树。
function matchSelector(rootEl, sel) {
  const m = /^\[([A-Za-z0-9_:-]+)(?:=["']?([^"'\]]*)["']?)?\]$/.exec(String(sel || '').trim());
  if (!m) return [];
  const name = m[1];
  const want = (m[2] === undefined) ? null : m[2];
  const out = [];
  const walk = (e) => {
    if (!e || !e.children) return;
    e.children.forEach((c) => {
      const has = c.attrs && Object.prototype.hasOwnProperty.call(c.attrs, name);
      if (has && (want === null || String(c.attrs[name]) === want)) out.push(c);
      walk(c);
    });
  };
  walk(rootEl);
  return out;
}

function makeEl(tag) {
  const listeners = {};
  // style.cssText 同步解析出 display（真实 DOM 里 cssText 会回填 style.display；
  // 脚本里 `el('div','display:none;','')` + `style.display === 'none'` 的组合依赖这一点）。
  const styleObj = {};
  Object.defineProperty(styleObj, 'cssText', {
    get() { return styleObj._css || ''; },
    set(v) {
      styleObj._css = String(v);
      // cssText 里的每条声明都回填到 style 对象（如 height / min-height → minHeight），
      // 否则断言 style.height / style.minHeight 在 stub 里永远是 undefined（AC-59 依赖）。
      String(styleObj._css).split(';').forEach((decl) => {
        const i = decl.indexOf(':');
        if (i <= 0) return;
        const raw = decl.slice(0, i).trim().toLowerCase();
        if (!raw || raw.charAt(0) === '-') return;
        const prop = raw.replace(/-([a-z])/g, (mm, c) => c.toUpperCase());
        if (prop === 'cssText') return;
        styleObj[prop] = decl.slice(i + 1).trim();
      });
    }
  });
  const el = {
    tagName: (tag || 'div').toUpperCase(),
    style: styleObj,
    dataset: {},
    children: [],
    textContent: '',
    _html: '',
    value: '',
    checked: false,
    disabled: false,
    title: '',
    className: '',
    attrs: {},
    parentNode: null,
    width: 1200,
    height: 800,
    classList: {
      add() {}, remove() {}, toggle() {}, contains() { return false; },
      replace() {}, toString() { return ''; }
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { if (c) { this.children.push(c); c.parentNode = this; } return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
    insertBefore(c) { if (c) { this.children.unshift(c); c.parentNode = this; } return c; },
    append(...cs) { cs.forEach((c) => this.appendChild(c)); },
    // querySelector/querySelectorAll 走真实子树（只支持本脚本用到的 `[attr]` / `[attr="v"]` 形式），
    // 这样 switchTab 的 tabs/pages 遍历与 runtime.panels 的钩子查找在 stub 里也真实生效。
    querySelector(sel) { return matchSelector(this, sel)[0] || null; },
    querySelectorAll(sel) { return matchSelector(this, sel); },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener() {},
    dispatch(type, ev) {
      (listeners[type] || []).slice().forEach((fn) => {
        try { fn(ev || { target: this, preventDefault() {}, stopPropagation() {} }); } catch (e) { /* ignore */ }
      });
    },
    click() { this.dispatch('click'); },
    focus() {}, blur() {},
    getContext() { return null; },
    toDataURL() { return ''; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800 }; },
    get firstChild() { return this.children[0] || null; },
    get lastChild() { return this.children[this.children.length - 1] || null; },
    get childNodes() { return this.children; },
    get clientWidth() { return 1200; },
    get clientHeight() { return 800; }
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._html; },
    set(v) { this._html = String(v); if (this._html === '') this.children.length = 0; }
  });
  created.push(el);
  return el;
}

export function findByAttr(name) {
  return created.filter((e) => e.attrs && Object.prototype.hasOwnProperty.call(e.attrs, name));
}

export function clearCreated() { created.length = 0; }

export function loadHelper(globals = {}) {
  const src = fs.readFileSync(SRC_PATH, 'utf8');
  const store = {};

  const documentStub = {
    readyState: 'complete',
    createElement: (tag) => makeEl(tag),
    createElementNS: (ns, tag) => makeEl(tag),
    createTextNode: (t) => { const e = makeEl('#text'); e.textContent = String(t); return e; },
    body: makeEl('body'),
    head: makeEl('head'),
    documentElement: makeEl('html'),
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return makeEl('div'); },
    querySelectorAll() { return []; },
    getElementById() { return null; },
    getElementsByTagName() { return []; },
    hidden: false,
    visibilityState: 'visible',
    title: ''
  };

  const localStorageStub = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    clear: () => { Object.keys(store).forEach((k) => delete store[k]); },
    // 0.2.46：加星/关注要枚举本地 Storage（alliance_war_collect<roleId>），stub 需要 length/key。
    get length() { return Object.keys(store).length; },
    key: (i) => Object.keys(store)[Number(i)] || null
  };

  const sandbox = {
    console,
    document: documentStub,
    localStorage: localStorageStub,
    navigator: { userAgent: 'stub', platform: 'stub' },
    location: { href: 'https://www.wanyiwan.top/game/sgbhsd', origin: 'https://www.wanyiwan.top', hostname: 'www.wanyiwan.top' },
    performance: { now: () => Date.now() },
    setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    GM_getValue: (k, d) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : d),
    GM_setValue: (k, v) => { store[k] = v; },
    GM_registerMenuCommand: () => {},
    GM_info: { script: { version: '0.2.137' } },
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { observe() {} disconnect() {} },
    alert: () => {},
    confirm: () => true,
    fetch: () => Promise.reject(new Error('stub')),
    Promise, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, TypeError,
    Symbol, Map, Set, WeakMap, WeakSet, parseInt, parseFloat, isFinite, isNaN, Infinity, NaN,
    encodeURIComponent, decodeURIComponent, atob: (s) => Buffer.from(String(s), 'base64').toString('binary'),
    btoa: (s) => Buffer.from(String(s), 'binary').toString('base64'),
    innerWidth: 1200, innerHeight: 800, devicePixelRatio: 1,
    addEventListener() {}, removeEventListener() {},
    dispatchEvent() {},
    __sgbhStub: true
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.top = sandbox;
  Object.assign(sandbox, globals);

  const ctx = vm.createContext(sandbox);
  vm.runInContext(src, ctx, { filename: SRC_PATH });
  return sandbox;
}

export { makeEl };
