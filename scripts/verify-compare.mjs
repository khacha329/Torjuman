// The comparison harness's own parts, checked without a provider, a browser or
// the owner's data: `node scripts/verify-compare.mjs`.
//
// Only what would mislead silently if it were wrong: the dollar cap (money),
// the dropped-text finder (the check the comparison exists for) and the blind
// page (which must not say which model is which before the choice).

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blindPairs, recordAnswer, serveBlind } from './repro-blind.mjs';
import { compareDropped } from './repro-dropped.mjs';
import { startVite } from './repro-lib.mjs';
import { hasFinalUsage, hasServerTool, openLedger, worstCaseOf } from './repro-spend.mjs';

const folder = mkdtempSync(join(tmpdir(), 'torjuman-compare-'));
const server = await startVite({ listen: false });
let passed = 0;
const check = async (name, body) => { await body(); passed++; console.log(`  ok  ${name}`); };
try {
  const arabic = await server.ssrLoadModule('/src/lib/arabic.ts');
  const models = await server.ssrLoadModule('/src/translation/models.ts');

  await check('the cap refuses the request that could pass it, across processes\' ledgers', () => {
    const first = openLedger(folder, 0.1);
    const a = first.reserve({ what: 'translate:a', model: 'm', worstUsd: 0.06 });
    assert.equal(a.ok, true);
    // Another run, reading the same file.
    const second = openLedger(folder, 0.1);
    assert.equal(second.reserve({ what: 'judge:b', model: 'm', worstUsd: 0.05 }).ok, false);
    first.settle(a.id, 0.01);
    assert.equal(second.reserve({ what: 'judge:b', model: 'm', worstUsd: 0.05 }).ok, true);
    const totals = first.totals();
    // The unsettled judge call stays at its worst case.
    assert.equal(totals.unsettled, 1);
    assert.ok(Math.abs(totals.usd - 0.06) < 1e-9);
    assert.equal(second.reserve({ what: 'x', model: 'm', worstUsd: null }).ok, false);
    assert.equal(second.reserve({ what: 'x', model: 'm', worstUsd: Infinity }).ok, false);
  });
  await check('a worst case is never below the real cost', () => {
    const real = models.costOf('claude-haiku-5-5', { inputTokens: 3000, cacheReadTokens: 0, cacheWriteTokens: 5000, outputTokens: 16000 });
    assert.ok(worstCaseOf(models, 'claude-haiku-5-5', 8000, 16000) >= real);
    // Past 100,000 prompt tokens Haiku 5.5 costs five times as much.
    assert.ok(worstCaseOf(models, 'claude-haiku-5-5', 100_001, 0) > 4 * worstCaseOf(models, 'claude-haiku-5-5', 100_000, 0));
  });
  await check('final usage is read from a stream and from a whole message, not from a cut one', () => {
    assert.equal(hasFinalUsage('event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":5}}\n'), true);
    assert.equal(hasFinalUsage('{"type":"message","usage":{"input_tokens":3,"output_tokens":5}}'), true);
    assert.equal(hasFinalUsage('event: message_start\ndata: {"type":"message_start"}\n'), false);
    assert.equal(hasFinalUsage('{"type":"message","usage":{"outp'), false);
    assert.equal(hasFinalUsage(null), false);
  });
  await check('a request with web search is told from one with the app\'s own tools', () => {
    assert.equal(hasServerTool([{ type: 'web_search_20260318', name: 'web_search' }]), true);
    assert.equal(hasServerTool([{ name: 'emit_translation', input_schema: {} }]), false);
    assert.equal(hasServerTool(undefined), false);
  });
  await check('a ledger line that cannot be read stops the run', () => {
    const broken = mkdtempSync(join(folder, 'broken-'));
    writeFileSync(join(broken, 'spend.ndjson'), '{"id":"a","rese');
    assert.throws(() => openLedger(broken).totals());
  });

  const saying = 'قال رسول الله صلى الله عليه وسلم «إنما الأعمال بالنيات»';
  const comment = 'في هذا الحديث دليل على أن النية شرط في صحة العمل';
  const source = `${saying} ${comment}`;
  const hadith = { type: 'hadith', arabic: saying, english: '' };
  const prose = { type: 'prose', arabic: comment, english: 'This ḥadīth shows that intention is a condition.' };
  await check('commentary swallowed into a ḥadīth segment is found, and only on that side', () => {
    const result = compareDropped(arabic, source, [hadith, prose], [{ ...hadith, arabic: source }]);
    assert.equal(result.fresh.runs.length, 1);
    assert.equal(result.fresh.runs[0].how, 'swallowed');
    assert.equal(result.fresh.lostWords, comment.split(' ').length);
    assert.equal(result.fresh.afterQuotation.length, 1);
    assert.equal(result.old.lostWords, 0);
    assert.equal(result.sharedOld.length, 0);
  });
  await check('under a published English it is counted apart', () => {
    const result = compareDropped(arabic, source, [hadith, prose], [{ ...hadith, arabic: source, english: 'Actions are by intentions.' }]);
    assert.equal(result.fresh.lostWords, 0);
    assert.equal(result.fresh.underPublished, comment.split(' ').length);
  });
  await check('text left out, and prose with no English, are found; two whole versions show nothing', () => {
    assert.equal(compareDropped(arabic, source, [hadith, prose], [hadith]).fresh.runs[0].how, 'missing');
    assert.equal(compareDropped(arabic, source, [hadith, prose], [hadith, { ...prose, english: ' ' }]).fresh.runs[0].how, 'empty');
    const same = compareDropped(arabic, source, [hadith, prose], [hadith, { ...prose, english: 'Intention is needed.' }]);
    assert.deepEqual([same.fresh.runs, same.old.runs], [[], []]);
    assert.equal(same.sharedFresh.length, 1);
  });

  await check('the blind page names no model before the choice, and keeps the first choice', async () => {
    const ids = ['one', 'two', 'three'];
    const pairs = blindPairs(folder, ids, 2);
    assert.equal(pairs.length, 2);
    assert.deepEqual(blindPairs(folder, ids, 2), pairs); // drawn once
    const { server: page, url, path } = await serveBlind({
      folder, pairs, names: { old: 'Model Old', fresh: 'Model Fresh' },
      cardOf: (id) => ({ arabic: 'نص', old: `first text of ${id}`, fresh: `second text of ${id}` }),
    });
    const origin = url.slice(0, -1);
    try {
      const sent = `${await (await fetch(url)).text()}${await (await fetch(`${url}pairs`)).text()}`;
      assert.doesNotMatch(sent, /Model Old|Model Fresh|"fresh"|"old"/);
      const post = (body, from = origin) => fetch(`${url}answer`, { method: 'POST', headers: { origin: from }, body: JSON.stringify(body) });
      assert.equal((await post({ pair: 0, choice: 'A' }, 'http://elsewhere.test')).status, 403);
      assert.equal((await post({ pair: 0, choice: 'C' })).status, 400);
      const reply = await (await post({ pair: 0, choice: 'A', misleadingB: true, note: 'n' })).json();
      assert.equal(reply.answer.names.A, pairs[0].a === 'old' ? 'Model Old' : 'Model Fresh');
      await post({ pair: 0, choice: 'B', note: 'changed' });
      const saved = JSON.parse(readFileSync(path, 'utf8')).answers[pairs[0].cardId];
      assert.equal(saved.choice, 'A');
      assert.equal(saved.note, 'changed');
      assert.equal(saved.prefers, pairs[0].a);
      assert.deepEqual(saved.misleading, [pairs[0].a === 'old' ? 'fresh' : 'old']);
    } finally { page.closeAllConnections(); page.close(); }
    assert.throws(() => recordAnswer({}, pairs, { pair: 9, choice: 'A' }));
  });
  console.log(`PASS ${passed} checks`);
} finally {
  await server.close();
  rmSync(folder, { recursive: true, force: true });
}
