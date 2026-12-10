import { t, setLanguage, getLanguage, list } from './i18n.js?v=20261210a';
import { DEFAULT_PRICING, SERVICE_OPTIONS, quoteFor, quoteLabel } from './admin-assistant.js?v=20261202o';
import { initChatbot } from './admin-chatbot.js?v=20261202o';
import {
  downloadBlob,
  downloadInvoicePdf,
  downloadWorkbook,
  invoiceTotal,
  invoiceTotals,
  inrValue,
  printInvoicePdf,
} from './exporters.js?v=20261202o';

const config = window.PORTAL_CONFIG || {};
const configured = Boolean(config.configured && config.supabaseUrl && config.supabaseAnonKey && window.supabase);
const db = configured ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, { auth: { storageKey: 'zs-admin-auth' } }) : null;

const STAGES = {
  website: ['Design', 'Development', 'Content', 'Launch'],
  mobile_app: ['Design', 'Build', 'Testing', 'Store Live'],
  social_media: ['Calendar', 'Your Approval', 'Posting', 'Monthly Report'],
  ai_automation: ['Requirement', 'Build', 'Testing', 'Live'],
  ecommerce: ['Store Setup', 'Products', 'Payment', 'Launch'],
  brand_design: ['Logo', 'Colours', 'Final Files'],
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'];
const SOURCE_OPTIONS = ['Website', 'WhatsApp', 'Instagram', 'Referral', 'Chat', 'Other'];
const PROJECT_STATUSES = ['planning', 'in-progress', 'review', 'live', 'paused'];
const SOCIAL_PLATFORMS = ['Instagram', 'LinkedIn', 'YouTube', 'Facebook', 'X'];
const SOCIAL_STATUSES = ['idea', 'draft', 'scheduled', 'published'];
const PAYMENT_STAGES = [
  ['unpaid', 'Not paid'],
  ['half_advance', '50% paid - advance'],
  ['half_final', '50% paid - final'],
  ['full', '100% paid'],
];
const CONTENT_KINDS = [
  ['services', 'Services'],
  ['testimonials', 'Testimonials'],
  ['faqs', 'FAQs'],
];

const state = {
  session: null,
  profile: null,
  view: 'overview',
  loginError: '',
  loading: false,
  clients: [],
  clientId: '',
  services: [],
  invoices: [],
  calendar: { month: new Date().getMonth() + 1, year: new Date().getFullYear(), monthRow: null, posts: [], report: null },
  chatThreads: [],
  chatMessages: [],
  chatClientId: '',
  queries: [],
  feedback: [],
  referrals: [],
  expiries: [],
  files: [],
  leads: [],
  projects: [],
  social: [],
  content: [],
  contentKind: 'services',
  loginEvents: [],
  filters: {
    clients: { search: '' },
    leads: { search: '', status: 'all' },
    projects: { search: '', status: 'all', client: 'all' },
    invoices: { search: '', status: 'all', client: 'all', project: 'all' },
    social: { search: '', platform: 'all', status: 'all' },
  },
  settings: {
    whatsapp_number: '',
    manager_display: 'Manager',
    cloudinary_cloud_name: '',
    cloudinary_upload_preset: '',
    upi_id: '',
    upi_qr_url: '',
    business_name: 'ZS Tech',
    gstin: '',
    invoice_prefix: 'ZS/2026-27/',
    next_invoice_number: 1,
    default_tax_rate: 18,
    bank_name: '',
    account_name: '',
    account_number: '',
    ifsc: '',
    terms: 'Payment due within 14 days. Please include the invoice number with your transfer.',
    postiz_url: 'https://app.postiz.com',
    quote_pricing: DEFAULT_PRICING,
  },
  notifChannel: null,
  chatChannel: null,
  leadsChannel: null,
  teamChannel: null,
  teamMessages: [],
  teamCallers: [],
  teamCallerId: '',
  notificationPermission: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  chatbot: null,
};

let loggedSessionId = '';

const isCaller = () => state.profile?.role === 'caller';

const deviceName = () => {
  let name = localStorage.getItem('zs-admin-device');
  if (!name) {
    name = `Device ${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    localStorage.setItem('zs-admin-device', name);
  }
  return name;
};

const recordFailedLogin = () => {
  const attempts = JSON.parse(localStorage.getItem('zs-admin-failed-logins') || '[]');
  attempts.unshift(new Date().toISOString());
  localStorage.setItem('zs-admin-failed-logins', JSON.stringify(attempts.slice(0, 10)));
};

const failedLogins = () => {
  try {
    return JSON.parse(localStorage.getItem('zs-admin-failed-logins') || '[]');
  } catch {
    return [];
  }
};

const $app = document.getElementById('adminApp');
const overlay = document.createElement('div');
overlay.id = 'overlay-root';
document.body.appendChild(overlay);

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

const icon = (name, className = 'icon') => `<svg class="${className}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

const money = (amount, currency = 'INR') => {
  const number = Number(amount || 0);
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency || 'INR', maximumFractionDigits: 0 }).format(number);
  } catch {
    return `${currency || 'INR'} ${number.toLocaleString('en-IN')}`;
  }
};

const fileSize = (bytes) => {
  const value = Number(bytes || 0);
  if (!value) return '';
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
};

const VIDEO_NOTE_RE = /\[ZS-VIDEO\]([\s\S]*?)\[\/ZS-VIDEO\]/;
const videoFromNote = (note) => {
  const match = String(note || '').match(VIDEO_NOTE_RE);
  if (!match) return null;
  try {
    const data = JSON.parse(match[1]);
    return data?.url ? data : null;
  } catch {
    return null;
  }
};
const parsePostVideo = (post) => {
  const noteVideo = videoFromNote(post?.admin_note);
  if (post?.video_url) {
    return {
      url: post.video_url,
      public_id: post.video_public_id || noteVideo?.public_id || null,
      original_name: post.video_original_name || noteVideo?.original_name || null,
      bytes: post.video_bytes || noteVideo?.bytes || null,
      duration: post.video_duration || noteVideo?.duration || null,
      instagram_caption: post.instagram_caption || noteVideo?.instagram_caption || '',
    };
  }
  return noteVideo;
};

const parseClientVideo = (post) => (post?.client_video_url ? {
  url: post.client_video_url,
  public_id: post.client_video_public_id || null,
  original_name: post.client_video_original_name || null,
  bytes: post.client_video_bytes || null,
  duration: post.client_video_duration || null,
  uploaded_at: post.client_video_uploaded_at || null,
} : null);
const noteWithVideo = (note, video) => {
  const clean = String(note || '').replace(VIDEO_NOTE_RE, '').trim();
  if (!video?.url) return clean || null;
  return `${clean ? `${clean}\n\n` : ''}[ZS-VIDEO]${JSON.stringify(video)}[/ZS-VIDEO]`;
};
let calendarVideoColumnsSupported = null;

const shortDate = (value) => {
  if (!value) return '';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const dateTime = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};

const daysLeft = (value) => {
  if (!value) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return Math.ceil((date - now) / 86400000);
};

const stageNames = (type) => {
  const translated = list(`services.stages.${type}`);
  return Array.isArray(translated) && translated.length ? translated : STAGES[type] || STAGES.website;
};

const label = (value) =>
  String(value || '')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());

const quotePricing = () => state.settings.quote_pricing || DEFAULT_PRICING;

const quoteForRecord = (record) =>
  quoteFor(record?.services || [], record?.quote_tier || 'standard', quotePricing());

const SERVICE_TYPE_BY_NAME = {
  'Custom Websites': 'website',
  'Business Apps': 'mobile_app',
  'Business Extensions': 'mobile_app',
  'Custom Systems': 'ai_automation',
  'Social Media': 'social_media',
  'SEO & Growth': 'social_media',
};

const projectServiceType = (project) =>
  SERVICE_TYPE_BY_NAME[(project?.services || [])[0]] || 'website';

const stageIndexForProgress = (serviceType, progress) => {
  const count = stageNames(serviceType).length;
  if (Number(progress) >= 100) return count - 1;
  return Math.min(count - 1, Math.max(0, Math.floor((Number(progress) || 0) / (100 / count))));
};

const quoteText = (record) => quoteLabel(record?.services || [], record?.quote_tier || 'standard', quotePricing());

const options = (values, selected) =>
  values.map((value) => `<option value="${esc(value)}" ${String(selected) === String(value) ? 'selected' : ''}>${esc(label(value))}</option>`).join('');

const paymentStageLabel = (value) =>
  PAYMENT_STAGES.find(([key]) => key === value)?.[1] || 'Not paid';

const paymentStageChip = (value) => {
  if (value === 'full') return 'chip-green';
  if (value === 'half_advance' || value === 'half_final') return 'chip-amber';
  return '';
};

const hasInvoiceFile = (invoice) => Boolean(invoice?.storage_path || invoice?.cloudinary_url);

const serviceChecks = (selected = [], name = 'services') => {
  const chosen = new Set(selected || []);
  return `<div class="check-grid">${SERVICE_OPTIONS.map((service) => `<label class="check"><input type="checkbox" name="${esc(name)}" value="${esc(service)}" ${chosen.has(service) ? 'checked' : ''}> <span>${esc(service)}</span></label>`).join('')}</div>`;
};

const checkedServices = (form) =>
  [...form.querySelectorAll('input[name="services"]:checked')].map((input) => input.value);

const moneyValue = (value) => `Rs. ${inrValue(value)}`;

const invoiceNumber = () => {
  const prefix = state.settings.invoice_prefix || '';
  const next = Number(state.settings.next_invoice_number) || 1;
  return `${prefix}${String(next).padStart(4, '0')}`;
};

const ownerSettings = () => ({
  business_name: state.settings.business_name,
  gstin: state.settings.gstin,
  bank_name: state.settings.bank_name,
  account_name: state.settings.account_name,
  account_number: state.settings.account_number,
  ifsc: state.settings.ifsc,
  upi_id: state.settings.upi_id,
  terms: state.settings.terms,
});

function toast(message, type = '') {
  const el = document.createElement('div');
  el.className = `toast show ${type === 'error' ? 'error' : ''}`;
  el.textContent = message;
  document.body.appendChild(el);
  window.setTimeout(() => el.classList.remove('show'), 3800);
  window.setTimeout(() => el.remove(), 4300);
}

function closeModal() {
  overlay.innerHTML = '';
}

function downloadClientVideo(url, name) {
  if (!url) return;
  const filename = String(name || 'client-video.mp4').replace(/[\\/:*?"<>|]/g, '_');
  const base = filename.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'client-video';
  const downloadUrl = url.includes('/upload/')
    ? url.replace('/upload/', `/upload/fl_attachment:${encodeURIComponent(base)}/`)
    : url;
  const a = document.createElement('a');
  a.href = downloadUrl;
  a.target = '_blank';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function openModal(html) {
  overlay.innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  const backdrop = overlay.querySelector('.modal-backdrop');
  backdrop?.addEventListener('click', (event) => {
    if (event.target === backdrop) closeModal();
  });
}

function applyPreferences() {
  const theme = localStorage.getItem('zs-admin-theme') || 'dark';
  const lang = localStorage.getItem('zs-admin-lang') || 'en';
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark';
  setLanguage(lang);
}

function langToggle() {
  const lang = getLanguage();
  return `<div class="lang-toggle"><button type="button" class="${lang === 'en' ? 'active' : ''}" data-action="lang" data-lang="en">EN</button><button type="button" class="${lang === 'hi' ? 'active' : ''}" data-action="lang" data-lang="hi">HI</button></div>`;
}

function topActions() {
  const theme = document.documentElement.dataset.theme;
  return `
    ${langToggle()}
    <button type="button" class="icon-btn" data-action="theme" aria-label="${esc(t('common.theme'))}" title="${esc(t('common.theme'))}">${icon(theme === 'light' ? 'moon' : 'sun')}</button>
    ${isCaller() ? '' : `<button type="button" class="icon-btn" data-action="notifications" aria-label="${esc(t('admin.enableNotifications'))}" title="${esc(t('admin.enableNotifications'))}">${icon('bell')}</button>`}
    <button type="button" class="icon-btn" data-action="logout" aria-label="${esc(t('common.logout'))}" title="${esc(t('common.logout'))}">${icon('logout')}</button>
  `;
}

function renderLogin() {
  $app.innerHTML = `
    <div class="auth">
      <div class="auth-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:18px">
          <div class="auth-brand" style="margin:0"><img src="/assets/logo-mark.png" alt="ZS Tech logo"><div><strong>ZS Tech</strong><small>Admin</small></div></div>
          <div class="top-actions">${langToggle()}<button type="button" class="icon-btn" data-action="theme" aria-label="${esc(t('common.theme'))}">${icon(document.documentElement.dataset.theme === 'light' ? 'moon' : 'sun')}</button></div>
        </div>
        <h1>${esc(t('admin.signIn'))}</h1>
        <p class="lead">${esc(t('admin.signInLead'))}</p>
        <form data-admin-form="login" class="stack" style="margin-top:22px">
          ${state.loginError ? `<div class="form-error">${esc(state.loginError)}</div>` : ''}
          <div class="field"><label>${esc(t('common.email'))}</label><input name="email" type="email" autocomplete="email" required></div>
          <div class="field"><label>${esc(t('common.password'))}</label><input name="password" type="password" autocomplete="current-password" required></div>
          <button type="submit" class="btn btn-primary btn-block">${esc(t('auth.signIn'))}</button>
        </form>
      </div>
    </div>
  `;
}

function navItems() {
  if (isCaller()) {
    return [
      ['leads', 'team', 'admin.leads'],
      ['messages', 'chat', 'admin.messages'],
    ];
  }
  return [
    ['overview', 'chart', 'admin.dashboard'],
    ['clients', 'users', 'admin.clients'],
    ['leads', 'team', 'admin.leads'],
    ['projects', 'list', 'admin.projects'],
    ['services', 'list', 'admin.services'],
    ['calendar', 'calendar', 'admin.calendar'],
    ['invoices', 'invoice', 'admin.invoices'],
    ['social', 'star', 'admin.social'],
    ['content', 'files', 'admin.content'],
    ['chat', 'chat', 'admin.chat'],
    ['queries', 'mail', 'admin.queries'],
    ['feedback', 'star', 'admin.feedback'],
    ['referrals', 'gift', 'admin.referrals'],
    ['expiries', 'warning', 'admin.expiries'],
    ['files', 'files', 'nav.files'],
    ['exports', 'download', 'admin.exports'],
    ['security', 'lock', 'admin.security'],
    ['settings', 'settings', 'admin.settings'],
  ];
}

function renderShell() {
  $app.innerHTML = `
    <div class="admin-shell">
      <aside class="admin-sidebar">
        <div class="admin-brand"><img src="/assets/logo-mark.png" alt="ZS Tech logo"><div><strong>ZS Tech</strong><small>${isCaller() ? 'Leads desk' : 'Admin panel'}</small></div></div>
        <nav class="admin-nav">
          ${navItems().map(([view, ico, label]) => `<button type="button" class="${state.view === view ? 'active' : ''}" data-action="nav" data-view="${view}">${icon(ico)} ${esc(t(label))}</button>`).join('')}
        </nav>
        <div class="admin-side-foot">
          <button type="button" class="btn btn-ghost btn-sm" data-action="logout">${icon('logout')} ${esc(t('common.logout'))}</button>
        </div>
      </aside>
      <main class="admin-main">
        <div class="admin-top">
          <div>
            <h1>${isCaller() ? (state.view === 'messages' ? 'Messages' : 'Leads') : esc(t(`admin.${state.view === 'overview' ? 'dashboard' : state.view}`))}</h1>
            <p>${esc(state.profile?.full_name || 'ZS Tech')} · ${isCaller() ? 'Leads desk' : esc(t('admin.title'))}</p>
          </div>
          <div class="top-actions">${topActions()}</div>
        </div>
        <div id="admin-view">${renderAdminView()}</div>
      </main>
    </div>
  `;
}

function renderAdminView() {
  if (state.loading) return `<div class="empty">${esc(t('common.loading'))}</div>`;
  if (isCaller()) return state.view === 'messages' ? renderCallerMessages() : renderCallerLeads();
  switch (state.view) {
    case 'clients': return renderClients();
    case 'client': return renderClientDetail();
    case 'leads': return renderLeads();
    case 'projects': return renderProjects();
    case 'services': return renderServices();
    case 'calendar': return renderCalendarAdmin();
    case 'invoices': return renderInvoicesAdmin();
    case 'social': return renderSocial();
    case 'content': return renderContent();
    case 'chat': return renderChatAdmin();
    case 'queries': return renderQueriesAdmin();
    case 'feedback': return renderFeedbackAdmin();
    case 'referrals': return renderReferralsAdmin();
    case 'expiries': return renderExpiriesAdmin();
    case 'files': return renderFilesAdmin();
    case 'exports': return renderExportsAdmin();
    case 'security': return renderSecurityAdmin();
    case 'settings': return renderSettingsAdmin();
    default: return renderOverview();
  }
}

function clientOptions(selected = state.clientId) {
  return `<option value="">${esc(t('admin.selectClient'))}</option>${state.clients.map((client) => `<option value="${esc(client.id)}" ${client.id === selected ? 'selected' : ''}>${esc(client.business_name || client.full_name || client.email)}</option>`).join('')}`;
}

function projectOptions(clientId, selected = '') {
  const projects = state.projects.filter((project) => !clientId || project.client_id === clientId);
  return `<option value="">No project</option>${projects.map((project) => `<option value="${esc(project.id)}" ${project.id === selected ? 'selected' : ''}>${esc(project.name)}</option>`).join('')}`;
}

function projectServiceOptions(clientId, selected = '') {
  const services = state.services.filter((service) => !clientId || service.client_id === clientId);
  return `<option value="">Create/link automatically</option>${services.map((service) => `<option value="${esc(service.id)}" ${service.id === selected ? 'selected' : ''}>${esc(service.name)} (${esc(t(`services.${service.service_type}`))})</option>`).join('')}`;
}

function selectedClientName() {
  const client = state.clients.find((item) => item.id === state.clientId);
  return client?.business_name || client?.full_name || '';
}

function revenueSeries() {
  const now = new Date();
  const months = [];
  for (let index = 5; index >= 0; index -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    months.push({
      key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
      label: date.toLocaleDateString('en-IN', { month: 'short' }),
      total: 0,
    });
  }
  for (const invoice of state.invoices) {
    if (invoice.status !== 'paid') continue;
    const value = String(invoice.paid_at || invoice.invoice_date || '').slice(0, 7);
    const month = months.find((item) => item.key === value);
    if (month) month.total += invoiceTotal(invoice);
  }
  return months;
}

function renderOverview() {
  const expiring = state.expiries.filter((service) => {
    const left = daysLeft(service.expires_at);
    return left !== null && left <= 30;
  }).slice(0, 6);
  const recent = state.chatThreads.slice(0, 4);
  const months = revenueSeries();
  const max = Math.max(...months.map((month) => month.total), 1);
  const thisMonth = months[months.length - 1]?.total || 0;
  const outstanding = state.invoices
    .filter((invoice) => ['sent', 'overdue'].includes(invoice.status))
    .reduce((sum, invoice) => sum + invoiceTotal(invoice), 0);
  const totalInvoiced = state.invoices.reduce((sum, invoice) => sum + invoiceTotal(invoice), 0);
  const openProjects = state.projects.filter((project) => project.status !== 'live' && project.status !== 'paused');
  const upcoming = [...openProjects]
    .filter((project) => project.due_date)
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))
    .slice(0, 5);
  const newLeads = state.leads.filter((lead) => lead.status === 'new');

  return `
    <div class="admin-grid admin-grid--stats">
      <div class="admin-stat"><span>Paid this month</span><strong>${esc(moneyValue(thisMonth))}</strong></div>
      <div class="admin-stat"><span>Outstanding</span><strong class="stat-amber">${esc(moneyValue(outstanding))}</strong></div>
      <div class="admin-stat"><span>Total invoiced</span><strong>${esc(moneyValue(totalInvoiced))}</strong></div>
      <div class="admin-stat"><span>Clients</span><strong>${state.clients.length}</strong></div>
      <div class="admin-stat"><span>Projects</span><strong>${state.projects.length}</strong></div>
      <div class="admin-stat"><span>Invoices</span><strong>${state.invoices.length}</strong></div>
      <div class="admin-stat"><span>Open projects</span><strong>${openProjects.length}</strong></div>
      <div class="admin-stat"><span>Unpaid invoices</span><strong>${state.invoices.filter((invoice) => invoice.status !== 'paid' && invoice.status !== 'draft').length}</strong></div>
      <div class="admin-stat"><span>New leads</span><strong>${newLeads.length}</strong></div>
      <div class="admin-stat"><span>Unread messages</span><strong>${state.chatThreads.reduce((sum, thread) => sum + thread.unread, 0)}</strong></div>
    </div>

    <section class="admin-section">
      <div class="section-head"><h2>Revenue · last 6 months</h2><span class="muted small">Paid invoices, INR</span></div>
      <div class="revenue-chart">
        ${months.map((month) => `<div class="revenue-col"><span class="revenue-value">${month.total ? esc(inrValue(month.total)) : ''}</span><div class="revenue-bar"><span style="height:${Math.max(4, Math.round((month.total / max) * 100))}%"></span></div><small>${esc(month.label)}</small></div>`).join('')}
      </div>
    </section>

    <div class="admin-split">
      <section class="admin-section">
        <div class="section-head"><h2>Upcoming deadlines</h2><button type="button" class="textlink" data-action="nav" data-view="projects">View projects</button></div>
        ${upcoming.length ? `<div class="admin-list">${upcoming.map((project) => {
          const left = daysLeft(project.due_date);
          const client = state.clients.find((item) => item.id === project.client_id);
          return `<button type="button" class="admin-item" data-action="edit-project" data-id="${esc(project.id)}"><div class="admin-item-main"><strong>${esc(project.name)}</strong><small>${esc(client?.business_name || '')} · due ${esc(shortDate(project.due_date))} · ${esc(label(project.status))}</small></div><span class="chip ${left !== null && left < 0 ? 'chip-red' : left !== null && left <= 7 ? 'chip-amber' : ''}">${left !== null && left < 0 ? `${Math.abs(left)}d overdue` : `${left}d left`}</span></button>`;
        }).join('')}</div>` : `<div class="empty">No project deadlines yet.</div>`}
      </section>

      <section class="admin-section">
        <div class="section-head"><h2>Leads needing a reply</h2><button type="button" class="textlink" data-action="nav" data-view="leads">Open pipeline</button></div>
        ${newLeads.length ? `<div class="admin-list">${newLeads.slice(0, 5).map((lead) => `<button type="button" class="admin-item" data-action="edit-lead" data-id="${esc(lead.id)}"><div class="admin-item-main"><strong>${esc(lead.company)}</strong><small>${esc(lead.contact_name || '')} · ${esc(lead.source)} · ${esc((lead.services || []).join(' + '))}</small></div><span class="chip chip-amber">New</span></button>`).join('')}</div>` : `<div class="empty">No new leads.</div>`}
      </section>
    </div>

    <div class="admin-split">
      <section class="admin-section">
        <div class="section-head"><h2>Expiring soon</h2><button type="button" class="textlink" data-action="nav" data-view="expiries">View expiries</button></div>
        ${expiring.length ? `<div class="admin-list">${expiring.map((service) => `<div class="admin-item"><div class="admin-item-main"><strong>${esc(service.name)}</strong><small>${esc(service.business_name || service.full_name || '')} · expires ${esc(shortDate(service.expires_at))}</small></div><span class="chip ${daysLeft(service.expires_at) < 0 ? 'chip-red' : 'chip-amber'}">${daysLeft(service.expires_at)}d</span></div>`).join('')}</div>` : `<div class="empty">Nothing expiring in 30 days.</div>`}
      </section>

      <section class="admin-section">
        <div class="section-head"><h2>Recent messages</h2><button type="button" class="textlink" data-action="nav" data-view="chat">Open inbox</button></div>
        ${recent.length ? `<div class="admin-list">${recent.map((thread) => `<button type="button" class="admin-item" data-action="open-thread" data-client="${esc(thread.client_id)}"><div class="admin-item-main"><strong>${esc(thread.business_name || thread.full_name)}</strong><small>${esc(thread.last_message || '')} · ${esc(dateTime(thread.last_at))}</small></div>${thread.unread ? `<span class="thread-unread">${thread.unread}</span>` : ''}</button>`).join('')}</div>` : `<div class="empty">No messages yet.</div>`}
      </section>
    </div>
  `;
}

function filteredClients() {
  const term = state.filters.clients.search.trim().toLowerCase();
  return state.clients.filter((client) =>
    !term ||
    [client.business_name, client.full_name, client.email, client.phone, client.city, client.state]
      .join(' ')
      .toLowerCase()
      .includes(term),
  );
}

function renderClients() {
  const clients = filteredClients();
  return `
    <section class="admin-section" style="margin-top:0">
      <div class="section-head"><h2>${esc(t('admin.createClient'))}</h2></div>
      <p class="small muted" style="margin-bottom:12px">${esc(t('admin.createClientLead'))}</p>
      <form class="admin-form" data-admin-form="create-client">
        <div class="form-row">
          <div class="field"><label>${esc(t('admin.email'))}</label><input name="email" type="email" required></div>
          <div class="field"><label>${esc(t('admin.tempPassword'))}</label><input name="password" type="text" minlength="8" required></div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('admin.fullName'))}</label><input name="full_name" required></div>
          <div class="field"><label>${esc(t('admin.businessName'))}</label><input name="business_name" required></div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('admin.phone'))}</label><input name="phone" type="tel"></div>
          <div class="field"><label>City</label><input name="city"></div>
        </div>
        <div class="form-row">
          <div class="field"><label>State</label><input name="state"></div>
          <div class="field"><label>GSTIN</label><input name="gstin"></div>
        </div>
        <div class="field"><label>Address</label><input name="address"></div>
        <div class="field"><label>Services bought</label>${serviceChecks([])}</div>
        <div class="field"><label>Notes</label><textarea name="notes"></textarea></div>
        <button type="submit" class="btn btn-primary">${icon('plus')} ${esc(t('admin.create'))}</button>
      </form>
    </section>
    <section class="admin-section">
      <div class="section-head">
        <h2>${esc(t('admin.clientList'))}</h2>
        <div class="filter-bar"><input type="search" placeholder="Search clients" value="${esc(state.filters.clients.search)}" data-admin-filter="clients.search"></div>
      </div>
      ${clients.length ? `<div class="admin-list">${clients.map((client) => `<div class="admin-item"><div class="admin-item-main"><strong>${esc(client.business_name || client.full_name)}</strong><small>${esc(client.full_name)} · ${esc(client.email)}${client.phone ? ` · ${esc(client.phone)}` : ''}${client.city ? ` · ${esc(client.city)}` : ''}</small>${(client.services || []).length ? `<div class="tag-row">${client.services.map((service) => `<span class="tag">${esc(service)}</span>`).join('')}</div>` : ''}</div><div class="admin-item-actions"><button type="button" class="btn btn-primary btn-sm" data-action="view-client" data-id="${esc(client.id)}">Open</button><button type="button" class="btn btn-outline btn-sm" data-action="pick-client" data-client="${esc(client.id)}" data-view="services">${esc(t('admin.services'))}</button><button type="button" class="btn btn-ghost btn-sm" data-action="pick-client" data-client="${esc(client.id)}" data-view="invoices">${esc(t('admin.invoices'))}</button><button type="button" class="btn btn-ghost btn-sm" data-action="pick-client" data-client="${esc(client.id)}" data-view="calendar">${esc(t('admin.calendar'))}</button><button type="button" class="btn btn-ghost btn-sm" data-action="edit-client" data-id="${esc(client.id)}">Edit</button></div></div>`).join('')}</div>` : `<div class="empty">${esc(t('admin.noClients'))}</div>`}
    </section>
  `;
}

function renderClientDetail() {
  const client = state.clients.find((item) => item.id === state.clientId);
  if (!client) return `<div class="empty">Select a client first.</div>`;
  const projects = state.projects.filter((project) => project.client_id === client.id);
  const invoices = state.invoices.filter((invoice) => invoice.client_id === client.id);
  const outstanding = invoices
    .filter((invoice) => ['sent', 'overdue'].includes(invoice.status))
    .reduce((sum, invoice) => sum + invoiceTotal(invoice), 0);
  const paid = invoices.filter((invoice) => invoice.status === 'paid').reduce((sum, invoice) => sum + invoiceTotal(invoice), 0);
  return `
    <div class="section-head" style="margin-top:0">
      <button type="button" class="textlink" data-action="nav" data-view="clients">← All clients</button>
      <div class="admin-item-actions">
        <button type="button" class="btn btn-outline btn-sm" data-action="edit-client" data-id="${esc(client.id)}">Edit client</button>
        <button type="button" class="btn btn-ghost btn-sm danger" data-action="delete-client" data-id="${esc(client.id)}">Delete client</button>
      </div>
    </div>

    <section class="detail-card">
      <div>
        <span class="kicker">Client</span>
        <h2>${esc(client.business_name || client.full_name)}</h2>
        <p class="muted">${esc(client.full_name)} · ${esc(client.email)}</p>
        <div class="tag-row">${(client.services || []).map((service) => `<span class="tag">${esc(service)}</span>`).join('') || '<span class="tag">No services recorded</span>'}</div>
      </div>
      <div class="detail-stats">
        <div><span>Phone</span><strong class="detail-text">${esc(client.phone || '—')}</strong></div>
        <div><span>City</span><strong class="detail-text">${esc([client.city, client.state].filter(Boolean).join(', ') || '—')}</strong></div>
        <div><span>GSTIN</span><strong class="detail-text">${esc(client.gstin || '—')}</strong></div>
        <div><span>Client since</span><strong class="detail-text">${esc(shortDate(client.created_at))}</strong></div>
      </div>
    </section>

    <div class="admin-grid" style="margin-top:14px">
      <div class="admin-stat"><span>Projects</span><strong>${projects.length}</strong></div>
      <div class="admin-stat"><span>Invoices</span><strong>${invoices.length}</strong></div>
      <div class="admin-stat"><span>Outstanding</span><strong class="stat-amber">${esc(moneyValue(outstanding))}</strong></div>
      <div class="admin-stat"><span>Paid to date</span><strong class="stat-green">${esc(moneyValue(paid))}</strong></div>
    </div>

    ${client.address || client.notes ? `<section class="admin-section"><h2>Notes</h2><div class="admin-item"><div class="admin-item-main"><small>${esc([client.address, client.city, client.state].filter(Boolean).join(', '))}</small><p class="small muted" style="margin-top:6px">${esc(client.notes || '')}</p></div></div></section>` : ''}

    <section class="admin-section">
      <div class="section-head"><h2>Projects</h2><button type="button" class="btn btn-outline btn-sm" data-action="new-project" data-client="${esc(client.id)}">Add project</button></div>
      ${projects.length ? `<div class="admin-list">${projects.map((project) => `<button type="button" class="admin-item" data-action="edit-project" data-id="${esc(project.id)}"><div class="admin-item-main"><strong>${esc(project.name)}</strong><small>${esc((project.services || []).join(' + '))} · ${esc(label(project.status))} · due ${esc(shortDate(project.due_date))}</small></div><span class="chip">${esc(moneyValue(project.budget))}</span></button>`).join('')}</div>` : `<div class="empty">No projects yet.</div>`}
    </section>

    <section class="admin-section">
      <div class="section-head"><h2>Invoices</h2><button type="button" class="btn btn-outline btn-sm" data-action="new-invoice" data-client="${esc(client.id)}">Create invoice</button></div>
      ${invoices.length ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Invoice</th><th>Issued</th><th>Due</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>${invoices.map((invoice) => `<tr><td>${esc(invoice.invoice_number)}</td><td>${esc(shortDate(invoice.invoice_date))}</td><td>${esc(shortDate(invoice.due_date))}</td><td>${esc(moneyValue(invoiceTotal(invoice)))}</td><td><span class="chip ${invoice.status === 'paid' ? 'chip-green' : invoice.status === 'overdue' ? 'chip-red' : 'chip-amber'}">${esc(label(invoice.status))}</span></td><td><button type="button" class="textlink" data-action="edit-invoice" data-id="${esc(invoice.id)}">Edit</button></td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">No invoices yet.</div>`}
    </section>
  `;
}

function filteredLeads() {
  const { search, status } = state.filters.leads;
  const term = search.trim().toLowerCase();
  return state.leads.filter((lead) => {
    if (status !== 'all' && lead.status !== status) return false;
    return !term || [lead.company, lead.contact_name, lead.phone, lead.email, lead.source, (lead.services || []).join(' ')].join(' ').toLowerCase().includes(term);
  });
}

function renderLeads() {
  const leads = filteredLeads();
  return `
    <section class="admin-section" style="margin-top:0">
      <div class="section-head">
        <h2>Leads pipeline</h2>
        <button type="button" class="btn btn-primary btn-sm" data-action="new-lead">${icon('plus')} Add lead</button>
      </div>
      <p class="small muted">Every enquiry, follow-up date and quote in one place. WhatsApp opens a chat with the lead's number.</p>
      <div class="filter-bar" style="margin-top:12px">
        <input type="search" placeholder="Search company, contact, phone" value="${esc(state.filters.leads.search)}" data-admin-filter="leads.search">
        <select data-admin-filter="leads.status"><option value="all">All statuses</option>${options(LEAD_STATUSES, state.filters.leads.status)}</select>
      </div>
      ${leads.length ? `<div class="admin-table-wrap" style="margin-top:14px"><table class="admin-table"><thead><tr><th>Company</th><th>Contact</th><th>Services</th><th>Quote</th><th>Status</th><th>Follow up</th><th></th></tr></thead><tbody>${leads.map((lead) => `<tr><td><strong>${esc(lead.company)}</strong><br><small>${esc(lead.source)}</small></td><td>${esc(lead.contact_name || '—')}<br><small>${esc(lead.phone || lead.email || '')}</small></td><td>${esc((lead.services || []).join(' + '))}</td><td>${esc(quoteText(lead))}</td><td><span class="chip ${lead.status === 'won' ? 'chip-green' : lead.status === 'lost' ? 'chip-red' : lead.status === 'new' ? 'chip-amber' : ''}">${esc(label(lead.status))}</span></td><td>${esc(shortDate(lead.follow_up) || '—')}</td><td><div class="admin-item-actions">${lead.phone ? `<a class="btn btn-ghost btn-sm" href="https://wa.me/${esc(String(lead.phone).replace(/\D/g, ''))}?text=${encodeURIComponent(`Hi ${lead.contact_name || lead.company}, this is ZS Tech.`)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}<button type="button" class="btn btn-outline btn-sm" data-action="edit-lead" data-id="${esc(lead.id)}">Edit</button><button type="button" class="btn btn-ghost btn-sm danger" data-action="delete-lead" data-id="${esc(lead.id)}">Delete</button></div></td></tr>`).join('')}</tbody></table></div>` : `<div class="empty" style="margin-top:14px">No leads match this filter.</div>`}
    </section>
  `;
}

// ---------- leads desk (caller role) ----------

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const leadChipClass = (status) => (status === 'won' ? 'chip-green' : status === 'lost' ? 'chip-red' : status === 'new' ? 'chip-amber' : '');
const telHref = (phone) => `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;
const waHref = (lead) => `https://wa.me/${String(lead.phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(`Hi ${lead.contact_name || lead.company}, this is ZS Tech.`)}`;

function callerStats() {
  const open = state.leads.filter((lead) => !['won', 'lost'].includes(lead.status));
  return {
    all: state.leads.length,
    open: open.length,
    due: open.filter((lead) => lead.follow_up && lead.follow_up <= todayStr()).length,
    won: state.leads.filter((lead) => lead.status === 'won').length,
  };
}

function callerLeads() {
  const order = { new: 0, contacted: 1, qualified: 2, proposal: 3, won: 4, lost: 5 };
  return filteredLeads().slice().sort((a, b) => {
    const oa = order[a.status] ?? 9;
    const ob = order[b.status] ?? 9;
    if (oa !== ob) return oa - ob;
    const fa = a.follow_up || '9999-99-99';
    const fb = b.follow_up || '9999-99-99';
    if (fa !== fb) return fa < fb ? -1 : 1;
    return String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || ''));
  });
}

function callerLeadCard(lead) {
  const due = lead.follow_up && lead.follow_up <= todayStr() && !['won', 'lost'].includes(lead.status);
  return `
    <article class="caller-card${due ? ' is-due' : ''}">
      <div class="caller-card-top">
        <div class="caller-card-name"><strong>${esc(lead.company)}</strong><small>${esc([lead.contact_name, lead.source].filter(Boolean).join(' · '))}</small></div>
        <select class="chip caller-status-select ${leadChipClass(lead.status)}" data-caller-status="${esc(lead.id)}" aria-label="Status for ${esc(lead.company)}">${options(LEAD_STATUSES, lead.status)}</select>
      </div>
      <div class="caller-card-contact">
        ${lead.phone ? `<a href="${esc(telHref(lead.phone))}">${esc(lead.phone)}</a>` : '<span class="muted">No phone</span>'}
        ${lead.email ? `<a href="mailto:${esc(lead.email)}">${esc(lead.email)}</a>` : ''}
      </div>
      <p class="small muted" style="margin:10px 0 0">${esc((lead.services || []).join(' + ') || 'No services')}${Number(lead.budget) ? ` · ${esc(money(lead.budget))}` : ''}</p>
      <div class="caller-card-foot">
        <span class="small ${due ? 'caller-due' : 'muted'}">${lead.follow_up ? `Follow up ${esc(shortDate(lead.follow_up))}` : 'No follow-up set'}</span>
        <div class="admin-item-actions">
          ${lead.phone ? `<a class="btn btn-ghost btn-sm" href="${esc(waHref(lead))}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
          ${lead.phone ? `<a class="btn btn-ghost btn-sm" href="${esc(telHref(lead.phone))}">Call</a>` : ''}
          <button type="button" class="btn btn-outline btn-sm" data-action="caller-lead" data-id="${esc(lead.id)}">Open</button>
        </div>
      </div>
    </article>
  `;
}

function renderCallerLeads() {
  const stats = callerStats();
  const leads = callerLeads();
  return `
    <section class="admin-section" style="margin-top:0">
      <div class="admin-grid admin-grid--stats">
        <div class="admin-stat"><span>All leads</span><strong>${stats.all}</strong></div>
        <div class="admin-stat"><span>In progress</span><strong>${stats.open}</strong></div>
        <div class="admin-stat"><span>Follow-up due</span><strong class="${stats.due ? 'stat-amber' : ''}">${stats.due}</strong></div>
        <div class="admin-stat"><span>Won</span><strong>${stats.won}</strong></div>
      </div>
      <div class="filter-bar" style="margin-top:18px">
        <input type="search" placeholder="Search company, contact, phone" value="${esc(state.filters.leads.search)}" data-admin-filter="leads.search">
        <select data-admin-filter="leads.status"><option value="all">All statuses</option>${options(LEAD_STATUSES, state.filters.leads.status)}</select>
      </div>
      ${leads.length ? `<div class="caller-grid">${leads.map(callerLeadCard).join('')}</div>` : `<div class="empty" style="margin-top:14px">No leads match this filter.</div>`}
    </section>
  `;
}

function openCallerLeadModal(lead) {
  if (!lead) return;
  openModal(`
    <div class="modal-head"><div><h2>${esc(lead.company)}</h2><p>${esc([lead.contact_name, lead.source].filter(Boolean).join(' · ') || 'Lead')}</p></div><button type="button" class="modal-close" data-action="close-modal">${icon('close')}</button></div>
    <div class="caller-contact-row">
      ${lead.phone ? `<a class="btn btn-outline btn-sm" href="${esc(telHref(lead.phone))}">Call ${esc(lead.phone)}</a>` : ''}
      ${lead.phone ? `<a class="btn btn-ghost btn-sm" href="${esc(waHref(lead))}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
      ${lead.email ? `<a class="btn btn-ghost btn-sm" href="mailto:${esc(lead.email)}">${esc(lead.email)}</a>` : ''}
    </div>
    <dl class="caller-facts">
      <div><dt>Services</dt><dd>${esc((lead.services || []).join(' + ') || 'None')}</dd></div>
      <div><dt>Quote</dt><dd>${Number(lead.budget) ? esc(money(lead.budget)) : 'Not set'}</dd></div>
      <div><dt>Added</dt><dd>${esc(shortDate(lead.created_at) || '-')}</dd></div>
      <div><dt>Updated</dt><dd>${esc(shortDate(lead.updated_at) || '-')}</dd></div>
    </dl>
    <form class="admin-form" data-admin-form="save-caller-lead" data-id="${esc(lead.id)}">
      <div class="form-row">
        <div class="field"><label>Status</label><select name="status">${options(LEAD_STATUSES, lead.status)}</select></div>
        <div class="field"><label>Follow-up date</label><input name="follow_up" type="date" value="${esc(lead.follow_up || '')}"></div>
      </div>
      <div class="field"><label>Call notes</label><textarea name="notes" rows="5" placeholder="What happened on the call?">${esc(lead.notes || '')}</textarea></div>
      <div class="caller-note-quick">
        ${['No answer', 'Callback later', 'Not interested', 'Interested - send quote'].map((note) => `<button type="button" class="btn btn-ghost btn-sm" data-action="caller-append-note" data-note="${esc(note)}">${esc(note)}</button>`).join('')}
      </div>
      <div class="admin-item-actions" style="justify-content:flex-end">
        <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Save lead</button>
      </div>
    </form>
  `);
}

async function saveCallerLeadForm(form, id) {
  const payload = {
    status: form.querySelector('[name="status"]').value,
    follow_up: form.querySelector('[name="follow_up"]').value || null,
    notes: form.querySelector('[name="notes"]').value.trim() || null,
  };
  try {
    await updateLead(id, payload);
    closeModal();
    toast('Lead updated');
    renderShell();
  } catch (error) {
    toast(error.message, 'error');
  }
}

// ---------- direct messages between the caller and the admin ----------

function teamBubble(message) {
  const mine = isCaller() ? message.sender_role === 'caller' : message.sender_role === 'admin';
  const who = message.sender_role === 'admin' ? 'Admin' : 'Caller';
  return `<div class="msg ${mine ? 'client' : 'admin'}">${esc(message.body)}<small>${mine ? 'You' : who} · ${esc(dateTime(message.created_at))}</small></div>`;
}

function scrollTeamChat() {
  const container = document.getElementById('admin-chat-messages');
  if (container) container.scrollTop = container.scrollHeight;
}

function renderCallerMessages() {
  return `
    <section class="admin-section" style="margin-top:0">
      <div class="caller-chat">
        <div class="chat-head" style="padding:14px 16px"><h2>ZS Tech</h2><p>Message the admin directly.</p></div>
        <div class="chat-messages" id="admin-chat-messages">
          ${state.teamMessages.length ? state.teamMessages.map(teamBubble).join('') : `<div class="empty">No messages yet. Say hello.</div>`}
        </div>
        <form class="chat-form" data-admin-form="send-team-message">
          <input name="body" type="text" placeholder="Write a message..." required maxlength="4000">
          <button type="submit" class="btn btn-primary" aria-label="Send">${icon('send')}</button>
        </form>
      </div>
    </section>
  `;
}

async function loadTeamChat() {
  const { data, error } = await db.from('team_messages').select('*').order('created_at', { ascending: true });
  if (error) throw error;
  state.teamMessages = data || [];
  state.teamCallerId = state.profile.id;
  await markTeamMessagesRead();
}

async function markTeamMessagesRead() {
  if (!state.teamMessages.some((message) => message.sender_role === 'admin' && !message.read_by_caller)) return;
  await db.from('team_messages').update({ read_by_caller: true }).eq('caller_id', state.profile.id).eq('sender_role', 'admin').eq('read_by_caller', false);
}

async function sendTeamMessage(form) {
  const body = form.querySelector('[name="body"]').value.trim();
  if (!body) return;
  const { error } = await db.from('team_messages').insert({
    caller_id: state.profile.id,
    sender_role: 'caller',
    body,
    read_by_caller: true,
  });
  if (error) { toast(error.message, 'error'); return; }
  form.querySelector('[name="body"]').value = '';
  await loadTeamChat();
  renderShell();
  scrollTeamChat();
}

function subscribeTeamLive() {
  if (!db || state.teamChannel) return;
  state.teamChannel = db
    .channel('team-messages-live')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'team_messages' }, async (payload) => {
      const message = payload.new;
      if (isCaller()) {
        if (state.view !== 'messages') return;
        await loadTeamChat();
        const active = document.activeElement;
        const typing = active && ['INPUT', 'TEXTAREA'].includes(active.tagName);
        if (!typing) {
          renderShell();
          scrollTeamChat();
        }
        return;
      }
      if (state.view !== 'chat') return;
      if (message.caller_id === state.chatClientId && message.sender_role === 'caller') {
        state.chatMessages.push(message);
        const container = document.getElementById('admin-chat-messages');
        if (container) {
          container.insertAdjacentHTML('beforeend', `<div class="msg admin">${esc(message.body)}<small>${esc(dateTime(message.created_at))}</small></div>`);
          container.scrollTop = container.scrollHeight;
        }
        await db.from('team_messages').update({ read_by_admin: true }).eq('id', message.id);
      }
      await loadChatThreads();
    })
    .subscribe();
}

function filteredProjects() {
  const { search, status, client } = state.filters.projects;
  const term = search.trim().toLowerCase();
  return state.projects.filter((project) => {
    if (status !== 'all' && project.status !== status) return false;
    if (client !== 'all' && project.client_id !== client) return false;
    const owner = state.clients.find((item) => item.id === project.client_id);
    return !term || [project.name, owner?.business_name, owner?.full_name, (project.services || []).join(' ')].join(' ').toLowerCase().includes(term);
  });
}

function renderProjects() {
  const projects = filteredProjects();
  const upcoming = [...state.projects]
    .filter((project) => project.due_date && project.status !== 'live')
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))
    .slice(0, 4);
  return `
    <section class="admin-section" style="margin-top:0">
      <div class="section-head">
        <h2>Projects</h2>
        <button type="button" class="btn btn-primary btn-sm" data-action="new-project">${icon('plus')} Add project</button>
      </div>
      <p class="small muted">Budget, quote tier, dates and progress for every client project. Overdue dates are highlighted in red.</p>
      <div class="filter-bar" style="margin-top:12px">
        <input type="search" placeholder="Search projects" value="${esc(state.filters.projects.search)}" data-admin-filter="projects.search">
        <select data-admin-filter="projects.status"><option value="all">All statuses</option>${options(PROJECT_STATUSES, state.filters.projects.status)}</select>
        <select data-admin-filter="projects.client"><option value="all">All clients</option>${state.clients.map((client) => `<option value="${esc(client.id)}" ${state.filters.projects.client === client.id ? 'selected' : ''}>${esc(client.business_name || client.full_name)}</option>`).join('')}</select>
      </div>
      ${upcoming.length ? `<div class="deadline-strip">${upcoming.map((project) => {
        const left = daysLeft(project.due_date);
        return `<button type="button" class="deadline ${left !== null && left < 0 ? 'overdue' : ''}" data-action="edit-project" data-id="${esc(project.id)}"><strong>${esc(project.name)}</strong><small>${esc(shortDate(project.due_date))} · ${left !== null && left < 0 ? `${Math.abs(left)} days overdue` : `${left} days left`}</small></button>`;
      }).join('')}</div>` : ''}
      ${projects.length ? `<div class="admin-list" style="margin-top:14px">${projects.map((project) => {
        const client = state.clients.find((item) => item.id === project.client_id);
        const left = daysLeft(project.due_date);
        const projectInvoices = state.invoices.filter((invoice) => invoice.project_id === project.id);
        const billed = projectInvoices.reduce((sum, invoice) => sum + invoiceTotal(invoice), 0);
        const due = projectInvoices.filter((invoice) => ['sent', 'overdue'].includes(invoice.status)).reduce((sum, invoice) => sum + invoiceTotal(invoice), 0);
        return `<div class="admin-item ${left !== null && left < 0 && project.status !== 'live' ? 'overdue-row' : ''}"><div class="admin-item-main"><strong>${esc(project.name)}</strong><small>${esc(client?.business_name || 'No client')} · ${esc((project.services || []).join(' + '))} · ${esc(label(project.status))} · due ${esc(shortDate(project.due_date) || '—')}</small><small class="project-invoice-line">${projectInvoices.length} invoice${projectInvoices.length === 1 ? '' : 's'} · ${esc(moneyValue(billed))} billed${due ? ` · ${esc(moneyValue(due))} due` : ''}</small><div class="progress" style="margin-top:8px;max-width:260px"><span style="width:${Number(project.progress) || 0}%"></span></div></div><div class="admin-item-actions"><span class="chip ${left !== null && left < 0 && project.status !== 'live' ? 'chip-red' : ''}">${esc(moneyValue(project.budget))} · ${Number(project.progress) || 0}%</span><button type="button" class="btn btn-ghost btn-sm" data-action="project-invoices" data-id="${esc(project.id)}">Invoices (${projectInvoices.length})</button><button type="button" class="btn btn-outline btn-sm" data-action="new-invoice" data-client="${esc(project.client_id)}" data-project="${esc(project.id)}">+ Invoice</button><button type="button" class="btn btn-outline btn-sm" data-action="edit-project" data-id="${esc(project.id)}">Edit</button><button type="button" class="btn btn-ghost btn-sm danger" data-action="delete-project" data-id="${esc(project.id)}">Delete</button></div></div>`;
      }).join('')}</div>` : `<div class="empty" style="margin-top:14px">No projects match this filter.</div>`}
    </section>
  `;
}

function renderSocial() {
  const { search, platform, status } = state.filters.social;
  const term = search.trim().toLowerCase();
  const posts = state.social.filter((post) => {
    if (platform !== 'all' && post.platform !== platform) return false;
    if (status !== 'all' && post.status !== status) return false;
    return !term || [post.title, post.notes].join(' ').toLowerCase().includes(term);
  });
  return `
    <section class="admin-section" style="margin-top:0">
      <div class="section-head">
        <h2>Social scheduling</h2>
        <div class="admin-item-actions">
          <a class="btn btn-outline btn-sm" href="${esc(state.settings.postiz_url || 'https://app.postiz.com')}" target="_blank" rel="noopener noreferrer">${icon('external')} Open Postiz</a>
          <button type="button" class="btn btn-primary btn-sm" data-action="new-social">${icon('plus')} Add post</button>
        </div>
      </div>
      <p class="small muted">Plan posts here, then publish in Postiz. This is separate from the client approval calendar.</p>
      <div class="filter-bar" style="margin-top:12px">
        <input type="search" placeholder="Search posts" value="${esc(search)}" data-admin-filter="social.search">
        <select data-admin-filter="social.platform"><option value="all">All platforms</option>${options(SOCIAL_PLATFORMS, platform)}</select>
        <select data-admin-filter="social.status"><option value="all">All statuses</option>${options(SOCIAL_STATUSES, status)}</select>
      </div>
      ${posts.length ? `<div class="admin-table-wrap" style="margin-top:14px"><table class="admin-table"><thead><tr><th>Post</th><th>Platform</th><th>Date</th><th>Status</th><th>Notes</th><th></th></tr></thead><tbody>${posts.map((post) => `<tr><td><strong>${esc(post.title)}</strong></td><td>${esc(post.platform)}</td><td>${esc(shortDate(post.post_date))}</td><td><span class="chip ${post.status === 'published' ? 'chip-green' : post.status === 'scheduled' ? 'chip-amber' : ''}">${esc(label(post.status))}</span></td><td>${esc(post.notes || '—')}</td><td><div class="admin-item-actions"><button type="button" class="btn btn-outline btn-sm" data-action="edit-social" data-id="${esc(post.id)}">Edit</button><button type="button" class="btn btn-ghost btn-sm danger" data-action="delete-social" data-id="${esc(post.id)}">Delete</button></div></td></tr>`).join('')}</tbody></table></div>` : `<div class="empty" style="margin-top:14px">No posts match this filter.</div>`}
    </section>
  `;
}

function renderContent() {
  const items = state.content.filter((item) => item.kind === state.contentKind);
  return `
    <section class="admin-section" style="margin-top:0">
      <div class="section-head">
        <h2>Website content</h2>
        <div class="admin-item-actions">
          <button type="button" class="btn btn-outline btn-sm" data-action="export-content">${icon('download')} Export JSON</button>
          <button type="button" class="btn btn-primary btn-sm" data-action="new-content">${icon('plus')} Add item</button>
        </div>
      </div>
      <p class="small muted">Edit the services, testimonials and FAQs shown on zstech.space. Export the JSON when you want to update the public site.</p>
      <div class="tabs" style="margin-top:12px">${CONTENT_KINDS.map(([kind, text]) => `<button type="button" class="${state.contentKind === kind ? 'active' : ''}" data-action="content-kind" data-kind="${kind}">${esc(text)}</button>`).join('')}</div>
      ${items.length ? `<div class="admin-list" style="margin-top:14px">${items.map((item) => `<div class="admin-item ${item.visible ? '' : 'is-hidden'}"><div class="admin-item-main"><strong>${esc(item.title)}</strong><small>${esc(item.subtitle || '')}${item.body ? ` · ${esc(String(item.body).slice(0, 110))}` : ''}</small></div><div class="admin-item-actions"><span class="chip ${item.visible ? 'chip-green' : ''}">${item.visible ? 'Visible' : 'Hidden'}</span><button type="button" class="btn btn-ghost btn-sm" data-action="toggle-content" data-id="${esc(item.id)}">${item.visible ? 'Hide' : 'Show'}</button><button type="button" class="btn btn-outline btn-sm" data-action="edit-content" data-id="${esc(item.id)}">Edit</button><button type="button" class="btn btn-ghost btn-sm danger" data-action="delete-content" data-id="${esc(item.id)}">Delete</button></div></div>`).join('')}</div>` : `<div class="empty" style="margin-top:14px">No items in this section.</div>`}
    </section>
  `;
}

function renderExportsAdmin() {
  const invoices = state.invoices;
  const clients = state.clients;
  const totalInvoiced = invoices.reduce((sum, invoice) => sum + invoiceTotal(invoice), 0);
  const totalPaid = invoices.filter((invoice) => invoice.status === 'paid').reduce((sum, invoice) => sum + invoiceTotal(invoice), 0);
  const itemCount = invoices.reduce((sum, invoice) => sum + (Array.isArray(invoice.items) ? invoice.items.length : 0), 0);
  return `
    <section class="admin-section" style="margin-top:0">
      <h2>Exports and backup</h2>
      <div class="export-hero">
        <div>
          <span class="kicker">Excel</span>
          <h3>One workbook, four sheets</h3>
          <p class="muted small">Clients, Invoices, Invoice Items and Summary. Opens in Excel, Google Sheets or LibreOffice.</p>
          <div class="export-stats"><span><strong>${clients.length}</strong> clients</span><span><strong>${invoices.length}</strong> invoices</span><span><strong>${itemCount}</strong> line items</span><span><strong>${moneyValue(totalInvoiced)}</strong> invoiced</span><span><strong>${moneyValue(totalPaid)}</strong> paid</span></div>
        </div>
        <button type="button" class="btn btn-primary" data-action="export-excel">${icon('download')} Download Excel</button>
      </div>
    </section>

    <div class="admin-split">
      <section class="admin-section">
        <h2>JSON backup</h2>
        <p class="small muted">Download every admin record: clients, services, invoices, calendar, chat, leads, projects, social posts, content and settings.</p>
        <div class="admin-item-actions" style="margin-top:12px"><button type="button" class="btn btn-outline" data-action="backup">${icon('download')} Download backup</button></div>
        <form class="admin-form" data-admin-form="restore-backup" style="margin-top:18px">
          <div class="field"><label>Restore from a backup file</label><input name="backup_file" type="file" accept="application/json,.json" required></div>
          <p class="small muted">Restore merges the records in the file. Existing rows with the same ID are updated. Client logins are not changed.</p>
          <button type="submit" class="btn btn-outline">Restore backup</button>
        </form>
      </section>

      <section class="admin-section">
        <h2>Reset demo data</h2>
        <p class="small muted">Clears leads, projects, social posts and website content, then puts back the demo rows. Client accounts, services, invoices and chat are not touched.</p>
        <button type="button" class="btn btn-ghost danger" data-action="reset-demo" style="margin-top:12px">Reset demo data</button>
      </section>
    </div>
  `;
}

function renderSecurityAdmin() {
  const expires = state.session?.expires_at ? new Date(state.session.expires_at * 1000) : null;
  const attempts = failedLogins();
  return `
    <section class="admin-section" style="margin-top:0">
      <h2>Security</h2>
      <p class="small muted">Supabase handles the real authentication. This page shows what is happening on your account and lets you sign out other devices.</p>
      <div class="admin-grid" style="margin-top:14px">
        <div class="admin-stat"><span>Signed in as</span><strong class="detail-text">${esc(state.profile?.email || '')}</strong></div>
        <div class="admin-stat"><span>This device</span><strong class="detail-text">${esc(deviceName())}</strong></div>
        <div class="admin-stat"><span>Session expires</span><strong class="detail-text">${expires ? esc(expires.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : '—'}</strong></div>
        <div class="admin-stat"><span>Login alerts</span><strong class="detail-text">${localStorage.getItem('zs-admin-alerts') === 'off' ? 'Off' : 'On'}</strong></div>
      </div>
    </section>

    <div class="admin-split">
      <section class="admin-section">
        <h2>Device and alerts</h2>
        <form class="admin-form" data-admin-form="save-security">
          <div class="field"><label>Device name</label><input name="device" value="${esc(deviceName())}" maxlength="60"></div>
          <label class="check" style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="alerts" ${localStorage.getItem('zs-admin-alerts') === 'off' ? '' : 'checked'}> Show browser alerts for new client messages</label>
          <button type="submit" class="btn btn-primary">Save device</button>
        </form>
        <div class="admin-item-actions" style="margin-top:14px">
          <button type="button" class="btn btn-outline" data-action="signout-others">Sign out all other devices</button>
          <button type="button" class="btn btn-ghost" data-action="notifications">Enable browser alerts</button>
        </div>
      </section>

      <section class="admin-section">
        <h2>Two-factor authentication</h2>
        <div class="admin-item"><div class="admin-item-main"><strong>Turn on 2FA in Supabase</strong><small>Supabase Dashboard → Authentication → Providers → Email → enable MFA (TOTP), then ask each admin to enrol an authenticator app. Keep recovery codes offline.</small></div></div>
        <p class="small muted" style="margin-top:10px">Use a unique password, keep the owner email secure, and sign out other devices if you see a login you do not recognise.</p>
      </section>
    </div>

    <section class="admin-section">
      <h2>Client sessions</h2>
      <p class="small muted">Clients stay signed in across visits. You can send a password reset email or log a client out of every device here.</p>
      ${state.clients.length ? `<div class="admin-list" style="margin-top:12px">${state.clients.map((client) => `<div class="admin-item"><div class="admin-item-main"><strong>${esc(client.business_name || client.full_name)}</strong><small>${esc(client.full_name)} · ${esc(client.email)}</small></div><div class="admin-item-actions"><button type="button" class="btn btn-primary btn-sm" data-action="client-temp-password" data-id="${esc(client.id)}">Set temp password</button><button type="button" class="btn btn-outline btn-sm" data-action="client-reset-email" data-id="${esc(client.id)}">Send reset email</button><button type="button" class="btn btn-ghost btn-sm danger" data-action="client-logout" data-id="${esc(client.id)}">Log out client</button></div></div>`).join('')}</div>` : `<div class="empty">No clients yet.</div>`}
    </section>

    <section class="admin-section">
      <h2>Recent logins</h2>
      ${state.loginEvents.length ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>When</th><th>Event</th><th>Device</th><th>Detail</th></tr></thead><tbody>${state.loginEvents.map((event) => `<tr><td>${esc(dateTime(event.created_at))}</td><td>${esc(label(event.event))}</td><td>${esc(event.device || '—')}</td><td>${esc(event.detail || '—')}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">No login events recorded yet.</div>`}
      <h3 style="margin-top:18px;font-size:15px">Failed attempts on this device</h3>
      ${attempts.length ? `<div class="admin-list" style="margin-top:8px">${attempts.map((attempt) => `<div class="admin-item"><div class="admin-item-main"><small>${esc(dateTime(attempt))} · wrong email or password</small></div></div>`).join('')}</div>` : `<div class="empty" style="margin-top:8px">No failed attempts recorded on this device.</div>`}
    </section>
  `;
}

function renderServices() {
  const client = selectedClientName();
  return `
    <div class="field" style="max-width:420px"><label>${esc(t('admin.selectClient'))}</label><select data-admin-select="client" data-view="services">${clientOptions()}</select></div>
    ${!state.clientId ? `<div class="empty" style="margin-top:16px">${esc(t('admin.selectClientFirst'))}</div>` : `
      <section class="admin-section">
        <h2>${esc(client)}</h2>
        ${state.services.length ? `<div class="admin-list">${state.services.map(renderServiceEditor).join('')}</div>` : `<div class="empty">${esc(t('admin.noServices'))}</div>`}
      </section>
      <section class="admin-section">
        <h2>${esc(t('admin.addService'))}</h2>
        <form class="admin-form" data-admin-form="add-service">
          <div class="form-row">
            <div class="field"><label>${esc(t('admin.serviceType'))}</label><select name="service_type">${Object.keys(STAGES).map((type) => `<option value="${type}">${esc(t(`services.${type}`))}</option>`).join('')}</select></div>
            <div class="field"><label>${esc(t('admin.serviceName'))}</label><input name="name" required></div>
          </div>
          <div class="form-row">
            <div class="field"><label>${esc(t('admin.stage'))}</label><input name="stage_index" type="number" min="0" max="5" value="0"></div>
            <div class="field"><label>${esc(t('admin.progress'))}</label><input name="progress" type="number" min="0" max="100" value="0"></div>
          </div>
          <div class="form-row">
            <div class="field"><label>${esc(t('admin.started'))}</label><input name="started_at" type="date"></div>
            <div class="field"><label>${esc(t('admin.completed'))}</label><input name="completed_at" type="date"></div>
          </div>
          <div class="form-row">
            <div class="field"><label>${esc(t('admin.expires'))}</label><input name="expires_at" type="date"></div>
            <div class="field"><label>${esc(t('admin.renewal'))}</label><select name="renewal_type"><option value="none">${esc(t('common.none'))}</option><option value="monthly">${esc(t('common.monthly'))}</option><option value="yearly">${esc(t('common.yearly'))}</option></select></div>
          </div>
          <button type="submit" class="btn btn-primary">${icon('plus')} ${esc(t('admin.add'))}</button>
        </form>
      </section>
    `}
  `;
}

function renderServiceEditor(service) {
  const stages = stageNames(service.service_type);
  return `
    <form class="admin-item" data-admin-form="save-service" data-id="${esc(service.id)}">
      <div class="admin-item-main">
        <strong>${esc(service.name)}</strong>
        <small>${esc(t(`services.${service.service_type}`))}</small>
      </div>
      <div class="form-row" style="flex:1 1 520px">
        <div class="field"><label>${esc(t('admin.stage'))}</label><select name="stage_index">${stages.map((stage, index) => `<option value="${index}" ${Number(service.stage_index) === index ? 'selected' : ''}>${esc(stage)}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(t('admin.progress'))}</label><input name="progress" type="number" min="0" max="100" value="${service.progress}"></div>
        <div class="field"><label>${esc(t('admin.status'))}</label><select name="status"><option value="active" ${service.status === 'active' ? 'selected' : ''}>${esc(t('common.active'))}</option><option value="completed" ${service.status === 'completed' ? 'selected' : ''}>${esc(t('common.completed'))}</option><option value="stopped" ${service.status === 'stopped' ? 'selected' : ''}>${esc(t('common.stopped'))}</option></select></div>
        <div class="field"><label>${esc(t('admin.started'))}</label><input name="started_at" type="date" value="${service.started_at || ''}"></div>
        <div class="field"><label>${esc(t('admin.completed'))}</label><input name="completed_at" type="date" value="${service.completed_at || ''}"></div>
        <div class="field"><label>${esc(t('admin.expires'))}</label><input name="expires_at" type="date" value="${service.expires_at || ''}"></div>
        <div class="field"><label>${esc(t('admin.renewal'))}</label><select name="renewal_type"><option value="none" ${service.renewal_type === 'none' ? 'selected' : ''}>${esc(t('common.none'))}</option><option value="monthly" ${service.renewal_type === 'monthly' ? 'selected' : ''}>${esc(t('common.monthly'))}</option><option value="yearly" ${service.renewal_type === 'yearly' ? 'selected' : ''}>${esc(t('common.yearly'))}</option></select></div>
      </div>
      <div class="admin-item-actions">
        <button type="submit" class="btn btn-primary btn-sm">${esc(t('admin.saveChanges'))}</button>
        ${service.status === 'stopped' ? `<button type="button" class="btn btn-outline btn-sm" data-action="resume-service" data-id="${esc(service.id)}">${esc(t('admin.resume'))}</button>` : ''}
        <button type="button" class="btn btn-ghost btn-sm danger" data-action="delete-service" data-id="${esc(service.id)}">Delete</button>
      </div>
    </form>
  `;
}

function renderCalendarAdmin() {
  const month = state.calendar.month;
  const year = state.calendar.year;
  return `
    <div class="form-row" style="max-width:760px">
      <div class="field"><label>${esc(t('admin.selectClient'))}</label><select data-admin-select="client" data-view="calendar">${clientOptions()}</select></div>
      <div class="field"><label>${esc(t('admin.month'))}</label><select data-admin-select="month">${MONTHS.map((name, index) => `<option value="${index + 1}" ${month === index + 1 ? 'selected' : ''}>${name}</option>`).join('')}</select></div>
      <div class="field"><label>${esc(t('admin.year'))}</label><input data-admin-select="year" type="number" min="2020" max="2100" value="${year}"></div>
    </div>
    ${!state.clientId ? `<div class="empty" style="margin-top:16px">${esc(t('admin.selectClientFirst'))}</div>` : `
      <section class="admin-section">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px">
          <h2 style="margin:0">${esc(MONTHS[month - 1])} ${year}</h2>
          <div style="display:flex;gap:8px"><button type="button" class="btn btn-outline btn-sm" data-action="publish-month">${esc(t('admin.publish'))}</button><button type="button" class="btn btn-primary btn-sm" data-action="add-post">${icon('plus')} ${esc(t('admin.addCalendar'))}</button></div>
        </div>
        ${state.calendar.posts.length ? `<div class="admin-list">${state.calendar.posts.map((post) => `<div class="admin-item"><div class="admin-item-main"><strong>${esc(t('admin.dayLabel', { day: post.day }))} · ${esc(post.title)}</strong><small>${post.status === 'approved' ? 'Approved by client' : post.status === 'change_requested' ? 'Unapproved — change requested' : 'Unapproved — waiting for client'}${post.status === 'change_requested' && post.client_comment ? ` · ${esc(post.client_comment)}` : ''}</small></div><div class="admin-item-actions">${parsePostVideo(post)?.url ? `<span class="chip chip-green" title="Delivered video uploaded">Video</span>` : ''}${(() => { const n = (state.calendar.clientVideos?.[post.id] || []).length || (parseClientVideo(post)?.url ? 1 : 0); return n ? `<span class="chip chip-cyan" title="Client uploaded videos">Client ${n} video${n===1?'':'s'}</span>` : ''; })()}<span class="chip ${post.status === 'approved' ? 'chip-green' : 'chip-amber'}">${post.status === 'approved' ? 'Approved' : 'Unapproved'}</span><button type="button" class="btn btn-outline btn-sm" data-action="edit-post" data-id="${esc(post.id)}">${esc(t('common.edit'))}</button><button type="button" class="btn btn-ghost btn-sm danger" data-action="delete-post" data-id="${esc(post.id)}">Delete</button></div></div>`).join('')}</div>` : `<div class="empty">${esc(t('calendar.noPosts'))}</div>`}
      </section>
      <section class="admin-section">
        <h2>${esc(t('admin.addReport'))}</h2>
        <form class="admin-form" data-admin-form="save-report">
          <div class="form-row">
            <div class="field"><label>${esc(t('admin.posts'))}</label><input name="posts_count" type="number" min="0" value="${state.calendar.report?.posts_count || 0}"></div>
            <div class="field"><label>${esc(t('admin.likes'))}</label><input name="likes" type="number" min="0" value="${state.calendar.report?.likes || 0}"></div>
            <div class="field"><label>${esc(t('admin.views'))}</label><input name="views" type="number" min="0" value="${state.calendar.report?.views || 0}"></div>
          </div>
          <div class="field"><label>${esc(t('admin.reportNotes'))}</label><textarea name="notes">${esc(state.calendar.report?.notes || '')}</textarea></div>
          <button type="submit" class="btn btn-primary">${esc(t('common.save'))}</button>
        </form>
      </section>
    `}
  `;
}

function filteredInvoices() {
  const { search, status, client, project } = state.filters.invoices;
  const term = search.trim().toLowerCase();
  return state.invoices.filter((invoice) => {
    if (status !== 'all' && invoice.status !== status) return false;
    if (client !== 'all' && invoice.client_id !== client) return false;
    if (project !== 'all' && invoice.project_id !== project) return false;
    const owner = state.clients.find((item) => item.id === invoice.client_id);
    return !term || [invoice.invoice_number, owner?.business_name, owner?.full_name].join(' ').toLowerCase().includes(term);
  });
}

function invoiceStatusChip(invoice) {
  const overdue = invoice.status !== 'paid' && invoice.status !== 'draft' && invoice.due_date && invoice.due_date < new Date().toISOString().slice(0, 10);
  const key = overdue ? 'overdue' : invoice.status;
  const tone = key === 'paid' ? 'chip-green' : key === 'overdue' ? 'chip-red' : key === 'draft' ? '' : 'chip-amber';
  return `<span class="chip ${tone}">${esc(label(key))}</span>`;
}

function renderInvoicesAdmin() {
  const invoices = filteredInvoices();
  const total = invoices.reduce((sum, invoice) => sum + invoiceTotal(invoice), 0);
  const unpaid = invoices.filter((invoice) => ['sent', 'overdue'].includes(invoice.status)).reduce((sum, invoice) => sum + invoiceTotal(invoice), 0);
  return `
    <section class="admin-section" style="margin-top:0">
      <div class="section-head">
        <h2>Invoices</h2>
        <button type="button" class="btn btn-primary btn-sm" data-action="new-invoice">${icon('plus')} Create invoice</button>
      </div>
      <p class="small muted">Upload an existing invoice file or build one from line items. Choose what the client paid. Clients only see sent and paid invoices - never drafts.</p>
      <div class="admin-grid" style="margin-top:14px">
        <div class="admin-stat"><span>Invoices shown</span><strong>${invoices.length}</strong></div>
        <div class="admin-stat"><span>Total</span><strong>${esc(moneyValue(total))}</strong></div>
        <div class="admin-stat"><span>Unpaid</span><strong class="stat-amber">${esc(moneyValue(unpaid))}</strong></div>
      </div>
      <div class="filter-bar" style="margin-top:14px">
        <input type="search" placeholder="Search invoice or client" value="${esc(state.filters.invoices.search)}" data-admin-filter="invoices.search">
        <select data-admin-filter="invoices.status"><option value="all">All statuses</option>${options(['draft', 'sent', 'paid', 'overdue'], state.filters.invoices.status)}</select>
        <select data-admin-filter="invoices.client"><option value="all">All clients</option>${state.clients.map((client) => `<option value="${esc(client.id)}" ${state.filters.invoices.client === client.id ? 'selected' : ''}>${esc(client.business_name || client.full_name)}</option>`).join('')}</select>
        <select data-admin-filter="invoices.project"><option value="all">All projects</option>${state.projects.map((project) => `<option value="${esc(project.id)}" ${state.filters.invoices.project === project.id ? 'selected' : ''}>${esc(project.name)}</option>`).join('')}</select>
      </div>
      ${invoices.length ? `<div class="admin-table-wrap" style="margin-top:14px"><table class="admin-table"><thead><tr><th>Invoice</th><th>Client</th><th>Issued</th><th>Due</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>${invoices.map((invoice) => {
        const client = state.clients.find((item) => item.id === invoice.client_id);
        const overdue = invoice.status !== 'paid' && invoice.due_date && invoice.due_date < new Date().toISOString().slice(0, 10);
        return `<tr class="${overdue ? 'overdue-row' : ''}"><td><strong>${esc(invoice.invoice_number)}</strong>${Array.isArray(invoice.items) && invoice.items.length ? `<br><small>${invoice.items.length} line item${invoice.items.length === 1 ? '' : 's'}</small>` : ''}</td><td>${esc(client?.business_name || client?.full_name || '—')}${invoice.project_id ? `<br><small>${esc(state.projects.find((project) => project.id === invoice.project_id)?.name || '')}</small>` : ''}</td><td>${esc(shortDate(invoice.invoice_date))}</td><td>${esc(shortDate(invoice.due_date) || '—')}</td><td>${esc(moneyValue(invoiceTotal(invoice)))}</td><td>${invoiceStatusChip(invoice)}${invoice.payment_stage && invoice.payment_stage !== 'unpaid' ? `<br><span class="chip ${paymentStageChip(invoice.payment_stage)}">${esc(paymentStageLabel(invoice.payment_stage))}</span>` : ''}${Number(invoice.due_amount) > 0 ? `<br><small>Due ${esc(moneyValue(invoice.due_amount))}</small>` : ''}</td><td><div class="admin-item-actions"><button type="button" class="btn btn-outline btn-sm" data-action="edit-invoice" data-id="${esc(invoice.id)}">Edit</button>${invoice.status !== 'paid' ? `<button type="button" class="btn btn-primary btn-sm" data-action="mark-paid" data-id="${esc(invoice.id)}">Mark paid</button>` : ''}<button type="button" class="icon-btn" data-action="upload-invoice-file" data-id="${esc(invoice.id)}" title="Upload invoice file" aria-label="Upload invoice file">${icon('upload')}</button><button type="button" class="btn btn-ghost btn-sm" data-action="invoice-pdf" data-id="${esc(invoice.id)}">${hasInvoiceFile(invoice) ? 'File' : 'PDF'}</button><button type="button" class="btn btn-ghost btn-sm" data-action="invoice-print" data-id="${esc(invoice.id)}">Print</button><button type="button" class="btn btn-ghost btn-sm danger" data-action="delete-invoice" data-id="${esc(invoice.id)}">Delete</button></div></td></tr>`;
      }).join('')}</tbody></table></div>` : `<div class="empty" style="margin-top:14px">No invoices match this filter.</div>`}
    </section>

    <section class="admin-section">
      <h2>Business details on invoices</h2>
      <div class="admin-item"><div class="admin-item-main"><strong>${esc(state.settings.business_name || 'ZS Tech')}${state.settings.gstin ? ` · GSTIN ${esc(state.settings.gstin)}` : ''}</strong><small>${esc([state.settings.bank_name, state.settings.account_number, state.settings.ifsc].filter(Boolean).join(' · ') || 'Add bank details in Settings so they appear on every invoice.')}</small></div><button type="button" class="btn btn-outline btn-sm" data-action="nav" data-view="settings">Edit in Settings</button></div>
    </section>
  `;
}

function renderChatAdmin() {
  const selected = state.chatThreads.find((thread) => thread.client_id === state.chatClientId) || null;
  const isCallerThread = selected?.kind === 'caller';
  const title = selected ? (isCallerThread ? (selected.full_name || selected.email) : (selected.business_name || selected.full_name)) : '';
  return `
    <div class="admin-chat">
      <div class="admin-thread-list">
        ${state.chatThreads.length ? state.chatThreads.map((thread) => {
          const name = thread.kind === 'caller' ? (thread.full_name || thread.email) : (thread.business_name || thread.full_name);
          return `<button type="button" class="thread-item ${thread.client_id === state.chatClientId ? 'active' : ''}" data-action="open-thread" data-client="${esc(thread.client_id)}"><strong>${esc(name)}${thread.kind === 'caller' ? ' <span class="thread-tag">Caller</span>' : ''} ${thread.unread ? `<span class="thread-unread">${thread.unread}</span>` : ''}</strong><small>${esc(thread.last_message || '')}</small></button>`;
        }).join('') : `<div class="empty">${esc(t('admin.noMessages'))}</div>`}
      </div>
      <div class="admin-chat-panel">
        ${selected ? `
          <div class="chat-head" style="padding:14px 16px"><h2>${esc(title)}</h2><p>${esc(selected.email || '')}${isCallerThread ? ' · caller' : ''}</p></div>
          <div class="chat-messages" id="admin-chat-messages" style="max-height:460px">
            ${state.chatMessages.length ? state.chatMessages.map((message) => `<div class="msg ${message.sender_role === 'admin' ? 'client' : 'admin'}">${esc(message.body)}<small>${esc(message.sender_role === 'admin' ? t('chat.you') : title)} · ${esc(dateTime(message.created_at))}</small></div>`).join('') : `<div class="empty">${esc(t('admin.noMessages'))}</div>`}
          </div>
          <form class="chat-form" data-admin-form="send-chat">
            <input name="body" type="text" placeholder="${esc(t('chat.placeholder'))}" required maxlength="4000">
            <button type="submit" class="btn btn-primary" aria-label="${esc(t('chat.send'))}">${icon('send')}</button>
          </form>
        ` : `<div class="empty" style="margin:auto">${esc(t('admin.selectClientFirst'))}</div>`}
      </div>
    </div>
  `;
}

function renderQueriesAdmin() {
  return `
    <section class="admin-section" style="margin-top:0">
      <h2>${esc(t('admin.queries'))}</h2>
      ${state.queries.length ? `<div class="admin-list">${state.queries.map((query) => `<div class="admin-item"><div class="admin-item-main"><strong>${esc(query.subject)}</strong><small>${esc(query.business_name || query.full_name)} · ${esc(query.body)} · ${esc(query.status)}</small></div><div class="admin-item-actions"><button type="button" class="btn btn-outline btn-sm" data-action="open-thread" data-client="${esc(query.client_id)}">${esc(t('admin.reply'))}</button>${query.status !== 'replied' ? `<button type="button" class="btn btn-ghost btn-sm" data-action="close-query" data-id="${esc(query.id)}">${esc(t('admin.closeQuery'))}</button>` : ''}</div></div>`).join('')}</div>` : `<div class="empty">${esc(t('admin.noQueries'))}</div>`}
    </section>
  `;
}

function renderFeedbackAdmin() {
  return `
    <section class="admin-section" style="margin-top:0">
      <h2>${esc(t('admin.feedback'))}</h2>
      ${state.feedback.length ? `<div class="admin-list">${state.feedback.map((item) => `<div class="admin-item"><div class="admin-item-main"><strong>${'★'.repeat(item.rating)}${'☆'.repeat(5 - item.rating)} · ${esc(item.business_name || item.full_name)}</strong><small>${esc(item.service_name || '')} · ${esc(item.liked || '')} ${item.improve ? `· ${esc(item.improve)}` : ''}</small></div></div>`).join('')}</div>` : `<div class="empty">${esc(t('admin.noFeedback'))}</div>`}
    </section>
  `;
}

function renderReferralsAdmin() {
  return `
    <section class="admin-section" style="margin-top:0">
      <h2>${esc(t('admin.referrals'))}</h2>
      ${state.referrals.length ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>${esc(t('common.client'))}</th><th>${esc(t('referrals.business'))}</th><th>${esc(t('referrals.dealValue'))}</th><th>${esc(t('referrals.status'))}</th><th>${esc(t('referrals.commission'))}</th><th>${esc(t('common.action'))}</th></tr></thead><tbody>${state.referrals.map((event) => `<tr><td>${esc(event.business_name)}</td><td>${esc(event.client_business || event.client_name || '')}</td><td>${esc(money(event.deal_value))}</td><td>${esc(t(`referrals.status${event.status.charAt(0).toUpperCase()}${event.status.slice(1)}`))}</td><td>${esc(money(event.commission))}</td><td>${event.status === 'joined' ? `<button type="button" class="btn btn-outline btn-sm" data-action="referral-status" data-id="${esc(event.id)}" data-status="closed">${esc(t('admin.markClosed'))}</button>` : ''}${event.status === 'closed' ? `<button type="button" class="btn btn-primary btn-sm" data-action="referral-status" data-id="${esc(event.id)}" data-status="paid">${esc(t('admin.markPaidBank'))}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${esc(t('admin.noReferrals'))}</div>`}
    </section>
    <section class="admin-section">
      <h2>${esc(t('admin.add'))}</h2>
      <form class="admin-form" data-admin-form="add-referral">
        <div class="field"><label>${esc(t('admin.selectClient'))}</label><select name="client_id" required>${clientOptions('')}</select></div>
        <div class="form-row"><div class="field"><label>${esc(t('referrals.business'))}</label><input name="business_name" required></div><div class="field"><label>${esc(t('admin.name'))}</label><input name="contact_name"></div></div>
        <div class="form-row"><div class="field"><label>${esc(t('referrals.dealValue'))}</label><input name="deal_value" type="number" min="0" step="1" value="0"></div><div class="field"><label>${esc(t('admin.status'))}</label><select name="status"><option value="joined">${esc(t('referrals.statusJoined'))}</option><option value="closed">${esc(t('referrals.statusClosed'))}</option><option value="paid">${esc(t('referrals.statusPaid'))}</option></select></div></div>
        <div class="field"><label>${esc(t('admin.notes'))}</label><textarea name="notes"></textarea></div>
        <button type="submit" class="btn btn-primary">${esc(t('admin.add'))}</button>
      </form>
    </section>
  `;
}

function renderExpiriesAdmin() {
  return `
    <section class="admin-section" style="margin-top:0">
      <h2>${esc(t('admin.expiries'))}</h2>
      ${state.expiries.length ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>${esc(t('common.client'))}</th><th>${esc(t('admin.services'))}</th><th>${esc(t('admin.expires'))}</th><th>${esc(t('common.days'))}</th><th>${esc(t('common.status'))}</th><th>${esc(t('common.action'))}</th></tr></thead><tbody>${state.expiries.map((service) => `<tr><td>${esc(service.business_name || service.full_name || '')}</td><td>${esc(service.name)}</td><td>${esc(shortDate(service.expires_at))}</td><td>${daysLeft(service.expires_at)}</td><td>${esc(t(`common.${service.status}`))}</td><td>${service.status === 'stopped' ? `<button type="button" class="btn btn-primary btn-sm" data-action="resume-service" data-id="${esc(service.id)}">${esc(t('admin.resume'))}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${esc(t('admin.noExpiries'))}</div>`}
    </section>
  `;
}

function renderFilesAdmin() {
  return `
    <div class="field" style="max-width:420px"><label>${esc(t('admin.selectClient'))}</label><select data-admin-select="client" data-view="files">${clientOptions()}</select></div>
    ${!state.clientId ? `<div class="empty" style="margin-top:16px">${esc(t('admin.selectClientFirst'))}</div>` : `
      <section class="admin-section">
        <h2>${esc(t('nav.files'))}</h2>
        <form class="admin-form" data-admin-form="upload-file">
          <div class="field"><label>${esc(t('common.upload'))}</label><input name="file" type="file" required></div>
          <button type="submit" class="btn btn-primary">${icon('plus')} ${esc(t('common.upload'))}</button>
        </form>
        ${state.files.length ? `<div class="admin-list" style="margin-top:14px">${state.files.map((file) => `<div class="admin-item"><div class="admin-item-main"><strong>${esc(file.name)}</strong><small>${file.size_bytes ? (file.size_bytes < 1024 ? `${file.size_bytes} B` : `${Math.round(file.size_bytes / 1024)} KB`) : ''} · ${esc(dateTime(file.created_at))}</small></div><div class="admin-item-actions"><button type="button" class="btn btn-ghost btn-sm" data-action="delete-file" data-id="${esc(file.id)}">${esc(t('common.delete'))}</button></div></div>`).join('')}</div>` : `<div class="empty" style="margin-top:14px">${esc(t('files.noFiles'))}</div>`}
      </section>
    `}
  `;
}

function renderSettingsAdmin() {
  const pricing = state.settings.quote_pricing || DEFAULT_PRICING;
  const web = pricing['Custom Websites'] || DEFAULT_PRICING['Custom Websites'];
  const social = pricing['Social Media'] || DEFAULT_PRICING['Social Media'];
  return `
    <section class="admin-section" style="margin-top:0">
      <h2>${esc(t('admin.settingsTitle'))}</h2>
      <form class="admin-form" data-admin-form="save-settings" style="max-width:880px">
        <h3 class="form-title">Business details</h3>
        <div class="form-row">
          <div class="field"><label>Business name</label><input name="business_name" value="${esc(state.settings.business_name || '')}"></div>
          <div class="field"><label>GSTIN</label><input name="gstin" value="${esc(state.settings.gstin || '')}"></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Invoice prefix</label><input name="invoice_prefix" value="${esc(state.settings.invoice_prefix || '')}" placeholder="ZS/2026-27/"></div>
          <div class="field"><label>Next invoice number</label><input name="next_invoice_number" type="number" min="1" value="${Number(state.settings.next_invoice_number) || 1}"></div>
        </div>
        <div class="field"><label>Postiz URL</label><input name="postiz_url" value="${esc(state.settings.postiz_url || '')}" placeholder="https://app.postiz.com"></div>

        <h3 class="form-title">Bank details (shown on invoices)</h3>
        <div class="form-row">
          <div class="field"><label>Bank name</label><input name="bank_name" value="${esc(state.settings.bank_name || '')}"></div>
          <div class="field"><label>Account name</label><input name="account_name" value="${esc(state.settings.account_name || '')}"></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Account number</label><input name="account_number" value="${esc(state.settings.account_number || '')}"></div>
          <div class="field"><label>IFSC</label><input name="ifsc" value="${esc(state.settings.ifsc || '')}"></div>
        </div>
        <div class="field"><label>Payment terms</label><textarea name="terms">${esc(state.settings.terms || '')}</textarea></div>

        <h3 class="form-title">Quote pricing</h3>
        <p class="small muted">Used for leads and projects when you choose a quote tier. Leave a field at 0 to hide that price.</p>
        <div class="form-row">
          <div class="field"><label>Website - standard (INR)</label><input name="quote_web_standard" type="number" min="0" step="500" value="${Number(web.standard) || 0}"></div>
          <div class="field"><label>Website - minimum (INR)</label><input name="quote_web_minimum" type="number" min="0" step="500" value="${Number(web.minimum) || 0}"></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Social media - standard (INR)</label><input name="quote_social_standard" type="number" min="0" step="500" value="${Number(social.standard) || 0}"></div>
          <div class="field"><label>Social media - minimum (INR)</label><input name="quote_social_minimum" type="number" min="0" step="500" value="${Number(social.minimum) || 0}"></div>
        </div>

        <h3 class="form-title">Contact and uploads</h3>
        <div class="form-row">
          <div class="field"><label>${esc(t('admin.whatsappNumber'))}</label><input name="whatsapp_number" value="${esc(state.settings.whatsapp_number || '')}" placeholder="+91..."></div>
          <div class="field"><label>${esc(t('admin.managerDisplay'))}</label><input name="manager_display" value="${esc(state.settings.manager_display || 'Manager')}"></div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('admin.cloudName'))}</label><input name="cloudinary_cloud_name" value="${esc(state.settings.cloudinary_cloud_name || '')}"></div>
          <div class="field"><label>${esc(t('admin.uploadPreset'))}</label><input name="cloudinary_upload_preset" value="${esc(state.settings.cloudinary_upload_preset || '')}"></div>
        </div>
        <div class="form-row">
          <div class="field"><label>${esc(t('admin.upiId'))}</label><input name="upi_id" value="${esc(state.settings.upi_id || '')}" placeholder="name@upi"></div>
          <div class="field"><label>${esc(t('admin.upiQr'))}</label><input name="qr_file" type="file" accept="image/*"></div>
        </div>
        ${state.settings.upi_qr_url ? `<div class="qr-box" style="max-width:220px"><img src="${esc(state.settings.upi_qr_url)}" alt="UPI QR"></div>` : ''}
        <button type="submit" class="btn btn-primary">${esc(t('common.save'))}</button>
      </form>
    </section>
  `;
}

async function loadSettings() {
  const [{ data: pub }, { data: priv }, { data: adm }] = await Promise.all([
    db.from('public_settings').select('*').eq('id', 1).maybeSingle(),
    db.from('private_settings').select('*').eq('id', 1).maybeSingle(),
    db.from('admin_settings').select('*').eq('id', 1).maybeSingle(),
  ]);
  state.settings = {
    ...state.settings,
    whatsapp_number: pub?.whatsapp_number || '',
    manager_display: pub?.manager_display || 'Manager',
    cloudinary_cloud_name: pub?.cloudinary_cloud_name || '',
    cloudinary_upload_preset: pub?.cloudinary_upload_preset || '',
    upi_id: priv?.upi_id || '',
    upi_qr_url: priv?.upi_qr_url || '',
    business_name: adm?.business_name || 'ZS Tech',
    gstin: adm?.gstin || '',
    invoice_prefix: adm?.invoice_prefix || 'ZS/2026-27/',
    next_invoice_number: adm?.next_invoice_number || 1,
    default_tax_rate: adm?.default_tax_rate ?? 18,
    bank_name: adm?.bank_name || '',
    account_name: adm?.account_name || '',
    account_number: adm?.account_number || '',
    ifsc: adm?.ifsc || '',
    terms: adm?.terms || 'Payment due within 14 days. Please include the invoice number with your transfer.',
    postiz_url: adm?.postiz_url || 'https://app.postiz.com',
    quote_pricing: adm?.quote_pricing || DEFAULT_PRICING,
  };
}

async function loadLeads() {
  const { data, error } = await db.from('leads').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  state.leads = data || [];
}

async function loadProjects() {
  const { data, error } = await db.from('projects').select('*').order('due_date', { ascending: true, nullsFirst: false });
  if (error) throw error;
  state.projects = data || [];
}

async function loadSocial() {
  const { data, error } = await db.from('social_posts').select('*').order('post_date', { ascending: true });
  if (error) throw error;
  state.social = data || [];
}

async function loadContent() {
  const { data, error } = await db.from('site_content').select('*').order('kind').order('sort_order', { ascending: true });
  if (error) throw error;
  state.content = data || [];
}

async function loadLoginEvents() {
  const { data, error } = await db.from('admin_login_events').select('*').order('created_at', { ascending: false }).limit(30);
  if (error) {
    state.loginEvents = [];
    return;
  }
  state.loginEvents = data || [];
}

async function loadClients() {
  const { data, error } = await db.from('profiles').select('*').eq('role', 'client').order('created_at', { ascending: false });
  if (error) throw error;
  state.clients = data || [];
  if (!state.clientId && state.clients.length) state.clientId = state.clients[0].id;
}

async function loadServices(clientId) {
  if (!clientId) { state.services = []; return; }
  const { data, error } = await db.from('services').select('*').eq('client_id', clientId).order('created_at', { ascending: true });
  if (error) throw error;
  state.services = data || [];
}

async function loadAllServices() {
  const { data, error } = await db.from('services').select('*').order('created_at', { ascending: true });
  if (error) throw error;
  state.services = data || [];
}

async function loadInvoices(clientId) {
  let query = db.from('invoices').select('*').order('invoice_date', { ascending: false });
  if (clientId) query = query.eq('client_id', clientId);
  const { data, error } = await query;
  if (error) throw error;
  state.invoices = data || [];
}

async function loadCalendar(clientId) {
  if (!clientId) { state.calendar = { ...state.calendar, monthRow: null, posts: [], report: null, clientVideos: {} }; return; }
  const { month, year } = state.calendar;
  const { data: monthRow } = await db.from('calendar_months').select('*').eq('client_id', clientId).eq('month', month).eq('year', year).maybeSingle();
  state.calendar.monthRow = monthRow || null;
  if (monthRow) {
    const { data: posts } = await db.from('calendar_posts').select('*').eq('calendar_id', monthRow.id).order('day');
    state.calendar.posts = posts || [];
    const postIds = state.calendar.posts.map((p) => p.id);
    if (postIds.length) {
      const { data: clientVideos, error: cvError } = await db.from('calendar_post_client_videos').select('*').in('post_id', postIds).order('created_at', { ascending: true });
      const map = {};
      if (!cvError) (clientVideos || []).forEach((v) => { (map[v.post_id] ||= []).push(v); });
      state.calendar.clientVideos = map;
    } else {
      state.calendar.clientVideos = {};
    }
  } else {
    state.calendar.posts = [];
    state.calendar.clientVideos = {};
  }
  const { data: report } = await db.from('calendar_reports').select('*').eq('client_id', clientId).eq('month', month).eq('year', year).maybeSingle();
  state.calendar.report = report || null;
}

async function loadChatThreads() {
  const [threadsRes, messagesRes, clientsRes, callersRes, teamRes] = await Promise.all([
    db.from('chat_threads').select('*'),
    db.from('chat_messages').select('*').order('created_at', { ascending: false }),
    db.from('profiles').select('id, full_name, business_name, email').eq('role', 'client'),
    db.from('profiles').select('id, full_name, business_name, email').eq('role', 'caller'),
    db.from('team_messages').select('*').order('created_at', { ascending: false }),
  ]);
  if (threadsRes.error) throw threadsRes.error;
  if (messagesRes.error) throw messagesRes.error;
  const clients = new Map((clientsRes.data || []).map((client) => [client.id, client]));
  const messages = messagesRes.data || [];
  const clientThreads = (threadsRes.data || []).map((thread) => {
    const client = clients.get(thread.client_id) || {};
    const threadMessages = messages.filter((message) => message.thread_id === thread.id);
    return {
      ...thread,
      ...client,
      kind: 'client',
      last_message: threadMessages[0]?.body || '',
      last_at: threadMessages[0]?.created_at || thread.created_at,
      unread: threadMessages.filter((message) => message.sender_role === 'client' && !message.read_by_admin).length,
    };
  });
  const teamMessages = teamRes.error ? [] : teamRes.data || [];
  const callerThreads = (callersRes.data || []).map((caller) => {
    const own = teamMessages.filter((message) => message.caller_id === caller.id);
    return {
      ...caller,
      client_id: caller.id,
      kind: 'caller',
      last_message: own[0]?.body || '',
      last_at: own[0]?.created_at || '',
      unread: own.filter((message) => message.sender_role === 'caller' && !message.read_by_admin).length,
    };
  });
  state.chatThreads = [...callerThreads, ...clientThreads].sort((a, b) => String(b.last_at || '').localeCompare(String(a.last_at || '')));
  if (!state.chatThreads.some((thread) => thread.client_id === state.chatClientId)) {
    state.chatClientId = state.chatThreads[0]?.client_id || '';
  }
}

async function loadChatMessages(clientId) {
  if (!clientId) { state.chatMessages = []; return; }
  const thread = state.chatThreads.find((item) => item.client_id === clientId);
  if (thread?.kind === 'caller') {
    const { data, error } = await db.from('team_messages').select('*').eq('caller_id', clientId).order('created_at', { ascending: true });
    if (error) throw error;
    state.chatMessages = data || [];
    await db.from('team_messages').update({ read_by_admin: true }).eq('caller_id', clientId).eq('sender_role', 'caller').eq('read_by_admin', false);
    return;
  }
  const { data: threadRow } = await db.from('chat_threads').select('*').eq('client_id', clientId).maybeSingle();
  if (!threadRow) { state.chatMessages = []; return; }
  const { data, error } = await db.from('chat_messages').select('*').eq('thread_id', threadRow.id).order('created_at', { ascending: true });
  if (error) throw error;
  state.chatMessages = data || [];
  await db.rpc('mark_thread_read', { p_as: 'admin' });
}

async function loadQueries() {
  const [queriesRes, clientsRes, servicesRes] = await Promise.all([
    db.from('queries').select('*').order('created_at', { ascending: false }),
    db.from('profiles').select('id, full_name, business_name').eq('role', 'client'),
    db.from('services').select('id, name'),
  ]);
  if (queriesRes.error) throw queriesRes.error;
  const clients = new Map((clientsRes.data || []).map((client) => [client.id, client]));
  const services = new Map((servicesRes.data || []).map((service) => [service.id, service]));
  state.queries = (queriesRes.data || []).map((query) => ({
    ...query,
    ...(clients.get(query.client_id) || {}),
    service_name: services.get(query.service_id)?.name || '',
  }));
}

async function loadFeedback() {
  const [feedbackRes, clientsRes, servicesRes] = await Promise.all([
    db.from('feedback').select('*').order('created_at', { ascending: false }),
    db.from('profiles').select('id, full_name, business_name').eq('role', 'client'),
    db.from('services').select('id, name'),
  ]);
  if (feedbackRes.error) throw feedbackRes.error;
  const clients = new Map((clientsRes.data || []).map((client) => [client.id, client]));
  const services = new Map((servicesRes.data || []).map((service) => [service.id, service]));
  state.feedback = (feedbackRes.data || []).map((item) => ({
    ...item,
    ...(clients.get(item.client_id) || {}),
    service_name: services.get(item.service_id)?.name || '',
  }));
}

async function loadReferrals() {
  const [eventsRes, clientsRes] = await Promise.all([
    db.from('referral_events').select('*').order('created_at', { ascending: false }),
    db.from('profiles').select('id, full_name, business_name').eq('role', 'client'),
  ]);
  if (eventsRes.error) throw eventsRes.error;
  const clients = new Map((clientsRes.data || []).map((client) => [client.id, client]));
  state.referrals = (eventsRes.data || []).map((event) => ({
    ...event,
    client_name: clients.get(event.client_id)?.full_name || '',
    client_business: clients.get(event.client_id)?.business_name || '',
  }));
}

async function loadExpiries() {
  const [servicesRes, clientsRes] = await Promise.all([
    db.from('services').select('*').not('expires_at', 'is', null).order('expires_at', { ascending: true }),
    db.from('profiles').select('id, full_name, business_name').eq('role', 'client'),
  ]);
  if (servicesRes.error) throw servicesRes.error;
  const clients = new Map((clientsRes.data || []).map((client) => [client.id, client]));
  state.expiries = (servicesRes.data || []).map((service) => ({
    ...service,
    full_name: clients.get(service.client_id)?.full_name || '',
    business_name: clients.get(service.client_id)?.business_name || '',
  }));
}

async function loadFiles(clientId) {
  if (!clientId) { state.files = []; return; }
  const { data, error } = await db.from('files').select('*').eq('client_id', clientId).order('created_at', { ascending: false });
  if (error) throw error;
  state.files = data || [];
}

async function loadOverview() {
  await Promise.all([
    loadClients(),
    loadSettings(),
    loadChatThreads(),
    loadExpiries(),
    loadLeads(),
    loadProjects(),
    loadInvoices(''),
    loadSocial(),
  ]);
}

async function loadView(view) {
  if (view === 'overview') {
    await loadOverview();
  } else if (view === 'clients') {
    await loadClients();
  } else if (view === 'client') {
    await Promise.all([loadClients(), loadProjects(), loadInvoices(''), loadSettings()]);
    await loadServices(state.clientId);
  } else if (view === 'leads') {
    if (isCaller()) await loadLeads();
    else await Promise.all([loadLeads(), loadSettings()]);
  } else if (view === 'messages') {
    await loadTeamChat();
  } else if (view === 'projects') {
    await Promise.all([loadProjects(), loadClients(), loadSettings(), loadInvoices(''), loadAllServices()]);
  } else if (view === 'services') {
    await loadClients();
    await loadServices(state.clientId);
  } else if (view === 'calendar') {
    await loadClients();
    await loadSettings();
    await loadCalendar(state.clientId);
  } else if (view === 'invoices') {
    await Promise.all([loadClients(), loadInvoices(''), loadSettings()]);
  } else if (view === 'social') {
    await Promise.all([loadSocial(), loadSettings()]);
  } else if (view === 'content') {
    await loadContent();
  } else if (view === 'exports') {
    await Promise.all([loadClients(), loadInvoices(''), loadLeads(), loadProjects(), loadSocial()]);
  } else if (view === 'security') {
    await Promise.all([loadLoginEvents(), loadClients()]);
  } else if (view === 'chat') {
    await loadChatThreads();
    await loadChatMessages(state.chatClientId);
  } else if (view === 'queries') {
    await loadQueries();
  } else if (view === 'feedback') {
    await loadFeedback();
  } else if (view === 'referrals') {
    await loadClients();
    await loadReferrals();
  } else if (view === 'expiries') {
    await loadExpiries();
  } else if (view === 'files') {
    await loadClients();
    await loadFiles(state.clientId);
  } else if (view === 'settings') {
    await loadSettings();
  }
}

async function navigate(view, options = {}) {
  if (isCaller() && !['leads', 'messages'].includes(view)) view = 'leads';
  if (options.clientId) state.clientId = options.clientId;
  state.view = view;
  state.loading = true;
  renderShell();
  try {
    await loadView(view);
  } catch (error) {
    console.error(error);
    toast(t('common.somethingWrong'), 'error');
  }
  state.loading = false;
  renderShell();
  state.chatbot?.refresh();
  if (view === 'chat') {
    const container = document.getElementById('admin-chat-messages');
    if (container) container.scrollTop = container.scrollHeight;
    subscribeAdminChat();
  }
  if (view === 'messages') scrollTeamChat();
}

async function recordLoginEvent(event, detail = '') {
  if (!db || !state.profile) return;
  try {
    await db.from('admin_login_events').insert({
      user_id: state.profile.id,
      event,
      device: deviceName(),
      detail: detail || navigator.userAgent.slice(0, 180),
    });
  } catch (error) {
    console.warn('Could not record login event', error);
  }
}

async function logoutClient(clientId) {
  const client = state.clients.find((item) => item.id === clientId);
  if (!client) return;
  const { data, error } = await db.functions.invoke('admin-logout-client', { body: { client_id: clientId } });
  if (error) throw new Error(error.message || 'Could not log out the client.');
  if (data?.error) throw new Error(data.error);
  await recordLoginEvent('signed_out_device', `Logged out client ${client.email}`);
  toast(`${client.business_name || client.full_name} logged out`);
}

async function sendClientResetEmail(clientId) {
  const client = state.clients.find((item) => item.id === clientId);
  if (!client) return;
  const { error } = await db.auth.resetPasswordForEmail(client.email, { redirectTo: `${location.origin}/` });
  if (error) throw error;
  toast(`Password reset email sent to ${client.email}`);
}

async function setClientTempPassword(clientId) {
  const client = state.clients.find((item) => item.id === clientId);
  if (!client) return;
  const { data, error } = await db.functions.invoke('admin-set-password', { body: { client_id: clientId } });
  if (error) throw new Error(error.message || 'Could not reset the password.');
  if (data?.error) throw new Error(data.error);
  openModal(`
    <div class="modal-head"><div><h2>Temporary password</h2><p>Give this to the client. They must change it on first login.</p></div><button type="button" class="modal-close" data-action="close-modal">${icon('close')}</button></div>
    <div class="admin-form">
      <div class="field"><label>Email</label><input value="${esc(data.email || client.email)}" readonly></div>
      <div class="field"><label>Temporary password</label><input value="${esc(data.password)}" readonly></div>
      <div class="admin-item-actions"><button type="button" class="btn btn-primary" data-action="copy-temp-password" data-password="${esc(data.password)}">Copy password</button><button type="button" class="btn btn-ghost" data-action="close-modal">Close</button></div>
      <p class="small muted">The client has been logged out everywhere. Old sessions and the old password no longer work.</p>
    </div>
  `);
}

async function handleSession(session) {
  if (!session) {
    state.session = null;
    state.profile = null;
    state.chatbot?.refresh();
    renderLogin();
    return;
  }
  state.session = session;
  const { data: profile, error } = await db.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (error || !profile || !['admin', 'caller'].includes(profile.role)) {
    await db.auth.signOut();
    state.loginError = t('admin.wrongDoor');
    renderLogin();
    return;
  }
  state.profile = profile;
  applyPreferences();
  if (session.access_token && session.access_token !== loggedSessionId) {
    loggedSessionId = session.access_token;
    await recordLoginEvent('success');
  }
  if (profile.role === 'caller') {
    await navigate('leads');
    subscribeLeadsLive();
    subscribeTeamLive();
    return;
  }
  await loadSettings();
  renderShell();
  await navigate('overview');
  subscribeAdminNotifications();
  subscribeLeadsLive();
  subscribeTeamLive();
  if (!state.chatbot) {
    state.chatbot = initChatbot({
      isAuthed: () => Boolean(state.session),
      getData: () => ({
        clients: state.clients,
        leads: state.leads,
        projects: state.projects,
        invoices: state.invoices,
        social: state.social,
        settings: state.settings,
      }),
      counts: () => ({
        leads: state.leads.length,
        invoices: state.invoices.length,
      }),
      toast: (message) => toast(message),
      navigate: (view, options) => navigate(view, options),
      refresh: () => navigate(state.view, state.clientId ? { clientId: state.clientId } : {}),
      api: {
        createClient: createClientRecord,
        deleteClient: deleteClient,
        createLead: createLead,
        updateLead: updateLead,
        deleteLead: deleteLead,
        createProject: createProject,
        updateProject: updateProject,
        deleteProject: deleteProject,
        createInvoice: createInvoice,
        updateInvoice: updateInvoice,
        deleteInvoice: deleteInvoice,
        createPost: createPost,
        deletePost: deletePost,
        exportExcel: exportExcel,
        backup: downloadBackup,
      },
    });
  }
  state.chatbot.refresh();
}

function subscribeAdminChat() {
  if (!db || state.chatChannel) return;
  state.chatChannel = db
    .channel('admin-chat-live')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (payload) => {
      if (payload.new.sender_role !== 'admin' && state.view === 'chat' && payload.new.client_id === state.chatClientId) {
        state.chatMessages.push(payload.new);
        const container = document.getElementById('admin-chat-messages');
        if (container) {
          container.insertAdjacentHTML('beforeend', `<div class="msg admin">${esc(payload.new.body)}<small>Client · ${esc(dateTime(payload.new.created_at))}</small></div>`);
          container.scrollTop = container.scrollHeight;
        }
        loadChatThreads().then(() => {
          if (state.view === 'chat') renderShell();
        });
      }
    })
    .subscribe();
}

function subscribeAdminNotifications() {
  if (!db || state.notifChannel) return;
  state.notifChannel = db
    .channel('admin-notifications')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, async (payload) => {
      if (payload.new.sender_role !== 'client') return;
      const client = state.chatThreads.find((thread) => thread.client_id === payload.new.client_id);
      const name = client?.business_name || client?.full_name || 'A client';
      if (state.notificationPermission === 'granted' && typeof Notification !== 'undefined' && localStorage.getItem('zs-admin-alerts') !== 'off') {
        const notification = new Notification(t('admin.newMessage', { name }), { body: payload.new.body, icon: '/assets/logo-mark.png' });
        notification.onclick = () => {
          window.focus();
          state.chatClientId = payload.new.client_id;
          navigate('chat');
        };
      }
      toast(t('admin.newMessage', { name }));
      await loadChatThreads();
    })
    .subscribe();
}

function subscribeLeadsLive() {
  if (!db || state.leadsChannel) return;
  let timer = null;
  state.leadsChannel = db
    .channel('leads-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          await loadLeads();
          const active = document.activeElement;
          const typing = active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName);
          if (state.view === 'leads' && !typing && !document.querySelector('.modal-backdrop')) renderShell();
        } catch (error) {
          console.warn('Could not refresh leads', error);
        }
      }, 350);
    })
    .subscribe();
}

async function requestNotifications() {
  if (typeof Notification === 'undefined') {
    toast(t('admin.notificationsOff'), 'error');
    return;
  }
  const permission = await Notification.requestPermission();
  state.notificationPermission = permission;
  toast(permission === 'granted' ? t('admin.notificationsOn') : t('admin.notificationsOff'), permission === 'granted' ? '' : 'error');
}

async function createClientRecord(payload) {
  const body = {
    email: payload.email,
    password: payload.password,
    full_name: payload.full_name,
    business_name: payload.business_name,
    phone: payload.phone || '',
    address: payload.address || '',
    city: payload.city || '',
    state: payload.state || '',
    gstin: payload.gstin || '',
    notes: payload.notes || '',
    services: payload.services || [],
  };
  const { data, error } = await db.functions.invoke('admin-create-client', { body });
  if (error) throw new Error(error.message || t('admin.createFailed'));
  if (data?.error) throw new Error(data.error);
  await loadClients();
  return data?.user || body;
}

async function createClientFromForm(form) {
  const payload = {
    email: form.querySelector('[name="email"]').value.trim(),
    password: form.querySelector('[name="password"]').value,
    full_name: form.querySelector('[name="full_name"]').value.trim(),
    business_name: form.querySelector('[name="business_name"]').value.trim(),
    phone: form.querySelector('[name="phone"]').value.trim(),
    address: form.querySelector('[name="address"]').value.trim(),
    city: form.querySelector('[name="city"]').value.trim(),
    state: form.querySelector('[name="state"]').value.trim(),
    gstin: form.querySelector('[name="gstin"]').value.trim(),
    notes: form.querySelector('[name="notes"]').value.trim(),
    services: checkedServices(form),
  };
  try {
    await createClientRecord(payload);
    toast(t('admin.created'));
    await loadClients();
    navigate('clients');
  } catch (error) {
    toast(error.message || t('admin.createFailed'), 'error');
  }
}

async function updateClientRecord(id, payload) {
  const { data, error } = await db.from('profiles').update(payload).eq('id', id).select('*').single();
  if (error) throw error;
  await loadClients();
  return data;
}

async function deleteClient(id) {
  const { data, error } = await db.functions.invoke('admin-delete-client', { body: { client_id: id } });
  if (error) throw new Error(error.message || 'Could not delete the client.');
  if (data?.error) throw new Error(data.error);
  state.clients = state.clients.filter((client) => client.id !== id);
  if (state.clientId === id) state.clientId = state.clients[0]?.id || '';
  await loadClients();
  return true;
}

async function createLead(payload) {
  const { data, error } = await db.from('leads').insert(payload).select('*').single();
  if (error) throw error;
  await loadLeads();
  return data;
}

async function updateLead(id, payload) {
  const wasArray = Array.isArray(payload);
  const rows = wasArray ? payload : [payload];
  const results = [];
  for (const row of rows) {
    const { data, error } = await db.from('leads').update(row).eq('id', id).select('*').single();
    if (error) throw error;
    results.push(data);
  }
  await loadLeads();
  return wasArray ? results[0] : results[0];
}

async function deleteLead(id) {
  const { error } = await db.from('leads').delete().eq('id', id);
  if (error) throw error;
  await loadLeads();
}

async function syncProjectService(project) {
  const serviceType = projectServiceType(project);
  let serviceId = project.service_id || '';
  if (!serviceId) {
    const { data: services } = await db.from('services').select('id,name,service_type').eq('client_id', project.client_id);
    const name = String(project.name || '').toLowerCase();
    const match =
      (services || []).find((service) => String(service.name).toLowerCase() === name) ||
      (services || []).find((service) => name.includes('website') && service.service_type === 'website') ||
      (services || []).find((service) => name.includes('store') && service.service_type === 'ecommerce') ||
      (services || []).find((service) => name.includes('social') && service.service_type === 'social_media') ||
      (services || []).find((service) => service.service_type === serviceType) ||
      (services || [])[0];
    serviceId = match?.id || '';
  }

  const progress = Math.max(0, Math.min(100, Number(project.progress) || 0));
  const status = project.status === 'live' ? 'completed' : project.status === 'paused' ? 'stopped' : 'active';
  const payload = {
    progress,
    status,
    stage_index: stageIndexForProgress(serviceType, progress),
    started_at: project.start_date || null,
    completed_at: project.status === 'live' ? new Date().toISOString().slice(0, 10) : null,
  };

  if (serviceId) {
    const { error } = await db.from('services').update(payload).eq('id', serviceId);
    if (error) throw error;
  } else {
    const { data, error } = await db.from('services').insert({
      client_id: project.client_id,
      service_type: serviceType,
      name: project.name,
      ...payload,
    }).select('id').single();
    if (error) throw error;
    serviceId = data.id;
  }

  if (project.id && serviceId && project.service_id !== serviceId) {
    await db.from('projects').update({ service_id: serviceId }).eq('id', project.id);
  }
  return serviceId;
}

async function syncServiceToProject(service) {
  if (!service?.id) return;
  const { data: project } = await db.from('projects').select('*').eq('service_id', service.id).maybeSingle();
  if (!project) return;
  const status = service.status === 'completed'
    ? 'live'
    : service.status === 'stopped'
      ? 'paused'
      : project.status === 'live'
        ? 'in-progress'
        : project.status;
  await db.from('projects').update({
    progress: Number(service.progress) || 0,
    status,
    start_date: service.started_at || project.start_date,
  }).eq('id', project.id);
}

async function createProject(payload) {
  const { data, error } = await db.from('projects').insert(payload).select('*').single();
  if (error) throw error;
  const { count } = await db.from('projects').select('id', { count: 'exact', head: true }).eq('client_id', payload.client_id);
  if (count === 1) {
    await db.from('invoices').update({ project_id: data.id }).eq('client_id', payload.client_id).is('project_id', null);
  }
  await syncProjectService(data);
  await loadProjects();
  return data;
}

async function updateProject(id, payload) {
  const { data, error } = await db.from('projects').update(payload).eq('id', id).select('*').single();
  if (error) throw error;
  await syncProjectService(data);
  await loadProjects();
  return data;
}

async function deleteProject(id) {
  const { error } = await db.from('projects').delete().eq('id', id);
  if (error) throw error;
  await loadProjects();
}

async function createPost(payload) {
  const { data, error } = await db.from('social_posts').insert(payload).select('*').single();
  if (error) throw error;
  await loadSocial();
  return data;
}

async function updatePost(id, payload) {
  const { data, error } = await db.from('social_posts').update(payload).eq('id', id).select('*').single();
  if (error) throw error;
  await loadSocial();
  return data;
}

async function deletePost(id) {
  const { error } = await db.from('social_posts').delete().eq('id', id);
  if (error) throw error;
  await loadSocial();
}

async function createInvoice(payload) {
  const number = payload.invoice_number || invoiceNumber();
  const items = Array.isArray(payload.items) ? payload.items : [];
  const totals = invoiceTotals({ ...payload, items });
  const invoiceAmount = items.length ? totals.total : Number(payload.amount) || 0;
  const dueAmount = payload.due_amount != null
    ? Number(payload.due_amount) || 0
    : (payload.status === 'paid' ? 0 : invoiceAmount);
  const row = {
    ...payload,
    invoice_number: number,
    amount: invoiceAmount,
    due_amount: dueAmount,
    status: payload.status || 'draft',
    items,
    discount: 0,
    tax_rate: 0,
    payment_stage: payload.payment_stage || 'unpaid',
  };
  const { data, error } = await db.from('invoices').insert(row).select('*').single();
  if (error) throw error;
  const nextNumber = (Number(state.settings.next_invoice_number) || 1) + 1;
  await db.from('admin_settings').update({ next_invoice_number: nextNumber }).eq('id', 1);
  state.settings.next_invoice_number = nextNumber;
  await loadInvoices('');
  let renewal = null;
  if (data.status === 'paid') {
    try { renewal = await applyInvoiceRenewal(data); } catch (error) { console.warn('Renewal sync failed', error); }
  }
  const client = state.clients.find((item) => item.id === data.client_id);
  return { ...data, client_name: client?.business_name || client?.full_name || '', renewal };
}

async function updateInvoice(id, payload) {
  const current = state.invoices.find((invoice) => invoice.id === id) || {};
  const merged = { ...current, ...payload };
  const row = { ...payload };
  if (Array.isArray(payload.items) && payload.items.length) {
    row.amount = invoiceTotals(merged).total;
  } else if (payload.amount != null) {
    row.amount = Number(payload.amount) || 0;
  }
  const { data, error } = await db.from('invoices').update(row).eq('id', id).select('*').single();
  if (error) throw error;
  let renewal = null;
  if (data.status === 'paid' && current.status !== 'paid') {
    try { renewal = await applyInvoiceRenewal(data); } catch (error) { console.warn('Renewal sync failed', error); }
  }
  await loadInvoices('');
  return { ...data, renewal };
}

async function deleteInvoice(id) {
  const { error } = await db.from('invoices').delete().eq('id', id);
  if (error) throw error;
  await loadInvoices('');
}

async function uploadToCloudinary(file) {
  const { cloudinary_cloud_name: cloud, cloudinary_upload_preset: preset } = state.settings;
  if (!cloud || !preset) throw new Error(t('admin.cloudinaryFirst'));
  const body = new FormData();
  body.append('file', file);
  body.append('upload_preset', preset);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/auto/upload`, { method: 'POST', body });
  const data = await response.json();
  if (!response.ok || !data.secure_url) throw new Error(data.error?.message || 'Upload failed');
  return data.secure_url;
}

function uploadVideoToCloudinary(file, onProgress) {
  const { cloudinary_cloud_name: cloud, cloudinary_upload_preset: preset } = state.settings;
  if (!cloud || !preset) return Promise.reject(new Error(t('admin.cloudinaryFirst')));
  return new Promise((resolve, reject) => {
    const body = new FormData();
    body.append('file', file);
    body.append('upload_preset', preset);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/video/upload`);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch { /* keep the status error */ }
      if (xhr.status >= 200 && xhr.status < 300 && data.secure_url) {
        if (onProgress) onProgress(100);
        resolve(data);
      } else {
        reject(new Error(data.error?.message || `Video upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Video upload failed. Check your internet connection.'));
    xhr.send(body);
  });
}

async function uploadInvoiceFile(file, clientId) {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${clientId}/${Date.now()}-${safeName}`;
  const { error } = await db.storage.from('invoices').upload(path, file, { upsert: false });
  if (error) throw new Error(error.message);
  return { path, name: file.name };
}

async function openInvoiceFile(invoice) {
  if (invoice.storage_path) {
    const { data, error } = await db.storage.from('invoices').createSignedUrl(invoice.storage_path, 3600);
    if (error) { toast(error.message, 'error'); return; }
    window.open(data.signedUrl, '_blank', 'noopener');
    return true;
  }
  if (invoice.cloudinary_url) {
    window.open(invoice.cloudinary_url, '_blank', 'noopener');
    return true;
  }
  return false;
}

async function saveService(form, id) {
  const stages = stageNames(form.querySelector('[name="stage_index"]')?.value || 'website');
  const payload = {
    stage_index: Number(form.querySelector('[name="stage_index"]').value || 0),
    progress: Number(form.querySelector('[name="progress"]').value || 0),
    status: form.querySelector('[name="status"]').value,
    started_at: form.querySelector('[name="started_at"]').value || null,
    completed_at: form.querySelector('[name="completed_at"]').value || null,
    expires_at: form.querySelector('[name="expires_at"]').value || null,
    renewal_type: form.querySelector('[name="renewal_type"]').value,
  };
  const { data: updated, error } = await db.from('services').update(payload).eq('id', id).select('*').single();
  if (error) {
    toast(error.message, 'error');
    return;
  }
  await syncServiceToProject(updated);
  toast(t('admin.saved'));
  await loadServices(state.clientId);
  renderShell();
}

async function addService(form) {
  const payload = {
    client_id: state.clientId,
    service_type: form.querySelector('[name="service_type"]').value,
    name: form.querySelector('[name="name"]').value.trim(),
    stage_index: Number(form.querySelector('[name="stage_index"]').value || 0),
    progress: Number(form.querySelector('[name="progress"]').value || 0),
    started_at: form.querySelector('[name="started_at"]').value || null,
    completed_at: form.querySelector('[name="completed_at"]').value || null,
    expires_at: form.querySelector('[name="expires_at"]').value || null,
    renewal_type: form.querySelector('[name="renewal_type"]').value,
    status: 'active',
  };
  if (!payload.client_id) { toast(t('admin.selectClientFirst'), 'error'); return; }
  const { error } = await db.from('services').insert(payload);
  if (error) { toast(error.message, 'error'); return; }
  toast(t('admin.saved'));
  navigate('services');
}

function addRenewalPeriod(date, renewalType) {
  const next = new Date(date);
  if (renewalType === 'yearly') next.setFullYear(next.getFullYear() + 1);
  else next.setMonth(next.getMonth() + 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
}

async function applyInvoiceRenewal(invoice) {
  if (!invoice || invoice.renewal_applied_at) return null;
  let serviceId = invoice.service_id || null;
  if (!serviceId && invoice.project_id) {
    const { data: project } = await db.from('projects').select('service_id').eq('id', invoice.project_id).maybeSingle();
    serviceId = project?.service_id || null;
  }
  if (!serviceId) return null;

  const { data: service } = await db.from('services').select('*').eq('id', serviceId).maybeSingle();
  if (!service || service.renewal_type === 'none') return null;

  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const currentExpiry = service.expires_at ? new Date(`${service.expires_at}T12:00:00`) : new Date(today);
  const base = currentExpiry.getTime() < today.getTime() ? today : currentExpiry;
  const nextExpiry = addRenewalPeriod(base, service.renewal_type);

  const { error: serviceError } = await db.from('services').update({
    expires_at: nextExpiry,
    status: 'active',
  }).eq('id', service.id);
  if (serviceError) throw serviceError;

  const { error: invoiceError } = await db.from('invoices').update({ renewal_applied_at: new Date().toISOString() }).eq('id', invoice.id);
  if (invoiceError) throw invoiceError;

  return { service, expiresAt: nextExpiry };
}

async function markPaid(id) {
  const { data: updated, error } = await db.from('invoices')
    .update({ status: 'paid', payment_stage: 'full', due_amount: 0, paid_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();
  if (error) { toast(error.message, 'error'); return; }
  let renewal = null;
  try {
    renewal = await applyInvoiceRenewal(updated);
  } catch (renewalError) {
    console.warn('Renewal sync failed', renewalError);
  }
  toast(renewal ? `Invoice paid. ${renewal.service.name} renewed to ${shortDate(renewal.expiresAt)}.` : t('admin.invoicePaid'));
  await loadInvoices('');
  renderShell();
}

async function resumeService(id) {
  const { data: updated, error } = await db.from('services').update({ status: 'active' }).eq('id', id).select('*').single();
  if (error) { toast(error.message, 'error'); return; }
  await syncServiceToProject(updated);
  toast(t('admin.serviceResumed'));
  if (state.view === 'expiries') { await loadExpiries(); renderShell(); }
  else { await loadServices(state.clientId); renderShell(); }
}

async function ensureCalendarMonth() {
  if (!state.clientId) return null;
  const { month, year } = state.calendar;
  const { data: existing } = await db.from('calendar_months').select('*').eq('client_id', state.clientId).eq('month', month).eq('year', year).maybeSingle();
  if (existing) return existing;
  const { data, error } = await db.from('calendar_months').insert({ client_id: state.clientId, month, year, status: 'draft' }).select('*').single();
  if (error) throw error;
  return data;
}

async function savePost(form, id = '') {
  const monthRow = await ensureCalendarMonth();
  if (!monthRow) { toast(t('admin.selectClientFirst'), 'error'); return; }

  const submit = form.querySelector('button[type="submit"]');
  const submitLabel = submit?.textContent || t('common.save');
  const progress = form.querySelector('[data-video-progress]');
  const progressBar = progress?.querySelector('.upload-progress-track span');
  const progressText = progress?.querySelector('small');
  const setProgress = (percent) => {
    if (progressBar) progressBar.style.width = `${percent}%`;
    if (progressText) progressText.textContent = percent >= 100 ? 'Upload complete. Saving…' : `Uploading original video… ${percent}%`;
  };
  const resetSubmit = () => {
    if (!submit) return;
    submit.disabled = false;
    submit.textContent = submitLabel;
  };

  let imageUrl = form.querySelector('[name="image_url"]').value.trim() || null;
  const imageFile = form.querySelector('[name="image_file"]')?.files?.[0];
  if (imageFile) {
    try {
      imageUrl = await uploadToCloudinary(imageFile);
    } catch (error) {
      toast(error.message, 'error');
      return;
    }
  }

  const videoFile = form.querySelector('[name="video_file"]')?.files?.[0];
  const removeVideo = Boolean(form.querySelector('[name="remove_video"]')?.checked);
  let videoUrl = form.querySelector('[name="video_url"]')?.value.trim() || null;
  let videoPublicId = form.querySelector('[name="video_public_id"]')?.value.trim() || null;
  let videoOriginalName = form.querySelector('[name="video_original_name"]')?.value.trim() || null;
  let videoBytes = Number(form.querySelector('[name="video_bytes"]')?.value || 0) || null;
  let videoDuration = Number(form.querySelector('[name="video_duration"]')?.value || 0) || null;

  if (removeVideo && !videoFile) {
    videoUrl = null;
    videoPublicId = null;
    videoOriginalName = null;
    videoBytes = null;
    videoDuration = null;
  }

  if (videoFile) {
    if (submit) {
      submit.disabled = true;
      submit.textContent = 'Uploading video…';
    }
    if (progress) progress.hidden = false;
    setProgress(0);
    try {
      const uploaded = await uploadVideoToCloudinary(videoFile, setProgress);
      videoUrl = uploaded.secure_url;
      videoPublicId = uploaded.public_id || null;
      videoOriginalName = videoFile.name;
      videoBytes = uploaded.bytes || videoFile.size || null;
      videoDuration = uploaded.duration || null;
    } catch (error) {
      toast(error.message, 'error');
      if (progress) progress.hidden = true;
      resetSubmit();
      return;
    }
  }

  const instagramCaption = form.querySelector('[name="instagram_caption"]')?.value.trim() || null;
  const existingNote = form.querySelector('[name="admin_note"]')?.value || '';
  const videoMeta = videoUrl
    ? {
      url: videoUrl,
      public_id: videoPublicId,
      original_name: videoOriginalName,
      bytes: videoBytes,
      duration: videoDuration,
      instagram_caption: instagramCaption,
    }
    : null;
  const basePayload = {
    calendar_id: monthRow.id,
    client_id: state.clientId,
    day: Number(form.querySelector('[name="day"]').value || 1),
    title: form.querySelector('[name="title"]').value.trim(),
    caption: form.querySelector('[name="caption"]').value.trim() || null,
    image_url: imageUrl,
    admin_note: noteWithVideo(existingNote, videoMeta),
  };
  const fullPayload = {
    ...basePayload,
    instagram_caption: instagramCaption,
    video_url: videoUrl,
    video_public_id: videoPublicId,
    video_original_name: videoOriginalName,
    video_bytes: videoBytes,
    video_duration: videoDuration,
  };
  const runSave = (payload) => (id
    ? db.from('calendar_posts').update(payload).eq('id', id)
    : db.from('calendar_posts').insert(payload));
  let error = null;
  if (calendarVideoColumnsSupported === false) {
    ({ error } = await runSave(basePayload));
  } else {
    ({ error } = await runSave(fullPayload));
    if (error && (error.code === 'PGRST204' || /schema cache|does not exist/i.test(error.message || ''))) {
      calendarVideoColumnsSupported = false;
      ({ error } = await runSave(basePayload));
    } else if (!error) {
      calendarVideoColumnsSupported = true;
    }
  }
  if (error) {
    toast(error.message, 'error');
    if (progress) progress.hidden = true;
    resetSubmit();
    return;
  }
  closeModal();
  toast(t('admin.saved'));
  await loadCalendar(state.clientId);
  renderShell();
}

async function deleteCalendarPost(id) {
  const { error } = await db.from('calendar_posts').delete().eq('id', id);
  if (error) throw error;
  await loadCalendar(state.clientId);
  renderShell();
}

async function publishMonth() {
  const monthRow = await ensureCalendarMonth();
  if (!monthRow) return;
  const { error } = await db.from('calendar_months').update({ status: 'shared' }).eq('id', monthRow.id);
  if (error) { toast(error.message, 'error'); return; }
  toast(t('admin.saved'));
  await loadCalendar(state.clientId);
  renderShell();
}

async function saveReport(form) {
  const { month, year } = state.calendar;
  const payload = {
    client_id: state.clientId,
    month,
    year,
    posts_count: Number(form.querySelector('[name="posts_count"]').value || 0),
    likes: Number(form.querySelector('[name="likes"]').value || 0),
    views: Number(form.querySelector('[name="views"]').value || 0),
    notes: form.querySelector('[name="notes"]').value.trim() || null,
  };
  const { error } = await db.from('calendar_reports').upsert(payload, { onConflict: 'client_id,month,year' });
  if (error) { toast(error.message, 'error'); return; }
  toast(t('admin.saved'));
  await loadCalendar(state.clientId);
  renderShell();
}

async function sendAdminChat(form) {
  if (!state.chatClientId) return;
  const body = form.querySelector('[name="body"]').value.trim();
  if (!body) return;
  const selected = state.chatThreads.find((item) => item.client_id === state.chatClientId);
  if (selected?.kind === 'caller') {
    const { error } = await db.from('team_messages').insert({
      caller_id: state.chatClientId,
      sender_role: 'admin',
      body,
      read_by_admin: true,
    });
    if (error) { toast(error.message, 'error'); return; }
    form.querySelector('[name="body"]').value = '';
    await loadChatMessages(state.chatClientId);
    renderShell();
    return;
  }
  const { data: thread } = await db.from('chat_threads').select('*').eq('client_id', state.chatClientId).maybeSingle();
  if (!thread) { toast(t('common.somethingWrong'), 'error'); return; }
  const { error } = await db.from('chat_messages').insert({
    thread_id: thread.id,
    client_id: state.chatClientId,
    sender_id: state.profile.id,
    sender_role: 'admin',
    body,
  });
  if (error) { toast(error.message, 'error'); return; }
  form.querySelector('[name="body"]').value = '';
  await loadChatMessages(state.chatClientId);
  renderShell();
}

async function markQuery(id) {
  const { error } = await db.from('queries').update({ status: 'replied' }).eq('id', id);
  if (error) { toast(error.message, 'error'); return; }
  await loadQueries();
  renderShell();
}

async function setReferralStatus(id, status) {
  const { error } = await db.from('referral_events').update({ status }).eq('id', id);
  if (error) { toast(error.message, 'error'); return; }
  toast(status === 'paid' ? t('admin.referralPaid') : t('admin.saved'));
  await loadReferrals();
  renderShell();
}

async function saveSettings(form) {
  const qrFile = form.querySelector('[name="qr_file"]')?.files?.[0];
  let qrUrl = state.settings.upi_qr_url;
  if (qrFile) {
    try {
      qrUrl = await uploadToCloudinary(qrFile);
    } catch (error) {
      toast(error.message, 'error');
      return;
    }
  }
  const publicPayload = {
    whatsapp_number: form.querySelector('[name="whatsapp_number"]').value.trim(),
    manager_display: form.querySelector('[name="manager_display"]').value.trim() || 'Manager',
    cloudinary_cloud_name: form.querySelector('[name="cloudinary_cloud_name"]').value.trim(),
    cloudinary_upload_preset: form.querySelector('[name="cloudinary_upload_preset"]').value.trim(),
  };
  const privatePayload = {
    upi_id: form.querySelector('[name="upi_id"]').value.trim() || null,
    upi_qr_url: qrUrl || null,
  };
  const quotePricing = {
    'Custom Websites': {
      standard: Number(form.querySelector('[name="quote_web_standard"]').value || 0),
      minimum: Number(form.querySelector('[name="quote_web_minimum"]').value || 0),
    },
    'Social Media': {
      standard: Number(form.querySelector('[name="quote_social_standard"]').value || 0),
      minimum: Number(form.querySelector('[name="quote_social_minimum"]').value || 0),
    },
  };
  const adminPayload = {
    business_name: form.querySelector('[name="business_name"]').value.trim() || 'ZS Tech',
    gstin: form.querySelector('[name="gstin"]').value.trim(),
    invoice_prefix: form.querySelector('[name="invoice_prefix"]').value.trim(),
    next_invoice_number: Number(form.querySelector('[name="next_invoice_number"]').value || 1),
    bank_name: form.querySelector('[name="bank_name"]').value.trim(),
    account_name: form.querySelector('[name="account_name"]').value.trim(),
    account_number: form.querySelector('[name="account_number"]').value.trim(),
    ifsc: form.querySelector('[name="ifsc"]').value.trim(),
    terms: form.querySelector('[name="terms"]').value.trim(),
    postiz_url: form.querySelector('[name="postiz_url"]').value.trim(),
    quote_pricing: quotePricing,
  };
  const [pub, priv, adm] = await Promise.all([
    db.from('public_settings').update(publicPayload).eq('id', 1),
    db.from('private_settings').update(privatePayload).eq('id', 1),
    db.from('admin_settings').update(adminPayload).eq('id', 1),
  ]);
  if (pub.error || priv.error || adm.error) { toast((pub.error || priv.error || adm.error).message, 'error'); return; }
  toast(t('admin.saved'));
  await loadSettings();
  renderShell();
}

async function uploadFile(form) {
  if (!state.clientId) { toast(t('admin.selectClientFirst'), 'error'); return; }
  const file = form.querySelector('[name="file"]').files?.[0];
  if (!file) { toast(t('common.required'), 'error'); return; }
  const path = `${state.clientId}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const { error: uploadError } = await db.storage.from('client-files').upload(path, file);
  if (uploadError) { toast(uploadError.message, 'error'); return; }
  const { error } = await db.from('files').insert({
    client_id: state.clientId,
    name: file.name,
    storage_path: path,
    mime_type: file.type || null,
    size_bytes: file.size,
  });
  if (error) { toast(error.message, 'error'); return; }
  toast(t('admin.saved'));
  await loadFiles(state.clientId);
  renderShell();
}

async function deleteFile(id) {
  const file = state.files.find((item) => item.id === id);
  if (!file) return;
  await db.storage.from('client-files').remove([file.storage_path]);
  const { error } = await db.from('files').delete().eq('id', id);
  if (error) { toast(error.message, 'error'); return; }
  await loadFiles(state.clientId);
  renderShell();
}

let confirmCallback = null;

function askConfirm(title, text, callback, danger = false) {
  confirmCallback = callback;
  openModal(`
    <div class="modal-head"><div><h2>${esc(title)}</h2><p>${esc(text)}</p></div><button type="button" class="modal-close" data-action="close-modal">${icon('close')}</button></div>
    <div class="admin-item-actions" style="justify-content:flex-end">
      <button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm-run">${danger ? 'Delete' : 'Confirm'}</button>
    </div>
  `);
}

function openLeadModal(lead = null) {
  const record = lead || { services: ['Custom Websites'], status: 'new', source: 'Website', quote_tier: 'standard', budget: 0 };
  openModal(`
    <div class="modal-head"><div><h2>${lead ? 'Edit lead' : 'Add lead'}</h2><p>Track the enquiry, quote and follow-up date.</p></div><button type="button" class="modal-close" data-action="close-modal">${icon('close')}</button></div>
    <form class="admin-form" data-admin-form="save-lead" data-id="${lead ? esc(lead.id) : ''}">
      <div class="form-row">
        <div class="field"><label>Company *</label><input name="company" value="${esc(record.company || '')}" required></div>
        <div class="field"><label>Contact name</label><input name="contact_name" value="${esc(record.contact_name || '')}"></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Phone</label><input name="phone" type="tel" value="${esc(record.phone || '')}"></div>
        <div class="field"><label>Email</label><input name="email" type="email" value="${esc(record.email || '')}"></div>
      </div>
      <div class="field"><label>Services interested</label>${serviceChecks(record.services || [])}</div>
      <div class="form-row">
        <div class="field"><label>Source</label><select name="source">${options(SOURCE_OPTIONS, record.source)}</select></div>
        <div class="field"><label>Status</label><select name="status">${options(LEAD_STATUSES, record.status)}</select></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Follow-up date</label><input name="follow_up" type="date" value="${esc(record.follow_up || '')}"></div>
        <div class="field"><label>Quote tier</label><select name="quote_tier">${options(['standard', 'minimum'], record.quote_tier)}</select></div>
      </div>
      <div class="field"><label>Budget / quote (INR)</label><input name="budget" type="number" min="0" step="100" value="${Number(record.budget) || 0}"><small class="muted">Leave 0 to use the quote from Settings.</small></div>
      <div class="field"><label>Notes</label><textarea name="notes">${esc(record.notes || '')}</textarea></div>
      <div class="admin-item-actions" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Save lead</button></div>
    </form>
  `);
}

function openProjectModal(project = null, presetClient = '') {
  const record = project || { status: 'planning', quote_tier: 'standard', progress: 0, services: ['Custom Websites'], client_id: presetClient || state.clientId };
  openModal(`
    <div class="modal-head"><div><h2>${project ? 'Edit project' : 'Add project'}</h2><p>Budget, dates and progress for one client project.</p></div><button type="button" class="modal-close" data-action="close-modal">${icon('close')}</button></div>
    <form class="admin-form" data-admin-form="save-project" data-id="${project ? esc(project.id) : ''}">
      <div class="form-row">
        <div class="field"><label>Project name *</label><input name="name" value="${esc(record.name || '')}" required></div>
        <div class="field"><label>Client *</label><select name="client_id" required>${clientOptions(record.client_id || '')}</select></div>
      </div>
      <div class="field"><label>Services</label>${serviceChecks(record.services || [])}</div>
      <div class="field"><label>Client portal service</label><select name="service_id">${projectServiceOptions(record.client_id || '', record.service_id || '')}</select><small>Progress and status here update this service on the client dashboard.</small></div>
      <div class="form-row">
        <div class="field"><label>Quote tier</label><select name="quote_tier">${options(['standard', 'minimum'], record.quote_tier)}</select></div>
        <div class="field"><label>Budget (INR)</label><input name="budget" type="number" min="0" step="100" value="${Number(record.budget) || 0}"><small class="muted">Leave 0 to use the quote from Settings.</small></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Status</label><select name="status">${options(PROJECT_STATUSES, record.status)}</select></div>
        <div class="field"><label>Progress %</label><input name="progress" type="number" min="0" max="100" value="${Number(record.progress) || 0}"></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Start date</label><input name="start_date" type="date" value="${esc(record.start_date || '')}"></div>
        <div class="field"><label>Due date</label><input name="due_date" type="date" value="${esc(record.due_date || '')}"></div>
      </div>
      <div class="field"><label>Description</label><textarea name="description">${esc(record.description || '')}</textarea></div>
      <div class="admin-item-actions" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Save project</button></div>
    </form>
  `);
  const form = overlay.querySelector('form[data-admin-form="save-project"]');
  form?.querySelector('[name="client_id"]')?.addEventListener('change', (event) => {
    const serviceSelect = form.querySelector('[name="service_id"]');
    if (serviceSelect) serviceSelect.innerHTML = projectServiceOptions(event.target.value, '');
  });
}

function openClientModal(client) {
  openModal(`
    <div class="modal-head"><div><h2>Edit client</h2><p>${esc(client.email || '')}</p></div><button type="button" class="modal-close" data-action="close-modal">${icon('close')}</button></div>
    <form class="admin-form" data-admin-form="save-client" data-id="${esc(client.id)}">
      <div class="form-row">
        <div class="field"><label>Contact name</label><input name="full_name" value="${esc(client.full_name || '')}" required></div>
        <div class="field"><label>Business name</label><input name="business_name" value="${esc(client.business_name || '')}" required></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Email (login)</label><input value="${esc(client.email || '')}" disabled></div>
        <div class="field"><label>Phone</label><input name="phone" type="tel" value="${esc(client.phone || '')}"></div>
      </div>
      <div class="field"><label>Address</label><input name="address" value="${esc(client.address || '')}"></div>
      <div class="form-row">
        <div class="field"><label>City</label><input name="city" value="${esc(client.city || '')}"></div>
        <div class="field"><label>State</label><input name="state" value="${esc(client.state || '')}"></div>
      </div>
      <div class="field"><label>GSTIN</label><input name="gstin" value="${esc(client.gstin || '')}"></div>
      <div class="field"><label>Services bought</label>${serviceChecks(client.services || [])}</div>
      <div class="field"><label>Notes</label><textarea name="notes">${esc(client.notes || '')}</textarea></div>
      <div class="admin-item-actions" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Save client</button></div>
    </form>
  `);
}

function openSocialModal(post = null) {
  const record = post || { platform: 'Instagram', status: 'idea', post_date: new Date().toISOString().slice(0, 10), title: '', notes: '' };
  openModal(`
    <div class="modal-head"><div><h2>${post ? 'Edit social post' : 'Add social post'}</h2><p>Plan it here, then open Postiz to publish.</p></div><button type="button" class="modal-close" data-action="close-modal">${icon('close')}</button></div>
    <form class="admin-form" data-admin-form="save-social" data-id="${post ? esc(post.id) : ''}">
      <div class="field"><label>Post title *</label><input name="title" value="${esc(record.title || '')}" required></div>
      <div class="form-row">
        <div class="field"><label>Platform</label><select name="platform">${options(SOCIAL_PLATFORMS, record.platform)}</select></div>
        <div class="field"><label>Date</label><input name="post_date" type="date" value="${esc(record.post_date || '')}" required></div>
      </div>
      <div class="field"><label>Status</label><select name="status">${options(SOCIAL_STATUSES, record.status)}</select></div>
      <div class="field"><label>Notes</label><textarea name="notes">${esc(record.notes || '')}</textarea></div>
      <div class="admin-item-actions" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Save post</button></div>
    </form>
  `);
}

function openContentModal(item = null) {
  const record = item || { kind: state.contentKind, title: '', subtitle: '', body: '', sort_order: 0, visible: true };
  openModal(`
    <div class="modal-head"><div><h2>${item ? 'Edit content' : 'Add content'}</h2><p>Shown on the public zstech.space website after export.</p></div><button type="button" class="modal-close" data-action="close-modal">${icon('close')}</button></div>
    <form class="admin-form" data-admin-form="save-content" data-id="${item ? esc(item.id) : ''}">
      <div class="form-row">
        <div class="field"><label>Section</label><select name="kind">${CONTENT_KINDS.map(([kind, text]) => `<option value="${kind}" ${record.kind === kind ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select></div>
        <div class="field"><label>Sort order</label><input name="sort_order" type="number" value="${Number(record.sort_order) || 0}"></div>
      </div>
      <div class="field"><label>Title *</label><input name="title" value="${esc(record.title || '')}" required></div>
      <div class="field"><label>Subtitle</label><input name="subtitle" value="${esc(record.subtitle || '')}" placeholder="For services and testimonials"></div>
      <div class="field"><label>Body / answer</label><textarea name="body" rows="5">${esc(record.body || '')}</textarea></div>
      <label class="check" style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="visible" ${record.visible ? 'checked' : ''}> Visible on the public site</label>
      <div class="admin-item-actions" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Save content</button></div>
    </form>
  `);
}

function invoiceItemRow(item = {}) {
  return `<div class="invoice-item-row" data-item-row>
    <input name="item_description" placeholder="Description" value="${esc(item.description || '')}" required>
    <input name="item_qty" type="number" min="1" step="1" value="${Number(item.qty) || 1}" required>
    <input name="item_rate" type="number" min="0" step="1" value="${Number(item.rate) || 0}" required>
    <button type="button" class="icon-btn" data-action="remove-item" aria-label="Remove line">${icon('close')}</button>
  </div>`;
}

function updateInvoicePreview(form) {
  const items = [...form.querySelectorAll('[data-item-row]')].map((row) => ({
    qty: Number(row.querySelector('[name="item_qty"]').value) || 0,
    rate: Number(row.querySelector('[name="item_rate"]').value) || 0,
  })).filter((item) => item.qty > 0 || item.rate > 0);
  const amount = Number(form.querySelector('[name="amount"]')?.value) || 0;
  const target = form.querySelector('[data-invoice-total]');
  if (!target) return;
  if (!items.length) {
    target.innerHTML = `No line items · invoice amount ${esc(moneyValue(amount))}`;
    return;
  }
  const subtotal = items.reduce((sum, item) => sum + item.qty * item.rate, 0);
  target.innerHTML = `Invoice total <strong>${esc(moneyValue(subtotal))}</strong>`;
}

function openInvoiceModal(invoice = null, presetClient = '', presetProject = '') {
  const record = invoice || {
    client_id: presetClient || state.clientId || '',
    project_id: presetProject || '',
    invoice_number: invoiceNumber(),
    invoice_date: new Date().toISOString().slice(0, 10),
    due_date: '',
    status: 'draft',
    payment_stage: 'unpaid',
    items: [],
    notes: '',
  };
  const currentFileName = record.file_name || (hasInvoiceFile(record) ? 'attached file' : '');
  openModal(`
    <div class="modal-head"><div><h2>${invoice ? 'Edit invoice' : 'Create invoice'}</h2><p>Upload the invoice file, choose what the client paid, and link it to a client.</p></div><button type="button" class="modal-close" data-action="close-modal">${icon('close')}</button></div>
    <form class="admin-form invoice-form" data-admin-form="invoice" data-id="${invoice ? esc(invoice.id) : ''}">
      <div class="form-row">
        <div class="field"><label>Client *</label><select name="client_id" required>${clientOptions(record.client_id || '')}</select></div>
        <div class="field"><label>Invoice number *</label><input name="invoice_number" value="${esc(record.invoice_number || invoiceNumber())}" required></div>
      </div>
      <div class="field"><label>Project (optional)</label><select name="project_id" data-invoice-project>${projectOptions(record.client_id || '', record.project_id || '')}</select><small>Links this invoice to a project so it appears in the Projects screen.</small></div>
      <div class="form-row">
        <div class="field"><label>Issue date</label><input name="invoice_date" type="date" value="${esc(record.invoice_date || '')}"></div>
        <div class="field"><label>Due date</label><input name="due_date" type="date" value="${esc(record.due_date || '')}"></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Payment received</label><select name="payment_stage">${PAYMENT_STAGES.map(([key, text]) => `<option value="${key}" ${record.payment_stage === key ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select><small>Website rule: 50% before work, 50% after. Use one invoice for each half.</small></div>
        <div class="field"><label>Status</label><select name="status">${options(['draft', 'sent', 'paid', 'overdue'], record.status)}</select></div>
      </div>
      <div class="field"><label>Notes</label><input name="notes" value="${esc(record.notes || '')}"></div>
      <div class="field">
        <label>Attach the invoice file (PDF or image)</label>
        <div class="file-picker">
          <input id="invoice-file-input" class="file-picker-input" name="invoice_file" type="file" accept="image/*,.pdf">
          <label class="btn btn-outline btn-sm" for="invoice-file-input">${currentFileName ? 'Replace invoice file' : 'Choose invoice file'}</label>
          <span class="file-picker-name" data-file-picker-name>${currentFileName ? `Attached: ${currentFileName}` : 'No file attached yet'}</span>
          ${currentFileName && invoice ? `<button type="button" class="icon-btn" data-action="view-invoice-file" data-id="${esc(invoice.id)}" title="View invoice file" aria-label="View invoice file">${icon('eye')}</button>` : ''}
        </div>
        <small>Pick the file from your computer. It is stored privately in Supabase and only the client selected above can open it in their portal. You do not need to upload it again when editing.</small>
      </div>
      <input type="hidden" name="cloudinary_url" value="${esc(record.cloudinary_url || '')}">
      <div class="form-row">
        <div class="field"><label>Amount (INR)</label><input name="amount" type="number" min="0" step="1" value="${Number(record.amount) || (invoice ? invoiceTotal(record) : 0)}"><small>Used when there are no line items.</small></div>
        <div class="field"><label>Due amount (INR)</label><input name="due_amount" type="number" min="0" step="1" value="${Number(record.due_amount) || 0}"><small>Shown to the client with a Pay by UPI button.</small></div>
      </div>
      ${currentFileName ? `<p class="small muted">✓ This invoice already has a file. Choose a new one only if you want to replace it.</p>` : ''}
      <div class="field"><label>Line items</label>
        <div class="invoice-items" data-invoice-items>
          ${(record.items || []).map(invoiceItemRow).join('')}
        </div>
        <button type="button" class="btn btn-outline btn-sm" data-action="add-item" style="margin-top:8px">${icon('plus')} Add line</button>
        <small>Optional when you upload a file. Add a line only when you want the portal to build the total for you.</small>
      </div>
      <div class="invoice-total-strip" data-invoice-total></div>
      <div class="admin-item-actions" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">${invoice ? 'Save invoice' : 'Create invoice'}</button></div>
    </form>
  `);
  const form = overlay.querySelector('form[data-admin-form="invoice"]');
  if (form) {
    updateInvoicePreview(form);
    form.addEventListener('input', () => updateInvoicePreview(form));
    form.querySelector('[name="client_id"]')?.addEventListener('change', (event) => {
      const projectSelect = form.querySelector('[name="project_id"]');
      if (projectSelect) projectSelect.innerHTML = projectOptions(event.target.value, '');
    });
    form.querySelector('[name="invoice_file"]')?.addEventListener('change', (event) => {
      const name = form.querySelector('[data-file-picker-name]');
      const file = event.target.files?.[0];
      if (name) name.textContent = file ? `Selected: ${file.name} — click Save to upload` : 'No file attached yet';
    });
  }
}

async function exportExcel() {
  const summary = [
    ['Clients', state.clients.length],
    ['Invoices', state.invoices.length],
    ['Invoice line items', state.invoices.reduce((sum, invoice) => sum + (Array.isArray(invoice.items) ? invoice.items.length : 0), 0)],
    ['Total invoiced (INR)', state.invoices.reduce((sum, invoice) => sum + invoiceTotal(invoice), 0)],
    ['Paid (INR)', state.invoices.filter((invoice) => invoice.status === 'paid').reduce((sum, invoice) => sum + invoiceTotal(invoice), 0)],
    ['Outstanding (INR)', state.invoices.filter((invoice) => ['sent', 'overdue'].includes(invoice.status)).reduce((sum, invoice) => sum + invoiceTotal(invoice), 0)],
    ['Exported at', new Date().toISOString()],
  ];
  downloadWorkbook({ clients: state.clients, invoices: state.invoices, summary });
}

async function collectBackup() {
  const tables = [
    'profiles', 'public_settings', 'private_settings', 'admin_settings',
    'services', 'invoices', 'calendar_months', 'calendar_posts', 'calendar_reports',
    'chat_threads', 'chat_messages', 'queries', 'feedback', 'files', 'referral_events',
    'leads', 'projects', 'social_posts', 'site_content',
  ];
  const data = {};
  for (const table of tables) {
    const { data: rows, error } = await db.from(table).select('*');
    if (error) throw error;
    data[table] = rows || [];
  }
  return { app: 'zs-tech-portal', version: 2, exportedAt: new Date().toISOString(), data };
}

async function downloadBackup() {
  try {
    const payload = await collectBackup();
    downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `zstech-admin-backup-${new Date().toISOString().slice(0, 10)}.json`);
    toast('Backup downloaded');
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function restoreBackup(file) {
  const payload = JSON.parse(await file.text());
  if (!payload?.data) throw new Error('This is not a ZS Tech backup file.');
  const data = payload.data;
  const order = [
    'admin_settings', 'public_settings', 'private_settings', 'leads', 'projects', 'social_posts',
    'site_content', 'services', 'invoices', 'calendar_months', 'calendar_posts', 'calendar_reports',
    'queries', 'feedback', 'referral_events', 'files', 'chat_threads', 'chat_messages',
  ];
  let restored = 0;
  for (const table of order) {
    const rows = data[table];
    if (!Array.isArray(rows) || !rows.length) continue;
    const { error } = await db.from(table).upsert(rows, { onConflict: 'id' });
    if (error) throw new Error(`${table}: ${error.message}`);
    restored += rows.length;
  }
  if (Array.isArray(data.profiles)) {
    for (const profile of data.profiles) {
      const { error } = await db.from('profiles').update({
        full_name: profile.full_name,
        business_name: profile.business_name,
        phone: profile.phone,
        address: profile.address,
        city: profile.city,
        state: profile.state,
        gstin: profile.gstin,
        notes: profile.notes,
        services: profile.services,
        language: profile.language,
        theme: profile.theme,
      }).eq('id', profile.id);
      if (error) throw new Error(`profiles: ${error.message}`);
      restored += 1;
    }
  }
  toast(`Restored ${restored} records`);
  await loadSettings();
  navigate(state.view);
}

function exportContent() {
  const grouped = { services: [], testimonials: [], faqs: [] };
  for (const item of state.content) {
    if (!grouped[item.kind]) grouped[item.kind] = [];
    grouped[item.kind].push({
      title: item.title,
      subtitle: item.subtitle || '',
      body: item.body || '',
      sort_order: item.sort_order,
      visible: item.visible,
    });
  }
  downloadBlob(new Blob([JSON.stringify({ site: 'zstech.space', exportedAt: new Date().toISOString(), content: grouped }, null, 2)], { type: 'application/json' }), 'zstech-content.json');
  toast('Content JSON downloaded');
}

async function resetDemoData() {
  await Promise.all([
    db.from('leads').delete().neq('id', '00000000-0000-0000-0000-000000000000'),
    db.from('projects').delete().neq('id', '00000000-0000-0000-0000-000000000000'),
    db.from('social_posts').delete().neq('id', '00000000-0000-0000-0000-000000000000'),
    db.from('site_content').delete().neq('id', '00000000-0000-0000-0000-000000000000'),
  ]);
  const today = new Date();
  const date = (offset) => {
    const next = new Date(today);
    next.setDate(next.getDate() + offset);
    return next.toISOString().slice(0, 10);
  };
  const client = state.clients[0];
  const leads = [
    { company: 'Mariyam Beauty', contact_name: 'Amrin', phone: '9000000010', email: 'amrin@mariyam.in', services: ['Custom Websites', 'Social Media'], source: 'Instagram', status: 'new', follow_up: date(3), quote_tier: 'standard', budget: 28000, notes: 'Wants a new site and reels.' },
    { company: 'Black Swan Studio', contact_name: 'Rhea', phone: '9000000011', email: 'rhea@blackswan.in', services: ['Social Media', 'SEO & Growth'], source: 'Referral', status: 'contacted', follow_up: date(7), quote_tier: 'minimum', budget: 14000, notes: 'Referred by Blue Miror.' },
    { company: 'UV Interiors', contact_name: 'Karan', phone: '9000000012', email: 'karan@uv.in', services: ['Business Apps', 'Custom Systems'], source: 'Website', status: 'proposal', follow_up: date(10), quote_tier: 'standard', budget: 0, notes: 'Needs a quotation app.' },
  ];
  const projects = client ? [
    { client_id: client.id, name: 'Website refresh', services: ['Custom Websites'], budget: 20000, quote_tier: 'standard', start_date: date(-14), due_date: date(12), description: 'New homepage, services and contact flow.', status: 'in-progress', progress: 45 },
    { client_id: client.id, name: 'Monthly social plan', services: ['Social Media'], budget: 8000, quote_tier: 'standard', start_date: date(-5), due_date: date(20), description: 'Reels and carousels for the month.', status: 'planning', progress: 15 },
  ] : [];
  const posts = [
    { title: 'New season launch reel', platform: 'Instagram', post_date: date(2), status: 'scheduled', notes: 'Product close-ups and a soft voiceover.' },
    { title: 'Client story carousel', platform: 'LinkedIn', post_date: date(6), status: 'draft', notes: 'Use the approved testimonial.' },
    { title: 'Behind the scenes', platform: 'Instagram', post_date: date(-4), status: 'published', notes: 'Posted and performing well.' },
  ];
  const content = [
    { kind: 'services', title: 'Custom Websites', subtitle: 'Fast, mobile-first business websites', body: 'Design, build and launch a website that loads fast and turns visitors into enquiries.', sort_order: 1 },
    { kind: 'services', title: 'Social Media', subtitle: 'Content, calendars and approvals', body: 'Monthly content plans, reels and reports, approved through your portal.', sort_order: 2 },
    { kind: 'testimonials', title: 'Glow by Parveen', subtitle: 'Handmade skincare, Mumbai', body: 'The portal makes approvals and invoices simple. We always know what is happening next.', sort_order: 1 },
    { kind: 'faqs', title: 'How do payments work?', subtitle: '', body: 'Invoices are paid by UPI. Scan the QR in your portal and the owner marks it paid after checking the bank.', sort_order: 1 },
  ];
  const results = await Promise.all([
    db.from('leads').insert(leads),
    projects.length ? db.from('projects').insert(projects) : Promise.resolve({}),
    db.from('social_posts').insert(posts),
    db.from('site_content').insert(content),
  ]);
  const failed = results.find((result) => result.error);
  if (failed?.error) throw failed.error;
  toast('Demo data reset');
  navigate(state.view);
}
function openPostModal(post = null) {
  const p = post || { day: 1, title: '', caption: '', image_url: '', instagram_caption: '', video_url: '', admin_note: '' };
  const video = parsePostVideo(p);
  const videoMeta = [video?.original_name, fileSize(video?.bytes)].filter(Boolean).join(' · ');
  const legacyClientVideo = parseClientVideo(p);
  const clientVideos = [
    ...((post?.id && state.calendar.clientVideos?.[post.id]) || []),
  ];
  if (!clientVideos.length && legacyClientVideo?.url) clientVideos.push(legacyClientVideo);
  openModal(`
    <div class="modal-head"><div><h2>${post ? t('common.edit') : t('admin.addCalendar')}</h2></div><button type="button" class="modal-close" data-action="close-modal">${icon('close')}</button></div>
    <form class="admin-form" data-admin-form="save-post" data-id="${post ? esc(post.id) : ''}">
      <div class="form-row"><div class="field"><label>${esc(t('admin.day'))}</label><input name="day" type="number" min="1" max="31" value="${p.day}" required></div><div class="field"><label>${esc(t('admin.titleField'))}</label><input name="title" value="${esc(p.title || '')}" required></div></div>
      <div class="field"><label>${esc(t('admin.caption'))}</label><textarea name="caption">${esc(p.caption || '')}</textarea><small>Internal creative brief. The client sees this as the post direction.</small></div>
      <input type="hidden" name="image_url" value="${esc(p.image_url || '')}">
      <div class="field">
        <label>Post image</label>
        <input name="image_file" type="file" accept="image/*">
        <small>Pick an image from your computer. It uploads to Cloudinary automatically.</small>
      </div>
      ${p.image_url ? `<div class="field"><label>Current image</label><div class="qr-box" style="max-width:240px"><img src="${esc(p.image_url)}" alt="Calendar post image"></div></div>` : ''}
      <div class="field">
        <label>${esc(t('admin.deliveredVideo'))}</label>
        <input name="video_file" type="file" accept="video/*">
        <small>${esc(t('admin.videoUploadNote'))}</small>
        <div class="upload-progress" data-video-progress hidden>
          <div class="upload-progress-track"><span></span></div>
          <small>Uploading original video… 0%</small>
        </div>
      </div>
      ${video?.url ? `<div class="field">
        <label>${esc(t('admin.currentVideo'))}</label>
        <video class="admin-video-preview" src="${esc(video.url)}" controls preload="metadata"></video>
        <small>${esc(videoMeta || 'Uploaded to Cloudinary')}</small>
        <label style="display:flex;align-items:center;gap:8px;margin-top:8px;text-transform:none;letter-spacing:0;color:var(--text)"><input type="checkbox" name="remove_video" style="width:auto"> ${esc(t('admin.removeVideo'))}</label>
      </div>` : ''}
      ${clientVideos.length ? `<div class="field">
        <label>Client uploaded videos (${clientVideos.length}/15)</label>
        <div class="stack" style="gap:12px">
          ${clientVideos.map((cv, i) => {
            const meta = [cv.video_original_name || `Video ${i + 1}`, fileSize(cv.video_bytes)].filter(Boolean).join(' · ');
            const safeName = esc(cv.video_original_name || `client-video-${i + 1}.mp4`);
            const videoUrl = cv.video_url || cv.url || '';
            const download = videoUrl ? videoUrl.replace('/upload/', `/upload/fl_attachment:${encodeURIComponent((cv.video_original_name || `client-video-${i + 1}`).replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_'))}/`) : '';
            return `<div style="border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:10px">
              <video class="admin-video-preview" src="${esc(videoUrl)}" controls playsinline preload="auto"></video>
              <small>${esc(meta || 'Uploaded by client')}</small>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
                <a class="btn btn-outline btn-sm" href="${esc(download || videoUrl)}" download="${safeName}">Download</a>
                <a class="btn btn-ghost btn-sm" href="${esc(videoUrl)}" target="_blank" rel="noopener">Open video in new tab</a>
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>` : ''}
      <input type="hidden" name="admin_note" value="${esc(p.admin_note || '')}">
      <input type="hidden" name="video_url" value="${esc(video?.url || '')}">
      <input type="hidden" name="video_public_id" value="${esc(video?.public_id || '')}">
      <input type="hidden" name="video_original_name" value="${esc(video?.original_name || '')}">
      <input type="hidden" name="video_bytes" value="${esc(video?.bytes || '')}">
      <input type="hidden" name="video_duration" value="${esc(video?.duration || '')}">
      <div class="field">
        <label>${esc(t('admin.instagramCaption'))}</label>
        <textarea name="instagram_caption" rows="5" placeholder="Paste the exact Instagram caption here. Line breaks and hashtags are kept.">${esc(video?.instagram_caption || '')}</textarea>
        <small>Shown to the client below the delivered video, with a copy button.</small>
      </div>
      <div class="admin-item-actions" style="justify-content:flex-end">
        ${post ? `<button type="button" class="btn btn-ghost danger" data-action="delete-post" data-id="${esc(post.id)}">Delete</button>` : ''}
        <button type="submit" class="btn btn-primary">${esc(t('common.save'))}</button>
      </div>
    </form>
  `);
}

function handleClick(event) {
  const actionEl = event.target.closest('[data-action]');
  if (!actionEl) return;
  event.preventDefault();
  const action = actionEl.dataset.action;

  if (action === 'nav') {
    if (actionEl.dataset.view === 'invoices') {
      state.filters.invoices.project = 'all';
      state.filters.invoices.client = 'all';
    }
    navigate(actionEl.dataset.view);
    return;
  }
  if (action === 'caller-lead') {
    openCallerLeadModal(state.leads.find((lead) => lead.id === actionEl.dataset.id));
    return;
  }
  if (action === 'caller-append-note') {
    const area = overlay.querySelector('textarea[name="notes"]');
    if (area) {
      const stamp = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
      const entry = `[${stamp}] ${actionEl.dataset.note}`;
      area.value = area.value.trim() ? `${area.value.trim()}\n${entry}` : entry;
      area.focus();
    }
    return;
  }
  if (action === 'logout') {
    recordLoginEvent('signout').finally(() => db.auth.signOut());
    return;
  }
  if (action === 'theme') {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('zs-admin-theme', next);
    if (state.session) renderShell(); else renderLogin();
    return;
  }
  if (action === 'lang') {
    const lang = actionEl.dataset.lang === 'hi' ? 'hi' : 'en';
    setLanguage(lang);
    localStorage.setItem('zs-admin-lang', lang);
    if (state.session) renderShell(); else renderLogin();
    return;
  }
  if (action === 'notifications') { requestNotifications(); return; }
  if (action === 'close-modal') { closeModal(); return; }
  if (action === 'confirm-run') { const callback = confirmCallback; confirmCallback = null; closeModal(); callback?.(); return; }
  if (action === 'download-client-video') { downloadClientVideo(actionEl.dataset.url, actionEl.dataset.name); return; }
  if (action === 'pick-client') { state.clientId = actionEl.dataset.client; navigate(actionEl.dataset.view); return; }
  if (action === 'open-thread') { state.chatClientId = actionEl.dataset.client; navigate('chat'); return; }

  if (action === 'view-client') { state.clientId = actionEl.dataset.id; navigate('client'); return; }
  if (action === 'edit-client') { const client = state.clients.find((item) => item.id === actionEl.dataset.id); if (client) openClientModal(client); return; }
  if (action === 'delete-client') {
    const client = state.clients.find((item) => item.id === actionEl.dataset.id);
    if (!client) return;
    askConfirm('Delete this client?', `This removes the login and all portal data for ${client.business_name || client.full_name}. This cannot be undone.`, async () => {
      try {
        await deleteClient(client.id);
        toast('Client deleted');
        navigate('clients');
      } catch (error) {
        toast(error.message, 'error');
      }
    }, true);
    return;
  }

  if (action === 'new-lead') { openLeadModal(); return; }
  if (action === 'edit-lead') { const lead = state.leads.find((item) => item.id === actionEl.dataset.id); if (lead) openLeadModal(lead); return; }
  if (action === 'delete-lead') {
    const lead = state.leads.find((item) => item.id === actionEl.dataset.id);
    if (!lead) return;
    askConfirm('Delete lead?', `Delete ${lead.company}? This cannot be undone.`, async () => {
      try { await deleteLead(lead.id); toast('Lead deleted'); navigate('leads'); } catch (error) { toast(error.message, 'error'); }
    }, true);
    return;
  }

  if (action === 'new-project') { openProjectModal(null, actionEl.dataset.client || ''); return; }
  if (action === 'edit-project') { const project = state.projects.find((item) => item.id === actionEl.dataset.id); if (project) openProjectModal(project); return; }
  if (action === 'delete-project') {
    const project = state.projects.find((item) => item.id === actionEl.dataset.id);
    if (!project) return;
    askConfirm('Delete project?', `Delete ${project.name}? This cannot be undone.`, async () => {
      try { await deleteProject(project.id); toast('Project deleted'); navigate(state.view); } catch (error) { toast(error.message, 'error'); }
    }, true);
    return;
  }

  if (action === 'new-social') { openSocialModal(); return; }
  if (action === 'edit-social') { const post = state.social.find((item) => item.id === actionEl.dataset.id); if (post) openSocialModal(post); return; }
  if (action === 'delete-social') {
    const post = state.social.find((item) => item.id === actionEl.dataset.id);
    if (!post) return;
    askConfirm('Delete post?', `Delete "${post.title}"? This cannot be undone.`, async () => {
      try { await deletePost(post.id); toast('Post deleted'); navigate('social'); } catch (error) { toast(error.message, 'error'); }
    }, true);
    return;
  }

  if (action === 'content-kind') { state.contentKind = actionEl.dataset.kind; renderShell(); return; }
  if (action === 'new-content') { openContentModal(); return; }
  if (action === 'edit-content') { const item = state.content.find((row) => row.id === actionEl.dataset.id); if (item) openContentModal(item); return; }
  if (action === 'toggle-content') {
    const item = state.content.find((row) => row.id === actionEl.dataset.id);
    if (!item) return;
    db.from('site_content').update({ visible: !item.visible }).eq('id', item.id).then(({ error }) => {
      if (error) { toast(error.message, 'error'); return; }
      loadContent().then(() => renderShell());
    });
    return;
  }
  if (action === 'delete-content') {
    const item = state.content.find((row) => row.id === actionEl.dataset.id);
    if (!item) return;
    askConfirm('Delete content?', `Delete "${item.title}"? This cannot be undone.`, async () => {
      try {
        const { error } = await db.from('site_content').delete().eq('id', item.id);
        if (error) throw error;
        toast('Content deleted');
        await loadContent();
        renderShell();
      } catch (error) { toast(error.message, 'error'); }
    }, true);
    return;
  }
  if (action === 'export-content') { exportContent(); return; }

  if (action === 'new-invoice') { openInvoiceModal(null, actionEl.dataset.client || '', actionEl.dataset.project || ''); return; }
  if (action === 'project-invoices') {
    const project = state.projects.find((item) => item.id === actionEl.dataset.id);
    if (!project) return;
    state.filters.invoices.client = project.client_id;
    state.filters.invoices.project = project.id;
    state.filters.invoices.status = 'all';
    navigate('invoices');
    return;
  }
  if (action === 'upload-invoice-file') {
    const invoice = state.invoices.find((item) => item.id === actionEl.dataset.id);
    if (!invoice) return;
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/*,.pdf';
    picker.addEventListener('change', async () => {
      const file = picker.files?.[0];
      if (!file) return;
      try {
        const uploaded = await uploadInvoiceFile(file, invoice.client_id);
        const { error } = await db.from('invoices').update({
          storage_path: uploaded.path,
          file_name: uploaded.name,
          file_type: file.type === 'application/pdf' ? 'pdf' : 'image',
          cloudinary_url: null,
        }).eq('id', invoice.id);
        if (error) throw error;
        toast('Invoice file uploaded');
        await loadInvoices('');
        renderShell();
      } catch (error) {
        toast(error.message, 'error');
      }
    });
    picker.click();
    return;
  }
  if (action === 'edit-invoice') { const invoice = state.invoices.find((item) => item.id === actionEl.dataset.id); if (invoice) openInvoiceModal(invoice); return; }
  if (action === 'delete-invoice') {
    const invoice = state.invoices.find((item) => item.id === actionEl.dataset.id);
    if (!invoice) return;
    askConfirm('Delete invoice?', `Delete ${invoice.invoice_number}? This cannot be undone.`, async () => {
      try { await deleteInvoice(invoice.id); toast('Invoice deleted'); navigate('invoices'); } catch (error) { toast(error.message, 'error'); }
    }, true);
    return;
  }
  if (action === 'view-invoice-file') {
    const invoice = state.invoices.find((item) => item.id === actionEl.dataset.id);
    if (!invoice) return;
    openInvoiceFile(invoice).then((opened) => {
      if (!opened) toast('No invoice file attached yet.', 'error');
    });
    return;
  }
  if (action === 'invoice-pdf' || action === 'invoice-print') {
    const invoice = state.invoices.find((item) => item.id === actionEl.dataset.id);
    if (!invoice) return;
    if (hasInvoiceFile(invoice)) {
      openInvoiceFile(invoice).then((opened) => {
        if (opened) toast('Opened the attached invoice file');
      });
      return;
    }
    const client = state.clients.find((item) => item.id === invoice.client_id);
    if (action === 'invoice-pdf') downloadInvoicePdf(invoice, client, ownerSettings());
    else printInvoicePdf(invoice, client, ownerSettings());
    return;
  }
  if (action === 'add-item') {
    const form = actionEl.closest('form[data-admin-form="invoice"]');
    form?.querySelector('[data-invoice-items]')?.insertAdjacentHTML('beforeend', invoiceItemRow());
    if (form) updateInvoicePreview(form);
    return;
  }
  if (action === 'remove-item') {
    const row = actionEl.closest('[data-item-row]');
    const form = actionEl.closest('form[data-admin-form="invoice"]');
    row?.remove();
    if (form) updateInvoicePreview(form);
    return;
  }

  if (action === 'export-excel') { exportExcel(); return; }
  if (action === 'backup') { downloadBackup(); return; }
  if (action === 'reset-demo') {
    askConfirm('Reset demo data?', 'This clears leads, projects, social posts and website content, then puts back the demo rows. Client accounts, services, invoices and chat are not touched.', async () => {
      try { await resetDemoData(); } catch (error) { toast(error.message, 'error'); }
    }, true);
    return;
  }

  if (action === 'client-temp-password') {
    const client = state.clients.find((item) => item.id === actionEl.dataset.id);
    if (!client) return;
    askConfirm('Set a temporary password?', `This logs ${client.business_name || client.full_name} out everywhere and replaces their password. They must change it on first login.`, async () => {
      try { await setClientTempPassword(client.id); } catch (error) { toast(error.message, 'error'); }
    }, true);
    return;
  }
  if (action === 'copy-temp-password') {
    navigator.clipboard?.writeText(actionEl.dataset.password || '').then(() => toast('Temporary password copied'));
    return;
  }
  if (action === 'client-logout') {
    const client = state.clients.find((item) => item.id === actionEl.dataset.id);
    if (!client) return;
    askConfirm('Log out this client?', `This closes every active session for ${client.business_name || client.full_name}. They can sign in again with their password.`, async () => {
      try { await logoutClient(client.id); } catch (error) { toast(error.message, 'error'); }
    }, true);
    return;
  }
  if (action === 'client-reset-email') {
    sendClientResetEmail(actionEl.dataset.id).catch((error) => toast(error.message, 'error'));
    return;
  }
  if (action === 'signout-others') {
    askConfirm('Sign out other devices?', 'Every other browser signed in as this admin will be signed out. This device stays signed in.', async () => {
      try {
        const { error } = await db.auth.signOut({ scope: 'others' });
        if (error) throw error;
        await recordLoginEvent('signed_out_device', 'Signed out all other devices');
        toast('Other devices signed out');
        await loadLoginEvents();
        renderShell();
      } catch (error) { toast(error.message, 'error'); }
    });
    return;
  }

  if (action === 'delete-service') {
    const service = state.services.find((item) => item.id === actionEl.dataset.id);
    if (!service) return;
    askConfirm('Delete service?', `Remove "${service.name}" from the client portal? Invoices linked to it stay, but the service and its progress disappear.`, async () => {
      try {
        const { error } = await db.from('services').delete().eq('id', service.id);
        if (error) throw error;
        toast('Service deleted');
        await loadServices(state.clientId);
        navigate('services');
      } catch (error) {
        toast(error.message, 'error');
      }
    }, true);
    return;
  }
  if (action === 'mark-paid') { markPaid(actionEl.dataset.id); return; }
  if (action === 'resume-service') { resumeService(actionEl.dataset.id); return; }
  if (action === 'add-post') { openPostModal(); return; }
  if (action === 'edit-post') { const post = state.calendar.posts.find((item) => item.id === actionEl.dataset.id); if (post) openPostModal(post); return; }
  if (action === 'delete-post') {
    const post = state.calendar.posts.find((item) => item.id === actionEl.dataset.id);
    if (!post) return;
    askConfirm('Delete calendar post?', `Delete day ${post.day} — "${post.title}"? This cannot be undone.`, async () => {
      try {
        closeModal();
        await deleteCalendarPost(post.id);
        toast('Calendar post deleted');
      } catch (error) {
        toast(error.message, 'error');
      }
    }, true);
    return;
  }
  if (action === 'publish-month') { publishMonth(); return; }
  if (action === 'close-query') { markQuery(actionEl.dataset.id); return; }
  if (action === 'referral-status') { setReferralStatus(actionEl.dataset.id, actionEl.dataset.status); return; }
  if (action === 'delete-file') { deleteFile(actionEl.dataset.id); return; }
}

async function saveLeadForm(form, id) {
  const services = checkedServices(form);
  const tier = form.querySelector('[name="quote_tier"]').value;
  const quote = quoteFor(services, tier, quotePricing());
  const budgetInput = Number(form.querySelector('[name="budget"]').value || 0);
  const payload = {
    company: form.querySelector('[name="company"]').value.trim(),
    contact_name: form.querySelector('[name="contact_name"]').value.trim() || null,
    phone: form.querySelector('[name="phone"]').value.trim() || null,
    email: form.querySelector('[name="email"]').value.trim() || null,
    services,
    source: form.querySelector('[name="source"]').value,
    status: form.querySelector('[name="status"]').value,
    follow_up: form.querySelector('[name="follow_up"]').value || null,
    quote_tier: tier,
    budget: budgetInput || quote.total,
    notes: form.querySelector('[name="notes"]').value.trim() || null,
  };
  try {
    if (id) await updateLead(id, payload);
    else await createLead(payload);
    closeModal();
    toast(id ? 'Lead saved' : 'Lead added');
    await loadLeads();
    navigate('leads');
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function saveProjectForm(form, id) {
  const services = checkedServices(form);
  const tier = form.querySelector('[name="quote_tier"]').value;
  const quote = quoteFor(services, tier, quotePricing());
  const budgetInput = Number(form.querySelector('[name="budget"]').value || 0);
  const payload = {
    client_id: form.querySelector('[name="client_id"]').value,
    service_id: form.querySelector('[name="service_id"]')?.value || null,
    name: form.querySelector('[name="name"]').value.trim(),
    services,
    quote_tier: tier,
    budget: budgetInput || quote.total,
    status: form.querySelector('[name="status"]').value,
    progress: Number(form.querySelector('[name="progress"]').value || 0),
    start_date: form.querySelector('[name="start_date"]').value || null,
    due_date: form.querySelector('[name="due_date"]').value || null,
    description: form.querySelector('[name="description"]').value.trim() || null,
  };
  try {
    if (id) await updateProject(id, payload);
    else await createProject(payload);
    closeModal();
    toast(id ? 'Project saved' : 'Project added');
    await loadProjects();
    navigate(state.view === 'client' ? 'client' : 'projects');
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function saveClientForm(form, id) {
  const payload = {
    full_name: form.querySelector('[name="full_name"]').value.trim(),
    business_name: form.querySelector('[name="business_name"]').value.trim(),
    phone: form.querySelector('[name="phone"]').value.trim() || null,
    address: form.querySelector('[name="address"]').value.trim() || null,
    city: form.querySelector('[name="city"]').value.trim() || null,
    state: form.querySelector('[name="state"]').value.trim() || null,
    gstin: form.querySelector('[name="gstin"]').value.trim() || null,
    notes: form.querySelector('[name="notes"]').value.trim() || null,
    services: checkedServices(form),
  };
  try {
    await updateClientRecord(id, payload);
    closeModal();
    toast('Client saved');
    navigate(state.view === 'client' ? 'client' : 'clients');
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function saveSocialForm(form, id) {
  const payload = {
    title: form.querySelector('[name="title"]').value.trim(),
    platform: form.querySelector('[name="platform"]').value,
    post_date: form.querySelector('[name="post_date"]').value || new Date().toISOString().slice(0, 10),
    status: form.querySelector('[name="status"]').value,
    notes: form.querySelector('[name="notes"]').value.trim() || null,
  };
  try {
    if (id) await updatePost(id, payload);
    else await createPost(payload);
    closeModal();
    toast(id ? 'Post saved' : 'Post added');
    await loadSocial();
    navigate('social');
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function saveContentForm(form, id) {
  const payload = {
    kind: form.querySelector('[name="kind"]').value,
    title: form.querySelector('[name="title"]').value.trim(),
    subtitle: form.querySelector('[name="subtitle"]').value.trim() || null,
    body: form.querySelector('[name="body"]').value.trim() || null,
    sort_order: Number(form.querySelector('[name="sort_order"]').value || 0),
    visible: form.querySelector('[name="visible"]').checked,
  };
  try {
    const response = id
      ? await db.from('site_content').update(payload).eq('id', id)
      : await db.from('site_content').insert(payload);
    if (response.error) throw response.error;
    closeModal();
    toast(id ? 'Content saved' : 'Content added');
    state.contentKind = payload.kind;
    await loadContent();
    navigate('content');
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function saveInvoiceForm(form, id) {
  const current = id ? state.invoices.find((invoice) => invoice.id === id) : null;
  const clientId = form.querySelector('[name="client_id"]').value;
  const items = [...form.querySelectorAll('[data-item-row]')].map((row) => ({
    description: row.querySelector('[name="item_description"]').value.trim(),
    qty: Number(row.querySelector('[name="item_qty"]').value || 0),
    rate: Number(row.querySelector('[name="item_rate"]').value || 0),
  })).filter((item) => item.description);

  const file = form.querySelector('[name="invoice_file"]')?.files?.[0];
  let storagePath = current?.storage_path || '';
  let fileName = current?.file_name || '';
  let legacyUrl = current?.cloudinary_url || '';
  if (file) {
    try {
      const uploaded = await uploadInvoiceFile(file, clientId);
      storagePath = uploaded.path;
      fileName = uploaded.name;
      legacyUrl = '';
    } catch (error) {
      toast(error.message, 'error');
      return;
    }
  }

  const amount = Number(form.querySelector('[name="amount"]')?.value || 0);
  if (!items.length && !storagePath && !legacyUrl && !amount) {
    toast('Add a line item, attach the invoice file, or enter the amount.', 'error');
    return;
  }

  const paymentStage = form.querySelector('[name="payment_stage"]').value;
  let status = form.querySelector('[name="status"]').value;
  if (paymentStage === 'full') status = 'paid';
  if (paymentStage !== 'full' && status === 'paid') status = 'sent';
  if (paymentStage !== 'unpaid' && status === 'draft') status = 'sent';
  const dueAmount = paymentStage === 'full' ? 0 : Number(form.querySelector('[name="due_amount"]')?.value || 0);

  const fileType = file
    ? file.type === 'application/pdf' ? 'pdf' : 'image'
    : current?.file_type || (/\.pdf$/i.test(fileName) ? 'pdf' : 'image');

  const payload = {
    client_id: clientId,
    project_id: form.querySelector('[name="project_id"]')?.value || null,
    invoice_number: form.querySelector('[name="invoice_number"]').value.trim(),
    invoice_date: form.querySelector('[name="invoice_date"]').value || new Date().toISOString().slice(0, 10),
    due_date: form.querySelector('[name="due_date"]').value || null,
    status,
    payment_stage: paymentStage,
    notes: form.querySelector('[name="notes"]').value.trim() || null,
    items,
    amount,
    due_amount: dueAmount,
    discount: 0,
    tax_rate: 0,
    storage_path: storagePath || null,
    file_name: fileName || null,
    cloudinary_url: legacyUrl || null,
    file_type: fileType,
  };
  try {
    const saved = id ? await updateInvoice(id, payload) : await createInvoice(payload);
    closeModal();
    toast(saved?.renewal
      ? `Invoice saved. ${saved.renewal.service.name} renewed to ${shortDate(saved.renewal.expiresAt)}.`
      : id ? 'Invoice saved' : 'Invoice created');
    await loadInvoices('');
    navigate('invoices');
  } catch (error) {
    toast(error.message, 'error');
  }
}

function saveSecurity(form) {
  localStorage.setItem('zs-admin-device', form.querySelector('[name="device"]').value.trim() || 'This device');
  localStorage.setItem('zs-admin-alerts', form.querySelector('[name="alerts"]').checked ? 'on' : 'off');
  toast('Device saved');
  renderShell();
}

function handleSubmit(event) {
  const form = event.target.closest('[data-admin-form]');
  if (!form) return;
  event.preventDefault();
  const type = form.dataset.adminForm;

  if (type === 'login') {
    const email = form.querySelector('[name="email"]').value.trim();
    const password = form.querySelector('[name="password"]').value;
    db.auth.signInWithPassword({ email, password }).then(({ data, error }) => {
      if (error) {
        recordFailedLogin();
        state.loginError = t('auth.loginError');
        renderLogin();
        return;
      }
      if (data.session) handleSession(data.session);
    });
    return;
  }
  if (type === 'create-client') { createClientFromForm(form); return; }
  if (type === 'save-client') { saveClientForm(form, form.dataset.id); return; }
  if (type === 'save-lead') { saveLeadForm(form, form.dataset.id); return; }
  if (type === 'save-caller-lead') { saveCallerLeadForm(form, form.dataset.id); return; }
  if (type === 'send-team-message') { sendTeamMessage(form); return; }
  if (type === 'save-project') { saveProjectForm(form, form.dataset.id); return; }
  if (type === 'save-social') { saveSocialForm(form, form.dataset.id); return; }
  if (type === 'save-content') { saveContentForm(form, form.dataset.id); return; }
  if (type === 'invoice') { saveInvoiceForm(form, form.dataset.id); return; }
  if (type === 'save-security') { saveSecurity(form); return; }
  if (type === 'restore-backup') {
    const file = form.querySelector('[name="backup_file"]').files?.[0];
    if (!file) { toast('Choose a backup file first.', 'error'); return; }
    askConfirm('Restore this backup?', 'Records in the file will be merged into the portal. Client logins are not changed.', async () => {
      try { await restoreBackup(file); } catch (error) { toast(error.message, 'error'); }
    });
    return;
  }
  if (type === 'save-service') { saveService(form, form.dataset.id); return; }
  if (type === 'add-service') { addService(form); return; }
  if (type === 'save-post') { savePost(form, form.dataset.id); return; }
  if (type === 'save-report') { saveReport(form); return; }
  if (type === 'send-chat') { sendAdminChat(form); return; }
  if (type === 'save-settings') { saveSettings(form); return; }
  if (type === 'upload-file') { uploadFile(form); return; }
  if (type === 'add-referral') {
    const payload = {
      client_id: form.querySelector('[name="client_id"]').value,
      business_name: form.querySelector('[name="business_name"]').value.trim(),
      contact_name: form.querySelector('[name="contact_name"]').value.trim() || null,
      deal_value: Number(form.querySelector('[name="deal_value"]').value || 0),
      status: form.querySelector('[name="status"]').value,
      notes: form.querySelector('[name="notes"]').value.trim() || null,
    };
    db.from('referral_events').insert(payload).then(({ error }) => {
      if (error) { toast(error.message, 'error'); return; }
      toast(t('admin.saved'));
      loadReferrals().then(() => renderShell());
    });
  }
}

async function handleSelect(event) {
  const callerStatus = event.target.closest('[data-caller-status]');
  if (callerStatus) {
    const lead = state.leads.find((item) => item.id === callerStatus.dataset.callerStatus);
    if (!lead || lead.status === callerStatus.value) return;
    callerStatus.disabled = true;
    try {
      await updateLead(lead.id, { status: callerStatus.value });
      toast('Lead updated');
    } catch (error) {
      toast(error.message, 'error');
    }
    renderShell();
    return;
  }
  const filter = event.target.closest('[data-admin-filter]');
  if (filter) {
    const [group, key] = filter.dataset.adminFilter.split('.');
    state.filters[group][key] = filter.value;
    renderShell();
    return;
  }
  const select = event.target.closest('[data-admin-select]');
  if (!select) return;
  const key = select.dataset.adminSelect;
  if (key === 'client') {
    state.clientId = select.value;
    navigate(select.dataset.view || state.view);
  } else if (key === 'month') {
    state.calendar.month = Number(select.value);
    navigate('calendar');
  } else if (key === 'year') {
    state.calendar.year = Number(select.value || new Date().getFullYear());
    navigate('calendar');
  }
}

function handleFilterInput(event) {
  const input = event.target.closest('input[type="search"][data-admin-filter]');
  if (!input) return;
  const [group, key] = input.dataset.adminFilter.split('.');
  const caret = input.selectionStart;
  state.filters[group][key] = input.value;
  renderShell();
  const next = document.querySelector(`[data-admin-filter="${group}.${key}"]`);
  if (next) {
    next.focus();
    if (typeof next.setSelectionRange === 'function') next.setSelectionRange(caret, caret);
  }
}

async function boot() {
  applyPreferences();
  if (!configured) {
    $app.innerHTML = `<div class="auth"><div class="auth-card"><h1>Admin is not connected.</h1><p class="lead">Set the Supabase configuration first.</p></div></div>`;
    return;
  }
  db.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') handleSession(null);
  });
  const { data } = await db.auth.getSession();
  if (data.session) await handleSession(data.session);
  else renderLogin();
}

document.addEventListener('click', handleClick);
document.addEventListener('submit', handleSubmit);
document.addEventListener('change', handleSelect);
document.addEventListener('input', handleFilterInput);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeModal();
});

boot();
