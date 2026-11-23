import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  collection, getDocs, doc, setDoc, deleteDoc, updateDoc,
  query, orderBy, where, limit, onSnapshot, serverTimestamp,
} from 'firebase/firestore';
import { db, auth } from '../firebase';
import { useAuth } from '../App';
import {
  DEFAULT_RATES, VARIABLES, normalizePhone, variablesIn, renderBody, estimate,
} from '../marketing/waCore';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Tabs from '@mui/material/Tabs';
import Tab from '@mui/material/Tab';
import TextField from '@mui/material/TextField';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';
import CircularProgress from '@mui/material/CircularProgress';
import LinearProgress from '@mui/material/LinearProgress';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Tooltip from '@mui/material/Tooltip';

import SendIcon from '@mui/icons-material/Send';
import AddIcon from '@mui/icons-material/Add';
import RefreshIcon from '@mui/icons-material/Refresh';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import HistoryIcon from '@mui/icons-material/History';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';

const ACCENT  = '#25D366'; // WhatsApp green
const ACCENT2 = '#128C7E';
const BRAND   = 'Samson Insurance Brokers';
const STOP_FOOTER = 'Reply STOP to unsubscribe';

/* Starting points for WhatsApp templates. Meta must approve each template before it
   can be sent; marketing templates are charged at the marketing rate, renewal
   reminders qualify as utility (about 1/36 of the price). */
const STARTERS = [
  { key: 'birthday', icon: '🎂', name: 'araksha_birthday', category: 'MARKETING', footer: STOP_FOOTER,
    body: `Happy Birthday {{name}}! 🎂🎉\n\nWishing you a wonderful day and a healthy, happy year ahead.\n\nWarm regards,\n${BRAND}` },
  { key: 'christmas', icon: '🎄', name: 'araksha_christmas', category: 'MARKETING', footer: STOP_FOOTER,
    body: `Merry Christmas {{name}}! 🎄✨\n\nWishing you and your family a joyful Christmas and a prosperous New Year.\n\nWarm regards,\n${BRAND}` },
  { key: 'new_year', icon: '🎆', name: 'araksha_new_year', category: 'MARKETING', footer: STOP_FOOTER,
    body: `Happy New Year {{name}}! 🎆\n\nMay the year ahead bring you health, happiness and prosperity.\n\nWith best wishes,\n${BRAND}` },
  { key: 'avurudu', icon: '🌼', name: 'araksha_avurudu', category: 'MARKETING', footer: STOP_FOOTER,
    body: `Subha Aluth Avuruddak Wewa / Iniya Puthandu Vazhthukkal {{name}}! 🌼\n\nWishing you and your family a happy and prosperous New Year.\n\n${BRAND}` },
  { key: 'anniversary', icon: '🏆', name: 'araksha_thank_you', category: 'MARKETING', footer: STOP_FOOTER,
    body: `Dear {{name}},\n\nThank you for trusting ${BRAND} with your insurance. We value your continued partnership and are always here to help.\n\nWarm regards,\n${BRAND}` },
  { key: 'renewal', icon: '🔄', name: 'araksha_renewal_reminder', category: 'UTILITY', footer: '',
    body: `Dear {{name}},\n\nYour {{product}} policy {{policy_no}} with {{insurer}} is due for renewal on {{renewal_date}}.\n\nPlease call us on 011 213 1800 or reply to this message to renew without a break in cover.\n\n${BRAND}` },
];

const TIER_LIMIT = { TIER_50: 50, TIER_250: 250, TIER_1K: 1000, TIER_2K: 2000, TIER_10K: 10000, TIER_100K: 100000, TIER_UNLIMITED: Infinity };
// Only the fields a template can use go to the server.
const recordOf = c => ({ client_name: c.client_name || c.name || '', policy_no: c.policy_no || '', policy_period_to: c.policy_period_to || '', vehicle_number: c.vehicle_number || c.vehicle_no || '', insurance_provider: c.insurance_provider || '', product: c.product || '', main_class: c.main_class || '' });
const usd = n => `US$ ${Number(n || 0).toFixed(Number(n || 0) < 1 ? 4 : 2)}`;
const lkr = n => `LKR ${Math.round(Number(n || 0)).toLocaleString('en-LK')}`;

async function api(path, { method = 'GET', body } = {}) {
  const token = await auth.currentUser?.getIdToken();
  // Same-origin Vercel functions (api/wa/*) — no separate backend address needed.
  const r = await fetch(`/api/wa/${path}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || (r.status === 404 ? 'The WhatsApp server functions are not deployed on this site.' : `Request failed (HTTP ${r.status})`)), { status: r.status, data });
  return data;
}

const statusChip = (s) => {
  const m = {
    APPROVED: ['#059669', 'rgba(16,185,129,0.1)', 'Approved'], PENDING: ['#d97706', 'rgba(245,158,11,0.1)', 'Waiting for Meta'],
    REJECTED: ['#ef4444', 'rgba(239,68,68,0.1)', 'Rejected'], PAUSED: ['#6B7280', 'rgba(0,0,0,0.06)', 'Paused'], DISABLED: ['#6B7280', 'rgba(0,0,0,0.06)', 'Disabled'],
  }[s] || ['#6B7280', 'rgba(0,0,0,0.06)', s || '—'];
  return <Chip label={m[2]} size="small" sx={{ color: m[0], bgcolor: m[1], fontWeight: 700, fontSize: 10 }} />;
};

function Bubble({ header, body, footer }) {
  return (
    <Box sx={{ bgcolor: '#ECE5DD', borderRadius: '12px', p: 2, minHeight: 140 }}>
      <Box sx={{ bgcolor: '#fff', borderRadius: '0 12px 12px 12px', p: 2, maxWidth: '88%', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
        {header && <Typography sx={{ fontSize: 13.5, fontWeight: 800, mb: 0.5 }}>{header}</Typography>}
        <Typography sx={{ fontSize: 13, whiteSpace: 'pre-line', lineHeight: 1.6, color: '#1a1a1a' }}>{body || '—'}</Typography>
        {footer && <Typography sx={{ fontSize: 11, color: '#9CA3AF', mt: 0.8 }}>{footer}</Typography>}
        <Typography sx={{ fontSize: 10, color: '#9CA3AF', textAlign: 'right', mt: 0.5 }}>
          {new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
        </Typography>
      </Box>
    </Box>
  );
}

const MarketingPage = () => {
  const { userProfile, hasAccess } = useAuth();
  const isManager = hasAccess('marketing');
  const isAdmin = userProfile?.role === 'admin';

  const [tab, setTab] = useState(0);
  const [toast, setToast] = useState({ open: false, msg: '', severity: 'success' });
  const showToast = (msg, severity = 'success') => setToast({ open: true, msg, severity });

  /* ── Connection ── */
  const [status, setStatus] = useState(null);
  const [statusErr, setStatusErr] = useState('');
  const [loadingStatus, setLoadingStatus] = useState(false);
  const loadStatus = useCallback(async () => {
    setLoadingStatus(true); setStatusErr('');
    try { setStatus(await api('status')); } catch (e) { setStatusErr(e.message); setStatus(null); }
    setLoadingStatus(false);
  }, []);
  useEffect(() => { if (isManager) loadStatus(); }, [isManager, loadStatus]);
  const rates = useMemo(() => ({ ...DEFAULT_RATES, ...(status?.rates || {}) }), [status]);
  const dailyLimit = TIER_LIMIT[status?.number?.messaging_limit_tier] ?? null;

  const [testPhone, setTestPhone] = useState('');
  const [testing, setTesting] = useState(false);
  const [testTpl, setTestTpl] = useState('');

  /* Rates (admin) */
  const [rateForm, setRateForm] = useState(null);
  const saveRates = async () => {
    const clean = Object.fromEntries(['marketing_usd', 'utility_usd', 'authentication_usd', 'service_usd', 'usd_lkr'].map(k => [k, Number(rateForm[k]) || 0]));
    await setDoc(doc(db, 'settings', 'whatsapp_pricing'), { ...clean, effective: rateForm.effective || '', updated_at: serverTimestamp() });
    setRateForm(null); loadStatus(); showToast('Rates saved.');
  };

  /* ── Templates (from Meta) ── */
  const [templates, setTemplates] = useState([]);
  const [tplLoading, setTplLoading] = useState(false);
  const [tplErr, setTplErr] = useState('');
  const loadTemplates = useCallback(async () => {
    setTplLoading(true); setTplErr('');
    try { const r = await api('templates'); setTemplates(r.templates || []); } catch (e) { setTplErr(e.message); }
    setTplLoading(false);
  }, []);
  useEffect(() => { if (isManager) loadTemplates(); }, [isManager, loadTemplates]);
  const approved = templates.filter(t => t.status === 'APPROVED' && t.parameter_format === 'NAMED' && t.header_format !== 'IMAGE' && t.header_format !== 'VIDEO' && t.header_format !== 'DOCUMENT');

  // Older plain-text templates saved in this app — offered as starting points.
  const [legacy, setLegacy] = useState([]);
  useEffect(() => {
    if (!isManager) return;
    getDocs(query(collection(db, 'marketing_templates'), orderBy('created_at', 'desc')))
      .then(s => setLegacy(s.docs.map(d => ({ id: d.id, ...d.data() })))).catch(() => {});
  }, [isManager]);

  const [tplDialog, setTplDialog] = useState(false);
  const [tplForm, setTplForm] = useState({ name: '', category: 'MARKETING', language: 'en', header: '', body: '', footer: STOP_FOOTER });
  const [tplSaving, setTplSaving] = useState(false);
  const [tplFormErr, setTplFormErr] = useState('');
  const openTpl = (s = {}) => {
    setTplForm({ name: s.name || '', category: s.category || 'MARKETING', language: 'en', header: s.header || '', body: s.body || '', footer: s.footer ?? STOP_FOOTER });
    setTplFormErr(''); setTplDialog(true);
  };
  const submitTpl = async () => {
    setTplSaving(true); setTplFormErr('');
    try {
      const r = await api('templates', { method: 'POST', body: tplForm });
      setTplDialog(false); loadTemplates();
      showToast(`Template "${r.name}" sent to Meta for approval (${r.status}). Approval usually takes minutes to a day.`);
    } catch (e) { setTplFormErr(e.message); }
    setTplSaving(false);
  };

  /* ── Recipients ── */
  const [clients, setClients] = useState([]);
  const [optouts, setOptouts] = useState({});
  useEffect(() => {
    if (!isManager) return undefined;
    getDocs(query(collection(db, 'clients'), orderBy('created_at', 'desc')))
      .then(snap => setClients(snap.docs.map(d => ({ id: d.id, ...d.data() })))).catch(() => {});
    return onSnapshot(collection(db, 'wa_optouts'), s => setOptouts(Object.fromEntries(s.docs.map(d => [d.id, d.data()]))), () => {});
  }, [isManager]);
  const isOptedOut = useCallback((phone) => { const o = optouts[phone]; return !!o && !o.resubscribed_at; }, [optouts]);

  // One entry per WhatsApp number (a customer with several policies gets one message);
  // the most recent policy supplies the details.
  const contacts = useMemo(() => {
    const seen = new Map();
    for (const c of clients) {
      const phone = normalizePhone(c.mobile_no || c.whatsapp_no || c.phone);
      if (!phone) continue;
      if (!seen.has(phone)) seen.set(phone, { ...c, phone, policies: 1 });
      else seen.get(phone).policies += 1;
    }
    return [...seen.values()];
  }, [clients]);
  const noPhone = useMemo(() => clients.filter(c => !normalizePhone(c.mobile_no || c.whatsapp_no || c.phone)).length, [clients]);

  const [clientFilter, setClientFilter] = useState('all');
  const [search, setSearch] = useState('');
  const today = new Date();
  const daysTo = (d) => (d ? (new Date(d) - today) / 86400000 : null);
  const filtered = contacts.filter(c => {
    if (search && !`${c.client_name || ''} ${c.phone} ${c.policy_no || ''} ${c.vehicle_number || ''}`.toLowerCase().includes(search.toLowerCase())) return false;
    if (clientFilter === 'all') return true;
    if (clientFilter === 'renewal_7') { const n = daysTo(c.policy_period_to); return n !== null && n >= 0 && n <= 7; }
    if (clientFilter === 'renewal_30') { const n = daysTo(c.policy_period_to); return n !== null && n >= 0 && n <= 30; }
    if (clientFilter.startsWith('class_')) return `${c.main_class || ''} ${c.product || ''}`.toLowerCase().includes(clientFilter.replace('class_', ''));
    return true;
  });
  const [selected, setSelected] = useState([]);
  const toggle = (p) => setSelected(prev => (prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p]));
  const toggleAll = () => setSelected(prev => (prev.length === filtered.length ? [] : filtered.map(c => c.phone)));

  /* ── Campaign ── */
  const [selectedTpl, setSelectedTpl] = useState(null);
  const [campaignName, setCampaignName] = useState('');
  const [previewPhone, setPreviewPhone] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, errors: 0, skipped: 0 });

  const isMarketing = String(selectedTpl?.category || '').toUpperCase() === 'MARKETING';
  const targets = contacts.filter(c => selected.includes(c.phone));
  const sendable = targets.filter(c => !(isMarketing && isOptedOut(c.phone)));
  const skippedOptout = targets.length - sendable.length;
  const est = estimate(sendable.length, selectedTpl?.category || 'marketing', rates);
  const previewRec = contacts.find(c => c.phone === previewPhone) || filtered[0] || {};

  const sendCampaign = async () => {
    setConfirmOpen(false);
    setSending(true);
    const tpl = { name: selectedTpl.name, language: selectedTpl.language, category: selectedTpl.category, variables: variablesIn(selectedTpl.body), body: selectedTpl.body };
    let campaign;
    try {
      campaign = await api('campaign', { method: 'POST', body: { action: 'start', name: campaignName, template: tpl, recipients: sendable.length, skipped: skippedOptout } });
    } catch (e) { showToast(`Could not start the campaign: ${e.message}`, 'error'); setSending(false); return; }
    setProgress({ done: 0, total: sendable.length, errors: 0, skipped: skippedOptout });
    const results = []; let accepted = 0; let failed = 0; let skipped = skippedOptout;
    for (const c of sendable) {
      try {
        await api('send', { method: 'POST', body: { to: c.phone, template: tpl, record: recordOf(c), campaign_id: campaign.id, client_id: c.id } });
        accepted += 1; results.push({ name: c.client_name, phone: c.phone, status: 'sent' });
      } catch (e) {
        if (e.data?.skipped) { skipped += 1; results.push({ name: c.client_name, phone: c.phone, status: 'skipped', error: e.message }); }
        else { failed += 1; results.push({ name: c.client_name, phone: c.phone, status: 'failed', error: e.message }); }
        if (e.status === 401 || e.status === 503) { showToast(e.message, 'error'); break; }
      }
      setProgress({ done: accepted + failed + (skipped - skippedOptout), total: sendable.length, errors: failed, skipped });
      await new Promise(r => setTimeout(r, 120)); // well under Meta's 80 messages / second
    }
    await api('campaign', { method: 'POST', body: { action: 'finish', id: campaign.id, accepted, failed, skipped, results } }).catch(() => {});
    setSending(false);
    showToast(`Campaign sent — ${accepted} accepted by WhatsApp, ${failed} failed${skipped ? `, ${skipped} skipped (unsubscribed)` : ''}. Delivery updates appear in History.`, failed ? 'warning' : 'success');
    setSelected([]); setCampaignName(''); setTab(3);
  };

  const sendTest = async () => {
    const to = normalizePhone(testPhone);
    if (!to) { showToast('Enter a valid mobile number, e.g. 0771234567.', 'error'); return; }
    setTesting(true);
    try {
      const t = approved.find(x => x.name === testTpl);
      const body = t
        ? { to, template: { name: t.name, language: t.language, category: t.category, variables: variablesIn(t.body) }, record: { client_name: userProfile?.full_name || 'Test', policy_no: 'TEST-001', policy_period_to: new Date().toISOString().slice(0, 10), product: 'Motor', insurer: 'Test Insurer' } }
        : { to, text: `Test message from ${BRAND} ✅` };
      await api('send', { method: 'POST', body });
      showToast(t ? 'Test template sent — check the phone.' : 'Test text sent. (Plain text only arrives if that number messaged you in the last 24 hours — use a template to test properly.)');
    } catch (e) { showToast(`Test failed: ${e.message}`, 'error'); }
    setTesting(false);
  };

  /* ── History (live) ── */
  const [campaigns, setCampaigns] = useState([]);
  useEffect(() => {
    if (!isManager) return undefined;
    return onSnapshot(query(collection(db, 'marketing_campaigns'), orderBy('created_at', 'desc'), limit(100)),
      s => setCampaigns(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => {});
  }, [isManager]);
  const [detail, setDetail] = useState(null);
  const [detailRows, setDetailRows] = useState([]);
  useEffect(() => {
    if (!detail || detail.channel !== 'whatsapp_api') { setDetailRows([]); return undefined; }
    return onSnapshot(query(collection(db, 'wa_messages'), where('campaign_id', '==', detail.id), limit(2000)),
      s => setDetailRows(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => setDetailRows([]));
  }, [detail]);

  /* ── Replies & unsubscribes ── */
  const [inbox, setInbox] = useState([]);
  useEffect(() => {
    if (!isManager) return undefined;
    return onSnapshot(query(collection(db, 'wa_inbox'), orderBy('at', 'desc'), limit(200)),
      s => setInbox(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => {});
  }, [isManager]);
  const newReplies = inbox.filter(m => m.status === 'New').length;
  const [manualOpt, setManualOpt] = useState('');
  const addOptout = async () => {
    const p = normalizePhone(manualOpt);
    if (!p) { showToast('Enter a valid number.', 'error'); return; }
    try {
      await setDoc(doc(db, 'wa_optouts', p), { phone: p, at: new Date().toISOString(), via: 'staff', by: userProfile?.full_name || '', resubscribed_at: null });
      setManualOpt(''); showToast('Number unsubscribed from marketing.');
    } catch (e) { showToast(e.code === 'permission-denied' ? 'Only managers can change the unsubscribe list.' : e.message, 'error'); }
  };

  if (!isManager) {
    return (
      <Box sx={{ textAlign: 'center', py: 10 }}>
        <Typography sx={{ fontSize: 16, color: '#9CA3AF' }}>Marketing is only accessible to Managers and Admins.</Typography>
      </Box>
    );
  }

  const connected = !!status?.connected;
  const card = { border: '1px solid rgba(37,211,102,0.2)', mb: 3 };

  return (
    <Box className="page-enter" sx={{ maxWidth: 1080, mx: 'auto' }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Box>
          <Stack direction="row" spacing={1.5} alignItems="center">
            <WhatsAppIcon sx={{ color: ACCENT, fontSize: 28 }} />
            <Typography variant="h5" sx={{ fontWeight: 800 }}>Marketing</Typography>
            <Chip size="small" label={status === null && !statusErr ? 'Checking…' : connected ? 'WhatsApp connected' : 'WhatsApp not connected'}
              sx={{ bgcolor: connected ? 'rgba(37,211,102,0.12)' : 'rgba(245,158,11,0.12)', color: connected ? ACCENT2 : '#b45309', fontWeight: 700, fontSize: 10.5 }} />
          </Stack>
          <Typography sx={{ fontSize: 13, color: '#9CA3AF', mt: 0.3 }}>
            WhatsApp Business API campaigns: greetings, offers and renewal reminders, with delivery tracking and cost
          </Typography>
        </Box>
      </Stack>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" sx={{
        mb: 3, borderBottom: '1px solid rgba(37,211,102,0.15)',
        '& .MuiTab-root': { fontSize: 13, fontWeight: 600, textTransform: 'none', color: '#9CA3AF' },
        '& .Mui-selected': { color: ACCENT2 }, '& .MuiTabs-indicator': { background: ACCENT, height: 2.5 },
      }}>
        <Tab label="⚙️ Connection" />
        <Tab label="📝 Templates" />
        <Tab label="🚀 Send Campaign" />
        <Tab label="📊 History" />
        <Tab label={newReplies ? `💬 Replies (${newReplies})` : '💬 Replies'} />
      </Tabs>

      {/* ── CONNECTION ── */}
      {tab === 0 && (
        <Box>
          {statusErr && <Alert severity="error" sx={{ mb: 2 }}>{statusErr}</Alert>}
          <Card sx={card}>
            <CardContent sx={{ p: 3 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
                <Typography sx={{ fontWeight: 700, fontSize: 14 }}>WhatsApp Business API</Typography>
                <Button size="small" startIcon={loadingStatus ? <CircularProgress size={12} /> : <RefreshIcon />} onClick={loadStatus} sx={{ color: ACCENT2 }}>Check again</Button>
              </Stack>
              {status && !connected && (
                <Alert severity="warning" sx={{ mb: 2, fontSize: 12.5 }}>
                  Not connected yet. Add these keys in <strong>Vercel → araksha-frontend → Settings → Environment Variables</strong>, then redeploy:
                  <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>{status.missing.map(m => <li key={m}><code>{m}</code></li>)}</Box>
                  The setup guide explains where each value comes from in Meta.
                </Alert>
              )}
              {status?.number && (
                <Box sx={{ display: 'grid', gridTemplateColumns: { sm: '1fr 1fr 1fr' }, gap: 2 }}>
                  {[
                    ['Number', status.number.display_phone_number],
                    ['Business name', `${status.number.verified_name || '—'}${status.number.name_status ? ` (${status.number.name_status.toLowerCase().replace(/_/g, ' ')})` : ''}`],
                    ['Quality rating', status.number.quality_rating || '—'],
                    ['Daily limit (new customers / 24 h)', dailyLimit === Infinity ? 'Unlimited' : dailyLimit ? dailyLimit.toLocaleString() : (status.number.messaging_limit_tier || '—')],
                    ['Webhook (delivery + replies)', status.webhook ? 'Configured' : 'Not configured'],
                    ['Templates', status.templates ? 'Connected' : 'Add WHATSAPP_WABA_ID'],
                  ].map(([l, v]) => (
                    <Box key={l}><Typography sx={{ fontSize: 11, color: '#9CA3AF' }}>{l}</Typography><Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>{v}</Typography></Box>
                  ))}
                </Box>
              )}
              {status?.number_error && <Alert severity="error" sx={{ mt: 2, fontSize: 12 }}>Meta rejected the keys: {status.number_error}</Alert>}
            </CardContent>
          </Card>

          <Card sx={card}>
            <CardContent sx={{ p: 3 }}>
              <Typography sx={{ fontWeight: 700, fontSize: 14, mb: 2 }}>Send a test</Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
                <TextField size="small" label="Mobile number" placeholder="0771234567" value={testPhone} onChange={e => setTestPhone(e.target.value)} sx={{ flex: 1 }} />
                <FormControl size="small" sx={{ minWidth: 220 }}>
                  <InputLabel>Template</InputLabel>
                  <Select value={testTpl} label="Template" onChange={e => setTestTpl(e.target.value)}>
                    <MenuItem value="">Plain text (24-hour window only)</MenuItem>
                    {approved.map(t => <MenuItem key={t.id} value={t.name}>{t.name}</MenuItem>)}
                  </Select>
                </FormControl>
                <Button variant="outlined" onClick={sendTest} disabled={testing || !connected}
                  startIcon={testing ? <CircularProgress size={14} /> : <SendIcon />} sx={{ borderColor: ACCENT, color: ACCENT2, flexShrink: 0 }}>
                  {testing ? 'Sending…' : 'Send Test'}
                </Button>
              </Stack>
            </CardContent>
          </Card>

          <Card sx={card}>
            <CardContent sx={{ p: 3 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
                <Typography sx={{ fontWeight: 700, fontSize: 14 }}>Message rates used for cost estimates (Sri Lanka)</Typography>
                {isAdmin && !rateForm && <Button size="small" onClick={() => setRateForm({ ...rates })} sx={{ color: ACCENT2 }}>Edit</Button>}
              </Stack>
              {rateForm ? (
                <Box>
                  <Box sx={{ display: 'grid', gridTemplateColumns: { sm: 'repeat(3, 1fr)' }, gap: 1.5 }}>
                    {[['marketing_usd', 'Marketing (US$ / message)'], ['utility_usd', 'Utility (US$ / message)'], ['authentication_usd', 'Authentication (US$)'], ['service_usd', 'Service (US$, after 1,000 free)'], ['usd_lkr', 'Exchange rate (LKR per US$)'], ['effective', 'Rate card date']].map(([k, l]) => (
                      <TextField key={k} size="small" label={l} value={rateForm[k] ?? ''} onChange={e => setRateForm(f => ({ ...f, [k]: e.target.value }))} />
                    ))}
                  </Box>
                  <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                    <Button variant="contained" onClick={saveRates} sx={{ background: `linear-gradient(135deg,${ACCENT},${ACCENT2})` }}>Save rates</Button>
                    <Button onClick={() => setRateForm(null)} sx={{ color: '#6B7280' }}>Cancel</Button>
                  </Stack>
                </Box>
              ) : (
                <Box sx={{ display: 'grid', gridTemplateColumns: { sm: 'repeat(4, 1fr)' }, gap: 2 }}>
                  {[['Marketing', rates.marketing_usd], ['Utility (renewal reminders)', rates.utility_usd], ['Authentication', rates.authentication_usd], ['Service replies (after 1,000 free / month)', rates.service_usd]].map(([l, v]) => (
                    <Box key={l}>
                      <Typography sx={{ fontSize: 11, color: '#9CA3AF' }}>{l}</Typography>
                      <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>{usd(v)} <Box component="span" sx={{ color: '#6B7280', fontWeight: 500, fontSize: 12 }}>≈ LKR {(v * rates.usd_lkr).toFixed(2)}</Box></Typography>
                    </Box>
                  ))}
                  <Typography sx={{ gridColumn: '1 / -1', fontSize: 11.5, color: '#9CA3AF' }}>
                    Meta's rate card from {rates.effective || '—'} at LKR {rates.usd_lkr} per US$. Meta bills in US$; the exact charge per message is recorded from Meta's delivery reports.
                  </Typography>
                </Box>
              )}
            </CardContent>
          </Card>
        </Box>
      )}

      {/* ── TEMPLATES ── */}
      {tab === 1 && (
        <Box>
          <Alert severity="info" sx={{ mb: 2.5, fontSize: 12.5 }}>
            WhatsApp only delivers messages to customers who haven't written to you in the last 24 hours if they use a <strong>template approved by Meta</strong>.
            Create a template here, Meta reviews it (usually within minutes, at most 24 hours), and it becomes available in Send Campaign.
          </Alert>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
            <Typography sx={{ fontWeight: 700, fontSize: 15 }}>Your WhatsApp templates</Typography>
            <Stack direction="row" spacing={1}>
              <Button size="small" startIcon={tplLoading ? <CircularProgress size={12} /> : <RefreshIcon />} onClick={loadTemplates} sx={{ color: ACCENT2 }}>Refresh</Button>
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => openTpl()} disabled={!status?.templates}
                sx={{ background: `linear-gradient(135deg,${ACCENT},${ACCENT2})`, fontSize: 13 }}>New Template</Button>
            </Stack>
          </Stack>
          {tplErr && <Alert severity="error" sx={{ mb: 2 }}>{tplErr}</Alert>}
          {!tplLoading && !templates.length && (
            <Typography sx={{ fontSize: 13, color: '#9CA3AF', mb: 2 }}>
              {status?.templates ? 'No templates yet — start from one below.' : 'Templates appear here once WhatsApp is connected.'}
            </Typography>
          )}
          {templates.map(t => (
            <Card key={t.id} sx={{ border: '1px solid rgba(37,211,102,0.15)', mb: 1.5 }}>
              <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.8, flexWrap: 'wrap', rowGap: 0.5 }}>
                  <Typography sx={{ fontWeight: 700, fontSize: 14 }}>{t.name}</Typography>
                  {statusChip(t.status)}
                  <Chip size="small" label={`${t.category?.toLowerCase()} · ${usd(rates[`${t.category?.toLowerCase()}_usd`] ?? rates.marketing_usd)}/msg`} sx={{ fontSize: 10, bgcolor: 'rgba(0,0,0,0.04)' }} />
                  <Chip size="small" label={t.language} sx={{ fontSize: 10, bgcolor: 'rgba(0,0,0,0.04)' }} />
                  {t.parameter_format !== 'NAMED' && variablesIn(t.body).length === 0 && /\{\{\d+\}\}/.test(t.body) && <Chip size="small" label="Numbered variables — create it here to use it" sx={{ fontSize: 10, color: '#b45309', bgcolor: 'rgba(245,158,11,0.1)' }} />}
                </Stack>
                <Typography sx={{ fontSize: 12, color: '#6B7280', whiteSpace: 'pre-line' }}>{t.body}</Typography>
                {t.rejected_reason && t.rejected_reason !== 'NONE' && <Typography sx={{ fontSize: 11.5, color: '#ef4444', mt: 0.5 }}>Rejected: {t.rejected_reason.toLowerCase().replace(/_/g, ' ')}</Typography>}
              </CardContent>
            </Card>
          ))}

          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: 0.8, mb: 1.5, mt: 3 }}>Start from</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: { sm: '1fr 1fr' }, gap: 1.5 }}>
            {[...STARTERS, ...legacy.map(l => ({ key: l.id, icon: l.icon || '📝', name: `araksha_${String(l.name || 'custom').toLowerCase().replace(/[^a-z0-9]+/g, '_')}`, category: l.type === 'renewal' ? 'UTILITY' : 'MARKETING', footer: l.type === 'renewal' ? '' : STOP_FOOTER, body: String(l.content || '') }))].map(s => (
              <Card key={s.key} sx={{ border: '1px solid rgba(0,0,0,0.08)' }}>
                <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
                    <Typography sx={{ fontSize: 17 }}>{s.icon}</Typography>
                    <Typography sx={{ fontWeight: 700, fontSize: 13, flex: 1 }}>{s.name}</Typography>
                    <Chip size="small" label={s.category.toLowerCase()} sx={{ fontSize: 10 }} />
                  </Stack>
                  <Typography sx={{ fontSize: 11.5, color: '#6B7280', whiteSpace: 'pre-line', mb: 1 }}>{s.body.length > 140 ? `${s.body.slice(0, 140)}…` : s.body}</Typography>
                  <Button size="small" variant="outlined" onClick={() => openTpl(s)} disabled={!status?.templates} sx={{ fontSize: 11.5, borderColor: ACCENT, color: ACCENT2 }}>Submit to WhatsApp</Button>
                </CardContent>
              </Card>
            ))}
          </Box>
        </Box>
      )}

      {/* ── SEND CAMPAIGN ── */}
      {tab === 2 && (
        <Box>
          {!connected && <Alert severity="warning" sx={{ mb: 2 }}>WhatsApp is not connected yet — see the Connection tab.</Alert>}
          {sending && (
            <Box sx={{ mb: 3 }}>
              <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.5 }}>
                <Typography sx={{ fontSize: 13, fontWeight: 600 }}>Sending… keep this page open</Typography>
                <Typography sx={{ fontSize: 13, color: '#6B7280' }}>{progress.done} / {progress.total}{progress.errors > 0 && ` · ${progress.errors} failed`}</Typography>
              </Stack>
              <LinearProgress variant="determinate" value={progress.total ? (progress.done / progress.total) * 100 : 0}
                sx={{ borderRadius: 4, height: 6, '& .MuiLinearProgress-bar': { background: `linear-gradient(90deg,${ACCENT},${ACCENT2})` } }} />
            </Box>
          )}
          <Box sx={{ display: 'grid', gridTemplateColumns: { md: '1fr 1fr' }, gap: 3 }}>
            <Box>
              <TextField size="small" fullWidth label="Campaign Name *" sx={{ mb: 2 }} value={campaignName} onChange={e => setCampaignName(e.target.value)} placeholder="e.g. Christmas 2026 Greetings" />
              <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#374151', mb: 1 }}>Approved template *</Typography>
              <Box sx={{ maxHeight: 240, overflowY: 'auto', pr: 0.5, mb: 2 }}>
                {approved.length === 0 && <Typography sx={{ fontSize: 12.5, color: '#9CA3AF' }}>No approved templates yet — create one in the Templates tab.</Typography>}
                {approved.map(t => (
                  <Box key={t.id} onClick={() => setSelectedTpl(t)} sx={{
                    p: 1.5, mb: 1, borderRadius: '10px', cursor: 'pointer',
                    border: `1.5px solid ${selectedTpl?.id === t.id ? ACCENT : 'rgba(0,0,0,0.08)'}`, bgcolor: selectedTpl?.id === t.id ? 'rgba(37,211,102,0.06)' : '#fff',
                  }}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Box sx={{ flex: 1 }}>
                        <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{t.name}</Typography>
                        <Typography sx={{ fontSize: 11, color: '#9CA3AF' }}>{t.category?.toLowerCase()} · {usd(rates[`${t.category?.toLowerCase()}_usd`] ?? rates.marketing_usd)} per message</Typography>
                      </Box>
                      {selectedTpl?.id === t.id && <CheckCircleOutlineIcon sx={{ color: ACCENT, fontSize: 18 }} />}
                    </Stack>
                  </Box>
                ))}
              </Box>

              <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#374151', mb: 1 }}>
                Recipients &nbsp;<Chip label={`${selected.length} selected`} size="small" sx={{ bgcolor: 'rgba(37,211,102,0.1)', color: ACCENT2, fontWeight: 700 }} />
              </Typography>
              <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}>
                <FormControl size="small" sx={{ flex: 1 }}>
                  <InputLabel>Filter</InputLabel>
                  <Select value={clientFilter} label="Filter" onChange={e => { setClientFilter(e.target.value); setSelected([]); }}>
                    <MenuItem value="all">All customers</MenuItem>
                    <MenuItem value="renewal_7">Renewal in next 7 days</MenuItem>
                    <MenuItem value="renewal_30">Renewal in next 30 days</MenuItem>
                    <MenuItem value="class_motor">Motor</MenuItem>
                    <MenuItem value="class_fire">Fire</MenuItem>
                    <MenuItem value="class_life">Life</MenuItem>
                    <MenuItem value="class_medical">Medical</MenuItem>
                    <MenuItem value="class_marine">Marine</MenuItem>
                  </Select>
                </FormControl>
                <TextField size="small" placeholder="Search" value={search} onChange={e => setSearch(e.target.value)} sx={{ flex: 1 }} />
              </Stack>
              <Box sx={{ maxHeight: 300, overflowY: 'auto', border: '1px solid rgba(0,0,0,0.08)', borderRadius: '10px', p: 1 }}>
                <FormControlLabel control={<Checkbox size="small" checked={selected.length === filtered.length && filtered.length > 0} onChange={toggleAll} sx={{ '&.Mui-checked': { color: ACCENT } }} />}
                  label={<Typography sx={{ fontSize: 12, fontWeight: 700 }}>Select all ({filtered.length})</Typography>} sx={{ mb: 0.5, px: 1 }} />
                {filtered.length === 0 ? <Typography sx={{ fontSize: 12, color: '#9CA3AF', px: 1, py: 1 }}>No customers match.</Typography> : filtered.map(c => (
                  <FormControlLabel key={c.phone}
                    control={<Checkbox size="small" checked={selected.includes(c.phone)} onChange={() => toggle(c.phone)} sx={{ '&.Mui-checked': { color: ACCENT } }} />}
                    label={<Box>
                      <Typography sx={{ fontSize: 12.5, fontWeight: 600 }}>{c.client_name || '—'}{isOptedOut(c.phone) && <Chip label="Unsubscribed" size="small" sx={{ ml: 0.8, fontSize: 9, height: 15, bgcolor: 'rgba(239,68,68,0.1)', color: '#ef4444' }} />}</Typography>
                      <Typography sx={{ fontSize: 11, color: '#9CA3AF' }}>+{c.phone} · {c.main_class || c.product || '—'}{c.policies > 1 ? ` · ${c.policies} policies` : ''}</Typography>
                    </Box>}
                    sx={{ display: 'flex', mb: 0.3, px: 0.5, borderRadius: '6px', '&:hover': { bgcolor: 'rgba(0,0,0,0.02)' } }} />
                ))}
              </Box>
              {noPhone > 0 && <Typography sx={{ fontSize: 11, color: '#9CA3AF', mt: 0.8 }}>{noPhone} policies have no valid mobile number and are not listed.</Typography>}
            </Box>

            <Box>
              <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#374151', mb: 1 }}>Preview</Typography>
              {selectedTpl ? (
                <>
                  <FormControl size="small" fullWidth sx={{ mb: 1.5 }}>
                    <InputLabel>Preview for</InputLabel>
                    <Select value={previewPhone} label="Preview for" onChange={e => setPreviewPhone(e.target.value)}>
                      <MenuItem value="">First customer in the list</MenuItem>
                      {filtered.slice(0, 30).map(c => <MenuItem key={c.phone} value={c.phone}>{c.client_name || c.phone}</MenuItem>)}
                    </Select>
                  </FormControl>
                  <Bubble header={selectedTpl.header} body={renderBody(selectedTpl.body, previewRec)} footer={selectedTpl.footer} />
                </>
              ) : <Bubble body="Choose an approved template to preview it." />}

              <Box sx={{ mt: 2.5, p: 2, borderRadius: '12px', bgcolor: 'rgba(37,211,102,0.05)', border: '1px solid rgba(37,211,102,0.15)' }}>
                <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#374151', mb: 1 }}>Campaign summary</Typography>
                {[
                  ['Template', selectedTpl ? `${selectedTpl.name} (${selectedTpl.category?.toLowerCase()})` : '—'],
                  ['Selected', `${targets.length} customers`],
                  ...(skippedOptout ? [['Unsubscribed (skipped)', `${skippedOptout}`]] : []),
                  ['Will be sent', `${sendable.length} messages`],
                  ['Estimated cost', selectedTpl ? `${usd(est.usd)} ≈ ${lkr(est.lkr)}` : '—'],
                ].map(([l, v]) => (
                  <Stack key={l} direction="row" justifyContent="space-between" sx={{ mb: 0.5 }}>
                    <Typography sx={{ fontSize: 12, color: '#6B7280' }}>{l}</Typography>
                    <Typography sx={{ fontSize: 12, fontWeight: 700 }}>{v}</Typography>
                  </Stack>
                ))}
                {dailyLimit !== null && dailyLimit !== Infinity && sendable.length > dailyLimit && (
                  <Alert severity="warning" sx={{ mt: 1, fontSize: 11.5 }}>
                    Your number can currently message {dailyLimit.toLocaleString()} different customers per 24 hours. Messages beyond that will fail — split the campaign over several days. The limit rises automatically as you send good-quality messages.
                  </Alert>
                )}
              </Box>
              <Button fullWidth variant="contained" startIcon={sending ? <CircularProgress size={16} color="inherit" /> : <SendIcon />}
                onClick={() => setConfirmOpen(true)} disabled={sending || !connected || !selectedTpl || sendable.length === 0 || !campaignName.trim()}
                sx={{ mt: 2, py: 1.3, fontSize: 14, fontWeight: 700, background: `linear-gradient(135deg,${ACCENT},${ACCENT2})` }}>
                {sending ? `Sending ${progress.done}/${progress.total}…` : `Send to ${sendable.length} customer${sendable.length !== 1 ? 's' : ''}`}
              </Button>
            </Box>
          </Box>
        </Box>
      )}

      {/* ── HISTORY ── */}
      {tab === 3 && (
        <Box>
          <Typography sx={{ fontWeight: 700, fontSize: 15, mb: 2 }}>Campaign history</Typography>
          {campaigns.length === 0 ? (
            <Box sx={{ textAlign: 'center', py: 6 }}>
              <HistoryIcon sx={{ fontSize: 40, color: 'rgba(37,211,102,0.2)', mb: 1 }} />
              <Typography sx={{ color: '#9CA3AF' }}>No campaigns sent yet.</Typography>
            </Box>
          ) : campaigns.map(c => {
            const api2 = c.channel === 'whatsapp_api';
            const s = { completed: ['#059669', 'rgba(16,185,129,0.08)', 'Completed'], partial: ['#d97706', 'rgba(245,158,11,0.08)', 'Partly failed'], failed: ['#ef4444', 'rgba(239,68,68,0.08)', 'Failed'], sending: ['#2563eb', 'rgba(37,99,235,0.08)', 'Sending'] }[c.status] || ['#059669', 'rgba(16,185,129,0.08)', c.status || 'Completed'];
            const date = c.created_at?.toDate?.()?.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) || '—';
            const stats = api2
              ? [['Sent', c.accepted ?? c.sent_count, '#374151'], ['Delivered', c.delivered || 0, '#059669'], ['Read', c.read || 0, '#2563eb'], ['Failed', c.failed || 0, '#ef4444']]
              : [['Sent', c.sent_count, '#059669'], ['Failed', c.failed_count, '#ef4444']];
            const cost = c.charged_usd || c.est_cost_usd || 0;
            return (
              <Card key={c.id} sx={{ mb: 1.5, border: '1px solid rgba(37,211,102,0.12)', cursor: api2 ? 'pointer' : 'default' }} onClick={() => api2 && setDetail(c)}>
                <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={1.5}>
                    <Box>
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
                        <Typography sx={{ fontWeight: 700, fontSize: 14 }}>{c.name}</Typography>
                        <Chip label={s[2]} size="small" sx={{ bgcolor: s[1], color: s[0], fontWeight: 700, fontSize: 10 }} />
                      </Stack>
                      <Typography sx={{ fontSize: 12, color: '#6B7280' }}>
                        {c.template_name} · {date} · By {c.created_by_name || '—'}
                        {api2 && <> · {c.charged_usd ? 'Charged' : 'Estimated'} <strong>{usd(cost)}</strong> ≈ {lkr(cost * rates.usd_lkr)}</>}
                      </Typography>
                    </Box>
                    <Stack direction="row" spacing={2} alignItems="center" sx={{ flexShrink: 0 }}>
                      {stats.map(([l, v, col]) => (
                        <Box key={l} sx={{ textAlign: 'center' }}>
                          <Typography sx={{ fontSize: 18, fontWeight: 800, color: col }}>{v ?? 0}</Typography>
                          <Typography sx={{ fontSize: 10, color: '#9CA3AF' }}>{l}</Typography>
                        </Box>
                      ))}
                    </Stack>
                  </Stack>
                </CardContent>
              </Card>
            );
          })}
        </Box>
      )}

      {/* ── REPLIES ── */}
      {tab === 4 && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { md: '3fr 2fr' }, gap: 3 }}>
          <Box>
            <Typography sx={{ fontWeight: 700, fontSize: 15, mb: 1 }}>Customer replies</Typography>
            <Typography sx={{ fontSize: 12, color: '#6B7280', mb: 2 }}>
              A reply opens a free 24-hour window: answer it from the WhatsApp Business app / Meta Business Suite inbox for that number. Replies of STOP unsubscribe automatically.
            </Typography>
            {inbox.length === 0 && <Typography sx={{ fontSize: 13, color: '#9CA3AF' }}>No replies yet.</Typography>}
            {inbox.map(m => (
              <Card key={m.id} sx={{ mb: 1, border: `1px solid ${m.status === 'New' ? 'rgba(37,211,102,0.4)' : 'rgba(0,0,0,0.06)'}` }}>
                <CardContent sx={{ p: 1.8, '&:last-child': { pb: 1.8 } }}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Typography sx={{ fontWeight: 700, fontSize: 13, flex: 1 }}>
                      {m.name || contacts.find(c => c.phone === m.from)?.client_name || `+${m.from}`}
                      <Box component="span" sx={{ color: '#9CA3AF', fontWeight: 400, fontSize: 11.5, ml: 1 }}>+{m.from} · {new Date(m.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Box>
                    </Typography>
                    {m.action && <Chip size="small" label={m.action} sx={{ fontSize: 10, bgcolor: m.action === 'unsubscribed' ? 'rgba(239,68,68,0.1)' : 'rgba(16,185,129,0.1)' }} />}
                    {m.status === 'New' && <Button size="small" onClick={() => updateDoc(doc(db, 'wa_inbox', m.id), { status: 'Seen', seen_by: userProfile?.full_name || '' }).catch(() => {})} sx={{ fontSize: 11, color: ACCENT2 }}>Mark seen</Button>}
                  </Stack>
                  <Typography sx={{ fontSize: 13, color: '#374151', whiteSpace: 'pre-line', mt: 0.5 }}>{m.text || `[${m.type}]`}</Typography>
                </CardContent>
              </Card>
            ))}
          </Box>
          <Box>
            <Typography sx={{ fontWeight: 700, fontSize: 15, mb: 1 }}>Unsubscribed numbers</Typography>
            <Typography sx={{ fontSize: 12, color: '#6B7280', mb: 1.5 }}>These customers never receive marketing templates. Utility messages (renewal reminders) still go to them.</Typography>
            <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}>
              <TextField size="small" placeholder="0771234567" value={manualOpt} onChange={e => setManualOpt(e.target.value)} sx={{ flex: 1 }} />
              <Button variant="outlined" onClick={addOptout} sx={{ borderColor: '#ef4444', color: '#ef4444' }}>Unsubscribe</Button>
            </Stack>
            {Object.values(optouts).filter(o => !o.resubscribed_at).map(o => (
              <Stack key={o.phone} direction="row" alignItems="center" sx={{ py: 0.6, borderBottom: '1px solid rgba(0,0,0,0.05)' }}>
                <Typography sx={{ fontSize: 12.5, flex: 1 }}>+{o.phone} {o.name && <Box component="span" sx={{ color: '#9CA3AF' }}>· {o.name}</Box>}<Box component="span" sx={{ color: '#9CA3AF', fontSize: 11 }}> · {o.via === 'reply' ? 'replied STOP' : `by ${o.by || 'staff'}`}</Box></Typography>
                <Tooltip title="Remove (only if the customer asked to receive offers again)">
                  <IconButton size="small" onClick={() => deleteDoc(doc(db, 'wa_optouts', o.phone)).catch(e => showToast(e.message, 'error'))}><DeleteOutlineIcon fontSize="small" /></IconButton>
                </Tooltip>
              </Stack>
            ))}
          </Box>
        </Box>
      )}

      {/* ── New template dialog ── */}
      <Dialog open={tplDialog} onClose={() => !tplSaving && setTplDialog(false)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>New WhatsApp template</DialogTitle>
        <DialogContent dividers>
          {tplFormErr && <Alert severity="error" sx={{ mb: 2 }}>{tplFormErr}</Alert>}
          <Box sx={{ display: 'grid', gridTemplateColumns: { md: '1fr 1fr' }, gap: 3 }}>
            <Box>
              <TextField size="small" fullWidth label="Template name (lowercase, underscores)" sx={{ mb: 2 }} value={tplForm.name} onChange={e => setTplForm(f => ({ ...f, name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') }))} />
              <Stack direction="row" spacing={1.5} sx={{ mb: 2 }}>
                <FormControl size="small" fullWidth>
                  <InputLabel>Category</InputLabel>
                  <Select value={tplForm.category} label="Category" onChange={e => setTplForm(f => ({ ...f, category: e.target.value }))}>
                    <MenuItem value="MARKETING">Marketing — greetings, offers ({usd(rates.marketing_usd)})</MenuItem>
                    <MenuItem value="UTILITY">Utility — renewal / policy reminders ({usd(rates.utility_usd)})</MenuItem>
                  </Select>
                </FormControl>
                <FormControl size="small" sx={{ minWidth: 120 }}>
                  <InputLabel>Language</InputLabel>
                  <Select value={tplForm.language} label="Language" onChange={e => setTplForm(f => ({ ...f, language: e.target.value }))}>
                    <MenuItem value="en">English</MenuItem><MenuItem value="si">Sinhala</MenuItem><MenuItem value="ta">Tamil</MenuItem>
                  </Select>
                </FormControl>
              </Stack>
              <TextField size="small" fullWidth label="Header (optional, bold first line)" sx={{ mb: 2 }} value={tplForm.header} onChange={e => setTplForm(f => ({ ...f, header: e.target.value }))} />
              <TextField fullWidth multiline rows={7} size="small" label="Message *" value={tplForm.body} onChange={e => setTplForm(f => ({ ...f, body: e.target.value }))} />
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1, mb: 2 }}>
                {Object.entries(VARIABLES).map(([k, v]) => (
                  <Chip key={k} size="small" label={`{{${k}}}`} title={v.label} onClick={() => setTplForm(f => ({ ...f, body: `${f.body}{{${k}}}` }))} sx={{ fontSize: 10.5, cursor: 'pointer' }} />
                ))}
              </Box>
              <TextField size="small" fullWidth label="Footer (optional)" value={tplForm.footer} onChange={e => setTplForm(f => ({ ...f, footer: e.target.value }))}
                helperText={tplForm.category === 'MARKETING' ? 'Keep "Reply STOP to unsubscribe" on marketing messages.' : ''} />
              {tplForm.category === 'UTILITY' && (
                <Alert severity="info" sx={{ mt: 2, fontSize: 11.5 }}>Utility templates must be about the customer's own policy (renewal, payment, documents) with no promotion. If Meta decides it is promotional it re-categorises it as Marketing.</Alert>
              )}
            </Box>
            <Box>
              <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#374151', mb: 1 }}>Preview</Typography>
              <Bubble header={tplForm.header} body={renderBody(tplForm.body, { client_name: 'Nimal Perera', policy_no: 'MC-2026-0412', policy_period_to: '2026-12-31', vehicle_number: 'CAB-1234', insurance_provider: 'Allianz Insurance Lanka', product: 'Motor' })} footer={tplForm.footer} />
            </Box>
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setTplDialog(false)} disabled={tplSaving} sx={{ color: '#6B7280' }}>Cancel</Button>
          <Button variant="contained" onClick={submitTpl} disabled={tplSaving || !tplForm.name || !tplForm.body}
            sx={{ background: `linear-gradient(135deg,${ACCENT},${ACCENT2})` }}>
            {tplSaving ? 'Submitting…' : 'Submit to Meta for approval'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ── Confirm send ── */}
      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>Send this campaign?</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: 14, mb: 1.5 }}>
            <strong>{sendable.length}</strong> WhatsApp messages using <strong>{selectedTpl?.name}</strong>.
          </Typography>
          <Box sx={{ p: 1.5, borderRadius: '10px', bgcolor: 'rgba(37,211,102,0.06)' }}>
            <Typography sx={{ fontSize: 13 }}>Estimated Meta charge: <strong>{usd(est.usd)}</strong> ≈ <strong>{lkr(est.lkr)}</strong></Typography>
            <Typography sx={{ fontSize: 11.5, color: '#6B7280' }}>{sendable.length} × {usd(est.rate_usd)} ({est.category}). You are only charged for messages that are delivered.</Typography>
          </Box>
          {skippedOptout > 0 && <Typography sx={{ fontSize: 12, color: '#6B7280', mt: 1 }}>{skippedOptout} unsubscribed customer(s) will be skipped.</Typography>}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setConfirmOpen(false)} sx={{ color: '#6B7280' }}>Cancel</Button>
          <Button variant="contained" onClick={sendCampaign} sx={{ background: `linear-gradient(135deg,${ACCENT},${ACCENT2})` }}>Send now</Button>
        </DialogActions>
      </Dialog>

      {/* ── Campaign detail ── */}
      <Dialog open={!!detail} onClose={() => setDetail(null)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>{detail?.name}</DialogTitle>
        <DialogContent dividers>
          {detail && (
            <Typography sx={{ fontSize: 12.5, color: '#6B7280', mb: 2 }}>
              {detail.template_name} · estimated {usd(detail.est_cost_usd)} · charged so far {usd(detail.charged_usd)} ≈ {lkr((detail.charged_usd || 0) * rates.usd_lkr)}
            </Typography>
          )}
          {detailRows.length === 0 && <Typography sx={{ fontSize: 13, color: '#9CA3AF' }}>No message records yet.</Typography>}
          {detailRows.sort((a, b) => String(a.customer).localeCompare(String(b.customer))).map(r => (
            <Stack key={r.id} direction="row" spacing={1} alignItems="center" sx={{ py: 0.6, borderBottom: '1px solid rgba(0,0,0,0.05)' }}>
              <Typography sx={{ fontSize: 12.5, flex: 1 }}>{r.customer || '—'} <Box component="span" sx={{ color: '#9CA3AF' }}>+{r.to}</Box></Typography>
              <Chip size="small" label={r.status} sx={{ fontSize: 10, bgcolor: r.status === 'failed' ? 'rgba(239,68,68,0.1)' : r.status === 'read' ? 'rgba(37,99,235,0.1)' : r.status === 'delivered' ? 'rgba(16,185,129,0.1)' : 'rgba(0,0,0,0.05)' }} />
              <Typography sx={{ fontSize: 11.5, color: '#6B7280', width: 90, textAlign: 'right' }}>{r.charged_usd !== undefined ? usd(r.charged_usd) : ''}</Typography>
              {r.error && <Tooltip title={r.error}><Typography sx={{ fontSize: 11, color: '#ef4444', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.error}</Typography></Tooltip>}
            </Stack>
          ))}
        </DialogContent>
        <DialogActions><Button onClick={() => setDetail(null)}>Close</Button></DialogActions>
      </Dialog>

      <Snackbar open={toast.open} autoHideDuration={7000} onClose={() => setToast(t => ({ ...t, open: false }))}>
        <Alert severity={toast.severity} variant="filled">{toast.msg}</Alert>
      </Snackbar>
    </Box>
  );
};

export default MarketingPage;
