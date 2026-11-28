import { useEffect, useMemo, useRef, useState } from 'react';
import { matches } from '../text';

export interface Option { id: string; label: string; hint?: string }

interface Props {
  value: string | null;
  options: Option[];
  onSelect: (id: string) => void;
  /** When set, typing a name that is not in the list offers "add new". */
  onCreate?: (label: string) => void;
  placeholder?: string;
  disabled?: boolean;
  onEnter?: () => void;
}

/** Typing the first letters shows the matching choices; Enter or Tab picks the highlighted one. */
export function Combo({ value, options, onSelect, onCreate, placeholder, disabled, onEnter }: Props) {
  const selected = options.find((o) => o.id === value);
  const [text, setText] = useState(selected?.label ?? '');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => { if (!open) setText(selected?.label ?? ''); }, [selected?.label, open]);

  const filtered = useMemo(() => options.filter((o) => matches(o.label, text)).slice(0, 12), [options, text]);
  const exactIdx = filtered.findIndex((o) => o.label.trim() === text.trim());
  const exact = exactIdx >= 0;
  const canCreate = !!onCreate && text.trim() !== '' && !exact;
  /** Typed text not yet turned into a selection. */
  const pending = text.trim() !== '' && selected?.label !== text && total() > 0;
  function total() { return filtered.length + (canCreate ? 1 : 0); }

  const pick = (i: number) => {
    if (i < filtered.length) {
      onSelect(filtered[i].id);
      setText(filtered[i].label);
    } else if (canCreate) {
      onCreate!(text.trim());
    }
    setOpen(false);
  };

  return (
    <div className="combo">
      <input
        className="cell"
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        onFocus={(e) => { e.currentTarget.select(); setHi(0); }}
        onChange={(e) => { setText(e.target.value); setOpen(true); setHi(0); }}
        onBlur={() => { if (exact && selected?.label !== text) onSelect(filtered[exactIdx].id); setTimeout(() => setOpen(false), 120); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); }
          else if (e.key === 'ArrowDown' && open) { e.preventDefault(); setHi((h) => Math.min(h + 1, total() - 1)); }
          else if (e.key === 'ArrowUp' && open) { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === 'Escape') { setOpen(false); setText(selected?.label ?? ''); }
          else if (e.key === 'Tab' && pending) pick(exact ? exactIdx : hi);
          else if (e.key === 'Enter') {
            e.preventDefault();
            if (pending) pick(exact ? exactIdx : hi);
            else { setOpen(false); onEnter?.(); }
          }
        }}
      />
      {open && total() > 0 && (
        <ul className="combo-list" ref={listRef}>
          {filtered.map((o, i) => (
            <li key={o.id} className={i === hi ? 'hi' : ''} onMouseDown={(e) => { e.preventDefault(); pick(i); }}>
              {o.label}{o.hint && <span className="hint">{o.hint}</span>}
            </li>
          ))}
          {canCreate && (
            <li className={'new' + (hi === filtered.length ? ' hi' : '')} onMouseDown={(e) => { e.preventDefault(); pick(filtered.length); }}>
              + إضافة «{text.trim()}»
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
