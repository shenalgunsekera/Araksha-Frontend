// Shared server code for the WhatsApp marketing functions (Vercel). Not an
// endpoint: Vercel does not deploy files under api/_lib.
//
// Environment (Vercel → Project → Settings → Environment Variables):
//   WHATSAPP_ACCESS_TOKEN     permanent System User token (whatsapp_business_messaging + _management)
//   WHATSAPP_PHONE_NUMBER_ID  the sending number's ID
//   WHATSAPP_WABA_ID          WhatsApp Business Account ID (templates)
//   WHATSAPP_APP_SECRET       Meta app secret (webhook signature)
//   WHATSAPP_VERIFY_TOKEN     any random string, also entered in Meta's webhook setup
//   FIREBASE_SERVICE_ACCOUNT  service-account JSON for araksha-256c0 (one line)
//   WHATSAPP_GRAPH_VERSION    optional, default v23.0
const admin = require('firebase-admin');

const GRAPH = () => `https://graph.facebook.com/${process.env.WHATSAPP_GRAPH_VERSION || 'v23.0'}`;
const STAFF = ['admin', 'manager', 'employee'];

function firebase() {
  if (!admin.apps.length) {
    const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!sa) throw httpError(503, 'Server is not connected to Firebase (FIREBASE_SERVICE_ACCOUNT).');
    let cred;
    try { cred = JSON.parse(sa); } catch { throw httpError(503, 'FIREBASE_SERVICE_ACCOUNT is not valid JSON.'); }
    admin.initializeApp({ credential: admin.credential.cert(cred) });
  }
  return admin;
}
const db = () => firebase().firestore();
const FieldValue = () => firebase().firestore.FieldValue;

function httpError(status, message, extra) { return Object.assign(new Error(message), { status, ...extra }); }

function waConfig() {
  const c = {
    token: process.env.WHATSAPP_ACCESS_TOKEN || '',
    phoneId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
    wabaId: process.env.WHATSAPP_WABA_ID || '',
  };
  return { ...c, ready: !!(c.token && c.phoneId), templatesReady: !!(c.token && c.wabaId) };
}

async function graph(path, { method = 'GET', body } = {}) {
  const { token } = waConfig();
  if (!token) throw httpError(503, 'WhatsApp is not connected yet (WHATSAPP_ACCESS_TOKEN).');
  const r = await fetch(`${GRAPH()}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = data.error || {};
    throw httpError(r.status >= 500 ? 502 : 400, e.error_user_msg || e.message || `WhatsApp API error (HTTP ${r.status})`, { code: e.code, subcode: e.error_subcode });
  }
  return data;
}

/** Verified staff member from the Firebase ID token; optional role list. */
async function requireStaff(req, roles = STAFF) {
  const m = String(req.headers.authorization || '').match(/^Bearer (.+)$/);
  if (!m) throw httpError(401, 'Sign-in required');
  let decoded;
  try { decoded = await firebase().auth().verifyIdToken(m[1]); } catch (e) { if (e.status) throw e; throw httpError(401, 'Your sign-in has expired — refresh the page.'); }
  const snap = await db().doc(`users/${decoded.uid}`).get();
  const role = snap.exists ? snap.get('role') : null;
  if (!STAFF.includes(role) || snap.get('disabled')) throw httpError(403, 'Not allowed');
  if (!roles.includes(role)) {
    // Employees with the Marketing module granted may run campaigns.
    const access = (await db().doc('settings/module_access').get()).data() || {};
    if (!(access.marketing || []).includes(role)) throw httpError(403, 'Only managers can do this.');
  }
  return { uid: decoded.uid, role, name: snap.get('full_name') || decoded.email || '' };
}

async function rates() {
  const { DEFAULT_RATES } = require('../../src/marketing/waCore');
  const s = await db().doc('settings/whatsapp_pricing').get().catch(() => null);
  return { ...DEFAULT_RATES, ...(s && s.exists ? s.data() : {}) };
}

/** Wrap a handler: JSON errors, method check. */
function handler(methods, fn) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!methods.includes(req.method)) { res.setHeader('Allow', methods.join(', ')); return res.status(405).json({ error: 'Method not allowed' }); }
    try { await fn(req, res); }
    catch (e) {
      if (!e.status) console.error(e);
      if (!res.headersSent) res.status(e.status || 500).json({ error: e.status ? e.message : 'Server error', ...(e.code ? { code: e.code } : {}) });
    }
  };
}

module.exports = { firebase, db, FieldValue, httpError, waConfig, graph, requireStaff, rates, handler, STAFF };
