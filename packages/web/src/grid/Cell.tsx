import { useEffect, useState, type KeyboardEvent } from 'react';
import { moveVertical } from './nav';

interface Props {
  value: string;
  onCommit?: (v: string) => void | Promise<void>;
  onEnter?: () => void;
  numeric?: boolean;
  disabled?: boolean;
  placeholder?: string;
  title?: string;
  /** Called while typing (entry rows keep their own draft state). */
  onChange?: (v: string) => void;
  autoFocus?: boolean;
}

/** A spreadsheet cell: looks like plain text, edits in place, commits on Enter/Tab/blur. */
export function Cell({ value, onCommit, onEnter, numeric, disabled, placeholder, title, onChange, autoFocus }: Props) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  const commit = () => {
    if (onCommit && draft !== value) void onCommit(draft);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      onEnter?.();
    } else if (e.key === 'Escape') {
      setDraft(value);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (moveVertical(e, e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
    }
  };
  return (
    <input
      className={'cell' + (numeric ? ' num' : '')}
      value={draft}
      disabled={disabled}
      placeholder={placeholder}
      title={title}
      inputMode={numeric ? 'decimal' : undefined}
      autoFocus={autoFocus}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => { setDraft(e.target.value); onChange?.(e.target.value); }}
      onBlur={commit}
      onKeyDown={onKeyDown}
    />
  );
}
