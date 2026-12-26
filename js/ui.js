/* ============ js/ui.js ============
 * Pure rendering functions for:
 * 1. Hero slides & Word of the Day
 * 2. Filter dropdown & active filter pills
 * 3. Expandable Entry Cards (with sense tabs & examples carousel)
 * 4. Blurred Spotlight Search list + Windows-like hover preview card
 * 5. Explore & Compare modal (Side-by-side Dialect Compare + Interactive Quiz)
 */
window.AtlasUI = (function () {
  'use strict';

  const D = window.AtlasData;
  const $ = id => document.getElementById(id);
  const countryName = c => (D.COUNTRIES[c] ? D.COUNTRIES[c][0] : c);
  const regionName = r => (D.REGIONS[r] ? D.REGIONS[r] : r);
  /* ---- SHARED HELPER: BUILD DYNAMIC COMPARE PAIRS FROM LIVE ENTRIES ---- */
  function buildComparePairs(regA, regB) {
    if (regA === regB) return [];
    const byMeaning = new Map();
    D.ENTRIES.forEach(e => {
      const s = e.senses && e.senses[0];
      if (!s) return;
      const key = ((s.gloss_en || s.gloss_ar || '').trim()).toLowerCase();
      if (!key || key === '—') return;
      if (!byMeaning.has(key)) byMeaning.set(key, {});
      const bucket = byMeaning.get(key);
      D.entryRegions(e).forEach(r => {
        if (!bucket[r]) bucket[r] = e;
      });
    });

    const pairs = [];
    byMeaning.forEach((bucket, key) => {
      const a = bucket[regA];
      const b = bucket[regB];
      if (a && b && a.id !== b.id) {
        const sA = a.senses[0];
        const sB = b.senses[0];
        pairs.push({
          name: sA.gloss_ar || key,
          wordA: a.entry_text,
          exA: (sA.examples && sA.examples[0] && sA.examples[0].dialect) || sA.gloss_ar || '',
          wordB: b.entry_text,
          exB: (sB.examples && sB.examples[0] && sB.examples[0].dialect) || sB.gloss_ar || ''
        });
      }
    });
    return pairs;
  }

  /* ---- 1. HERO & WORD OF THE DAY ---- */
  function renderHero(hero) {
    if (!$('hTitle') || !D.MEANINGS || !D.MEANINGS.length) return;
    const M = D.MEANINGS[hero.m % D.MEANINGS.length];
    const P = D.PAIRS && D.PAIRS.length ? D.PAIRS[hero.p % D.PAIRS.length] : null;

    $('hTitle').textContent = `كيف تقول «${M.name}»؟`;
    if ($('hMeanings')) {
      $('hMeanings').innerHTML = D.MEANINGS.map((x, i) =>
        `<button type="button" class="chip" data-hm="${i}" aria-pressed="${i === hero.m}">${D.esc(x.name)}</button>`
      ).join('');
    }
    if ($('hWords')) {
      $('hWords').innerHTML = M.w.map((w, i) =>
        `<button type="button" data-hr="${i}" aria-pressed="${i === hero.r}"><strong>${D.esc(w)}</strong><small>${D.REGIONS[D.RKEYS[i]]}</small></button>`
      ).join('');
    }
    if ($('hEx')) {
      $('hEx').innerHTML = `<span>«${D.esc(M.ex[hero.r] || '')}»</span><button type="button" class="h-link" data-show="${D.RKEYS[hero.r]}">مداخل ${D.REGIONS[D.RKEYS[hero.r]]} في الأطلس</button>`;
    }

    if (P && $('hDuo')) {
      const pairEntry = D.ENTRIES.find(e => e.id === P.id || D.norm(e.entry_text) === D.norm(P.word || P.id));
      const word = P.word || (pairEntry ? pairEntry.entry_text : P.id);
      const side = x => `<div class="h-side"><small>${D.esc(x[0])}</small><h3>${D.esc(x[1])}</h3><p>«${D.esc(x[2])}»</p>${pairEntry ? `<button type="button" class="h-link" data-goto="${pairEntry.id}" data-goto-sense="${x[3]}">اعرض هذا المعنى</button>` : ''}</div>`;
      $('hDuo').innerHTML = side(P.a) + `<div class="h-big">${D.esc(word)}</div>` + side(P.b);
    }
    if (D.PAIRS && $('hPairs')) {
      $('hPairs').innerHTML = D.PAIRS.map((y, i) =>
        `<button type="button" class="chip" data-hp="${i}" aria-pressed="${i === hero.p}">${D.esc(y.word || y.id)}</button>`
      ).join('');
    }
  }

  function renderWod() {
    if (!D.ENTRIES.length || !$('wod')) return;
    const d = new Date();
    const idx = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5) % D.ENTRIES.length;
    const e = D.ENTRIES[idx];
    $('wod').innerHTML = `كلمة اليوم<strong>${D.esc(e.entry_text)}</strong><button type="button" class="h-link" data-goto="${e.id}">اعرض المدخل</button>`;
  }

  /* ---- 2. FILTERS & ACTIVE PILLS ---- */
  function renderFilters(state, found, visible, toneOk) {
    if (!$('filters')) return;
    const n = state.countries.size + state.tones.size;
    if ($('fCount')) {
      $('fCount').textContent = n;
      $('fCount').hidden = !n;
    }
    if ($('filterBtn')) $('filterBtn').classList.toggle('has', !!n);

    const opt = (attr, val, label, on, count) =>
      `<button type="button" class="opt" ${attr}="${val}" aria-pressed="${on}"${!count && !on ? ' disabled' : ''}>${label}<small>${count}</small></button>`;
    const inCountries = s => !state.countries.size || (s.countries || []).some(c => state.countries.has(c));

    const panel = $('filters');
    const top = panel.scrollTop;
    panel.innerHTML = `
      <h3>النبرة</h3>
      <div class="opts">${D.TONES.map(t => opt('data-ft', t, t, state.tones.has(t), found.filter(e => (e.senses || []).some(s => s.tone === t && inCountries(s))).length)).join('')}</div>
      <div class="f-countries">
        <h3>الدولة</h3>
        ${D.RKEYS.map(r => `
          <div class="f-row">
            <button type="button" class="f-region" data-fr="${r}">${D.REGIONS[r]}</button>
            <div class="opts">${Object.entries(D.COUNTRIES).filter(([, v]) => v[1] === r).map(([c, [name]]) =>
              opt('data-fc', c, name, state.countries.has(c), found.filter(e => (e.senses || []).some(s => toneOk(s) && (s.countries || []).includes(c))).length)
            ).join('')}</div>
          </div>`).join('')}
      </div>
      <div class="f-foot">
        <button type="button" class="btn" data-fx>مسح الكل</button>
        <button type="button" class="btn primary" data-fd>عرض النتائج (${visible.length})</button>
      </div>`;
    panel.scrollTop = top;

    if ($('active')) {
      const hasActive = state.countries.size > 0 || state.tones.size > 0;
      $('active').innerHTML = hasActive ? [
        ...[...state.tones].map(t => `<button type="button" class="opt" data-ft="${t}">${t} ×</button>`),
        ...[...state.countries].map(c => `<button type="button" class="opt" data-fc="${c}">${countryName(c)} ×</button>`),
        '<button type="button" class="h-link" data-fx>مسح الكل</button>'
      ].join('') : '';
      $('active').hidden = !hasActive;
    }
  }

  /* ---- 3. ENTRY CARDS ---- */
  function senseHTML(e, i, state) {
    const s = (e.senses || [])[i];
    if (!s) return '';
    const q = state.q;

    const sortedExamples = [...(s.examples || [])].sort((a, b) =>
      countryName(a.country).localeCompare(countryName(b.country), 'ar')
    );

const exCountries = [...new Set(sortedExamples.map(x => x.country).filter(Boolean))];
    const exFilterHtml = exCountries.length > 1
      ? `<div class="ex-filter-row" data-ex-filter-group>
          <button type="button" class="opt" data-ex-filter="ALL" aria-pressed="true">الكل (${sortedExamples.length})</button>
          ${exCountries.map(code => {
            const cnt = sortedExamples.filter(x => x.country === code).length;
            return `<button type="button" class="opt" data-ex-filter="${code}" aria-pressed="false">${D.esc(countryName(code))} (${cnt})</button>`;
          }).join('')}
        </div>`
      : '';

    const examplesHtml = sortedExamples.length
      ? `${exFilterHtml}<div class="ex-carousel" data-ex-carousel data-ex-idx="0" data-ex-country="ALL">
          ${sortedExamples.length > 1 ? `
            <div class="ex-nav">
              <button type="button" class="btn square ex-btn" data-ex-prev aria-label="المثال السابق">›</button>
              <span class="hint ex-counter">1 / ${sortedExamples.length}</span>
              <button type="button" class="btn square ex-btn" data-ex-next aria-label="المثال التالي">‹</button>
            </div>
          ` : ''}
          ${sortedExamples.map((x, idx) => `<div class="ex" data-ex-slide="${idx}" data-ex-country="${D.esc(x.country || '')}"${idx === 0 ? '' : ' hidden'}>
            <div class="d"><span class="k">العامية (${countryName(x.country)})</span><p>${D.hl(x.dialect || '', q)}</p></div>
            <div><span class="k">الفصحى</span><p>${D.hl(x.msa_translation || '', q)}</p></div>
            ${x.en ? `<div class="en" lang="en"><span class="k">الإنجليزية</span><p>${D.hl(x.en, q)}</p></div>` : ''}
          </div>`).join('')}
        </div>`
      : '';

    return `<div class="sense" role="tabpanel" id="p-${e.id}" aria-labelledby="t-${e.id}-${i}">
      <div class="gloss"><strong>${D.hl(s.gloss_ar || '—', q)}</strong><span class="ltr" lang="en">${D.hl(s.gloss_en || '', q)}</span></div>
      <div class="sense-meta">
        <span class="meta-pill pos">${D.esc(s.pos || 'تعبير')}</span>
        <span class="meta-pill tone">${D.esc(s.tone || 'محايد')}</span>
      </div>
      <div class="used">
        <span class="used-label">يُستعمل في:</span>
        ${(s.countries || []).map(c => `<span class="badge${state.countries.has(c) ? '' : ' plain'}">${countryName(c)}</span>`).join('')}
      </div>
      ${examplesHtml}
    </div>`;
  }

  function renderList(state, visible, senseIndex, senseOk) {
    if ($('count')) $('count').textContent = `${D.entryCount(visible.length)} من ${D.ENTRIES.length}`;
    if (!$('list')) return;
    if (!visible.length) {
      $('list').innerHTML = `<div class="empty">
        <p>لا يوجد مدخل يطابق ${state.q ? `«${D.esc(state.q)}»` : 'هذه التصفية'}.</p>
        <p class="hint">يمكنك اقتراح هذه الكلمة لتُضاف إلى الأطلس.</p>
        <div style="display:flex;gap:8px;justify-content:center;margin-top:12px">
          <button type="button" class="btn" data-reset>أظهر كل المداخل</button>
          <button type="button" class="btn primary" data-open-new>اقترح كلمة جديدة</button>
        </div>
      </div>`;
      return;
    }

    const limit = state.limit || 100;
    let slice = visible.slice(0, limit);
    if (state.open && !slice.some(e => e.id === state.open)) {
      const target = visible.find(e => e.id === state.open);
      if (target) slice = [target, ...slice];
    }

    $('list').innerHTML = slice.map(e => {
      const open = state.open === e.id;
      const i = senseIndex(e);
      const activeS = (e.senses && e.senses[i]) || { gloss_ar: '—' };
      const q = state.q;
      const eq = Object.entries(e.equiv || {});
      const mine = state.suggestions[e.id] || [];
      return `<article class="card${open ? ' open' : ''}" id="c-${e.id}">
        <button type="button" class="card-head" data-toggle="${e.id}" aria-expanded="${open}">
          <span class="word">${D.hl(e.entry_text, q)}</span>
          <span class="sum">
            <div>${D.hl(activeS.gloss_ar || '—', q)}${e.senses.length > 1 ? ` <span class="hint">(${e.senses.length === 2 ? 'معنيان' : e.senses.length + ' معانٍ'})</span>` : ''}</div>
            <div class="badges">
              ${e.pending ? '<span class="badge warn">قيد المراجعة</span>' : ''}
              ${e.aiSuggested ? '<span class="badge plain">مقترح بالذكاء الاصطناعي</span>' : ''}
              ${D.entryRegions(e).map(r => `<span class="badge">${D.REGIONS[r]}</span>`).join('')}
            </div>
          </span>
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
        </button>
        ${open ? `<div class="card-body">
          <div style="display:flex;justify-content:flex-end;margin-top:10px">
            <button type="button" class="btn" data-compare-word="${e.id}">قارن في الدول</button>
          </div>
          <dl class="meta">
            ${e.normalized && e.normalized !== '—' ? `<dt>الصيغة المعيارية</dt><dd>${D.esc(e.normalized)}</dd>` : ''}
            ${e.root && e.root !== '—' ? `<dt>الجذر</dt><dd>${D.esc(e.root)}</dd>` : ''}
            ${e.origin ? `<dt>الأصل</dt><dd>${renderCities(e.origin)}</dd>` : ''}
          </dl>
          <div class="tabs" role="tablist" aria-label="المعاني">
            ${e.senses.map((s, n) => `<button type="button" role="tab" class="tab${senseOk(s) ? '' : ' off'}" id="t-${e.id}-${n}" aria-controls="p-${e.id}" aria-selected="${n === i}" data-sense="${n}" data-id="${e.id}">${n + 1}. ${D.esc((s.gloss_ar || '—').split('،')[0])}</button>`).join('')}
          </div>
          ${senseHTML(e, i, state)}${eq.length ? `<div class="equiv">مقابلات المعنى الأساسي في مناطق أخرى<ul>${eq.map(([r, w]) => `<li class="${state.drillRegion === r ? 'on' : ''}"><small>${D.REGIONS[r]}</small>${D.esc(w)}</li>`).join('')}</ul></div>` : ''}
          ${mine.map(m => `<div class="pending"><span class="badge plain">اقتراحك، قيد المراجعة</span> <span class="hint">${m.kind} · ${countryName(m.country)}</span><p>${D.esc(m.text)}</p>${m.msa ? `<p class="hint">الفصحى: ${D.esc(m.msa)}</p>` : ''}</div>`).join('')}
          <div class="card-actions">
            <div class="vote-group" data-entry-id="${e.entryId || e.id}">
              <button type="button" class="vote-btn${e.myVote === 1 ? ' active' : ''}" data-vote="1" data-id="${e.entryId || e.id}" aria-label="تأييد">
                ▲ <span data-up>${e.upvotes || 0}</span>
              </button>
              <button type="button" class="vote-btn${e.myVote === -1 ? ' active down' : ''}" data-vote="-1" data-id="${e.entryId || e.id}" aria-label="معارضة">
                ▼ <span data-down>${e.downvotes || 0}</span>
              </button>
              <button type="button" class="vote-btn report" data-report="${e.entryId || e.id}" aria-label="إبلاغ">
                إبلاغ
              </button>
            </div>
            <button type="button" class="btn" data-suggest="${e.id}">اقترح تعديلاً أو أضف مثالاً</button>
          </div>
        </div>` : ''}
      </article>`;
    }).join('') + (visible.length > limit
      ? `<button type="button" class="btn" data-more style="justify-self:center;margin-top:8px">عرض المزيد (${visible.length - limit} متبقي)</button>`
      : '');
  }

  function renderCities(originStr) {
    if (!originStr) return '';
    const raw = String(originStr).trim();
    if (!raw.startsWith('المدن المسجّلة:')) {
      return D.esc(raw);
    }
    const list = raw
      .replace(/^المدن المسجّلة:\s*/, '')
      .split(/[،,]/)
      .map(s => s.trim())
      .filter(Boolean);

    if (!list.length) return '';
    const limit = 4;
    if (list.length <= limit) return D.esc(list.join('، '));

    const preview = D.esc(list.slice(0, limit).join('، '));
    const rest = D.esc(list.slice(limit).join('، '));
    const moreCount = list.length - limit;

    return `<span class="cities-preview">${preview}</span><span class="cities-rest" hidden>، ${rest}</span> <button type="button" class="cities-more" data-cities-toggle="${moreCount}">+${moreCount} مدينة</button>`;
  }

  /* ---- 4. BLURRED SPOTLIGHT SEARCH + WINDOWS-LIKE HOVER PREVIEW ---- */
  function renderSpotlight(items, activeId, q) {
    if (!$('spotList') || !$('spotPreview')) return;
    if ($('spotCount')) $('spotCount').textContent = `${D.entryCount(items.length)} مطابقة`;
    if (!items.length) {
      $('spotList').innerHTML = `<div class="empty" style="margin:12px"><p>لا توجد نتائج مطابقة.</p><button type="button" class="btn primary" data-open-new style="margin-top:10px">اقترح هذه الكلمة</button></div>`;
      $('spotPreview').innerHTML = '';
      return;
    }

    const current = items.find(e => e.id === activeId) || items[0];
    $('spotList').innerHTML = items.slice(0, 50).map(e => `
      <button type="button" class="spot-item${e.id === current.id ? ' active' : ''}" data-spot-id="${e.id}" role="option" aria-selected="${e.id === current.id}">
        <span>
          <strong>${D.hl(e.entry_text, q)}</strong>
          <small>${D.esc((e.senses[0] && e.senses[0].gloss_ar) || '—')}</small>
        </span>
        <span class="badge">${D.REGIONS[D.entryRegions(e)[0]] || ''}</span>
      </button>`).join('');

    const s = current.senses[0] || { gloss_ar: '—', gloss_en: '', pos: 'تعبير', tone: 'محايد', countries: [], examples: [] };
    const ex = (s.examples || [])[0];
    $('spotPreview').innerHTML = `
      <div class="win-card">
        <div class="win-bar">
          <span>معاينة سريعة — ${D.entryRegions(current).map(r => D.REGIONS[r]).join('، ')}</span>
          <span>انقر على الكلمة لفتحها وتكبير الخريطة</span>
        </div>
        <div class="win-body">
          <div class="win-word">${D.hl(current.entry_text, q)}</div>
          <p style="font-size:17px;font-weight:600;margin-top:4px">${D.hl(s.gloss_ar, q)}</p>
          <p class="ltr hint" lang="en">${D.hl(s.gloss_en || '', q)}</p>
          <div class="used" style="margin-top:10px">
            <span class="badge plain">${D.esc(s.pos)}</span>
            <span class="badge plain">${D.esc(s.tone)}</span>
            ${(s.countries || []).map(c => `<span class="badge">${countryName(c)}</span>`).join('')}
          </div>
          ${ex ? `<div class="ex" style="grid-template-columns:1fr;margin-top:12px">
            <div class="d"><span class="k">مثال (${countryName(ex.country)})</span><p>${D.hl(ex.dialect, q)}</p></div>
            <div><span class="k">الفصحى</span><p>${D.hl(ex.msa_translation, q)}</p></div>
          </div>` : ''}
          <div style="margin-top:14px;display:flex;justify-content:flex-end">
            <button type="button" class="btn primary" data-spot-open="${current.id}">افتح المدخل وقرّب الخريطة</button>
          </div>
        </div>
      </div>`;
  }

  /* ---- 5. EXPLORE & COMPARE MODAL (COMPARE + QUIZ) ---- */
  function renderExplore(exploreState) {
    const body = $('exploreBody');
    if (!body) return;
    document.querySelectorAll('[data-etab]').forEach(b =>
      b.setAttribute('aria-pressed', b.dataset.etab === exploreState.tab)
    );

    if (exploreState.tab === 'compare') {
      const a = exploreState.regA, b = exploreState.regB;
      const idxA = D.RKEYS.indexOf(a), idxB = D.RKEYS.indexOf(b);
      const opts = sel => D.RKEYS.map(r => `<option value="${r}"${r === sel ? ' selected' : ''}>${D.REGIONS[r]}</option>`).join('');

      const livePairs = buildComparePairs(a, b);
      const fallbackRows = exploreState.compareOrder
        .map(i => D.MEANINGS[i])
        .filter(Boolean)
        .map(m => ({
          name: m.name,
          wordA: m.w[idxA],
          exA: m.ex[idxA],
          wordB: m.w[idxB],
          exB: m.ex[idxB]
        }));

      const shuffledLive = [...livePairs].sort(() => Math.random() - 0.5).slice(0, 4);
      const rows = shuffledLive.length >= 4
        ? shuffledLive
        : [...shuffledLive, ...fallbackRows].slice(0, 4);

      body.innerHTML = `
        <div class="compare-pick">
          <select id="cmpA" aria-label="المنطقة الأولى">${opts(a)}</select>
          <span class="badge plain">مقابل</span>
          <select id="cmpB" aria-label="المنطقة الثانية">${opts(b)}</select>
        </div>
        <div style="display:flex;justify-content:flex-end;margin-bottom:12px">
          <button type="button" class="btn" data-cmp-shuffle>تبديل عشوائي للكلمات</button>
        </div>
        ${rows.map(m => `
          <div class="compare-row">
            <div><strong>${D.esc(m.wordA)}</strong><div class="hint">«${D.esc(m.exA)}»</div></div>
            <span class="badge">${D.esc(m.name)}</span>
            <div style="text-align:end"><strong>${D.esc(m.wordB)}</strong><div class="hint">«${D.esc(m.exB)}»</div></div>
          </div>`).join('')}`;
      return;
    }

    if (!exploreState.quizStarted) {
      body.innerHTML = `
        <div class="quiz-box">
          <h3>اختر اللهجة التي تريد اختبار نفسك فيها</h3>
          <p class="hint" style="margin-top:4px">يمكنك اختيار منطقة محددة أو اختبار نفسك في جميع اللهجات العربية.</p>
          <div class="opts" style="justify-content:center;margin-top:16px">
            <button type="button" class="opt" data-quiz-reg="all" aria-pressed="${exploreState.quizRegion === 'all'}">كل اللهجات</button>
            ${D.RKEYS.map(r => `<button type="button" class="opt" data-quiz-reg="${r}" aria-pressed="${exploreState.quizRegion === r}">${D.REGIONS[r]}</button>`).join('')}
          </div>
          <div style="margin-top:20px">
            <button type="button" class="btn primary" data-quiz-start>ابدأ الاختبار</button>
          </div>
        </div>`;
      return;
    }

    const q = exploreState.quiz;
    body.innerHTML = `
      <div class="quiz-box">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <span class="badge">${exploreState.quizRegion === 'all' ? 'كل اللهجات' : D.REGIONS[exploreState.quizRegion]}</span>
          <span class="hint">النتيجة: <b>${q.score}</b> من <b>${q.total}</b></span>
          <button type="button" class="h-link" data-quiz-change>تغيير اللهجة</button>
        </div>
        <p style="margin-top:8px">ما معنى الكلمة التالية في <b>${D.REGIONS[q.region] || 'العربية'}</b>؟</p>
        <div class="quiz-word">${D.esc(q.word)}</div>
        <div class="quiz-opts">
          ${q.options.map((opt, idx) => {
            let cls = 'quiz-opt';
            if (q.picked != null) {
              if (idx === q.correct) cls += ' right';
              else if (idx === q.picked) cls += ' wrong';
            }
            return `<button type="button" class="${cls}" data-quiz-pick="${idx}" ${q.picked != null ? 'disabled' : ''}>${D.esc(opt)}</button>`;
          }).join('')}
        </div>
        ${q.picked != null ? `<div style="margin-top:16px"><button type="button" class="btn primary" data-quiz-next>السؤال التالي</button></div>` : ''}
      </div>`;
  }

  return { renderHero, renderWod, renderFilters, renderList, renderSpotlight, renderExplore };
})();