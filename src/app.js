import { t, setLanguage, getLanguage, list } from './i18n.js';
import { initHelpBot, refreshHelpLanguage } from './help-bot.js';
import { TUTORIAL_VIDEOS } from './tutorial-videos.js?v=20261202h';

const config = window.PORTAL_CONFIG || {};
const configured = Boolean(config.configured && config.supabaseUrl && config.supabaseAnonKey && window.supabase);
const db = configured ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey) : null;

const STAGES = {
  website: ['Design', 'Development', 'Content', 'Launch'],
  mobile_app: ['Design', 'Build', 'Testing', 'Store Live'],
  social_media: ['Calendar', 'Your Approval', 'Posting', 'Monthly Report'],
  ai_automation: ['Requirement', 'Build', 'Testing', 'Live'],
  ecommerce: ['Store Setup', 'Products', 'Payment', 'Launch'],
  brand_design: ['Logo', 'Colours', 'Final Files'],
};

const FINAL_STAGES = ['Launch', 'Store Live', 'Monthly Report', 'Live', 'Final Files'];

const state = {
  session: null,
  profile: null,
  view: 'dashboard',
  params: {},
  loading: false,
  loginError: '',
  recovery: false,
  services: [],
  invoices: [],
  files: [],
  referralEvents: [],
  completedServices: [],
  feedback: [],
  calendar: {
    month: new Date().getMonth() + 1,
    year: new Date().getFullYear(),
    monthRow: null,
    posts: [],
    report: null,
  },
  chat: { threadId: null, messages: [], channel: null },
  settings: { whatsapp_number: '', manager_display: 'Manager', upi_qr_url: '', upi_id: '' },
  updatesChannel: null,
  chatChannel: null,
  helpReady: false,
  starDraft: {},
};

const $app = document.getElementById('app');
const overlay = document.createElement('div');
overlay.id = 'overlay-root';
document.body.appendChild(overlay);

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

const icon = (name, className = 'icon') =>
  `<svg class="${className}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

const money = (amount, currency = 'INR') => {
  const number = Number(amount || 0);
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: currency || 'INR',
      maximumFractionDigits: 0,
    }).format(number);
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
const parsePostVideo = (post) => {
  const noteVideo = (() => {
    const match = String(post?.admin_note || '').match(VIDEO_NOTE_RE);
    if (!match) return null;
    try {
      const data = JSON.parse(match[1]);
      return data?.url ? data : null;
    } catch {
      return null;
    }
  })();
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

const shortDate = (value) => {
  if (!value) return '';
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const dateTime = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};

const daysLeft = (dateValue) => {
  if (!dateValue) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const date = new Date(`${dateValue}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return Math.ceil((date - now) / 86400000);
};

const todayIso = () => new Date().toISOString().slice(0, 10);

const invoiceStatus = (invoice) => {
  if (invoice.status === 'paid') return { key: 'paid', label: t('invoices.paid'), className: 'chip-green' };
  if (invoice.due_date && invoice.due_date < todayIso()) {
    return { key: 'overdue', label: t('invoices.overdue'), className: 'chip-red' };
  }
  return { key: 'due', label: t('invoices.due'), className: 'chip-amber' };
};

const invoiceTotals = (invoice) => {
  const items = Array.isArray(invoice?.items) ? invoice.items : [];
  const subtotal = items.reduce((sum, item) => sum + (Number(item.qty) || 0) * (Number(item.rate) || 0), 0);
  const discountAmount = subtotal * ((Number(invoice?.discount) || 0) / 100);
  const taxable = subtotal - discountAmount;
  const taxAmount = taxable * ((invoice?.tax_rate == null ? 18 : Number(invoice.tax_rate)) / 100);
  return { subtotal, discountAmount, taxAmount, total: taxable + taxAmount };
};

const PAYMENT_LABELS = {
  unpaid: 'Not paid',
  half_advance: '50% paid - advance',
  half_final: '50% paid - final',
  full: '100% paid',
};

const paymentLabel = (invoice) => PAYMENT_LABELS[invoice?.payment_stage] || (invoice?.status === 'paid' ? '100% paid' : 'Not paid');

async function withInvoiceFiles(invoices) {
  await Promise.all((invoices || []).map(async (invoice) => {
    if (invoice.storage_path) {
      const { data } = await db.storage.from('invoices').createSignedUrl(invoice.storage_path, 3600);
      invoice.signed_url = data?.signedUrl || '';
    }
  }));
  return invoices;
}

async function downloadInvoiceFile(invoice) {
  const url = invoice?.signed_url || invoice?.cloudinary_url || '';
  if (!url) {
    toast(t('invoices.fileMissing'), 'error');
    return;
  }
  const filename = invoice.file_name || `${invoice.invoice_number || 'invoice'}`;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Download failed');
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
  } catch {
    window.open(url, '_blank', 'noopener');
    toast('Opened the invoice instead of downloading. Use your browser save option.');
  }
}

const stageNames = (type) => {
  const translated = list(`services.stages.${type}`);
  return Array.isArray(translated) && translated.length ? translated : STAGES[type] || STAGES.website;
};

const screenLabel = () => {
  const map = {
    dashboard: t('nav.dashboard'),
    invoices: t('nav.invoices'),
    invoice: t('nav.invoices'),
    calendar: t('nav.calendar'),
    chat: t('nav.chat'),
    files: t('nav.files'),
    referrals: t('nav.referrals'),
    feedback: t('nav.feedback'),
    more: t('nav.more'),
  };
  return map[state.view] || t('common.appName');
};

const whatsappNumber = () => (state.settings.whatsapp_number || '+919869706422').replace(/[^\d]/g, '');

function whatsappLink(message) {
  const text = message || `Tell the owner - ${screenLabel()} - ${state.profile?.business_name || ''}`;
  return `https://wa.me/${whatsappNumber()}?text=${encodeURIComponent(text)}`;
}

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

function openModal(html, options = {}) {
  overlay.innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  const backdrop = overlay.querySelector('.modal-backdrop');
  if (backdrop) {
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) closeModal();
    });
  }
  if (options.after) options.after();
}

function applyPreferences() {
  const theme = localStorage.getItem('zs-theme') || state.profile?.theme || 'dark';
  const lang = localStorage.getItem('zs-lang') || state.profile?.language || 'en';
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark';
  setLanguage(lang);
}

function themeToggleLabel() {
  return document.documentElement.dataset.theme === 'light' ? t('common.dark') : t('common.light');
}

function themeIcon() {
  return document.documentElement.dataset.theme === 'light' ? 'moon' : 'sun';
}

function langToggle() {
  const lang = getLanguage();
  return `
    <div class="lang-toggle" role="group" aria-label="${esc(t('common.language'))}">
      <button type="button" class="${lang === 'en' ? 'active' : ''}" data-action="lang" data-lang="en">EN</button>
      <button type="button" class="${lang === 'hi' ? 'active' : ''}" data-action="lang" data-lang="hi">HI</button>
    </div>
  `;
}

function topActions() {
  return `
    ${langToggle()}
    <button type="button" class="icon-btn" data-action="theme" aria-label="${esc(themeToggleLabel())}" title="${esc(themeToggleLabel())}">
      ${icon(themeIcon())}
    </button>
    <button type="button" class="icon-btn" data-action="help" aria-label="${esc(t('common.help'))}" title="${esc(t('common.help'))}">
      ${icon('help')}
    </button>
    <button type="button" class="icon-btn" data-action="logout" aria-label="${esc(t('common.logout'))}" title="${esc(t('common.logout'))}">
      ${icon('logout')}
    </button>
  `;
}

function floatingActions() {
  return `
    <div class="floating-actions">
      <button type="button" class="fab chat" data-action="nav" data-view="chat" aria-label="Chat with your manager" title="Chat with your manager">
        ${icon('telegram')}
      </button>
      <a class="fab whatsapp" href="${esc(whatsappLink())}" target="_blank" rel="noopener noreferrer" aria-label="${esc(t('common.whatsapp'))}" title="${esc(t('common.whatsapp'))}">
        ${icon('whatsapp')}
      </a>
      <button type="button" class="fab help" data-action="help" aria-label="${esc(t('common.help'))}" title="${esc(t('common.help'))}">
        <span class="fab-emoji" aria-hidden="true">🤖</span>
      </button>
    </div>
  `;
}

function bottomNav() {
  const items = [
    ['dashboard', 'home'],
    ['invoices', 'invoice'],
    ['calendar', 'calendar'],
    ['chat', 'chat'],
    ['more', 'menu'],
  ];
  return `
    <nav class="bottom-nav" aria-label="${esc(t('nav.more'))}">
      ${items
        .map(
          ([view, ico]) => `
          <button type="button" class="${state.view === view ? 'active' : ''}" data-action="nav" data-view="${view}">
            ${icon(ico)}
            <span>${esc(t(`nav.${view}`))}</span>
          </button>
        `
        )
        .join('')}
    </nav>
  `;
}

function desktopNav() {
  const items = [
    ['dashboard', 'home'],
    ['invoices', 'invoice'],
    ['calendar', 'calendar'],
    ['chat', 'chat'],
    ['files', 'files'],
    ['referrals', 'gift'],
    ['feedback', 'star'],
  ];
  return `
    <nav class="desktop-nav" aria-label="${esc(t('nav.more'))}">
      ${items
        .map(
          ([view, ico]) => `
          <button type="button" class="${state.view === view ? 'active' : ''}" data-action="nav" data-view="${view}">
            ${esc(t(`nav.${view}`))}
          </button>
        `
        )
        .join('')}
    </nav>
  `;
}

function authFooter() {
  return `
    <p class="auth-note">${esc(t('auth.noAccount'))}</p>
    <p class="auth-note">${esc(t('common.studio'))} · <a href="${esc(whatsappLink())}" target="_blank" rel="noopener noreferrer">${esc(t('common.whatsapp'))}</a></p>
  `;
}

function renderSetup() {
  $app.innerHTML = `
    <div class="auth">
      <div class="auth-card">
        <div class="auth-brand">
          <img src="/assets/logo-mark.png" alt="ZS Tech logo">
          <div><strong>ZS Tech</strong><small>Client portal</small></div>
        </div>
        <h1>Portal is almost ready.</h1>
        <p class="lead">The secure connection is being completed. Please contact ZS Tech if you need your login today.</p>
        <a class="btn btn-primary btn-block" style="margin-top:22px" href="mailto:zstech103@gmail.com">Email ZS Tech</a>
        <p class="auth-note">zstech103@gmail.com · +91 98697 06442</p>
      </div>
    </div>
  `;
}

function renderLogin() {
  const error = state.loginError
    ? `<div class="form-error">${esc(state.loginError)}</div>`
    : '';
  $app.innerHTML = `
    <div class="auth">
      <div class="auth-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:18px">
          <div class="auth-brand" style="margin:0">
            <img src="/assets/logo-mark.png" alt="ZS Tech logo">
            <div><strong>ZS Tech</strong><small>Client portal</small></div>
          </div>
          <div class="top-actions">${langToggle()}<button type="button" class="icon-btn" data-action="theme" aria-label="${esc(themeToggleLabel())}">${icon(themeIcon())}</button></div>
        </div>
        <h1>${esc(t('auth.welcome'))}</h1>
        <p class="lead">${esc(t('auth.loginLead'))}</p>
        <form data-form="login" novalidate>
          ${error}
          <div class="field">
            <label for="login-email">${esc(t('common.email'))}</label>
            <input id="login-email" name="email" type="email" autocomplete="email" placeholder="you@business.com" required>
          </div>
          <div class="field">
            <label for="login-password">${esc(t('common.password'))}</label>
            <div class="password-wrap">
              <input id="login-password" name="password" type="password" autocomplete="current-password" placeholder="Your password" required>
              <button type="button" class="password-toggle" data-action="toggle-password" data-target="login-password">${esc(t('common.show'))}</button>
            </div>
          </div>
          <div class="auth-row">
            <span></span>
            <button type="button" class="textlink" data-action="forgot">${esc(t('auth.forgot'))}</button>
          </div>
          <button type="submit" class="btn btn-primary btn-block">${esc(t('auth.signIn'))}</button>
        </form>
        ${authFooter()}
      </div>
    </div>
    ${floatingActions()}
  `;
  if (!state.helpReady) setupHelp();
}

function renderChangePassword() {
  const error = state.loginError
    ? `<div class="form-error">${esc(state.loginError)}</div>`
    : '';
  $app.innerHTML = `
    <div class="auth">
      <div class="auth-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:18px">
          <div class="auth-brand" style="margin:0">
            <img src="/assets/logo-mark.png" alt="ZS Tech logo">
            <div><strong>ZS Tech</strong><small>Client portal</small></div>
          </div>
          <div class="top-actions">${langToggle()}<button type="button" class="icon-btn" data-action="theme" aria-label="${esc(themeToggleLabel())}">${icon(themeIcon())}</button></div>
        </div>
        <h1>${esc(t('auth.lockedTitle'))}</h1>
        <p class="lead">${esc(t('auth.lockedLead'))}</p>
        <form data-form="change-password" novalidate>
          ${error}
          <div class="field">
            <label for="new-password">${esc(t('common.newPassword'))}</label>
            <div class="password-wrap">
              <input id="new-password" name="password" type="password" autocomplete="new-password" minlength="8" required>
              <button type="button" class="password-toggle" data-action="toggle-password" data-target="new-password">${esc(t('common.show'))}</button>
            </div>
          </div>
          <div class="field">
            <label for="confirm-password">${esc(t('common.confirmPassword'))}</label>
            <input id="confirm-password" name="confirm" type="password" autocomplete="new-password" minlength="8" required>
          </div>
          <p class="small dim">${esc(t('auth.passwordHelp'))}</p>
          <button type="submit" class="btn btn-primary btn-block">${esc(t('auth.savePassword'))}</button>
        </form>
        <button type="button" class="btn btn-ghost btn-block" style="margin-top:10px" data-action="logout">${esc(t('common.logout'))}</button>
        ${authFooter()}
      </div>
    </div>
    ${floatingActions()}
  `;
  if (!state.helpReady) setupHelp();
}

function renderShell() {
  const business = state.profile?.business_name || '';
  $app.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <div class="wrap topbar-inner">
          <a class="brand" href="#" data-action="nav" data-view="dashboard">
            <img src="/assets/logo-mark.png" alt="ZS Tech logo">
            <span>ZS Tech<small>Client portal</small></span>
          </a>
          ${desktopNav()}
          <div class="top-actions">${topActions()}</div>
        </div>
      </header>
      <main class="wrap page" id="view">
        ${renderView()}
      </main>
      ${bottomNav()}
      ${floatingActions()}
    </div>
  `;
  setupTutorialVideos();
}

function renderView() {
  if (state.loading) {
    return `<div class="empty">${esc(t('common.loading'))}</div>`;
  }
  switch (state.view) {
    case 'invoices':
      return renderInvoices();
    case 'invoice':
      return renderInvoiceDetail();
    case 'calendar':
      return renderCalendar();
    case 'chat':
      return renderChat();
    case 'files':
      return renderFiles();
    case 'referrals':
      return renderReferrals();
    case 'feedback':
      return renderFeedback();
    case 'more':
      return renderMore();
    default:
      return renderDashboard();
  }
}

function pageHead(title, lead, actions = '') {
  return `
    <div class="page-head">
      <div>
        <span class="eyebrow">${esc(t('common.appName'))}</span>
        <h1>${title}</h1>
        ${lead ? `<p>${lead}</p>` : ''}
      </div>
      ${actions}
    </div>
  `;
}

function renderTutorial() {
  return `
    <section class="tutorial-section" aria-labelledby="tutorial-title">
      <div class="tutorial-head">
        <div>
          <h2 id="tutorial-title">How to Use ZS Tech Portal</h2>
          <p>Watch these short videos to learn your portal in 2 minutes.</p>
        </div>
        <div class="tutorial-arrows" aria-hidden="false">
          <button type="button" class="icon-btn" data-tutorial-prev aria-label="Previous tutorial">${icon('chevron-left')}</button>
          <button type="button" class="icon-btn" data-tutorial-next aria-label="Next tutorial">${icon('chevron-right')}</button>
        </div>
      </div>
      <div class="tutorial-carousel" data-tutorial-carousel>
        ${TUTORIAL_VIDEOS.map((video, index) => {
          const hasRealVideo = !video.url.includes('YOUR_CLOUD_NAME');
          return `
          <article class="tutorial-card is-paused" data-tutorial-index="${index}">
            <div class="tutorial-media">
              <video ${hasRealVideo ? `src="${esc(video.url)}"` : ''} preload="metadata" muted playsinline data-tutorial-video aria-label="${esc(video.title)}"></video>
              <span class="tutorial-number">${index + 1}</span>
              <span class="tutorial-duration">${esc(video.duration)}</span>
              <button type="button" class="tutorial-mute is-muted" data-tutorial-mute aria-label="Unmute video" title="Unmute">${icon('volume-off')}</button>
              <button type="button" class="tutorial-play" data-tutorial-play aria-label="Play video" title="Play">${icon('play')}</button>
              <div class="tutorial-next-popup" data-tutorial-popup hidden>
                ${index < TUTORIAL_VIDEOS.length - 1
                  ? `<button type="button" class="btn btn-primary btn-sm" data-tutorial-next-video>Next Video →</button>`
                  : `<strong>Tutorial complete</strong><div class="tutorial-popup-actions"><button type="button" class="btn btn-primary btn-sm" data-tutorial-replay>${icon('refresh')} Replay</button><button type="button" class="btn btn-ghost btn-sm" data-tutorial-close>Close</button></div>`}
              </div>
              <div class="tutorial-controls">
                <button type="button" class="tutorial-small-play" data-tutorial-small-play aria-label="Play video">${icon('play')}</button>
                <span class="tutorial-time" data-tutorial-time>0:00 / ${esc(video.duration)}</span>
                <div class="tutorial-progress" aria-hidden="true"><span data-tutorial-progress></span></div>
              </div>
            </div>
            <div class="tutorial-copy">
              <h3>${esc(video.title)}</h3>
              <p>${esc(video.description)}</p>
            </div>
          </article>
        `;
        }).join('')}
      </div>
    </section>
  `;
}

function setupTutorialVideos() {
  const carousel = document.querySelector('[data-tutorial-carousel]');
  if (!carousel) return;
  const cards = [...carousel.querySelectorAll('[data-tutorial-index]')];
  const videos = cards.map((card) => card.querySelector('[data-tutorial-video]'));
  let ignoreScrollPauseUntil = 0;
  let suppressClickUntil = 0;
  let dragState = null;

  const formatTime = (seconds) => {
    const safe = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
    return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
  };

  const pauseOthers = (activeVideo) => {
    videos.forEach((video) => {
      if (video !== activeVideo && !video.paused) video.pause();
    });
  };

  const updateCardState = (index) => {
    const card = cards[index];
    const video = videos[index];
    if (!card || !video) return;
    const playing = !video.paused && !video.ended;
    card.classList.toggle('is-playing', playing);
    card.classList.toggle('is-paused', !playing);
    const playButton = card.querySelector('[data-tutorial-play]');
    const smallPlay = card.querySelector('[data-tutorial-small-play]');
    const playIcon = `<svg class="icon" aria-hidden="true"><use href="#i-${playing ? 'pause' : 'play'}"/></svg>`;
    if (playButton) {
      playButton.innerHTML = playIcon;
      playButton.setAttribute('aria-label', playing ? 'Pause video' : 'Play video');
    }
    if (smallPlay) {
      smallPlay.innerHTML = playIcon;
      smallPlay.setAttribute('aria-label', playing ? 'Pause video' : 'Play video');
    }
    const muteButton = card.querySelector('[data-tutorial-mute]');
    if (muteButton) {
      muteButton.classList.toggle('is-muted', video.muted);
      muteButton.classList.toggle('is-unmuted', !video.muted);
      muteButton.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-${video.muted ? 'volume-off' : 'volume'}"/></svg>`;
      muteButton.setAttribute('aria-label', video.muted ? 'Unmute video' : 'Mute video');
      muteButton.setAttribute('title', video.muted ? 'Unmute' : 'Mute');
    }
  };

  const showPopup = (index) => {
    const card = cards[index];
    if (!card) return;
    const popup = card.querySelector('[data-tutorial-popup]');
    if (!popup || !popup.hidden) return;
    popup.hidden = false;
    card.classList.add('popup-open');
  };

  const hidePopup = (index) => {
    const card = cards[index];
    if (!card) return;
    const popup = card.querySelector('[data-tutorial-popup]');
    if (popup) popup.hidden = true;
    card.classList.remove('popup-open');
  };

  const playVideo = (index) => {
    const video = videos[index];
    const card = cards[index];
    if (!video || !card) return;
    hidePopup(index);
    pauseOthers(video);
    video.muted = true;
    updateCardState(index);
    ignoreScrollPauseUntil = Date.now() + 900;
    card.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    const started = video.play();
    if (started?.catch) started.catch(() => updateCardState(index));
  };

  const togglePlay = (index) => {
    const video = videos[index];
    if (!video) return;
    if (video.paused || video.ended) {
      if (video.ended) video.currentTime = 0;
      hidePopup(index);
      pauseOthers(video);
      const started = video.play();
      if (started?.catch) started.catch(() => updateCardState(index));
    } else {
      video.pause();
    }
    updateCardState(index);
  };

  cards.forEach((card, index) => {
    const video = videos[index];
    if (!video) return;
    const muteButton = card.querySelector('[data-tutorial-mute]');
    const playButton = card.querySelector('[data-tutorial-play]');
    const smallPlay = card.querySelector('[data-tutorial-small-play]');
    const nextButton = card.querySelector('[data-tutorial-next-video]');
    const replayButton = card.querySelector('[data-tutorial-replay]');
    const closeButton = card.querySelector('[data-tutorial-close]');
    let popupShown = false;

    video.muted = true;
    updateCardState(index);

    muteButton?.addEventListener('click', (event) => {
      event.stopPropagation();
      video.muted = !video.muted;
      updateCardState(index);
    });
    playButton?.addEventListener('click', (event) => {
      event.stopPropagation();
      togglePlay(index);
    });
    smallPlay?.addEventListener('click', (event) => {
      event.stopPropagation();
      togglePlay(index);
    });
    video.addEventListener('click', () => {
      if (Date.now() < suppressClickUntil) return;
      togglePlay(index);
    });
    video.addEventListener('play', () => {
      pauseOthers(video);
      updateCardState(index);
    });
    video.addEventListener('pause', () => updateCardState(index));
    video.addEventListener('timeupdate', () => {
      const total = Number.isFinite(video.duration) ? video.duration : 30;
      const percent = total ? Math.min(100, (video.currentTime / total) * 100) : 0;
      const progress = card.querySelector('[data-tutorial-progress]');
      const time = card.querySelector('[data-tutorial-time]');
      if (progress) progress.style.width = `${percent}%`;
      if (time) time.textContent = `${formatTime(video.currentTime)} / ${formatTime(total)}`;
      if (!popupShown && total && video.currentTime >= Math.max(0, total - 3)) {
        popupShown = true;
        showPopup(index);
      }
    });
    video.addEventListener('ended', () => {
      popupShown = true;
      showPopup(index);
      updateCardState(index);
    });
    nextButton?.addEventListener('click', (event) => {
      event.stopPropagation();
      hidePopup(index);
      playVideo(index + 1);
    });
    replayButton?.addEventListener('click', (event) => {
      event.stopPropagation();
      hidePopup(index);
      video.currentTime = 0;
      popupShown = false;
      video.play().catch(() => {});
      updateCardState(index);
    });
    closeButton?.addEventListener('click', (event) => {
      event.stopPropagation();
      hidePopup(index);
    });
  });

  carousel.addEventListener('scroll', () => {
    if (Date.now() < ignoreScrollPauseUntil) return;
    videos.forEach((video) => {
      if (!video.paused) video.pause();
    });
  }, { passive: true });

  carousel.addEventListener('wheel', (event) => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    event.preventDefault();
    carousel.scrollLeft += event.deltaY;
  }, { passive: false });

  carousel.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragState = { x: event.clientX, left: carousel.scrollLeft };
    carousel.classList.add('is-dragging');
  });
  carousel.addEventListener('pointermove', (event) => {
    if (!dragState) return;
    const delta = event.clientX - dragState.x;
    if (Math.abs(delta) > 4) suppressClickUntil = Date.now() + 250;
    carousel.scrollLeft = dragState.left - delta;
  });
  const endDrag = () => {
    dragState = null;
    carousel.classList.remove('is-dragging');
  };
  carousel.addEventListener('pointerup', endDrag);
  carousel.addEventListener('pointercancel', endDrag);
  carousel.addEventListener('pointerleave', endDrag);

  const scrollByCard = (direction) => {
    const card = carousel.querySelector('[data-tutorial-index]');
    const width = card ? card.getBoundingClientRect().width + 16 : 340;
    carousel.scrollBy({ left: direction * width, behavior: 'smooth' });
  };

  document.querySelector('[data-tutorial-prev]')?.addEventListener('click', () => scrollByCard(-1));
  document.querySelector('[data-tutorial-next]')?.addEventListener('click', () => scrollByCard(1));
}

function renderDashboard() {
  const services = state.services;
  const warnings = services
    .map((service) => expiryBanner(service))
    .filter(Boolean)
    .join('');
  const active = services.filter((service) => service.status === 'active');
  const nextService = active[0] || services[0];
  const nextStage = nextService ? nextStageFor(nextService) : null;
  const referral = state.profile?.referral_code || '';

  return `
    ${pageHead(
      esc(t('dashboard.hello', { name: state.profile?.full_name || '' })),
      `<span class="muted">${esc(state.profile?.business_name || '')}</span>`,
      `<a class="btn btn-outline btn-sm" href="${esc(whatsappLink())}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')} ${esc(t('common.whatsapp'))}</a>`
    )}
    ${warnings ? `<div class="expiry-stack">${warnings}</div>` : ''}
    ${renderTutorial()}
    <div class="grid-2" style="margin-bottom:18px">
      <div class="manager-card">
        <span class="manager-avatar">${icon('user')}</span>
        <div>
          <h2>${esc(state.settings.manager_display || t('dashboard.yourManager'))}</h2>
          <p>${esc(t('dashboard.managerLine'))}</p>
        </div>
        <a class="btn btn-primary btn-sm" href="${esc(whatsappLink())}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')} ${esc(t('common.whatsapp'))}</a>
      </div>
      <div class="referral-hero">
        <span class="eyebrow">${esc(t('nav.referrals'))}</span>
        <h2 style="font-size:22px;letter-spacing:-.03em">${esc(t('dashboard.referralCardTitle'))}</h2>
        <p class="small muted" style="margin-top:6px">${esc(t('dashboard.referralCardLine'))}</p>
        <p class="small dim" style="margin-top:4px">${esc(t('dashboard.referralCardExample'))}</p>
        ${referral ? `<div class="referral-code">${esc(referral)} <button type="button" class="textlink" data-action="copy" data-copy="${esc(referral)}">${icon('copy')}</button></div>` : ''}
        <button type="button" class="textlink" style="margin-top:12px" data-action="nav" data-view="referrals">${esc(t('dashboard.openReferrals'))} ${icon('arrow')}</button>
      </div>
    </div>

    <section aria-labelledby="projects-title" style="margin-bottom:18px">
      <div class="page-head" style="margin-bottom:12px">
        <div><h2 id="projects-title" style="font-size:24px;letter-spacing:-.03em">${esc(t('dashboard.projects'))}</h2><p>${esc(t('dashboard.projectsLead'))}</p></div>
      </div>
      ${services.length ? `<div class="grid-2">${services.map(renderServiceCard).join('')}</div>` : `<div class="empty">${esc(t('dashboard.noProjects'))}</div>`}
    </section>

    <div class="grid-2" style="margin-bottom:18px">
      <div class="what-next">
        <h2>${esc(t('dashboard.whatNext'))}</h2>
        <p>${esc(nextStage ? t('dashboard.whatNextLine', { stage: nextStage }) : t('dashboard.whatNextDone'))}</p>
      </div>
      <div class="card card-pad">
        <span class="eyebrow">${esc(t('dashboard.quickActions'))}</span>
        <div class="quick-grid" style="margin-top:12px">
          ${quickButton('invoice', t('dashboard.viewInvoices'), 'invoices')}
          ${quickButton('files', t('dashboard.viewFiles'), 'files')}
          ${quickButton('calendar', t('dashboard.viewCalendar'), 'calendar')}
          ${quickButton('chat', t('dashboard.viewChat'), 'chat')}
          ${quickButton('star', t('dashboard.viewFeedback'), 'feedback')}
          ${quickButton('gift', t('dashboard.viewReferrals'), 'referrals')}
        </div>
      </div>
    </div>
  `;
}

function quickButton(ico, label, view) {
  return `<button type="button" class="quick-card" data-action="nav" data-view="${view}">
    <span class="quick-icon">${icon(ico)}</span>
    <strong>${esc(label)}</strong>
  </button>`;
}

function nextStageFor(service) {
  const stages = stageNames(service.service_type);
  if (service.status === 'completed' || service.progress >= 100) return null;
  return stages[Math.min(Number(service.stage_index || 0) + 1, stages.length - 1)] || null;
}

function expiryBanner(service) {
  if (!service.expires_at && service.status !== 'stopped') return '';
  const left = service.expires_at ? daysLeft(service.expires_at) : null;
  const stopped = service.status === 'stopped' || (left !== null && left < 0);
  const isSocial = service.service_type === 'social_media';
  const isWebsite = service.service_type === 'website' || service.service_type === 'ecommerce';

  if (stopped) {
    const message = isSocial
      ? t('dashboard.serviceStoppedSocial')
      : isWebsite
        ? t('dashboard.serviceStoppedWebsite')
        : t('dashboard.serviceStoppedSocial');
    return `<div class="expiry-banner expiry-banner--stopped">${icon('warning')}<span><strong>${esc(service.name)}</strong> — ${esc(message)}</span><a class="btn btn-outline btn-sm" href="${esc(whatsappLink(`Renew ${service.name}`))}" target="_blank" rel="noopener noreferrer">${esc(t('dashboard.renew'))}</a></div>`;
  }

  if (left !== null && left <= 7) {
    const label = left === 0 ? t('dashboard.renewalToday') : t('dashboard.renewalSoon', { days: left });
    return `<div class="expiry-banner">${icon('clock')}<span><strong>${esc(service.name)}</strong> — ${esc(label)}</span><a class="btn btn-primary btn-sm" href="${esc(whatsappLink(`Renew ${service.name}`))}" target="_blank" rel="noopener noreferrer">${esc(t('dashboard.renew'))}</a></div>`;
  }

  return '';
}

function renderServiceCard(service) {
  const stages = stageNames(service.service_type);
  const current = Math.min(Number(service.stage_index || 0), stages.length - 1);
  const progress = Math.max(0, Math.min(100, Number(service.progress || 0)));
  const statusLabel = service.status === 'completed'
    ? t('dashboard.completed')
    : service.status === 'stopped'
      ? t('dashboard.stopped')
      : t('dashboard.active');
  const feedback = state.feedback.find((item) => item.service_id === service.id);
  const completed = service.status === 'completed' || progress >= 100;

  return `
    <article class="service-card">
      <div class="service-top">
        <div>
          <h3>${esc(service.name)}</h3>
          <p>${esc(t(`services.${service.service_type}`))} · ${esc(statusLabel)}</p>
        </div>
        <span class="chip ${service.status === 'completed' ? 'chip-green' : service.status === 'stopped' ? 'chip-red' : ''}">${esc(statusLabel)}</span>
      </div>
      <div class="progress">
        <div class="progress-meta"><span>${esc(t('dashboard.currentStage', { stage: stages[current] }))}</span><span>${esc(t('dashboard.progress', { percent: progress }))}</span></div>
        <div class="progress-bar"><div class="progress-fill" style="width:${progress}%"></div></div>
      </div>
      <div class="stage-list">
        ${stages
          .map((stage, index) => {
            const cls = index < current || completed ? 'done' : index === current ? 'current' : '';
            return `<span class="stage ${cls}">${index < current || completed ? icon('check') : ''}${esc(stage)}</span>`;
          })
          .join('')}
      </div>
      <div class="service-actions">
        <button type="button" class="btn btn-soft btn-sm" data-action="raise-query" data-service="${esc(service.id)}">${icon('chat')} ${esc(t('dashboard.raiseQuery'))}</button>
        ${completed && !feedback ? `<button type="button" class="btn btn-ghost btn-sm" data-action="nav" data-view="feedback">${icon('star')} ${esc(t('dashboard.viewFeedback'))}</button>` : ''}
        ${service.expires_at && daysLeft(service.expires_at) !== null && daysLeft(service.expires_at) <= 7 ? `<a class="btn btn-ghost btn-sm" href="${esc(whatsappLink(`Renew ${service.name}`))}" target="_blank" rel="noopener noreferrer">${icon('refresh')} ${esc(t('dashboard.renew'))}</a>` : ''}
      </div>
    </article>
  `;
}

function renderInvoices() {
  const listInvoices = state.invoices;
  const paid = listInvoices.filter((invoice) => invoice.status === 'paid');
  return `
    ${pageHead(esc(t('invoices.title')), esc(t('invoices.lead')))}
    ${listInvoices.length ? `<div class="invoice-list">${listInvoices.map(renderInvoiceRow).join('')}</div>` : `<div class="empty">${esc(t('invoices.noInvoices'))}</div>`}
    <section style="margin-top:28px">
      <h2 style="font-size:20px;letter-spacing:-.03em;margin-bottom:12px">${esc(t('invoices.paymentHistory'))}</h2>
      ${paid.length ? `<div class="invoice-list">${paid.map(renderInvoiceRow).join('')}</div>` : `<div class="empty">${esc(t('invoices.noHistory'))}</div>`}
    </section>
  `;
}

function renderInvoiceRow(invoice) {
  const status = invoiceStatus(invoice);
  return `
    <button type="button" class="invoice-row" data-action="open-invoice" data-id="${esc(invoice.id)}">
      <span class="invoice-main">
        <strong>${esc(invoice.invoice_number)}</strong>
        <small>${esc(t('invoices.issued', { date: shortDate(invoice.invoice_date) }))}${invoice.due_date ? ` · ${esc(t('invoices.dueDate', { date: shortDate(invoice.due_date) }))}` : ''}</small>
      </span>
      <span class="invoice-amount">${esc(money(invoice.amount, invoice.currency))}</span>
      <span class="chip ${status.className}">${esc(status.label)}</span>
      ${icon('arrow')}
    </button>
  `;
}

function renderInvoiceDetail() {
  const invoice = state.invoices.find((item) => item.id === state.params.id);
  if (!invoice) {
    return `${pageHead(esc(t('invoices.title')), '')}<div class="empty">${esc(t('invoices.noInvoices'))}</div>`;
  }
  const status = invoiceStatus(invoice);
  const fileUrl = invoice.signed_url || invoice.cloudinary_url || '';
  const isPdf = invoice.file_type === 'pdf' || /\.pdf($|\?)/i.test(fileUrl);
  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const totals = invoiceTotals(invoice);
  const lines = items.length
    ? `<div class="invoice-lines">
        <table class="invoice-lines-table"><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${items.map((item) => `<tr><td>${esc(item.description)}</td><td>${esc(String(item.qty))}</td><td>${esc(money(item.rate, invoice.currency))}</td><td>${esc(money((Number(item.qty) || 0) * (Number(item.rate) || 0), invoice.currency))}</td></tr>`).join('')}</tbody></table>
        <div class="invoice-lines-total">
          <span>Subtotal <b>${esc(money(totals.subtotal, invoice.currency))}</b></span>
          ${Number(invoice.discount) ? `<span>Discount ${esc(String(invoice.discount))}% <b>-${esc(money(totals.discountAmount, invoice.currency))}</b></span>` : ''}
          ${totals.taxAmount ? `<span>GST ${esc(String(invoice.tax_rate ?? 18))}% <b>${esc(money(totals.taxAmount, invoice.currency))}</b></span>` : ''}
          <span class="grand">Total <b>${esc(money(totals.total, invoice.currency))}</b></span>
        </div>
      </div>`
    : '';
  const file = fileUrl
    ? isPdf
      ? `<iframe src="${esc(fileUrl)}" title="${esc(t('invoices.viewFile'))}"></iframe>`
      : `<img src="${esc(fileUrl)}" alt="${esc(t('invoices.viewFile'))}">`
    : lines
      ? ''
      : `<div class="empty" style="border:0">${esc(t('invoices.fileMissing'))}</div>`;
  const qr = state.settings.upi_qr_url
    ? `<div class="qr-box"><img src="${esc(state.settings.upi_qr_url)}" alt="UPI QR code"></div>`
    : `<div class="empty">${esc(t('invoices.noQr'))}</div>`;
  const dueAmount = Number(invoice.due_amount) || 0;
  const upiId = state.settings.upi_id || '';
  const upiLink = upiId && dueAmount > 0
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent('ZS Tech')}&am=${encodeURIComponent(dueAmount)}&cu=INR&tn=${encodeURIComponent(`Invoice ${invoice.invoice_number}`)}`
    : '';

  return `
    <button type="button" class="textlink" style="margin-bottom:14px" data-action="back">${icon('arrow')} ${esc(t('common.back'))}</button>
    ${pageHead(
      esc(t('invoices.invoiceNumber', { number: invoice.invoice_number })),
      `<span class="muted">${esc(t('invoices.issued', { date: shortDate(invoice.invoice_date) }))}${invoice.due_date ? ` · ${esc(t('invoices.dueDate', { date: shortDate(invoice.due_date) }))}` : ''}</span>`,
      `<span class="chip ${status.className}">${esc(status.label)}</span>`
    )}
    <div class="invoice-detail">
      <div>
        ${lines}
        ${file ? `<div class="invoice-frame" style="margin-top:${lines ? '12px' : '0'}">${file}</div>` : ''}
        ${fileUrl ? `<button type="button" class="btn btn-outline" style="margin-top:12px" data-action="download-invoice" data-id="${esc(invoice.id)}">${icon('download')} ${esc(t('invoices.download'))}</button>` : ''}
      </div>
      <aside class="pay-card">
        <h3>${esc(t('invoices.payTitle'))}</h3>
        <p>${esc(t('invoices.payLead'))}</p>
        ${qr}
        ${upiId ? `<p class="small"><b>${esc(t('invoices.upiId', { id: upiId }))}</b></p>` : ''}
        <div class="pay-rules">
          <div class="pay-rule">${esc(t('invoices.ruleWebsite'))}</div>
          <div class="pay-rule">${esc(t('invoices.ruleSocial'))}</div>
        </div>
        <div class="invoice-amount" style="margin-top:14px">${esc(money(invoice.amount, invoice.currency))}</div>
        <p class="small muted" style="margin-top:6px">Invoice amount · Payment: <b>${esc(paymentLabel(invoice))}</b></p>
        ${dueAmount > 0 ? `<div class="due-card"><span>Amount due</span><strong>${esc(money(dueAmount, invoice.currency))}</strong>${upiLink ? `<a class="btn btn-primary" href="${esc(upiLink)}">${icon('money')} Pay ${esc(money(dueAmount, invoice.currency))} by UPI</a>` : `<p class="small muted">Ask your manager for the UPI ID.</p>`}</div>` : `<p class="small dim" style="margin-top:12px">${esc(t('invoices.noPaidButton'))}</p>`}
        ${invoice.notes ? `<p class="small muted" style="margin-top:8px">${esc(invoice.notes)}</p>` : ''}
      </aside>
    </div>
  `;
}

function renderCalendar() {
  const { month, year, posts, report } = state.calendar;
  const monthName = list('months')[month - 1] || '';
  const firstDay = new Date(year, month - 1, 1).getDay();
  const offset = (firstDay + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const byDay = new Map(posts.map((post) => [Number(post.day), post]));
  const cells = [];

  for (let i = 0; i < offset; i += 1) cells.push('<div class="calendar-cell empty-cell" aria-hidden="true"></div>');
  for (let day = 1; day <= daysInMonth; day += 1) {
    const post = byDay.get(day);
    cells.push(`
      <div class="calendar-cell ${post ? 'has-post' : ''}" ${post ? `data-action="open-post" data-id="${esc(post.id)}"` : ''}>
        <div class="calendar-day"><span>${day}</span>${post ? `<span class="calendar-status ${esc(post.status)}"></span>` : ''}</div>
        ${post
          ? `<div class="calendar-thumb">${post.image_url ? `<img src="${esc(post.image_url)}" alt="${esc(post.title)}" loading="lazy">` : ''}${parsePostVideo(post)?.url ? `<span class="calendar-video-badge">${icon('play')} Video</span>` : ''}</div><div class="calendar-title">${esc(post.title)}</div>`
          : ''}
      </div>
    `);
  }

  return `
    ${pageHead(esc(t('calendar.title')), esc(t('calendar.lead')))}
    <div class="calendar-head">
      <h2>${esc(monthName)} ${year}</h2>
      <div class="calendar-nav">
        <button type="button" class="icon-btn" data-action="calendar-prev" aria-label="${esc(t('calendar.previousMonth'))}" title="${esc(t('calendar.previousMonth'))}">${icon('arrow', 'icon flip')}</button>
        <button type="button" class="icon-btn" data-action="calendar-next" aria-label="${esc(t('calendar.nextMonth'))}" title="${esc(t('calendar.nextMonth'))}">${icon('arrow')}</button>
      </div>
    </div>
    <div class="calendar-grid" style="margin-bottom:10px">
      ${list('weekdays').map((day) => `<div class="mono dim" style="text-align:center;font-size:8px">${esc(day)}</div>`).join('')}
    </div>
    ${posts.length ? `<div class="calendar-grid">${cells.join('')}</div>` : `<div class="empty">${esc(t('calendar.noPosts'))}</div>`}
    <section style="margin-top:26px">
      <h2 style="font-size:20px;letter-spacing:-.03em;margin-bottom:10px">${esc(t('calendar.reportTitle'))}${state.calendar.report ? ` · ${esc(list('months')[state.calendar.report.month - 1])} ${state.calendar.report.year}` : ''}</h2>
      ${report ? `
        <div class="grid-3">
          <div class="stat-card"><span>${esc(t('calendar.reportPosts'))}</span><strong>${report.posts_count}</strong></div>
          <div class="stat-card"><span>${esc(t('calendar.reportLikes'))}</span><strong>${report.likes}</strong></div>
          <div class="stat-card"><span>${esc(t('calendar.reportViews'))}</span><strong>${report.views}</strong></div>
        </div>
        ${report.notes ? `<p class="small muted" style="margin-top:10px"><b>${esc(t('calendar.reportNotes'))}:</b> ${esc(report.notes)}</p>` : ''}
      ` : `<div class="empty">${esc(t('calendar.noReport'))}</div>`}
    </section>
  `;
}

function renderChat() {
  const messages = state.chat.messages;
  return `
    ${pageHead(esc(t('chat.title')), esc(t('chat.replyTime')))}
    <div class="chat-card">
      <div class="chat-head">
        <h2>${esc(state.settings.manager_display || t('common.managerWord'))}</h2>
        <p>${esc(t('chat.replyTime'))}</p>
      </div>
      <div class="chat-messages" id="chat-messages">
        ${messages.length
          ? messages.map((message) => `<div class="msg ${message.sender_role === 'client' ? 'client' : 'admin'}">${esc(message.body)}<small>${esc(message.sender_role === 'client' ? t('chat.you') : t('chat.manager'))} · ${esc(dateTime(message.created_at))}</small></div>`).join('')
          : `<div class="empty">${esc(t('chat.noMessages'))}</div>`}
      </div>
      <form class="chat-form" data-form="chat">
        <input name="body" type="text" placeholder="${esc(t('chat.placeholder'))}" aria-label="${esc(t('chat.placeholder'))}" autocomplete="off" maxlength="4000" required>
        <button type="submit" class="btn btn-primary" aria-label="${esc(t('chat.send'))}">${icon('send')}</button>
      </form>
    </div>
  `;
}

function renderFiles() {
  return `
    ${pageHead(esc(t('files.title')), esc(t('files.lead')))}
    ${state.files.length
      ? `<div class="admin-list">${state.files.map((file) => `
        <div class="file-row">
          <span class="file-icon">${icon('files')}</span>
          <span class="file-main"><strong>${esc(file.name)}</strong><small>${file.size_bytes ? (file.size_bytes < 1024 ? `${file.size_bytes} B` : `${Math.round(file.size_bytes / 1024)} KB`) : ''} · ${esc(dateTime(file.created_at))}</small></span>
          ${file.signed_url ? `<a class="btn btn-outline btn-sm" href="${esc(file.signed_url)}" target="_blank" rel="noopener noreferrer">${icon('download')} ${esc(t('files.download'))}</a>` : ''}
        </div>`).join('')}</div>`
      : `<div class="empty">${esc(t('files.noFiles'))}</div>`}
  `;
}

function renderReferrals() {
  const events = state.referralEvents;
  const joined = events.filter((event) => event.status === 'joined').length;
  const closed = events.filter((event) => event.status === 'closed' || event.status === 'paid').length;
  const earned = events.filter((event) => event.status === 'paid').reduce((sum, event) => sum + Number(event.commission || 0), 0);
  const pending = events.filter((event) => event.status === 'closed').reduce((sum, event) => sum + Number(event.commission || 0), 0);
  const code = state.profile?.referral_code || '';
  const link = `${location.origin}/?ref=${encodeURIComponent(code)}`;

  return `
    ${pageHead(esc(t('referrals.title')), esc(t('referrals.lead')))}
    <div class="referral-hero" style="margin-bottom:16px">
      <span class="eyebrow">${esc(t('referrals.yourCode'))}</span>
      <div class="referral-code">${esc(code)} <button type="button" class="textlink" data-action="copy" data-copy="${esc(code)}">${icon('copy')} ${esc(t('referrals.copyCode'))}</button></div>
      <p class="small muted" style="margin-top:10px">${esc(link)}</p>
      <button type="button" class="btn btn-outline btn-sm" style="margin-top:10px" data-action="copy" data-copy="${esc(link)}">${icon('link')} ${esc(t('referrals.copyLink'))}</button>
      <p class="small" style="margin-top:14px">${esc(t('referrals.example'))}</p>
      <p class="small dim" style="margin-top:4px">${esc(t('referrals.notDiscount'))}</p>
    </div>
    <div class="stat-grid" style="margin-bottom:18px">
      <div class="stat-card"><span>${esc(t('referrals.joined'))}</span><strong>${joined}</strong></div>
      <div class="stat-card"><span>${esc(t('referrals.closed'))}</span><strong>${closed}</strong></div>
      <div class="stat-card"><span>${esc(t('referrals.earned'))}</span><strong>${esc(money(earned))}</strong></div>
      <div class="stat-card"><span>${esc(t('referrals.pending'))}</span><strong>${esc(money(pending))}</strong></div>
    </div>
    <section>
      <h2 style="font-size:20px;letter-spacing:-.03em;margin-bottom:10px">${esc(t('referrals.howItWorks'))}</h2>
      <div class="grid-2" style="margin-bottom:18px">
        <div class="card card-pad small muted">${esc(t('referrals.step1'))}</div>
        <div class="card card-pad small muted">${esc(t('referrals.step2'))}</div>
        <div class="card card-pad small muted">${esc(t('referrals.step3'))}</div>
        <div class="card card-pad small muted">${esc(t('referrals.step4'))}</div>
      </div>
      ${events.length ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>${esc(t('referrals.business'))}</th><th>${esc(t('referrals.status'))}</th><th>${esc(t('referrals.dealValue'))}</th><th>${esc(t('referrals.commission'))}</th></tr></thead><tbody>${events.map((event) => `<tr><td>${esc(event.business_name)}</td><td>${esc(t(`referrals.status${event.status.charAt(0).toUpperCase()}${event.status.slice(1)}`))}</td><td>${esc(money(event.deal_value))}</td><td>${esc(money(event.commission))}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${esc(t('referrals.noReferrals'))}</div>`}
    </section>
  `;
}

function renderFeedback() {
  const completed = state.completedServices;
  const feedbackByService = new Map(state.feedback.map((item) => [item.service_id, item]));
  return `
    ${pageHead(esc(t('feedback.title')), esc(t('feedback.lead')))}
    ${completed.length
      ? `<div class="stack">${completed.map((service) => {
        const existing = feedbackByService.get(service.id);
        if (existing) {
          return `<div class="feedback-card"><h3>${esc(service.name)}</h3><p class="small muted" style="margin-top:4px">${esc(t('feedback.already'))}</p><div class="stars">${[1,2,3,4,5].map((n) => `<span class="star ${n <= existing.rating ? 'active' : ''}">★</span>`).join('')}</div>${existing.liked ? `<p class="small"><b>${esc(t('feedback.liked'))}:</b> ${esc(existing.liked)}</p>` : ''}${existing.improve ? `<p class="small"><b>${esc(t('feedback.improve'))}:</b> ${esc(existing.improve)}</p>` : ''}</div>`;
        }
        const draft = state.starDraft[service.id] || 0;
        return `<div class="feedback-card">
          <h3>${esc(service.name)}</h3>
          <p class="small muted" style="margin-top:4px">${esc(t('feedback.howWas'))}</p>
          <div class="stars" data-stars="${esc(service.id)}">
            ${[1,2,3,4,5].map((n) => `<button type="button" class="star ${n <= draft ? 'active' : ''}" data-action="star" data-service="${esc(service.id)}" data-rating="${n}" aria-label="${n}">★</button>`).join('')}
          </div>
          <form data-form="feedback" data-service="${esc(service.id)}" class="stack">
            <div class="field"><label>${esc(t('feedback.liked'))}</label><textarea name="liked" placeholder="${esc(t('feedback.liked'))}"></textarea></div>
            <div class="field"><label>${esc(t('feedback.improve'))}</label><textarea name="improve" placeholder="${esc(t('feedback.improve'))}"></textarea></div>
            <button type="submit" class="btn btn-primary" ${draft ? '' : 'disabled'}>${esc(t('feedback.submit'))}</button>
          </form>
        </div>`;
      }).join('')}</div>`
      : `<div class="empty">${esc(t('feedback.noServices'))}</div>`}
  `;
}

function renderMore() {
  return `
    ${pageHead(esc(t('nav.more')), '')}
    <div class="grid-2">
      ${quickButton('files', t('dashboard.viewFiles'), 'files')}
      ${quickButton('gift', t('dashboard.viewReferrals'), 'referrals')}
      ${quickButton('star', t('dashboard.viewFeedback'), 'feedback')}
      ${quickButton('help', t('help.title'), 'help')}
    </div>
    <button type="button" class="btn btn-outline btn-block" style="margin-top:18px" data-action="logout">${icon('logout')} ${esc(t('common.logout'))}</button>
  `;
}

function renderCurrentScreen() {
  if (!state.session) {
    renderLogin();
  } else if (state.profile?.must_change_password) {
    renderChangePassword();
  } else {
    renderShell();
  }
}

async function loadSettings() {
  if (!db) return;
  const { data: publicSettings } = await db.from('public_settings').select('*').eq('id', 1).maybeSingle();
  const { data: privateSettings } = await db.from('private_settings').select('*').eq('id', 1).maybeSingle();
  state.settings = {
    whatsapp_number: publicSettings?.whatsapp_number || '',
    manager_display: publicSettings?.manager_display || 'Manager',
    upi_qr_url: privateSettings?.upi_qr_url || '',
    upi_id: privateSettings?.upi_id || '',
    cloudinary_cloud_name: publicSettings?.cloudinary_cloud_name || '',
    cloudinary_upload_preset: publicSettings?.cloudinary_upload_preset || '',
  };
}

async function loadProfile() {
  if (!db || !state.session?.user) return null;
  const { data, error } = await db.from('profiles').select('*').eq('id', state.session.user.id).maybeSingle();
  if (error) throw error;
  state.profile = data;
  if (data) {
    localStorage.setItem('zs-theme', data.theme || 'dark');
    localStorage.setItem('zs-lang', data.language || 'en');
  }
  return data;
}

async function loadView(view) {
  if (!db) return;
  if (view === 'dashboard') {
    const uid = state.session.user.id;
    const [services, invoices, settings, referrals, feedback] = await Promise.all([
      db.from('services').select('*').eq('client_id', uid).order('created_at', { ascending: true }),
      db.from('invoices').select('*').eq('client_id', uid).order('invoice_date', { ascending: false }),
      loadSettings(),
      db.from('referral_events').select('*').eq('client_id', uid).order('created_at', { ascending: false }),
      db.from('feedback').select('*').eq('client_id', uid),
    ]);
    if (services.error) throw services.error;
    if (invoices.error) throw invoices.error;
    if (referrals.error) throw referrals.error;
    if (feedback.error) throw feedback.error;
    state.services = services.data || [];
    state.invoices = await withInvoiceFiles(invoices.data || []);
    state.referralEvents = referrals.data || [];
    state.feedback = feedback.data || [];
  } else if (view === 'invoices') {
    const uid = state.session.user.id;
    const { data, error } = await db.from('invoices').select('*').eq('client_id', uid).order('invoice_date', { ascending: false });
    if (error) throw error;
    state.invoices = await withInvoiceFiles(data || []);
    await loadSettings();
  } else if (view === 'invoice') {
    await loadSettings();
    if (!state.invoices.length) {
      const { data, error } = await db.from('invoices').select('*').eq('client_id', state.session.user.id).order('invoice_date', { ascending: false });
      if (error) throw error;
      state.invoices = await withInvoiceFiles(data || []);
    }
  } else if (view === 'calendar') {
    await loadCalendarData();
    await loadSettings();
  } else if (view === 'chat') {
    await loadChatData();
  } else if (view === 'files') {
    const { data, error } = await db.from('files').select('*').eq('client_id', state.session.user.id).order('created_at', { ascending: false });
    if (error) throw error;
    const files = data || [];
    state.files = await Promise.all(
      files.map(async (file) => {
        const { data: signed } = await db.storage.from('client-files').createSignedUrl(file.storage_path, 3600);
        return { ...file, signed_url: signed?.signedUrl || '' };
      })
    );
  } else if (view === 'referrals') {
    const { data, error } = await db.from('referral_events').select('*').eq('client_id', state.session.user.id).order('created_at', { ascending: false });
    if (error) throw error;
    state.referralEvents = data || [];
  } else if (view === 'feedback') {
    const [services, feedback] = await Promise.all([
      db.from('services').select('*').eq('client_id', state.session.user.id).eq('status', 'completed').order('completed_at', { ascending: false }),
      db.from('feedback').select('*').eq('client_id', state.session.user.id),
    ]);
    if (services.error) throw services.error;
    if (feedback.error) throw feedback.error;
    state.completedServices = services.data || [];
    state.feedback = feedback.data || [];
  } else if (view === 'more') {
    await loadSettings();
  }
}

async function loadCalendarData() {
  const uid = state.session.user.id;
  const { data: monthRow, error: monthError } = await db
    .from('calendar_months')
    .select('*')
    .eq('client_id', uid)
    .eq('month', state.calendar.month)
    .eq('year', state.calendar.year)
    .maybeSingle();
  if (monthError) throw monthError;
  state.calendar.monthRow = monthRow || null;
  if (monthRow) {
    const { data: posts, error } = await db.from('calendar_posts').select('*').eq('calendar_id', monthRow.id).order('day', { ascending: true });
    if (error) throw error;
    state.calendar.posts = posts || [];
    const postIds = state.calendar.posts.map((p) => p.id);
    if (postIds.length) {
      const { data: clientVideos, error: cvError } = await db
        .from('calendar_post_client_videos')
        .select('*')
        .in('post_id', postIds)
        .order('created_at', { ascending: true });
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
  const { data: report } = await db
    .from('calendar_reports')
    .select('*')
    .eq('client_id', uid)
    .eq('month', state.calendar.month)
    .eq('year', state.calendar.year)
    .maybeSingle();

  if (report) {
    state.calendar.report = report;
  } else {
    const previous = new Date(state.calendar.year, state.calendar.month - 2, 1);
    const { data: previousReport } = await db
      .from('calendar_reports')
      .select('*')
      .eq('client_id', uid)
      .eq('month', previous.getMonth() + 1)
      .eq('year', previous.getFullYear())
      .maybeSingle();
    state.calendar.report = previousReport || null;
  }
}

async function loadChatData() {
  const uid = state.session.user.id;
  let { data: thread, error } = await db.from('chat_threads').select('*').eq('client_id', uid).maybeSingle();
  if (error) throw error;
  if (!thread) {
    state.chat = { threadId: null, messages: [], channel: state.chat.channel };
    return;
  }
  const { data: messages, error: messagesError } = await db
    .from('chat_messages')
    .select('*')
    .eq('thread_id', thread.id)
    .order('created_at', { ascending: true });
  if (messagesError) throw messagesError;
  state.chat.threadId = thread.id;
  state.chat.messages = messages || [];
  await db.rpc('mark_thread_read', { p_as: 'client' });
  subscribeChat();
}

function subscribeChat() {
  if (!db || state.chat.channel || !state.session?.user) return;
  const uid = state.session.user.id;
  state.chat.channel = db
    .channel(`portal-chat-${uid}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `client_id=eq.${uid}` },
      (payload) => {
        if (state.view !== 'chat') {
          toast(t('chat.sent'));
          return;
        }
        const message = payload.new;
        if (state.chat.messages.some((item) => item.id === message.id)) return;
        state.chat.messages.push(message);
        updateChatMessages();
      }
    )
    .subscribe();
}

function updateChatMessages() {
  const container = document.getElementById('chat-messages');
  if (!container) return;
  container.innerHTML = state.chat.messages.length
    ? state.chat.messages
        .map(
          (message) =>
            `<div class="msg ${message.sender_role === 'client' ? 'client' : 'admin'}">${esc(message.body)}<small>${esc(message.sender_role === 'client' ? t('chat.you') : t('chat.manager'))} · ${esc(dateTime(message.created_at))}</small></div>`
        )
        .join('')
    : `<div class="empty">${esc(t('chat.noMessages'))}</div>`;
  container.scrollTop = container.scrollHeight;
}

function subscribeUpdates() {
  if (!db || state.updatesChannel || !state.session?.user) return;
  const uid = state.session.user.id;
  state.updatesChannel = db
    .channel(`portal-updates-${uid}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'services', filter: `client_id=eq.${uid}` }, () => {
      if (['dashboard', 'feedback'].includes(state.view)) navigate(state.view);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices', filter: `client_id=eq.${uid}` }, () => {
      if (['dashboard', 'invoices', 'invoice'].includes(state.view)) navigate(state.view, state.params);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'calendar_posts', filter: `client_id=eq.${uid}` }, () => {
      if (state.view === 'calendar') navigate('calendar');
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'calendar_months', filter: `client_id=eq.${uid}` }, () => {
      if (state.view === 'calendar') navigate('calendar');
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'calendar_reports', filter: `client_id=eq.${uid}` }, () => {
      if (state.view === 'calendar') navigate('calendar');
    })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${uid}` }, (payload) => {
      const forced = payload.new?.force_logout_at;
      const last = state.session?.user?.last_sign_in_at;
      if (forced && (!last || new Date(forced) > new Date(last))) {
        toast('Your session was closed by ZS Tech.', 'error');
        db.auth.signOut();
      }
    })
    .subscribe();
}

function setupHelp() {
  initHelpBot({
    onOpenChat: () => {
      if (state.session) navigate('chat');
      else toast(t('common.signInAgain'), 'error');
    },
  }).then(() => {
    state.helpReady = true;
  });
}

async function handleSession(session) {
  if (!session) {
    state.session = null;
    state.profile = null;
    state.loginError = '';
    state.recovery = false;
    closeModal();
    renderLogin();
    return;
  }

  state.session = session;
  try {
    const profile = await loadProfile();
    if (!profile) {
      await db.auth.signOut();
      state.loginError = t('auth.loginError');
      renderLogin();
      return;
    }
    if (profile.role === 'admin') {
      await db.auth.signOut();
      state.loginError = t('auth.adminWrongDoor');
      renderLogin();
      return;
    }
    const forcedAt = profile.force_logout_at ? new Date(profile.force_logout_at) : null;
    const lastSignIn = session.user.last_sign_in_at ? new Date(session.user.last_sign_in_at) : null;
    if (forcedAt && (!lastSignIn || forcedAt > lastSignIn)) {
      await db.auth.signOut();
      state.loginError = 'Your session was closed by ZS Tech. Please sign in again.';
      renderLogin();
      return;
    }
    await loadSettings();
    applyPreferences();
    if (profile.must_change_password) {
      renderChangePassword();
    } else {
      renderShell();
      subscribeUpdates();
      if (!state.helpReady) setupHelp();
      await navigate('dashboard');
    }
  } catch (error) {
    console.error(error);
    toast(t('common.somethingWrong'), 'error');
    renderLogin();
  }
}

async function navigate(view, params = {}) {
  if (!db || !state.session) return;
  if (state.chat.channel) {
    db.removeChannel(state.chat.channel);
    state.chat.channel = null;
  }
  state.view = view;
  state.params = params;
  state.loading = true;
  closeModal();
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
    const container = document.getElementById('chat-messages');
    if (container) container.scrollTop = container.scrollHeight;
  }
}

async function signIn(email, password) {
  state.loginError = '';
  const { data, error } = await db.auth.signInWithPassword({ email, password });
  if (error) {
    state.loginError = t('auth.loginError');
    renderLogin();
    return;
  }
  if (data.session) await handleSession(data.session);
}

async function changePassword(password, confirm) {
  if (password.length < 8) {
    state.loginError = t('auth.passwordShort');
    renderChangePassword();
    return;
  }
  if (password !== confirm) {
    state.loginError = t('auth.passwordMismatch');
    renderChangePassword();
    return;
  }
  const { error } = await db.auth.updateUser({ password });
  if (error) {
    state.loginError = error.message;
    renderChangePassword();
    return;
  }
  const { error: rpcError } = await db.rpc('complete_password_change');
  if (rpcError) {
    state.loginError = rpcError.message;
    renderChangePassword();
    return;
  }
  state.loginError = '';
  const profile = await loadProfile();
  state.profile = profile;
  toast(t('auth.passwordChanged'));
  renderShell();
  subscribeUpdates();
  await navigate('dashboard');
}

async function sendChat(body) {
  if (!state.chat.threadId || !body.trim()) return;
  const message = body.trim();
  const { error } = await db.from('chat_messages').insert({
    thread_id: state.chat.threadId,
    client_id: state.session.user.id,
    sender_id: state.session.user.id,
    sender_role: 'client',
    body: message,
  });
  if (error) {
    toast(t('chat.failed'), 'error');
    return;
  }
  toast(t('chat.sent'));
}

async function approvePost(postId, status, comment = '') {
  const { error } = await db.rpc('respond_to_calendar_post', {
    p_post_id: postId,
    p_status: status,
    p_comment: comment,
  });
  if (error) {
    toast(t('common.somethingWrong'), 'error');
    return;
  }
  closeModal();
  toast(status === 'approved' ? t('calendar.approvedNote') : t('calendar.changeNote'));
  await loadCalendarData();
  renderShell();
}

async function submitFeedback(form) {
  const serviceId = form.dataset.service;
  const rating = state.starDraft[serviceId] || 0;
  if (!rating) {
    toast(t('common.required'), 'error');
    return;
  }
  const liked = form.querySelector('[name="liked"]').value.trim();
  const improve = form.querySelector('[name="improve"]').value.trim();
  const { error } = await db.from('feedback').insert({
    client_id: state.session.user.id,
    service_id: serviceId,
    rating,
    liked: liked || null,
    improve: improve || null,
  });
  if (error) {
    toast(t('common.somethingWrong'), 'error');
    return;
  }
  toast(t('feedback.thanks'));
  await navigate('feedback');
}

async function raiseQuery(form) {
  const serviceId = form.dataset.service || null;
  const subject = form.querySelector('[name="subject"]').value.trim();
  const body = form.querySelector('[name="body"]').value.trim();
  if (!subject || !body) {
    toast(t('common.required'), 'error');
    return;
  }
  const { error } = await db.rpc('raise_query', {
    p_service_id: serviceId || null,
    p_subject: subject,
    p_body: body,
  });
  if (error) {
    toast(t('common.somethingWrong'), 'error');
    return;
  }
  closeModal();
  toast(t('query.sent'));
}

const parseClientVideo = (post) => (post?.client_video_url ? {
  url: post.client_video_url,
  public_id: post.client_video_public_id || null,
  original_name: post.client_video_original_name || null,
  bytes: post.client_video_bytes || null,
  duration: post.client_video_duration || null,
  uploaded_at: post.client_video_uploaded_at || null,
} : null);

let clientVideoUploading = false;

async function uploadClientPostVideos(postId, files) {
  const post = state.calendar.posts.find((item) => item.id === postId);
  if (!post || !files.length) return;
  if (clientVideoUploading) {
    toast('An upload is already in progress. Please wait for it to finish.', 'error');
    return;
  }
  const statusEl = document.getElementById('client-video-upload-status');
  const setStatus = (text) => { if (statusEl) statusEl.textContent = text; };
  const list = (state.calendar.clientVideos[postId] ||= []);
  const remaining = Math.max(0, 15 - list.length);
  if (remaining <= 0) {
    toast('Maximum 15 videos allowed for this post.', 'error');
    return;
  }
  const uniqueFiles = files.filter((file) => {
    const duplicate = list.some((video) => video.video_original_name === (file.name || null)
      && Number(video.video_bytes) === Number(file.size));
    if (duplicate) toast(`${file.name} is already uploaded for this post.`, 'error');
    return !duplicate;
  });
  const queue = uniqueFiles.slice(0, remaining);
  if (!queue.length) return;
  if (uniqueFiles.length > remaining) toast(`Only ${remaining} more video${remaining === 1 ? '' : 's'} can be uploaded (max 15).`, 'error');

  clientVideoUploading = true;
  const uploadButton = document.querySelector('[data-action="upload-post-video"]');
  if (uploadButton) uploadButton.disabled = true;
  let uploadedCount = 0;
  try {
    for (let i = 0; i < queue.length; i += 1) {
      const file = queue[i];
      const overall = `${list.length + 1}/15`;
      try {
        setStatus(`Uploading ${i + 1}/${queue.length}: ${file.name} (${fileSize(file.size)})… 0% (${overall}) · Keep this screen open`);
        const uploaded = await uploadVideoToCloudinary(file, (ratio) => {
          setStatus(`Uploading ${i + 1}/${queue.length}: ${file.name} (${fileSize(file.size)})… ${Math.round(ratio * 100)}% (${overall}) · Keep this screen open`);
        });
        setStatus(`Saving ${file.name}…`);
        const payload = {
          p_post_id: postId,
          p_video_url: uploaded.secure_url,
          p_video_public_id: uploaded.public_id || null,
          p_video_original_name: file.name || null,
          p_video_bytes: uploaded.bytes || file.size || null,
          p_video_duration: uploaded.duration || null,
        };
        const { error } = await db.rpc('client_upload_calendar_video', payload);
        if (error) {
          const msg = /function .* does not exist|schema cache|relation .* does not exist/i.test(error.message || '')
            ? 'Upload saved to Cloudinary, but the portal needs Supabase migration 0014_client_calendar_video_uploads.sql to finish saving it. Please ask ZS Tech to run it.'
            : error.message;
          throw new Error(msg);
        }
        list.push({
          id: `local-${Date.now()}-${i}`,
          post_id: postId,
          client_id: state.session.user.id,
          video_url: payload.p_video_url,
          video_public_id: payload.p_video_public_id,
          video_original_name: payload.p_video_original_name,
          video_bytes: payload.p_video_bytes,
          video_duration: payload.p_video_duration,
          created_at: new Date().toISOString(),
        });
        uploadedCount += 1;
      } catch (error) {
        console.error(error);
        const message = error.message || 'Video upload failed.';
        setStatus(`${message} Tap Upload video to try again.`);
        toast(message, 'error');
        break;
      }
    }
  } finally {
    clientVideoUploading = false;
    if (uploadButton?.isConnected) uploadButton.disabled = false;
  }

  if (uploadedCount) {
    toast(`${uploadedCount} video${uploadedCount === 1 ? '' : 's'} uploaded. ZS Tech can now access ${uploadedCount === 1 ? 'it' : 'them'}.`);
    const modalStillOpen = document.querySelector(`#post-decision[data-post-id="${postId}"]`);
    if (modalStillOpen) openPostModal(postId);
    renderCalendar();
  }
}

function openPostModal(postId) {
  const post = state.calendar.posts.find((item) => item.id === postId);
  if (!post) return;
  const video = parsePostVideo(post);
  const hasVideo = Boolean(video?.url);
  const clientVideos = state.calendar.clientVideos?.[post.id] || [];
  const clientVideoCount = clientVideos.length;
  const status = post.status === 'approved'
    ? `<span class="chip chip-green">${esc(t('calendar.approved'))}</span>`
    : post.status === 'change_requested'
      ? `<span class="chip chip-amber">${esc(t('calendar.changeRequested'))}</span>`
      : `<span class="chip">${esc(t('calendar.pending'))}</span>`;
  const actions = `<div class="field" style="margin-top:12px">
    <label>Your decision</label>
    <div class="post-decision-row">
      <select id="post-decision" data-post-id="${esc(post.id)}">
        <option value="approved" ${post.status === 'approved' ? 'selected' : ''}>${esc(t('calendar.approved'))}</option>
        <option value="unapproved" ${post.status !== 'approved' ? 'selected' : ''}>Unapproved</option>
      </select>
      <div style="display:flex;flex-direction:column;gap:8px;min-width:160px">
        <button type="button" class="btn btn-outline" data-action="upload-post-video" data-id="${esc(post.id)}" ${clientVideoCount >= 15 ? 'disabled' : ''}>${icon('upload')} ${esc('Upload video')}</button>
        <button type="button" class="btn btn-outline" data-action="view-post-video" data-id="${esc(post.id)}" ${hasVideo ? '' : `disabled title="${esc(t('calendar.videoNotDelivered'))}"`}>${icon('play')} ${esc(t('calendar.viewVideo'))}</button>
      </div>
    </div>
    <input type="file" id="client-video-input-${esc(post.id)}" accept="video/mp4,video/*" multiple hidden>
    <div id="client-video-upload-status" class="small muted" style="margin-top:8px">${clientVideoCount ? `${clientVideoCount}/15 video${clientVideoCount === 1 ? '' : 's'} uploaded for ZS Tech.` : 'Upload your videos here (up to 15). Keep this screen open until the upload finishes.'}</div>
    ${clientVideos.length ? `<div class="stack" style="margin-top:10px">${clientVideos.map((v, i) => `<div class="admin-item" style="padding:10px 12px"><div class="admin-item-main"><strong style="font-size:14px">${esc(v.video_original_name || `Video ${i + 1}`)}</strong><span>${esc(fileSize(v.video_bytes))}${v.created_at ? ` · ${esc(new Date(v.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}` : ''}</span></div></div>`).join('')}</div>` : ''}
    <small>${hasVideo ? esc(t('calendar.videoHint')) : `${esc(t('calendar.videoNotDelivered'))}.`} ${esc(t('calendar.decisionAnytime'))}</small>
  </div>`;
  openModal(`
    <div class="modal-head">
      <div><h2>${esc(post.title)}</h2><p>${esc(t('calendar.postTitle', { day: post.day }))}</p></div>
      <div style="display:flex;align-items:center;gap:8px">
        <button type="button" class="btn btn-outline btn-sm" data-action="edit-post-title" data-id="${esc(post.id)}">${icon('edit')} Edit title</button>
        <button type="button" class="modal-close" data-action="close-modal" aria-label="${esc(t('common.close'))}">${icon('close')}</button>
      </div>
    </div>
    <form id="post-title-edit" class="stack" data-form="save-post-title" data-id="${esc(post.id)}" hidden style="margin-bottom:14px">
      <div class="field">
        <label>${esc(t('admin.titleField'))}</label>
        <input name="title" type="text" value="${esc(post.title || '')}" maxlength="120" required>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="submit" class="btn btn-primary btn-sm">${esc(t('common.save'))}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="cancel-post-title">${esc(t('common.cancel'))}</button>
      </div>
    </form>
    <div class="post-detail">
      ${post.image_url ? `<img src="${esc(post.image_url)}" alt="${esc(post.title)}">` : ''}
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">${status}${hasVideo ? `<span class="chip chip-green">${icon('play')} ${esc(t('calendar.videoReady'))}</span>` : ''}</div>
      ${post.caption ? `<p class="small muted">${esc(post.caption)}</p>` : ''}
      ${actions}
    </div>
  `);
  document.getElementById('post-decision')?.addEventListener('change', (event) => {
    const decision = event.target.value;
    approvePost(post.id, decision === 'approved' ? 'approved' : 'change_requested', decision === 'approved' ? '' : 'Client marked this post as unapproved.');
  });
}

function uploadCloudinaryChunk({ endpoint, preset, blob, start, end, total, uploadId, onProgress }) {
  return new Promise((resolve, reject) => {
    const body = new FormData();
    body.append('file', blob);
    body.append('upload_preset', preset);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint);
    xhr.timeout = 10 * 60 * 1000;
    if (uploadId) {
      xhr.setRequestHeader('X-Unique-Upload-Id', uploadId);
      xhr.setRequestHeader('Content-Range', `bytes ${start}-${end - 1}/${total}`);
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') onProgress(event.loaded);
    };
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection and try again.'));
    xhr.ontimeout = () => reject(new Error('Upload timed out. Please check your connection and try again.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch { /* non-JSON response */ }
      if (xhr.status >= 200 && xhr.status < 300 && (data.secure_url || data.done === false)) {
        resolve(data);
      } else {
        reject(new Error(data?.error?.message || `Upload failed (${xhr.status}).`));
      }
    };
    xhr.send(body);
  });
}

function uploadVideoToCloudinary(file, onProgress) {
  const { cloudinary_cloud_name: cloud, cloudinary_upload_preset: preset } = state.settings;
  if (!cloud || !preset) return Promise.reject(new Error('Upload is not configured yet. Please contact ZS Tech.'));
  if (!file || !file.size) return Promise.reject(new Error('This file is empty. Please choose a different video.'));
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/video/upload`;
  const chunkSize = 6 * 1024 * 1024;
  const total = file.size;

  if (total <= chunkSize) {
    return uploadCloudinaryChunk({ endpoint, preset, blob: file, start: 0, end: total, total, uploadId: null, onProgress });
  }

  const uploadId = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `zs-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  return (async () => {
    let offset = 0;
    let final = null;
    while (offset < total) {
      const end = Math.min(offset + chunkSize, total);
      let attempt = 0;
      while (true) {
        try {
          const result = await uploadCloudinaryChunk({
            endpoint,
            preset,
            blob: file.slice(offset, end),
            start: offset,
            end,
            total,
            uploadId,
            onProgress: (loaded) => {
              if (typeof onProgress === 'function') onProgress(Math.min(total, offset + loaded) / total);
            },
          });
          if (result?.done === false) break;
          final = result;
          break;
        } catch (error) {
          attempt += 1;
          if (attempt >= 3) throw error;
          await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
        }
      }
      offset = end;
      if (typeof onProgress === 'function') onProgress(offset / total);
      if (final) return final;
    }
    throw new Error('Video upload did not finish. Please try again.');
  })();
}

function postVideoFilename(post) {
  const video = parsePostVideo(post);
  const original = String(video?.original_name || '').trim();
  if (original) return original.replace(/[\\/:*?"<>|]/g, '_');
  const safeTitle = String(post?.title || 'calendar-video')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'video';
  const extension = String(video?.url || '').split('?')[0].split('.').pop() || 'mp4';
  return `ZS-Tech-${safeTitle}.${extension}`;
}

function cloudinaryDownloadUrl(url, filename) {
  if (!url || !url.includes('/upload/')) return url;
  const base = String(filename || 'video')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_') || 'video';
  return url.replace('/upload/', `/upload/fl_attachment:${encodeURIComponent(base)}/`);
}

async function downloadPostVideo(post) {
  const video = parsePostVideo(post);
  if (!video?.url) {
    toast(t('calendar.videoNotDelivered'), 'error');
    return;
  }
  const filename = postVideoFilename(post);
  const link = document.createElement('a');
  link.href = cloudinaryDownloadUrl(video.url, filename);
  link.download = filename;
  link.target = '_blank';
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  toast('Download started');
}

async function copyPostCaption(post) {
  const text = parsePostVideo(post)?.instagram_caption || '';
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  toast(t('calendar.captionCopied'));
}

async function savePostTitle(form) {
  const postId = form?.dataset?.id;
  const post = state.calendar.posts.find((item) => item.id === postId);
  if (!post) return;
  const submit = form.querySelector('button[type="submit"]');
  const title = form.querySelector('[name="title"]')?.value?.trim() || '';
  if (!title) {
    toast('Title is required', 'error');
    return;
  }
  if (submit) {
    submit.disabled = true;
    submit.textContent = t('common.loading');
  }
  const instagramCaption = parsePostVideo(post)?.instagram_caption || post.instagram_caption || null;
  const { error } = await db.rpc('client_update_calendar_post', {
    p_post_id: postId,
    p_title: title,
    p_instagram_caption: instagramCaption,
  });
  if (error) {
    if (submit) {
      submit.disabled = false;
      submit.textContent = t('common.save');
    }
    const msg = /function .* does not exist|schema cache/i.test(error.message || '')
      ? 'Please run Supabase migration 0011_client_calendar_post_edit.sql, then try again.'
      : error.message;
    toast(msg, 'error');
    return;
  }
  post.title = title;
  toast(t('admin.saved'));
  openPostModal(postId);
  renderCalendar();
}

async function savePostVideoMeta(form) {
  const postId = form?.dataset?.id;
  const post = state.calendar.posts.find((item) => item.id === postId);
  if (!post) return;
  const submit = form.querySelector('button[type="submit"]');
  const title = form.querySelector('[name="title"]')?.value?.trim() || '';
  const instagramCaption = form.querySelector('[name="instagram_caption"]')?.value?.trim() || '';
  if (!title) {
    toast('Title is required', 'error');
    return;
  }
  if (submit) {
    submit.disabled = true;
    submit.textContent = t('common.loading');
  }
  const { error } = await db.rpc('client_update_calendar_post', {
    p_post_id: postId,
    p_title: title,
    p_instagram_caption: instagramCaption || null,
  });
  if (error) {
    if (submit) {
      submit.disabled = false;
      submit.textContent = t('common.save');
    }
    const msg = /function .* does not exist|schema cache/i.test(error.message || '')
      ? 'Please run Supabase migration 0011_client_calendar_post_edit.sql, then try again.'
      : error.message;
    toast(msg, 'error');
    return;
  }
  post.title = title;
  post.instagram_caption = instagramCaption || null;
  const match = String(post.admin_note || '').match(VIDEO_NOTE_RE);
  if (match) {
    try {
      const video = JSON.parse(match[1]);
      video.instagram_caption = instagramCaption || '';
      const clean = String(post.admin_note || '').replace(VIDEO_NOTE_RE, '').trim();
      post.admin_note = `${clean ? `${clean}\n\n` : ''}[ZS-VIDEO]${JSON.stringify(video)}[/ZS-VIDEO]`;
    } catch { /* keep existing note */ }
  }
  toast(t('admin.saved'));
  openVideoModal(post);
  renderCalendar();
}

function openVideoModal(post) {
  const video = parsePostVideo(post);
  if (!video?.url) {
    toast(t('calendar.videoNotDelivered'), 'error');
    return;
  }
  const meta = [video.original_name, fileSize(video.bytes)].filter(Boolean).join(' · ');
  const caption = video.instagram_caption || '';
  openModal(`
    <div class="modal-head">
      <div><h2>${esc(t('calendar.deliveredVideo'))}</h2><p>${esc(post.title)} · ${esc(t('calendar.postTitle', { day: post.day }))}</p></div>
      <button type="button" class="modal-close" data-action="close-modal" aria-label="${esc(t('common.close'))}">${icon('close')}</button>
    </div>
    <div class="video-viewer">
      <video src="${esc(video.url)}" controls playsinline preload="metadata"></video>
      <div class="video-meta">
        <span class="chip chip-green">${esc(t('calendar.originalQuality'))}</span>
        ${meta ? `<span class="small muted">${esc(meta)}</span>` : ''}
      </div>
      <button type="button" class="btn btn-primary" data-action="download-post-video" data-id="${esc(post.id)}">${icon('download')} ${esc(t('calendar.downloadVideo'))}</button>
    </div>
    <div class="instagram-caption" id="video-caption-block">
      <div class="section-head" style="margin-bottom:8px">
        <h3>${esc(t('calendar.instagramCaption'))}</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${caption ? `<button type="button" class="btn btn-outline btn-sm" data-action="copy-post-caption" data-id="${esc(post.id)}">${icon('copy')} ${esc(t('calendar.copyCaption'))}</button>` : ''}
          <button type="button" class="btn btn-outline btn-sm" data-action="edit-post-video-meta" data-id="${esc(post.id)}">${icon('edit')} ${esc(t('common.edit'))}</button>
        </div>
      </div>
      <div id="video-caption-view">
        <pre>${esc(caption || 'Instagram caption will appear here once your manager adds it.')}</pre>
      </div>
      <form id="video-caption-edit" class="stack" data-form="save-post-video-meta" data-id="${esc(post.id)}" hidden style="margin-top:8px">
        <div class="field">
          <label>${esc(t('admin.titleField'))}</label>
          <input name="title" type="text" value="${esc(post.title || '')}" maxlength="120" required>
        </div>
        <div class="field">
          <label>${esc(t('calendar.instagramCaption'))}</label>
          <textarea name="instagram_caption" rows="6" placeholder="Write your Instagram caption...">${esc(caption)}</textarea>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="submit" class="btn btn-primary btn-sm">${esc(t('common.save'))}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="cancel-post-video-meta">${esc(t('common.cancel'))}</button>
        </div>
      </form>
    </div>
  `);
}

function openRaiseQueryModal(serviceId) {
  const service = state.services.find((item) => item.id === serviceId);
  openModal(`
    <div class="modal-head">
      <div><h2>${esc(t('query.title'))}</h2><p>${esc(t('query.lead'))}</p></div>
      <button type="button" class="modal-close" data-action="close-modal" aria-label="${esc(t('common.close'))}">${icon('close')}</button>
    </div>
    <form class="stack" data-form="query" data-service="${esc(serviceId || '')}">
      ${service ? `<p class="small muted">${esc(service.name)}</p>` : ''}
      <div class="field"><label>${esc(t('query.subject'))}</label><input name="subject" type="text" placeholder="${esc(t('query.subjectPlaceholder'))}" required></div>
      <div class="field"><label>${esc(t('query.body'))}</label><textarea name="body" placeholder="${esc(t('query.bodyPlaceholder'))}" required></textarea></div>
      <button type="submit" class="btn btn-primary">${esc(t('query.submit'))}</button>
    </form>
  `);
}

function handleClick(event) {
  const actionEl = event.target.closest('[data-action]');
  if (!actionEl) return;
  event.preventDefault();
  const action = actionEl.dataset.action;

  if (action === 'nav') {
    const view = actionEl.dataset.view;
    if (view === 'help') {
      window.ZSPortalHelp?.toggle();
      return;
    }
    navigate(view);
    return;
  }

  if (action === 'logout') {
    db.auth.signOut();
    return;
  }

  if (action === 'theme') {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('zs-theme', next);
    if (state.profile) db.from('profiles').update({ theme: next }).eq('id', state.profile.id).then(() => {});
    renderCurrentScreen();
    return;
  }

  if (action === 'lang') {
    const lang = actionEl.dataset.lang === 'hi' ? 'hi' : 'en';
    setLanguage(lang);
    localStorage.setItem('zs-lang', lang);
    if (state.profile) db.from('profiles').update({ language: lang }).eq('id', state.profile.id).then(() => {});
    renderCurrentScreen();
    refreshHelpLanguage();
    return;
  }

  if (action === 'help') {
    window.ZSPortalHelp?.toggle();
    return;
  }

  if (action === 'toggle-password') {
    const target = document.getElementById(actionEl.dataset.target);
    if (target) {
      const showing = target.type === 'text';
      target.type = showing ? 'password' : 'text';
      actionEl.textContent = showing ? t('common.show') : t('common.hide');
    }
    return;
  }

  if (action === 'forgot') {
    const email = document.getElementById('login-email')?.value?.trim();
    if (!email) {
      toast(t('common.required'), 'error');
      return;
    }
    db.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/' }).then(({ error }) => {
      toast(error ? t('common.somethingWrong') : t('auth.resetSent'), error ? 'error' : '');
    });
    return;
  }

  if (action === 'download-invoice') {
    const invoice = state.invoices.find((item) => item.id === actionEl.dataset.id);
    if (invoice) downloadInvoiceFile(invoice);
    return;
  }

  if (action === 'open-invoice') {
    navigate('invoice', { id: actionEl.dataset.id });
    return;
  }

  if (action === 'back') {
    navigate('invoices');
    return;
  }

  if (action === 'calendar-prev' || action === 'calendar-next') {
    const delta = action === 'calendar-prev' ? -1 : 1;
    const date = new Date(state.calendar.year, state.calendar.month - 1 + delta, 1);
    state.calendar.month = date.getMonth() + 1;
    state.calendar.year = date.getFullYear();
    navigate('calendar');
    return;
  }

  if (action === 'open-post') {
    openPostModal(actionEl.dataset.id);
    return;
  }

  if (action === 'view-post-video') {
    const post = state.calendar.posts.find((item) => item.id === actionEl.dataset.id);
    if (post) openVideoModal(post);
    return;
  }

  if (action === 'upload-post-video') {
    const id = actionEl.dataset.id;
    const input = document.getElementById(`client-video-input-${id}`);
    if (input) {
      input.onchange = async () => {
        const files = Array.from(input.files || []);
        if (files.length) await uploadClientPostVideos(id, files);
        input.value = '';
      };
      input.click();
    }
    return;
  }

  if (action === 'download-post-video') {
    const post = state.calendar.posts.find((item) => item.id === actionEl.dataset.id);
    if (post) downloadPostVideo(post);
    return;
  }

  if (action === 'copy-post-caption') {
    const post = state.calendar.posts.find((item) => item.id === actionEl.dataset.id);
    if (post) copyPostCaption(post);
    return;
  }

  if (action === 'edit-post-title') {
    const form = document.getElementById('post-title-edit');
    form?.removeAttribute('hidden');
    form?.querySelector('input[name="title"]')?.focus();
    return;
  }

  if (action === 'cancel-post-title') {
    document.getElementById('post-title-edit')?.setAttribute('hidden', '');
    return;
  }

  if (action === 'edit-post-video-meta') {
    document.getElementById('video-caption-view')?.setAttribute('hidden', '');
    document.getElementById('video-caption-edit')?.removeAttribute('hidden');
    return;
  }

  if (action === 'cancel-post-video-meta') {
    document.getElementById('video-caption-edit')?.setAttribute('hidden', '');
    document.getElementById('video-caption-view')?.removeAttribute('hidden');
    return;
  }

  if (action === 'approve-post') {
    approvePost(actionEl.dataset.id, 'approved');
    return;
  }

  if (action === 'ask-change') {
    const box = document.getElementById('change-box');
    if (box) box.classList.remove('hidden');
    return;
  }

  if (action === 'submit-change') {
    const comment = document.getElementById('change-comment')?.value?.trim() || '';
    if (!comment) {
      toast(t('common.required'), 'error');
      return;
    }
    approvePost(actionEl.dataset.id, 'change_requested', comment);
    return;
  }

  if (action === 'raise-query') {
    openRaiseQueryModal(actionEl.dataset.service);
    return;
  }

  if (action === 'close-modal') {
    closeModal();
    return;
  }

  if (action === 'copy') {
    const value = actionEl.dataset.copy || '';
    navigator.clipboard?.writeText(value).then(() => toast(t('common.copied'))).catch(() => toast(t('common.somethingWrong'), 'error'));
    return;
  }

  if (action === 'star') {
    const service = actionEl.dataset.service;
    const rating = Number(actionEl.dataset.rating || 0);
    state.starDraft[service] = rating;
    const group = actionEl.closest('.stars');
    if (group) {
      group.querySelectorAll('.star').forEach((star) => {
        star.classList.toggle('active', Number(star.dataset.rating) <= rating);
      });
    }
    const form = group?.parentElement?.querySelector('form');
    const button = form?.querySelector('button[type="submit"]');
    if (button) button.disabled = false;
    return;
  }
}

function handleSubmit(event) {
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  const type = form.dataset.form;

  if (type === 'login') {
    const email = form.querySelector('[name="email"]').value.trim();
    const password = form.querySelector('[name="password"]').value;
    signIn(email, password);
    return;
  }

  if (type === 'change-password') {
    const password = form.querySelector('[name="password"]').value;
    const confirm = form.querySelector('[name="confirm"]').value;
    changePassword(password, confirm);
    return;
  }

  if (type === 'chat') {
    const input = form.querySelector('[name="body"]');
    const body = input.value;
    input.value = '';
    sendChat(body);
    return;
  }

  if (type === 'feedback') {
    submitFeedback(form);
    return;
  }

  if (type === 'save-post-title') {
    savePostTitle(form);
    return;
  }

  if (type === 'save-post-video-meta') {
    savePostVideoMeta(form);
    return;
  }

  if (type === 'query') {
    raiseQuery(form);
  }
}

async function boot() {
  applyPreferences();
  if (!configured) {
    renderSetup();
    return;
  }

  db.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      state.recovery = true;
      state.loginError = '';
      renderChangePassword();
      return;
    }
    if (event === 'SIGNED_OUT') {
      handleSession(null);
    }
  });

  const { data } = await db.auth.getSession();
  if (data.session) {
    await handleSession(data.session);
  } else if (location.hash.includes('type=recovery')) {
    state.recovery = true;
    renderChangePassword();
  } else {
    renderLogin();
    setupHelp();
  }
}

document.addEventListener('click', handleClick);
document.addEventListener('submit', handleSubmit);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeModal();
});

boot();
