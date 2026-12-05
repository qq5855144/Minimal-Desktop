import { describe, expect, it } from 'vitest';
import { shouldUseKeyboardForVoice } from './voiceInputEnvironment';

describe('voice input environment', () => {
  it.each([
    { userAgent: 'Mozilla/5.0 (Linux; Android 16; K) Chrome/143.0.0.0 Mobile Safari/537.36', coarsePointer: false },
    { userAgent: 'Mozilla/5.0 (Linux; U; Android 14; PKX110) Via/6.8', coarsePointer: false },
    { userAgent: 'Mozilla/5.0 (Linux; K; wv) Version/4.0 Chrome/143', coarsePointer: false },
    { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/143', clientPlatform: 'Android', coarsePointer: false },
    { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/143', coarsePointer: true },
  ])('routes a mobile environment to the keyboard', (environment) => {
    expect(shouldUseKeyboardForVoice(environment)).toBe(true);
  });

  it('keeps browser recognition on a desktop with a fine pointer', () => {
    expect(shouldUseKeyboardForVoice({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143',
      clientPlatform: 'Windows',
      coarsePointer: false,
    })).toBe(false);
  });
});
