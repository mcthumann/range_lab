/**
 * @module coach-voice
 * The Coach's voice: the part that turns the lesson engine's messages into words.
 *
 * Today the voice is the engine's own scripted sentences. Step 4 of the Coach plan adds language
 * model voices (Chrome's built-in model first, Apple's on-device model in the iOS app, an opt-in
 * hosted model last). They all plug in here with the same contract, so the lessons never change:
 *
 *   {
 *     id: 'scripted' | 'chrome' | 'apple' | 'hosted',
 *     label: 'Plain',                       // shown in the Coach's voice picker
 *     onDevice: true,                       // false only for the hosted voice (opt-in, labelled)
 *     availability(): Promise<'available' | 'downloadable' | 'unavailable'>,
 *     phrase(message, { lesson, history }): Promise<string>,   // rewrite message.text
 *     reply(text, { lesson, history }): Promise<string | null>  // answer free text, or null
 *   }
 *
 * A voice only rephrases. Whatever it returns goes through `speak()`, which keeps the reply only
 * if every number in it is one of the engine's facts for that message; otherwise the engine's own
 * sentence is shown. Facts never leave the device unless the player turns on the hosted voice.
 */

const NUMBER = /(?<![\w-])-?\d+(?:\.\d+)?|(?<=[\w-])\d+(?:\.\d+)?/g;

/** Every number written in a piece of text, as numbers ("27%" → 27, "1.5 BB" → 1.5). */
export function numbersIn(text = '') {
  return [...String(text).replace(/(\d),(\d{3})/g, '$1$2').matchAll(NUMBER)].map(([n]) => Number(n)).filter(Number.isFinite);
}

/** Every number in a facts object (nested objects and arrays included). */
export function factNumbers(facts) {
  const out = new Set();
  const walk = (value) => {
    if (typeof value === 'number' && Number.isFinite(value)) out.add(value);
    else if (typeof value === 'string') for (const n of numbersIn(value)) out.add(n);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(facts);
  return out;
}

const close = (a, b) => Math.abs(a - b) <= Math.max(0.051, Math.abs(b) * 0.005);

/**
 * True when every number in `text` is grounded: it appears in `facts`, or in the engine's own
 * sentence (`original`). Card ranks inside card names ("10♠") and counts up to 3 ("two", "3 ways")
 * are allowed; anything else unknown fails the check.
 */
export function isGrounded(text, facts, original = '') {
  const known = [...factNumbers(facts), ...numbersIn(original)];
  // Card and hand names carry ranks, not facts: "10♠", "A-5 suited", "J-9", "3-bet".
  const cleaned = String(text)
    .replace(/(?:10|[2-9])[♠♥♦♣]/g, '')
    .replace(/\b(?:10|[2-9AKQJT])-(?:10|[2-9AKQJT])\b/g, '')
    .replace(/\b[2-5]-bet/g, '')
    .replace(/\b[2-9AKQJT][2-9AKQJT][so]\b|\b[AKQJT][2-9AKQJT]\b/g, '');
  return numbersIn(cleaned).every((n) => (Number.isInteger(n) && n >= 0 && n <= 3) || known.some((k) => close(n, k)));
}

/** The engine's own words. Always available, on every device, with no model. */
export const SCRIPTED_VOICE = Object.freeze({
  id: 'scripted',
  label: 'Plain',
  onDevice: true,
  availability: async () => 'available',
  phrase: async (message) => message.text,
  reply: async () => null,
});

/**
 * Words for one engine message through a voice, with the number check. A voice that fails,
 * times out or adds a number of its own falls back to the engine's sentence.
 */
export async function speak(voice, message, context = {}) {
  if (!voice || voice.id === 'scripted' || message.from !== 'coach') return message.text;
  try {
    const text = String(await voice.phrase(message, context) ?? '').trim();
    if (text && text.length <= 900 && isGrounded(text, message.facts ?? {}, message.text)) return text;
  } catch { /* fall back to the engine's sentence */ }
  return message.text;
}
