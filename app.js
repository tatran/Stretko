(function () {
  const STORAGE_KEY = 'svf_zilina_1997_state_v1';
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

  let state = {
    overrides: {}, // { [id]: { status, customPhone, customEmail, customNote } }
    filter: 'all',
    search: '',
    view: 'cards',
  };

  function loadOverrides() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          state.overrides = parsed;
        }
      }
    } catch (_) {
      state.overrides = {};
    }
  }

  function saveOverrides() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.overrides));
    } catch (_) {
      // Ignorovať chybu úložiska (napr. anonymný režim)
    }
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
    const base = Array.isArray(window.REUNION_ATTENDEES) ? window.REUNION_ATTENDEES : [];
    return base.map((person) => {
      const ov = state.overrides[person.id] || {};
      const phones = [...person.phones];
      if (ov.customPhone && !phones.includes(ov.customPhone)) {
        phones.unshift(ov.customPhone);
      }

      const emails = [...person.emails];
      if (ov.customEmail && !emails.some((e) => e.address.toLowerCase() === ov.customEmail.toLowerCase())) {
        emails.unshift({ address: ov.customEmail, note: 'doplnené' });
      }

      const notes = [...person.notes];
      if (ov.customNote) {
        notes.push(ov.customNote);
      }

      const status = person.deceased ? 'memoriam' : ov.status || 'uncontacted';
      const hasContact = phones.length > 0 || emails.length > 0;

      return {
        ...person,
        phones,
        emails,
        notes,
        status,
        hasContact,
        customPhone: ov.customPhone || '',
        customEmail: ov.customEmail || '',
        customNote: ov.customNote || '',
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

  function updateCounts(list) {
    const total = list.length;
    const withContact = list.filter((p) => p.hasContact).length;
    const missingContact = list.filter((p) => !p.hasContact && !p.deceased).length;
    const going = list.filter((p) => p.status === 'going').length;
    const maybe = list.filter((p) => p.status === 'maybe').length;
    const notGoing = list.filter((p) => p.status === 'not-going').length;
    const memoriam = list.filter((p) => p.deceased).length;

    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };

    set('stat-total', total);
    set('stat-contacts', withContact);
    set('stat-confirmed', going);
    set('stat-missing', missingContact);

    set('cnt-all', total);
    set('cnt-with-contact', withContact);
    set('cnt-missing-contact', missingContact);
    set('cnt-going', going);
    set('cnt-maybe', maybe);
    set('cnt-not-going', notGoing);
    set('cnt-memoriam', memoriam);
  }

  function filterAttendees(list) {
    const q = normalizeText(state.search.trim());
    return list.filter((p) => {
      if (state.filter === 'with-contact' && !p.hasContact) return false;
      if (state.filter === 'missing-contact' && (p.hasContact || p.deceased)) return false;
      if (state.filter === 'going' && p.status !== 'going') return false;
      if (state.filter === 'maybe' && p.status !== 'maybe') return false;
      if (state.filter === 'not-going' && p.status !== 'not-going') return false;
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
        const fullName = `${p.firstName} ${p.surname}`.trim();
        const maidenHtml = p.altSurname
          ? `<span class="card-maiden">rod./vyd. ${escapeHtml(p.altSurname)}</span>`
          : '';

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

        const footerHtml = p.deceased
          ? `<div class="card-footer"><span class="card-maiden">Spomíname s úctou</span></div>`
          : `<div class="card-footer">
              <select class="status-select" data-id="${p.id}" aria-label="Stav účasti pre ${escapeHtml(fullName)}">
                ${renderStatusOptions(p.status)}
              </select>
              <button type="button" class="edit-btn" data-edit-id="${p.id}">Doplniť / upraviť</button>
            </div>`;

        return `
          <article class="attendee-card${p.deceased ? ' is-memoriam' : ''}">
            <div class="card-top">
              <div class="card-name-wrap">
                <span class="card-id">#${p.id}</span>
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
        const fullName = `${p.firstName} ${p.surname}`.trim();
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
          : `<select class="status-select" data-id="${p.id}" aria-label="Stav účasti pre ${escapeHtml(fullName)}">
              ${renderStatusOptions(p.status)}
            </select>
            <button type="button" class="edit-btn" data-edit-id="${p.id}" style="margin-top:4px;">Upraviť</button>`;

        return `
          <tr class="${p.deceased ? 'is-memoriam' : ''}">
            <td>#${p.id}</td>
            <td>
              <strong>${escapeHtml(fullName)}</strong>
              ${p.altSurname ? `<br><small>rod./vyd. ${escapeHtml(p.altSurname)}</small>` : ''}
            </td>
            <td>${phones || '<span class="contact-missing">—</span>'}</td>
            <td>${emails || '<span class="contact-missing">—</span>'}</td>
            <td>${notes || '—'}</td>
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
    const base = Array.isArray(window.REUNION_ATTENDEES) ? window.REUNION_ATTENDEES : [];
    const sorted = [...base]
      .filter((p) => !p.deceased)
      .sort((a, b) => a.surname.localeCompare(b.surname, 'sk'));

    select.innerHTML =
      '<option value="">— Vyber si svoje meno —</option>' +
      sorted
        .map((p) => {
          const label = `${p.surname} ${p.firstName}${p.altSurname ? ` (${p.altSurname})` : ''}`;
          return `<option value="${p.id}">${escapeHtml(label)}</option>`;
        })
        .join('');
  }

  function setAttendeeOverride(id, patch) {
    const current = state.overrides[id] || {};
    state.overrides[id] = { ...current, ...patch };
    saveOverrides();
    render();
  }

  function openEditModal(id) {
    const merged = getMergedAttendees();
    const person = merged.find((p) => p.id === id);
    if (!person || person.deceased) return;

    document.getElementById('edit-id').value = String(id);
    document.getElementById('modal-title').textContent = `${person.firstName} ${person.surname}`;
    document.getElementById('edit-phone').value = person.customPhone || '';
    document.getElementById('edit-email').value = person.customEmail || '';
    document.getElementById('edit-note').value = person.customNote || '';
    document.getElementById('edit-modal').hidden = false;
  }

  function closeEditModal() {
    document.getElementById('edit-modal').hidden = true;
  }

  function exportCsv() {
    const merged = getMergedAttendees();
    const header = ['ID', 'Priezvisko', 'Meno', 'Vydata/Rodna', 'Ucast', 'Telefon', 'Email', 'Poznamka'];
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

    document.getElementById('attendees-container').addEventListener('change', (e) => {
      const select = e.target.closest('.status-select');
      if (!select) return;
      const id = parseInt(select.dataset.id, 10);
      setAttendeeOverride(id, { status: select.value });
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

    document.getElementById('edit-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = parseInt(document.getElementById('edit-id').value, 10);
      setAttendeeOverride(id, {
        customPhone: document.getElementById('edit-phone').value.trim(),
        customEmail: document.getElementById('edit-email').value.trim(),
        customNote: document.getElementById('edit-note').value.trim(),
      });
      closeEditModal();
    });

    document.getElementById('rsvp-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = parseInt(document.getElementById('rsvp-attendee').value, 10);
      if (!id) return;

      const status = document.getElementById('rsvp-status').value;
      const phone = document.getElementById('rsvp-phone').value.trim();
      const email = document.getElementById('rsvp-email').value.trim();
      const note = document.getElementById('rsvp-note').value.trim();

      const patch = { status };
      if (phone) patch.customPhone = phone;
      if (email) patch.customEmail = email;
      if (note) patch.customNote = note;
      setAttendeeOverride(id, patch);

      const person = getMergedAttendees().find((p) => p.id === id);
      const fullName = person ? `${person.firstName} ${person.surname}` : `#${id}`;
      const msgLines = [
        `Stretnutie SvF Žilina 1997 (26. – 27. 6. 2027)`,
        `Meno: ${fullName}`,
        `Účasť: ${STATUS_LABELS[status] || status}`,
      ];
      if (phone) msgLines.push(`Telefón: ${phone}`);
      if (email) msgLines.push(`E-mail: ${email}`);
      if (note) msgLines.push(`Poznámka: ${note}`);

      document.getElementById('rsvp-message-preview').textContent = msgLines.join('\n');
      document.getElementById('rsvp-feedback').hidden = false;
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

    document.getElementById('reset-data-btn').addEventListener('click', () => {
      if (window.confirm('Naozaj chcete vymazať lokálne zmeny účasti a vrátiť pôvodný zoznam z CSV?')) {
        state.overrides = {};
        saveOverrides();
        render();
      }
    });
  }

  loadOverrides();
  populateRsvpSelect();
  bindEvents();
  updateCountdown();
  setInterval(updateCountdown, 1000);
  render();
})();
