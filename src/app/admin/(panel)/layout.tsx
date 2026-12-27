import { isLordAdmin, requireAdmin, roleLabel } from '@/lib/auth';
import { one } from '@/lib/db';
import { modeSql, testMode } from '@/lib/mode';
import { adminLogout, setTestMode } from '../actions';
import Link from 'next/link';
import { AdminNav, SectionTabs, type Section } from './admin-nav';
import { TableLabels } from './table-labels';

const count = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(sql, params).catch(() => null))?.n ?? 0;

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const test = await testMode();
  const T = modeSql(test);
  const [newLeads, refunds, disable, toPay, flags, toCheck] = await Promise.all([
    count(`select count(*)::int n from service_leads where status = 'new'`),
    count(`select count(*)::int n from orders where is_test = ${T} and status = 'refund_needed'`),
    count(`select count(*)::int n from disable_tasks t join codes c on c.id = t.code_id where c.is_test = ${T} and t.done_at is null`),
    // commissions a Lord admin can act on now: past the wait, or approved and still to transfer
    isLordAdmin(admin) ? count(`select count(*)::int n from commissions where status = 'approved' or (status = 'waiting' and payable_from <= now())`) : Promise.resolve(0),
    // codes found on a router with no sale, not yet looked at
    isLordAdmin(admin) ? count(`select count(*)::int n from code_flags where resolved_at is null and exists (select 1 from admins where id = $1 and gets_security_alerts)`, [admin.id]) : Promise.resolve(0),
    // leads Muse found online, waiting to be checked
    count(`select count(*)::int n from found_leads where status = 'to_check'`),
  ]);
  // Eight sections, each with a few tabs. Before this, all fifteen pages sat in the menu at once.
  const sections: Section[] = [
    { key: 'home', label: 'Home', icon: 'home', tabs: [{ href: '/admin', label: 'Dashboard' }] },
    { key: 'routers', label: 'Routers', icon: 'router', tabs: [
      { href: '/admin/routers', label: 'Router panel' },
      { href: '/admin/lodges', label: 'Lodge settings' },
    ] },
    { key: 'codes', label: 'Codes', icon: 'code', tabs: [
      { href: '/admin/stock', label: 'Stock' },
      { href: '/admin/upload', label: 'Upload codes' },
      { href: '/admin/plans', label: 'Plans' },
      { href: '/admin/disable', label: 'To switch off', badge: disable },
    ] },
    { key: 'sales', label: 'Sales', icon: 'sales', tabs: [
      { href: '/admin/sales', label: 'Sales', badge: refunds },
      ...(isLordAdmin(admin) ? [{ href: '/admin/activity', label: 'Activity', badge: flags }] : []),
    ] },
    { key: 'users', label: 'Users', icon: 'user', tabs: [{ href: '/admin/users', label: 'Users' }] },
    { key: 'messages', label: 'Notices', icon: 'message', tabs: [
      { href: '/admin/notices', label: 'Notices and alerts' },
      { href: '/admin/alerts', label: 'Staff alerts' },
    ] },
    { key: 'services', label: 'Services', icon: 'tools', tabs: [
      { href: '/admin/leads', label: 'Leads', badge: newLeads },
      { href: '/admin/found-leads', label: 'Found online', badge: toCheck },
      { href: '/admin/jobs', label: 'Jobs' },
      { href: '/admin/ambassadors', label: 'Ambassadors', badge: toPay },
    ] },
    { key: 'settings', label: 'Settings', icon: 'settings', tabs: [
      ...(isLordAdmin(admin) ? [{ href: '/admin/team', label: 'Team and access' }] : []),
      { href: '/admin/login/setup', label: 'Two-step login' },
      { href: '/admin/guide', label: 'Team guide' },
    ] },
  ];
  const footer = (
    <>
      <form action={setTestMode} className="admin-mode">
        <input type="hidden" name="on" value={test ? '0' : '1'} />
        <span className={`admin-mode-dot${test ? ' test' : ''}`} />{test ? 'Test mode' : 'Real sales'}
        <button className="admin-mode-btn">{test ? 'Back to real' : 'Switch to test'}</button>
      </form>
      <div className="admin-me-links">
        <Link href="/wifi">View site ↗</Link>
        <form action={adminLogout}><button className="admin-logout">Log out</button></form>
      </div>
    </>
  );
  return (
    <div className="admin-shell">
      <AdminNav sections={sections} name={admin.full_name} role={roleLabel(admin.role)} footer={footer} />
      <section className="admin-main" id="admin-content" tabIndex={-1}>
        {test && (
          <form action={setTestMode} className="mode-bar on">
            <input type="hidden" name="on" value="0" />
            <strong>TEST MODE</strong> (only you). Test codes and payments. Guests are not affected. <button className="sm">Back to real sales</button>
          </form>
        )}
        <SectionTabs sections={sections} />
        {children}
      </section>
      <TableLabels />
    </div>
  );
}
