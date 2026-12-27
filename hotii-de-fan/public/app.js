'use strict';
{
const $ = i => document.getElementById(i), KEY = 'hotii-de-fan', M = 111320;
const get = k => { try { return JSON.parse(localStorage.getItem(KEY + k)) } catch { return null } };
const put = (k, v) => { try { v == null ? localStorage.removeItem(KEY + k) : localStorage.setItem(KEY + k, JSON.stringify(v)) } catch {} };
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const mmss = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') };
const dist = (a, b) => Math.hypot((b.lng - a.lng) * Math.cos((a.lat + b.lat) * Math.PI / 360), b.lat - a.lat) * M;
const DIR = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-vest', 'vest', 'nord-vest'];
const dir = (a, b) => DIR[(Math.round(Math.atan2((b.lng - a.lng) * Math.cos(a.lat * Math.PI / 180), b.lat - a.lat) / (Math.PI / 4)) + 8) % 8];

let me = get('s'), S = null, pos = null, posAt = 0, watch = null, off = 0, acts = [], lastId = 0, busy = false, timer = 0, fails = 0;
let cfg = null, map = null, base = null, live = null, meMark = null, meRing = null, baseKey = '', liveKey = '', centred = false, onFix = null, touched = false, placedAcc = 0, sound = false, ac = null, lock = null, seen = {};

/* ---------- mesaje, sunet, ecran aprins ---------- */
let tt = 0; const toast = m => { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => { $('toast').hidden = true }, 4500) };
function buzz() {
  try { navigator.vibrate?.([200, 80, 200]) } catch {}
  if (!sound || !ac) return; const t = ac.currentTime;
  [520, 390].forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(), s = t + i * .18; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(.3, s); g.gain.exponentialRampToValueAtTime(.001, s + .17); o.connect(g).connect(ac.destination); o.start(s); o.stop(s + .18) });
}
async function awake() { if (!me || lock || document.hidden || !navigator.wakeLock) return; try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null }) } catch {} }

/* ---------- locația ---------- */
function gps() {
  return new Promise((ok, no) => {
    if (!window.isSecureContext) return no('Locația merge doar pe o adresă care începe cu https://.');
    if (!navigator.geolocation) return no('Browserul acesta nu poate da locația.');
    if (pos && Date.now() - posAt < 30000) return ok();
    if (watch != null) navigator.geolocation.clearWatch(watch);
    let done = false; const t = setTimeout(() => { if (!done) { done = true; no('Nu găsesc semnal GPS. Ieși la aer liber și încearcă din nou.') } }, 25000);
    const got = p => {
      pos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; posAt = Date.now();
      if (!done) { done = true; clearTimeout(t); ok() } drawMe(); refine(); if (S) paint();
    };
    onFix = got;
    watch = navigator.geolocation.watchPosition(got, e => {
      if (done) { if (e.code === 1) toast('Locația a fost oprită. Pornește-o din setările browserului.'); return }
      if (e.code === 1) { done = true; clearTimeout(t); no('Nu am voie să văd locația. Pe iPhone: Setări, Confidențialitate și securitate, Servicii de localizare, apoi browserul tău. Pe Android: apasă pictograma din stânga adresei, apoi Permisiuni. După aceea reîncarcă pagina.') }
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  });
}
function stopGps() { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; pos = null }

// Când stai nemișcat, telefonul poate tăcea; îi cerem noi o poziție proaspătă.
setInterval(() => { if (watch != null && onFix && S?.phase === 'play' && !document.hidden && Date.now() - posAt > 7000) navigator.geolocation.getCurrentPosition(p => { if (watch != null) onFix(p) }, () => {}, { enableHighAccuracy: true, maximumAge: 0, timeout: 6000 }) }, 7000);

/* ---------- legătura cu serverul ---------- */
async function post(route, body) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 9000);
  try { const r = await fetch('/api/' + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: c.signal }); return await r.json() } finally { clearTimeout(t) }
}
function act(type, more) { lastId = Math.max(Date.now(), lastId + 1); if (type === 'setup') acts = acts.filter(a => a.type !== 'setup'); acts.push({ id: lastId, type, ...more }); sync() }
async function sync() {
  if (!me || busy) return; busy = true; clearTimeout(timer); const mine = me, sent = acts.length;
  try {
    const share = S && S.phase === 'play' && pos ? { ...pos, age: Date.now() - posAt } : null;
    const r = await post('sync', { code: me.code, token: me.token, pos: share, acts });
    if (me !== mine) return;
    if (r.gone || r.left) { quit(r.left ? '' : r.err); return }
    if (r.err) throw new Error(r.err);
    fails = 0; off = r.now - Date.now(); acts = acts.filter(a => a.id > r.ack); S = r; update();
  } catch (e) { fails++; paint() }
  finally { busy = false; clearTimeout(timer); if (me) timer = setTimeout(sync, acts.length > sent ? 0 : Math.min(6000, 1500 + fails * 700)) }
}
function quit(msg) { me = null; S = null; acts = []; cfg = null; put('s', null); stopGps(); lock?.release().catch(() => {}); $('home').hidden = false; $('game').hidden = true; if (msg) fail(msg); if (location.hash) history.replaceState(null, '', location.pathname) }
const fail = m => { $('err').textContent = m; $('err').hidden = !m };

async function enter(route) {
  const name = $('name').value.trim(), code = $('codeIn').value.trim().toUpperCase();
  if (!name) return fail('Scrie-ți numele.');
  if (route === 'join' && !/^[A-Z2-9]{5}$/.test(code)) return fail('Codul are cinci litere sau cifre.');
  fail(''); $('bJoin').disabled = $('bNew').disabled = true; toast('Caut semnal GPS…');
  try { await gps(); const r = await post(route, { name, code }); if (r.err) throw r.err; put('n', name); me = { code: r.code, token: r.token }; put('s', me); $('toast').hidden = true; open() }
  catch (e) { $('toast').hidden = true; stopGps(); fail(typeof e === 'string' ? e : 'Serverul nu răspunde. Încearcă din nou.') }
  finally { $('bJoin').disabled = $('bNew').disabled = false }
}
function open() {
  touched = false; placedAcc = 0;
  $('home').hidden = true; $('game').hidden = false; S = null; seen = {}; baseKey = liveKey = ''; centred = false;
  if (!map) {
    map = L.map('map', { zoomControl: false }).setView(pos || [45.9, 25], pos ? 16 : 6);
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    base = L.layerGroup().addTo(map); live = L.layerGroup().addTo(map);
    new ResizeObserver(() => map.invalidateSize()).observe($('map'));
  }
  drawMe(); awake(); sync();
}

/* ---------- harta ---------- */
const pin = (cls, txt, s = 34) => L.divIcon({ className: 'pin ' + cls, html: esc(txt), iconSize: [s, s] });
function drawMe() {
  if (!map || !pos) return;
  if (!meMark) { meRing = L.circle(pos, { radius: pos.acc, color: '#1769d1', weight: 1, fillOpacity: .1, interactive: false }).addTo(map); meMark = L.marker(pos, { icon: pin('me', '', 20), interactive: false, zIndexOffset: 1000 }).addTo(map) }
  else { meMark.setLatLng(pos); meRing.setLatLng(pos).setRadius(Math.min(pos.acc, 5000)) }
}
function move(p, m, a) { return { lat: p.lat + m * Math.cos(a) / M, lng: p.lng + m * Math.sin(a) / (M * Math.cos(p.lat * Math.PI / 180)) } }
function mix(center, n, R) { const a0 = Math.random() * 6.28; return Array.from({ length: n }, (_, i) => move(center, R * (.5 + Math.random() * .4), a0 + (i + Math.random() * .5) * 6.28 / n)) }
function drawBase() {
  const c = cfg; if (!c?.center) return; const edit = S.phase === 'lobby' && S.host, tgt = S.phase === 'play' && c.mode === 'clai' && !S.me.warden ? S.me.target : -1;
  const z = S.phase === 'play' ? S.zone : { r: c.radius, next: 0 };
  const k = JSON.stringify([c, edit, tgt, z]); if (k === baseKey) return; baseKey = k; base.clearLayers();
  const ring = L.circle(c.center, { radius: z.r, color: '#6d1f16', weight: 4, fillColor: '#f6b93b', fillOpacity: .1, interactive: false }).addTo(base);
  if (z.next) L.circle(c.center, { radius: z.nextR, color: '#6d1f16', weight: 3, dashArray: '6 9', fill: false, interactive: false }).addTo(base);
  const only = c.mode === 'fuga' && c.caught === 'paznic', nn = only ? 'Start' : 'Cuib';
  const nr = L.circle(c.nest, { radius: only ? 0 : 25, color: '#6d1f16', weight: 2, fillOpacity: .2, interactive: false }).addTo(base);
  const drag = (m, f) => m.on('dragend', () => { const l = m.getLatLng(); touched = true; f({ lat: l.lat, lng: l.lng }); push() });
  if (c.mode === 'clai') c.stacks.forEach((s, i) => drag(L.marker(s, { icon: pin('stack' + (i === tgt ? ' target' : ''), i + 1, i === tgt ? 42 : 34), draggable: edit, title: 'Claia ' + (i + 1), zIndexOffset: i === tgt ? 500 : 0 }).addTo(base), l => { c.stacks[i] = l }));
  drag(L.marker(c.nest, { icon: pin('nest', nn, 44), draggable: edit, title: nn }).addTo(base).on('drag', e => nr.setLatLng(e.target.getLatLng())), l => { c.nest = l });
  if (edit) {
    // Mânerul câmpului stă pe margine, ca să nu acopere cuibul; trăgându-l muți tot câmpul.
    const h0 = move(c.center, c.radius, 0);
    drag(L.marker(h0, { icon: pin('mid', '✥', 40), draggable: true, title: 'Mută tot câmpul' }).addTo(base).on('drag', e => { const l = e.target.getLatLng(); ring.setLatLng([c.center.lat + l.lat - h0.lat, c.center.lng + l.lng - h0.lng]) }),
      l => { const dy = l.lat - h0.lat, dx = l.lng - h0.lng, sh = p => ({ lat: p.lat + dy, lng: p.lng + dx }); c.center = sh(c.center); c.nest = sh(c.nest); c.stacks = c.stacks.map(sh) });
  }
  if (!centred) { centred = true; map.invalidateSize(); map.fitBounds(L.latLng(c.center).toBounds(c.radius * 2.1)) }
}
function drawLive() {
  const marks = S.phase === 'play' ? S.feathers || [] : [], k = JSON.stringify(marks); if (k === liveKey) return; liveKey = k; live.clearLayers();
  for (const f of marks) {
    L.circle(f, { radius: f.r, color: '#221417', weight: 3, dashArray: f.old ? '6 8' : null, fillOpacity: .22, interactive: false }).addTo(live);
    L.marker(f, { icon: L.divIcon({ className: 'tag', html: '<span>' + esc(f.name + (f.old ? ' (urmă veche)' : '')) + '</span>', iconSize: [0, 0] }), interactive: false, zIndexOffset: 800 }).addTo(live);
  }
}

/* ---------- pregătirea câmpului ---------- */
function push() { const c = cfg; for (const s of c.stacks) if (dist(s, c.center) > c.radius) Object.assign(s, pull(s)); if (dist(c.nest, c.center) > c.radius) c.nest = pull(c.nest); act('setup', { cfg: c }); drawBase(); paint() }
const pull = p => { const f = cfg.radius * .97 / dist(cfg.center, p); return { lat: cfg.center.lat + (p.lat - cfg.center.lat) * f, lng: cfg.center.lng + (p.lng - cfg.center.lng) * f } };
function place() { if (!pos) return toast('Aștept semnalul GPS.'); placedAcc = pos.acc; cfg.center = { lat: pos.lat, lng: pos.lng }; cfg.nest = { ...cfg.center }; cfg.stacks = mix(cfg.center, +$('cN').value, cfg.radius); centred = false; push() }
// Prima poziție e adesea aproximativă. Cât timp gazda n-a mutat nimic, câmpul urmează pozițiile mai bune.
function refine() { if (S?.host && S.phase === 'lobby' && cfg?.center && !touched && placedAcc && pos.acc <= placedAcc && dist(pos, cfg.center) > 30) place() }
function placeHere() {
  const l = map.getCenter(), to = { lat: l.lat, lng: l.lng }; touched = true;
  if (cfg.center) { const dy = to.lat - cfg.center.lat, dx = to.lng - cfg.center.lng, sh = p => ({ lat: p.lat + dy, lng: p.lng + dx }); cfg.nest = sh(cfg.nest); cfg.stacks = cfg.stacks.map(sh) }
  else { cfg.nest = to; cfg.stacks = mix(to, +$('cN').value, cfg.radius) }
  cfg.center = to; centred = false; push();
}
$('bHere').onclick = placeHere;
$('cA').onchange = () => { cfg.strict = $('cA').value === '1'; cfg.center ? push() : place() };
$('cS').onchange = () => { cfg.shrink = $('cS').value === '1'; cfg.center ? push() : place(); paint() };
for (const [id, k, lo, hi] of [['cB', 'by', 5, 500], ['cE', 'every', .5, 20]]) $(id).onchange = () => {
  const v = parseFloat($(id).value.replace(',', '.')); if (Number.isFinite(v)) cfg[k] = Math.min(hi, Math.max(lo, k === 'by' ? Math.round(v) : v));
  $(id).value = String(cfg[k]).replace('.', ','); cfg.center ? push() : place(); paint();
};
// Ce rază rămâne la finalul unei ture, ca gazda să vadă efectul înainte de start.
function shrinkText(c) {
  const steps = Math.ceil(c.turn / c.every) - 1, lo = Math.min(c.radius, 50), end = Math.max(lo, c.radius - steps * c.by), ev = String(c.every).replace('.', ',');
  if (steps < 1) return 'Atenție: tura are ' + c.turn + ' minute, deci cercul nu apucă să scadă. Pune mai puține minute.';
  return 'Scade cu ' + c.by + ' m la fiecare ' + ev + ' min: de la ' + c.radius + ' m la ' + end + ' m până la finalul turei' + (end === lo && c.radius > 50 ? ' (minimul e 50 m)' : '') + '.';
}
$('cK').onchange = () => { cfg.caught = $('cK').value; cfg.center ? push() : place() };
$('cM').onchange = () => { cfg.mode = $('cM').value; cfg.center ? push() : place(); paint() };
for (const [id, k] of [['cR', 'radius'], ['cT', 'turn'], ['cP', 'ping']]) $(id).onchange = () => { const old = cfg.radius; cfg[k] = +$(id).value; if (k === 'radius') { const f = cfg.radius / old, z = p => ({ lat: cfg.center.lat + (p.lat - cfg.center.lat) * f, lng: cfg.center.lng + (p.lng - cfg.center.lng) * f }); if (cfg.center) { cfg.stacks = cfg.stacks.map(z); cfg.nest = z(cfg.nest) } centred = false } cfg.center ? push() : place() };
$('cN').onchange = $('bMix').onclick = place;
$('bStart').onclick = () => act('start');
$('bAgain').onclick = () => act('again');

/* ---------- starea ---------- */
function update() {
  const edit = S.host && S.phase === 'lobby';
  if (!edit || !cfg || (!acts.some(a => a.type === 'setup') && !cfg.center)) cfg = structuredClone(S.cfg);
  if (edit && !cfg.center && pos) place();
  if (S.toast) { toast(S.toast); buzz() }
  if (S.phase !== seen.phase) { if (S.phase !== 'end') centred = false; if (S.phase === 'play' && watch == null) gps().catch(toast); awake() }
  if (S.phase === 'play') {
    const tk = S.turn.i, zr = S.zone.r;
    if (seen.turn !== tk) { buzz(); toast(S.me.warden ? 'Ești paznicul acestei ture.' : 'Ești cioară. Paznic: ' + S.turn.wardens.join(' și ') + '.') }
    else if (S.me.warden && !seen.warden) { buzz(); toast('Ești prins! Acum ești și tu paznic.') }
    else if (S.rate > seen.rate) { buzz(); toast((S.crows === 1 ? 'A rămas o singură cioară' : 'Au rămas ' + S.crows + ' ciori') + ': ' + S.rate + ' puncte la 10 secunde!') }
    else if (zr < seen.zone) { buzz(); toast('Cercul s-a micșorat: raza e acum ' + zr + ' m.') }
    else if (S.me.warden && S.pingSeq !== seen.ping) { buzz(); toast('Au căzut pene pe hartă.') }
    Object.assign(seen, { warden: S.me.warden, turn: tk, zone: zr, rate: S.rate, ping: S.pingSeq });
  } else seen.turn = null;
  seen.phase = S.phase; lists(); drawBase(); drawLive(); paint();
}
function row(parts) { const d = document.createElement('div'); d.append(...parts); return d }
let listKey = '';
function lists() {
  const k = JSON.stringify([S.players, S.phase, S.host]); if (k === listKey) return; listKey = k;
  $('list').replaceChildren(...S.players.map(p => { const s = document.createElement('span'); s.textContent = p.name + (p.host ? ' (gazdă)' : '') + (p.on ? '' : ', fără legătură'); const out = [s]; if (S.host && p.id !== S.me.id) { const b = document.createElement('button'); b.textContent = 'Scoate'; b.onclick = () => act('kick', { id: p.id }); out.push(b) } return row(out) }));
  if (S.phase !== 'end') return;
  const r = [...S.players].sort((a, b) => b.score - a.score), top = r.filter(p => p.score === r[0]?.score);
  $('win').textContent = top.length > 1 ? 'Egalitate: ' + top.map(p => p.name).join(', ') : 'Cel mai mare hoț: ' + (r[0]?.name || '');
  $('score').replaceChildren(...r.map(p => { const s = document.createElement('span'), m = document.createElement('small'), b = document.createElement('b'); s.textContent = p.name; m.textContent = (S.cfg.mode === 'fuga' ? 'Liber: ' + mmss(p.kept) : 'Paie: ' + p.stashed) + ', prinderi: ' + p.catches + ', prinsă: ' + p.caught + (p.voided ? ', puncte anulate: ' + p.voided + (p.voided === 1 ? ' dată' : ' ori') : ''); s.append(m); b.textContent = p.score; return row([s, b]) }));
}
const ptsText = r => r + (r === 1 ? ' punct' : ' puncte') + ' la 10 s';
let mode = '';
function paint() {
  if (!S) return; const now = Date.now() + off, ph = S.phase, strip = $('strip'); let msg = '', on = false;
  $('lobby').hidden = ph !== 'lobby'; $('play').hidden = ph !== 'play'; $('end').hidden = ph !== 'end';
  $('hostUI').hidden = $('bStart').hidden = !S.host; $('wait').hidden = S.host; $('bAgain').hidden = !S.host; $('wait2').hidden = S.host;
  $('tP').textContent = S.me.score; $('code').textContent = S.code;
  if (ph === 'lobby') {
    $('tL').textContent = 'Pregătire'; $('tT').textContent = S.players.length + (S.players.length === 1 ? ' jucător' : ' jucători');
    const c = cfg || S.cfg, n = S.players.length, t = Math.ceil(n / (n >= 8 ? 2 : 1));
    $('nL').hidden = c.mode !== 'clai'; $('kL').hidden = $('sL').hidden = c.mode === 'clai'; $('sBox').hidden = c.mode === 'clai' || !c.shrink; $('sT').textContent = shrinkText(c); $('tipS').hidden = c.mode !== 'clai'; $('tipF').hidden = c.mode === 'clai';
    for (const [id, v] of [['cM', c.mode], ['cK', c.caught], ['cS', c.shrink ? '1' : '0'], ['cA', c.strict ? '1' : '0'], ['cB', c.by], ['cE', String(c.every).replace('.', ',')], ['cR', c.radius], ['cT', c.turn], ['cP', c.ping]]) if (document.activeElement !== $(id)) $(id).value = v;
    $('len').textContent = n < 2 ? 'Mai trebuie cel puțin un jucător.' : (c.mode === 'fuga' ? 'Mod: fără clăi. ' + (c.caught === 'paznic' ? 'Cine e prins devine paznic. ' : 'Cine e prins se întoarce la cuib. ') + (c.shrink ? shrinkText(c) + ' ' : 'Cercul rămâne constant. ') : 'Mod: cu clăi. ') + 'Jocul ține ' + (c.mode === 'fuga' && c.caught === 'paznic' ? 'cel mult ' : '') + Math.ceil(t * (c.turn + .75)) + ' minute: ' + t + ' ture.';
    $('bStart').disabled = n < 2 || !c.center;
    if (pos && pos.acc > 50) { msg = 'Locația ta e aproximativă: ±' + (pos.acc >= 1000 ? (pos.acc / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(pos.acc) + ' m') + '. Pornește locația precisă și ieși afară.'; on = true }
  } else if (ph === 'end') { $('tL').textContent = 'S-a lăsat seara'; $('tT').textContent = 'Final' }
  else {
    const m = S.me, T = S.turn, calm = now < T.active, free = S.cfg.mode === 'fuga', d = p => pos ? Math.round(dist(pos, p)) + ' m spre ' + dir(pos, p) : 'aștept GPS';
    $('tL').textContent = 'Tura ' + (T.i + 1) + ' din ' + T.n; $('tT').textContent = mmss(T.end - now);
    if (calm) { msg = 'Împrăștiați-vă. Paznicul pornește în ' + mmss(T.active - now); on = true }
    else msg = m.warden ? 'Pene noi în ' + mmss(S.nextPing - now) : 'Paznic: ' + T.wardens.join(' și ') + '. Pene în ' + mmss(S.nextPing - now);
    if (!calm && S.zone.next) { msg += '. Cercul scade la ' + S.zone.nextR + ' m în ' + mmss(S.zone.next - now); if (S.zone.next - now < 15000) on = true }
    if (m.outside) { msg = free ? 'Ești în afara cercului: nu primești puncte, iar urma ta e exactă!' : 'Ești în afara câmpului. Întoarce-te!'; on = true }
    $('whoUse').setAttribute('href', m.warden ? '#warden' : '#crow');
    $('bAct').hidden = m.warden || free; $('bCaught').hidden = m.warden;
    if (m.warden) {
      $('role').textContent = T.wardens.length > 1 ? 'Ești paznic' : 'Ești paznicul';
      $('goal').textContent = calm ? 'Stai la ' + (free && S.cfg.caught === 'paznic' ? 'start' : 'cuib') + ' până pornește tura.' : (S.pingAt ? 'Pene căzute acum ' + mmss(now - S.pingAt) + '. ' : '') + 'Atinge o cioară, iar ea confirmă pe telefon. ' + (S.cfg.mode === 'fuga' && S.cfg.caught === 'paznic' ? 'Ciori libere: ' + S.crowsOut + ', fiecare ia ' + ptsText(S.rate) + '.' : 'Prinderi: ' + m.catches + '.');
    } else if (free) {
      mode = '';
      $('role').textContent = m.home ? 'Prinsă! Înapoi la cuib' : calm ? 'Fugi și ascunde-te' : m.safe ? 'Ești la cuib' : 'Ești liberă';
      $('goal').textContent = m.home ? d(S.cfg.nest) : calm ? 'Punctele încep când pornește paznicul.' : m.safe ? 'Aici nu te prinde nimeni, dar nici nu primești puncte.' : !m.gps ? 'Aștept semnalul GPS.' :
        (S.cfg.caught === 'paznic' ? 'Ciori libere: ' + S.crows + ', iei ' + ptsText(S.rate) + '. ' : '') + 'Liberă de ' + mmss(m.kept) + (m.earning ? '. ' : ', dar acum nu primești puncte. ') + (m.outside ? 'Intră în cerc!' : ['Urma ta e vagă.', 'Urma ta începe să se vadă.', 'Urma ta e clară. Mută-te!', 'Urma ta e exactă. Mută-te!'][m.level]);
      $('bCaught').disabled = m.home || calm || m.safe;
    } else {
      const c = S.cfg, full = m.carry >= 3, s = c.stacks[m.target], r = Math.min(pos?.acc || 0, 20), atS = pos && dist(pos, s) <= 20 + r, atN = pos && dist(pos, c.nest) <= 25 + r;
      $('role').textContent = m.home ? 'Prinsă! Înapoi la cuib' : full ? 'Cioc plin: la cuib' : 'Claia ' + (m.target + 1);
      $('goal').textContent = (m.home || full ? d(c.nest) : d(s)) + (m.home ? '' : '. Duci ' + m.carry + ' din 3 paie' + (m.carry && !full ? ', cuibul e la ' + d(c.nest) : '') + '.');
      mode = m.home ? '' : !full && atS && !(atN && m.carry) ? 'gather' : atN && m.carry ? 'stash' : '';
      $('actT').textContent = m.home ? 'Te eliberezi la cuib' : mode === 'gather' ? 'Ține apăsat ca să strângi' : mode === 'stash' ? 'Ține apăsat ca să depozitezi' : full ? 'Mergi la cuib' : 'Mergi la claia ' + (m.target + 1);
      $('bAct').disabled = !mode; $('bCaught').disabled = m.home || calm;
    }
    if (pos && Date.now() - posAt > 20000) { msg = 'GPS-ul nu s-a mai actualizat de ' + Math.round((Date.now() - posAt) / 1000) + ' s.' + (S.cfg.strict && !m.warden ? ' Repară repede, altfel pierzi punctele!' : ''); on = true }
  }
  if (fails > 1) { msg = 'Fără legătură cu serverul. Reîncerc…'; on = true }
  strip.textContent = msg; strip.className = on ? 'on' : '';
}
setInterval(() => { if (S) paint() }, 500);

/* ---------- butoane ---------- */
let held = null;
function hold(id, ms, f) {
  const b = $(id), bar = b.querySelector('i'); let t0 = 0, raf = 0, m0 = '';
  const stop = () => { cancelAnimationFrame(raf); bar.style.transform = ''; if (held === b) held = null };
  const step = () => { if (b.disabled || b.hidden || mode !== m0) return stop(); const p = (performance.now() - t0) / ms(); if (p >= 1) { stop(); try { navigator.vibrate?.(60) } catch {} f(); return } bar.style.transform = 'scaleX(' + p + ')'; raf = requestAnimationFrame(step) };
  const go = () => { if (held || b.disabled) return; held = b; m0 = mode; t0 = performance.now(); raf = requestAnimationFrame(step) };
  b.addEventListener('pointerdown', e => { if (e.button === 0) { try { b.setPointerCapture(e.pointerId) } catch {} go() } });
  for (const x of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'keyup']) b.addEventListener(x, stop);
  b.addEventListener('contextmenu', e => e.preventDefault());
  b.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) go() } });
}
hold('bAct', () => mode === 'gather' ? 5000 : 3000, () => act(mode));
hold('bCaught', () => 1500, () => act('caught'));
$('bJoin').onclick = () => enter('join'); $('bNew').onclick = () => enter('new');
$('bMe').onclick = () => pos ? map.setView(pos, 18) : toast('Aștept semnalul GPS.');
$('bShare').onclick = async () => { const url = location.origin + '/#' + S.code; try { if (navigator.share) await navigator.share({ title: 'Hoții de Fân', text: 'Hai la joc! Cod: ' + S.code, url }); else { await navigator.clipboard.writeText(url); toast('Link copiat.') } } catch (e) { if (e.name !== 'AbortError') toast(url) } };
$('bSound').onclick = () => { sound = !sound; if (sound) { try { ac ??= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); buzz() } catch {} } $('bSound').textContent = 'Sunet: ' + (sound ? 'pornit' : 'oprit'); $('bSound').setAttribute('aria-pressed', sound) };
let lt = 0; $('bLeave').onclick = () => { if (Date.now() - lt < 3000) { lt = 0; $('bLeave').textContent = 'Ieși din joc'; act('leave') } else { lt = Date.now(); $('bLeave').textContent = 'Apasă iar ca să ieși'; setTimeout(() => { $('bLeave').textContent = 'Ieși din joc' }, 3000) } };
document.addEventListener('visibilitychange', () => { if (!document.hidden && me) { awake(); sync() } });

$('name').value = get('n') || '';
const h = location.hash.slice(1).toUpperCase(); if (/^[A-Z2-9]{5}$/.test(h)) $('codeIn').value = h;
if (me && (!$('codeIn').value || $('codeIn').value === me.code)) { gps().catch(toast); open() } else me = null;
}
