/* «¿Quién se sienta?»: tocas un sitio de la mesa y luego quién lo ocupa. */
'use strict';

const MusMesa = (() => {
  const SEATS = [[2, 'Compañero', 'de compañero'], [3, 'Rival izquierdo', 'a tu izquierda'], [1, 'Rival derecho', 'a tu derecha']];
  const ABOUT = {
    'El Zorro': 'El más completo. Difícil de engañar.',
    'El Prudente': 'Apuesta poco y rara vez va de farol.',
    'El Farolero': 'Apuesta mucho, lleve cartas o no.',
    'El Espejo': 'Te imita: aprende de tus partidas.',
  };
  const HIDDEN = ['Modelo 1']; // solo sirve para entrenar y comparar
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let chosen = 2;

  // Los que se pueden sentar: los personajes y los que has entrenado tú.
  const names = () => MusModels.list().map((m) => m.name).filter((x) => !HIDDEN.includes(x));

  function draw(box, seats, onPick) {
    const list = names(), focus = box.contains(document.activeElement) ? document.activeElement.dataset : null;
    const option = (x) => `<button type="button" class="bot" data-bot="${esc(x)}" aria-pressed="${seats[chosen] === x}"><b>${esc(x)}</b><span>${ABOUT[x] || 'Lo has entrenado tú.'}</span></button>`;
    const mirror = list.includes('El Espejo') ? '' : '<button type="button" class="bot" disabled><b>El Espejo</b><span>Te imita. Sale tras una o dos partidas.</span></button>';
    box.innerHTML = `<div class="sitios">${SEATS.map(([s, label]) => `<button type="button" class="sitio p${s}" data-sitio="${s}" aria-pressed="${s === chosen}"><span>${label}</span><b>${esc(seats[s])}</b></button>`).join('')}</div>
      <p>¿A quién sientas <b>${SEATS.find(([s]) => s === chosen)[2]}</b>?</p><div class="bots">${list.map(option).join('')}${mirror}</div>`;
    box.onclick = (ev) => {
      const b = ev.target.closest('button');
      if (!b || b.disabled) return;
      if (b.dataset.sitio) { chosen = +b.dataset.sitio; draw(box, seats, onPick); } else draw(box, onPick(chosen, b.dataset.bot), onPick);
    };
    // Al redibujar, el foco sigue donde estaba.
    if (focus) [...box.querySelectorAll('button')].find((b) => (focus.sitio ? b.dataset.sitio === focus.sitio : focus.bot && b.dataset.bot === focus.bot))?.focus();
  }

  return { names, draw };
})();
