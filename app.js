/* Mus — contador de tantos con el mínimo de toques, que guarda cada mano para analizarla después.
 *
 * Una mano:
 *   ENVITES   cada lance: [pareja] − n + [pareja]
 *             · subir n           → envite querido (se cobra al contar)
 *             · tocar una pareja  → "no quiero": cobra el deje al momento (1, o n)
 *             · no tocar nada     → en paso (se deduce solo)
 *   CONTAR    tocas solo lo que puntúa, en cualquier orden:
 *             · grande/chica: quién gana (en paso +1, o el envite)
 *             · pares/juego: cada toque suma 1 tanto de jugada (+ el envite si lo hubo)
 *             El motor cuenta en orden grande → chica → pares → juego y corta al llegar a 40.
 *   SIGUIENTE MANO  cierra la mano. Mus y cartas: tarjeta opcional en la mano siguiente.
 * Datos en el móvil (localStorage). Exportar/copiar JSON desde Ajustes.
 */
'use strict';

const STORE_KEY = 'mus.v3.matches';
const SET_KEY = 'mus.v3.settings';
const LANCES = ['grande', 'chica', 'pares', 'juego'];
const LN = { grande: 'Grande', chica: 'Chica', pares: 'Pares', juego: 'Juego' };
// Asientos relativos a ti, en el orden en que pasa la mano (hacia la derecha).
const SEATS = ['Yo', 'Rival (dcha)', 'Compañero', 'Rival (izda)'];
const seatTeam = (s) => s % 2; // 0 = tu pareja, 1 = rivales
const AMOUNTS = [2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30];

/* ---------- Estado y persistencia ---------- */
function load(key, def) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? def; } catch { return def; }
}
const state = {
  matches: load(STORE_KEY, []),
  settings: Object.assign({ askCards: true }, load(SET_KEY, {})),
  view: 'home', currentId: null, editing: false, sheet: null, undo: {}, cardsOpen: false,
};
function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state.matches));
    localStorage.setItem(SET_KEY, JSON.stringify(state.settings));
  } catch { toast('No se pudo guardar en el móvil'); }
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cur = () => state.matches.find((m) => m.id === state.currentId);
const teamName = (m, t) => m.config.teams[t] || (t === 0 ? 'Nosotros' : 'Ellos');

/* ---------- Modelo ---------- */
function newLance(extra) { return Object.assign({ bet: 'paso', amount: 0, bettor: null, winner: null, touched: false, seq: null }, extra); }
function newHand(mano) {
  return {
    type: 'hand', id: uid(), startedAt: new Date().toISOString(), countAt: null, endedAt: null,
    mano: mano ?? null, phase: 'bet', seq: 0,
    lances: {
      grande: newLance(), chica: newLance(),
      pares: newLance({ jugada: null }),
      juego: newLance({ jugada: null, punto: false }),
    },
    adj: [], log: [], mus: null, cards: null,
  };
}
function newMatch(config) {
  return { id: uid(), createdAt: new Date().toISOString(), finishedAt: null, config, entries: [], live: newHand(null), manoOff: false, prompt: null };
}
function hasPlay(h) { return LANCES.some((L) => { const l = h.lances[L]; return l.touched || l.winner != null || l.bet !== 'paso'; }); }

/* ---------- Motor de puntuación ---------- */
function lanceAwards(L, l, imm, end) {
  const jug = L === 'pares' || L === 'juego';
  if (l.bet === 'noquiero' && l.bettor != null) imm.push({ team: l.bettor, pts: Math.max(1, l.amount || 0), lance: L, kind: 'deje', seq: l.seq ?? 0 });
  if (l.bet === 'querido' && l.winner != null) end.push({ team: l.winner, pts: l.amount, lance: L, kind: 'envite' });
  if (l.bet === 'paso' && !jug && l.winner != null) end.push({ team: l.winner, pts: 1, lance: L, kind: 'paso' });
  if (jug && l.winner != null) {
    const p = L === 'juego' && l.punto ? 1 : (l.jugada || 0);
    if (p) end.push({ team: l.winner, pts: p, lance: L, kind: L === 'juego' && l.punto ? 'punto' : 'jugada' });
  }
}
// imm: al momento (dejes y +1/−1 sueltos, en orden). end: recuento en orden de lances. ordago: órdago querido.
function handAwards(h) {
  const imm = [], end = [];
  let ordago = null;
  for (const L of LANCES) {
    const l = h.lances[L];
    if (l.bet === 'ordago') { if (l.winner != null) ordago = { team: l.winner, lance: L }; break; }
    lanceAwards(L, l, imm, end);
  }
  for (const a of h.adj || []) imm.push({ team: a.team, pts: a.pts, kind: 'suelto', seq: a.seq });
  imm.sort((a, b) => a.seq - b.seq);
  return { imm, end, ordago };
}
// Tantos que da un lance a cada pareja (para mostrarlo en los botones).
function lanceGain(L, l) {
  const imm = [], end = [], g = [0, 0];
  lanceAwards(L, l, imm, end);
  imm.concat(end).forEach((a) => (g[a.team] += a.pts));
  return g;
}

function replay(m) {
  const c = m.config;
  const s = { pts: [0, 0], juegos: [0, 0], vacas: [0, 0], juegoNo: 1, finished: false, winner: null, results: {}, juegoLog: [] };
  const win = (t) => {
    const fin = s.pts.map((p) => Math.min(p, c.target)); fin[t] = c.target;
    s.juegoLog.push({ pts: fin, winner: t });
    s.juegos[t]++; s.pts = [0, 0];
    const r = { juego: t, vaca: null, partida: false, pts: fin };
    if (s.juegos[t] >= c.juegosVaca) {
      s.vacas[t]++; s.juegos = [0, 0]; r.vaca = t;
      if (s.vacas[t] >= c.vacasPartida) { s.finished = true; s.winner = t; r.partida = true; }
    }
    s.juegoNo++;
    return r;
  };
  const list = m.entries.concat(m.live ? [m.live] : []);
  for (const h of list) {
    if (s.finished) { s.results[h.id] = { ignored: true, gained: [0, 0] }; continue; }
    const res = { gained: [0, 0], juegoNo: s.juegoNo, won: null };
    const { imm, end, ordago } = handAwards(h);
    const seq = ordago ? imm : imm.concat(end);
    let done = false;
    for (const a of seq) {
      const b = s.pts[a.team];
      s.pts[a.team] = Math.max(0, b + a.pts);
      res.gained[a.team] += s.pts[a.team] - b;
      if (s.pts[a.team] >= c.target) { res.won = win(a.team); done = true; break; }
    }
    if (!done && ordago) { res.won = win(ordago.team); res.ordago = true; }
    s.results[h.id] = res;
  }
  return s;
}

/* ---------- Mano en curso ---------- */
function betPointer(h) {
  let p = -1;
  LANCES.forEach((L, i) => { if (h.lances[L].touched) p = i; });
  return p;
}
function begin(m) {
  const st = (state.undo[m.id] ||= []);
  st.push(JSON.stringify(m));
  if (st.length > 100) st.shift();
}
function logAct(h, a) { h.log.push(Object.assign({ t: Date.now(), phase: h.phase }, a)); }
function persist(m) {
  const s = replay(m);
  m.finishedAt = s.finished ? (m.finishedAt || new Date().toISOString()) : null;
  save();
  return s;
}
// Durante los envites lo que se cobra es real al momento: si alguien llega, se acaba la mano.
// Al contar no se corta solo (puedes tocar en cualquier orden); se avisa y se cierra con "Siguiente mano".
function afterAction(m) {
  const r = m.live && replay(m).results[m.live.id];
  if (r && r.won && m.live.phase === 'bet') return finishHand(m);
  persist(m); render();
}
function finishHand(m) {
  const h = m.live;
  if (!h) return;
  h.endedAt = new Date().toISOString();
  h.handNo = m.entries.length + 1;
  m.entries.push(h);
  const s = replay(m);
  const next = m.manoOff || h.mano == null ? null : (h.mano + 1) % 4;
  m.live = s.finished ? null : newHand(next);
  m.prompt = state.settings.askCards && !s.finished ? h.id : null;
  state.cardsOpen = false;
  persist(m);
  const r = s.results[h.id];
  if (r.won) {
    const tn = teamName(m, r.won.juego);
    toast(r.won.partida ? `🏆 ¡Partida para ${tn}!` : r.won.vaca != null ? `🏆 Vaca para ${tn}` : `🏆 Juego para ${tn}${r.ordago ? ' (órdago)' : ''}`);
  }
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- Cartas ---------- */
function cardKeys(m) { return m.config.reyes === 4 ? ['R', 'C', 'S', '7', '6', '5', '4', '3', '2', 'A'] : ['R', 'C', 'S', '7', '6', '5', '4', 'A']; }
function cardValue(c) { return ['R', 'C', 'S'].includes(c) ? 10 : c === 'A' ? 1 : +c; }
function describeCards(cards) {
  if (!cards || cards.length !== 4) return '';
  const counts = {};
  cards.forEach((c) => (counts[c] = (counts[c] || 0) + 1));
  const g = Object.values(counts).sort((a, b) => b - a);
  let pares = 'sin pares';
  if (g[0] === 4 || (g[0] === 2 && g[1] === 2)) pares = 'duples';
  else if (g[0] === 3) pares = 'medias';
  else if (g[0] === 2) pares = 'pareja';
  const sum = cards.reduce((a, c) => a + cardValue(c), 0);
  return `${pares} · ${sum >= 31 ? (sum === 31 ? 'juego 31' : `juego (${sum})`) : `punto ${sum}`}`;
}

/* ---------- Render ---------- */
const $app = document.getElementById('app');
const $modal = document.getElementById('modal');

function render() {
  const m = cur();
  if ((state.view === 'match' || state.view === 'stats') && !m) state.view = 'home';
  if (state.view === 'match') renderMatch(m);
  else if (state.view === 'stats') renderStats(m);
  else if (state.view === 'new') renderNew();
  else if (state.view === 'settings') renderSettings();
  else if (state.view === 'analysis') renderAnalysis();
  else if (state.view === 'puzzles') renderPuzzles();
  else renderHome();
  renderSheet();
}
const sq = (n, max) => `<span class="sq">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;

function renderHome() {
  const list = [...state.matches].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  $app.innerHTML = `
    <div class="bar">
      <button class="round" data-act="go" data-view="settings" aria-label="Ajustes">⚙︎</button>
      <h1>Mus</h1>
      <div class="right">${list.length ? `<button class="pill-btn" data-act="toggleEdit">${state.editing ? 'OK' : 'Editar'}</button>` : ''}</div>
    </div>
    <button class="newbtn" data-act="go" data-view="new">+ Nueva partida</button>
    ${backupDue() ? `<button class="bkline" data-act="backup">💾 ${backupDue()} manos sin copia de seguridad · <b>Guardar</b></button>` : ''}
    <div class="grid2" style="margin-top:6px">
      <button class="action sec" style="margin:0" data-act="go" data-view="puzzles">🧩 Puzles</button>
      <button class="action sec" style="margin:0" data-act="go" data-view="analysis" ${list.length ? '' : 'disabled'}>📈 Análisis</button>
    </div>
    ${list.length ? `<div class="section-t">Partidas</div>` + list.map(matchCard).join('') : `<div class="empty">Aún no hay partidas.<br>Empieza una y ve contando.</div>`}`;
}
function matchCard(m) {
  const s = replay(m), c = m.config, d = new Date(m.createdAt);
  const date = d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  const boxes = (t) => s.juegoLog.map((j) => `<span class="box ${j.winner === t ? 'win' : ''}">${j.pts[t]}</span>`).join('') + (s.finished ? '' : `<span class="box cur">${s.pts[t]}</span>`);
  return `<div class="hcard" ${state.editing ? '' : `data-act="open" data-id="${m.id}"`}>
    <div class="top">
      <div class="meta">${date}<br>Juego a ${c.target} | Vaca a ${c.juegosVaca}j | Partida a ${c.vacasPartida}v</div>
      <div class="res">
        <div class="vv">${s.vacas[0]} – ${s.vacas[1]}<small>Vacas</small></div>
        ${s.finished ? `<div class="w">🏆 ${esc(teamName(m, s.winner))}</div>` : `<div class="live">● En juego</div>`}
      </div>
    </div>
    <div class="trow"><span class="n ${s.winner === 0 ? 'win' : ''}">${esc(teamName(m, 0))}</span>${boxes(0)}</div>
    <div class="trow"><span class="n ${s.winner === 1 ? 'win' : ''}">${esc(teamName(m, 1))}</span>${boxes(1)}</div>
    ${state.editing ? `<button class="del" data-act="deleteMatch" data-id="${m.id}">Borrar partida</button>` : ''}
  </div>`;
}

function recentNames() {
  const seen = new Set(), out = [];
  [...state.matches].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).forEach((m) => m.config.teams.forEach((n) => {
    const k = (n || '').trim();
    if (k && !seen.has(k.toLowerCase()) && !['nosotros', 'ellos'].includes(k.toLowerCase())) { seen.add(k.toLowerCase()); out.push(k); }
  }));
  return out.slice(0, 8);
}
function renderNew() {
  const last = [...state.matches].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.config;
  const c = last || { teams: ['', ''], target: 40, juegosVaca: 3, vacasPartida: 1, reyes: 8 };
  const names = recentNames();
  const sel = (name, vals, v) => `<select name="${name}">${vals.map((x) => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('')}</select>`;
  const chips = (i) => names.length ? `<div class="namechips">${names.map((n) => `<button type="button" class="nchip" data-act="pickName" data-i="${i}" data-n="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : '';
  $app.innerHTML = `
    <div class="bar">
      <button class="round" data-act="go" data-view="home" aria-label="Volver">‹</button>
      <h1>Nueva partida</h1><div></div>
    </div>
    <form id="newForm">
      <div class="card">
        <label class="field"><span>Tu pareja</span><input name="t0" value="${esc(c.teams[0])}" placeholder="Nosotros" maxlength="24" autocomplete="off"></label>
        ${chips(0)}
        <label class="field" style="margin-top:12px"><span>Rivales</span><input name="t1" value="${esc(c.teams[1])}" placeholder="Ellos" maxlength="24" autocomplete="off"></label>
        ${chips(1)}
      </div>
      <details class="card rules">
        <summary>Reglas: a ${c.target} · vaca a ${c.juegosVaca} juegos · ${c.vacasPartida} vaca${c.vacasPartida > 1 ? 's' : ''} · ${c.reyes === 4 ? '4' : '8'} reyes <span class="muted">›</span></summary>
        <div class="grid2" style="margin-top:12px">
          <label class="field"><span>Tantos por juego</span>${sel('target', [30, 40], c.target)}</label>
          <label class="field"><span>Baraja</span><select name="reyes"><option value="8" ${c.reyes !== 4 ? 'selected' : ''}>8 reyes</option><option value="4" ${c.reyes === 4 ? 'selected' : ''}>4 reyes</option></select></label>
          <label class="field"><span>Juegos por vaca</span>${sel('juegosVaca', [1, 2, 3, 4, 5], c.juegosVaca)}</label>
          <label class="field"><span>Vacas por partida</span>${sel('vacasPartida', [1, 2, 3, 4, 5], c.vacasPartida)}</label>
        </div>
      </details>
      <button class="newbtn" type="submit">Empezar</button>
    </form>`;
  document.getElementById('newForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    startMatch({
      teams: [String(f.get('t0') || '').trim() || 'Nosotros', String(f.get('t1') || '').trim() || 'Ellos'],
      target: +f.get('target'), juegosVaca: +f.get('juegosVaca'), vacasPartida: +f.get('vacasPartida'), reyes: +f.get('reyes'),
    });
  });
}
function startMatch(config) {
  const m = newMatch(config);
  state.matches.push(m); save();
  state.currentId = m.id; state.view = 'match'; render(); window.scrollTo(0, 0);
}

/* --- Partida --- */
function renderMatch(m) {
  const s = replay(m), c = m.config, h = m.live;
  const canUndo = (state.undo[m.id] || []).length > 0;
  const liveRes = h && s.results[h.id];
  const wonNow = liveRes?.won; // alguien ha llegado al contar: se enseña cómo quedó
  const shown = wonNow ? wonNow.pts : s.pts;
  const mk = wonNow ? replay(Object.assign({}, m, { live: null })) : s; // marcas de antes de esta mano

  const tcol = (t) => `
    <div class="tcol">
      <div class="marks"><div>Vacas${sq(mk.vacas[t], c.vacasPartida)}</div><div>Juegos${sq(mk.juegos[t], c.juegosVaca)}</div></div>
      <div class="tname">${esc(teamName(m, t))}</div>
      <div class="big ${wonNow?.juego === t ? 'won' : ''}">${shown[t]}</div>
      ${s.finished && !wonNow ? '' : `<div class="qbtns">
        <button class="q minus" data-act="adj" data-team="${t}" data-pts="-1">−1</button>
        <button class="q plus main" data-act="adj" data-team="${t}" data-pts="1">+1</button>
        <button class="q plus" data-act="adj" data-team="${t}" data-pts="5">+5</button>
      </div>`}
    </div>`;

  let body;
  if (!h) {
    body = `<div class="winner"><div class="tro">🏆</div><b>Gana ${esc(teamName(m, s.winner))}</b>
      <div class="muted small" style="margin-top:6px">${s.vacas[0]} – ${s.vacas[1]} en vacas</div></div>
      <button class="action go" data-act="rematch">Revancha</button>
      <button class="action sec" data-act="go" data-view="stats">Ver manos y estadísticas</button>`;
  } else {
    const counting = h.phase === 'count';
    const queridos = LANCES.filter((L) => h.lances[L].bet === 'querido');
    body = `
      ${manoAsk(m, h)}
      ${promptCard(m)}
      <div class="mid">
        ${h.mano != null ? `<button class="mano-chip" data-act="manoSheet">Mano: <b>${SEATS[h.mano]}</b> · ${esc(teamName(m, seatTeam(h.mano)))}</button>` : ''}
        ${counting ? `<div class="phase-tag">${wonNow ? `🏆 ${esc(teamName(m, wonNow.juego))} llega a ${c.target}` : 'Contando'}</div>`
          : `<button class="ordago" data-act="ordagoSheet">Órdago</button>`}
      </div>
      ${counting
        ? `<div class="count-hint">Suma los tantos con <b>+1</b> / <b>+5</b> de arriba${queridos.length ? ' y toca quién gana cada envite' : ''}.</div>
           ${queridos.map((L) => lanceRow(m, h, L, LANCES.indexOf(L))).join('')}`
        : LANCES.map((L, i) => lanceRow(m, h, L, i)).join('')}
      ${counting || !queridos.length
        ? `<button class="action go" data-act="nextHand">Siguiente mano →</button>`
        : `<button class="action go" data-act="startCount">Contar envites</button>`}
      ${!counting && !queridos.length ? `<div class="hint">Sin envites queridos: suma el conteo con +1 / +5 y pasa de mano.</div>` : ''}
      ${counting ? `<button class="linkish" data-act="backToBet">← volver a envites</button>` : ''}`;
  }

  $app.innerHTML = `
    <div class="bar">
      <button class="round" data-act="go" data-view="home" aria-label="Volver">‹</button>
      <h1>Mus</h1>
      <div class="right"><button class="round" data-act="undo" ${canUndo ? '' : 'disabled'} aria-label="Deshacer">↺</button></div>
    </div>
    <div class="score">${tcol(0)}${tcol(1)}</div>
    ${body}
    ${h ? `<div style="display:flex;justify-content:center;margin-top:16px"><button class="pill-btn" data-act="go" data-view="stats">📊 Manos y estadísticas</button></div>` : ''}`;
}

function manoAsk(m, h) {
  if (m.manoOff || h.mano != null || m.entries.length) return '';
  return `<div class="ask"><div class="t"><span>¿Quién es mano?</span><button data-act="manoOff" aria-label="No llevar la mano">×</button></div>
    <div class="opts">${[0, 2, 1, 3].map((p) => `<button class="opt" data-act="setMano" data-p="${p}">${SEATS[p]}</button>`).join('')}</div></div>`;
}

// Tarjeta opcional de la mano anterior: no bloquea, se ignora sin tocar nada.
function promptCard(m) {
  const h = m.prompt && m.entries.find((e) => e.id === m.prompt);
  if (!h) return '';
  const keys = cardKeys(m);
  const cards = h.cards || [];
  return `<div class="prompt">
    <div class="prow">
      <span class="plbl">Mano anterior · ¿mus?</span>
      <div class="pseg">${[[0, 'No'], [1, '1'], [2, '2'], [3, '3+']].map(([v, t]) => `<button class="${h.mus === v ? 'on' : ''}" data-act="pMus" data-v="${v}">${t}</button>`).join('')}</div>
      <button class="px" data-act="pClose" aria-label="Cerrar">×</button>
    </div>
    <div class="prow">
      <span class="plbl">Tus cartas</span>
      <div class="pcards">${[0, 1, 2, 3].map((k) => (cards[k] ? `<button class="mini" data-act="pRm" data-i="${k}">${cards[k]}</button>` : '<span class="mini ph"></span>')).join('')}</div>
      <span class="desc">${describeCards(cards)}</span>
    </div>
    ${cards.length < 4 ? `<div class="keys ${keys.length === 10 ? 'k10' : ''}">${keys.map((k) => `<button data-act="pAdd" data-v="${k}">${k}</button>`).join('')}</div>` : ''}
  </div>`;
}

function lanceRow(m, h, L, i) {
  const l = h.lances[L];
  const counting = h.phase === 'count';
  const jug = L === 'pares' || L === 'juego';
  const gain = lanceGain(L, l);
  const isDeje = l.bet === 'noquiero';
  const locked = false;
  const tb = (t) => {
    const on = counting ? l.winner === t : isDeje && l.bettor === t;
    const g = gain[t];
    return `<button class="tbtn ${on ? 'on' : ''}" data-act="${counting ? 'countTap' : 'tapTeam'}" data-l="${L}" data-team="${t}" ${locked ? 'disabled' : ''}>
      <span class="tn">${esc(teamName(m, t))}</span>${g ? `<span class="tg">+${g}</span>` : ''}</button>`;
  };
  let status = '';
  if (!counting) {
    if (isDeje) status = `No quiero · <b>+${Math.max(1, l.amount)}</b> al momento`;
    else if (l.bet === 'querido') status = `Envite de <b>${l.amount}</b> querido`;
    else if (i < betPointer(h)) status = 'En paso';
  } else {
    status = l.winner == null ? `Envite de <b>${l.amount}</b> · ¿quién lo gana?` : `Envite de ${l.amount} para <b>${esc(teamName(m, l.winner))}</b>`;
  }
  const title = L === 'juego'
    ? `<button class="ttl" data-act="togglePunto">${l.punto ? 'PUNTO' : 'JUEGO'} <span class="swap">⇄ ${l.punto ? 'juego' : 'punto'}</span></button>`
    : `<h3>${LN[L].toUpperCase()}</h3>`;
  return `<div class="lance ${counting && l.winner == null ? 'need' : ''}">
    ${title}
    <div class="lrow">
      ${tb(0)}
      <div class="step">
        <button class="s minus" data-act="step" data-l="${L}" data-d="-1">−</button>
        <button class="n" data-act="amountSheet" data-l="${L}">${l.amount}</button>
        <button class="s plus" data-act="step" data-l="${L}" data-d="1">+</button>
      </div>
      ${tb(1)}
    </div>
    <div class="status">${status}</div>
  </div>`;
}

/* --- Estadísticas y manos --- */
function handSummary(m, h) {
  const parts = [], tn = (t) => esc(teamName(m, t));
  for (const L of LANCES) {
    const l = h.lances[L];
    const name = L === 'juego' && l.punto ? 'Punto' : LN[L];
    let t = '';
    if (l.bet === 'ordago') t = `órdago${l.winner != null ? ' → ' + tn(l.winner) : ''}`;
    else if (l.bet === 'noquiero') t = `no quiero +${Math.max(1, l.amount)} ${tn(l.bettor)}`;
    else if (l.bet === 'querido') t = `quiero ${l.amount}${l.winner != null ? ' → ' + tn(l.winner) : ''}`;
    else if (l.winner != null) t = `→ ${tn(l.winner)}`;
    if ((L === 'pares' || L === 'juego') && l.winner != null && l.bet !== 'ordago') t += ` (${l.punto ? 'punto' : '+' + (l.jugada || 0)})`;
    if (t) parts.push(`${name} ${t}`);
    if (l.bet === 'ordago') break;
  }
  if (h.adj?.length) parts.push(`conteo ${h.adj.map((a) => `${a.pts > 0 ? '+' : ''}${a.pts} ${tn(a.team)}`).join(', ')}`);
  if (h.mus != null) parts.push(h.mus === 0 ? 'sin mus' : `${h.mus}${h.mus >= 3 ? '+' : ''} mus`);
  if (h.cards?.length) parts.push(`cartas ${h.cards.join(' ')}`);
  return parts.join(' · ');
}
function renderStats(m) {
  const s = replay(m), hands = m.entries;
  const by = {};
  ['grande', 'chica', 'pares', 'juego', 'punto'].forEach((L) => (by[L] = { pts: [0, 0], won: [0, 0], n: 0 }));
  const ordagos = [0, 0], dejes = [0, 0], sueltos = [0, 0];
  let queridos = 0, musSum = 0, musN = 0;
  for (const h of hands) {
    const key = (L) => (L === 'juego' && h.lances.juego.punto ? 'punto' : L);
    const { imm, end, ordago } = handAwards(h);
    for (const a of imm) { if (a.kind === 'deje') { by[key(a.lance)].pts[a.team] += a.pts; dejes[a.team]++; } else sueltos[a.team] += a.pts; }
    if (ordago) ordagos[ordago.team]++; else for (const a of end) by[key(a.lance)].pts[a.team] += a.pts;
    for (const L of LANCES) {
      const l = h.lances[L];
      if (l.winner != null) { by[key(L)].won[l.winner]++; by[key(L)].n++; }
      if (l.bet === 'querido') queridos++;
      if (l.bet === 'ordago') break;
    }
    if (h.mus != null) { musSum += h.mus; musN++; }
  }
  const tot = [0, 0];
  Object.values(s.results).forEach((r) => { tot[0] += r.gained[0]; tot[1] += r.gained[1]; });
  const bar = (a, b) => { const t = a + b || 1; return `<div class="barl"><div class="a" style="width:${(a / t) * 100}%"></div><div class="b" style="width:${(b / t) * 100}%"></div></div>`; };
  const juegosWon = (t) => s.juegoLog.filter((j) => j.winner === t).length;
  const handRows = [...hands].reverse().map((h) => {
    const r = s.results[h.id] || { gained: [0, 0] };
    const an = handAnalysis(m, h);
    return `<div class="hand-li" data-act="openHand" data-mid="${m.id}" data-hid="${h.id}">
      <div class="w">${an ? verdictDots(an.evals) : '<span class="vd none" title="sin cartas"></span>'} Mano ${h.handNo ?? ''}${h.mano != null ? ` · mano ${SEATS[h.mano]}` : ''}${r.won ? ` · 🏆 ${esc(teamName(m, r.won.juego))}` : ''}
        <div class="d">${handSummary(m, h) || 'sin lances'}</div></div>
      <div class="g"><span class="ca">+${r.gained[0]}</span> <span class="cb">+${r.gained[1]}</span></div>
      <button class="xbtn" data-act="deleteHand" data-id="${h.id}" aria-label="Borrar mano">×</button>
    </div>`;
  }).join('');
  $app.innerHTML = `
    <div class="bar">
      <button class="round" data-act="go" data-view="match" aria-label="Volver">‹</button>
      <h1>Estadísticas</h1><div></div>
    </div>
    ${analysisSummaryCard([m])}
    <div class="card">
      <h2>Resumen</h2>
      <table class="st">
        <tr><th></th><th class="ca">${esc(teamName(m, 0))}</th><th class="cb">${esc(teamName(m, 1))}</th></tr>
        <tr><td>Tantos</td><td>${tot[0]}</td><td>${tot[1]}</td></tr>
        <tr><td>Juegos</td><td>${juegosWon(0)}</td><td>${juegosWon(1)}</td></tr>
        <tr><td>Órdagos ganados</td><td>${ordagos[0]}</td><td>${ordagos[1]}</td></tr>
        <tr><td>Dejes cobrados</td><td>${dejes[0]}</td><td>${dejes[1]}</td></tr>
        <tr><td>Tantos del conteo</td><td>${sueltos[0]}</td><td>${sueltos[1]}</td></tr>
      </table>
      <div class="small muted" style="margin-top:10px">${hands.length} manos · ${queridos} envites queridos${musN ? ` · ${(musSum / musN).toFixed(1)} mus de media` : ''}</div>
    </div>
    <div class="card">
      <h2>Envites por lance</h2>
      ${Object.entries(by).filter(([, v]) => v.n || v.pts[0] || v.pts[1]).map(([L, v]) => `
        <div style="margin-bottom:14px">
          <div style="display:flex;justify-content:space-between"><b>${L === 'punto' ? 'Punto' : LN[L]}</b>
            <span class="small"><span class="ca">${v.pts[0]}</span> – <span class="cb">${v.pts[1]}</span></span></div>
          ${bar(v.pts[0], v.pts[1])}
          <div class="small muted" style="margin-top:4px">Ganados <span class="ca">${v.won[0]}</span> – <span class="cb">${v.won[1]}</span></div>
        </div>`).join('') || '<div class="small muted">Todavía no hay manos contadas.</div>'}
    </div>
    <div class="card"><h2>Manos</h2>${handRows || '<div class="small muted">Las manos aparecerán aquí al terminarlas.</div>'}</div>`;
}

/* --- Análisis de decisiones --- */
const simCache = new Map();
function handAnalysis(m, h) {
  if (!h || !h.cards || h.cards.length !== 4 || typeof MusAnalysis === 'undefined') return null;
  const key = [h.cards.join(''), h.mano, h.lances.juego.punto ? 1 : 0, m.config.reyes, JSON.stringify(h.lances)].join('|');
  if (simCache.has(key)) return simCache.get(key);
  let res = null;
  try {
    const sim = MusAnalysis.simulate(h.cards, { reyes: m.config.reyes, mano: h.mano, punto: h.lances.juego.punto, n: 4000 });
    res = { sim, evals: MusAnalysis.evaluateHand(h, sim) };
  } catch { res = null; }
  simCache.set(key, res);
  return res;
}
const VLABEL = { buena: 'Buena', dudosa: 'Dudosa', mala: 'Mala' };
function verdictDots(evals) {
  if (!evals.length) return '<span class="vd ok"></span>';
  const worst = evals.some((e) => e.verdict === 'mala') ? 'mala' : evals.some((e) => e.verdict === 'dudosa') ? 'dudosa' : 'buena';
  return `<span class="vd ${worst}"></span>`;
}
function collect(matches) {
  const all = [];
  let hands = 0, withCards = 0;
  for (const m of matches) for (const h of m.entries) {
    hands++;
    const an = handAnalysis(m, h);
    if (!an) continue;
    withCards++;
    an.evals.forEach((e) => all.push(Object.assign({ m, h }, e)));
  }
  return { all, hands, withCards };
}
/** Decisiones de tus partidas que se pueden convertir en puzle (necesitan tus 4 cartas). */
function ownItems() {
  return collect(state.matches).all.map((x) => ({ h: x.h, e: x, label: `${teamName(x.m, 0)} vs ${teamName(x.m, 1)}, ${new Date(x.m.createdAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}` }));
}
function analysisSummaryCard(matches) {
  const { all, hands, withCards } = collect(matches);
  if (!hands) return '';
  const cnt = { buena: 0, dudosa: 0, mala: 0 };
  all.forEach((e) => cnt[e.verdict]++);
  const tot = all.length || 1;
  return `<div class="card">
    <h2>Tus decisiones</h2>
    ${withCards ? `<div class="vbar">${['buena', 'dudosa', 'mala'].map((v) => `<div class="${v}" style="width:${(cnt[v] / tot) * 100}%"></div>`).join('')}</div>
      <div class="vlegend">${['buena', 'dudosa', 'mala'].map((v) => `<span><i class="vd ${v}"></i>${cnt[v]} ${VLABEL[v].toLowerCase()}${cnt[v] === 1 ? '' : 's'}</span>`).join('')}</div>` : ''}
    <div class="small muted" style="margin-top:8px">${withCards} de ${hands} manos con tus cartas apuntadas${withCards < hands ? ' · sin cartas no se pueden analizar' : ''}.</div>
  </div>`;
}

function renderAnalysis() {
  const matches = state.matches;
  const { all, withCards } = collect(matches);
  const by = {};
  ['grande', 'chica', 'pares', 'juego'].forEach((L) => (by[L] = { buena: 0, dudosa: 0, mala: 0 }));
  all.forEach((e) => by[e.lance][e.verdict]++);
  const worst = all.filter((e) => e.verdict !== 'buena').sort((a, b) => (a.verdict === b.verdict ? 0 : a.verdict === 'mala' ? -1 : 1)).slice(0, 12);
  // Patrones: con qué fuerza envidas / pasas
  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const pat = (L) => {
    const es = all.filter((e) => e.lance === L);
    return {
      play: avg(es.filter((e) => /querido|Envidasteis/.test(e.accion)).map((e) => e.p)),
      fold: avg(es.filter((e) => /No quisisteis/.test(e.accion)).map((e) => e.p)),
      pass: avg(es.filter((e) => /paso|Paso/.test(e.accion)).map((e) => e.p)),
    };
  };
  const P = (x) => (x == null ? '—' : Math.round(x * 100) + '%');
  $app.innerHTML = `
    <div class="bar">
      <button class="round" data-act="go" data-view="home" aria-label="Volver">‹</button>
      <h1>Análisis</h1><div></div>
    </div>
    ${analysisSummaryCard(matches)}
    ${withCards ? `
    <div class="card">
      <h2>Por lance</h2>
      <table class="st">
        <tr><th></th><th>Buenas</th><th>Dudosas</th><th>Malas</th></tr>
        ${Object.entries(by).map(([L, v]) => `<tr><td>${LN[L]}</td><td>${v.buena}</td><td>${v.dudosa}</td><td class="${v.mala ? 'cm' : ''}">${v.mala}</td></tr>`).join('')}
      </table>
    </div>
    <div class="card">
      <h2>Tu estilo</h2>
      <div class="small muted" style="margin-bottom:8px">Probabilidad media de ganar el lance cuando…</div>
      <table class="st">
        <tr><th></th><th>Jugáis</th><th>No queréis</th><th>Pasáis</th></tr>
        ${['grande', 'chica', 'pares', 'juego'].map((L) => { const p = pat(L); return `<tr><td>${LN[L]}</td><td>${P(p.play)}</td><td>${P(p.fold)}</td><td>${P(p.pass)}</td></tr>`; }).join('')}
      </table>
      <div class="small muted" style="margin-top:8px">Jugar envites por debajo del 50% pierde tantos a la larga; pasar por encima del 65% deja tantos en la mesa.</div>
    </div>
    <div class="card">
      <h2>Decisiones a revisar</h2>
      ${worst.length ? worst.map((e) => `<div class="dec" data-act="openHand" data-mid="${e.m.id}" data-hid="${e.h.id}">
          <span class="vd ${e.verdict}"></span>
          <div class="w"><b>${e.name}</b> · ${esc(e.accion)} <span class="mini-cards">${e.h.cards.join(' ')}</span><div class="d">${esc(e.why)}</div></div>
          <span class="chev">›</span>
        </div>`).join('') : '<div class="small muted">Ninguna decisión mala o dudosa. 👏</div>'}
    </div>` : `<div class="card"><div class="small">Para analizar tus decisiones, apunta tus 4 cartas en la tarjeta que sale al empezar la mano siguiente. Con eso la app calcula, para cada lance, la probabilidad que tenía tu pareja de ganarlo.</div></div>`}
    <div class="small muted" style="padding:4px 8px 0;line-height:1.5">Cómo se calcula: se reparten al azar miles de veces las cartas que no ves y se mira quién gana cada lance (los empates los gana el más cercano a la mano). Se juzga la decisión, no el resultado. Aún no sabe quién de tu pareja echó el envite ni las declaraciones de pares y juego.</div>`;
}

function handSheet(mid, hid) {
  const m = state.matches.find((x) => x.id === mid);
  const h = m && m.entries.find((e) => e.id === hid);
  if (!h) return '<h2>Mano no encontrada</h2>';
  const an = handAnalysis(m, h);
  const head = `<h2>Mano ${h.handNo ?? ''}</h2><div class="sub">${esc(teamName(m, 0))} vs ${esc(teamName(m, 1))}${h.mano != null ? ` · mano: ${SEATS[h.mano]}` : ''}</div>`;
  if (!an) return head + `<div class="small" style="text-align:center;margin-bottom:12px">No apuntaste tus cartas en esta mano, así que no se puede analizar.</div>
    <div class="small muted" style="text-align:center">${handSummary(m, h) || 'sin lances'}</div>
    <button class="action sec" data-act="closeSheet" style="margin-top:14px">Cerrar</button>`;
  const { sim, evals } = an;
  const row = (label, p, sub) => p == null ? '' : `<div class="prob"><div class="pl"><b>${label}</b><span>${Math.round(p * 100)}%</span></div>
    <div class="pb"><div style="width:${p * 100}%"></div></div>${sub ? `<div class="ps">${sub}</div>` : ''}</div>`;
  const P = (x) => Math.round(x * 100) + '%';
  const juegoRow = h.lances.juego.punto && !sim.hand.juego
    ? row('Punto', sim.punto.win, 'Nadie tenía juego')
    : row('Juego', sim.juego.winBoth, `Si las dos parejas tienen juego · ${sim.hand.juego ? `tienes juego (${sim.hand.sum})` : `no tienes juego (${sim.hand.sum})`}`);
  return head + `
    <div class="cards-sel">${h.cards.map((c) => `<span class="pc">${c}</span>`).join('')}</div>
    <div class="desc" style="margin-bottom:12px">${describeCards(h.cards)}</div>
    <div class="lbl">Probabilidad de que gane tu pareja</div>
    ${row('Grande', sim.grande)}
    ${row('Chica', sim.chica)}
    ${row('Pares', sim.pares.winBoth, `Si las dos parejas tienen pares · tu pareja tiene pares el ${P(sim.pares.mine)}, ellos el ${P(sim.pares.opp)}`)}
    ${juegoRow}
    <div class="lbl">Decisiones</div>
    ${evals.length ? evals.map((e) => `<div class="dec"><span class="vd ${e.verdict}"></span><div class="w"><b>${e.name}</b> · ${esc(e.accion)} <span class="vtag ${e.verdict}">${VLABEL[e.verdict]}</span><div class="d">${esc(e.why)}</div></div></div>`).join('')
      : '<div class="small muted">No hubo decisiones que juzgar en esta mano.</div>'}
    <button class="action sec" data-act="closeSheet" style="margin-top:14px">Cerrar</button>`;
}

/* --- Puzles --- */
function renderPuzzles() {
  const P = MusPuzzles;
  const pz = state.pz;
  const best = state.settings.puzzleBest || {};
  if (!pz) {
    const own = ownItems();
    const ownBad = own.filter((x) => x.e.verdict !== 'buena').length;
    $app.innerHTML = `
      <div class="bar"><button class="round" data-act="go" data-view="home" aria-label="Volver">‹</button><h1>Puzles</h1><div></div></div>
      <div class="card small" style="line-height:1.5">Te ponemos en una situación de mesa (tus cartas, tu posición y lo que pasa) y eliges qué hacer. Después ves la probabilidad real de ganar y por qué.</div>
      <button class="pzcard" data-act="pzStart" data-set="own" ${own.length >= 3 ? '' : 'disabled'}>
        <div><b>⭐ Tus manos</b><span>${own.length >= 3 ? `Decisiones reales de tus partidas, primero las ${ownBad} que el análisis marcó como mejorables` : 'Apunta tus cartas en unas cuantas manos y aquí te saldrán tus propias jugadas'}</span></div>
        <em>${own.length >= 3 ? `${Math.min(10, own.length)} ›` : `${own.length}/3`}</em>
      </button>
      <button class="pzcard" data-act="pzStart" data-set="lvl1">
        <div><b>Nivel 1</b><span>10 situaciones básicas: grande, chica, pares, juego y órdagos</span></div>
        <em>${best.lvl1 != null ? `Récord ${String(best.lvl1).replace('.', ',')}/10` : 'Empezar ›'}</em>
      </button>
      <button class="pzcard" data-act="pzStart" data-set="lvl2">
        <div><b>Nivel 2 · Leer la mesa</b><span>Señas del compañero, quién corta y envites ya tirados</span></div>
        <em>${best.lvl2 != null ? `Récord ${String(best.lvl2).replace('.', ',')}/10` : 'Empezar ›'}</em>
      </button>
      <button class="pzcard" data-act="pzStart" data-set="random2">
        <div><b>Nivel 2 aleatorio</b><span>Mesas nuevas cada vez, con señas, cortes y envites sacados de las cartas reales</span></div>
        <em>${best.random2 != null ? `Récord ${String(best.random2).replace('.', ',')}/10` : 'Jugar ›'}</em>
      </button>
      <button class="pzcard" data-act="pzStart" data-set="random">
        <div><b>10 aleatorios</b><span>Manos nuevas cada vez, solo situaciones con respuesta clara</span></div>
        <em>${best.random != null ? `Récord ${String(best.random).replace('.', ',')}/10` : 'Jugar ›'}</em>
      </button>`;
    return;
  }
  const n = pz.items.length;
  if (pz.i >= n) {
    const score = pz.answers.reduce((a, x) => a + (x.grade === 'correcta' ? 1 : x.grade === 'aceptable' ? 0.5 : 0), 0);
    const r = score / n;
    const face = r >= 0.9 ? '🏆' : r >= 0.7 ? '👏' : r >= 0.5 ? '🙂' : '📚';
    $app.innerHTML = `
      <div class="bar"><button class="round" data-act="pzMenu" aria-label="Volver">‹</button><h1>Resultado</h1><div></div></div>
      <div class="winner"><div class="tro">${face}</div><b>${String(score).replace('.', ',')} / ${n}</b>
        <div class="muted small" style="margin-top:6px">${r >= 0.9 ? 'Muy fino.' : r >= 0.7 ? 'Bien jugado.' : r >= 0.5 ? 'Vas bien, repasa las falladas.' : 'Repasa las explicaciones y vuelve a intentarlo.'}</div></div>
      <div class="card">${pz.items.map((it, k) => { const a = pz.answers[k]; return `<div class="dec">
        <span class="vd ${a.grade === 'correcta' ? 'buena' : a.grade === 'aceptable' ? 'dudosa' : 'mala'}"></span>
        <div class="w"><b>${P.LT[it.lance]}</b> · ${it.cards} <span class="mini-cards">${Math.round(it.p * 100)}%</span><div class="d">${esc(it.own ? `${it.own.label} · en la partida: ${it.own.accion}` : it.prev ? it.prev[it.prev.length - 1] : P.situation(it))}</div></div></div>`; }).join('')}</div>
      <button class="action go" data-act="pzStart" data-set="${pz.set}">${pz.set === 'lvl1' ? 'Repetir nivel 1' : pz.set === 'lvl2' ? 'Repetir nivel 2' : pz.set === 'random2' ? 'Otras 10 mesas' : pz.set === 'own' ? 'Otra tanda de tus manos' : 'Otros 10 aleatorios'}</button>
      <button class="action sec" data-act="pzMenu">Volver a puzles</button>`;
    return;
  }
  const it = pz.items[pz.i] || (pz.items[pz.i] = P.randomPuzzle2(8));
  if (it.p == null) it.p = P.prob(it, 8);
  const g = P.grade(it, it.p);
  const ans = pz.answers[pz.i];
  const opts = P.options(it);
  const cls = (k) => !ans ? '' : g[k] === 'correcta' ? 'ok' : g[k] === 'aceptable' ? 'meh' : k === ans.choice ? 'bad' : 'dim';
  const head = ans ? (ans.grade === 'correcta' ? '✓ Correcto' : ans.grade === 'aceptable' ? '≈ Aceptable' : '✗ No era lo mejor') : '';
  $app.innerHTML = `
    <div class="bar"><button class="round" data-act="pzMenu" aria-label="Salir">‹</button><h1>Puzle ${pz.i + 1} / ${n}</h1><div></div></div>
    <div class="pzprog"><div style="width:${(pz.i / n) * 100}%"></div></div>
    <div class="pzbox">
      ${it.own ? `<div class="pzown">De tu partida · ${esc(it.own.label)}</div>` : ''}
      <div class="pzmeta">${esc(P.position(it.mano))}${it.score ? ` · ${esc(it.score)}` : ''}</div>
      <div class="pzlance">${P.LT[it.lance].toUpperCase()}</div>
      <div class="cards-sel">${it.cards.split(' ').map((c) => `<span class="pc big">${c}</span>`).join('')}</div>
      <div class="desc">${describeCards(it.cards.split(' '))}</div>
      ${P.context(it).length ? `<div class="pzctx">${P.context(it).map(([k, t]) => `<div><span>${k}</span>${esc(t)}</div>`).join('')}</div>` : ''}
      <div class="pzq">${esc(P.situation(it))}</div>
    </div>
    <div class="pzopts">${opts.map(([k, t]) => `<button class="pzopt ${cls(k)}" data-act="pzAnswer" data-k="${k}" ${ans ? 'disabled' : ''}>${t}${ans && k === ans.choice ? ' ←' : ''}</button>`).join('')}</div>
    ${ans ? `<div class="pzreveal ${ans.grade}">
        <b>${head}</b>
        <div class="pzp"><span>Tu pareja gana</span><div class="pb"><div style="width:${it.p * 100}%"></div></div><strong>${Math.round(it.p * 100)}%</strong></div>
        <p>${esc(P.explain(it, it.p))}</p>
        ${it.tip ? `<p class="muted">${esc(it.tip)}</p>` : ''}
        ${it.own ? `<p class="pzdid">En la partida: <b>${esc(it.own.accion)}</b>${ans.choice === it.own.did ? ' — hoy has elegido lo mismo.' : ' — hoy has elegido distinto.'}</p>` : ''}
      </div>
      <button class="action go" data-act="pzNext">${pz.i + 1 < n ? 'Siguiente →' : 'Ver resultado'}</button>` : ''}`;
}

/* --- Ajustes --- */
function renderSettings() {
  $app.innerHTML = `
    <div class="bar">
      <button class="round" data-act="go" data-view="home" aria-label="Volver">‹</button>
      <h1>Ajustes</h1><div></div>
    </div>
    <div class="card">
      <div class="tog"><span>Preguntar mus y cartas (tarjeta opcional en la mano siguiente)</span>
        <button class="switch ${state.settings.askCards ? 'on' : ''}" data-act="toggleAsk" aria-label="Preguntar mus y cartas"></button></div>
    </div>
    <div class="card">
      <h2>Tus datos</h2>
      <div class="small muted" style="margin-bottom:10px">Las partidas viven solo en este móvil. Si borras Safari o cambias de móvil se pierden: guarda una copia en Archivos, iCloud o mándatela por WhatsApp.</div>
      <button class="action go" style="margin:0 0 8px" data-act="backup">💾 Guardar copia</button>
      <div class="small muted" style="margin-bottom:10px">${state.settings.lastBackup ? `Última copia: ${new Date(state.settings.lastBackup.at).toLocaleDateString('es-ES')} · ${handCount() - state.settings.lastBackup.hands} manos nuevas desde entonces` : 'Todavía no has guardado ninguna copia.'}</div>
      <div class="grid2">
        <button class="action sec" style="margin:0" data-act="copyAll">Copiar JSON</button>
        <label class="action sec" style="display:flex;align-items:center;justify-content:center;margin:0">Restaurar copia<input type="file" id="importFile" accept="application/json,.json" hidden></label>
      </div>
      <div class="small muted" style="margin-top:8px">${state.matches.length} partidas guardadas</div>
    </div>
    <div class="card">
      <h2>Cómo se cuenta</h2>
      <div class="small" style="line-height:1.55">
        <b>Envites</b> · <b>+</b> = envite querido (toca el número para elegir rápido). Tocar una pareja = <b>no quiero</b>: cobra el deje al momento. Si no tocas un lance, queda en paso.<br>
        <b>Conteo</b> · suma los tantos con +1 / +5. Si hubo envites queridos, pulsa “Contar envites” y toca quién gana cada uno.<br>
        <b>↺</b> deshace cualquier cosa.
      </div>
    </div>
    <div class="card">
      <h2>Instalar en el móvil</h2>
      <div class="small" style="line-height:1.5"><b>iPhone (Safari):</b> Compartir → “Añadir a pantalla de inicio”.<br><b>Android (Chrome):</b> ⋮ → “Instalar aplicación”.</div>
    </div>
    <button class="action danger" data-act="wipe">Borrar todas las partidas</button>`;
  document.getElementById('importFile').addEventListener('change', importFile);
}

/* --- Hojas --- */
function renderSheet() {
  const sh = state.sheet, m = cur();
  if (!sh || (!m && sh.type !== 'confirm' && sh.type !== 'hand')) { $modal.classList.add('hidden'); $modal.innerHTML = ''; return; }
  let html = '';
  if (sh.type === 'hand') html = handSheet(sh.mid, sh.hid);
  if (sh.type === 'hand') { /* ya hecho */ } else if (sh.type === 'confirm') {
    html = `<h2>${esc(sh.title)}</h2><div class="sub">${esc(sh.sub)}</div>
      <div class="sheet-actions"><button class="action sec" style="margin:0" data-act="closeSheet">Cancelar</button>
      <button class="action danger" style="margin:0" data-act="confirmYes">Borrar</button></div>`;
  } else if (sh.type === 'amount') {
    html = `<h2>${LN[sh.lance]}</h2><div class="sub">¿De cuánto es el envite?</div>
      <div class="chips">${AMOUNTS.map((a) => `<button class="chip" data-act="pickAmount" data-v="${a}">${a}</button>`).join('')}</div>
      <button class="action sec" data-act="pickAmount" data-v="0" style="margin-top:14px">Quitar envite</button>`;
  } else if (sh.type === 'ordago') {
    html = `<h2>Órdago querido</h2><div class="sub">Si no lo quieren, cierra y toca la pareja que lo echó.</div>
      <div class="lbl">¿En qué lance?</div>
      <div class="seg">${LANCES.map((L) => `<button class="${sh.lance === L ? 'on' : ''}" data-act="ordLance" data-l="${L}">${L === 'juego' && m.live.lances.juego.punto ? 'Punto' : LN[L]}</button>`).join('')}</div>
      <div class="lbl">¿Quién lo gana?</div>
      <div class="grid2">${[0, 1].map((t) => `<button class="tbtn" data-act="ordWin" data-team="${t}">${esc(teamName(m, t))}</button>`).join('')}</div>
      <button class="action sec" data-act="closeSheet" style="margin-top:14px">Cancelar</button>`;
  } else if (sh.type === 'mano') {
    html = `<h2>¿Quién es mano?</h2><div class="sub">La mano pasa sola hacia la derecha</div>
      <div class="grid2">${[0, 2, 1, 3].map((p) => `<button class="opt ${m.live.mano === p ? 'on' : ''}" data-act="fixMano" data-p="${p}">${SEATS[p]}</button>`).join('')}</div>
      <button class="action sec" data-act="manoOffSheet" style="margin-top:14px">No llevar la mano</button>`;
  }
  $modal.innerHTML = `<div class="sheet"><div class="grab"></div>${html}</div>`;
  $modal.classList.remove('hidden');
}

/* ---------- Utilidades ---------- */
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 2400);
}
function buzz() { try { navigator.vibrate?.(8); } catch { /* sin vibración */ } }
const exportData = () => ({ app: 'mus', version: 3, exportedAt: new Date().toISOString(), matches: state.matches });
const handCount = () => state.matches.reduce((a, m) => a + m.entries.length, 0);
/** Manos sin copia: solo se avisa (sin popup) cuando hay bastantes o hace tiempo. */
function backupDue() {
  const lb = state.settings.lastBackup, n = handCount();
  const since = n - (lb?.hands || 0);
  if (since <= 0) return 0;
  const days = lb ? (Date.now() - new Date(lb.at).getTime()) / 864e5 : Infinity;
  return since >= 20 || (days > 14 && since >= 5) ? since : 0;
}
/** Guarda una copia: en el móvil abre el menú de compartir (Archivos, iCloud, WhatsApp, correo…). */
async function backup() {
  const name = `mus-copia-${new Date().toISOString().slice(0, 10)}.json`;
  const json = JSON.stringify(exportData());
  const done = () => { state.settings.lastBackup = { at: new Date().toISOString(), hands: handCount() }; save(); render(); toast('Copia guardada'); };
  try {
    const file = new File([json], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: 'Copia de Mus' }); done(); return; }
  } catch (e) { if (e?.name === 'AbortError') return; }
  download(name, JSON.parse(json)); done();
}
function download(name, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function importFile(ev) {
  const file = ev.target.files[0];
  if (!file) return;
  file.text().then((txt) => {
    const data = JSON.parse(txt);
    const list = Array.isArray(data) ? data : data.matches || [data];
    let n = 0;
    for (const m of list) {
      if (!m?.id || !m.config || !Array.isArray(m.entries)) continue;
      const i = state.matches.findIndex((x) => x.id === m.id);
      if (i < 0) { state.matches.push(m); n++; }
      else if (m.entries.length > state.matches[i].entries.length) { state.matches[i] = m; n++; } // la copia tiene más manos
    }
    save(); toast(`${n} partidas importadas`); render();
  }).catch(() => toast('Archivo no válido'));
}
let pendingConfirm = null;
function ask(title, sub, fn) { pendingConfirm = fn; state.sheet = { type: 'confirm', title, sub }; renderSheet(); }
function setAmount(h, L, n) {
  const l = h.lances[L];
  l.amount = n;
  if (l.bet !== 'noquiero' && l.bet !== 'ordago') l.bet = n > 0 ? 'querido' : 'paso';
  if (h.phase === 'bet') l.touched = true;
  logAct(h, { a: 'envite', lance: L, amount: n });
}

/* ---------- Acciones ---------- */
const A = {
  go: (el) => { state.view = el.dataset.view; state.editing = false; render(); window.scrollTo(0, 0); },
  open: (el) => { state.currentId = el.dataset.id; state.view = 'match'; render(); window.scrollTo(0, 0); },
  toggleEdit: () => { state.editing = !state.editing; render(); },
  pickName: (el) => { const f = document.getElementById('newForm'); f['t' + el.dataset.i].value = el.dataset.n; },
  deleteMatch: (el) => ask('¿Borrar esta partida?', 'No se puede deshacer.', () => {
    state.matches = state.matches.filter((m) => m.id !== el.dataset.id);
    if (!state.matches.length) state.editing = false;
    save(); render();
  }),
  rematch: () => startMatch(cur().config),
  undo: () => {
    const m = cur(), st = state.undo[m.id];
    if (!st?.length) return;
    const prev = JSON.parse(st.pop());
    state.matches[state.matches.findIndex((x) => x.id === m.id)] = prev;
    state.sheet = null; persist(prev); render(); toast('Deshecho');
  },

  // Mano
  setMano: (el) => { const m = cur(); begin(m); m.live.mano = +el.dataset.p; persist(m); render(); },
  manoOff: () => { const m = cur(); begin(m); m.manoOff = true; persist(m); render(); },
  manoOffSheet: () => { const m = cur(); begin(m); m.manoOff = true; m.live.mano = null; state.sheet = null; persist(m); render(); },
  manoSheet: () => { state.sheet = { type: 'mano' }; renderSheet(); },
  fixMano: (el) => { const m = cur(); begin(m); m.live.mano = +el.dataset.p; state.sheet = null; persist(m); render(); },

  // Tantos sueltos
  adj: (el) => {
    const m = cur(); begin(m);
    const h = m.live, a = { team: +el.dataset.team, pts: +el.dataset.pts, seq: ++h.seq, phase: h.phase };
    h.adj.push(a); logAct(h, { a: 'suelto', team: a.team, pts: a.pts });
    buzz(); afterAction(m);
  },

  // Envites
  step: (el) => {
    const m = cur(), h = m.live, L = el.dataset.l, l = h.lances[L];
    begin(m);
    const n = +el.dataset.d > 0 ? (l.amount === 0 ? 2 : l.amount + 1) : (l.amount <= 2 ? 0 : l.amount - 1);
    setAmount(h, L, n); buzz(); afterAction(m);
  },
  amountSheet: (el) => { state.sheet = { type: 'amount', lance: el.dataset.l }; renderSheet(); },
  pickAmount: (el) => { const m = cur(); begin(m); setAmount(m.live, state.sheet.lance, +el.dataset.v); state.sheet = null; afterAction(m); },
  tapTeam: (el) => {
    const m = cur(), h = m.live, L = el.dataset.l, l = h.lances[L], t = +el.dataset.team;
    begin(m);
    if (l.bet === 'noquiero' && l.bettor === t) { l.bet = l.amount > 0 ? 'querido' : 'paso'; l.bettor = null; l.seq = null; }
    else { l.bet = 'noquiero'; l.bettor = t; l.seq = ++h.seq; }
    l.touched = true;
    logAct(h, { a: 'noquiero', lance: L, team: l.bettor, amount: l.amount });
    buzz(); afterAction(m);
  },
  togglePunto: () => { const m = cur(), l = m.live.lances.juego; begin(m); l.punto = !l.punto; if (l.punto) l.jugada = null; else if (l.winner != null) l.jugada = 2; logAct(m.live, { a: 'punto', v: l.punto }); afterAction(m); },
  ordagoSheet: () => { state.sheet = { type: 'ordago', lance: LANCES[Math.max(0, betPointer(cur().live))] }; renderSheet(); },
  ordLance: (el) => { state.sheet.lance = el.dataset.l; renderSheet(); },
  ordWin: (el) => {
    const m = cur(), h = m.live, L = state.sheet.lance, t = +el.dataset.team;
    begin(m);
    Object.assign(h.lances[L], { bet: 'ordago', winner: t, bettor: null, amount: 0, touched: true });
    logAct(h, { a: 'ordago', lance: L, winner: t });
    state.sheet = null; finishHand(m);
  },

  // Contar
  startCount: () => {
    const m = cur(), h = m.live; begin(m);
    h.phase = 'count'; h.countAt = new Date().toISOString(); logAct(h, { a: 'contar' });
    m.prompt = null;
    afterAction(m); window.scrollTo({ top: 0, behavior: 'smooth' });
  },
  backToBet: () => { const m = cur(); begin(m); m.live.phase = 'bet'; afterAction(m); },
  countTap: (el) => {
    const m = cur(), h = m.live, L = el.dataset.l, l = h.lances[L], t = +el.dataset.team;
    begin(m);
    l.winner = l.winner === t ? null : t;
    logAct(h, { a: 'ganaEnvite', lance: L, team: l.winner, amount: l.amount });
    buzz(); afterAction(m);
  },
  nextHand: () => { const m = cur(); begin(m); finishHand(m); },

  // Tarjeta de mus / cartas de la mano anterior
  pMus: (el) => {
    const m = cur(), h = m.entries.find((e) => e.id === m.prompt); if (!h) return;
    const v = +el.dataset.v; h.mus = h.mus === v ? null : v; save(); render();
  },
  pRm: (el) => { const m = cur(), h = m.entries.find((e) => e.id === m.prompt); if (h?.cards) { h.cards.splice(+el.dataset.i, 1); if (!h.cards.length) h.cards = null; } save(); render(); },
  pAdd: (el) => {
    const m = cur(), h = m.entries.find((e) => e.id === m.prompt); if (!h) return;
    h.cards = h.cards || [];
    if (h.cards.length < 4) h.cards.push(el.dataset.v);
    save(); render();
  },
  pClear: () => { const m = cur(), h = m.entries.find((e) => e.id === m.prompt); if (h) h.cards = null; save(); render(); },
  pClose: () => { const m = cur(); m.prompt = null; state.cardsOpen = false; save(); render(); },

  pzStart: (el) => {
    const set = el.dataset.set;
    const items = set === 'own' ? MusPuzzles.ownSet(ownItems(), 10) : set === 'lvl1' || set === 'lvl2' ? MusPuzzles[set === 'lvl1' ? 'LEVEL1' : 'LEVEL2'].map((x) => Object.assign({}, x)) : set === 'random2' ? Array(10).fill(null) /* se generan al llegar a cada una */ : MusPuzzles.randomSet(10, 8);
    state.pz = { set, items, i: 0, answers: [] };
    state.view = 'puzzles'; render(); window.scrollTo(0, 0);
  },
  pzAnswer: (el) => {
    const pz = state.pz, it = pz.items[pz.i];
    if (pz.answers[pz.i]) return;
    const g = MusPuzzles.grade(it, it.p);
    pz.answers[pz.i] = { choice: el.dataset.k, grade: g[el.dataset.k] };
    buzz(); render();
  },
  pzNext: () => {
    const pz = state.pz;
    pz.i++;
    if (pz.i >= pz.items.length) {
      const score = pz.answers.reduce((a, x) => a + (x.grade === 'correcta' ? 1 : x.grade === 'aceptable' ? 0.5 : 0), 0);
      const best = (state.settings.puzzleBest ||= {});
      if (pz.set !== 'own' && (best[pz.set] == null || score > best[pz.set])) best[pz.set] = score;
      save();
    }
    render(); window.scrollTo(0, 0);
  },
  pzMenu: () => { state.pz = null; state.view = 'puzzles'; render(); window.scrollTo(0, 0); },
  openHand: (el) => { state.sheet = { type: 'hand', mid: el.dataset.mid, hid: el.dataset.hid }; renderSheet(); },

  // Hojas
  closeSheet: () => { pendingConfirm = null; state.sheet = null; renderSheet(); },
  confirmYes: () => { const fn = pendingConfirm; pendingConfirm = null; state.sheet = null; renderSheet(); if (fn) fn(); },

  // Estadísticas / ajustes
  deleteHand: (el) => ask('¿Borrar esta mano?', 'Puedes recuperarla con ↺ en la partida.', () => {
    const m = cur(); begin(m);
    m.entries = m.entries.filter((e) => e.id !== el.dataset.id);
    persist(m); render();
  }),
  toggleAsk: () => { state.settings.askCards = !state.settings.askCards; save(); render(); },
  copyAll: () => {
    try { navigator.clipboard.writeText(JSON.stringify(exportData())).then(() => toast('Copiado'), () => toast('No se pudo copiar')); }
    catch { toast('No se pudo copiar'); }
  },
  backup: () => backup(),
  exportAll: () => download(`mus-partidas-${new Date().toISOString().slice(0, 10)}.json`, exportData()),
  wipe: () => ask('¿Borrar TODAS las partidas?', 'Haz una copia antes si quieres conservarlas.', () => { state.matches = []; save(); render(); }),
};

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) { if (ev.target === $modal) A.closeSheet(); return; }
  const fn = A[el.dataset.act];
  if (fn && !el.disabled) { ev.preventDefault(); fn(el); }
});

// Mantener la pantalla encendida mientras se juega
async function keepAwake() {
  try { if ('wakeLock' in navigator && document.visibilityState === 'visible') await navigator.wakeLock.request('screen'); } catch { /* sin soporte */ }
}
document.addEventListener('visibilitychange', keepAwake);
keepAwake();

// Al abrir, ir directo a la partida en curso
(function boot() {
  try { navigator.storage?.persist?.(); } catch { /* sin soporte */ } // pide al navegador que no borre los datos
  const live = [...state.matches].filter((m) => !m.finishedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (live) { state.currentId = live.id; state.view = 'match'; }
  render();
})();
