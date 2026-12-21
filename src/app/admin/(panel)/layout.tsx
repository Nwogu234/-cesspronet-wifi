import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { adminLogout } from '../actions';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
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
        <span className="muted" style={{ marginLeft: 'auto' }}>{admin.full_name} ({admin.role})</span>
        <form action={adminLogout} className="inline"><button className="alt sm">Log out</button></form>
      </div>
      {children}
    </>
  );
}
