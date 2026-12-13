import { neon } from '@neondatabase/serverless';
import { CORS_HEADERS, jsonResponse, signToken } from './_auth.mjs';

const ADMIN_IDS = new Set([25, 60]); // 25: Lubos Kostros, 60: Beata Svecova

function normalizeName(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function phoneVariants(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length < 7) return [];
  const variants = new Set([digits]);
  const noLeadingZeros = digits.replace(/^0+/, '');
  if (noLeadingZeros.length >= 7) variants.add(noLeadingZeros);
  const withoutCountry = noLeadingZeros.replace(/^(421|420|44|1)/, '').replace(/^0+/, '');
  if (withoutCountry.length >= 7) variants.add(withoutCountry);
  return [...variants];
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    return jsonResponse({ ok: false, error: 'DATABASE_URL nie je nastavená.' }, 500);
  }

  const sql = neon(dbUrl);

  async function recordLoginLog({ enteredCode, matchedName, attendeeId, success }) {
    try {
      await sql`
        INSERT INTO public.stretko_1997_login_logs
          (entered_code, matched_name, attendee_id, success)
        VALUES
          (${String(enteredCode || '').slice(0, 80)}, ${String(matchedName || '').slice(0, 120)}, ${attendeeId ?? null}, ${Boolean(success)})
      `;
    } catch (_) {
      // Tabuľka logov ešte nemusí existovať – prihlásenie tým neblokujeme
    }
  }

  if (req.method === 'GET') {
    try {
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
      const rawCode = String(body?.code || '').trim();
      if (!rawCode) {
        return jsonResponse({ ok: false, error: 'Zadajte prihlasovací kód.' }, 400);
      }

      const organizerCode = String(process.env.ACCESS_CODE || '').trim();
      if (organizerCode && rawCode === organizerCode) {
        await recordLoginLog({
          enteredCode: '***',
          matchedName: 'Organizátor',
          attendeeId: null,
          success: true,
        });
        const token = signToken({
          attendeeId: null,
          isAdmin: true,
          user: 'Organizátor',
          exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
        });
        return jsonResponse({ ok: true, token, user: 'Organizátor', attendeeId: null, isAdmin: true });
      }

      const normInput = normalizeName(rawCode);
      const rows = await sql`
        SELECT attendee_id, first_name, surname, phones, custom_phone
        FROM public.stretko_1997_rsvp
        WHERE deceased = FALSE
      `;

      let matched = null;
      for (const row of rows) {
        const normFirst = normalizeName(row.first_name);
        if (!normFirst || !normInput.startsWith(normFirst)) continue;

        const restDigits = normInput.slice(normFirst.length).replace(/\D/g, '');
        if (restDigits.length < 7) continue;

        const allPhones = [
          ...(Array.isArray(row.phones) ? row.phones : []),
          ...(row.custom_phone ? [row.custom_phone] : []),
        ];

        const allowedVariants = new Set();
        for (const ph of allPhones) {
          for (const v of phoneVariants(ph)) allowedVariants.add(v);
        }

        const restNoZeros = restDigits.replace(/^0+/, '');
        if (allowedVariants.has(restDigits) || allowedVariants.has(restNoZeros)) {
          matched = row;
          break;
        }
      }

      if (!matched) {
        await recordLoginLog({
          enteredCode: rawCode,
          matchedName: rawCode,
          attendeeId: null,
          success: false,
        });
        return jsonResponse(
          {
            ok: false,
            error:
              'Nesprávne údaje. Zadajte svoje krstné meno a telefónne číslo bez medzier (napr. Peter905123456).',
          },
          401
        );
      }

      const fullName = `${matched.first_name} ${matched.surname}`.trim();
      await recordLoginLog({
        enteredCode: matched.first_name,
        matchedName: fullName,
        attendeeId: matched.attendee_id,
        success: true,
      });
      const isAdmin = ADMIN_IDS.has(matched.attendee_id);
      const token = signToken({
        attendeeId: matched.attendee_id,
        isAdmin,
        user: fullName,
        exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
      });

      return jsonResponse({
        ok: true,
        token,
        user: fullName,
        attendeeId: matched.attendee_id,
        isAdmin,
      });
    } catch {
      return jsonResponse({ ok: false, error: 'Neplatná požiadavka.' }, 400);
    }
  }

  return jsonResponse({ ok: false, error: 'Nepodporovaná metóda.' }, 405);
};
