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
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !serviceKey || !anonKey) return json({ error: 'Server is not configured.' }, 500, corsHeaders);

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return json({ error: 'Please sign in again.' }, 401, corsHeaders);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Please sign in again.' }, 401, corsHeaders);

  const admin = createClient(supabaseUrl, serviceKey);
  const { data: profile } = await admin
    .from('profiles')
    .select('role')
    .eq('id', userData.user.id)
    .single();
  if (profile?.role !== 'admin') return json({ error: 'Only the owner can delete clients.' }, 403, corsHeaders);

  let payload: { client_id?: string };
  try {
    payload = await req.json();
  } catch {
    return json({ error: 'Invalid request.' }, 400, corsHeaders);
  }

  const clientId = payload.client_id;
  if (!clientId) return json({ error: 'Choose a client first.' }, 400, corsHeaders);
  if (clientId === userData.user.id) return json({ error: 'You cannot delete your own admin account.' }, 400, corsHeaders);

  const { data: target } = await admin
    .from('profiles')
    .select('role')
    .eq('id', clientId)
    .maybeSingle();
  if (!target) return json({ error: 'Client not found.' }, 404, corsHeaders);
  if (target.role === 'admin') return json({ error: 'Admin accounts cannot be deleted here.' }, 400, corsHeaders);

  const { error } = await admin.auth.admin.deleteUser(clientId);
  if (error) return json({ error: error.message }, 400, corsHeaders);

  return json({ ok: true }, 200, corsHeaders);
});
