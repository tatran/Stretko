(function () {
  const API_BASE = 'https://svf-zilina-1997-stretko.netlify.app/.netlify/functions';
  const TOKEN_KEY = 'svf_zilina_1997_token_v1';
  const USER_KEY = 'svf_zilina_1997_user_v1';
  const ATTENDEE_ID_KEY = 'svf_zilina_1997_attendee_id_v1';
  const EVENT_DATE = new Date('2027-06-26T14:00:00+02:00');

  const STATUS_LABELS = {
    uncontacted: 'Neoslovený',
    invited: 'Pozvaný',
    going: 'Príde',
    maybe: 'Možno',
    'not-going': 'Nepríde',
    memoriam: 'In memoriam',
  };

  const STATUS_CLASSES = {
    uncontacted: 'status-uncontacted',
    invited: 'status-uncontacted',
    going: 'status-going',
    maybe: 'status-maybe',
    'not-going': 'status-not-going',
    memoriam: 'status-memoriam',
  };

  const ACCOMMODATION_LABELS = {
    none: 'Bez ubytovania',
    'one-night': 'Jedna noc (26. 6. 2027)',
    'two-nights': 'Dve noci (25. – 27. 6. 2027)',
  };

  let state = {
    token: localStorage.getItem(TOKEN_KEY) || '',
    user: localStorage.getItem(USER_KEY) || 'Spolužiak',
    attendeeId: localStorage.getItem(ATTENDEE_ID_KEY) || '',
    isAdmin: false,
    attendees: [],
    filter: 'all',
    search: '',
    view: 'cards',
  };

  function canEditPerson(person) {
    if (!person || person.deceased) return false;
    if (state.isAdmin) return true;
    return Boolean(state.attendeeId && String(person.id) === String(state.attendeeId));
  }

  function normalizeText(str) {
    return (str || '')
      .toString()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function escapeHtml(str) {
    return (str || '')
      .toString()
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getMergedAttendees() {
    return state.attendees.map((person) => {
      const phones = [...(person.phones || [])];
      if (person.customPhone && !phones.includes(person.customPhone)) {
        phones.unshift(person.customPhone);
      }

      const emails = [...(person.emails || [])];
      if (
        person.customEmail &&
        !emails.some((e) => e.address.toLowerCase() === person.customEmail.toLowerCase())
      ) {
        emails.unshift({ address: person.customEmail, note: 'doplnené' });
      }

      const notes = [...(person.notes || [])];
      if (person.customNote) {
        notes.push(person.customNote);
      }

      const status = person.deceased ? 'memoriam' : person.status || 'uncontacted';
      const hasContact = phones.length > 0 || emails.length > 0;

      return {
        ...person,
        phones,
        emails,
        notes,
        status,
        hasContact,
      };
    });
  }

  function updateCountdown() {
    const now = new Date();
    const diff = EVENT_DATE.getTime() - now.getTime();

    const daysEl = document.getElementById('cd-days');
    const hoursEl = document.getElementById('cd-hours');
    const minsEl = document.getElementById('cd-mins');
    const secsEl = document.getElementById('cd-secs');
    if (!daysEl) return;

    if (diff <= 0) {
      daysEl.textContent = '0';
      hoursEl.textContent = '00';
      minsEl.textContent = '00';
      secsEl.textContent = '00';
      return;
    }

    const totalSecs = Math.floor(diff / 1000);
    const days = Math.floor(totalSecs / 86400);
    const hours = Math.floor((totalSecs % 86400) / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;

    daysEl.textContent = String(days);
    hoursEl.textContent = String(hours).padStart(2, '0');
    minsEl.textContent = String(mins).padStart(2, '0');
    secsEl.textContent = String(secs).padStart(2, '0');
  }

  function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  }

  function updateCounts(list) {
    const total = list.length;
    const withContact = list.filter((p) => p.hasContact).length;
    const missingContact = list.filter((p) => !p.hasContact && !p.deceased).length;
    const going = list.filter((p) => p.status === 'going').length;
    const maybe = list.filter((p) => p.status === 'maybe').length;
    const notGoing = list.filter((p) => p.status === 'not-going').length;
    const accommodationCount = list.filter((p) => !p.deceased && p.accommodation && p.accommodation !== 'none').length;
    const memoriam = list.filter((p) => p.deceased).length;

    setText('stat-total', total);
    setText('stat-contacts', withContact);
    setText('stat-confirmed', going);
    setText('stat-missing', missingContact);

    setText('cnt-all', total);
    setText('cnt-with-contact', withContact);
    setText('cnt-missing-contact', missingContact);
    setText('cnt-going', going);
    setText('cnt-maybe', maybe);
    setText('cnt-not-going', notGoing);
    setText('cnt-accommodation', accommodationCount);
    setText('cnt-memoriam', memoriam);
  }

  function filterAttendees(list) {
    const q = normalizeText(state.search.trim());
    return list.filter((p) => {
      if (state.filter === 'with-contact' && !p.hasContact) return false;
      if (state.filter === 'missing-contact' && (p.hasContact || p.deceased)) return false;
      if (state.filter === 'going' && p.status !== 'going') return false;
      if (state.filter === 'maybe' && p.status !== 'maybe') return false;
      if (state.filter === 'not-going' && p.status !== 'not-going') return false;
      if (state.filter === 'accommodation' && (p.deceased || !p.accommodation || p.accommodation === 'none')) return false;
      if (state.filter === 'memoriam' && !p.deceased) return false;

      if (!q) return true;

      const haystack = normalizeText(
        [
          p.id,
          p.firstName,
          p.surname,
          p.altSurname,
          ...p.phones,
          ...p.emails.map((e) => e.address),
          ...p.notes,
        ].join(' ')
      );
      return haystack.includes(q);
    });
  }

  function renderStatusOptions(currentStatus) {
    const opts = [
      ['uncontacted', 'Neoslovený'],
      ['invited', 'Pozvaný'],
      ['going', 'Príde'],
      ['maybe', 'Možno'],
      ['not-going', 'Nepríde'],
    ];
    return opts
      .map(
        ([val, label]) =>
          `<option value="${val}"${currentStatus === val ? ' selected' : ''}>${escapeHtml(label)}</option>`
      )
      .join('');
  }

  function renderAccommodationOptions(currentAccom) {
    const val = currentAccom || 'none';
    return Object.entries(ACCOMMODATION_LABELS)
      .map(
        ([k, label]) =>
          `<option value="${k}"${val === k ? ' selected' : ''}>${escapeHtml(label)}</option>`
      )
      .join('');
  }

  function renderCards(filtered) {
    const container = document.getElementById('attendees-container');
    container.className = 'attendees-grid';

    if (filtered.length === 0) {
      container.innerHTML =
        '<div class="empty-state">Žiadny spolužiak nezodpovedá zadanému filtru alebo vyhľadávaniu.</div>';
      return;
    }

    container.innerHTML = filtered
      .map((p) => {
        const isSelf = state.attendeeId && String(p.id) === String(state.attendeeId);
        const fullName = `${p.firstName} ${p.surname}`.trim();
        const maidenHtml = p.altSurname
          ? `<span class="card-maiden">rod./vyd. ${escapeHtml(p.altSurname)}</span>`
          : '';
        const selfBadgeHtml = isSelf ? '<span class="self-badge">Vaša karta</span>' : '';

        const phonesHtml = p.phones
          .map(
            (ph) =>
              `<div class="contact-item"><span>Tel:</span> <a href="tel:${escapeHtml(ph.replace(/\s+/g, ''))}">${escapeHtml(ph)}</a></div>`
          )
          .join('');

        const emailsHtml = p.emails
          .map(
            (em) =>
              `<div class="contact-item"><span>E-mail:</span> <a href="mailto:${escapeHtml(em.address)}">${escapeHtml(em.address)}</a>${em.note ? ` <small>(${escapeHtml(em.note)})</small>` : ''}</div>`
          )
          .join('');

        const noContactHtml =
          !p.hasContact && !p.deceased
            ? '<div class="contact-missing">Chýba telefón aj e-mail</div>'
            : '';

        const notesHtml = p.notes
          .filter((n) => n !== 'In memoriam')
          .map((n) => `<div class="note-tag">${escapeHtml(n)}</div>`)
          .join('');

        const linksHtml = p.links.length
          ? `<div class="links-row">${p.links
              .map(
                (l) =>
                  `<a class="link-chip" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)} ↗</a>`
              )
              .join('')}</div>`
          : '';

        const accomHtml =
          !p.deceased && p.accommodation && p.accommodation !== 'none'
            ? `<div class="accom-tag">Ubytovanie: ${escapeHtml(ACCOMMODATION_LABELS[p.accommodation] || p.accommodation)}</div>`
            : '';

        const footerHtml = p.deceased
          ? `<div class="card-footer"><span class="card-maiden">Spomíname s úctou</span></div>`
          : canEditPerson(p)
            ? `<div class="card-footer">
                <div class="card-controls">
                  <select class="status-select" data-id="${p.id}" aria-label="Stav účasti pre ${escapeHtml(fullName)}">
                    ${renderStatusOptions(p.status)}
                  </select>
                  <select class="status-select accommodation-select" data-id="${p.id}" aria-label="Ubytovanie pre ${escapeHtml(fullName)}">
                    ${renderAccommodationOptions(p.accommodation)}
                  </select>
                </div>
                <button type="button" class="edit-btn" data-edit-id="${p.id}">Doplniť / upraviť</button>
              </div>`
            : '';

        return `
          <article class="attendee-card${p.deceased ? ' is-memoriam' : ''}${isSelf ? ' is-self' : ''}">
            <div class="card-top">
              <div class="card-name-wrap">
                <span class="card-id">#${p.id}${selfBadgeHtml}</span>
                <h3 class="card-name">${escapeHtml(fullName)}</h3>
                ${maidenHtml}
              </div>
              <span class="status-badge ${STATUS_CLASSES[p.status] || 'status-uncontacted'}">
                ${escapeHtml(STATUS_LABELS[p.status] || 'Neoslovený')}
              </span>
            </div>
            <div class="contact-list">
              ${phonesHtml}
              ${emailsHtml}
              ${noContactHtml}
            </div>
            ${accomHtml}
            ${notesHtml}
            ${linksHtml}
            ${footerHtml}
          </article>
        `;
      })
      .join('');
  }

  function renderTable(filtered) {
    const container = document.getElementById('attendees-container');
    container.className = 'table-wrap';

    if (filtered.length === 0) {
      container.innerHTML =
        '<div class="empty-state">Žiadny spolužiak nezodpovedá zadanému filtru alebo vyhľadávaniu.</div>';
      return;
    }

    const rowsHtml = filtered
      .map((p) => {
        const isSelf = state.attendeeId && String(p.id) === String(state.attendeeId);
        const fullName = `${p.firstName} ${p.surname}`.trim();
        const selfBadgeHtml = isSelf ? '<span class="self-badge">Vaša karta</span>' : '';
        const phones = p.phones
          .map((ph) => `<a href="tel:${escapeHtml(ph.replace(/\s+/g, ''))}">${escapeHtml(ph)}</a>`)
          .join('<br>');
        const emails = p.emails
          .map(
            (em) =>
              `<a href="mailto:${escapeHtml(em.address)}">${escapeHtml(em.address)}</a>${em.note ? ` <small>(${escapeHtml(em.note)})</small>` : ''}`
          )
          .join('<br>');
        const notes = [
          ...p.notes.filter((n) => n !== 'In memoriam').map((n) => escapeHtml(n)),
          ...p.links.map(
            (l) =>
              `<a class="link-chip" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)}</a>`
          ),
        ].join(' ');

        const actionCell = p.deceased
          ? '<span class="status-badge status-memoriam">In memoriam</span>'
          : canEditPerson(p)
            ? `<select class="status-select" data-id="${p.id}" aria-label="Stav účasti pre ${escapeHtml(fullName)}">
                ${renderStatusOptions(p.status)}
              </select>
              <button type="button" class="edit-btn" data-edit-id="${p.id}" style="margin-top:4px;">Upraviť</button>`
            : `<span class="status-badge ${STATUS_CLASSES[p.status] || 'status-uncontacted'}">${escapeHtml(STATUS_LABELS[p.status] || 'Neoslovený')}</span>`;

        const accomCell = p.deceased
          ? '—'
          : canEditPerson(p)
            ? `<select class="status-select accommodation-select" data-id="${p.id}" aria-label="Ubytovanie pre ${escapeHtml(fullName)}">
                ${renderAccommodationOptions(p.accommodation)}
              </select>`
            : escapeHtml(ACCOMMODATION_LABELS[p.accommodation || 'none'] || 'Bez ubytovania');

        return `
          <tr class="${p.deceased ? 'is-memoriam' : ''}${isSelf ? ' is-self' : ''}">
            <td>#${p.id}</td>
            <td>
              <strong>${escapeHtml(fullName)}</strong>${selfBadgeHtml}
              ${p.altSurname ? `<br><small>rod./vyd. ${escapeHtml(p.altSurname)}</small>` : ''}
            </td>
            <td>${phones || '<span class="contact-missing">—</span>'}</td>
            <td>${emails || '<span class="contact-missing">—</span>'}</td>
            <td>${notes || '—'}</td>
            <td>${accomCell}</td>
            <td>${actionCell}</td>
          </tr>
        `;
      })
      .join('');

    container.innerHTML = `
      <table class="attendees-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Meno a priezvisko</th>
            <th>Telefón</th>
            <th>E-mail</th>
            <th>Poznámka / Odkazy</th>
            <th>Ubytovanie</th>
            <th>Účasť</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
  }

  function render() {
    const merged = getMergedAttendees();
    updateCounts(merged);

    const filtered = filterAttendees(merged);
    const summaryEl = document.getElementById('results-summary');
    if (summaryEl) {
      summaryEl.textContent = `Zobrazených ${filtered.length} z ${merged.length} spolužiakov`;
    }

    if (state.view === 'table') {
      renderTable(filtered);
    } else {
      renderCards(filtered);
    }
  }

  function populateRsvpSelect() {
    const select = document.getElementById('rsvp-attendee');
    if (!select) return;
    const sorted = [...state.attendees]
      .filter((p) => canEditPerson(p))
      .sort((a, b) => a.surname.localeCompare(b.surname, 'sk'));

    select.innerHTML =
      (state.isAdmin ? '<option value="">— Vyber si svoje meno —</option>' : '') +
      sorted
        .map((p) => {
          const label = `${p.surname} ${p.firstName}${p.altSurname ? ` (${p.altSurname})` : ''}`;
          return `<option value="${p.id}">${escapeHtml(label)}</option>`;
        })
        .join('');

    if (state.attendeeId) {
      select.value = String(state.attendeeId);
    }
  }

  function showProtectedView() {
    document.getElementById('auth-gate').hidden = true;
    document.getElementById('auth-bar').hidden = false;
    document.getElementById('protected-content').hidden = false;
    const label = state.isAdmin ? `${state.user || 'Organizátor'} (Admin)` : state.user || 'Spolužiak';
    setText('auth-user-name', label);
    populateRsvpSelect();
    render();
    const logsSection = document.getElementById('admin-logs-section');
    if (logsSection) {
      logsSection.hidden = !state.isAdmin;
      if (state.isAdmin) loadAdminLogs();
    }
  }

  async function loadAdminLogs() {
    const tbody = document.getElementById('admin-logs-body');
    if (!tbody || !state.token || !state.isAdmin) return;
    try {
      const res = await fetch(`${API_BASE}/rsvp?logs=1`, {
        headers: { Authorization: `Bearer ${state.token}` },
      });
      const data = await res.json();
      if (!data?.ok || !Array.isArray(data.logs) || data.logs.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3">Zatiaľ žiadne záznamy prihlásení.</td></tr>';
        return;
      }
      tbody.innerHTML = data.logs
        .map((l) => {
          const dt = new Date(l.logged_at).toLocaleString('sk-SK');
          const badge = l.success
            ? '<span class="status-badge status-going">Úspešné</span>'
            : '<span class="status-badge status-not-going">Neúspešné</span>';
          const who = l.attendee_id ? `${escapeHtml(l.matched_name)} (#${l.attendee_id})` : escapeHtml(l.matched_name);
          return `<tr><td>${escapeHtml(dt)}</td><td>${who}</td><td>${badge}</td></tr>`;
        })
        .join('');
    } catch (_) {
      tbody.innerHTML = '<tr><td colspan="3">Nepodarilo sa načítať históriu prihlásení.</td></tr>';
    }
  }

  function showLoginView() {
    state.token = '';
    state.attendeeId = '';
    state.isAdmin = false;
    state.attendees = [];
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(ATTENDEE_ID_KEY);
    document.getElementById('auth-gate').hidden = false;
    document.getElementById('auth-bar').hidden = true;
    document.getElementById('protected-content').hidden = true;
  }

  async function loadPublicStats() {
    try {
      const res = await fetch(`${API_BASE}/login`);
      const data = await res.json();
      if (data?.ok && data.stats) {
        const s = data.stats;
        setText('stat-total', s.total);
        setText('stat-contacts', s.with_contact);
        setText('stat-confirmed', s.confirmed);
        setText('stat-missing', Math.max(0, s.total - s.with_contact - s.memoriam));
      }
    } catch (_) {
      // Necháme predvolené čísla v HTML
    }
  }

  async function loadProtectedAttendees() {
    if (!state.token) {
      showLoginView();
      return false;
    }

    try {
      const res = await fetch(`${API_BASE}/rsvp`, {
        headers: { Authorization: `Bearer ${state.token}` },
      });
      if (res.status === 401) {
        showLoginView();
        return false;
      }
      const data = await res.json();
      if (data?.ok && Array.isArray(data.attendees)) {
        state.attendees = data.attendees;
        if (data.me) {
          state.isAdmin = Boolean(data.me.isAdmin);
          if (data.me.attendeeId) {
            state.attendeeId = String(data.me.attendeeId);
          }
          if (data.me.user) {
            state.user = data.me.user;
          }
        }
        showProtectedView();
        return true;
      }
    } catch (_) {
      // Ak API zlyhá pri načítaní, zostaneme na aktuálnom stave
    }
    return false;
  }

  async function saveAttendeeUpdate(id, patch) {
    if (!state.token) return false;

    const res = await fetch(`${API_BASE}/rsvp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.token}`,
      },
      body: JSON.stringify({ id, ...patch }),
    });

    if (res.status === 401) {
      showLoginView();
      return false;
    }

    const data = await res.json();
    if (!data?.ok || !data.record) {
      throw new Error(data?.error || 'Nepodarilo sa uložiť zmenu.');
    }

    const idx = state.attendees.findIndex((p) => p.id === id);
    if (idx !== -1) {
      state.attendees[idx] = {
        ...state.attendees[idx],
        status: data.record.status,
        accommodation: data.record.accommodation || 'none',
        customPhone: data.record.customPhone,
        customEmail: data.record.customEmail,
        customNote: data.record.customNote,
      };
      render();
    }
    return true;
  }

  function openEditModal(id) {
    const merged = getMergedAttendees();
    const person = merged.find((p) => p.id === id);
    if (!person || person.deceased) return;

    document.getElementById('edit-id').value = String(id);
    document.getElementById('modal-title').textContent = `${person.firstName} ${person.surname}`;
    document.getElementById('edit-phone').value = person.customPhone || '';
    document.getElementById('edit-email').value = person.customEmail || '';
    document.getElementById('edit-accommodation').value = person.accommodation || 'none';
    document.getElementById('edit-note').value = person.customNote || '';
    document.getElementById('edit-modal').hidden = false;
  }

  function closeEditModal() {
    document.getElementById('edit-modal').hidden = true;
  }

  function exportCsv() {
    const merged = getMergedAttendees();
    const header = ['ID', 'Priezvisko', 'Meno', 'Vydata/Rodna', 'Ucast', 'Ubytovanie', 'Telefon', 'Email', 'Poznamka'];
    const csvEscape = (v) => {
      const s = (v || '').toString();
      if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };

    const lines = [header.join(',')];
    for (const p of merged) {
      lines.push(
        [
          p.id,
          csvEscape(p.surname),
          csvEscape(p.firstName),
          csvEscape(p.altSurname),
          csvEscape(STATUS_LABELS[p.status] || p.status),
          csvEscape(p.deceased ? '' : ACCOMMODATION_LABELS[p.accommodation || 'none'] || ''),
          csvEscape(p.phones.join(' | ')),
          csvEscape(p.emails.map((e) => e.address).join(' | ')),
          csvEscape(p.notes.join(' | ')),
        ].join(',')
      );
    }

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'svf-zilina-1997-stretnutie-2027.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function bindEvents() {
    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('login-error');
      const btn = document.getElementById('login-submit-btn');
      errEl.hidden = true;
      btn.disabled = true;
      btn.textContent = 'Overujem…';

      try {
        const code = document.getElementById('login-code').value.trim();
        const res = await fetch(`${API_BASE}/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok || !data.token) {
          errEl.textContent = data?.error || 'Prihlásenie zlyhalo.';
          errEl.hidden = false;
          return;
        }
        state.token = data.token;
        state.user = data.user || 'Spolužiak';
        state.attendeeId = data.attendeeId ? String(data.attendeeId) : '';
        state.isAdmin = Boolean(data.isAdmin);
        localStorage.setItem(TOKEN_KEY, state.token);
        localStorage.setItem(USER_KEY, state.user);
        if (state.attendeeId) {
          localStorage.setItem(ATTENDEE_ID_KEY, state.attendeeId);
        } else {
          localStorage.removeItem(ATTENDEE_ID_KEY);
        }
        document.getElementById('login-code').value = '';
        await loadProtectedAttendees();
      } catch (_) {
        errEl.textContent = 'Nepodarilo sa spojiť so serverom.';
        errEl.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Prihlásiť sa a zobraziť zoznam';
      }
    });

    document.getElementById('logout-btn').addEventListener('click', () => {
      showLoginView();
    });

    document.getElementById('search-input').addEventListener('input', (e) => {
      state.search = e.target.value;
      render();
    });

    document.getElementById('filter-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-pill');
      if (!btn) return;
      document.querySelectorAll('.filter-pill').forEach((el) => el.classList.remove('active'));
      btn.classList.add('active');
      state.filter = btn.dataset.filter;
      render();
    });

    document.querySelectorAll('.toggle-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.toggle-btn').forEach((el) => el.classList.remove('active'));
        btn.classList.add('active');
        state.view = btn.dataset.view;
        render();
      });
    });

    document.getElementById('attendees-container').addEventListener('change', async (e) => {
      const select = e.target.closest('.status-select');
      if (!select) return;
      const id = parseInt(select.dataset.id, 10);
      const isAccom = select.classList.contains('accommodation-select');
      select.disabled = true;
      try {
        await saveAttendeeUpdate(id, isAccom ? { accommodation: select.value } : { status: select.value });
      } catch (err) {
        alert(err.message);
        await loadProtectedAttendees();
      } finally {
        select.disabled = false;
      }
    });

    document.getElementById('attendees-container').addEventListener('click', (e) => {
      const btn = e.target.closest('.edit-btn');
      if (!btn) return;
      const id = parseInt(btn.dataset.editId, 10);
      openEditModal(id);
    });

    document.getElementById('modal-close-btn').addEventListener('click', closeEditModal);
    document.getElementById('modal-cancel-btn').addEventListener('click', closeEditModal);
    document.getElementById('edit-modal').addEventListener('click', (e) => {
      if (e.target.id === 'edit-modal') closeEditModal();
    });

    document.getElementById('edit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = parseInt(document.getElementById('edit-id').value, 10);
      try {
        await saveAttendeeUpdate(id, {
          customPhone: document.getElementById('edit-phone').value.trim(),
          customEmail: document.getElementById('edit-email').value.trim(),
          accommodation: document.getElementById('edit-accommodation').value,
          customNote: document.getElementById('edit-note').value.trim(),
        });
        closeEditModal();
      } catch (err) {
        alert(err.message);
      }
    });

    document.getElementById('rsvp-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = parseInt(document.getElementById('rsvp-attendee').value, 10);
      if (!id) return;

      const submitBtn = document.getElementById('rsvp-submit-btn');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Ukladám…';

      const status = document.getElementById('rsvp-status').value;
      const accommodation = document.getElementById('rsvp-accommodation').value;
      const phone = document.getElementById('rsvp-phone').value.trim();
      const email = document.getElementById('rsvp-email').value.trim();
      const note = document.getElementById('rsvp-note').value.trim();

      const patch = { status, accommodation };
      if (phone) patch.customPhone = phone;
      if (email) patch.customEmail = email;
      if (note) patch.customNote = note;

      try {
        await saveAttendeeUpdate(id, patch);

        const person = getMergedAttendees().find((p) => p.id === id);
        const fullName = person ? `${person.firstName} ${person.surname}` : `#${id}`;
        const msgLines = [
          `Stretnutie SvF Žilina 1997 (26. – 27. 6. 2027)`,
          `Meno: ${fullName}`,
          `Účasť: ${STATUS_LABELS[status] || status}`,
          `Ubytovanie: ${ACCOMMODATION_LABELS[accommodation] || accommodation}`,
        ];
        if (phone) msgLines.push(`Telefón: ${phone}`);
        if (email) msgLines.push(`E-mail: ${email}`);
        if (note) msgLines.push(`Poznámka: ${note}`);

        document.getElementById('rsvp-message-preview').textContent = msgLines.join('\n');
        document.getElementById('rsvp-feedback').hidden = false;
      } catch (err) {
        alert(err.message);
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Uložiť účasť do databázy';
      }
    });

    document.getElementById('copy-rsvp-btn').addEventListener('click', async () => {
      const text = document.getElementById('rsvp-message-preview').textContent;
      const btn = document.getElementById('copy-rsvp-btn');
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = 'Skopírované!';
        setTimeout(() => {
          btn.textContent = 'Skopírovať správu pre organizátora';
        }, 2000);
      } catch (_) {
        btn.textContent = 'Označ a skopíruj text vyššie';
      }
    });

    document.getElementById('export-csv-btn').addEventListener('click', exportCsv);

    const refreshLogsBtn = document.getElementById('refresh-logs-btn');
    if (refreshLogsBtn) {
      refreshLogsBtn.addEventListener('click', loadAdminLogs);
    }
  }

  bindEvents();
  updateCountdown();
  setInterval(updateCountdown, 1000);
  loadPublicStats();
  if (state.token) {
    loadProtectedAttendees();
  }
})();
