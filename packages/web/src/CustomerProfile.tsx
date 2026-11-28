import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatMoney, formatQty, formatBp, formatArabicDate, lineValue, UNIT_LABELS } from '@egblock/engine';
import { api, ApiError, type Profile, type ProfileProject, type Lookups, type Contact } from './api';
import { Cell } from './grid/Cell';
import { Combo } from './grid/Combo';
import { focusFirst } from './grid/nav';
import { Mark, passes, KpiTiles, FilterRow, type Tile } from './ui/common';
import { ZoomControl } from './ui/Zoom';

type PCol = { key: string; text: (p: ProfileProject) => string; num?: (p: ProfileProject) => number };
const PCOLS: PCol[] = [
  { key: 'name', text: (p) => p.name },
  { key: 'location', text: (p) => p.location },
  { key: 'orders', text: (p) => String(p.totals.orders), num: (p) => p.totals.orders * 100 },
  { key: 'ordered', text: (p) => formatMoney(p.totals.orderedValue), num: (p) => p.totals.orderedValue },
  { key: 'delivered', text: (p) => formatMoney(p.totals.deliveredValue), num: (p) => p.totals.deliveredValue },
  { key: 'invoiced', text: (p) => formatMoney(p.totals.invoicedValue), num: (p) => p.totals.invoicedValue },
  { key: 'unbilled', text: (p) => formatMoney(p.totals.unbilledValue), num: (p) => p.totals.unbilledValue },
  { key: 'remaining', text: (p) => formatMoney(p.totals.remainingValue), num: (p) => p.totals.remainingValue },
  { key: 'last', text: (p) => (p.lastDelivery ? formatArabicDate(p.lastDelivery) : '') },
  { key: 'mark', text: (p) => (p.alerts.length ? '!' : '✓') },
  { key: 'notes', text: (p) => p.notes },
];

export function CustomerProfile({ customerId }: { customerId: string | null }) {
  const [lk, setLk] = useState<Lookups | null>(null);
  const [prof, setProf] = useState<Profile | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [pDraft, setPDraft] = useState({ name: '', location: '', notes: '' });
  const [cDraft, setCDraft] = useState({ name: '', role: '', phone: '', notes: '' });
  const [pKey, setPKey] = useState(0);
  const [cKey, setCKey] = useState(0);
  const [colF, setColF] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: 'err' | 'ok'; text: string } | null>(null);

  const flash = (k: 'err' | 'ok', text: string) => {
    setMsg({ kind: k, text });
    if (k === 'ok') setTimeout(() => setMsg((m) => (m?.text === text ? null : m)), 2500);
  };
  const fail = (e: unknown) => flash('err', e instanceof ApiError ? e.message : 'تعذر الاتصال بالخادم');

  const loadLookups = useCallback(() => api.lookups().then(setLk).catch(fail), []);
  const load = useCallback(() => {
    if (!customerId) { setProf(null); return Promise.resolve(); }
    return api.profile(customerId).then(setProf).catch(fail);
  }, [customerId]);
  useEffect(() => { void loadLookups(); }, [loadLookups]);
  useEffect(() => { setProjectId(null); setColF({}); void load(); }, [load]);

  const itemsById = useMemo(() => new Map((lk?.items ?? []).map((i) => [i.id, i])), [lk]);
  const customerOpts = useMemo(() => (lk?.customers ?? []).map((c) => ({ id: c.id, label: c.name, hint: c.rep })), [lk]);
  const open = (id: string) => { window.location.hash = `#/customer/${id}`; };

  const createCustomer = async (name: string) => {
    try { const c = await api.createCustomer(name); await loadLookups(); open(c.id); } catch (e) { fail(e); }
  };
  const patchCustomer = async (b: Record<string, unknown>) => {
    if (!customerId) return;
    try { await api.updateCode('customer', customerId, b); await Promise.all([load(), loadLookups()]); } catch (e) { fail(e); await load(); }
  };
  const saveProject = async () => {
    if (!customerId) return;
    if (!pDraft.name.trim()) return flash('err', 'اكتب اسم المشروع');
    try {
      const p = await api.createProjectFull(customerId, pDraft.name, pDraft.location, pDraft.notes);
      setPDraft({ name: '', location: '', notes: '' }); setPKey((k) => k + 1);
      await load(); setProjectId(p.id);
      setTimeout(() => focusFirst(document.querySelector('.projects-sheet')), 60);
    } catch (e) { fail(e); }
  };
  const patchProject = async (id: string, b: Record<string, unknown>) => {
    try { await api.patchProject(id, b); await load(); } catch (e) { fail(e); await load(); }
  };
  const saveContact = async () => {
    if (!customerId) return;
    if (!cDraft.name.trim() && !cDraft.phone.trim()) return flash('err', 'اكتب الاسم أو الموبايل');
    try {
      await api.addContact(customerId, { ...cDraft, projectId });
      setCDraft({ name: '', role: '', phone: '', notes: '' }); setCKey((k) => k + 1);
      await load();
      setTimeout(() => focusFirst(document.querySelector('.contacts-sheet')), 60);
    } catch (e) { fail(e); }
  };
  const patchContact = async (id: string, b: Partial<Contact>) => {
    try { await api.updateContact(id, b); await load(); } catch (e) { fail(e); await load(); }
  };
  const removeContact = async (id: string) => {
    try { await api.deleteContact(id); await load(); } catch (e) { fail(e); }
  };

  const picker = (
    <div className="pick">
      <h1 className="title">بروفايل العميل</h1>
      <Combo value={customerId} options={customerOpts} placeholder="اكتب أول حروف العميل" onSelect={open} onCreate={createCustomer} />
      {prof && <a className="link" href="#/codes/customer">كل العملاء في شيت الأكواد</a>}
      <ZoomControl />
    </div>
  );

  if (!customerId || !prof) {
    return (
      <div className="page">
        {picker}
        {msg && <div className={'msg ' + msg.kind} onClick={() => setMsg(null)}>{msg.text}</div>}
        <div className="hint-box">اختر عميلًا لعرض مشروعاته، ولكل مشروع أوامر التوريد والفواتير والتوريدات ووسائل التواصل.</div>
      </div>
    );
  }

  const t = prof.totals;
  const tiles: Tile[] = [
    { label: 'المشروعات', value: String(t.projects) },
    { label: 'أوامر مفتوحة', value: `${t.openOrders} من ${t.orders}`, text: true },
    { label: 'قيمة الأوامر (قبل الضريبة)', value: formatMoney(t.orderedValue) },
    { label: 'المورد', value: formatMoney(t.deliveredValue) },
    { label: 'المفوتر', value: formatMoney(t.invoicedValue) },
    { label: `غير المفوتر (${formatBp(t.unbilledBp)})`, value: formatMoney(t.unbilledValue), warn: prof.orders.some((o) => o.summary.alerts.some((a) => a.code === 'UNBILLED_THRESHOLD')) },
    { label: 'المتبقي للتوريد', value: formatMoney(t.remainingValue) },
    { label: 'أوامر عليها تنبيه', value: String(t.alertOrders), warn: t.alertOrders > 0 },
    { label: 'آخر توريد', value: prof.lastDelivery ? formatArabicDate(prof.lastDelivery) : '—', text: true },
  ];
  const c = prof.customer;
  const shownProjects = prof.projects.filter((p) => PCOLS.every((col) => passes(col.text(p), col.num ? col.num(p) : null, colF[col.key] ?? '')));
  const sum = (f: (p: ProfileProject) => number) => shownProjects.reduce((n, p) => n + f(p), 0);
  const sel = prof.projects.find((p) => p.id === projectId) ?? null;
  const orders = prof.orders.filter((o) => !sel || o.order.projectId === sel.id);
  const projName = (id: string | null) => (id ? prof.projects.find((p) => p.id === id)?.name ?? '' : 'عام (كل المشروعات)');
  const contacts = prof.contacts.filter((x) => !sel || x.projectId === sel.id || x.projectId === null);
  const invoices = new Map<string, { ref: string; orders: Set<number>; amount: number; lines: number }>();
  for (const o of orders) for (const i of o.invoices) {
    const ref = i.invoiceRef || 'بدون رقم';
    const g = invoices.get(ref) ?? { ref, orders: new Set<number>(), amount: 0, lines: 0 };
    g.orders.add(o.order.serialNo); g.amount += i.amount; g.lines += 1;
    invoices.set(ref, g);
  }
  const dels = orders.flatMap((o) => o.deliveries.map((d) => ({ ...d, orderSerial: o.order.serialNo }))).sort((a, b) => (a.deliveryDate < b.deliveryDate ? 1 : -1));

  return (
    <div className="page">
      {picker}
      {msg && <div className={'msg ' + msg.kind} onClick={() => setMsg(null)}>{msg.text}</div>}
      <KpiTiles tiles={tiles} />

      <div className="card info">
        <label><span>اسم العميل</span><Cell value={c.name} onCommit={(v) => patchCustomer({ name: v })} /></label>
        <label><span>المسئول</span><Cell value={c.rep} onCommit={(v) => patchCustomer({ rep: v })} /></label>
        <label><span>موبايل 1</span><Cell numeric value={c.phone1 ?? ''} onCommit={(v) => patchCustomer({ phone1: v })} /></label>
        <label><span>موبايل 2</span><Cell numeric value={c.phone2 ?? ''} onCommit={(v) => patchCustomer({ phone2: v })} /></label>
        <label style={{ gridColumn: 'span 2' }}><span>ملاحظات</span><Cell value={c.notes} onCommit={(v) => patchCustomer({ notes: v })} /></label>
      </div>

      <h2 className="sec">المشروعات <span className="muted">اضغط على مشروع لعرض أوامره وفواتيره وتوريداته ووسائل التواصل</span></h2>
      <div className="sheet short projects-sheet">
        <table className="grid">
          <thead>
            <tr>
              <th>المشروع</th><th className="w-grp">المكان</th><th className="w-uses">الأوامر</th>
              <th className="w-money">قيمة الأوامر</th><th className="w-money">المورد</th><th className="w-money">المفوتر</th>
              <th className="w-money">غير المفوتر</th><th className="w-money">المتبقي</th><th className="w-date">آخر توريد</th>
              <th className="w-mark"> </th><th>ملاحظات</th>
            </tr>
            <FilterRow cols={PCOLS} value={colF} onChange={setColF} />
          </thead>
          <tbody>
            <tr className="entry" key={'p' + pKey}>
              <td><Cell value={pDraft.name} placeholder="مشروع جديد" onChange={(v) => setPDraft((d) => ({ ...d, name: v }))} onEnter={saveProject} /></td>
              <td><Cell value={pDraft.location} placeholder="المكان" onChange={(v) => setPDraft((d) => ({ ...d, location: v }))} onEnter={saveProject} /></td>
              <td className="ro" colSpan={8} />
              <td><Cell value={pDraft.notes} placeholder="ملاحظات" onChange={(v) => setPDraft((d) => ({ ...d, notes: v }))} onEnter={saveProject} /></td>
            </tr>
            {shownProjects.map((p) => (
              <tr key={p.id} className={(p.id === projectId ? 'sel ' : '') + (p.active ? '' : 'inactive')} onClick={() => setProjectId(p.id)}>
                <td><Cell value={p.name} onCommit={(v) => patchProject(p.id, { name: v })} /></td>
                <td><Cell value={p.location} onCommit={(v) => patchProject(p.id, { location: v })} /></td>
                <td className="ro num">{p.totals.orders}</td>
                <td className="ro num">{formatMoney(p.totals.orderedValue)}</td>
                <td className="ro num">{formatMoney(p.totals.deliveredValue)}</td>
                <td className="ro num">{formatMoney(p.totals.invoicedValue)}</td>
                <td className={'ro num' + (p.alerts.some((a) => a.code === 'UNBILLED_THRESHOLD') ? ' hot' : '')}>{formatMoney(p.totals.unbilledValue)}</td>
                <td className="ro num">{formatMoney(p.totals.remainingValue)}</td>
                <td className="ro">{p.lastDelivery ? formatArabicDate(p.lastDelivery) : ''}</td>
                <td className="ro c"><Mark alerts={p.alerts.map((a) => ({ message: `أمر ${a.orderSerial}: ${a.message}` }))} /></td>
                <td><Cell value={p.notes} onCommit={(v) => patchProject(p.id, { notes: v })} /></td>
              </tr>
            ))}
            {prof.projects.length === 0 && <tr><td className="empty" colSpan={11}>لا توجد مشروعات بعد — اكتب اسم المشروع في السطر الأول واضغط Enter.</td></tr>}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2}>الإجمالي ({shownProjects.length} مشروع)</td>
              <td className="num">{sum((p) => p.totals.orders)}</td>
              <td className="num">{formatMoney(sum((p) => p.totals.orderedValue))}</td>
              <td className="num">{formatMoney(sum((p) => p.totals.deliveredValue))}</td>
              <td className="num">{formatMoney(sum((p) => p.totals.invoicedValue))}</td>
              <td className="num">{formatMoney(sum((p) => p.totals.unbilledValue))}</td>
              <td className="num">{formatMoney(sum((p) => p.totals.remainingValue))}</td>
              <td colSpan={3}>{Object.values(colF).some((v) => v.trim()) && <button className="clearf" onClick={() => setColF({})}>مسح الفلاتر</button>}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <h2 className="sec">
        {sel ? <>مشروع «{sel.name}»{sel.location ? <span className="muted">{sel.location}</span> : null}</> : 'كل المشروعات'}
        {sel && <button className="clearf" onClick={() => setProjectId(null)}>عرض كل المشروعات</button>}
      </h2>
      <div className="cols2">
        <div>
          <h2 className="sec">أوامر التوريد <span className="muted">{orders.length}</span></h2>
          <div className="sheet short">
            <table className="grid">
              <thead><tr>
                <th className="w-no">رقم</th><th className="w-date">التاريخ</th>{!sel && <th>المشروع</th>}<th className="w-ref">رقم أمر العميل</th>
                <th className="w-money">القيمة</th><th className="w-money">المورد</th><th className="w-money">غير المفوتر</th><th className="w-money">المتبقي</th>
                <th className="w-mark"> </th><th className="w-act">الحالة</th>
              </tr></thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.order.id} className={o.order.closed ? 'closed' : ''}>
                    <td className="ro num"><a className="link" href={`#/orders/${o.order.id}`} title="فتح الأمر">{o.order.serialNo}</a></td>
                    <td className="ro">{formatArabicDate(o.order.orderDate)}</td>
                    {!sel && <td className="ro">{projName(o.order.projectId)}</td>}
                    <td className="ro">{o.order.customerRef}</td>
                    <td className="ro num">{formatMoney(o.summary.orderedValue)}</td>
                    <td className="ro num">{formatMoney(o.summary.deliveredValue)}</td>
                    <td className={'ro num' + (o.summary.alerts.some((a) => a.code === 'UNBILLED_THRESHOLD') ? ' hot' : '')}>{formatMoney(o.summary.unbilledValue)}</td>
                    <td className="ro num">{formatMoney(o.summary.remainingValue)}</td>
                    <td className="ro c"><Mark alerts={o.summary.alerts} /></td>
                    <td className="ro muted">{o.order.closed ? 'مغلق' : 'مفتوح'}</td>
                  </tr>
                ))}
                {orders.length === 0 && <tr><td className="empty" colSpan={10}>لا توجد أوامر توريد — تُضاف من شاشة <a className="link" href="#/orders">أوامر التوريد</a>.</td></tr>}
              </tbody>
            </table>
          </div>

          <h2 className="sec">الفواتير <span className="muted">{invoices.size}</span></h2>
          <div className="sheet short">
            <table className="grid">
              <thead><tr><th>رقم الفاتورة</th><th>أوامر التوريد</th><th className="w-uses">أسطر</th><th className="w-money">المبلغ قبل الضريبة</th></tr></thead>
              <tbody>
                {[...invoices.values()].map((g) => (
                  <tr key={g.ref}><td className="ro">{g.ref}</td><td className="ro">{[...g.orders].join('، ')}</td><td className="ro num">{g.lines}</td><td className="ro num">{formatMoney(g.amount)}</td></tr>
                ))}
                {invoices.size === 0 && <tr><td className="empty" colSpan={4}>لا توجد فواتير بعد.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="note">طلب الفاتورة PDF ورفع ملف الفاتورة من المحاسب الخارجي وربطه بالمشروع: الخطوة القادمة في البناء.</p>

          <h2 className="sec">حركة التوريد <span className="muted">{dels.length}</span></h2>
          <div className="sheet short">
            <table className="grid small">
              <thead><tr><th className="w-date">التاريخ</th><th className="w-ref">رقم الإذن</th><th className="w-no">الأمر</th><th>الصنف</th><th className="w-qty">الكمية</th><th className="w-money">السعر</th><th className="w-money">القيمة</th></tr></thead>
              <tbody>
                {dels.map((d) => {
                  const it = itemsById.get(d.itemId);
                  return (
                    <tr key={d.id}>
                      <td className="ro">{formatArabicDate(d.deliveryDate)}</td><td className="ro">{d.permitNo ?? '—'}</td>
                      <td className="ro num">{d.orderSerial}</td><td className="ro">{it?.name}</td>
                      <td className="ro num">{formatQty(d.qty)} <span className="muted">{it ? UNIT_LABELS[it.priceUnit] : ''}</span></td>
                      <td className="ro num">{formatMoney(d.unitPrice)}</td><td className="ro num">{formatMoney(lineValue(d.qty, d.unitPrice))}</td>
                    </tr>
                  );
                })}
                {dels.length === 0 && <tr><td className="empty" colSpan={7}>لا توجد توريدات بعد.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h2 className="sec">وسائل التواصل <span className="muted">{sel ? 'للمشروع والعامة' : 'كل جهات الاتصال'}</span></h2>
          <div className="sheet short contacts-sheet">
            <table className="grid">
              <thead><tr><th>الاسم</th><th className="w-grp">الصفة</th><th className="w-phone">الموبايل</th>{!sel && <th className="w-grp">المشروع</th>}<th>ملاحظات</th><th className="w-x"> </th></tr></thead>
              <tbody>
                <tr className="entry" key={'c' + cKey}>
                  <td><Cell value={cDraft.name} placeholder={sel ? `جهة اتصال لـ ${sel.name}` : 'جهة اتصال عامة'} onChange={(v) => setCDraft((d) => ({ ...d, name: v }))} onEnter={saveContact} /></td>
                  <td><Cell value={cDraft.role} placeholder="مهندس الموقع…" onChange={(v) => setCDraft((d) => ({ ...d, role: v }))} onEnter={saveContact} /></td>
                  <td><Cell numeric value={cDraft.phone} onChange={(v) => setCDraft((d) => ({ ...d, phone: v }))} onEnter={saveContact} /></td>
                  {!sel && <td className="ro muted">عام</td>}
                  <td><Cell value={cDraft.notes} onChange={(v) => setCDraft((d) => ({ ...d, notes: v }))} onEnter={saveContact} /></td>
                  <td />
                </tr>
                {contacts.map((x) => (
                  <tr key={x.id}>
                    <td><Cell value={x.name} onCommit={(v) => patchContact(x.id, { name: v })} /></td>
                    <td><Cell value={x.role} onCommit={(v) => patchContact(x.id, { role: v })} /></td>
                    <td><Cell numeric value={x.phone} onCommit={(v) => patchContact(x.id, { phone: v })} /></td>
                    {!sel && <td className="ro">{projName(x.projectId)}</td>}
                    <td><Cell value={x.notes} onCommit={(v) => patchContact(x.id, { notes: v })} /></td>
                    <td className="ro c"><button className="x" title="حذف" onClick={() => removeContact(x.id)}>×</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(c.phone1 || c.phone2) && <p className="note">موبايل العميل: {[c.phone1, c.phone2].filter(Boolean).join(' — ')}</p>}
        </div>
      </div>
    </div>
  );
}
