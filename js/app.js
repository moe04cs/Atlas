/* ============ js/app.js ============
 * Application controller:
 * - Owns central state (filters, map drill-down, open entry, focus, Command Palette, Explore/Compare)
 * - Coordinates AtlasData, AtlasMap, and AtlasUI
 * - Handles all user events, keyboard shortcuts, forms, theme toggle, and Render API startup fetch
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
    compareOrder: D.MEANINGS.map((_, i) => i)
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
    const activeSense = openEntry ? openEntry.senses[senseIndex(openEntry)] : null;

    U.renderFilters(state, found, vis, toneOk);
    U.renderList(state, vis, senseIndex, senseOk);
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

  const isArabicText = str => /[\u0600-\u06FF]/.test(str || '');

  function previewPalette(i) {
    if (!$('pList') || !$('pCard')) return;
    pSel = i;
    $('pList').querySelectorAll('button').forEach((b, n) => b.setAttribute('aria-current', n === i));
    const e = pHits[i];
    if (!e) { $('pCard').innerHTML = ''; return; }
    if ($('pCard').dataset.id === e.id && $('pCard').firstChild) return;
    $('pCard').dataset.id = e.id;
    const codes = [...new Set(e.senses.flatMap(s => s.countries || []))];

    const sensesHtml = e.senses.map(s => {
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

      return `<div class="sn">
        <div class="sn-head">${mainMeaning} <span class="badge plain">${D.esc(s.tone || 'محايد')}</span></div>
        ${subEn}
      </div>`;
    }).join('');

    $('pCard').innerHTML = `<article class="win">
      <header><strong>${D.esc(e.entry_text)}</strong><span>${D.entryRegions(e).map(r => `<span class="badge">${D.REGIONS[r]}</span>`).join(' ')}</span></header>
      <div class="in">
        ${M.miniMap ? M.miniMap(codes) : ''}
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
  function openNewWordModal() {
    if (!A.isLoggedIn()) {
      openAuthModal('login');
      toast('يرجى تسجيل الدخول لإضافة كلمة جديدة');
      return;
    }
    $('newWordForm').reset();
    $('nwErr').hidden = true;
    $('nwCountry').innerHTML = Object.entries(D.COUNTRIES).map(([c, [n]]) => `<option value="${c}">${n}</option>`).join('');
    $('nwTone').innerHTML = D.TONES.map(t => `<option value="${t}">${t}</option>`).join('');
    $('suggestNew').showModal();
  }

  let sugFor = null;
  function syncSugType() {
    const ex = $('sType').value === 'example';
    $('msaField').hidden = $('enField').hidden = !ex;
    $('sTextLabel').textContent = ex ? 'الجملة بالعامية' : 'صِف التصحيح';
  }

  function openSuggestModal(id) {
    if (!A.isLoggedIn()) {
      openAuthModal('login');
      toast('يرجى تسجيل الدخول لاقتراح تعديل أو مثال');
      return;
    }
    const e = D.ENTRIES.find(x => x.id === id);
    if (!e) return;
    sugFor = { id, sense: senseIndex(e) };
    $('sugForm').reset();
    $('sErr').hidden = true;
    $('sugTitle').textContent = `مساهمة في «${e.entry_text}»`;
    const own = (e.senses[sugFor.sense] && e.senses[sugFor.sense].countries[0]) || 'JO';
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
    if (on) {
      heroTimer = setInterval(() => {
        const h = $('hero'), box = h.getBoundingClientRect();
        if (!document.hidden && box.bottom > 0 && !h.matches(':hover') && !h.contains(document.activeElement)) {
          showSlide(1 - hero.slide);
        }
      }, 8000);
    }
  }

  /* ============ EVENT WIRING ============ */
  function openFilters(on) {
    $('filters').hidden = !on;
    $('filterBtn').setAttribute('aria-expanded', on);
  }

  document.addEventListener('click', ev => {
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
      const clickedVote = Number(voteBtn.dataset.vote);
      const nextVote = voteBtn.classList.contains('active') ? 0 : clickedVote;

      A.authFetch(`/entries/${entryId}/vote`, {
        method: 'POST',
        body: JSON.stringify({ vote: nextVote })
      }).then(async res => {
        if (!res.ok) return toast('تعذّر تسجيل التصويت');
        const data = await res.json();
        const group = voteBtn.closest('.vote-group');
        group.querySelector('[data-up]').textContent = data.upvotes;
        group.querySelector('[data-down]').textContent = data.downvotes;
        group.querySelector('[data-vote="1"]').classList.toggle('active', data.myVote === 1);
        group.querySelector('[data-vote="-1"]').classList.toggle('active', data.myVote === -1);
      });
      return;
    }

    const reportBtn = ev.target.closest('[data-report]');
    if (reportBtn) {
      if (!A.isLoggedIn()) {
        openAuthModal('login');
        toast('يرجى تسجيل الدخول للإبلاغ');
        return;
      }
      const reason = prompt('ما سبب الإبلاغ عن هذه الكلمة؟ (مثال: معنى خاطئ، كلمة مكررة، محتوى غير لائق)');
      if (!reason || reason.trim().length < 3) return;

      A.authFetch(`/entries/${reportBtn.dataset.report}/report`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim() })
      }).then(res => {
        if (res.ok) toast('تم إرسال البلاغ للمراجعة، شكراً لك');
        else toast('تعذّر إرسال البلاغ');
      });
      return;
    }

    const t = ev.target.closest('[data-toggle],[data-sense],[data-suggest],[data-goto],[data-reset],[data-close],[data-nav],[data-country],[data-open-new],[data-cmp-shuffle],[data-more],[data-ft],[data-fc],[data-fr],[data-fx],[data-fd]');
    if (!t) return;
    const d = t.dataset;

    if (d.toggle) {
      state.open = state.focus = state.open === d.toggle ? null : d.toggle;
      render();
      const btn = $('list').querySelector(`[data-toggle="${d.toggle}"]`);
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
    else if (t.hasAttribute('data-close')) t.closest('dialog').close();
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
    else if (t.hasAttribute('data-fd')) { openFilters(false); $('split').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else if (t.hasAttribute('data-cmp-shuffle')) { explore.compareOrder.sort(() => Math.random() - 0.5); U.renderExplore(explore); }
    else if (t.hasAttribute('data-more')) { state.limit += 100; render(); }
    
  });

  // Hero clicks
  $('hero').addEventListener('click', ev => {
    const t = ev.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.slide != null) showSlide(+d.slide);
    else if (d.hm != null) { hero.m = +d.hm; U.renderHero(hero); }
    else if (d.hr != null) { hero.r = +d.hr; U.renderHero(hero); }
    else if (d.hp != null) { hero.p = +d.hp; U.renderHero(hero); }
    else if (d.show) { state.tones.clear(); navigate(D.countriesOf(d.show)); $('split').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });

  // Filter toggle & Header buttons
  $('filterBtn').addEventListener('click', () => openFilters($('filters').hidden));
  if ($('openNewWord')) $('openNewWord').addEventListener('click', openNewWordModal);
  if ($('openExplore')) {
    $('openExplore').addEventListener('click', () => {
      explore.tab = 'compare';
      U.renderExplore(explore);
      $('explore').showModal();
    });
  }
  if ($('exploreBody')) {
    $('exploreBody').addEventListener('change', ev => {
      if (ev.target.id === 'cmpA') { explore.regA = ev.target.value; U.renderExplore(explore); }
      if (ev.target.id === 'cmpB') { explore.regB = ev.target.value; U.renderExplore(explore); }
    });
  }

  // Forms
  if ($('newWordForm')) {
    $('newWordForm').addEventListener('submit', async ev => {
      ev.preventDefault();
      const word = $('nwWord').value.trim();
      const city = $('nwCity').value.trim() || null;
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
        city,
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
  }

  if ($('sType')) $('sType').addEventListener('change', syncSugType);
  if ($('sugForm')) {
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
        sense: sugFor.sense,
        text,
        msa: ex ? msa : '',
        en: ex && $('sEn') ? $('sEn').value.trim() : ''
      });
      $('suggest').close();
      render();
      toast('أُضيف الاقتراح إلى البطاقة');
    });
  }

  // Keyboard shortcuts
  document.addEventListener('keydown', ev => {
    const el = ev.target;
    if (ev.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(el.tagName) && !document.querySelector('dialog[open]')) {
      ev.preventDefault();
      openPalette();
    } else if (ev.key === 'Escape' && !$('filters').hidden) {
      openFilters(false);
      $('filterBtn').focus();
    } else if (el.matches('.tab') && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
      ev.preventDefault();
      const tabs = [...el.parentNode.children];
      tabs[(tabs.indexOf(el) + (ev.key === 'ArrowLeft' ? 1 : -1) + tabs.length) % tabs.length].click();
    }
  });

// AFTER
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
    $('theme').setAttribute('aria-label', light ? 'الوضع الداكن' : 'الوضع الفاتح');
    const pref = A.getThemePref();
    document.querySelectorAll('[data-theme-pref]').forEach(b =>
      b.setAttribute('aria-pressed', b.dataset.themePref === pref)
    );
  }
  $('theme').addEventListener('click', () => {
    const next = root.dataset.theme === 'light' ? 'dark' : 'light';
    A.setThemePref(next);
    paintTheme();
  });

  /* ============ AUTH & PROFILE DRAWER ============ */
  const ROLE_LABELS = { USER: 'مستخدم', MODERATOR: 'مشرف', ADMIN: 'مدير' };
  let authMode = 'login';

  function setAuthMode(mode) {
    authMode = mode;
    const isReg = mode === 'register';
    $('authTitle').textContent = isReg ? 'إنشاء حساب جديد' : 'تسجيل الدخول';
    $('authSubmit').textContent = isReg ? 'إنشاء الحساب' : 'تسجيل الدخول';
    $('authUsernameField').hidden = !isReg;
    $('authPassword').setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
    $('authErr').hidden = true;
    document.querySelectorAll('[data-auth-tab]').forEach(b =>
      b.setAttribute('aria-pressed', b.dataset.authTab === mode)
    );
  }

  function openAuthModal(mode = 'login') {
    $('authForm').reset();
    setAuthMode(mode);
    $('authDialog').showModal();
  }

  function paintAuth() {
    const u = A.getUser();
    const logged = !!u;
    $('openAuth').hidden = logged;
    $('openProfile').hidden = !logged;
    if (!logged) {
      closeDrawer();
      return;
    }
    $('headerUsername').textContent = u.username;
    $('profUsername').textContent = u.username;
    $('profEmail').textContent = u.email;
    $('profRole').textContent = ROLE_LABELS[u.role] || u.role;

    const pts = u.points || 0;
    const pct = Math.min(100, Math.round((pts / 50) * 100));
    $('profPoints').textContent = `${pts} / 50`;
    $('profPointsBar').style.width = `${pct}%`;
    $('profPointsHint').textContent = u.role === 'USER'
      ? (pts >= 50 ? 'مؤهّل للترقية إلى مشرف!' : `يتبقى ${50 - pts} نقطة للترقية إلى مشرف.`)
      : 'لديك صلاحيات إشراف في الأطلس.';
    paintTheme();
  }
  async function loadModQueue() {
  const u = A.getUser();
  const isMod = u && (u.role === 'MODERATOR' || u.role === 'ADMIN');
  $('modSection').hidden = !isMod;
  if (!isMod) return;

  try {
    const res = await A.authFetch('/mod/pending');
    if (!res.ok) return;
    const items = await res.json();
    const list = $('modList');
    list.innerHTML = '';
    $('modEmpty').hidden = items.length > 0;

    items.forEach(item => {
      const row = document.createElement('div');
      row.className = 'mod-item';
      row.innerHTML = `
        <div>
          <strong>${item.headword}</strong>
          <div class="hint">${item.submittedByUsername || 'مستخدم'}</div>
        </div>
        <div class="mod-actions">
          <button type="button" class="btn primary" data-mod-approve="${item.entryId}">قبول</button>
          <button type="button" class="btn" data-mod-reject="${item.entryId}">رفض</button>
        </div>
      `;
      list.appendChild(row);
    });

    list.querySelectorAll('[data-mod-approve]').forEach(btn =>
      btn.addEventListener('click', async () => {
        await A.authFetch(`/mod/entries/${btn.dataset.modApprove}/approve`, { method: 'POST' });
        toast('تم قبول الكلمة');
        loadModQueue();
      })
    );
    list.querySelectorAll('[data-mod-reject]').forEach(btn =>
      btn.addEventListener('click', async () => {
        await A.authFetch(`/mod/entries/${btn.dataset.modReject}/reject`, { method: 'POST' });
        toast('تم رفض الكلمة');
        loadModQueue();
      })
    );
  } catch (e) {
    console.warn('Could not load moderation queue.', e);
  }
}

  function openDrawer() {
    $('profileDrawer').hidden = false;
    $('drawerBackdrop').hidden = false;
    paintAuth();
    loadModQueue();
  }

  function closeDrawer() {
    $('profileDrawer').hidden = true;
    $('drawerBackdrop').hidden = true;
  }

  $('openAuth').addEventListener('click', () => openAuthModal('login'));
  $('openProfile').addEventListener('click', openDrawer);
  $('closeDrawer').addEventListener('click', closeDrawer);
  $('drawerBackdrop').addEventListener('click', closeDrawer);
  $('logoutBtn').addEventListener('click', () => {
    A.logout();
    paintAuth();
    toast('تم تسجيل الخروج');
  });

  document.querySelectorAll('[data-auth-tab]').forEach(btn =>
    btn.addEventListener('click', () => setAuthMode(btn.dataset.authTab))
  );
  document.querySelectorAll('[data-theme-pref]').forEach(btn =>
    btn.addEventListener('click', async () => {
      await A.setThemePref(btn.dataset.themePref);
      paintTheme();
    })
  );

  $('authForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const email = $('authEmail').value.trim();
    const password = $('authPassword').value;
    const username = $('authUsername').value.trim();
    $('authErr').hidden = true;
    $('authSubmit').disabled = true;

    try {
      if (authMode === 'register') {
        await A.register(username, email, password);
        toast('تم إنشاء الحساب وتسجيل الدخول');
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

  /* ============ STARTUP ============ */
  paintTheme();
  paintAuth();
  A.refreshMe().then(() => paintAuth());  M.init({
    onMapPick: mapPick,
    onPickCity: cc => navigate([cc]),
    onReset: () => navigate([]),
    getToneOk: () => toneOk
  });
  initPalette();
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
