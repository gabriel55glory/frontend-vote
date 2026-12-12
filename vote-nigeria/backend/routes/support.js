const express = require('express');
const router = express.Router();
const supabase = require('../db');
const { getVoter } = require('../middleware/session');

// GET messages for the current voter
router.get('/', async (req, res) => {
  const phone = req.headers['x-session'];
  if (!phone) return res.json({ messages: [] });
  const voter = await getVoter(supabase, phone);
  if (!voter) return res.json({ messages: [] });
  const { data, error } = await supabase
    .from('support_messages')
    .select('id, sender, body, created_at')
    .eq('voter_phone', voter.phone)
    .order('id', { ascending: true });
  if (error) return res.status(500).json({ error: 'Server error' });
  res.json({ messages: data || [] });
});

// POST a message from a voter
router.post('/', async (req, res) => {
  const phone = req.headers['x-session'];
  if (!phone) return res.status(401).json({ error: 'Not logged in' });
  const voter = await getVoter(supabase, phone);
  if (!voter) return res.status(401).json({ error: 'Not logged in' });
  const { body } = req.body;
  if (!body || !body.trim()) return res.status(400).json({ error: 'Empty' });

  await supabase.from('support_messages').insert({
    voter_phone: voter.phone,
    sender: 'voter',
    body,
  });
  // Automated reply
  const auto =
    "Thanks for using Vote Nigeria, your request has been sent we'll get in touch as soon as an admin views this message.";
  const { data: rep } = await supabase
    .from('support_messages')
    .insert({
      voter_phone: voter.phone,
      sender: 'admin',
      body: auto,
    })
    .select('id, sender, body, created_at')
    .single();
  res.json({ ok: true, autoReply: rep });
});

module.exports = router;
