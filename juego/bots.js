/* Bots. Cada uno es una función (vista, acciones legales, azar) → acción.
 *   random: al azar, sin mirar las cartas.
 *   rules:  reglas fijas según lo buena que es su mano. No aprende: es la vara de medir de los modelos.
 *   model:  usa una red entrenada (brain.js). */
'use strict';

const MusBots = (() => {
  const WEIGHT = { mus: 5, corto: 3, descarte: 1, paso: 10, envido: 4, quiero: 5, noquiero: 5, subir: 1.5, ordago: 0.15 };

  function random(view, legal, rnd = Math.random) {
    const facingOrdago = view.lance.bet && view.lance.bet.ordago;
    const w = legal.map((a) => (facingOrdago && a.type === 'quiero' ? 0.8 : WEIGHT[a.type]));
    let x = rnd() * w.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < legal.length - 1 && (x -= w[i]) >= 0) i++;
    const a = legal[i];
    if (a.type === 'descarte') {
      const cards = [0, 1, 2, 3].filter(() => rnd() < 0.5);
      return { type: 'descarte', cards: cards.length ? cards : [Math.floor(rnd() * 4)] };
    }
    return a.min ? { type: a.type, n: Math.min(a.max, a.min + Math.floor(rnd() * 4)) } : { type: a.type };
  }

  // Qué parte de las manos posibles es peor que esta en un lance (0 = la peor, 1 = la mejor).
  let table = null;
  function strength(h, lance) {
    if (!table) {
      table = {};
      const hands = [];
      for (let k = 0; k < 4000; k++) { // muestra fija y repartida por igual
        const g = Mus.newGame({ seed: k + 1 });
        hands.push(g.hands[0]);
      }
      for (const l of ['grande', 'chica', 'pares', 'juego', 'punto']) table[l] = hands.map((x) => Mus.key(l, x)).filter((v) => v != null).sort((a, b) => a - b);
    }
    const t = table[lance], v = Mus.key(lance, h);
    if (v == null) return 0;
    let lo = 0, hi = t.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] < v) lo = m + 1; else hi = m; }
    return lo / t.length;
  }

  function rules(view, legal, rnd = Math.random) {
    const h = view.hands[view.seat], name = view.lance.name, can = (t) => legal.find((a) => a.type === t);
    if (name === 'mus') {
      const p = Mus.pares(h), s = Mus.sum(h);
      return { type: s === 31 || (p && p.kind === 'duples') || (p && s >= 31) || (p && p.kind === 'medias' && strength(h, 'grande') > 0.6) || view.round >= 4 ? 'corto' : 'mus' };
    }
    if (name === 'descarte') { // guarda reyes, y ases si no lleva reyes
      const kings = h.some((c) => Mus.rank(c) === 12);
      const cards = [0, 1, 2, 3].filter((i) => Mus.rank(h[i]) !== 12 && !(Mus.rank(h[i]) === 1 && !kings));
      return { type: 'descarte', cards: cards.length ? cards : [3] };
    }
    const x = strength(h, name) + (rnd() - 0.5) * 0.1, bet = view.lance.bet; // un poco de azar para no ser transparente
    if (!bet) return x > 0.72 ? { type: 'envido', n: 2 } : { type: 'paso' };
    if (bet.ordago) return { type: x > 0.96 ? 'quiero' : 'noquiero' };
    if (x > 0.92 && bet.amount < 10 && can('subir')) return { type: 'subir', n: 2 };
    return { type: x > 0.6 + Math.min(0.25, bet.amount * 0.02) ? 'quiero' : 'noquiero' };
  }

  const model = (net) => (view, legal, rnd = Math.random) => {
    const out = MusBrain.forward(net, MusBrain.encode(view, view.seat), MusBrain.mask(view));
    return MusBrain.toMove(MusBrain.sample(out.p, rnd()), view.hands[view.seat]);
  };

  // ¿Es una mano para cortar? Duples, medias, 31 o 32, dos reyes, dos ases, o una pareja de figuras con un rey.
  function playable(h) {
    const p = Mus.pares(h), s = Mus.sum(h), n = (r) => h.filter((c) => Mus.rank(c) === r).length;
    return !!(p && p.kind !== 'pareja') || s === 31 || s === 32 || n(12) >= 2 || n(1) >= 2 || (n(12) === 1 && (n(11) === 2 || n(10) === 2));
  }

  /* Jugadores exagerados: sirven para entrenar y para comprobar que nadie gana a los bots con un truco. */
  const has = (legal, t) => legal.find((a) => a.type === t);
  const talk = (view, legal, rnd) => (has(legal, 'mus') ? { type: playable(view.hands[view.seat]) ? 'corto' : 'mus' } : has(legal, 'descarte') ? rules(view, legal, rnd) : null);
  // Echa órdago a todo; si se lo echan, lo quiere la mitad de las veces.
  const ordaguero = (view, legal, rnd = Math.random) => talk(view, legal, rnd) || (has(legal, 'ordago') ? { type: 'ordago' } : { type: rnd() < 0.5 ? 'quiero' : 'noquiero' });
  // Echa un órdago de cada tres veces, y el resto juega con las reglas fijas.
  const medio = (view, legal, rnd = Math.random) => talk(view, legal, rnd) || (has(legal, 'ordago') && rnd() < 0.33 ? { type: 'ordago' } : rules(view, legal, rnd));
  // Envida y sube siempre.
  const apostador = (view, legal, rnd = Math.random) => {
    const up = has(legal, 'envido') || has(legal, 'subir');
    return talk(view, legal, rnd) || (up && !(view.lance.bet && view.lance.bet.amount > 12) ? { type: up.type, n: Math.min(up.max, rnd() < 0.5 ? 2 : 5) } : { type: has(legal, 'quiero') ? 'quiero' : 'paso' });
  };
  // Lo quiere todo y nunca apuesta.
  const quieretodo = (view, legal, rnd = Math.random) => talk(view, legal, rnd) || { type: has(legal, 'quiero') ? 'quiero' : 'paso' };

  return { random, rules, model, strength, playable, ordaguero, medio, apostador, quieretodo };
})();
