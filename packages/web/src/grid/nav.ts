/** Arrow up/down moves to the same column in the neighbouring row, like Excel. */
export function moveVertical(e: React.KeyboardEvent<HTMLElement>, delta: 1 | -1): boolean {
  const el = e.currentTarget as HTMLElement;
  const td = el.closest('td');
  const tr = el.closest('tr');
  const tbody = el.closest('tbody');
  if (!td || !tr || !tbody) return false;
  const col = Array.from(tr.children).indexOf(td);
  const rows = Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr'));
  let i = rows.indexOf(tr as HTMLTableRowElement) + delta;
  while (i >= 0 && i < rows.length) {
    const target = rows[i].children[col]?.querySelector<HTMLInputElement>('input');
    if (target && !target.disabled) {
      target.focus();
      target.select?.();
      return true;
    }
    i += delta;
  }
  return false;
}

export function focusFirst(container: HTMLElement | null, selector = 'tr.entry input') {
  const el = container?.querySelector<HTMLInputElement>(selector);
  el?.focus();
  el?.select();
}
