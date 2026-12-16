const express = require('express');
const router = express.Router();
const supabase = require('../db');
const { getVoter } = require('../middleware/session');

// LIST elections available to this voter.
// - presidential: everyone
// - governor: only voters whose state matches
// - lga: only voters whose lga matches
router.get('/', async (req, res) => {
  const phone = req.headers['x-session'];
  const voter = phone ? await getVoter(supabase, phone) : null;

  try {
    const { data: all, error } = await supabase
      .from('elections')
      .select('*')
      .eq('status', 'ongoing')
      .order('id');
    if (error) throw error;

    let elections = all || [];
    if (voter) {
      elections = elections.filter(
        (e) =>
          e.type === 'president' ||
          (e.type === 'governor' && e.state === voter.state) ||
          (e.type === 'lga' && e.lga === voter.lga)
      );
    }
    res.json({ elections });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET a single election with its candidates
router.get('/:id', async (req, res) => {
  const phone = req.headers['x-session'];
  const voter = phone ? await getVoter(supabase, phone) : null;
  try {
    const { data: election, error } = await supabase
      .from('elections')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) throw error;
    if (!election) return res.status(404).json({ error: 'Not found' });

    // Enforce state/lga scoping
    if (voter) {
      if (election.type === 'governor' && election.state !== voter.state)
        return res.status(403).json({ error: 'You can only vote in your state.' });
      if (election.type === 'lga' && election.lga !== voter.lga)
        return res.status(403).json({ error: 'You can only vote in your LGA.' });
    }

    const { data: candidates } = await supabase
      .from('candidates')
      .select('id, name, party, logo_url, votes')
      .eq('election_id', election.id)
      .order('id');

    // Has the voter already voted?
    let voted = false;
    if (voter) {
      const { data: v } = await supabase
        .from('votes')
        .select('id')
        .eq('voter_nin', voter.nin)
        .eq('election_id', election.id)
        .maybeSingle();
      voted = !!v;
    }

    res.json({ election, candidates: candidates || [], voted });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// CAST a vote
router.post('/:id/vote', async (req, res) => {
  const phone = req.headers['x-session'];
  if (!phone) return res.status(401).json({ error: 'Not logged in' });
  const voter = await getVoter(supabase, phone);
  if (!voter) return res.status(401).json({ error: 'Not logged in' });

  const { candidateId } = req.body;
  if (!candidateId) return res.status(400).json({ error: 'Candidate required' });

  try {
    const { data: election } = await supabase
      .from('elections')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (!election) return res.status(404).json({ error: 'Election not found' });
    if (election.status !== 'ongoing')
      return res.json({ ok: false, message: 'This election has ended.' });
    if (new Date() > new Date(election.end_time))
      return res.json({ ok: false, message: 'This election has ended.' });

    if (election.type === 'governor' && election.state !== voter.state)
      return res.status(403).json({ error: 'Not your state' });
    if (election.type === 'lga' && election.lga !== voter.lga)
      return res.status(403).json({ error: 'Not your LGA' });

    // Already voted?
    const { data: existing } = await supabase
      .from('votes')
      .select('id')
      .eq('voter_nin', voter.nin)
      .eq('election_id', election.id)
      .maybeSingle();
    if (existing)
      return res.json({ ok: false, message: 'You have already voted in this election.' });

    // Insert vote and bump candidate count.
    const { error: voteErr } = await supabase.from('votes').insert({
      voter_nin: voter.nin,
      election_id: election.id,
      candidate_id: candidateId,
    });
    if (voteErr) throw voteErr;

    const { data: cand } = await supabase
      .from('candidates')
      .select('votes')
      .eq('id', candidateId)
      .maybeSingle();
    if (cand) {
      await supabase
        .from('candidates')
        .update({ votes: Number(cand.votes) + 1 })
        .eq('id', candidateId);
    }

    res.json({ ok: true, message: 'Vote cast successfully.' });
  } catch (e) {
    console.error('vote error', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// RESULTS for an election (or all ended elections)
router.get('/results/:id', async (req, res) => {
  try {
    if (req.params.id === 'all') {
      // Handled by the route below if registered first; fallback here.
      const { data: elections } = await supabase.from('elections').select('*').order('id');
      const out = [];
      for (const el of elections || []) {
        const { data: candidates } = await supabase
          .from('candidates')
          .select('id, name, party, logo_url, votes')
          .eq('election_id', el.id)
          .order('votes', { ascending: false });
        const list = candidates || [];
        const total = list.reduce((s, x) => s + Number(x.votes), 0);
        out.push({
          election: el,
          candidates: list,
          total,
          winner: list[0] || null,
        });
      }
      return res.json({ results: out });
    }

    const { data: election } = await supabase
      .from('elections')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (!election) return res.status(404).json({ error: 'Not found' });
    const { data: candidates } = await supabase
      .from('candidates')
      .select('id, name, party, logo_url, votes')
      .eq('election_id', election.id)
      .order('votes', { ascending: false });
    const list = candidates || [];
    const total = list.reduce((s, x) => s + Number(x.votes), 0);
    const winner = list[0] || null;
    res.json({ election, candidates: list, total, winner });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ALL results grouped (for results page)
router.get('/results/all', async (req, res) => {
  try {
    const { data: elections } = await supabase.from('elections').select('*').order('id');
    const out = [];
    for (const el of elections || []) {
      const { data: candidates } = await supabase
        .from('candidates')
        .select('id, name, party, logo_url, votes')
        .eq('election_id', el.id)
        .order('votes', { ascending: false });
      const list = candidates || [];
      const total = list.reduce((s, x) => s + Number(x.votes), 0);
      out.push({
        election: el,
        candidates: list,
        total,
        winner: list[0] || null,
      });
    }
    res.json({ results: out });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
