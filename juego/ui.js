/* Portada, mesa y ventanas. Dibuja el estado y manda acciones al tablero: aquí no hay reglas de mus. */
'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LANCE = { mus: 'Mus', descarte: 'Descarte', grande: 'Grande', chica: 'Chica', pares: 'Pares', juego: 'Juego', punto: 'Punto' };
  const BOT_MS = 1000, DECLARE_MS = 1800;
  const app = $('app'), icon = (n) => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;

  let st = null, game = null; // partida en curso (o la última terminada)
  let screen = 'home', n = 2, picked = [], timer = null, fresh = false;

  /* ---------- Quién se sienta ---------- */
  const FIXED = { 'Reglas fijas': MusBots.rules, 'Al azar': MusBots.random };
  const DEFAULT = [null, 'El Prudente', 'El Zorro', 'El Farolero'];
  let seats = DEFAULT.slice(), brains = [];
  const known = (name) => name in FIXED || !!MusModels.get(name);

  function sit(names) {
    seats = [0, 1, 2, 3].map((s) => (s && known(names[s]) ? names[s] : s && known(DEFAULT[s]) ? DEFAULT[s] : s ? 'Reglas fijas' : null));
    brains = seats.map((name, s) => {
      if (!s) return null;
      if (FIXED[name]) return FIXED[name];
      try { return MusBots.model(MusBrain.fromJSON(MusModels.get(name).net)); } catch (e) { seats[s] = 'Reglas fijas'; return MusBots.rules; }
    });
  }
  function loadSeats() {
    let saved = DEFAULT;
    try { saved = JSON.parse(localStorage.getItem('mus-mesa')) || DEFAULT; } catch (e) { /* se usa la mesa normal */ }
    sit(MusMesa.names().length ? saved.map((x, s) => (MusMesa.names().includes(x) ? x : DEFAULT[s])) : saved);
  }
  function pickSeat(s, name) {
    const next = seats.slice(); next[s] = name;
    sit(next);
    localStorage.setItem('mus-mesa', JSON.stringify(seats));
    if (game && !game.winner) game.bots = seats;
    render();
    return seats;
  }
  const nameOf = (s) => (s ? seats[s] : 'Tú');

  /* ---------- El Espejo: aprende de tus partidas al acabar cada una ---------- */
  const MIRROR = 'El Espejo', RECENT = 200;
  let learner = null;
  function learnFromMe() {
    const done = MusGames.all().filter((g) => g.winner), last = done[done.length - 1], old = MusModels.get(MIRROR);
    if (learner || !last || (old && old.last === last.id)) return;
    const stop = () => { if (learner) learner.terminate(); learner = null; };
    learner = new Worker('mirror-worker.js');
    learner.onerror = stop;
    learner.onmessage = ({ data }) => {
      stop();
      if (!data) return; // todavía hay pocas jugadas
      try { MusModels.save({ ...data, last: last.id }); } catch (e) { return; } // sin sitio: sigue el anterior
      const names = seats.slice();
      loadSeats();
      if (game && !game.winner) sit(names); // en una partida empezada no se cambia a nadie de sitio
    };
    learner.postMessage(done.slice(-RECENT));
  }

  // Un archivo con tus partidas, para poder entrenar a los bots con ellas. Solo sale de aquí si tú lo mandas.
  async function shareGames() {
    const text = JSON.stringify({ app: 'mus', v: 1, habits: MusGames.habits(), games: MusGames.all() });
    const file = new File([text], `mus-partidas-${new Date().toISOString().slice(0, 10)}.txt`, { type: 'text/plain' });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  /* ---------- Partida ---------- */
  function start() {
    const seed = crypto.getRandomValues(new Int32Array(1))[0], mano = Math.floor(Math.random() * 4);
    const habits = [MusGames.habits(), [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
    st = Mus.newGame({ seed, mano, habits });
    game = { id: Date.now(), date: new Date().toISOString(), v: 2, seed, mano, habits, bots: seats, actions: [], score: [0, 0], winner: null };
    screen = 'table'; picked = []; n = 2;
    next();
  }

  // Repite las acciones guardadas para volver al punto exacto.
  function resume(g) {
    let s = Mus.newGame({ seed: g.seed, mano: g.mano, habits: g.habits });
    for (const a of g.actions) { if (s.phase === 'handEnd') s = Mus.nextHand(s); s = Mus.apply(s, a); }
    if (g.dealt && s.phase === 'handEnd') s = Mus.nextHand(s);
    st = s; game = g; sit(g.bots); screen = 'table'; picked = [];
    next();
  }
  function open() { const g = MusGames.all().pop(); return g && !g.winner && g.actions.length ? g : null; }

  function act(action) {
    const before = st.lance.name;
    st = Mus.apply(st, action);
    const { type, n: k, cards } = action;
    game.actions.push(cards ? { type, cards } : k ? { type, n: k } : { type });
    game.score = st.score; game.dealt = false;
    game.winner = st.phase === 'gameOver' ? (st.winner ? 'ellos' : 'nosotros') : null;
    MusGames.save(game);
    if (game.winner) { MusGames.remember(st.habits[0]); learnFromMe(); }
    n = 2; picked = []; fresh = true;
    next(st.lance.name !== before);
  }

  // Dibuja y, si le toca a un bot, le deja jugar tras una pausa (más larga si se acaban de declarar pares o juego).
  function next(newLance) {
    clearTimeout(timer);
    render();
    const seat = Mus.turn(st);
    if (screen !== 'table' || !seat) return;
    const pause = newLance && ['pares', 'juego', 'punto'].includes(st.lance.name) ? DECLARE_MS : BOT_MS;
    timer = setTimeout(() => act(brains[seat](Mus.view(st, seat), Mus.legal(st))), pause);
  }

  /* ---------- Dibujo ---------- */
  const card = (c, big) => `<div class="card" role="img" aria-label="${MusCards.label(c)}">${MusCards.svg(c, big)}</div>`;
  const pickCard = (c, i) => `<button class="card pick" data-card="${i}" aria-pressed="${picked.includes(i)}" aria-label="${MusCards.label(c)}">${MusCards.svg(c, true)}</button>`;
  const say = (a) => ({ mus: 'Mus', corto: '¡Corto!', descarte: a.n ? `Tiro ${a.n}` : 'No tiro', paso: 'Paso', quiero: '¡Quiero!', noquiero: 'No quiero', ordago: '¡Órdago!', envido: `Envido ${a.n}`, subir: `${a.n} más` }[a.type]);

  function seatHtml(s, me) {
    const h = me.hands[s], log = st.log, last = log[log.length - 1];
    // Se ve lo último que dijo en este lance; lo del anterior, solo hasta que alguien habla en el nuevo.
    const tag = log.some((a) => a.tag === st.lance.tag) ? st.lance.tag : last && last.tag;
    const mine = st.phase === 'bet' ? log.filter((a) => a.seat === s && a.tag === tag).pop() : null;
    const bubble = mine ? `<div class="say ${mine.type === 'ordago' ? 'hot' : ''} ${fresh && mine === last ? 'new' : ''}">${say(mine)}</div>` : '';
    const d = st.declared, has = [];
    if (d.pares) has.push(`Pares <b>${d.pares[s] ? 'sí' : 'no'}</b>`);
    else if (st.round) has.push(`Tiró <b>${st.discards[s]}</b>`);
    if (d.juego) has.push(`Juego <b>${d.juego[s] ? 'sí' : 'no'}</b>`);
    if (s && h) has.push(`Suma <b>${Mus.sum(h)}</b>`); // solo al acabar, cuando se enseñan las manos
    const choosing = !s && st.lance.name === 'descarte' && Mus.turn(st) === 0;
    const cards = `<div class="cards">${h ? h.map((c, i) => (choosing ? pickCard(c, i) : card(c, !s))).join('') : '<div class="back"></div>'.repeat(4)}</div>`;
    const name = `<div class="name">${esc(nameOf(s))}${st.mano === s ? '<span class="mano">mano</span>' : ''}</div>`;
    const info = `<div class="has">${has.join(s % 2 ? '<br>' : ' · ')}</div>`;
    const total = s ? '' : h.length < 4 ? '<div class="total">Esperando cartas…</div>' : `<div class="total">Tus cartas suman <b>${Mus.sum(h)}</b> · ${Mus.hasJuego(h) ? 'juego' : 'punto'}</div>`;
    return `<section class="seat s${s} ${s ? 'small' : ''} ${Mus.turn(st) === s ? 'turn' : ''}" aria-label="${esc(nameOf(s))}">${s ? name + cards + info : info + name + cards + total}${bubble}</section>`;
  }

  function lanceStatus(key) {
    const r = st.results[key], L = st.lance, who = (t) => (t ? 'ellos' : 'nosotros');
    if (r) return { nadie: 'Nadie', solos: `Solo ${who(r.team)}`, noquiero: `+${r.amount} ${who(r.team)}`, ordago: 'Órdago', querido: `Van ${r.amount}`, paso: 'En paso' }[r.how];
    if (Mus.LANCES[L.i] !== key || !L.bet) return '';
    return L.bet.ordago ? 'Órdago' : `Van ${L.bet.amount}`;
  }

  function midHtml() {
    if (st.phase !== 'bet') { // conteo: tantos de cada pareja en cada lance
      const rows = Mus.LANCES.filter((k) => st.results[k]).map((k) => {
        const name = st.results[k].lance, pts = [0, 1].map((t) => st.awards.filter((a) => a.lance === name && a.team === t).reduce((x, a) => x + a.pts, 0));
        return `<tr><th>${LANCE[name]}</th><td class="us">${pts[0]}</td><td class="them">${pts[1]}</td></tr>`;
      });
      return `<div class="mid"><table class="count">${rows.join('')}</table></div>`;
    }
    if (st.lance.i < 0) return `<div class="mid talk"><b>${st.lance.name === 'mus' ? '¿Hay mus?' : 'Descartes'}</b><span>Ronda ${st.round + 1}</span></div>`;
    const items = Mus.LANCES.map((key, i) => {
      const name = st.results[key] ? st.results[key].lance : st.lance.i === i ? st.lance.name : key;
      return `<li class="${st.lance.i === i ? 'on' : ''}"><span>${LANCE[name]}</span><span>${lanceStatus(key)}</span></li>`;
    });
    return `<div class="mid"><ol class="lances">${items.join('')}</ol></div>`;
  }

  // A cuánto va la apuesta y qué se lleva quien la hizo si no se la quieren.
  function stake(bet) {
    const deje = Math.max(1, bet.prev), them = bet.seat % 2;
    return `${bet.ordago ? 'Se juega <b>la partida</b>' : `Van <b>${bet.amount}</b>`} · si no ${them ? 'queréis' : 'quieren'}, ${deje} para ${them ? 'ellos' : 'vosotros'}`;
  }

  function panelHtml() {
    if (st.phase !== 'bet') {
      const over = st.phase === 'gameOver';
      const title = over ? (st.winner ? 'Han ganado ellos' : '¡Habéis ganado!') : `Fin de la mano ${st.handNo}`;
      return `<h1>${title}</h1><div class="row"><button class="btn" data-act="revisar">Revisar mano</button><button class="btn main" data-act="${over ? 'nueva' : 'siguiente'}">${over ? 'Otra partida' : 'Siguiente'}</button></div>`;
    }
    const seat = Mus.turn(st), h = st.hands[0], p = h.length === 4 && Mus.pares(h);
    const hint = h.length === 4 ? `<div class="hold">${p ? `Llevas ${p.kind}` : 'No llevas pares'}</div>` : '';
    if (seat) return `<div class="ask wait">Le toca a ${esc(nameOf(seat))}</div>${st.lance.bet ? `<div class="stake">${stake(st.lance.bet)}</div>` : ''}${hint}`;
    if (st.lance.name === 'mus') return `<div class="ask">¿Quieres mus?</div><div class="row"><button class="btn main" data-act="mus">Mus</button><button class="btn" data-act="corto">Corto</button></div>${hint}`;
    if (st.lance.name === 'descarte') return `<div class="ask">¿Cuántas cartas tiras? Toca de 0 a 4</div><div class="row"><button class="btn main" data-act="descarte">${picked.length ? `Tirar ${picked.length} ${picked.length === 1 ? 'carta' : 'cartas'}` : 'No tirar ninguna'}</button></div>${hint}`;
    const legal = Object.fromEntries(Mus.legal(st).map((a) => [a.type, a])), raise = legal.envido || legal.subir, bet = st.lance.bet;
    if (raise) n = Math.max(raise.min, Math.min(raise.max, n));
    const stepper = raise ? `<div class="bet"><button class="pm" data-step="-1" aria-label="Menos" ${n <= raise.min ? 'disabled' : ''}>−</button><button class="btn" data-act="${raise.type}">${raise.type === 'envido' ? `Envido ${n}` : `${n} más<small>irían ${bet.amount + n}</small>`}</button><button class="pm" data-step="1" aria-label="Más" ${n >= raise.max ? 'disabled' : ''}>+</button></div>` : '';
    const ordago = legal.ordago ? '<button class="btn ordago" data-act="ordago">Órdago</button>' : '';
    const name = LANCE[st.lance.name].toLowerCase(), more = stepper || ordago ? `<div class="row">${stepper}${ordago}</div>` : '';
    if (!bet) return `<div class="ask">Te toca hablar a <b>${name}</b></div><div class="row"><button class="btn main" data-act="paso">Paso</button></div>${more}${hint}`;
    return `<div class="ask">${esc(nameOf(bet.seat))} ${bet.ordago ? `echa <b>órdago</b> a ${name}` : bet.prev ? `sube ${bet.amount - bet.prev} a ${name}` : `envida ${bet.amount} a ${name}`}</div>
      <div class="stake">${stake(bet)}</div>
      <div class="row"><button class="btn main" data-act="quiero">Quiero</button><button class="btn" data-act="noquiero">No quiero</button></div>${more}${hint}`;
  }

  function homeHtml() {
    const g = open(), fan = [[1, 'oros'], [12, 'copas'], [12, 'espadas'], [3, 'bastos']].map(([k, s]) => card({ n: k, s }, true)).join('');
    return `<div class="home"><div class="logo"><div class="fan">${fan}</div><h1>MUS</h1></div>
      <nav class="menu">${g ? `<button class="btn main" data-act="continuar">Continuar (${g.score[0]} a ${g.score[1]})</button><button class="btn" data-act="nueva">Partida nueva</button>` : '<button class="btn main" data-act="nueva">Jugar</button>'}
      <button class="btn" data-act="mesa">¿Quién se sienta?</button><button class="btn" data-act="partidas">Mis partidas</button></nav>
      <p>Con ${esc(seats[2])} de compañero,<br>contra ${esc(seats[1])} y ${esc(seats[3])}</p></div>`;
  }

  function render() {
    if (screen === 'home') { app.innerHTML = homeHtml(); return; }
    const me = Mus.view(st, 0), tab = st.phase !== 'bet' ? ['fin', 'Conteo'] : [st.lance.i < 0 ? 'mus' : st.lance.name, LANCE[st.lance.name]];
    app.innerHTML = `<header class="top"><button class="icon" data-act="portada" aria-label="Ir a la portada">${icon('home')}</button>
        <div class="pts us" aria-label="Nosotros">${st.score[0]}</div><div class="tab">${icon(tab[0])}${tab[1]}</div><div class="pts them" aria-label="Ellos">${st.score[1]}</div>
        <button class="icon" data-act="mesa" aria-label="Quién se sienta">${icon('gear')}</button></header>
      <div class="table">${seatHtml(2, me)}${seatHtml(3, me)}${midHtml()}${seatHtml(1, me)}${seatHtml(0, me)}</div>
      <div class="panel" aria-live="polite">${panelHtml()}</div>`;
    fresh = false;
  }

  /* ---------- Revisión de la mano ---------- */
  let reviewer = null, asked = 0;
  const names = (hand, cards) => cards.map((i) => hand[i]).map((c) => ({ 10: 'sota', 11: 'caballo', 12: 'rey' }[c.n] || c.n)).join(', ');
  const doing = (a, hand) => (a.type === 'descarte' ? (a.cards.length ? `tirar ${names(hand, a.cards)}` : 'no tirar ninguna') : { mus: 'pedir mus', corto: 'cortar', paso: 'pasar', quiero: 'querer', noquiero: 'no querer', ordago: 'echar órdago', envido: `envidar ${a.n}`, subir: `subir ${a.n} más` }[a.type]);
  const pct = (x) => { const v = Math.round(x * 100); return v < 1 ? 'menos de un 1%' : `un ${v}%`; };

  function review() {
    const box = $('revision'), id = ++asked;
    box.innerHTML = '<ul class="rev"></ul><p id="rev-msg" role="status">Pensando qué habría pasado con cada opción…</p>';
    $('d-revision').showModal();
    if (!reviewer) reviewer = new Worker('review-worker.js');
    const fail = () => { $('rev-msg').textContent = 'No se ha podido revisar esta mano.'; reviewer.terminate(); reviewer = null; };
    reviewer.onerror = fail;
    let slips = 0;
    reviewer.onmessage = ({ data }) => {
      if (data.id !== asked) return;
      const msg = $('rev-msg');
      if (data.done) {
        msg.textContent = !data.total ? 'En esta mano no tuviste que decidir nada.' : slips ? 'Se calcula solo con lo que sabías en cada momento, suponiendo que los demás juegan como El Zorro.' : 'Bien jugada: no hay ninguna decisión claramente mejorable.';
        return;
      }
      const r = data.result;
      if (!r) return;
      if (r.mistake) slips++;
      const odds = r.ahead == null ? '' : ` Ibais por delante el ${Math.round(r.ahead * 100)}% de las veces.`;
      box.querySelector('ul').insertAdjacentHTML('beforeend', `<li><div class="head"><span>${LANCE[r.lance]}: ${doing(r.yours, data.hand)}</span><span class="${r.mistake ? 'bad' : 'ok'}">${r.big ? 'Fallo' : r.mistake ? 'Mejorable' : 'Bien'}</span></div>
        <p>${r.mistake ? `Era mejor ${doing(r.best, data.hand)}. Te costó ${pct(r.cost)} de opciones de ganar la partida.` : ''}${odds}</p></li>`);
    };
    reviewer.postMessage({ id, game: { seed: game.seed, mano: game.mano, habits: game.habits, actions: game.actions }, hand: st.handNo });
  }

  function gamesList() {
    const done = MusGames.all().filter((g) => g.winner), won = done.filter((g) => g.winner === 'nosotros').length;
    const last = done.slice(-8).reverse().map((g) => `<li><div class="head"><span>${new Date(g.date).toLocaleDateString('es', { day: 'numeric', month: 'long' })}</span><span class="${g.winner === 'nosotros' ? 'ok' : 'bad'}">${g.score[0]} a ${g.score[1]}</span></div><p>Contra ${esc(g.bots[1])} y ${esc(g.bots[3])}</p></li>`).join('');
    const me = MusModels.get(MIRROR);
    const mirror = `<div class="mirror"><p>${me ? `<b>El Espejo</b> ha aprendido de ${me.decisions} jugadas tuyas. Siéntalo a la mesa en «¿Quién se sienta?».` : 'Con unas pocas jugadas más podrás jugar contra <b>El Espejo</b>, un bot que te imita.'}</p><button class="btn" data-share>Compartir mis partidas</button></div>`;
    $('partidas').innerHTML = done.length ? `<div class="nums"><div><b>${done.length}</b>jugadas</div><div><b>${won}</b>ganadas</div><div><b>${Math.round(won / done.length * 100)}%</b>victorias</div></div>${mirror}<ul class="rev">${last}</ul>` : '<p style="margin-bottom:14px">Aquí verás tus partidas cuando termines la primera.</p>';
    $('d-partidas').showModal();
  }

  /* ---------- Toques ---------- */
  const MENU = {
    nueva: start, continuar: () => resume(open()), revisar: review, partidas: gamesList,
    mesa: () => { MusMesa.draw($('mesa'), seats, pickSeat); $('d-mesa').showModal(); },
    portada: () => { clearTimeout(timer); screen = 'home'; loadSeats(); render(); },
    siguiente: () => { st = Mus.nextHand(st); game.dealt = true; MusGames.save(game); next(); },
  };
  app.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.step) { n += +b.dataset.step; return render(); }
    if (b.dataset.card) {
      const i = +b.dataset.card;
      picked = picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i];
      return render();
    }
    const type = b.dataset.act;
    if (MENU[type]) return MENU[type]();
    act(type === 'descarte' ? { type, cards: picked } : type === 'envido' || type === 'subir' ? { type, n } : { type });
  });

  $('partidas').addEventListener('click', (ev) => { if (ev.target.closest('[data-share]')) shareGames(); });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  loadSeats();
  render();
  learnFromMe();
})();
