// Supabase client for the backend.
// Uses SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (falls back to publishable key).
// No direct Postgres connection string (DATABASE_URL) is required.
const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl) {
  console.warn('SUPABASE_URL is not set. Add it in your environment.');
}
if (!serviceKey && !publishableKey) {
  console.warn('Neither SUPABASE_SERVICE_ROLE_KEY nor SUPABASE_PUBLISHABLE_KEY is set.');
}

// Prefer the service role key on the server so RLS is bypassed for admin/API work.
// Never put the service role key in frontend code.
const key = serviceKey || publishableKey;

const supabase = createClient(supabaseUrl || '', key || '', {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

module.exports = supabase;
