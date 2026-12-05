import { normalizeHttpUrl } from './urlSafety';

export function getScannedHttpUrl(text: string): URL | null {
  // A QR can contain arbitrary text. Only explicit web URLs offer direct navigation.
  if (!/^https?:\/\//i.test(text.trim())) return null;
  const normalized = normalizeHttpUrl(text);
  if (!normalized) return null;
  const url = new URL(normalized);
  return url.username || url.password ? null : url;
}
