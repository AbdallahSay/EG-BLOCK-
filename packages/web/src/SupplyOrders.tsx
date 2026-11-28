import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatMoney, formatQty, formatBp, formatArabicDate, parseQty, parseMoney, lineValue, type Alert } from '@egblock/engine';
import { api, ApiError, type Lookups, type OrderRow, type OrderDetail, type Item, type Kpis } from './api';
import { matches } from './text';
import { Cell } from './grid/Cell';
import { DateCell } from './grid/DateCell';
import { Combo } from './grid/Combo';
import { focusFirst } from './grid/nav';
import { ZoomControl } from './ui/Zoom';

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const unitLabel = (i?: Item) => (i?.priceUnit === 'm2' ? 'م²' : 'ألف قطعة');
const qtyIn = (milli: number) => formatQty(milli).replace(/,/g, '');
const moneyIn = (p: number) => formatMoney(p).replace(/,/g, '');

function Mark({ alerts }: { alerts: Alert[] }) {
  if (alerts.length === 0) return <span className="mark ok" title="لا توجد ملاحظات">✓</span>;
  return <span className="mark warn" title={alerts.map((a) => a.message).join('\n')}>!</span>;
}

/** Column filter: plain text matches the shown value; ">1000" / "<1000" compare numbers. */
function passes(shown: string, raw: number | null, f: string): boolean {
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

type Col = { key: string; text: (r: OrderRow) => string; num?: (r: OrderRow) => number };
const COLS: Col[] = [
  { key: 'no', text: (r) => String(r.serialNo) },
  { key: 'date', text: (r) => formatArabicDate(r.orderDate) },
  { key: 'customer', text: (r) => r.customerName },
  { key: 'project', text: (r) => r.projectName },
  { key: 'location', text: (r) => r.location },
  { key: 'ref', text: (r) => r.customerRef },
  { key: 'vat', text: (r) => (r.pricesIncludeVat ? 'شامل' : 'بدون') },
  { key: 'ordered', text: (r) => formatMoney(r.summary.orderedValue), num: (r) => r.summary.orderedValue },
  { key: 'delivered', text: (r) => formatMoney(r.summary.deliveredValue), num: (r) => r.summary.deliveredValue },
  { key: 'invoiced', text: (r) => formatMoney(r.summary.invoicedValue), num: (r) => r.summary.invoicedValue },
  { key: 'unbilled', text: (r) => formatMoney(r.summary.unbilledValue), num: (r) => r.summary.unbilledValue },
  { key: 'pct', text: (r) => formatBp(r.summary.unbilledBp), num: (r) => r.summary.unbilledBp },
  { key: 'remaining', text: (r) => formatMoney(r.summary.remainingValue), num: (r) => r.summary.remainingValue },
  { key: 'mark', text: (r) => (r.summary.alerts.length ? '!' : '✓') },
  { key: 'statement', text: (r) => r.statement },
  { key: 'notes', text: (r) => r.notes },
];

function KpiBar({ k }: { k: Kpis | null }) {
  if (!k) return null;
  const tiles: [string, string, boolean?][] = [
    ['أوامر مفتوحة', String(k.openOrders)],
    ['قيمة الأوامر المفتوحة', formatMoney(k.orderedValue)],
    ['المورد', formatMoney(k.deliveredValue)],
    ['المتبقي للتوريد', formatMoney(k.remainingValue)],
    ['غير المفوتر', formatMoney(k.unbilledValue), k.unbilledOrders > 0],
    [`أوامر تخطت ${formatBp(k.unbilledAlertBp)} غير مفوتر`, String(k.unbilledOrders), k.unbilledOrders > 0],
    ['أوامر عليها تنبيه', String(k.alertOrders), k.alertOrders > 0],
  ];
  return (
    <div className="kpis">
      {tiles.map(([label, value, warn]) => (
        <div key={label} className={'kpi' + (warn ? ' warn' : '')}>
          <span className="kpi-label">{label}</span>
          <span className="kpi-value">{value}</span>
        </div>
      ))}
    </div>
  );
}

type Filter = 'all' | 'open' | 'alert' | 'closed';
const FILTERS: [Filter, string][] = [['all', 'الكل'], ['open', 'مفتوحة'], ['alert', 'عليها تنبيه'], ['closed', 'مغلقة']];

const emptyOrderDraft = (today: string) => ({
  orderDate: today, customerId: null as string | null, projectId: null as string | null,
  location: '', customerRef: '', statement: '', notes: '', pricesIncludeVat: false,
});

export function SupplyOrders() {
  const today = useMemo(todayIso, []);
  const [lk, setLk] = useState<Lookups | null>(null);
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('open');
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [draft, setDraft] = useState(() => emptyOrderDraft(today));
  const [lineDraft, setLineDraft] = useState({ itemId: null as string | null, qty: '', unitPrice: '' });
  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [colF, setColF] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: 'err' | 'ok'; text: string } | null>(null);
  const ordersRef = useRef<HTMLDivElement>(null);
  const linesRef = useRef<HTMLDivElement>(null);
  const [entryKey, setEntryKey] = useState(0);
  const [lineKey, setLineKey] = useState(0);

  const flash = (kind: 'err' | 'ok', text: string) => {
    setMsg({ kind, text });
    if (kind === 'ok') setTimeout(() => setMsg((m) => (m?.text === text ? null : m)), 2500);
  };
  const fail = (e: unknown) => flash('err', e instanceof ApiError ? e.message : 'تعذر الاتصال بالخادم');

  const loadLookups = useCallback(() => api.lookups().then(setLk).catch(fail), []);
  const loadOrders = useCallback(() => api.listOrders(q, filter, page).then((r) => { setRows(r.rows); setTotal(r.total); }).catch(fail), [q, filter, page]);
  const loadDetail = useCallback((id: string | null) => {
    if (!id) { setDetail(null); return Promise.resolve(); }
    return api.getOrder(id).then(setDetail).catch(fail);
  }, []);

  useEffect(() => { void loadLookups(); }, [loadLookups]);
  useEffect(() => { const t = setTimeout(() => void loadOrders(), 150); return () => clearTimeout(t); }, [loadOrders]);
  useEffect(() => { void loadDetail(selected); }, [selected, loadDetail]);

  const loadKpis = useCallback(() => api.kpis().then(setKpis).catch(fail), []);
  useEffect(() => { void loadKpis(); }, [loadKpis]);
  const refresh = async () => { await Promise.all([loadOrders(), loadDetail(selected), loadKpis()]); };
  const shown = rows.filter((r) => COLS.every((c) => passes(c.text(r), c.num ? c.num(r) : null, colF[c.key] ?? '')));
  const activeColF = Object.values(colF).some((v) => v.trim() !== '');

  const itemsById = useMemo(() => new Map((lk?.items ?? []).map((i) => [i.id, i])), [lk]);
  const customerOpts = useMemo(() => (lk?.customers ?? []).map((c) => ({ id: c.id, label: c.name })), [lk]);
  const projectOpts = useMemo(
    () => (lk?.projects ?? []).filter((p) => p.customerId === draft.customerId).map((p) => ({ id: p.id, label: p.name, hint: p.location })),
    [lk, draft.customerId],
  );
  const itemOpts = useMemo(() => (lk?.items ?? []).map((i) => ({ id: i.id, label: i.name, hint: unitLabel(i) })), [lk]);

  // ---------- orders grid ----------
  const saveOrder = async () => {
    if (!draft.customerId) return flash('err', 'اختر العميل');
    if (!draft.projectId) return flash('err', 'اختر المشروع');
    try {
      const project = lk?.projects.find((p) => p.id === draft.projectId);
      if (project && draft.location.trim() !== project.location) {
        await api.updateProject(project.id, draft.location);
        await loadLookups();
      }
      const created = await api.createOrder({
        orderDate: draft.orderDate, customerId: draft.customerId, projectId: draft.projectId,
        customerRef: draft.customerRef, statement: draft.statement, notes: draft.notes,
        pricesIncludeVat: draft.pricesIncludeVat,
      });
      setDraft(emptyOrderDraft(today));
      setEntryKey((k) => k + 1);
      await Promise.all([loadOrders(), loadKpis()]);
      setSelected(created.id);
      flash('ok', 'تم حفظ الأمر — أضف الأصناف');
      setTimeout(() => focusFirst(linesRef.current), 80);
    } catch (e) { fail(e); }
  };

  const createCustomer = async (name: string) => {
    try {
      const c = await api.createCustomer(name);
      await loadLookups();
      setDraft((d) => ({ ...d, customerId: c.id, projectId: null, location: '' }));
    } catch (e) { fail(e); }
  };
  const createProject = async (name: string) => {
    if (!draft.customerId) return flash('err', 'اختر العميل أولًا');
    try {
      const p = await api.createProject(draft.customerId, name, draft.location);
      await loadLookups();
      setDraft((d) => ({ ...d, projectId: p.id, location: p.location }));
    } catch (e) { fail(e); }
  };
  const patchOrder = async (id: string, b: Record<string, unknown>) => {
    try { await api.updateOrder(id, b); await refresh(); } catch (e) { fail(e); }
  };

  const totals = shown.reduce(
    (t, r) => ({
      ordered: t.ordered + r.summary.orderedValue, delivered: t.delivered + r.summary.deliveredValue,
      invoiced: t.invoiced + r.summary.invoicedValue, unbilled: t.unbilled + r.summary.unbilledValue,
      remaining: t.remaining + r.summary.remainingValue,
    }),
    { ordered: 0, delivered: 0, invoiced: 0, unbilled: 0, remaining: 0 },
  );

  // ---------- lines grid ----------
  const saveLine = async () => {
    if (!selected) return;
    if (!lineDraft.itemId) return flash('err', 'اختر الصنف');
    if (!parseQty(lineDraft.qty) || parseQty(lineDraft.qty)! <= 0) return flash('err', 'اكتب الكمية');
    if (!parseMoney(lineDraft.unitPrice) || parseMoney(lineDraft.unitPrice)! <= 0) return flash('err', 'اكتب سعر الوحدة');
    try {
      await api.addLine(selected, { itemId: lineDraft.itemId, qty: lineDraft.qty, unitPrice: lineDraft.unitPrice });
      setLineDraft({ itemId: null, qty: '', unitPrice: '' });
      setLineKey((k) => k + 1);
      await refresh();
      setTimeout(() => focusFirst(linesRef.current), 50);
    } catch (e) { fail(e); }
  };
  const patchLine = async (lineId: string, b: Record<string, string>) => {
    if (!selected) return;
    try { await api.updateLine(selected, lineId, b); await refresh(); } catch (e) { fail(e); await refresh(); }
  };
  const removeLine = async (lineId: string) => {
    if (!selected) return;
    try { await api.deleteLine(selected, lineId); await refresh(); } catch (e) { fail(e); }
  };

  const draftValue = (() => {
    const qv = parseQty(lineDraft.qty); const pv = parseMoney(lineDraft.unitPrice);
    return qv && pv ? formatMoney(lineValue(qv, pv)) : '';
  })();
  const pallets = (itemId: string, qtyMilli: number) => {
    const it = itemsById.get(itemId);
    if (!it?.piecesPerPallet || it.priceUnit !== 'thousand_pieces') return '';
    return formatQty(Math.ceil(qtyMilli / it.piecesPerPallet) * 1000);
  };

  const selRow = rows.find((r) => r.id === selected);
  const pageCount = Math.max(1, Math.ceil(total / 200));
  const threshold = lk ? formatBp(lk.policy.unbilledAlertBp) : '30%';

  return (
    <div className="page">
      <header className="topbar">
        <div className="brand"><b>EG BLOCK</b><span>أوامر التوريد</span></div>
        <input className="search" placeholder="بحث: عميل، مشروع، مكان، رقم أمر…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <nav className="filters">
          {FILTERS.map(([f, label]) => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => { setFilter(f); setPage(1); }}>{label}</button>
          ))}
        </nav>
        <ZoomControl />
      </header>

      <KpiBar k={kpis} />

      {msg && <div className={'msg ' + msg.kind} onClick={() => setMsg(null)}>{msg.text}</div>}

      <div className="sheet" ref={ordersRef}>
        <table className="grid">
          <thead>
            <tr>
              <th className="w-no">رقم</th><th className="w-date">التاريخ</th><th>العميل</th><th>المشروع</th><th>المكان</th>
              <th className="w-ref">رقم أمر العميل</th><th className="w-vat" title="أسعار هذا الأمر شاملة الضريبة؟ كل القيم تُحسب قبل الضريبة">السعر شامل الضريبة؟</th><th className="w-money">قيمة الأمر (قبل الضريبة)</th><th className="w-money">المورد</th>
              <th className="w-money">المفوتر</th><th className="w-money">غير المفوتر</th><th className="w-pct">% غير المفوتر</th>
              <th className="w-money">المتبقي</th><th className="w-mark"> </th><th>البيان</th><th>ملاحظات</th>
            </tr>
            <tr className="colfilter">
              {COLS.map((c) => (
                <th key={c.key}>
                  <input value={colF[c.key] ?? ''} placeholder={c.num ? '>،<' : 'فلتر'} title={c.num ? 'اكتب جزءًا من القيمة، أو >100000 أو <50000' : 'اكتب جزءًا من النص'}
                    onChange={(e) => setColF((f) => ({ ...f, [c.key]: e.target.value }))} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="entry" key={'e' + entryKey}>
              <td className="ro muted">جديد</td>
              <td><DateCell value={draft.orderDate} today={today} onCommit={(v) => setDraft((d) => ({ ...d, orderDate: v }))} onEnter={saveOrder} /></td>
              <td><Combo value={draft.customerId} options={customerOpts} placeholder="اكتب أول حروف العميل" onCreate={createCustomer}
                onSelect={(id) => setDraft((d) => ({ ...d, customerId: id, projectId: null, location: '' }))} onEnter={saveOrder} /></td>
              <td><Combo value={draft.projectId} options={projectOpts} placeholder={draft.customerId ? 'المشروع' : 'اختر العميل أولًا'}
                onCreate={draft.customerId ? createProject : undefined}
                onSelect={(id) => setDraft((d) => ({ ...d, projectId: id, location: lk?.projects.find((p) => p.id === id)?.location ?? '' }))} onEnter={saveOrder} /></td>
              <td><Cell value={draft.location} placeholder="المكان" title="يُحفظ مع المشروع"
                onChange={(v) => setDraft((d) => ({ ...d, location: v }))} onEnter={saveOrder} /></td>
              <td><Cell value={draft.customerRef} onChange={(v) => setDraft((d) => ({ ...d, customerRef: v }))} onEnter={saveOrder} /></td>
              <td className="c"><input type="checkbox" className="vat" checked={draft.pricesIncludeVat}
                onChange={(e) => setDraft((d) => ({ ...d, pricesIncludeVat: e.target.checked }))}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void saveOrder(); } }} /></td>
              <td className="ro" colSpan={6}><span className="muted">تظهر القيم بعد إضافة الأصناف</span></td>
              <td className="ro" />
              <td><Cell value={draft.statement} placeholder="البيان" onChange={(v) => setDraft((d) => ({ ...d, statement: v }))} onEnter={saveOrder} /></td>
              <td><Cell value={draft.notes} placeholder="ملاحظات" onChange={(v) => setDraft((d) => ({ ...d, notes: v }))} onEnter={saveOrder} /></td>
            </tr>
            {shown.map((r) => {
              const s = r.summary;
              const hot = s.alerts.some((a) => a.code === 'UNBILLED_THRESHOLD');
              return (
                <tr key={r.id} className={(r.id === selected ? 'sel ' : '') + (r.closed ? 'closed' : '')} onClick={() => setSelected(r.id)}>
                  <td className="ro num">{r.serialNo}</td>
                  <td><DateCell value={r.orderDate} today={today} onCommit={(v) => patchOrder(r.id, { orderDate: v })} /></td>
                  <td className="ro">{r.customerName}</td>
                  <td className="ro">{r.projectName}</td>
                  <td className="ro">{r.location}</td>
                  <td><Cell value={r.customerRef} onCommit={(v) => patchOrder(r.id, { customerRef: v })} /></td>
                  <td className="c"><input type="checkbox" className="vat" checked={r.pricesIncludeVat}
                    title={`نسبة الضريبة ${formatBp(r.vatBp)}`} onChange={(e) => patchOrder(r.id, { pricesIncludeVat: e.target.checked })} /></td>
                  <td className="ro num">{formatMoney(s.orderedValue)}</td>
                  <td className="ro num">{formatMoney(s.deliveredValue)}</td>
                  <td className="ro num">{formatMoney(s.invoicedValue)}</td>
                  <td className={'ro num' + (hot ? ' hot' : '')}>{formatMoney(s.unbilledValue)}</td>
                  <td className={'ro num' + (hot ? ' hot' : '')}>{formatBp(s.unbilledBp)}</td>
                  <td className="ro num">{formatMoney(s.remainingValue)}</td>
                  <td className="ro c"><Mark alerts={s.alerts} /></td>
                  <td><Cell value={r.statement} onCommit={(v) => patchOrder(r.id, { statement: v })} /></td>
                  <td><Cell value={r.notes} onCommit={(v) => patchOrder(r.id, { notes: v })} /></td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={7}>الإجمالي ({activeColF ? `${shown.length} من ${total}` : total} أمر){pageCount > 1 ? ` — صفحة ${page} من ${pageCount}` : ''}
                {activeColF && <button className="clearf" onClick={() => setColF({})}>مسح الفلاتر</button>}</td>
              <td className="num">{formatMoney(totals.ordered)}</td><td className="num">{formatMoney(totals.delivered)}</td>
              <td className="num">{formatMoney(totals.invoiced)}</td><td className="num">{formatMoney(totals.unbilled)}</td>
              <td className="num">{formatBp(totals.ordered ? Math.round((totals.unbilled * 10000) / totals.ordered) : 0)}</td>
              <td className="num">{formatMoney(totals.remaining)}</td><td colSpan={3}>
                {pageCount > 1 && (
                  <span className="pager">
                    <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>السابق</button>
                    <button disabled={page >= pageCount} onClick={() => setPage((p) => p + 1)}>التالي</button>
                  </span>
                )}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <section className="detail" ref={linesRef}>
        {!detail || !selRow ? (
          <div className="hint-box">اختر أمرًا من الجدول لعرض أصنافه والمتبقي، أو اكتب أمرًا جديدًا في السطر الأول واضغط Enter.</div>
        ) : (
          <>
            <div className="detail-head">
              <b>أمر رقم {selRow.serialNo}</b>
              <span>{selRow.customerName} — {selRow.projectName}{selRow.location ? ` (${selRow.location})` : ''}</span>
              <span className="muted">{formatArabicDate(selRow.orderDate)}</span>
              <span className="muted">{selRow.pricesIncludeVat ? `الأسعار شاملة ضريبة ${formatBp(selRow.vatBp)} — القيم محسوبة قبل الضريبة` : 'الأسعار قبل الضريبة'}</span>
              <span className="spacer" />
              <label className="closer">
                <input type="checkbox" checked={selRow.closed} onChange={(e) => patchOrder(selRow.id, { closed: e.target.checked })} /> الأمر مغلق
              </label>
            </div>

            <table className="grid lines">
              <thead>
                <tr>
                  <th>الصنف</th><th className="w-unit">الوحدة</th><th className="w-qty">الكمية المطلوبة</th>
                  <th className="w-money">سعر الوحدة</th><th className="w-money">القيمة</th>
                  <th className="w-qty">المورد</th><th className="w-qty">المتبقي</th><th className="w-qty">≈ بالتات متبقية</th>
                  <th className="w-pct">% التوريد</th><th className="w-money">المفوتر</th><th className="w-money">غير المفوتر</th>
                  <th className="w-mark"> </th><th className="w-x"> </th>
                </tr>
              </thead>
              <tbody>
                <tr className="entry" key={'l' + lineKey}>
                  <td><Combo value={lineDraft.itemId} options={itemOpts.filter((o) => !detail.lines.some((l) => l.itemId === o.id))}
                    placeholder="اكتب أول حروف الصنف" onSelect={(id) => setLineDraft((d) => ({ ...d, itemId: id }))} onEnter={saveLine} /></td>
                  <td className="ro muted">{lineDraft.itemId ? unitLabel(itemsById.get(lineDraft.itemId)) : ''}</td>
                  <td><Cell numeric value={lineDraft.qty} onChange={(v) => setLineDraft((d) => ({ ...d, qty: v }))} onEnter={saveLine} /></td>
                  <td><Cell numeric value={lineDraft.unitPrice} onChange={(v) => setLineDraft((d) => ({ ...d, unitPrice: v }))} onEnter={saveLine} /></td>
                  <td className="ro num muted">{draftValue}</td>
                  <td className="ro" colSpan={8} />
                </tr>
                {detail.status.lines.map((s) => {
                  const line = detail.lines.find((l) => l.itemId === s.itemId);
                  const item = itemsById.get(s.itemId);
                  const alerts = detail.status.alerts.filter((a) => a.itemId === s.itemId);
                  return (
                    <tr key={s.itemId} className={s.inOrder ? '' : 'stray'}>
                      <td className="ro">{item?.name ?? '—'}{!s.inOrder && <span className="tag">خارج الأمر</span>}</td>
                      <td className="ro muted">{unitLabel(item)}</td>
                      <td>{line ? <Cell numeric value={qtyIn(line.qty)} onCommit={(v) => patchLine(line.id, { qty: v })} /> : <span className="cell-ro">—</span>}</td>
                      <td>{line
                        ? <Cell numeric value={moneyIn(line.unitPrice)}
                            title={line.deliveryCount > 0 ? 'تعديل السعر يظهر تنبيه فرق على التوريدات السابقة بالسعر القديم' : undefined}
                            onCommit={(v) => patchLine(line.id, { unitPrice: v })} />
                        : <span className="cell-ro">—</span>}
                      </td>
                      <td className="ro num">{formatMoney(s.orderedValue)}</td>
                      <td className="ro num">{formatQty(s.deliveredQty)}</td>
                      <td className={'ro num' + (s.overQty > 0 ? ' hot' : '')}>{s.overQty > 0 ? `+${formatQty(s.overQty)} زيادة` : formatQty(s.remainingQty)}</td>
                      <td className="ro num muted">{pallets(s.itemId, s.remainingQty)}</td>
                      <td className="ro num">{s.inOrder ? formatBp(s.deliveredBp) : ''}</td>
                      <td className="ro num">{formatMoney(s.invoicedValue)}</td>
                      <td className="ro num">{formatMoney(s.unbilledValue)}</td>
                      <td className="ro c"><Mark alerts={alerts} /></td>
                      <td className="ro c">{line && line.deliveryCount === 0 && (
                        <button className="x" title="حذف الصنف" onClick={() => removeLine(line.id)}>×</button>
                      )}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>إجمالي الأمر</td>
                  <td className="num">{formatMoney(detail.status.orderedValue)}</td>
                  <td colSpan={2} className="num">قيمة المتبقي {formatMoney(detail.status.remainingValue)}</td>
                  <td />
                  <td className="num">{formatBp(detail.status.deliveredBp)}</td>
                  <td className="num">{formatMoney(detail.status.invoicedValue)}</td>
                  <td className="num">{formatMoney(detail.status.unbilledValue)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>

            <div className="alerts">
              {detail.status.alerts.length === 0
                ? <div className="ok-line">✓ لا توجد تنبيهات على هذا الأمر (حد غير المفوتر {threshold})</div>
                : detail.status.alerts.map((a, i) => (
                    <div key={i} className={'alert ' + a.code}>! {a.message}</div>
                  ))}
            </div>

            {detail.deliveries.length > 0 && (
              <details className="moves">
                <summary>حركة التوريد على الأمر ({detail.deliveries.length})</summary>
                <table className="grid small">
                  <thead><tr><th>التاريخ</th><th>رقم الإذن</th><th>الصنف</th><th>الكمية</th><th>السعر</th><th>القيمة</th><th>السبب</th></tr></thead>
                  <tbody>
                    {detail.deliveries.map((d) => {
                      const line = detail.lines.find((l) => l.itemId === d.itemId);
                      const diff = line && line.unitPrice !== d.unitPrice;
                      return (
                        <tr key={d.id}>
                          <td className="ro">{formatArabicDate(d.deliveryDate)}</td>
                          <td className="ro">{d.permitNo ?? '—'}</td>
                          <td className="ro">{itemsById.get(d.itemId)?.name}</td>
                          <td className="ro num">{formatQty(d.qty)}</td>
                          <td className={'ro num' + (diff ? ' hot' : '')}>{formatMoney(d.unitPrice)}</td>
                          <td className="ro num">{formatMoney(lineValue(d.qty, d.unitPrice))}</td>
                          <td className="ro">{d.reason}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </details>
            )}
          </>
        )}
      </section>
    </div>
  );
}
