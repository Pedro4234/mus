/* Motor de análisis de mus.
 *
 * 1. Reglas: compara manos en grande, chica, pares, juego y punto (empates → gana el más cercano a la mano).
 * 2. Simulación Monte Carlo: con tus 4 cartas, reparte al azar las demás a los otros tres
 *    y calcula la probabilidad de que tu pareja gane cada lance.
 * 3. Evaluación: compara lo que hizo tu pareja en cada lance con lo que era rentable.
 *
 * Asientos relativos a ti, en el orden en que pasa la mano: 0 = tú, 1 = rival dcha, 2 = compañero, 3 = rival izda.
 * Tu pareja = asientos 0 y 2.
 */
'use strict';

const MusAnalysis = (() => {
  /* ---------- Cartas y baraja ---------- */
  const RANKS = { 8: ['A', '4', '5', '6', '7', 'S', 'C', 'R'], 4: ['A', '2', '3', '4', '5', '6', '7', 'S', 'C', 'R'] };

  function deckFor(reyes) {
    const d = [];
    const add = (c, n) => { for (let i = 0; i < n; i++) d.push(c); };
    if (reyes === 4) RANKS[4].forEach((c) => add(c, 4));
    else { add('R', 8); add('A', 8); ['C', 'S', '7', '6', '5', '4'].forEach((c) => add(c, 4)); }
    return d; // 40 cartas
  }
  // Con 8 reyes, el 3 es rey y el 2 es as.
  function norm(c, reyes) { if (reyes !== 4) { if (c === '3') return 'R'; if (c === '2') return 'A'; } return c; }
  const val = (c) => (c === 'R' || c === 'C' || c === 'S' ? 10 : c === 'A' ? 1 : +c);

  /* ---------- Rankings ---------- */
  // Cada función devuelve una clave numérica: mayor = mejor. null = no tiene la jugada.
  function makeRanker(reyes) {
    const order = RANKS[reyes === 4 ? 4 : 8];
    const r = {};
    order.forEach((c, i) => (r[c] = i + 1));
    const B = 16; // base para empaquetar 4 cartas en un número
    return {
      grande(h) { const s = h.map((c) => r[c]).sort((a, b) => b - a); return ((s[0] * B + s[1]) * B + s[2]) * B + s[3]; },
      chica(h) { const s = h.map((c) => B - r[c]).sort((a, b) => b - a); return ((s[0] * B + s[1]) * B + s[2]) * B + s[3]; },
      pares(h) {
        const cnt = {};
        h.forEach((c) => (cnt[c] = (cnt[c] || 0) + 1));
        const groups = Object.entries(cnt).map(([c, n]) => ({ k: r[c], n })).sort((a, b) => b.n - a.n || b.k - a.k);
        const g = groups[0];
        if (g.n === 4) return 3 * B * B + g.k * B + g.k;                        // duples (cuatro iguales)
        if (g.n === 2 && groups[1].n === 2) return 3 * B * B + g.k * B + groups[1].k; // duples
        if (g.n === 3) return 2 * B * B + g.k * B;                              // medias
        if (g.n === 2) return 1 * B * B + g.k * B;                              // pareja
        return null;
      },
      paresPts(h) { const k = this.pares(h); return k == null ? 0 : Math.floor(k / (B * B)); }, // 1, 2 o 3
      sum(h) { return h.reduce((a, c) => a + val(c), 0); },
      juego(h) { const s = this.sum(h); return s < 31 ? null : JUEGO_ORDER.length - JUEGO_ORDER.indexOf(s); },
      juegoPts(h) { const s = this.sum(h); return s < 31 ? 0 : s === 31 ? 3 : 2; },
      punto(h) { const s = this.sum(h); return s >= 31 ? null : s; },
    };
  }
  const JUEGO_ORDER = [31, 32, 40, 37, 36, 35, 34, 33];

  // Ganador de un lance: asientos en orden desde la mano; empate → el más cercano a la mano.
  function bestSeat(keys, mano) {
    let best = -1, bk = null;
    for (let i = 0; i < 4; i++) {
      const s = (mano + i) % 4, k = keys[s];
      if (k == null) continue;
      if (bk == null || k > bk) { best = s; bk = k; }
    }
    return best; // -1 si nadie tiene la jugada
  }
  const teamOf = (seat) => seat % 2; // 0 = tu pareja

  /* ---------- Simulación ---------- */
  function shuffleInto(arr, n, rnd) {
    // Fisher–Yates parcial: deja n cartas aleatorias al principio
    for (let i = 0; i < n; i++) {
      const j = i + Math.floor(rnd() * (arr.length - i));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
  }
  function rng(seed) { // generador con semilla para resultados estables
    let s = seed >>> 0 || 1;
    return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  }
  function shuffleRange(arr, start, n, rnd) {
    for (let i = start; i < start + n; i++) {
      const j = i + Math.floor(rnd() * (arr.length - i));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
  }

  /* ---------- Lectura de la mesa ----------
   * Lo que se ve en la mesa (señas, quién corta, quién envida) limita las manos posibles de cada jugador.
   * Modelo simple y explícito de cómo juega la gente:
   *   corta el mus  → tiene algo jugable: pares, la 31, dos reyes o dos ases
   *   envida grande → al menos dos reyes      envida chica → al menos dos ases
   *   envida pares  → medias, duples o pareja de reyes
   *   envida juego  → la 31 o la 32           envida punto → 28 o más
   */
  function makePreds(R) {
    const cnt = (h, c) => h.reduce((a, x) => a + (x === c ? 1 : 0), 0);
    const pr = (h) => R.paresPts(h);
    const parejaReyes = (h) => cnt(h, 'R') === 2 && pr(h) === 1;
    return {
      dos_reyes: (h) => cnt(h, 'R') === 2, tres_reyes: (h) => cnt(h, 'R') === 3,
      dos_ases: (h) => cnt(h, 'A') === 2, tres_ases: (h) => cnt(h, 'A') === 3,
      duples: (h) => pr(h) === 3, medias: (h) => pr(h) === 2, pareja: (h) => pr(h) === 1,
      treinta_y_una: (h) => R.sum(h) === 31, juego: (h) => R.sum(h) >= 31,
      ciego: (h) => pr(h) === 0 && R.sum(h) < 31 && cnt(h, 'R') < 2 && cnt(h, 'A') < 2,
      sin_pares: (h) => pr(h) === 0, sin_juego: (h) => R.sum(h) < 31,
      tiene_pares: (h) => pr(h) > 0, tiene_juego: (h) => R.sum(h) >= 31,
      corta: (h) => pr(h) > 0 || R.sum(h) === 31 || cnt(h, 'R') >= 2 || cnt(h, 'A') >= 2,
      env_grande: (h) => cnt(h, 'R') >= 2, env_chica: (h) => cnt(h, 'A') >= 2,
      env_pares: (h) => pr(h) >= 2 || parejaReyes(h),
      env_juego: (h) => R.sum(h) === 31 || R.sum(h) === 32,
      env_punto: (h) => R.sum(h) >= 28 && R.sum(h) < 31,
      pasa_grande: (h) => cnt(h, 'R') < 2, pasa_chica: (h) => cnt(h, 'A') < 2,
    };
  }

  function hashStr(str) { let h = 2166136261; for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

  /**
   * @param cards  tus 4 cartas, p.ej. ['R','R','C','A']
   * @param opts   { reyes: 8|4, mano: 0..3|null, punto: bool (nadie tenía juego), n }
   */
  function simulate(cards, opts = {}) {
    const reyes = opts.reyes === 4 ? 4 : 8;
    const R = makeRanker(reyes);
    const mine = cards.map((c) => norm(c, reyes));
    if (mine.length !== 4) throw new Error('Hacen falta 4 cartas');
    const rest = deckFor(reyes);
    for (const c of mine) {
      const i = rest.indexOf(c);
      if (i < 0) throw new Error('Cartas imposibles para esta baraja');
      rest.splice(i, 1);
    }
    const n = opts.n || 4000;
    const rnd = rng(hashStr(mine.join('') + (opts.mano ?? 'x') + (opts.punto ? 'p' : '') + reyes + JSON.stringify(opts.cons || {})));
    // Restricciones por asiento: { 1: ['corta','env_grande'], 2: ['dos_reyes'], 3: [] }
    const PRED = makePreds(R);
    const consFor = (seat) => (opts.cons?.[seat] || []).map((k) => { if (!PRED[k]) throw new Error('Restricción desconocida: ' + k); return PRED[k]; });
    const cP = consFor(2), cR1 = consFor(1), cR3 = consFor(3);
    const hasCons = cP.length + cR1.length + cR3.length > 0;
    const ok = (h, preds) => preds.every((f) => f(h));
    const myJuego = R.juego(mine) != null;
    const conditionPunto = !!opts.punto && !myJuego; // si tú tienes juego, no puede ser al punto

    const c = { n: 0, grande: 0, chica: 0, paresAny: 0, paresWin: 0, paresBoth: 0, paresWinBoth: 0, myTeamPares: 0, oppPares: 0,
      juegoAny: 0, juegoWin: 0, juegoBoth: 0, juegoWinBoth: 0, punto: 0, puntoN: 0 };
    let tries = 0;
    const hands = [mine, null, null, null];
    const maxTries = hasCons ? n * 400 : n * 20;
    while (c.n < n && tries < maxTries) {
      tries++;
      if (!hasCons) {
        shuffleInto(rest, 12, rnd);
        hands[1] = rest.slice(0, 4); hands[2] = rest.slice(4, 8); hands[3] = rest.slice(8, 12);
      } else {
        // Compañero primero (rechazo exacto sobre su mano), luego los rivales con el resto; si fallan, se repite todo.
        let k = 0;
        do { shuffleRange(rest, 0, 4, rnd); k++; } while (!ok(rest.slice(0, 4), cP) && k < 400);
        if (!ok(rest.slice(0, 4), cP)) continue;
        shuffleRange(rest, 4, 8, rnd);
        hands[2] = rest.slice(0, 4); hands[1] = rest.slice(4, 8); hands[3] = rest.slice(8, 12);
        if (!ok(hands[1], cR1) || !ok(hands[3], cR3)) continue;
      }
      const jk = hands.map((h) => R.juego(h));
      const anyJuego = jk.some((k) => k != null);
      if (conditionPunto && anyJuego) continue; // la mesa fue al punto: nadie tenía juego
      c.n++;
      const mano = opts.mano == null ? Math.floor(rnd() * 4) : opts.mano;
      if (teamOf(bestSeat(hands.map(R.grande), mano)) === 0) c.grande++;
      if (teamOf(bestSeat(hands.map(R.chica), mano)) === 0) c.chica++;

      const pk = hands.map((h) => R.pares(h));
      const mineP = pk[0] != null || pk[2] != null, oppP = pk[1] != null || pk[3] != null;
      if (mineP) c.myTeamPares++;
      if (oppP) c.oppPares++;
      if (mineP || oppP) {
        c.paresAny++;
        const w = teamOf(bestSeat(pk, mano)) === 0;
        if (w) c.paresWin++;
        if (mineP && oppP) { c.paresBoth++; if (w) c.paresWinBoth++; }
      }
      if (anyJuego) {
        c.juegoAny++;
        const w = teamOf(bestSeat(jk, mano)) === 0;
        if (w) c.juegoWin++;
        const mineJ = jk[0] != null || jk[2] != null, oppJ = jk[1] != null || jk[3] != null;
        if (mineJ && oppJ) { c.juegoBoth++; if (w) c.juegoWinBoth++; }
      } else {
        c.puntoN++;
        if (teamOf(bestSeat(hands.map((h) => R.punto(h)), mano)) === 0) c.punto++;
      }
    }
    const p = (a, b) => (b ? a / b : null);
    return {
      n: c.n, conditioned: conditionPunto, tries,
      grande: p(c.grande, c.n),
      chica: p(c.chica, c.n),
      pares: { any: p(c.paresAny, c.n), win: p(c.paresWin, c.paresAny), both: p(c.paresBoth, c.n), winBoth: p(c.paresWinBoth, c.paresBoth),
        mine: p(c.myTeamPares, c.n), opp: p(c.oppPares, c.n) },
      juego: { any: p(c.juegoAny, c.n), win: p(c.juegoWin, c.juegoAny), both: p(c.juegoBoth, c.n), winBoth: p(c.juegoWinBoth, c.juegoBoth) },
      punto: { prob: p(c.puntoN, c.n), win: p(c.punto, c.puntoN) },
      hand: { pares: R.pares(mine) != null, paresPts: R.paresPts(mine), sum: R.sum(mine), juego: myJuego, juegoPts: R.juegoPts(mine) },
    };
  }

  /* ---------- Evaluación de decisiones ---------- */
  const pct = (x) => `${Math.round(x * 100)}%`;
  const fmt = (x) => (x > 0 ? '+' : '') + (Math.round(x * 10) / 10).toString().replace('.', ',');

  // Probabilidad de tu pareja en el contexto en que se apuesta cada lance.
  function lanceProb(L, sim, h) {
    if (L === 'grande') return { p: sim.grande, ctx: '' };
    if (L === 'chica') return { p: sim.chica, ctx: '' };
    if (L === 'pares') return { p: sim.pares.winBoth, ctx: 'si las dos parejas tienen pares' };
    if (h.lances.juego.punto && !sim.hand.juego) return { p: sim.punto.win, ctx: 'al punto' };
    return { p: sim.juego.winBoth, ctx: 'si las dos parejas tienen juego' };
  }

  /**
   * Evalúa una mano guardada. team 0 = tu pareja.
   * Devuelve [{ lance, accion, p, verdict: 'buena'|'dudosa'|'mala', why, ev }]
   */
  function evaluateHand(h, sim) {
    const out = [];
    for (const L of ['grande', 'chica', 'pares', 'juego']) {
      const l = h.lances[L];
      const name = L === 'juego' && l.punto ? 'Punto' : L[0].toUpperCase() + L.slice(1);
      const { p, ctx } = lanceProb(L, sim, h);
      if (p == null) { if (l.bet === 'ordago') break; continue; }
      const P = `${pct(p)}${ctx ? ' ' + ctx : ''}`;
      let e = null;

      if (l.bet === 'ordago') {
        const won = l.winner === 0;
        const v = p >= 0.6 ? 'buena' : p >= 0.4 ? 'dudosa' : 'mala';
        e = { accion: `Órdago querido (${won ? 'lo ganasteis' : 'lo perdisteis'})`, verdict: v,
          why: v === 'buena' ? `Ir a órdago con un ${P} es buena apuesta.` : v === 'dudosa' ? `Con un ${P} el órdago es casi una moneda al aire.` : `Con un ${P} jugarse el juego a un órdago no compensaba${won ? ', aunque esta vez saliera bien' : ''}.` };
      } else if (l.bet === 'querido') {
        const A = l.amount, th = (A - 1) / (2 * A), ev = A * (2 * p - 1);
        const v = p >= 0.5 ? 'buena' : p >= th ? 'dudosa' : 'mala';
        e = { accion: `Envite de ${A} querido${l.winner != null ? (l.winner === 0 ? ' (lo ganasteis)' : ' (lo perdisteis)') : ''}`, verdict: v, ev,
          why: v === 'buena' ? `Jugar a ${A} con un ${P} es rentable (${fmt(ev)} tantos de media).`
            : v === 'dudosa' ? `Con un ${P}, querer un envite de ${A} es aceptable, pero echarlo vosotros no (${fmt(ev)} tantos de media).`
            : `Con un ${P} no compensaba jugar a ${A}: hacía falta al menos un ${pct(th)} (${fmt(ev)} tantos de media).` };
      } else if (l.bet === 'noquiero' && l.bettor === 0) {
        const v = p >= 0.4 ? 'buena' : 'dudosa';
        e = { accion: `Envidasteis y no quisieron (+${Math.max(1, l.amount)})`, verdict: v,
          why: v === 'buena' ? `Envidar con un ${P} es correcto y cobrasteis el deje.` : `Farol: envidasteis con un ${P}. Salió bien, pero si os lo quieren perdéis tantos.` };
      } else if (l.bet === 'noquiero' && l.bettor === 1) {
        const D = Math.max(1, l.amount), B = D === 1 ? 2 : D + 2, th = (B - D) / (2 * B);
        const v = p > 0.5 ? 'mala' : p > th + 0.1 ? 'dudosa' : 'buena';
        e = { accion: `No quisisteis su envite (−${D})`, verdict: v,
          why: v === 'buena' ? `Bien no querido: con un ${P} había poco que ganar.`
            : v === 'dudosa' ? `Con un ${P} querer un envite de ${B} también era razonable.`
            : `Con un ${P} ibais por delante: había que querer.` };
      } else if (l.bet === 'paso') {
        // Pasar solo se juzga si tienes la jugada (en pares/juego, si no la tienes no hay nada que decidir).
        const relevant = L === 'grande' || L === 'chica' || (L === 'pares' && sim.hand.pares) || (L === 'juego' && (l.punto ? !sim.hand.juego : sim.hand.juego));
        if (relevant) {
          const v = p >= 0.75 ? 'mala' : p >= 0.62 ? 'dudosa' : 'buena';
          e = { accion: L === 'grande' || L === 'chica' ? 'En paso' : 'Paso (sin envite)', verdict: v,
            why: v === 'buena' ? `Pasar con un ${P} es prudente.` : v === 'dudosa' ? `Con un ${P} un envite habría sido rentable.` : `Con un ${P} había que envidar: dejasteis tantos en la mesa.` };
        }
      }
      if (e) out.push(Object.assign({ lance: L, name, p }, e));
      if (l.bet === 'ordago') break; // los lances siguientes no se juegan
    }
    return out;
  }

  return { simulate, evaluateHand, makeRanker, makePreds, bestSeat, deckFor, norm, JUEGO_ORDER };
})();

if (typeof module !== 'undefined') module.exports = MusAnalysis;
