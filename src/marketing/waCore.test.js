import {
  normalizePhone, variablesIn, buildTemplatePayload, templateParams, renderBody, estimate,
  chargeFromPricing, statusTransition, laterStatus, isStop, isStart, DEFAULT_RATES,
} from './waCore';

test('Sri Lankan numbers normalise to WhatsApp digits', () => {
  expect(normalizePhone('077 123 4567')).toBe('94771234567');
  expect(normalizePhone('+94 77 123-4567')).toBe('94771234567');
  expect(normalizePhone('0094771234567')).toBe('94771234567');
  expect(normalizePhone('771234567')).toBe('94771234567');
  expect(normalizePhone('011 213 1800')).toBe('94112131800');
  expect(normalizePhone('12345')).toBe('');
  expect(normalizePhone('')).toBe('');
});

test('template payload uses named parameters with examples', () => {
  const { payload, errors, variables } = buildTemplatePayload({ name: 'Araksha Birthday!', category: 'marketing', body: 'Happy Birthday {{name}}! Policy {{policy_no}} thanks you.', footer: 'Reply STOP to unsubscribe' });
  expect(errors).toBeUndefined();
  expect(payload.name).toBe('araksha_birthday');
  expect(payload.category).toBe('MARKETING');
  expect(payload.parameter_format).toBe('NAMED');
  expect(variables).toEqual(['name', 'policy_no']);
  const body = payload.components.find(c => c.type === 'BODY');
  expect(body.example.body_text_named_params.map(p => p.param_name)).toEqual(['name', 'policy_no']);
  expect(payload.components.find(c => c.type === 'FOOTER').text).toBe('Reply STOP to unsubscribe');
});

test('template validation catches what Meta would reject', () => {
  expect(buildTemplatePayload({ name: 'x', category: 'MARKETING', body: '{{name}} hello' }).errors.join(' ')).toMatch(/start or end/);
  expect(buildTemplatePayload({ name: 'x', category: 'MARKETING', body: 'Hi {{foo}} there' }).errors.join(' ')).toMatch(/Unknown variable/);
  expect(buildTemplatePayload({ name: 'x', category: 'PROMO', body: 'Hi' }).errors.join(' ')).toMatch(/Category/);
  expect(buildTemplatePayload({ name: '', category: 'UTILITY', body: '' }).errors).toHaveLength(2);
  expect(buildTemplatePayload({ name: 'x', category: 'UTILITY', body: 'Hi', footer: 'f'.repeat(61) }).errors.join(' ')).toMatch(/Footer/);
});

test('send parameters and preview are filled from the policy', () => {
  const rec = { client_name: 'Nimal', policy_no: 'MC-1', policy_period_to: '2026-12-31', insurance_provider: 'Allianz' };
  expect(templateParams(['name', 'renewal_date', 'vehicle_no'], rec)).toEqual([
    { type: 'text', parameter_name: 'name', text: 'Nimal' },
    { type: 'text', parameter_name: 'renewal_date', text: '31/12/2026' },
    { type: 'text', parameter_name: 'vehicle_no', text: '—' }, // Meta rejects empty parameters
  ]);
  expect(renderBody('Dear {{name}}, {{insurer}} policy {{policy_no}} {{unknown}}', rec)).toBe('Dear Nimal, Allianz policy MC-1 {{unknown}}');
  expect(variablesIn('{{name}} {{ name }} {{policy_no}}')).toEqual(['name', 'policy_no']);
});

test('cost estimate and charges', () => {
  expect(estimate(1000, 'MARKETING')).toEqual({ count: 1000, category: 'marketing', rate_usd: 0.0732, usd: 73.2, lkr: 24522, usd_lkr: 335 });
  expect(estimate(1000, 'utility').usd).toBe(2);
  expect(estimate(10, 'marketing', { usd_lkr: 310, marketing_usd: 0.08 }).lkr).toBe(248);
  expect(chargeFromPricing({ billable: true, category: 'marketing', type: 'regular' })).toBe(DEFAULT_RATES.marketing_usd);
  expect(chargeFromPricing({ billable: false, category: 'service', type: 'free_customer_service' })).toBe(0);
  expect(chargeFromPricing({ billable: true, category: 'marketing', type: 'free_entry_point' })).toBe(0);
  expect(chargeFromPricing(undefined)).toBeNull();
});

test('status counters move once each, in any arrival order', () => {
  expect(statusTransition({}, 'sent')).toEqual({});
  expect(statusTransition({}, 'delivered')).toEqual({ delivered: 1 });
  expect(statusTransition({}, 'read')).toEqual({ delivered: 1, read: 1 }); // read arrived before delivered
  expect(statusTransition({ delivered_at: 'x', read_at: 'y' }, 'delivered')).toEqual({});
  expect(statusTransition({}, 'failed')).toEqual({ failed: 1 });
  expect(statusTransition({ failed_at: 'x' }, 'failed')).toEqual({});
  expect(laterStatus('read', 'delivered')).toBe('read');
  expect(laterStatus('sent', 'delivered')).toBe('delivered');
});

test('STOP / START replies', () => {
  for (const w of ['STOP', 'stop.', ' Unsubscribe ', 'Stop promotions', 'නවත්වන්න']) expect(isStop(w)).toBe(true);
  for (const w of ['stop sending me the bill?', 'Please call me', '']) expect(isStop(w)).toBe(false);
  expect(isStart('START')).toBe(true);
});
