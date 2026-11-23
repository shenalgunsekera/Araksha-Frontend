// POST /api/wa/send — send one WhatsApp message.
//   Template (works any time):  { to, template: { name, language, category, variables[] }, record, campaign_id?, client_id? }
//   Plain text (only within 24 h of the customer's last message, or a test):  { to, text }
// Customers who replied STOP are never sent marketing. Every message is logged in
// wa_messages/{wamid}; the webhook later adds delivered / read / failed and the charge.
const { handler, requireStaff, waConfig, graph, db, FieldValue, httpError, rates } = require('../_lib/server');
const { normalizePhone, templateParams, rateFor } = require('../../src/marketing/waCore');

module.exports = handler(['POST'], async (req, res) => {
  const me = await requireStaff(req, ['admin', 'manager']);
  const cfg = waConfig();
  if (!cfg.ready) throw httpError(503, 'WhatsApp is not connected yet — add the Meta keys in Vercel (see the setup guide).');
  const b = req.body || {};
  const to = normalizePhone(b.to);
  if (!to) throw httpError(400, 'Invalid mobile number');
  const fs = db();
  const category = String(b.template?.category || (b.text ? 'service' : 'marketing')).toLowerCase();
  if (category === 'marketing') {
    const opt = await fs.doc(`wa_optouts/${to}`).get();
    if (opt.exists && !opt.get('resubscribed_at')) return res.status(409).json({ error: 'Customer has unsubscribed (replied STOP)', skipped: 'opted_out' });
  }
  let message;
  if (b.template) {
    const t = b.template;
    if (!/^[a-z0-9_]{1,512}$/.test(String(t.name || ''))) throw httpError(400, 'Invalid template name');
    const params = templateParams(Array.isArray(t.variables) ? t.variables : [], b.record || {}, b.overrides || {});
    message = { type: 'template', template: { name: t.name, language: { code: t.language || 'en' }, ...(params.length ? { components: [{ type: 'body', parameters: params }] } : {}) } };
  } else if (typeof b.text === 'string' && b.text.trim()) {
    if (b.text.length > 4096) throw httpError(400, 'Message too long');
    message = { type: 'text', text: { body: b.text, preview_url: false } };
  } else throw httpError(400, 'Send a template or text');

  const campaignRef = b.campaign_id ? fs.doc(`marketing_campaigns/${String(b.campaign_id).replace(/\//g, '')}`) : null;
  const r8 = await rates();
  let wamid = '';
  try {
    const r = await graph(`${cfg.phoneId}/messages`, { method: 'POST', body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, ...message } });
    wamid = r.messages?.[0]?.id || '';
  } catch (e) {
    if (campaignRef) await campaignRef.update({ failed: FieldValue().increment(1), [`errors.${String(e.code || 'other')}`]: e.message }).catch(() => {});
    throw e;
  }
  const log = {
    wamid, to, kind: message.type, template: b.template?.name || '', category,
    campaign_id: b.campaign_id || '', client_id: b.client_id || '', customer: b.record?.client_name || '',
    status: 'accepted', est_cost_usd: message.type === 'template' ? rateFor(category, r8) : 0,
    sent_by: me.uid, sent_by_name: me.name, at: FieldValue().serverTimestamp(),
  };
  await fs.doc(`wa_messages/${wamid}`).set(log, { merge: true });
  if (campaignRef) await campaignRef.update({ accepted: FieldValue().increment(1), est_cost_usd: FieldValue().increment(log.est_cost_usd) }).catch(() => {});
  res.json({ success: true, message_id: wamid, to });
});
