const CALLSIGN_WORDS = [
  'ASH', 'EMBER', 'FROST', 'RUST', 'HUSK', 'ECHO', 'GLASS', 'DRIFT',
  'HOLLOW', 'MOSS', 'TIDE', 'WICK', 'GALE', 'SEAM', 'CHAR', 'BRINE',
  'LOAM', 'THAW', 'SPARK', 'MARROW', 'QUARRY', 'STATIC', 'DUST', 'ROOT'
];

// Deterministic — the same email always resolves to the same callsign,
// so it can be regenerated on the fly without needing to store it separately.
function generateCallsign(email) {
  let hash = 5381;
  for (let i = 0; i < email.length; i++) {
    hash = ((hash << 5) + hash + email.charCodeAt(i)) >>> 0;
  }
  const word = CALLSIGN_WORDS[hash % CALLSIGN_WORDS.length];
  const num = 10 + (Math.floor(hash / CALLSIGN_WORDS.length) % 90);
  return `${word}-${num}`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Handle the email signup endpoint
    if (url.pathname === '/api/subscribe' && request.method === 'POST') {
      return handleSubscribe(request, env);
    }

    // Everything else: serve the static site (index.html, dead-moon.jpg, etc.)
    return env.ASSETS.fetch(request);
  }
};

async function handleSubscribe(request, env) {
  let body;
  try {
    body = await request.json();
  } catch (err) {
    return json({ error: 'Invalid request.' }, 400);
  }

  const email = (body.email || '').trim().toLowerCase();

  // Basic email format check
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!email || !emailPattern.test(email) || email.length > 320) {
    return json({ error: 'That doesn\'t look like a valid email.' }, 400);
  }

  const callsign = generateCallsign(email);

  // Forward the signup to Beehiiv — it handles storage, dedup,
  // double opt-in, and the confirmation email itself.
  const beehiivRes = await fetch(
    `https://api.beehiiv.com/v2/publications/${env.BEEHIIV_PUBLICATION_ID}/subscriptions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${env.BEEHIIV_API_KEY}`
      },
      body: JSON.stringify({
        email,
        reactivate_existing: false,
        send_welcome_email: true,
        utm_source: 'songofthetraveller.com',
        utm_medium: 'hero_form',
        referring_site: 'https://songofthetraveller.com',
        custom_fields: [
          { name: 'Callsign', value: callsign }
        ]
      })
    }
  );

  if (!beehiivRes.ok) {
    const errText = await beehiivRes.text();
    console.error(`Beehiiv subscribe failed: status ${beehiivRes.status} — ${errText}`);

    // Beehiiv returns 400 if the email is already subscribed —
    // treat that as a success from the visitor's point of view.
    if (beehiivRes.status === 400 && /already/i.test(errText)) {
      return json({ ok: true, already: true, callsign });
    }
    return json({ error: 'Could not subscribe right now. Try again shortly.' }, 502);
  }

  return json({ ok: true, callsign });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}
