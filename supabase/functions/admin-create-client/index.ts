import { createClient } from 'npm:@supabase/supabase-js@2';

const allowedOrigins = new Set([
  'https://my.zstech.space',
  'http://localhost:4321',
  'http://127.0.0.1:4321',
]);

const corsHeadersFor = (req: Request) => {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': allowedOrigins.has(origin) ? origin : 'https://my.zstech.space',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Vary': 'Origin',
  };
};

const json = (body: unknown, status = 200, corsHeaders: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersFor(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');

  if (!supabaseUrl || !serviceKey || !anonKey) {
    return json({ error: 'Server is not configured.' }, 500, corsHeaders);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return json({ error: 'Please sign in again.' }, 401, corsHeaders);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) {
    return json({ error: 'Please sign in again.' }, 401, corsHeaders);
  }

  const admin = createClient(supabaseUrl, serviceKey);

  const { data: profile } = await admin
    .from('profiles')
    .select('role')
    .eq('id', userData.user.id)
    .single();

  if (profile?.role !== 'admin') {
    return json({ error: 'Only the owner can create clients.' }, 403, corsHeaders);
  }

  let payload: {
    email?: string;
    password?: string;
    full_name?: string;
    business_name?: string;
    phone?: string;
    address?: string;
    city?: string;
    state?: string;
    gstin?: string;
    notes?: string;
    services?: string[];
  };

  try {
    payload = await req.json();
  } catch {
    return json({ error: 'Invalid request.' }, 400, corsHeaders);
  }

  const email = payload.email?.trim().toLowerCase();
  const password = payload.password ?? '';
  const fullName = payload.full_name?.trim() ?? '';
  const businessName = payload.business_name?.trim() ?? '';
  const phone = payload.phone?.trim() ?? '';
  const address = payload.address?.trim() ?? '';
  const city = payload.city?.trim() ?? '';
  const state = payload.state?.trim() ?? '';
  const gstin = payload.gstin?.trim() ?? '';
  const notes = payload.notes?.trim() ?? '';
  const services = Array.isArray(payload.services) ? payload.services.filter(Boolean) : [];

  if (!email || !password || !fullName || !businessName) {
    return json({ error: 'Email, password, name and business name are required.' }, 400, corsHeaders);
  }

  if (password.length < 8) {
    return json({ error: 'The temporary password must be at least 8 characters.' }, 400, corsHeaders);
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      full_name: fullName,
      business_name: businessName,
      phone,
      role: 'client',
      must_change_password: true,
    },
  });

  if (createError) {
    return json({ error: createError.message }, 400, corsHeaders);
  }

  const clientId = created.user.id;

  await admin
    .from('profiles')
    .update({ address, city, state, gstin, notes, services })
    .eq('id', clientId);

  const { data: thread } = await admin
    .from('chat_threads')
    .select('id')
    .eq('client_id', clientId)
    .maybeSingle();

  if (thread) {
    await admin.from('chat_messages').insert({
      thread_id: thread.id,
      client_id: clientId,
      sender_id: userData.user.id,
      sender_role: 'admin',
      body: 'Welcome to ZS Tech. This is your private chat with your manager. Ask us anything here.',
    });
  }

  return json({
    user: {
      id: clientId,
      email,
      full_name: fullName,
      business_name: businessName,
      phone,
      address,
      city,
      state,
      gstin,
      notes,
      services,
    },
  }, 200, corsHeaders);
});
