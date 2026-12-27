'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const pct = (x) => `${Math.round(x * 100)}%`;
  let worker = null, running = false, points = [], last = null;

  const models = MusModels.list();
  $('from').append(new Option('Cero (no sabe nada)', ''), ...models.map((m) => new Option(m.name, m.name)));

  function buttons() {
    $('go').textContent = running ? 'Pausar' : worker ? 'Seguir entrenando' : 'Entrenar';
    $('from').disabled = !!worker;
    $('save').disabled = $('file').disabled = !last;
  }

  function draw() {
    const W = 520, H = 220, L = 38, B = 24, T = 10, R = 10;
    const max = Math.max(...points.map((p) => p.hands), 1), min = points.length ? points[0].hands : 0;
    const x = (h) => L + (W - L - R) * (max === min ? 0 : (h - min) / (max - min)), y = (v) => T + (H - T - B) * (1 - v);
    const line = (k, c) => `<polyline fill="none" stroke="${c}" stroke-width="2.5" stroke-linejoin="round" points="${points.map((p) => `${x(p.hands)},${y(p[k])}`).join(' ')}"/>`;
    $('chart').innerHTML = [0, 0.5, 1].map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#ffffff${v === 0.5 ? '55' : '22'}"/><text x="4" y="${y(v) + 4}">${pct(v)}</text>`).join('')
      + (points.length ? line('random', '#8fc7e8') + line('rules', '#e9b949') : '')
      + `<text x="${L}" y="${H - 6}">${min.toLocaleString('es')}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${max.toLocaleString('es')} manos</text>`;
  }

  function onData({ data }) {
    $('hands').textContent = data.hands.toLocaleString('es');
    if (!data.net) return;
    last = data; points.push(data);
    if (points.length > 400) points = points.filter((p, i) => i % 2 === 0 || i === points.length - 1);
    points.forEach((p) => { if (p !== data) delete p.net; });
    $('vsRandom').textContent = pct(data.random); $('vsRules').textContent = pct(data.rules);
    draw(); buttons();
  }

  $('go').addEventListener('click', () => {
    if (!worker) {
      const from = MusModels.get($('from').value);
      worker = new Worker('entrenar-worker.js');
      worker.onmessage = onData;
      worker.onerror = () => { running = false; $('msg').textContent = 'El entrenamiento se ha parado por un error. Recarga la página para empezar otra vez.'; buttons(); };
      worker.postMessage({ type: 'start', net: from && from.net, hands: from ? from.hands : 0 });
    } else worker.postMessage({ type: running ? 'pause' : 'resume' });
    running = !running; buttons();
  });

  const model = () => ({ name: $('name').value.trim() || 'Mi modelo', hands: last.hands, net: last.net });
  $('save').addEventListener('click', () => {
    try {
      const m = model();
      MusModels.save(m);
      localStorage.setItem('mus-mesa', JSON.stringify([null, m.name, m.name, m.name]));
      $('msg').textContent = `Guardado en este navegador. «${m.name}» ya te espera en la mesa, en los tres sitios.`;
    } catch (e) { $('msg').textContent = 'No se ha podido guardar: ' + e.message; }
  });
  $('file').addEventListener('click', () => {
    const m = model(), a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/json' }));
    a.download = m.name + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  draw(); buttons();
})();
