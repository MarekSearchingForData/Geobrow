// Runs the language-model governments from the browser. Uses the page's "ask Claude" capability,
// which exists only when the game is opened as a Claude artifact; elsewhere `available()` is false
// and every government stays on the built-in rule-based AI.
import * as E from '../engine/index.js';

let sample = null;
let ready = null;

export function init() {
  ready ??= (async () => {
    try { sample = (await window.claude?.use?.('sample')) ?? null; } catch { sample = null; }
    return sample;
  })();
  return ready;
}
export const available = () => !!sample;

const REASONS = {
  not_granted: 'You declined to let this page ask Claude, so governments stay on the built-in AI.',
  rate_limited: 'Claude usage limit reached. Governments are back on the built-in AI for now.',
  sampling_disabled: 'Asking Claude is switched off for this account.',
};

// A single question to Claude, answered as JSON. Rejects with { code } on failure.
export const ask = (prompt, tier = 'default', signal) => sample.json(prompt, { modelTier: tier, cache: false, signal });
export const write = async (prompt, tier = 'default') => (await sample(prompt, { modelTier: tier, cache: false })).text;
export const reasonFor = (err) => REASONS[err?.code] ?? 'The cabinet could not be reached. Try again in a moment.';

// One session: every regional desk is asked for its governments' plans, two desks at a time.
// Resolves with { applied, failed, stop } where `stop` is a message if sessions should cease.
export async function convene(world, { perDesk = 5, tier = 'quick', onProgress = () => {}, signal } = {}) {
  const desks = E.deskRoster(world, perDesk);
  let applied = 0;
  let failed = 0;
  let done = 0;
  let stop = null;
  const queue = [...desks];
  const worker = async () => {
    while (queue.length && !stop && !signal?.aborted) {
      const desk = queue.shift();
      try {
        const reply = await sample.json(E.deskPrompt(world, desk), { modelTier: tier, cache: false, signal });
        applied += E.applyDeskReply(world, desk, reply);
      } catch (err) {
        failed++;
        if (REASONS[err?.code]) stop = REASONS[err.code];
      }
      onProgress(++done, desks.length, desk.label);
    }
  };
  await Promise.all([worker(), worker()]);
  return { applied, failed, stop, total: desks.reduce((s, d) => s + d.ids.length, 0) };
}
