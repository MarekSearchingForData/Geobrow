# Model notes

All rules are in `src/engine`. This file records the main formulas and why they are shaped the way they are. Constants were tuned by running `npm run sim` across seeds until 25-year histories looked varied but believable: world GDP roughly doubling, a handful of interstate wars per decade, a few coups a decade, great powers mostly deterred from fighting each other.

## Starting state (`world.js`)

| Field | Derived from |
|---|---|
| `democracy` 0–100 | 50 + 20 × WGI Voice and Accountability |
| `govEff` 0–100 | 50 + 20 × WGI Government Effectiveness |
| `stability` 0–100 | 50 + 14 × WGI Political Stability + 6 × Government Effectiveness |
| `tech` 0–100 | 20 × log10(GDP per head / 500) + 8 × R&D share of GDP |
| `budget.mil` | military spending, % of GDP |
| `budget.invest` | 2 + R&D share |
| `budget.social` | whatever makes the opening deficit hold the debt ratio about steady |
| `forces` | (military spending in $bn, PPP-adjusted)^0.65 × technology × manpower |

Every country starts in equilibrium: the gap between what the formulas imply and the real starting value of stability and inflation is stored as an offset that fades over a few years. That is why nothing lurches in the first month.

## Economy (`sim.js`)

Annual growth, applied monthly:

```
potential + 0.4
+ 0.35 × (investment − norm)            capped ±1.5
+ 0.02 × (stability − 50)
+ (global cycle + global shocks) × (0.5 + 0.5 × openness)
+ oil effect                            exporters gain, importers lose
+ trade deals                           up to +0.6
− sanctions received                    sender's share of world GDP × severity × openness, fading to 40% over five years
− sanctions imposed
− 9 × war pressure                      0–1; home-soil wars are ruinous, distant ones against weak states are not
− 0.02 × debt above max(100, starting debt)
− 0.12 × military spending above 5% of GDP
± noise
```

`potential` is half the country's recent real growth and half a convergence term, `clamp(6.5 − 2.6·log10(GDP per head / 800), 1.6, 6.5) × (0.4 + 0.006·govEff)`, re-derived yearly as the country gets richer.

Revenue is `18 + 0.22·govEff` % of GDP plus oil rents. Interest is `1 + 0.03·(debt − 60)·(1.5 − govEff/100) + 0.03·(100 − stability)` %. The deficit adds to debt; nominal growth erodes it.

## Stability

Target stability is governance, regime legitimacy (`0.15·|democracy − 50|`, so consolidated democracies and consolidated autocracies both hold together and hybrids wobble), growth, inflation above 5%, social spending relative to what the public is used to, war weariness, civil war and timed modifiers. Actual stability moves 7% of the way to target each month.

## Relations

```
+50 shared defence pact   +22 shared economic bloc   +8 shared forum
+16 − 0.4 × |democracy gap|          +5 same region      +10 trade deal
−14 × sanction severity   −90 at war   +60 patron and client
+ seeded history   − 0.5 × (infamy of both), unless allied
+ memory of recent acts (decays 1.5% a month)
```

## War (`wars.js`)

Each side's strength is the sum of its members' forces × projection × commitment × morale, plus 4% of each arms supplier's forces. Projection is 1.25 at home, 1 next door, otherwise `0.8 × reach / distance` where reach grows with the square root of relative force size. The score moves by `5 × (A − D)/(A + D)` a month plus noise; ±100 is total victory. Low-intensity wars (blockades, air campaigns) carry an intensity below 1 that scales movement, attrition and cost.

Nuclear rules: a nuclear-armed defender past score 55 warns, and past 70 has a 5% monthly chance of using weapons. AI attackers settle at 55. A nuclear-armed attacker losing badly has a 1.2% monthly chance. Use devastates the target (and the user, if the target can answer), brings sweeping sanctions and a multi-year global slump.

AI war decisions need a claim from the seed file, relations below −35, no truce, and odds above 55%; the monthly chance scales with the country's aggression and global tension, and falls by 92% if the target has a nuclear umbrella.

## Known simplifications

- One government per country. Yemen's Houthi authorities, for example, are modelled as "Yemen" in the Saudi war and as a civil war inside it.
- No territory changes hands. Conquest makes a client state.
- No population structure, sectors or bilateral trade flows; openness and bloc membership stand in for trade.
- Leaders are not modelled, so the seed's judgement of each state's aggression does that work.
- Debt can fall faster than is realistic in fast-growing economies.

## Commodity markets and food (`markets.js`)

Five markets: oil, gas, food, critical minerals and chips. Each has world supply shares by country from `data/seed/resources.json`. Every month the model adds up the share of world supply that is off the market:

- producers at war (70% of a defender's output, 20% of an attacker's, scaled by intensity) or in civil war;
- exporters under sweeping sanctions from more than a third of the world economy (12% of their oil and gas);
- exporters that have restricted exports (60% of their share);
- regional harvest failures (10–30% of a region's grain for a year, a little more often as the decades pass);
- cargo stuck behind a chokepoint. Each chokepoint has a traffic level that falls when a littoral state is at war and recovers afterwards; 55% of blocked cargo is lost, the rest reroutes.

The price index moves toward `100 × (1 + elasticity × share lost)`, with elasticities of 3 (oil), 3.5 (gas), 4 (food and minerals) and 6 (chips). Dear gas feeds into food through fertiliser.

Each country's exposure comes from its World Bank trade structure: net food, fuel and ore exports as a share of GDP. Food vulnerability combines cereal import dependency (FAO where available, otherwise inferred from cereal output per head), undernourishment, income and whether it is already a hunger hotspot. Food stress, in stability points, is `price spike × vulnerability × 34`, worse in a civil war. High stress raises the odds of protests and, with war or acute hunger, famine. Exporters respond to a spike by banning exports, which deepens it.

## AI race (`airace.js`)

Each country has an AI capability score where 100 stands for transformative AI and today's leader sits at 68. Seeds come from a published national AI ranking and compute shares; unranked countries are inferred from general technology.

Monthly progress is `0.1 × investment × compute access × talent × (1 − ai/115) × economy size`, plus slow diffusion to countries far behind the frontier. Compute access falls with chip export controls, weighted by the controlling country's share of chip and tool production, and with chip scarcity; a country cut off slowly builds its own supply chain.

AI adds `0.045 × (ai − starting ai)` points to growth, strengthens armed forces, and unsettles politics through job losses unless social spending rises. The frontier crossing 74, 82, 90 and 97 triggers world events.

## Ideology (`politics.js`)

Each government has a regime family and three leanings: nationalism, economic orientation and the role of religion, seeded from `data/seed/politics.json` for about a hundred countries and inferred from governance scores for the rest. Elections fall on their real scheduled dates where known.

Public anger combines inflation, weak growth, youth unemployment, inequality, food stress, AI job losses, war weariness and refugee inflows. When a government loses an election, the chance that outsiders win rises with anger and with nationalism next door; otherwise the other mainstream bloc takes over and the country drifts back toward the centre. Populists in office erode the democracy score month by month. Coups install juntas; revolutions open a two-year transition that can end in democracy, a hybrid regime or clerical rule.

Ideology feeds back: similar governments like each other a little more, nationalist governments value blocs less, spend more on arms and are likelier to act on a claim.

## Flashpoints (`flashpoints.js`)

Named disputes with a tension level from 0 to 100, seeded from the research file. Tension follows relations between the parties and their nationalism, jumps with incidents (commoner when already hot) and eases with talks. It multiplies the chance that a government acts on a territorial claim, from 0.1× in calm to 2.4× on the brink, so wars grow out of crises. A Taiwan Strait crisis above 85 squeezes the chip market even without a shot fired.

## Trade flows (`flows.js`)

The base is real bilateral trade for 2023 in four groups (fuels, food, ores and metals, electronics and machinery) plus all goods, from the World Bank's WITS database (`npm run flows`). The importer's own report is used where it exists and the exporter's otherwise, which covers economies that do not report. About 1,400 to 1,900 links per group are kept: every link that matters to the world market or to either partner.

Each month every link is tested. It delivers nothing if the two are at war; less if the exporter is at war, in civil war, has restricted exports or lost a harvest; less if either has sanctioned the other since the start (12%, 55% or 85% of normal by severity; older sanctions are already in the 2023 figures); and less for each disrupted chokepoint on its route. Routes are assigned by geography: Gulf cargo through Hormuz (less for Saudi, Emirati and Iraqi crude, which has pipelines), Europe–Asia through Suez and Bab el-Mandeb, East Asia's westward trade through Malacca, Black Sea grain through the Turkish Straits, and so on. Land neighbours trade overland.

What fails to arrive is the importer's shortfall. Importers adapt by up to 70% over a couple of years. Growth falls with shortfall × that import bill's share of GDP, and exporters lose revenue on what they cannot ship. Grain that does not arrive adds to food stress directly.

Sanctions now bite by the trade actually at stake between the two countries, plus a smaller term for finance and technology that scales with the sender's size.

## The player's cabinet (`cabinet.js`)

The player can govern by typing an order. A language model playing the cabinet gets the same briefing the regional desks get, the world situation and the full list of moves with their costs, and returns its reading of the order, an assessment, who will push back, a list of steps, budget changes, what must wait, and the main risk. `reviewPlan()` treats that reply as untrusted: unknown moves and targets are dropped, every step is run through `check()`, steps beyond the available influence are refused, text is length-limited, and budget changes are clamped. Nothing happens until the player approves; `executePlan()` re-checks each step as it acts. With the standing-order option on, the cabinet acts each January on the latest order, and never starts a war or a weapons programme by itself.

## Intelligence (`intel.js`)

Every act a government carries out is recorded, whether or not it makes the news. Most acts are public. Some are secret: funding another country's opposition, a weapons programme, espionage. Governments also hold secret intentions: the yearly instructions on whom to court and isolate, a shift to a hawkish line, officers plotting, a search for a way out of a war, and above all a decision to attack. A war decision now takes two to five months to carry out and is called off if the moment passes; half the time the build-up is visible to everyone, the other half only a spy would know.

The player sees a country through three things: what it makes public, what allies share, and a spy network there (0 to 100). Without good visibility, another country's military strength and stability are shown as estimates with an error that is fixed for the year. A network costs influence to build, fades slowly, and is sometimes rolled up by counter-intelligence, at a cost in relations. Each month every hidden fact has a chance of reaching the player that grows with the network; a standing assessment arrives about twice a year. Thin networks also pass on rumours that are false and look like any other report. Reports carry a confidence level set by the network's strength.

Each quarter the service files a brief built from the record: what was aimed at the player, what the major powers and neighbours did (weighted by importance), what the sources reported, and a watch list of markets, chokepoints, flashpoints and coming elections. In the Claude-hosted version the player can ask for a prose write-up; the model is given only the brief's facts.

## Nuclear use, escalation and nuclear winter (`doom.js`)

Three rungs: a tactical strike on forces in the field, a limited strike on a few dozen targets, and a full attack with 60% of the arsenal. Damage saturates: with `need = 25 + 7·sqrt(population in millions)` warheads, a full attack destroys `1 − exp(−used/need)` of a country, costing up to 90% of its economy and 45% of its people; past 50% destroyed, the state fails.

Each use invites an answer. A nuclear-armed victim replies with probability 0.6 (tactical), 0.85 (limited) or 0.97 (full; 0.75 if it is already more than 90% destroyed), and half the time, a quarter after tactical use, one rung higher. A victim without weapons may be answered for by a nuclear ally (0.35 after a limited strike, 0.6 after a full one). The first user, and anyone going beyond tactical use, is sanctioned by every substantial economy not allied to it.

In a war, a nuclear power on the losing side has a monthly chance of reaching for its next rung once the front passes 45% against it: `0.012 × (0.4 + 2 × desperation) × nationalism factor`, more than doubled if it is losing on its own soil. AI attackers still stop short of overrunning a nuclear state; the player may push on.

Burning cities put soot in the stratosphere: about 0.045 Tg per warhead on cities, capped per country. World harvests fall by `1 − exp(−soot/60)`: roughly 8% for 5 Tg (a regional war), 54% for 47 Tg and 92% for 150 Tg, in line with Robock, Toon and Xia et al. Soot decays about 1.8% a month. While the loss exceeds 12%, people starve everywhere in proportion to food vulnerability and import dependence. The food market, trade flows and famine events all see the loss as well.

A running toll counts deaths from war, nuclear strikes, famine and disease.

## Scenarios and the crisis lab (`scenarios.js`)

A shock is an event forced from outside the rules: a war (the attacker leaves any pact in the way), a nuclear strike, a closed chokepoint, a lethal pandemic, a financial collapse, a failed world harvest, a coup, a state collapse. Starting scenarios are scripts of shocks on a timetable; the crisis lab fires single shocks on demand and marks the run as a sandbox. After a shock, everything else follows the ordinary rules.

## Armed forces on the map (`military.js`)

A country's strength is split into armies (land and air) and fleets, about one formation per seven points of strength, with a naval share set per maritime power. Each formation is somewhere: at home, stationed abroad, at a front, or (fleets) on a chokepoint. Moves take one to five months by distance. Today's main foreign deployments and the armies already committed to wars in progress are seeded.

Where they are changes the war model. Each participant's weight is multiplied by `0.35 + 0.65 × (share of its army in the theatre ÷ the share normally committed)`, where the normal share is 60% for a war leader and 30% for an ally, capped at 1.25 for attackers and 1.6 for defenders. So deploying the normal share reproduces the abstract model, more helps, and forces left at home barely count. A defender fights with `0.4 + 0.6 ×` the share of its army that is at home. Wars flagged as air and naval campaigns ignore army placement. A fleet offshore adds half its strength.

When a government weighs an attack, the defender's allies get credit for forces already stationed there, so a garrison lowers the attacker's odds: deterrence. Stationing an army next to a rival also raises tension on the flashpoint they share.

A fleet on a strait can escort (each month it gets a little more cargo through a troubled passage, never all of it) or blockade: traffic falls toward `1 − blockade ÷ (blockade + escort + 2.5)`. A blockade raises world tension, costs the blockader reputation and angers the littoral states.

A formation is sent home if its host no longer accepts it: hosts are allies, clients, countries where relations are 55 or better, co-belligerents, and any country you are at war with. Strength abroad adds to the debt.

AI governments move armies to their wars, mass on a border before a planned attack, and bring them home afterwards. They do not yet redeploy fleets or reposition for deterrence.

## Religion (`religion.js`)

Each country has a religious composition: shares for Christian, Muslim, Hindu, Buddhist, Jewish, folk and traditional, other, and unaffiliated, plus Catholic, Protestant, Orthodox, Sunni and Shia shares where they are at least about 3% of the population. The data is in `data/seed/religion.json` (sources in `docs/research-religion.md`); a country missing from it gets a rough regional estimate, flagged in its panel. From the shares the model derives the largest faith, its leading branch if one holds at least half of it, the largest minority, and a diversity index.

How much religion matters to a state's behaviour depends on `pol.religious`, the role of religion in the state (0 secular, 100 clerical rule), which already came from the politics research.

**Between states.** With `r` the mean of the two governments' `pol.religious` divided by 100: the same faith adds `3 + 9r` to relations (and `2 + 4r` more for the same branch); a Sunni-led and a Shia-led state get `2 − 16r`, so secular ones barely notice and religious ones are rivals; different faiths subtract `7r²`, which is negligible unless both states are religious.

**Inside a state.** Sectarian tension is `diversity × (0.35 + religious/100 + nationalism above 50 / 120 + 0.15 if populist) × 62`, plus a little for civil war and insurgency. Tension already present at the start is part of the country's real stability; tension added since costs stability. Above 22 it can break out as communal violence; above 40 in a less-than-democratic state the government may move against a minority, which angers governments of that minority's faith and sends refugees to co-religionist neighbours.

**Solidarity.** While a country is under attack by a state of another faith or branch, religious governments that share the defender's faith cool toward the attacker month by month.

**Drift.** Each year the unaffiliated share grows slightly in countries above about $18,000 a head, religion's role in the state creeps up in unstable, religiously uniform countries and down in rich ones, and a nationalist-populist election win in a uniform country raises it. A revolution captured by clerics produces a religious state named for the majority faith.

**Policy.** A government can appeal to co-religionists abroad (warmer relations with states of the same faith, cooler with religious states of others), favour the majority faith (steadies a uniform country, divides a mixed one, and costs standing with the minority's co-religionists), or curb religion's role in the state (eases minorities, angers a devout majority).

The model describes these dynamics and takes no view on any faith. It leaves out a great deal: denominations beyond the five branches, religiosity of the population as distinct from the state, and religious institutions as actors.

## The agenda (`advisor.js`)

A list of what is waiting on the player and what their staff recommend, rebuilt each month from the state of the world and rated one to three stars: three for things that can end the government or the country if ignored (stability under 35, debt past the crisis line, a neighbour massing troops, a flashpoint on the brink, a war being lost), two for things costing the player now (a war, low stability, a large deficit, high inflation, food stress, missing fuel imports, an election within nine months, sanctions, an ally under attack), and one for opportunities (unspent influence, a trade deal on offer, no spy network on the main rival, lagging in AI). Where there is an obvious move the item carries it, and the move is checked against the rules before it is offered.

Each item has a key. An acknowledged recommendation stays quiet for twelve months; an acknowledged pending matter stays quiet until its situation changes, because the key changes with it (a war that turns from even to losing comes back). The interface stops the clock when a new three-star item appears, unless the player turns that off.
