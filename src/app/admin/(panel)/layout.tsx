import { requireAdmin } from '@/lib/auth';
import { one } from '@/lib/db';
import { adminLogout } from '../actions';
import { AdminNav, type NavGroup } from './admin-nav';

const count = async (sql: string) => (await one<{ n: number }>(sql).catch(() => null))?.n ?? 0;

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const [newLeads, refunds, disable] = await Promise.all([
    count(`select count(*)::int n from service_leads where status = 'new'`),
    count(`select count(*)::int n from orders where status = 'refund_needed'`),
    count(`select count(*)::int n from disable_tasks where done_at is null`),
  ]);
  const groups: NavGroup[] = [
    { title: 'Overview', items: [{ href: '/admin', label: 'Dashboard' }] },
    { title: 'WiFi shop', items: [
      { href: '/admin/stock', label: 'Stock', sub: [{ href: '/admin/stock#batches', label: 'Batches' }] },
      { href: '/admin/upload', label: 'Upload codes' },
      { href: '/admin/plans', label: 'Plans' },
      { href: '/admin/lodges', label: 'Lodges and routers' },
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
  ];
  return (
    <div className="admin-shell">
      <AdminNav groups={groups} name={admin.full_name} role={admin.role === 'owner' ? 'Owner' : 'Admin'}
        logout={<form action={adminLogout}><button className="admin-logout">Log out</button></form>} />
      <section className="admin-main">{children}</section>
    </div>
  );
}
