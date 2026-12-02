// Local rules-based assistant for the ZS Tech admin. No AI, no network calls,
// no client portal data. It only proposes actions; the admin must confirm.

import { invoiceTotals, inrValue } from './exporters.js?v=20261202l';

export const SERVICE_OPTIONS = [
  'Custom Websites',
  'Business Apps',
  'Business Extensions',
  'Custom Systems',
  'Social Media',
  'SEO & Growth',
];

export const DEFAULT_PRICING = {
  'Custom Websites': { standard: 20000, minimum: 15000 },
  'Social Media': { standard: 8000, minimum: 6000 },
};

const norm = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

const titleCase = (value) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());

const has = (text, pattern) => pattern.test(text);
const firstMatch = (text, pattern, group = 1) => text.match(pattern)?.[group]?.trim() ?? '';
const todayISO = () => new Date().toISOString().slice(0, 10);

const emailFrom = (text) => firstMatch(text, /([\w.+-]+@[\w-]+\.[\w.-]+)/i);
const phoneFrom = (text) => firstMatch(text, /((?:\+?\d[\d\s-]{7,}\d))/);

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9,
  sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
};
const pad = (value) => String(value).padStart(2, '0');

export function parseDate(value) {
  const text = norm(value);
  if (!text) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];

  const today = new Date();
  if (text.includes('today')) return today.toISOString().slice(0, 10);
  if (text.includes('tomorrow')) {
    today.setDate(today.getDate() + 1);
    return today.toISOString().slice(0, 10);
  }
  if (text.includes('next week')) {
    today.setDate(today.getDate() + 7);
    return today.toISOString().slice(0, 10);
  }
  if (text.includes('next month')) {
    today.setMonth(today.getMonth() + 1);
    return today.toISOString().slice(0, 10);
  }

  const dayMonth = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\b/);
  const monthDay = text.match(/\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?\b/);
  let day = 0;
  let month = 0;
  if (dayMonth && MONTHS[dayMonth[2]]) {
    day = Number(dayMonth[1]);
    month = MONTHS[dayMonth[2]];
  } else if (monthDay && MONTHS[monthDay[1]]) {
    month = MONTHS[monthDay[1]];
    day = Number(monthDay[2]);
  }
  if (day && month) {
    let year = today.getFullYear();
    const candidate = new Date(year, month - 1, day);
    if (candidate.getTime() < today.getTime() - 86400000 * 30) year += 1;
    return `${year}-${pad(month)}-${pad(day)}`;
  }
  return '';
}

export const quoteFor = (services = [], tier = 'standard', pricing = DEFAULT_PRICING) => {
  const source = pricing && Object.keys(pricing).length ? pricing : DEFAULT_PRICING;
  const priced = services.filter((service) => source[service]);
  const unpriced = services.filter((service) => !source[service]);
  const total = priced.reduce((sum, service) => sum + (Number(source[service]?.[tier]) || 0), 0);
  return { total, priced, unpriced, hasCustom: unpriced.length > 0, tier };
};

export const quoteLabel = (services = [], tier = 'standard', pricing = DEFAULT_PRICING) => {
  const quote = quoteFor(services, tier, pricing);
  if (!quote.total && !quote.hasCustom) return '-';
  const parts = [];
  if (quote.total) parts.push(`Rs. ${inrValue(quote.total)}`);
  if (quote.hasCustom) parts.push('custom quote');
  return parts.join(' + ');
};

const mapServices = (value) => {
  const text = norm(value);
  const services = [];
  if (/web|site|website|store|ecommerce|storefront/.test(text)) services.push('Custom Websites');
  if (/app|mobile|ios|android/.test(text)) services.push('Business Apps');
  if (/extension|plugin|shopify|wordpress|chrome/.test(text)) services.push('Business Extensions');
  if (/system|software|crm|inventory|billing|erp/.test(text)) services.push('Custom Systems');
  if (/social|marketing|reel|instagram/.test(text)) services.push('Social Media');
  if (/seo|search|growth/.test(text)) services.push('SEO & Growth');
  return services.length ? [...new Set(services)] : ['Custom Websites'];
};

const servicesFrom = (text) => {
  const match = text.match(
    /(?:services?)\s*[:\-]?\s*(.+?)(?=\s*(?:,|;)?\s*(?:source|status|notes?|phone|email|contact|budget|city|state|address|due|description|start|follow)\b|$)/i,
  );
  return mapServices(match?.[1] || text);
};

const mapSource = (value) => {
  const text = norm(value);
  if (/instagram|ig/.test(text)) return 'Instagram';
  if (/whatsapp|wa/.test(text)) return 'WhatsApp';
  if (/referral|refer/.test(text)) return 'Referral';
  if (/website|site|form/.test(text)) return 'Website';
  return 'Chat';
};

const tierFrom = (text) => (/\b(minimum|min|least|lowest|floor|15k|6k)\b/i.test(text) ? 'minimum' : 'standard');
const fieldAfter = (text, labels) => {
  for (const label of labels) {
    const match = text.match(new RegExp(`${label}\\s*[:\\-]?\\s*([^,;\\n]+)`, 'i'));
    if (match) return match[1].trim();
  }
  return '';
};
const stripTrailing = (value) =>
  String(value || '')
    .replace(/\s+(?:for|with|contact|email|phone|services?|budget|source|due|discount|tax)\b.*$/i, '')
    .replace(/[,;]+$/, '')
    .trim();
const quoted = (text) => text.match(/"([^"]+)"/)?.[1]?.trim() ?? '';
const beforeFor = (value) => String(value || '').split(/\s+for\s+/i)[0].trim();

const findClient = (db, value) => {
  const term = norm(value);
  if (!term) return null;
  const clients = db.clients || [];
  return (
    clients.find((client) => norm(client.business_name) === term) ||
    clients.find((client) => norm(client.business_name).includes(term) || term.includes(norm(client.business_name))) ||
    clients.find((client) => norm(client.full_name) === term) ||
    clients.find((client) => norm(client.full_name).includes(term) || term.includes(norm(client.full_name))) ||
    null
  );
};

const findInvoice = (db, value) => {
  const term = norm(value);
  if (!term) return null;
  const invoices = db.invoices || [];
  return (
    invoices.find((invoice) => norm(invoice.invoice_number).includes(term) || term.includes(norm(invoice.invoice_number))) ||
    invoices.find((invoice) => {
      const client = (db.clients || []).find((item) => item.id === invoice.client_id);
      return client && (norm(client.business_name).includes(term) || term.includes(norm(client.business_name)));
    }) ||
    null
  );
};

const findLead = (db, value) => {
  const term = norm(value);
  if (!term) return null;
  const leads = db.leads || [];
  return (
    leads.find((lead) => norm(lead.company) === term) ||
    leads.find((lead) => norm(lead.company).includes(term) || term.includes(norm(lead.company))) ||
    leads.find((lead) => norm(lead.contact_name).includes(term) || term.includes(norm(lead.contact_name))) ||
    null
  );
};

const findProject = (db, value) => {
  const term = norm(value);
  if (!term) return null;
  const projects = db.projects || [];
  return (
    projects.find((project) => norm(project.name) === term) ||
    projects.find((project) => norm(project.name).includes(term) || term.includes(norm(project.name))) ||
    null
  );
};

const reply = (text) => ({ reply: text });
const makeAction = (type, data, summary) => ({ action: { type, data }, summary });

export const HELP_TEXT = `I can run the admin for you. Try:

• add client Glow by Parveen, contact Parveen, email hello@glow.in, phone 9000000001, services website and social media, city Mumbai
• add lead Mariyam Beauty, contact Amrin, phone 9000000010, services website and app, source Instagram
• create project Auralis storefront for Auralis, services website and social media, due 2026-12-20
• add "minimum" to a command to use the lower quote
• create invoice for Glow by Parveen: website design 45000, photography 6000
• create invoice for project Blue Miror, 50% paid
• create invoice for project Blue Miror, 100% paid, amount 40000
• mark ZS/2026-27/0003 as paid
• move Mariyam Beauty to contacted
• schedule Instagram post for 2026-12-05 about Auralis launch
• show outstanding invoices
• export clients and invoices
• backup
• undo

Pricing: website Rs. 20,000 standard / Rs. 15,000 minimum. Social media Rs. 8,000 standard / Rs. 6,000 minimum. I confirm before saving, and I can undo the last action.`;

function clientCommand(text, db) {
  const raw =
    quoted(text) ||
    fieldAfter(text, ['client']) ||
    text.match(/(?:add|create|new)\s+(?:a\s+)?client\s+(.+)$/i)?.[1] ||
    '';
  const company = stripTrailing(raw);
  if (!company) {
    return reply('What is the client company name? Example: add client Glow by Parveen, contact Parveen, email hello@glow.in');
  }

  const contact = fieldAfter(text, ['contact', 'contact person', 'name']);
  const services = servicesFrom(text);
  const quoteTier = tierFrom(text);
  const quote = quoteFor(services, quoteTier, db.settings?.quote_pricing);
  const data = {
    business_name: titleCase(company),
    full_name: contact ? titleCase(contact) : titleCase(company),
    email: emailFrom(text),
    phone: phoneFrom(text),
    address: fieldAfter(text, ['address']),
    city: fieldAfter(text, ['city']),
    state: fieldAfter(text, ['state']),
    gstin: fieldAfter(text, ['gstin', 'gst']),
    services,
    quoteTier: quote.tier,
    notes: fieldAfter(text, ['notes', 'note']),
  };

  return makeAction(
    'client.create',
    data,
    `Add client **${data.business_name}**${data.full_name ? ` · ${data.full_name}` : ''}\nServices: ${data.services.join(' + ')}\nQuote (${quoteTier}): ${quoteLabel(services, quoteTier, db.settings?.quote_pricing)}\nA temporary password will be generated.`,
  );
}

function leadCommand(text, db) {
  const raw =
    quoted(text) ||
    fieldAfter(text, ['lead']) ||
    text.match(/(?:add|create|new)\s+(?:a\s+)?lead\s+(.+)$/i)?.[1] ||
    '';
  const company = stripTrailing(raw);
  if (!company) {
    return reply('Tell me the lead company. Example: add lead Mariyam Beauty, contact Amrin, phone 9000000010, service website, budget 60000');
  }

  const services = servicesFrom(text);
  const quoteTier = tierFrom(text);
  const quote = quoteFor(services, quoteTier, db.settings?.quote_pricing);
  const data = {
    company: titleCase(company),
    contact_name: titleCase(fieldAfter(text, ['contact', 'contact person', 'name'])),
    email: emailFrom(text),
    phone: phoneFrom(text),
    services,
    budget: quote.total,
    quote_tier: quote.tier,
    source: mapSource(fieldAfter(text, ['source']) || text),
    status: ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'].find((status) => norm(fieldAfter(text, ['status']) || text).includes(status)) || 'new',
    notes: fieldAfter(text, ['notes', 'note']),
    follow_up: parseDate(fieldAfter(text, ['follow up', 'follow-up', 'followup']) || '') || null,
  };

  return makeAction(
    'lead.create',
    data,
    `Add lead **${data.company}**\n${data.services.join(' + ')} · Quote (${quoteTier}): ${quoteLabel(services, quoteTier, db.settings?.quote_pricing)}${data.source ? ` · ${data.source}` : ''}${data.contact_name ? `\nContact: ${data.contact_name}` : ''}`,
  );
}

function projectCommand(text, db) {
  const raw = quoted(text) || fieldAfter(text, ['project']) || '';
  let name = stripTrailing(raw);
  let clientHint = fieldAfter(text, ['client', 'for']);

  if (!name) {
    const after = text.match(/(?:create|add|new)\s+(?:a\s+)?project\s+(.+)$/i)?.[1] || '';
    name = stripTrailing(beforeFor(after));
    clientHint = clientHint || after.match(/\sfor\s+(.+)$/i)?.[1] || '';
  } else if (/\sfor\s+/i.test(raw)) {
    const parts = raw.split(/\s+for\s+/i);
    name = stripTrailing(parts[0]);
    clientHint = clientHint || parts[1];
  }

  if (!name) return reply('What is the project name? Example: create project Auralis storefront for Auralis, budget 74000, due 2026-12-20');
  if (!clientHint) return reply('Which client is this project for?');
  const client = findClient(db, clientHint);
  if (!client) return reply(`I could not find a client called **${clientHint}**. Add the client first, then try again.`);

  const services = servicesFrom(text);
  const quoteTier = tierFrom(text);
  const quote = quoteFor(services, quoteTier, db.settings?.quote_pricing);
  const data = {
    client_id: client.id,
    name: titleCase(name),
    services,
    status: ['planning', 'in-progress', 'review', 'live', 'paused'].find((status) => norm(fieldAfter(text, ['status']) || text).includes(status)) || 'planning',
    progress: Number(fieldAfter(text, ['progress']) || 0) || 0,
    start_date: parseDate(fieldAfter(text, ['start', 'start date']) || '') || todayISO(),
    due_date: parseDate(fieldAfter(text, ['due', 'due date', 'deadline']) || '') || null,
    budget: quote.total,
    quote_tier: quote.tier,
    description: fieldAfter(text, ['description', 'about', 'notes']) || '',
  };

  return makeAction(
    'project.create',
    data,
    `Add project **${data.name}**\nClient: ${client.business_name || client.full_name} · ${data.services.join(' + ')}\nQuote (${quoteTier}): ${quoteLabel(services, quoteTier, db.settings?.quote_pricing)}${data.due_date ? `\nDue ${data.due_date}` : ''}`,
  );
}

function parseItems(text) {
  const after = text.split(/items?\s*:|:\s*/i).slice(1).join(':').trim();
  const source = after || fieldAfter(text, ['items', 'line items']);
  const chunks = (source || '')
    .split(/[,+;]|\band\b/i)
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  return chunks
    .filter((chunk) => !/^(tax|gst|discount|notes?|terms?|due|status)\b/i.test(chunk))
    .map((chunk) => {
      const match = chunk.match(/^(.*?)\s+(?:at\s+)?(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)\s*$/i);
      if (!match) return null;
      const description = match[1].replace(/(?:for|@)\s*$/i, '').trim();
      const rate = Math.round(Number(match[2].replace(/,/g, '')));
      if (!description || !rate) return null;
      return { description: titleCase(description), qty: 1, rate };
    })
    .filter(Boolean);
}

const percentFrom = (text, label) => {
  const match = text.match(new RegExp(`${label}\\s*[:\\-]?\\s*(\\d+(?:\\.\\d+)?)\\s*%?`, 'i'));
  return match ? Number(match[1]) : 0;
};

const amountFrom = (text) => {
  const match = text.match(/(?:amount|total)\s*[:\-]?\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)/i);
  return match ? Math.round(Number(match[1].replace(/,/g, ''))) : 0;
};

function invoiceCommand(text, db) {
  const projectHintRaw =
    text.match(/(?:invoice|bill)\s+(?:for|to)\s+project\s+([^:,\n]+)/i)?.[1] ||
    text.match(/project\s*[:\-]\s*([^,\n]+)/i)?.[1] ||
    '';
  const projectHint = projectHintRaw
    .replace(/\s+(?:50|100)\s*%.*$/i, '')
    .replace(/\s+(?:paid|amount|and|project is|do|please)\b.*$/i, '')
    .trim();
  const project = projectHint ? findProject(db, projectHint.replace(/^project\s+/i, '')) : null;

  const explicit =
    text.match(/invoice\s+(?:for|to)\s+(?!project\b)([^:,\n]+)/i)?.[1] ||
    text.match(/(?:bill to|client)\s*[:\-]?\s*([^:,\n]+)/i)?.[1] ||
    '';
  const clientHint = explicit.replace(/^client\s+/i, '').trim();
  const client = project
    ? (db.clients || []).find((item) => item.id === project.client_id)
    : findClient(db, clientHint);

  if (!client) {
    return reply(projectHint
      ? `I could not find a project called **${projectHint}**. Check the project name and try again.`
      : 'Which client or project is the invoice for? Example: create invoice for project Blue Miror, 50% paid');
  }

  const items = parseItems(text);
  const percentMatch = text.match(/\b(\d{1,3})\s*%/);
  const percent = percentMatch ? Number(percentMatch[1]) : 0;
  const half = /50\s*%|\bhalf\b|\badvance\b|\bfirst payment\b/i.test(text);
  const full = /100\s*%|\bfull payment\b|\bfully paid\b|\bpaid in full\b/i.test(text);
  const completed = /\b(project is completed|project completed|after completion|final payment|second payment)\b/i.test(text);
  const explicitAmount = amountFrom(text);
  const baseAmount = Number(project?.budget) || 0;

  let amount = explicitAmount;
  if (!amount && baseAmount && percent) amount = Math.round((baseAmount * percent) / 100);
  if (!amount && baseAmount && half) amount = Math.round(baseAmount / 2);
  if (!amount && baseAmount && full) amount = baseAmount;

  if (!items.length && !amount) {
    return reply('Tell me the amount or attach a file after creating it. Example: create invoice for project Blue Miror, 50% paid');
  }

  let paymentStage = 'unpaid';
  if (full) paymentStage = 'full';
  else if (half) paymentStage = completed ? 'half_final' : 'half_advance';
  else if (explicitAmount && baseAmount && explicitAmount >= baseAmount) paymentStage = 'full';

  const dueAmount = paymentStage === 'full' || paymentStage === 'half_final'
    ? 0
    : project && baseAmount
      ? Math.max(baseAmount - amount, 0)
      : amount;

  const due = parseDate(fieldAfter(text, ['due', 'due date']) || '') || (() => {
    const date = new Date();
    date.setDate(date.getDate() + 14);
    return date.toISOString().slice(0, 10);
  })();

  const data = {
    client_id: client.id,
    project_id: project?.id || null,
    invoice_date: parseDate(fieldAfter(text, ['issue', 'issue date']) || '') || todayISO(),
    due_date: due,
    status: paymentStage === 'draft' ? 'draft' : paymentStage === 'full' ? 'paid' : 'sent',
    payment_stage: paymentStage,
    items,
    amount,
    due_amount: dueAmount,
    discount: 0,
    tax_rate: 0,
    notes: fieldAfter(text, ['notes', 'note']) || '',
    project_complete: Boolean(project && completed),
  };

  const stageText = paymentStage === 'full'
    ? '100% paid'
    : paymentStage === 'half_final'
      ? '50% paid - final'
      : paymentStage === 'half_advance'
        ? '50% paid - advance'
        : 'not paid';

  return makeAction(
    'invoice.create',
    data,
    `Create invoice for **${client.business_name || client.full_name}**${project ? `\nProject: ${project.name}` : ''}\nAmount: **Rs. ${inrValue(amount)}** · Payment: ${stageText}${dueAmount ? ` · Due: Rs. ${inrValue(dueAmount)}` : ''}${completed && project ? '\nProject will be marked Live and 100% complete.' : ''}\nNo line items. After creating it, use the upload icon on the invoice row to attach the image.`,
  );
}

function postCommand(text) {
  const platformMatch = text.match(/\b(instagram|linkedin|youtube|facebook|x)\b/i);
  const platform = platformMatch ? titleCase(platformMatch[1] === 'X' ? 'X' : platformMatch[1]) : 'Instagram';
  const date = parseDate(fieldAfter(text, ['date', 'on', 'for']) || text) || todayISO();
  const title =
    quoted(text) ||
    fieldAfter(text, ['about', 'post', 'reel', 'story', 'title']) ||
    text.match(/(?:schedule|add|create)\s+(?:an?\s+)?(?:post|reel|story)\s+(.+)$/i)?.[1] ||
    '';
  const cleanTitle = stripTrailing(title);
  if (!cleanTitle) return reply('What is the post about? Example: schedule Instagram post for 2026-12-05 about Auralis launch');

  return makeAction(
    'post.create',
    {
      title: titleCase(cleanTitle),
      platform,
      post_date: date,
      status: has(text, /publish|published/) ? 'published' : has(text, /schedule/) ? 'scheduled' : 'idea',
      notes: fieldAfter(text, ['notes', 'note']) || '',
    },
    `Add **${platform}** post for ${date}\n${titleCase(cleanTitle)}`,
  );
}

const company = (db, id) => (db.clients || []).find((client) => client.id === id)?.business_name || 'Unknown';

function listReply(type, db, text = '') {
  if (type === 'leads') {
    const status = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'].find((item) => text.includes(item));
    const items = (db.leads || []).filter((lead) => !status || lead.status === status).slice(0, 8);
    return reply(
      `Leads${status ? ` · ${status}` : ''}:\n${items.map((lead) => `• **${lead.company}** — ${lead.status} · ${(lead.services || []).join(' + ')}`).join('\n') || 'No leads yet.'}\n\nTry: "move Mariyam Beauty to contacted".`,
    );
  }
  if (type === 'invoices') {
    const items = (db.invoices || []).filter((invoice) => invoice.status !== 'paid').slice(0, 8);
    return reply(
      `Unpaid invoices:\n${items.map((invoice) => `• **${invoice.invoice_number}** — ${company(db, invoice.client_id)} · Rs. ${inrValue(invoiceTotals(invoice).total || invoice.amount)} · ${invoice.status}`).join('\n') || 'Nothing outstanding.'}\n\nTry: "mark ZS/2026-27/0003 as paid".`,
    );
  }
  if (type === 'projects') {
    const status = ['planning', 'in-progress', 'review', 'live', 'paused'].find((item) => text.includes(item));
    const items = (db.projects || []).filter((project) => (status ? project.status === status : project.status !== 'live')).slice(0, 8);
    return reply(
      `Projects${status ? ` · ${status}` : ' · open'}:\n${items.map((project) => `• **${project.name}** — ${project.progress}% · ${project.status}`).join('\n') || 'No projects.'}`,
    );
  }
  if (type === 'clients') {
    return reply(`Clients:\n${(db.clients || []).map((client) => `• **${client.business_name || client.full_name}** — ${client.full_name}${client.city ? ` · ${client.city}` : ''}`).join('\n')}`);
  }
  return reply('Try "show leads", "show invoices", "show projects" or "show clients".');
}

function statsReply(db) {
  const invoices = db.invoices || [];
  const outstanding = invoices
    .filter((invoice) => ['sent', 'overdue'].includes(invoice.status))
    .reduce((sum, invoice) => sum + (invoiceTotals(invoice).total || Number(invoice.amount) || 0), 0);
  const paid = invoices
    .filter((invoice) => invoice.status === 'paid')
    .reduce((sum, invoice) => sum + (invoiceTotals(invoice).total || Number(invoice.amount) || 0), 0);
  const newLeads = (db.leads || []).filter((lead) => lead.status === 'new').length;
  const active = (db.projects || []).filter((project) => ['planning', 'in-progress', 'review'].includes(project.status)).length;
  return reply(
    `Here is the current picture:\n• New leads: **${newLeads}**\n• Active projects: **${active}**\n• Outstanding: **Rs. ${inrValue(outstanding)}**\n• Paid to date: **Rs. ${inrValue(paid)}**\n• Total invoices: **${invoices.length}**`,
  );
}

function markPaidReply(text, db) {
  const invoice = findInvoice(db, text.replace(/mark|as|paid/gi, ' ').trim());
  if (!invoice) return reply('Which invoice should I mark paid? Use the invoice number, e.g. "mark ZS/2026-27/0003 as paid".');
  if (invoice.status === 'paid') return reply(`${invoice.invoice_number} is already marked paid.`);
  return makeAction(
    'invoice.paid',
    { id: invoice.id },
    `Mark **${invoice.invoice_number}** (${company(db, invoice.client_id)}) as paid?\nAmount: Rs. ${inrValue(invoiceTotals(invoice).total || invoice.amount)}`,
  );
}

function statusReply(text, db) {
  const statusMatch = text.match(/\b(new|contacted|qualified|proposal|won|lost|planning|in-progress|review|live|paused|draft|sent|paid|overdue)\b/i);
  if (!statusMatch) return reply('Which status? For example: move Mariyam Beauty to contacted.');
  const status = statusMatch[0].toLowerCase();
  const target = text
    .replace(/\b(?:move|set|update|change)\b/gi, ' ')
    .replace(/\bstatus\b/gi, ' ')
    .replace(/\b(?:to|as)\b/gi, ' ')
    .replace(new RegExp(`\\b${status}\\b`, 'gi'), ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const lead = findLead(db, target);
  if (lead) return makeAction('lead.status', { id: lead.id, status }, `Move lead **${lead.company}** to **${status}**?`);

  const project = findProject(db, target);
  if (project) return makeAction('project.status', { id: project.id, status }, `Move project **${project.name}** to **${status}**?`);

  const invoice = findInvoice(db, target);
  if (invoice) return makeAction('invoice.status', { id: invoice.id, status }, `Set invoice **${invoice.invoice_number}** to **${status}**?`);

  return reply(`I could not find a lead, project or invoice matching "${target}".`);
}

export function parseCommand(input, db) {
  const text = String(input || '').trim();
  const t = norm(text);
  if (!t) return reply('Type a command, or say "help".');

  if (has(t, /\b(help|commands|what can you do|how do i)\b/)) return reply(HELP_TEXT);

  if (has(t, /\b(backup|export backup|download backup)\b/)) {
    return { action: { type: 'backup', data: {} }, summary: 'Download a full JSON backup of the admin data?' };
  }

  if (has(t, /\bexport\b/) && has(t, /\b(excel|xlsx|clients|invoices|sheet)\b/)) {
    return { action: { type: 'export', data: {} }, summary: 'Download the Excel workbook with clients, invoices, items and summary?' };
  }

  if (has(t, /\b(show|list|view|what are|which)\b/) && has(t, /\bleads?\b/)) return listReply('leads', db, t);
  if (has(t, /\b(show|list|view|what are|which)\b/) && has(t, /\b(invoices?|outstanding|unpaid)\b/)) return listReply('invoices', db, t);
  if (has(t, /\b(show|list|view|what are|which)\b/) && has(t, /\bprojects?\b/)) return listReply('projects', db, t);
  if (has(t, /\b(show|list|view|what are|which)\b/) && has(t, /\bclients?\b/)) return listReply('clients', db, t);

  if (has(t, /\b(outstanding|revenue|how much|summary|overview|stats|numbers)\b/)) return statsReply(db);

  if (has(t, /\b(mark|set)\b/) && has(t, /\bpaid\b/)) return markPaidReply(text, db);

  if (has(t, /\b(move|set|update)\b/) && has(t, /\b(status|to|as)\b/)) return statusReply(text, db);

  if (has(t, /\b(add|create|new|make)\b/) && has(t, /\binvoice\b/)) return invoiceCommand(text, db);
  if (has(t, /\b(add|create|new)\b/) && has(t, /\bproject\b/)) return projectCommand(text, db);
  if (has(t, /\b(add|create|new)\b/) && has(t, /\blead\b/)) return leadCommand(text, db);
  if (has(t, /\b(add|create|new)\b/) && has(t, /\bclient\b/)) return clientCommand(text, db);
  if (has(t, /\b(add|schedule|create)\b/) && has(t, /\b(post|reel|story)\b/)) return postCommand(text);

  if (has(t, /\b(price|pricing|cost|charge|rate|how much|quote)\b/)) {
    return reply(
      `Our current pricing:\n\n• **Website creation** — Rs. 20,000 standard, Rs. 15,000 minimum\n• **Social media management** — Rs. 8,000 standard, Rs. 6,000 minimum\n• All other services are quoted separately.\n\nSay "minimum" in the command to use the lower option.`,
    );
  }

  return reply(
    'I did not catch that. Say "help" to see commands, or try:\n• add client …\n• add lead …\n• create project …\n• create invoice …\n• mark … as paid\n• export clients and invoices',
  );
}
