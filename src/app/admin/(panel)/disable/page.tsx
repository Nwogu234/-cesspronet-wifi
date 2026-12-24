import { requireAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { when } from '@/lib/format';
import { modeSql, testMode } from '@/lib/mode';
import { markDisabled } from '../../actions';

export default async function Disable() {
  await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const T = modeSql(await testMode());
  const tasks = await q<{ id: string; code: string; lodge: string; plan: string; reason: string; created_at: Date; done_at: Date | null }>(
    `select t.id, c.code, l.name lodge, p.name plan, t.reason, t.created_at, t.done_at
       from disable_tasks t join codes c on c.id = t.code_id join lodges l on l.id = c.lodge_id join plans p on p.id = c.plan_id
      where c.is_test = ${T}
      order by t.done_at is not null, t.created_at desc limit 200`);
  return (
    <>
      <h1>Codes to disable on the router</h1>
      <div className="note warn">This site cannot switch a code off on the router yet. Each code below must be disabled or removed by hand in the router&apos;s User Manager, then ticked here.</div>
      <div className="scroll"><table>
        <thead><tr><th>Lodge</th><th>Code</th><th>Plan</th><th>Why</th><th>Added</th><th></th></tr></thead>
        <tbody>
          {tasks.map((t) => (
            <tr key={t.id}>
              <td>{t.lodge}</td><td><strong>{t.code}</strong></td><td>{t.plan}</td><td>{t.reason}</td><td>{when(t.created_at)}</td>
              <td>{t.done_at ? <span className="tag ok">Done {when(t.done_at)}</span> : (
                <form action={markDisabled} className="inline"><input type="hidden" name="task_id" value={t.id} />
                  <button className="sm">Disabled on router</button></form>
              )}</td>
            </tr>
          ))}
          {tasks.length === 0 && <tr><td colSpan={6}>Nothing to disable.</td></tr>}
        </tbody>
      </table></div>
    </>
  );
}
