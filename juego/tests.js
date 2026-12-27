/* Pruebas del tablero. En un Mac, desde esta carpeta:
 * /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc rules.js bots.js brain.js train.js modelo-1.js review.js mirror.js tests.js */
'use strict';
(() => {
  let n = 0;
  const ok = (c, m) => { n++; if (!c) throw new Error('FALLO: ' + m); };
  const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: esperaba ${JSON.stringify(b)}, sale ${JSON.stringify(a)}`);
  const throws = (f, m) => { let t = false; try { f(); } catch (e) { t = true; } ok(t, m); };
  const H = (s) => s.split(' ').map((x, i) => ({ n: +x, s: Mus.SUITS[i] }));
  const game = (hands, o = {}) => Mus.newGame({ hands: hands.map(H), mus: false, ...o });
  const play = (st, s) => s.split(' ').reduce((g, a) => { const [type, k] = a.split(':'); return Mus.apply(g, k ? { type, n: +k } : { type }); }, st);
  const PPPP = 'paso paso paso paso';

  // Baraja
  const d = Mus.newDeck();
  eq([d.length, new Set(d.map((c) => c.n + c.s)).size], [40, 40], 'baraja de 40 distintas');

  // Valor de las manos
  ok(Mus.grande(H('3 12 1 1')) === Mus.grande(H('12 12 2 1')), '3 = rey, 2 = as');
  ok(Mus.grande(H('12 12 4 4')) > Mus.grande(H('12 11 11 11')), 'grande');
  ok(Mus.chica(H('1 2 4 12')) > Mus.chica(H('1 4 4 4')), 'chica');
  eq(['12 3 12 3', '12 3 1 2', '7 7 7 1', '4 4 5 6', '4 5 6 7'].map((h) => (Mus.pares(H(h)) || {}).kind), ['duples', 'duples', 'medias', 'pareja', undefined], 'pares');
  ok(Mus.pares(H('4 4 5 5')).key > Mus.pares(H('12 12 12 1')).key, 'duples ganan a medias');
  ok(Mus.pares(H('5 5 5 4')).key > Mus.pares(H('12 12 6 7')).key, 'medias ganan a pareja');
  eq([Mus.sum(H('7 7 7 10')), Mus.sum(H('3 12 11 1')), Mus.sum(H('2 1 4 5'))], [31, 31, 11], 'suma');

  // Sin pares ni juego: 1 por grande, chica y punto
  const flat = ['4 5 6 7', '4 5 6 1', '4 5 6 1', '4 5 6 1'];
  let g = play(game(flat), `${PPPP} ${PPPP}`);
  eq([g.lance.name, g.results.pares.how, g.declared.juego], ['punto', 'nadie', [false, false, false, false]], 'se juega al punto');
  g = play(g, PPPP);
  eq([g.phase, g.score], ['handEnd', [2, 1]], 'grande y punto para nosotros, chica para ellos');
  g = play(game(flat), `${PPPP} ${PPPP} envido:2 quiero`);
  eq(g.score, [4, 1], 'punto envidado: envite + 1');
  g = play(game(flat), `${PPPP} ${PPPP} paso envido:2 noquiero noquiero`);
  eq(g.score, [1, 3], 'punto no querido: 1 de deje + 1');

  // Contestaciones, subidas y dejes
  g = play(game(flat), 'envido:2');
  eq([Mus.turn(g), g.lance.queue], [1, [1, 3]], 'contesta la otra pareja');
  g = play(g, 'noquiero');
  eq([g.lance.name, Mus.turn(g)], ['grande', 3], 'si uno no quiere, decide su compañero');
  g = play(g, 'subir:3');
  eq([g.lance.bet.amount, g.lance.bet.prev, g.lance.queue], [5, 2, [0, 2]], 'subida');
  eq(play(g, 'noquiero noquiero').score, [0, 2], 'no querer la subida deja lo ya envidado');
  eq(play(game(flat), 'envido:2 noquiero noquiero').score, [1, 0], 'primer envite no querido = 1, al momento');
  g = play(game(flat), 'paso envido:2');
  eq(g.lance.queue, [2, 0], 'quien pasó puede contestar');

  // Empate: gana el más cercano a la mano
  const tie = ['12 11 7 4', '12 11 7 4', '12 11 7 4', '12 11 7 4'];
  [0, 1, 2, 3].forEach((mano) => {
    const e = play(game(tie, { mano }), `${PPPP} ${PPPP} ${PPPP}`);
    eq([e.results.grande.seat, e.results.juego.seat], [mano, mano], 'empate con mano ' + mano);
  });

  // Solo una pareja tiene pares: no se envida, pero los cobra
  g = play(game(['12 12 4 5', '4 5 6 7', '7 7 7 1', '4 5 6 7']), `${PPPP} ${PPPP}`);
  eq([g.results.pares.how, g.lance.name], ['solos', 'punto'], 'pares sin envite');
  // Pares: cobra la pareja ganadora entera (1 + 2); solo hablan los que llevan
  g = play(game(['12 12 4 5', '5 5 6 7', '7 7 7 1', '4 5 6 7']), `${PPPP} ${PPPP}`);
  eq(g.lance.seats, [0, 1, 2], 'solo hablan los que llevan pares');
  g = play(g, `envido:2 quiero ${PPPP}`);
  eq(g.awards.filter((a) => a.lance === 'pares').map((a) => a.pts), [2, 1, 2], 'envite + pareja + medias');
  // Pares no queridos: deje al momento y sus pares al final, aunque el rival llevase mejores
  g = play(game(['4 4 5 6', '12 12 12 12', '4 5 6 7', '4 5 6 7']), `${PPPP} ${PPPP} envido:2 noquiero`);
  eq(g.results.pares.team, 0, 'quien no quiere pierde el lance');

  // Juego: 31 vale 3, el resto 2
  g = play(game(['7 7 7 10', '12 12 10 10', '4 5 6 7', '4 5 6 7']), `${PPPP} ${PPPP} paso paso`);
  eq([g.lance.name, g.lance.seats], ['juego', [0, 1]], 'solo hablan los que llevan juego');
  g = play(g, 'paso paso');
  eq(g.awards.filter((a) => a.lance === 'juego').map((a) => [a.team, a.pts]), [[0, 3]], 'la 31 gana y vale 3');

  // Órdago
  g = play(game(flat), 'ordago');
  eq(Mus.legal(g).map((a) => a.type), ['quiero', 'noquiero'], 'a un órdago solo se quiere o no');
  eq([play(g, 'quiero').phase, play(g, 'quiero').winner], ['gameOver', 0], 'órdago querido acaba la partida');
  eq(play(g, 'noquiero noquiero').score, [1, 0], 'órdago no querido');
  eq(play(game(flat), 'envido:4 ordago noquiero noquiero').score, [0, 4], 'órdago sobre envite no querido');

  // Llegar a 40: se para al momento, y en el recuento manda el orden
  g = game(flat); g.score = [39, 39];
  eq([play(g, 'envido:2 noquiero noquiero').phase, play(g, 'envido:2 noquiero noquiero').score], ['gameOver', [40, 39]], 'el deje cierra la partida');
  g = play(g, `${PPPP} ${PPPP} ${PPPP}`);
  eq([g.winner, g.score], [0, [40, 39]], 'la grande se cuenta antes que la chica');

  // Acciones ilegales
  g = game(flat);
  ['quiero', 'noquiero', 'mus', 'subir:2', 'envido:1', 'envido:41', 'envido'].forEach((a) => throws(() => play(g, a), 'debe rechazar ' + a));
  throws(() => Mus.apply(g, { type: 'envido', n: 2.5 }), 'cantidad no entera');
  throws(() => play(play(g, 'envido:2'), 'paso'), 'no se puede pasar ante un envite');
  throws(() => Mus.nextHand(g), 'no se reparte a mitad de mano');

  // Mus y descartes
  const D = (g, ...cards) => Mus.apply(g, { type: 'descarte', cards });
  g = Mus.newGame({ seed: 9, mano: 1 });
  eq([g.lance.name, Mus.turn(g), Mus.legal(g).map((a) => a.type)], ['mus', 1, ['mus', 'corto']], 'se empieza hablando de mus');
  eq([play(g, 'mus corto').lance.name, play(g, 'mus corto').cutter, Mus.turn(play(g, 'mus corto'))], ['grande', 2, 1], 'cortar lleva a la grande y habla la mano');
  g = play(g, 'mus mus mus mus');
  eq(g.lance.name, 'descarte', 'mus de los cuatro');
  [[0, 0], [4], [0, 1, 2, 3, 4], [1.5]].forEach((c) => throws(() => D(g, ...c), 'descarte ilegal ' + c));
  throws(() => Mus.apply(g, { type: 'descarte' }), 'descarte sin cartas');
  [[0, 1, 2, 3], [0, 1], [0]].forEach((c) => eq(Mus.pares(D(g, ...c).hands[1]), null, 'sin pares mientras espera cartas'));
  const none = D(D(D(D(g), 0), 1), 2);
  eq([none.hands[1], none.discards, none.round], [g.hands[1], [1, 0, 1, 1], 1], 'se puede no tirar ninguna');
  const over = Mus.apply(Mus.apply(Mus.newGame({ hands: ['12 12 4 5', '4 5 6 7', '7 7 7 1', '4 5 6 7'].map(H), mus: false }), { type: 'ordago' }), { type: 'quiero' });
  eq(Mus.view(over, 0).hands.map((h) => !!h), [true, true, true, true], 'al acabar se enseñan todas las manos');
  eq([0, 1, 2, 3].map((s) => Mus.view(g, s).hands.map((h) => !!h).indexOf(true)), [0, 1, 2, 3], 'durante la mano cada uno ve solo la suya');
  const kept = g.hands[1].slice(1), thrown = g.hands[1][0];
  g = D(D(D(D(g, 0), 0, 1), 0, 1, 2), 0, 1, 2, 3);
  eq([g.lance.name, g.round, g.discards, g.stock.length, g.pile.length], ['mus', 1, [4, 1, 2, 3], 14, 10], 'tras descartar se vuelve a hablar');
  eq(g.hands[1].slice(0, 3), kept, 'conserva las que no tira');
  ok(!g.hands.flat().some((c) => c.n === thrown.n && c.s === thrown.s), 'lo tirado no vuelve hasta barajar');
  ok(!JSON.stringify(g.log).includes('cards'), 'el registro no dice qué cartas se tiran');
  for (let k = 0; k < 40; k++) { // mus sin fin tirando todo: el mazo se rehace y siempre hay 40 cartas
    g = play(g, 'mus mus mus mus'); for (let j = 0; j < 4; j++) g = D(g, 0, 1, 2, 3);
    const all = [...g.hands.flat(), ...g.stock, ...g.pile];
    ok(all.length === 40 && new Set(all.map((c) => c.n + c.s)).size === 40, 'se pierden o repiten cartas');
  }

  // La vista no enseña cartas ajenas
  // El espejo entiende todas tus jugadas y sale una red válida
  if (typeof MusMirror !== 'undefined') {
    const games = [], rnd = MusTrain.rng(4);
    let mine = 0, zero = 0;
    for (let k = 0; k < 12; k++) {
      let s = Mus.newGame({ seed: 40 + k, mano: k % 4 });
      const actions = [];
      while (s.phase !== 'gameOver') {
        if (s.phase === 'handEnd') { s = Mus.nextHand(s); continue; }
        const seat = Mus.turn(s), a = MusBots.rules(Mus.view(s, seat), Mus.legal(s), rnd);
        if (!seat) { mine++; if (a.type === 'descarte' && !a.cards.length) zero++; }
        actions.push(a); s = Mus.apply(s, a);
      }
      games.push({ seed: 40 + k, mano: k % 4, actions });
    }
    eq(MusMirror.samples(games).length, mine - zero, 'el espejo ve todas tus jugadas');
    const m = MusMirror.build(games, MusBrain.fromJSON(MUS_MODELO_1.net));
    eq([m.after < m.before, m.games, MusMirror.build(games.slice(0, 0), null)], [true, 12, null], 'el espejo aprende');
    eq(MusMirror.samples([{ seed: 1, mano: 0, actions: [{ type: 'quiero' }] }]), [], 'una partida dañada no lo rompe');
  }
  // Costumbres: se cuentan los envites, órdagos y no quieros de cada uno
  g = play(game(flat), 'envido:2 ordago noquiero noquiero');
  eq(g.habits, [[2, 1, 0, 1, 1], [1, 0, 1, 1, 0], [1, 0, 0, 1, 1], [0, 0, 0, 0, 0]], 'costumbres');
  const v = Mus.view(Mus.newGame({ seed: 5 }), 1);
  eq([v.hands.map((h) => !!h), ['rng', 'stock', 'pile', 'out'].some((k) => k in v)], [[false, true, false, false], false], 'vista sin cartas ajenas');

  // Miles de partidas al azar
  const N = 3000; let hands = 0, wins = [0, 0], ordagos = 0; const seen = {};
  for (let seed = 1; seed <= N; seed++) {
    let s = Mus.newGame({ seed, mano: seed % 4 }), steps = 0, last = [0, 0];
    const rng = { rng: seed * 7919 };
    const rnd = () => { rng.rng = (Math.imul(rng.rng, 1664525) + 1013904223) | 0; return (rng.rng >>> 0) / 4294967296; };
    while (s.phase !== 'gameOver') {
      if (++steps > 20000) throw new Error('partida sin fin, semilla ' + seed);
      if (s.phase === 'handEnd') { ok(s.score[0] < 40 && s.score[1] < 40, 'sigue con 40'); s = Mus.nextHand(s); last = s.score.slice(); hands++; continue; }
      if (!s.log.length) {
        const all = s.hands.flat();
        ok(all.length === 16 && s.stock.length === 24 && new Set(all.map((c) => c.n + c.s)).size === 16, 'reparto con cartas repetidas');
        all.forEach((c) => (seen[c.n + c.s] = (seen[c.n + c.s] || 0) + 1));
      }
      const seat = Mus.turn(s);
      ok(s.lance.seats.includes(seat), 'habla quien no puede');
      s = Mus.apply(s, MusBots.random(Mus.view(s, seat), Mus.legal(s), rnd));
      [0, 1].forEach((t) => ok(s.score[t] === last[t] + s.awards.filter((a) => a.team === t).reduce((a, x) => a + x.pts, 0), 'marcador y tantos no cuadran'));
    }
    ok(s.score[s.winner] === 40 && s.score[1 - s.winner] < 40, 'final incorrecto');
    wins[s.winner]++; if (s.awards.some((a) => a.why === 'órdago')) ordagos++;
  }
  const f = Object.values(seen);
  ok(f.length === 40 && Math.max(...f) / Math.min(...f) < 1.15, 'reparto desigual');
  print(`OK: ${n} comprobaciones. ${N} partidas, ${(hands / N + 1).toFixed(1)} manos de media, victorias ${wins}, acabadas en órdago ${ordagos}`);
})();
(() => { // Los bots no hacen trampas: deciden igual con la vista limitada que con el estado entero
  if (typeof MusBrain === 'undefined') return;
  const net = MusBrain.create(MusTrain.rng(3)), bots = [MusBots.model(net), MusBots.rules, MusBots.random];
  let n = 0;
  for (let seed = 1; seed <= 300; seed++) {
    let st = Mus.newGame({ seed });
    while (st.phase === 'bet') {
      const seat = Mus.turn(st), moves = bots.map((b, i) => {
        const a = JSON.stringify(b(Mus.view(st, seat), Mus.legal(st), MusTrain.rng(n * 7 + i)));
        const z = JSON.stringify(b(Object.assign(JSON.parse(JSON.stringify(st)), { seat }), Mus.legal(st), MusTrain.rng(n * 7 + i)));
        if (a !== z) throw new Error('FALLO: un bot usa cartas que no debería ver');
        Mus.apply(st, JSON.parse(a));
        return JSON.parse(a);
      });
      st = Mus.apply(st, moves[seed % 3]); n += 3;
    }
  }
  const same = MusTrain.duel(MusBots.rules, MusBots.rules, 400);
  if (same < 0.4 || same > 0.6) throw new Error('FALLO: duelo desequilibrado ' + same);
  print(`OK: ${n} decisiones de bots sin trampas. Reglas contra azar: ${(100 * MusTrain.duel(MusBots.rules, MusBots.random, 1000)).toFixed(1)}%`);
})();
(() => { // Revisión: no ve cartas ajenas, y los repartos que imagina encajan con lo que se sabía
  if (typeof MusReview === 'undefined') return;
  const ok = (c, m) => { if (!c) throw new Error('FALLO: ' + m); };
  const net = MusBrain.fromJSON(MUS_MODELO_1.net), id = (c) => c.n + c.s;
  let seen = 0, worlds = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const rnd = MusTrain.rng(seed), bots = [MusBots.random, MusBots.rules], actions = [];
    let st = Mus.newGame({ seed, mano: seed % 4 });
    while (st.phase !== 'gameOver') {
      if (st.phase === 'handEnd') { st = Mus.nextHand(st); continue; }
      const s = Mus.turn(st), a = bots[s % 2](Mus.view(st, s), Mus.legal(st), rnd);
      actions.push(a); st = Mus.apply(st, a);
    }
    const game = { seed, mano: seed % 4, actions };
    let again = Mus.newGame(game);
    for (const a of actions) { if (again.phase === 'handEnd') again = Mus.nextHand(again); again = Mus.apply(again, a); }
    ok(JSON.stringify(again) === JSON.stringify(st), 'la partida guardada no se repite igual');
    for (let h = 1; h <= st.handNo; h++) for (const d of MusReview.decisions(game, h)) {
      seen++;
      for (const v of [d.ctx.st, ...d.ctx.before.map((b) => b.st)]) {
        ok(v.hands.every((x, s) => s === 0 || x.length === 0) && !['rng', 'stock', 'pile', 'out'].some((k) => k in v), 'la revisión recibe información oculta');
      }
      if (seen % 9) continue;
      for (const w of MusReview.worlds(net, d.ctx, 0, 10, rnd)) {
        worlds++;
        const all = [...w.hands.flat(), ...w.stock, ...w.pile];
        ok(all.length === 40 && new Set(all.map(id)).size === 40, 'reparto imaginado imposible');
        ok(w.hands[0].map(id).join() === d.ctx.st.hands[0].map(id).join(), 'cambia tus cartas');
        const dp = d.ctx.st.declared.pares;
        if (dp) ok(w.hands.every((x, s) => !!Mus.pares(x) === dp[s]), 'no respeta los pares declarados');
      }
    }
  }
  // Con duples de reyes no se tira un envite a pares
  const hands = ['12 12 3 3', '4 4 5 6', '4 5 6 7', '7 7 1 6'].map((h) => h.split(' ').map((x, i) => ({ n: +x, s: Mus.SUITS[i] })));
  let st = Mus.newGame({ hands, mus: false, mano: 1 });
  for (const t of ['paso', 'paso', 'paso', 'paso', 'paso', 'paso', 'paso', 'paso']) st = Mus.apply(st, { type: t });
  st = Mus.apply(st, { type: 'envido', n: 2 });
  while (Mus.turn(st) !== 0) st = Mus.apply(st, { type: 'noquiero' });
  const v = Mus.view(st, 0); v.hands = v.hands.map((h) => h || []);
  const j = MusReview.judge(net, { st: v, before: [], thrown: [], throws: [[], [], [], []] }, 0, { type: 'noquiero' }, { seed: 4 });
  ok(j.mistake && j.best.type !== 'noquiero' && j.ahead > 0.95, 'no ve que tirar duples de reyes es un fallo');
  print(`OK: ${seen} decisiones revisables, ${worlds} repartos imaginados correctos`);
})();
