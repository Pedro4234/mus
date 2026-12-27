/* Entrenamiento: el modelo juega contra sí mismo y contra versiones anteriores suyas.
 * Tras cada mano, las decisiones que fueron mejor de lo esperado se vuelven más probables, y las que fueron peor, menos.
 * (Actor-crítico: gradiente de política con una estimación del valor, y Adam para ajustar los pesos.) */
'use strict';

const MusTrain = (() => {
  function rng(seed) {
    let s = seed | 0;
    return () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), s | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Probabilidad aproximada de ganar la partida con este marcador. El premio de una mano es cuánto la mueve:
  // así un tanto vale más al final, y un órdago vale lo que de verdad se juega.
  function chance(st, t) {
    const a = Math.pow(st.target - st.score[t], 1.6), b = Math.pow(st.target - st.score[1 - t], 1.6);
    return b / (a + b);
  }

  const clone = (net) => Object.fromEntries(Object.entries(net).map(([k, a]) => [k, a.slice()]));

  function create({ net = null, seed = 1, rate = 0.001, explore = 0.01, batch = 200, style = {}, rivals = [] } = {}) {
    // rivals: bots fijos con los que también practica, para no acostumbrarse solo a su propia forma de jugar.
    // Estilo: cuánto le duele perder (1 = normal) y un pequeño premio o castigo por cada tipo de acción.
    // junk = castigo por cortar el mus sin una mano jugable.
    const { loss = 1, bonus = {}, junk = 0 } = style;
    const rnd = rng(seed);
    const { HIDDEN, OUT } = MusBrain;
    net = net ? clone(net) : MusBrain.create(rnd);
    const zero = () => Object.fromEntries(Object.entries(net).map(([k, a]) => [k, new Float32Array(a.length)]));
    const m = zero(), v = zero();
    const old = [clone(net)];
    let t = 0, hands = 0, spread = 0.1;

    // Juega manos hasta llenar un lote y devuelve las decisiones del que aprende.
    // rivals: cada uno es un bot (juega en los dos sitios) o una pareja [bot, bot].
    let game = null, rival = null, side = 0;
    const seen = new Map(); // costumbres vistas a cada rival, para aprender también a jugar contra conocidos
    function newGame() {
      if (game && rivals.includes(rival)) seen.set(rival, [side, game.habits]);
      game = Mus.newGame({ seed: Math.floor(rnd() * 2 ** 31), mano: Math.floor(rnd() * 4) });
      // Empezar con marcadores variados para que aprenda también los finales.
      if (rnd() < 0.5) game.score = [Math.floor(rnd() * 38), Math.floor(rnd() * 38)];
      const u = rnd();
      rival = rivals.length && u < 0.5 ? rivals[Math.floor(rnd() * rivals.length)] : u < (rivals.length ? 0.8 : 0.6) ? null : old[Math.floor(rnd() * old.length)]; // null = contra sí mismo
      side = rnd() < 0.5 ? 0 : 1;
      const past = seen.get(rival);
      if (past && rnd() < 0.5) for (const s of [0, 1]) game.habits[s * 2 + 1 - side] = past[1][s * 2 + 1 - past[0]].slice();
    }
    function playHand() {
      if (!game || game.phase === 'gameOver') newGame();
      else if (game.phase === 'handEnd') Mus.redeal(game);
      const before = chance(game, 0), steps = [];
      while (game.phase === 'bet') {
        const seat = Mus.turn(game), learns = !rival || Mus.team(seat) === side;
        const other = Array.isArray(rival) ? rival[seat >> 1] : rival;
        if (!learns && typeof other === 'function') { Mus.step(game, other(Object.assign(game, { seat }), Mus.legal(game), rnd)); continue; }
        const x = MusBrain.encode(game, seat), ok = MusBrain.mask(game);
        const out = MusBrain.forward(learns ? net : rival, x, ok);
        const a = MusBrain.sample(out.p, rnd());
        const extra = junk && a === 1 && ok[0] && !MusBots.playable(game.hands[seat]) ? -junk : 0;
        if (learns) steps.push({ x, ok, out, a, extra, team: Mus.team(seat) });
        Mus.step(game, MusBrain.toMove(a, game.hands[seat]));
      }
      const gain = chance(game, 0) - before;
      for (const s of steps) {
        const r = (s.team ? -gain : gain) * 10;
        s.reward = (r < 0 ? r * loss : r) + (bonus[MusBrain.ACTIONS[s.a].type] || 0) + s.extra;
      }
      hands++;
      return steps;
    }

    // copy = imitar: en vez de mirar si salió bien, hace más probable justo lo que se jugó.
    function learn(steps, copy = false) {
      const g = zero(), N = steps.length;
      let sq = 0;
      if (!copy) {
        for (const s of steps) { s.adv = s.reward - s.out.value; sq += s.adv * s.adv; }
        spread = 0.95 * spread + 0.05 * Math.sqrt(sq / N);
      }
      const dz = new Float32Array(OUT + 1), dh = new Float32Array(HIDDEN);
      for (const s of steps) {
        const { h, p, value } = s.out;
        const adv = copy ? 1 : Math.max(-4, Math.min(4, s.adv / (spread + 1e-6)));
        let H = 0;
        for (let i = 0; i < OUT; i++) if (p[i] > 0) H -= p[i] * Math.log(p[i]);
        for (let i = 0; i < OUT; i++) {
          dz[i] = s.ok[i] ? (p[i] - (i === s.a ? 1 : 0)) * adv + (copy ? 0 : explore) * (p[i] > 0 ? p[i] * (Math.log(p[i]) + H) : 0) : 0;
        }
        dz[OUT] = copy ? 0 : 0.5 * (value - s.reward);
        for (let j = 0; j < HIDDEN; j++) {
          dh[j] = 0;
          if (!h[j]) continue;
          const o = j * (OUT + 1);
          let d = 0;
          for (let i = 0; i <= OUT; i++) { d += dz[i] * net.w2[o + i]; g.w2[o + i] += dz[i] * h[j]; }
          dh[j] = d; g.b1[j] += d;
        }
        for (let i = 0; i <= OUT; i++) g.b2[i] += dz[i];
        for (let k = 0; k < s.x.idx.length; k++) {
          const o = s.x.idx[k] * HIDDEN, val = s.x.val[k];
          for (let j = 0; j < HIDDEN; j++) g.w1[o + j] += dh[j] * val;
        }
      }
      t++;
      const c1 = 1 - Math.pow(0.9, t), c2 = 1 - Math.pow(0.999, t);
      for (const k in net) {
        const w = net[k], gk = g[k], mk = m[k], vk = v[k];
        for (let i = 0; i < w.length; i++) {
          const d = gk[i] / N;
          mk[i] = 0.9 * mk[i] + 0.1 * d;
          vk[i] = 0.999 * vk[i] + 0.001 * d * d;
          w[i] -= rate * (mk[i] / c1) / (Math.sqrt(vk[i] / c2) + 1e-8);
        }
      }
      if (!copy && t % 100 === 0) { old.push(clone(net)); if (old.length > 20) old.splice(1 + Math.floor(rnd() * 10), 1); }
    }

    return {
      net,
      get hands() { return hands; },
      imitate(list) { learn(list.map((s) => ({ ...s, out: MusBrain.forward(net, s.x, s.ok) })), true); },
      setRate(r) { rate = r; },
      setExplore(e) { explore = e; },
      batch() { let steps = []; for (let i = 0; i < batch; i++) steps = steps.concat(playHand()); learn(steps); },
    };
  }

  // Partidas completas de una pareja A contra otra B. Cada reparto se juega dos veces cambiando los sitios.
  function duel(A, B, games, seed = 1) {
    let won = 0;
    for (let k = 0; k < games; k++) {
      const side = k % 2, deal = seed * 100003 + (k >> 1), rnd = rng(deal * 31 + side);
      const st = Mus.newGame({ seed: deal, mano: (k >> 1) % 4 });
      while (st.phase !== 'gameOver') {
        if (st.phase === 'handEnd') { Mus.redeal(st); continue; }
        const seat = Mus.turn(st);
        const v = st; v.seat = seat; // más rápido que view(); una prueba comprueba que los bots deciden igual con la vista
        Mus.step(st, (Mus.team(seat) === side ? A : B)(v, Mus.legal(st), rnd));
      }
      if (st.winner === side) won++;
    }
    return won / games;
  }

  return { create, duel, rng, chance };
})();
