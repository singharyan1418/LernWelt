import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  WELCOME_QUOTES,
  formatWelcomeBannerHeadline,
  formatWelcomeGreetingLine,
  pickNextWelcomeQuoteIndex,
  selectAndPersistWelcomeQuote
} from './welcomeQuoteService';

describe('welcomeQuoteService', () => {
  it('contains the exact 6 user-requested quotes with proper punctuation', () => {
    assert.deepEqual([...WELCOME_QUOTES], [
      'Explore, connect, and experience more with every step.',
      'Say hello to a world without language barriers.',
      'A new language. A whole new world.',
      'Here, every conversation brings us closer.',
      'Different languages, but one beautiful connection.',
      'The world of languages awaits you.'
    ]);
  });

  it('never repeats the previous quote index back-to-back', () => {
    for (let lastIdx = 0; lastIdx < WELCOME_QUOTES.length; lastIdx += 1) {
      for (const sample of [0, 0.2, 0.49, 0.75, 0.999]) {
        const nextIdx = pickNextWelcomeQuoteIndex(lastIdx, () => sample);
        assert.notEqual(nextIdx, lastIdx);
        assert.ok(nextIdx >= 0 && nextIdx < WELCOME_QUOTES.length);
      }
    }
  });

  it('persists and rotates quote across simulated app entries', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      }
    };

    const first = selectAndPersistWelcomeQuote(mockStorage, () => 0);
    const second = selectAndPersistWelcomeQuote(mockStorage, () => 0);
    const third = selectAndPersistWelcomeQuote(mockStorage, () => 0);

    assert.notEqual(second.index, first.index);
    assert.notEqual(third.index, second.index);
    assert.notEqual(second.quote, first.quote);
  });

  it('formats first line with user name and puts quote on the next line', () => {
    assert.equal(formatWelcomeGreetingLine('Rohan'), 'Welcome back, Rohan');
    assert.equal(formatWelcomeGreetingLine('  '), 'Welcome back, Learner');
    assert.equal(
      formatWelcomeBannerHeadline('Maya', WELCOME_QUOTES[3]),
      'Welcome back, Maya\nHere, every conversation brings us closer.'
    );
  });
});
