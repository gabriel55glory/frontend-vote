// Optional helper: verifies Supabase connectivity and lists seeded citizens.
// Schema and seed data should be applied once in the Supabase SQL Editor
// (run database/schema.sql). This script no longer uses a Postgres connection string.
const supabase = require('../backend/db');

(async () => {
  try {
    const { data, error } = await supabase
      .from('citizens')
      .select('nin, full_name, state, lga, phone1, phone2, is_admin');
    if (error) throw error;
    console.log('Supabase connected. Citizens currently in the database:');
    (data || []).forEach((c) => {
      console.log(
        `  ${c.full_name} | ${c.phone1} / ${c.phone2} | NIN ${c.nin} | ${c.state}, ${c.lga} | admin=${c.is_admin}`
      );
    });
    if (!data || data.length === 0) {
      console.log('No citizens found. Run database/schema.sql in the Supabase SQL Editor.');
    }
    process.exit(0);
  } catch (e) {
    console.error('Init check failed:', e.message);
    console.error('Ensure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set.');
    process.exit(1);
  }
})();
