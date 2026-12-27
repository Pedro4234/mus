/* Aprende a jugar como tú en segundo plano, para que la mesa no se pare. */
'use strict';
importScripts('rules.js', 'brain.js', 'bots.js', 'train.js', 'modelo-1.js', 'personajes.js', 'mirror.js');
onmessage = ({ data }) => postMessage(MusMirror.build(data, MusBrain.fromJSON((MUS_PERSONAJES.find((m) => m.name === 'El Zorro') || MUS_MODELO_1).net)));
