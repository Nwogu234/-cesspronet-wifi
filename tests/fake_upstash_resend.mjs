// Local stand-ins for Upstash Redis (REST, the few commands the site uses) and Resend (POST /emails), for e2e tests.
// Run: node tests/fake_upstash_resend.mjs 3999. Then UPSTASH_REDIS_REST_URL=http://localhost:3999/redis,
// UPSTASH_REDIS_REST_TOKEN=x, RESEND_API_URL=http://localhost:3999/emails. GET /sent lists emails, GET /reset clears.
import http from 'node:http';
const kv = new Map(), exp = new Map(), hashes = new Map();
let sent = [];
const alive = (k) => { if (exp.has(k) && exp.get(k) < Date.now()) { kv.delete(k); exp.delete(k); } return kv.has(k); };
function run([cmd, ...a]) {
  switch (String(cmd).toUpperCase()) {
    case 'GET': return alive(a[0]) ? kv.get(a[0]) : null;
    case 'GETDEL': { const v = alive(a[0]) ? kv.get(a[0]) : null; kv.delete(a[0]); return v; }
    case 'DEL': return kv.delete(a[0]) || hashes.delete(a[0]) ? 1 : 0;
    case 'SET': {
      const [k, v, ...o] = a; const up = o.map((x) => String(x).toUpperCase());
      if (up.includes('NX') && alive(k)) return null;
      kv.set(k, String(v)); const i = up.indexOf('EX'); if (i >= 0) exp.set(k, Date.now() + Number(o[i + 1]) * 1000); else exp.delete(k);
      return 'OK';
    }
    case 'HSET': { const h = hashes.get(a[0]) ?? new Map(); hashes.set(a[0], h); let n = 0; for (let i = 1; i + 1 < a.length; i += 2) { if (!h.has(a[i])) n++; h.set(String(a[i]), String(a[i + 1])); } return n; }
    case 'HGETALL': return [...(hashes.get(a[0]) ?? new Map())].flat();
    default: return null;
  }
}
http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const json = (v) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(v)); };
    if (req.url === '/redis') return json({ result: run(JSON.parse(b)) });
    if (req.url === '/emails') { sent.push(JSON.parse(b)); return json({ id: 'fake' + sent.length }); }
    if (req.url === '/sent') return json(sent);
    if (req.url === '/reset') { sent = []; return json({ ok: true }); }
    if (req.url?.startsWith('/hset/')) { const [, , k, f, v] = req.url.split('/'); run(['HSET', k, f, v]); return json({ ok: true }); }
    if (req.url?.startsWith('/del/')) { const k = req.url.split('/')[2]; kv.delete(k); return json({ ok: true }); }
    res.statusCode = 404; res.end();
  });
}).listen(Number(process.argv[2] || 3999));
