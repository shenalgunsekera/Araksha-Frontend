import React from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import Tooltip from '@mui/material/Tooltip';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';

/* Dependants covered under the same policy (spouse, children, parents …).
   Shown for every policy that insures people — health / medical, life, personal
   accident, travel, loan protection — whatever the insurer (AXA, AIA, Union …). */

export const RELATIONSHIPS = ['Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Father-in-law', 'Mother-in-law', 'Other'];

const PEOPLE_PRODUCTS = new Set(['surgical', 'group_medical', 'personal_accidents', 'life_endowment', 'travel', 'dtap']);
const PEOPLE_TEXT = /health|medical|surgical|hospital|life|accident|travel|dtap|loan protection|family/i;

// Does this policy cover people (so dependants make sense)?
export function coversPeople(p = {}) {
  if (PEOPLE_PRODUCTS.has(p.product_key)) return true;
  if (p.insurance_type === 'Life') return true;
  if (['Health', 'Individual', 'Group'].includes(p.main_class)) return true;
  return [p.product, p.coverage, p.policy_type].some(v => PEOPLE_TEXT.test(String(v || '')));
}

export const blankDependant = () => ({ id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: '', relationship: '', dob: '', nic: '' });

export function readDependants(v) {
  return Array.isArray(v) ? v.filter(d => d && typeof d === 'object').map(d => ({ ...blankDependant(), ...d })) : [];
}

// Drop empty rows and trim values before saving.
export function cleanDependants(list) {
  return readDependants(list)
    .map(d => ({ id: d.id, name: String(d.name || '').trim(), relationship: d.relationship || '', dob: d.dob || '', nic: String(d.nic || '').trim() }))
    .filter(d => d.name || d.nic || d.dob);
}

const fmtDob = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (v || '');
};

// One line per dependant — for Excel / summaries.
export function dependantsText(list) {
  return cleanDependants(list).map(d =>
    [d.name, d.relationship && `(${d.relationship})`, d.dob && `DOB ${fmtDob(d.dob)}`, d.nic && `NIC ${d.nic}`].filter(Boolean).join(' ')).join('; ');
}

const inputSx = { '& .MuiOutlinedInput-root': { borderRadius: '10px', fontSize: 13 } };

export function DependantsEditor({ value, onChange }) {
  const list = readDependants(value);
  const update = (id, key, v) => onChange(list.map(d => (d.id === id ? { ...d, [key]: v } : d)));
  return (
    <Box sx={{ mb: 2.5 }}>
      {list.length === 0 && (
        <Typography sx={{ color: '#9CA3AF', fontSize: 13, mb: 1 }}>
          No dependants added. The main applicant goes in Proposer Details above — add spouse, children or parents covered by the same policy here.
        </Typography>
      )}
      {list.map((d, i) => (
        <Box key={d.id} sx={{ display: 'grid', gap: 1.5, alignItems: 'center', mb: 1.5,
          gridTemplateColumns: { xs: '1fr', md: '28px 2.2fr 1.3fr 1.2fr 1.4fr 40px' } }}>
          <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#6B7280' }}>{i + 1}.</Typography>
          <TextField label="Dependant name" value={d.name} onChange={e => update(d.id, 'name', e.target.value)} size="small" fullWidth sx={inputSx} />
          <TextField select label="Relationship" value={d.relationship} onChange={e => update(d.id, 'relationship', e.target.value)} size="small" fullWidth sx={inputSx}>
            <MenuItem value="" sx={{ fontSize: 13 }}><em>—</em></MenuItem>
            {RELATIONSHIPS.map(r => <MenuItem key={r} value={r} sx={{ fontSize: 13 }}>{r}</MenuItem>)}
          </TextField>
          <TextField label="Date of birth" type="date" value={d.dob} onChange={e => update(d.id, 'dob', e.target.value)} size="small" fullWidth sx={inputSx} InputLabelProps={{ shrink: true }} />
          <TextField label="NIC / Passport" value={d.nic} onChange={e => update(d.id, 'nic', e.target.value)} size="small" fullWidth sx={inputSx} />
          <Tooltip title="Remove dependant">
            <IconButton size="small" onClick={() => onChange(list.filter(x => x.id !== d.id))} aria-label={`Remove dependant ${i + 1}`}>
              <DeleteOutlineIcon fontSize="small" sx={{ color: '#ef4444' }} />
            </IconButton>
          </Tooltip>
        </Box>
      ))}
      <Button size="small" startIcon={<AddCircleOutlineIcon />} onClick={() => onChange([...list, blankDependant()])}
        sx={{ textTransform: 'none', fontWeight: 700, borderRadius: '10px' }}>
        Add dependant
      </Button>
    </Box>
  );
}

export function DependantsList({ value }) {
  const list = cleanDependants(value);
  if (!list.length) return null;
  return (
    <Box sx={{ mb: 2, border: '1px solid #E5E7EB', borderRadius: '10px', overflow: 'hidden' }}>
      <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', fontSize: 13,
        '& th, & td': { textAlign: 'left', p: '8px 10px', borderBottom: '1px solid #F3F4F6' },
        '& th': { bgcolor: '#F9FAFB', fontWeight: 700, color: '#374151', fontSize: 12 } }}>
        <thead><tr><th>#</th><th>Name</th><th>Relationship</th><th>Date of birth</th><th>NIC / Passport</th></tr></thead>
        <tbody>
          {list.map((d, i) => (
            <tr key={d.id}><td>{i + 1}</td><td>{d.name || '—'}</td><td>{d.relationship || '—'}</td><td>{fmtDob(d.dob) || '—'}</td><td>{d.nic || '—'}</td></tr>
          ))}
        </tbody>
      </Box>
    </Box>
  );
}
