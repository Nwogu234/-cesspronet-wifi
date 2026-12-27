import { cookies } from 'next/headers';
import { when } from '@/lib/format';
import { JOIN_COOKIE, JOIN_TEMPLATE_SHA256, type Join } from '@/lib/router-joins';
import { addRouter, confirmRouter, removeRouter } from '../../../router-actions';

/** Add router, step by step. Lord admins only; shown while a lodge has no router on the panel or a join is going. */
export async function JoinCard({ lodgeId, join }: { lodgeId: string; join: Join | null }) {
  const hidden = <input type="hidden" name="lodge_id" value={lodgeId} />;
  const cancel = (label: string) => (
    <form action={removeRouter} style={{ display: 'inline' }}>{hidden}<button className="alt sm">{label}</button></form>
  );
  const busy = join && ['called', 'confirmed'].includes(join.status);
  return (
    <div className="card" style={{ maxWidth: 640 }}>
      {busy && <meta httpEquiv="refresh" content="10" />}
      <h2 style={{ marginTop: 0 }}>Add router</h2>

      {!join && (
        <>
          <p className="muted">New router at this lodge? Add it with one file.</p>
          <form action={addRouter}>{hidden}<button>Add router</button></form>
        </>
      )}

      {join?.status === 'waiting' && (
        <>
          <ol>
            <li>Download the file.</li>
            <li>On the new router: drag it into <b>Files</b>.</li>
            <li>Open <b>Terminal</b> and type <code>/import cesspro-join.rsc</code></li>
          </ol>
          {(await cookies()).get(JOIN_COOKIE)
            ? <p><a className="btn" href={`/admin/routers/${lodgeId}/join-file`} download>Download join file</a></p>
            : <div className="note">Download it on the device that tapped Add router, or tap Start again.</div>}
          <p className="muted">Works once, until {when(join.expires_at)}. Don’t share it.</p>
          <p className="muted" style={{ fontSize: '.8rem' }}>File check: <code>{JOIN_TEMPLATE_SHA256.slice(0, 16)}</code></p>
          {cancel('Start again')}
        </>
      )}

      {join?.status === 'called' && join.worker_step !== 'ready' && (
        <>
          <p><span className="tag warn">Joining</span> The router called in. Making its tunnel…</p>
          {cancel('Cancel')}
        </>
      )}

      {join?.status === 'called' && join.worker_step === 'ready' && (
        <>
          <p><span className="tag warn">Check it</span> Does this match the sticker on the router?</p>
          <p>Serial number {join.serial ? <b>{join.serial}</b> : <span className="tag bad">None sent. A real router always sends one: cancel.</span>}<br />Model <b>{join.board}</b>{join.routeros_version ? ` · RouterOS ${join.routeros_version}` : ''}</p>
          <form action={confirmRouter} style={{ display: 'inline' }}>{hidden}<button>Yes, it matches</button></form>{' '}
          {cancel('No, cancel')}
          <p className="muted">Confirm by {when(join.expires_at)}.</p>
        </>
      )}

      {join?.status === 'confirmed' && <p><span className="tag warn">Joining</span> Almost done. This takes about a minute.</p>}

      {join && ['failed', 'expired', 'removed'].includes(join.status) && (
        <p className="muted">Cleaning up the last try{join.error ? ` (${join.error})` : ''}. Add router comes back in a minute.</p>
      )}
    </div>
  );
}

/** For a router that joined with a join file: take it off the panel. Two taps. */
export function RemoveRouter({ lodgeId }: { lodgeId: string }) {
  return (
    <details style={{ marginTop: 16 }}>
      <summary className="btn alt">Remove router</summary>
      <div className="note warn">Takes this router off the panel and the server. Its key stops at once.</div>
      <form action={removeRouter}><input type="hidden" name="lodge_id" value={lodgeId} /><button className="danger">Yes, remove it</button></form>
    </details>
  );
}
