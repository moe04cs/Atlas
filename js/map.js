/* ============ js/map.js ============
 * Handles:
 * 1. SVG projection & polygons for Regions + individual Countries + Cities
 * 2. 3-level drill-down (All -> Region -> Country -> Cities) + Breadcrumbs
 * 3. Smooth viewBox pan/zoom (flyTo) + auto-zoom when a word/sense is opened
 */
window.AtlasMap = (function () {
  'use strict';

  const D = window.AtlasData;
  const $ = id => document.getElementById(id);

  // Region polygons (lng, lat)
  const GEO = {
    maghreb: {
      label: [3, 29],
      rings: [[[-5.9,35.8],[-2.2,35.1],[3,36.8],[8.6,36.9],[11,37.1],[10.2,35.8],[11.1,35.2],[10,34],[11.5,33.2],[15.2,32.3],[19,30.3],[20.1,32],[21.5,32.8],[25,31.6],[25,22],[24,20],[16,23.5],[12,23.5],[4.2,19.1],[-4.8,25],[-8.7,27.3],[-13.2,27.7],[-9.8,29.5],[-9.3,32.5],[-6.8,34]]]
    },
    egypt: {
      label: [29.5, 26.5],
      rings: [[[25,31.6],[29,30.9],[31,31.5],[32.3,31.3],[34.2,31.3],[34.9,29.5],[34.3,27.8],[32.6,29.9],[33.8,27.2],[35.6,23.9],[36.9,22],[25,22]]]
    },
    levant: {
      label: [29, 37],
      lead: [36.5, 33.6],
      rings: [[[34.2,31.3],[35,32.8],[35.5,34],[35.9,35.5],[36.2,36.7],[38,36.9],[42.4,37.1],[41,34.4],[38.8,33.4],[39.2,32.2],[37,31.5],[38,30.5],[36,29.2],[34.9,29.5]]]
    },
    iraq: {
      label: [44, 33.4],
      rings: [[[42.4,37.1],[44.8,37.2],[46,35.8],[45.5,34],[47.7,32.4],[48.5,30],[46.5,29.1],[44.7,29.2],[40.4,31.9],[39.2,32.2],[38.8,33.4],[41,34.4]]]
    },
    gulf: {
      label: [47, 23.5],
      rings: [
        [[34.9,29.5],[36,29.2],[38,30.5],[37,31.5],[39.2,32.2],[40.4,31.9],[44.7,29.2],[46.5,29.1],[48.5,30],[48.4,28.5],[50.1,26.5],[50.8,24.8],[50.8,25.6],[51.3,26.1],[51.6,25],[52,24],[54.4,24.4],[56.1,26.1],[56.4,26.3],[56.4,24.9],[58.6,23.6],[59.8,22.5],[57.8,19],[55.3,17.3],[53.1,16.7],[52,19],[49,18.6],[45,17.4],[42.8,16.4],[39.2,21.3],[37.2,25],[34.6,28.1]],
        [[50.4,26.3],[50.65,26.25],[50.55,25.8]]
      ]
    }
  };

  // Individual country polygons for Level 1 & Level 2 drill-down
  const COUNTRY_GEO = {
    JO: { label: [36.6, 31.2], ring: [[35.0,29.5],[35.6,32.7],[39.2,32.2],[37.0,31.5],[38.0,30.5],[36.0,29.2]] },
    PS: { label: [35.1, 31.9], ring: [[34.2,31.3],[35.0,32.8],[35.6,33.2],[35.6,32.7],[35.0,29.5]] },
    LB: { label: [35.8, 33.9], ring: [[35.1,33.1],[35.5,34.0],[36.0,34.6],[36.6,34.2],[35.8,33.2]] },
    SY: { label: [38.5, 35.1], ring: [[35.9,35.5],[36.2,36.7],[38.0,36.9],[42.4,37.1],[41.0,34.4],[38.8,33.4],[39.2,32.2],[35.6,32.7],[36.6,34.2],[36.0,34.6]] },
    EG: { label: [29.8, 26.8], ring: GEO.egypt.rings[0] },
    IQ: { label: [43.8, 33.2], ring: GEO.iraq.rings[0] },
    SA: { label: [44.5, 24.0], ring: [[34.9,29.5],[36.0,29.2],[38.0,30.5],[37.0,31.5],[39.2,32.2],[40.4,31.9],[44.7,29.2],[46.5,29.1],[48.4,28.5],[50.1,26.5],[50.8,24.8],[51.6,24.0],[55.3,22.0],[52.0,19.0],[49.0,18.6],[45.0,17.4],[42.8,16.4],[39.2,21.3],[37.2,25.0],[34.6,28.1]] },
    KW: { label: [47.6, 29.3], ring: [[46.5,29.1],[48.5,30.0],[48.4,28.5],[47.5,28.5]] },
    BH: { label: [50.55, 26.1], ring: [[50.35,26.35],[50.75,26.35],[50.65,25.75],[50.35,25.75]] },
    QA: { label: [51.2, 25.3], ring: [[50.8,24.8],[50.8,25.6],[51.3,26.1],[51.6,25.0],[51.2,24.5]] },
    AE: { label: [54.2, 24.0], ring: [[51.6,24.0],[54.4,24.4],[56.1,26.1],[56.4,24.9],[55.3,22.8],[52.2,22.8]] },
    OM: { label: [56.8, 20.6], ring: [[55.3,22.8],[56.4,24.9],[58.6,23.6],[59.8,22.5],[57.8,19.0],[55.3,17.3],[53.1,16.7],[52.0,19.0],[55.3,22.0]] },
    MA: { label: [-6.5, 31.8], ring: [[-5.9,35.8],[-2.2,35.1],[-1.5,32.0],[-4.8,29.0],[-8.7,27.3],[-13.2,27.7],[-9.8,29.5],[-9.3,32.5],[-6.8,34.0]] },
    DZ: { label: [2.8, 28.5], ring: [[-2.2,35.1],[3.0,36.8],[8.6,36.9],[8.5,33.5],[9.5,30.0],[11.5,24.0],[4.2,19.1],[-4.8,25.0],[-8.7,27.3],[-4.8,29.0],[-1.5,32.0]] },
    TN: { label: [9.5, 34.4], ring: [[8.6,36.9],[11.0,37.1],[10.2,35.8],[11.1,35.2],[10.0,34.0],[11.5,33.2],[9.5,30.0],[8.5,33.5]] },
    LY: { label: [17.5, 27.0], ring: [[11.5,33.2],[15.2,32.3],[19.0,30.3],[20.1,32.0],[21.5,32.8],[25.0,31.6],[25.0,22.0],[24.0,20.0],[16.0,23.5],[12.0,23.5],[11.5,24.0],[9.5,30.0]] }
  };

  const CONTEXT = [
    [[-13.2,27.7],[-8.7,27.3],[-4.8,25],[-6,16],[-12,15],[-16.5,16],[-17,21],[-14.8,26]],
    [[25,22],[36.9,22],[38.5,18],[36,14.5],[33,11],[25,10],[22,13],[24,20]],
    [[42.8,16.4],[45,17.4],[49,18.6],[52,19],[53.1,16.7],[48.5,14],[43.5,12.7]]
  ];

  const SEAS = [
    ['البحر المتوسط', [17, 35.6]],
    ['البحر الأحمر', [37, 20.5]],
    ['الخليج العربي', [51.6, 27.6]],
    ['بحر العرب', [60, 16.5]]
  ];

  // Cities per country (shown at Country drill-down or high zoom)
  const CITIES = [
    ['عمّان', 'JO', 35.93, 31.95], ['إربد', 'JO', 35.85, 32.55], ['الزرقاء', 'JO', 36.09, 32.07], ['العقبة', 'JO', 35.01, 29.53],
    ['القدس', 'PS', 35.21, 31.77], ['غزة', 'PS', 34.47, 31.50], ['نابلس', 'PS', 35.26, 32.22],
    ['بيروت', 'LB', 35.50, 33.89], ['طرابلس', 'LB', 35.84, 34.43],
    ['دمشق', 'SY', 36.29, 33.51], ['حلب', 'SY', 37.16, 36.20], ['حمص', 'SY', 36.71, 34.73],
    ['القاهرة', 'EG', 31.24, 30.04], ['الإسكندرية', 'EG', 29.92, 31.20], ['أسوان', 'EG', 32.90, 24.09],
    ['بغداد', 'IQ', 44.37, 33.31], ['الموصل', 'IQ', 43.13, 36.34], ['البصرة', 'IQ', 47.78, 30.50],
    ['الرياض', 'SA', 46.72, 24.71], ['جدة', 'SA', 39.19, 21.49], ['الدمام', 'SA', 50.10, 26.43],
    ['الكويت', 'KW', 47.98, 29.38], ['المنامة', 'BH', 50.59, 26.23], ['الدوحة', 'QA', 51.53, 25.29],
    ['دبي', 'AE', 55.27, 25.20], ['أبوظبي', 'AE', 54.37, 24.45], ['مسقط', 'OM', 58.41, 23.59],
    ['الدار البيضاء', 'MA', -7.59, 33.57], ['مراكش', 'MA', -7.98, 31.63], ['الرباط', 'MA', -6.84, 34.02],
    ['الجزائر', 'DZ', 3.06, 36.75], ['وهران', 'DZ', -0.63, 35.70],
    ['تونس', 'TN', 10.18, 36.80], ['صفاقس', 'TN', 10.76, 34.74],
    ['طرابلس', 'LY', 13.19, 32.89], ['بنغازي', 'LY', 20.07, 32.12]
  ];

  const project = ([x, y]) => [+((x + 19) * 10).toFixed(1), +((41 - y) * 14 - 12).toFixed(1)];
  const toPath = ring => 'M' + ring.map(p => project(p).join(' ')).join('L') + 'Z';

  const BASE = { x: 0, y: 0, w: 800, h: 440 };
  const MAXK = 9;
  let view = { ...BASE };
  let frame = 0;
  let lastFocusKey = '';
  let callbacks = { onSelectRegion: () => {}, onSelectCountry: () => {}, onReset: () => {} };

  function build() {
    let grid = '';
    for (let x = -30; x <= 80; x += 5) { const [px] = project([x, 0]); grid += `M${px} -200V640`; }
    for (let y = 0; y <= 55; y += 5) { const [, py] = project([0, y]); grid += `M-400 ${py}H1200`; }

    const ctx = CONTEXT.map(r => `<path class="ctx" d="${toPath(r)}"/>`).join('');
    const regs = D.RKEYS.map(k => `<g class="reg" data-region="${k}" tabindex="0" role="button">${GEO[k].rings.map(r => `<path d="${toPath(r)}"/>`).join('')}</g>`).join('');

    const ctrys = Object.entries(COUNTRY_GEO).map(([cc, g]) => {
      const [lx, ly] = project(g.label);
      return `<g class="ctry" data-country="${cc}" data-creg="${D.COUNTRIES[cc][1]}" tabindex="0" role="button">
        <path d="${toPath(g.ring)}"/>
        <text class="ctry-label" x="${lx}" y="${ly}">${D.COUNTRIES[cc][0]}</text>
      </g>`;
    }).join('');

    const regLabels = D.RKEYS.map(k => {
      const g = GEO[k], [x, y] = project(g.label);
      const lead = g.lead ? `<path class="lead" d="M${x} ${y + 16}L${project(g.lead).join(' ')}"/>` : '';
      return `${lead}<text class="reg-label" x="${x}" y="${y}">${D.REGIONS[k]}</text><text class="reg-label" x="${x}" y="${y + 19}" data-n="${k}"></text>`;
    }).join('');

    const seas = SEAS.map(([n, at]) => {
      const [x, y] = project(at);
      return `<text class="sea-name" x="${x}" y="${y}">${n}</text>`;
    }).join('');

    const cities = CITIES.map(([name, cc, x, y], i) => {
      const [px, py] = project([x, y]);
      return `<g class="city" data-city="${i}" data-cc="${cc}" tabindex="0" role="button" aria-label="${name}، ${D.COUNTRIES[cc][0]}" transform="translate(${px} ${py})">
        <circle class="hit"/><circle class="dot"/><text y="0">${name}</text>
      </g>`;
    }).join('');

    $('map').innerHTML = `<path class="grid" d="${grid}"/>` + ctx + regs + ctrys + seas + regLabels + cities;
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
    svg.classList.toggle('zoomed', k > 1.02);
    $('zOut').disabled = $('zReset').disabled = k <= 1.02;
    $('zIn').disabled = k >= MAXK - 0.01;

    const size = (el, n) => {
      el.style.fontSize = n * u + 'px';
      el.style.strokeWidth = el.classList.contains('sea-name') ? 0 : (3.2 * u) + 'px';
    };

    const showRegionLabels = k < 1.9;
    svg.querySelectorAll('.reg-label').forEach(t => {
      t.style.display = showRegionLabels ? '' : 'none';
      size(t, t.dataset.n ? 11.5 : 14);
      if (t.dataset.n) t.setAttribute('dy', (18 * u - 19) + '');
    });
    svg.querySelectorAll('.lead').forEach(l => l.style.display = showRegionLabels ? '' : 'none');
    svg.querySelectorAll('.ctry-label').forEach(t => size(t, 13));
    svg.querySelectorAll('.sea-name').forEach(t => { size(t, 11); t.style.display = px < 500 && k < 1.5 ? 'none' : ''; });

    svg.querySelectorAll('.city').forEach((g, i) => {
      const dot = g.querySelector('.dot');
      const hit = g.querySelector('.hit');
      const t = g.querySelector('text');
      dot.setAttribute('r', (k < 2 ? 3 : 4.2) * u);
      hit.setAttribute('r', (k < 2 ? 7 : 11) * u);
      size(t, 11.5);
      t.setAttribute('y', (-9 * u) + '');
      t.style.display = k >= 2.1 || g.classList.contains('force-show') ? '' : 'none';
    });
    svg.querySelectorAll('.ctry-label').forEach(t => {
      size(t, 12.5);
      t.style.display = k >= 1.5 ? '' : 'none';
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
      const p = Math.min(1, (now - t0) / 420);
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

  function fitPoints(pts, pad = 1.35) {
    if (!pts.length) return { ...BASE };
    const xs = pts.map(p => p[0]);
    const ys = pts.map(p => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const w = Math.max((maxX - minX) * pad, (maxY - minY) * pad * BASE.w / BASE.h, BASE.w / 6);
    const h = w * BASE.h / BASE.w;
    return { w, h, x: (maxX + minX - w) / 2, y: (maxY + minY - h) / 2 };
  }

  function fitCountries(codes) {
    const valid = codes.filter(c => COUNTRY_GEO[c]);
    if (!valid.length) return { ...BASE };
    const pts = valid.flatMap(c => COUNTRY_GEO[c].ring.map(project));
    return fitPoints(pts, valid.length === 1 ? 1.65 : 1.35);
  }

  function fitRegions(keys) {
    if (!keys.length) return { ...BASE };
    const pts = keys.flatMap(k => GEO[k].rings.flat().map(project));
    return fitPoints(pts, 1.3);
  }

  /* ---- Hover Tooltip ---- */
  function showTip(el, state) {
    let title = '', sub = '', codes = [];
    if (el.dataset.city != null) {
      const [name, cc] = CITIES[+el.dataset.city];
      title = name; sub = D.COUNTRIES[cc][0]; codes = [cc];
    } else if (el.dataset.country) {
      const cc = el.dataset.country;
      title = D.COUNTRIES[cc][0]; sub = D.REGIONS[D.COUNTRIES[cc][1]]; codes = [cc];
    } else if (el.dataset.region) {
      title = D.REGIONS[el.dataset.region]; codes = D.countriesOf(el.dataset.region);
    }
    const words = D.ENTRIES.filter(e => e.senses.some(s => s.countries.some(c => codes.includes(c)))).map(e => e.entry_text);
    const tip = $('tip');
    tip.innerHTML = `<b>${title}</b>${sub ? `<span>${sub}</span>` : ''}<span>${words.length ? D.entryCount(words.length) + ': ' + words.slice(0, 5).join('، ') : 'لا مداخل بعد'}</span>`;
    tip.hidden = false;
  }

  function moveTip(x, y) {
    const tip = $('tip'), box = tip.parentNode.getBoundingClientRect();
    tip.style.left = Math.max(4, Math.min(box.width - tip.offsetWidth - 4, x - box.left - tip.offsetWidth / 2)) + 'px';
    const above = y - box.top - tip.offsetHeight - 14;
    tip.style.top = (above < 0 ? y - box.top + 18 : above) + 'px';
  }

  function hideTip() { $('tip').hidden = true; }

  function init(cbs) {
    callbacks = { ...callbacks, ...cbs };
    build();
    const svg = $('map');
    const pointers = new Map();
    let moved = false, start = null;
    const rel = (x, y) => { const r = svg.getBoundingClientRect(); return [(x - r.left) / r.width, (y - r.top) / r.height]; };

    svg.addEventListener('pointerdown', ev => {
      cancelAnimationFrame(frame);
      pointers.set(ev.pointerId, [ev.clientX, ev.clientY]);
      if (pointers.size === 1) { moved = false; start = [ev.clientX, ev.clientY]; }
    });

    svg.addEventListener('pointermove', ev => {
      const old = pointers.get(ev.pointerId);
      if (!old) {
        const t = ev.target.closest('[data-city],[data-country],[data-region]');
        if (t && ev.pointerType === 'mouse') { showTip(t); moveTip(ev.clientX, ev.clientY); }
        else hideTip();
        return;
      }
      pointers.set(ev.pointerId, [ev.clientX, ev.clientY]);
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
      const city = ev.target.closest('[data-city]');
      if (city) return callbacks.onSelectCountry(CITIES[+city.dataset.city][1]);
      const ctry = ev.target.closest('[data-country]');
      if (ctry) return callbacks.onSelectCountry(ctry.dataset.country);
      const reg = ev.target.closest('[data-region]');
      if (reg) return callbacks.onSelectRegion(reg.dataset.region);
    });

    svg.addEventListener('dblclick', ev => { const [fx, fy] = rel(ev.clientX, ev.clientY); flyTo(zoomed(2, fx, fy)); });
    svg.addEventListener('wheel', ev => {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      const [fx, fy] = rel(ev.clientX, ev.clientY);
      applyView(zoomed(Math.exp(-ev.deltaY * 0.01), fx, fy));
    }, { passive: false });

    $('zIn').addEventListener('click', () => flyTo(zoomed(1.7)));
    $('zOut').addEventListener('click', () => flyTo(zoomed(1 / 1.7)));
    $('zReset').addEventListener('click', () => callbacks.onReset());
    new ResizeObserver(() => applyView(view)).observe(svg);
    applyView(BASE);
  }

  function renderCrumbs(drillRegion, drillCountry) {
    const parts = [`<button type="button" data-crumb="all">العالم العربي</button>`];
    if (drillRegion) {
      parts.push('<span class="sep">←</span>');
      parts.push(drillCountry
        ? `<button type="button" data-crumb="region" data-val="${drillRegion}">${D.REGIONS[drillRegion]}</button>`
        : `<span class="cur">${D.REGIONS[drillRegion]}</span>`);
    }
    if (drillCountry) {
      parts.push('<span class="sep">←</span>');
      parts.push(`<span class="cur">${D.COUNTRIES[drillCountry][0]}</span>`);
    }
    $('mapCrumbs').innerHTML = parts.join('');
  }

  function paint({ found, visible, openEntry, activeSense, selectedCountries, drillRegion, drillCountry, autoZoom }) {
    const counts = Object.fromEntries(D.RKEYS.map(k => [k, found.filter(e => D.entryRegions(e).includes(k)).length]));
    const max = Math.max(1, ...Object.values(counts));
    const litCodes = activeSense ? activeSense.countries : [];
    const litRegions = activeSense ? D.regionsOf(activeSense) : [];

// 1. Regions layer (only light up macro-region if no specific countries are lit)
    $('map').querySelectorAll('.reg').forEach(g => {
      const k = g.dataset.region;
      g.style.setProperty('--d', (0.08 + 0.62 * counts[k] / max).toFixed(2));
      const picked = drillRegion === k || [...selectedCountries].some(c => D.COUNTRIES[c][1] === k);
      g.classList.toggle('sel', picked);
      g.classList.toggle('lit', false);
      g.classList.toggle('dim', (!!drillRegion && drillRegion !== k) || (!drillRegion && litCodes.length > 0 && !litRegions.includes(k)));
    });
    D.RKEYS.forEach(k => {
      const el = $('map').querySelector(`[data-n="${k}"]`);
      if (el) el.textContent = D.entryCount(counts[k]);
    });

    // 2. Countries layer — always visible so borders show; highlight selected or lit countries
    $('map').querySelectorAll('.ctry').forEach(g => {
      const cc = g.dataset.country;
      const isLit = litCodes.includes(cc);
      g.hidden = false;
      g.classList.toggle('sel', drillCountry === cc || selectedCountries.has(cc));
      g.classList.toggle('lit', isLit);
    });

    // 3. Cities layer — highlight & show city names for both drilled and lit countries
    $('map').querySelectorAll('.city').forEach(g => {
      const cc = g.dataset.cc;
      const isLit = litCodes.includes(cc);
      g.classList.toggle('lit', isLit);
      g.classList.toggle('sel', selectedCountries.has(cc));
      g.classList.toggle('force-show', drillCountry === cc || isLit);
      g.classList.toggle('off', (drillCountry && drillCountry !== cc) || (selectedCountries.size > 0 && !selectedCountries.has(cc)));
    });

    // 4. Breadcrumbs & Region Info box
    renderCrumbs(drillRegion, drillCountry);
    if (drillRegion) {
      const regionCountries = D.countriesOf(drillRegion);
      $('regionInfo').innerHTML = `<b>${drillCountry ? D.COUNTRIES[drillCountry][0] + ' — ' : ''}${D.REGIONS[drillRegion]}</b>: ${D.entryCount(visible.length)}
        <div class="countries">${regionCountries.map(cc => `<button type="button" class="c-pill" data-pick-country="${cc}" aria-pressed="${drillCountry === cc}">${D.COUNTRIES[cc][0]}</button>`).join('')}</div>`;
    } else {
      $('regionInfo').innerHTML = openEntry
        ? `المظلّل بالكهرماني: انتشار <b>${D.esc(openEntry.entry_text)}</b> بمعنى «${D.esc(activeSense.gloss_ar)}».`
        : 'انقر على أي إقليم على الخريطة أو افتح مدخلاً لرؤية انتشاره الجغرافي.';
    }

    // 5. Auto-zoom camera
    let focusKey = 'base';
    let target = BASE;
    if (drillCountry) {
      focusKey = 'c:' + drillCountry;
      target = fitCountries([drillCountry]);
    } else if (drillRegion) {
      focusKey = 'r:' + drillRegion;
      target = fitRegions([drillRegion]);
    } else if (autoZoom && litCodes.length) {
      focusKey = 'w:' + openEntry.id + ':' + litCodes.join(',');
      target = fitCountries(litCodes);
    }

    if (focusKey !== lastFocusKey) {
      lastFocusKey = focusKey;
      flyTo(target);
    } else {
      applyView(view);
    }
  }


  function miniMap(codes) {
    return `<svg class="mini" viewBox="40 0 750 370" aria-hidden="true">${
      Object.entries(COUNTRY_GEO)
        .map(([c, g]) => `<path class="${codes.includes(c) ? 'on' : ''}" d="${toPath(g.ring)}"/>`)
        .join('')
    }</svg>`;
  }

  return { init, paint, flyTo, fitCountries, miniMap, BASE };
})();