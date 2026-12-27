/* Entrena desde la Terminal:
 *   jsc rules.js bots.js brain.js train.js modelo-1.js entrenar-consola.js -- MANOS ESTILO > salida.json
 * ESTILO: cero (sin saber nada), prudente, farolero o zorro (estos parten del Modelo 1).
 * También acepta un estilo en JSON. El progreso sale por stderr y el modelo por stdout. */
'use strict';
(() => {
  const STYLES = {
    cero: null,
    prudente: { loss: 1.4, bonus: { envido: -0.03, subir: -0.05, ordago: -0.4 } },
    farolero: { loss: 0.9, bonus: { envido: 0.05, subir: 0.05, ordago: -0.1 } },
    zorro: { bonus: { ordago: -0.05 } }, // si se carga rivales.js, practica también contra ellos
  };
  const [total = '100000', name = 'cero'] = [...(globalThis.arguments || [])];
  const style = name in STYLES ? STYLES[name] : JSON.parse(name), N = +total;
  const rate = style ? 0.002 : 0.003;
  const T = MusTrain.create({ net: style ? MusBrain.fromJSON(MUS_MODELO_1.net) : null, seed: 11, rate, batch: 50, style: style || {}, rivals: typeof MUS_RIVALES === 'undefined' ? [] : [MusBots.rules, ...MUS_RIVALES.map((o) => MusBots.model(MusBrain.fromJSON(o)))] });
  const t0 = Date.now();
  let next = 0;
  while (true) {
    if (T.hands >= next) {
      const bot = MusBots.model(T.net);
      printErr(`${T.hands} manos · ${((Date.now() - t0) / 1000).toFixed(0)} s · contra azar ${(100 * MusTrain.duel(bot, MusBots.random, 1000)).toFixed(1)}% · contra reglas ${(100 * MusTrain.duel(bot, MusBots.rules, 1000)).toFixed(1)}%`);
      next += N / 5;
    }
    if (T.hands >= N) break;
    T.setRate(rate * (1 - 0.85 * T.hands / N));
    T.setExplore(0.01 * (1 - 0.7 * T.hands / N));
    T.batch();
  }
  print(JSON.stringify(MusBrain.toJSON(T.net)));
})();
