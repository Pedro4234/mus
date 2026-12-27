/* El tablero: la única autoridad sobre las reglas (como en un ajedrez).
 *
 *   newGame(opts)          → estado con las cartas ya repartidas
 *   legal(estado)          → qué puede hacer quien tiene el turno
 *   apply(estado, acción)  → estado nuevo; lanza un error si la acción no es legal
 *   nextHand(estado)       → reparte la mano siguiente
 *   step(estado, acción)   → como apply, pero cambia el propio estado (más rápido, para entrenar)
 *   view(estado, asiento)  → lo que ve ese jugador (sin cartas ajenas ni la semilla)
 *
 * Asientos en orden de juego: 0 = tú, 1 = rival dcha., 2 = compañero, 3 = rival izda. Parejas: 0+2 y 1+3.
 * Primero se habla de mus: si los cuatro quieren, cada uno descarta de 0 a 4 cartas y se vuelve a preguntar;
 * en cuanto uno corta, se juega. 8 reyes (3 = rey, 2 = as), a 40 tantos.
 */
'use strict';

const Mus = (() => {
  const SUITS = ['oros', 'copas', 'espadas', 'bastos'];
  const RANKS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
  const LANCES = ['grande', 'chica', 'pares', 'juego'];
  const JUEGO_ORDER = [33, 34, 35, 36, 37, 40, 32, 31]; // de peor a mejor
  const MIN_BET = 2;

  const team = (seat) => seat % 2;
  const seatsFrom = (seat) => [0, 1, 2, 3].map((i) => (seat + i) % 4);

  /* ---------- Baraja ---------- */
  const newDeck = () => SUITS.flatMap((s) => RANKS.map((n) => ({ n, s })));

  // Generador con semilla: la misma semilla da siempre la misma partida (útil para probar y repetir).
  function draw(st) {
    st.rng = (st.rng + 0x6D2B79F5) | 0;
    let t = st.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function shuffle(deck, st) {
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(draw(st) * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  }

  /* ---------- Valor de las manos ---------- */
  const rank = (c) => (c.n === 3 ? 12 : c.n === 2 ? 1 : c.n);
  const points = (c) => Math.min(rank(c), 10);
  const pack = (xs) => xs.reduce((a, x) => a * 16 + x, 0);

  const grande = (h) => pack(h.map(rank).sort((a, b) => b - a));
  const chica = (h) => pack(h.map((c) => 13 - rank(c)).sort((a, b) => b - a));
  function pares(h) { // null, o { kind, pts, key }
    if (h.length < 4) return null; // ha descartado y espera cartas
    const count = {};
    h.forEach((c) => { const r = rank(c); count[r] = (count[r] || 0) + 1; });
    const g = Object.keys(count).map((r) => ({ r: +r, n: count[r] })).sort((a, b) => b.n - a.n || b.r - a.r);
    if (g[0].n === 4) return { kind: 'duples', pts: 3, key: pack([3, g[0].r, g[0].r]) };
    if (g[0].n === 3) return { kind: 'medias', pts: 2, key: pack([2, g[0].r, 0]) };
    if (g[0].n === 2 && g[1].n === 2) return { kind: 'duples', pts: 3, key: pack([3, g[0].r, g[1].r]) };
    if (g[0].n === 2) return { kind: 'pareja', pts: 1, key: pack([1, g[0].r, 0]) };
    return null;
  }
  const sum = (h) => h.reduce((a, c) => a + points(c), 0);
  const hasJuego = (h) => sum(h) >= 31;
  const juegoPts = (h) => (sum(h) === 31 ? 3 : 2);

  const KEY = { grande, chica, pares: (h) => pares(h).key, juego: (h) => JUEGO_ORDER.indexOf(sum(h)), punto: sum };

  // Clave comparable de una mano en un lance (mayor = mejor); null si no puede jugarlo.
  function key(lance, h) {
    if ((lance === 'pares' && !pares(h)) || (lance === 'juego' && !hasJuego(h)) || (lance === 'punto' && hasJuego(h))) return null;
    return KEY[lance](h);
  }

  // Mejor asiento de un lance; `seats` va en orden desde la mano, así que el empate es del más cercano a ella.
  function best(st, lance, seats) {
    return seats.reduce((b, s) => (KEY[lance](st.hands[s]) > KEY[lance](st.hands[b]) ? s : b));
  }

  /* ---------- Partida ---------- */
  function newGame({ seed = 1, target = 40, mano = 0, hands = null, mus = true, habits = null } = {}) {
    const st = { rng: seed | 0, target, mano, mus, score: [0, 0], handNo: 1 };
    // Lo que todos han visto hacer a cada uno: [turnos sin apuesta o con ella, envites y subidas, órdagos, veces que contesta, no quieros]
    st.habits = habits ? habits.map((h) => h.slice()) : [0, 1, 2, 3].map(() => [0, 0, 0, 0, 0]);
    deal(st, hands);
    return st;
  }

  function deal(st, hands) {
    const deck = shuffle(newDeck(), st);
    st.hands = hands || [[], [], [], []];
    if (!hands) for (let i = 0; i < 16; i++) st.hands[(st.mano + i) % 4].push(deck[i]);
    const dealt = new Set(st.hands.flat().map((c) => c.n + c.s));
    st.stock = deck.filter((c) => !dealt.has(c.n + c.s)); // mazo
    st.pile = [];          // descartes de rondas anteriores
    st.out = [];           // descartes de esta ronda
    st.round = 0;          // rondas de mus jugadas
    st.discards = [0, 0, 0, 0]; // cuántas tiró cada uno en la última ronda (se ve en la mesa)
    st.cutter = null;      // quién cortó
    st.phase = 'bet';      // bet → handEnd | gameOver
    st.winner = null;
    st.declared = { pares: null, juego: null };
    st.results = {};       // resultado de cada lance
    st.awards = [];        // tantos de la mano, en el orden en que se cobran
    st.log = [];
    if (st.mus) startTalk(st, 'mus'); else startLance(st, 0);
  }

  /* ---------- Mus ---------- */
  function startTalk(st, name) { // name: 'mus' | 'descarte'
    const seats = seatsFrom(st.mano);
    st.lance = { i: -1, name, tag: name + st.round, seats, queue: seats.slice(), bet: null };
  }
  function stepMus(st, action) {
    const L = st.lance, seat = L.queue[0];
    if (action.type === 'corto') { st.cutter = seat; return startLance(st, 0); }
    if (action.type === 'descarte') {
      const keep = st.hands[seat].filter((c, i) => !action.cards.includes(i));
      st.out.push(...st.hands[seat].filter((c, i) => action.cards.includes(i)));
      st.hands[seat] = keep;
      st.discards[seat] = action.cards.length;
    }
    L.queue.shift();
    if (L.queue.length) return;
    if (L.name === 'mus') return startTalk(st, 'descarte');
    // Han tirado los cuatro: se reparte. Si se acaba el mazo, se barajan los descartes.
    for (const s of L.seats) while (st.hands[s].length < 4) {
      if (!st.stock.length) {
        const from = st.pile.length ? 'pile' : 'out';
        st.stock = shuffle(st[from], st); st[from] = [];
      }
      st.hands[s].push(st.stock.pop());
    }
    st.pile.push(...st.out); st.out = [];
    st.round++;
    startTalk(st, 'mus');
  }
  const goodDiscard = (cs) => Array.isArray(cs) && cs.length <= 4 && new Set(cs).size === cs.length && cs.every((i) => Number.isInteger(i) && i >= 0 && i < 4);

  function startLance(st, i) {
    if (i === LANCES.length) return finishHand(st);
    let lance = LANCES[i];
    const order = seatsFrom(st.mano);
    let seats = order;
    if (lance === 'pares' || lance === 'juego') {
      // El tablero mira las cartas y declara por cada jugador: nadie puede equivocarse ni mentir.
      const has = st.hands.map((h) => (lance === 'pares' ? !!pares(h) : hasJuego(h)));
      st.declared[lance] = has;
      seats = order.filter((s) => has[s]);
      if (lance === 'juego' && !seats.length) { lance = 'punto'; seats = order; }
    }
    st.lance = { i, name: lance, tag: lance, seats, queue: seats.slice(), bet: null };
    if (!seats.length) return endLance(st, { how: 'nadie' });
    if (new Set(seats.map(team)).size === 1) return endLance(st, { how: 'solos', team: team(seats[0]) });
  }

  const turn = (st) => (st.phase === 'bet' ? st.lance.queue[0] : null);

  function legal(st) {
    if (st.phase !== 'bet') return [];
    const { bet, name } = st.lance;
    if (name === 'mus') return [{ type: 'mus' }, { type: 'corto' }];
    if (name === 'descarte') return [{ type: 'descarte' }];
    if (!bet) return [{ type: 'paso' }, { type: 'envido', min: MIN_BET, max: st.target }, { type: 'ordago' }];
    const out = [{ type: 'quiero' }, { type: 'noquiero' }];
    if (!bet.ordago) {
      if (bet.amount + MIN_BET <= st.target) out.push({ type: 'subir', min: MIN_BET, max: st.target - bet.amount });
      out.push({ type: 'ordago' });
    }
    return out;
  }

  const apply = (prev, action) => step(JSON.parse(JSON.stringify(prev)), action);

  function step(st, action) {
    const rule = legal(st).find((a) => a.type === action.type);
    if (!rule) throw new Error(`Acción no permitida: ${action.type}`);
    if (rule.min && !(Number.isInteger(action.n) && action.n >= rule.min && action.n <= rule.max)) {
      throw new Error(`Cantidad no permitida: ${action.n}`);
    }
    if (action.type === 'descarte' && !goodDiscard(action.cards)) throw new Error('Descarte no permitido');
    const L = st.lance, seat = L.queue[0];
    const entry = { seat, lance: L.name, tag: L.tag, type: action.type };
    if (rule.min) entry.n = action.n;
    if (action.type === 'descarte') entry.n = action.cards.length; // cuántas, nunca cuáles
    st.log.push(entry);
    if (L.i < 0) { stepMus(st, action); return st; }
    const hb = st.habits[seat];
    hb[0]++;
    if (action.type === 'envido' || action.type === 'subir') hb[1]++;
    if (action.type === 'ordago') hb[2]++;
    if (L.bet) { hb[3]++; if (action.type === 'noquiero') hb[4]++; }
    if (hb[0] > 60) st.habits[seat] = hb.map((x) => x / 2); // pesa más lo reciente

    if (action.type === 'paso' || action.type === 'noquiero') {
      L.queue.shift();
      if (!L.queue.length) {
        if (action.type === 'paso') endLance(st, { how: 'paso' });
        else endLance(st, { how: 'noquiero', team: team(L.bet.seat), amount: Math.max(1, L.bet.prev) });
      }
    } else if (action.type === 'quiero') {
      endLance(st, L.bet.ordago ? { how: 'ordago' } : { how: 'querido', amount: L.bet.amount });
    } else {
      const had = L.bet ? L.bet.amount : 0;
      const ordago = action.type === 'ordago';
      L.bet = { seat, prev: had, amount: ordago ? had : had + action.n, ordago };
      // Contesta la otra pareja, empezando por el siguiente en el orden; basta con que uno quiera.
      L.queue = seatsFrom(seat).filter((s) => team(s) !== team(seat) && L.seats.includes(s));
    }
    return st;
  }

  function endLance(st, res) {
    const L = st.lance;
    st.results[LANCES[L.i]] = { lance: L.name, seats: L.seats, ...res };
    if (res.how === 'ordago') {
      const seat = best(st, L.name, L.seats);
      Object.assign(st.results[LANCES[L.i]], { seat, team: team(seat) });
      st.awards.push({ team: team(seat), lance: L.name, why: 'órdago', pts: st.target - st.score[team(seat)] });
      st.score[team(seat)] = st.target;
      return endGame(st, team(seat));
    }
    if (res.how === 'noquiero' && award(st, res.team, L.name, 'no quiero', res.amount)) return;
    startLance(st, L.i + 1);
  }

  // Suma tantos; devuelve true si con ellos se acaba la partida.
  function award(st, t, lance, why, pts) {
    const got = Math.min(pts, st.target - st.score[t]);
    st.score[t] += got;
    st.awards.push({ team: t, lance, why, pts: got });
    if (st.score[t] < st.target) return false;
    endGame(st, t);
    return true;
  }
  function endGame(st, t) { st.phase = 'gameOver'; st.winner = t; st.lance.queue = []; }

  // Recuento en orden: grande, chica, pares, juego. Gana el primero que llega, aunque el otro también llegase después.
  function finishHand(st) {
    for (const key of LANCES) {
      const r = st.results[key];
      if (r.how === 'nadie') continue;
      if (r.team == null) { r.seat = best(st, r.lance, r.seats); r.team = team(r.seat); }
      if (r.how === 'querido' && award(st, r.team, r.lance, 'envite', r.amount)) return;
      if ((key === 'grande' || key === 'chica') && r.how === 'paso' && award(st, r.team, r.lance, 'en paso', 1)) return;
      if (r.lance === 'punto' && award(st, r.team, r.lance, 'punto', 1)) return;
      if (r.lance === 'pares' || r.lance === 'juego') {
        for (const s of r.seats.filter((x) => team(x) === r.team)) {
          const h = st.hands[s];
          const [why, pts] = r.lance === 'pares' ? [pares(h).kind, pares(h).pts] : [`juego de ${sum(h)}`, juegoPts(h)];
          if (award(st, r.team, r.lance, why, pts)) return;
        }
      }
    }
    st.phase = 'handEnd';
  }

  const nextHand = (prev) => redeal(JSON.parse(JSON.stringify(prev)));
  function redeal(st) {
    if (st.phase !== 'handEnd') throw new Error('La mano no ha terminado');
    st.mano = (st.mano + 1) % 4;
    st.handNo++;
    deal(st);
    return st;
  }

  // Lo que un jugador puede saber. Los bots solo reciben esto.
  function view(st, seat) {
    const v = JSON.parse(JSON.stringify(st));
    ['rng', 'stock', 'pile', 'out'].forEach((k) => delete v[k]);
    v.seat = seat;
    v.hands = v.hands.map((h, s) => (s === seat ? h : null)); // tampoco al acabar la mano: las cartas ajenas no se enseñan nunca
    return v;
  }

  return { SUITS, RANKS, LANCES, newDeck, newGame, legal, apply, step, nextHand, redeal, view, turn, team, seatsFrom, rank, pares, sum, hasJuego, grande, chica, key };
})();
