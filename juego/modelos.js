/* Los modelos disponibles: los que vienen con el juego y los que entrenas tú (guardados en este navegador). */
'use strict';

const MusModels = (() => {
  const KEY = 'mus-modelos';
  const builtIn = [...(typeof MUS_PERSONAJES === 'undefined' ? [] : MUS_PERSONAJES), ...(typeof MUS_MODELO_1 === 'undefined' ? [] : [MUS_MODELO_1])];
  function mine() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
  const list = () => [...builtIn, ...mine()];
  const get = (name) => list().find((m) => m.name === name);
  function save(m) { // lanza un error si no cabe o si el nombre es de un modelo del juego
    if (builtIn.some((b) => b.name === m.name)) throw new Error('Ese nombre es de un bot que viene con el juego. Elige otro.');
    localStorage.setItem(KEY, JSON.stringify([...mine().filter((x) => x.name !== m.name), m]));
  }
  return { list, get, save };
})();
