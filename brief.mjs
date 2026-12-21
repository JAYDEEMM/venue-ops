// The plain-English show-night brief. Gemini writes it from a list of facts; if Gemini fails, or uses any number
// that isn't in the facts, a fixed template written from the same facts is used instead.

import { clock } from './recommend.mjs';

export function facts(event, result, recs) {
  return [
    `Event: ${event.title}`,
    `Venue: ${event.venue}`,
    `Date: ${event.date}`,
    `Start: ${clock(event.time)}`,
    `Demand: ${result.tier}, ${result.score}/100`,
    ...result.parts.map((p) => `Score part ${p.label}: ${p.points > 0 ? '+' : ''}${p.points} (${p.detail})`),
    `Staff: ${recs.staff}`,
    `Lots open: ${recs.lotsOpen ? clock(recs.lotsOpen) : 'not set (start time TBA)'}`,
    `Gates open: ${recs.gatesOpen ? clock(recs.gatesOpen) : 'not set (start time TBA)'}`,
    `Food and beverage: ${recs.fnbLevel}${recs.fnbNotes.length ? `; ${recs.fnbNotes.join('; ')}` : ''}`,
    `Premium areas: ${recs.premiumOpen ? 'open' : 'closed'}`,
  ].join('\n');
}

export const briefPrompt = (factsText) => `Write a 3-4 sentence show-night brief for the venue's head of events from ONLY these facts.
Use no number that isn't in the facts, and copy times exactly as written. Plain text, no markdown.

FACTS
${factsText}`;

// Every number in the text must appear in the facts; "10:00" in the facts also allows "10".
const numbers = (s) => (s.match(/\d+(?:[.,:]\d+)*/g) ?? []).map((n) => n.replace(/,/g, ''));
export function numbersOk(text, factsText) {
  const allowed = new Set(numbers(factsText).flatMap((n) => [n, ...n.split(/[.:]/)]));
  return numbers(text).every((n) => allowed.has(n));
}

export function templateBrief(event, result, recs) {
  const top = [...result.parts].sort((a, b) => Math.abs(b.points) - Math.abs(a.points))[0];
  const driver = top && top.points !== 0 ? `driven mostly by ${top.label.toLowerCase()} (${top.detail})` : 'with no strong signal either way';
  const times = recs.lotsOpen
    ? `Open lots at ${clock(recs.lotsOpen)} and gates at ${clock(recs.gatesOpen)}`
    : 'Start time TBA, so lot and gate times are not set yet';
  const notes = recs.fnbNotes.length ? ` ${recs.fnbNotes.join('. ')}.` : '';
  return `${event.title}: ${result.tier} demand (${result.score}/100), ${driver}. ${times}; plan for ${recs.staff.toLocaleString('en-US')} staff and ${recs.fnbLevel} food and beverage.${notes} Premium areas ${recs.premiumOpen ? 'open' : 'closed'}.`;
}

// Raw Gemini text, or null on any failure. json asks for a JSON reply.
export async function geminiText(promptText, { key, model, fetchFn = fetch, json = false }) {
  if (!key) return null;
  try {
    const res = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        // The output limit counts thinking too, so leave room.
        generationConfig: { temperature: 0.2, maxOutputTokens: json ? 8192 : 2048, thinkingConfig: { thinkingLevel: 'low' },
          ...(json ? { responseMimeType: 'application/json' } : {}) },
      }),
    });
    if (!res.ok) return null;
    const out = await res.json();
    return out.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join('').trim() || null;
  } catch {
    return null; // network failure: the caller's fallback takes over
  }
}

export async function geminiBrief(factsText, { key, model, fetchFn = fetch, prompt = briefPrompt }) {
  const text = await geminiText(prompt(factsText), { key, model, fetchFn });
  return text && numbersOk(text, factsText) ? text : null;
}
