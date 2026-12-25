/**
 * The keys of the text tab, for a field with Markdown in it. The text is put in
 * through the browser's own editing command, so that its undo knows about it.
 */

const AROUND: Record<string, string> = { KeyB: '**', KeyI: '*', KeyE: '`' };

/** True when the key was one of these and has been answered. */
export function markdownKey(event: KeyboardEvent, field: HTMLTextAreaElement): boolean {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return false;
  const { selectionStart: from, selectionEnd: to, value } = field;
  const chosen = value.slice(from, to);
  const put = (text: string, start: number, end: number): true => {
    document.execCommand('insertText', false, text);
    field.setSelectionRange(start, end);
    return true;
  };
  if (event.code === 'KeyK') {
    const text = `[${chosen}](https://)`;
    // The address is what is typed next, or the words when there are none yet.
    return chosen === '' ? put(text, from + 1, from + 1) : put(text, from + chosen.length + 3, from + text.length - 1);
  }
  const mark = AROUND[event.code];
  if (mark === undefined) return false;
  const size = mark.length;
  if (value.slice(from - size, from) === mark && value.slice(to, to + size) === mark) {
    field.setSelectionRange(from - size, to + size);
    return put(chosen, from - size, to - size);
  }
  return put(`${mark}${chosen}${mark}`, from + size, to + size);
}
