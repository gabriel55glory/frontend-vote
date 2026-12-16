const express = require('express');
const router = express.Router();
const supabase = require('../db');
const { getSessionPhone, getVoter } = require('../middleware/session');

// REGISTER  — user enters only a phone number. Backend looks up the NIN
// behind that number from the citizens (NIN server) table. If the NIN is
// already actively registered (a session exists), reject to stop multiple
// votes from one NIN.
router.post('/register', async (req, res) => {
  const { phone } = req.body;
  if (!phone) return res.status(400).json({ error: 'Phone number required' });

  try {
    // 1. Look up the citizen whose phone1 or phone2 matches.
    const { data: byPhone1 } = await supabase
      .from('citizens')
      .select('*')
      .eq('phone1', phone)
      .maybeSingle();
    const { data: byPhone2 } = byPhone1
      ? { data: null }
      : await supabase.from('citizens').select('*').eq('phone2', phone).maybeSingle();
    const citizen = byPhone1 || byPhone2;

    if (!citizen) {
      return res.json({ found: false, message: "Oops looks like this number hasn't been registered" });
    }

    // 2. Check whether this NIN already has an active session.
    const { data: sess } = await supabase
      .from('active_sessions')
      .select('*')
      .eq('nin', citizen.nin)
      .maybeSingle();
    if (sess) {
      return res.json({
        found: false,
        message: 'This NIN is already logged in on another phone number. You cannot register twice.',
      });
    }

    // 3. Register the voter (or reactivate an old row).
    await supabase.from('registered_voters').upsert(
      { phone, nin: citizen.nin, is_active: true },
      { onConflict: 'phone' }
    );

    // 4. Start an active session for this NIN.
    await supabase.from('active_sessions').upsert(
      { nin: citizen.nin, phone, started_at: new Date().toISOString() },
      { onConflict: 'nin' }
    );

    // 5. Return masked NIN + details for the confirmation dialog.
    const masked = citizen.nin.slice(0, 4) + '******' + citizen.nin.slice(-2);
    res.json({
      found: true,
      name: citizen.full_name,
      nin_masked: masked,
      state: citizen.state,
      lga: citizen.lga,
      phone,
      is_admin: citizen.is_admin,
    });
  } catch (e) {
    console.error('register error', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// LOGIN — same flow as register but for returning users.
router.post('/login', async (req, res) => {
  const { phone } = req.body;
  if (!phone) return res.status(400).json({ error: 'Phone required' });
  try {
    const { data: byPhone1 } = await supabase
      .from('citizens')
      .select('*')
      .eq('phone1', phone)
      .maybeSingle();
    const { data: byPhone2 } = byPhone1
      ? { data: null }
      : await supabase.from('citizens').select('*').eq('phone2', phone).maybeSingle();
    const citizen = byPhone1 || byPhone2;

    if (!citizen) return res.json({ found: false, message: 'Number not found' });

    await supabase.from('registered_voters').upsert(
      { phone, nin: citizen.nin, is_active: true },
      { onConflict: 'phone' }
    );
    await supabase.from('active_sessions').upsert(
      { nin: citizen.nin, phone, started_at: new Date().toISOString() },
      { onConflict: 'nin' }
    );
    res.json({
      found: true,
      name: citizen.full_name,
      state: citizen.state,
      lga: citizen.lga,
      phone,
      is_admin: citizen.is_admin,
    });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// CHANGE PHONE — warn that any votes in an ongoing election will be cancelled.
router.post('/change-phone', async (req, res) => {
  const { oldPhone, newPhone } = req.body;
  if (!oldPhone || !newPhone)
    return res.status(400).json({ error: 'Both numbers required' });

  try {
    const voter = await getVoter(supabase, oldPhone);
    if (!voter) return res.status(404).json({ error: 'Not logged in' });

    // Does newPhone belong to the same NIN?
    const { data: byPhone1 } = await supabase
      .from('citizens')
      .select('*')
      .eq('phone1', newPhone)
      .eq('nin', voter.nin)
      .maybeSingle();
    const { data: byPhone2 } = byPhone1
      ? { data: null }
      : await supabase
          .from('citizens')
          .select('*')
          .eq('phone2', newPhone)
          .eq('nin', voter.nin)
          .maybeSingle();
    if (!byPhone1 && !byPhone2)
      return res.json({ ok: false, message: 'The new number is not linked to your NIN.' });

    // Find ongoing elections this voter voted in -> cancel those votes.
    const { data: votes } = await supabase
      .from('votes')
      .select('id, election_id, candidate_id')
      .eq('voter_nin', voter.nin);

    let cancelled = 0;
    if (votes && votes.length) {
      const electionIds = votes.map((v) => v.election_id);
      const { data: ongoing } = await supabase
        .from('elections')
        .select('id')
        .in('id', electionIds)
        .eq('status', 'ongoing');
      const ongoingIds = new Set((ongoing || []).map((e) => e.id));

      for (const v of votes) {
        if (!ongoingIds.has(v.election_id)) continue;
        // Decrement candidate vote count
        const { data: cand } = await supabase
          .from('candidates')
          .select('votes')
          .eq('id', v.candidate_id)
          .maybeSingle();
        if (cand) {
          await supabase
            .from('candidates')
            .update({ votes: Math.max(0, Number(cand.votes) - 1) })
            .eq('id', v.candidate_id);
        }
        await supabase.from('votes').delete().eq('id', v.id);
        cancelled += 1;
      }
    }

    // Mark old phone inactive.
    await supabase.from('registered_voters').update({ is_active: false }).eq('phone', oldPhone);
    // Activate new phone.
    await supabase.from('registered_voters').upsert(
      { phone: newPhone, nin: voter.nin, is_active: true },
      { onConflict: 'phone' }
    );
    // Update session.
    await supabase.from('active_sessions').update({ phone: newPhone }).eq('nin', voter.nin);

    res.json({
      ok: true,
      cancelledVotes: cancelled,
      newPhone,
      message: `Phone changed. ${cancelled} ongoing vote(s) cancelled. You have been logged out.`,
    });
  } catch (e) {
    console.error('change-phone', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// LOGOUT
router.post('/logout', async (req, res) => {
  const phone = getSessionPhone(req);
  if (!phone) return res.json({ ok: true });
  try {
    const voter = await getVoter(supabase, phone);
    if (voter) {
      await supabase.from('active_sessions').delete().eq('nin', voter.nin);
      await supabase.from('registered_voters').update({ is_active: false }).eq('phone', phone);
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// CURRENT VOTER
router.get('/me', async (req, res) => {
  const phone = getSessionPhone(req);
  if (!phone) return res.json({ voter: null });
  const voter = await getVoter(supabase, phone);
  res.json({ voter });
});

module.exports = router;
