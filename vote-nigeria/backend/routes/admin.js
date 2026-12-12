const express = require('express');
const router = express.Router();
const supabase = require('../db');
const { getVoter } = require('../middleware/session');

// Admin guard — only the phone number flagged is_admin in citizens may use these routes.
async function adminOnly(req, res, next) {
  const phone = req.headers['x-session'];
  if (!phone) return res.status(401).json({ error: 'Login required' });
  const voter = await getVoter(supabase, phone);
  if (!voter || !voter.is_admin)
    return res.status(403).json({ error: 'Admin access required' });
  next();
}

// ---- ELECTIONS ----
router.post('/elections', adminOnly, async (req, res) => {
  const { title, type, state, lga, durationHours } = req.body;
  if (!title || !type) return res.status(400).json({ error: 'title & type required' });
  const hours = parseInt(durationHours, 10) || 24;
  try {
    const start = new Date();
    const end = new Date(start.getTime() + hours * 60 * 60 * 1000);
    const { data, error } = await supabase
      .from('elections')
      .insert({
        title,
        type,
        state: state || null,
        lga: lga || null,
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        status: 'ongoing',
      })
      .select()
      .single();
    if (error) throw error;
    res.json({ election: data });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/elections/:id', adminOnly, async (req, res) => {
  try {
    const { error } = await supabase.from('elections').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// End an election (declare it ended) -> winner computed on results endpoint.
router.post('/elections/:id/end', adminOnly, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('elections')
      .update({ status: 'ended' })
      .eq('id', req.params.id)
      .select()
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Not found' });
    const { data: winner } = await supabase
      .from('candidates')
      .select('*')
      .eq('election_id', req.params.id)
      .order('votes', { ascending: false })
      .limit(1)
      .maybeSingle();
    res.json({ election: data, winner: winner || null });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---- CANDIDATES ----
router.post('/candidates', adminOnly, async (req, res) => {
  const { electionId, name, party, logoUrl } = req.body;
  if (!electionId || !name || !party)
    return res.status(400).json({ error: 'electionId, name, party required' });
  try {
    const { data, error } = await supabase
      .from('candidates')
      .insert({
        election_id: electionId,
        name,
        party,
        logo_url: logoUrl || null,
      })
      .select()
      .single();
    if (error) throw error;
    res.json({ candidate: data });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/candidates/:id', adminOnly, async (req, res) => {
  try {
    const { error } = await supabase.from('candidates').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Upload logo (just a URL for this demo)
router.post('/candidates/:id/logo', adminOnly, async (req, res) => {
  const { logoUrl } = req.body;
  if (!logoUrl) return res.status(400).json({ error: 'logoUrl required' });
  try {
    const { data, error } = await supabase
      .from('candidates')
      .update({ logo_url: logoUrl })
      .eq('id', req.params.id)
      .select()
      .maybeSingle();
    if (error) throw error;
    res.json({ candidate: data });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---- NEWS ----
router.post('/news', adminOnly, async (req, res) => {
  const { title, subtitle, body, imageUrl, category } = req.body;
  if (!title || !body) return res.status(400).json({ error: 'title & body required' });
  try {
    const { data, error } = await supabase
      .from('news')
      .insert({
        title,
        subtitle: subtitle || null,
        body,
        image_url: imageUrl || null,
        category: category || 'General',
      })
      .select()
      .single();
    if (error) throw error;
    res.json({ news: data });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/news/:id', adminOnly, async (req, res) => {
  try {
    const { error } = await supabase.from('news').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---- SUPPORT CHAT (admin side) ----
// List all voters who have sent messages
router.get('/support/chats', adminOnly, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('support_messages')
      .select('voter_phone')
      .order('voter_phone');
    if (error) throw error;
    const unique = [...new Set((data || []).map((r) => r.voter_phone))].map((p) => ({
      voter_phone: p,
    }));
    res.json({ chats: unique });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// List messages for a voter
router.get('/support/:phone', adminOnly, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('support_messages')
      .select('id, sender, body, created_at')
      .eq('voter_phone', req.params.phone)
      .order('id', { ascending: true });
    if (error) throw error;
    res.json({ messages: data || [] });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Admin replies to a voter
router.post('/support/:phone', adminOnly, async (req, res) => {
  const { body } = req.body;
  if (!body) return res.status(400).json({ error: 'body required' });
  try {
    const { data, error } = await supabase
      .from('support_messages')
      .insert({
        voter_phone: req.params.phone,
        sender: 'admin',
        body,
      })
      .select('id, sender, body, created_at')
      .single();
    if (error) throw error;
    res.json({ message: data });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Check admin status of the current session
router.get('/check', async (req, res) => {
  const phone = req.headers['x-session'];
  if (!phone) return res.json({ isAdmin: false });
  const voter = await getVoter(supabase, phone);
  res.json({ isAdmin: !!(voter && voter.is_admin), voter });
});

module.exports = router;
