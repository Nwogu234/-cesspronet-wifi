import { isLordAdmin, requireAdmin, roleLabel } from '@/lib/auth';
import { one } from '@/lib/db';
import { modeSql, testMode } from '@/lib/mode';
import { adminLogout, setTestMode } from '../actions';
import { AdminNav, type NavGroup } from './admin-nav';

const count = async (sql: string) => (await one<{ n: number }>(sql).catch(() => null))?.n ?? 0;

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const test = await testMode();
  const T = modeSql(test);
  const [newLeads, refunds, disable] = await Promise.all([
    count(`select count(*)::int n from service_leads where status = 'new'`),
    count(`select count(*)::int n from orders where is_test = ${T} and status = 'refund_needed'`),
    count(`select count(*)::int n from disable_tasks t join codes c on c.id = t.code_id where c.is_test = ${T} and t.done_at is null`),
  ]);
  const groups: NavGroup[] = [
    { title: 'Overview', items: [{ href: '/admin', label: 'Dashboard' }] },
    { title: 'WiFi shop', items: [
      { href: '/admin/stock', label: 'Stock', sub: [{ href: '/admin/stock#batches', label: 'Batches' }] },
      { href: '/admin/upload', label: 'Upload codes' },
      { href: '/admin/plans', label: 'Plans' },
      { href: '/admin/lodges', label: 'Lodges and routers' },
      { href: '/admin/routers', label: 'Router panel' },
      { href: '/admin/disable', label: 'Codes to disable', badge: disable },
    ] },
    { title: 'Sales and customers', items: [
      { href: '/admin/sales', label: 'Sales', badge: refunds },
      { href: '/admin/customers', label: 'Customers' },
    ] },
    { title: 'Messages', items: [
      { href: '/admin/notices', label: 'Notices and alerts', sub: [
        { href: '/admin/notices#new', label: 'New notice' },
        { href: '/admin/notices#current', label: 'Current and upcoming' },
        { href: '/admin/notices#reminders', label: 'Plan reminders' },
      ] },
    ] },
    { title: 'Services business', items: [
      { href: '/admin/leads', label: 'Leads', badge: newLeads },
      { href: '/admin/jobs', label: 'Jobs' },
    ] },
    { title: 'Settings', items: [
      ...(isLordAdmin(admin) ? [{ href: '/admin/team', label: 'Team and access' }] : []),
      { href: '/admin/login/setup', label: 'Two-step login' },
    ] },
  ];
  return (
    <div className="admin-shell">
      <AdminNav groups={groups} name={admin.full_name} role={roleLabel(admin.role)}
        logout={<form action={adminLogout}><button className="admin-logout">Log out</button></form>} />
      <section className="admin-main">
        <form action={setTestMode} className={`mode-bar${test ? ' on' : ''}`}>
          <input type="hidden" name="on" value={test ? '0' : '1'} />
          {test
            ? <><strong>TEST MODE is on for your login only.</strong> You are seeing test codes and test sales, and anything you buy uses test payments. Guests are not affected. <button className="sm">Back to production</button></>
            : <><span>Production mode. Real codes, real sales.</span> <button className="sm alt">Switch to test mode</button></>}
        </form>
        {children}
      </section>
    </div>
  );
}
