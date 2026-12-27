import { redirect } from 'next/navigation';

/** Old address of the team guide. It is team-only now, inside admin (signed-in team only). */
export default function OldTeamGuide() {
  redirect('/admin/guide');
}
