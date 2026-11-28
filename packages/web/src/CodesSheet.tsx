import { useCallback, useEffect, useMemo, useState } from 'react';
import { PRICE_UNITS, UNIT_LABELS } from '@egblock/engine';
import { api, ApiError, type CodeKind, type CodeRow, type CodesMeta, type DupGroup } from './api';
import { Cell } from './grid/Cell';
import { focusFirst } from './grid/nav';
import { Mark, passes, KpiTiles, FilterRow, type Tile } from './ui/common';
import { ZoomControl } from './ui/Zoom';

type Field = 'code' | 'name' | 'groupName' | 'rep' | 'phone1' | 'phone2' | 'priceUnit' | 'piecesPerPallet' | 'notes';
interface Col { key: Field; label: string; cls?: string; select?: 'unit' | 'group'; num?: boolean; placeholder?: string }

const name = (label: string): Col => ({ key: 'name', label, placeholder: 'اكتب الاسم' });
const phones: Col[] = [
  { key: 'phone1', label: 'موبايل 1', cls: 'w-phone', num: true },
  { key: 'phone2', label: 'موبايل 2', cls: 'w-phone', num: true },
];
const notes: Col = { key: 'notes', label: 'ملاحظات' };

const COLUMNS: Record<CodeKind, Col[]> = {
  customer: [name('اسم العميل'), { key: 'rep', label: 'المسئول', cls: 'w-grp' }, ...phones, notes],
  item: [
    { key: 'code', label: 'الكود', cls: 'w-code', placeholder: 'تلقائي' }, name('اسم الصنف'),
    { key: 'groupName', label: 'المجموعة', cls: 'w-grp' }, { key: 'priceUnit', label: 'وحدة السعر', cls: 'w-grp', select: 'unit' },
    { key: 'piecesPerPallet', label: 'قطع / بالتة', cls: 'w-qty', num: true }, notes,
  ],
  supplier: [name('اسم المورد'), { key: 'groupName', label: 'التصنيف', cls: 'w-grp', placeholder: 'اسمنت، سن، نقل…' }, ...phones, notes],
  cash: [name('الخزنة / البنك'), { key: 'groupName', label: 'النوع', cls: 'w-grp', select: 'group' }, notes],
  account: [name('اسم الحساب'), { key: 'groupName', label: 'التوجيه', cls: 'w-grp', select: 'group' }, notes],
  rep: [name('اسم المسئول'), phones[0], notes],
  place: [name('المكان / الوجهة'), notes],
  driver: [name('اسم السائق'), phones[0], notes],
};

const valueOf = (r: CodeRow, f: Field): string => {
  if (f === 'priceUnit') return r.priceUnit ? UNIT_LABELS[r.priceUnit] : '';
  if (f === 'piecesPerPallet') return r.piecesPerPallet ? String(r.piecesPerPallet) : '';
  const v = r[f];
  return v === null || v === undefined ? '' : String(v);
};

function SelectCell({ value, options, onChange, onEnter }: { value: string; options: [string, string][]; onChange: (v: string) => void; onEnter?: () => void }) {
  return (
    <select className="cell" value={value} onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter?.(); } }}>
      <option value="">—</option>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

function Duplicates({ groups, onMerge }: { groups: DupGroup[]; onMerge: (from: CodeRow[], into: CodeRow) => Promise<void> }) {
  const [armed, setArmed] = useState<string | null>(null);
  if (groups.length === 0) return null;
  return (
    <div className="dups">
      <b>أسماء تحتاج توحيد ({groups.length})</b>
      <span className="muted"> — اختر الاسم الصحيح؛ كل ما سُجل على الأسماء الأخرى ينتقل إليه، والاسم القديم يظل يدل عليه.</span>
      {groups.map((g) => (
        <div className="dup" key={g.kind + g.key}>
          <span className="kind">{g.kind === 'same' ? 'نفس الاسم' : 'متشابه'}</span>
          {g.codes.map((c) => <span className="nm" key={c.id} title={`مستخدم في ${c.uses} مستند`}>«{c.name}»{c.uses ? ` · ${c.uses}` : ''}</span>)}
          <span style={{ flex: 1 }} />
          {g.codes.map((c) => {
            const id = g.key + c.id;
            return armed === id
              ? <button key={c.id} className="btn solid" onClick={async () => { setArmed(null); await onMerge(g.codes.filter((x) => x.id !== c.id), c); }}>تأكيد: توحيد في «{c.name}»</button>
              : <button key={c.id} className="btn" onClick={() => setArmed(id)}>توحيد في «{c.name}»</button>;
          })}
        </div>
      ))}
    </div>
  );
}

const KINDS: CodeKind[] = ['customer', 'supplier', 'item', 'cash', 'account', 'rep', 'place', 'driver'];

export function CodesSheet({ kindArg }: { kindArg: string }) {
  const kind: CodeKind = (KINDS as string[]).includes(kindArg) ? (kindArg as CodeKind) : 'customer';
  const [meta, setMeta] = useState<CodesMeta | null>(null);
  const [rows, setRows] = useState<CodeRow[]>([]);
  const [groups, setGroups] = useState<DupGroup[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [entryKey, setEntryKey] = useState(0);
  const [colF, setColF] = useState<Record<string, string>>({});
  const [showInactive, setShowInactive] = useState(true);
  const [msg, setMsg] = useState<{ kind: 'err' | 'ok'; text: string } | null>(null);

  const flash = (k: 'err' | 'ok', text: string) => {
    setMsg({ kind: k, text });
    if (k === 'ok') setTimeout(() => setMsg((m) => (m?.text === text ? null : m)), 2500);
  };
  const fail = (e: unknown) => flash('err', e instanceof ApiError ? e.message : 'تعذر الاتصال بالخادم');

  const loadMeta = useCallback(() => api.codesMeta().then(setMeta).catch(fail), []);
  const load = useCallback(() => api.listCodes(kind).then((r) => { setRows(r.rows); setGroups(r.groups); }).catch(fail), [kind]);
  useEffect(() => { void loadMeta(); }, [loadMeta]);
  useEffect(() => { setDraft({}); setColF({}); void load(); }, [load]);
  const refresh = () => Promise.all([load(), loadMeta()]);

  const cols = COLUMNS[kind];
  const groupOpts: [string, string][] = (meta?.groupChoices[kind] ?? []).map((g) => [g, g]);
  const unitOpts: [string, string][] = PRICE_UNITS.map((u) => [u, UNIT_LABELS[u]]);
  const dupIds = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of groups) for (const c of g.codes) {
      const others = g.codes.filter((x) => x.id !== c.id).map((x) => `«${x.name}»`).join('، ');
      m.set(c.id, g.kind === 'same' ? `نفس اسم ${others} — يحتاج توحيد` : `متشابه مع ${others}`);
    }
    return m;
  }, [groups]);

  const filterCols = [{ key: 'n', none: true }, ...cols.map((c) => ({ key: c.key, num: c.num })), { key: 'uses', num: true }, { key: 'active', none: true }, { key: 'mark' }];
  const shown = rows.filter((r) =>
    (showInactive || r.active)
    && cols.every((c) => passes(valueOf(r, c.key), c.num ? Number(valueOf(r, c.key)) || 0 : null, colF[c.key] ?? ''))
    && passes(String(r.uses), r.uses * 100, colF.uses ?? '')
    && passes(dupIds.has(r.id) ? '!' : '✓', null, colF.mark ?? ''));
  const activeF = Object.values(colF).some((v) => v.trim());

  const save = async () => {
    if (!(draft.name ?? '').trim()) return flash('err', 'اكتب الاسم');
    try {
      await api.createCode(kind, draft);
      setDraft({});
      setEntryKey((k) => k + 1);
      await refresh();
      flash('ok', 'تمت الإضافة');
      setTimeout(() => focusFirst(document.querySelector('.codes-sheet')), 60);
    } catch (e) { fail(e); }
  };
  const patch = async (id: string, b: Record<string, unknown>) => {
    try { await api.updateCode(kind, id, b); await refresh(); } catch (e) { fail(e); await load(); }
  };
  const merge = async (from: CodeRow[], into: CodeRow) => {
    try {
      for (const f of from) await api.mergeCodes(kind, f.id, into.id);
      await refresh();
      flash('ok', `تم التوحيد في «${into.name}»`);
    } catch (e) { fail(e); }
  };

  const s = meta?.summary;
  const dupTotal = s ? KINDS.reduce((n, k) => n + s[k].duplicateGroups + s[k].similarGroups, 0) : 0;
  const tiles: Tile[] = s ? [
    { label: 'العملاء', value: String(s.customer.total) },
    { label: 'الموردين', value: String(s.supplier.total) },
    { label: 'الأصناف', value: String(s.item.total) },
    { label: 'الخزن والبنوك', value: String(s.cash.total) },
    { label: 'الحسابات', value: String(s.account.total) },
    { label: 'أسماء تحتاج توحيد', value: String(dupTotal), warn: dupTotal > 0, title: 'نفس الاسم مكتوب بأكثر من شكل' },
    { label: 'عملاء بلا موبايل', value: String(s.customer.missingPhone ?? 0) },
  ] : [];

  const label = meta?.kinds.find((k) => k.kind === kind)?.label ?? '';

  return (
    <div className="page codes-sheet">
      <header className="topbar">
        <h1 className="title">شيت الأكواد</h1>
        <span className="muted">إضافة وتصحيح أي اسم يُستخدم في النظام. الاسم المكرر بمسافة أو بشكل حرف مختلف لا يُضاف مرتين.</span>
        <ZoomControl />
      </header>
      <KpiTiles tiles={tiles} />
      {msg && <div className={'msg ' + msg.kind} onClick={() => setMsg(null)}>{msg.text}</div>}

      <nav className="tabs">
        {KINDS.map((k) => {
          const ks = s?.[k];
          return (
            <button key={k} className={k === kind ? 'on' : ''} onClick={() => { window.location.hash = `#/codes/${k}`; }}>
              {meta?.kinds.find((x) => x.kind === k)?.label ?? k}
              <span className="n">{ks?.total ?? ''}</span>
              {ks && ks.duplicateGroups + ks.similarGroups > 0 && <span className="dot" title="فيه أسماء تحتاج توحيد" />}
            </button>
          );
        })}
        <span style={{ flex: 1 }} />
        <label className="closer"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> عرض غير النشط</label>
      </nav>

      <Duplicates groups={groups} onMerge={merge} />

      <div className="sheet">
        <table className="grid">
          <thead>
            <tr>
              <th className="w-no">م</th>
              {cols.map((c) => <th key={c.key} className={c.cls}>{c.label}</th>)}
              <th className="w-uses" title="عدد المستندات المسجلة على هذا الاسم">مستخدم</th>
              <th className="w-act">نشط</th>
              <th className="w-mark"> </th>
            </tr>
            <FilterRow cols={filterCols} value={colF} onChange={setColF} />
          </thead>
          <tbody>
            <tr className="entry" key={'e' + kind + entryKey}>
              <td className="ro muted">جديد</td>
              {cols.map((c, i) => (
                <td key={c.key}>
                  {c.select
                    ? <SelectCell value={draft[c.key] ?? ''} options={c.select === 'unit' ? unitOpts : groupOpts} onChange={(v) => setDraft((d) => ({ ...d, [c.key]: v }))} onEnter={save} />
                    : <Cell value={draft[c.key] ?? ''} numeric={c.num} placeholder={c.placeholder} autoFocus={i === 0 && c.key === 'name'}
                        onChange={(v) => setDraft((d) => ({ ...d, [c.key]: v }))} onEnter={save} />}
                </td>
              ))}
              <td className="ro" colSpan={3} />
            </tr>
            {shown.map((r, idx) => (
              <tr key={r.id} className={r.active ? '' : 'inactive'}>
                <td className="ro num muted">{idx + 1}</td>
                {cols.map((c) => (
                  <td key={c.key}>
                    {c.select === 'unit'
                      ? <SelectCell value={r.priceUnit ?? ''} options={unitOpts} onChange={(v) => patch(r.id, { priceUnit: v })} />
                      : c.select === 'group'
                        ? <SelectCell value={r.groupName} options={groupOpts} onChange={(v) => patch(r.id, { groupName: v })} />
                        : <Cell value={valueOf(r, c.key)} numeric={c.num} onCommit={(v) => patch(r.id, { [c.key]: v })} />}
                  </td>
                ))}
                <td className="ro num">
                  {kind === 'customer'
                    ? <>{r.uses} · <a className="link" href={`#/customer/${r.id}`} title="فتح بروفايل العميل">بروفايل</a></>
                    : r.uses}
                </td>
                <td className="ro c"><input type="checkbox" className="vat" checked={r.active} onChange={(e) => patch(r.id, { active: e.target.checked })} /></td>
                <td className="ro c"><Mark alerts={dupIds.has(r.id) ? [{ message: dupIds.get(r.id)! }] : []} /></td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td className="empty" colSpan={cols.length + 4}>لا توجد أسماء بعد — اكتب في السطر الأول واضغط Enter.</td></tr>}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={cols.length + 4}>
                {label}: {activeF ? `${shown.length} من ${rows.length}` : rows.length}
                {activeF && <button className="clearf" onClick={() => setColF({})}>مسح الفلاتر</button>}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {kind === 'item' && <p className="note">وحدة السعر: البلوك والمصمت بالألف قطعة، الإنترلوك بالمتر المربع، السن والرمل بالمتر المكعب، الأسمنت بالطن. الأصناف التي كُتب في ملاحظاتها «مستنتجة» أُخذت وحدتها من أرقام ملف Excel وتحتاج تأكيدك.</p>}
    </div>
  );
}
