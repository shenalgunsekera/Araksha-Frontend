import { coversPeople, cleanDependants, dependantsText, readDependants } from './Dependants';

test('dependants show for every policy that covers people, not just one insurer', () => {
  expect(coversPeople({ product_key: 'surgical', insurance_provider: 'AIA Insurance' })).toBe(true);
  expect(coversPeople({ product: 'Life Insurance', main_class: 'Health', coverage: 'Axa Health' })).toBe(true);
  expect(coversPeople({ insurance_type: 'Life' })).toBe(true);
  expect(coversPeople({ product_key: 'travel' })).toBe(true);
  expect(coversPeople({ product_key: 'personal_accidents' })).toBe(true);
  expect(coversPeople({ product_key: 'motor', main_class: 'Motor', insurance_type: 'General' })).toBe(false);
  expect(coversPeople({ product_key: 'fire', main_class: 'Fire' })).toBe(false);
});

test('empty rows are dropped and values trimmed before saving', () => {
  const out = cleanDependants([
    { id: 'a', name: '  Nimal Perera ', relationship: 'Son', dob: '2015-03-09', nic: '' },
    { id: 'b', name: '', relationship: 'Spouse', dob: '', nic: '' },
    null, 'junk',
  ]);
  expect(out).toEqual([{ id: 'a', name: 'Nimal Perera', relationship: 'Son', dob: '2015-03-09', nic: '' }]);
  expect(readDependants(undefined)).toEqual([]);
  expect(dependantsText(out)).toBe('Nimal Perera (Son) DOB 09/03/2015');
});
