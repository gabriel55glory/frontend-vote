const express = require('express');
const router = express.Router();
const supabase = require('../db');

// LIST news (optional category filter)
router.get('/', async (req, res) => {
  const { category } = req.query;
  try {
    let q = supabase.from('news').select('*').order('id', { ascending: false });
    if (category && category !== 'All') {
      q = q.eq('category', category);
    }
    const { data, error } = await q;
    if (error) throw error;
    res.json({ news: data || [] });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET one news item
router.get('/:id', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('news')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Not found' });
    res.json({ news: data });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
