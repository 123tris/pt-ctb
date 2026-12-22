// The field: maps as fruit, the way the game throws them.
//
//   across   star rating
//   down     how close it is to landing: by default when the map was ranked, the newest only just thrown
//   size     how long the map is
//   colour   osu!'s star spectrum
//   pile     what has already been caught, lying on the ground
//
// The star filter is the bowl under it. Slide it, or drag either end, and whatever hangs above it is what the list
// shows. Two sliders carry the same range for the keyboard, and the list beside the field holds every map as text, so
// nothing here can only be reached by pointing at a dot.

import { starColor, starRim } from './stars.js';

const DAY = 86400e3;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/** Whether stars are inside a range. At either end of the scale it's open: the odd 96★ joke map sits on the last tick. */
export const within = (stars, range, [from, to] = [0, 11]) => !range || ((stars >= range[0] - 1e-6 || range[0] <= from) && (stars <= range[1] + 1e-6 || range[1] >= to));
const round1 = v => Math.round(v * 10) / 10;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The same number from 0 to 1 for the same map every time: what spreads fruit that would hang on one line. */
const chance = (id, salt = 0) => { const x = Math.sin(id * 12.9898 + salt * 78.233) * 43758.5453; return x - Math.floor(x); };

/** Fruit radius for a map's length in seconds: a short map is a droplet, an 8 minute marathon a whole fruit. */
export const fruitSize = (seconds, scale = 1) => clamp(0.27 * Math.sqrt(seconds || 150), 2.6, 7.6) * scale;

/**
 * Depth by the day a map was ranked. Age isn't drawn to scale: most of what's left is recent, so the last year gets the
 * most room. A map without a date is new enough that osu!'s dump hasn't caught up with it.
 */
export function byDate(points, { bend = 0.6 } = {}) {
  const today = Math.floor(Date.now() / DAY), now = new Date().getUTCFullYear();
  const first = new Date(points.reduce((m, p) => (p.day ? Math.min(m, p.day) : m), today - 300) * DAY).getUTCFullYear();
  const start = Date.UTC(first, 0, 1) / DAY;
  const at = day => Math.pow(clamp((today - (day ?? today)) / (today - start), 0, 1), bend);
  const marks = [];
  for (let y = now; y >= first; y--) {
    const from = at(Math.min(today, Date.UTC(y + 1, 0, 1) / DAY)), to = at(Date.UTC(y, 0, 1) / DAY);
    marks.push({ label: String(y), value: y, from, to });
  }
  return { of: p => at(p.day), marks, year: p => (p.day ? new Date(p.day * DAY).getUTCFullYear() : now) };
}

/**
 * Options: points [{ id, stars, day, len }], domain, knee ({ at, share }: everything under `at` stars squeezed into that
 * share of the width), range, year, depth ({ of(point) → 0 to 1, marks }), pile (cleared maps per tenth of a star),
 * fall (drop the fruit in, once), dense (tens of thousands of maps: small flat dots), control (false: no bowl),
 * label(range, count), onRange(range, settled), onPick(point), onHover(point, x, y), onYear(year).
 * A point can be `quiet` (part of the background, on a dense field) or a `call` (never dimmed: something points at it).
 */
export function createField(host, options) {
  const opt = { domain: [0, 11], knee: null, range: null, year: null, pile: null, fall: false, dense: false, control: true, minWidth: 0.2, scale: 1, ...options };
  let points = [], depth = null, range = opt.range && [...opt.range], year = opt.year, hover = null, active = opt.active ?? null;
  let W = 0, H = 0, floor = 0, frame = 0, layer = null, ink = '#fff', gold = '#ffd966', faded = 0.3, light = false;

  host.classList.add('field');
  host.classList.toggle('field-plain', !opt.control);
  const [d0, d1] = opt.domain;
  const slider = (side, name) => `<span class="bowl-end ${side}" role="slider" tabindex="0" aria-label="${name}" aria-valuemin="${d0}" aria-valuemax="${d1}"></span>`;
  host.innerHTML = `
    <div class="field-sky">
      <div class="field-beam" hidden></div>
      <canvas aria-hidden="true"></canvas>
      <div class="field-marks" role="group" aria-label="${opt.marksLabel ?? 'Year ranked'}"></div>
    </div>
    <div class="field-axis">
      <div class="field-ticks" aria-hidden="true"></div>
      ${opt.control ? `<div class="bowl"><div class="bowl-body"><span class="bowl-text"></span></div>${slider('lo', 'Fewest stars')}${slider('hi', 'Most stars')}</div>
      <span class="bowl-out"></span>` : ''}
    </div>`;
  const $ = sel => host.querySelector(sel);
  const sky = $('.field-sky'), canvas = $('canvas'), ctx = canvas.getContext('2d'), beam = $('.field-beam');
  const axis = $('.field-axis'), ticks = $('.field-ticks'), marks = $('.field-marks');
  const bowl = $('.bowl'), body = $('.bowl-body'), text = $('.bowl-text'), lo = $('.lo'), hi = $('.hi'), out = $('.bowl-out');

  // ---- Where things are ------------------------------------------------------------------------------------------

  // Stars across the width: even, or with everything under the knee squeezed up (a phone has no room for the empty end).
  const across = stars => {
    if (!opt.knee) return clamp((stars - d0) / (d1 - d0), 0, 1);
    const { at, share } = opt.knee;
    return stars <= at ? clamp((stars - d0) / (at - d0), 0, 1) * share : share + clamp((stars - at) / (d1 - at), 0, 1) * (1 - share);
  };
  const back = f => {
    if (!opt.knee) return d0 + clamp(f, 0, 1) * (d1 - d0);
    const { at, share } = opt.knee;
    return f <= share ? d0 + (clamp(f, 0, 1) / share) * (at - d0) : at + ((clamp(f, 0, 1) - share) / (1 - share)) * (d1 - at);
  };
  const X = stars => across(stars) * W;
  const starsAt = x => back(x / W);
  const TOP = 14;
  const Y = f => TOP + (floor - TOP - 6) * f;

  const inRange = p => within(p.stars, range, opt.domain);
  const shown = p => inRange(p) && (year === null || p.year === year);

  // ---- Drawing ---------------------------------------------------------------------------------------------------

  function fruit(c, p, x, y, r, alpha) {
    c.globalAlpha = alpha;
    c.fillStyle = p.color;
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    c.fill();
    if (p.rim > 0 && r > 1.5) {
      c.globalAlpha = alpha * p.rim;
      c.strokeStyle = gold;
      c.lineWidth = Math.min(1.5, r * 0.3);
      c.stroke();
    }
  }

  /** At night a dot too small for a rim takes some of its gold instead, or the hardest maps would vanish into the dark. */
  const grain = p => (p.rim && !light ? `color-mix(in srgb, ${p.color}, ${gold} ${Math.round(p.rim * 55)}%)` : p.color);

  /** What has been caught: one grain for every few cleared maps, heaped by star rating on the ground line. */
  function heap(c) {
    const bins = opt.pile;
    if (!bins || H < 120) return;
    const g = W < 560 ? 2.1 : 2.7, rows = Math.floor(pileHeight() / g);
    const cols = bins.map((n, i) => Math.max(1, Math.round((X((i + 1) / 10) - X(i / 10)) / g)));
    const per = Math.max(...bins.map((n, i) => n / (cols[i] * rows)));
    c.globalAlpha = 1;
    bins.forEach((n, i) => {
      if (!n) return;
      const x0 = X(i / 10), count = Math.max(1, Math.round(n / per));
      c.fillStyle = grain({ color: starColor(i / 10 + 0.05, light), rim: starRim(i / 10 + 0.05) });
      for (let k = 0; k < count; k++) {
        const col = k % cols[i], row = Math.floor(k / cols[i]);
        const j = chance(i * 997 + k), x = x0 + (col + 0.5) * g + (j - 0.5) * 0.9, y = H - (row + 0.5) * g + (chance(i * 13 + k, 2) - 0.5) * 0.7;
        c.globalAlpha = 0.5 + j * 0.4;
        c.beginPath();
        c.arc(x, y, g * 0.46, 0, 7);
        c.fill();
      }
    });
    c.globalAlpha = 1;
  }
  const pileHeight = () => (opt.pile ? clamp(H * 0.1, 16, 38) : 0);

  function draw() {
    frame = 0;
    const dpr = canvas.width / (W || 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    let moving = false;
    if (layer) {
      ctx.globalAlpha = opt.dense && (range || year !== null) ? 0.42 : 1;
      ctx.drawImage(layer, 0, 0, W, H);
      // Tens of thousands of maps: the whole field is drawn once and kept, then again, brighter, inside the chosen part.
      if (opt.dense && (range || year !== null)) {
        const [x0, x1] = range ? [X(range[0]), X(range[1])] : [0, W], m = year !== null && depth.marks.find(k => k.value === year);
        const [y0, y1] = m ? [Y(m.from), Y(m.to)] : [0, H];
        ctx.save();
        ctx.beginPath();
        ctx.rect(x0, y0, x1 - x0, y1 - y0);
        ctx.clip();
        ctx.globalAlpha = 1;
        ctx.drawImage(layer, 0, 0, W, H);
        ctx.restore();
      }
    }
    if (!opt.dense) {
      const now = performance.now();
      // The chosen fruit last, so none of the rest covers it.
      for (const wanted of [false, true]) {
        for (const p of points) {
          if (shown(p) !== wanted) continue;
          const want = wanted || p.call ? 1 : faded;
          if (Math.abs(p.a - want) > 0.01) { p.a += (want - p.a) * 0.28; moving = true; } else p.a = want;
          let y = p.y;
          if (p.t0) {
            const t = (now - p.t0) / p.dt;
            if (t >= 1) p.t0 = 0;
            else { moving = true; y = t <= 0 ? -20 : -12 + (p.y + 12) * t * t; }
          }
          if (y > -12) fruit(ctx, p, p.x, y, p.r, p.a);
        }
      }
    }
    for (const p of [active === null ? null : points.find(q => q.id === active), hover]) {
      if (!p) continue;
      ctx.globalAlpha = 0.4;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y + p.r + 5);
      ctx.lineTo(p.x, H);
      ctx.stroke();
      const r = Math.max(p.r, 4.5) + 1;
      fruit(ctx, p, p.x, p.y, r, 1);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 3, 0, 7);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (moving) schedule();
  }
  const schedule = () => { frame ||= requestAnimationFrame(draw); };

  function layout() {
    const w = sky.clientWidth, h = sky.clientHeight;
    if (!w || !h) return;
    W = w; H = h;
    floor = H - pileHeight() - (opt.pile ? 6 : 4);
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const css = getComputedStyle(host);
    ink = css.getPropertyValue('--text').trim() || '#fff';
    gold = css.getPropertyValue('--rim').trim() || '#ffd966';
    faded = Number(css.getPropertyValue('--faded')) || 0.3;
    light = document.documentElement.dataset.theme === 'day';
    const scale = opt.scale * (W < 560 ? 0.8 : H < 220 ? 0.85 : 1);
    for (const p of points) {
      p.color = starColor(p.stars, light);
      p.x = X(p.stars);
      // The newest would all hang on one line at the very top: spread them over a small band.
      p.y = Math.max(Y(p.f), TOP + chance(p.id) * Math.min(30, H * 0.09));
      p.r = opt.dense ? 1.2 : fruitSize(p.len, scale);
    }
    layer = null;
    if (opt.dense || opt.pile) {
      layer = document.createElement('canvas');
      layer.width = canvas.width;
      layer.height = canvas.height;
      const c = layer.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      heap(c);
      if (opt.dense) for (const p of points) { c.globalAlpha = p.quiet ? 0.55 : 1; c.fillStyle = grain(p); c.beginPath(); c.arc(p.x, p.y, p.quiet ? 1.15 : 2.2, 0, 7); c.fill(); }
    }
    ticks.innerHTML = '';
    let gap = -99;
    for (let s = Math.ceil(d0 + 0.3); s <= d1 - 0.3; s++) {
      if (X(s) - gap < 30) continue;
      gap = X(s);
      const el = document.createElement('span');
      el.textContent = `${s}★`;
      el.style.left = `${across(s) * 100}%`;
      el.dataset.x = X(s);
      ticks.append(el);
    }
    marks.innerHTML = '';
    let last = -99;
    for (const m of depth.marks) {
      const mid = Y((m.from + (m.to ?? m.from)) / 2);
      if (mid - last < 17 || mid > H - 6) continue;
      last = mid;
      const el = document.createElement(m.value === undefined ? 'span' : 'button');
      el.textContent = m.label;
      el.style.top = `${mid}px`;
      if (m.value !== undefined) {
        el.type = 'button';
        el.dataset.value = m.value;
        el.setAttribute('aria-pressed', String(year === m.value));
        el.addEventListener('click', () => { api.setYear(year === m.value ? null : m.value); opt.onYear?.(year); });
      }
      marks.append(el);
    }
    placeBowl();
    draw();
  }

  function placeBowl() {
    if (!opt.control) return;
    const r = range ?? opt.domain, x0 = X(r[0]), x1 = X(r[1]);
    bowl.style.transform = `translateX(${x0}px)`;
    bowl.style.width = `${x1 - x0}px`;
    bowl.classList.toggle('whole', !range);
    beam.hidden = !range;
    beam.style.transform = `translateX(${x0}px)`;
    beam.style.width = `${x1 - x0}px`;
    const n = points.reduce((sum, p) => sum + (shown(p) ? 1 : 0), 0);
    const label = opt.label ? opt.label(range, n) : `${r[0].toFixed(1)} to ${r[1].toFixed(1)}★`;
    text.textContent = label;
    out.textContent = label;
    // In the bowl when it fits, beside it when the bowl is narrower than its words.
    const fits = text.scrollWidth + 40 <= x1 - x0;
    bowl.classList.toggle('narrow', !fits);
    out.hidden = fits;
    let a = x0 - 6, b = x1 + 6;
    // Spanning everything, only its words get in the way of the scale.
    if (!range) { a = W / 2 - text.offsetWidth / 2 - 12; b = W / 2 + text.offsetWidth / 2 + 12; }
    if (!fits) {
      const width = out.offsetWidth, right = x1 + 12, left = right + width > W ? x0 - width - 12 : right;
      out.style.transform = `translateX(${left}px)`;
      a = Math.min(a, left - 6);
      b = Math.max(b, left + width + 6);
    }
    for (const el of ticks.children) { const x = Number(el.dataset.x); el.classList.toggle('under', x + 11 > a && x - 11 < b); }
    for (const [el, v] of [[lo, r[0]], [hi, r[1]]]) {
      el.setAttribute('aria-valuenow', v.toFixed(1));
      el.setAttribute('aria-valuetext', `${v.toFixed(1)} stars, ${n} maps in range`);
    }
  }

  // ---- The bowl --------------------------------------------------------------------------------------------------

  function setRange(next, settled = true, tell = true) {
    if (next) {
      let [a, b] = next.map(round1);
      a = clamp(a, d0, d1 - opt.minWidth);
      b = clamp(b, a + opt.minWidth, d1);
      range = a <= d0 && b >= d1 ? null : [round1(a), round1(b)];
    } else range = null;
    placeBowl();
    schedule();
    if (tell) opt.onRange?.(range && [...range], settled);
  }

  if (opt.control) {
    axis.addEventListener('pointerdown', e => {
      if (e.button) return;
      e.preventDefault();
      const x = e.clientX - axis.getBoundingClientRect().left, r = range ?? opt.domain;
      const end = e.target === lo ? 0 : e.target === hi ? 1 : null;
      let from = [...r];
      // A tap on the scale brings the bowl there, keeping its width.
      if (end === null && (!body.contains(e.target) || !range)) {
        const width = range ? r[1] - r[0] : 1, mid = clamp(starsAt(x), d0 + width / 2, d1 - width / 2);
        from = [mid - width / 2, mid + width / 2];
        setRange(from, false);
      }
      ([lo, hi][end ?? 0]).focus({ preventScroll: true });
      axis.setPointerCapture(e.pointerId);
      axis.classList.add('held');
      const x0 = X(from[0]), x1 = X(from[1]);
      const move = ev => {
        const dx = ev.clientX - axis.getBoundingClientRect().left - x;
        if (end === 0) setRange([Math.min(starsAt(x0 + dx), from[1] - opt.minWidth), from[1]], false);
        else if (end === 1) setRange([from[0], Math.max(starsAt(x1 + dx), from[0] + opt.minWidth)], false);
        else {
          const width = from[1] - from[0], a = clamp(starsAt((x0 + x1) / 2 + dx) - width / 2, d0, d1 - width);
          setRange([a, a + width], false);
        }
      };
      const up = () => {
        axis.removeEventListener('pointermove', move);
        axis.classList.remove('held');
        opt.onRange?.(range && [...range], true);
      };
      axis.addEventListener('pointermove', move);
      axis.addEventListener('pointerup', up, { once: true });
      axis.addEventListener('pointercancel', up, { once: true });
    });

    for (const [el, i] of [[lo, 0], [hi, 1]]) {
      el.addEventListener('keydown', e => {
        const step = { ArrowLeft: -0.1, ArrowDown: -0.1, ArrowRight: 0.1, ArrowUp: 0.1, PageDown: -0.5, PageUp: 0.5 }[e.key];
        const r = [...(range ?? opt.domain)];
        // With Shift, the whole bowl moves.
        if (step && e.shiftKey) { const by = clamp(step, d0 - r[0], d1 - r[1]); r[0] += by; r[1] += by; }
        else if (step) r[i] = clamp(r[i] + step, i ? r[0] + opt.minWidth : d0, i ? d1 : r[1] - opt.minWidth);
        else if (e.key === 'Home') r[i] = i ? r[0] + opt.minWidth : d0;
        else if (e.key === 'End') r[i] = i ? d1 : r[1] - opt.minWidth;
        else return;
        e.preventDefault();
        e.stopPropagation();
        setRange(r);
      });
    }
  }

  // ---- Pointing at fruit -----------------------------------------------------------------------------------------

  function at(e) {
    const box = sky.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
    let best = null, near = e.pointerType === 'touch' ? 24 : 14;
    for (const p of points) {
      const dx = Math.abs(p.x - x);
      if (dx > near + p.r || !shown(p)) continue;
      const d = Math.hypot(dx, p.y - y) - p.r * 0.6;
      if (d < near) { near = d; best = p; }
    }
    return best;
  }
  const say = p => { const box = sky.getBoundingClientRect(); opt.onHover?.(p, p && box.left + p.x, p && box.top + p.y, p && p.r); };

  sky.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    const p = at(e);
    if (p === hover) return;
    hover = p;
    canvas.style.cursor = p ? 'pointer' : '';
    schedule();
    say(p);
  });
  sky.addEventListener('pointerleave', () => { if (hover) { hover = null; schedule(); say(null); } });
  canvas.addEventListener('click', e => { const p = at(e); if (p) { drop(p); opt.onPick?.(p); } });

  /** The picked fruit falls into the bowl, while its map opens. */
  function drop(p) {
    if (still() || !p) return;
    const size = Math.max(p.r, 4) * 2, el = document.createElement('i'), way = H - p.y;
    el.className = 'field-drop';
    el.style.cssText = `left:${p.x}px;top:${p.y}px;width:${size}px;height:${size}px;background:${p.color};${p.rim ? `box-shadow:0 0 0 1px color-mix(in srgb, var(--rim) ${p.rim * 100}%, transparent)` : ''}`;
    sky.append(el);
    el.animate([{ transform: 'translate(-50%, -50%)' }, { transform: `translate(-50%, calc(-50% + ${way}px))` }],
      { duration: clamp(way * 1.15, 140, 340), easing: 'cubic-bezier(.5, 0, .9, .6)', fill: 'forwards' })
      .finished.then(() => {
        el.remove();
        bowl?.animate([{ translate: '0 0' }, { translate: '0 3px' }, { translate: '0 0' }], { duration: 180, easing: 'ease-out' });
      }, () => el.remove());
  }

  // ---- Its life --------------------------------------------------------------------------------------------------

  function setPoints(next, { fall = false, depth: d = opt.depth } = {}) {
    depth = d ?? byDate(next, { bend: opt.dense ? 0.85 : 0.6 });
    points = next.map(p => ({ ...p, rim: starRim(p.stars), a: 1, t0: 0, f: clamp(depth.of(p), 0, 1), year: depth.year?.(p) ?? null }))
      .sort((a, b) => (b.quiet ? 1 : 0) - (a.quiet ? 1 : 0) || (b.len ?? 0) - (a.len ?? 0));
    hover = null;
    if (fall && !still() && document.visibilityState === 'visible') {
      const now = performance.now();
      for (const p of points) { p.t0 = now + 60 + Math.random() * 460; p.dt = 380 + Math.random() * 260; }
      // A tab that isn't painting would leave them in the air.
      setTimeout(() => { for (const p of points) p.t0 = 0; schedule(); }, 1500);
    }
    layout();
  }

  const resize = new ResizeObserver(layout);
  resize.observe(sky);
  const themed = new MutationObserver(layout);
  themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const api = {
    setPoints,
    setRange: (r, tell = false) => setRange(r, true, tell),
    setYear(y) {
      year = y;
      for (const b of marks.children) b.setAttribute('aria-pressed', String(Number(b.dataset.value) === year));
      placeBowl();
      schedule();
    },
    setActive(id) { active = id; schedule(); },
    setPile(bins) { opt.pile = bins; layout(); },
    drop: id => drop(points.find(p => p.id === id)),
    /** Where a star rating is, as a share of the width. */
    across,
    count: () => points.reduce((sum, p) => sum + (shown(p) ? 1 : 0), 0),
    get range() { return range && [...range]; },
    get year() { return year; },
    destroy() { resize.disconnect(); themed.disconnect(); cancelAnimationFrame(frame); },
  };
  setPoints(opt.points ?? [], { fall: opt.fall });
  return api;
}
