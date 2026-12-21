/* ============ js/app.js ============
 * Application controller:
 * - Owns central state (search, filters, drill-down, open entry, Spotlight, Explore)
 * - Coordinates AtlasData, AtlasMap, and AtlasUI
 * - Handles all user events, forms, theme toggle, and Render API startup fetch
 */
(function () {
  'use strict';

  const D = window.AtlasData;
  const M = window.AtlasMap;
  const U = window.AtlasUI;
  const $ = id => document.getElementById(id);

  /* ============ STATE ============ */
  const state = {
    q: '',
    countries: new Set(),
    tones: new Set(),
    drillRegion: null,
    drillCountry: null,
    open: 'hassa',
    autoZoom: false,
    sense: {},
    suggestions: {},
    spotOpen: false,
    spotActive: null
  };

  const hero = { slide: 0, m: 0, r: 0, p: 0, playing: !matchMedia('(prefers-reduced-motion: reduce)').matches };
  const explore = {
    tab: 'compare',
    regA: 'levant',
    regB: 'maghreb',
    compareOrder: D.MEANINGS.map((_, i) => i),
    quizRegion: 'all',
    quizStarted: false,
    quiz: null
  };

  /* ============ DERIVED HELPERS ============ */
  const toneOk = s => !state.tones.size || state.tones.has(s.tone);
  const senseOk = s => toneOk(s) && (!state.countries.size || s.countries.some(c => state.countries.has(c)));
  const matches = () => D.ENTRIES.map(e => ({ e, r: D.rank(e, state.q) })).filter(x => x.r >= 0).sort((a, b) => a.r - b.r).map(x => x.e);
  const visible = () => matches().filter(e => e.senses.some(senseOk));
  const senseIndex = e => (state.sense[e.id] != null ? state.sense[e.id] : Math.max(0, e.senses.findIndex(senseOk)));

  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }

  /* ============ MASTER RENDER ============ */
  function render() {
    const found = matches();
    const vis = visible();
    const openEntry = vis.find(e => e.id === state.open) || null;
    const activeSense = openEntry ? openEntry.senses[senseIndex(openEntry)] : null;

    U.renderFilters(state, found, vis, toneOk);
    U.renderList(state, vis, senseIndex, senseOk);
    M.paint({
      found,
      visible: vis,
      openEntry,
      activeSense,
      selectedCountries: state.countries,
      drillRegion: state.drillRegion,
      drillCountry: state.drillCountry,
      autoZoom: state.autoZoom
    });
  }

  /* ============ MAP DRILL-DOWN ACTIONS ============ */
  function selectRegion(r) {
    state.drillRegion = r;
    state.drillCountry = null;
    state.countries = new Set(D.countriesOf(r));
    state.autoZoom = false;
    state.sense = {};
    const vis = visible();
    state.open = vis[0] ? vis[0].id : null;
    render();
  }

  function selectCountry(cc) {
    if (!D.COUNTRIES[cc]) return;
    state.drillRegion = D.COUNTRIES[cc][1];
    state.drillCountry = cc;
    state.countries = new Set([cc]);
    state.autoZoom = false;
    state.sense = {};
    const vis = visible();
    state.open = vis[0] ? vis[0].id : null;
    render();
  }

  function resetMapAndFilters() {
    state.drillRegion = null;
    state.drillCountry = null;
    state.countries.clear();
    state.tones.clear();
    state.autoZoom = false;
    render();
  }

  function goToEntry(id, senseIdx) {
    closeSpotlight();
    state.q = '';
    if ($('q')) $('q').value = '';
    if ($('clearQ')) $('clearQ').hidden = true;
    state.drillRegion = null;
    state.drillCountry = null;
    state.countries.clear();
    state.tones.clear();
    state.open = id;
    state.autoZoom = true;
    state.sense = {};
    if (senseIdx != null) state.sense[id] = +senseIdx;
    render();
    const card = $('c-' + id);
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ============ SPOTLIGHT SEARCH ============ */
  function openSpotlight() {
    state.spotOpen = true;
    if (!$('spotlight')) return;
    $('spotlight').hidden = false;
    document.body.classList.add('spot-open');
    const items = matches();
    if (!items.some(e => e.id === state.spotActive)) state.spotActive = items[0] ? items[0].id : null;
    U.renderSpotlight(items, state.spotActive, state.q);
  }

  function closeSpotlight() {
    state.spotOpen = false;
    if ($('spotlight')) $('spotlight').hidden = true;
    document.body.classList.remove('spot-open');
  }

  /* ============ QUIZ GENERATOR ============ */
function nextQuizQuestion() {
    const allWithSenses = D.ENTRIES.filter(e => e.senses.length > 0);
    const filtered = explore.quizRegion === 'all'
      ? allWithSenses
      : allWithSenses.filter(e => D.entryRegions(e).includes(explore.quizRegion));
    const pool = filtered.length ? filtered : allWithSenses;

    const pick = pool[Math.floor(Math.random() * pool.length)];
    const sense = pick.senses.find(s => explore.quizRegion === 'all' || D.regionsOf(s).includes(explore.quizRegion)) || pick.senses[0];
    const reg = explore.quizRegion === 'all' ? (D.regionsOf(sense)[0] || 'levant') : explore.quizRegion;
    const wrong = allWithSenses.filter(e => e.id !== pick.id).sort(() => Math.random() - 0.5).slice(0, 3).map(e => e.senses[0].gloss_ar);
    const options = [sense.gloss_ar, ...wrong].sort(() => Math.random() - 0.5);

    explore.quiz = {
      word: pick.entry_text,
      region: reg,
      options,
      correct: options.indexOf(sense.gloss_ar),
      picked: null,
      score: explore.quiz ? explore.quiz.score : 0,
      total: explore.quiz ? explore.quiz.total : 0
    };
  }

  /* ============ MODALS (NEW WORD + EDIT) ============ */
  function openNewWordModal() {
    closeSpotlight();
    $('newWordForm').reset();
    $('nwErr').hidden = true;
    $('nwCountry').innerHTML = Object.entries(D.COUNTRIES).map(([c, [n]]) => `<option value="${c}">${n}</option>`).join('');
    $('nwTone').innerHTML = D.TONES.map(t => `<option value="${t}">${t}</option>`).join('');
    if ($('q') && $('q').value.trim()) $('nwWord').value = $('q').value.trim();
    $('suggestNew').showModal();
  }

  let sugFor = null;
  function syncSugType() {
    const ex = $('sType').value === 'example';
    $('msaField').hidden = $('enField').hidden = !ex;
    $('sTextLabel').textContent = ex ? 'الجملة بالعامية' : 'صِف التصحيح';
  }

  function openSuggestModal(id) {
    const e = D.ENTRIES.find(x => x.id === id);
    if (!e) return;
    sugFor = { id, sense: senseIndex(e) };
    $('sugForm').reset();
    $('sErr').hidden = true;
    $('sugTitle').textContent = `مساهمة في «${e.entry_text}»`;
    const own = e.senses[sugFor.sense].countries[0] || 'JO';
    $('sCountry').innerHTML = Object.entries(D.COUNTRIES).map(([c, [n]]) => `<option value="${c}"${c === own ? ' selected' : ''}>${n}</option>`).join('');
    syncSugType();
    $('suggest').showModal();
  }

  /* ============ HERO ROTATION ============ */
  let heroTimer;
  function showSlide(n) {
    hero.slide = n;
    $('hero').querySelectorAll('.h-slide').forEach((el, i) => el.classList.toggle('on', i === n));
    $('hero').querySelectorAll('[data-slide]').forEach((el, i) => el.setAttribute('aria-pressed', i === n));
  }

  function setPlaying(on) {
    hero.playing = on;
    clearInterval(heroTimer);
    $('hPlay').textContent = on ? 'إيقاف التبديل التلقائي' : 'تشغيل التبديل التلقائي';
    if (on) {
      heroTimer = setInterval(() => {
        if (!document.hidden && !state.spotOpen) showSlide(1 - hero.slide);
      }, 8000);
    }
  }

  /* ============ EVENT WIRING ============ */
  // Search & Spotlight (safe guards when using Command Palette instead)
  if ($('q')) {
    $('q').addEventListener('focus', openSpotlight);
    $('q').addEventListener('input', () => {
      state.q = D.norm($('q').value);
      if ($('clearQ')) $('clearQ').hidden = !$('q').value;
      openSpotlight();
      render();
    });
  }
  if ($('clearQ')) {
    $('clearQ').addEventListener('click', () => {
      if ($('q')) $('q').value = '';
      state.q = '';
      $('clearQ').hidden = true;
      render();
      if (state.spotOpen) openSpotlight();
    });
  }
  if ($('spotBackdrop')) $('spotBackdrop').addEventListener('click', closeSpotlight);
  if ($('spotClose')) $('spotClose').addEventListener('click', closeSpotlight);
  if ($('spotList')) {
    $('spotList').addEventListener('mouseover', ev => {
      const item = ev.target.closest('[data-spot-id]');
      if (!item || item.dataset.spotId === state.spotActive) return;
      state.spotActive = item.dataset.spotId;
      U.renderSpotlight(matches(), state.spotActive, state.q);
    });
  }
  if ($('spotlight')) {
    $('spotlight').addEventListener('click', ev => {
      const pick = ev.target.closest('[data-spot-id],[data-spot-open]');
      if (pick) return goToEntry(pick.dataset.spotId || pick.dataset.spotOpen);
      if (ev.target.closest('[data-open-new]')) openNewWordModal();
    });
  }

  // Global delegated clicks
  document.addEventListener('click', ev => {
    const insideSearch = ev.composedPath().some(n => n.id === 'searchwrap');
    if (!insideSearch) { $('filters').hidden = true; $('filterBtn').setAttribute('aria-expanded', 'false'); }

    const t = ev.target.closest('[data-toggle],[data-sense],[data-suggest],[data-goto],[data-reset],[data-close],[data-crumb],[data-pick-country],[data-open-new],[data-etab],[data-quiz-pick],[data-quiz-next],[data-ft],[data-fc],[data-fr],[data-fx],[data-fd]');
    if (!t) return;
    const d = t.dataset;

    if (d.toggle) {
      state.open = state.open === d.toggle ? null : d.toggle;
      state.autoZoom = !!state.open;
      state.drillRegion = null;
      state.drillCountry = null;
      render();
    } else if (d.sense != null) {
      state.sense[d.id] = +d.sense;
      state.autoZoom = true;
      render();
    } else if (d.suggest) openSuggestModal(d.suggest);
    else if (d.goto) { if ($('explore').open) $('explore').close(); goToEntry(d.goto, d.gotoSense); }
    else if (t.hasAttribute('data-reset')) { if ($('q')) $('q').value = ''; state.q = ''; if ($('clearQ')) $('clearQ').hidden = true; resetMapAndFilters(); }
    else if (t.hasAttribute('data-close')) t.closest('dialog').close();
    else if (d.crumb === 'all') resetMapAndFilters();
    else if (d.crumb === 'region') selectRegion(d.val);
    else if (d.pickCountry) selectCountry(d.pickCountry);
    else if (t.hasAttribute('data-open-new')) openNewWordModal();
    else if (d.etab) { explore.tab = d.etab; if (d.etab === 'quiz' && !explore.quiz) nextQuizQuestion(); U.renderExplore(explore); }
    else if (d.quizPick != null) {
      const idx = +d.quizPick;
      explore.quiz.picked = idx;
      explore.quiz.total++;
      if (idx === explore.quiz.correct) explore.quiz.score++;
      U.renderExplore(explore);
    } else if (t.hasAttribute('data-quiz-next')) { nextQuizQuestion(); U.renderExplore(explore); }
    else if (d.ft) { state.tones.has(d.ft) ? state.tones.delete(d.ft) : state.tones.add(d.ft); render(); }
    else if (d.fc) { state.countries.has(d.fc) ? state.countries.delete(d.fc) : state.countries.add(d.fc); render(); }
    else if (d.fr) {
      const all = D.countriesOf(d.fr), has = all.every(c => state.countries.has(c));
      all.forEach(c => (has ? state.countries.delete(c) : state.countries.add(c)));
      render();
    } else if (t.hasAttribute('data-fx')) resetMapAndFilters();
    else if (t.hasAttribute('data-fd')) { $('filters').hidden = true; $('filterBtn').setAttribute('aria-expanded', 'false'); $('split').scrollIntoView({ behavior: 'smooth' }); }
    else if (t.hasAttribute('data-cmp-shuffle')) { explore.compareOrder.sort(() => Math.random() - 0.5); U.renderExplore(explore); }
    else if (d.quizReg) { explore.quizRegion = d.quizReg; U.renderExplore(explore); }
    else if (t.hasAttribute('data-quiz-start')) { explore.quiz = null; explore.quizStarted = true; nextQuizQuestion(); U.renderExplore(explore); }
    else if (t.hasAttribute('data-quiz-change')) { explore.quizStarted = false; U.renderExplore(explore); }
  });

  // Hero clicks
  $('hero').addEventListener('click', ev => {
    const t = ev.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (t.id === 'hPlay') return setPlaying(!hero.playing);
    setPlaying(false);
    if (d.slide != null) showSlide(+d.slide);
    else if (d.hm != null) { hero.m = +d.hm; U.renderHero(hero); }
    else if (d.hr != null) { hero.r = +d.hr; U.renderHero(hero); }
    else if (d.hp != null) { hero.p = +d.hp; U.renderHero(hero); }
    else if (d.show) { selectRegion(d.show); $('split').scrollIntoView({ behavior: 'smooth' }); }
  });

  // Filter toggle & Header buttons
  $('filterBtn').addEventListener('click', () => {
    closeSpotlight();
    const open = $('filters').hidden;
    $('filters').hidden = !open;
    $('filterBtn').setAttribute('aria-expanded', open);
  });
  $('openNewWord').addEventListener('click', openNewWordModal);
  $('openExplore').addEventListener('click', () => {
    if (!explore.quiz) nextQuizQuestion();
    U.renderExplore(explore);
    $('explore').showModal();
  });
  $('exploreBody').addEventListener('change', ev => {
    if (ev.target.id === 'cmpA') { explore.regA = ev.target.value; U.renderExplore(explore); }
    if (ev.target.id === 'cmpB') { explore.regB = ev.target.value; U.renderExplore(explore); }
  });

  // Forms
  $('newWordForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const word = $('nwWord').value.trim();
    const gloss_ar = $('nwGlossAr').value.trim();
    const example = $('nwExample').value.trim();
    const msa = $('nwMsa').value.trim();
    if (!word || !gloss_ar || !example || !msa) {
      $('nwErr').textContent = 'يرجى تعبئة الكلمة والمعنى والمثال وترجمته للفصحى.';
      $('nwErr').hidden = false;
      return;
    }
    const created = await D.submitNewEntry({
      entry_text: word,
      country: $('nwCountry').value,
      tone: $('nwTone').value,
      gloss_ar,
      gloss_en: $('nwGlossEn').value.trim(),
      example,
      msa
    });
    $('suggestNew').close();
    goToEntry(created.id, 0);
    toast('تم إرسال الكلمة بنجاح — ظهرت قيد المراجعة');
  });

  $('sType').addEventListener('change', syncSugType);
  $('sugForm').addEventListener('submit', ev => {
    ev.preventDefault();
    const ex = $('sType').value === 'example';
    const text = $('sText').value.trim();
    const msa = $('sMsa').value.trim();
    if (!text || (ex && !msa)) {
      $('sErr').textContent = ex ? 'اكتب الجملة بالعامية ومقابلها بالفصحى.' : 'اكتب وصف التصحيح.';
      $('sErr').hidden = false;
      return;
    }
    (state.suggestions[sugFor.id] = state.suggestions[sugFor.id] || []).push({
      kind: ex ? 'مثال' : 'تصحيح',
      country: $('sCountry').value,
      text,
      msa: ex ? msa : ''
    });
    $('suggest').close();
    render();
    toast('أُضيف الاقتراح إلى البطاقة');
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', ev => {
    if (ev.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(ev.target.tagName) && !document.querySelector('dialog[open]')) {
      ev.preventDefault();
      if ($('palette') && $('pq')) openPalette(); else if ($('q')) $('q').focus();
    } else if (ev.key === 'Escape' && state.spotOpen) {
      closeSpotlight();
      if ($('q')) $('q').blur();
    }
  });

  /* ============ THEME TOGGLE ============ */
  const root = document.documentElement;
  const ICON = {
    sun: '<svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/></svg>',
    moon: '<svg class="icon" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/></svg>'
  };
  function paintTheme() {
    const light = root.dataset.theme === 'light';
    $('theme').innerHTML = light ? ICON.moon : ICON.sun;
    $('theme').title = light ? 'الوضع الداكن' : 'الوضع الفاتح';
  }
  $('theme').addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    try { localStorage.setItem('atlas-theme', root.dataset.theme); } catch (e) {}
    paintTheme();
  });
  try { const saved = localStorage.getItem('atlas-theme'); if (saved) root.dataset.theme = saved; } catch (e) {}


  /* ============ COMMAND PALETTE SEARCH ============ */
  let pHits = [], pSel = 0;

  function hitSense(e) {
    const q = D.norm($('pq') ? $('pq').value : '');
    if (q) {
      const i = e.senses.findIndex(s =>
        [s.gloss_ar, s.gloss_en, ...(s.examples || []).flatMap(x => [x.dialect, x.msa_translation, x.en])]
          .some(t => t && D.norm(t).includes(q))
      );
      if (i >= 0) return i;
    }
    return 0;
  }

  function renderPalette() {
    if (!$('pq') || !$('pList')) return;
    const q = D.norm($('pq').value);
    pHits = D.ENTRIES
      .map(e => ({ e, r: D.rank(e, q) }))
      .filter(x => x.r >= 0)
      .sort((a, b) => a.r - b.r)
      .slice(0, 50)
      .map(x => x.e);
    pSel = 0;
    $('pList').innerHTML = pHits.length
      ? pHits.map((e, i) => `<li><button type="button" data-i="${i}"><strong>${D.hl(e.entry_text, q)}</strong><span>${D.hl(e.senses[0].gloss_ar, q)}<br>${D.entryRegions(e).map(r => D.REGIONS[r]).join('، ')}</span></button></li>`).join('')
      : `<li class="hint">لا نتائج. جرّب «عافية» أو <span class="ltr">now</span>.</li>`;
    previewPalette(0);
  }

  function previewPalette(i) {
    if (!$('pList') || !$('pCard')) return;
    pSel = i;
    $('pList').querySelectorAll('button').forEach((b, n) => b.setAttribute('aria-current', n === i));
    const e = pHits[i];
    if (!e) { $('pCard').innerHTML = ''; return; }
    if ($('pCard').dataset.id === e.id && $('pCard').firstChild) return;
    $('pCard').dataset.id = e.id;
    const codes = [...new Set(e.senses.flatMap(s => s.countries || []))];
    $('pCard').innerHTML = `<article class="win">
      <header><strong>${D.esc(e.entry_text)}</strong><span>${D.entryRegions(e).map(r => `<span class="badge">${D.REGIONS[r]}</span>`).join(' ')}</span></header>
      <div class="in">
        ${M.miniMap ? M.miniMap(codes) : ''}
        ${e.senses.map(s => `<div class="sn"><b>${D.esc(s.gloss_ar)}</b> <span class="badge plain">${D.esc(s.tone || '')}</span>${s.examples && s.examples[0] ? `<p>«${D.esc(s.examples[0].dialect)}»</p><p><span class="ltr">${D.esc(s.examples[0].en || '')}</span></p>` : ''}</div>`).join('')}
        <button type="button" class="btn primary" data-i="${i}">افتح في الأطلس</button>
      </div>
    </article>`;
  }

  function openPalette() {
    if (!$('palette') || !$('pq')) return;
    $('pq').value = '';
    if ($('pCard')) $('pCard').dataset.id = '';
    renderPalette();
    $('palette').showModal();
    $('pq').focus();
  }

  function choosePalette(i) {
    const e = pHits[i];
    if (!e) return;
    const s = hitSense(e);
    $('palette').close();
    goToEntry(e.id, s);
  }

  if ($('openSearch') && $('palette') && $('pq')) {
    $('openSearch').addEventListener('click', openPalette);
    $('pq').addEventListener('input', () => {
      if ($('pCard')) $('pCard').dataset.id = '';
      renderPalette();
    });
    $('pq').addEventListener('keydown', ev => {
      if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && pHits.length) {
        ev.preventDefault();
        previewPalette((pSel + (ev.key === 'ArrowDown' ? 1 : -1) + pHits.length) % pHits.length);
        if ($('pList').children[pSel]) $('pList').children[pSel].scrollIntoView({ block: 'nearest' });
      }
      if (ev.key === 'Enter') {
        ev.preventDefault();
        choosePalette(pSel);
      }
    });
    ['pointerover', 'focusin'].forEach(type =>
      $('pList').addEventListener(type, ev => {
        const b = ev.target.closest('[data-i]');
        if (b) previewPalette(+b.dataset.i);
      })
    );
    $('palette').addEventListener('click', ev => {
      const b = ev.target.closest('[data-i]');
      if (b) choosePalette(+b.dataset.i);
      else if (ev.target === $('palette')) $('palette').close();
    });
  }

  /* ============ STARTUP ============ */
  paintTheme();
  M.init({ onSelectRegion: selectRegion, onSelectCountry: selectCountry, onReset: resetMapAndFilters });
  U.renderHero(hero);
  setPlaying(hero.playing);
  U.renderWod();
  render();

  // Fetch live data from Render API in background and re-render when ready
  D.loadFromApi().then(loaded => {
    if (loaded) {
      U.renderWod();
      render();
      toast('تم تحميل البيانات الحية من الخادم');
    }
  });
})();