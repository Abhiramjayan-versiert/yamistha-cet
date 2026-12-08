/* Checks every value a visitor sends, the same rules the form applies. */

export function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

const EMAIL = /^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/;
const PHONE = /^\+?[0-9]{7,15}$/;

const text = (v, min, max) => typeof v === 'string' && v.trim().length >= min && v.length <= max;

/* Returns a clean registration, or null if anything is out of bounds. */
export function validRegistration(b, festEvents, maxMembers = 4) {
  if (!b || typeof b !== 'object') return null;
  if (!text(b.teamName, 1, 80) || !text(b.college, 1, 140) || !text(b.leaderName, 1, 80)) return null;
  const leaderEmail = cleanText(b.leaderEmail, 200).toLowerCase();
  const leaderPhone = cleanText(b.leaderPhone, 20).replace(/[\s()-]/g, '');
  if (!EMAIL.test(leaderEmail) || !PHONE.test(leaderPhone)) return null;

  if (!Array.isArray(b.members) || b.members.length > Math.min(10, maxMembers)) return null;
  const members = [];
  for (const m of b.members) {
    if (!m || typeof m !== 'object' || !text(m.name, 1, 80)) return null;
    const email = cleanText(m.email ?? '', 200).toLowerCase();
    const phone = cleanText(m.phone ?? '', 20).replace(/[\s()-]/g, '');
    if (email && !EMAIL.test(email)) return null;
    if (phone && !PHONE.test(phone)) return null;
    members.push({ name: cleanText(m.name, 80), email, phone });
  }

  if (!Array.isArray(b.events) || b.events.length < 1 || b.events.length > 30) return null;
  const known = new Map(festEvents.map((e) => [e.slug, e.name]));
  const events = [];
  for (const e of b.events) {
    const slug = typeof e === 'string' ? e : e?.slug;
    if (typeof slug !== 'string' || (known.size > 0 && !known.has(slug))) return null;
    if (!events.some((x) => x.slug === slug)) events.push({ slug, name: known.get(slug) ?? cleanText(e?.name, 120) });
  }

  if (typeof b.accommodation !== 'boolean') return null;
  if (b.paymentReference !== undefined && !text(b.paymentReference ?? '', 0, 80)) return null;
  if (b.message !== undefined && !text(b.message ?? '', 0, 500)) return null;

  return {
    teamName: cleanText(b.teamName, 80),
    college: cleanText(b.college, 140),
    leaderName: cleanText(b.leaderName, 80),
    leaderEmail,
    leaderPhone,
    members,
    events,
    accommodation: b.accommodation,
    paymentReference: cleanText(b.paymentReference ?? '', 80),
    message: typeof b.message === 'string' ? b.message.trim().slice(0, 500) : '',
  };
}

export function validWish(value) {
  const t = cleanText(value, 81);
  return t.length >= 1 && t.length <= 80 ? t : null;
}
