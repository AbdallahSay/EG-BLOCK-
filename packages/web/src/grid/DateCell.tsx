import { useEffect, useState } from 'react';
import { formatArabicDate, parseDateInput } from '@egblock/engine';
import { moveVertical } from './nav';

interface Props {
  value: string; // ISO
  today: string;
  onCommit: (iso: string) => void;
  onEnter?: () => void;
}

/** Type "24/11" → shows "الثلاثاء 24 نوفمبر 2026". */
export function DateCell({ value, today, onCommit, onEnter }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [bad, setBad] = useState(false);
  useEffect(() => { if (!editing) setBad(false); }, [editing]);

  const commit = () => {
    if (draft.trim() === '') { setEditing(false); return true; }
    const iso = parseDateInput(draft, today);
    if (!iso) { setBad(true); return false; }
    setEditing(false);
    if (iso !== value) onCommit(iso);
    return true;
  };

  return (
    <input
      className={'cell date' + (bad ? ' bad' : '')}
      value={editing ? draft : value ? formatArabicDate(value) : ''}
      placeholder="24/11"
      title={bad ? 'تاريخ غير صحيح — اكتب مثل 24/11' : undefined}
      onFocus={(e) => { setEditing(true); setDraft(''); e.currentTarget.select(); }}
      onChange={(e) => { setDraft(e.target.value); setBad(false); }}
      onBlur={() => { if (!commit()) setEditing(false); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (commit()) onEnter?.();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          if (moveVertical(e, e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
        }
      }}
    />
  );
}
