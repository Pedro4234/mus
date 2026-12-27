/* Partidas guardadas en este dispositivo. Con la semilla y las acciones se puede repetir cada partida entera. */
'use strict';

const MusGames = (() => {
  const KEY = 'mus-partidas', MAX = 500;
  function all() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
  function save(game) {
    let list = all().filter((g) => g.id !== game.id).concat(game).slice(-MAX);
    // Si no queda sitio, se borran las más antiguas.
    while (list.length) {
      try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { list = list.slice(Math.ceil(list.length / 4)); }
    }
    return false;
  }
  return { all, save };
})();
