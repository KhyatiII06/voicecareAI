require('dotenv').config();
const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public')); // put voicecare-ai-prototype.html in ./public as index.html

const API_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = 'claude-sonnet-4-5'; // swap for whichever current model your account has access to

if (!API_KEY) {
  console.warn('WARNING: ANTHROPIC_API_KEY is not set. Set it in a .env file (see .env.example).');
}

app.post('/api/triage', async (req, res) => {
  const { text, dialectLabel } = req.body || {};

  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'Missing "text" (the patient\'s symptom description).' });
  }

  const system = `You are VoiceCare AI, a calm rural-health voice triage assistant for India. A patient described symptoms (originally spoken in ${dialectLabel || 'Hindi'}, transcribed below). Read the FULL description carefully and respond to what THIS specific patient said - do not default to a generic template. Respond ONLY with strict JSON, no markdown, no preamble, matching this shape exactly:
{"urgency":"mild|moderate|critical","conditions":["short condition label", "..."],"hindi_response":"a short, warm, SPOKEN-STYLE Hindi reply in Devanagari script, 2-4 sentences, simple vocabulary only, specific to what the patient described, always literally start with a calming phrase like 'Ghabraiye mat' if urgency is moderate or critical, give one clear next action (rest and hydrate / visit PHC today / ASHA is being alerted now)"}
Never use difficult words. This will be read aloud by text-to-speech to someone who cannot read.`;

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1000,
        system,
        messages: [{ role: 'user', content: `Patient symptom story: "${text}"` }]
      })
    });

    if (!response.ok) {
      const errBody = await response.text();
      console.error('Anthropic API error:', response.status, errBody);
      return res.status(502).json({ error: `Anthropic API error ${response.status}`, detail: errBody });
    }

    const data = await response.json();
    const textBlock = (data.content || []).map(b => b.text || '').join('').trim();
    const cleaned = textBlock.replace(/```json|```/g, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      console.error('Could not parse Claude response as JSON:', cleaned);
      return res.status(502).json({ error: 'Malformed response from model', raw: cleaned });
    }

    if (!parsed.urgency || !parsed.hindi_response) {
      return res.status(502).json({ error: 'Response missing required fields', raw: parsed });
    }

    parsed.source = 'claude';
    return res.json(parsed);
  } catch (err) {
    console.error('Triage request failed:', err);
    return res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`VoiceCare backend running on http://localhost:${PORT}`);
  console.log(`Frontend should call POST http://localhost:${PORT}/api/triage`);
});
