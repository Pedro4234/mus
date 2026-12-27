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
  // Cómo sueles jugar (envites, órdagos, no quieros). Los bots lo ven, igual que lo recordaría cualquiera de tu mesa.
  const HABITS = 'mus-costumbres';
  function habits() {
    try { const h = JSON.parse(localStorage.getItem(HABITS)); if (Array.isArray(h) && h.length === 5 && h.every(Number.isFinite)) return h; } catch (e) { /* se empieza de cero */ }
    return [0, 0, 0, 0, 0];
  }
  function remember(h) { try { localStorage.setItem(HABITS, JSON.stringify(h)); } catch (e) { /* sin sitio: no pasa nada */ } }
  return { all, save, habits, remember };
})();
