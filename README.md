# Meridian

A grand-strategy sandbox that starts from the real world on 27 November 2026 and then lets it diverge. Pick any of 176 countries, run its budget and foreign policy, and watch the other 175 governments pursue their own interests. Real-time with pause, in the browser, no server.

## Play

```sh
npm install
npm run build      # writes dist/index.html, dist/app.js, dist/world.json
npm run dev        # same, served on http://localhost:8000 with rebuilds
```

`dist/` is a static site; host it anywhere.

The map fills the screen. Around it:

- **Top bar:** the date with a bar that fills as the month goes by, speed controls, your key numbers, and buttons that open the drawer on the agenda, your state, the selected country, the intelligence brief or the world.
- **Agenda ("How do you want to proceed?"):** where you give orders in words, and a list of what is pending and what your staff recommend, rated one to three stars. Each item can be acted on, opened or acknowledged. Press `/` to jump to it.
- **Left rail:** the map view (relations, camps, regimes, religion, food, AI, conflict and so on) and overlays for forces and trade flows.
- **Drawer:** everything about what is selected, split into tabs. For a country: overview, actions, military, economy, society. For your own state: overview, orders to your cabinet, policy, military, economy, society.
- **Ticker:** the latest dispatch, alerts that need you (click one to jump to it), and the full log with filters.

Time runs at one day a second on normal speed, a week a second on fast and a month a second on fastest; the simulation itself still steps once a month, when the bar fills. Controls: click a country to select it, scroll or pinch to zoom, space to pause, 1–3 for speed, N to jump to next month, Esc to close whatever is open. With the Forces overlay on, click one of your own armies or fleets and then a country or strait to send it there; click a strait for its traffic and orders. The game autosaves in the browser.

## What is real and what is not

| Layer | Source |
|---|---|
| GDP, population, growth, inflation, military spending and personnel, trade openness, fuel exports, R&D, governance scores | World Bank Open Data API, latest available year per indicator (`npm run data`) |
| Borders, neighbours, distances | Natural Earth 1:50m via `world-atlas` |
| Alliances, wars, civil wars, sanctions, nuclear arsenals | Researched for 27 Nov 2026; sources and confidence in `docs/research-2026-11-27.md`, encoded in `data/seed/world.json` |
| Taiwan, North Korea and other gaps in World Bank coverage | Hand-entered estimates in `data/seed/overrides.json` |
| Bilateral trade in fuels, food, ores and metals, electronics, and all goods | World Bank WITS (UN Comtrade), 2023, importer-reported with mirror data for non-reporters (`npm run flows`) |
| Oil, gas, grain, fertiliser, critical-mineral and chip supply shares; chokepoint traffic; AI compute and rankings | Energy Institute, USGS, IEA, USDA, FAO, EIA, Epoch AI, Stanford AI Index and others; sources and confidence in `docs/research-resources.md`, data in `data/seed/resources.json` |
| Each government's regime family, nationalism, economic line, leader and next election; flashpoints; insurgencies | Researched for 27 Nov 2026; `docs/research-politics.md`, data in `data/seed/politics.json`. The numeric leanings are judgement calls |
| Food import dependence, undernourishment, inequality, youth unemployment | World Bank and FAO |
| Religious composition by country, with branch splits and state religions | Pew Research Center and similar sources; `docs/research-religion.md`, data in `data/seed/religion.json` |
| Relation scores, aggression, territorial claims | Editorial judgement, in `data/seed/world.json` |
| Everything after the first month | The simulation |

The model is a game, not a forecast. It is built to produce plausible, varied histories, and the numbers that drive it are in plain sight so you can argue with them.

## How the model works

One tick is one month. `docs/MODEL.md` has the formulas; in outline:

- **Economy.** Growth is catch-up potential (poorer, better-governed countries grow faster) plus investment, stability, the global cycle, oil, trade deals, and minus sanctions, war, excess debt and heavy military spending. Budgets are three sliders; deficits accumulate as debt, and debt well above a country's historical norm invites a crisis.
- **Stability.** Driven by governance, regime legitimacy, growth, inflation, social spending, war weariness and shocks. Low stability brings protests, coups, revolutions and civil war.
- **Relations.** Each pair of governments has an opinion from shared blocs, regime similarity, history, sanctions, trade, wars and reputation, plus a fading memory of recent acts.
- **Trade flows.** Real 2023 bilateral trade by commodity group, routed through chokepoints. Wars, sanctions, export bans and closed straits stop specific cargoes, so a closed Hormuz hurts Japan and India far more than the United States. Toggle **Flows** on the map to see them.
- **Markets and food.** Oil, gas, food, critical minerals and chips move with the share of world supply knocked out. Poor, import-dependent countries face unrest and famine when food spikes; exporters respond with export bans.
- **AI race.** A capability score per country that needs investment, talent and chips. Chip makers can impose export controls; the frontier crossing set thresholds changes the world economy and the military balance.
- **Ideology.** Regime family, nationalism and economic line for each government, shifting through elections (on their real dates), coups, revolutions and democratic backsliding, driven by public anger.
- **Religion.** Each country's religious composition, with Sunni/Shia and Catholic/Protestant/Orthodox splits. States that share a faith lean together and religious Sunni-led and Shia-led states are rivals, in proportion to how far religion shapes each state. Mixed societies under religious or nationalist governments carry sectarian tension that can turn violent. The **Religion** map view colours countries by their largest group.
- **Flashpoints.** Thirty-two named disputes with a tension level that produces incidents, talks and, when hot, war.
- **Armed forces.** Armies and fleets are formations with a place on the map (toggle **Forces**). Send an army to an ally to deter an attack on it or to a front to fight at full weight; put a fleet on a strait to escort shipping or blockade it. What is abroad is missing at home.
- **Intelligence.** You see other countries through public sources, allies and spy networks. Their strength and stability are estimates until you have good coverage; secret plans, including an attack being prepared, reach you only through spies, late, with a confidence level, and sometimes wrongly. A written brief arrives every quarter.
- **War.** Strength is spending, technology and manpower, discounted by distance. Allies answer defence pacts, friends send weapons, and the front moves monthly. Nuclear-armed states facing defeat may escalate; AI attackers stop short of that line.
- **Events.** About thirty event types (coups, debt crises, pandemics, oil shocks, border clashes, elections, breakthroughs) fire from conditions in the simulation. Some ask you to decide.
- **AI.** Every other government (unless Claude-run, below) sets its budget, courts partners, sanctions rivals, signs pacts and occasionally goes to war over the claims listed in the seed file.

## Worst cases

The start screen offers scenarios that force a crisis in the first year or so: an invasion of Taiwan, Russia attacking NATO, a closed Hormuz and a wider Gulf war, an India–Pakistan nuclear war, a second Korean war, a financial collapse with a failed harvest and a pandemic, and a full US–Russia nuclear exchange. The **Crisis lab** at the bottom of the World tab triggers any single shock mid-game.

If you hold nuclear weapons you can use them, at three scales, from a country's panel. Expect an answer in kind, worldwide isolation, and after anything larger than battlefield use, years of failed harvests. A nuclear power losing a war may climb the same ladder against you. The World tab keeps a count of the dead.

## Governing by order

In the Claude-hosted version you can run your country by telling your cabinet what you want in plain words. It replies with its reading of the order, whether it is feasible, who will push back (ministries, the army, the public, allies, rivals), a step-by-step plan in the game's own moves, and what has to wait. Every step is checked against the rules before you see it, and nothing happens until you approve. You can also let the cabinet act on your standing order each January; it will not start a war or a weapons programme without you. The buttons and sliders remain for direct control.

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
vault/        generated Obsidian vault; your notes and overrides in it feed the game
```

```sh
npm test                 # engine tests
npm run sim -- 25 7      # 25 years headless with seed 7, prints the headline history
npm run sim -- 25 7 IND  # same, with India exempt from AI control
npm run data             # refresh World Bank data and rebuild geometry
```

## The vault

`vault/` is an Obsidian vault generated from the same data the game starts with: a note per country, bloc, war, flashpoint, commodity and chokepoint, cross-linked so the graph view and backlinks show how they connect (for example, which importers sit behind the Strait of Hormuz, or every flashpoint a country is party to). Open the folder in Obsidian and start from `Index`.

It is also an input. Text you write under `## Notes` in a country note is kept across rebuilds and is passed to the language-model governments and your cabinet as analyst notes on that country. Values you set under `overrides:` in a note's frontmatter (nationalism, economic line, stability, aggression, debt, standing relations with another country) replace the seeded ones. `npm run vault` reads your edits, regenerates everything else and writes `data/seed/vault.json`; `npm run build` then picks them up. See `vault/README.md`.

## Data licences

World Bank Open Data is CC BY 4.0. Natural Earth is public domain.
