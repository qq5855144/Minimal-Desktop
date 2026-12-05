import { describe, expect, it } from 'vitest';
import { getScannedHttpUrl } from './qrResult';

describe('getScannedHttpUrl', () => {
  it('normalizes HTTP(S) links for the preview and the confirmed navigation', () => {
    expect(getScannedHttpUrl(' HTTPS://example.com:8443/扫码?q=1 ')?.href)
      .toBe('https://example.com:8443/%E6%89%AB%E7%A0%81?q=1');
    expect(getScannedHttpUrl('http://example.com')?.host).toBe('example.com');
  });

  it.each([
    'plain text', 'example.com', 'WIFI:T:WPA;S:network;P:password;;',
    'javascript:alert(1)', 'data:text/html,hello', 'https://trusted.example@another.example/',
    'https://',
  ])('keeps %s out of the direct-open action', (text) => {
    expect(getScannedHttpUrl(text)).toBeNull();
  });
});
