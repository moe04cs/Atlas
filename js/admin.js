(function () {
  'use strict';

  const A = window.AtlasAuth;
  const $ = id => document.getElementById(id);
  let allUsers = [];
  let allPending = [];
  let currentUserRole = null;
  const entriesCache = new Map();

  const COUNTRY_MAP = window.AtlasData ? window.AtlasData.COUNTRIES : {
    JO: ['الأردن'], PS: ['فلسطين'], LB: ['لبنان'], SY: ['سوريا'],
    EG: ['مصر'], SA: ['السعودية'], KW: ['الكويت'], BH: ['البحرين'],
    QA: ['قطر'], AE: ['الإمارات'], OM: ['عُمان'], MA: ['المغرب'],
    DZ: ['الجزائر'], TN: ['تونس'], LY: ['ليبيا'], IQ: ['العراق']
  };

  let editSelectedCountries = [];

  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3000);
  }

  function esc(s) {
    return String(s || '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  }

  function renderEditCountryPills() {
    const box = $('editCountryPills');
    if (!box) return;
    box.innerHTML = editSelectedCountries.map(code => {
      const name = COUNTRY_MAP[code] ? COUNTRY_MAP[code][0] : code;
      return `<button type="button" class="opt pill-rm" data-rm-edit-country="${code}" title="إزالة ${name}">
        <span>${name}</span><span aria-hidden="true">×</span>
      </button>`;
    }).join('');
  }

  function initEditCountryPicker(initialCodes = []) {
    editSelectedCountries = [...new Set(initialCodes.map(c => String(c).toUpperCase()).filter(c => COUNTRY_MAP[c]))];
    const sel = $('editCountryAdd');
    if (sel) {
      sel.innerHTML = '<option value="">اختر دولة لإضافتها...</option>' +
        Object.entries(COUNTRY_MAP).map(([c, [n]]) => `<option value="${c}">${n}</option>`).join('');
      sel.onchange = () => {
        const code = sel.value;
        if (code && !editSelectedCountries.includes(code)) {
          editSelectedCountries.push(code);
          renderEditCountryPills();
        }
        sel.value = '';
      };
    }
    const box = $('editCountryPills');
    if (box) {
      box.onclick = ev => {
        const btn = ev.target.closest('[data-rm-edit-country]');
        if (!btn) return;
        editSelectedCountries = editSelectedCountries.filter(c => c !== btn.dataset.rmEditCountry);
        renderEditCountryPills();
      };
    }
    renderEditCountryPills();
  }

  // Tab switching
  document.querySelectorAll('[data-dtab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.dtab;
      document.querySelectorAll('[data-dtab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.dtab === tab));
      $('tabPending').hidden = tab !== 'pending';
      $('tabEntries').hidden = tab !== 'entries';
      $('tabReports').hidden = tab !== 'reports';
      $('tabUsers').hidden = tab !== 'users';
      if (tab === 'entries' && $('adminEntriesList') && !$('adminEntriesList').children.length) {
        searchEntries('');
      }
      if (tab === 'reports') {
        loadReports();
      }
    });
  });

  /* ============ 1. PENDING QUEUE ============ */
  function renderPending() {
    const list = $('adminModList');
    if (!list) return;
    const q = ($('pendingSearch') ? $('pendingSearch').value : '').trim().toLowerCase();
    const who = ($('pendingUserFilter') ? $('pendingUserFilter').value : '').trim().toLowerCase();

    const filtered = allPending.filter(item => {
      const submitter = String(item.submittedByUsername || 'مستخدم').toLowerCase();
      const matchUser = !who || submitter.includes(who);
      const matchText = !q ||
        String(item.headword || '').toLowerCase().includes(q) ||
        String(item.definitionAr || '').toLowerCase().includes(q) ||
        String(item.glossEn || '').toLowerCase().includes(q);
      return matchUser && matchText;
    });

    list.innerHTML = '';
    if ($('adminModEmpty')) $('adminModEmpty').hidden = filtered.length > 0;

    filtered.forEach(item => {
      const row = document.createElement('div');
      row.className = 'mod-item mod-item-col pending-card';
      row.innerHTML = `
        <div class="pending-card-head">
          <div class="pending-card-title">
            <strong class="pending-word">${esc(item.headword)}</strong>
            ${(item.dialectNameAr || item.dialectCode) ? `<span class="badge">${esc(item.dialectNameAr || item.dialectCode)}</span>` : ''}
            ${item.createdBy === 'ai_compare' ? '<span class="badge warn">مقترح بالذكاء الاصطناعي</span>' : ''}
          </div>
          <span class="badge plain">${esc(item.tone || 'محايد')}</span>
        </div>

        <div class="pending-grid">
          ${item.definitionAr ? `<div class="pending-row"><span class="pending-label">المعنى</span><span>${esc(item.definitionAr)}</span></div>` : ''}
          ${item.glossEn ? `<div class="pending-row"><span class="pending-label">English</span><span class="ltr" lang="en">${esc(item.glossEn)}</span></div>` : ''}
          ${item.exampleText ? `
            <div class="pending-example">
              <span class="pending-label">مثال بالعامية</span>
              <p>«${esc(item.exampleText)}»</p>
              ${item.msaTranslation ? `<div class="pending-msa"><b>الفصحى:</b> ${esc(item.msaTranslation)}</div>` : ''}
            </div>
          ` : ''}
        </div>

        <div class="pending-card-foot">
          <span class="pending-submitter">أُرسل بواسطة: <strong>${esc(item.submittedByUsername || 'مستخدم')}</strong></span>
          <div class="mod-actions">
            <button type="button" class="btn primary" data-rep-status="RESOLVED" data-rep-id="${item.reportId}">تم الحل</button>
            <button type="button" class="btn" data-rep-status="DISMISSED" data-rep-id="${item.reportId}">تجاهل</button>
            <button type="button" class="btn"
              data-ai-review
              data-headword="${esc(item.headword)}"
              data-def=""
              data-ex=""
              data-reason="${esc(item.reason || '')}">
              فحص بالذكاء الاصطناعي
            </button>
            <details class="rep-more">
              <summary class="btn">المزيد</summary>
              <div class="rep-more-menu">
                <button type="button" class="btn" data-rep-edit="${esc(item.headword)}" data-rep-entry="${item.entryId}">تعديل الكلمة</button>
                ${currentUserRole === 'ADMIN' ? `
                  <button type="button" class="btn" data-rep-merge="${item.entryId}" data-rep-id="${item.reportId}" data-rep-word="${esc(item.headword)}">دمج مع كلمة أخرى</button>
                  <button type="button" class="btn btn-danger-text" data-rep-delete="${item.entryId}" data-rep-id="${item.reportId}" data-rep-word="${esc(item.headword)}">حذف الكلمة</button>
                ` : ''}
              </div>
            </details>
          </div>
        </div>
        <div class="ai-review-result hint" hidden></div>
      `;
      list.appendChild(row);
    });

    list.querySelectorAll('[data-approve]').forEach(btn =>
      btn.addEventListener('click', async () => {
        const r = await A.authFetch(`/mod/entries/${btn.dataset.approve}/approve`, { method: 'POST' });
        if (!r.ok) return toast('تعذّر قبول الكلمة');
        toast('تم قبول الكلمة ومنح النقاط');
        loadPending();
      })
    );

    list.querySelectorAll('[data-reject]').forEach(btn =>
      btn.addEventListener('click', async () => {
        const r = await A.authFetch(`/mod/entries/${btn.dataset.reject}/reject`, { method: 'POST' });
        if (!r.ok) return toast('تعذّر رفض الكلمة');
        toast('تم رفض الكلمة');
        loadPending();
      })
    );

    list.querySelectorAll('[data-pending-edit]').forEach(btn =>
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.pendingEdit);
        const item = allPending.find(x => Number(x.entryId) === id);
        if (item) openEditModal(item);
        else toast('تعذّر العثور على بيانات الكلمة');
      })
    );
  }

  async function loadPending() {
    try {
      const res = await A.authFetch('/mod/pending');
      if (!res.ok) return;
      allPending = await res.json();
      if ($('statPending')) $('statPending').textContent = allPending.length;
      renderPending();
    } catch (e) {
      console.warn('Failed to load pending queue', e);
    }
  }

  if ($('pendingSearch')) $('pendingSearch').addEventListener('input', renderPending);
  if ($('pendingUserFilter')) $('pendingUserFilter').addEventListener('input', renderPending);

  /* ============ 2. MANAGE / EDIT / DELETE ENTRIES & SENSES ============ */
  function extractSenses(item) {
    if (Array.isArray(item.senses)) return item.senses;
    if (item.sensesJson) {
      try {
        const parsed = typeof item.sensesJson === 'string' ? JSON.parse(item.sensesJson) : item.sensesJson;
        if (Array.isArray(parsed)) return parsed;
      } catch (e) {}
    }
    return [];
  }

  async function renderEditSenses(item) {
    const box = $('editSensesList');
    if (!box) return;
    box.innerHTML = '<p class="hint">جارٍ تحميل المعاني...</p>';

    let senses = extractSenses(item);
    if (!senses.length && item.entryId) {
      try {
        const res = await A.authFetch(`/entries/${item.entryId}`);
        if (res.ok) {
          const detail = await res.json();
          senses = extractSenses(detail);
        }
      } catch (e) {}
    }

    if (!senses.length) {
      box.innerHTML = '<p class="hint">لا توجد معانٍ إضافية معروضة لهذه الكلمة.</p>';
      return;
    }

    box.innerHTML = '';
    senses.forEach((s, idx) => {
      const senseId = s.senseId ?? s.sense_id;
      const def = s.definitionAr ?? s.definition_ar ?? '';
      const row = document.createElement('div');
      row.className = 'mod-item';
      row.innerHTML = `
        <div class="mod-item-body">
          <strong>${idx + 1}. ${esc(def || 'معنى بدون نص')}</strong>
          ${senseId ? `<span class="hint"> (#${esc(senseId)})</span>` : ''}
        </div>
        <div class="mod-actions">
          ${senseId ? `<button type="button" class="btn btn-danger-text" data-delete-sense="${senseId}">حذف معنى</button>` : ''}
        </div>
      `;
      box.appendChild(row);
    });

    box.querySelectorAll('[data-delete-sense]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const senseId = btn.dataset.deleteSense;
        if (!confirm('هل أنت متأكد من حذف هذا المعنى المكرر فقط؟')) return;
        const r = await A.authFetch(`/mod/senses/${senseId}`, { method: 'DELETE' });
        if (!r.ok) return toast('تعذّر حذف المعنى');
        toast('تم حذف المعنى');
        btn.closest('.mod-item').remove();
        loadPending();
        searchEntries($('entrySearch') ? $('entrySearch').value : '');
      });
    });
  }

  function openEditModal(item) {
    if (!$('editEntryDialog')) {
      toast('تعذّر فتح نافذة التعديل');
      return;
    }

    let firstExample = item.exampleText || '';
    let firstMsa = item.msaTranslation || '';
    if (item.examplesJson) {
      try {
        const parsed = typeof item.examplesJson === 'string'
          ? JSON.parse(item.examplesJson)
          : item.examplesJson;
        if (Array.isArray(parsed) && parsed.length > 0 && parsed[0].exampleText) {
          firstExample = parsed[0].exampleText;
          firstMsa = parsed[0].msaTranslation || '';
        }
      } catch (e) {
        console.warn('Could not parse examplesJson in edit modal', e);
      }
    }

    $('editEntryId').value = item.entryId;
    if ($('editSubmittedBy')) {
      $('editSubmittedBy').value = item.submittedByUsername || 'مستخدم';
    }
    $('editHeadword').value = item.headword || '';
    $('editTone').value = item.tone || 'محايد';
    $('editDefAr').value = item.definitionAr || '';
    $('editGlossEn').value = item.glossEn || '';
    $('editExample').value = firstExample;
    $('editMsa').value = firstMsa;
    $('editErr').hidden = true;
    initEditCountryPicker(item.dialectCodes || (item.dialectCode ? [item.dialectCode] : []));
    renderEditSenses(item);
    $('editEntryDialog').showModal();
    if ($('newSenseCountry')) {
      $('newSenseCountry').innerHTML = '<option value="">بدون تحديد دولة</option>' +
        Object.entries(COUNTRY_MAP)
          .map(([c, [n]]) => `<option value="${c}">${n}</option>`)
          .join('');
    }
    if ($('addSenseForm')) $('addSenseForm').reset();
    if ($('newSenseErr')) $('newSenseErr').hidden = true;

    if ($('newExCountry')) {
      $('newExCountry').innerHTML = Object.entries(COUNTRY_MAP)
        .map(([c, [n]]) => `<option value="${c}">${n}</option>`)
        .join('');
    }
    if ($('addExampleForm')) $('addExampleForm').reset();
    if ($('newExErr')) $('newExErr').hidden = true;
  }

  async function deleteEntryWithReport(entryId, word, reportId) {
    if (!confirm(`هل أنت متأكد من حذف الكلمة «${word}» نهائياً؟`)) return;
    const r = await A.authFetch(`/mod/entries/${entryId}`, { method: 'DELETE' });
    if (!r.ok) {
      return toast(r.status === 403 ? 'حذف الكلمة يتطلب صلاحية مدير' : 'تعذّر حذف الكلمة');
    }
    if (reportId) {
      await A.authFetch(`/mod/reports/${reportId}?status=RESOLVED`, { method: 'PUT' });
      loadReports();
    }
    toast(`تم حذف «${word}»`);
    loadPending();
    searchEntries($('entrySearch') ? $('entrySearch').value : '');
  }

  async function searchEntries(query) {
    const list = $('adminEntriesList');
    if (!list) return;
    list.innerHTML = '<p class="hint">جارٍ البحث...</p>';
    $('adminEntriesEmpty').hidden = true;

    try {
      const q = encodeURIComponent((query || '').trim());
      const status = $('entryStatusFilter') ? $('entryStatusFilter').value : 'ALL';
      const res = await A.authFetch(`/entries?q=${q}&status=${encodeURIComponent(status)}&limit=50`);
      if (!res.ok) return;
      const raw = await res.json();

      const seen = new Set();
      const items = raw.filter(x => {
        if (seen.has(x.entryId)) return false;
        seen.add(x.entryId);
        return true;
      });

      list.innerHTML = '';
      $('adminEntriesEmpty').hidden = items.length > 0;
      entriesCache.clear();

      items.forEach(item => {
        entriesCache.set(String(item.entryId), item);
        const row = document.createElement('div');
        row.className = 'mod-item';
        row.innerHTML = `
          <div class="mod-item-body">
            <div class="mod-item-head">
              <strong>${esc(item.headword)}</strong>
              <span class="badge plain">${esc(item.status || 'APPROVED')}</span>
            </div>
            ${item.definitionAr ? `<div class="hint">${esc(item.definitionAr)}</div>` : ''}
            ${item.dialectNamesAr && item.dialectNamesAr.length ? `<div class="hint">${esc(item.dialectNamesAr.join('، '))}</div>` : ''}
          </div>
          <div class="mod-actions">
            <button type="button" class="btn" data-edit-entry="${item.entryId}">تعديل</button>
            <button type="button" class="btn btn-danger-text" data-delete-entry="${item.entryId}" data-word="${esc(item.headword)}">حذف الكلمة</button>
          </div>
        `;
        list.appendChild(row);
      });

      list.querySelectorAll('[data-edit-entry]').forEach(btn =>
        btn.addEventListener('click', () => {
          const item = entriesCache.get(btn.dataset.editEntry);
          if (item) openEditModal(item);
        })
      );

      list.querySelectorAll('[data-delete-entry]').forEach(btn =>
        btn.addEventListener('click', () =>
          deleteEntryWithReport(btn.dataset.deleteEntry, btn.dataset.word, null)
        )
      );
    } catch (e) {
      console.warn('Failed to search entries', e);
      list.innerHTML = '<p class="hint">تعذّر تحميل النتائج.</p>';
    }
  }

  if ($('entrySearchBtn')) {
    $('entrySearchBtn').addEventListener('click', () => searchEntries($('entrySearch').value));
  }
  if ($('entryStatusFilter')) {
    $('entryStatusFilter').addEventListener('change', () => {
      searchEntries($('entrySearch') ? $('entrySearch').value : '');
    });
  }
  if ($('entrySearch')) {
    $('entrySearch').addEventListener('keydown', ev => {
      if (ev.key === 'Enter') searchEntries($('entrySearch').value);
    });
  }
  if ($('closeEditDialog')) {
    $('closeEditDialog').addEventListener('click', () => $('editEntryDialog').close());
  }
  if ($('editEntryForm')) {
    $('editEntryForm').addEventListener('submit', async ev => {
      ev.preventDefault();
      const id = $('editEntryId').value;
      const headword = $('editHeadword').value.trim();
      const definitionAr = $('editDefAr').value.trim();
      if (!headword || !definitionAr) {
        $('editErr').textContent = 'يرجى تعبئة الكلمة والمعنى.';
        $('editErr').hidden = false;
        return;
      }
      $('editErr').hidden = true;
      $('editSubmit').disabled = true;

      try {
        const res = await A.authFetch(`/mod/entries/${id}`, {
          method: 'PUT',
          body: JSON.stringify({
            headword,
            definitionAr,
            glossEn: $('editGlossEn').value.trim() || null,
            tone: $('editTone').value,
            exampleText: $('editExample').value.trim() || null,
            msaTranslation: $('editMsa').value.trim() || null,
            dialectCodes: [...editSelectedCountries]
          })
        });
        if (!res.ok) {
          $('editErr').textContent = 'تعذّر حفظ التعديلات.';
          $('editErr').hidden = false;
          return;
        }
        $('editEntryDialog').close();
        toast('تم تحديث الكلمة بنجاح');
        loadPending();
        searchEntries($('entrySearch') ? $('entrySearch').value : '');
      } catch (e) {
        $('editErr').textContent = 'حدث خطأ أثناء الاتصال بالخادم.';
        $('editErr').hidden = false;
      } finally {
        $('editSubmit').disabled = false;
      }
    });
  }
  if ($('addExampleForm')) {
    $('addExampleForm').addEventListener('submit', async ev => {
      ev.preventDefault();
      const id = $('editEntryId').value;
      const dialectCode = $('newExCountry').value;
      const exampleText = $('newExText').value.trim();
      const msaTranslation = $('newExMsa').value.trim();
      if (!exampleText) {
        $('newExErr').textContent = 'يرجى كتابة الجملة بالعامية.';
        $('newExErr').hidden = false;
        return;
      }
      $('newExErr').hidden = true;
      $('newExSubmit').disabled = true;
      try {
        const res = await A.authFetch(`/mod/entries/${id}/examples`, {
          method: 'POST',
          body: JSON.stringify({ dialectCode, exampleText, msaTranslation: msaTranslation || null })
        });
        if (!res.ok) {
          $('newExErr').textContent = 'تعذّر إضافة المثال.';
          $('newExErr').hidden = false;
          return;
        }
        $('addExampleForm').reset();
        toast('تمت إضافة المثال الجديد بنجاح');
        loadPending();
        searchEntries($('entrySearch') ? $('entrySearch').value : '');
      } catch {
        $('newExErr').textContent = 'حدث خطأ أثناء الاتصال بالخادم.';
        $('newExErr').hidden = false;
      } finally {
        $('newExSubmit').disabled = false;
      }
    });
  }
  if ($('addSenseForm')) {
    $('addSenseForm').addEventListener('submit', async ev => {
      ev.preventDefault();
      const id = $('editEntryId').value;
      const definitionAr = $('newSenseDefAr').value.trim();
      if (!definitionAr) {
        $('newSenseErr').textContent = 'يرجى كتابة المعنى الجديد بالعربية الفصحى.';
        $('newSenseErr').hidden = false;
        return;
      }
      $('newSenseErr').hidden = true;
      $('newSenseSubmit').disabled = true;

      try {
        const res = await A.authFetch(`/mod/entries/${id}/senses`, {
          method: 'POST',
          body: JSON.stringify({
            definitionAr,
            glossEn: $('newSenseGlossEn').value.trim() || null,
            dialectCode: $('newSenseCountry').value || null,
            exampleText: $('newSenseEx').value.trim() || null,
            msaTranslation: $('newSenseMsa').value.trim() || null
          })
        });
        if (!res.ok) {
          $('newSenseErr').textContent = 'تعذّر إضافة المعنى الجديد.';
          $('newSenseErr').hidden = false;
          return;
        }
        $('addSenseForm').reset();
        toast('تمت إضافة المعنى الجديد بنجاح');
        await renderEditSenses({ entryId: Number(id) });
        loadPending();
        searchEntries($('entrySearch') ? $('entrySearch').value : '');
      } catch {
        $('newSenseErr').textContent = 'حدث خطأ أثناء الاتصال بالخادم.';
        $('newSenseErr').hidden = false;
      } finally {
        $('newSenseSubmit').disabled = false;
      }
    });
  }

  /* ============ 3. REPORTS & SUGGESTIONS ============ */
  async function loadReports() {
    try {
      const res = await A.authFetch('/mod/reports');
      if (!res.ok) return;
      const items = await res.json();
      if ($('statReports')) $('statReports').textContent = items.length;
      const list = $('adminReportsList');
      if (!list) return;
      list.innerHTML = '';
      $('adminReportsEmpty').hidden = items.length > 0;

      items.forEach(item => {
        const isSuggestion = String(item.reason || '').startsWith('[اقتراح');
        const badgeText = isSuggestion ? 'اقتراح تعديل / مثال' : 'بلاغ';
        const row = document.createElement('div');
        row.className = 'mod-item mod-item-col';
        row.innerHTML = `
          <div class="mod-item-body">
            <div class="mod-item-head">
              <strong>${esc(item.headword)}</strong>
              <span class="badge ${isSuggestion ? '' : 'warn'}">${badgeText}</span>
            </div>
            <div class="pre-line">${esc(item.reason)}</div>
            <div class="hint">بواسطة: ${esc(item.reportedBy || 'مستخدم')}</div>
          </div>
          <div class="mod-actions">
            <button type="button" class="btn" data-rep-edit="${esc(item.headword)}" data-rep-entry="${item.entryId}">تعديل الكلمة</button>
            ${currentUserRole === 'ADMIN' ? `
              <button type="button" class="btn" data-rep-merge="${item.entryId}" data-rep-id="${item.reportId}" data-rep-word="${esc(item.headword)}">دمج مع كلمة أخرى</button>
              <button type="button" class="btn btn-danger-text" data-rep-delete="${item.entryId}" data-rep-id="${item.reportId}" data-rep-word="${esc(item.headword)}">حذف الكلمة</button>
            ` : ''}
            <button type="button" class="btn primary" data-rep-status="RESOLVED" data-rep-id="${item.reportId}">تم الحل</button>
            <button type="button" class="btn" data-rep-status="DISMISSED" data-rep-id="${item.reportId}">تجاهل</button>
            <button type="button" class="btn"
              data-ai-review
              data-headword="${esc(item.headword)}"
              data-def=""
              data-ex=""
              data-reason="${esc(item.reason || '')}">
              فحص بالذكاء الاصطناعي
            </button>
          </div>
          <div class="ai-review-result hint" hidden></div>
        `;
        list.appendChild(row);
      });

      list.querySelectorAll('[data-rep-edit]').forEach(btn =>
        btn.addEventListener('click', async () => {
          const entryId = Number(btn.dataset.repEntry);
          const q = encodeURIComponent(btn.dataset.repEdit);
          const res = await A.authFetch(`/entries?q=${q}&status=ALL&limit=20`);
          if (!res.ok) return toast('تعذّر تحميل بيانات الكلمة');
          const found = await res.json();
          const match = found.find(x => x.entryId === entryId) || found[0];
          if (match) openEditModal(match);
          else toast('لم يتم العثور على الكلمة');
        })
      );

      list.querySelectorAll('[data-rep-delete]').forEach(btn =>
        btn.addEventListener('click', () =>
          deleteEntryWithReport(btn.dataset.repDelete, btn.dataset.repWord, btn.dataset.repId)
        )
      );

      list.querySelectorAll('[data-rep-merge]').forEach(btn =>
        btn.addEventListener('click', async () => {
          const sourceId = Number(btn.dataset.repEntry);
          if (!Number.isInteger(sourceId) || sourceId <= 0) {
            return toast('معرّف الكلمة غير صالح للدمج');
          }
          const reportId = btn.dataset.repId;
          const targetId = prompt(`أدخل رقم المعرّف (entry_id) للكلمة الأصلية التي تريد دمج «${btn.dataset.repWord}» (#${sourceId}) بداخلها:`);
          if (!targetId || !/^\d+$/.test(targetId.trim())) return;
          if (Number(targetId.trim()) === sourceId) return toast('لا يمكن دمج الكلمة مع نفسها');

          const res = await A.authFetch(`/mod/entries/${sourceId}/merge/${targetId.trim()}`, { method: 'POST' });
          if (!res.ok) return toast('تعذّر دمج الكلمتين');
          if (reportId) {
            await A.authFetch(`/mod/reports/${reportId}?status=RESOLVED`, { method: 'PUT' });
          }
          toast('تم دمج الكلمتين وإغلاق البلاغ');
          loadReports();
          searchEntries($('entrySearch') ? $('entrySearch').value : '');
        })
      );

      list.querySelectorAll('[data-rep-status]').forEach(btn =>
        btn.addEventListener('click', async () => {
          const status = btn.dataset.repStatus;
          const r = await A.authFetch(`/mod/reports/${btn.dataset.repId}?status=${status}`, { method: 'PUT' });
          if (r.ok) {
            toast(status === 'RESOLVED' ? 'تم إغلاق البلاغ كمحلول' : 'تم تجاهل البلاغ');
            loadReports();
          } else {
            toast('تعذّر تحديث حالة البلاغ');
          }
        })
      );
    } catch (e) {
      console.warn('Failed to load reports', e);
    }
  }

  /* ============ 4. USERS MANAGEMENT (ADMIN ONLY) ============ */
  function renderUsers(list, currentUserId) {
    const tbody = $('usersTbody');
    tbody.innerHTML = '';
    list.forEach(u => {
      const isSelf = u.userId === currentUserId;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${esc(u.username)}</strong>${isSelf ? ' <span class="hint">(أنت)</span>' : ''}</td>
        <td><span class="ltr">${esc(u.email)}</span></td>
        <td>${u.points}</td>
        <td>
          <select class="dash-select" data-role-for="${u.userId}" ${isSelf ? 'disabled' : ''}>
            <option value="USER" ${u.role === 'USER' ? 'selected' : ''}>مستخدم</option>
            <option value="MODERATOR" ${u.role === 'MODERATOR' ? 'selected' : ''}>مشرف</option>
            <option value="ADMIN" ${u.role === 'ADMIN' ? 'selected' : ''}>مدير</option>
          </select>
        </td>
        <td>
          ${u.isBanned ? '<span class="badge warn text-danger">محظور</span>' : '<span class="badge">نشط</span>'}
        </td>
        <td>
          ${isSelf ? '<span class="hint">—</span>' : `
            <button type="button" class="btn btn-compact${u.isBanned ? '' : ' btn-danger-text'}" data-ban-for="${u.userId}" data-banned="${u.isBanned}">
              ${u.isBanned ? 'فك الحظر' : 'حظر'}
            </button>
          `}
        </td>
      `;
      tbody.appendChild(tr);
    });

    tbody.querySelectorAll('[data-role-for]').forEach(sel =>
      sel.addEventListener('change', async () => {
        const res = await A.authFetch(`/admin/users/${sel.dataset.roleFor}/role`, {
          method: 'PUT',
          body: JSON.stringify({ role: sel.value })
        });
        if (res.ok) {
          toast('تم تحديث الصلاحية');
          loadUsers(currentUserId);
        } else {
          toast('تعذّر تحديث الصلاحية');
        }
      })
    );

    tbody.querySelectorAll('[data-ban-for]').forEach(btn =>
      btn.addEventListener('click', async () => {
        const nextBanned = btn.dataset.banned !== 'true';
        const res = await A.authFetch(`/admin/users/${btn.dataset.banFor}/ban`, {
          method: 'PUT',
          body: JSON.stringify({ isBanned: nextBanned })
        });
        if (res.ok) {
          toast(nextBanned ? 'تم حظر المستخدم' : 'تم فك الحظر عن المستخدم');
          loadUsers(currentUserId);
        } else {
          toast('تعذّر تغيير حالة الحظر');
        }
      })
    );
  }

  async function loadUsers(currentUserId) {
    try {
      const res = await A.authFetch('/admin/users');
      if (!res.ok) return;
      allUsers = await res.json();
      $('statUsers').textContent = allUsers.length;
      $('statMods').textContent = allUsers.filter(u => u.role === 'MODERATOR').length;
      $('statBanned').textContent = allUsers.filter(u => u.isBanned).length;
      renderUsers(allUsers, currentUserId);
    } catch (e) {
      console.warn('Failed to load users', e);
    }
  }

  if ($('userSearch')) {
    $('userSearch').addEventListener('input', () => {
      const q = $('userSearch').value.trim().toLowerCase();
      const filtered = allUsers.filter(u =>
        u.username.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
      );
      const me = A.getUser();
      renderUsers(filtered, me ? me.userId : null);
    });
  }

  /* ============ 5. AI REVIEW BUTTON HANDLER ============ */
  document.addEventListener('click', async ev => {
    const btn = ev.target.closest('[data-ai-review]');
    if (!btn) return;
    const itemBox = btn.closest('.mod-item');
    const resultBox = itemBox ? itemBox.querySelector('.ai-review-result') : null;
    btn.disabled = true;
    const prevText = btn.textContent;
    btn.textContent = 'جاري الفحص...';

    try {
      const res = await A.authFetch('/ai/review', {
        method: 'POST',
        body: JSON.stringify({
          headword: btn.dataset.headword,
          definitionAr: btn.dataset.def || null,
          exampleText: btn.dataset.ex || null,
          reason: btn.dataset.reason || null
        })
      });
      if (!res.ok) throw new Error('AI review failed');
      const data = await res.json();
      if (resultBox) {
        const isApprove = String(data.recommendation || '').toUpperCase() === 'APPROVE';
        resultBox.hidden = false;
        resultBox.innerHTML = `<span class="badge ${isApprove ? '' : 'warn'}">${isApprove ? 'توصية: قبول' : 'توصية: رفض / مراجعة'}</span> ${esc(data.reason || '')}`;
      }
    } catch {
      if (resultBox) {
        resultBox.hidden = false;
        resultBox.textContent = 'تعذّر الاتصال بالذكاء الاصطناعي. تأكد من إعداد GEMINI_API_KEY على الخادم.';
      }
    } finally {
      btn.disabled = false;
      btn.textContent = prevText;
    }
  });

  async function init() {
    await A.refreshMe();
    const u = A.getUser();
    if (!u || (u.role !== 'MODERATOR' && u.role !== 'ADMIN')) {
      $('accessDenied').hidden = false;
      return;
    }
    currentUserRole = u.role;
    $('dashContent').hidden = false;
    loadPending();
    loadReports();

    if (u.role === 'ADMIN') {
      $('usersTabBtn').hidden = false;
      $('statUsersCard').hidden = false;
      $('statModsCard').hidden = false;
      $('statBannedCard').hidden = false;
      loadUsers(u.userId);
    }
  }

  init();
})();