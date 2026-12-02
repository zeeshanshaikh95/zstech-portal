import { createClient } from 'npm:@supabase/supabase-js@2';
import { Client } from 'npm:pg@8';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

const makePassword = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  let out = 'ZS-';
  for (const byte of bytes) out += alphabet[byte % alphabet.length];
  return out;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const dbUrl = Deno.env.get('SUPABASE_DB_URL');
  if (!supabaseUrl || !serviceKey || !anonKey || !dbUrl) return json({ error: 'Server is not configured.' }, 500);

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return json({ error: 'Please sign in again.' }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Please sign in again.' }, 401);

  const admin = createClient(supabaseUrl, serviceKey);
  const { data: profile } = await admin
    .from('profiles')
    .select('role')
    .eq('id', userData.user.id)
    .single();
  if (profile?.role !== 'admin') return json({ error: 'Only the owner can reset client passwords.' }, 403);

  let payload: { client_id?: string; password?: string };
  try {
    payload = await req.json();
  } catch {
    return json({ error: 'Invalid request.' }, 400);
  }

  const clientId = payload.client_id;
  if (!clientId) return json({ error: 'Choose a client first.' }, 400);

  const { data: target } = await admin
    .from('profiles')
    .select('role,email')
    .eq('id', clientId)
    .maybeSingle();
  if (!target) return json({ error: 'Client not found.' }, 404);
  if (target.role === 'admin') return json({ error: 'Admin accounts cannot be reset here.' }, 400);

  const password = payload.password?.trim() || makePassword();
  if (password.length < 8) return json({ error: 'The temporary password must be at least 8 characters.' }, 400);

  const { error: authError } = await admin.auth.admin.updateUserById(clientId, {
    password,
    email_confirm: true,
  });
  if (authError) return json({ error: authError.message }, 400);

  await admin
    .from('profiles')
    .update({ must_change_password: true, force_logout_at: new Date().toISOString() })
    .eq('id', clientId);

  const db = new Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
  try {
    await db.connect();
    await db.query('delete from auth.refresh_tokens where user_id = $1', [clientId]);
    await db.query('delete from auth.sessions where user_id = $1', [clientId]);
    await db.end();
  } catch (error) {
    try { await db.end(); } catch { /* ignore */ }
    console.error('session revoke failed', error);
  }

  return json({ ok: true, password, email: target.email });
});
