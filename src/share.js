/**
 * @module share
 * "Challenge a friend": opens the phone's share sheet (iMessage, WhatsApp, anything installed)
 * with a playful message and the app link. Where there is no share sheet (most desktops), a small
 * panel offers Messages, WhatsApp, email and copy instead.
 *
 * Privacy: the message is built only from the fixed lines below, the app link, and (on the Daily
 * results page) the day's number and total score. No cards, hands or imported history go in it.
 */

export const APP_URL = 'https://mcthumann.github.io/range_lab/';

const TAUNTS = [
  'You gotta work on your game.',
];

/**
 * The text to share. `daily` adds the Daily number and score and links to the Daily tab.
 * @param {{ daily?: { number: number, points: number, maxPoints: number } | null }} [options]
 */
export function challengeMessage({ daily = null } = {}) {
  const taunt = TAUNTS[0];
  if (daily && Number.isFinite(daily.number) && Number.isFinite(daily.points) && Number.isFinite(daily.maxPoints)) {
    return `${taunt} I scored ${daily.points}/${daily.maxPoints} on RangeLab Daily #${daily.number}. Beat that: ${APP_URL}?room=daily`;
  }
  return `${taunt} Come train with me on RangeLab: ${APP_URL}`;
}

/** Links for the desktop panel. Each opens the app with the message filled in. */
export function shareLinks(text) {
  const body = encodeURIComponent(text);
  return [
    { id: 'sms', label: 'Messages', href: `sms:?&body=${body}` },
    { id: 'whatsapp', label: 'WhatsApp', href: `https://wa.me/?text=${body}` },
    { id: 'email', label: 'Email', href: `mailto:?subject=${encodeURIComponent('You gotta work on your game')}&body=${body}` },
  ];
}

const prefersNativeSheet = (win) => typeof win.navigator?.share === 'function'
  && Boolean(win.matchMedia?.('(pointer: coarse)').matches);

async function copyText(text, doc) {
  const nav = doc.defaultView?.navigator;
  if (nav?.clipboard?.writeText) {
    await nav.clipboard.writeText(text);
    return;
  }
  const ta = doc.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  doc.body.append(ta);
  ta.select();
  doc.execCommand('copy');
  ta.remove();
}

function closePanel(doc) {
  doc.querySelector('.share-sheet-backdrop')?.remove();
}

function openPanel(text, doc) {
  closePanel(doc);
  const win = doc.defaultView;
  const backdrop = doc.createElement('div');
  backdrop.className = 'share-sheet-backdrop';
  const panel = doc.createElement('div');
  panel.className = 'share-sheet';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'share-sheet-title');

  const title = doc.createElement('h2');
  title.id = 'share-sheet-title';
  title.textContent = 'Challenge a friend';
  const preview = doc.createElement('p');
  preview.className = 'share-sheet-preview';
  preview.textContent = text;

  const list = doc.createElement('div');
  list.className = 'share-sheet-options';
  for (const link of shareLinks(text)) {
    const a = doc.createElement('a');
    a.className = `share-sheet-option is-${link.id}`;
    a.href = link.href;
    a.textContent = link.label;
    if (link.href.startsWith('https:')) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    a.addEventListener('click', () => setTimeout(() => closePanel(doc), 0));
    list.append(a);
  }
  const copy = doc.createElement('button');
  copy.type = 'button';
  copy.className = 'share-sheet-option is-copy';
  copy.textContent = 'Copy message';
  copy.addEventListener('click', async () => {
    try {
      await copyText(text, doc);
      copy.textContent = 'Copied ✓';
    } catch {
      copy.textContent = 'Couldn’t copy';
    }
  });
  list.append(copy);
  if (typeof win?.navigator?.share === 'function') {
    const more = doc.createElement('button');
    more.type = 'button';
    more.className = 'share-sheet-option is-more';
    more.textContent = 'More…';
    more.addEventListener('click', async () => {
      closePanel(doc);
      try { await win.navigator.share({ text }); } catch { /* dismissed */ }
    });
    list.append(more);
  }

  const close = doc.createElement('button');
  close.type = 'button';
  close.className = 'share-sheet-close';
  close.setAttribute('aria-label', 'Close');
  close.textContent = '×';
  close.addEventListener('click', () => closePanel(doc));

  panel.append(close, title, preview, list);
  backdrop.append(panel);
  backdrop.addEventListener('click', (event) => { if (event.target === backdrop) closePanel(doc); });
  backdrop.addEventListener('keydown', (event) => { if (event.key === 'Escape') closePanel(doc); });
  doc.body.append(backdrop);
  list.querySelector('a, button')?.focus();
}

/**
 * Share a challenge. Phones get the native share sheet; everything else gets the panel.
 * @returns {Promise<'shared' | 'dismissed' | 'panel'>}
 */
export async function shareChallenge(options = {}, doc = globalThis.document) {
  const text = challengeMessage(options);
  const win = doc.defaultView;
  if (prefersNativeSheet(win)) {
    try {
      await win.navigator.share({ text });
      return 'shared';
    } catch (error) {
      if (error?.name === 'AbortError') return 'dismissed';
      // NotAllowedError or an unsupported payload: fall through to the panel.
    }
  }
  openPanel(text, doc);
  return 'panel';
}
