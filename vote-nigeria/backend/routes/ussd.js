// ============================================================
//  USSD ENDPOINT — simulates *347#
//  Works just like the site: register, list elections, vote.
//  The frontend has a phone-like dialer that POSTs here.
// ============================================================
const express = require('express');
const router = express.Router();
const supabase = require('../db');
const { getVoter } = require('../middleware/session');

// Helper: format a USSD menu
function menu(text, terminate = false) {
  return { text, terminate };
}

router.post('/', async (req, res) => {
  let { sessionId, phoneNumber, text } = req.body;
  text = (text || '').split('*').filter(Boolean); // each "*" = a menu step
  const step = text.length;

  try {
    // ---- LEVEL 0: Welcome ----
    if (step === 0) {
      return res.json(
        menu(
          'Welcome to Vote Nigeria\n' +
            '1. Register / Login\n' +
            '2. Vote in an election\n' +
            '3. Check election results\n' +
            '4. Exit'
        )
      );
    }

    const choice = text[0];

    // ---- 1. REGISTER / LOGIN ----
    if (choice === '1') {
      if (step === 1) {
        return res.json(menu('Enter your phone number:'));
      }
      if (step === 2) {
        const phone = text[1].replace(/\s/g, '');
        const { data: byPhone1 } = await supabase
          .from('citizens')
          .select('*')
          .eq('phone1', phone)
          .maybeSingle();
        const { data: byPhone2 } = byPhone1
          ? { data: null }
          : await supabase.from('citizens').select('*').eq('phone2', phone).maybeSingle();
        const citizen = byPhone1 || byPhone2;
        if (!citizen)
          return res.json(menu("Oops looks like this number hasn't been registered.", true));

        const { data: sess } = await supabase
          .from('active_sessions')
          .select('*')
          .eq('nin', citizen.nin)
          .maybeSingle();
        if (sess && sess.phone !== phone) {
          return res.json(menu('This NIN is already active on another number.', true));
        }
        await supabase.from('registered_voters').upsert(
          { phone, nin: citizen.nin, is_active: true },
          { onConflict: 'phone' }
        );
        await supabase.from('active_sessions').upsert(
          { nin: citizen.nin, phone, started_at: new Date().toISOString() },
          { onConflict: 'nin' }
        );
        return res.json(
          menu(
            `Registration successful!\nName: ${citizen.full_name}\nState: ${citizen.state}\nLGA: ${citizen.lga}\nYou can now vote.`,
            true
          )
        );
      }
    }

    // ---- 2. VOTE ----
    if (choice === '2') {
      // Need a session
      const phone = req.body.phoneNumber;
      // On real USSD the telco passes the caller's number; for our demo
      // the dialer sends it. We try to find an active session for it.
      const voter = await getVoter(supabase, phone);
      if (!voter) {
        return res.json(menu('Please register first (option 1).', true));
      }
      const { data: allElections } = await supabase
        .from('elections')
        .select('*')
        .eq('status', 'ongoing')
        .order('id');
      const elections = (allElections || []).filter(
        (e) =>
          e.type === 'president' ||
          (e.type === 'governor' && e.state === voter.state) ||
          (e.type === 'lga' && e.lga === voter.lga)
      );
      if (elections.length === 0) return res.json(menu('No elections available right now.', true));

      if (step === 1) {
        let menuText = 'Select election:\n';
        elections.forEach((e, i) => {
          menuText += `${i + 1}. ${e.title}\n`;
        });
        return res.json(menu(menuText));
      }

      const eIdx = parseInt(text[1], 10) - 1;
      const election = elections[eIdx];
      if (!election) return res.json(menu('Invalid selection.', true));

      // Already voted?
      const { data: v } = await supabase
        .from('votes')
        .select('id')
        .eq('voter_nin', voter.nin)
        .eq('election_id', election.id)
        .maybeSingle();
      if (v) return res.json(menu('You have already voted in this election.', true));

      const { data: cands } = await supabase
        .from('candidates')
        .select('*')
        .eq('election_id', election.id)
        .order('id');
      if (!cands || cands.length === 0) return res.json(menu('No candidates yet.', true));

      if (step === 2) {
        let menuText = `${election.title}\nSelect candidate:\n`;
        cands.forEach((c, i) => {
          menuText += `${i + 1}. ${c.name} (${c.party})\n`;
        });
        return res.json(menu(menuText));
      }

      const cIdx = parseInt(text[2], 10) - 1;
      const cand = cands[cIdx];
      if (!cand) return res.json(menu('Invalid candidate.', true));

      await supabase.from('votes').insert({
        voter_nin: voter.nin,
        election_id: election.id,
        candidate_id: cand.id,
      });
      const { data: current } = await supabase
        .from('candidates')
        .select('votes')
        .eq('id', cand.id)
        .maybeSingle();
      if (current) {
        await supabase
          .from('candidates')
          .update({ votes: Number(current.votes) + 1 })
          .eq('id', cand.id);
      }

      return res.json(menu(`Vote cast for ${cand.name} (${cand.party}). Thank you!`, true));
    }

    // ---- 3. RESULTS ----
    if (choice === '3') {
      const { data: e } = await supabase.from('elections').select('*').order('id');
      if (!e || e.length === 0) return res.json(menu('No elections.', true));

      if (step === 1) {
        let menuText = 'Select election to view results:\n';
        e.forEach((x, i) => {
          menuText += `${i + 1}. ${x.title}\n`;
        });
        return res.json(menu(menuText));
      }
      const eIdx = parseInt(text[1], 10) - 1;
      const election = e[eIdx];
      if (!election) return res.json(menu('Invalid.', true));
      const { data: c } = await supabase
        .from('candidates')
        .select('*')
        .eq('election_id', election.id)
        .order('votes', { ascending: false });
      let txt = `${election.title} Results:\n`;
      (c || []).forEach((x) => {
        txt += `${x.name} (${x.party}): ${x.votes}\n`;
      });
      return res.json(menu(txt, true));
    }

    // ---- 4. EXIT ----
    if (choice === '4') return res.json(menu('Goodbye.', true));

    return res.json(menu('Invalid option.', true));
  } catch (err) {
    console.error('ussd error', err);
    res.json(menu('Service error. Try again.', true));
  }
});

module.exports = router;
