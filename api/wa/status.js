// GET /api/wa/status — is WhatsApp connected? Number, quality rating, daily limit, rates.
const { handler, requireStaff, waConfig, graph, rates } = require('../_lib/server');

module.exports = handler(['GET'], async (req, res) => {
  await requireStaff(req);
  const cfg = waConfig();
  const out = {
    connected: cfg.ready, templates: cfg.templatesReady,
    webhook: !!(process.env.WHATSAPP_APP_SECRET && process.env.WHATSAPP_VERIFY_TOKEN),
    missing: [
      !cfg.token && 'WHATSAPP_ACCESS_TOKEN', !cfg.phoneId && 'WHATSAPP_PHONE_NUMBER_ID', !cfg.wabaId && 'WHATSAPP_WABA_ID',
      !process.env.WHATSAPP_APP_SECRET && 'WHATSAPP_APP_SECRET', !process.env.WHATSAPP_VERIFY_TOKEN && 'WHATSAPP_VERIFY_TOKEN',
    ].filter(Boolean),
    rates: await rates(),
  };
  if (cfg.ready) {
    try {
      out.number = await graph(`${cfg.phoneId}?fields=display_phone_number,verified_name,quality_rating,messaging_limit_tier,name_status,code_verification_status,platform_type,throughput`);
    } catch (e) { out.number_error = e.message; }
  }
  res.json(out);
});
