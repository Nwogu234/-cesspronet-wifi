export type CodeRow = { code: string; password?: string; lodge?: string; plan?: string; batch?: string; generated_on?: string };

function splitLine(line: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === '\t' || ch === ';') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const ALIASES: Record<string, keyof CodeRow> = {
  code: 'code', username: 'code', user: 'code', name: 'code', voucher: 'code',
  password: 'password', pass: 'password',
  lodge: 'lodge', router: 'lodge',
  plan: 'plan', profile: 'plan',
  batch: 'batch',
  generated_on: 'generated_on', date: 'generated_on', generated: 'generated_on',
};

/**
 * Accepts either a table with a header row (code,password,lodge,plan,batch,generated_on in any order)
 * or a plain list with one code per line. Missing columns are filled from the defaults.
 */
export function parseCodes(text: string, defaults: { lodge: string; plan: string; batch: string }): CodeRow[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];
  const first = splitLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const hasHeader = first.some((h) => ALIASES[h] === 'code');
  const cols: (keyof CodeRow | null)[] = hasHeader ? first.map((h) => ALIASES[h] ?? null) : ['code', 'password'];
  const rows: CodeRow[] = [];
  for (const line of hasHeader ? lines.slice(1) : lines) {
    const cells = splitLine(line);
    const row: CodeRow = { code: '' };
    cols.forEach((c, i) => { if (c && cells[i]) row[c] = cells[i]; });
    row.lodge ||= defaults.lodge;
    row.plan ||= defaults.plan;
    row.batch ||= defaults.batch;
    if (row.password === row.code) delete row.password;
    rows.push(row);
  }
  return rows;
}
