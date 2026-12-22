// The dollar cap of a comparison: what every paid request may cost, counted
// before it is sent, over all of the comparison's runs together.
//
// Why it is not the request cap repro.mjs already has. That one is a number of
// requests in one run. The owner's cap (2026-12-22) is in dollars, for the
// whole comparison: the pilot, the rest of the cards, any case run twice and
// the judge. So it is kept in a file beside the results (`spend.ndjson`), and
// every process that spends reads it first.
//
// How "could pass the cap" is decided. What a request will cost is not known
// until it has answered, so its worst case is reserved first: every byte of
// the body read as one token (no token is shorter than a byte), written to the
// 1-hour cache at twice the input price, and `max_tokens` of output. If what
// is spent and reserved so far plus that would pass the cap, the request is
// refused. When the answer is in, the reservation is replaced by what the
// response's own usage costs.
//
// A reservation nothing settled (a run that was killed, a reply whose usage
// could not be read) stays at its worst case. The ledger can overstate what
// was spent; it must never understate it.

import { appendFileSync, existsSync, mkdirSync, readFileSync, rmdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Whether a request offers a tool the provider runs itself, web search above
 * all. Neither its fee per search nor the results the model reads as input
 * can be seen in the request, so `worstCaseOf` is no worst case for one, and
 * such a request is refused where dollars are capped. The app's own tools
 * carry no `type`.
 */
export const hasServerTool = (tools) => Array.isArray(tools) && tools.some((tool) => tool?.type !== undefined && tool.type !== 'custom');

/** The owner's cap for one whole comparison, the judge included. */
export const COMPARISON_CAP_USD = 2;

const pause = new Int32Array(new SharedArrayBuffer(4));

/**
 * One process at a time in the ledger: reading the total and adding a
 * reservation must not interleave with another run's. A folder is the lock,
 * because making one either succeeds or fails. The work inside takes
 * milliseconds, so a lock older than ten seconds is one a killed run left.
 */
function locked(path, body) {
  const lock = `${path}.lock`;
  for (let tries = 0; ; tries++) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST' && error.code !== 'EPERM') throw error;
      try {
        if (Date.now() - statSync(lock).mtimeMs > 10_000) rmdirSync(lock);
      } catch { /* the other run has just let go of it */ }
      if (tries > 1500) throw new Error(`the spend ledger is locked: ${lock}`);
      Atomics.wait(pause, 0, 0, 10);
    }
  }
  try {
    return body();
  } finally {
    rmdirSync(lock);
  }
}

/** The most a request can cost: see the top of this file. Null for a model with no price. */
export function worstCaseOf(models, model, bodyBytes, maxTokens) {
  return models.costOf(model, {
    inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: bodyBytes, outputTokens: maxTokens,
  });
}

/**
 * Whether a reply from Claude holds its request's final usage: a stream that
 * reached `message_delta`, or a whole message that was not streamed. The
 * ḥadīth excerpt is asked for without streaming, and a rule that knew only
 * the stream left every one at its worst case, some fifty times its cost.
 */
export function hasFinalUsage(response) {
  if (/^data:.*"type":\s*"message_delta"/m.test(response ?? '')) return true;
  try {
    const message = JSON.parse(response);
    return message.type === 'message' && Number.isInteger(message.usage?.output_tokens);
  } catch {
    return false;
  }
}

/** The ledger of the comparison whose results are in `folder`. */
export function openLedger(folder, capUsd = COMPARISON_CAP_USD) {
  const path = join(folder, 'spend.ndjson');
  mkdirSync(dirname(path), { recursive: true });

  const read = () => {
    const entries = new Map();
    if (!existsSync(path)) return entries;
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      if (line.trim() === '') continue;
      // A line that cannot be read is money that cannot be counted, so it
      // stops the run instead of being passed over.
      const row = JSON.parse(line);
      if (row.reserve !== undefined) entries.set(row.id, { ...row, usd: row.reserve, settled: false });
      else entries.set(row.id, { ...entries.get(row.id), ...row, settled: true });
    }
    return entries;
  };
  const totalOf = (entries) => [...entries.values()].reduce((sum, entry) => sum + entry.usd, 0);

  return {
    capUsd,
    /** Reserve a request's worst case, or say why it may not be sent. */
    reserve({ what, model, worstUsd }) {
      if (worstUsd === null || !Number.isFinite(worstUsd)) {
        return { ok: false, why: `${model} has no price in translation/models.ts, so its cost cannot be capped` };
      }
      return locked(path, () => {
        const committed = totalOf(read());
        if (committed + worstUsd > capUsd) {
          return { ok: false, why: `$${committed.toFixed(4)} is spent or reserved and this request could cost $${worstUsd.toFixed(4)}: that could pass the $${capUsd.toFixed(2)} cap` };
        }
        const id = `${Date.now().toString(36)}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
        appendFileSync(path, `${JSON.stringify({ id, at: new Date().toISOString(), what, model, reserve: worstUsd })}\n`);
        return { ok: true, id };
      });
    },
    /** Replace a reservation by what the request really cost. */
    settle(id, usd) {
      if (!Number.isFinite(usd) || usd < 0) return;
      locked(path, () => appendFileSync(path, `${JSON.stringify({ id, usd })}\n`));
    },
    totals() {
      const entries = [...locked(path, read).values()];
      const open = entries.filter((entry) => !entry.settled);
      return {
        requests: entries.length,
        usd: entries.reduce((sum, entry) => sum + entry.usd, 0),
        unsettled: open.length,
        unsettledUsd: open.reduce((sum, entry) => sum + entry.usd, 0),
        /** Dollars by what they were spent on ('translate', 'judge'). */
        byKind: entries.reduce((by, entry) => ({ ...by, [entry.what.split(':')[0]]: (by[entry.what.split(':')[0]] ?? 0) + entry.usd }), {}),
      };
    },
  };
}
