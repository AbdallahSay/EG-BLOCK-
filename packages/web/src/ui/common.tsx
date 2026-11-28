import { parseMoney, type Alert } from '@egblock/engine';
import { matches } from '../text';

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function Mark({ alerts }: { alerts: { message: string }[] | Alert[] }) {
  if (alerts.length === 0) return <span className="mark ok" title="لا توجد ملاحظات">✓</span>;
  return <span className="mark warn" title={alerts.map((a) => a.message).join('\n')}>!</span>;
}

/** Column filter: plain text matches the shown value; ">1000" / "<1000" compare numbers. */
export function passes(shown: string, raw: number | null, f: string): boolean {
  const t = f.trim();
  if (!t) return true;
  const m = /^([<>]=?)\s*([\d.,٠-٩]+)$/.exec(t);
  if (m && raw !== null) {
    const v = parseMoney(m[2]);
    if (v === null) return true;
    return m[1] === '>' ? raw > v : m[1] === '>=' ? raw >= v : m[1] === '<' ? raw < v : raw <= v;
  }
  return matches(shown, t) || shown.replace(/,/g, '').includes(t.replace(/,/g, ''));
}

export type Tile = { label: string; value: string; warn?: boolean; title?: string; text?: boolean };

export function KpiTiles({ tiles }: { tiles: Tile[] }) {
  return (
    <div className="kpis">
      {tiles.map((t) => (
        <div key={t.label} className={'kpi' + (t.warn ? ' warn' : '')} title={t.title}>
          <span className="kpi-label">{t.label}</span>
          <span className={'kpi-value' + (t.text ? ' txt' : '')}>{t.value}</span>
        </div>
      ))}
    </div>
  );
}

/** One filter input per column, placed in the row under the headers. */
export function FilterRow({ cols, value, onChange }: { cols: { key: string; num?: unknown; none?: boolean }[]; value: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  return (
    <tr className="colfilter">
      {cols.map((c) => (
        <th key={c.key}>
          {!c.none && (
            <input value={value[c.key] ?? ''} placeholder={c.num ? '>،<' : 'فلتر'}
              title={c.num ? 'اكتب جزءًا من القيمة، أو >100000 أو <50000' : 'اكتب جزءًا من النص'}
              onChange={(e) => onChange({ ...value, [c.key]: e.target.value })} />
          )}
        </th>
      ))}
    </tr>
  );
}
