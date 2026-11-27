# Meridian

A grand-strategy sandbox that starts from the real world on 27 November 2026 and then lets it diverge. Pick any of 176 countries, run its budget and foreign policy, and watch the other 175 governments pursue their own interests. Real-time with pause, in the browser, no server.

## Play

```sh
npm install
npm run build      # writes dist/index.html, dist/app.js, dist/world.json
npm run dev        # same, served on http://localhost:8000 with rebuilds
```

`dist/` is a static site; host it anywhere.

Controls: click a country to select it, scroll or pinch to zoom, space to pause, 1–3 for speed. The game autosaves in the browser.

## What is real and what is not

| Layer | Source |
|---|---|
| GDP, population, growth, inflation, military spending and personnel, trade openness, fuel exports, R&D, governance scores | World Bank Open Data API, latest available year per indicator (`npm run data`) |
| Borders, neighbours, distances | Natural Earth 1:50m via `world-atlas` |
| Alliances, wars, civil wars, sanctions, nuclear arsenals | Researched for 27 Nov 2026; sources and confidence in `docs/research-2026-11-27.md`, encoded in `data/seed/world.json` |
| Taiwan, North Korea and other gaps in World Bank coverage | Hand-entered estimates in `data/seed/overrides.json` |
| Relation scores, aggression, territorial claims | Editorial judgement, in `data/seed/world.json` |
| Everything after the first month | The simulation |

The model is a game, not a forecast. It is built to produce plausible, varied histories, and the numbers that drive it are in plain sight so you can argue with them.

## How the model works

One tick is one month. `docs/MODEL.md` has the formulas; in outline:

- **Economy.** Growth is catch-up potential (poorer, better-governed countries grow faster) plus investment, stability, the global cycle, oil, trade deals, and minus sanctions, war, excess debt and heavy military spending. Budgets are three sliders; deficits accumulate as debt, and debt well above a country's historical norm invites a crisis.
- **Stability.** Driven by governance, regime legitimacy, growth, inflation, social spending, war weariness and shocks. Low stability brings protests, coups, revolutions and civil war.
- **Relations.** Each pair of governments has an opinion from shared blocs, regime similarity, history, sanctions, trade, wars and reputation, plus a fading memory of recent acts.
- **War.** Strength is spending, technology and manpower, discounted by distance. Allies answer defence pacts, friends send weapons, and the front moves monthly. Nuclear-armed states facing defeat may escalate; AI attackers stop short of that line.
- **Events.** About thirty event types (coups, debt crises, pandemics, oil shocks, border clashes, elections, breakthroughs) fire from conditions in the simulation. Some ask you to decide.
- **AI.** Every other government (unless Claude-run, below) sets its budget, courts partners, sanctions rivals, signs pacts and occasionally goes to war over the claims listed in the seed file.

## Claude-run governments

Optionally, a language model sets the yearly strategy of the leading governments. Each January the game sends one request per region (seven desks, up to five governments each) with a briefing on those countries: their figures, friends, rivals, wars, claims and the year's headlines. The reply gives each government a public stance, a posture, whom to court or isolate, small budget changes and a few moves. The built-in AI then carries the plan out month by month.

The reply is treated as untrusted input (`src/engine/agents.js`): only governments on that desk are accepted, every move goes through the same `check()` the player faces, numbers are clamped, and a war the general staff expects to lose is refused. Runs with this switched on are not reproducible from the seed.

It is driven from the browser through the "ask Claude" capability of Claude artifacts (`src/ui/council.js`), so it works when the game is opened as an artifact and uses the viewer's own Claude usage. A self-hosted copy has no such capability and falls back to the built-in AI; `deskPrompt()` and `applyDeskReply()` are plain functions, so a small server with an API key could drive them instead.

You lose office through election defeat (democracies), coup, revolution, civil war or conquest. There is no win screen; the power ranking is the scoreboard.

## Layout

```
src/engine/   rules, DOM-free and deterministic per seed
src/ui/       map and panels (d3-geo, d3-zoom)
data/         generated country data, map geometry, hand-written seed
scripts/      data fetch, geometry build, site build, headless simulation
tests/        engine tests (node --test)
docs/         research snapshot and model notes
```

```sh
npm test                 # engine tests
npm run sim -- 25 7      # 25 years headless with seed 7, prints the headline history
npm run sim -- 25 7 IND  # same, with India exempt from AI control
npm run data             # refresh World Bank data and rebuild geometry
```

## Data licences

World Bank Open Data is CC BY 4.0. Natural Earth is public domain.
