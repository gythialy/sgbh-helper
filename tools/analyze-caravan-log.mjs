#!/usr/bin/env node
// 马车日志摘要：把 helper 导出的 JSONL 压成一份紧凑摘要（默认 ≤ ~60 行人类可读，--json 给机器读）。
// 逐行流式解析、坏行只计数不崩；不写任何临时文件，原始日志行不会打印出来。
//
// 用法：node tools/analyze-caravan-log.mjs <log.jsonl> [--json]
import fs from 'node:fs';
import readline from 'node:readline';
import path from 'node:path';

const TAGS = {
  candidates: 'caravan/candidates',
  protoMerge: 'caravan/proto-merge',
  locReq: 'caravan/location-request',
  locReply: 'caravan/location-reply',
  detailReply: 'caravan/detail-reply'
};
const TOP_IDS = 5;
const TOP_ITEMS = 5;

function usage(msg) {
  if (msg) process.stderr.write('analyze-caravan-log: ' + msg + '\n');
  process.stderr.write('usage: node tools/analyze-caravan-log.mjs <log.jsonl> [--json]\n');
  process.exit(1);
}

function emptyStats(file) {
  return {
    file: file,
    runId: '',
    lines: 0,
    badLines: 0,
    firstTime: '',
    lastTime: '',
    candidates: { last: null, totalMin: null, totalMax: null, dist: {}, count: 0 },
    protoMerge: { last: null, count: 0 },
    locReq: { sends: 0, summaries: 0, throttled: 0, skipped: 0, roundCap: 0, reasons: {}, ids: new Map(), failSkips: 0, unbound: 0 },
    locReply: { count: 0, zero: 0, one: 0, other: 0, noStatus: 0, errs: {}, routeSaved: 0, backoffApplied: 0 },
    detailReply: 0,
    compareGrid: { x: { match: 0, mismatch: 0 }, y: { match: 0, mismatch: 0 } }
  };
}

function bump(map, key) {
  const k = String(key);
  map[k] = (map[k] || 0) + 1;
}

// 各来源各品质取「出现过的最大值」：逐拍累计值会反复重记，取峰值才是真实分布。
function mergeDistMax(dist, bySource) {
  if (!bySource || typeof bySource !== 'object') return;
  for (const src of Object.keys(bySource)) {
    const bag = bySource[src];
    if (!bag || typeof bag !== 'object') continue;
    if (!dist[src]) dist[src] = {};
    for (const q of Object.keys(bag)) {
      const v = Number(bag[q]);
      if (!Number.isFinite(v)) continue;
      dist[src][q] = Math.max(dist[src][q] || 0, v);
    }
  }
}

function onRecord(st, o) {
  const fields = (o.fields && typeof o.fields === 'object') ? o.fields : {};
  const tag = String(o.tag || '');
  const msg = String(o.message || '');
  if (!st.runId && o.runId) st.runId = String(o.runId);
  if (!st.firstTime && o.time) st.firstTime = String(o.time);
  if (o.time) st.lastTime = String(o.time);

  if (tag === TAGS.candidates) {
    const c = st.candidates;
    c.count++;
    c.last = fields;
    const total = Number(fields.total);
    if (Number.isFinite(total)) {
      c.totalMin = c.totalMin === null ? total : Math.min(c.totalMin, total);
      c.totalMax = c.totalMax === null ? total : Math.max(c.totalMax, total);
    }
    mergeDistMax(c.dist, fields.qualityDistBySource);
    return;
  }
  if (tag === TAGS.protoMerge) {
    st.protoMerge.count++;
    st.protoMerge.last = fields;
    mergeDistMax(st.candidates.dist, fields.qualityDistBySource);
    return;
  }
  if (tag === TAGS.detailReply) { st.detailReply++; return; }
  if (tag === TAGS.locReq) {
    const r = st.locReq;
    const mask = String(fields.wagonIdMask || '');
    if (mask !== '') {
      r.sends++;
      r.ids.set(mask, (r.ids.get(mask) || 0) + 1);
    } else if (/not bound/.test(msg)) {
      r.unbound++;
    } else {
      r.summaries++;
      // 每拍（每轮）的计数会重复出现，取峰值才是真实单拍量。
      r.throttled = Math.max(r.throttled, Number(fields.throttled) || 0);
      r.skipped = Math.max(r.skipped, Number(fields.skipped) || 0);
      r.roundCap = Math.max(r.roundCap, Number(fields.roundCap) || 0);
      if (fields.reasons && typeof fields.reasons === 'object') {
        for (const k of Object.keys(fields.reasons)) {
          const v = Number(fields.reasons[k]);
          if (Number.isFinite(v)) r.reasons[k] = Math.max(r.reasons[k] || 0, v);
        }
      }
    }
    return;
  }
  if (tag === TAGS.locReply) {
    const r = st.locReply;
    r.count++;
    const status = fields.status;
    if (status === 0) r.zero++;
    else if (status === 1) r.one++;
    else if (typeof status === 'number') r.other++;
    else r.noStatus++;
    const err = String(fields.err || '');
    if (err !== '') bump(r.errs, err);
    if (fields.routeSaved === true) r.routeSaved++;
    if (typeof fields.failBackoffMs === 'number' && fields.failBackoffMs > 0) r.backoffApplied++;
    return;
  }
  if (tag === 'compare/caravan-grid-x' || tag === 'compare/caravan-grid-y') {
    const g = tag.endsWith('-x') ? st.compareGrid.x : st.compareGrid.y;
    if (fields.state === 'mismatch') g.mismatch++;
    else if (fields.state === 'match') g.match++;
  }
}

async function collect(file) {
  const st = emptyStats(file);
  const stream = fs.createReadStream(file, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of rl) {
      const text = line.trim();
      if (text === '') continue;
      st.lines++;
      let o = null;
      try { o = JSON.parse(text); } catch (e) { st.badLines++; continue; }
      if (!o || typeof o !== 'object') { st.badLines++; continue; }
      try { onRecord(st, o); } catch (e) { st.badLines++; }
    }
  } finally {
    rl.close();
    stream.destroy();
  }
  return st;
}

// 分布里 unknown 桶的合计数；已知非传奇 = filteredNonLegendary - unknown。
function unknownFromDist(dist) {
  let n = 0;
  for (const src of Object.keys(dist || {})) {
    const v = Number((dist[src] || {}).unknown);
    if (Number.isFinite(v)) n += v;
  }
  return n;
}

function splitFiltered(filteredNonLegendary, unknown) {
  const f = Number(filteredNonLegendary);
  if (!Number.isFinite(f)) return { known: null, unknown: unknown || 0 };
  return { known: Math.max(0, f - (unknown || 0)), unknown: unknown || 0 };
}

function numOrDash(v) {
  return (typeof v === 'number' && Number.isFinite(v)) ? v : '-';
}

function summarize(st) {
  const c = st.candidates.last || {};
  const pm = st.protoMerge.last || {};
  const ids = [...st.locReq.ids.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  const items = Array.isArray(c.items) ? c.items.slice(0, TOP_ITEMS) : [];
  const unknown = unknownFromDist(st.candidates.dist);
  const candSplit = splitFiltered(c.filteredNonLegendary, unknown);
  return {
    file: st.file,
    runId: st.runId,
    lines: st.lines,
    badLines: st.badLines,
    timeRange: { from: st.firstTime, to: st.lastTime },
    candidates: {
      records: st.candidates.count,
      total: numOrDash(c.total),
      totalMin: st.candidates.totalMin,
      totalMax: st.candidates.totalMax,
      listed: numOrDash(c.listed),
      goldCount: numOrDash(c.goldCount),
      discovered: numOrDash(c.discovered),
      filteredNonLegendary: numOrDash(c.filteredNonLegendary),
      filteredKnownNonLegendary: numOrDash(candSplit.known),
      filteredUnknownQuality: numOrDash(candSplit.unknown),
      panelSkipped: numOrDash(c.panelSkipped),
      qualityDistBySource: st.candidates.dist,
      items: items.map((it) => ({ quality: numOrDash(it && it.quality), metaId: String((it && it.metaId) || ''), caravanIdMask: String((it && it.caravanIdMask) || '') }))
    },
    protoMerge: {
      records: st.protoMerge.count,
      protoCount: numOrDash(pm.protoCount),
      protoLegendary: numOrDash(pm.protoLegendary),
      protoKept: numOrDash(pm.protoKept),
      textCount: numOrDash(pm.textCount),
      discovered: numOrDash(pm.discovered),
      filteredNonLegendary: numOrDash(pm.filteredNonLegendary),
      filteredKnownNonLegendary: numOrDash(splitFiltered(pm.filteredNonLegendary, unknown).known),
      filteredUnknownQuality: numOrDash(splitFiltered(pm.filteredNonLegendary, unknown).unknown)
    },
    locationRequest: {
      sends: st.locReq.sends,
      unbound: st.locReq.unbound,
      summaries: st.locReq.summaries,
      throttled: st.locReq.throttled,
      skipped: st.locReq.skipped,
      roundCap: st.locReq.roundCap,
      reasons: st.locReq.reasons,
      failBackoffSkips: st.locReq.reasons['fail-backoff'] || 0,
      distinctWagons: st.locReq.ids.size,
      topWagonIds: ids.slice(0, TOP_IDS).map(([id, n]) => ({ wagonIdMask: id, sends: n }))
    },
    locationReply: {
      count: st.locReply.count,
      statusCounts: { zero: st.locReply.zero, one: st.locReply.one, other: st.locReply.other, noStatus: st.locReply.noStatus },
      errs: st.locReply.errs,
      routeSaved: st.locReply.routeSaved,
      backoffApplied: st.locReply.backoffApplied
    },
    detailReply: st.detailReply,
    compareCaravanGrid: {
      x: st.compareGrid.x,
      y: st.compareGrid.y,
      mismatch: st.compareGrid.x.mismatch + st.compareGrid.y.mismatch
    }
  };
}

function kv(obj) {
  const parts = [];
  for (const k of Object.keys(obj || {})) parts.push(k + '=' + obj[k]);
  return parts.length === 0 ? '-' : parts.join(' ');
}

function distText(dist) {
  const srcs = Object.keys(dist || {});
  if (srcs.length === 0) return '-';
  return srcs.map((s) => s + '{' + kv(dist[s]) + '}').join(' ');
}

function lines(report) {
  const out = [];
  const at = (label, obj) => out.push('  ' + label + ': ' + kv(obj));
  out.push('file: ' + report.file);
  out.push('runId: ' + (report.runId || '-') + ' | lines: ' + report.lines + ' | badLines: ' + report.badLines +
    ' | time: ' + (report.timeRange.from || '?') + '–' + (report.timeRange.to || '?'));
  const c = report.candidates;
  out.push('[caravan/candidates] records=' + c.records);
  at('latest', {
    total: c.total, listed: c.listed, goldCount: c.goldCount, discovered: c.discovered,
    filteredNonLegendary: c.filteredNonLegendary, filteredKnownNonLegendary: c.filteredKnownNonLegendary,
    filteredUnknownQuality: c.filteredUnknownQuality, panelSkipped: c.panelSkipped
  });
  out.push('  totalMin/Max: ' + (c.totalMin === null ? '-' : c.totalMin) + '/' + (c.totalMax === null ? '-' : c.totalMax));
  out.push('  qualityDistBySource: ' + distText(c.qualityDistBySource));
  out.push('  items(' + c.items.length + '): ' + (c.items.length === 0 ? '-' :
    c.items.map((it) => 'q' + it.quality + ':' + (it.metaId || '?') + ':' + (it.caravanIdMask || '?')).join(' ')));
  const p = report.protoMerge;
  out.push('[caravan/proto-merge] records=' + p.records);
  at('latest', {
    protoCount: p.protoCount, protoLegendary: p.protoLegendary, protoKept: p.protoKept, textCount: p.textCount,
    discovered: p.discovered, filteredNonLegendary: p.filteredNonLegendary,
    filteredKnownNonLegendary: p.filteredKnownNonLegendary, filteredUnknownQuality: p.filteredUnknownQuality
  });
  const lr = report.locationRequest;
  out.push('[caravan/location-request] sends=' + lr.sends + ' unbound=' + lr.unbound + ' summaries=' + lr.summaries +
    ' throttled=' + lr.throttled + ' skipped=' + lr.skipped + ' roundCap=' + lr.roundCap);
  out.push('  reasons: ' + kv(lr.reasons) + ' | failBackoffSkips=' + lr.failBackoffSkips);
  out.push('  distinctWagons: ' + lr.distinctWagons + ' | top: ' +
    (lr.topWagonIds.length === 0 ? '-' : lr.topWagonIds.map((x) => x.wagonIdMask + '×' + x.sends).join(' ')));
  const ly = report.locationReply;
  out.push('[caravan/location-reply] count=' + ly.count + ' | statusCounts: zero=' + ly.statusCounts.zero +
    ' one=' + ly.statusCounts.one + ' other=' + ly.statusCounts.other + ' noStatus=' + ly.statusCounts.noStatus);
  out.push('  errs: ' + kv(ly.errs));
  out.push('  routeSaved=' + ly.routeSaved + ' | backoffApplied=' + ly.backoffApplied);
  out.push('[caravan/detail-reply] count=' + report.detailReply);
  const cg = report.compareCaravanGrid;
  out.push('[compare/caravan-grid-*] x: match=' + cg.x.match + ' mismatch=' + cg.x.mismatch +
    ' | y: match=' + cg.y.match + ' mismatch=' + cg.y.mismatch + ' | mismatchTotal=' + cg.mismatch);
  return out;
}

async function main() {
  const argv = process.argv.slice(2);
  const asJson = argv.indexOf('--json') !== -1;
  const files = argv.filter((a) => a !== '--json');
  if (files.length === 0) usage('missing <log.jsonl>');
  const file = files[0];
  let st0 = null;
  try { st0 = fs.statSync(file); } catch (e) { usage('cannot read ' + file + ': ' + (e && e.code ? e.code : String(e))); }
  if (!st0.isFile()) usage('not a file: ' + file);
  try { fs.accessSync(file, fs.constants.R_OK); } catch (e) { usage('cannot read ' + file + ': ' + (e && e.code ? e.code : String(e))); }

  let st = null;
  try {
    st = await collect(file);
  } catch (e) {
    usage('failed to read ' + file + ': ' + String(e && e.message ? e.message : e));
  }
  const report = summarize(st);
  report.file = path.basename(file);
  if (asJson) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    return;
  }
  process.stdout.write(lines(report).join('\n') + '\n');
}

main().catch((e) => {
  process.stderr.write('analyze-caravan-log: ' + String(e && e.message ? e.message : e) + '\n');
  process.exit(1);
});
