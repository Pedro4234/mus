/* Calcula la revisión en segundo plano para que la mesa no se pare. */
'use strict';
importScripts('rules.js', 'brain.js', 'bots.js', 'train.js', 'modelo-1.js', 'personajes.js', 'review.js');
const net = MusBrain.fromJSON((MUS_PERSONAJES.find((m) => m.name === 'El Zorro') || MUS_MODELO_1).net);
onmessage = ({ data }) => {
  const list = MusReview.decisions(data.game, data.hand);
  list.forEach((d, i) => postMessage({ id: data.id, total: list.length, i, hand: d.ctx.st.hands[0], result: MusReview.judge(net, d.ctx, 0, d.action, { count: 200, seed: i + 1 }) }));
  postMessage({ id: data.id, done: true, total: list.length });
};
