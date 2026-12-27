import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth';

/** Old address: Customers is now Users. */
export default async function Customers({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const s = ((await searchParams).s ?? '').trim().slice(0, 80);
  redirect(s ? `/admin/users?s=${encodeURIComponent(s)}` : '/admin/users');
}
