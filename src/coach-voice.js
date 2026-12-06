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
 *     reply(text, { lesson, signal }): Promise<{ choice } | { text } | null>
 *       // typed text the engine could not match: one of the replies on offer, a short answer, or null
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

const LANGUAGE = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };

const SYSTEM = `You are the Coach in RangeLab, a poker trainer. You teach one spot at a time by asking questions, in a warm, brief, plain-spoken voice.
The player typed a message the lesson could not match. Decide one of two things:
- If the message clearly means one of the replies on offer, return kind "choice" with that reply's id.
- Otherwise return kind "answer" with one to three short sentences: answer their question or doubt from what the conversation already says, then point them back to the question on screen.
Rules: use no number that is not already in the conversation. Never say what the strategy does unless the conversation already shows it. Never grade the player. No links, no lists.`;

/** What a model may see: the conversation so far (as shown), and the replies on offer. Nothing else. */
export function voicePrompt(text, lesson) {
  const shown = (lesson?.messages ?? []).slice(-8).map((m) => `${m.from === 'you' ? 'Player' : 'Coach'}: ${m.text}`).join('\n');
  const replies = (lesson?.choices ?? []).map((c) => `${c.id}: ${c.text}`).join('\n');
  return `Lesson: ${lesson?.title ?? ''}\n\nConversation:\n${shown}\n\nReplies on offer:\n${replies}\n\nPlayer typed: ${String(text).slice(0, 200)}`;
}

/**
 * Every number the player has seen in this lesson: a model's answer may use these and no others.
 * Only the words on screen count; a message's facts can hold numbers the lesson hasn't shown yet.
 */
function shownFacts(lesson) {
  const shown = (lesson?.messages ?? []).map((m) => m.text);
  return { facts: {}, text: [...shown, ...(lesson?.choices ?? []).map((c) => c.text)].join(' ') };
}

/** Checks a model's structured reply against the lesson; returns `{ choice }`, `{ text }` or null. */
export function acceptVoiceReply(raw, lesson) {
  let out;
  try { out = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
  const ids = (lesson?.choices ?? []).map((c) => c.id);
  if (out?.kind === 'choice' && ids.includes(out.choice)) return { choice: out.choice };
  const answer = String(out?.answer ?? '').replace(/\s+/g, ' ').trim();
  if (out?.kind !== 'answer' || !answer || answer.length > 600 || /https?:|www\./i.test(answer)) return null;
  const seen = shownFacts(lesson);
  return isGrounded(answer, seen.facts, seen.text) ? { text: answer } : null;
}

/**
 * Chrome's built-in model (the Prompt API) as the Coach's voice, on the device. Typed replies the
 * engine cannot match go to it with the conversation shown so far; it picks a reply or answers.
 */
export function chromeVoice(model = globalThis.LanguageModel) {
  let base = null;
  const voice = {
    id: 'chrome',
    label: 'On-device AI',
    onDevice: true,
    async availability() {
      try { return (await model?.availability(LANGUAGE)) || 'unavailable'; } catch { return 'unavailable'; }
    },
    /** Creates the model session; the first call may download the model (`onDownload` gets 0 to 1). */
    async prepare({ onDownload, signal } = {}) {
      base ??= model.create({
        ...LANGUAGE, signal, initialPrompts: [{ role: 'system', content: SYSTEM }],
        monitor(m) { m.addEventListener('downloadprogress', (event) => onDownload?.(event.loaded)); },
      }).catch((error) => { base = null; throw error; });
      return base;
    },
    phrase: async (message) => message.text,
    async reply(text, { lesson, signal } = {}) {
      const session = await voice.prepare({ signal });
      const ids = (lesson?.choices ?? []).map((c) => c.id);
      const schema = {
        type: 'object',
        properties: { kind: { type: 'string', enum: ['choice', 'answer'] }, choice: { type: 'string', enum: [...ids, ''] }, answer: { type: 'string' } },
        required: ['kind', 'choice', 'answer'], additionalProperties: false,
      };
      // Each reply starts from the system prompt alone, so one lesson's chat never leaks into the next.
      const turn = typeof session.clone === 'function' ? await session.clone({ signal }) : session;
      try {
        return acceptVoiceReply(await turn.prompt(voicePrompt(text, lesson), { responseConstraint: schema, signal }), lesson);
      } finally {
        if (turn !== session) turn.destroy?.();
      }
    },
  };
  return voice;
}
