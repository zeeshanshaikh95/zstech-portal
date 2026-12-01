import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const envPath = fileURLToPath(new URL('../.env.local', import.meta.url));
const env = { ...process.env };
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    if (!line || line.trim().startsWith('#')) continue;
    const index = line.indexOf('=');
    if (index < 1) continue;
    env[line.slice(0, index).trim()] = line.slice(index + 1).trim();
  }
}

const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const demoEmails = ['glowbyparveen@zstech.space', 'bluemirror@zstech.space'];
const password = env.DEMO_TEMP_PASSWORD;

if (!password) throw new Error('Set DEMO_TEMP_PASSWORD in .env.local.');

const { data, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (error) throw error;

for (const email of demoEmails) {
  const user = data.users.find((item) => item.email?.toLowerCase() === email.toLowerCase());
  if (!user) {
    console.log(`Missing user: ${email}`);
    continue;
  }

  const { error: passwordError } = await supabase.auth.admin.updateUserById(user.id, { password });
  if (passwordError) throw passwordError;

  const { error: profileError } = await supabase
    .from('profiles')
    .update({ must_change_password: true, language: 'en', theme: 'dark' })
    .eq('id', user.id);
  if (profileError) throw profileError;

  const { error: threadError } = await supabase
    .from('chat_threads')
    .insert({ client_id: user.id })
    .select('id');
  if (threadError && !String(threadError.message).includes('duplicate')) {
    // The thread may already exist; that is fine.
  }

  const path = `${user.id}/welcome-to-your-portal.txt`;
  const content = new Blob([
    'Welcome to your ZS Tech client portal.\n\nThis file is here so you can test the download button. Your real files will appear here too.\n\nIf you need help, use the WhatsApp button or Chat with Your Manager.\n',
  ], { type: 'text/plain' });

  const { error: uploadError } = await supabase.storage
    .from('client-files')
    .upload(path, content, { upsert: true, contentType: 'text/plain' });
  if (uploadError) throw uploadError;

  const { data: existingFile } = await supabase
    .from('files')
    .select('id')
    .eq('client_id', user.id)
    .eq('storage_path', path)
    .maybeSingle();

  if (!existingFile) {
    const { error: fileError } = await supabase.from('files').insert({
      client_id: user.id,
      name: 'welcome-to-your-portal.txt',
      storage_path: path,
      mime_type: 'text/plain',
      size_bytes: content.size,
    });
    if (fileError) throw fileError;
  }

  console.log(`Reset ${email} to the demo temporary password and added a demo file.`);
}

console.log('Done. Both demo clients will be asked to create a new password on first login.');
