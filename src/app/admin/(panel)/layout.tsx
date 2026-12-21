import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { one } from '@/lib/db';
import { adminLogout } from '../actions';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const newLeads = (await one<{ n: number }>(`select count(*)::int n from service_leads where status = 'new'`).catch(() => null))?.n ?? 0;
  return (
    <>
      <div className="card adminbar">
        <strong>Admin</strong>
        <Link href="/admin">Stock</Link>
        <Link href="/admin/upload">Upload codes</Link>
        <Link href="/admin/lodges">Lodges</Link>
        <Link href="/admin/plans">Plans</Link>
        <Link href="/admin/sales">Sales</Link>
        <Link href="/admin/disable">Codes to disable</Link>
        <Link href="/admin/notices">Notices</Link>
        <Link href="/admin/customers">Customers</Link>
        <span className="sep" />
        <Link href="/admin/leads">Leads{newLeads > 0 && <span className="tag warn" style={{ marginLeft: 6 }}>{newLeads}</span>}</Link>
        <Link href="/admin/jobs">Jobs</Link>
        <span className="muted" style={{ marginLeft: 'auto' }}>{admin.full_name} ({admin.role})</span>
        <form action={adminLogout} className="inline"><button className="alt sm">Log out</button></form>
      </div>
      {children}
    </>
  );
}
