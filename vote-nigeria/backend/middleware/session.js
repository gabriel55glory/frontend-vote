// Simple session helper. Sessions are stored in the database
// (active_sessions table). A session token is just the phone number.
function getSessionPhone(req) {
  const auth = req.headers['x-session'] || req.headers['x-session-phone'];
  return auth || null;
}

async function getVoter(supabase, phone) {
  const { data: rv, error: rvErr } = await supabase
    .from('registered_voters')
    .select('id, phone, nin')
    .eq('phone', phone)
    .eq('is_active', true)
    .maybeSingle();

  if (rvErr || !rv) return null;

  const { data: citizen, error: cErr } = await supabase
    .from('citizens')
    .select('full_name, state, lga, is_admin')
    .eq('nin', rv.nin)
    .maybeSingle();

  if (cErr || !citizen) return null;

  return {
    id: rv.id,
    phone: rv.phone,
    nin: rv.nin,
    full_name: citizen.full_name,
    state: citizen.state,
    lga: citizen.lga,
    is_admin: citizen.is_admin,
  };
}

module.exports = { getSessionPhone, getVoter };
