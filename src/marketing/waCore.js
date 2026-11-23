// Pure helpers shared by the Marketing page and the WhatsApp server functions
// (api/wa/*). An ES module (see ./package.json); the CommonJS functions load it
// with require(), which Node 22 supports. Unit-tested in
// waCore.test.js.

/** Meta per-message list rates for Sri Lanka (+94), USD, effective 1 Oct 2026.
 *  Editable at settings/whatsapp_pricing; these are the defaults. */
const DEFAULT_RATES = {
  marketing_usd: 0.0732,
  utility_usd: 0.002,
  authentication_usd: 0.002,
  service_usd: 0.002, // after 1,000 free service messages per number per month
  usd_lkr: 335, // CBSL buying ~331 / selling ~341 (2026); editable
  effective: '2026-10-01',
};

/** Sri Lankan and international numbers → WhatsApp digits (no +). '' when invalid. */
function normalizePhone(raw, defaultCc = '94') {
  let d = String(raw || '').replace(/[^0-9+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0') && d.length === 10) d = defaultCc + d.slice(1); // 07X XXX XXXX
  else if (d.length === 9 && d.startsWith('7')) d = defaultCc + d;          // 7X XXX XXXX
  d = d.replace(/[^0-9]/g, '');
  if (d.length < 10 || d.length > 15) return '';
  return d;
}

/** Variables a template may use, filled from a policy (clients) record. */
const VARIABLES = {
  name: { label: 'Customer name', example: 'Nimal Perera', from: c => c.client_name || c.name || 'Valued Customer' },
  policy_no: { label: 'Policy number', example: 'MC-2026-0412', from: c => c.policy_no || '' },
  renewal_date: { label: 'Renewal / expiry date', example: '31/12/2026', from: c => fmtDate(c.policy_period_to) },
  vehicle_no: { label: 'Vehicle number', example: 'CAB-1234', from: c => c.vehicle_number || c.vehicle_no || '' },
  insurer: { label: 'Insurance company', example: 'Allianz Insurance Lanka', from: c => c.insurance_provider || '' },
  product: { label: 'Product', example: 'Motor', from: c => c.product || c.main_class || '' },
};
function fmtDate(v) {
  if (!v) return '';
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(v); return isNaN(d) ? '' : d.toLocaleDateString('en-GB');
}

/** Named variables used in a template body, in order of first appearance. */
function variablesIn(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}/g)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/** Validate + build the Meta "create template" payload (named parameters). */
function buildTemplatePayload({ name, category, language = 'en', header, body, footer }) {
  const errors = [];
  const n = String(name || '').trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  if (!n) errors.push('Template name is required (letters, numbers and underscores).');
  if (n.length > 512) errors.push('Template name is too long.');
  const cat = String(category || '').toUpperCase();
  if (!['MARKETING', 'UTILITY'].includes(cat)) errors.push('Category must be Marketing or Utility.');
  const text = String(body || '').trim();
  if (!text) errors.push('Message text is required.');
  if (text.length > 1024) errors.push('Message text must be 1,024 characters or fewer.');
  const vars = variablesIn(text);
  const unknown = vars.filter(v => !VARIABLES[v]);
  if (unknown.length) errors.push(`Unknown variable(s): ${unknown.map(v => `{{${v}}}`).join(', ')}. Use: ${Object.keys(VARIABLES).map(v => `{{${v}}}`).join(', ')}.`);
  if (/^\s*\{\{|\}\}\s*$/.test(text)) errors.push('Meta does not allow the message to start or end with a variable — add a word before/after it.');
  if (header && String(header).length > 60) errors.push('Header must be 60 characters or fewer.');
  if (header && /\{\{/.test(header)) errors.push('Variables are not supported in the header here.');
  if (footer && String(footer).length > 60) errors.push('Footer must be 60 characters or fewer.');
  if (errors.length) return { errors };
  const components = [];
  if (header) components.push({ type: 'HEADER', format: 'TEXT', text: String(header).trim() });
  components.push({
    type: 'BODY', text,
    ...(vars.length ? { example: { body_text_named_params: vars.map(v => ({ param_name: v, example: VARIABLES[v].example })) } } : {}),
  });
  if (footer) components.push({ type: 'FOOTER', text: String(footer).trim() });
  return { payload: { name: n, language, category: cat, parameter_format: 'NAMED', components }, variables: vars };
}

/** Body parameters for sending a named-parameter template to one customer. */
function templateParams(variables, record, overrides = {}) {
  return (variables || []).map(v => {
    const val = overrides[v] ?? (VARIABLES[v] ? VARIABLES[v].from(record || {}) : '');
    return { type: 'text', parameter_name: v, text: String(val || '—').slice(0, 1000) };
  });
}

/** Render a template body for preview with a customer's values. */
function renderBody(text, record) {
  return String(text || '').replace(/\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}/g, (m, v) => (VARIABLES[v] ? VARIABLES[v].from(record || {}) || '—' : m));
}

function rateFor(category, rates = DEFAULT_RATES) {
  const c = String(category || '').toLowerCase();
  const r = { ...DEFAULT_RATES, ...(rates || {}) };
  return Number(r[`${c}_usd`] ?? r.marketing_usd) || 0;
}

/** Cost estimate for a send: USD and LKR. */
function estimate(count, category, rates = DEFAULT_RATES) {
  const r = { ...DEFAULT_RATES, ...(rates || {}) };
  const usd = count * rateFor(category, r);
  return { count, category: String(category || '').toLowerCase(), rate_usd: rateFor(category, r), usd: round(usd, 4), lkr: round(usd * (Number(r.usd_lkr) || 0), 2), usd_lkr: Number(r.usd_lkr) || 0 };
}
const round = (n, p) => Math.round(n * 10 ** p) / 10 ** p;

/** Charge for one delivered message from Meta's webhook pricing block. */
function chargeFromPricing(pricing, rates = DEFAULT_RATES) {
  if (!pricing) return null;
  if (pricing.billable === false || /^free/.test(String(pricing.type || ''))) return 0;
  return rateFor(pricing.category, rates);
}

const STATUS_ORDER = { accepted: 0, sent: 1, delivered: 2, read: 3 };
/** Which campaign counters a status update moves (each counted once per message). */
function statusTransition(prev = {}, status) {
  const inc = {};
  if (status === 'failed') { if (!prev.failed_at) inc.failed = 1; return inc; }
  if (status === 'delivered' || status === 'read') { if (!prev.delivered_at) inc.delivered = 1; }
  if (status === 'read' && !prev.read_at) inc.read = 1;
  return inc;
}
const laterStatus = (a, b) => ((STATUS_ORDER[b] ?? -1) > (STATUS_ORDER[a] ?? -1) ? b : a);

/** STOP / unsubscribe words (English, Sinhala, Tamil). */
const STOP_WORDS = ['stop', 'unsubscribe', 'stop promotions', 'opt out', 'optout', 'cancel', 'නවත්වන්න', 'நிறுத்து'];
const isStop = (text) => STOP_WORDS.includes(String(text || '').trim().toLowerCase().replace(/[.!]+$/, ''));
const isStart = (text) => ['start', 'subscribe', 'resume'].includes(String(text || '').trim().toLowerCase());

export {
  DEFAULT_RATES, VARIABLES, normalizePhone, variablesIn, buildTemplatePayload, templateParams, renderBody,
  rateFor, estimate, chargeFromPricing, statusTransition, laterStatus, isStop, isStart,
};
