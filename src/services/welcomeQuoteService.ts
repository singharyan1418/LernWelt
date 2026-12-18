export const WELCOME_QUOTES = [
  'Explore, connect, and experience more with every step.',
  'Say hello to a world without language barriers.',
  'A new language. A whole new world.',
  'Here, every conversation brings us closer.',
  'Different languages, but one beautiful connection.',
  'The world of languages awaits you.'
] as const;

export const LAST_WELCOME_QUOTE_STORAGE_KEY = 'lernwelt_last_welcome_quote_idx';

/**
 * Picks a new quote index from WELCOME_QUOTES that differs from lastIndex
 * whenever possible, ensuring consecutive app entries display a fresh quote.
 */
export function pickNextWelcomeQuoteIndex(
  lastIndex: number | null,
  randomFn: () => number = Math.random
): number {
  const count = WELCOME_QUOTES.length;
  if (count <= 1) return 0;

  const validLast =
    typeof lastIndex === 'number' &&
    Number.isInteger(lastIndex) &&
    lastIndex >= 0 &&
    lastIndex < count
      ? lastIndex
      : null;

  if (validLast === null) {
    const idx = Math.floor(randomFn() * count);
    return Math.min(count - 1, Math.max(0, idx));
  }

  const candidates: number[] = [];
  for (let i = 0; i < count; i += 1) {
    if (i !== validLast) {
      candidates.push(i);
    }
  }

  const chosenOffset = Math.min(
    candidates.length - 1,
    Math.max(0, Math.floor(randomFn() * candidates.length))
  );
  return candidates[chosenOffset];
}

export function getWelcomeQuoteByIndex(index: number): string {
  const safeIndex =
    Number.isInteger(index) && index >= 0 && index < WELCOME_QUOTES.length
      ? index
      : 0;
  return WELCOME_QUOTES[safeIndex];
}

export function formatWelcomeGreetingLine(userName?: string | null): string {
  const cleanName = (userName || '').trim() || 'Learner';
  return `Welcome back, ${cleanName}`;
}

export function formatWelcomeBannerHeadline(
  userName?: string | null,
  quote: string = WELCOME_QUOTES[0]
): string {
  return `${formatWelcomeGreetingLine(userName)}\n${quote}`;
}

export function selectAndPersistWelcomeQuote(
  storage: Pick<Storage, 'getItem' | 'setItem'> | null | undefined,
  randomFn: () => number = Math.random
): { index: number; quote: string } {
  let lastIndex: number | null = null;
  if (storage) {
    try {
      const raw = storage.getItem(LAST_WELCOME_QUOTE_STORAGE_KEY);
      if (raw !== null && raw !== '') {
        const parsed = Number.parseInt(raw, 10);
        if (!Number.isNaN(parsed)) {
          lastIndex = parsed;
        }
      }
    } catch {
      // Ignore storage read errors in restricted environments
    }
  }

  const nextIndex = pickNextWelcomeQuoteIndex(lastIndex, randomFn);

  if (storage) {
    try {
      storage.setItem(LAST_WELCOME_QUOTE_STORAGE_KEY, String(nextIndex));
    } catch {
      // Ignore storage write errors in restricted environments
    }
  }

  return {
    index: nextIndex,
    quote: getWelcomeQuoteByIndex(nextIndex)
  };
}
