/* supply_orders в паметта — общо за supply-orders.test.js и supply-orders-transfer.test.js.
   Повтаря филтрите на PostgREST (и or= / and=), частичния уникален индекс, проверката
   „трансфер само от склад“ и колонните права за UPDATE. Непознат филтър хвърля. */
'use strict';
const UPDATABLE = ['qty', 'expected_date', 'note', 'updated_by', 'updated_at', 'arrived_at', 'arrived_by', 'closed_at', 'closed_by', 'transfer_date', 'transferred_at', 'transferred_by'];

function store(seed) {
  const db = { rows: (seed || []).map((r, n) => Object.assign({ id: 'o' + (n + 1), note: null, expected_date: null, arrived_at: null, closed_at: null, created_by: 'Полина', created_at: '2026-12-01T08:00:00Z' }, r)), seq: 100, log: [], failGet: false, failWrite: false };
  const key = r => [r.item_id, r.store_name, r.week_start, r.source_kind, String(r.source_name).toLowerCase()].join('|');
  const isOpen = r => !r.arrived_at && !r.closed_at && !r.transferred_at; /* индексът от етап 2 */
  function match(url) {
    const qs = (url.split('?')[1] || '').split('&').map(decodeURIComponent);
    const split = s => { const out = []; let d = 0, c = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(c); c = ''; } else c += ch; } out.push(c); return out; };
    const cond = (r, p) => {
      const g = p.match(/^(or|and)=?\((.*)\)$/);
      if (g) return split(g[2])[g[1] === 'or' ? 'some' : 'every'](x => cond(r, /^(or|and)\(/.test(x) ? x : x.replace('.', '=')));
      const m = p.match(/^(\w+)=(eq|gte|lte|in|is)\.(.*)$/);
      if (!m) { if (/^(select|order|limit|offset)=/.test(p)) return true; throw new Error('непознат филтър: ' + p); }
      const v = r[m[1]];
      if (m[2] !== 'is' && (v === null || v === undefined)) return false; /* NULL не минава сравнение */
      if (m[2] === 'eq') return String(v) === m[3];
      if (m[2] === 'gte') return v >= m[3];
      if (m[2] === 'lte') return v <= m[3];
      if (m[2] === 'in') return m[3].replace(/^\(|\)$/g, '').split(',').indexOf(String(v)) >= 0;
      return v === null || v === undefined;
    };
    return r => qs.every(p => !p || cond(r, p));
  }
  db.handle = function (method, url, body, headers) {
    db.log.push({ method, url: decodeURIComponent(url), body, prefer: (headers || {}).Prefer || '' });
    const res = (st, b) => ({ ok: st < 400, status: st, json: () => Promise.resolve(JSON.parse(JSON.stringify(b))), text: () => Promise.resolve(JSON.stringify(b)) });
    if (method === 'GET') return db.failGet ? res(500, { message: 'boom' }) : res(200, db.rows.filter(match(url)));
    if (db.failWrite) return res(500, { message: 'boom' });
    const min = !/return=representation/.test((headers || {}).Prefer || '');
    if (method === 'POST') {
      const add = [].concat(body).map(b => Object.assign({ id: 'o' + (++db.seq), arrived_at: null, closed_at: null, created_at: new Date().toISOString() }, b));
      const seen = db.rows.filter(isOpen).map(key);
      for (const a of add) { if (seen.indexOf(key(a)) >= 0) return res(409, { code: '23505', message: 'duplicate key' }); seen.push(key(a)); }
      db.rows = db.rows.concat(add);
      return res(201, min ? null : add);
    }
    if (method === 'PATCH') {
      const bad = Object.keys(body).filter(k => UPDATABLE.indexOf(k) < 0);
      if (bad.length) return res(403, { code: '42501', message: 'permission denied: ' + bad.join(',') });
      const hit = db.rows.filter(match(url)), after = hit.map(r => Object.assign({}, r, body));
      const keys = db.rows.filter(r => hit.indexOf(r) < 0).concat(after).filter(isOpen).map(key);
      if (new Set(keys).size !== keys.length) return res(409, { code: '23505', message: 'duplicate key' });
      if (after.some(r => r.transferred_at && r.source_kind !== 'warehouse')) return res(400, { code: '23514', message: 'check' });
      hit.forEach(r => Object.assign(r, body));
      return res(200, min ? null : hit);
    }
    return res(403, { code: '42501', message: 'permission denied' });
  };
  return db;
}

module.exports = { store, UPDATABLE };
