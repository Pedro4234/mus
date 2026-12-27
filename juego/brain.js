/* El cerebro de un bot: una red neuronal pequeña.
 *
 *   entradas (lo que ve el jugador) → 96 neuronas → probabilidad de cada acción + cómo cree que irá la mano
 *
 * encode() solo usa información que ese asiento conoce: sus cartas, el marcador y lo que se ha dicho en la mesa. */
'use strict';

const MusBrain = (() => {
  // Acciones que puede elegir. Los descartes son las 15 combinaciones de sus 4 cartas, ordenadas de mayor a menor.
  const ACTIONS = [
    { type: 'mus' }, { type: 'corto' }, { type: 'paso' },
    { type: 'envido', n: 2 }, { type: 'envido', n: 5 },
    { type: 'quiero' }, { type: 'noquiero' },
    { type: 'subir', n: 2 }, { type: 'subir', n: 5 }, { type: 'ordago' },
  ];
  for (let m = 1; m < 16; m++) ACTIONS.push({ type: 'descarte', mask: m });
  const OUT = ACTIONS.length, HIDDEN = 96;
  const RANKS = [1, 4, 5, 6, 7, 10, 11, 12];
  const NAMES = ['mus', 'descarte', 'grande', 'chica', 'pares', 'juego', 'punto'];
  const KINDS = ['pareja', 'medias', 'duples'];
  const JUEGOS = [31, 32, 33, 34, 35, 36, 37, 40];
  const MAX_ROUNDS = 6; // a partir de aquí el modelo corta, para que no haya mus eterno

  const sorted = (h) => [0, 1, 2, 3].sort((a, b) => Mus.rank(h[b]) - Mus.rank(h[a]) || a - b);

  // Devuelve { idx, val, k }: solo las entradas distintas de cero.
  function encode(st, seat) {
    const idx = [], val = [];
    let at = 0;
    const put = (v) => { if (v) { idx.push(at); val.push(+v); } at++; };
    const one = (i, n) => { if (i >= 0) { idx.push(at + i); val.push(1); } at += n; };
    const rel = (s) => (s == null ? -1 : (s - seat + 4) % 4);
    const h = st.hands[seat], p = Mus.pares(h), sum = Mus.sum(h), L = st.lance, mine = Mus.team(seat);
    put(1);
    sorted(h).forEach((i) => one(RANKS.indexOf(Mus.rank(h[i])), 8));
    for (const r of RANKS) put(h.filter((c) => Mus.rank(c) === r).length / 2);
    one(p ? KINDS.indexOf(p.kind) : -1, 3);
    one(sum >= 31 ? JUEGOS.indexOf(sum) : -1, 8);
    put(sum / 40);
    one(NAMES.indexOf(L.name), 7);
    one(rel(st.mano), 4);
    put(st.score[mine] / 40); put(st.score[1 - mine] / 40);
    put(st.score[mine] >= 30); put(st.score[1 - mine] >= 30);
    put(st.round / 3); one(rel(st.cutter), 4);
    for (let i = 0; i < 4; i++) put(st.discards[(seat + i) % 4] / 4);
    for (const key of ['pares', 'juego']) {
      const d = st.declared[key];
      for (let i = 1; i < 4; i++) { put(d && d[(seat + i) % 4]); put(d && !d[(seat + i) % 4]); }
    }
    const b = L.bet;
    put(!!b); put(b ? b.amount / 10 : 0); put(b ? b.prev / 10 : 0); put(!!(b && b.ordago)); one(b ? rel(b.seat) : -1, 4);
    put(b && L.queue.length > 1); // si no quiero, aún puede querer mi compañero
    // Lo último que hizo cada uno en cada lance: pasar, apostar o contestar
    const did = {};
    for (const a of st.log) if (a.lance !== 'mus' && a.lance !== 'descarte') did[(a.lance === 'punto' ? 'juego' : a.lance) + (a.seat - seat + 4) % 4] = a.type;
    for (const key of Mus.LANCES) for (let i = 0; i < 4; i++) {
      const t = did[key + i];
      put(t === 'paso'); put(t === 'envido' || t === 'subir' || t === 'ordago'); put(t === 'quiero'); put(t === 'noquiero');
    }
    for (const key of Mus.LANCES) { const r = st.results[key]; put(r && r.how === 'querido' ? r.amount / 10 : 0); }
    // Cómo suele jugar cada uno de los otros tres
    for (let i = 1; i < 4; i++) {
      const [n, bets, ords, faced, folds] = st.habits ? st.habits[(seat + i) % 4] : [0, 0, 0, 0, 0];
      put(Math.min(n, 20) / 20); put(bets / (n + 2)); put(2 * ords / (n + 2)); put(Math.min(faced, 10) / 10); put(folds / (faced + 2));
    }
    return { idx, val, size: at };
  }

  // Qué acciones de la red son legales ahora.
  function mask(st) {
    const ok = new Uint8Array(OUT);
    if (st.lance.name === 'mus' && st.round >= MAX_ROUNDS) { ok[1] = 1; return ok; }
    const legal = {};
    for (const a of Mus.legal(st)) legal[a.type] = a;
    ACTIONS.forEach((a, i) => { const l = legal[a.type]; ok[i] = l && (!a.n || a.n <= l.max) ? 1 : 0; });
    return ok;
  }

  // Pasa de la acción de la red a la del tablero.
  function toMove(i, hand) {
    const a = ACTIONS[i];
    if (a.type !== 'descarte') return a;
    return { type: 'descarte', cards: sorted(hand).filter((c, k) => a.mask & (1 << k)) };
  }

  const IN = encode(Mus.view(Mus.newGame(), 0), 0).size;

  function create(rnd) {
    const f = (n, s) => Float32Array.from({ length: n }, () => (rnd() * 2 - 1) * s);
    return { w1: f(IN * HIDDEN, 0.15), b1: new Float32Array(HIDDEN), w2: f(HIDDEN * (OUT + 1), 0.02), b2: new Float32Array(OUT + 1) };
  }

  // Calcula las probabilidades. La última salida es el valor (cómo cree que irá la mano).
  function forward(net, x, ok) {
    const h = new Float32Array(HIDDEN);
    for (let j = 0; j < HIDDEN; j++) h[j] = net.b1[j];
    for (let k = 0; k < x.idx.length; k++) {
      const o = x.idx[k] * HIDDEN, v = x.val[k];
      for (let j = 0; j < HIDDEN; j++) h[j] += v * net.w1[o + j];
    }
    for (let j = 0; j < HIDDEN; j++) if (h[j] < 0) h[j] = 0;
    const z = Float32Array.from(net.b2);
    for (let j = 0; j < HIDDEN; j++) {
      if (!h[j]) continue;
      const o = j * (OUT + 1), v = h[j];
      for (let i = 0; i <= OUT; i++) z[i] += v * net.w2[o + i];
    }
    let max = -Infinity, total = 0;
    for (let i = 0; i < OUT; i++) if (ok[i] && z[i] > max) max = z[i];
    const p = new Float32Array(OUT);
    for (let i = 0; i < OUT; i++) if (ok[i]) total += (p[i] = Math.exp(z[i] - max));
    for (let i = 0; i < OUT; i++) p[i] /= total;
    return { h, p, value: z[OUT] };
  }

  function sample(p, u) {
    let last = 0;
    for (let i = 0; i < OUT; i++) if (p[i] > 0) { last = i; if ((u -= p[i]) < 0) return i; }
    return last;
  }

  // Guardar y cargar: números redondeados para que el archivo sea pequeño.
  const toJSON = (net) => Object.fromEntries(Object.entries(net).map(([k, a]) => [k, Array.from(a, (x) => Math.round(x * 1e4) / 1e4)]));
  function fromJSON(o) {
    const net = {}, old = (IN - 15) * HIDDEN;
    // Los modelos de antes no tenían memoria: se completan con ceros y juegan igual que siempre.
    if (o && Array.isArray(o.w1) && o.w1.length === old) o = { ...o, w1: o.w1.concat(new Array(15 * HIDDEN).fill(0)) };
    for (const [k, n] of [['w1', IN * HIDDEN], ['b1', HIDDEN], ['w2', HIDDEN * (OUT + 1)], ['b2', OUT + 1]]) {
      if (!o || !Array.isArray(o[k]) || o[k].length !== n || !o[k].every(Number.isFinite)) throw new Error('Modelo no compatible con esta versión');
      net[k] = Float32Array.from(o[k]);
    }
    return net;
  }

  return { ACTIONS, IN, OUT, HIDDEN, encode, mask, toMove, create, forward, sample, toJSON, fromJSON };
})();
