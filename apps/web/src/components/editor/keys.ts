/** The keys as they are called on this person's keyboard. */
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** `keys('Mod+Shift+D')`: `⇧⌘D` on a Mac, `Ctrl+Shift+D` elsewhere. */
export function keys(combination: string): string {
  const parts = combination.split('+');
  if (!isMac) {
    return parts.map((part) => ({ Mod: 'Ctrl', Up: '↑', Down: '↓' })[part] ?? part).join('+');
  }
  const signs: Record<string, string> = { Alt: '⌥', Shift: '⇧', Mod: '⌘', Up: '↑', Down: '↓' };
  const key = parts.pop() ?? '';
  return ['Alt', 'Shift', 'Mod'].filter((part) => parts.includes(part)).map((part) => signs[part]).join('') + (signs[key] ?? key);
}
