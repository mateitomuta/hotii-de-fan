'use strict';
// Hoții de Fân: server de joc fără dependențe. Totul stă în memorie; nimic nu se scrie pe disc.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const K = Number(process.env.HT_SCALE) || 1;          // doar pentru teste: împarte toate duratele
const sec = s => s * 1000 / K;
const AB = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const STASH = [0, 1, 3, 6], CATCH = 3, CATCH_F = 5, POINT_EVERY = 10, MAXP = 12, NEST_R = 25, STACK_R = 20, SCATTER = 45;
const AW = 1000 / (Number(process.env.HT_AWAY) || 1), AWAY_FREE = 20 * AW, AWAY_MAX = 40 * AW; // 20 s gratis de fiecare dată, apoi 40 s în total pe tură
const MIN_R = 50; // cercul nu coboară sub atâția metri
const games = new Map();
let badCodes = 0; setInterval(() => { badCodes = 0 }, 60000).unref();

const rnd = n => crypto.randomInt(n);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]] } return a };
const M = 111320;
function dist(a, b) { const x = (b.lng - a.lng) * Math.cos((a.lat + b.lat) * Math.PI / 360), y = b.lat - a.lat; return Math.hypot(x, y) * M }
function move(p, m, ang) { return { lat: p.lat + m * Math.cos(ang) / M, lng: p.lng + m * Math.sin(ang) / (M * Math.cos(p.lat * Math.PI / 180)) } }
const point = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 85 && Math.abs(p.lng) <= 180 ? { lat: p.lat, lng: p.lng } : null;
const near = (p, target, r) => p.pos && dist(p.pos, target) <= r + Math.min(p.pos.acc, 20);

function cleanName(n) { return String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) }
function addPlayer(g, name) {
  let base = cleanName(name) || 'Cioara', nm = base, i = 2;
  while (g.players.some(p => p.name === nm)) nm = base.slice(0, 13) + ' ' + i++;
  const p = { id: ++g.nextId, token: crypto.randomBytes(18).toString('base64url'), name: nm, lastAct: 0, seen: Date.now(), left: false };
  reset(p); g.players.push(p); return p;
}
function reset(p) { Object.assign(p, { score: 0, carry: 0, stashed: 0, catches: 0, caught: 0, home: false, away: 0, gone: false, voided: 0, kept: 0, ms: 0, still: null, target: 0, pos: null, outside: 0, guard: 0, lastGather: 0, toast: '' }) }
const active = g => g.players.filter(p => !p.left);

function newGame(name) {
  let code; do code = Array.from({ length: 5 }, () => AB[rnd(32)]).join(''); while (games.has(code));
  const g = { code, phase: 'lobby', players: [], nextId: 0, created: Date.now(), touched: Date.now(), cfg: { strict: true, mode: 'fuga', caught: 'paznic', turn: 5, ping: 60, radius: 200, shrink: false, by: 30, every: 1, center: null, nest: null, stacks: [] } };
  games.set(code, g); const p = addPlayer(g, name); g.host = p.id; return { g, p };
}

function setup(g, c) {
  if (!c) return;
  const o = g.cfg, pick = (v, list, d) => list.includes(v) ? v : d;
  o.mode = pick(c.mode, ['fuga', 'clai'], o.mode);
  o.caught = pick(c.caught, ['paznic', 'cuib'], o.caught);
  o.turn = pick(c.turn, [3, 5, 8, 10, 15, 20], o.turn); o.ping = pick(c.ping, [30, 60, 120, 180], o.ping);
  o.radius = pick(c.radius, [100, 150, 200, 300, 500, 800], o.radius);
  const num = (v, lo, hi, d) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  if (typeof c.strict === 'boolean') o.strict = c.strict;
  if (typeof c.shrink === 'boolean') o.shrink = c.shrink;
  o.by = Math.round(num(c.by, 5, 500, o.by)); o.every = num(c.every, .5, 20, o.every);
  const ce = point(c.center); if (!ce) return;
  const clamp = p => { const d = dist(ce, p); if (d <= o.radius) return p; const f = o.radius * .97 / d; return { lat: ce.lat + (p.lat - ce.lat) * f, lng: ce.lng + (p.lng - ce.lng) * f } };
  o.center = ce; o.nest = clamp(point(c.nest) || ce);
  o.stacks = (Array.isArray(c.stacks) ? c.stacks : []).slice(0, 8).map(point).filter(Boolean).map(clamp);
}

function start(g) {
  const ps = active(g), n = ps.length;
  if (n < 2) return 'Trebuie să fiți cel puțin 2 jucători.';
  if (!g.cfg.center) return 'Pune întâi terenul pe hartă.';
  if (g.cfg.mode === 'clai' && g.cfg.stacks.length < 3) return 'Pune terenul și cel puțin 3 clăi pe hartă.';
  ps.forEach(reset);
  const k = n >= 8 ? 2 : 1, ord = shuffle(ps.map(p => p.id)), count = Math.ceil(n / k);
  let t = Date.now(); g.turns = [];
  for (let i = 0; i < count; i++) {
    const act = t + sec(SCATTER), end = act + sec(g.cfg.turn * 60);
    g.turns.push({ wardens: Array.from({ length: k }, (_, j) => ord[(i * k + j) % n]), start: t, active: act, end }); g.turns[i].first = [...g.turns[i].wardens]; t = end;
  }
  ps.forEach(p => { p.target = g.cfg.stacks.length ? rnd(g.cfg.stacks.length) : 0 });
  g.phase = 'play'; g.ti = -1; g.feathers = []; g.pingSeq = 0; g.lastTick = 0;
  return '';
}
function finish(g) { g.phase = 'end'; g.feathers = []; g.players.forEach(p => { p.pos = null }) }
// Cercul de acum. În modul fără clăi poate scădea în trepte; la fiecare tură revine la mărimea inițială.
function zone(g, t, now) {
  const o = g.cfg, R = o.radius; if (!o.shrink || o.mode !== 'fuga') return { r: R, next: 0, nextR: R };
  const step = sec(o.every * 60), n = Math.max(0, Math.floor((now - t.active) / step)), at = k => Math.max(Math.min(R, MIN_R), R - k * o.by);
  const next = t.active + (n + 1) * step, more = at(n + 1) < at(n) && next < t.end;
  return { r: at(n), next: more ? next : 0, nextR: more ? at(n + 1) : at(n) };
}

// Dacă pleacă toți paznicii, rolul trece la cioara care a păzit cel mai puțin.
function fixWardens(g, t) {
  t.wardens = t.wardens.filter(id => active(g).some(p => p.id === id));
  if (t.wardens.length) return;
  const c = active(g).sort((a, b) => a.guard - b.guard)[0];
  if (c) { c.carry = 0; c.home = false; t.wardens = [c.id]; t.first = [c.id] }
}
const joins = g => g.cfg.mode === 'fuga' && g.cfg.caught === 'paznic';
// Cu cât rămân mai puține ciori libere, cu atât valorează mai mult fiecare 10 secunde.
const crowsLeft = (g, t) => active(g).filter(p => !t.wardens.includes(p.id)).length;
function rate(g, t) { const n = crowsLeft(g, t); return !joins(g) || n >= t.crows ? 1 : [5, 5, 3, 2][n] || 1 }
// Când nu mai e nicio cioară liberă, tura se încheie pe loc și restul programului se mută mai devreme.
function endTurnEarly(g, t, now) {
  const d = t.end - now; t.end = now;
  for (const u of g.turns.slice(g.ti + 1)) { u.start -= d; u.active -= d; u.end -= d }
  for (const p of active(g)) p.toast = 'Toate ciorile au fost prinse!';
}
// Modul fără clăi: 0 = tocmai te-ai mutat, 3 = stai de mult în același loc.
const stillLevel = (p, now) => p.still ? Math.min(3, Math.floor((now - p.still.t) / sec(60))) : 0;
function snapshot(g, now) {
  const t = g.turns[g.ti], R = g.cfg.radius;
  return active(g).filter(p => !t.wardens.includes(p.id) && !p.home && p.pos).map(p => {
    // Cu cât duci mai mult, cu atât urma e mai precisă. Poziția reală nu pleacă niciodată exact, decât la 3 paie.
    const r = Math.max(8, Math.min(1, R / 250) * [90, 50, 25, 8][g.cfg.mode === 'fuga' ? (p.outside ? 3 : stillLevel(p, now)) : p.carry]);
    const c = move(p.pos, Math.sqrt(Math.random()) * r * .9, Math.random() * 2 * Math.PI);
    return { name: p.name, lat: c.lat, lng: c.lng, r: Math.round(r), carry: p.carry, old: now - p.pos.t > sec(25) };
  });
}
function tick(g, now) {
  if (g.phase !== 'play') return;
  if (active(g).length < 2 || now >= g.turns[g.turns.length - 1].end) return finish(g);
  const i = g.turns.findIndex(t => now < t.end), t = g.turns[i];
  if (i !== g.ti) {
    g.ti = i; g.feathers = []; g.pingAt = 0; g.nextPing = t.active + sec(g.cfg.ping);
    fixWardens(g, t); t.crows = crowsLeft(g, t);
    for (const p of active(g)) { p.home = false; p.outside = 0; p.still = null; p.away = 0; p.gone = false; if (t.wardens.includes(p.id)) { p.carry = 0; p.guard++ } }
  }
  if (joins(g) && now >= t.active && !active(g).some(p => !t.wardens.includes(p.id))) { endTurnEarly(g, t, now); return tick(g, now) }
  const z = zone(g, t, now), worth = rate(g, t);
  while (now >= g.nextPing) {
    g.feathers = snapshot(g, now); g.pingAt = now; g.pingSeq++; g.nextPing += sec(g.cfg.ping);
  }
  const dt = g.lastTick && now > t.active ? Math.min(now - Math.max(g.lastTick, t.active), 5000) : 0; g.lastTick = now;
  for (const p of active(g)) {
    if (now <= t.active || t.wardens.includes(p.id)) continue;
    // Telefon blocat, altă aplicație, fără internet sau fără GPS: pentru server arată la fel.
    const gap = now - Math.max(t.active, Math.min(p.seen, p.pos ? p.pos.t : 0));
    if (gap > AWAY_FREE) {
      p.gone = true; p.away += dt;
      if (g.cfg.strict && p.away >= AWAY_MAX) {
        const had = p.score; p.away = 0; p.score = 0; p.ms = 0; p.voided++;
        p.toast = 'Telefonul tău nu a trimis poziția prea mult timp: ai pierdut toate punctele.';
        if (had) for (const q of active(g)) if (q !== p) q.toast = p.name + ' și-a pierdut punctele: telefonul nu a mai trimis poziția.';
      }
    } else if (p.gone) {
      p.gone = false;
      if (g.cfg.strict && !p.toast) p.toast = 'Ai revenit. Mai poți lipsi ' + Math.ceil((AWAY_MAX - p.away) / AW) + ' s în tura asta, apoi pierzi toate punctele.';
    }
  }
  for (const p of active(g)) {
    if (!p.pos || t.wardens.includes(p.id)) continue;
    if (p.home && near(p, g.cfg.nest, NEST_R)) { p.home = false; p.toast = 'Ești liberă. Zboară!' }
    if (g.cfg.mode === 'fuga') {
      if (!p.still || dist(p.pos, p.still) > Math.max(30, Math.min(p.pos.acc, 60))) p.still = { lat: p.pos.lat, lng: p.pos.lng, t: now };
      p.safe = !joins(g) && dist(p.pos, g.cfg.nest) <= NEST_R; // când prinșii devin paznici, cuibul e doar punct de start
      p.outside = !p.safe && dist(p.pos, g.cfg.center) > z.r + 25 ? p.outside || now : 0;
      // Fără puncte la cuib, în afara câmpului, când ești prinsă sau când telefonul nu mai trimite poziția.
      p.earning = !p.home && !p.outside && !p.safe && !p.gone;
      if (p.earning && dt > 0) { p.kept += dt; p.ms += dt * worth; while (p.ms >= sec(POINT_EVERY)) { p.ms -= sec(POINT_EVERY); p.score++ } }
      continue;
    }
    if (dist(p.pos, g.cfg.center) > g.cfg.radius + 25) {
      if (!p.outside) p.outside = now;
      else if (p.carry && now - p.outside > sec(20)) { p.carry--; p.outside = now; p.toast = 'Ești în afara câmpului: vântul ți-a luat un pai.' }
    } else p.outside = 0;
  }
}

function act(g, p, a, now) {
  const host = g.host === p.id;
  if (a.type === 'leave') { p.left = true; p.pos = null; if (host) { const h = active(g)[0]; if (h) g.host = h.id }
    if (g.phase === 'play' && active(g).length >= 2 && g.ti >= 0) fixWardens(g, g.turns[g.ti]); return }
  if (host && g.phase === 'lobby') {
    if (a.type === 'setup') return setup(g, a.cfg);
    if (a.type === 'kick') { const q = g.players.find(x => x.id === a.id && x !== p); if (q) q.left = true; return }
    if (a.type === 'start') { const e = start(g); if (e) p.toast = e; else tick(g, now); return }
  }
  if (host && g.phase === 'end' && a.type === 'again') { g.players = active(g); g.players.forEach(reset); g.phase = 'lobby'; return }
  if (g.phase !== 'play') return;
  const t = g.turns[g.ti]; if (!t || t.wardens.includes(p.id)) return;
  if (g.cfg.mode === 'fuga' && a.type !== 'caught') return;
  if (a.type === 'gather') {
    if (p.home || p.carry >= 3 || now - p.lastGather < sec(4)) return;
    if (!near(p, g.cfg.stacks[p.target], STACK_R)) { p.toast = 'Ești prea departe de claie.'; return }
    p.carry++; p.lastGather = now; p.target = (p.target + 1 + rnd(g.cfg.stacks.length - 1)) % g.cfg.stacks.length;
  } else if (a.type === 'stash') {
    if (p.home || !p.carry) return;
    if (!near(p, g.cfg.nest, NEST_R)) { p.toast = 'Ești prea departe de cuib.'; return }
    p.score += STASH[p.carry]; p.stashed += p.carry; p.carry = 0;
  } else if (a.type === 'caught') {
    if (p.home || now < t.active) return;
    if (!joins(g) && p.pos && dist(p.pos, g.cfg.nest) <= NEST_R) { p.toast = 'La cuib nu te poate prinde nimeni.'; return }
    p.carry = 0; p.caught++; p.home = !joins(g);
    const last = joins(g) && t.crows > 1 && crowsLeft(g, t) === 1 ? 2 : 1; // ultima cioară valorează dublu
    const pts = g.cfg.mode === 'fuga' ? CATCH_F : CATCH;
    for (const w of active(g)) if (t.wardens.includes(w.id)) { const k = (t.first.includes(w.id) ? pts : 2) * last; w.score += k; w.catches++; w.toast = p.name + ' e prinsă: +' + k }
    if (joins(g)) { t.wardens.push(p.id); g.feathers = g.feathers.filter(f => f.name !== p.name) }
  }
}

function view(g, p, now) {
  const v = { now, code: g.code, phase: g.phase, ack: p.lastAct, host: g.host === p.id, cfg: g.cfg, me: { id: p.id, name: p.name, score: p.score }, toast: p.toast,
    players: active(g).map(q => ({ id: q.id, name: q.name, host: g.host === q.id, on: now - q.seen < 15000, ...(g.phase === 'end' ? { score: q.score, stashed: q.stashed, catches: q.catches, caught: q.caught, kept: q.kept * K, voided: q.voided } : {}) })) };
  p.toast = '';
  if (g.phase === 'play') {
    const t = g.turns[g.ti], w = t.wardens.includes(p.id);
    v.turn = { i: g.ti, n: g.turns.length, active: t.active, end: t.end, wardens: active(g).filter(q => t.wardens.includes(q.id)).map(q => q.name) };
    v.zone = zone(g, t, now); v.crows = crowsLeft(g, t); v.rate = rate(g, t); v.pingSeq = g.pingSeq; v.nextPing = g.nextPing;
    Object.assign(v.me, { warden: w, carry: p.carry, home: p.home, target: p.target, catches: p.catches, outside: !!p.outside, gps: !!p.pos, kept: p.kept * K, level: stillLevel(p, now), safe: !!p.safe, earning: !!p.earning });
    if (w) Object.assign(v, { feathers: g.feathers, pingAt: g.pingAt, crowsOut: active(g).filter(q => !t.wardens.includes(q.id) && !q.home).length });
  }
  return v;
}

function api(route, b) {
  const now = Date.now();
  if (route === 'new') { if (games.size >= 200) return [503, { err: 'Serverul e plin. Încearcă mai târziu.' }]; const { g, p } = newGame(b.name); return [200, { code: g.code, token: p.token }] }
  if (badCodes > 100) return [429, { err: 'Prea multe coduri greșite. Așteaptă un minut.' }];
  const g = games.get(String(b.code || '').toUpperCase());
  if (!g) { badCodes++; return [404, { err: 'Nu există niciun joc cu acest cod.', gone: true }] }
  if (route === 'join') {
    if (g.phase !== 'lobby') return [409, { err: 'Jocul a început deja. Așteaptă runda următoare.' }];
    if (active(g).length >= MAXP) return [409, { err: 'Jocul e plin.' }];
    return [200, { code: g.code, token: addPlayer(g, b.name).token }];
  }
  const p = g.players.find(q => q.token === b.token);
  if (!p || p.left) return [403, { err: 'Nu mai ești în acest joc.', gone: true }];
  p.seen = g.touched = now;
  const pos = point(b.pos);
  if (pos && g.phase === 'play') p.pos = { ...pos, acc: Math.min(500, Math.max(0, Number(b.pos.acc) || 50)), t: now - Math.min(120000, Math.max(0, Number(b.pos.age) || 0)) };
  tick(g, now);
  for (const a of (Array.isArray(b.acts) ? b.acts : []).slice(0, 10)) if (a && Number.isFinite(a.id) && a.id > p.lastAct) { p.lastAct = a.id; act(g, p, a, now) }
  tick(g, now);
  if (p.left) return [200, { left: true }];
  return [200, view(g, p, now)];
}

const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/leaflet.js': ['leaflet.js', 'text/javascript; charset=utf-8'], '/leaflet.css': ['leaflet.css', 'text/css; charset=utf-8'], '/leaflet-LICENSE.txt': ['leaflet-LICENSE.txt', 'text/plain; charset=utf-8'] };
const HEAD = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Permissions-Policy': 'geolocation=(self), screen-wake-lock=(self)', 'Cache-Control': 'no-cache',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'"
};
http.createServer((req, res) => {
  const send = (s, type, body) => { res.writeHead(s, { ...HEAD, 'Content-Type': type }); res.end(body) };
  const url = req.url.split('?')[0], json = (s, o) => send(s, 'application/json; charset=utf-8', JSON.stringify(o));
  if (req.method === 'GET') {
    const f = Object.hasOwn(FILES, url) && FILES[url]; if (!f) return send(404, 'text/plain', '404');
    return fs.readFile(path.join(__dirname, 'public', f[0]), (e, d) => e ? send(500, 'text/plain', '500') : send(200, f[1], d));
  }
  const m = /^\/api\/(new|join|sync)$/.exec(url);
  if (req.method !== 'POST' || !m) return send(404, 'text/plain', '404');
  let body = '', big = false;
  req.setEncoding('utf8');
  req.on('data', d => { body += d; if (body.length > 20000 && !big) { big = true; json(413, { err: 'Mesaj prea mare.' }); req.destroy() } });
  req.on('end', () => {
    if (big) return; let b; try { b = JSON.parse(body) } catch { return json(400, { err: 'Cerere greșită.' }) }
    if (!b || typeof b !== 'object') return json(400, { err: 'Cerere greșită.' });
    try { json(...api(m[1], b)) } catch (e) { console.error(e); json(500, { err: 'Eroare de server.' }) }
  });
}).listen(PORT, () => console.log('Hoții de Fân merge pe http://localhost:' + PORT));

setInterval(() => { const now = Date.now(); for (const [c, g] of games) { try { tick(g, now) } catch (e) { console.error(e) } if (now - g.touched > 45 * 60000) games.delete(c) } }, 1000);
