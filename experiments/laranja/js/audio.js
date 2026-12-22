// Song previews: osu!'s own ten-second clip, straight from osu!, one at a time.

const audio = new Audio();
audio.preload = 'none';
audio.volume = 0.5;
let set = null, frame = 0, next = 0;

const buttons = () => document.querySelectorAll('[data-play]');
function paint() {
  const playing = set !== null && !audio.paused;
  for (const b of buttons()) {
    const mine = playing && Number(b.dataset.play) === set;
    b.setAttribute('aria-pressed', String(mine));
    b.setAttribute('aria-label', mine ? 'Stop the preview' : 'Play a preview');
    b.style.setProperty('--p', mine && audio.duration ? audio.currentTime / audio.duration : 0);
  }
  if (playing) frame = requestAnimationFrame(paint);
}
export function stop() {
  clearTimeout(next);
  audio.pause();
  set = null;
  cancelAnimationFrame(frame);
  paint();
}
/** Plays a set's clip, or stops it when it's the one playing. `failed` is told when osu! has none. */
export function toggle(id, failed) {
  if (set === id && !audio.paused) return stop();
  set = id;
  audio.src = `https://b.ppy.sh/preview/${id}.mp3`;
  audio.play().then(() => { cancelAnimationFrame(frame); paint(); }, err => { if (err.name !== 'AbortError') { stop(); failed?.(); } });
}
/** Moving on while a song plays moves the song on too, so a list can be listened to; a held arrow key waits for the last one. */
export function follow(id) {
  if (set === null || set === id || audio.paused) return;
  clearTimeout(next);
  next = setTimeout(() => toggle(id), 180);
}
audio.addEventListener('ended', stop);
