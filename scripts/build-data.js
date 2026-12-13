const fs = require('fs');
const path = require('path');

function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function classifyLinkLabel(url) {
  const lower = url.toLowerCase();
  if (lower.includes('linkedin.com')) return 'LinkedIn';
  if (lower.includes('facebook.com')) return 'Facebook';
  if (lower.includes('sksi.sk')) return 'SKSI profil';
  if (lower.includes('strabag.com')) return 'Strabag profil';
  return 'Odkaz';
}

function isPhoneLike(val) {
  const cleaned = val.replace(/^mobil:\s*/i, '').trim();
  return /^(\+?\d[\d\s\-]{6,}\d)$/.test(cleaned);
}

function cleanPhone(val) {
  return val.replace(/^mobil:\s*/i, '').trim();
}

const csvPath = path.join(__dirname, '..', 'Zilina, SvF, rocnik 1997 - Sheet1.csv');
const raw = fs.readFileSync(csvPath, 'utf8');
const rows = parseCSV(raw);

const attendees = [];

for (let i = 1; i < rows.length; i++) {
  const cols = rows[i].map((c) => c.trim());
  const idNum = parseInt(cols[0], 10);
  if (Number.isNaN(idNum)) continue;

  const surname = cols[1] || '';
  const firstName = cols[2] || '';
  const col3 = cols[3] || '';

  let altSurname = '';
  const notes = [];
  const phones = [];
  const emails = [];
  const links = [];
  let deceased = false;

  if (col3) {
    const lower3 = col3.toLowerCase();
    if (lower3.includes('zosnul')) {
      deceased = true;
      notes.push('In memoriam');
    } else if (lower3.includes('skončil') || lower3.includes('neskôr')) {
      notes.push(col3);
    } else {
      altSurname = col3;
    }
  }

  for (let c = 4; c < cols.length; c++) {
    const val = cols[c];
    if (!val) continue;
    const lower = val.toLowerCase();

    if (lower.includes('zosnul')) {
      deceased = true;
      if (!notes.includes('In memoriam')) notes.push('In memoriam');
    } else if (/^https?:\/\//i.test(val)) {
      links.push({ url: val, label: classifyLinkLabel(val) });
    } else if (val.includes('@')) {
      const emailMatch = val.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/);
      if (emailMatch) {
        const email = emailMatch[0];
        const remainder = val.replace(email, '').replace(/^[\s\-–]+|[\s\-–]+$/g, '').trim();
        emails.push({ address: email, note: remainder || null });
      } else {
        notes.push(val);
      }
    } else if (isPhoneLike(val)) {
      phones.push(cleanPhone(val));
    } else {
      notes.push(val.replace(/\s*\n\s*/g, ', '));
    }
  }

  const hasContact = phones.length > 0 || emails.length > 0;

  attendees.push({
    id: idNum,
    surname,
    firstName,
    altSurname,
    phones,
    emails,
    links,
    notes,
    deceased,
    hasContact,
  });
}

const outDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

const jsContent =
  '// Automaticky vygenerované zo súboru: Zilina, SvF, rocnik 1997 - Sheet1.csv\n' +
  'window.REUNION_ATTENDEES = ' +
  JSON.stringify(attendees, null, 2) +
  ';\n';

fs.writeFileSync(path.join(outDir, 'attendees.js'), jsContent, 'utf8');
console.log(`Generated ${attendees.length} attendees.`);
console.log('With contact:', attendees.filter((a) => a.hasContact).length);
console.log('Deceased:', attendees.filter((a) => a.deceased).length);
