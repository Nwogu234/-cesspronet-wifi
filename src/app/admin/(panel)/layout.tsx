import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { adminLogout } from '../actions';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  return (
    <>
      <div className="card" style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
        <strong>Admin</strong>
        <Link href="/admin">Stock</Link>
        <Link href="/admin/upload">Upload codes</Link>
        <Link href="/admin/plans">Plans</Link>
        <Link href="/admin/sales">Sales</Link>
        <Link href="/admin/disable">Codes to disable</Link>
        <span className="muted" style={{ marginLeft: 'auto' }}>{admin.full_name} ({admin.role})</span>
        <form action={adminLogout} className="inline"><button className="alt" style={{ padding: '6px 10px' }}>Log out</button></form>
      </div>
      {children}
    </>
  );
}
