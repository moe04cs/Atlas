/* ============ js/map.js ============
 * Full interactive SVG map engine ported from the prototype:
 * - Exact country SHAPES grouped inside 5 macro-regions
 * - Lat/long grid + sea labels + 40 prioritized cities
 * - Collision-free label placement for regions, countries, and cities
 * - Smooth viewBox flyTo(), MAXK=40, pinch-to-zoom, drag-to-pan, dblclick, Ctrl+wheel
 * - Breadcrumbs (#crumbs), hover/focus tooltips, and miniMap() for Search Palette
 */
window.AtlasMap = (function () {
  'use strict';

  const D = window.AtlasData;
  const $ = id => document.getElementById(id);

  const GEO = {
    maghreb: { label: [3, 29] },
    egypt: { label: [29.5, 26.5] },
    sudan: { label: [30, 16] },
    levant: { label: [29, 37], lead: [36.5, 33.6] },
    iraq: { label: [44, 33.4] },
    gulf: { label: [47, 23.5] },
    yemen: { label: [47.5, 15.5] },
    horn: { label: [46, 8] }
  };

  const SHAPES = {
    MA: { label: [-7, 31.8], rings: [[[-5.9,35.8],[-2.2,35.1],[-1.7,33.5],[-3.6,31.6],[-8.7,28.7],[-8.7,27.3],[-13.2,27.7],[-9.8,29.5],[-9.8,31.5],[-6.8,34]]] },
    DZ: { label: [2.5, 28.5], rings: [[[-2.2,35.1],[3,36.8],[8.6,36.9],[8.2,34.7],[7.5,33.8],[9,32.1],[9.5,30.2],[10,24.5],[12,23.5],[6,19.4],[4.2,19.1],[-4.8,25],[-8.7,27.3],[-8.7,28.7],[-3.6,31.6],[-1.7,33.5]]] },
    TN: { label: [9.6, 34.3], rings: [[[8.6,36.9],[11,37.1],[10.2,35.8],[11.1,35.2],[10,34],[11.5,33.2],[10.3,31.7],[9.5,30.2],[9,32.1],[7.5,33.8],[8.2,34.7]]] },
    LY: { label: [17.5, 27], rings: [[[11.5,33.2],[15.2,32.3],[19,30.3],[20.1,32],[21.5,32.8],[25,31.6],[25,22],[24,20],[16,23.5],[12,23.5],[10,24.5],[9.5,30.2],[10.3,31.7]]] },
    EG: { label: [29.5, 26.5], rings: [[[25,31.6],[29,30.9],[31,31.5],[32.3,31.3],[34.2,31.3],[34.9,29.5],[34.3,27.8],[32.6,29.9],[33.8,27.2],[35.6,23.9],[36.9,22],[25,22]]] },
    SY: { label: [38.8, 35.3], rings: [[[35.9,35.5],[36.2,36.7],[38,36.9],[42.4,37.1],[41,34.4],[38.8,33.4],[36.8,32.3],[35.7,32.7],[35.8,33.3],[36.6,34.2],[36.4,34.65],[35.95,34.65]]] },
    LB: { label: [35.9, 34.05], rings: [[[35.1,33.1],[35.5,34],[35.95,34.65],[36.4,34.65],[36.6,34.2],[35.8,33.3],[35.6,33.25]]] },
    PS: { label: [34.95, 31.9], rings: [[[34.2,31.3],[35,32.8],[35.1,33.1],[35.6,33.25],[35.8,33.3],[35.7,32.7],[35.55,32.4],[35.55,31.8],[35.4,31.2],[34.9,29.5]]] },
    JO: { label: [36.6, 30.8], rings: [[[34.9,29.5],[35.4,31.2],[35.55,31.8],[35.55,32.4],[35.7,32.7],[36.8,32.3],[38.8,33.4],[39.2,32.2],[37,31.5],[38,30.5],[36,29.2]]] },
    IQ: { label: [43.5, 32.9], rings: [[[42.4,37.1],[44.8,37.2],[46,35.8],[45.5,34],[47.7,32.4],[48.5,30],[48.1,29.9],[47.7,30.05],[46.5,29.1],[44.7,29.2],[40.4,31.9],[39.2,32.2],[38.8,33.4],[41,34.4]]] },
    SA: { label: [44.5, 23.8], rings: [[[34.9,29.5],[36,29.2],[38,30.5],[37,31.5],[39.2,32.2],[40.4,31.9],[44.7,29.2],[46.5,29.1],[47.6,28.5],[48.4,28.5],[50.1,26.5],[50.8,24.8],[51.2,24.5],[51.6,24.2],[52.6,22.9],[55.2,22.7],[55.7,22],[55,20],[52,19],[49,18.6],[45,17.4],[42.8,16.4],[39.2,21.3],[37.2,25],[34.6,28.1]]] },
    KW: { label: [47.6, 29.2], rings: [[[46.5,29.1],[47.7,30.05],[48.1,29.9],[48.4,28.5],[47.6,28.5]]] },
    BH: { label: [50.55, 26.05], rings: [[[50.4,26.3],[50.68,26.28],[50.55,25.8]]] },
    QA: { label: [51.2, 25.35], rings: [[[50.8,24.8],[50.75,25.6],[51.3,26.15],[51.65,25.5],[51.6,24.9],[51.2,24.5]]] },
    AE: { label: [54, 23.6], rings: [[[51.6,24.2],[52,24],[54.4,24.4],[56.1,26.1],[56.3,25.6],[56.35,24.95],[55.8,24.2],[55.2,22.7],[52.6,22.9]]] },
    OM: { label: [56.8, 21], rings: [[[55.2,22.7],[55.8,24.2],[56.35,24.95],[58.6,23.6],[59.8,22.5],[57.8,19],[55.3,17.3],[53.1,16.7],[52,19],[55,20],[55.7,22]],[[56.1,26.1],[56.42,26.35],[56.3,25.6]]] },
    SD: { label: [30, 16], rings: [[[25,22],[36.9,22],[38.5,18],[36,14.5],[33,11],[25,10],[22,13],[24,20]]] },
    YE: { label: [47.5, 15.5], rings: [[[42.8,16.4],[45,17.4],[49,18.6],[52,19],[53.1,16.7],[48.5,14],[43.5,12.7]]] }
  };

  const CONTEXT = [
    [[-13.2,27.7],[-8.7,27.3],[-4.8,25],[-6,16],[-12,15],[-16.5,16],[-17,21],[-14.8,26]]
  ];

  const SEAS = [
    ['البحر المتوسط', [17, 35.6]],
    ['البحر الأحمر', [37, 20.5]],
    ['الخليج العربي', [51.6, 27.6]],
    ['بحر العرب', [60, 16.5]]
  ];

  const CITIES = [
    ['القاهرة','EG',31.24,30.04],['بغداد','IQ',44.37,33.31],['الرياض','SA',46.72,24.71],['الدار البيضاء','MA',-7.59,33.57],['دمشق','SY',36.29,33.51],
    ['الجزائر','DZ',3.06,36.75],['تونس','TN',10.18,36.8],['دبي','AE',55.27,25.2],['عمّان','JO',35.93,31.95],['طرابلس','LY',13.19,32.89],
    ['جدة','SA',39.19,21.49],['مسقط','OM',58.41,23.59],['بيروت','LB',35.5,33.89],['الكويت','KW',47.98,29.38],['الدوحة','QA',51.53,25.29],
    ['القدس','PS',35.21,31.77],['الموصل','IQ',43.13,36.34],['البصرة','IQ',47.78,30.5],['حلب','SY',37.16,36.2],['الإسكندرية','EG',29.92,31.2],
    ['أسوان','EG',32.9,24.09],['مراكش','MA',-7.98,31.63],['وهران','DZ',-0.63,35.7],['غزة','PS',34.47,31.5],['المنامة','BH',50.59,26.23],
    ['أبوظبي','AE',54.37,24.45],['الدمام','SA',50.1,26.43],['حمص','SY',36.72,34.73],['إربد','JO',35.85,32.55],['العقبة','JO',35.0,29.55],
    ['نابلس','PS',35.26,32.22],['طرابلس','LB',35.84,34.43],['صيدا','LB',35.37,33.56],['بنغازي','LY',20.07,32.12],['صفاقس','TN',10.76,34.74],
    ['صلالة','OM',54.09,17.02],['الجهراء','KW',47.66,29.34],['الوكرة','QA',51.6,25.17],['الخور','QA',51.5,25.68],['المحرق','BH',50.61,26.26]
  ];

  const project = ([x, y]) => [+((x + 19) * 10).toFixed(1), +((41 - y) * 14 - 12).toFixed(1)];
  const toPath = ring => 'M' + ring.map(p => project(p).join(' ')).join('L') + 'Z';

  const BASE = { x: 0, y: 0, w: 800, h: 440 };
  const MAXK = 40;
  let view = { ...BASE };
  let frame = 0;
  let camKey = '';
  let camCodes = [];
  let callbacks = {
    onMapPick: () => {},
    onPickCity: () => {},
    onReset: () => {},
    getToneOk: () => () => true
  };

  function build() {
    let h = CONTEXT.map(r => `<path class="ctx" d="${toPath(r)}"/>`).join('');
    h += D.RKEYS.map(k =>
      `<g class="reg" data-region="${k}" tabindex="0" role="button">${
        D.countriesOf(k).map(c => SHAPES[c] ? SHAPES[c].rings.map(r => `<path data-cc="${c}" d="${toPath(r)}"/>`).join('') : '').join('')
      }</g>`
    ).join('');
    h += D.RKEYS.map(k => {
      const g = GEO[k], [x, y] = project(g.label);
      let lead = '';
      if (g.lead) {
        const [a, b] = project(g.lead);
        lead = `<path class="lead" d="M${x} ${y + 16}L${a} ${b}"/>`;
      }
      const rLabel = D.REGIONS[k] || k;
      return `${lead}<text data-r="${k}" x="${x}" y="${y}">${rLabel}</text><text x="${x}" y="${y + 19}" data-n="${k}"></text>`;
    }).join('');

    let grid = '';
    for (let x = -30; x <= 80; x += 5) { const [px] = project([x, 0]); grid += `M${px} -200V640`; }
    for (let y = 0; y <= 55; y += 5) { const [, py] = project([0, y]); grid += `M-400 ${py}H1200`; }

    const names = Object.entries(SHAPES).map(([c, v]) => {
      const [x, y] = project(v.label);
      return `<text class="cname" data-c="${c}" x="${x}" y="${y}">${D.COUNTRIES[c][0]}</text>`;
    }).join('');

    const seas = SEAS.map(([n, at]) => {
      const [x, y] = project(at);
      return `<text class="sea-name" x="${x}" y="${y}">${n}</text>`;
    }).join('');

    const cities = CITIES.map(([name, cc, x, y], i) => {
      const [px, py] = project([x, y]);
      return `<g class="city" data-city="${i}" tabindex="0" role="button" aria-label="${name}، ${D.COUNTRIES[cc][0]}" transform="translate(${px} ${py})"><circle class="hit"/><circle class="dot"/><text y="0">${name}</text></g>`;
    }).join('');

    $('map').innerHTML = `<path class="grid" d="${grid}"/>` + h + seas + names + cities;
  }

  function clampView(v) {
    const w = Math.min(BASE.w, Math.max(BASE.w / MAXK, v.w));
    const h = w * BASE.h / BASE.w;
    return { w, h, x: Math.min(BASE.w - w, Math.max(0, v.x)), y: Math.min(BASE.h - h, Math.max(0, v.y)) };
  }

  function applyView(v) {
    view = clampView(v);
    const svg = $('map');
    const k = BASE.w / view.w;
    const px = svg.clientWidth || 600;
    const u = view.w / px;
    svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
    svg.classList.toggle('zoomed', k > 1.01);
    $('zOut').disabled = $('zReset').disabled = k <= 1.01;
    $('zIn').disabled = k >= MAXK - 0.01;

    const size = (el, n) => {
      el.style.fontSize = n * u + 'px';
      el.style.strokeWidth = el.classList.contains('sea-name') ? 0 : (3.5 * u) + 'px';
    };
    const taken = [];
    const box = (cx, cy, w, h) => ({ l: cx - w / 2, r: cx + w / 2, t: cy - h / 2, b: cy + h / 2 });
    const free = b => taken.every(o => b.r < o.l || b.l > o.r || b.b < o.t || b.t > o.b);
    const screen = (x, y) => [(x - view.x) / u, (y - view.y) / u];
    const detail = camCodes.length > 0 || k >= 1.8;
    const inCam = c => !camCodes.length || camCodes.includes(c);

    svg.classList.toggle('detail', detail);
    svg.querySelectorAll('text[data-n], text[data-r]').forEach(t => {
      const isCount = !!t.dataset.n;
      t.style.display = !detail && !(isCount && px < 500) ? '' : 'none';
      size(t, isCount ? 12 : 14);
      if (isCount) t.setAttribute('dy', (18 * u - 19) + '');
    });
    svg.querySelectorAll('.lead').forEach(l => l.style.display = detail ? 'none' : '');
    svg.querySelectorAll('.sea-name').forEach(t => {
      size(t, 11.5);
      t.style.display = px < 500 && k < 1.6 ? 'none' : '';
    });

    const cities = [...svg.querySelectorAll('.city')];
    cities.forEach((g, i) => {
      const [, cc, lng, lat] = CITIES[i];
      const on = detail && inCam(cc);
      g.style.display = on ? '' : 'none';
      if (on) {
        const [sx, sy] = screen(...project([lng, lat]));
        taken.push(box(sx, sy, 7, 7));
      }
    });

    svg.querySelectorAll('.cname').forEach(t => {
      const [sx, sy] = screen(+t.getAttribute('x'), +t.getAttribute('y'));
      const w = t.textContent.length * 8 + 6;
      size(t, 14);
      const dy = detail && inCam(t.dataset.c) ? [-4, 14, -22, 32].find(d => free(box(sx, sy + d, w, 17))) : undefined;
      t.style.display = dy !== undefined ? '' : 'none';
      if (dy !== undefined) {
        t.setAttribute('dy', (dy + 4) * u + '');
        taken.push(box(sx, sy + dy, w, 17));
      }
    });

    cities.forEach((g, i) => {
      const [name, , lng, lat] = CITIES[i];
      const [sx, sy] = screen(...project([lng, lat]));
      g.querySelector('.dot').setAttribute('r', 4.5 * u);
      g.querySelector('.hit').setAttribute('r', 11 * u);
      const t = g.querySelector('text');
      size(t, 12);
      const wanted = g.style.display === '' && (camCodes.length === 1 || k >= 3);
      const w = name.length * 7 + 6;
      const spot = wanted && [[-15, -9], [15, 19]].find(([mid]) => free(box(sx, sy + mid, w, 15)));
      t.style.display = spot ? '' : 'none';
      if (spot) {
        t.setAttribute('y', spot[1] * u);
        taken.push(box(sx, sy + spot[0], w, 15));
      }
    });
  }

  function flyTo(target) {
    cancelAnimationFrame(frame);
    hideTip();
    target = clampView(target);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return applyView(target);
    const from = { ...view };
    const t0 = performance.now();
    const step = now => {
      const p = Math.min(1, (now - t0) / 450);
      const e = 1 - Math.pow(1 - p, 3);
      applyView({
        x: from.x + (target.x - from.x) * e,
        y: from.y + (target.y - from.y) * e,
        w: from.w + (target.w - from.w) * e,
        h: from.h + (target.h - from.h) * e
      });
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  const zoomed = (f, fx = 0.5, fy = 0.5) => {
    const w = Math.min(BASE.w, Math.max(BASE.w / MAXK, view.w / f));
    const h = w * BASE.h / BASE.w;
    return { w, h, x: view.x + (view.w - w) * fx, y: view.y + (view.h - h) * fy };
  };

  function fitCodes(codes) {
    const valid = codes.filter(c => SHAPES[c]);
    if (!valid.length) return { ...BASE };
    const pts = valid.flatMap(c => SHAPES[c].rings.flat().map(project));
    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    const w = Math.max(45, (Math.max(...xs) - Math.min(...xs)) * 1.25, (Math.max(...ys) - Math.min(...ys)) * 1.25 * BASE.w / BASE.h);
    const h = w * BASE.h / BASE.w;
    return { w, h, x: (Math.max(...xs) + Math.min(...xs) - w) / 2, y: (Math.max(...ys) + Math.min(...ys) - h) / 2 };
  }

  function wordsIn(codes) {
    const toneOk = callbacks.getToneOk();
    return D.ENTRIES
      .filter(e => e.senses.some(s => toneOk(s) && s.countries.some(c => codes.includes(c))))
      .map(e => e.entry_text);
  }

  function showTip(el) {
    let title, sub = '', codes;
    const cc = el.dataset.cc || (el.dataset.city != null ? CITIES[+el.dataset.city][1] : null);
    if (el.dataset.city != null) {
      title = CITIES[+el.dataset.city][0];
      sub = D.COUNTRIES[cc][0];
      codes = [cc];
    } else if (cc && $('map').classList.contains('detail')) {
      title = D.COUNTRIES[cc][0];
      sub = D.REGIONS[D.COUNTRIES[cc][1]];
      codes = [cc];
    } else {
      const r = el.dataset.region || D.COUNTRIES[cc][1];
      title = D.REGIONS[r];
      codes = D.countriesOf(r);
    }
    const words = wordsIn(codes);
    const tip = $('tip');
    tip.innerHTML = `<b>${D.esc(title)}</b>${sub ? `<span>${D.esc(sub)}</span>` : ''}<span>${words.length ? D.entryCount(words.length) + ': ' + words.slice(0, 6).map(D.esc).join('، ') : 'لا مداخل بعد'}</span>`;
    tip.hidden = false;
  }

  function moveTip(x, y) {
    const tip = $('tip'), box = tip.parentNode.getBoundingClientRect();
    tip.style.left = Math.max(4, Math.min(box.width - tip.offsetWidth - 4, x - box.left - tip.offsetWidth / 2)) + 'px';
    const above = y - box.top - tip.offsetHeight - 14;
    tip.style.top = (above < 0 ? y - box.top + 18 : above) + 'px';
  }

  function hideTip() {
    if ($('tip')) $('tip').hidden = true;
  }

  function init(cbs) {
    callbacks = { ...callbacks, ...cbs };
    build();
    const svg = $('map');
    const pointers = new Map();
    let moved = false, start = null;
    const rel = (x, y) => { const r = svg.getBoundingClientRect(); return [(x - r.left) / r.width, (y - r.top) / r.height, r]; };

    svg.addEventListener('pointerdown', ev => {
      cancelAnimationFrame(frame);
      pointers.set(ev.pointerId, [ev.clientX, ev.clientY]);
      if (pointers.size === 1) { moved = false; start = [ev.clientX, ev.clientY]; }
    });

    svg.addEventListener('pointermove', ev => {
      const old = pointers.get(ev.pointerId);
      if (!old) {
        const t = ev.target.closest('[data-city],[data-cc],[data-region]');
        if (t && ev.pointerType === 'mouse') { showTip(t); moveTip(ev.clientX, ev.clientY); }
        else hideTip();
        return;
      }
      const before = [...pointers.values()];
      pointers.set(ev.pointerId, [ev.clientX, ev.clientY]);
      if (pointers.size === 2) {
        const after = [...pointers.values()];
        const dist = p => Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
        const [fx, fy] = rel((after[0][0] + after[1][0]) / 2, (after[0][1] + after[1][1]) / 2);
        moved = true;
        applyView(zoomed(dist(after) / (dist(before) || 1), fx, fy));
        return;
      }
      if (!moved && Math.hypot(ev.clientX - start[0], ev.clientY - start[1]) < 6) return;
      if (!moved) { moved = true; svg.setPointerCapture(ev.pointerId); svg.classList.add('drag'); hideTip(); }
      const r = svg.getBoundingClientRect();
      applyView({ ...view, x: view.x - (ev.clientX - old[0]) * view.w / r.width, y: view.y - (ev.clientY - old[1]) * view.h / r.height });
    });

    const end = ev => { pointers.delete(ev.pointerId); if (!pointers.size) svg.classList.remove('drag'); };
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    svg.addEventListener('pointerleave', hideTip);

    svg.addEventListener('click', ev => {
      if (moved) { ev.stopPropagation(); moved = false; return; }
      const c = ev.target.closest('[data-city]');
      if (c) return callbacks.onPickCity(CITIES[+c.dataset.city][1]);
      const reg = ev.target.closest('[data-region]');
      if (reg) return callbacks.onMapPick(reg.dataset.region, ev.target.dataset.cc);
    });

    svg.addEventListener('dblclick', ev => {
      const [fx, fy] = rel(ev.clientX, ev.clientY);
      flyTo(zoomed(2, fx, fy));
    });

    svg.addEventListener('wheel', ev => {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      const [fx, fy] = rel(ev.clientX, ev.clientY);
      applyView(zoomed(Math.exp(-ev.deltaY * 0.01), fx, fy));
    }, { passive: false });

    svg.addEventListener('focusin', ev => {
      const t = ev.target.closest('[data-city],[data-region]');
      if (!t || !t.matches(':focus-visible')) return;
      const r = t.getBoundingClientRect();
      showTip(t);
      moveTip(r.x + r.width / 2, r.y + r.height / 2);
    });
    svg.addEventListener('focusout', hideTip);

    svg.addEventListener('keydown', ev => {
      if (ev.target.dataset.city != null && (ev.key === 'Enter' || ev.key === ' ')) {
        ev.preventDefault();
        callbacks.onPickCity(CITIES[+ev.target.dataset.city][1]);
      } else if (ev.target.matches('.reg') && (ev.key === 'Enter' || ev.key === ' ')) {
        ev.preventDefault();
        callbacks.onMapPick(ev.target.dataset.region, null);
      }
    });

    $('zIn').addEventListener('click', () => flyTo(zoomed(1.7)));
    $('zOut').addEventListener('click', () => flyTo(zoomed(1 / 1.7)));
    $('zReset').addEventListener('click', () => { camKey = null; callbacks.onReset(); });
    new ResizeObserver(() => applyView(view)).observe(svg);
    applyView(BASE);
  }

  function renderCrumbs(region, selectedCountries, focusEntry) {
    const el = $('crumbs') || $('mapCrumbs');
    if (!el) return;
    const one = selectedCountries.size === 1 ? [...selectedCountries][0] : null;
    const item = (label, nav, current) => current
      ? `<span aria-current="page">${label}</span>`
      : `<button type="button" data-nav="${nav}">${label}</button>`;
    const parts = [item('العالم العربي', 'world', !focusEntry && !selectedCountries.size)];
    if (focusEntry) parts.push(item(`انتشار «${D.esc(focusEntry.entry_text)}»`, '', true));
    else if (region !== 'all') {
      parts.push(item(D.REGIONS[region], region, !one));
      if (one) parts.push(item(D.COUNTRIES[one][0], '', true));
    } else if (selectedCountries.size) {
      parts.push(item('دول مختارة', '', true));
    }
    el.innerHTML = parts.join('<span aria-hidden="true">‹</span>');
  }

  function paint({ found, visible, openEntry, activeSense, selectedCountries, region, focusId, toneOk }) {
    const counts = Object.fromEntries(D.RKEYS.map(k => [
      k,
      found.filter(e => e.senses.some(s => toneOk(s) && D.regionsOf(s).includes(k))).length
    ]));
    const max = Math.max(1, ...Object.values(counts));
    const litCodes = activeSense ? activeSense.countries : [];
    const focused = !!(focusId && openEntry && openEntry.id === focusId);

    $('map').querySelectorAll('.reg').forEach(g => {
      const k = g.dataset.region;
      g.style.setProperty('--d', (0.08 + 0.62 * counts[k] / max).toFixed(2));
      g.querySelectorAll('path').forEach(p => {
        const cc = p.dataset.cc;
        const picked = selectedCountries.has(cc);
        const lit = litCodes.includes(cc);
        p.classList.toggle('sel', picked && !focused);
        p.classList.toggle('lit', lit);
        p.classList.toggle('dim', !lit && (focused || (selectedCountries.size > 0 && !picked)));
      });
      g.setAttribute('aria-label', `${D.REGIONS[k]}، ${D.entryCount(counts[k])}`);
    });

    D.RKEYS.forEach(k => {
      const el = $('map').querySelector(`[data-n="${k}"]`);
      if (el) el.textContent = D.entryCount(counts[k]);
    });

    $('map').querySelectorAll('.city').forEach(g => {
      const cc = CITIES[+g.dataset.city][1];
      g.classList.toggle('lit', litCodes.includes(cc));
      g.classList.toggle('sel', selectedCountries.has(cc));
      g.classList.toggle('off', selectedCountries.size > 0 && !selectedCountries.has(cc));
    });

    camCodes = focused ? litCodes : [...selectedCountries];
    const key = [...camCodes].sort().join();
    if (key !== camKey) {
      camKey = key;
      flyTo(fitCodes(camCodes));
    } else {
      applyView(view);
    }

    renderCrumbs(region, selectedCountries, focused ? openEntry : null);

    $('regionInfo').innerHTML = region === 'all'
      ? (openEntry && activeSense
          ? `المظلّل بالكهرماني: أين يُستعمل <b>${D.esc(openEntry.entry_text)}</b> بمعنى «${D.esc(activeSense.gloss_ar)}».`
          : 'افتح مدخلاً لترى انتشار معناه على الخريطة.')
      : `<b>${selectedCountries.size === 1 ? D.COUNTRIES[[...selectedCountries][0]][0] + '، ' : ''}${D.REGIONS[region]}</b>: ${D.entryCount(visible.length)}<div class="countries">${
          D.countriesOf(region).map(c => `<button type="button" class="badge${selectedCountries.size === 1 && selectedCountries.has(c) ? '' : ' plain'}" data-country="${c}">${D.COUNTRIES[c][0]}</button>`).join('')
        }</div>`;
  }

  function miniMap(codes) {
    return `<svg class="mini" viewBox="40 0 750 370" aria-hidden="true">${
      Object.entries(SHAPES)
        .map(([c, v]) => v.rings.map(r => `<path class="${codes.includes(c) ? 'on' : ''}" d="${toPath(r)}"/>`).join(''))
        .join('')
    }</svg>`;
  }

  return { init, paint, flyTo, fitCodes, miniMap, BASE };
})();