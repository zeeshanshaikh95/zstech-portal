// Floating "Ask admin" assistant for the ZS Tech admin panel.
// Rules-based, confirmation-first, with undo. It never touches the client portal.

import { HELP_TEXT, parseCommand } from './admin-assistant.js?v=20261202m';

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

const rich = (value) =>
  esc(value).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');

const uid = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

const makeTempPassword = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = 'ZS-';
  for (let index = 0; index < 9; index += 1) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
};

const SUGGESTIONS = [
  'help',
  'show outstanding invoices',
  'add lead Mariyam Beauty, contact Amrin, phone 9000000010, services website and social media, minimum, source Instagram',
  'create invoice for project Blue Miror, 50% paid',
  'export clients and invoices',
];

export function initChatbot(ctx) {
  const fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'chat-fab admin-chat-fab';
  fab.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-chat"/></svg><span>Ask admin</span><i></i>';
  fab.setAttribute('aria-label', 'Open admin assistant');

  const panel = document.createElement('section');
  panel.className = 'chat-panel admin-chat-panel';
  panel.setAttribute('aria-label', 'Admin assistant');
  panel.hidden = true;

  document.body.append(fab, panel);

  let open = false;
  let input = '';
  let pending = null;
  let busy = false;
  let undoStack = [];
  let messages = [
    {
      id: uid('assistant'),
      role: 'assistant',
      text: 'Hi. I can add clients, leads, projects, invoices and posts, mark invoices paid, answer questions and export Excel. Say **help** to see examples.',
    },
  ];

  const scroller = () => panel.querySelector('.chat-body');

  function render() {
    const authed = ctx.isAuthed();
    fab.hidden = !authed;
    if (!authed) {
      open = false;
      panel.hidden = true;
      return;
    }
    fab.classList.toggle('open', open);
    fab.innerHTML = open
      ? '<svg class="icon" aria-hidden="true"><use href="#i-close"/></svg>'
      : '<svg class="icon" aria-hidden="true"><use href="#i-chat"/></svg><span>Ask admin</span><i></i>';
    fab.setAttribute('aria-label', open ? 'Close admin assistant' : 'Open admin assistant');
    panel.hidden = !open;
    if (!open) return;

    panel.innerHTML = `
      <header class="chat-head">
        <div class="chat-head-title">
          <span class="chat-avatar">${'<svg class="icon" aria-hidden="true"><use href="#i-sparkles"/></svg>'}</span>
          <span>
            <strong>Admin assistant</strong>
            <small><i></i> Local rules · confirms before saving</small>
          </span>
        </div>
        <div class="chat-head-actions">
          <button type="button" class="icon-btn" data-chat-action="undo" ${undoStack.length ? '' : 'disabled'} title="Undo last action" aria-label="Undo last action"><svg class="icon" aria-hidden="true"><use href="#i-undo"/></svg></button>
          <button type="button" class="icon-btn" data-chat-action="clear" title="Clear chat" aria-label="Clear chat"><svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg></button>
          <button type="button" class="icon-btn" data-chat-action="close" title="Close" aria-label="Close"><svg class="icon" aria-hidden="true"><use href="#i-close"/></svg></button>
        </div>
      </header>
      <div class="chat-body">
        ${messages.map((message) => `
          <div class="chat-msg chat-msg--${message.role}">
            <div class="chat-bubble">
              ${rich(message.text)}
              ${message.view ? `<button type="button" class="chat-link" data-chat-action="open" data-view="${esc(message.view)}" data-client="${esc(message.clientId || '')}">Open <svg class="icon" aria-hidden="true"><use href="#i-arrow"/></svg></button>` : ''}
            </div>
          </div>
        `).join('')}
        ${pending ? `
          <div class="chat-action">
            <span class="chat-action-label">Confirm action</span>
            <p>${rich(pending.summary)}</p>
            ${pending.action.type === 'invoice.create' ? '<small>This creates the invoice. Attach the file from the invoice row afterwards.</small>' : ''}
            <div class="chat-action-buttons">
              <button type="button" class="btn btn-ghost btn-sm" data-chat-action="cancel" ${busy ? 'disabled' : ''}>Cancel</button>
              <button type="button" class="btn btn-primary btn-sm" data-chat-action="confirm" ${busy ? 'disabled' : ''}>${busy ? 'Saving...' : 'Confirm'}</button>
            </div>
          </div>
        ` : ''}
      </div>
      ${!pending && messages.length <= 2 ? `<div class="chat-suggestions">${SUGGESTIONS.map((suggestion) => `<button type="button" data-chat-action="suggest" data-text="${esc(suggestion)}">${esc(suggestion.length > 52 ? `${suggestion.slice(0, 52)}...` : suggestion)}</button>`).join('')}</div>` : ''}
      <form class="chat-form" data-chat-form>
        <textarea rows="1" name="message" placeholder="Type a command... e.g. add lead Mariyam Beauty, services website, minimum" ${busy ? 'disabled' : ''}>${esc(input)}</textarea>
        <button type="submit" class="chat-send" ${busy ? 'disabled' : ''} aria-label="Send"><svg class="icon" aria-hidden="true"><use href="#i-send"/></svg></button>
      </form>
      <footer class="chat-foot">
        <span>${undoStack.length ? 'Undo available · say "undo"' : 'Try "help" for the command list'}</span>
        <span>${ctx.counts().leads} leads · ${ctx.counts().invoices} invoices</span>
      </footer>
    `;

    const body = scroller();
    if (body) body.scrollTop = body.scrollHeight;
    panel.querySelectorAll('[data-chat-action]').forEach((button) => button.addEventListener('click', onAction));
    panel.querySelector('[data-chat-form]')?.addEventListener('submit', onSubmit);
    panel.querySelector('textarea')?.addEventListener('input', (event) => {
      input = event.target.value;
    });
    panel.querySelector('textarea')?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        send(input);
      }
    });
    if (open) {
      window.setTimeout(() => {
        const field = panel.querySelector('textarea');
        if (field && document.activeElement !== field) {
          field.focus();
          field.setSelectionRange(field.value.length, field.value.length);
        }
      }, 40);
    }
  }

  function push(role, text, extra = {}) {
    messages = [...messages, { id: uid(role), role, text, ...extra }];
    render();
  }

  function send(value) {
    const text = String(value || '').trim();
    if (!text || busy) return;
    messages = [...messages, { id: uid('user'), role: 'user', text }];
    input = '';
    pending = null;

    if (/^(undo|revert|undo last( action)?|revert last( action)?)[.!]?$/i.test(text)) {
      undoLast();
      return;
    }

    const data = ctx.getData();
    const result = parseCommand(text, data);
    if (result.reply) messages = [...messages, { id: uid('assistant'), role: 'assistant', text: result.reply }];
    if (result.action) {
      pending = { action: result.action, summary: result.summary };
    }
    render();
  }

  async function confirm() {
    if (!pending || busy) return;
    busy = true;
    render();
    const { action } = pending;
    try {
      if (action.type === 'export') {
        await ctx.api.exportExcel();
        push('assistant', 'Excel workbook downloaded. It includes Clients, Invoices, Invoice Items and Summary.');
      } else if (action.type === 'backup') {
        await ctx.api.backup();
        push('assistant', 'JSON backup downloaded. Keep it somewhere safe.');
      } else if (action.type === 'client.create') {
        const password = makeTempPassword();
        const record = await ctx.api.createClient({ ...action.data, password });
        undoStack.push({ label: `client ${record.business_name || record.full_name}`, undo: () => ctx.api.deleteClient(record.id) });
        push('assistant', `Client **${record.business_name || record.full_name}** added.\nEmail: ${record.email}\nTemporary password: **${password}**\nShare both with the client. They must change the password on first login.`, { view: 'client', clientId: record.id });
        ctx.toast('Client added');
      } else if (action.type === 'lead.create') {
        const record = await ctx.api.createLead(action.data);
        undoStack.push({ label: `lead ${record.company}`, undo: () => ctx.api.deleteLead(record.id) });
        push('assistant', `Lead **${record.company}** added to the pipeline.`, { view: 'leads' });
        ctx.toast('Lead added');
      } else if (action.type === 'project.create') {
        const record = await ctx.api.createProject(action.data);
        undoStack.push({ label: `project ${record.name}`, undo: () => ctx.api.deleteProject(record.id) });
        push('assistant', `Project **${record.name}** created.`, { view: 'projects' });
        ctx.toast('Project created');
      } else if (action.type === 'invoice.create') {
        const { project_complete: projectComplete, ...invoicePayload } = action.data;
        const beforeProject = projectComplete && invoicePayload.project_id
          ? ctx.getData().projects.find((project) => project.id === invoicePayload.project_id)
          : null;
        const record = await ctx.api.createInvoice(invoicePayload);
        if (projectComplete && invoicePayload.project_id) {
          await ctx.api.updateProject(invoicePayload.project_id, { status: 'live', progress: 100 });
        }
        undoStack.push({
          label: `invoice ${record.invoice_number}`,
          undo: async () => {
            await ctx.api.deleteInvoice(record.id);
            if (beforeProject) await ctx.api.updateProject(beforeProject.id, { status: beforeProject.status, progress: beforeProject.progress });
          },
        });
        push('assistant', `Invoice **${record.invoice_number}** created for ${record.client_name || 'the client'}.${projectComplete ? '\nProject marked Live and 100% complete.' : ''}\nUse the upload icon on the invoice row to attach the image.`, { view: 'invoices' });
        ctx.toast('Invoice created');
      } else if (action.type === 'post.create') {
        const record = await ctx.api.createPost(action.data);
        undoStack.push({ label: `post ${record.title}`, undo: () => ctx.api.deletePost(record.id) });
        push('assistant', `Post **${record.title}** added to the social calendar.`, { view: 'social' });
        ctx.toast('Post added');
      } else if (action.type === 'invoice.paid') {
        const before = ctx.getData().invoices.find((invoice) => invoice.id === action.data.id);
        await ctx.api.updateInvoice(action.data.id, { status: 'paid', payment_stage: 'full', due_amount: 0, paid_at: new Date().toISOString() });
        if (before) undoStack.push({ label: `invoice ${before.invoice_number}`, undo: () => ctx.api.updateInvoice(before.id, { status: before.status, paid_at: before.paid_at || null }) });
        push('assistant', 'Invoice marked as paid.');
        ctx.toast('Invoice marked paid');
      } else if (action.type === 'invoice.status') {
        const before = ctx.getData().invoices.find((invoice) => invoice.id === action.data.id);
        await ctx.api.updateInvoice(action.data.id, { status: action.data.status });
        if (before) undoStack.push({ label: `invoice ${before.invoice_number}`, undo: () => ctx.api.updateInvoice(before.id, { status: before.status }) });
        push('assistant', `Invoice status updated to ${action.data.status}.`, { view: 'invoices' });
        ctx.toast('Invoice updated');
      } else if (action.type === 'lead.status') {
        const before = ctx.getData().leads.find((lead) => lead.id === action.data.id);
        await ctx.api.updateLead(action.data.id, { status: action.data.status });
        if (before) undoStack.push({ label: `lead ${before.company}`, undo: () => ctx.api.updateLead(before.id, { status: before.status }) });
        push('assistant', `Lead moved to ${action.data.status}.`, { view: 'leads' });
        ctx.toast('Lead updated');
      } else if (action.type === 'project.status') {
        const before = ctx.getData().projects.find((project) => project.id === action.data.id);
        await ctx.api.updateProject(action.data.id, { status: action.data.status });
        if (before) undoStack.push({ label: `project ${before.name}`, undo: () => ctx.api.updateProject(before.id, { status: before.status }) });
        push('assistant', `Project moved to ${action.data.status}.`, { view: 'projects' });
        ctx.toast('Project updated');
      } else {
        throw new Error('Unknown action');
      }
    } catch (error) {
      push('assistant', `Something went wrong: ${error.message || 'unknown error'}`);
    } finally {
      pending = null;
      busy = false;
      render();
    }
  }

  async function undoLast() {
    const entry = undoStack.pop();
    if (!entry) {
      push('assistant', 'Nothing to undo yet.');
      return;
    }
    try {
      await entry.undo();
      push('assistant', `Undone: ${entry.label}.`);
      ctx.toast('Last action undone');
      ctx.refresh();
    } catch (error) {
      undoStack.push(entry);
      push('assistant', `Could not undo: ${error.message || 'unknown error'}`);
    }
    render();
  }

  function onAction(event) {
    const button = event.currentTarget;
    const action = button.dataset.chatAction;
    if (action === 'close') {
      open = false;
      render();
    } else if (action === 'clear') {
      pending = null;
      messages = [{ id: uid('assistant'), role: 'assistant', text: 'Chat cleared. Ask me to add a client, lead, project, invoice or post, or say **help**.' }];
      render();
    } else if (action === 'undo') {
      undoLast();
    } else if (action === 'cancel') {
      pending = null;
      push('assistant', 'Cancelled - nothing was saved.');
    } else if (action === 'confirm') {
      confirm();
    } else if (action === 'suggest') {
      send(button.dataset.text);
    } else if (action === 'open') {
      open = false;
      render();
      ctx.navigate(button.dataset.view, { clientId: button.dataset.client });
    }
  }

  function onSubmit(event) {
    event.preventDefault();
    send(input);
  }

  fab.addEventListener('click', () => {
    open = !open;
    input = '';
    render();
  });

  render();

  return {
    refresh: render,
    stop() {
      fab.remove();
      panel.remove();
    },
    help: HELP_TEXT,
  };
}
