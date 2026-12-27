/* Entrena en segundo plano para no congelar la página. */
'use strict';
importScripts('rules.js', 'brain.js', 'bots.js', 'train.js');

let T = null, on = false, base = 0, since = 0;
const EVERY = 5000, GAMES = 600;

function measure() {
  const bot = MusBots.model(T.net);
  postMessage({ hands: base + T.hands, random: MusTrain.duel(bot, MusBots.random, GAMES), rules: MusTrain.duel(bot, MusBots.rules, GAMES), net: MusBrain.toJSON(T.net) });
}
function loop() {
  if (!on) return;
  const end = Date.now() + 200;
  while (Date.now() < end) T.batch();
  if (T.hands - since >= EVERY) { since = T.hands; measure(); } else postMessage({ hands: base + T.hands });
  setTimeout(loop, 0);
}
onmessage = ({ data }) => {
  if (data.type === 'start') {
    base = data.hands || 0; since = 0;
    // Un modelo ya entrenado sigue con pasos más cortos para no olvidar lo aprendido.
    T = MusTrain.create({ net: data.net ? MusBrain.fromJSON(data.net) : null, seed: Date.now(), rate: data.net ? 0.001 : 0.003, batch: 50,
      // Al mejorar uno ya entrenado, practica también contra jugadores exagerados y aprende a no cortar sin nada.
      ...(data.net ? { rivals: [MusBots.rules, MusBots.ordaguero, MusBots.medio, [MusBots.ordaguero, MusBots.rules], MusBots.apostador, MusBots.quieretodo], style: { junk: 1 } } : {}) });
    measure(); on = true; loop();
  } else if (data.type === 'pause') { on = false; measure(); }
  else if (data.type === 'resume' && !on) { on = true; loop(); }
};
