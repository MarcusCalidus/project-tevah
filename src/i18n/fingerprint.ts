/**
 * Fingerprint of a text line: 8 hex digits (FNV-1a, 32 bit) of the line with
 * its white space normalised. A translation stores the fingerprint of the
 * English line it was made from; when the English changes, the two differ.
 * Pure and free of any platform API, so tools and the browser share it.
 */
export function fingerprint(text: string): string {
  const normalised = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalised.length; i++) {
    hash ^= normalised.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}
