/* ============ js/app.js ============
 * Application controller:
 * - Owns central state (filters, map drill-down, open entry, focus, Command Palette, Explore/Compare/Quiz)
 * - Coordinates AtlasData, AtlasMap, and AtlasUI
 * - Handles all user events, keyboard shortcuts, forms, theme toggle, AI helpers, and Render API startup fetch
 */
(function () {
  'use strict';

  const D = window.AtlasData;
  const A = window.AtlasAuth;
  const M = window.AtlasMap;
  const U = window.AtlasUI;
  const $ = id => document.getElementById(id);

  /* ============ STATE ============ */
  const state = {
    q: '',
    countries: new Set(),
    tones: new Set(),
    open: 'hassa',
    limit: 100,
    focus: null,
    sense: {},
    suggestions: {},
    get region() {
      const r = new Set([...this.countries].map(c => D.COUNTRIES[c] && D.COUNTRIES[c][1]).filter(Boolean));
      return r.size === 1 ? [...r][0] : 'all';
    }
  };

  const hero = { slide: 0, m: 0, r: 0, p: 0, playing: !matchMedia('(prefers-reduced-motion: reduce)').matches };
  const explore = {
    tab: 'compare',
    regA: 'levant',
    regB: 'maghreb',
    compareSeed: 0,
    compareOrder: (D.MEANINGS || []).map((_, i) => i),
    quizStarted: false,
    quizRegion: 'all',
    quiz: { word: '', region: 'levant', options: [], correct: 0, picked: null, score: 0, total: 0 }
  };

  /* ============ DERIVED HELPERS ============ */
  const toneOk = s => !state.tones.size || state.tones.has(s.tone);
  const senseOk = s => toneOk(s) && (!state.countries.size || (s.countries || []).some(c => state.countries.has(c)));
  const matches = () => D.ENTRIES.map(e => ({ e, r: D.rank(e, state.q) })).filter(x => x.r >= 0).sort((a, b) => a.r - b.r).map(x => x.e);
  const visible = () => matches().filter(e => (e.senses || []).some(senseOk));
  const senseIndex = e => {
    const senses = e.senses || [];
    if (!senses.length) return 0;
    return state.sense[e.id] != null ? state.sense[e.id] : Math.max(0, senses.findIndex(senseOk));
  };

  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    if (!t) return;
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
    const activeSense = openEntry && openEntry.senses ? openEntry.senses[senseIndex(openEntry)] : null;

    U.renderFilters(state, found, vis, toneOk);
    U.renderList(state, vis, senseIndex, senseOk);
    if (M && M.paint) {
      M.paint({
        found,
        visible: vis,
        openEntry,
        activeSense,
        selectedCountries: state.countries,
        region: state.region,
        focusId: state.focus,
        toneOk
      });
    }
  }

  /* ============ MAP NAVIGATION & FILTERS ============ */
  function applyFilters() {
    state.sense = {};
    state.focus = null;
    state.limit = 100;
    const vis = visible();
    if (!vis.some(e => e.id === state.open)) state.open = vis[0] ? vis[0].id : null;
    render();
  }

  function navigate(codes) {
    state.countries = new Set(codes);
    applyFilters();
  }

  function mapPick(region, cc) {
    const inside = !state.focus && state.countries.size && state.region === region;
    navigate(cc && inside ? [cc] : D.countriesOf(region));
  }

  function resetAll() {
    state.q = '';
    state.tones.clear();
    state.limit = 100;
    navigate([]);
  }

  function goToEntry(id, senseIdx) {
    state.q = '';
    state.countries.clear();
    state.tones.clear();
    state.open = state.focus = id;
    state.sense = {};
    if (senseIdx != null) state.sense[id] = +senseIdx;
    render();
    const card = $('c-' + id);
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ============ QUIZ ENGINE ============ */
  function nextQuizQuestion() {
    const pool = D.ENTRIES.filter(e => {
      const s = e.senses && e.senses[0];
      if (!s || !s.gloss_ar || s.gloss_ar === '—') return false;
      const regs = D.entryRegions(e);
      if (!regs.length) return false;
      return explore.quizRegion === 'all' || regs.includes(explore.quizRegion);
    });
    if (pool.length < 4) {
      toast('لا توجد كلمات كافية لهذا الاختبار بعد');
      return;
    }
    const target = pool[Math.floor(Math.random() * pool.length)];
    const correctGloss = target.senses[0].gloss_ar;
    const distractors = [];
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    for (const item of shuffled) {
      const g = item.senses[0].gloss_ar;
      if (g !== correctGloss && !distractors.includes(g)) distractors.push(g);
      if (distractors.length === 3) break;
    }
    const options = [correctGloss, ...distractors].sort(() => Math.random() - 0.5);
    const regs = D.entryRegions(target);
    explore.quiz.word = target.entry_text;
    explore.quiz.region = explore.quizRegion === 'all' ? regs[0] : explore.quizRegion;
    explore.quiz.options = options;
    explore.quiz.correct = options.indexOf(correctGloss);
    explore.quiz.picked = null;
  }

  /* ============ COMMAND PALETTE SEARCH ============ */
  let pHits = [], pSel = 0;

  function hitSense(e) {
    const q = D.norm($('pq') ? $('pq').value : '');
    if (q && e.senses) {
      const i = e.senses.findIndex(s =>
        [s.gloss_ar, s.gloss_en, ...(s.examples || []).flatMap(x => [x.dialect, x.msa_translation, x.en])]
          .some(t => t && D.norm(t).includes(q))
      );
      if (i >= 0) return i;
    }
    return 0;
  }

  function renderPalette() {
    if (!$('pList') || !$('pq')) return;
    const rawQ = $('pq').value.trim();
    const q = D.norm(rawQ);
    pHits = (q
      ? D.ENTRIES.map(e => ({ e, r: D.rank(e, q) })).filter(x => x.r >= 0).sort((a, b) => a.r - b.r).map(x => x.e)
      : D.ENTRIES
    ).slice(0, 40);

    if (!pHits.length) {
      $('pList').innerHTML = `<li class="empty" style="margin:8px;padding:18px">
        <p class="hint" style="margin-bottom:10px">لا توجد نتائج لـ «${D.esc(rawQ)}».</p>
        <button type="button" class="btn primary" id="pEmptyAiBtn">
          أضف «${D.esc(rawQ)}» بالذكاء الاصطناعي
        </button>
      </li>`;
      if ($('pCard')) $('pCard').innerHTML = '';
      return;
    }

    $('pList').innerHTML = pHits.map((e, i) => `
      <li>
        <button type="button" data-i="${i}" aria-current="${i === 0}">
          <strong>${D.hl(e.entry_text, q)}</strong>
          <span>${D.esc((e.senses[0] && e.senses[0].gloss_ar) || '—')}</span>
        </button>
      </li>`).join('');
    previewPalette(0);
  }

  const isArabicText = str => /[\u0600-\u06FF]/.test(str || '');

  function previewPalette(i) {
    if (!$('pList') || !$('pCard')) return;
    pSel = i;
    $('pList').querySelectorAll('button').forEach((b, n) => b.setAttribute('aria-current', n === i));
    const e = pHits[i];
    if (!e) { $('pCard').innerHTML = ''; return; }
    if ($('pCard').dataset.id === e.id && $('pCard').firstChild) return;
    $('pCard').dataset.id = e.id;

    const sensesHtml = (e.senses || []).map(s => {
      const hasAr = isArabicText(s.gloss_ar);
      const enVal = s.gloss_en || (!hasAr && s.gloss_ar && s.gloss_ar !== '—' ? s.gloss_ar : '');
      const mainMeaning = hasAr
        ? `<span class="sn-ar">${D.esc(s.gloss_ar)}</span>`
        : (enVal
            ? `<span class="sn-ar ltr" lang="en">${D.esc(enVal)}</span>`
            : `<span class="sn-ar" style="color:var(--muted)">—</span>`);
      const subEn = hasAr && enVal
        ? `<span class="sn-en ltr" lang="en">${D.esc(enVal)}</span>`
        : '';

      const examplesHtml = (s.examples || []).map(ex => {
        const cName = D.COUNTRIES[ex.country] ? D.COUNTRIES[ex.country][0] : ex.country;
        return `<div class="ex" style="grid-template-columns:1fr;margin-top:8px;gap:6px">
          <div class="d"><span class="k">العامية (${D.esc(cName)})</span><p>${D.esc(ex.dialect || '')}</p></div>
          ${ex.msa_translation ? `<div><span class="k">الفصحى</span><p>${D.esc(ex.msa_translation)}</p></div>` : ''}
          ${ex.en ? `<div class="en" lang="en"><span class="k">الإنجليزية</span><p>${D.esc(ex.en)}</p></div>` : ''}
        </div>`;
      }).join('');

      return `<div class="sn">
        <div class="sn-head">${mainMeaning} <span class="badge plain">${D.esc(s.tone || 'محايد')}</span></div>
        ${subEn}
        ${examplesHtml}
      </div>`;
    }).join('');

    $('pCard').innerHTML = `<article class="win">
      <header><strong>${D.esc(e.entry_text)}</strong><span>${D.entryRegions(e).map(r => `<span class="badge">${D.REGIONS[r]}</span>`).join(' ')}</span></header>
      <div class="in">
        ${sensesHtml}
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

  function initPalette() {
    if (!$('openSearch') || !$('palette') || !$('pq')) return;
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

  /* ============ MODALS (NEW WORD + EDIT) ============ */
  let nwSelectedCountries = [];

  function renderNwCountryPills() {
    const box = $('nwCountryPills');
    if (!box) return;
    box.innerHTML = nwSelectedCountries.map(code => {
      const name = D.COUNTRIES[code] ? D.COUNTRIES[code][0] : code;
      return `<button type="button" class="opt" data-rm-nw-country="${code}" title="إزالة ${name}" style="display:inline-flex;align-items:center;gap:6px">
        <span>${name}</span><span aria-hidden="true">×</span>
      </button>`;
    }).join('');
  }

  function openNewWordModal() {
    if (!A.isLoggedIn()) {
      openAuthModal('login');
      toast('يرجى تسجيل الدخول لإضافة كلمة جديدة');
      return;
    }
    if (!$('newWordForm') || !$('suggestNew')) return;
    $('newWordForm').reset();
    if ($('nwErr')) $('nwErr').hidden = true;
    if ($('nwAiHint')) $('nwAiHint').hidden = true;

    nwSelectedCountries = [];
    renderNwCountryPills();

    $('nwCountry').innerHTML =
      '<option value="">اختر دولة لإضافتها...</option>' +
      Object.entries(D.COUNTRIES).map(([c, [n]]) => `<option value="${c}">${n}</option>`).join('');
    $('nwTone').innerHTML = D.TONES.map(t => `<option value="${t}">${t}</option>`).join('');
    $('suggestNew').showModal();
  }

  let sugFor = null;
  let sugSelectedCountries = [];

  function renderSugCountryPills() {
    const box = $('sCountryPills');
    if (!box) return;
    box.innerHTML = sugSelectedCountries.map(code => {
      const name = D.COUNTRIES[code] ? D.COUNTRIES[code][0] : code;
      return `<button type="button" class="opt" data-rm-s-country="${code}" title="إزالة ${name}" style="display:inline-flex;align-items:center;gap:6px">
        <span>${name}</span><span aria-hidden="true">×</span>
      </button>`;
    }).join('');
  }

  function syncSugType() {
    if (!$('sType')) return;
    const type = $('sType').value;
    const ex = type === 'example';
    const isCountries = type === 'countries';

    if ($('sCountryField')) $('sCountryField').hidden = isCountries;
    if ($('sCountriesField')) $('sCountriesField').hidden = !isCountries;
    if ($('msaField')) $('msaField').hidden = !ex;
    if ($('enField')) $('enField').hidden = !ex;
    if ($('sTextLabel')) {
      $('sTextLabel').textContent = isCountries
        ? 'ملاحظة أو مدينة (اختياري)'
        : (ex ? 'الجملة بالعامية' : 'صِف التصحيح');
    }
  }

  function openSuggestModal(id) {
    if (!A.isLoggedIn()) {
      openAuthModal('login');
      toast('يرجى تسجيل الدخول لاقتراح تعديل أو مثال');
      return;
    }
    const e = D.ENTRIES.find(x => x.id === id);
    if (!e || !$('sugForm') || !$('suggest')) return;
    sugFor = { id, sense: senseIndex(e) };
    sugSelectedCountries = [];
    renderSugCountryPills();
    $('sugForm').reset();
    if ($('sErr')) $('sErr').hidden = true;
    if ($('sugTitle')) $('sugTitle').textContent = `مساهمة في «${e.entry_text}»`;

    const existing = new Set((e.senses[sugFor.sense] && e.senses[sugFor.sense].countries) || []);
    const own = (e.senses[sugFor.sense] && e.senses[sugFor.sense].countries[0]) || 'JO';

    $('sCountry').innerHTML = Object.entries(D.COUNTRIES)
      .map(([c, [n]]) => `<option value="${c}"${c === own ? ' selected' : ''}>${n}</option>`)
      .join('');

    if ($('sCountryAdd')) {
      $('sCountryAdd').innerHTML =
        '<option value="">اختر دولة لإضافتها...</option>' +
        Object.entries(D.COUNTRIES)
          .filter(([c]) => !existing.has(c))
          .map(([c, [n]]) => `<option value="${c}">${n}</option>`)
          .join('');
    }

    syncSugType();
    $('suggest').showModal();
  }

  if ($('sCountryAdd')) {
    $('sCountryAdd').addEventListener('change', () => {
      const code = $('sCountryAdd').value;
      if (code && !sugSelectedCountries.includes(code)) {
        sugSelectedCountries.push(code);
        renderSugCountryPills();
      }
      $('sCountryAdd').value = '';
    });
  }

  if ($('sCountryPills')) {
    $('sCountryPills').addEventListener('click', ev => {
      const btn = ev.target.closest('[data-rm-s-country]');
      if (!btn) return;
      sugSelectedCountries = sugSelectedCountries.filter(c => c !== btn.dataset.rmSCountry);
      renderSugCountryPills();
    });
  }

  /* ============ HERO ROTATION ============ */
  let heroTimer;
  function showSlide(n) {
    if (!$('hero')) return;
    hero.slide = n;
    $('hero').querySelectorAll('.h-slide').forEach((el, i) => el.classList.toggle('on', i === n));
    $('hero').querySelectorAll('[data-slide]').forEach((el, i) => el.setAttribute('aria-pressed', i === n));
  }

  function setPlaying(on) {
    hero.playing = on;
    clearInterval(heroTimer);
    if (on && $('hero')) {
      heroTimer = setInterval(() => {
        const h = $('hero');
        if (!h) return;
        const box = h.getBoundingClientRect();
        if (!document.hidden && box.bottom > 0 && !h.matches(':hover') && !h.contains(document.activeElement)) {
          showSlide(1 - hero.slide);
        }
      }, 8000);
    }
  }

  /* ============ EVENT WIRING ============ */
  function openFilters(on) {
    if ($('filters')) $('filters').hidden = !on;
    if ($('filterBtn')) $('filterBtn').setAttribute('aria-expanded', on);
  }

  document.addEventListener('click', ev => {
const exFilterBtn = ev.target.closest('[data-ex-filter]');
    if (exFilterBtn) {
      const code = exFilterBtn.dataset.exFilter;
      const group = exFilterBtn.closest('[data-ex-filter-group]');
      const carousel = group && group.parentElement.querySelector('[data-ex-carousel]');
      if (!carousel) return;

      group.querySelectorAll('[data-ex-filter]').forEach(b =>
        b.setAttribute('aria-pressed', b === exFilterBtn)
      );

      const allSlides = [...carousel.querySelectorAll('[data-ex-slide]')];
      const matched = code === 'ALL'
        ? allSlides
        : allSlides.filter(s => s.dataset.exCountry === code);

      allSlides.forEach(s => { s.hidden = true; });
      if (matched.length) matched[0].hidden = false;

      carousel.dataset.exCountry = code;
      carousel.dataset.exIdx = '0';
      const counter = carousel.querySelector('.ex-counter');
      if (counter) counter.textContent = matched.length ? `1 / ${matched.length}` : '0 / 0';
      return;
    }

    const exBtn = ev.target.closest('[data-ex-prev], [data-ex-next]');
    if (exBtn) {
      const box = exBtn.closest('[data-ex-carousel]');
      if (!box) return;
      const activeCountry = box.dataset.exCountry || 'ALL';
      const allSlides = [...box.querySelectorAll('[data-ex-slide]')];
      const slides = activeCountry === 'ALL'
        ? allSlides
        : allSlides.filter(s => s.dataset.exCountry === activeCountry);
      if (slides.length < 2) return;
      const cur = Number(box.dataset.exIdx || 0);
      const step = exBtn.hasAttribute('data-ex-next') ? 1 : -1;
      const next = (cur + step + slides.length) % slides.length;
      box.dataset.exIdx = String(next);
      allSlides.forEach(el => { el.hidden = true; });
      slides[next].hidden = false;
      const counter = box.querySelector('.ex-counter');
      if (counter) counter.textContent = `${next + 1} / ${slides.length}`;
      return;
    }

    const cityBtn = ev.target.closest('[data-cities-toggle]');
    if (cityBtn) {
      const restEl = cityBtn.parentElement.querySelector('.cities-rest');
      if (restEl) {
        const opening = restEl.hidden;
        restEl.hidden = !opening;
        cityBtn.textContent = opening ? 'إخفاء' : `+${cityBtn.dataset.citiesToggle} مدينة`;
      }
      return;
    }

    const insideSearch = ev.composedPath().some(n => n.id === 'searchwrap');
    if (!insideSearch) openFilters(false);

    const voteBtn = ev.target.closest('[data-vote]');
    if (voteBtn) {
      if (!A.isLoggedIn()) {
        openAuthModal('login');
        toast('يرجى تسجيل الدخول للتصويت');
        return;
      }
      const entryId = voteBtn.dataset.id;
      if (!/^\d+$/.test(String(entryId))) {
        toast('لا يمكن التصويت على كلمة قيد المراجعة');
        return;
      }
      const clickedVote = Number(voteBtn.dataset.vote);
      const nextVote = voteBtn.classList.contains('active') ? 0 : clickedVote;

      A.authFetch(`/entries/${entryId}/vote`, {
        method: 'POST',
        body: JSON.stringify({ vote: nextVote })
      }).then(async res => {
        if (!res.ok) return toast('تعذّر تسجيل التصويت');
        const data = await res.json();
        const group = voteBtn.closest('.vote-group');
        if (group) {
          group.querySelector('[data-up]').textContent = data.upvotes;
          group.querySelector('[data-down]').textContent = data.downvotes;
          group.querySelector('[data-vote="1"]').classList.toggle('active', data.myVote === 1);
          group.querySelector('[data-vote="-1"]').classList.toggle('active', data.myVote === -1);
        }
      }).catch(() => toast('تعذّر تسجيل التصويت'));
      return;
    }

    const cmpWordBtn = ev.target.closest('[data-compare-word]');
    if (cmpWordBtn) {
      openWordCompareModal(cmpWordBtn.dataset.compareWord);
      return;
    }

    const reportBtn = ev.target.closest('[data-report]');
    if (reportBtn) {
      if (!A.isLoggedIn()) {
        openAuthModal('login');
        toast('يرجى تسجيل الدخول للإبلاغ');
        return;
      }
      const entryId = reportBtn.dataset.report;
      if (!/^\d+$/.test(String(entryId))) {
        toast('لا يمكن الإبلاغ عن كلمة قيد المراجعة');
        return;
      }
      openReportModal(entryId);
      return;
    }

    const t = ev.target.closest('[data-toggle],[data-sense],[data-suggest],[data-goto],[data-reset],[data-close],[data-nav],[data-country],[data-open-new],[data-cmp-shuffle],[data-etab],[data-quiz-reg],[data-quiz-start],[data-quiz-pick],[data-quiz-next],[data-quiz-change],[data-more],[data-ft],[data-fc],[data-fr],[data-fx],[data-fd]');
    if (!t) return;
    const d = t.dataset;

    if (d.toggle) {
      state.open = state.focus = state.open === d.toggle ? null : d.toggle;
      render();
      const btn = $('list') && $('list').querySelector(`[data-toggle="${d.toggle}"]`);
      if (btn) btn.focus({ preventScroll: true });
    } else if (d.sense != null) {
      state.sense[d.id] = +d.sense;
      state.focus = d.id;
      render();
      const tab = $(`t-${d.id}-${d.sense}`);
      if (tab) tab.focus({ preventScroll: true });
    } else if (d.suggest) openSuggestModal(d.suggest);
    else if (d.goto) { if ($('explore') && $('explore').open) $('explore').close(); goToEntry(d.goto, d.gotoSense); }
    else if (t.hasAttribute('data-reset')) resetAll();
    else if (t.hasAttribute('data-close')) { const dlg = t.closest('dialog'); if (dlg) dlg.close(); }
    else if (d.nav) navigate(d.nav === 'world' ? [] : D.countriesOf(d.nav));
    else if (d.country) navigate([d.country]);
    else if (t.hasAttribute('data-open-new')) openNewWordModal();
    else if (d.ft) { state.tones.has(d.ft) ? state.tones.delete(d.ft) : state.tones.add(d.ft); applyFilters(); }
    else if (d.fc) { state.countries.has(d.fc) ? state.countries.delete(d.fc) : state.countries.add(d.fc); applyFilters(); }
    else if (d.fr) {
      const all = D.countriesOf(d.fr), has = all.every(c => state.countries.has(c));
      all.forEach(c => (has ? state.countries.delete(c) : state.countries.add(c)));
      applyFilters();
    } else if (t.hasAttribute('data-fx')) resetAll();
    else if (t.hasAttribute('data-fd')) { openFilters(false); if ($('split')) $('split').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else if (d.etab) {
      explore.tab = d.etab;
      U.renderExplore(explore);
    } else if (d.quizReg) {
      explore.quizRegion = d.quizReg;
      U.renderExplore(explore);
    } else if (t.hasAttribute('data-quiz-start')) {
      explore.quizStarted = true;
      explore.quiz.score = 0;
      explore.quiz.total = 0;
      nextQuizQuestion();
      U.renderExplore(explore);
    } else if (d.quizPick != null && explore.quiz.picked == null) {
      explore.quiz.picked = +d.quizPick;
      explore.quiz.total += 1;
      if (explore.quiz.picked === explore.quiz.correct) explore.quiz.score += 1;
      U.renderExplore(explore);
    } else if (t.hasAttribute('data-quiz-next')) {
      nextQuizQuestion();
      U.renderExplore(explore);
    } else if (t.hasAttribute('data-quiz-change')) {
      explore.quizStarted = false;
      U.renderExplore(explore);
    } else if (t.hasAttribute('data-cmp-shuffle')) {
      explore.compareSeed = Date.now() + Math.random();
      explore.compareOrder = [...Array((D.MEANINGS || []).length).keys()].sort(() => Math.random() - 0.5);
      U.renderExplore(explore);
    } else if (t.hasAttribute('data-more')) {
      state.limit += 100;
      render();
    }
  });

  document.addEventListener('click', async ev => {
    const emptyAiBtn = ev.target.closest('#pEmptyAiBtn');
    if (emptyAiBtn) {
      const word = $('pq') ? $('pq').value.trim() : '';
      $('palette').close();
      openNewWordModal();
      if (word && $('nwWord')) {
        $('nwWord').value = word;
        runAiAutoFill(word);
      }
      return;
    }

    const wcAiBtn = ev.target.closest('#wcAiFill');
    if (wcAiBtn) {
      if (!A.isLoggedIn()) {
        openAuthModal('login');
        toast('يرجى تسجيل الدخول لاستخدام الذكاء الاصطناعي');
        return;
      }
      const resBox = $('wcAiResults');
      wcAiBtn.disabled = true;
      wcAiBtn.textContent = 'جاري التوليد...';
      try {
        const res = await A.authFetch('/ai/compare', {
          method: 'POST',
          body: JSON.stringify({
            word: wcAiBtn.dataset.word,
            meaningAr: wcAiBtn.dataset.meaning
          })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const rows = await res.json();
        const fallbackMeaning = wcAiBtn.dataset.meaning || wcAiBtn.dataset.word || '';
        resBox.innerHTML = (Array.isArray(rows) ? rows : []).map(r => {
          const meaningAr = isArabicText(r.meaning_ar)
            ? r.meaning_ar.trim()
            : (isArabicText(fallbackMeaning) ? fallbackMeaning.trim() : '');
          const meaningEn = (r.meaning_en || (!isArabicText(fallbackMeaning) ? fallbackMeaning : '')).trim();
          const exText = (r.example || '').trim();
          const msaText = (r.msa || '').trim();

          return `
          <div class="compare-ai-row">
            <div class="compare-ai-head">
              <span class="badge">${D.esc(r.country || '')}</span>
              <strong class="compare-ai-word">${D.esc(r.word || '')}</strong>
              <button type="button" class="btn btn-compact"
                data-submit-ai-word
                data-word="${D.esc(r.word || '')}"
                data-code="${D.esc(r.countryCode || 'JO')}"
                data-meaning-ar="${D.esc(meaningAr)}"
                data-meaning-en="${D.esc(meaningEn)}"
                data-example="${D.esc(exText)}"
                data-msa="${D.esc(msaText)}">
                + أضف للمراجعة
              </button>
            </div>
            ${exText ? `<p class="hint">«${D.esc(exText)}»</p>` : ''}
          </div>
        `;
        }).join('');
      } catch (err) {
        console.error('AI compare error:', err);
        resBox.innerHTML = '<p class="error">تعذّر التوليد بالذكاء الاصطناعي. تأكد من إعداد GEMINI_API_KEY على الخادم.</p>';
      } finally {
        wcAiBtn.disabled = false;
        wcAiBtn.textContent = 'توليد المقابلات بالذكاء الاصطناعي';
      }
      return;
    }

    const subAiBtn = ev.target.closest('[data-submit-ai-word]');
    if (subAiBtn) {
      if (!A.isLoggedIn()) {
        openAuthModal('login');
        toast('يرجى تسجيل الدخول لإضافة كلمة');
        return;
      }
      const word = (subAiBtn.dataset.word || '').trim();
      const code = D.COUNTRIES[subAiBtn.dataset.code] ? subAiBtn.dataset.code : 'JO';
      if (!word) return;

      subAiBtn.disabled = true;
      subAiBtn.textContent = 'جاري الإرسال...';
      try {
        await D.submitNewEntry({
          entry_text: word,
          country: code,
          countries: [code],
          city: null,
          tone: 'محايد',
          gloss_ar: (subAiBtn.dataset.meaningAr || '').trim() || word,
          gloss_en: (subAiBtn.dataset.meaningEn || '').trim(),
          example: (subAiBtn.dataset.example || '').trim() || word,
          msa: (subAiBtn.dataset.msa || '').trim() || (subAiBtn.dataset.meaningAr || '').trim() || word,
          createdBy: 'ai_compare'
        });
        subAiBtn.textContent = 'تم الإرسال ✓';
        toast(`تم إرسال «${word}» للمراجعة`);
      } catch (err) {
        console.error('Submit AI compare word error:', err);
        subAiBtn.disabled = false;
        subAiBtn.textContent = '+ أضف للمراجعة';
        toast('تعذّر إرسال الكلمة، حاول مجدداً');
      }
      return;
    }
  });

  // Hero clicks
  if ($('hero')) {
    $('hero').addEventListener('click', ev => {
      const t = ev.target.closest('button');
      if (!t) return;
      const d = t.dataset;
      if (d.slide != null) showSlide(+d.slide);
      else if (d.hm != null) { hero.m = +d.hm; U.renderHero(hero); }
      else if (d.hr != null) { hero.r = +d.hr; U.renderHero(hero); }
      else if (d.hp != null) { hero.p = +d.hp; U.renderHero(hero); }
      else if (d.show) { state.tones.clear(); navigate(D.countriesOf(d.show)); if ($('split')) $('split').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    });
  }

  // Filter toggle & Header buttons
  if ($('filterBtn')) $('filterBtn').addEventListener('click', () => openFilters($('filters').hidden));
  if ($('openNewWord')) $('openNewWord').addEventListener('click', openNewWordModal);
  if ($('openExplore')) {
    $('openExplore').addEventListener('click', () => {
      explore.tab = 'compare';
      explore.compareSeed = Date.now() + Math.random();
      U.renderExplore(explore);
      if ($('explore')) $('explore').showModal();
    });
  }
  if ($('exploreBody')) {
    $('exploreBody').addEventListener('change', ev => {
      if (ev.target.id === 'cmpA') { explore.regA = ev.target.value; explore.compareSeed = Date.now() + Math.random(); U.renderExplore(explore); }
      if (ev.target.id === 'cmpB') { explore.regB = ev.target.value; explore.compareSeed = Date.now() + Math.random(); U.renderExplore(explore); }
    });
  }

  // Forms
  if ($('nwCountry')) {
    $('nwCountry').addEventListener('change', () => {
      const code = $('nwCountry').value;
      if (code && !nwSelectedCountries.includes(code)) {
        nwSelectedCountries.push(code);
        renderNwCountryPills();
      }
      $('nwCountry').value = '';
    });
  }

  if ($('nwCountryPills')) {
    $('nwCountryPills').addEventListener('click', ev => {
      const btn = ev.target.closest('[data-rm-nw-country]');
      if (!btn) return;
      nwSelectedCountries = nwSelectedCountries.filter(c => c !== btn.dataset.rmNwCountry);
      renderNwCountryPills();
    });
  }

  if ($('newWordForm')) {
    $('newWordForm').addEventListener('submit', async ev => {
      ev.preventDefault();
      const word = $('nwWord').value.trim();
      const city = $('nwCity') ? $('nwCity').value.trim() || null : null;
      const gloss_ar = $('nwGlossAr').value.trim();
      const example = $('nwExample').value.trim();
      const msa = $('nwMsa').value.trim();
      if (!word || !gloss_ar || !example || !msa || !nwSelectedCountries.length) {
        $('nwErr').textContent = !nwSelectedCountries.length
          ? 'يرجى اختيار دولة واحدة على الأقل.'
          : 'يرجى تعبئة الكلمة والمعنى والمثال وترجمته للفصحى.';
        $('nwErr').hidden = false;
        return;
      }
      $('nwErr').hidden = true;
      try {
        const created = await D.submitNewEntry({
          entry_text: word,
          country: nwSelectedCountries[0],
          countries: [...nwSelectedCountries],
          city,
          tone: $('nwTone').value,
          gloss_ar,
          gloss_en: $('nwGlossEn') ? $('nwGlossEn').value.trim() : '',
          example,
          msa
        });
        $('suggestNew').close();
        if (created && created.id) goToEntry(created.id, 0);
        toast('تم إرسال الكلمة بنجاح — ظهرت قيد المراجعة');
      } catch (err) {
        $('nwErr').textContent = err.message || 'تعذّر إرسال الكلمة، حاول مجدداً.';
        $('nwErr').hidden = false;
      }
    });
  }

  if ($('sType')) $('sType').addEventListener('change', syncSugType);
  if ($('sugForm')) {
    $('sugForm').addEventListener('submit', async ev => {
      ev.preventDefault();
      const type = $('sType').value;
      const ex = type === 'example';
      const isCountries = type === 'countries';
      const text = $('sText').value.trim();
      const msa = $('sMsa').value.trim();
      const en = ex && $('sEn') ? $('sEn').value.trim() : '';
      const country = $('sCountry').value;

      if (isCountries && !sugSelectedCountries.length) {
        $('sErr').textContent = 'يرجى اختيار دولة واحدة على الأقل.';
        $('sErr').hidden = false;
        return;
      }
      if (!isCountries && (!text || (ex && !msa))) {
        $('sErr').textContent = ex ? 'اكتب الجملة بالعامية ومقابلها بالفصحى.' : 'اكتب وصف التصحيح.';
        $('sErr').hidden = false;
        return;
      }

      const entry = D.ENTRIES.find(x => x.id === sugFor.id);
      const entryId = entry && (entry.entryId || entry.id);

      let reason;
      if (isCountries) {
        const names = sugSelectedCountries.map(c => (D.COUNTRIES[c] ? D.COUNTRIES[c][0] : c)).join('، ');
        reason = `[اقتراح إضافة دول]\nالدول: ${names}${text ? `\nملاحظة: ${text}` : ''}`;
      } else {
        const tag = ex ? '[اقتراح مثال]' : '[اقتراح تعديل]';
        const countryLabel = D.COUNTRIES[country] ? D.COUNTRIES[country][0] : country;
        reason = ex
          ? `${tag} (${countryLabel})\nالعامية: ${text}\nالفصحى: ${msa}${en ? `\nEN: ${en}` : ''}`
          : `${tag} (${countryLabel})\n${text}`;
      }

      if (/^\d+$/.test(String(entryId))) {
        try {
          const res = await A.authFetch(`/entries/${entryId}/report`, {
            method: 'POST',
            body: JSON.stringify({ reason })
          });
          if (!res.ok) throw new Error();
        } catch (e) {
          $('sErr').textContent = 'تعذّر إرسال الاقتراح، تأكد من تسجيل الدخول وحاول مجدداً.';
          $('sErr').hidden = false;
          return;
        }
      }

      (state.suggestions[sugFor.id] = state.suggestions[sugFor.id] || []).push({
        kind: isCountries ? 'إضافة دول' : (ex ? 'مثال' : 'تصحيح'),
        country: isCountries ? sugSelectedCountries[0] : country,
        sense: sugFor.sense,
        text: isCountries
          ? sugSelectedCountries.map(c => (D.COUNTRIES[c] ? D.COUNTRIES[c][0] : c)).join('، ') + (text ? ` — ${text}` : '')
          : text,
        msa: ex ? msa : '',
        en
      });
      $('suggest').close();
      render();
      toast('تم إرسال اقتراحك للمراجعة، شكراً لك');
    });
  }

  let reportForId = null;

  function openReportModal(entryId) {
    if (!$('repForm') || !$('reportDialog')) return;
    reportForId = entryId;
    const entry = D.ENTRIES.find(x => String(x.entryId || x.id) === String(entryId));
    $('repForm').reset();
    if ($('repErr')) $('repErr').hidden = true;
    if ($('repTitle')) {
      $('repTitle').textContent = entry ? `الإبلاغ عن «${entry.entry_text}»` : 'الإبلاغ عن كلمة';
    }
    $('reportDialog').showModal();
  }

  if ($('repForm')) {
    $('repForm').addEventListener('submit', async ev => {
      ev.preventDefault();
      if (!reportForId) return;
      const category = $('repCategory').value;
      const details = $('repDetails').value.trim();

      if (category === 'سبب آخر' && details.length < 3) {
        $('repErr').textContent = 'يرجى كتابة سبب الإبلاغ في خانة التفاصيل.';
        $('repErr').hidden = false;
        return;
      }

      const reason = details ? `${category} — ${details}` : category;
      $('repErr').hidden = true;
      $('repSubmit').disabled = true;

      try {
        const res = await A.authFetch(`/entries/${reportForId}/report`, {
          method: 'POST',
          body: JSON.stringify({ reason })
        });
        if (!res.ok) throw new Error('Failed');
        $('reportDialog').close();
        toast('تم إرسال البلاغ للمراجعة، شكراً لك');
      } catch (e) {
        $('repErr').textContent = 'تعذّر إرسال البلاغ، حاول مجدداً.';
        $('repErr').hidden = false;
      } finally {
        $('repSubmit').disabled = false;
      }
    });
  }

  // Keyboard shortcuts
  document.addEventListener('keydown', ev => {
    const el = ev.target;
    if (ev.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(el.tagName) && !document.querySelector('dialog[open]')) {
      ev.preventDefault();
      openPalette();
    } else if (ev.key === 'Escape' && $('filters') && !$('filters').hidden) {
      openFilters(false);
      if ($('filterBtn')) $('filterBtn').focus();
    } else if (el.matches && el.matches('.tab') && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
      ev.preventDefault();
      const tabs = [...el.parentNode.children];
      tabs[(tabs.indexOf(el) + (ev.key === 'ArrowLeft' ? 1 : -1) + tabs.length) % tabs.length].click();
    }
  });

  /* ============ THEME TOGGLE ============ */
  const root = document.documentElement;
  const ICON = {
    sun: '<svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/></svg>',
    moon: '<svg class="icon" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/></svg>'
  };
  function paintTheme() {
    if (!$('theme')) return;
    const light = root.dataset.theme === 'light';
    $('theme').innerHTML = light ? ICON.moon : ICON.sun;
    $('theme').title = light ? 'الوضع الداكن' : 'الوضع الفاتح';
    $('theme').setAttribute('aria-label', light ? 'الوضع الداكن' : 'الوضع الفاتح');
    const pref = A.getThemePref();
    document.querySelectorAll('[data-theme-pref]').forEach(b =>
      b.setAttribute('aria-pressed', b.dataset.themePref === pref)
    );
  }
  if ($('theme')) {
    $('theme').addEventListener('click', () => {
      const next = root.dataset.theme === 'light' ? 'dark' : 'light';
      A.setThemePref(next);
      paintTheme();
    });
  }

  /* ============ AUTH & PROFILE DRAWER ============ */
  const ROLE_LABELS = { USER: 'مستخدم', MODERATOR: 'مشرف', ADMIN: 'مدير' };
  let authMode = 'login';

let pendingVerifyEmail = '';

  function setAuthMode(mode) {
    authMode = mode;
    const isReg = mode === 'register';
    const isVerify = mode === 'verify';
    if ($('authTitle')) {
      $('authTitle').textContent = isVerify ? 'تأكيد البريد الإلكتروني' : (isReg ? 'إنشاء حساب جديد' : 'تسجيل الدخول');
    }
    if ($('authSubmit')) {
      $('authSubmit').textContent = isVerify ? 'تأكيد الرمز' : (isReg ? 'إنشاء الحساب' : 'تسجيل الدخول');
    }
    if ($('authUsernameField')) $('authUsernameField').hidden = !isReg;
    if ($('authEmail').closest('.field')) $('authEmail').closest('.field').hidden = isVerify;
    if ($('authPassword').closest('.field')) $('authPassword').closest('.field').hidden = isVerify;
    if ($('authVerifyField')) $('authVerifyField').hidden = !isVerify;
    if ($('authPassword')) $('authPassword').setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
    if ($('authErr')) $('authErr').hidden = true;
    document.querySelectorAll('[data-auth-tab]').forEach(b =>
      b.setAttribute('aria-pressed', b.dataset.authTab === mode)
    );
  }

  function openAuthModal(mode = 'login') {
    if (!$('authForm') || !$('authDialog')) return;
    $('authForm').reset();
    setAuthMode(mode);
    $('authDialog').showModal();
  }

  function paintAuth() {
    const u = A.getUser();
    const logged = !!u;
    if ($('openAuth')) $('openAuth').hidden = logged;
    if ($('openProfile')) $('openProfile').hidden = !logged;
    if (!logged) {
      closeDrawer();
      return;
    }
    if ($('headerUsername')) $('headerUsername').textContent = u.username;
    if ($('profUsername')) $('profUsername').textContent = u.username;
    if ($('profEmail')) $('profEmail').textContent = u.email;
    if ($('profRole')) $('profRole').textContent = ROLE_LABELS[u.role] || u.role;

    const pts = u.points || 0;
    const pct = Math.min(100, Math.round((pts / 50) * 100));
    if ($('profPoints')) $('profPoints').textContent = `${pts} / 50`;
    if ($('profPointsBar')) $('profPointsBar').style.width = `${pct}%`;
    if ($('profPointsHint')) {
      $('profPointsHint').textContent = u.role === 'USER'
        ? (pts >= 50 ? 'مؤهّل للترقية إلى مشرف!' : `يتبقى ${50 - pts} نقطة للترقية إلى مشرف.`)
        : 'لديك صلاحيات إشراف في الأطلس.';
    }
    paintTheme();
  }

  let modItems = [];
  let modVisibleCount = 1;

  function renderModQueue() {
    const list = $('modList');
    if (!list) return;
    list.innerHTML = '';
    if ($('modEmpty')) $('modEmpty').hidden = modItems.length > 0;

    const slice = modItems.slice(0, modVisibleCount);
    slice.forEach(item => {
      const row = document.createElement('div');
      row.className = 'mod-item mod-item-col';
      row.innerHTML = `
        <div class="mod-item-body">
          <div class="mod-item-head">
            <strong class="mod-word">${D.esc(item.headword)}</strong>
            <div class="badge-group">
              ${item.createdBy === 'ai_compare' ? '<span class="badge plain">مقترح بالذكاء الاصطناعي</span>' : ''}
              <span class="badge plain">${D.esc(item.tone || 'محايد')}</span>
            </div>
          </div>
          ${item.definitionAr ? `<div><b>المعنى:</b> ${D.esc(item.definitionAr)}</div>` : ''}
          ${item.glossEn ? `<div class="hint ltr" lang="en">${D.esc(item.glossEn)}</div>` : ''}
          ${(item.dialectNameAr || item.dialectCode) ? `<div class="hint"><b>اللهجة:</b> ${D.esc(item.dialectNameAr || item.dialectCode)}${item.city ? ` — ${D.esc(item.city)}` : ''}</div>` : ''}
          ${item.exampleText ? `<div class="hint"><b>مثال:</b> «${D.esc(item.exampleText)}»</div>` : ''}
          ${item.msaTranslation ? `<div class="hint"><b>الفصحى:</b> ${D.esc(item.msaTranslation)}</div>` : ''}
          <div class="hint">أُرسل بواسطة: ${D.esc(item.submittedByUsername || 'مستخدم')}</div>
        </div>
        <div class="mod-actions">
          <button type="button" class="btn primary" data-mod-approve="${item.entryId}">قبول</button>
          <button type="button" class="btn" data-mod-reject="${item.entryId}">رفض</button>
        </div>
      `;
      list.appendChild(row);
    });

    if (modItems.length > modVisibleCount) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'mod-load-more';
      moreBtn.textContent = `عرض كلمة أخرى (+${modItems.length - modVisibleCount})`;
      moreBtn.addEventListener('click', () => {
        modVisibleCount += 1;
        renderModQueue();
      });
      list.appendChild(moreBtn);
    }

    list.querySelectorAll('[data-mod-approve]').forEach(btn =>
      btn.addEventListener('click', async () => {
        const r = await A.authFetch(`/mod/entries/${btn.dataset.modApprove}/approve`, { method: 'POST' });
        if (!r.ok) return toast('تعذّر قبول الكلمة');
        toast('تم قبول الكلمة');
        loadModQueue();
        D.loadFromApi().then(ok => { if (ok) render(); });
      })
    );
    list.querySelectorAll('[data-mod-reject]').forEach(btn =>
      btn.addEventListener('click', async () => {
        const r = await A.authFetch(`/mod/entries/${btn.dataset.modReject}/reject`, { method: 'POST' });
        if (!r.ok) return toast('تعذّر رفض الكلمة');
        toast('تم رفض الكلمة');
        loadModQueue();
      })
    );
  }

  async function loadModQueue() {
    const u = A.getUser();
    const isMod = u && (u.role === 'MODERATOR' || u.role === 'ADMIN');
    if ($('modSection')) $('modSection').hidden = !isMod;
    if (!isMod || !$('modList')) return;

    try {
      const res = await A.authFetch('/mod/pending');
      if (!res.ok) return;
      modItems = await res.json();
      modVisibleCount = 1;
      renderModQueue();
    } catch (e) {
      console.warn('Could not load moderation queue.', e);
    }
  }

  const STATUS_META = {
    PENDING: { label: 'قيد المراجعة', cls: 'plain' },
    APPROVED: { label: 'مقبولة', cls: '' },
    REJECTED: { label: 'مرفوضة', cls: 'plain' }
  };

  async function loadMySubmissions() {
    const box = $('mySubmissionsList');
    if (!box || !A.isLoggedIn()) return;
    box.innerHTML = '<p class="hint">جاري التحميل...</p>';
    try {
      const res = await A.authFetch('/entries/mine');
      if (!res.ok) throw new Error();
      const items = await res.json();
      if (!items.length) {
        box.innerHTML = '<p class="hint">لم تقم بإرسال أي كلمات بعد.</p>';
        return;
      }
      box.innerHTML = items.map(item => {
        const meta = STATUS_META[item.status] || { label: item.status, cls: 'plain' };
        const aiBadge = item.createdBy === 'ai_compare'
          ? ' <span class="badge plain">مقترح بالذكاء الاصطناعي</span>'
          : '';
        return `
          <div class="mod-item" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <div>
              <strong>${D.esc(item.headword)}</strong>${aiBadge}
              ${item.definitionAr ? `<div class="hint">${D.esc(item.definitionAr)}</div>` : ''}
            </div>
            <span class="badge ${meta.cls}">${meta.label}</span>
          </div>`;
      }).join('');
    } catch {
      box.innerHTML = '<p class="hint">تعذّر تحميل مساهماتك.</p>';
    }
  }

  async function loadLeaderboard() {
    const box = $('leaderboardList');
    if (!box) return;
    box.innerHTML = '<p class="hint">جاري التحميل...</p>';
    try {
      const res = await fetch(`${D.API_BASE_URL}/leaderboard`);
      if (!res.ok) throw new Error();
      const users = await res.json();
      if (!users.length) {
        box.innerHTML = '<p class="hint">لا توجد نقاط مسجّلة بعد.</p>';
        return;
      }
      box.innerHTML = users.map((u, idx) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border:1px solid var(--line);border-radius:10px">
          <div>
            <strong>${idx + 1}. ${D.esc(u.username)}</strong>
            <span class="badge plain">${ROLE_LABELS[u.role] || D.esc(u.role)}</span>
          </div>
          <strong style="color:var(--amber)">${u.points} نقطة</strong>
        </div>`).join('');
    } catch {
      box.innerHTML = '<p class="hint">تعذّر تحميل لوحة المتصدرين.</p>';
    }
  }

  function openDrawer() {
    if ($('profileDrawer')) $('profileDrawer').hidden = false;
    if ($('drawerBackdrop')) $('drawerBackdrop').hidden = false;
    paintAuth();
    loadModQueue();
  }

  function closeDrawer() {
    if ($('profileDrawer')) $('profileDrawer').hidden = true;
    if ($('drawerBackdrop')) $('drawerBackdrop').hidden = true;
  }

  if ($('openAuth')) $('openAuth').addEventListener('click', () => openAuthModal('login'));
  if ($('openProfile')) $('openProfile').addEventListener('click', openDrawer);
  if ($('closeDrawer')) $('closeDrawer').addEventListener('click', closeDrawer);
  if ($('drawerBackdrop')) $('drawerBackdrop').addEventListener('click', closeDrawer);
  if ($('openMySubmissions')) {
    $('openMySubmissions').addEventListener('click', () => {
      if ($('mySubmissionsDialog')) $('mySubmissionsDialog').showModal();
      loadMySubmissions();
    });
  }
  if ($('openLeaderboard')) {
    $('openLeaderboard').addEventListener('click', () => {
      if ($('leaderboardDialog')) $('leaderboardDialog').showModal();
      loadLeaderboard();
    });
  }
  if ($('logoutBtn')) {
    $('logoutBtn').addEventListener('click', () => {
      A.logout();
      paintAuth();
      toast('تم تسجيل الخروج');
    });
  }

  document.querySelectorAll('[data-auth-tab]').forEach(btn =>
    btn.addEventListener('click', () => setAuthMode(btn.dataset.authTab))
  );
  document.querySelectorAll('[data-theme-pref]').forEach(btn =>
    btn.addEventListener('click', async () => {
      await A.setThemePref(btn.dataset.themePref);
      paintTheme();
    })
  );

  if ($('authForm')) {
    $('authForm').addEventListener('submit', async ev => {
      ev.preventDefault();
      const email = $('authEmail').value.trim();
      const password = $('authPassword').value;
      const username = $('authUsername') ? $('authUsername').value.trim() : '';
      $('authErr').hidden = true;
      $('authSubmit').disabled = true;

      try {
        if (authMode === 'register') {
          const res = await A.register(username, email, password);
          pendingVerifyEmail = res.email || email;
          setAuthMode('verify');
          if ($('authCode')) $('authCode').focus();
          toast('أرسلنا رمز التحقق إلى بريدك الإلكتروني');
          return;
        } else if (authMode === 'verify') {
          const code = $('authCode') ? $('authCode').value.trim() : '';
          await A.verifyEmail(pendingVerifyEmail, code);
          toast('تم تأكيد بريدك الإلكتروني وتسجيل الدخول');
        } else {
          await A.login(email, password);
          toast('أهلاً بك مجدداً');
        }
        $('authDialog').close();
        paintAuth();
      } catch (err) {
        $('authErr').textContent = err.message;
        $('authErr').hidden = false;
      } finally {
        $('authSubmit').disabled = false;
      }
    });
  }
  if ($('authResendBtn')) {
    $('authResendBtn').addEventListener('click', async () => {
      if (!pendingVerifyEmail) return;
      $('authResendBtn').disabled = true;
      try {
        await A.resendCode(pendingVerifyEmail);
        toast('تمت إعادة إرسال رمز التحقق');
      } catch (err) {
        toast(err.message);
      } finally {
        setTimeout(() => { $('authResendBtn').disabled = false; }, 15000);
      }
    });
  }

  /* ============ AI HELPERS ============ */
  async function runAiAutoFill(word) {
    if (!A.isLoggedIn()) {
      openAuthModal('login');
      toast('يرجى تسجيل الدخول لاستخدام الذكاء الاصطناعي');
      return;
    }
    const clean = (word || '').trim();
    if (!clean) {
      if ($('nwErr')) {
        $('nwErr').textContent = 'اكتب الكلمة أولاً قبل استخدام الذكاء الاصطناعي.';
        $('nwErr').hidden = false;
      }
      return;
    }
    const btn = $('nwAiFill');
    if (btn) { btn.disabled = true; btn.textContent = 'جاري التوليد...'; }
    if ($('nwErr')) $('nwErr').hidden = true;

    try {
      const res = await A.authFetch('/ai/autofill', {
        method: 'POST',
        body: JSON.stringify({ word: clean })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      if (data.gloss_ar && $('nwGlossAr')) $('nwGlossAr').value = data.gloss_ar;
      if (data.gloss_en && $('nwGlossEn')) $('nwGlossEn').value = data.gloss_en;
      if (data.example && $('nwExample')) $('nwExample').value = data.example;
      if (data.msa && $('nwMsa')) $('nwMsa').value = data.msa;
      if (data.tone && $('nwTone') && D.TONES.includes(data.tone)) $('nwTone').value = data.tone;
      if (Array.isArray(data.countries)) {
        nwSelectedCountries = data.countries.filter(c => D.COUNTRIES[c]);
        renderNwCountryPills();
      }
      if ($('nwAiHint')) $('nwAiHint').hidden = false;
      toast('تمت تعبئة الحقول — راجعها ثم اضغط إرسال للمراجعة');
    } catch (err) {
      console.error('AI autofill error:', err);
      if ($('nwErr')) {
        $('nwErr').textContent = 'تعذّر التوليد بالذكاء الاصطناعي. تأكد من إعداد GEMINI_API_KEY على الخادم.';
        $('nwErr').hidden = false;
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'تعبئة بالذكاء الاصطناعي'; }
    }
  }

function openWordCompareModal(id) {
    const e = D.ENTRIES.find(x => x.id === id);
    if (!e || !$('wordCompareDialog') || !$('wcBody')) return;
    const sense = (e.senses && e.senses[senseIndex(e)]) || e.senses[0] || {};
    const msaMeaning = (sense.gloss_ar && sense.gloss_ar !== '—') ? sense.gloss_ar : e.entry_text;
    const targetAr = D.norm(sense.gloss_ar && sense.gloss_ar !== '—' ? sense.gloss_ar : '');
    const targetEn = (sense.gloss_en || '').trim().toLowerCase();

    $('wcTitle').textContent = `كيف يُقال «${msaMeaning}» في باقي الدول؟`;

    // 1. Start with any static equiv values
    const byRegion = new Map(Object.entries(e.equiv || {}));

    // 2. Dynamically find other entries in D.ENTRIES sharing the same meaning
    if (targetAr || targetEn) {
      for (const other of D.ENTRIES) {
        if (other.id === e.id) continue;
        const matched = (other.senses || []).some(s => {
          const sAr = D.norm(s.gloss_ar && s.gloss_ar !== '—' ? s.gloss_ar : '');
          const sEn = (s.gloss_en || '').trim().toLowerCase();
          return (targetAr && sAr && sAr === targetAr) || (targetEn && sEn && sEn === targetEn);
        });
        if (!matched) continue;

        for (const r of D.entryRegions(other)) {
          if (!byRegion.has(r)) {
            byRegion.set(r, other.entry_text);
          } else if (!byRegion.get(r).split(' / ').includes(other.entry_text)) {
            byRegion.set(r, `${byRegion.get(r)} / ${other.entry_text}`);
          }
        }
      }
    }

    const eq = [...byRegion.entries()];
    $('wcBody').innerHTML = `
      ${eq.length ? `
        <div style="display:grid;gap:8px;margin-bottom:14px">
          ${eq.map(([region, word]) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border:1px solid var(--line);border-radius:10px">
              <span class="badge">${D.REGIONS[region] || D.esc(region)}</span>
              <strong style="font-size:1.1em">${D.esc(word)}</strong>
            </div>
          `).join('')}
        </div>` : `<p class="hint" style="margin-bottom:10px">لا توجد مقابلات مسجّلة في قاعدة البيانات بعد.</p>`}
      <button type="button" class="btn primary" id="wcAiFill"
        data-word="${D.esc(e.entry_text)}"
        data-meaning="${D.esc(msaMeaning)}">
        توليد المقابلات بالذكاء الاصطناعي
      </button>
      <div id="wcAiResults" style="display:grid;gap:8px;margin-top:12px"></div>`;

    $('wordCompareDialog').showModal();
  }

  if ($('nwAiFill')) {
    $('nwAiFill').addEventListener('click', () => runAiAutoFill($('nwWord').value));
  }

  /* ============ STARTUP ============ */
  paintTheme();
  paintAuth();
  A.refreshMe().then(() => paintAuth());
  if (M && M.init) {
    M.init({
      onMapPick: mapPick,
      onPickCity: cc => navigate([cc]),
      onReset: () => navigate([]),
      getToneOk: () => toneOk
    });
  }
  initPalette();
  U.renderHero(hero);
  setPlaying(hero.playing);
  U.renderWod();
  render();

  D.loadFromApi().then(loaded => {
    if (loaded) {
      U.renderHero(hero);
      U.renderWod();
      render();
      toast('تم تحميل البيانات الحية من الخادم');
    }
  });
})();