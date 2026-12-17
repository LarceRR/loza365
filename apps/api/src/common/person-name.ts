export function normalizePersonName(value: string): string | null {
  const normalized = value.trim().replace(/\s+/gu, ' ');
  if (
    normalized.length < 2 ||
    normalized.length > 100 ||
    !/^[\p{L}]+(?:[ '\u2019-][\p{L}]+)*$/u.test(normalized)
  ) {
    return null;
  }
  return normalized;
}
