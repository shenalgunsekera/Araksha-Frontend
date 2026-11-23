// GET  /api/wa/webhook — Meta's verification handshake (WHATSAPP_VERIFY_TOKEN)
// POST /api/wa/webhook — signed events from Meta (WHATSAPP_APP_SECRET):
//   • statuses: sent / delivered / read / failed + pricing → wa_messages and campaign counters
//   • messages: STOP → wa_optouts (no more marketing), START → resubscribe; every reply → wa_inbox
const crypto = require('crypto');
const { db, FieldValue, rates } = require('../_lib/server');
const { normalizePhone, chargeFromPricing, statusTransition, laterStatus, isStop, isStart } = require('../../src/marketing/waCore');

// Never touch req.body here: on Vercel that getter parses (and consumes) the stream.
async function rawBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(typeof c === 'string' ? Buffer.from(c) : c);
  return Buffer.concat(chunks);
}

function validSignature(raw, header, secret) {
  const want = `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;
  const got = String(header || '');
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

async function onStatus(fs, st, r8) {
  const ref = fs.doc(`wa_messages/${st.id}`);
  await fs.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const prev = snap.exists ? snap.data() : {};
    const inc = statusTransition(prev, st.status);
    const at = new Date(Number(st.timestamp || Date.now() / 1000) * 1000).toISOString();
    // Meta charges on delivery — a message that is sent but never delivered costs nothing.
    const charge = ['delivered', 'read'].includes(st.status) ? chargeFromPricing(st.pricing, r8) : null;
    const upd = {
      status: st.status === 'failed' ? 'failed' : laterStatus(prev.status, st.status), to: prev.to || st.recipient_id || '',
      ...(st.status === 'sent' && !prev.sent_at ? { sent_at: at } : {}),
      ...(inc.delivered ? { delivered_at: at } : {}), ...(inc.read ? { read_at: at } : {}),
      ...(st.status === 'failed' ? { failed_at: at, error: (st.errors || []).map(e => `${e.code}: ${e.title || e.message || ''} ${e.error_data?.details || ''}`.trim()).join('; ') } : {}),
      ...(st.pricing ? { pricing: st.pricing } : {}),
      ...(charge !== null && prev.charged_usd === undefined ? { charged_usd: charge } : {}),
      updated_at: FieldValue().serverTimestamp(),
    };
    tx.set(ref, upd, { merge: true });
    const cid = prev.campaign_id;
    if (cid) {
      const c = {};
      for (const [k, v] of Object.entries(inc)) c[k] = FieldValue().increment(v);
      if (charge !== null && prev.charged_usd === undefined && charge > 0) c.charged_usd = FieldValue().increment(charge);
      if (Object.keys(c).length) tx.set(fs.doc(`marketing_campaigns/${cid}`), c, { merge: true });
    }
  });
}

async function onMessage(fs, m, contacts) {
  const from = normalizePhone(m.from);
  const text = m.text?.body || m.button?.text || m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '';
  const name = (contacts || []).find(c => c.wa_id === m.from)?.profile?.name || '';
  const at = new Date(Number(m.timestamp || Date.now() / 1000) * 1000).toISOString();
  const inbox = fs.doc(`wa_inbox/${m.id}`);
  if ((await inbox.get()).exists) return; // Meta retries — handle each message once
  let action = '';
  if (isStop(text)) {
    await fs.doc(`wa_optouts/${from}`).set({ phone: from, name, at, via: 'reply', text: text.slice(0, 100), resubscribed_at: null }, { merge: true });
    action = 'unsubscribed';
  } else if (isStart(text)) {
    await fs.doc(`wa_optouts/${from}`).set({ resubscribed_at: at }, { merge: true });
    action = 'resubscribed';
  }
  await inbox.set({
    from, name, at, type: m.type, text: text.slice(0, 4000), context_id: m.context?.id || '',
    media_id: m.image?.id || m.document?.id || m.audio?.id || m.video?.id || '', action, status: action ? 'Handled' : 'New',
  });
}

module.exports = async (req, res) => {
  if (req.method === 'GET') {
    const q = req.query || {};
    if (q['hub.mode'] === 'subscribe' && process.env.WHATSAPP_VERIFY_TOKEN && q['hub.verify_token'] === process.env.WHATSAPP_VERIFY_TOKEN) {
      res.setHeader('Content-Type', 'text/plain');
      return res.status(200).send(String(q['hub.challenge'] || ''));
    }
    return res.status(403).send('Forbidden');
  }
  if (req.method !== 'POST') return res.status(405).send('Method not allowed');
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return res.status(503).send('Webhook not configured');
  const raw = await rawBody(req);
  if (!validSignature(raw, req.headers['x-hub-signature-256'], secret)) return res.status(401).send('Bad signature');
  let body;
  try { body = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).send('Bad JSON'); }
  try {
    const fs = db(); const r8 = await rates();
    for (const entry of body.entry || []) for (const ch of entry.changes || []) {
      const v = ch.value || {};
      for (const st of v.statuses || []) await onStatus(fs, st, r8).catch(e => console.error('status', st.id, e.message));
      for (const m of v.messages || []) await onMessage(fs, m, v.contacts).catch(e => console.error('message', m.id, e.message));
    }
  } catch (e) { console.error('webhook', e.message); }
  // Always 200 once the signature is valid — otherwise Meta keeps retrying.
  res.status(200).send('OK');
};

// Signature must be checked on the exact bytes Meta sent.
module.exports.config = { api: { bodyParser: false } };
module.exports.validSignature = validSignature;
