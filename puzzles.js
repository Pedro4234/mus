/* Modo puzle: situaciones de mus en las que eliges qué hacer.
 * La respuesta correcta sale del motor de probabilidades (analysis.js), con los mismos criterios que el análisis.
 * Asientos: 0 = tú, 1 = rival dcha, 2 = compañero, 3 = rival izda (la mano pasa en ese orden).
 */
'use strict';

const MusPuzzles = (() => {
  const LN = { grande: 'la grande', chica: 'la chica', pares: 'pares', juego: 'juego', punto: 'el punto' };
  const LT = { grande: 'Grande', chica: 'Chica', pares: 'Pares', juego: 'Juego', punto: 'Punto' };

  // Nivel 1: situaciones elegidas para que la respuesta sea clara.
  const LEVEL1 = [
    { cards: 'R R R C', mano: 0, lance: 'grande', type: 'hablar',
      tip: 'Tres reyes y caballo siendo mano: es casi imposible perder la grande. Envidando cobras más que el tanto en paso.' },
    { cards: 'C S 6 5', mano: 3, lance: 'grande', type: 'hablar',
      tip: 'Sin reyes la grande es de quien los tenga, y con 8 reyes en la baraja lo normal es que alguien tenga. Mejor pasar.' },
    { cards: 'A 4 5 6', mano: 1, lance: 'grande', type: 'responder', amount: 5,
      tip: 'Querer un envite de 5 exige ganar al menos el 40% de las veces. Con un 6 como carta más alta dependes de tu compañero.' },
    { cards: 'A A 4 5', mano: 0, lance: 'chica', type: 'responder', amount: 2,
      tip: 'Dos ases y un cuatro siendo mano: la chica es prácticamente tuya.' },
    { cards: 'R R C S', mano: 1, lance: 'chica', type: 'hablar',
      tip: 'Reyes y figuras es la peor chica posible. Solo ganas si tu compañero lleva cartas bajas.' },
    { cards: 'R R A A', mano: 0, lance: 'pares', type: 'responder', amount: 10,
      tip: 'Duples de reyes y ases siendo mano: solo pierdes contra duples más altos, que son muy raros.' },
    { cards: '4 4 R C', mano: 2, lance: 'pares', type: 'ordago',
      tip: 'Una pareja de cuatros es de los pares más bajos. Si los rivales también tienen pares y echan órdago, lo normal es que vayas por detrás.' },
    { cards: 'R C S A', mano: 0, lance: 'juego', type: 'hablar',
      tip: 'La 31 es el mejor juego y siendo mano ganas los empates: no puedes perder. Envida.' },
    { cards: 'R R 7 6', mano: 1, lance: 'juego', type: 'responder', amount: 2,
      tip: 'Tienes juego, pero 33 es el peor juego posible y además eres postre. Si te envidan, casi siempre tienen algo mejor.' },
    { cards: 'R R R 4', mano: 1, lance: 'grande', type: 'ordago', score: 'Vais 37 a 38, a 40 tantos',
      tip: 'Con tres reyes la grande es casi segura. Un órdago así es la mejor ocasión de ganar el juego.' },
  ];

  /* Nivel 2: leer la mesa. Cada puzle lleva lo que sabes de los demás:
   * sena = seña de tu compañero, corta = quién cortó el mus, prev = envites ya tirados.
   * cons = cómo lo traduce el motor (qué cartas pueden tener) — ver makePreds en analysis.js. */
  const LEVEL2 = [
    { cards: 'R C S A', mano: 1, lance: 'grande', type: 'responder', amount: 2,
      corta: 1, prev: ['El rival de tu derecha envida 2 a la grande'], sena: null,
      cons: { 1: ['corta', 'env_grande'] },
      tip: 'Tienes 31 de postre, pero en grande solo un rey. Quien corta y envida la grande casi siempre lleva dos reyes o más.' },
    { cards: 'R C S A', mano: 1, lance: 'juego', type: 'responder', amount: 2,
      corta: 1, prev: ['El rival de tu derecha envidó la grande', 'Ahora envida 2 a juego'], sena: null,
      cons: { 1: ['corta', 'env_grande', 'env_juego'] },
      tip: 'La trampa: 31 parece invencible, pero eres postre. Si él también tiene 31, gana él por estar más cerca de la mano.' },
    { cards: 'A 4 6 C', mano: 3, lance: 'chica', type: 'responder', amount: 2,
      corta: null, prev: ['El rival de tu derecha envida 2 a la chica'], sena: 'ciego',
      cons: { 1: ['env_chica'], 2: ['ciego'] },
      tip: 'As-cuatro es buena chica, pero quien envida la chica suele llevar dos ases. Y tu compañero va ciego: no te va a salvar.' },
    { cards: 'A A 5 6', mano: 1, lance: 'chica', type: 'responder', amount: 2,
      corta: null, prev: ['Tu compañero pasó la chica', 'El rival de tu derecha (mano) envida 2'], sena: null,
      cons: { 1: ['env_chica'], 2: ['pasa_chica'] },
      tip: 'Él es mano y te gana los empates, pero con dos ases solo pierdes contra dos ases con mejor tercera carta o tres ases.' },
    { cards: 'R R 6 5', mano: 1, lance: 'pares', type: 'responder', amount: 2,
      corta: null, prev: ['El rival de tu izquierda envida 2 a pares'], sena: 'ciego',
      cons: { 3: ['env_pares'], 2: ['ciego'] },
      tip: 'Dos cerdos de postre: si el rival envida pares, como mínimo tiene pareja de reyes, y el empate lo gana él.' },
    { cards: 'R R 7 4', mano: 3, lance: 'pares', type: 'responder', amount: 5,
      corta: null, prev: ['El rival de tu derecha envida 5 a pares'], sena: 'duples',
      cons: { 2: ['duples'], 1: ['env_pares'] },
      tip: 'Tu pareja de reyes sola no aguanta un 5, pero tu compañero te ha hecho seña de duples. Juegas con sus cartas.' },
    { cards: 'C 7 6 5', mano: 1, lance: 'juego', type: 'responder', amount: 2,
      corta: null, prev: ['El rival de tu izquierda envida 2 a juego'], sena: '31',
      cons: { 2: ['treinta_y_una'], 3: ['env_juego'] },
      tip: 'Tú no tienes juego, pero tu compañero tiene 31 y habla antes que el rival de tu izquierda: le gana el empate.' },
    { cards: 'C 7 6 5', mano: 0, lance: 'juego', type: 'responder', amount: 2,
      corta: null, prev: ['El rival de tu derecha envida 2 a juego'], sena: '31',
      cons: { 2: ['treinta_y_una'], 1: ['env_juego'] },
      tip: 'Misma seña de 31, pero ahora el rival que envida está entre tú y tu compañero: con otra 31 el empate es suyo.' },
    { cards: 'R R C 7', mano: 1, lance: 'grande', type: 'hablar',
      corta: 1, prev: ['El rival de tu derecha cortó el mus', 'Los demás han pasado la grande'], sena: null,
      cons: { 1: ['corta'] },
      tip: 'Dos reyes y caballo es buena grande incluso de postre. Que el rival corte no significa que lleve reyes: puede cortar con pares o juego.' },
    { cards: '7 6 5 A', mano: 3, lance: 'grande', type: 'ordago', score: 'Vais 36 a 37, a 40 tantos',
      corta: null, prev: ['El rival de tu derecha echa órdago a la grande'], sena: 'tres reyes',
      cons: { 2: ['tres_reyes'], 1: ['env_grande'] },
      tip: 'Tus cartas no valen nada para la grande, pero tu compañero lleva tres reyes. El órdago lo juega él, no tú.' },
  ];

  const SEAT = ['Tú', 'El rival de tu derecha', 'Tu compañero', 'El rival de tu izquierda'];
  /** Líneas de contexto: seña, corte y envites ya tirados. */
  function context(pz) {
    const out = [];
    if (pz.sena) out.push(['Seña', pz.sena === 'ciego' ? 'Tu compañero va ciego (nada)' : `Tu compañero te hace seña de ${pz.sena}`]);
    if (pz.corta != null) out.push(['Mus', `${SEAT[pz.corta]} cortó el mus`]);
    (pz.prev || []).forEach((t) => out.push(['Envites', t]));
    return out;
  }

  function position(mano) {
    if (mano == null) return 'Posición sin apuntar';
    return ['Eres mano', 'Eres postre (hablas el último)', 'Tu compañero es mano', 'Hablas segundo (es mano el rival de tu izquierda)'][mano];
  }

  function situation(pz) {
    const L = LN[pz.lance];
    if (pz.prev) { // nivel 2: el contexto ya va en las líneas de arriba
      if (pz.type === 'hablar') return `Te toca hablar a ${L}. ¿Qué haces?`;
      if (pz.type === 'responder') return `Te envidan ${pz.amount} a ${L}. ¿Qué haces?`;
      return `Órdago a ${L}. ¿Lo quieres?`;
    }
    const ctx = pz.lance === 'pares' ? 'Las dos parejas tienen pares. ' : pz.lance === 'juego' ? 'Las dos parejas tienen juego. ' : pz.lance === 'punto' ? 'Nadie tiene juego: se juega al punto. ' : '';
    if (pz.type === 'hablar') return `${ctx}Te toca hablar a ${L}. ¿Qué haces?`;
    if (pz.type === 'responder') return `${ctx}Los rivales te envidan ${pz.amount} a ${L}. ¿Qué haces?`;
    return `${ctx}Los rivales echan órdago a ${L}. ¿Lo quieres?`;
  }

  function options(pz) {
    if (pz.type === 'hablar') return [['paso', 'Paso'], ['envido', 'Envido 2'], ['ordago', 'Órdago']];
    if (pz.type === 'responder') return [['noquiero', 'No quiero'], ['quiero', 'Quiero'], ['ordago', 'Órdago']];
    return [['noquiero', 'No quiero'], ['quiero', 'Quiero']];
  }

  // Probabilidad de que gane tu pareja en ese lance (en pares/juego: cuando las dos parejas tienen).
  function prob(pz, reyes = 8) {
    if (pz.p != null) return pz.p;
    const sim = MusAnalysis.simulate(pz.cards.split(' '), { reyes, mano: pz.mano, punto: pz.lance === 'punto', n: pz.n || (pz.cons ? 3000 : 6000), cons: pz.cons });
    const p = pz.lance === 'grande' ? sim.grande : pz.lance === 'chica' ? sim.chica : pz.lance === 'pares' ? sim.pares.winBoth
      : pz.lance === 'juego' ? sim.juego.winBoth : sim.punto.win;
    return p;
  }

  /** Nota de cada opción: 'correcta' | 'aceptable' | 'mala', con los mismos umbrales que el análisis. */
  function grade(pz, p) {
    const g = {};
    if (pz.type === 'hablar') {
      if (p >= 0.62) { g.envido = 'correcta'; g.paso = 'mala'; g.ordago = p >= 0.9 ? 'aceptable' : 'mala'; }
      else if (p < 0.5) { g.paso = 'correcta'; g.envido = 'mala'; g.ordago = 'mala'; }
      else { g.paso = 'aceptable'; g.envido = 'aceptable'; g.ordago = 'mala'; }
    } else if (pz.type === 'responder') {
      const th = (pz.amount - 1) / (2 * pz.amount);
      if (p >= 0.5) { g.quiero = 'correcta'; g.noquiero = 'mala'; g.ordago = p >= 0.85 ? 'aceptable' : 'mala'; }
      else if (p < th) { g.noquiero = 'correcta'; g.quiero = 'mala'; g.ordago = 'mala'; }
      else { g.quiero = 'aceptable'; g.noquiero = 'aceptable'; g.ordago = 'mala'; }
    } else {
      if (p >= 0.5) { g.quiero = 'correcta'; g.noquiero = 'mala'; } else { g.noquiero = 'correcta'; g.quiero = 'mala'; }
    }
    return g;
  }

  function explain(pz, p) {
    const P = Math.round(p * 100) + '%';
    const L = LN[pz.lance];
    const base = `Tu pareja gana ${L} el ${P} de las veces${pz.lance === 'pares' || pz.lance === 'juego' ? ' cuando las dos parejas tienen' : ''}.`;
    let rule;
    if (pz.type === 'hablar') rule = p >= 0.62 ? 'Con más del 62% envidar es rentable: pasando solo cobras el tanto en paso.' : p < 0.5 ? 'Con menos del 50% envidar pierde tantos a la larga: lo correcto es pasar.' : 'Está en el límite: pasar y envidar son razonables.';
    else if (pz.type === 'responder') {
      const th = Math.round(((pz.amount - 1) / (2 * pz.amount)) * 100);
      rule = p >= 0.5 ? `Vas por delante: querer es rentable.` : `Para querer un envite de ${pz.amount} necesitas ganar al menos el ${th}% de las veces.${p < (pz.amount - 1) / (2 * pz.amount) ? ' No llegas: mejor no querer.' : ' Llegas justo: querer o no son razonables.'}`;
    } else rule = p >= 0.5 ? 'Ganas más de la mitad de las veces: el órdago se quiere.' : 'Pierdes más de la mitad de las veces: no se quiere un órdago así.';
    return `${base} ${rule}`;
  }

  /* ---------- Puzles aleatorios ---------- */
  function rnd(n) { return Math.floor(Math.random() * n); }
  function randomHand(reyes) {
    const d = MusAnalysis.deckFor(reyes).slice();
    for (let i = 0; i < 4; i++) { const j = i + rnd(d.length - i); [d[i], d[j]] = [d[j], d[i]]; }
    const order = ['R', 'C', 'S', '7', '6', '5', '4', '3', '2', 'A'];
    return d.slice(0, 4).sort((x, y) => order.indexOf(x) - order.indexOf(y));
  }
  // Solo devuelve situaciones claras (lejos de los umbrales), para que la respuesta no sea discutible.
  function clear(pz, p) {
    if (p == null) return false;
    if (pz.type === 'hablar') return p >= 0.7 || p <= 0.42;
    if (pz.type === 'responder') { const th = (pz.amount - 1) / (2 * pz.amount); return p >= 0.58 || p <= th - 0.07; }
    return p >= 0.6 || p <= 0.4;
  }
  function randomPuzzle(reyes = 8) {
    const R = MusAnalysis.makeRanker(reyes);
    for (let tries = 0; tries < 60; tries++) {
      const cards = randomHand(reyes);
      const hasP = R.pares(cards) != null, hasJ = R.juego(cards) != null;
      const lances = ['grande', 'chica'];
      if (hasP) lances.push('pares');
      lances.push(hasJ ? 'juego' : 'punto');
      const lance = lances[rnd(lances.length)];
      const t = Math.random();
      const type = t < 0.45 ? 'hablar' : t < 0.85 ? 'responder' : 'ordago';
      const pz = { cards: cards.join(' '), mano: rnd(4), lance, type, n: 2500 };
      if (type === 'responder') pz.amount = [2, 2, 3, 5, 10][rnd(5)];
      if (type === 'ordago') pz.score = `Vais ${30 + rnd(8)} a ${30 + rnd(8)}, a 40 tantos`;
      const p = prob(pz, reyes);
      if (clear(pz, p)) { pz.p = p; return pz; }
    }
    return LEVEL1[rnd(LEVEL1.length)];
  }
  function randomSet(n = 10, reyes = 8) { return Array.from({ length: n }, () => randomPuzzle(reyes)); }

  /* ---------- Nivel 2 aleatorio: se reparte una mesa entera y el contexto sale de las cartas reales ---------- */
  const SENAS = [['duples', 'duples'], ['tres_reyes', 'tres reyes'], ['treinta_y_una', '31'], ['medias', 'medias'],
    ['dos_reyes', 'dos reyes'], ['dos_ases', 'dos ases'], ['ciego', 'ciego']];
  const ENV = { grande: 'env_grande', chica: 'env_chica', pares: 'env_pares', juego: 'env_juego' };
  const PASA = { grande: 'pasa_grande', chica: 'pasa_chica' };
  const READ = {
    corta: 'Cortar el mus indica algo: pares, 31, o al menos dos reyes o dos ases.',
    env_grande: 'Quien envida la grande suele llevar dos reyes o más.',
    env_chica: 'Quien envida la chica suele llevar dos ases o más.',
    env_pares: 'Quien envida pares suele llevar medias, duples o pareja de reyes.',
    env_juego: 'Quien envida juego suele llevar 31 o 32.',
    pasa_grande: 'Quien pasa la grande no suele tener dos reyes.',
    pasa_chica: 'Quien pasa la chica no suele tener dos ases.',
  };
  const lc = (s) => s.charAt(0).toLowerCase() + s.slice(1);

  function randomPuzzle2(reyes = 8) {
    const RK = MusAnalysis.makeRanker(reyes);
    const PRED = MusAnalysis.makePreds(RK);
    const order = ['R', 'C', 'S', '7', '6', '5', '4', '3', '2', 'A'];
    // Elegimos antes si la respuesta buena será "ir" (quiero/envido) o "no ir", para que haya de las dos.
    const wantGo = Math.random() < 0.5;
    for (let tries = 0; tries < 300; tries++) {
      const d = MusAnalysis.deckFor(reyes).slice();
      for (let i = 0; i < 16; i++) { const j = i + rnd(d.length - i); [d[i], d[j]] = [d[j], d[i]]; }
      const H = [0, 1, 2, 3].map((s) => d.slice(s * 4, s * 4 + 4));
      const mano = rnd(4);
      const lance = ['grande', 'chica', 'pares', 'juego'][rnd(4)];
      const t = Math.random();
      const type = t < 0.6 ? 'responder' : t < 0.8 ? 'ordago' : 'hablar';
      // Filtro barato: quién gana de verdad en este reparto (se correlaciona con la respuesta).
      const realWin = MusAnalysis.bestSeat(H.map((h) => RK[lance](h)), mano);
      if (realWin < 0 || (realWin % 2 === 0) !== wantGo) continue;
      const cons = { 1: [], 2: [], 3: [] };
      const pz = { mano, lance, type, prev: [], sena: null, corta: null, n: 2000 };

      // Seña del compañero (la más fuerte que tenga); a veces no hace seña.
      const s = SENAS.find(([k]) => PRED[k](H[2]));
      if (s && Math.random() < 0.85) { pz.sena = s[1]; cons[2].push(s[0]); }
      // Quién cortó el mus (un rival que tenga con qué cortar).
      const cutters = [1, 3].filter((x) => PRED.corta(H[x]));
      if (cutters.length && Math.random() < 0.5) { pz.corta = cutters[rnd(cutters.length)]; cons[pz.corta].push('corta'); }

      if (type === 'hablar') {
        if (!PASA[lance]) continue; // en pares/juego no hay lectura de "pasar" fiable
        // Los que hablan antes que tú han pasado.
        const before = []; for (let x = mano; x !== 0; x = (x + 1) % 4) before.push(x);
        if (!before.every((x) => PRED[PASA[lance]](H[x]))) continue;
        before.forEach((x) => { if (x !== 2 || !pz.sena) cons[x].push(PASA[lance]); });
        if (!before.length && !pz.sena && pz.corta == null) continue; // nada que leer
        pz.prev.push(before.length ? `Han pasado: ${before.map((x) => lc(SEAT[x])).join(', ')}` : 'Eres el primero en hablar');
      } else {
        const bettors = [1, 3].filter((x) => PRED[ENV[lance]](H[x]));
        if (!bettors.length) continue;
        const b = bettors[rnd(bettors.length)];
        // A veces el mismo rival ya envidó la grande antes.
        if ((lance === 'pares' || lance === 'juego') && PRED.env_grande(H[b]) && Math.random() < 0.5) {
          cons[b].push('env_grande'); pz.prev.push(`${SEAT[b]} envidó la grande`);
        }
        cons[b].push(ENV[lance]);
        if (type === 'responder') { pz.amount = [2, 2, 3, 5][rnd(4)]; pz.prev.push(`${SEAT[b]} envida ${pz.amount} a ${LN[lance]}`); }
        else { pz.score = `Vais ${30 + rnd(8)} a ${30 + rnd(8)}, a 40 tantos`; pz.prev.push(`${SEAT[b]} echa órdago a ${LN[lance]}`); }
      }
      if (!pz.sena && pz.corta == null && pz.prev.length < 2 && type !== 'hablar') {
        if (Math.random() < 0.5) continue; // que casi siempre haya algo que leer
      }
      Object.keys(cons).forEach((k) => { if (!cons[k].length) delete cons[k]; });
      pz.cons = cons;
      pz.cards = H[0].slice().sort((x, y) => order.indexOf(x) - order.indexOf(y)).join(' ');
      // En pares/juego hace falta que tu pareja tenga jugada.
      if (lance === 'pares' && !PRED.tiene_pares(H[0]) && !PRED.tiene_pares(H[2])) continue;
      if (lance === 'juego' && !PRED.tiene_juego(H[0]) && !PRED.tiene_juego(H[2])) continue;

      const sim = MusAnalysis.simulate(pz.cards.split(' '), { reyes, mano, n: pz.n, cons });
      if (sim.n < 300) continue;
      const p = lance === 'grande' ? sim.grande : lance === 'chica' ? sim.chica : lance === 'pares' ? sim.pares.winBoth : sim.juego.winBoth;
      if (!clear(pz, p)) continue;
      const g = grade(pz, p);
      if (wantGo !== (g.quiero === 'correcta' || g.envido === 'correcta')) continue;
      // Que la mesa importe: sin el contexto la probabilidad tiene que ser bastante distinta.
      const s0 = MusAnalysis.simulate(pz.cards.split(' '), { reyes, mano, n: 800 });
      const p0 = lance === 'grande' ? s0.grande : lance === 'chica' ? s0.chica : lance === 'pares' ? s0.pares.winBoth : s0.juego.winBoth;
      if (Math.abs(p - p0) < 0.2) continue;
      pz.p0 = p0;
      pz.p = p;
      const reads = [...new Set(Object.values(cons).flat())].map((k) => READ[k]).filter(Boolean);
      if (pz.sena) reads.push(`Con la seña de ${pz.sena} cuentas con las cartas de tu compañero.`);
      pz.tip = `Sin mirar la mesa, ganarías el ${Math.round(p0 * 100)}%. ` + reads.join(' ');
      return pz;
    }
    return Object.assign({}, LEVEL2[rnd(LEVEL2.length)]);
  }
  /* ---------- Puzles con tus propias manos ----------
   * h = mano guardada, e = evaluación de analysis.evaluateHand. Devuelve un puzle con la decisión que tomaste. */
  function fromEval(h, e, label) {
    const l = h.lances[e.lance];
    const lance = e.lance === 'juego' && l.punto ? 'punto' : e.lance;
    const sort = (cs) => cs.slice().sort((x, y) => ORDER.indexOf(x) - ORDER.indexOf(y));
    const pz = { cards: sort(h.cards).join(' '), mano: h.mano, lance, p: e.p, own: { label, accion: e.accion, verdict: e.verdict, why: e.why } };
    if (l.bet === 'paso') { pz.type = 'hablar'; pz.own.did = 'paso'; }
    else if (l.bet === 'querido' && l.bettor === 0) { pz.type = 'hablar'; pz.own.did = 'envido'; }
    else if (l.bet === 'querido') { pz.type = 'responder'; pz.amount = l.amount || 2; pz.own.did = 'quiero'; }
    else if (l.bet === 'noquiero' && l.bettor === 0) { pz.type = 'hablar'; pz.own.did = 'envido'; }
    else if (l.bet === 'noquiero') { const D = Math.max(1, l.amount); pz.type = 'responder'; pz.amount = D === 1 ? 2 : D + 2; pz.own.did = 'noquiero'; }
    else if (l.bet === 'ordago') { pz.type = 'ordago'; pz.own.did = 'quiero'; }
    else return null;
    return pz;
  }
  const ORDER = ['R', 'C', 'S', '7', '6', '5', '4', '3', '2', 'A'];
  /** items = [{h, e, label}]. Prioriza tus fallos (mala/dudosa) y completa con aciertos, hasta n. */
  function ownSet(items, n = 10) {
    const shuf = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const bad = shuf(items.filter((x) => x.e.verdict !== 'buena')), good = shuf(items.filter((x) => x.e.verdict === 'buena'));
    const pick = bad.slice(0, Math.min(bad.length, Math.ceil(n * 0.7)));
    pick.push(...good.slice(0, n - pick.length));
    if (pick.length < n) pick.push(...bad.slice(pick.length, n));
    return shuf(pick.map((x) => fromEval(x.h, x.e, x.label)).filter(Boolean));
  }

  function randomSet2(n = 10, reyes = 8) { return Array.from({ length: n }, () => randomPuzzle2(reyes)); }

  return { LEVEL1, LEVEL2, context, LT, position, situation, options, prob, grade, explain, randomSet, randomPuzzle, randomSet2, randomPuzzle2, fromEval, ownSet };
})();

if (typeof module !== 'undefined') module.exports = MusPuzzles;
