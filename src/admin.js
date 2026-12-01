import { t, setLanguage, getLanguage, list } from './i18n.js';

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
  settings: { whatsapp_number: '', manager_display: 'Manager', cloudinary_cloud_name: '', cloudinary_upload_preset: '', upi_id: '', upi_qr_url: '' },
  notifChannel: null,
  chatChannel: null,
  notificationPermission: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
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
    <button type="button" class="icon-btn" data-action="notifications" aria-label="${esc(t('admin.enableNotifications'))}" title="${esc(t('admin.enableNotifications'))}">${icon('bell')}</button>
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
  return [
    ['overview', 'chart', 'admin.dashboard'],
    ['clients', 'users', 'admin.clients'],
    ['services', 'list', 'admin.services'],
    ['calendar', 'calendar', 'admin.calendar'],
    ['invoices', 'invoice', 'admin.invoices'],
    ['chat', 'chat', 'admin.chat'],
    ['queries', 'mail', 'admin.queries'],
    ['feedback', 'star', 'admin.feedback'],
    ['referrals', 'gift', 'admin.referrals'],
    ['expiries', 'warning', 'admin.expiries'],
    ['files', 'files', 'nav.files'],
    ['settings', 'settings', 'admin.settings'],
  ];
}

function renderShell() {
  $app.innerHTML = `
    <div class="admin-shell">
      <aside class="admin-sidebar">
        <div class="admin-brand"><img src="/assets/logo-mark.png" alt="ZS Tech logo"><div><strong>ZS Tech</strong><small>Admin panel</small></div></div>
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
            <h1>${esc(t(`admin.${state.view === 'overview' ? 'dashboard' : state.view}`))}</h1>
            <p>${esc(state.profile?.full_name || 'ZS Tech')} · ${esc(t('admin.title'))}</p>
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
  switch (state.view) {
    case 'clients': return renderClients();
    case 'services': return renderServices();
    case 'calendar': return renderCalendarAdmin();
    case 'invoices': return renderInvoicesAdmin();
    case 'chat': return renderChatAdmin();
    case 'queries': return renderQueriesAdmin();
    case 'feedback': return renderFeedbackAdmin();
    case 'referrals': return renderReferralsAdmin();
    case 'expiries': return renderExpiriesAdmin();
    case 'files': return renderFilesAdmin();
    case 'settings': return renderSettingsAdmin();
    default: return renderOverview();
  }
}

function clientOptions(selected = state.clientId) {
  return `<option value="">${esc(t('admin.selectClient'))}</option>${state.clients.map((client) => `<option value="${esc(client.id)}" ${client.id === selected ? 'selected' : ''}>${esc(client.business_name || client.full_name || client.email)}</option>`).join('')}`;
}

function selectedClientName() {
  const client = state.clients.find((item) => item.id === state.clientId);
  return client?.business_name || client?.full_name || '';
}

function renderOverview() {
  const expiring = state.expiries.filter((service) => {
    const left = daysLeft(service.expires_at);
    return left !== null && left <= 30;
  }).slice(0, 8);
  const unread = state.chatThreads.filter((thread) => thread.unread > 0).slice(0, 6);
  return `
    <div class="admin-grid">
      <div class="admin-stat"><span>${esc(t('admin.newClients'))}</span><strong>${state.clients.length}</strong></div>
      <div class="admin-stat"><span>${esc(t('admin.activeServices'))}</span><strong>${state.services.filter((s) => s.status === 'active').length}</strong></div>
      <div class="admin-stat"><span>${esc(t('admin.dueInvoices'))}</span><strong>${state.invoices.filter((i) => i.status !== 'paid').length}</strong></div>
      <div class="admin-stat"><span>${esc(t('admin.unreadMessages'))}</span><strong>${state.chatThreads.reduce((sum, thread) => sum + thread.unread, 0)}</strong></div>
    </div>
    <section class="admin-section">
      <h2>${esc(t('admin.expiringSoon'))}</h2>
      ${expiring.length ? `<div class="admin-list">${expiring.map((service) => `<div class="admin-item"><div class="admin-item-main"><strong>${esc(service.name)}</strong><small>${esc(service.business_name || service.full_name || '')} · ${esc(t('admin.expires'))}: ${esc(shortDate(service.expires_at))} · ${daysLeft(service.expires_at)} ${esc(t('common.days'))}</small></div><span class="chip ${daysLeft(service.expires_at) < 0 ? 'chip-red' : 'chip-amber'}">${daysLeft(service.expires_at)}d</span></div>`).join('')}</div>` : `<div class="empty">${esc(t('admin.noExpiries'))}</div>`}
    </section>
    <section class="admin-section">
      <h2>${esc(t('admin.recentChat'))}</h2>
      ${unread.length ? `<div class="admin-list">${unread.map((thread) => `<button type="button" class="admin-item" data-action="open-thread" data-client="${esc(thread.client_id)}"><div class="admin-item-main"><strong>${esc(thread.business_name || thread.full_name)}</strong><small>${esc(thread.last_message || '')} · ${esc(dateTime(thread.last_at))}</small></div><span class="thread-unread">${thread.unread}</span></button>`).join('')}</div>` : `<div class="empty">${esc(t('admin.noMessages'))}</div>`}
    </section>
  `;
}

function renderClients() {
  return `
    <section class="admin-section" style="margin-top:0">
      <h2>${esc(t('admin.createClient'))}</h2>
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
        <div class="field"><label>${esc(t('admin.phone'))}</label><input name="phone" type="tel"></div>
        <button type="submit" class="btn btn-primary">${icon('plus')} ${esc(t('admin.create'))}</button>
      </form>
    </section>
    <section class="admin-section">
      <h2>${esc(t('admin.clientList'))}</h2>
      ${state.clients.length ? `<div class="admin-list">${state.clients.map((client) => `<div class="admin-item"><div class="admin-item-main"><strong>${esc(client.business_name || client.full_name)}</strong><small>${esc(client.full_name)} · ${esc(client.email)} · ${esc(client.referral_code || '')}</small></div><div class="admin-item-actions"><button type="button" class="btn btn-outline btn-sm" data-action="pick-client" data-client="${esc(client.id)}" data-view="services">${esc(t('admin.services'))}</button><button type="button" class="btn btn-ghost btn-sm" data-action="pick-client" data-client="${esc(client.id)}" data-view="invoices">${esc(t('admin.invoices'))}</button><button type="button" class="btn btn-ghost btn-sm" data-action="pick-client" data-client="${esc(client.id)}" data-view="calendar">${esc(t('admin.calendar'))}</button><button type="button" class="btn btn-ghost btn-sm" data-action="pick-client" data-client="${esc(client.id)}" data-view="chat">${esc(t('admin.chat'))}</button></div></div>`).join('')}</div>` : `<div class="empty">${esc(t('admin.noClients'))}</div>`}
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
        ${state.calendar.posts.length ? `<div class="admin-list">${state.calendar.posts.map((post) => `<div class="admin-item"><div class="admin-item-main"><strong>${esc(t('admin.dayLabel', { day: post.day }))} · ${esc(post.title)}</strong><small>${esc(post.status)}${post.client_comment ? ` · ${esc(post.client_comment)}` : ''}</small></div><div class="admin-item-actions"><button type="button" class="btn btn-outline btn-sm" data-action="edit-post" data-id="${esc(post.id)}">${esc(t('common.edit'))}</button></div></div>`).join('')}</div>` : `<div class="empty">${esc(t('calendar.noPosts'))}</div>`}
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

function renderInvoicesAdmin() {
  return `
    <div class="field" style="max-width:420px"><label>${esc(t('admin.selectClient'))}</label><select data-admin-select="client" data-view="invoices">${clientOptions()}</select></div>
    ${!state.clientId ? `<div class="empty" style="margin-top:16px">${esc(t('admin.selectClientFirst'))}</div>` : `
      <section class="admin-section">
        <h2>${esc(selectedClientName())}</h2>
        ${state.invoices.length ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>${esc(t('common.invoice'))}</th><th>${esc(t('common.date'))}</th><th>${esc(t('common.due'))}</th><th>${esc(t('common.amount'))}</th><th>${esc(t('common.status'))}</th><th>${esc(t('common.action'))}</th></tr></thead><tbody>${state.invoices.map((invoice) => `<tr><td>${esc(invoice.invoice_number)}<br><small>${invoice.cloudinary_url ? `<a class="textlink" href="${esc(invoice.cloudinary_url)}" target="_blank" rel="noopener noreferrer">${esc(t('common.file'))}</a>` : ''}</small></td><td>${esc(shortDate(invoice.invoice_date))}</td><td>${esc(shortDate(invoice.due_date))}</td><td>${esc(money(invoice.amount, invoice.currency))}</td><td>${invoice.status === 'paid' ? `<span class="chip chip-green">${esc(t('invoices.paid'))}</span>` : `<span class="chip chip-amber">${esc(t('invoices.due'))}</span>`}</td><td>${invoice.status !== 'paid' ? `<button type="button" class="btn btn-primary btn-sm" data-action="mark-paid" data-id="${esc(invoice.id)}">${esc(t('admin.markPaid'))}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${esc(t('admin.noInvoices'))}</div>`}
      </section>
      <section class="admin-section">
        <h2>${esc(t('admin.addInvoice'))}</h2>
        <form class="admin-form" data-admin-form="add-invoice">
          <div class="form-row">
            <div class="field"><label>${esc(t('admin.invoiceNumber'))}</label><input name="invoice_number" required></div>
            <div class="field"><label>${esc(t('admin.amount'))}</label><input name="amount" type="number" min="0" step="1" required></div>
          </div>
          <div class="form-row">
            <div class="field"><label>${esc(t('admin.invoiceDate'))}</label><input name="invoice_date" type="date" value="${new Date().toISOString().slice(0, 10)}"></div>
            <div class="field"><label>${esc(t('admin.dueDate'))}</label><input name="due_date" type="date"></div>
          </div>
          <div class="field"><label>${esc(t('admin.cloudinaryUrl'))}</label><input name="cloudinary_url" placeholder="https://res.cloudinary.com/..."></div>
          <div class="field"><label>${esc(t('admin.uploadInvoice'))}</label><input name="invoice_file" type="file" accept="image/*,.pdf"></div>
          <div class="field"><label>${esc(t('admin.notes'))}</label><textarea name="notes"></textarea></div>
          <button type="submit" class="btn btn-primary">${icon('plus')} ${esc(t('admin.addInvoice'))}</button>
        </form>
      </section>
    `}
  `;
}

function renderChatAdmin() {
  const selected = state.chatThreads.find((thread) => thread.client_id === state.chatClientId) || null;
  return `
    <div class="admin-chat">
      <div class="admin-thread-list">
        ${state.chatThreads.length ? state.chatThreads.map((thread) => `<button type="button" class="thread-item ${thread.client_id === state.chatClientId ? 'active' : ''}" data-action="open-thread" data-client="${esc(thread.client_id)}"><strong>${esc(thread.business_name || thread.full_name)} ${thread.unread ? `<span class="thread-unread">${thread.unread}</span>` : ''}</strong><small>${esc(thread.last_message || '')}</small></button>`).join('') : `<div class="empty">${esc(t('admin.noMessages'))}</div>`}
      </div>
      <div class="admin-chat-panel">
        ${selected ? `
          <div class="chat-head" style="padding:14px 16px"><h2>${esc(selected.business_name || selected.full_name)}</h2><p>${esc(selected.email || '')}</p></div>
          <div class="chat-messages" id="admin-chat-messages" style="max-height:460px">
            ${state.chatMessages.length ? state.chatMessages.map((message) => `<div class="msg ${message.sender_role === 'admin' ? 'client' : 'admin'}">${esc(message.body)}<small>${esc(message.sender_role === 'admin' ? t('chat.you') : (selected.business_name || selected.full_name))} · ${esc(dateTime(message.created_at))}</small></div>`).join('') : `<div class="empty">${esc(t('admin.noMessages'))}</div>`}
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
  return `
    <section class="admin-section" style="margin-top:0">
      <h2>${esc(t('admin.settingsTitle'))}</h2>
      <form class="admin-form" data-admin-form="save-settings">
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
  const [{ data: pub }, { data: priv }] = await Promise.all([
    db.from('public_settings').select('*').eq('id', 1).maybeSingle(),
    db.from('private_settings').select('*').eq('id', 1).maybeSingle(),
  ]);
  state.settings = {
    whatsapp_number: pub?.whatsapp_number || '',
    manager_display: pub?.manager_display || 'Manager',
    cloudinary_cloud_name: pub?.cloudinary_cloud_name || '',
    cloudinary_upload_preset: pub?.cloudinary_upload_preset || '',
    upi_id: priv?.upi_id || '',
    upi_qr_url: priv?.upi_qr_url || '',
  };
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

async function loadInvoices(clientId) {
  if (!clientId) { state.invoices = []; return; }
  const { data, error } = await db.from('invoices').select('*').eq('client_id', clientId).order('invoice_date', { ascending: false });
  if (error) throw error;
  state.invoices = data || [];
}

async function loadCalendar(clientId) {
  if (!clientId) { state.calendar = { ...state.calendar, monthRow: null, posts: [], report: null }; return; }
  const { month, year } = state.calendar;
  const { data: monthRow } = await db.from('calendar_months').select('*').eq('client_id', clientId).eq('month', month).eq('year', year).maybeSingle();
  state.calendar.monthRow = monthRow || null;
  if (monthRow) {
    const { data: posts } = await db.from('calendar_posts').select('*').eq('calendar_id', monthRow.id).order('day');
    state.calendar.posts = posts || [];
  } else {
    state.calendar.posts = [];
  }
  const { data: report } = await db.from('calendar_reports').select('*').eq('client_id', clientId).eq('month', month).eq('year', year).maybeSingle();
  state.calendar.report = report || null;
}

async function loadChatThreads() {
  const [threadsRes, messagesRes, clientsRes] = await Promise.all([
    db.from('chat_threads').select('*'),
    db.from('chat_messages').select('*').order('created_at', { ascending: false }),
    db.from('profiles').select('id, full_name, business_name, email').eq('role', 'client'),
  ]);
  if (threadsRes.error) throw threadsRes.error;
  if (messagesRes.error) throw messagesRes.error;
  const clients = new Map((clientsRes.data || []).map((client) => [client.id, client]));
  const messages = messagesRes.data || [];
  state.chatThreads = (threadsRes.data || []).map((thread) => {
    const client = clients.get(thread.client_id) || {};
    const threadMessages = messages.filter((message) => message.thread_id === thread.id);
    return {
      ...thread,
      ...client,
      last_message: threadMessages[0]?.body || '',
      last_at: threadMessages[0]?.created_at || thread.created_at,
      unread: threadMessages.filter((message) => message.sender_role === 'client' && !message.read_by_admin).length,
    };
  }).sort((a, b) => String(b.last_at).localeCompare(String(a.last_at)));
  if (!state.chatClientId && state.chatThreads.length) state.chatClientId = state.chatThreads[0].client_id;
}

async function loadChatMessages(clientId) {
  if (!clientId) { state.chatMessages = []; return; }
  const { data: thread } = await db.from('chat_threads').select('*').eq('client_id', clientId).maybeSingle();
  if (!thread) { state.chatMessages = []; return; }
  const { data, error } = await db.from('chat_messages').select('*').eq('thread_id', thread.id).order('created_at', { ascending: true });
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
  await Promise.all([loadClients(), loadSettings(), loadChatThreads(), loadExpiries(), loadServices(''), loadInvoices('')]);
}

async function loadView(view) {
  if (view === 'overview') {
    await loadOverview();
    const [servicesRes, invoicesRes] = await Promise.all([
      db.from('services').select('*').eq('status', 'active'),
      db.from('invoices').select('*').neq('status', 'paid'),
    ]);
    state.services = servicesRes.data || [];
    state.invoices = invoicesRes.data || [];
  } else if (view === 'clients') {
    await loadClients();
  } else if (view === 'services') {
    await loadClients();
    await loadServices(state.clientId);
  } else if (view === 'calendar') {
    await loadClients();
    await loadCalendar(state.clientId);
  } else if (view === 'invoices') {
    await loadClients();
    await loadInvoices(state.clientId);
    await loadSettings();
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

async function navigate(view) {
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
  if (view === 'chat') {
    const container = document.getElementById('admin-chat-messages');
    if (container) container.scrollTop = container.scrollHeight;
    subscribeAdminChat();
  }
}

async function handleSession(session) {
  if (!session) {
    state.session = null;
    state.profile = null;
    renderLogin();
    return;
  }
  state.session = session;
  const { data: profile, error } = await db.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (error || !profile || profile.role !== 'admin') {
    await db.auth.signOut();
    state.loginError = t('admin.wrongDoor');
    renderLogin();
    return;
  }
  state.profile = profile;
  applyPreferences();
  await loadSettings();
  renderShell();
  await navigate('overview');
  subscribeAdminNotifications();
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
          if (state.view === 'chat') {
            const list = document.querySelector('.admin-thread-list');
            if (list) {
              // Re-render the thread list only.
              list.outerHTML = renderChatAdmin().match(/<div class="admin-thread-list">[\s\S]*?<\/div>\s*<div class="admin-chat-panel">/)?.[0]?.replace(/\s*<div class="admin-chat-panel">$/, '') || list.outerHTML;
            }
          }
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
      if (state.notificationPermission === 'granted' && typeof Notification !== 'undefined') {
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

async function requestNotifications() {
  if (typeof Notification === 'undefined') {
    toast(t('admin.notificationsOff'), 'error');
    return;
  }
  const permission = await Notification.requestPermission();
  state.notificationPermission = permission;
  toast(permission === 'granted' ? t('admin.notificationsOn') : t('admin.notificationsOff'), permission === 'granted' ? '' : 'error');
}

async function createClient(form) {
  const payload = {
    email: form.querySelector('[name="email"]').value.trim(),
    password: form.querySelector('[name="password"]').value,
    full_name: form.querySelector('[name="full_name"]').value.trim(),
    business_name: form.querySelector('[name="business_name"]').value.trim(),
    phone: form.querySelector('[name="phone"]').value.trim(),
  };
  const { data, error } = await db.functions.invoke('admin-create-client', { body: payload });
  if (error) {
    toast(error.message || t('admin.createFailed'), 'error');
    return;
  }
  toast(t('admin.created'));
  await loadClients();
  navigate('clients');
}

async function uploadToCloudinary(file) {
  const { cloudinary_cloud_name: cloud, cloudinary_upload_preset: preset } = state.settings;
  if (!cloud || !preset) throw new Error(t('admin.uploadPreset'));
  const body = new FormData();
  body.append('file', file);
  body.append('upload_preset', preset);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/auto/upload`, { method: 'POST', body });
  const data = await response.json();
  if (!response.ok || !data.secure_url) throw new Error(data.error?.message || 'Upload failed');
  return data.secure_url;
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
  const { error } = await db.from('services').update(payload).eq('id', id);
  if (error) {
    toast(error.message, 'error');
    return;
  }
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

async function markPaid(id) {
  const { error } = await db.from('invoices').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('id', id);
  if (error) { toast(error.message, 'error'); return; }
  toast(t('admin.invoicePaid'));
  await loadInvoices(state.clientId);
  renderShell();
}

async function addInvoice(form) {
  const file = form.querySelector('[name="invoice_file"]')?.files?.[0];
  let url = form.querySelector('[name="cloudinary_url"]').value.trim();
  if (file) {
    try {
      url = await uploadToCloudinary(file);
    } catch (error) {
      toast(error.message, 'error');
      return;
    }
  }
  if (!url) { toast(t('common.required'), 'error'); return; }
  const payload = {
    client_id: state.clientId,
    invoice_number: form.querySelector('[name="invoice_number"]').value.trim(),
    amount: Number(form.querySelector('[name="amount"]').value || 0),
    invoice_date: form.querySelector('[name="invoice_date"]').value || new Date().toISOString().slice(0, 10),
    due_date: form.querySelector('[name="due_date"]').value || null,
    cloudinary_url: url,
    file_type: file?.type === 'application/pdf' || /\.pdf($|\?)/i.test(url) ? 'pdf' : 'image',
    notes: form.querySelector('[name="notes"]').value.trim() || null,
    status: 'due',
  };
  const { error } = await db.from('invoices').insert(payload);
  if (error) { toast(error.message, 'error'); return; }
  toast(t('admin.saved'));
  navigate('invoices');
}

async function resumeService(id) {
  const { error } = await db.from('services').update({ status: 'active' }).eq('id', id);
  if (error) { toast(error.message, 'error'); return; }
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
  const payload = {
    calendar_id: monthRow.id,
    client_id: state.clientId,
    day: Number(form.querySelector('[name="day"]').value || 1),
    title: form.querySelector('[name="title"]').value.trim(),
    caption: form.querySelector('[name="caption"]').value.trim() || null,
    image_url: form.querySelector('[name="image_url"]').value.trim() || null,
  };
  const error = id
    ? (await db.from('calendar_posts').update(payload).eq('id', id)).error
    : (await db.from('calendar_posts').insert(payload)).error;
  if (error) { toast(error.message, 'error'); return; }
  closeModal();
  toast(t('admin.saved'));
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
  const [pub, priv] = await Promise.all([
    db.from('public_settings').update(publicPayload).eq('id', 1),
    db.from('private_settings').update(privatePayload).eq('id', 1),
  ]);
  if (pub.error || priv.error) { toast((pub.error || priv.error).message, 'error'); return; }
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

function openPostModal(post = null) {
  const p = post || { day: 1, title: '', caption: '', image_url: '' };
  openModal(`
    <div class="modal-head"><div><h2>${post ? t('common.edit') : t('admin.addCalendar')}</h2></div><button type="button" class="modal-close" data-action="close-modal">${icon('close')}</button></div>
    <form class="admin-form" data-admin-form="save-post" data-id="${post ? esc(post.id) : ''}">
      <div class="form-row"><div class="field"><label>${esc(t('admin.day'))}</label><input name="day" type="number" min="1" max="31" value="${p.day}" required></div><div class="field"><label>${esc(t('admin.titleField'))}</label><input name="title" value="${esc(p.title || '')}" required></div></div>
      <div class="field"><label>${esc(t('admin.caption'))}</label><textarea name="caption">${esc(p.caption || '')}</textarea></div>
      <div class="field"><label>${esc(t('admin.imageUrl'))}</label><input name="image_url" value="${esc(p.image_url || '')}" placeholder="https://..."></div>
      <button type="submit" class="btn btn-primary">${esc(t('common.save'))}</button>
    </form>
  `);
}

function handleClick(event) {
  const actionEl = event.target.closest('[data-action]');
  if (!actionEl) return;
  event.preventDefault();
  const action = actionEl.dataset.action;

  if (action === 'nav') { navigate(actionEl.dataset.view); return; }
  if (action === 'logout') { db.auth.signOut(); return; }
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
  if (action === 'pick-client') { state.clientId = actionEl.dataset.client; navigate(actionEl.dataset.view); return; }
  if (action === 'open-thread') { state.chatClientId = actionEl.dataset.client; navigate('chat'); return; }
  if (action === 'mark-paid') { markPaid(actionEl.dataset.id); return; }
  if (action === 'resume-service') { resumeService(actionEl.dataset.id); return; }
  if (action === 'add-post') { openPostModal(); return; }
  if (action === 'edit-post') { const post = state.calendar.posts.find((item) => item.id === actionEl.dataset.id); if (post) openPostModal(post); return; }
  if (action === 'publish-month') { publishMonth(); return; }
  if (action === 'close-query') { markQuery(actionEl.dataset.id); return; }
  if (action === 'referral-status') { setReferralStatus(actionEl.dataset.id, actionEl.dataset.status); return; }
  if (action === 'delete-file') { deleteFile(actionEl.dataset.id); return; }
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
      if (error) { state.loginError = t('auth.loginError'); renderLogin(); return; }
      if (data.session) handleSession(data.session);
    });
    return;
  }
  if (type === 'create-client') { createClient(form); return; }
  if (type === 'save-service') { saveService(form, form.dataset.id); return; }
  if (type === 'add-service') { addService(form); return; }
  if (type === 'add-invoice') { addInvoice(form); return; }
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

function handleSelect(event) {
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
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeModal();
});

boot();
