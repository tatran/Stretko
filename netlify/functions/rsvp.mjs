import { neon } from '@neondatabase/serverless';
import { CORS_HEADERS, jsonResponse, verifyToken } from './_auth.mjs';

const ALLOWED_STATUSES = new Set(['uncontacted', 'invited', 'going', 'maybe', 'not-going']);
const ALLOWED_ACCOMMODATIONS = new Set(['none', 'one-night', 'two-nights']);
const ADMIN_IDS = new Set([25, 60]); // 25: Lubos Kostros, 60: Beata Svecova

function isSessionAdmin(session) {
  return Boolean(session?.isAdmin) || ADMIN_IDS.has(Number(session?.attendeeId));
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const session = verifyToken(req.headers.get('authorization'));
  if (!session) {
    return jsonResponse({ ok: false, error: 'Prístup len pre prihlásených spolužiakov.' }, 401);
  }

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    return jsonResponse({ ok: false, error: 'DATABASE_URL nie je nastavená.' }, 500);
  }

  const sql = neon(dbUrl);

  try {
    if (req.method === 'GET') {
      const url = new URL(req.url);
      if (url.searchParams.get('logs') === '1') {
        if (!isSessionAdmin(session)) {
          return jsonResponse({ ok: false, error: 'Prístup iba pre administrátora.' }, 403);
        }
        try {
          const logs = await sql`
            SELECT id, logged_at, matched_name, attendee_id, success
            FROM public.stretko_1997_login_logs
            ORDER BY logged_at DESC
            LIMIT 100
          `;
          return jsonResponse({ ok: true, logs });
        } catch {
          return jsonResponse({ ok: true, logs: [] });
        }
      }

      const rows = await sql`
        SELECT
          attendee_id,
          surname,
          first_name,
          alt_surname,
          phones,
          emails,
          links,
          notes,
          deceased,
          status,
          accommodation,
          custom_phone,
          custom_email,
          custom_note,
          updated_at
        FROM public.stretko_1997_rsvp
        ORDER BY attendee_id ASC
      `;

      const attendees = rows.map((row) => ({
        id: row.attendee_id,
        surname: row.surname,
        firstName: row.first_name,
        altSurname: row.alt_surname || '',
        phones: Array.isArray(row.phones) ? row.phones : [],
        emails: Array.isArray(row.emails) ? row.emails : [],
        links: Array.isArray(row.links) ? row.links : [],
        notes: Array.isArray(row.notes) ? row.notes : [],
        deceased: Boolean(row.deceased),
        status: row.deceased ? 'memoriam' : row.status || 'uncontacted',
        accommodation: row.accommodation || 'none',
        customPhone: row.custom_phone || '',
        customEmail: row.custom_email || '',
        customNote: row.custom_note || '',
        updatedAt: row.updated_at,
      }));

      return jsonResponse({
        ok: true,
        attendees,
        me: {
          attendeeId: session.attendeeId ?? null,
          isAdmin: isSessionAdmin(session),
          user: session.user || 'Spolužiak',
        },
      });
    }

    if (req.method === 'POST') {
      const body = await req.json();
      const id = Number.parseInt(body?.id, 10);
      if (!Number.isInteger(id) || id < 1 || id > 500) {
        return jsonResponse({ ok: false, error: 'Neplatné ID spolužiaka.' }, 400);
      }

      const canEdit = isSessionAdmin(session) || Number(session.attendeeId) === id;
      if (!canEdit) {
        return jsonResponse(
          {
            ok: false,
            error: 'Meniť údaje môže iba majiteľ karty alebo administrátor.',
          },
          403
        );
      }

      const existingRows = await sql`
        SELECT deceased, status, accommodation, custom_phone, custom_email, custom_note
        FROM public.stretko_1997_rsvp
        WHERE attendee_id = ${id}
      `;
      if (existingRows.length === 0) {
        return jsonResponse({ ok: false, error: 'Spolužiak sa nenašiel.' }, 404);
      }

      const existing = existingRows[0];
      if (existing.deceased) {
        return jsonResponse({ ok: false, error: 'Tento záznam nie je možné upraviť.' }, 400);
      }

      const nextStatus = body.status !== undefined ? String(body.status) : existing.status;
      if (!ALLOWED_STATUSES.has(nextStatus)) {
        return jsonResponse({ ok: false, error: 'Neplatný stav účasti.' }, 400);
      }

      const nextAccommodation =
        body.accommodation !== undefined
          ? String(body.accommodation)
          : existing.accommodation || 'none';
      if (!ALLOWED_ACCOMMODATIONS.has(nextAccommodation)) {
        return jsonResponse({ ok: false, error: 'Neplatná voľba ubytovania.' }, 400);
      }

      const nextPhone =
        body.customPhone !== undefined
          ? String(body.customPhone).trim().slice(0, 80)
          : existing.custom_phone;
      const nextEmail =
        body.customEmail !== undefined
          ? String(body.customEmail).trim().slice(0, 120)
          : existing.custom_email;
      const nextNote =
        body.customNote !== undefined
          ? String(body.customNote).trim().slice(0, 500)
          : existing.custom_note;

      await sql`
        UPDATE public.stretko_1997_rsvp
        SET
          status = ${nextStatus},
          accommodation = ${nextAccommodation},
          custom_phone = ${nextPhone},
          custom_email = ${nextEmail},
          custom_note = ${nextNote},
          updated_at = NOW()
        WHERE attendee_id = ${id}
      `;

      return jsonResponse({
        ok: true,
        record: {
          id,
          status: nextStatus,
          accommodation: nextAccommodation,
          customPhone: nextPhone,
          customEmail: nextEmail,
          customNote: nextNote,
        },
      });
    }

    return jsonResponse({ ok: false, error: 'Nepodporovaná metóda.' }, 405);
  } catch (err) {
    console.error('RSVP API error:', err);
    return jsonResponse({ ok: false, error: 'Chyba databázy.' }, 500);
  }
};
