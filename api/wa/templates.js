// GET  /api/wa/templates — templates in the WhatsApp Business Account (status from Meta)
// POST /api/wa/templates — submit a new template to Meta for approval (managers)
const { handler, requireStaff, waConfig, graph, db, FieldValue } = require('../_lib/server');
const { buildTemplatePayload } = require('../../src/marketing/waCore');

module.exports = handler(['GET', 'POST'], async (req, res) => {
  const cfg = waConfig();
  if (req.method === 'GET') {
    await requireStaff(req);
    if (!cfg.templatesReady) return res.json({ connected: false, templates: [] });
    const list = [];
    let path = `${cfg.wabaId}/message_templates?fields=id,name,status,category,language,components,parameter_format,rejected_reason,quality_score&limit=100`;
    for (let page = 0; path && page < 10; page++) {
      const r = await graph(path);
      list.push(...(r.data || []));
      path = r.paging?.next ? r.paging.next.replace(/^https:\/\/graph\.facebook\.com\/v[0-9.]+\//, '') : '';
    }
    return res.json({ connected: true, templates: list.map(t => ({
      id: t.id, name: t.name, status: t.status, category: t.category, language: t.language,
      parameter_format: t.parameter_format || 'POSITIONAL', rejected_reason: t.rejected_reason || '',
      quality: t.quality_score?.score || '',
      header: (t.components || []).find(c => c.type === 'HEADER')?.text || '',
      body: (t.components || []).find(c => c.type === 'BODY')?.text || '',
      footer: (t.components || []).find(c => c.type === 'FOOTER')?.text || '',
      header_format: (t.components || []).find(c => c.type === 'HEADER')?.format || '',
      buttons: ((t.components || []).find(c => c.type === 'BUTTONS')?.buttons || []).map(b => ({ type: b.type, text: b.text })),
    })) });
  }
  const me = await requireStaff(req, ['admin', 'manager']);
  if (!cfg.templatesReady) return res.status(503).json({ error: 'WhatsApp templates are not connected yet (WHATSAPP_WABA_ID / token).' });
  const { payload, errors, variables } = buildTemplatePayload(req.body || {});
  if (errors) return res.status(400).json({ error: errors.join(' ') });
  const r = await graph(`${cfg.wabaId}/message_templates`, { method: 'POST', body: payload });
  await db().collection('wa_template_log').add({
    template_id: r.id, name: payload.name, category: payload.category, status: r.status || 'PENDING', variables,
    body: req.body.body, submitted_by: me.uid, submitted_by_name: me.name, at: FieldValue().serverTimestamp(),
  }).catch(() => {});
  res.json({ id: r.id, status: r.status || 'PENDING', category: r.category || payload.category, name: payload.name });
});
