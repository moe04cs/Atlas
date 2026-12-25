(function () {
  'use strict';

  const A = window.AtlasAuth;
  const $ = id => document.getElementById(id);
  let allUsers = [];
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
      return `<button type="button" class="opt" data-rm-edit-country="${code}" title="إزالة ${name}" style="display:inline-flex;align-items:center;gap:6px">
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
  async function loadPending() {
    try {
      const res = await A.authFetch('/mod/pending');
      if (!res.ok) return;
      const items = await res.json();
      $('statPending').textContent = items.length;
      const list = $('adminModList');
      list.innerHTML = '';
      $('adminModEmpty').hidden = items.length > 0;

      items.forEach(item => {
        const row = document.createElement('div');
        row.className = 'mod-item';
        row.style.flexDirection = 'column';
        row.style.alignItems = 'stretch';
        row.innerHTML = `
          <div style="display:grid;gap:4px;text-align:start;width:100%">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
              <strong style="font-size:1.1em">${esc(item.headword)}</strong>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                ${item.createdBy === 'ai_compare' ? '<span class="badge plain">مقترح بالذكاء الاصطناعي</span>' : ''}
                <span class="badge plain">${esc(item.tone || 'محايد')}</span>
              </div>
            </div>
            ${item.definitionAr ? `<div><b>المعنى:</b> ${esc(item.definitionAr)}</div>` : ''}
            ${item.glossEn ? `<div class="hint ltr" lang="en">${esc(item.glossEn)}</div>` : ''}
            ${(item.dialectNameAr || item.dialectCode) ? `<div class="hint"><b>اللهجة:</b> ${esc(item.dialectNameAr || item.dialectCode)}</div>` : ''}
            ${item.exampleText ? `<div class="hint"><b>مثال:</b> «${esc(item.exampleText)}»</div>` : ''}
            ${item.msaTranslation ? `<div class="hint"><b>الفصحى:</b> ${esc(item.msaTranslation)}</div>` : ''}
            <div class="hint">أُرسل بواسطة: ${esc(item.submittedByUsername || 'مستخدم')}</div>
          </div>
          <div class="mod-actions" style="margin-top:8px;flex-wrap:wrap">
            <button type="button" class="btn primary" data-approve="${item.entryId}">قبول</button>
            <button type="button" class="btn" data-reject="${item.entryId}">رفض</button>
            <button type="button" class="btn"
              data-ai-review
              data-headword="${esc(item.headword)}"
              data-def="${esc(item.definitionAr || '')}"
              data-ex="${esc(item.exampleText || '')}"
              data-reason="">
              فحص بالذكاء الاصطناعي
            </button>
          </div>
          <div class="ai-review-result hint" style="margin-top:6px" hidden></div>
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
    } catch (e) {
      console.warn('Failed to load pending queue', e);
    }
  }

  /* ============ 2. MANAGE / EDIT / DELETE ENTRIES ============ */
  function openEditModal(item) {
    $('editEntryId').value = item.entryId;
    $('editHeadword').value = item.headword || '';
    $('editTone').value = item.tone || 'محايد';
    $('editDefAr').value = item.definitionAr || '';
    $('editGlossEn').value = item.glossEn || '';
    $('editExample').value = item.exampleText || '';
    $('editMsa').value = item.msaTranslation || '';
    $('editErr').hidden = true;
    initEditCountryPicker(item.dialectCodes || []);
    $('editEntryDialog').showModal();
  }

  async function searchEntries(query) {
    const list = $('adminEntriesList');
    if (!list) return;
    list.innerHTML = '<p class="hint">جارٍ البحث...</p>';
    $('adminEntriesEmpty').hidden = true;

    try {
      const q = encodeURIComponent((query || '').trim());
      const res = await A.authFetch(`/entries?q=${q}&status=ALL&limit=50`);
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
          <div style="display:grid;gap:4px;text-align:start;width:100%">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
              <strong>${esc(item.headword)}</strong>
              <span class="badge plain">${esc(item.status || 'APPROVED')}</span>
            </div>
            ${item.definitionAr ? `<div class="hint">${esc(item.definitionAr)}</div>` : ''}
            ${item.dialectNamesAr && item.dialectNamesAr.length ? `<div class="hint">${esc(item.dialectNamesAr.join('، '))}</div>` : ''}
          </div>
          <div class="mod-actions">
            <button type="button" class="btn" data-edit-entry="${item.entryId}">تعديل</button>
            <button type="button" class="btn" data-delete-entry="${item.entryId}" data-word="${esc(item.headword)}" style="color:var(--danger)">حذف</button>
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
        btn.addEventListener('click', async () => {
          const word = btn.dataset.word;
          if (!confirm(`هل أنت متأكد من حذف الكلمة «${word}» نهائياً؟`)) return;
          const r = await A.authFetch(`/mod/entries/${btn.dataset.deleteEntry}`, { method: 'DELETE' });
          if (r.ok) {
            toast(`تم حذف «${word}»`);
            btn.closest('.mod-item').remove();
            loadPending();
          } else {
            toast('تعذّر حذف الكلمة');
          }
        })
      );
    } catch (e) {
      console.warn('Failed to search entries', e);
      list.innerHTML = '<p class="hint">تعذّر تحميل النتائج.</p>';
    }
  }

  if ($('entrySearchBtn')) {
    $('entrySearchBtn').addEventListener('click', () => searchEntries($('entrySearch').value));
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
        searchEntries($('entrySearch') ? $('entrySearch').value : '');
      } catch (e) {
        $('editErr').textContent = 'حدث خطأ أثناء الاتصال بالخادم.';
        $('editErr').hidden = false;
      } finally {
        $('editSubmit').disabled = false;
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
        row.className = 'mod-item';
        row.style.flexDirection = 'column';
        row.style.alignItems = 'stretch';
        row.innerHTML = `
          <div style="display:grid;gap:4px;text-align:start;width:100%">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
              <strong>${esc(item.headword)}</strong>
              <span class="badge ${isSuggestion ? '' : 'warn'}">${badgeText}</span>
            </div>
            <div style="white-space:pre-line">${esc(item.reason)}</div>
            <div class="hint">بواسطة: ${esc(item.reportedBy || 'مستخدم')}</div>
          </div>
          <div class="mod-actions" style="margin-top:8px;flex-wrap:wrap">
            <button type="button" class="btn" data-rep-edit="${esc(item.headword)}" data-rep-entry="${item.entryId}">تعديل الكلمة</button>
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
          <div class="ai-review-result hint" style="margin-top:6px" hidden></div>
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
      tr.style.borderBottom = '1px solid var(--line)';
      tr.innerHTML = `
        <td style="padding:10px 8px"><strong>${esc(u.username)}</strong>${isSelf ? ' <span class="hint">(أنت)</span>' : ''}</td>
        <td style="padding:10px 8px"><span class="ltr">${esc(u.email)}</span></td>
        <td style="padding:10px 8px">${u.points}</td>
        <td style="padding:10px 8px">
          <select data-role-for="${u.userId}" ${isSelf ? 'disabled' : ''} style="background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:4px 8px">
            <option value="USER" ${u.role === 'USER' ? 'selected' : ''}>مستخدم</option>
            <option value="MODERATOR" ${u.role === 'MODERATOR' ? 'selected' : ''}>مشرف</option>
            <option value="ADMIN" ${u.role === 'ADMIN' ? 'selected' : ''}>مدير</option>
          </select>
        </td>
        <td style="padding:10px 8px">
          ${u.isBanned ? '<span class="badge warn" style="color:var(--danger)">محظور</span>' : '<span class="badge">نشط</span>'}
        </td>
        <td style="padding:10px 8px">
          ${isSelf ? '<span class="hint">—</span>' : `
            <button type="button" class="btn" data-ban-for="${u.userId}" data-banned="${u.isBanned}" style="min-height:34px;padding:4px 10px;${u.isBanned ? '' : 'color:var(--danger)'}">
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