// The blind page: pairs of translations the owner chooses between without
// being told which model wrote which (`npm run repro:compare -- blind --model
// <id>`, the owner's request of 2026-12-22).
//
// Why it is served and not a file. The answers have to end up in local-data/,
// which a page opened from disk cannot write to. And a page that holds the
// model names, however well hidden, is not blind to anyone who looks at it. So
// the names stay in this process: the page is sent A and B, and learns which
// was which only in the reply to the choice.
//
// What is fixed once and never drawn again: which cards are in it and which
// side each model is on (`blind-pairs.json`). A choice is final too, since it
// is followed by the names; the "misleading meaning" ticks are part of it, and
// only the note can be changed afterwards.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

const readJson = (path, fallback) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback);

/** The pairs, drawn the first time and read back after that. */
export function blindPairs(folder, candidates, count) {
  const path = join(folder, 'blind-pairs.json');
  const saved = readJson(path, null);
  if (saved) return saved.pairs;
  const pool = [...candidates];
  const pairs = [];
  while (pool.length && pairs.length < count) {
    const [cardId] = pool.splice(Math.floor(Math.random() * pool.length), 1);
    pairs.push({ cardId, a: Math.random() < 0.5 ? 'old' : 'fresh' });
  }
  writeFileSync(path, JSON.stringify({ drawnAt: new Date().toISOString(), pairs }, null, 2));
  return pairs;
}

/** Apply one posted answer to the saved ones. Throws, with a reason, on a bad one. */
export function recordAnswer(answers, pairs, posted) {
  const pair = pairs[posted?.pair];
  if (!Number.isInteger(posted?.pair) || !pair) throw new Error('no such pair');
  const note = typeof posted.note === 'string' ? posted.note.slice(0, 5000) : '';
  const before = answers[pair.cardId];
  if (before) return { ...answers, [pair.cardId]: { ...before, note, noteAt: new Date().toISOString() } };
  if (!['A', 'B', 'equal'].includes(posted.choice)) throw new Error('the choice is A, B or equal');
  const other = pair.a === 'old' ? 'fresh' : 'old';
  const misleading = [posted.misleadingA === true && pair.a, posted.misleadingB === true && other].filter(Boolean);
  return {
    ...answers,
    [pair.cardId]: {
      choice: posted.choice, prefers: posted.choice === 'equal' ? 'equal' : posted.choice === 'A' ? pair.a : other,
      misleading, note, at: new Date().toISOString(),
    },
  };
}

/**
 * Serve the page on this machine until Ctrl+C.
 *
 * `cardOf(cardId)` gives { arabic, old, fresh }: the Arabic and the two
 * versions as text. `names` is { old, fresh }, sent only after a choice.
 */
export async function serveBlind({ folder, pairs, cardOf, names, port = 0 }) {
  const path = join(folder, 'blind-answers.json');
  let answers = readJson(path, { answers: {} }).answers;
  const reveal = (pair) => ({ A: names[pair.a], B: names[pair.a === 'old' ? 'fresh' : 'old'] });
  const pairData = (pair, index) => {
    const card = cardOf(pair.cardId);
    const answer = answers[pair.cardId];
    const sideOf = (which) => (which === pair.a ? 'A' : 'B');
    return {
      pair: index, arabic: card.arabic, A: card[pair.a], B: card[pair.a === 'old' ? 'fresh' : 'old'],
      answer: answer ? { choice: answer.choice, misleading: answer.misleading.map(sideOf), note: answer.note, names: reveal(pair) } : null,
    };
  };
  let origin = '';
  const server = createServer((request, response) => {
    const send = (status, type, body) => {
      response.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
      response.end(body);
    };
    // Only this page may talk to it: another site open in the same browser
    // can send requests to 127.0.0.1 too.
    if (`http://${request.headers.host}` !== origin) return send(403, 'text/plain', 'not this host');
    if (request.method === 'GET' && request.url === '/') return send(200, 'text/html', PAGE);
    if (request.method === 'GET' && request.url === '/pairs') return send(200, 'application/json', JSON.stringify(pairs.map(pairData)));
    if (request.method === 'POST' && request.url === '/answer') {
      if (request.headers.origin !== origin) return send(403, 'text/plain', 'not this page');
      let body = '';
      request.on('data', (chunk) => { body += chunk; if (body.length > 50_000) request.destroy(); });
      request.on('end', () => {
        try {
          const posted = JSON.parse(body);
          answers = recordAnswer(answers, pairs, posted);
          writeFileSync(path, JSON.stringify({ note: 'The owner\'s blind choices. "old" is the existing card, "fresh" the model under test.', names, answers }, null, 2));
          send(200, 'application/json', JSON.stringify(pairData(pairs[posted.pair], posted.pair)));
        } catch (error) {
          send(400, 'text/plain', error.message);
        }
      });
      return undefined;
    }
    return send(404, 'text/plain', 'nothing here');
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', ok); });
  origin = `http://127.0.0.1:${server.address().port}`;
  return { server, url: `${origin}/`, path };
}

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Which translation is better?</title>
<style>
  :root { --ink:#1d1b16; --soft:#6a6458; --line:#ddd6c8; --paper:#fbf9f4; --card:#fff; --tint:#f3efe4; --mark:#2e6b3a; }
  @media (prefers-color-scheme: dark) { :root { --ink:#ece7da; --soft:#a49d8d; --line:#3a362d; --paper:#17150f; --card:#1f1c15; --tint:#27231a; --mark:#8fd09c; } }
  * { box-sizing:border-box; }
  body { margin:0; padding:1.2rem; background:var(--paper); color:var(--ink); font:16px/1.6 system-ui, "Segoe UI", sans-serif; }
  main { max-width:1200px; margin:0 auto; }
  h1 { font-size:1.4rem; margin:0; } h2 { font-size:1rem; margin:0 0 .6rem; }
  .soft { color:var(--soft); }
  article { background:var(--card); border:1px solid var(--line); border-radius:8px; padding:1rem 1.1rem; margin:1.2rem 0; }
  .arabic { font:1.3rem/2 "Amiri", "Scheherazade New", "Traditional Arabic", serif; white-space:pre-wrap; padding-bottom:.8rem; border-bottom:1px solid var(--line); }
  .cols { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:1.4rem; margin:.9rem 0; }
  @media (max-width:760px) { .cols { grid-template-columns:1fr; } }
  .english { white-space:pre-wrap; }
  .choices { display:flex; flex-wrap:wrap; gap:.6rem 1.4rem; align-items:center; border-top:1px solid var(--line); padding-top:.9rem; }
  .choices label { display:inline-flex; gap:.45rem; align-items:center; min-height:44px; cursor:pointer; }
  input[type=radio], input[type=checkbox] { width:1.15rem; height:1.15rem; }
  textarea { width:100%; min-height:3.2rem; margin:.5rem 0; padding:.5rem; font:inherit; color:inherit; background:var(--tint); border:1px solid var(--line); border-radius:6px; }
  button { min-height:44px; padding:0 1.2rem; font:inherit; color:var(--paper); background:var(--ink); border:0; border-radius:6px; cursor:pointer; }
  .names { color:var(--mark); font-weight:600; } .problem { color:#c0392b; }
</style></head><body><main>
<h1>Which translation is better?</h1>
<p class="soft">Judge the commentary, not the verses and ḥadīth: those are left in Arabic between ⟦ ⟧ on both sides. The models are named once you have saved a choice, and a saved choice stays; you can still change its note.</p>
<p id="progress" class="soft"></p>
<div id="pairs">Loading…</div>
</main><script>
const make = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };
let data = [];
function progress() { document.getElementById('progress').textContent = data.filter((pair) => pair.answer).length + ' of ' + data.length + ' chosen'; }
function render(pair) {
  const done = pair.answer;
  const name = 'choice' + pair.pair;
  const radio = (value, label) => make('label', {}, make('input', { type: 'radio', name, value, disabled: !!done, checked: done?.choice === value }), label);
  const tick = (side) => make('label', {}, make('input', { type: 'checkbox', value: side, disabled: !!done, checked: !!done?.misleading.includes(side) }), side + ': misleading meaning');
  const note = make('textarea', { placeholder: 'A note, if you like', value: done?.note ?? '' });
  note.setAttribute('aria-label', 'Note');
  const said = make('span', { className: done ? 'names' : 'problem', textContent: done ? 'A was ' + done.names.A + ', B was ' + done.names.B : '' });
  said.setAttribute('role', 'status');
  const save = make('button', { type: 'button', textContent: done ? 'Save the note' : 'Save my choice' });
  const article = make('article', {},
    make('h2', { textContent: (pair.pair + 1) + ' of ' + data.length }),
    make('div', { className: 'arabic', dir: 'rtl', lang: 'ar', textContent: pair.arabic }),
    make('div', { className: 'cols' },
      make('section', {}, make('h2', { textContent: 'A' }), make('div', { className: 'english', textContent: pair.A })),
      make('section', {}, make('h2', { textContent: 'B' }), make('div', { className: 'english', textContent: pair.B }))),
    make('div', { className: 'choices' }, radio('A', 'A is better'), radio('B', 'B is better'), radio('equal', 'Equal'), tick('A'), tick('B')),
    note, save, ' ', said);
  save.onclick = async () => {
    const choice = article.querySelector('input[type=radio]:checked')?.value;
    if (!choice) { said.textContent = 'Choose A, B or Equal first.'; return; }
    const ticked = [...article.querySelectorAll('input[type=checkbox]:checked')].map((box) => box.value);
    try {
      const response = await fetch('/answer', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pair: pair.pair, choice, misleadingA: ticked.includes('A'), misleadingB: ticked.includes('B'), note: note.value }) });
      if (!response.ok) throw new Error(await response.text());
      data[pair.pair] = await response.json();
      article.replaceWith(render(data[pair.pair]));
      progress();
    } catch (error) { said.className = 'problem'; said.textContent = 'Not saved: ' + error.message + '. Is the command still running?'; }
  };
  return article;
}
fetch('/pairs').then((response) => response.json()).then((pairs) => { data = pairs; document.getElementById('pairs').replaceChildren(...pairs.map(render)); progress(); });
</script></body></html>`;
