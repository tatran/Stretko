import { neon } from '@neondatabase/serverless';
import { CORS_HEADERS, jsonResponse, signToken } from './_auth.mjs';

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method === 'GET') {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      return jsonResponse({ ok: false, error: 'DATABASE_URL nie je nastavená.' }, 500);
    }
    try {
      const sql = neon(dbUrl);
      const rows = await sql`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'going')::int AS confirmed,
          COUNT(*) FILTER (WHERE deceased = TRUE)::int AS memoriam,
          COUNT(*) FILTER (
            WHERE jsonb_array_length(phones) > 0
               OR jsonb_array_length(emails) > 0
               OR custom_phone <> ''
               OR custom_email <> ''
          )::int AS with_contact
        FROM public.stretko_1997_rsvp
      `;
      const row = rows[0] || { total: 75, confirmed: 0, memoriam: 1, with_contact: 57 };
      return jsonResponse({ ok: true, stats: row });
    } catch {
      return jsonResponse({ ok: false, error: 'Nepodarilo sa načítať štatistiky.' }, 500);
    }
  }

  if (req.method === 'POST') {
    try {
      const body = await req.json();
      const inputCode = String(body?.code || '').trim();
      const expectedCode = String(process.env.ACCESS_CODE || 'SvF1997').trim();

      if (!inputCode || inputCode !== expectedCode) {
        return jsonResponse({ ok: false, error: 'Nesprávny prístupový kód.' }, 401);
      }

      const displayName = String(body?.name || '').trim().slice(0, 80) || 'Spolužiak';
      const token = signToken({
        user: displayName,
        exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
      });

      return jsonResponse({ ok: true, token, user: displayName });
    } catch {
      return jsonResponse({ ok: false, error: 'Neplatná požiadavka.' }, 400);
    }
  }

  return jsonResponse({ ok: false, error: 'Nepodporovaná metóda.' }, 405);
};
