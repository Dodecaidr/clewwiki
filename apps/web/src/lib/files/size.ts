/** Bytes as somebody reads them: `512 KB`, `1.4 GB`. */
export function readableSize(
  bytes: number,
  format: { number: (value: number, options?: { maximumFractionDigits?: number }) => string },
  t: (key: 'kilobytes' | 'megabytes' | 'gigabytes', values: { value: string }) => string,
): string {
  const units = [
    ['gigabytes', 1024 ** 3],
    ['megabytes', 1024 ** 2],
  ] as const;
  for (const [key, size] of units) {
    if (bytes >= size) return t(key, { value: format.number(bytes / size, { maximumFractionDigits: 1 }) });
  }
  return t('kilobytes', { value: format.number(Math.max(1, Math.round(bytes / 1024))) });
}
