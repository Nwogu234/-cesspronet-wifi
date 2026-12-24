import { requireAdmin } from '@/lib/auth';
import { one, q } from '@/lib/db';
import { uploadCodes } from '../../actions';

type Report = { total: number; accepted: number; rejected: number; rejections: { row: number; code: string; reason: string }[] };
type Landed = { lodge: string; plan: string; n: number; is_test: boolean };

export default async function Upload({ searchParams }: { searchParams: Promise<{ e?: string; report?: string }> }) {
  await requireAdmin(); // auth: checked in the page itself; the layout check alone can be skipped
  const sp = await searchParams;
  const lodges = await q<{ name: string }>('select name from lodges where active order by name');
  const plans = await q<{ name: string; lodge: string }>('select p.name, l.name lodge from plans p join lodges l on l.id = p.lodge_id order by l.name, p.name');
  const rep = sp.report && /^[0-9a-f-]{36}$/.test(sp.report)
    ? await one<{ report: Report; source: string }>('select report, source from import_batches where id = $1', [sp.report]) : null;
  // Where the accepted codes went. The batch row and its codes are written in one transaction, so they share a timestamp.
  const landed = rep ? await q<Landed>(
    `select l.name lodge, p.name plan, count(*)::int n, bool_or(c.is_test) is_test
       from import_batches b
       join codes c on c.uploaded_at = b.created_at and c.uploaded_by is not distinct from b.uploaded_by
       join lodges l on l.id = c.lodge_id join plans p on p.id = c.plan_id
      where b.id = $1 group by l.name, p.name order by l.name, p.name`, [sp.report]) : [];
  const planNames = [...new Set(plans.map((p) => p.name))];
  return (
    <>
      <h1>Upload codes</h1>
      {sp.e && <div className="note bad">{sp.e}</div>}
      {rep && (
        <div className={`note ${rep.report.rejected ? 'warn' : 'ok'}`}>
          <strong>{rep.source}:</strong> {rep.report.accepted} accepted, {rep.report.rejected} rejected, out of {rep.report.total}.
          {landed.length > 0 && (
            <ul style={{ margin: '8px 0 0' }}>
              {landed.map((x) => (
                <li key={x.lodge + '/' + x.plan}><strong>{x.n}</strong> {x.is_test ? 'test ' : ''}code{x.n === 1 ? '' : 's'} added to <strong>{x.lodge}</strong>, plan <strong>{x.plan}</strong></li>
              ))}
            </ul>
          )}
          {rep.report.rejected > 0 && (
            <div className="scroll" style={{ marginTop: 8 }}><table>
              <thead><tr><th>Row</th><th>Code</th><th>Why it was rejected</th></tr></thead>
              <tbody>{rep.report.rejections.map((r) => <tr key={r.row}><td>{r.row}</td><td>{r.code}</td><td>{r.reason}</td></tr>)}</tbody>
            </table></div>
          )}
        </div>
      )}
      <form action={uploadCodes} className="card">
        <p className="muted">Only upload codes that already exist on that lodge&apos;s router. Each code can be uploaded once per lodge (every lodge has its own router, so the same code can exist at two lodges). Pick the lodge and plan yourself: a code sold at the wrong lodge will not work for the guest.</p>
        <div className="row">
          <div><label>Lodge</label><select name="lodge" required defaultValue=""><option value="" disabled>Choose a lodge</option>{lodges.map((l) => <option key={l.name}>{l.name}</option>)}</select></div>
          <div><label>Plan</label><select name="plan" required defaultValue=""><option value="" disabled>Choose a plan</option>{planNames.map((p) => <option key={p}>{p}</option>)}</select></div>
          <div><label>Batch name</label><input name="batch" required defaultValue={new Date().toISOString().slice(0, 10)} /></div>
        </div>
        <label>Paste codes, one per line</label>
        <textarea name="pasted" placeholder={'A7KP\nQ3ZM\nX9TB'} />
        <label>Or choose a CSV file</label>
        <input type="file" name="file" accept=".csv,.txt,text/csv,text/plain" />
        <p><button>Upload</button></p>
        <p className="muted">
          A CSV file can have a header row with any of: <code>code, password, lodge, plan, batch, generated_on</code>. Columns in the file win over the choices above, so one file can cover several lodges and plans. Leave password empty when it is the same as the code.
        </p>
      </form>
    </>
  );
}
