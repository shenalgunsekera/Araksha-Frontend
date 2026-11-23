// End-to-end tests of the WhatsApp Vercel functions (api/wa/*) with Meta's Graph
// API and Firebase replaced by fakes — no keys or network. Run: npm run test:api
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');

/* ── fake Firestore + Auth (firebase-admin) ─────────────────────────────── */
const store = new Map();
const INC = Symbol('inc');
const increment = (n) => ({ [INC]: n });
const applyUpdate = (cur, v) => {
  for (const [k, x] of Object.entries(v)) {
    const parts = k.split('.'); let o = cur;
    while (parts.length > 1) { const s = parts.shift(); o = o[s] = o[s] || {}; }
    const last = parts[0];
    o[last] = x && typeof x === 'object' && INC in x ? (Number(o[last]) || 0) + x[INC] : (x && x.__ts ? new Date().toISOString() : x);
  }
  return cur;
};
const snap = (p) => { const v = store.get(p); return { id: p.split('/').pop(), exists: v !== undefined, data: () => (v ? structuredClone(v) : undefined), get: (k) => (v || {})[k] }; };
let autoId = 0;
const ref = (p) => ({
  id: p.split('/').pop(), path: p,
  get: async () => snap(p),
  set: async (v, o) => { store.set(p, applyUpdate(o?.merge ? (store.get(p) || {}) : {}, v)); },
  update: async (v) => { if (!store.has(p)) throw new Error('NOT_FOUND'); applyUpdate(store.get(p), v); },
});
const fakeDb = {
  doc: ref,
  collection: (c) => ({ add: async (v) => { const r = ref(`${c}/auto${++autoId}`); await r.set(v); return r; } }),
  runTransaction: async (fn) => fn({ get: (r) => r.get(), set: (r, v, o) => r.set(v, o), update: (r, v) => r.update(v) }),
};
const firestoreFn = () => fakeDb;
firestoreFn.FieldValue = { increment, serverTimestamp: () => ({ __ts: true }) };
const TOKENS = { 'tok-manager': 'mgr1', 'tok-employee': 'emp1', 'tok-customer': 'cust1' };
const fakeAdmin = {
  apps: [],
  initializeApp() { this.apps.push({}); },
  credential: { cert: (x) => x },
  auth: () => ({ verifyIdToken: async (t) => { if (!TOKENS[t]) throw new Error('bad token'); return { uid: TOKENS[t], email: `${TOKENS[t]}@x.lk` }; } }),
  firestore: firestoreFn,
};
const adminId = require.resolve('firebase-admin', { paths: [path.join(__dirname, '..')] });
require.cache[adminId] = { id: adminId, filename: adminId, loaded: true, exports: fakeAdmin };

/* ── fake Meta Graph API ──────────────────────────────────────────────────── */
const graphCalls = [];
let graphReply = () => ({ status: 200, body: {} });
global.fetch = async (url, opts = {}) => {
  const body = opts.body ? JSON.parse(opts.body) : undefined;
  graphCalls.push({ url, method: opts.method || 'GET', body, auth: opts.headers?.Authorization });
  const r = graphReply(url, opts.method || 'GET', body);
  return { ok: r.status < 400, status: r.status, json: async () => r.body };
};

Object.assign(process.env, {
  FIREBASE_SERVICE_ACCOUNT: '{"project_id":"araksha-256c0"}', WHATSAPP_ACCESS_TOKEN: 'EAAG-test', WHATSAPP_PHONE_NUMBER_ID: '111', WHATSAPP_WABA_ID: '222',
  WHATSAPP_APP_SECRET: 'app-secret', WHATSAPP_VERIFY_TOKEN: 'verify-me',
});

const fn = (name) => require(`../api/wa/${name}`);
/** Call a Vercel-style handler; returns { status, body }. */
async function call(name, { method = 'POST', body, token = 'tok-manager', query, headers = {}, raw } = {}) {
  const req = raw !== undefined ? Readable.from([Buffer.from(raw)]) : {};
  Object.assign(req, { method, query: query || {}, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } });
  if (raw === undefined) req.body = body;
  let status = 200; let out; const hdr = {};
  const res = {
    headersSent: false,
    setHeader: (k, v) => { hdr[k] = v; },
    status(s) { status = s; return this; },
    json(v) { out = v; this.headersSent = true; return this; },
    send(v) { out = v; this.headersSent = true; return this; },
  };
  await fn(name)(req, res);
  return { status, body: out, headers: hdr };
}
const seed = () => {
  store.clear();
  store.set('users/mgr1', { role: 'manager', full_name: 'Mala Manager' });
  store.set('users/emp1', { role: 'employee', full_name: 'Eranga Employee' });
  store.set('users/cust1', { role: 'customer' });
  graphCalls.length = 0;
};

test('auth: staff only; employees need the Marketing module to send', async () => {
  seed();
  assert.equal((await call('status', { method: 'GET', token: null })).status, 401);
  assert.equal((await call('status', { method: 'GET', token: 'tok-bogus' })).status, 401);
  assert.equal((await call('status', { method: 'GET', token: 'tok-customer' })).status, 403);
  graphReply = () => ({ status: 200, body: { display_phone_number: '+94 11 213 1800', quality_rating: 'GREEN', messaging_limit_tier: 'TIER_250' } });
  const s = await call('status', { method: 'GET', token: 'tok-employee' });
  assert.equal(s.status, 200);
  assert.equal(s.body.connected, true);
  assert.equal(s.body.number.messaging_limit_tier, 'TIER_250');
  assert.equal(s.body.rates.marketing_usd, 0.0732);
  assert.equal((await call('send', { body: { to: '0771234567', text: 'hi' }, token: 'tok-employee' })).status, 403);
  store.set('settings/module_access', { marketing: ['employee'] });
  graphReply = () => ({ status: 200, body: { messages: [{ id: 'wamid.E1' }] } });
  assert.equal((await call('send', { body: { to: '0771234567', text: 'hi' }, token: 'tok-employee' })).status, 200);
  assert.equal((await call('send', { method: 'GET' })).status, 405);
});

test('templates: list from Meta and submit with named parameters', async () => {
  seed();
  graphReply = (url) => (url.includes('message_templates?')
    ? { status: 200, body: { data: [{ id: 'T1', name: 'araksha_birthday', status: 'APPROVED', category: 'MARKETING', language: 'en', parameter_format: 'NAMED', components: [{ type: 'BODY', text: 'Happy Birthday {{name}}!' }, { type: 'FOOTER', text: 'Reply STOP to unsubscribe' }] }] } }
    : { status: 200, body: { id: 'T2', status: 'PENDING', category: 'UTILITY' } });
  const list = await call('templates', { method: 'GET' });
  assert.equal(list.body.templates[0].body, 'Happy Birthday {{name}}!');
  assert.equal(list.body.templates[0].footer, 'Reply STOP to unsubscribe');
  assert.match(graphCalls[0].url, /\/222\/message_templates\?fields=/);
  const bad = await call('templates', { body: { name: 'x', category: 'MARKETING', body: '{{name}}' } });
  assert.equal(bad.status, 400);
  const ok = await call('templates', { body: { name: 'Renewal Reminder', category: 'UTILITY', body: 'Dear {{name}}, policy {{policy_no}} renews on {{renewal_date}}.' } });
  assert.equal(ok.status, 200);
  const sent = graphCalls.at(-1);
  assert.equal(sent.method, 'POST');
  assert.equal(sent.body.name, 'renewal_reminder');
  assert.equal(sent.body.parameter_format, 'NAMED');
  assert.equal(sent.auth, 'Bearer EAAG-test');
  assert.equal((await call('templates', { body: { name: 'y', category: 'UTILITY', body: 'Hi there' }, token: 'tok-employee' })).status, 403);
});

test('campaign: start, send (opt-outs skipped), finish; costs recorded', async () => {
  seed();
  store.set('wa_optouts/94770000000', { phone: '94770000000', resubscribed_at: null });
  const tpl = { name: 'araksha_birthday', language: 'en', category: 'MARKETING', variables: ['name'], body: 'Happy Birthday {{name}}!' };
  const start = await call('campaign', { body: { action: 'start', name: 'Birthdays', template: tpl, recipients: 2, skipped: 0 } });
  assert.equal(start.status, 200);
  assert.equal(start.body.estimate.usd, 0.1464);
  const cid = start.body.id;
  let n = 0;
  graphReply = () => ({ status: 200, body: { messages: [{ id: `wamid.C${++n}` }] } });
  const s1 = await call('send', { body: { to: '077 123 4567', template: tpl, record: { client_name: 'Nimal' }, campaign_id: cid, client_id: 'P1' } });
  assert.equal(s1.status, 200);
  const msg = graphCalls.at(-1).body;
  assert.equal(msg.to, '94771234567');
  assert.equal(msg.type, 'template');
  assert.deepEqual(msg.template.components[0].parameters, [{ type: 'text', parameter_name: 'name', text: 'Nimal' }]);
  assert.equal(graphCalls.at(-1).url, 'https://graph.facebook.com/v23.0/111/messages');
  const s2 = await call('send', { body: { to: '0770000000', template: tpl, record: {}, campaign_id: cid } });
  assert.equal(s2.status, 409);
  assert.equal(s2.body.skipped, 'opted_out');
  assert.equal(graphCalls.filter(c => c.url.endsWith('/messages')).length, 1); // nothing sent to the opted-out number
  // utility templates still go to unsubscribed customers
  const util = await call('send', { body: { to: '0770000000', template: { ...tpl, name: 'araksha_renewal_reminder', category: 'UTILITY' }, record: {} } });
  assert.equal(util.status, 200);
  const log = store.get('wa_messages/wamid.C1');
  assert.equal(log.campaign_id, cid);
  assert.equal(log.est_cost_usd, 0.0732);
  assert.equal(log.customer, 'Nimal');
  assert.equal(store.get(`marketing_campaigns/${cid}`).accepted, 1);
  // Meta rejects one
  graphReply = () => ({ status: 400, body: { error: { message: 'Recipient phone number not in allowed list', code: 131030 } } });
  const s3 = await call('send', { body: { to: '0712345678', template: tpl, record: {}, campaign_id: cid } });
  assert.equal(s3.status, 400);
  assert.match(s3.body.error, /allowed list/);
  assert.equal(store.get(`marketing_campaigns/${cid}`).failed, 1);
  const fin = await call('campaign', { body: { action: 'finish', id: cid, accepted: 1, failed: 1, skipped: 1, results: [{ name: 'Nimal', phone: '94771234567', status: 'sent' }] } });
  assert.equal(fin.status, 200);
  assert.equal(store.get(`marketing_campaigns/${cid}`).status, 'partial');
  assert.equal((await call('send', { body: { to: '123', text: 'x' } })).status, 400);
});

test('webhook: handshake, signature, delivery/read/charge once, STOP unsubscribes', async () => {
  seed();
  store.set('marketing_campaigns/C9', { accepted: 1, delivered: 0, read: 0, failed: 0, charged_usd: 0 });
  store.set('wa_messages/wamid.W1', { to: '94771234567', campaign_id: 'C9', status: 'accepted' });
  const hs = await call('webhook', { method: 'GET', token: null, query: { 'hub.mode': 'subscribe', 'hub.verify_token': 'verify-me', 'hub.challenge': '12345' } });
  assert.equal(hs.status, 200); assert.equal(hs.body, '12345');
  assert.equal((await call('webhook', { method: 'GET', token: null, query: { 'hub.mode': 'subscribe', 'hub.verify_token': 'nope', 'hub.challenge': '1' } })).status, 403);

  const post = async (payload) => {
    const raw = JSON.stringify(payload);
    const sig = `sha256=${crypto.createHmac('sha256', 'app-secret').update(raw).digest('hex')}`;
    return call('webhook', { token: null, raw, headers: { 'x-hub-signature-256': sig } });
  };
  const ev = (value) => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value }] }] });
  const pricing = { billable: true, pricing_model: 'PMP', category: 'marketing', type: 'regular' };
  assert.equal((await call('webhook', { token: null, raw: JSON.stringify(ev({})), headers: { 'x-hub-signature-256': 'sha256=bad' } })).status, 401);

  // read arrives before delivered; delivered repeats — counted once each, charged once
  assert.equal((await post(ev({ statuses: [{ id: 'wamid.W1', status: 'sent', timestamp: '1760000000', pricing }] }))).status, 200);
  await post(ev({ statuses: [{ id: 'wamid.W1', status: 'read', timestamp: '1760000060', pricing }] }));
  await post(ev({ statuses: [{ id: 'wamid.W1', status: 'delivered', timestamp: '1760000030', pricing }] }));
  await post(ev({ statuses: [{ id: 'wamid.W1', status: 'delivered', timestamp: '1760000031', pricing }] }));
  const m = store.get('wa_messages/wamid.W1');
  assert.equal(m.status, 'read');
  assert.equal(m.charged_usd, 0.0732);
  const c = store.get('marketing_campaigns/C9');
  assert.deepEqual([c.delivered, c.read, c.charged_usd], [1, 1, 0.0732]);

  // a failure with Meta's error details
  store.set('wa_messages/wamid.W2', { to: '94712345678', campaign_id: 'C9', status: 'accepted' });
  await post(ev({ statuses: [{ id: 'wamid.W2', status: 'sent', timestamp: '1760000090', pricing }] }));
  await post(ev({ statuses: [{ id: 'wamid.W2', status: 'failed', timestamp: '1760000100', errors: [{ code: 131026, title: 'Message undeliverable' }] }] }));
  assert.match(store.get('wa_messages/wamid.W2').error, /131026: Message undeliverable/);
  assert.equal(store.get('marketing_campaigns/C9').failed, 1);
  assert.equal(store.get('wa_messages/wamid.W2').charged_usd, undefined); // sent, never delivered: not charged
  assert.equal(store.get('marketing_campaigns/C9').charged_usd, 0.0732);

  // STOP reply → unsubscribed; START → resubscribed; duplicates ignored
  const stop = { from: '94771234567', id: 'wamid.IN1', timestamp: '1760000200', type: 'text', text: { body: 'STOP' } };
  await post(ev({ contacts: [{ wa_id: '94771234567', profile: { name: 'Nimal' } }], messages: [stop] }));
  assert.equal(store.get('wa_optouts/94771234567').name, 'Nimal');
  assert.equal(store.get('wa_optouts/94771234567').resubscribed_at, null);
  assert.equal(store.get('wa_inbox/wamid.IN1').action, 'unsubscribed');
  await post(ev({ messages: [{ ...stop, id: 'wamid.IN2', text: { body: 'Can you call me about my policy?' } }] }));
  assert.equal(store.get('wa_inbox/wamid.IN2').status, 'New');
  await post(ev({ messages: [{ ...stop, id: 'wamid.IN3', text: { body: 'start' } }] }));
  assert.ok(store.get('wa_optouts/94771234567').resubscribed_at);
  // the send function honours the resubscription
  graphReply = () => ({ status: 200, body: { messages: [{ id: 'wamid.R1' }] } });
  assert.equal((await call('send', { body: { to: '0771234567', template: { name: 'araksha_birthday', category: 'MARKETING', variables: [] } } })).status, 200);
});
