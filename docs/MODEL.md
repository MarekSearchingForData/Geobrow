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
