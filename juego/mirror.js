/* El Espejo: un bot que aprende a jugar como tú con tus partidas guardadas.
 * Parte de El Zorro y va haciendo más probable lo que tú hiciste en cada situación. */
'use strict';

const MusMirror = (() => {
  // La jugada de la red que corresponde a la tuya (-1 si la red no la tiene, como no tirar ninguna carta).
  function indexOf(a, hand) {
    if (a.type !== 'descarte') return MusBrain.ACTIONS.findIndex((x) => x.type === a.type && (!x.n || x.n === (a.n < 4 ? 2 : 5)));
    return MusBrain.ACTIONS.findIndex((x) => x.type === 'descarte' && String(MusBrain.toMove(MusBrain.ACTIONS.indexOf(x), hand).cards.slice().sort()) === String(a.cards.slice().sort()));
  }

  // Todas tus decisiones: lo que veías y lo que hiciste.
  function samples(games) {
    const out = [];
    for (const g of games) {
      try {
        let st = Mus.newGame({ seed: g.seed, mano: g.mano, habits: g.habits });
        for (const a of g.actions) {
          if (st.phase === 'handEnd') Mus.redeal(st);
          if (Mus.turn(st) === 0) {
            const ok = MusBrain.mask(st), i = indexOf(a, st.hands[0]);
            if (i >= 0 && ok[i]) out.push({ x: MusBrain.encode(Mus.view(st, 0), 0), ok, a: i });
          }
          Mus.step(st, a);
        }
      } catch (e) { /* partida de otra versión o dañada: se salta */ }
    }
    return out;
  }

  // Lo mal que predice tus jugadas (menos = se parece más a ti).
  const loss = (net, list) => list.reduce((a, s) => a - Math.log(MusBrain.forward(net, s.x, s.ok).p[s.a] + 1e-6), 0) / list.length;

  function build(games, base) {
    const all = samples(games);
    if (all.length < 20) return null;
    // Aparta una de cada cinco para comprobar que aprende tu estilo y no se limita a memorizar.
    const test = all.filter((s, i) => i % 5 === 4), train = all.filter((s, i) => i % 5 !== 4);
    const rnd = MusTrain.rng(all.length), T = MusTrain.create({ net: base, rate: 0.0015 });
    const before = loss(base, test);
    let best = before, saved = MusBrain.toJSON(base), bad = 0;
    const updates = Math.max(6, Math.ceil(train.length / 32));
    for (let round = 0; round < 40 && bad < 5; round++) {
      for (let u = 0; u < updates; u++) T.imitate(Array.from({ length: Math.min(32, train.length) }, () => train[Math.floor(rnd() * train.length)]));
      const now = loss(T.net, test);
      if (now < best) { best = now; saved = MusBrain.toJSON(T.net); bad = 0; } else bad++;
    }
    return { name: 'El Espejo', decisions: all.length, games: games.length, before, after: best, net: saved };
  }

  return { build, samples, loss };
})();
