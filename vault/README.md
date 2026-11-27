# How this vault works

Open this folder in Obsidian. Everything between the generated markers in a note is rebuilt by `npm run vault`; do not edit it. Two things are yours and survive rebuilds:

**Notes.** Anything you write under `## Notes` in a country note is kept. The game also hands it to the language-model governments and to your cabinet as analyst notes on that country, so what you write there shapes how they play.

**Overrides.** In a country note's frontmatter, add values under `overrides:` to replace the seeded ones:

```yaml
overrides:
  nationalism: 70      # 0 to 100
  econ: -20            # -100 statist to 100 radical market
  religious: 10        # 0 to 100
  democracy: 55        # 0 to 100
  stability: 48        # 0 to 100
  aggression: 0.4      # 0 to 1: readiness to act on a claim
  debt: 95             # % of GDP
  relations:           # standing bias in relations with another country, -100 to 100
    CHN: -40
```

Then run `npm run vault` (writes `data/seed/vault.json`) and `npm run build`.
