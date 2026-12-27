/* Revisión de tus decisiones.
 *
 * Para cada decisión tuya: imagina cientos de repartos posibles que encajan con lo que TÚ sabías en ese momento
 * (tus cartas, tus descartes, cuántas tiró cada uno, quién declaró pares o juego, y cómo ha hablado cada cual),
 * juega el resto de la mano con cada opción y compara cuántas veces acabaríais ganando la partida.
 * Nunca usa las cartas que tenían de verdad los demás. */
'use strict';

const MusReview = (() => {
  const { ACTIONS, OUT } = MusBrain;
  const copy = (o) => JSON.parse(JSON.stringify(o));

  // La acción de la red más parecida a una jugada del tablero.
  function indexOf(a) {
    if (a.type === 'descarte') return -1;
    return ACTIONS.findIndex((x) => x.type === a.type && (!x.n || x.n === (a.n < 4 ? 2 : 5)));
  }

  // Qué guardaría un jugador si tiene que tirar k cartas.
  function keep(net, st, seat, hand, k) {
    if (!k) return hand;
    const s = { ...st, hands: st.hands.slice(), lance: { i: -1, name: 'descarte', tag: 'descarte', queue: [seat], seats: [seat], bet: null } };
    s.hands[seat] = hand;
    const ok = new Uint8Array(OUT);
    ACTIONS.forEach((a, i) => { if (a.type === 'descarte' && [1, 2, 4, 8].filter((b) => a.mask & b).length === k) ok[i] = 1; });
    const p = MusBrain.forward(net, MusBrain.encode(s, seat), ok).p;
    const out = MusBrain.toMove(p.indexOf(Math.max(...p)), hand).cards;
    return hand.filter((c, i) => !out.includes(i));
  }

  /* ctx = { st: estado cuando te toca, before: estados anteriores de esta ronda con lo que hizo cada uno, thrown: tus descartes } */
  function imagine(net, ctx, seat, rnd) {
    const { st, thrown } = ctx, known = new Set([...st.hands[seat], ...thrown].map((c) => c.n + c.s));
    const deck = Mus.newDeck().filter((c) => !known.has(c.n + c.s));
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    const hands = [], others = [0, 1, 2, 3].filter((s) => s !== seat), pile = [];
    hands[seat] = st.hands[seat];
    const full = [];
    for (const s of others) {
      let h = deck.splice(0, 4);
      for (const k of ctx.throws[s]) { // solo cuenta la última ronda completa y, si la hay, la que está a medias
        const kept = keep(net, st, s, h, k.n);
        pile.push(...h.filter((c) => !kept.includes(c)));
        h = kept;
        if (k.done) h = h.concat(deck.splice(0, k.n)); else { full[s] = null; }
      }
      hands[s] = h;
    }
    for (const key of ['pares', 'juego']) {
      const d = st.declared[key];
      if (d) for (const s of others) if ((key === 'pares' ? !!Mus.pares(hands[s]) : Mus.hasJuego(hands[s])) !== d[s]) return null;
    }
    // Cuánto encajan estas cartas con lo que han dicho.
    let w = 1;
    for (const b of ctx.before) {
      if (b.seat === seat) continue;
      const i = indexOf(b.action);
      if (i < 0) continue;
      const s = { ...b.st, hands: b.st.hands.slice() };
      s.hands[b.seat] = hands[b.seat];
      if (s.hands[b.seat].length < 4) continue; // habló de mus y ya ha tirado: poca información
      const ok = MusBrain.mask(s);
      const p = MusBrain.forward(net, MusBrain.encode(s, b.seat), ok).p[i], n = ok.reduce((a, x) => a + x, 0);
      w *= 0.85 * p + 0.15 / n;
    }
    return { hands, stock: deck, pile: pile.concat(thrown), w };
  }

  function worlds(net, ctx, seat, count, rnd) {
    const got = [];
    let tries = 0;
    while (got.length < count * 3 && tries++ < count * 60) { const g = imagine(net, ctx, seat, rnd); if (g) got.push(g); }
    if (!got.length) return [];
    const total = got.reduce((a, g) => a + g.w, 0), out = [];
    let i = 0, acc = got[0].w, u = rnd() * total / count;
    for (let k = 0; k < count; k++, u += total / count) { while (acc < u && i < got.length - 1) acc += got[++i].w; out.push(got[i]); }
    return out;
  }

  function options(net, ctx, seat, yours) {
    const st = ctx.st, legal = Mus.legal(st), can = (t) => legal.find((a) => a.type === t);
    if (st.lance.name === 'descarte') {
      const out = MusBrain.forward(net, MusBrain.encode(st, seat), MusBrain.mask(st)).p;
      return [...out.keys()].sort((a, b) => out[b] - out[a]).slice(0, 4).map((i) => MusBrain.toMove(i, st.hands[seat]));
    }
    const list = legal.map((a) => (a.min ? { type: a.type, n: a.min } : { type: a.type }));
    const big = can('envido') || can('subir');
    if (big && big.max >= 5) list.push({ type: big.type, n: 5 });
    return list.filter((a) => a.type !== yours.type || a.n !== yours.n);
  }
  const same = (a, b) => a.type === b.type && a.n === b.n && String([...(a.cards || [])].sort()) === String([...(b.cards || [])].sort());

  function play(net, ctx, seat, g, action, rnd) {
    const st = copy(ctx.st), t = Mus.team(seat);
    st.hands = g.hands.map((h) => h.slice()); st.stock = g.stock.slice(); st.pile = g.pile.slice(); st.out = []; st.rng = Math.floor(rnd() * 2 ** 31);
    Mus.step(st, action);
    while (st.phase === 'bet') {
      const s = Mus.turn(st);
      const p = MusBrain.forward(net, MusBrain.encode(st, s), MusBrain.mask(st)).p;
      Mus.step(st, MusBrain.toMove(MusBrain.sample(p, rnd()), st.hands[s]));
    }
    return MusTrain.chance(st, t);
  }

  // Valora una decisión. cost = puntos de probabilidad de ganar la partida que se pierden frente a la mejor opción.
  function judge(net, ctx, seat, yours, { count = 200, seed = 1 } = {}) {
    const rnd = MusTrain.rng(seed), W = worlds(net, ctx, seat, count, rnd);
    if (!W.length) return null;
    const L = ctx.st.lance;
    let ahead = null; // cuántas veces llevaba tu pareja la mejor jugada del lance
    if (L.i >= 0) ahead = W.reduce((n, g) => {
      const best = L.seats.reduce((x, s) => (Mus.key(L.name, g.hands[s]) > Mus.key(L.name, g.hands[x]) ? s : x));
      return n + (Mus.team(best) === Mus.team(seat) ? 1 : 0);
    }, 0) / W.length;
    // Un órdago de farol funciona contra estos bots porque se achican mucho, pero es mal consejo: solo se propone yendo por delante.
    const all = [yours, ...options(net, ctx, seat, yours).filter((a) => !same(a, yours) && (a.type !== 'ordago' || ahead > 0.6))];
    // Las mismas cartas y la misma suerte para todas las opciones: así solo cambia la decisión.
    const res = all.map((a) => W.map((g, k) => play(net, ctx, seat, g, a, MusTrain.rng(seed * 1000 + k))));
    const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length, v = res.map(mean);
    let b = 0;
    v.forEach((x, i) => { if (x > v[b]) b = i; });
    const diff = res[b].map((x, k) => x - res[0][k]), m = mean(diff);
    const se = Math.sqrt(diff.reduce((a, x) => a + (x - m) ** 2, 0)) / diff.length;
    // Solo es un fallo si la diferencia es clara y no puede ser suerte de la simulación.
    const mistake = b !== 0 && m > 0.007 && m > 2.5 * se;
    return { lance: L.name, yours, best: all[b], cost: m, se, ahead, mistake, big: mistake && m > 0.04, values: all.map((a, i) => ({ action: a, value: v[i] })) };
  }

  // Recorre una partida guardada y devuelve tus decisiones de una mano, cada una con lo que sabías entonces.
  function decisions(game, handNo, seat = 0) {
    let st = Mus.newGame({ seed: game.seed, mano: game.mano, habits: game.habits });
    const found = [];
    let before = [], thrown = [], throws = [[], [], [], []];
    for (const action of game.actions) {
      if (st.phase === 'handEnd') { if (st.handNo >= handNo) break; st = Mus.nextHand(st); before = []; thrown = []; throws = [[], [], [], []]; }
      const s = Mus.turn(st), here = st.handNo === handNo;
      if (here && s === seat) {
        const v = Mus.view(st, seat); // a partir de aquí, las cartas ajenas no existen
        v.hands = v.hands.map((h) => h || []);
        found.push({ ctx: { st: v, before: before.slice(), thrown: thrown.slice(), throws: throws.map((x) => x.slice()) }, action });
      }
      if (here) {
        const v = Mus.view(st, seat); v.hands = v.hands.map((h) => h || []);
        before.push({ st: v, seat: s, action: s === seat || action.type !== 'descarte' ? action : { type: 'descarte' } });
        if (action.type === 'descarte') {
          if (s === seat) thrown.push(...action.cards.map((i) => st.hands[s][i]));
          throws[s] = throws[s].filter((x) => x.done).slice(-1).concat({ n: action.cards.length, done: false });
        }
      }
      const round = st.round, pile = st.pile.length;
      st = Mus.apply(st, action);
      if (st.round !== round) { // cartas nuevas: lo dicho antes ya no informa de las manos
        before = [];
        throws = throws.map((x) => x.slice(-1).map((y) => ({ ...y, done: true })));
        // Si se han barajado los descartes, lo que tiraste en rondas anteriores puede haber vuelto.
        const now = st.discards.reduce((a, n) => a + n, 0);
        if (st.pile.length < now) thrown = [];
        else if (st.pile.length < pile + now) thrown = thrown.slice(-st.discards[seat]);
      }
    }
    return found;
  }

  return { decisions, judge, worlds, same };
})();
