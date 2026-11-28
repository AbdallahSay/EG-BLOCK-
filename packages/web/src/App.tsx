import { useEffect, useState } from 'react';
import { SupplyOrders } from './SupplyOrders';
import { CodesSheet } from './CodesSheet';
import { CustomerProfile } from './CustomerProfile';

/** Routes: #/orders[/<orderId>], #/codes[/<kind>], #/customer[/<customerId>] */
function parseHash() {
  const [, screen = 'orders', arg = ''] = window.location.hash.replace(/^#/, '').split('/');
  return { screen, arg };
}

export function go(path: string) { window.location.hash = path; }

const NAV: [string, string][] = [['orders', 'أوامر التوريد'], ['customer', 'بروفايل العميل'], ['codes', 'شيت الأكواد']];

export function App() {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return (
    <>
      <nav className="shell-nav">
        <span className="logo">EG BLOCK</span>
        {NAV.map(([k, label]) => (
          <a key={k} href={`#/${k}`} className={route.screen === k ? 'on' : ''}>{label}</a>
        ))}
      </nav>
      {route.screen === 'codes' && <CodesSheet kindArg={route.arg} />}
      {route.screen === 'customer' && <CustomerProfile customerId={route.arg || null} />}
      {route.screen !== 'codes' && route.screen !== 'customer' && <SupplyOrders initialOrderId={route.arg || null} />}
    </>
  );
}
