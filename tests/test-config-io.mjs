// 配置导入导出：envelope 校验 8 个错误码 / merge / replace / 出征队列并集同引用
import { makeGameEnv, bootHelper } from './env.mjs';
import { findByAttr } from './harness.mjs';

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; failures.push(name); console.log('  FAIL  ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + JSON.stringify(a) + ' === ' + JSON.stringify(b) + ')'); }

const env = makeGameEnv();
const ctx = bootHelper(env);
const IO = ctx.h.ConfigIO;

function envText(over) {
  const base = { kind: 'sgbh-config', schema: 1, scriptVersion: '0.2.x', exportedAt: 1700000000000, profileKey: '900001', profileLabel: '900***001', isDefault: false, config: { caravan: { enabled: true, topN: 3 } } };
  return JSON.stringify(Object.assign(base, over || {}));
}

console.log('\n=== A: envelope 校验 ===');
eq(IO.parseEnvelope('').code, 'E_EMPTY', 'A1 空文本 → E_EMPTY');
eq(IO.parseEnvelope('   ').code, 'E_EMPTY', 'A2 空白 → E_EMPTY');
eq(IO.parseEnvelope('x'.repeat(IO.MAX_BYTES + 1)).code, 'E_TOO_LARGE', 'A3 超过 1MiB → E_TOO_LARGE');
eq(IO.parseEnvelope('{bad json').code, 'E_PARSE', 'A4 非法 JSON → E_PARSE');
eq(IO.parseEnvelope(envText({ kind: 'other' })).code, 'E_KIND', 'A5 kind 不对 → E_KIND');
[0, -1, 1.5, '1', 2, undefined].forEach((v, i) => {
  eq(IO.parseEnvelope(envText({ schema: v })).code, 'E_SCHEMA_UNSUPPORTED', 'A6.' + (i + 1) + ' schema=' + JSON.stringify(v) + ' → E_SCHEMA_UNSUPPORTED');
});
eq(IO.parseEnvelope(envText({ config: null })).code, 'E_CONFIG_MISSING', 'A7 config 缺失 → E_CONFIG_MISSING');
eq(IO.parseEnvelope(envText({ config: [] })).code, 'E_CONFIG_MISSING', 'A8 config 是数组 → E_CONFIG_MISSING');
const okEnv = IO.parseEnvelope(envText());
eq(okEnv.ok, true, 'A9 合法 envelope → ok');
eq(okEnv.config.caravan.topN, 3, 'A10 返回 config 内容');
ok(IO.errTextOf('E_KIND').indexOf('sgbh') !== -1, 'A11 错误码有中文文案');

console.log('\n=== B: buildEnvelope / merge / replace ===');
const built = IO.buildEnvelope({ caravan: { enabled: true, topN: 5 } }, false, { scriptVersion: 'x', profileKey: '900001' });
const back = IO.parseEnvelope(built);
eq(back.ok, true, 'B1 自己生成的 envelope 可解析');
eq(back.envelope.kind, 'sgbh-config', 'B2 kind=sgbh-config');
eq(back.envelope.schema, 1, 'B3 schema=1');
eq(back.envelope.profileKey, '900001', 'B4 带 profileKey');
ok(!/netLatency|quickGather|logLevel|bindings/.test(built), 'B5 全局键不进 envelope');

const merged = IO.mergeInto({ caravan: { enabled: false, topN: 9 }, chatAt: { enabled: false }, wheel: { enabled: true, step: 30 } }, { caravan: { topN: 3 }, chatAt: { enabled: true } }, 'merge');
eq(merged.ok, true, 'B6 merge ok');
eq(merged.config.chatAt.enabled, true, 'B7 merge 覆盖导入值（chatAt.enabled）');
eq(merged.config.caravan.topN, undefined, 'B7b 已废弃的 caravan.topN 不再进配置（本地/导入两侧都忽略）');
eq(merged.config.caravan.enabled, false, 'B8 merge 保留本地缺失键');
eq(merged.config.wheel.step, 30, 'B9 merge 保留其它对象');
const replaced = IO.mergeInto({ caravan: { enabled: false, topN: 9 } }, { caravan: { topN: 3 } }, 'replace');
eq(replaced.config.caravan.enabled, false, 'B10 replace 整体替换（normalizeProfile 补默认 false）');

const shared = IO.mergeInto({ mobHunt: { presetIds: ['1|1'] }, campRaid: { presetIds: ['1|2'] } }, { mobHunt: { presetIds: ['1|3'] } }, 'merge');
ok(Array.isArray(shared.config.mobHunt.presetIds), 'B11 出征队列是数组');
eq(shared.config.mobHunt.presetIds === shared.config.campRaid.presetIds, true, 'B12 两份 presetIds 是同一数组引用');
ok(shared.config.mobHunt.presetIds.indexOf('1|1') !== -1 && shared.config.mobHunt.presetIds.indexOf('1|3') !== -1, 'B13 presetIds 取并集');

console.log('\n=== C: 配置导入导出卡 —— 锁定态只读预览（AC-58 / R-21-2）===');
{
  const applyBtn = findByAttr('data-sgbh-config-import-apply')[0];
  const okBtn = findByAttr('data-sgbh-config-import-confirm-ok')[0];
  const cancelBtn = findByAttr('data-sgbh-config-import-confirm-cancel')[0];
  const exportBtn = findByAttr('data-sgbh-config-export')[0];
  const pickBtn = findByAttr('data-sgbh-config-import-pick')[0];
  const fileInput = findByAttr('data-sgbh-config-import-file')[0];
  const modes = findByAttr('data-sgbh-config-import-mode');
  const preview = findByAttr('data-sgbh-config-import-preview')[0];
  ok(!!applyBtn && !!okBtn && !!cancelBtn && !!exportBtn && !!pickBtn && !!fileInput && modes.length === 2 && !!preview,
    'C1 导入导出卡控件齐全（导出 / 选文件 / 文件控件 / 预览 / 两枚模式 / 导入 / 确认替换 / 取消）');
  ok(modes.every((r) => r && r.parentNode && r.parentNode.children && r.parentNode.children[0] === r
      && r.parentNode.children[1] && /^(合并|替换)$/.test(String(r.parentNode.children[1].textContent))),
    'C1b 导入方式单选框排在文字前（label 子节点序 [radio, 文字]）');

  ctx.runtime.locked = true;
  ctx.h.UiPanel.refreshSettingsControls();
  eq(applyBtn.disabled, true, 'C2 锁定态 -import-apply 禁用');
  ok(String(applyBtn.title).indexOf('已锁定') !== -1, 'C3 锁定态 -import-apply title 含「已锁定」');
  eq(okBtn.disabled, true, 'C4 锁定态 -import-confirm-ok 禁用');
  ok(String(okBtn.title).indexOf('已锁定') !== -1, 'C5 锁定态 -import-confirm-ok title 含「已锁定」（R-21-2）');
  eq([exportBtn.disabled, pickBtn.disabled, fileInput.disabled].join('/'), 'false/false/false',
    'C6 锁定态导出 / 选文件按钮 / 文件控件仍可用（读侧不受限）');
  eq(modes.map((m) => m.disabled).join('/'), 'false/false', 'C7 锁定态两枚导入方式单选仍可用');
  eq(cancelBtn.disabled, false, 'C8 锁定态确认块「取消」可用');

  // 锁定态选入一份合法 envelope：照常解析并刷新预览，但不写 runtime.config、不落盘。
  ctx.w.FileReader = function () {
    this.readAsText = function (f) { this.result = String((f && f.text) || ''); if (typeof this.onload === 'function') this.onload(); };
  };
  const goodText = JSON.stringify({
    kind: 'sgbh-config', schema: 1, scriptVersion: '0.2.113', exportedAt: 1700000000000,
    profileKey: '880000002', profileLabel: '880***002', isDefault: false, config: { caravan: { enabled: true, topN: 7 } }
  });
  fileInput.files = [{ name: 'lock.json', text: goodText }];
  fileInput.dispatch('change');
  ok(String(preview.textContent).indexOf('格式版本 v1') !== -1, 'C9 锁定态预览行含格式版本 v1（' + preview.textContent + '）');
  ok(String(preview.textContent).indexOf('880***002') !== -1, 'C10 锁定态预览行含掩码来源档案（880***002）');
  eq(applyBtn.disabled, true, 'C11 锁定态选到合法文件后 -import-apply 仍禁用');
  const beforeLocked = JSON.stringify(ctx.runtime.config);
  applyBtn.click();
  okBtn.click();
  eq(JSON.stringify(ctx.runtime.config) === beforeLocked, true, 'C12 锁定态点导入 / 确认替换不写 runtime.config');

  // 解锁后恢复：两枚写侧按钮可用，title 清空。
  ctx.runtime.locked = false;
  ctx.h.UiPanel.refreshSettingsControls();
  eq(applyBtn.disabled, false, 'C13 解锁后 -import-apply 恢复可用（已有待导入 envelope）');
  eq(okBtn.disabled, false, 'C14 解锁后 -import-confirm-ok 恢复可用');
  eq(okBtn.title, '', 'C15 解锁后 -import-confirm-ok title 清空');
  ok(String(applyBtn.title).indexOf('已锁定') === -1, 'C16 解锁后 -import-apply title 不含「已锁定」');

  // R-21-6（AC-63）：琥珀 confirm 块里的确认按钮用 TW.btnA（覆盖可重新导出恢复），不用红色 btnD。
  const confirmEl = findByAttr('data-sgbh-config-import-confirm')[0] || {};
  const okCls = String(okBtn.className || '');
  ok(/bg-\[#451a03\]/.test(okCls), 'C16-R21-6 确认替换按钮用 TW.btnA：className 含 bg-[#451a03]', okCls);
  ok(!/bg-\[#7f1d1d\]|border-red-900/.test(okCls), 'C16a-R21-6 确认替换按钮不含红色 btnD 配色（bg-[#7f1d1d] / border-red-900）', okCls);
  ok(/bg-\[#451a03\]/.test(String(confirmEl.className || '')), 'C16b-R21-6 确认块本身仍是琥珀 warnBox（同一语义不混两套颜色）',
    confirmEl.className);
  ok(/bg-slate-800/.test(String(cancelBtn.className || '')) && !/bg-\[#451a03\]/.test(String(cancelBtn.className || '')),
    'C16c-R21-6 取消按钮仍是中性 TW.btn（不是琥珀确认按钮）', cancelBtn.className);
}

console.log('\n=== D: envelope 里的加星（rallyStars 随配置一并导出 / 解析）===');
{
  const sbuilt = IO.buildEnvelope({ caravan: { enabled: true } }, false, { scriptVersion: 'x', stars: [
    { roleId: '880000001', name: '星标盟友' },
    { roleId: 'bad', name: 'x' },
    { roleId: ' 880000002 ', name: 'n'.repeat(60) }
  ] });
  const sEnv = JSON.parse(sbuilt);
  ok(Array.isArray(sEnv.rallyStars), 'D1 envelope 带 rallyStars 数组');
  eq(sEnv.rallyStars.length, 2, 'D2 非法 roleId 不导出');
  eq(sEnv.rallyStars[0].roleId, '880000001', 'D3 roleId 原样保留');
  eq(sEnv.rallyStars[1].roleId, '880000002', 'D4 roleId 去空格');
  eq(String(sEnv.rallyStars[1].name).length, 32, 'D5 显示名截断 32 字符');
  eq(JSON.parse(IO.buildEnvelope({}, true, {})).rallyStars.length, 0, 'D6 不传 stars → 空数组');
  const sp = IO.parseEnvelope(sbuilt);
  eq(sp.ok, true, 'D7 带加星的 envelope 照常解析');
  eq(sp.starIds.join(','), '880000001,880000002', 'D8 parseEnvelope 返回 starIds（过滤非法项）');
  eq(IO.parseEnvelope(built).starIds.length, 0, 'D9 不带 rallyStars 的旧 envelope → starIds 空');
  eq(IO.parseEnvelope(envText({ rallyStars: 'x' })).code, 'E_STARS', 'D10 rallyStars 非数组 → E_STARS');
  eq(IO.parseEnvelope(envText({ rallyStars: [{ roleId: 'bad' }] })).starIds.length, 0, 'D11 非法 roleId 的加星条目被过滤');
}

console.log('\n=== E: 配置导入导出卡的加星（随配置一并处理，无独立 UI）===');
{
  const card = findByAttr('data-sgbh-config-io-card')[0];
  const preview = findByAttr('data-sgbh-config-import-preview')[0];
  const applyBtn = findByAttr('data-sgbh-config-import-apply')[0];
  const fileInput = findByAttr('data-sgbh-config-import-file')[0];
  const resultEl = findByAttr('data-sgbh-config-import-result')[0];
  const btnTexts = [];
  (function walk(e) { if (!e || !e.children) return; e.children.forEach((c) => { if (c.tagName === 'BUTTON') btnTexts.push(String(c.textContent)); walk(c); }); })(card);
  ok(btnTexts.indexOf('导出加星') === -1, 'E1 无独立「导出加星」按钮（加星并入配置导入导出）');
  ok(btnTexts.indexOf('导出') !== -1, 'E2 仍有「导出」按钮');

  const withStars = JSON.stringify({ kind: 'sgbh-config', schema: 1, scriptVersion: 'x', exportedAt: 1700000000000,
    profileKey: '', profileLabel: 'default', isDefault: true, config: { caravan: { enabled: true } },
    rallyStars: [{ roleId: '880000001', name: '甲' }, { roleId: '880000002', name: '乙' }] });
  fileInput.files = [{ name: 'with-stars.json', text: withStars }];
  fileInput.dispatch('change');
  ok(String(preview.textContent).indexOf('加星 2 人') !== -1, 'E3 预览行显示「加星 2 人」（' + preview.textContent + '）');
  ok(String(preview.textContent).indexOf('配置项 1 个') !== -1, 'E4 预览行仍显示配置项数');
  ctx.runtime.locked = true;
  ctx.h.UiPanel.refreshSettingsControls();
  eq(applyBtn.disabled, true, 'E5 锁定态 -import-apply 仍禁用（含加星）');
  ctx.runtime.locked = false;
  ctx.h.UiPanel.refreshSettingsControls();
  eq(applyBtn.disabled, false, 'E6 解锁后可导入');
  applyBtn.click();
  ok(String(resultEl.textContent).indexOf('加星：') !== -1, 'E7 结果行带加星计数（' + resultEl.textContent + '）');
  ok(String(resultEl.textContent).indexOf('未在列表2') !== -1, 'E8 无 massDatas → 未在列表 2（' + resultEl.textContent + '）');
  const logs = ctx.findLogs('config/io').filter((l) => (l.fields || {}).op === 'import' && l.fields.star);
  ok(logs.length >= 1 && (logs[logs.length - 1].fields.star || {}).missing === 2, 'E9 config/io import 日志带 star 计数 missing=2');

  // 配置无变化但加星有新增：不算 E_NOOP，结果行带「配置无变化」+ 加星计数
  const origApply = ctx.h.SearchSession._rallyStarApplyIds;
  ctx.h.SearchSession._rallyStarApplyIds = () => ({ applied: 1, existed: 0, missing: 1, invalid: 0, rosterSkipped: 0 });
  const sameCfg = JSON.stringify({ kind: 'sgbh-config', schema: 1, scriptVersion: 'x', exportedAt: 1700000000000,
    profileKey: '', profileLabel: 'default', isDefault: true,
    config: JSON.parse(JSON.stringify(ctx.runtime.config.defaultProfile)),
    rallyStars: [{ roleId: '880000001', name: '甲' }] });
  fileInput.files = [{ name: 'same.json', text: sameCfg }];
  fileInput.dispatch('change');
  applyBtn.click();
  ok(String(resultEl.textContent).indexOf('配置无变化') !== -1 && String(resultEl.textContent).indexOf('加星：新增1') !== -1,
    'E10 配置无变化 + 加星新增 → 成功并显示加星计数（' + resultEl.textContent + '）');
  ctx.h.SearchSession._rallyStarApplyIds = origApply;
}

console.log('\n----------------------------------------');
console.log('配置IO部分结果: PASS ' + pass + ' / FAIL ' + fail);
if (failures.length) console.log('失败项:\n - ' + failures.join('\n - '));
process.exit(fail ? 1 : 0);
