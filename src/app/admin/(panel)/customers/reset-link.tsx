'use client';
import { useActionState } from 'react';
import { makeResetLink, type ResetState } from '../../customers-actions';

export function ResetLink({ id }: { id: string }) {
  const [state, action, pending] = useActionState<ResetState, FormData>(makeResetLink, null);
  return (
    <div>
      <form action={action}>
        <input type="hidden" name="id" value={id} />
        <button className="alt sm" disabled={pending}>{pending ? 'Making…' : 'Make password reset link'}</button>
      </form>
      {state?.error && <div className="note bad">{state.error}</div>}
      {state?.link && (
        <div className="note" style={{ wordBreak: 'break-all' }}>
          Send this only to the customer, after you have checked it is them. It works once, for 24 hours.<br />
          <code>{state.link}</code><br />
          <a className="btn sm" style={{ marginTop: 8 }} href={state.wa} target="_blank" rel="noreferrer">Send on WhatsApp</a>
        </div>
      )}
    </div>
  );
}
