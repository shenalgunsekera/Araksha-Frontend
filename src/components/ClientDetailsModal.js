import React, { useState } from 'react';
import { openFile, safeUrl } from '../storage';
import { OtherDocumentsList, readOtherDocs } from './OtherDocuments';
import { DependantsList, cleanDependants } from './Dependants';
import { liveOsDays } from '../utils/osDays';
import { liveCommission } from '../utils/commission';
import { PRODUCTS } from '../config/products';
import { db } from '../firebase';
import { collection, getDocs, doc, getDoc, query, where } from 'firebase/firestore';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Grid from '@mui/material/Grid';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Divider from '@mui/material/Divider';
import CircularProgress from '@mui/material/CircularProgress';
import Tabs from '@mui/material/Tabs';
import Tab from '@mui/material/Tab';

import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import Collapse from '@mui/material/Collapse';

const docFields = [
  { label:'Policyholder',     doc:'policyholder_doc_url',     text:'policyholder_text' },
  { label:'Proposal Form',    doc:'proposal_form_doc_url',    text:'proposal_form_text' },
  { label:'Quotation',        doc:'quotation_doc_url',        text:'quotation_text' },
  { label:'CR Copy',          doc:'cr_copy_doc_url',          text:'cr_copy_text' },
  { label:'Schedule',         doc:'schedule_doc_url',         text:'schedule_text' },
  { label:'Invoice / Debit',  doc:'invoice_doc_url',          text:'invoice_text' },
  { label:'Payment Receipt',  doc:'payment_receipt_doc_url',  text:'payment_receipt_text' },
  { label:'NIC / BR',         doc:'nic_br_doc_url',           text:'nic_br_text' },
];

const endoNum = (v) => parseFloat(String(v ?? '').replace(/,/g, '')) || 0;
const fmtSigned = (n) => `${n < 0 ? '-' : '+'}LKR ${Math.abs(n).toLocaleString()}`;

// Robustly read a stored money value: a number, a comma-separated string
// ("32,017.27"), currency text, or Excel scientific notation all parse cleanly
// so premiums never render as "LKR NaN".
const parseMoney = (v) => {
  if (typeof v === 'number') return v;
  if (v === null || v === undefined || v === '') return NaN;
  return Number(String(v).replace(/,/g, '').replace(/[^0-9.eE+-]/g, ''));
};
const fmtLKRv = (v) => {
  const n = parseMoney(v);
  return Number.isFinite(n) ? `LKR ${n.toLocaleString()}` : '—';
};
// Expand Excel scientific notation ("2.00E+11") in ID-type fields (NIC, BR, VAT)
// back to a plain digit string so long numbers read correctly instead of "2.00E+11".
const plainId = (v) => {
  const s = String(v ?? '').trim();
  if (/^[+-]?\d+(\.\d+)?[eE][+-]?\d+$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n.toLocaleString('fullwide', { useGrouping: false });
  }
  return v;
};

function Field({ label, value }) {
  const empty = value === null || value === undefined || value === '';
  return (
    <Box>
      <Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: 0.6, mb: 0.3 }}>
        {label}
      </Typography>
      {empty ? (
        <Typography sx={{ fontSize: 13, color: 'rgba(220,38,38,0.55)', fontStyle: 'italic', fontWeight: 500 }}>
          Not filled
        </Typography>
      ) : (
        <Typography sx={{ fontSize: 13.5, color: '#0A1A3E', fontWeight: 500, wordBreak: 'break-word' }}>
          {value}
        </Typography>
      )}
    </Box>
  );
}

function SubHeader({ title }) {
  return (
    <Grid item xs={12}>
      <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: 0.8, mb: -0.5, mt: 0.5 }}>
        {title}
      </Typography>
      <Divider sx={{ mb: 1, borderColor: 'rgba(56,163,224,0.15)' }} />
    </Grid>
  );
}

function FinancialRow({ label, value }) {
  const fmt = v => fmtLKRv(v);
  return (
    <Box sx={{ display:'flex', justifyContent:'space-between', alignItems:'center', py:1, borderBottom:'1px solid rgba(56,163,224,0.08)' }}>
      <Typography sx={{ fontSize:13, color:'#6B7280' }}>{label}</Typography>
      <Typography sx={{ fontSize:13, fontWeight:700, color:'#0A1A3E' }}>{fmt(value)}</Typography>
    </Box>
  );
}

function DocCard({ label, url, description }) {
  return (
    <Box sx={{
      p:1.5, borderRadius:'12px',
      border:`1px solid ${url ? 'rgba(56,163,224,0.25)' : 'rgba(0,0,0,0.06)'}`,
      bgcolor: url ? 'rgba(242,247,252,0.8)' : '#FAFAFA',
      transition:'all 0.2s ease',
      '&:hover': url ? { boxShadow:'0 4px 16px rgba(37,94,171,0.10)', transform:'translateY(-1px)' } : {},
    }}>
      <Box sx={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', mb:0.5 }}>
        <Typography sx={{ fontSize:12, fontWeight:700, color:'#374151' }}>{label}</Typography>
        {url && (
          <Link component="button" type="button" onClick={() => openFile(url)}
            sx={{ display:'flex', alignItems:'center', gap:0.3, fontSize:11, fontWeight:700, color:'#255EAB', textDecoration:'none',
                  background:'none', border:'none', cursor:'pointer', '&:hover':{ textDecoration:'underline' } }}>
            View <OpenInNewIcon sx={{ fontSize:11 }} />
          </Link>
        )}
      </Box>
      <Typography sx={{ fontSize:11, color: url ? '#38A3E0' : '#A9B6C8', fontWeight: url ? 500 : 400 }}>
        {url ? 'Document uploaded' : 'No document'}
      </Typography>
      {description && (
        <Typography sx={{ fontSize:11, color:'#6B7280', mt:0.5, fontStyle:'italic' }}>{description}</Typography>
      )}
    </Box>
  );
}

function fieldNameToLabel(name) {
  return name
    .replace(/^(cover_|clause_|fi_)/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
}

// Quotation form field names that differ from UW form field names
const UW_FIELD_ALIASES = {
  vehicle_no: 'vehicle_number',
  make: 'vehicle_make',
  model: 'vehicle_model',
};

const ClientDetailsModal = ({ client, onClose, onOpenClient }) => {
  const [exporting, setExporting] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);
  const contentRef = React.useRef(null);
  const [tab, setTab] = useState(0);
  const [expandedEndos, setExpandedEndos] = useState({}); // per-endorsement detail dropdown
  const toggleEndo = (id) => setExpandedEndos(m => ({ ...m, [id]: !m[id] }));

  // Endorsements — kept in local state so the modal (and its PDF/Excel) reflect
  // edits immediately; each change is also persisted to the client document.
  // Endorsements are read-only in the View modal — they are added / edited in the
  // Edit form (AddClientForm). Kept here so the modal + its PDF/Excel reflect them.
  const endorsements = Array.isArray(client?.endorsements) ? client.endorsements : [];

  // Custom products (Firestore) merged with built-ins so a custom-product policy
  // shows its own Risk / Coverage / Underwriting fields here and in the PDF/Excel.
  const [customProducts, setCustomProducts] = useState({});
  React.useEffect(() => {
    let alive = true;
    getDocs(collection(db, 'products')).then(snap => {
      if (!alive) return;
      const map = {};
      snap.forEach(d => { map[d.id] = { ...d.data() }; });
      setCustomProducts(map);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Commission rate schedules (per-product, per-date-range) from the admin
  // Commissions tab; passed to liveCommission so the displayed standard
  // commission uses the rate in force at this policy's start date.
  const [commissionSchedules, setCommissionSchedules] = useState({});
  React.useEffect(() => {
    let alive = true;
    getDoc(doc(db, 'settings', 'commission_rates')).then(snap => {
      if (alive && snap.exists()) setCommissionSchedules(snap.data().products || {});
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Renewal family — the original "New" policy (root) plus all its renewals, so the
  // view can show and link the whole chain regardless of which one is open.
  const [renewalKin, setRenewalKin] = useState([]);
  const [famExpanded, setFamExpanded] = useState(null); // null = auto (collapsed when big)
  const rootId = client ? (client.root_policy_id || client.id) : '';
  React.useEffect(() => {
    let alive = true;
    if (!rootId) { setRenewalKin([]); return; }
    (async () => {
      try {
        const [rootSnap, kidsSnap] = await Promise.all([
          getDoc(doc(db, 'clients', rootId)),
          getDocs(query(collection(db, 'clients'), where('root_policy_id', '==', rootId))),
        ]);
        const map = {};
        // NOTE: doc id must win over any stored `id` field, so spread data first.
        if (rootSnap.exists()) map[rootSnap.id] = { ...rootSnap.data(), id: rootSnap.id };
        kidsSnap.docs.forEach(d => { map[d.id] = { ...d.data(), id: d.id }; });
        if (client) map[client.id] = { ...(map[client.id] || {}), ...client, id: client.id }; // ensure the open one is included
        // Order the family by creation time — each renewal is made after the previous,
        // so this is the true chain order (earliest created = the original).
        const keyOf = (k) => {
          const s = k.created_at?.seconds != null ? k.created_at.seconds
            : (k.created_at ? Math.floor(new Date(k.created_at).getTime() / 1000) : 0);
          return String(s).padStart(14, '0') + '|' + String(k.policy_period_from || '');
        };
        const fam = Object.values(map).sort((a, b) => String(keyOf(a)).localeCompare(String(keyOf(b))));
        if (alive) setRenewalKin(fam);
      } catch { if (alive) setRenewalKin([]); }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootId]);

  if (!client) return null;

  const ALL_PRODUCTS = { ...PRODUCTS, ...customProducts };

  // Sum-insured currency (per policy) — format SI values with it.
  const siCur = client.sum_insured_currency || 'LKR';
  const fmtSI = v => { const n = parseMoney(v); return Number.isFinite(n) ? `${siCur} ${n.toLocaleString()}` : '—'; };

  // Revised totals = original policy value + cumulative endorsement deltas
  // The policy's main record already reflects the latest endorsement, so the
  // current client figures ARE the revised totals; the original is derived by
  // backing out the cumulative endorsement change.
  const sumDelta  = endorsements.reduce((a, e) => a + endoNum(e.sum_insured_change), 0);
  const premDelta = endorsements.reduce((a, e) => a + endoNum(e.total_premium_change) + endoNum(e.premium_change), 0);
  const commDelta = endorsements.reduce((a, e) => a + endoNum(e.commission_change), 0);
  const revisedSum  = endoNum(client.sum_insured);
  const revisedPrem = endoNum(client.total_invoice);
  const revisedComm = endoNum(client.commission_total);
  const origSum   = revisedSum  - sumDelta;
  const origPrem  = revisedPrem - premDelta;
  const origComm  = revisedComm - commDelta;

  const coverItems  = Object.entries(client).filter(([k, v]) => k.startsWith('cover_')  && v && v !== 'No');
  const clauseItems = Object.entries(client).filter(([k, v]) => k.startsWith('clause_') && v && v !== 'No');
  const fiItems     = Object.entries(client).filter(([k, v]) => k.startsWith('fi_')     && v && v !== 'No');

  // Parse insurer cover/clause responses stored as JSON strings
  const coverResponses  = (() => { try { return JSON.parse(client.cover_responses  || '{}'); } catch { return {}; } })();
  const clauseResponses = (() => { try { return JSON.parse(client.clause_responses || '{}'); } catch { return {}; } })();

  // Dynamic product field lookup — resolves all product-specific fields for this
  // client's product (built-in OR custom).
  const productKey    = Object.entries(ALL_PRODUCTS).find(([, v]) => v.label === client.product)?.[0]
                       || (ALL_PRODUCTS[client.product_key] ? client.product_key : undefined);
  const productFields = productKey ? (ALL_PRODUCTS[productKey].fields || []) : [];

  const riskInfoFields  = productFields.filter(f => f.section === 'Risk Information');
  const claimsHistFields = productFields.filter(f => f.section === 'Claims History');
  const uwInfoFields    = productFields.filter(f => f.section === 'Underwriting Information');
  const sumSubFields    = productFields.filter(f => f.section === 'Sum Insured' && f.name !== 'sum_insured' && f.type !== 'file');
  const prodDocFields   = productFields.filter(f => f.section === 'Document Uploads' && f.type === 'file');
  const extraDocCards   = prodDocFields.filter(df =>
    client[df.name] && typeof client[df.name] === 'string' && client[df.name].startsWith('http')
  );

  // Gets display value for a product config field from the client object,
  // using UW form name aliases where quotation and UW form use different names.
  const getFieldValue = (field) => {
    const alias = UW_FIELD_ALIASES[field.name];
    const raw = (alias && client[alias] != null && client[alias] !== '') ? client[alias] : client[field.name];
    if (raw === null || raw === undefined || raw === '' || raw === false) return null;
    if (Array.isArray(raw)) return raw.filter(Boolean).join(', ');
    return String(raw);
  };

  const generatePdf = async () => {
    setExporting(true);
    try {
      const { default: jsPDF }     = await import('jspdf');
      const { default: autoTable } = await import('jspdf-autotable');
      const pdf   = new jsPDF({ orientation:'portrait', unit:'mm', format:'a4' });
      const pw    = pdf.internal.pageSize.getWidth();
      const ph    = pdf.internal.pageSize.getHeight();
      const today = new Date().toLocaleDateString('en-GB', { day:'numeric', month:'long', year:'numeric' });
      const fmtLKR = v => fmtLKRv(v);

      const PDF_TABS = [
        { key:'overview',   label:'Overview'   },
        { key:'proposer',   label:'Proposer'   },
        { key:'policy',     label:'Policy'     },
        { key:'risk',       label:'Risk'       },
        { key:'coverage',   label:'Coverage'   },
        { key:'financials', label:'Financials' },
        { key:'commission', label:'Commission' },
        { key:'claims',     label:'Claims'     },
        { key:'endorsements', label:'Endorsements' },
        { key:'documents',  label:'Documents'  },
      ];
      const TAB_H = 8;
      const sectionPages = {};
      const pageToSection = {};
      let currentSection = 'overview';

      const startSec = key => {
        currentSection = key;
        const p = pdf.internal.getCurrentPageInfo().pageNumber;
        if (!sectionPages[key]) sectionPages[key] = p;
        if (!pageToSection[p])  pageToSection[p]  = key;
      };

      const drawHeader = () => {
        pdf.setFillColor(10,26,62);  pdf.rect(0,0,pw,20,'F');
        pdf.setFillColor(29,78,150); pdf.rect(0,20,pw,2.5,'F');
        pdf.setFontSize(11); pdf.setFont('helvetica','bold'); pdf.setTextColor(56,163,224);
        pdf.text('SAMSON INSURANCE BROKERS (PVT) LTD', pw/2, 9, {align:'center'});
        pdf.setFontSize(7.5); pdf.setFont('helvetica','normal'); pdf.setTextColor(148,163,184);
        pdf.text('INSURANCE BROKING & RISK MANAGEMENT  ·  SRI LANKA', pw/2, 15.5, {align:'center'});
      };

      const drawFooter = () => {
        const pn = pdf.internal.getCurrentPageInfo().pageNumber;
        const tp = pdf.internal.getNumberOfPages();
        pdf.setFillColor(10,26,62);  pdf.rect(0, ph-14, pw, 14, 'F');
        pdf.setFillColor(29,78,150); pdf.rect(0, ph-14, pw, 1,  'F');
        pdf.setFont('helvetica','bold'); pdf.setFontSize(7.5); pdf.setTextColor(56,163,224);
        pdf.text('Samson Insurance Brokers (Pvt) Ltd', 12, ph-8);
        pdf.setFont('helvetica','normal'); pdf.setFontSize(7); pdf.setTextColor(107,114,128);
        pdf.text(`Page ${pn} / ${tp}`, pw-12, ph-8, {align:'right'});
        pdf.setFont('helvetica','italic'); pdf.setFontSize(6.5); pdf.setTextColor(100,116,139);
        pdf.text(`Generated: ${today}  ·  CONFIDENTIAL`, pw/2, ph-3.5, {align:'center'});
      };

      drawHeader();
      pdf.setFillColor(249,250,251); pdf.rect(0, 22.5+TAB_H, pw, 13, 'F');
      pdf.setFontSize(10); pdf.setFont('helvetica','bold'); pdf.setTextColor(10,26,62);
      pdf.text('UNDERWRITING RECORD', 14, 30.5+TAB_H);
      pdf.setFontSize(7.5); pdf.setFont('helvetica','normal'); pdf.setTextColor(107,114,128);
      const fileRef = [client.araksha_ib_file_no && `File: ${client.araksha_ib_file_no}`, client.policy_no && `Policy: ${client.policy_no}`].filter(Boolean).join('   ·   ');
      if (fileRef) pdf.text(fileRef, pw-14, 30.5+TAB_H, {align:'right'});

      pdf.setFillColor(29,78,150); pdf.rect(0, 35.5+TAB_H, pw, 15, 'F');
      pdf.setFontSize(13); pdf.setFont('helvetica','bold'); pdf.setTextColor(255,255,255);
      pdf.text(client.client_name || '—', 14, 44.5+TAB_H);
      const tags = [client.main_class, client.product, client.customer_type].filter(Boolean);
      let tx = pw - 14;
      [...tags].reverse().forEach(t => {
        const tw = pdf.getTextWidth(t) + 10;
        tx -= tw;
        pdf.setFillColor(200,50,30);
        pdf.roundedRect(tx, 38.5+TAB_H, tw, 8, 2, 2, 'F');
        pdf.setFontSize(7); pdf.setFont('helvetica','bold'); pdf.setTextColor(255,255,255);
        pdf.text(t, tx+tw/2, 43.5+TAB_H, {align:'center'});
        tx -= 3;
      });

      let y = 55 + TAB_H;
      const tableOpts = (startY) => ({
        startY,
        columnStyles: { 0:{cellWidth:58, fontStyle:'bold', fillColor:[242,247,252], textColor:[55,65,81]}, 1:{textColor:[10,26,62]} },
        styles: { fontSize:9, cellPadding:{top:3,bottom:3,left:6,right:6}, lineColor:[255,220,200], lineWidth:0.1 },
        bodyStyles: { fillColor:[255,255,255] },
        alternateRowStyles: { fillColor:[255,252,250] },
        margin: { left:10, right:10, top:26+TAB_H, bottom:16 },
        didDrawPage: d => { if (d.pageNumber > 1) { drawHeader(); if (!pageToSection[d.pageNumber]) pageToSection[d.pageNumber] = currentSection; } },
      });

      const addSection = (sectionKey, title, rows) => {
        const filtered = rows.filter(r => r[1] && r[1] !== '—');
        if (!filtered.length) return;
        startSec(sectionKey);
        autoTable(pdf, {
          ...tableOpts(y),
          head: [[{ content:title, colSpan:2, styles:{fillColor:[10,26,62],textColor:[56,163,224],fontStyle:'bold',fontSize:8.5,cellPadding:{top:3.5,bottom:3.5,left:6,right:6}} }]],
          body: filtered,
        });
        y = pdf.lastAutoTable.finalY + 5;
      };

      addSection('overview', 'INTRODUCER', [
        ['Araksha IB File No.', client.araksha_ib_file_no],
        ['Manager',            client.manager],
        ['Introducer Code',    client.introducer_code],
        ['New / Renewal',      client.new_renewal || ((client.main_class === 'Marine' || /marine/i.test(client.product || '')) ? 'New' : '')],
      ]);
      addSection('overview', 'INSURANCE COMPANY', [
        ['Insurance Type',     client.insurance_type],
        ['Main Class',         client.main_class],
        ['Product',            client.product],
        ['Insurance Provider', client.insurance_provider],
        ['Branch',             client.branch],
      ]);

      addSection('proposer', 'PROPOSER DETAILS', [
        ['Customer Type',         client.customer_type],
        ['Client Name',           client.client_name],
        ['NIC / Passport No.',    client.nic_proof],
        ['Business Registration', client.business_registration],
        ['SVAT / VAT No.',        client.svat_proof],
        ['Street 1',              client.street1],
        ['Street 2',              client.street2],
        ['City',                  client.city],
        ['District',              client.district],
        ['Province',              client.province],
        ['Postal Code',           client.postal_code],
        ['Telephone',             client.telephone],
        ['Mobile No',             client.mobile_no],
        ['Email',                 client.email],
        ['Contact Person',        client.contact_person],
        ['Social Media',          client.social_media],
      ]);

      addSection('policy', 'PERIOD OF INSURANCE', [
        ['Policy No',             client.policy_no],
        ['Policy Type',           client.policy_type],
        ['Coverage',              client.coverage],
        ['Policy Period From',    client.policy_period_from],
        ['Policy Period To',      client.policy_period_to],
        ['Policy Days',           client.policy_days],
        ['O/S Days',              liveOsDays(client)],
        ['Credit Period',         client.credit_period],
        ['Quote Validity (days)', client.validity_days],
      ]);

      // Dynamic risk sections using PRODUCTS config
      const getRiskVal = (field) => {
        const alias = UW_FIELD_ALIASES[field.name];
        const raw = (alias && client[alias] != null && client[alias] !== '') ? client[alias] : client[field.name];
        if (!raw && raw !== 0) return null;
        if (Array.isArray(raw)) return raw.filter(Boolean).join(', ');
        return String(raw);
      };

      if (fiItems.length) addSection('risk', 'FINANCIAL INTEREST', fiItems.map(([k,v]) => [fieldNameToLabel(k), String(v)]));

      const pdfRiskRows = productFields.filter(f => f.section === 'Risk Information').map(f => [f.label, getRiskVal(f)]).filter(r => r[1]);
      if (pdfRiskRows.length) addSection('risk', 'RISK INFORMATION', pdfRiskRows);

      const pdfClaimsRows = productFields.filter(f => f.section === 'Claims History').map(f => [f.label, getRiskVal(f)]).filter(r => r[1]);
      if (pdfClaimsRows.length) addSection('risk', 'CLAIMS HISTORY', pdfClaimsRows);

      const pdfUwRows = productFields.filter(f => f.section === 'Underwriting Information').map(f => [f.label, getRiskVal(f)]).filter(r => r[1]);
      if (pdfUwRows.length) addSection('risk', 'UNDERWRITING INFORMATION', pdfUwRows);

      // Sum Insured breakdown then total (in the policy's currency)
      const pdfSumSubRows = productFields.filter(f => f.section === 'Sum Insured' && f.name !== 'sum_insured' && f.type !== 'file').map(f => [f.label, getRiskVal(f) ? fmtSI(getRiskVal(f)) : null]).filter(r => r[1] && r[1] !== '—');
      if (pdfSumSubRows.length) addSection('coverage', 'SUM INSURED BREAKDOWN', pdfSumSubRows);
      addSection('coverage', 'SUM INSURED', [['Currency', siCur], ['Sum Insured (Total)', fmtSI(client.sum_insured)]]);
      if (coverItems.length)  addSection('coverage', 'COVERS REQUIRED',   coverItems.map(([k,v]) => [fieldNameToLabel(k), String(v)]));
      if (clauseItems.length) addSection('coverage', 'ADDITIONAL CLAUSES', clauseItems.map(([k,v]) => [fieldNameToLabel(k), String(v)]));

      startSec('financials');
      const finRows = [
        ['Basic Premium',    fmtLKR(client.basic_premium)],
        ['SRCC Premium',    fmtLKR(client.srcc_premium)],
        ['Terrorism Cover (TC)', fmtLKR(client.tc_premium)],
        ['Cess',                 fmtLKR(client.cess)],
        ['NBL',             fmtLKR(client.nbl)],
        ['SSC Levy',        fmtLKR(client.ssc_levy)],
        ['Other Premium',   fmtLKR(client.other_premium)],
        ['Net Premium',     fmtLKR(client.net_premium)],
        ['Stamp Duty',      fmtLKR(client.stamp_duty)],
        ['Admin Fees',      fmtLKR(client.admin_fees)],
        ['Road Safety Fee', fmtLKR(client.road_safety_fee)],
        ['Policy Fee',      fmtLKR(client.policy_fee)],
        ['VAT',             fmtLKR(client.vat_fee)],
      ].filter(r => r[1] !== '—');

      if (finRows.length || client.total_invoice) {
        autoTable(pdf, {
          ...tableOpts(y),
          head: [[{ content:'PREMIUM', colSpan:2, styles:{fillColor:[10,26,62],textColor:[56,163,224],fontStyle:'bold',fontSize:8.5,cellPadding:{top:3.5,bottom:3.5,left:6,right:6}} }]],
          body: [...finRows, [
            { content:'TOTAL PREMIUM', styles:{fontStyle:'bold',fontSize:10.5,fillColor:[29,78,150],textColor:[255,255,255],cellPadding:{top:5,bottom:5,left:6,right:6}} },
            { content: fmtLKR(client.total_invoice), styles:{fontStyle:'bold',fontSize:10.5,fillColor:[29,78,150],textColor:[255,255,255],halign:'right',cellPadding:{top:5,bottom:5,left:6,right:6}} },
          ]],
          columnStyles: { 0:{cellWidth:65,fontStyle:'bold',fillColor:[242,247,252],textColor:[55,65,81]}, 1:{halign:'right',textColor:[10,26,62]} },
          styles: { fontSize:9, cellPadding:{top:3,bottom:3,left:6,right:6}, lineColor:[255,220,200], lineWidth:0.1 },
          bodyStyles: { fillColor:[255,255,255] },
          alternateRowStyles: { fillColor:[255,252,250] },
          margin: { left:10, right:10, top:26, bottom:16 },
          didDrawPage: d => { if (d.pageNumber > 1) drawHeader(); },
        });
        y = pdf.lastAutoTable.finalY + 5;
      }

      addSection('financials', 'DEDUCTIBLES', [
        ['Deductible', client.deductible],
        ['Excesses',   client.excesses],
      ]);

      addSection('commission', 'COMMISSION', [
        ['Commission Type',         client.commission_type],
        ['Commission %',            client.commission_pct],
        ['Commission Basic',        client.commission_basic ? fmtLKR(client.commission_basic) : null],
        ['Commission SRCC',         client.commission_srcc  ? fmtLKR(client.commission_srcc)  : null],
        ['Commission TC',           client.commission_tc    ? fmtLKR(client.commission_tc)    : null],
        ['Total Commission',        client.commission_total ? fmtLKR(client.commission_total) : null],
        ['Commission Method',       client.commission_paid_method],
        ['Commission Receive Date', client.commission_receive_date],
        ['Commission Amount Received',  client.commission_amount_paid ? fmtLKR(client.commission_amount_paid) : null],
        ['Commission VAT',          client.commission_vat ? fmtLKR(client.commission_vat) : null],
      ]);
      addSection('commission', 'PAYMENT', [
        ['Payment Status',  client.payment_status],
        ['Amount Received', client.amount_received ? fmtLKR(client.amount_received) : null],
        ['Payment Date',    client.payment_date],
        ['Payment Method',  client.payment_method],
        ['Cheque / Slip No.', client.cheque_slip_no],
        ['Receipt No.',     client.receipt_no],
        ['Debit Note No.',  client.debit_note_no],
        ['Debit Note Date', client.debit_note_date],
      ]);

      addSection('claims', 'CLAIMS', [
        ['Claim Paid?',             client.claim_paid],
        ['Date of Claim',           client.claim_date],
        ['Claim Amount',            client.claim_amount ? fmtLKR(client.claim_amount) : null],
        ['Settled Amount',          client.claim_settled ? fmtLKR(client.claim_settled) : null],
        ['Repudiation Reasons',     client.repudiation_reasons],
        ['Partial Payment Reasons', client.partial_payment_reasons],
      ]);

      // Endorsements — revised totals summary + change log
      if (endorsements.length > 0) {
        startSec('endorsements');
        addSection('endorsements', 'REVISED TOTALS (AFTER ENDORSEMENTS)', [
          ['Sum Insured', `${fmtLKR(origSum)}  ->  ${fmtLKR(revisedSum)}${sumDelta ? `  (${fmtSigned(sumDelta)})` : ''}`],
          ['Total Premium', `${fmtLKR(origPrem)}  ->  ${fmtLKR(revisedPrem)}${premDelta ? `  (${fmtSigned(premDelta)})` : ''}`],
          ['Total Commission', `${fmtLKR(origComm)}  ->  ${fmtLKR(revisedComm)}${commDelta ? `  (${fmtSigned(commDelta)})` : ''}`],
        ]);
        autoTable(pdf, {
          startY: y,
          head: [[
            { content: 'ENDORSEMENT LOG', colSpan: 9, styles: { fillColor: [10,26,62], textColor: [56,163,224], fontStyle: 'bold', fontSize: 8.5, cellPadding: { top:3.5, bottom:3.5, left:6, right:6 } } },
          ], [
            { content: '#' }, { content: 'Effective' }, { content: 'Type' }, { content: 'Description' },
            { content: 'Sum Insured' }, { content: 'Premium' }, { content: 'Commission' }, { content: 'Paid' }, { content: 'Paid Date' },
          ]],
          body: endorsements.map(e => {
            const premChange = endoNum(e.total_premium_change) + endoNum(e.premium_change);
            return [
              String(e.endorsement_no),
              e.effective_date || '—',
              e.type || '—',
              e.description || '—',
              endoNum(e.sum_insured_change) ? fmtSigned(endoNum(e.sum_insured_change)) : '—',
              premChange ? fmtSigned(premChange) : '—',
              endoNum(e.commission_change) ? fmtSigned(endoNum(e.commission_change)) : '—',
              endoNum(e.amount_paid) ? fmtLKR(endoNum(e.amount_paid)) : '—',
              e.amount_paid_date || '—',
            ];
          }),
          headStyles: { fillColor: [124,58,237], textColor: [255,255,255], fontStyle: 'bold', fontSize: 7.5 },
          columnStyles: { 0:{cellWidth:8, halign:'center'}, 1:{cellWidth:20}, 2:{cellWidth:26}, 4:{halign:'right'}, 5:{halign:'right'}, 6:{halign:'right'}, 7:{halign:'right'}, 8:{cellWidth:20} },
          styles: { fontSize: 8, cellPadding: { top:3, bottom:3, left:5, right:5 }, lineColor: [225,215,245], lineWidth: 0.1, overflow: 'linebreak' },
          bodyStyles: { fillColor: [255,255,255] },
          alternateRowStyles: { fillColor: [250,248,255] },
          margin: { left:10, right:10, top:26+TAB_H, bottom:16 },
          didDrawPage: d => { if (d.pageNumber > 1) { drawHeader(); if (!pageToSection[d.pageNumber]) pageToSection[d.pageNumber] = 'endorsements'; } },
        });
        y = pdf.lastAutoTable.finalY + 5;
      }

      // Documents — product-specific docs first, then standard UW docs
      const allPdfDocs = [
        ...extraDocCards.map(df => ({ label: df.label, doc: df.name, text: null })),
        ...docFields.filter(df => client[df.doc]),
        ...readOtherDocs(client.other_documents).map(d => ({ label: d.label, url: d.url, text: null })),
      ];
      if (allPdfDocs.length > 0) {
        pdf.addPage(); drawHeader(); startSec('documents');
        const margL = 10, gap = 8, cols = 2;
        const colW = (pw - margL*2 - gap*(cols-1)) / cols;
        const imgMaxH = 110, labelH = 14, cellH = labelH + imgMaxH + 8;
        let docY = 22.5 + TAB_H + 6, docCol = 0;

        const addDocPageHdr = (title) => {
          pdf.setFillColor(10,26,62); pdf.rect(margL, docY, pw-margL*2, 9, 'F');
          pdf.setFontSize(8.5); pdf.setFont('helvetica','bold'); pdf.setTextColor(56,163,224);
          pdf.text(title, pw/2, docY+6, {align:'center'});
          docY += 13;
        };
        addDocPageHdr('UPLOADED DOCUMENTS');

        for (const df of allPdfDocs) {
          if (docY + cellH > ph - 18) { pdf.addPage(); drawHeader(); docY = 28; docCol = 0; addDocPageHdr('UPLOADED DOCUMENTS (cont.)'); }
          const cx = margL + docCol*(colW+gap);
          pdf.setFontSize(8.5); pdf.setFont('helvetica','bold'); pdf.setTextColor(10,26,62);
          pdf.text(df.label, cx, docY+5);
          const note = df.text ? client[df.text] : null;
          if (note) { pdf.setFontSize(7); pdf.setFont('helvetica','normal'); pdf.setTextColor(107,114,128); pdf.text(note, cx, docY+10, {maxWidth:colW}); }
          const imgY = docY + labelH;
          const url  = df.url || client[df.doc];
          const isPdf = /\.pdf(\?|$)/i.test(url);
          const isImg = !isPdf && /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(url);
          pdf.setFillColor(245,247,250); pdf.rect(cx, imgY, colW, imgMaxH, 'F');
          pdf.setDrawColor(210,215,225); pdf.setLineWidth(0.3); pdf.rect(cx, imgY, colW, imgMaxH, 'S');
          if (isImg) {
            try {
              const res = await fetch(url); if (!res.ok) throw new Error('fetch');
              const blob = await res.blob();
              const b64 = await new Promise((res2, rej) => { const r = new FileReader(); r.onload = () => res2(r.result); r.onerror = rej; r.readAsDataURL(blob); });
              if (!b64.startsWith('data:image/')) throw new Error('not image');
              const dims = await new Promise(res2 => { const img = new window.Image(); img.onload = () => res2({w:img.naturalWidth,h:img.naturalHeight}); img.onerror = () => res2({w:4,h:3}); img.src = b64; });
              const aspect = dims.w/dims.h;
              const bW = colW-6, bH = imgMaxH-6; let dw=bW, dh=dw/aspect; if(dh>bH){dh=bH;dw=dh*aspect;}
              const fmt = /\.png(\?|$)/i.test(url) ? 'PNG' : 'JPEG';
              pdf.addImage(b64, fmt, cx+(colW-dw)/2, imgY+(imgMaxH-dh)/2, dw, dh, undefined, 'FAST');
            } catch {
              pdf.setFontSize(8); pdf.setFont('helvetica','bold'); pdf.setTextColor(107,114,128);
              pdf.text('Image unavailable', cx+colW/2, imgY+imgMaxH/2-4, {align:'center'});
              pdf.setFontSize(7); pdf.setFont('helvetica','normal'); pdf.text('Click below to view online', cx+colW/2, imgY+imgMaxH/2+4, {align:'center'});
              pdf.setTextColor(99,102,241); pdf.textWithLink('Open document ↗', cx+colW/2, imgY+imgMaxH/2+12, {align:'center', url});
            }
          } else {
            const midY = imgY + imgMaxH/2;
            pdf.setFillColor(238,242,255); pdf.roundedRect(cx+colW/2-18, midY-24, 36, 16, 3, 3, 'F');
            pdf.setFontSize(10); pdf.setFont('helvetica','bold'); pdf.setTextColor(99,102,241); pdf.text('PDF', cx+colW/2, midY-13, {align:'center'});
            pdf.setFontSize(8); pdf.setFont('helvetica','bold'); pdf.setTextColor(55,65,81); pdf.text(df.label, cx+colW/2, midY-2, {align:'center'});
            pdf.setFontSize(7); pdf.setFont('helvetica','normal'); pdf.setTextColor(107,114,128); pdf.text('Click to open document', cx+colW/2, midY+8, {align:'center'});
            pdf.setFontSize(8); pdf.setFont('helvetica','bold'); pdf.setTextColor(99,102,241); pdf.textWithLink('Open ↗', cx+colW/2, midY+18, {align:'center', url});
            pdf.link(cx+colW/2-15, midY+13, 30, 7, {url});
          }
          docCol++;
          if (docCol >= cols) { docCol = 0; docY += cellH; }
        }
      }

      const total = pdf.internal.getNumberOfPages();
      const tabW  = pw / PDF_TABS.length;
      for (let i = 1; i <= total; i++) {
        pdf.setPage(i);
        const active = pageToSection[i] || 'overview';
        pdf.setFillColor(22,26,48); pdf.rect(0, 22.5, pw, TAB_H, 'F');
        PDF_TABS.forEach((t, idx) => {
          const tabX = idx * tabW, isAct = t.key === active;
          if (isAct) { pdf.setFillColor(29,78,150); pdf.rect(tabX, 22.5+TAB_H-1.5, tabW, 1.5, 'F'); }
          pdf.setFontSize(5.5); pdf.setFont('helvetica', isAct ? 'bold' : 'normal');
          const [r,g,b] = isAct ? [255,255,255] : [148,163,184];
          pdf.setTextColor(r,g,b);
          pdf.text(t.label, tabX+tabW/2, 22.5+TAB_H/2+1.5, {align:'center'});
          if (sectionPages[t.key] && sectionPages[t.key] !== i) pdf.link(tabX, 22.5, tabW, TAB_H, {pageNumber:sectionPages[t.key]});
        });
        drawFooter();
      }

      const safeName = (client.client_name || 'Client').replace(/\s+/g,'_').replace(/[^\w-]/g,'');
      const safeRef  = (client.policy_no || client.araksha_ib_file_no || 'Record').replace(/[^\w-]/g,'');
      pdf.save(`Araksha_${safeName}_${safeRef}.pdf`);
    } catch (err) {
      console.error('PDF export error:', err);
    }
    setExporting(false);
  };

  /* ── Excel export — underwriting record + endorsements ─────────────────── */
  const exportExcel = async () => {
    setExportingXlsx(true);
    try {
      const { default: ExcelJS } = await import('exceljs');
      const wb = new ExcelJS.Workbook();
      const xfmt = v => (v === null || v === undefined || v === '' || v === false) ? '' : (Array.isArray(v) ? v.filter(Boolean).join(', ') : String(v));

      const ws = wb.addWorksheet('Underwriting Record');
      ws.columns = [{ width: 34 }, { width: 60 }];

      const titleRow = ws.addRow([`${client.client_name || 'Client'} — Underwriting Record`, '']);
      ws.mergeCells(titleRow.number, 1, titleRow.number, 2);
      titleRow.getCell(1).font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
      titleRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0A1A3E' } };
      titleRow.getCell(1).alignment = { vertical: 'middle' };
      titleRow.height = 24;
      ws.addRow([]);

      const addSheetSection = (title, rows) => {
        const filtered = rows.filter(r => xfmt(r[1]) !== '');
        if (!filtered.length) return;
        const hr = ws.addRow([title, '']);
        ws.mergeCells(hr.number, 1, hr.number, 2);
        hr.getCell(1).font = { bold: true, size: 11, color: { argb: 'FF38A3E0' } };
        hr.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0A1A3E' } };
        filtered.forEach(([label, value]) => {
          const r = ws.addRow([label, xfmt(value)]);
          r.getCell(1).font = { bold: true, color: { argb: 'FF374151' } };
          r.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F7FC' } };
          r.getCell(2).alignment = { wrapText: true };
        });
        ws.addRow([]);
      };

      const getRiskVal = (field) => {
        const alias = UW_FIELD_ALIASES[field.name];
        const raw = (alias && client[alias] != null && client[alias] !== '') ? client[alias] : client[field.name];
        return xfmt(raw);
      };

      addSheetSection('INTRODUCER', [
        ['Araksha IB File No.', client.araksha_ib_file_no], ['Manager', client.manager], ['Introducer Code', client.introducer_code],
        ['New / Renewal', client.new_renewal || ((client.main_class === 'Marine' || /marine/i.test(client.product || '')) ? 'New' : '')],
      ]);
      addSheetSection('INSURANCE COMPANY', [
        ['Insurance Type', client.insurance_type], ['Main Class', client.main_class], ['Product', client.product],
        ['Insurance Provider', client.insurance_provider], ['Branch', client.branch],
      ]);
      addSheetSection('PROPOSER DETAILS', [
        ['Customer Type', client.customer_type],
        ['Client Name', client.client_name], ['NIC / Passport No.', client.nic_proof], ['Business Registration', client.business_registration],
        ['SVAT / VAT No.', client.svat_proof], ['Street 1', client.street1], ['Street 2', client.street2],
        ['City', client.city], ['District', client.district], ['Province', client.province], ['Postal Code', client.postal_code],
        ['Telephone', client.telephone], ['Mobile No', client.mobile_no], ['Email', client.email],
        ['Contact Person', client.contact_person], ['Social Media', client.social_media],
      ]);
      addSheetSection('PERIOD OF INSURANCE', [
        ['Policy No', client.policy_no], ['Policy Type', client.policy_type], ['Coverage', client.coverage],
        ['Policy Period From', client.policy_period_from], ['Policy Period To', client.policy_period_to],
        ['Policy Days', client.policy_days], ['O/S Days', liveOsDays(client)], ['Credit Period', client.credit_period],
        ['Quote Validity (days)', client.validity_days],
      ]);
      if (fiItems.length) addSheetSection('FINANCIAL INTEREST', fiItems.map(([k, v]) => [fieldNameToLabel(k), v]));
      addSheetSection('RISK INFORMATION', riskInfoFields.map(f => [f.label, getRiskVal(f)]));
      addSheetSection('CLAIMS HISTORY', claimsHistFields.map(f => [f.label, getRiskVal(f)]));
      addSheetSection('UNDERWRITING INFORMATION', uwInfoFields.map(f => [f.label, getRiskVal(f)]));
      addSheetSection('SUM INSURED', [
        ['Currency', siCur],
        ...sumSubFields.map(f => [f.label, getRiskVal(f)]),
        ['Sum Insured (Total)', client.sum_insured],
      ]);
      if (coverItems.length) addSheetSection('COVERS REQUIRED', coverItems.map(([k, v]) => [fieldNameToLabel(k), v]));
      if (clauseItems.length) addSheetSection('ADDITIONAL CLAUSES', clauseItems.map(([k, v]) => [fieldNameToLabel(k), v]));
      addSheetSection('PREMIUM', [
        ['Basic Premium', client.basic_premium], ['SRCC Premium', client.srcc_premium], ['TC Premium', client.tc_premium],
        ['Cess', client.cess], ['NBL', client.nbl], ['SSC Levy', client.ssc_levy], ['Other Premium', client.other_premium],
        ['Net Premium', client.net_premium], ['Stamp Duty', client.stamp_duty], ['Admin Fees', client.admin_fees],
        ['Road Safety Fee', client.road_safety_fee], ['Policy Fee', client.policy_fee], ['VAT', client.vat_fee],
        ['Total Premium', client.total_invoice], ['Deductible', client.deductible], ['Excesses', client.excesses],
      ]);
      addSheetSection('COMMISSION', [
        ['Commission Type', client.commission_type], ['Basic Commission %', client.commission_pct],
        ['Special Rate (+/- %)', client.commission_special_rate], ['Commission Basic', client.commission_basic],
        ['Commission SRCC', client.commission_srcc], ['Commission TC', client.commission_tc],
        ['Special Adjustment', client.commission_special_amount], ['Total Commission', client.commission_total],
        ['Commission Method', client.commission_paid_method], ['Receive Date', client.commission_receive_date],
        ['Commission Amount Received', client.commission_amount_paid], ['Commission VAT', client.commission_vat],
      ]);
      addSheetSection('PAYMENT', [
        ['Payment Status', client.payment_status], ['Amount Received', client.amount_received], ['Payment Date', client.payment_date],
        ['Payment Method', client.payment_method], ['Cheque / Slip No.', client.cheque_slip_no], ['Receipt No.', client.receipt_no],
        ['Debit Note No.', client.debit_note_no], ['Debit Note Date', client.debit_note_date],
      ]);
      addSheetSection('CLAIMS', [
        ['Claim Paid?', client.claim_paid], ['Date of Claim', client.claim_date], ['Claim Amount', client.claim_amount],
        ['Settled Amount', client.claim_settled], ['Repudiation Reasons', client.repudiation_reasons], ['Partial Payment Reasons', client.partial_payment_reasons],
      ]);

      // Endorsements sheet
      if (endorsements.length > 0) {
        const es = wb.addWorksheet('Endorsements');
        es.columns = [
          { header: '#', width: 6 }, { header: 'Effective Date', width: 16 }, { header: 'Type', width: 24 },
          { header: 'Description', width: 50 }, { header: 'Sum Insured Δ', width: 16 }, { header: 'Premium Δ', width: 16 },
          { header: 'Commission Δ', width: 16 }, { header: 'Amount Paid', width: 16 }, { header: 'Paid Date', width: 16 }, { header: 'Recorded By', width: 20 },
        ];
        es.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        es.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7C3AED' } };
        endorsements.forEach(e => {
          es.addRow([
            e.endorsement_no, e.effective_date || '', e.type || '', e.description || '',
            endoNum(e.sum_insured_change) || '', (endoNum(e.total_premium_change) + endoNum(e.premium_change)) || '', endoNum(e.commission_change) || '', endoNum(e.amount_paid) || '', e.amount_paid_date || '', e.created_by || '',
          ]);
        });
        es.addRow([]);
        const totalsHdr = es.addRow(['REVISED TOTALS', '', '', '', 'Original', 'Change', 'Revised', '']);
        totalsHdr.font = { bold: true };
        es.addRow(['Sum Insured', '', '', '', origSum, sumDelta, revisedSum, '']);
        es.addRow(['Total Premium', '', '', '', origPrem, premDelta, revisedPrem, '']);
        es.addRow(['Total Commission', '', '', '', origComm, commDelta, revisedComm, '']);
      }

      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const safeName = (client.client_name || 'Client').replace(/\s+/g, '_').replace(/[^\w-]/g, '');
      const safeRef = (client.policy_no || client.araksha_ib_file_no || 'Record').replace(/[^\w-]/g, '');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `Araksha_${safeName}_${safeRef}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } catch (err) {
      console.error('Excel export error:', err);
    }
    setExportingXlsx(false);
  };

  const fmtLKR = v => { const n = parseMoney(v); return Number.isFinite(n) ? `LKR ${n.toLocaleString()}` : null; };

  const renderSection = (sec) => {
    switch (sec) {
      case 0: /* Introducer */
        return (
          <Grid container spacing={2.5}>
            <Grid item xs={12} sm={6} md={4}><Field label="Araksha IB File No." value={client.araksha_ib_file_no} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Manager"            value={client.manager} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Introducer Code"    value={client.introducer_code} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="New / Renewal"      value={client.new_renewal || ((client.main_class === 'Marine' || /marine/i.test(client.product || '')) ? 'New' : '')} /></Grid>
          </Grid>
        );
      case 11: /* Insurance Company */
        return (
          <Grid container spacing={2.5}>
            <Grid item xs={12} sm={6} md={4}><Field label="Insurance Type"      value={client.insurance_type} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Main Class"         value={client.main_class} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Product"            value={client.product} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Insurance Provider" value={client.insurance_provider} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Branch"             value={client.branch} /></Grid>
          </Grid>
        );
      case 1: /* Proposer Details */
        return (
          <Grid container spacing={2.5}>
            <Grid item xs={12} sm={6} md={4}><Field label="Customer Type"         value={client.customer_type} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Client Name"           value={client.client_name} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="NIC / Passport No."    value={plainId(client.nic_proof)} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Business Registration" value={plainId(client.business_registration)} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="SVAT / VAT No."        value={plainId(client.svat_proof)} /></Grid>
            <Grid item xs={12} sm={6}       ><Field label="Street 1"              value={client.street1} /></Grid>
            <Grid item xs={12} sm={6}       ><Field label="Street 2"              value={client.street2} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="City"                  value={client.city} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="District"              value={client.district} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Province"              value={client.province} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Postal Code"           value={client.postal_code} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Telephone"             value={client.telephone} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Mobile No"             value={client.mobile_no} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Email"                 value={client.email} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Contact Person"        value={client.contact_person} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Social Media"          value={client.social_media} /></Grid>
            {cleanDependants(client.dependants).length > 0 && (
              <>
                <SubHeader title={`Dependants (${cleanDependants(client.dependants).length})`} />
                <Grid item xs={12}><DependantsList value={client.dependants} /></Grid>
              </>
            )}
          </Grid>
        );
      case 2: /* Period of Insurance */
        return (
          <Grid container spacing={2.5}>
            <Grid item xs={12} sm={6} md={4}><Field label="Policy No"             value={client.policy_no} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Policy Type"           value={client.policy_type} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Coverage"              value={client.coverage} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Policy Period From"    value={client.policy_period_from} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Policy Period To"      value={client.policy_period_to} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Policy Days"           value={client.policy_days} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="O/S Days"              value={liveOsDays(client)} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Credit Period"         value={client.credit_period} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Quote Validity (days)" value={client.validity_days} /></Grid>
          </Grid>
        );
      case 3: /* Risk — Financial Interest + Product Risk Fields + Claims History + Underwriting Info */
        return (
          <Grid container spacing={2.5}>
            {fiItems.length > 0 && (
              <>
                <SubHeader title="Financial Interest" />
                {fiItems.map(([k, v]) => (
                  <Grid item xs={12} sm={6} md={4} key={k}><Field label={fieldNameToLabel(k)} value={String(v)} /></Grid>
                ))}
              </>
            )}
            {riskInfoFields.length > 0 && riskInfoFields.some(f => getFieldValue(f)) && (
              <>
                <SubHeader title="Risk Information" />
                {riskInfoFields.map(f => {
                  const v = getFieldValue(f);
                  return v ? <Grid item xs={12} sm={6} md={4} key={f.name}><Field label={f.label} value={v} /></Grid> : null;
                })}
              </>
            )}
            {claimsHistFields.length > 0 && claimsHistFields.some(f => getFieldValue(f)) && (
              <>
                <SubHeader title="Claims History" />
                {claimsHistFields.map(f => {
                  const v = getFieldValue(f);
                  return v ? <Grid item xs={12} sm={6} md={4} key={f.name}><Field label={f.label} value={v} /></Grid> : null;
                })}
              </>
            )}
            {uwInfoFields.length > 0 && uwInfoFields.some(f => getFieldValue(f)) && (
              <>
                <SubHeader title="Underwriting Information" />
                {uwInfoFields.map(f => {
                  const v = getFieldValue(f);
                  return v ? <Grid item xs={12} sm={6} md={4} key={f.name}><Field label={f.label} value={v} /></Grid> : null;
                })}
              </>
            )}
            {!fiItems.length && !riskInfoFields.some(f => getFieldValue(f)) && !claimsHistFields.some(f => getFieldValue(f)) && !uwInfoFields.some(f => getFieldValue(f)) && (
              <Grid item xs={12}>
                <Typography sx={{ color: '#9CA3AF', fontSize: 13 }}>No risk information recorded.</Typography>
              </Grid>
            )}
          </Grid>
        );
      case 4: /* Coverage — Sum Insured + Covers + Clauses */
        return (
          <Grid container spacing={2.5}>
            <SubHeader title="Sum Insured" />
            <Grid item xs={12} sm={6} md={4}><Field label="Currency" value={siCur} /></Grid>
            {sumSubFields.map(f => {
              const v = getFieldValue(f);
              return v ? (
                <Grid item xs={12} sm={6} md={4} key={f.name}>
                  <Field label={f.label} value={fmtSI(v)} />
                </Grid>
              ) : null;
            })}
            <Grid item xs={12} sm={6} md={4}>
              <Box>
                <Typography sx={{ fontSize:10.5, fontWeight:700, color:'#9CA3AF', textTransform:'uppercase', letterSpacing:0.6, mb:0.3 }}>
                  {sumSubFields.length > 0 ? 'Total Sum Insured' : 'Sum Insured'}
                </Typography>
                <Typography sx={{ fontSize:20, fontWeight:800, color:'#059669' }}>
                  {client.sum_insured ? fmtSI(client.sum_insured) : '—'}
                </Typography>
              </Box>
            </Grid>
            {coverItems.length > 0 && (
              <>
                <SubHeader title="Covers Required" />
                {coverItems.map(([k, v]) => {
                  const ir = coverResponses[k] || {};
                  const irColor = ir.status === 'Accepted' ? '#10B981' : ir.status === 'Declined' ? '#EF4444' : '#F59E0B';
                  return (
                    <Grid item xs={12} sm={6} md={4} key={k}>
                      <Field label={fieldNameToLabel(k)} value={String(v)} />
                      {ir.status && (
                        <Box sx={{ mt:0.5, px:1, py:0.3, borderRadius:'6px', bgcolor:`${irColor}14`, display:'inline-flex', alignItems:'center', gap:0.5, flexWrap:'wrap' }}>
                          <Typography sx={{ fontSize:10.5, fontWeight:700, color:irColor }}>{ir.status}</Typography>
                          {ir.premium ? <Typography sx={{ fontSize:10.5, color:irColor }}>· +LKR {ir.premium}</Typography> : null}
                          {ir.notes   ? <Typography sx={{ fontSize:10.5, color:'#6B7280' }}>· {ir.notes}</Typography> : null}
                        </Box>
                      )}
                    </Grid>
                  );
                })}
              </>
            )}
            {clauseItems.length > 0 && (
              <>
                <SubHeader title="Additional Clauses" />
                {clauseItems.map(([k, v]) => {
                  const ir = clauseResponses[k] || {};
                  const included = ir.status === 'Included';
                  const declined = ir.status === 'Not Included' || ir.status === 'Declined';
                  const irColor = included ? '#10B981' : declined ? '#EF4444' : null;
                  return (
                    <Grid item xs={12} sm={6} md={4} key={k}>
                      <Field label={fieldNameToLabel(k)} value={String(v)} />
                      {ir.status && (
                        <Box sx={{ mt:0.5, px:1, py:0.3, borderRadius:'6px', bgcolor:`${irColor || '#F59E0B'}14`, display:'inline-flex', alignItems:'center', gap:0.5 }}>
                          <Typography sx={{ fontSize:10.5, fontWeight:700, color:irColor || '#F59E0B' }}>{ir.status}</Typography>
                          {ir.notes ? <Typography sx={{ fontSize:10.5, color:'#6B7280' }}>· {ir.notes}</Typography> : null}
                        </Box>
                      )}
                    </Grid>
                  );
                })}
              </>
            )}
          </Grid>
        );
      case 5: /* Financials — Premium + Deductibles */
        return (
          <Box>
            <Box sx={{ display:'grid', gridTemplateColumns:{xs:'1fr',sm:'1fr 1fr'}, gap:3, mb:2 }}>
              <Box>
                <Typography sx={{ fontSize:12, fontWeight:700, color:'#9CA3AF', mb:1, letterSpacing:0.6, textTransform:'uppercase' }}>Premiums</Typography>
                <FinancialRow label="Basic Premium"   value={client.basic_premium} />
                <FinancialRow label="SRCC Premium"   value={client.srcc_premium} />
                <FinancialRow label="Terrorism Cover (TC)" value={client.tc_premium} />
                <FinancialRow label="Cess"               value={client.cess} />
                <FinancialRow label="NBL"            value={client.nbl} />
                <FinancialRow label="SSC Levy"       value={client.ssc_levy} />
                <FinancialRow label="Other Premium"  value={client.other_premium} />
                <FinancialRow label="Net Premium"    value={client.net_premium} />
              </Box>
              <Box>
                <Typography sx={{ fontSize:12, fontWeight:700, color:'#9CA3AF', mb:1, letterSpacing:0.6, textTransform:'uppercase' }}>Fees & Taxes</Typography>
                <FinancialRow label="Stamp Duty"      value={client.stamp_duty} />
                <FinancialRow label="Admin Fees"      value={client.admin_fees} />
                <FinancialRow label="Road Safety Fee" value={client.road_safety_fee} />
                <FinancialRow label="Policy Fee"      value={client.policy_fee} />
                <FinancialRow label="VAT"             value={client.vat_fee} />
              </Box>
            </Box>
            <Box sx={{ p:2, borderRadius:'12px', background:'linear-gradient(135deg,rgba(37,94,171,0.08),rgba(56,163,224,0.06))', border:'1px solid rgba(37,94,171,0.15)', mb:2 }}>
              <Typography sx={{ fontSize:12, color:'#9CA3AF', mb:0.5 }}>Total Premium</Typography>
              <Typography sx={{ fontSize:24, fontWeight:800, color:'#255EAB' }}>
                LKR {Number(client.total_invoice || 0).toLocaleString()}
              </Typography>
            </Box>
            {(client.deductible || client.excesses) && (
              <Box>
                <Typography sx={{ fontSize:12, fontWeight:700, color:'#9CA3AF', mb:1, letterSpacing:0.6, textTransform:'uppercase' }}>Deductibles</Typography>
                <Stack direction="row" spacing={3} flexWrap="wrap">
                  <Field label="Deductible" value={client.deductible} />
                  <Field label="Excesses"   value={client.excesses} />
                </Stack>
              </Box>
            )}
          </Box>
        );
      case 6: { /* Commission */
        const lc = liveCommission(client, commissionSchedules);
        const isSpecial = client.commission_type === 'Special';
        return (
          <Grid container spacing={2.5}>
            <Grid item xs={12} sm={6} md={4}><Field label="Commission Type"         value={client.commission_type} /></Grid>
            {isSpecial ? (
              <>
                <Grid item xs={12} sm={6} md={4}><Field label="Special Basic %" value={client.commission_special_pct ? `${client.commission_special_pct}%` : ''} /></Grid>
                <Grid item xs={12} sm={6} md={4}><Field label="Special SRCC %"  value={client.commission_special_srcc_pct ? `${client.commission_special_srcc_pct}%` : ''} /></Grid>
                <Grid item xs={12} sm={6} md={4}><Field label="Special TC %"    value={client.commission_special_tc_pct ? `${client.commission_special_tc_pct}%` : ''} /></Grid>
              </>
            ) : (
              <Grid item xs={12} sm={6} md={4}><Field label="Basic Commission %"    value={lc.commission_pct} /></Grid>
            )}
            <Grid item xs={12} sm={6} md={4}><Field label="Commission Basic"        value={fmtLKR(lc.commission_basic)} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Commission SRCC"         value={fmtLKR(lc.commission_srcc)} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Commission TC"           value={fmtLKR(lc.commission_tc)} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Total Commission"        value={fmtLKR(lc.commission_total)} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Commission Method"       value={client.commission_paid_method} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Receive Date"            value={client.commission_receive_date} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Commission Amount Received"  value={fmtLKR(client.commission_amount_paid)} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Commission VAT"          value={fmtLKR(client.commission_vat)} /></Grid>
          </Grid>
        );
      }
      case 12: { /* Payment — ledger of one or more payments */
        const payList = Array.isArray(client.payments) && client.payments.length
          ? client.payments
          : ([{ amount_received: client.amount_received, payment_date: client.payment_date, payment_method: client.payment_method, cheque_slip_no: client.cheque_slip_no, receipt_no: client.receipt_no, debit_note_no: client.debit_note_no, debit_note_date: client.debit_note_date }]
              .filter(p => Object.values(p).some(v => v !== '' && v != null && v !== undefined)));
        const payTotal = payList.reduce((a, p) => a + endoNum(p.amount_received), 0);
        const endoPaid = endorsements.reduce((a, e) => a + endoNum(e.amount_paid), 0);
        return (
          <Box>
            <Grid container spacing={2.5} sx={{ mb: 1 }}>
              <Grid item xs={12} sm={6} md={4}><Field label="Payment Status"  value={client.payment_status} /></Grid>
              <Grid item xs={12} sm={6} md={4}><Field label="Total Received"  value={fmtLKR(client.amount_received || (payTotal + endoPaid))} /></Grid>
              <Grid item xs={12} sm={6} md={4}><Field label="Payments"        value={`${payList.length}${endoPaid ? ` + endorsements ${fmtLKR(endoPaid)}` : ''}`} /></Grid>
            </Grid>
            <SubHeader title={`Payments (${payList.length})`} />
            {payList.length === 0 ? (
              <Typography sx={{ color:'#9CA3AF', fontSize:13, mb:2 }}>No payments recorded yet.</Typography>
            ) : (
              <Box sx={{ mb:2 }}>
                {payList.map((p, i) => (
                  <Box key={i} sx={{ display:'flex', gap:1.5, alignItems:'flex-start', p:1.5, mb:1, borderRadius:'10px', border:'1px solid rgba(37,94,171,0.18)', bgcolor:'rgba(37,94,171,0.04)' }}>
                    <Box sx={{ width:24, height:24, flexShrink:0, borderRadius:'50%', bgcolor:'#255EAB', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:800 }}>{i + 1}</Box>
                    <Box sx={{ flex:1, minWidth:0 }}>
                      <Box sx={{ display:'flex', gap:2, flexWrap:'wrap', alignItems:'baseline' }}>
                        <Typography sx={{ fontSize:14, fontWeight:800, color:'#059669' }}>{fmtLKR(p.amount_received)}</Typography>
                        {p.payment_date && <Typography sx={{ fontSize:12, color:'#6B7280' }}>{p.payment_date}</Typography>}
                        {p.payment_method && <Chip label={p.payment_method} size="small" sx={{ height:20, fontSize:10.5, fontWeight:700, bgcolor:'rgba(37,94,171,0.10)', color:'#255EAB' }} />}
                      </Box>
                      <Box sx={{ display:'flex', gap:2, mt:0.4, flexWrap:'wrap' }}>
                        {p.cheque_slip_no && <Typography sx={{ fontSize:11.5, color:'#374151' }}>Cheque/Slip: {p.cheque_slip_no}</Typography>}
                        {p.receipt_no && <Typography sx={{ fontSize:11.5, color:'#374151' }}>Receipt: {p.receipt_no}</Typography>}
                        {p.debit_note_no && <Typography sx={{ fontSize:11.5, color:'#374151' }}>Debit Note: {p.debit_note_no}</Typography>}
                        {p.debit_note_date && <Typography sx={{ fontSize:11.5, color:'#374151' }}>DN Date: {p.debit_note_date}</Typography>}
                      </Box>
                    </Box>
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        );
      }
      case 7: /* Claims */
        return (
          <Grid container spacing={2.5}>
            <Grid item xs={12} sm={6} md={4}><Field label="Claim Paid?"              value={client.claim_paid} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Date of Claim"            value={client.claim_date} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Claim Amount"             value={fmtLKR(client.claim_amount)} /></Grid>
            <Grid item xs={12} sm={6} md={4}><Field label="Settled Amount"           value={fmtLKR(client.claim_settled)} /></Grid>
            <Grid item xs={12}             ><Field label="Repudiation Reasons"       value={client.repudiation_reasons} /></Grid>
            <Grid item xs={12}             ><Field label="Partial Payment Reasons"   value={client.partial_payment_reasons} /></Grid>
          </Grid>
        );
      case 8: /* Endorsements — recorded changes to the in-force policy */
        return (
          <Box>
            {/* Revised totals after all endorsements */}
            <Box sx={{ display:'grid', gridTemplateColumns:{ xs:'1fr', sm:'1fr 1fr 1fr' }, gap:2, mb:2.5 }}>
              {[
                { label:'Sum Insured',     orig: origSum,  delta: sumDelta,  revised: revisedSum,  color:'#059669' },
                { label:'Total Premium',   orig: origPrem, delta: premDelta, revised: revisedPrem, color:'#255EAB' },
                { label:'Total Commission',orig: origComm, delta: commDelta, revised: revisedComm, color:'#ec4899' },
              ].map(c => (
                <Box key={c.label} sx={{ p:1.8, borderRadius:'12px', border:`1px solid ${c.color}22`, bgcolor:`${c.color}08` }}>
                  <Typography sx={{ fontSize:10.5, fontWeight:700, color:'#9CA3AF', textTransform:'uppercase', letterSpacing:0.6 }}>{c.label}</Typography>
                  <Typography sx={{ fontSize:20, fontWeight:800, color:c.color, mt:0.3 }}>LKR {Math.round(c.revised).toLocaleString()}</Typography>
                  <Typography sx={{ fontSize:11, color:'#6B7280', mt:0.2 }}>
                    Original LKR {Math.round(c.orig).toLocaleString()}
                    {c.delta !== 0 && <Box component="span" sx={{ color:c.delta < 0 ? '#dc2626' : '#059669', fontWeight:700 }}> · {fmtSigned(c.delta)}</Box>}
                  </Typography>
                </Box>
              ))}
            </Box>

            <SubHeader title={`Endorsement History (${endorsements.length})`} />
            {endorsements.length === 0 ? (
              <Typography sx={{ color:'#9CA3AF', fontSize:13, mb:2 }}>No endorsements recorded yet.</Typography>
            ) : (
              <Box sx={{ mb:2 }}>
                {endorsements.map(e => {
                  const open = !!expandedEndos[e.id];
                  const premChange = endoNum(e.total_premium_change) + endoNum(e.premium_change);
                  // Full field list for the expanded detail — only non-empty rows show.
                  const detail = [
                    ['Basic Premium Δ',  endoNum(e.basic_premium_change), '#374151'],
                    ['SRCC Premium Δ',   endoNum(e.srcc_premium_change),  '#374151'],
                    ['TC Premium Δ',     endoNum(e.tc_premium_change),    '#374151'],
                    ['Net Premium Δ',    endoNum(e.net_premium_change),   '#6366F1'],
                    ['Total Premium Δ',  premChange,                      '#255EAB'],
                    ['Sum Insured Δ',    endoNum(e.sum_insured_change),   '#0891b2'],
                    ['Commission Δ',     endoNum(e.commission_change),    '#059669'],
                    ['Amount Paid',      endoNum(e.amount_paid),          '#059669'],
                  ];
                  return (
                  <Box key={e.id} sx={{ mb:1, borderRadius:'10px', border:'1px solid rgba(124,58,237,0.18)', bgcolor:'rgba(124,58,237,0.04)', overflow:'hidden' }}>
                    <Box onClick={() => toggleEndo(e.id)} sx={{ display:'flex', gap:1.5, alignItems:'flex-start', p:1.5, cursor:'pointer', '&:hover': { bgcolor:'rgba(124,58,237,0.06)' } }}>
                      <Box sx={{ width:26, height:26, flexShrink:0, borderRadius:'50%', bgcolor:'#7c3aed', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:12, fontWeight:800 }}>
                        {e.endorsement_no}
                      </Box>
                      <Box sx={{ flex:1, minWidth:0 }}>
                        <Box sx={{ display:'flex', gap:1, alignItems:'center', flexWrap:'wrap' }}>
                          <Chip label={e.type} size="small" sx={{ height:20, fontSize:10.5, fontWeight:700, bgcolor:'rgba(124,58,237,0.12)', color:'#7c3aed' }} />
                          {e.effective_date && <Typography sx={{ fontSize:11.5, color:'#6B7280' }}>Effective {e.effective_date}</Typography>}
                        </Box>
                        {e.description && <Typography sx={{ fontSize:13, color:'#0A1A3E', mt:0.5 }}>{e.description}</Typography>}
                        {/* Condensed summary line (full breakdown in the dropdown) */}
                        <Box sx={{ display:'flex', gap:2, mt:0.6, flexWrap:'wrap' }}>
                          {premChange !== 0 && <Typography sx={{ fontSize:11.5, fontWeight:700, color:'#255EAB' }}>Premium {fmtSigned(premChange)}</Typography>}
                          {endoNum(e.sum_insured_change) !== 0 && <Typography sx={{ fontSize:11.5, fontWeight:600, color:'#0891b2' }}>Sum Insured {fmtSigned(endoNum(e.sum_insured_change))}</Typography>}
                          {endoNum(e.amount_paid) !== 0 && <Typography sx={{ fontSize:11.5, fontWeight:700, color:'#059669' }}>Paid {fmtLKR(endoNum(e.amount_paid))}{e.amount_paid_date ? ` · ${e.amount_paid_date}` : ''}</Typography>}
                        </Box>
                      </Box>
                      <ExpandMoreIcon sx={{ fontSize:22, color:'#7c3aed', flexShrink:0, transition:'transform .2s', transform: open ? 'rotate(180deg)' : 'none' }} />
                    </Box>
                    <Collapse in={open} timeout="auto" unmountOnExit>
                      <Box sx={{ px:1.5, pb:1.5, pl:5.3 }}>
                        <Box sx={{ height:'1px', bgcolor:'rgba(124,58,237,0.15)', mb:1.2 }} />
                        <Box sx={{ display:'grid', gridTemplateColumns:{ xs:'1fr 1fr', sm:'1fr 1fr 1fr 1fr' }, gap:1.2 }}>
                          {detail.filter(([, v]) => v !== 0).map(([label, v, color]) => (
                            <Box key={label}>
                              <Typography sx={{ fontSize:9.5, fontWeight:700, color:'#9CA3AF', textTransform:'uppercase', letterSpacing:0.4 }}>{label}</Typography>
                              <Typography sx={{ fontSize:12.5, fontWeight:700, color }}>{label === 'Amount Paid' ? fmtLKR(v) : fmtSigned(v)}</Typography>
                            </Box>
                          ))}
                          {e.amount_paid_date && (
                            <Box>
                              <Typography sx={{ fontSize:9.5, fontWeight:700, color:'#9CA3AF', textTransform:'uppercase', letterSpacing:0.4 }}>Paid Date</Typography>
                              <Typography sx={{ fontSize:12.5, fontWeight:700, color:'#059669' }}>{e.amount_paid_date}</Typography>
                            </Box>
                          )}
                        </Box>
                        {Array.isArray(e.documents) && e.documents.length > 0 && (
                          <Box sx={{ display:'flex', gap:1, mt:1.2, flexWrap:'wrap' }}>
                            {e.documents.map((d, i) => (
                              <Chip key={i} label={d.name || `Document ${i + 1}`} size="small"
                                onClick={() => safeUrl(d.url) && window.open(safeUrl(d.url), '_blank', 'noopener')}
                                sx={{ height:22, fontSize:10.5, cursor:'pointer', bgcolor:'rgba(124,58,237,0.12)', color:'#7c3aed' }} />
                            ))}
                          </Box>
                        )}
                        <Typography sx={{ fontSize:10, color:'#9CA3AF', mt:1 }}>
                          {e.created_by ? `Recorded by ${e.created_by}` : ''}
                          {e.created_at ? `${e.created_by ? ' · ' : ''}${new Date(e.created_at).toLocaleString()}` : ''}
                        </Typography>
                      </Box>
                    </Collapse>
                  </Box>
                  );
                })}
              </Box>
            )}
          </Box>
        );
      case 9: /* Documents — quotation-form docs + standard UW docs */
        return (
          <Grid container spacing={1.5}>
            {extraDocCards.length > 0 && (
              <>
                <SubHeader title="Quotation Form Documents" />
                {extraDocCards.map(df => (
                  <Grid item xs={12} sm={6} key={df.name}>
                    <DocCard label={df.label} url={client[df.name]} />
                  </Grid>
                ))}
              </>
            )}
            {readOtherDocs(client.other_documents).length > 0 && (
              <>
                <SubHeader title="Other Documents" />
                <Grid item xs={12}><OtherDocumentsList value={client.other_documents} /></Grid>
              </>
            )}
            <SubHeader title="Underwriting Documents" />
            {docFields.map(df => (
              <Grid item xs={12} sm={6} key={df.doc}>
                <DocCard label={df.label} url={client[df.doc]} description={client[df.text]} />
              </Grid>
            ))}
          </Grid>
        );
      case 10: /* Other */
        return (
          <Grid container spacing={2.5}>
            <Grid item xs={12} sm={6} md={4}><Field label="Birthday Policy" value={client.birthday_policy} /></Grid>
            <Grid item xs={12}             ><Field label="Notes"           value={client.notes} /></Grid>
          </Grid>
        );
      default: return null;
    }
  };

  // One tab per form section (in form order). Each shows only its own data.
  const SECTION_TABS = [
    { label: 'Introducer',   sec: 0  },
    { label: 'Insurance',    sec: 11 },
    { label: 'Proposer',     sec: 1  },
    { label: 'Period',       sec: 2  },
    { label: 'Risk',         sec: 3  },
    { label: 'Coverage',     sec: 4  },
    { label: 'Premium',      sec: 5  },
    { label: 'Commission',   sec: 6  },
    { label: 'Payment',      sec: 12 },
    { label: 'Claims',       sec: 7  },
    { label: 'Other',        sec: 10 },
    { label: `Endorsements${endorsements.length ? ` (${endorsements.length})` : ''}`, sec: 8 },
    { label: 'Documents',    sec: 9  },
  ];
  const endoTabIdx = SECTION_TABS.findIndex(t => t.sec === 8);

  return (
    <Dialog open={!!client} onClose={onClose} maxWidth="md" fullWidth PaperProps={{ sx: { maxHeight: '90vh' } }}>
      <DialogTitle sx={{ pb: 1 }}>
        <Box sx={{ display:'flex', alignItems:'center', gap:1.5 }}>
          <Box sx={{ flex:1 }}>
            <Typography sx={{ fontWeight:800, fontSize:17, color:'#fff' }}>{client.client_name}</Typography>
            <Box sx={{ display:'flex', gap:1, mt:0.5, flexWrap:'wrap' }}>
              {client.customer_type && (
                <Chip label={client.customer_type} size="small"
                  sx={{ fontSize:10, fontWeight:700, bgcolor:'rgba(255,255,255,0.20)', color:'#fff', height:20 }} />
              )}
              {client.product && (
                <Chip label={client.product} size="small"
                  sx={{ fontSize:10, fontWeight:700, bgcolor:'rgba(255,255,255,0.20)', color:'#fff', height:20 }} />
              )}
            </Box>
          </Box>
        </Box>
      </DialogTitle>

      <DialogContent sx={{ p:0, overflowY:'auto' }} ref={contentRef}>
        {/* Each form section is its own clickable tab — click to see just its data. */}
        <Box sx={{ position:'sticky', top:0, zIndex:3, bgcolor:'#fff', borderBottom:'1px solid rgba(56,163,224,0.15)' }}>
          <Tabs
            value={tab}
            onChange={(e, v) => { setTab(v); if (contentRef.current) contentRef.current.scrollTop = 0; }}
            variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile
            sx={{ minHeight:44,
                  '& .MuiTab-root': { minHeight:44, py:1, textTransform:'none', fontSize:12.5, fontWeight:700, color:'#9CA3AF', minWidth:0, px:1.8 },
                  '& .Mui-selected': { color:'#255EAB !important' },
                  '& .MuiTabs-indicator': { backgroundColor:'#255EAB', height:3, borderRadius:'3px 3px 0 0' } }}>
            {SECTION_TABS.map(t => <Tab key={t.sec} label={t.label} />)}
          </Tabs>
        </Box>
        {renewalKin.length > 1 && (() => {
          // Exactly ONE parent: the New policy if there is one, else the earliest (the
          // family is already date-sorted). Everything else is a numbered renewal.
          const parentId = (renewalKin.find(k => (k.new_renewal || '') !== 'Renewal') || renewalKin[0] || {}).id;
          const parent   = renewalKin.find(k => k.id === parentId);
          const renewals = renewalKin.filter(k => k.id !== parentId); // date order
          const rNum = {}; renewals.forEach((k, i) => { rNum[k.id] = i + 1; });
          const displayList = parent ? [parent, ...renewals] : renewalKin;
          const nameOf = (k) => k.araksha_ib_file_no || k.policy_no || k.client_name || (k.id || '').slice(0, 6);
          const viewingParent = client.id === parentId;
          // Collapse a long family: when there are more than 5 renewals, show only the
          // parent + the one being viewed, with a toggle to reveal the rest.
          const big = renewals.length > 5;
          const expanded = famExpanded === null ? !big : famExpanded;
          const shown = (!big || expanded) ? displayList
            : displayList.filter(k => k.id === parentId || k.id === client.id);
          return (
          <Box sx={{ px:3, pt:2 }}>
            <Box sx={{ p:1.5, borderRadius:'10px', border:'1px solid rgba(37,94,171,0.18)', bgcolor:'rgba(37,94,171,0.04)' }}>
              <Box onClick={big ? () => setFamExpanded(!expanded) : undefined}
                sx={{ display:'flex', alignItems:'center', gap:0.5, mb:0.3, cursor: big ? 'pointer' : 'default' }}>
                <Typography sx={{ fontSize:10.5, fontWeight:800, color:'#255EAB', textTransform:'uppercase', letterSpacing:0.5, flex:1 }}>
                  Renewal Family · 1 parent + {renewals.length} renewal{renewals.length === 1 ? '' : 's'}
                </Typography>
                {big && <ExpandMoreIcon sx={{ fontSize:20, color:'#255EAB', transition:'transform .2s', transform: expanded ? 'rotate(180deg)' : 'none' }} />}
              </Box>
              <Typography sx={{ fontSize:10.5, color:'#9CA3AF', mb:0.8 }}>
                {viewingParent
                  ? <>You're viewing the <b>parent</b> policy. Its renewals are listed below — click any to open it.</>
                  : <>You're viewing a <b>renewal</b>. Its parent is <b>{nameOf(parent)}</b> — click any row to open it.</>}
              </Typography>
              <Box sx={{ display:'flex', flexDirection:'column', gap:0.6 }}>
                {shown.map(k => {
                  const isParent = k.id === parentId;
                  const current = k.id === client.id;
                  const clickable = !current && !!onOpenClient;
                  const roleLabel = isParent ? '★ PARENT' : `Renewal ${rNum[k.id]}`;
                  return (
                    <Box key={k.id}
                      onClick={clickable ? () => onOpenClient(k) : undefined}
                      sx={{ display:'flex', alignItems:'center', gap:1, flexWrap:'wrap',
                      px:1, py:0.6, borderRadius:'8px',
                      bgcolor: current ? 'rgba(37,94,171,0.10)' : (isParent ? 'rgba(5,150,105,0.06)' : 'transparent'),
                      border: current ? '1px solid rgba(37,94,171,0.35)' : (isParent ? '1px solid rgba(5,150,105,0.25)' : '1px solid transparent'),
                      cursor: clickable ? 'pointer' : 'default',
                      '&:hover': clickable ? { bgcolor:'rgba(37,94,171,0.08)', border:'1px solid rgba(37,94,171,0.25)' } : {} }}>
                      <Chip label={roleLabel} size="small"
                        sx={{ height:20, fontSize:10, fontWeight:800, bgcolor: isParent ? 'rgba(5,150,105,0.16)' : 'rgba(124,58,237,0.14)', color: isParent ? '#047857' : '#7c3aed' }} />
                      <Typography sx={{ fontSize:12, fontWeight:700, color:'#0A1A3E' }}>{nameOf(k)}</Typography>
                      {(k.policy_period_from || k.policy_period_to) && (
                        <Typography sx={{ fontSize:11, color:'#6B7280' }}>{k.policy_period_from || '—'} → {k.policy_period_to || '—'}</Typography>
                      )}
                      {current ? <Typography sx={{ fontSize:10, fontWeight:800, color:'#255EAB', ml:'auto' }}>· viewing</Typography>
                               : clickable && <OpenInNewIcon sx={{ fontSize:14, color:'#255EAB', ml:'auto' }} />}
                    </Box>
                  );
                })}
              </Box>
              {big && (
                <Typography onClick={() => setFamExpanded(!expanded)}
                  sx={{ mt:0.8, fontSize:11, fontWeight:700, color:'#255EAB', cursor:'pointer', textAlign:'center',
                        '&:hover':{ textDecoration:'underline' } }}>
                  {expanded ? 'Show less' : `Show all ${renewals.length} renewals`}
                </Typography>
              )}
            </Box>
          </Box>
          );
        })()}
        <Box key={tab} className="anim-fade-in" sx={{ p:3 }}>
          {renderSection(SECTION_TABS[tab]?.sec ?? 0)}
        </Box>
      </DialogContent>

      <DialogActions sx={{ px:3, py:2, borderTop:'1px solid rgba(56,163,224,0.10)', flexWrap:'wrap', gap:1 }}>
        <Button onClick={onClose} variant="outlined"
          sx={{ borderColor:'#e0e0e0', color:'#6B7280', '&:hover':{ borderColor:'#aaa' } }}>
          Close
        </Button>
        <Box sx={{ flex:1 }} />
        <Button
          variant="outlined"
          startIcon={<HistoryEduOutlinedIcon />}
          onClick={() => { setTab(endoTabIdx); if (contentRef.current) contentRef.current.scrollTop = 0; }}
          sx={{ borderColor:'rgba(124,58,237,0.4)', color:'#7c3aed', fontSize:13,
                '&:hover':{ borderColor:'#7c3aed', bgcolor:'rgba(124,58,237,0.04)' } }}>
          Endorsements{endorsements.length ? ` (${endorsements.length})` : ''}
        </Button>
        <Button
          variant="outlined"
          startIcon={exportingXlsx ? <CircularProgress size={14} color="inherit" /> : <TableChartOutlinedIcon />}
          onClick={exportExcel}
          disabled={exportingXlsx}
          sx={{ borderColor:'rgba(22,163,74,0.4)', color:'#16a34a', fontSize:13,
                '&:hover':{ borderColor:'#16a34a', bgcolor:'rgba(22,163,74,0.04)' } }}>
          {exportingXlsx ? 'Exporting…' : 'Export Excel'}
        </Button>
        <Button
          variant="contained"
          startIcon={exporting ? <CircularProgress size={14} color="inherit" /> : <FileDownloadOutlinedIcon />}
          onClick={generatePdf}
          disabled={exporting}
          sx={{ background:'linear-gradient(135deg,#0A1A3E,#2d2d44)', fontSize:13 }}>
          {exporting ? 'Generating PDF…' : 'Download PDF'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ClientDetailsModal;
