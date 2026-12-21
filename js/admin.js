(function () {
  'use strict';

  const A = window.AtlasAuth;
  const $ = id => document.getElementById(id);
  let allUsers = [];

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

// Tab switching
  document.querySelectorAll('[data-dtab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.dtab;
      document.querySelectorAll('[data-dtab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.dtab === tab));
      $('tabPending').hidden = tab !== 'pending';
      $('tabEntries').hidden = tab !== 'entries';
      $('tabUsers').hidden = tab !== 'users';
      if (tab === 'entries' && $('adminEntriesList') && !$('adminEntriesList').children.length) {
        searchEntries('');
      }
    });
  });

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
        row.innerHTML = `
          <div style="display:grid;gap:4px;text-align:start;width:100%">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
              <strong style="font-size:1.1em">${esc(item.headword)}</strong>
              <span class="badge plain">${esc(item.tone || 'محايد')}</span>
            </div>
            ${item.definitionAr ? `<div><b>المعنى:</b> ${esc(item.definitionAr)}</div>` : ''}
            ${item.glossEn ? `<div class="hint ltr" lang="en">${esc(item.glossEn)}</div>` : ''}
            ${(item.dialectNameAr || item.dialectCode) ? `<div class="hint"><b>اللهجة:</b> ${esc(item.dialectNameAr || item.dialectCode)}</div>` : ''}
            ${item.exampleText ? `<div class="hint"><b>مثال:</b> «${esc(item.exampleText)}»</div>` : ''}
            ${item.msaTranslation ? `<div class="hint"><b>الفصحى:</b> ${esc(item.msaTranslation)}</div>` : ''}
            <div class="hint">أُرسل بواسطة: ${esc(item.submittedByUsername || 'مستخدم')}</div>
          </div>
          <div class="mod-actions" style="margin-top:8px">
            <button type="button" class="btn primary" data-approve="${item.entryId}">قبول</button>
            <button type="button" class="btn" data-reject="${item.entryId}">رفض</button>
          </div>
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

      // Deduplicate by entryId in case a word has multiple senses
      const seen = new Set();
      const items = raw.filter(x => {
        if (seen.has(x.entryId)) return false;
        seen.add(x.entryId);
        return true;
      });

      list.innerHTML = '';
      $('adminEntriesEmpty').hidden = items.length > 0;

      items.forEach(item => {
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
            <button type="button" class="btn" data-delete-entry="${item.entryId}" data-word="${esc(item.headword)}" style="color:var(--danger)">حذف</button>
          </div>
        `;
        list.appendChild(row);
      });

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

  async function init() {
    await A.refreshMe();
    const u = A.getUser();
    if (!u || (u.role !== 'MODERATOR' && u.role !== 'ADMIN')) {
      $('accessDenied').hidden = false;
      return;
    }
    $('dashContent').hidden = false;
    loadPending();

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