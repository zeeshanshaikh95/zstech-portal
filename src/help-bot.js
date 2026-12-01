import { t, list, getLanguage } from './i18n.js';

let knowledge = [];
let onOpenChat = () => {};
let panel = null;
let messages = [];
let busy = false;

const normalize = (value) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function scoreEntry(entry, query) {
  const q = normalize(query);
  if (!q) return 0;
  const words = q.split(' ').filter((word) => word.length > 2);
  let score = 0;

  for (const keyword of entry.keywords) {
    const key = normalize(keyword);
    if (q.includes(key)) score += key.split(' ').length * 4 + 2;
    const keyWords = key.split(' ');
    if (keyWords.length === 1 && words.includes(key)) score += 2;
  }

  const answerWords = normalize(entry.answer).split(' ');
  const overlap = words.filter((word) => answerWords.includes(word)).length;
  score += overlap * 0.4;

  return score;
}

function bestAnswer(query) {
  let best = null;
  let topScore = 0;
  for (const entry of knowledge) {
    const score = scoreEntry(entry, query);
    if (score > topScore) {
      best = entry;
      topScore = score;
    }
  }
  if (!best || topScore < 2) return null;
  return getLanguage() === 'hi' ? best.answerHi || best.answer : best.answer;
}

function render() {
  if (!panel) return;
  const body = panel.querySelector('.help-body');
  const suggestions = panel.querySelector('.help-suggestions');
  if (!body) return;

  const intro = t('help.greeting');
  const chat = messages.length ? messages : [{ role: 'bot', text: intro }];

  body.innerHTML = chat
    .map((message) => `<div class="help-msg ${message.role === 'user' ? 'user' : 'bot'}">${escapeHtml(message.text)}</div>`)
    .join('');

  if (messages.length === 0) {
    if (suggestions) {
      suggestions.innerHTML = list('help.suggestions')
        .map((item) => `<button type="button" class="chip" data-help-suggestion="${escapeHtml(item)}">${escapeHtml(item)}</button>`)
        .join('');
      suggestions.classList.remove('hidden');
    }
  } else if (suggestions) {
    suggestions.classList.add('hidden');
  }

  body.scrollTop = body.scrollHeight;
}

function open() {
  if (!panel) return;
  panel.classList.remove('hidden');
  render();
  const input = panel.querySelector('input');
  if (input) setTimeout(() => input.focus(), 80);
}

function close() {
  if (panel) panel.classList.add('hidden');
}

function toggle() {
  if (!panel) return;
  if (panel.classList.contains('hidden')) open();
  else close();
}

async function ask(query) {
  if (!query.trim() || busy) return;
  busy = true;
  messages.push({ role: 'user', text: query.trim() });
  render();

  await new Promise((resolve) => setTimeout(resolve, 350));

  const answer = bestAnswer(query);
  if (answer) {
    messages.push({ role: 'bot', text: answer });
  } else {
    messages.push({ role: 'bot', text: t('help.fallback'), fallback: true });
  }

  busy = false;
  render();

  if (!answer) {
    const body = panel?.querySelector('.help-body');
    if (body) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-primary btn-sm';
      button.textContent = t('help.openChat');
      button.addEventListener('click', () => {
        close();
        onOpenChat();
      });
      body.appendChild(button);
      body.scrollTop = body.scrollHeight;
    }
  }
}

export async function initHelpBot(options = {}) {
  onOpenChat = options.onOpenChat || (() => {});
  try {
    const response = await fetch('/public-knowledge.json');
    if (response.ok) knowledge = await response.json();
  } catch {
    knowledge = [];
  }

  if (panel) return;

  panel = document.createElement('section');
  panel.className = 'help-panel hidden';
  panel.setAttribute('aria-label', t('help.title'));
  panel.innerHTML = `
    <div class="help-head">
      <span class="bot" aria-hidden="true">
        <svg class="icon" viewBox="0 0 24 24"><path d="M12 3v3M8 9h8a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3Z"/><circle cx="9" cy="13" r="1"/><circle cx="15" cy="13" r="1"/><path d="M9 17h6"/></svg>
      </span>
      <div>
        <h2>${escapeHtml(t('help.title'))}</h2>
        <p>${escapeHtml(t('help.subtitle'))}</p>
      </div>
      <button type="button" class="icon-btn" data-help-close aria-label="${escapeHtml(t('common.close'))}" style="margin-left:auto;width:38px;height:38px">
        <svg class="icon" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="help-body"></div>
    <div class="help-suggestions" style="display:flex;flex-wrap:wrap;gap:6px;padding:0 12px 8px"></div>
    <form class="help-form">
      <input type="text" placeholder="${escapeHtml(t('help.placeholder'))}" aria-label="${escapeHtml(t('help.placeholder'))}" autocomplete="off">
      <button type="submit" class="btn btn-primary btn-sm">${escapeHtml(t('common.send'))}</button>
    </form>
  `;

  document.body.appendChild(panel);

  panel.addEventListener('click', (event) => {
    const closeButton = event.target.closest('[data-help-close]');
    if (closeButton) {
      close();
      return;
    }
    const suggestion = event.target.closest('[data-help-suggestion]');
    if (suggestion) {
      const input = panel.querySelector('input');
      if (input) input.value = suggestion.getAttribute('data-help-suggestion') || '';
      ask(suggestion.getAttribute('data-help-suggestion') || '');
    }
  });

  panel.querySelector('form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = panel.querySelector('input');
    if (!input) return;
    const value = input.value;
    input.value = '';
    ask(value);
  });

  window.ZSPortalHelp = { open, close, toggle };
  render();
}

export function refreshHelpLanguage() {
  if (!panel) return;
  panel.setAttribute('aria-label', t('help.title'));
  const title = panel.querySelector('.help-head h2');
  const subtitle = panel.querySelector('.help-head p');
  const input = panel.querySelector('input');
  const send = panel.querySelector('.help-form button');
  if (title) title.textContent = t('help.title');
  if (subtitle) subtitle.textContent = t('help.subtitle');
  if (input) input.placeholder = t('help.placeholder');
  if (send) send.textContent = t('common.send');
  render();
}
