// Canned Claude replies, so that a comparison can be tried end to end without
// a paid call: `npm run repro -- --canned` answers every request to Anthropic
// here, in the harness, so nothing is sent to a model's provider.
//
// The reply to a translation is the owner's own existing card, sent back as
// the model's tool call, so the reader, the enrichment, the glossary pass, the
// ledger and the report all run on passages of the real shape. Some cases are
// answered badly on purpose (`cannedPlan`), one for each thing the comparison
// has to notice.

const sse = (events) => events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');

/** What each canned case is there to show, by its place in the cases file. */
export const cannedPlan = ['whole', 'overloaded', 'swallowed', 'dropped', 'cut-off'];

function toolReply({ model, tool, input, stop = 'tool_use', usage }) {
  return {
    status: 200,
    contentType: 'text/event-stream; charset=utf-8',
    headers: { 'access-control-allow-origin': '*' },
    body: sse([
      { type: 'message_start', message: { id: 'msg_canned', type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: usage.input, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_canned', name: tool, input: {} } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: usage.output } },
      { type: 'message_stop' },
    ]),
  };
}

/** The fulfilment of one request to Anthropic. `attempt` counts this case's requests from 0. */
export function cannedReply({ body, card, behaviour, attempt }) {
  const tool = body.tools?.[0]?.name;
  const model = body.model;
  const usage = { input: 2000, output: 1500 };
  if (behaviour === 'overloaded') {
    return {
      status: 529,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded (canned)' } }),
    };
  }
  // The excerpt request, or anything else that is not a translation.
  if (tool !== 'emit_translation') return toolReply({ model, tool, input: { found: false, first: 0, last: 0 }, usage: { input: 500, output: 20 } });

  let segments = card.segments.map((segment) => ({
    type: segment.type,
    arabic: segment.arabic,
    english: segment.type === 'quran' || segment.type === 'hadith' ? '' : segment.english,
    ...(segment.reference ? { reference: segment.reference } : {}),
  }));
  if (behaviour === 'swallowed') {
    // The first commentary segment goes into a ḥadīth segment, with no English.
    const at = segments.findIndex((segment) => segment.type === 'prose' && segment.arabic.trim().split(/\s+/).length >= 8);
    if (at >= 0) segments = segments.map((segment, index) => (index === at ? { type: 'hadith', arabic: segment.arabic, english: '' } : segment));
  }
  if (behaviour === 'dropped') {
    // The longest commentary segment is left out altogether.
    const longest = segments.reduce((best, segment, index) => (segment.type === 'prose' && segment.arabic.length > (segments[best]?.arabic.length ?? 0) ? index : best), -1);
    segments = segments.filter((segment, index) => index !== longest);
  }
  const cut = behaviour === 'cut-off' && attempt === 0;
  return toolReply({ model, tool, input: { segments }, stop: cut ? 'max_tokens' : 'tool_use', usage });
}
