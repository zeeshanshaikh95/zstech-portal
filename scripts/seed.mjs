import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import QRCode from 'qrcode';

const envPath = fileURLToPath(new URL('../.env.local', import.meta.url));
const qrPath = fileURLToPath(new URL('../src/assets/demo-upi-qr.png', import.meta.url));
const demoInvoicePath = fileURLToPath(new URL('../src/assets/demo-invoice.png', import.meta.url));

const env = { ...process.env };
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    if (!line || line.trim().startsWith('#')) continue;
    const index = line.indexOf('=');
    if (index < 1) continue;
    env[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  }
}

const supabaseUrl = env.SUPABASE_URL;
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
const adminEmail = env.ADMIN_EMAIL;
const adminPassword = env.ADMIN_TEMP_PASSWORD;
const demoPassword = env.DEMO_TEMP_PASSWORD;

if (!supabaseUrl || !serviceKey) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.');
if (!adminEmail || !adminPassword || !demoPassword) throw new Error('Set ADMIN_EMAIL, ADMIN_TEMP_PASSWORD and DEMO_TEMP_PASSWORD in .env.local.');

const supabase = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const now = new Date();
const day = (offset) => {
  const date = new Date(now);
  date.setDate(date.getDate() + offset);
  return date.toISOString().slice(0, 10);
};
const iso = (date) => date.toISOString();
const month = now.getMonth() + 1;
const year = now.getFullYear();
const previousMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
const previousMonth = previousMonthDate.getMonth() + 1;
const previousYear = previousMonthDate.getFullYear();

const publicImages = {
  salon: 'https://zstech.space/images/social-salon.jpg',
  glow: 'https://zstech.space/images/social-glow.jpg',
  face: 'https://zstech.space/images/social-face.jpg',
  hair: 'https://zstech.space/images/social-hair.jpg',
  oil: 'https://zstech.space/images/social-glow-oil.jpg',
  soap: 'https://zstech.space/images/social-glow-soap.jpg',
  shelf: 'https://zstech.space/images/social-bm-shelf.jpg',
  bottles: 'https://zstech.space/images/social-bm-bottles.jpg',
};

const demoInvoiceUrl = env.DEMO_INVOICE_URL || '/assets/demo-invoice.png';
const demoQrUrl = env.DEMO_QR_URL || '/assets/demo-upi-qr.png';

function log(message) {
  console.log(`• ${message}`);
}

async function listUsers() {
  const { data, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw error;
  return data.users;
}

async function ensureUser(email, password, metadata) {
  const users = await listUsers();
  const existing = users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
  if (existing) return { user: existing, created: false };

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: metadata,
  });
  if (error) throw error;
  return { user: data.user, created: true };
}

async function ensureProfile(user, role, fullName, businessName, forceChange) {
  const { data: existing, error: readError } = await supabase
    .from('profiles')
    .select('id, referral_code, must_change_password')
    .eq('id', user.id)
    .maybeSingle();
  if (readError) throw readError;

  if (!existing) {
    const code = crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
    const { error } = await supabase.from('profiles').insert({
      id: user.id,
      role,
      full_name: fullName,
      business_name: businessName,
      email: user.email,
      must_change_password: forceChange,
      referral_code: code,
    });
    if (error) throw error;
  } else {
    const { error } = await supabase
      .from('profiles')
      .update({ role, full_name: fullName, business_name: businessName, must_change_password: forceChange })
      .eq('id', user.id);
    if (error) throw error;
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();
  if (profileError) throw profileError;
  return profile;
}

async function ensureThread(clientId) {
  const { data: existing, error } = await supabase
    .from('chat_threads')
    .select('id')
    .eq('client_id', clientId)
    .maybeSingle();
  if (error) throw error;
  if (existing) return existing.id;

  const { data, error: insertError } = await supabase
    .from('chat_threads')
    .insert({ client_id: clientId })
    .select('id')
    .single();
  if (insertError) throw insertError;
  return data.id;
}

async function deleteDemoData(clientId) {
  for (const table of [
    'feedback',
    'queries',
    'chat_messages',
    'calendar_posts',
    'calendar_months',
    'calendar_reports',
    'invoices',
    'services',
    'referral_events',
    'files',
  ]) {
    const { error } = await supabase.from(table).delete().eq('client_id', clientId);
    if (error) throw error;
  }
}

async function addService(clientId, service) {
  const { data, error } = await supabase
    .from('services')
    .insert({ client_id: clientId, ...service })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

async function addInvoice(clientId, invoice) {
  const path = `${clientId}/demo-invoice.png`;
  const file = readFileSync(demoInvoicePath);
  const { error: uploadError } = await supabase.storage
    .from('invoices')
    .upload(path, file, { contentType: 'image/png', upsert: true });
  if (uploadError) throw uploadError;
  const { error } = await supabase.from('invoices').insert({
    client_id: clientId,
    ...invoice,
    due_amount: invoice.due_amount ?? (invoice.status === 'paid' ? 0 : invoice.amount),
    storage_path: path,
    file_name: 'demo-invoice.png',
    file_type: 'image',
    cloudinary_url: null,
  });
  if (error) throw error;
}

async function addCalendar(clientId, posts) {
  const { data: calendar, error } = await supabase
    .from('calendar_months')
    .insert({ client_id: clientId, month, year, status: 'shared' })
    .select('id')
    .single();
  if (error) throw error;

  const rows = posts.map((post) => ({
    calendar_id: calendar.id,
    client_id: clientId,
    ...post,
  }));
  const { error: postError } = await supabase.from('calendar_posts').insert(rows);
  if (postError) throw postError;

  const { error: reportError } = await supabase.from('calendar_reports').insert({
    client_id: clientId,
    month: previousMonth,
    year: previousYear,
    posts_count: 12,
    likes: 420,
    views: 12000,
    notes: 'Reels did best. Product close-ups got the most saves.',
  });
  if (reportError) throw reportError;
}

async function addChat(clientId, adminId, messages) {
  const threadId = await ensureThread(clientId);
  const rows = messages.map((message, index) => ({
    thread_id: threadId,
    client_id: clientId,
    sender_id: message.from === 'admin' ? adminId : clientId,
    sender_role: message.from === 'admin' ? 'admin' : 'client',
    body: message.body,
    read_by_admin: message.readByAdmin ?? true,
    read_by_client: message.readByClient ?? true,
    created_at: iso(new Date(Date.now() - (messages.length - index) * 60000)),
  }));
  const { error } = await supabase.from('chat_messages').insert(rows);
  if (error) throw error;
}

async function addFeedback(clientId, serviceId, rating, liked, improve) {
  const { error } = await supabase.from('feedback').insert({
    client_id: clientId,
    service_id: serviceId,
    rating,
    liked,
    improve,
  });
  if (error) throw error;
}

async function addReferral(clientId, event) {
  const { error } = await supabase.from('referral_events').insert({
    client_id: clientId,
    ...event,
  });
  if (error) throw error;
}

async function main() {
  log(`Seeding ${supabaseUrl}`);

  await QRCode.toFile(qrPath, 'upi://pay?pa=zstech@upi&pn=ZS%20Tech&cu=INR', {
    width: 600,
    margin: 2,
    color: { dark: '#0b1026', light: '#ffffff' },
  });
  log('Demo UPI QR generated');

  const admin = await ensureUser(adminEmail, adminPassword, {
    role: 'admin',
    full_name: 'ZS Tech Owner',
    business_name: 'ZS Tech',
    must_change_password: false,
  });
  await ensureProfile(admin.user, 'admin', 'ZS Tech Owner', 'ZS Tech', false);
  log(admin.created ? 'Admin account created' : 'Admin account already exists');

  const glowUser = await ensureUser('glowbyparveen@zstech.space', demoPassword, {
    role: 'client',
    full_name: 'Parveen',
    business_name: 'Glow by Parveen',
    must_change_password: true,
  });
  const glow = await ensureProfile(glowUser.user, 'client', 'Parveen', 'Glow by Parveen', glowUser.created);
  log(glowUser.created ? 'Glow by Parveen account created' : 'Glow by Parveen already exists');

  const blueUser = await ensureUser('bluemiror@zstech.space', demoPassword, {
    role: 'client',
    full_name: 'Blue Miror',
    business_name: 'Blue Miror',
    must_change_password: true,
  });
  const blue = await ensureProfile(blueUser.user, 'client', 'Blue Miror', 'Blue Miror', blueUser.created);
  log(blueUser.created ? 'Blue Miror account created' : 'Blue Miror already exists');

  await ensureThread(glow.id);
  await ensureThread(blue.id);
  await deleteDemoData(glow.id);
  await deleteDemoData(blue.id);

  // Glow by Parveen
  const glowSocial = await addService(glow.id, {
    service_type: 'social_media',
    name: 'Social Media Management',
    stage_index: 1,
    progress: 35,
    status: 'active',
    started_at: day(-10),
    expires_at: day(20),
    renewal_type: 'monthly',
  });
  const glowStore = await addService(glow.id, {
    service_type: 'ecommerce',
    name: 'Glow Online Store',
    stage_index: 2,
    progress: 55,
    status: 'active',
    started_at: day(-30),
    expires_at: day(300),
    renewal_type: 'yearly',
  });
  const glowBrand = await addService(glow.id, {
    service_type: 'brand_design',
    name: 'Brand Refresh',
    stage_index: 3,
    progress: 100,
    status: 'completed',
    started_at: day(-80),
    completed_at: day(-20),
    expires_at: day(345),
    renewal_type: 'yearly',
  });

  await addInvoice(glow.id, {
    service_id: glowStore,
    invoice_number: 'INV-2026-001',
    invoice_date: day(-45),
    due_date: day(-30),
    amount: 25000,
    status: 'paid',
    payment_stage: 'full',
    cloudinary_url: demoInvoiceUrl,
    file_type: 'image',
    notes: '50% before design, 50% after completion.',
    paid_at: iso(new Date(Date.now() - 28 * 86400000)),
  });
  await addInvoice(glow.id, {
    service_id: glowStore,
    invoice_number: 'INV-2026-002',
    invoice_date: day(-3),
    due_date: day(10),
    amount: 25000,
    status: 'sent',
    cloudinary_url: demoInvoiceUrl,
    file_type: 'image',
    notes: 'Final 50% after the store is fully complete.',
  });

  await addCalendar(glow.id, [
    { day: 3, title: 'New season, new glow', caption: 'A soft rose and herb reel for the new collection.', image_url: publicImages.glow, status: 'approved', approved_at: iso(new Date()) },
    { day: 7, title: 'How to use the rose soap', caption: 'A simple 20-second routine reel.', image_url: publicImages.soap, status: 'approved', approved_at: iso(new Date()) },
    { day: 12, title: 'Customer story: glowing skin', caption: 'A calm testimonial carousel.', image_url: publicImages.face, status: 'change_requested', client_comment: 'Please use a softer background and a shorter caption.' },
    { day: 18, title: 'Behind the handmade batch', caption: 'A quick process video from the studio.', image_url: publicImages.hair, status: 'pending' },
    { day: 24, title: 'Three oils, three routines', caption: 'A carousel comparing the oils.', image_url: publicImages.oil, status: 'pending' },
    { day: 28, title: 'Month-end thank you', caption: 'A warm thank-you story with a review screenshot.', image_url: publicImages.salon, status: 'pending' },
  ]);

  await addChat(glow.id, admin.user.id, [
    { from: 'admin', body: 'Welcome to ZS Tech, Parveen. This is your private chat with your manager. Ask us anything here.' },
    { from: 'client', body: 'Thank you. The rose soap reel looks good. Please keep the next one short.' },
    { from: 'admin', body: 'Noted. We will keep it under 20 seconds and send it for approval.' },
  ]);

  await addFeedback(glow.id, glowBrand, 5, 'The colours and the final logo files were perfect.', 'More packaging options would be nice.');
  await addReferral(glow.id, {
    business_name: 'Herb & Hue',
    contact_name: 'Ritika',
    deal_value: 0,
    status: 'joined',
    notes: 'Joined from Glow’s referral link.',
  });
  await addReferral(glow.id, {
    business_name: 'Mira Beauty',
    contact_name: 'Sana',
    deal_value: 50000,
    status: 'closed',
    notes: 'Website project closed. 10% bank payout due.',
  });

  // Blue Miror
  const blueWebsite = await addService(blue.id, {
    service_type: 'website',
    name: 'Blue Miror Website',
    stage_index: 1,
    progress: 30,
    status: 'active',
    started_at: day(-20),
    expires_at: day(330),
    renewal_type: 'yearly',
  });
  const blueSocial = await addService(blue.id, {
    service_type: 'social_media',
    name: 'Blue Miror Social',
    stage_index: 2,
    progress: 65,
    status: 'active',
    started_at: day(-45),
    expires_at: day(6),
    renewal_type: 'monthly',
  });
  const blueBrand = await addService(blue.id, {
    service_type: 'brand_design',
    name: 'Blue Miror Brand',
    stage_index: 3,
    progress: 100,
    status: 'completed',
    started_at: day(-100),
    completed_at: day(-40),
    expires_at: day(325),
    renewal_type: 'yearly',
  });
  await addService(blue.id, {
    service_type: 'ai_automation',
    name: 'AI Receptionist',
    stage_index: 1,
    progress: 40,
    status: 'stopped',
    started_at: day(-90),
    expires_at: day(-2),
    renewal_type: 'none',
  });

  await addInvoice(blue.id, {
    service_id: blueWebsite,
    invoice_number: 'INV-2026-003',
    invoice_date: day(-20),
    due_date: day(-5),
    amount: 40000,
    status: 'sent',
    cloudinary_url: demoInvoiceUrl,
    file_type: 'image',
    notes: '50% before design, 50% after completion.',
  });
  await addInvoice(blue.id, {
    service_id: blueWebsite,
    invoice_number: 'INV-2026-004',
    invoice_date: day(-60),
    due_date: day(-45),
    amount: 40000,
    status: 'paid',
    payment_stage: 'full',
    cloudinary_url: demoInvoiceUrl,
    file_type: 'image',
    notes: 'First 50% payment received. Thank you.',
    paid_at: iso(new Date(Date.now() - 43 * 86400000)),
  });

  await addCalendar(blue.id, [
    { day: 4, title: 'The unhurried salon', caption: 'A calm reel about the consultation experience.', image_url: publicImages.shelf, status: 'approved', approved_at: iso(new Date()) },
    { day: 9, title: 'Bridal glow checklist', caption: 'A carousel with the full bridal prep timeline.', image_url: publicImages.bottles, status: 'approved', approved_at: iso(new Date()) },
    { day: 14, title: 'Hair spa, explained', caption: 'A short explainer with the stylist.', image_url: publicImages.hair, status: 'pending' },
    { day: 21, title: 'Before and after: balayage', caption: 'A client transformation reel.', image_url: publicImages.salon, status: 'pending' },
  ]);

  await addChat(blue.id, admin.user.id, [
    { from: 'admin', body: 'Welcome to ZS Tech, Blue Miror. This is your private chat with your manager.' },
    { from: 'client', body: 'Can we change the home page photo? I don’t like the current one.', readByAdmin: false },
  ]);

  await supabase.from('queries').insert({
    client_id: blue.id,
    service_id: blueWebsite,
    subject: 'Change the home page photo',
    body: 'I don’t like the current photo. Can we use the salon shelf photo instead?',
    status: 'open',
  });

  await addFeedback(blue.id, blueBrand, 5, 'The brand feels calm and expensive. Exactly what we wanted.', 'Maybe add a social media template pack.');
  await addReferral(blue.id, {
    business_name: 'Auralis',
    contact_name: 'Nisha',
    deal_value: 80000,
    status: 'paid',
    notes: 'Referred deal closed and paid. 10% sent to bank.',
  });

  await supabase.from('admin_settings').upsert({
    id: 1,
    business_name: 'ZS Tech',
    gstin: '',
    invoice_prefix: 'ZS/2026-27/',
    next_invoice_number: 5,
    default_tax_rate: 18,
    bank_name: '',
    account_name: '',
    account_number: '',
    ifsc: '',
    terms: 'Payment due within 14 days. Please include the invoice number with your transfer.',
    postiz_url: 'https://app.postiz.com',
    quote_pricing: {
      'Custom Websites': { standard: 20000, minimum: 15000 },
      'Social Media': { standard: 8000, minimum: 6000 },
    },
  }, { onConflict: 'id' });

  await Promise.all([
    supabase.from('leads').delete().neq('id', '00000000-0000-0000-0000-000000000000'),
    supabase.from('projects').delete().neq('id', '00000000-0000-0000-0000-000000000000'),
    supabase.from('social_posts').delete().neq('id', '00000000-0000-0000-0000-000000000000'),
    supabase.from('site_content').delete().neq('id', '00000000-0000-0000-0000-000000000000'),
  ]);

  await supabase.from('leads').insert([
    { company: 'Mariyam Beauty', contact_name: 'Amrin', phone: '9000000010', email: 'amrin@mariyam.in', services: ['Custom Websites', 'Social Media'], source: 'Instagram', status: 'new', follow_up: day(3), quote_tier: 'standard', budget: 28000, notes: 'Wants a new site and reels.' },
    { company: 'Black Swan Studio', contact_name: 'Rhea', phone: '9000000011', email: 'rhea@blackswan.in', services: ['Social Media', 'SEO & Growth'], source: 'Referral', status: 'contacted', follow_up: day(7), quote_tier: 'minimum', budget: 14000, notes: 'Referred by Blue Miror.' },
    { company: 'UV Interiors', contact_name: 'Karan', phone: '9000000012', email: 'karan@uv.in', services: ['Business Apps', 'Custom Systems'], source: 'Website', status: 'proposal', follow_up: day(10), quote_tier: 'standard', budget: 0, notes: 'Needs a quotation app. Custom quote.' },
  ]);

  const { data: seededProjects } = await supabase.from('projects').insert([
    { client_id: glow.id, service_id: glowStore, name: 'Glow storefront', services: ['Custom Websites', 'Social Media'], budget: 28000, quote_tier: 'standard', start_date: day(-30), due_date: day(12), description: 'Store design, product pages and launch content.', status: 'in-progress', progress: 55 },
    { client_id: blue.id, service_id: blueWebsite, name: 'Blue Miror website', services: ['Custom Websites'], budget: 20000, quote_tier: 'minimum', start_date: day(-20), due_date: day(-2), description: 'Salon website with booking enquiry form.', status: 'in-progress', progress: 30 },
  ]).select('id,client_id');
  for (const project of seededProjects || []) {
    await supabase.from('invoices').update({ project_id: project.id }).eq('client_id', project.client_id).is('project_id', null);
  }

  await supabase.from('social_posts').insert([
    { title: 'Glow new season reel', platform: 'Instagram', post_date: day(2), status: 'scheduled', notes: 'Product close-ups and a soft voiceover.' },
    { title: 'Blue Miror bridal carousel', platform: 'Instagram', post_date: day(5), status: 'draft', notes: 'Use the approved testimonial.' },
    { title: 'ZS Tech case study', platform: 'LinkedIn', post_date: day(-4), status: 'published', notes: 'Posted and performing well.' },
  ]);

  await supabase.from('site_content').insert([
    { kind: 'services', title: 'Custom Websites', subtitle: 'Fast, mobile-first business websites', body: 'Design, build and launch a website that loads fast and turns visitors into enquiries.', sort_order: 1 },
    { kind: 'services', title: 'Business Apps', subtitle: 'Apps that replace spreadsheets and WhatsApp chaos', body: 'Customer and internal apps built around how your business actually works.', sort_order: 2 },
    { kind: 'services', title: 'Social Media', subtitle: 'Content, calendars and approvals', body: 'Monthly content plans, reels and reports, approved through your portal.', sort_order: 3 },
    { kind: 'services', title: 'SEO & Growth', subtitle: 'Be found by the right customers', body: 'Technical SEO, local search and content that compounds over time.', sort_order: 4 },
    { kind: 'testimonials', title: 'Glow by Parveen', subtitle: 'Handmade skincare, Mumbai', body: 'The portal makes approvals and invoices simple. We always know what is happening next.', sort_order: 1 },
    { kind: 'testimonials', title: 'Blue Miror', subtitle: 'Salon and studio, Hyderabad', body: 'Clear updates, calm communication and work that looks expensive.', sort_order: 2 },
    { kind: 'faqs', title: 'How do payments work?', subtitle: '', body: 'Invoices are paid by UPI. Scan the QR in your portal and the owner marks it paid after checking the bank.', sort_order: 1 },
    { kind: 'faqs', title: 'How do I approve content?', subtitle: '', body: 'Open Calendar in your portal, tap a post and choose Approve or Ask for change.', sort_order: 2 },
  ]);

  await supabase
    .from('public_settings')
    .update({
      whatsapp_number: '+919869706422',
      manager_display: 'Manager',
      updated_at: new Date().toISOString(),
    })
    .eq('id', 1);

  await supabase
    .from('private_settings')
    .update({
      upi_id: 'zstech@upi',
      upi_qr_url: demoQrUrl,
      updated_at: new Date().toISOString(),
    })
    .eq('id', 1);

  console.log('');
  log('Done');
  console.log('Admin:', adminEmail);
  console.log('Demo clients: glowbyparveen@zstech.space, bluemiror@zstech.space');
  console.log('Demo temp password: see DEMO_TEMP_PASSWORD in .env.local');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

