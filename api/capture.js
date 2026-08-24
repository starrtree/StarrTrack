export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: 'OPENAI_API_KEY is not configured' });

  try {
    const { text, audioBase64, mimeType = 'audio/webm', projects = [] } = req.body || {};
    let transcript = (text || '').trim();

    if (!transcript && audioBase64) {
      const bytes = Buffer.from(audioBase64, 'base64');
      const form = new FormData();
      form.append('model', 'gpt-4o-mini-transcribe');
      form.append('file', new Blob([bytes], { type: mimeType }), `capture.${mimeType.includes('mp4') ? 'm4a' : 'webm'}`);
      form.append('language', 'en');

      const tr = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: form
      });
      if (!tr.ok) throw new Error(`Transcription failed: ${await tr.text()}`);
      const trJson = await tr.json();
      transcript = trJson.text?.trim() || '';
    }

    if (!transcript) return res.status(400).json({ error: 'No capture content received' });

    const projectList = projects.length ? projects : ['Inbox', 'StarrLign', 'StarrBoard', 'StarrTree', 'OZI', 'Music', 'Work', 'Personal'];
    const schema = {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: 'string' },
        summary: { type: 'string' },
        capture_type: { type: 'string', enum: ['idea', 'task', 'event', 'note', 'reminder', 'resource'] },
        project: { type: 'string' },
        priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
        confidence: { type: 'number', minimum: 0, maximum: 1 },
        needs_review: { type: 'boolean' },
        tags: { type: 'array', items: { type: 'string' } },
        action_items: { type: 'array', items: { type: 'string' } },
        due_hint: { type: ['string', 'null'] }
      },
      required: ['title','summary','capture_type','project','priority','confidence','needs_review','tags','action_items','due_hint']
    };

    const ai = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-5.6-luna',
        instructions: `You are the routing engine for StarrCapture. Convert a raw thought into concise structured project intelligence. Choose exactly one project from this list: ${projectList.join(', ')}. If uncertain, use Inbox and set needs_review true. Infer task/event/reminder only when the speaker clearly implies an action or time commitment. Do not invent deadlines.`,
        input: transcript,
        text: {
          verbosity: 'low',
          format: { type: 'json_schema', name: 'starrcapture', strict: true, schema }
        }
      })
    });
    if (!ai.ok) throw new Error(`Routing failed: ${await ai.text()}`);
    const aiJson = await ai.json();
    const outputText = aiJson.output_text || aiJson.output?.flatMap(x => x.content || []).find(x => x.type === 'output_text')?.text;
    const routed = JSON.parse(outputText);

    return res.status(200).json({ transcript, routed, captured_at: new Date().toISOString() });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Capture processing failed', detail: error.message });
  }
}
