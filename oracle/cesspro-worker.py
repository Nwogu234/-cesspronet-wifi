#!/usr/bin/env python3
"""Cesspro tunnel worker. Runs on the free Oracle server as the systemd service cesspro-worker.

Every few seconds it asks the website (outbound HTTPS only, no open port here) whether anything is waiting.
When there is, and every 30 minutes anyway, it reads each lodge router over its WireGuard tunnel with the
RouterOS REST API, sends the report to the website *as that router* (same endpoint and key the router's own
check-in uses), runs the commands the website hands back, and reports the results.

Rules:
- Standard library only, so there is nothing to install or update but Python itself.
- Secrets come from one root-only JSON file that systemd hands over (LoadCredential); never from the command
  line, the environment or this file. See oracle/README.md for its shape.
- Each router's self-signed API certificate is pinned: TLS verification stays on, against that exact certificate,
  and its SHA-256 fingerprint must match too.
- Payload values from the website are only ever sent as JSON values to the router, never run as script.
- Logs go to the journal and say which router and what failed, never a key, password or WiFi code.
"""
import base64
import hashlib
import http.client
import json
import os
import re
import signal
import subprocess
import ssl
import sys
import time
import urllib.parse
import urllib.request

POLL_SECONDS = 12
REPORT_EVERY = 30 * 60
TIMEOUT = 20
NAME = re.compile(r'^[A-Za-z0-9_-]{1,64}$')
PROFILE = re.compile(r'^[A-Za-z0-9 _.-]{1,64}$')
# service_set: the only services, actions and address ranges the worker will ever set (design section 3).
SERVICES = ('telnet', 'ftp', 'api', 'www', 'www-ssl', 'api-ssl', 'winbox', 'ssh')
TUNNEL_RANGE = '10.77.0.0/24'
CIDR = re.compile(r'^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}/(3[0-2]|[12]?\d)$')
# Weekly backups (design 4b): the router pushes its encrypted .backup into its own drop box over SFTP; we encrypt it
# again with age at once, delete the plain file and keep the last 8. The website only gets name, size and checksum.
SLUG = re.compile(r'^[a-z0-9-]{1,40}$')
AGE_RECIPIENT = re.compile(r'^age1[0-9a-z]{58}$')
DROP = '/var/lib/cesspro/drop'
BACKUPS = '/var/lib/cesspro/backups'
STATE = '/var/lib/cesspro/state/backups.json'
BACKUP_EVERY = 7 * 86400
BACKUP_RETRY = 6 * 3600
BACKUP_MAX_BYTES = 50 * 1024 * 1024
KEEP_BACKUPS = 8
UUID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')

running = True



RID = re.compile(r'^\*[0-9A-Fa-f]{1,16}$')


def rid(v):
    # RouterOS REST wants the item id as it is (*1A). Percent-encoding the * (%2A) gets
    # "400 missing or invalid resource identifier". Only a real id passes, so nothing else
    # can reach the path.
    v = str(v)
    if not RID.fullmatch(v):
        raise RuntimeError('router gave an unexpected item id')
    return v

def log(msg):
    print(msg, flush=True)


def stop(*_):
    global running
    running = False


def load_config():
    folder = os.environ.get('CREDENTIALS_DIRECTORY')
    if not folder:
        sys.exit('no CREDENTIALS_DIRECTORY: run me from systemd with LoadCredential=worker.json')
    with open(os.path.join(folder, 'worker.json'), encoding='utf-8') as f:
        cfg = json.load(f)
    site = cfg['site'].rstrip('/')
    if not site.startswith('https://'):
        sys.exit('site must be https')
    if not re.match(r'^crw_[A-Za-z0-9_-]{20,100}$', cfg['worker_token']):
        sys.exit('worker_token looks wrong')
    routers = []
    for r in cfg['routers']:
        if not re.match(r'^cra_[A-Za-z0-9_-]{20,100}$', r['router_token']):
            sys.exit(f"router_token for {r['name']} looks wrong")
        if not re.match(r'^[0-9a-f]{64}$', r['cert_sha256'].replace(':', '').lower()):
            sys.exit(f"cert_sha256 for {r['name']} looks wrong")
        routers.append(Router(r))
    age_to = cfg.get('backup_age_recipient')
    if any(r.slug for r in routers) and not AGE_RECIPIENT.match(str(age_to or '')):
        sys.exit('backup_age_recipient (age1...) is needed when any router has a slug')
    return site, cfg['worker_token'], routers, age_to


# ------------------------------------------------------------------ website

WORKER_TOKEN = ''  # set in main(); sent with router reports so the site may hand over worker-only commands
AGE_TO = None      # age public key the backups are encrypted to; the private key is kept offline


def site_call(site, token, method, path, body=None, extra=None):
    data = None if body is None else json.dumps(body).encode()
    headers = {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json', 'User-Agent': 'cesspro-worker/1'}
    if path == '/api/router/report' and WORKER_TOKEN:
        headers['X-Cesspro-Worker'] = 'Bearer ' + WORKER_TOKEN
    headers.update(extra or {})
    req = urllib.request.Request(site + path, data=data, method=method, headers=headers)
    # Default context: the site's certificate is checked against the system CA store.
    with urllib.request.urlopen(req, timeout=TIMEOUT, context=ssl.create_default_context()) as res:
        raw = res.read(5_000_000)
        return raw.decode() if res.headers.get_content_type() == 'text/plain' else json.loads(raw or b'null')


# ------------------------------------------------------------------ router

def seconds(v):
    """RouterOS durations such as 1w2d03:04:05, 5m10s or 45s, to whole seconds."""
    if v is None or v == '':
        return None
    s = str(v)
    if s.isdigit():
        return int(s)
    total = 0
    clock = re.search(r'(\d+):(\d+):(\d+)$', s)
    if clock:
        total += int(clock[1]) * 3600 + int(clock[2]) * 60 + int(clock[3])
        s = s[:clock.start()]
    for n, unit in re.findall(r'(\d+)([wdhms])', s):
        total += int(n) * {'w': 604800, 'd': 86400, 'h': 3600, 'm': 60, 's': 1}[unit]
    return total


class Router:
    def __init__(self, c):
        self.name = c['name']
        self.address = c['address']
        self.port = int(c.get('port', 8443))
        self.user = c['api_user']
        self.password = c['api_password']
        self.token = c['router_token']
        # Lodge short name for backups (optional; no slug = no backups for this router).
        self.slug = c.get('slug') if SLUG.match(str(c.get('slug', ''))) else None
        # This router's MKController address range, for service_set range "mkc" (optional).
        self.mkc_range = c.get('mkc_range') if CIDR.match(str(c.get('mkc_range', ''))) else None
        self.pin = c['cert_sha256'].replace(':', '').lower()
        ctx = ssl.create_default_context(cadata=c['cert_pem'])
        ctx.check_hostname = False  # the router is reached by its tunnel address; the pin below names it exactly
        ctx.verify_flags |= ssl.VERIFY_X509_PARTIAL_CHAIN
        ctx.verify_mode = ssl.CERT_REQUIRED
        self.ctx = ctx
        self.auth = 'Basic ' + base64.b64encode(f'{self.user}:{self.password}'.encode()).decode()

    def rest(self, method, path, body=None, timeout=TIMEOUT):
        conn = http.client.HTTPSConnection(self.address, self.port, timeout=timeout, context=self.ctx)
        try:
            conn.connect()
            der = conn.sock.getpeercert(binary_form=True)
            if hashlib.sha256(der).hexdigest() != self.pin:
                raise RuntimeError('certificate fingerprint does not match the pinned one')
            data = None if body is None else json.dumps(body)
            conn.request(method, '/rest' + path, body=data, headers={
                'Authorization': self.auth, 'Content-Type': 'application/json'})
            res = conn.getresponse()
            raw = res.read(20_000_000)
            if res.status >= 400:
                try:
                    detail = json.loads(raw).get('detail') or json.loads(raw).get('message')
                except Exception:
                    detail = None
                raise RuntimeError(f'router said {res.status}' + (f': {detail}' if detail else ''))
            return json.loads(raw) if raw else None
        finally:
            conn.close()

    def find(self, path, **where):
        q = urllib.parse.urlencode(where)
        return self.rest('GET', f'{path}?{q}')

    # ---- report, in the same shape the router's own check-in sends
    def report(self):
        res = self.rest('GET', '/system/resource')
        ident = self.rest('GET', '/system/identity')
        clock = self.rest('GET', '/system/clock')
        sessions = [{
            'user': a.get('user'), 'mac': a.get('mac-address'), 'address': a.get('address'),
            'uptime': seconds(a.get('uptime')), 'bytes_in': a.get('bytes-in'), 'bytes_out': a.get('bytes-out'),
        } for a in self.rest('GET', '/ip/hotspot/active')]
        users = [{
            'name': u.get('name'), 'id': u.get('.id'), 'profile': u.get('profile'), 'comment': u.get('comment', ''),
            'disabled': u.get('disabled'), 'bytes_in': u.get('bytes-in'), 'bytes_out': u.get('bytes-out'),
            'limit_bytes_total': u.get('limit-bytes-total'), 'uptime': seconds(u.get('uptime')),
        } for u in self.rest('GET', '/ip/hotspot/user') if u.get('default') != 'true']
        return {
            'identity': ident.get('name'), 'version': res.get('version'), 'board': res.get('board-name'),
            'uptime': seconds(res.get('uptime')), 'cpu': res.get('cpu-load'),
            'clock': f"{clock.get('date')} {clock.get('time')}", 'sessions': sessions, 'users': users,
        }

    # ---- commands; every value is checked before it goes anywhere
    def user_id(self, name):
        if not NAME.match(str(name)):
            raise RuntimeError('bad code name')
        found = self.find('/ip/hotspot/user', name=name)
        if not found:
            raise RuntimeError('no such code on this router')
        return found[0]['.id']

    def kick(self, name):
        for a in self.find('/ip/hotspot/active', user=name):
            self.rest('DELETE', '/ip/hotspot/active/' + rid(a['.id']))

    def run(self, kind, p):
        if kind == 'disable_user':
            self.rest('PATCH', '/ip/hotspot/user/' + rid(self.user_id(p.get('name'))), {'disabled': 'true'})
            self.kick(p['name'])
        elif kind == 'enable_user':
            self.rest('PATCH', '/ip/hotspot/user/' + rid(self.user_id(p.get('name'))), {'disabled': 'false'})
        elif kind == 'kick':
            self.user_id(p.get('name'))
            self.kick(p['name'])
        elif kind == 'top_up':
            uid = self.user_id(p.get('name'))
            mb = int(p.get('add_mb') or 0)
            if int(p.get('add_minutes') or 0) > 0:
                raise RuntimeError('time top-up needs the cesspro-extend script (Muse); nothing was changed')
            if not 0 < mb <= 100000:
                raise RuntimeError('nothing to add')
            u = self.rest('GET', '/ip/hotspot/user/' + rid(uid))
            lim = int(u.get('limit-bytes-total') or 0)
            if lim <= 0:
                raise RuntimeError('this code has no data limit to top up')
            self.rest('PATCH', '/ip/hotspot/user/' + rid(uid), {'limit-bytes-total': str(lim + mb * 1048576)})
        elif kind == 'create_users':
            names, profile, comment = p.get('names') or [], str(p.get('profile', '')), str(p.get('comment', ''))
            if not PROFILE.match(profile) or not re.match(r'^[A-Za-z0-9:;_ .-]{0,200}$', comment):
                raise RuntimeError('bad profile or comment')
            if not names or len(names) > 200 or not all(NAME.match(str(n)) for n in names):
                raise RuntimeError('bad code list')
            for n in names:
                if self.find('/ip/hotspot/user', name=n):
                    raise RuntimeError(f'code already on router: {n} (nothing was added)')
            for n in names:
                self.rest('PUT', '/ip/hotspot/user', {'name': n, 'profile': profile, 'comment': comment})
        elif kind == 'service_set':
            self.service_set(str(p.get('service', '')), str(p.get('action', '')), str(p.get('range', '')))
        else:
            raise RuntimeError('unknown command')

    def service_set(self, service, action, rng):
        # Only fixed values; nothing typed by anyone reaches the router.
        if service not in SERVICES or action not in ('disable', 'restrict'):
            raise RuntimeError('service or action not allowed')
        # www-ssl carries this worker's own connection: it may only ever be limited to the tunnel.
        if service == 'www-ssl' and not (action == 'restrict' and rng == 'tunnel'):
            raise RuntimeError('www-ssl can only be limited to the tunnel')
        found = self.find('/ip/service', name=service)
        if not found:
            raise RuntimeError('no such service on this router')
        sid = rid(found[0]['.id'])
        if action == 'disable':
            self.rest('PATCH', '/ip/service/' + sid, {'disabled': 'true'})
            return
        address = TUNNEL_RANGE if rng == 'tunnel' else self.mkc_range if rng == 'mkc' else None
        if not address:
            raise RuntimeError('no such address range for this router')
        # RouterOS 7.24+ renamed /ip service "address" to "available-from"; use whichever this router has.
        field = 'available-from' if 'available-from' in found[0] else 'address'
        self.rest('PATCH', '/ip/service/' + sid, {field: address})

    # ---- the fail-safe check-in's key (routeros/cesspro-agent.rsc reads it from the script cesspro-key)
    def push_key(self):
        """Write this worker's router key into the router's cesspro-key script when it differs.

        Only ever the one script named exactly cesspro-key, only when its policy is exactly "read" and it does not
        skip permission checks, and only its source. It is never created, run or scheduled from here. The router
        writes to flash only when the key really changed. Returns 'same', 'pushed' or 'missing'."""
        found = self.find('/system/script', name='cesspro-key')
        if len(found) != 1:
            return 'missing'
        s = found[0]
        if s.get('name') != 'cesspro-key' or s.get('policy') != 'read' or s.get('dont-require-permissions') != 'false':
            raise RuntimeError('cesspro-key script is not policy=read with permission checks on; not touched')
        if s.get('source') == self.token:
            return 'same'
        sid = rid(s['.id'])
        self.rest('PATCH', '/system/script/' + sid, {'source': self.token})
        if self.rest('GET', '/system/script/' + sid).get('source') != self.token:
            raise RuntimeError('cesspro-key read-back does not match')
        return 'pushed'


# ------------------------------------------------------------------ loop

def load_state():
    try:
        with open(STATE, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save_state(st):
    tmp = STATE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(st, f)
    os.replace(tmp, STATE)


def clear_incoming(inbox):
    for f in os.listdir(inbox):
        try:
            os.remove(os.path.join(inbox, f))
        except OSError:
            pass


def backup_once(site, router):
    """One backup: start the router's cesspro-backup script, take its file out of the drop box, encrypt, keep 8, report."""
    if not router.slug or not AGE_TO:
        raise RuntimeError('backups are not set up for this router on the server')
    inbox = os.path.join(DROP, router.slug, 'incoming')
    keep = os.path.join(BACKUPS, router.slug)
    name_re = re.compile(r'^cp-' + re.escape(router.slug) + r'-\d{4}-\d{2}-\d{2}-\d{4}\.backup$')
    report = lambda body: site_call(site, WORKER_TOKEN, 'POST', '/api/worker/backup', body, {'X-Cesspro-Router': 'Bearer ' + router.token})
    try:
        clear_incoming(inbox)  # nothing from an earlier try may ride along
        found = router.find('/system/script', name='cesspro-backup')
        if not found:
            raise RuntimeError('the cesspro-backup script is not on this router')
        router.rest('POST', '/system/script/run', {'.id': found[0]['.id']}, timeout=180)
        files, size = [], -1
        for _ in range(60):  # up to 2 minutes for the upload to land and stop growing
            files = os.listdir(inbox)
            if len(files) == 1 and name_re.match(files[0]):
                now = os.path.getsize(os.path.join(inbox, files[0]))
                if now == size and now > 0:
                    break
                size = now
            time.sleep(2)
        else:
            raise RuntimeError('no backup file arrived from the router')
        if len(files) != 1 or not name_re.match(files[0]):
            raise RuntimeError('unexpected file in the drop box')
        plain = os.path.join(inbox, files[0])
        if os.path.getsize(plain) > BACKUP_MAX_BYTES:
            raise RuntimeError('backup file too big')
        out = os.path.join(keep, files[0] + '.age')
        subprocess.run(['/usr/bin/age', '-r', AGE_TO, '-o', out + '.tmp', plain], check=True, timeout=120,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.replace(out + '.tmp', out)
        os.chmod(out, 0o600)
    except Exception as e:
        clear_incoming(inbox)
        msg = str(e)[:200]
        try:
            report({'ok': False, 'error': msg})
        except Exception:
            pass
        raise RuntimeError(msg) from None
    clear_incoming(inbox)  # the plain file is gone as soon as the encrypted copy exists
    olds = sorted(f for f in os.listdir(keep) if f.endswith('.age'))
    for f in olds[:-KEEP_BACKUPS]:
        os.remove(os.path.join(keep, f))
    with open(out, 'rb') as f:
        digest = hashlib.sha256(f.read()).hexdigest()
    report({'ok': True, 'name': os.path.basename(out), 'bytes': os.path.getsize(out), 'sha256': digest})
    return 'backup saved'


def weekly_backups(site, routers):
    st = load_state()
    changed = False
    for r in routers:
        if not r.slug:
            continue
        s = st.get(r.slug, {})
        last_ok, last_try = s.get('ok', 0), s.get('try', 0)
        if time.time() - last_ok < BACKUP_EVERY or time.time() - last_try < BACKUP_RETRY:
            continue
        s['try'] = time.time()
        try:
            backup_once(site, r)
            s['ok'] = time.time()
            log(f'{r.name}: weekly backup saved')
        except Exception as e:
            log(f'{r.name}: weekly backup failed: {str(e)[:120]}')
        st[r.slug] = s
        changed = True
    if changed:
        save_state(st)


def serve(site, router, done):
    """Report one router, run what comes back, report again if anything ran."""
    reply = site_call(site, router.token, 'POST', '/api/router/report', router.report())
    ran = 0
    for c in (reply or {}).get('commands') or []:
        cid = str(c.get('id', ''))
        if not UUID.match(cid):
            continue
        if cid in done:
            ok, msg = True, 'already run'
        else:
            try:
                if str(c.get('kind')) == 'backup_pull':
                    msg = backup_once(site, router)
                else:
                    router.run(str(c.get('kind')), c.get('payload') or {})
                    msg = 'done'
                ok = True
            except Exception as e:  # the reason goes back to the panel; never a secret in it
                ok, msg = False, str(e)[:200]
            done[cid] = time.time()
            ran += 1
        site_call(site, router.token, 'POST', '/api/router/commands', {'id': cid, 'ok': ok, 'result': msg})
    if ran:
        site_call(site, router.token, 'POST', '/api/router/report', router.report())
    log(f'{router.name}: reported, {ran} command(s) run')
    # Only after the site accepted this key, so a wrong or old key is never pushed onto the router.
    try:
        k = router.push_key()
        if k == 'pushed':
            log(f'{router.name}: key pushed')
        elif k == 'missing':
            log(f'{router.name}: no cesspro-key script yet (install routeros/cesspro-agent.rsc)')
    except Exception as e:
        # The reason is our own message or the router's error text; the key is never part of either. Redact anyway.
        reason = str(e).replace(router.token, '[key]').replace(router.password, '[pw]')[:160]
        log(f'{router.name}: key push failed: {reason}')


def main():
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    global WORKER_TOKEN
    global AGE_TO
    site, wtoken, routers, AGE_TO = load_config()
    WORKER_TOKEN = wtoken
    log(f'cesspro-worker started for {len(routers)} router(s)')
    done = {}  # command ids already run, so a command offered twice never runs twice
    last_full = 0.0
    while running:
        try:
            flag = site_call(site, wtoken, 'GET', '/api/worker/poll')
        except Exception as e:
            log(f'site poll failed: {type(e).__name__}')
            flag = '-'
        due = time.time() - last_full >= REPORT_EVERY
        if flag in ('c', 'r') or due:
            for r in routers:
                try:
                    serve(site, r, done)
                except Exception as e:
                    log(f'{r.name}: {type(e).__name__}: {str(e)[:120]}')
            if due:
                last_full = time.time()
        if AGE_TO:
            try:
                weekly_backups(site, routers)
            except Exception as e:
                log(f'backups: {type(e).__name__}: {str(e)[:120]}')
        for k in [k for k, t in done.items() if time.time() - t > 86400]:
            del done[k]
        for _ in range(POLL_SECONDS):
            if not running:
                break
            time.sleep(1)
    log('cesspro-worker stopped')


if __name__ == '__main__':
    main()
