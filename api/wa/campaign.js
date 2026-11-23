// POST /api/wa/campaign
//   { action: 'start', name, template: { name, language, category, body }, recipients, skipped }  → { id }
//   { action: 'finish', id, accepted, failed, skipped, results[] }                                 → { ok }
// Campaign records are written by the server so the counts and costs can be trusted;
// the webhook keeps delivered / read / failed / charged up to date afterwards.
const { handler, requireStaff, db, FieldValue, httpError, rates } = require('../_lib/server');
const { estimate } = require('../../src/marketing/waCore');

module.exports = handler(['POST'], async (req, res) => {
  const me = await requireStaff(req, ['admin', 'manager']);
  const b = req.body || {};
  const fs = db();
  if (b.action === 'start') {
    if (!String(b.name || '').trim()) throw httpError(400, 'Campaign name is required');
    if (!b.template?.name) throw httpError(400, 'Choose an approved template');
    const n = Math.max(0, Math.min(100000, Number(b.recipients) || 0));
    const est = estimate(n, b.template.category || 'marketing', await rates());
    const ref = await fs.collection('marketing_campaigns').add({
      name: String(b.name).trim().slice(0, 200), channel: 'whatsapp_api',
      template_name: b.template.name, template_category: String(b.template.category || '').toLowerCase(),
      template_language: b.template.language || 'en', template_body: String(b.template.body || '').slice(0, 1100),
      template_type: String(b.template.category || '').toLowerCase(),
      recipients_count: n, skipped_count: Number(b.skipped) || 0,
      accepted: 0, delivered: 0, read: 0, failed: 0, charged_usd: 0, est_cost_usd: 0, estimate: est,
      status: 'sending', created_by: me.uid, created_by_name: me.name, created_at: FieldValue().serverTimestamp(),
    });
    return res.json({ id: ref.id, estimate: est });
  }
  if (b.action === 'finish') {
    const ref = fs.doc(`marketing_campaigns/${String(b.id || '').replace(/\//g, '')}`);
    const snap = await ref.get();
    if (!snap.exists) throw httpError(404, 'Campaign not found');
    const failed = Number(b.failed) || 0; const accepted = Number(b.accepted) || 0;
    await ref.update({
      status: accepted === 0 && failed > 0 ? 'failed' : failed > 0 ? 'partial' : 'completed',
      sent_count: accepted, failed_count: failed, skipped_count: Number(b.skipped) || snap.get('skipped_count') || 0,
      results: (Array.isArray(b.results) ? b.results : []).slice(0, 3000).map(r => ({ name: String(r.name || '').slice(0, 120), phone: String(r.phone || '').slice(0, 20), status: String(r.status || ''), error: String(r.error || '').slice(0, 200) })),
      finished_at: FieldValue().serverTimestamp(),
    });
    return res.json({ ok: true });
  }
  throw httpError(400, 'Unknown action');
});
