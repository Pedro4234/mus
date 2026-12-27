/* Dibujo de las cartas (SVG propio, sin imágenes). */
'use strict';

const MusCards = (() => {
  const COLOR = { oros: ['#e3a51d', '#8a5a00'], copas: ['#c8372f', '#7d1b17'], espadas: ['#2f73b8', '#173f6b'], bastos: ['#4f9440', '#2a5a20'] };
  const FIGURE = { 10: 'Sota', 11: 'Caballo', 12: 'Rey' };
  // Dónde va cada símbolo: x, y y tamaño, en una carta de 60 × 90
  const SPOTS = {
    1: [[30, 45, 34]], 2: [[30, 27, 24], [30, 63, 24]], 3: [[30, 20, 21], [30, 45, 21], [30, 70, 21]],
    4: [[19, 28, 20], [41, 28, 20], [19, 62, 20], [41, 62, 20]], 5: [[19, 24, 19], [41, 24, 19], [30, 45, 19], [19, 66, 19], [41, 66, 19]],
    6: [[19, 21, 18], [41, 21, 18], [19, 45, 18], [41, 45, 18], [19, 69, 18], [41, 69, 18]],
    7: [[19, 20, 17], [41, 20, 17], [30, 33, 17], [19, 47, 17], [41, 47, 17], [19, 70, 17], [41, 70, 17]],
  };
  const pip = (s, [x, y, k]) => `<use href="#${s}" x="${x - k / 2}" y="${y - k / 2}" width="${k}" height="${k}"/>`;
  const num = (n) => `<text x="5" y="14" font-size="13" font-weight="800" fill="#2c2a22">${n}</text>`;

  function figure(n, s) {
    const [c, d] = COLOR[s], skin = '#f0c9a0';
    const face = (x, y) => `<circle cx="${x}" cy="${y}" r="7" fill="${skin}"/><path d="M${x - 3} ${y - 1}h.1M${x + 3} ${y - 1}h.1" stroke="#2c2a22" stroke-width="1.6" stroke-linecap="round"/>`;
    if (n === 11) return `<path d="M12 78V58q0-9 10-9h17l5-11 7 3 2 9-6 3-3 7v18h-5V64H22v14z" fill="#8a5a33"/><path d="M44 39l3-5 3 6" fill="#8a5a33"/><path d="M23 52l3-18q5-5 10 0l3 18z" fill="${c}"/><path d="M24 48h14" stroke="#f2d36b" stroke-width="2"/>${face(31, 26)}<path d="M23 23q8-9 16 0z" fill="${d}"/><path d="M37 17q6-5 8 0-4 0-8 4z" fill="#f2d36b"/>${pip(s, [14, 34, 15])}`;
    const robe = n === 12 ? `<path d="M30 34q-13 2-15 44h30q-2-42-15-44z" fill="${c}"/><path d="M30 36v42" stroke="#f2d36b" stroke-width="4"/><path d="M15 74h30v5H15z" fill="#fff"/>` : `<path d="M30 34q-10 1-11 26h22q-1-25-11-26z" fill="${c}"/><path d="M20 58h20" stroke="#f2d36b" stroke-width="3"/><path d="M23 61h5v17h-6zM32 61h5l1 17h-6z" fill="${d}"/>`;
    const head = n === 12 ? `${face(30, 27)}<path d="M24 30q6 10 12 0v3q-6 9-12 0z" fill="#7a4a21"/><path d="M22 21v-9l4 4 4-6 4 6 4-4v9z" fill="#f2b632" stroke="#a86f08"/>` : `${face(30, 27)}<path d="M21 23q9-11 18 0z" fill="${d}"/><path d="M37 16q5-4 6 1-3 0-6 3z" fill="#f2d36b"/>`;
    return robe + head + pip(s, [48, 48, 17]);
  }

  // big = dibujo completo; si no, número y palo grandes para que se lea en pequeño
  const svg = (c, big) => `<svg viewBox="0 0 60 90" aria-hidden="true">${big
    ? num(c.n) + (SPOTS[c.n] ? SPOTS[c.n].map((p) => pip(c.s, p)).join('') : figure(c.n, c.s))
    : `<text x="30" y="37" text-anchor="middle" font-size="34" font-weight="800" fill="#2c2a22">${c.n}</text>${pip(c.s, [30, 64, 36])}`}</svg>`;
  const label = (c) => `${FIGURE[c.n] || c.n} de ${c.s}`;
  return { svg, label };
})();
