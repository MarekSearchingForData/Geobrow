# research-resources.json — sources and caveats

Compiled 27 Nov 2026. Shares are percent of world total; countries below roughly 1.5–2% are omitted. "Derived" means computed by me from the cited table.

## oil — data year 2025 — HIGH (production), MEDIUM (net exports)
- Source: Energy Institute Statistical Review of World Energy 2026 (75th ed., released 30 Jun 2026), tables "Oil: Production" and "Oil: Consumption". Read from the KPMG-hosted copy: https://assets.kpmg.com/content/dam/kpmgsites/au/pdf/2026/statistical-review-of-world-energy.pdf
- `production_share`: the Review's own 2025 share column (crude + condensate + NGLs; world 100.59 mb/d).
- `net_export_share`: derived as production minus consumption, divided by the sum of all positive balances (about 47.7 mb/d). NGA, LBY, AGO and GUY use my approximate consumption figures because the Review does not itemise them: treat those four as LOW.
- Caveat: these are pre-war 2025 shares. In 2026 Gulf exports are heavily disrupted (see chokepoints).

## gas — data year 2025 — HIGH (LNG), MEDIUM (total)
- Source: same Review, tables "Natural gas: LNG exports" and "Trade movements 2025 by pipeline".
- `lng_export_share`: the Review's share column (gross LNG trade 578.5 bcm, includes re-exports).
- `export_share`: derived, (pipeline + LNG exports) / (567.6 + 578.5 bcm). Pipeline table excludes intra-region trade except Norway to Europe. Canada includes about 3 bcm of LNG that the Review lumps into "Other Americas".

## minerals — data year 2025
- Mining: USGS Mineral Commodity Summaries 2026 (2025 estimates), https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-{rare-earths,lithium,cobalt,nickel,copper,graphite,gallium}.pdf — HIGH.
- Refining (lithium, cobalt, nickel, graphite, rare earths): IEA Global Critical Minerals Outlook 2026, annex supply tables (2025), https://iea.blob.core.windows.net/assets/19c60aa0-ee07-4a20-a138-33c967ac5008/GlobalCriticalMineralsOutlook2026.pdf — HIGH.
- Copper refining: USGS MCS 2026 refinery production. Gallium refining: USGS primary low-purity gallium (China 99%) — HIGH.
- Caveats: USGS lithium world total excludes US output (withheld). IEA rare-earth refining covers the four magnet rare earths only; IEA graphite refining is battery-grade anode material; IEA lithium table gives China 73.7% while its text says 75%. USGS rare-earth mining for Myanmar, Thailand, Madagascar is based on Chinese import data.

## food
- Crop export shares — USDA PSD Online bulk files (10 Nov 2026 release), marketing year 2025/26, https://apps.fas.usda.gov/psdonline/downloads/psd_grains_pulses_csv.zip and psd_oilseeds_csv.zip — HIGH. Wheat, maize, rice use "TY Exports"; soybeans use "Exports".
  - Wheat: USDA reports the EU as one bloc (14.0%). I split it across ROU, FRA, POL, DEU, LTU using European Commission soft-wheat exports to 14 Jun 2026 (reported by Reuters/UkrAgroConsult, https://ukragroconsult.com/en/news/eu-wheat-exports-slightly-lag-last-season-in-2025-26/). The Commission flags French and Polish data as incomplete — MEDIUM for those five. About 1.5 points of EU exports (Bulgaria, Latvia, others) are unallocated.
- Fertilizer export shares — MEDIUM/LOW.
  - Nitrogen: FAOSTAT "Fertilizers by Nutrient", export quantity, total N, 2024, https://bulks-faostat.fao.org/production/Inputs_FertilizersNutrient_E_All_Data_(Normalized).zip. FAOSTAT shows almost no Iranian exports, which is wrong; IRN 4.7 is my patch (about 4.6–5 Mt urea, per TFI's "Iran 9% of urea exports", https://www.tfi.org/wp-content/uploads/2025/07/Mid-Year-2025-Fertilizer-Market-Update.pdf). LOW for IRN.
  - Phosphate: FAOSTAT total P2O5, 2023. The 2024 Morocco figure doubles implausibly, so I used 2023.
  - Potash: Natural Resources Canada 2024 (Canada 22.9 Mt of 59.2 Mt; Russia 19.6%, Belarus 18.7%, Israel 5.8%, Germany 5.5%), https://natural-resources.canada.ca/minerals-mining/mining-data-statistics-analysis/minerals-metals-facts/potash-facts (Russia/Belarus/Israel/Germany split via a secondary table citing NRCan). LAO from FAOSTAT 2024; JOR 4.5 is derived from USGS production assuming it is all exported — LOW.
  - Cross-check: IFA Medium-Term Outlook 2026 puts Iran+Qatar+Saudi+UAE+Bahrain at 34% of urea, 18% of DAP/MAP, 23% of ammonia and 49% of sulfur trade (2024).
- `cereal_import_dependency_pct` — FAOSTAT Suite of Food Security Indicators, item 21035, 3-year average 2022–2024 for 171 of 181 countries (older for 10), https://bulks-faostat.fao.org/production/Food_Security_Data_E_All_Data_(Normalized).zip — HIGH. Caveat: the current FAOSTAT series is floored near zero for net exporters (Russia 0.5, Ukraine 0.6, Australia 3.2), not negative as in older releases.
- `acute_food_insecurity` — MEDIUM. Sources: FAO-WFP Hunger Hotspots, Dec 2026–May 2027 outlook, released 27 Nov 2026 (https://allafrica.com/stories/202611270343.html); Global Report on Food Crises 2026 (https://www.agensir.it/wp-content/uploads/2026/04/Global-Report-on-Food-Crises-2026.pdf) and its Sept 2026 mid-year update (https://www.fightfoodcrises.net/articles/mid-year-update-2026-grfc-now-available).
  - Level 3: Hunger Hotspots "highest concern" (SDN, SSD, SOM, NGA, YEM) plus PSE (famine confirmed in Gaza in 2025; now listed "very high concern", so 3 is the cautious reading).
  - Level 2: "very high concern" (AFG, COD, HTI) plus GRFC countries with large Phase 4 populations or Phase 5 pockets (MMR, PAK, CAF, MLI). The cut-off is my rule.
  - Level 1: other hotspots and GRFC 2026 food-crisis countries read from the report's maps; the list may miss a few of the 47. Egypt and Jordan are left out because only their refugee populations are covered.
- `fao_food_price_index` — 133.9 for October 2026 (released early Nov), per FAO via press coverage (https://www.global-agriculture.com/global-agriculture/fao-food-price-index-falls-for-third-month-as-cereals-and-dairy-ease/) — MEDIUM (not read on fao.org). The November figure is due in early December. Index is about 6% above a year earlier and has fallen three months running.

## chokepoints
- Oil and LNG shares, and flows — EIA, energy security / world oil transit chokepoints tables, released 10 Nov 2026, https://www.eia.gov/outlooks/steo/report/energysecurity/article.php — HIGH for 2025 baselines, MEDIUM for 2026 Hormuz (EIA says AIS data there is unreliable).
  - `oil_share_pct` is percent of **world total oil supply** (106.6 mb/d, EIA average 2Q25–4Q25), not of seaborne trade. `lng_share_pct` is percent of world gross LNG trade (56.0 bcf/d, from the Energy Institute's 578.5 bcm). Both are derived from the pre-war 2Q25–4Q25 average. Taiwan Strait oil and LNG: null, not in EIA.
- `trade_share_pct` — mixed bases, MEDIUM/LOW. Hormuz 11% and Panama 3% of seaborne volume (UNCTAD Review of Maritime Transport 2025 and 2024); Suez about 10% of volume, pre-crisis (UNCTAD 2024); Bab el-Mandeb set equal to Suez (same route, my assumption); Malacca and Taiwan Strait 21% each of maritime trade **by value** (CSIS ChinaPower, 2024, https://features.csis.org/chinapower/china-taiwan-strait-trade/). Turkish, Danish, Cape: null.
- `grain_share_pct` — LOW. Chatham House, "Chokepoints and Vulnerabilities in Global Food Trade" (2017, 2015 data), https://www.chathamhouse.org/sites/default/files/publications/research/2017-06-27-chokepoints-vulnerabilities-global-food-trade-bailey-wellesley.pdf. Malacca (108 Mt) and Hormuz (24 Mt) are divided by about 465 Mt of 2015 wheat+maize+rice+soy trade; Turkish Straits and Panama are built from the report's "a fifth of wheat / a sixth of maize / a fifth of soybean" statements. Others null.
- `status_nov_2026` and `flow_vs_normal_pct` — MEDIUM for Hormuz, Suez, Bab el-Mandeb; LOW for the rest.
  - Hormuz: 45 is oil flow (EIA 3Q26 9.1 vs 21.4 mb/d = 43%; Kpler 8.3 mb/d in the week to 11 Nov = 48%). Other measures differ widely: AIS-visible crossings about 7% of normal (https://hormuz.now/faq, 27 Nov), UKMTO traffic about 30% (16 Oct), and Wikipedia cites 14 mb/d on 21 Oct (https://en.wikipedia.org/wiki/2026_Strait_of_Hormuz_crisis). Sources also disagree on "closed" versus "restricted".
  - Bab el-Mandeb and Suez: vessel transits versus pre-2023 levels, September 2026 (US MARAD advisory 2026-013; alupetra tracker; Suez Canal Authority figures via FreightWaves). No October/November official figure found. Oil volumes through both are above 2025 because Saudi crude now loads at Yanbu.
  - Malacca, Turkish, Danish, Cape: ratio of EIA 3Q26 oil flow to the 2025 average; vessel traffic itself is normal. Cape's 2025 baseline already includes Red Sea diversions.
  - Panama: 32 slots versus about 36 (ACP announcements Aug–Sep 2026); November status not confirmed.
  - Taiwan Strait: no November 2026 source found; "open" is absence of reported disruption.

## chips — LOW to MEDIUM overall
- `advanced_logic_share` — node cut-off **7nm and below**. TrendForce forecast for 2025 made in Aug 2022, https://www.trendforce.com/presscenter/news/20220801-11322.html — LOW. No current measured figure was found. Cross-checks: SIA/BCG 2024 has the US at 0% of sub-10nm logic in 2022; OECD (Sept 2025 data, <20nm) ranks Taiwan 1.55M, US 0.84M, China 0.39M wafers/month.
- `all_fab_capacity_share` — SEMI World Fab Forecast (June 2024) projection for 2025: 33.7M wafers/month (200mm-eq.), https://www.semi.org/en/news-media-press-releases/semi-press-releases/global-semiconductor-fab-capacity-projected-to-expand-6%25-in-2024-and-7%25-in-2025-semi-reports — MEDIUM. USA is SEMI's "Americas". Europe & Mideast (8.0%) and Southeast Asia (5.3%) are not split by country and are omitted.
- `memory_share` — revenue by company HQ, 2Q 2026, derived from TrendForce DRAM ($154.7bn: Samsung 39.4%, SK hynix 24.9%, Micron 23.3%) and NAND (top five $68.9bn = 87.6%) press releases, https://www.trendforce.com/presscenter/news/20260907-13219.html and https://www.trendforce.com/presscenter/news/20260818-13186.html — MEDIUM. CHN 10.0 is the residual (CXMT, YMTC and minor others), LOW. This is company revenue, not fab location.
- `equipment_share` — LOW. Yole: North America-headquartered vendors about 40% of 2025 wafer-fab-equipment revenue of $129bn (https://www.semiconductor-digest.com/wafer-fab-equipment-a-booming-market-built-on-a-fragmenting-supply-chain/); Japan "about a quarter" (Yole, 2024); ASML 23% (secondary); CHN derived from 17% domestic capture of China's roughly 38% of purchases; KOR is the residual.
- `euv_monopoly` — NLD (ASML). Not re-sourced; uncontested.

## ai
- `compute_share` — measure: **cumulative AI accelerator compute delivered 2022 to June 2026, in H100-equivalents** (27.4M total), Epoch AI chip imports explorer, 27 Oct 2026, https://epoch.ai/latest/introducing-the-ai-chip-imports-explorer — MEDIUM. Only four entries are published; no other country exceeds 2%. `EUU` is the EU as a bloc (not an ISO country code). Singapore is netted out as a transshipment hub; Taiwan is not estimated.
- `capability_index` — Tortoise Global AI Index, 2024 edition (leader already 100), top 30 of 83, read from a secondary listing (https://www.lovemoney.com/gallerylist/387823/the-worlds-ai-superpowers-ranked) — MEDIUM, integer-rounded. Only 30 countries found, not 40. Alternative: Stanford Global AI Vibrancy Tool 2025 (2024 data), raw scores USA 78.6, CHN 36.95, IND 21.59, KOR 17.24, GBR 16.64, SGP 16.43, ESP 16.37, ARE 16.06, JPN 16.04, CAN 15.56, CHE 14.86, LUX 14.73, FRA 14.63, ISR 14.26, DEU 13.15 (secondary reports; full 36-country table not retrieved). The two indices rank India very differently (10th vs 3rd).
- `private_investment_share` — Stanford AI Index 2026, Fig. 4.2.8 (Quid), 2025: $344.7bn world, US $285.9bn, https://hai.stanford.edu/assets/files/ai_index_report_2026.pdf — HIGH. Only the top 15 countries are published.
- `frontier_lab_countries` — judgment: USA, CHN, GBR (Google DeepMind), FRA (Mistral) — MEDIUM.
- `export_controls` — MEDIUM. Jan 2026 H200 rule: https://www.iaps.ai/research/bis-licensing-policy-for-h200s. Nov 2026 remote-access and five-country rule: law-firm summaries (https://www.gibsondunn.com/wp-content/uploads/2026/11/bis-expands-advanced-computing-controls-to-address-data-center-remote-access-and-third-country-diversion.pdf, https://www.gtlaw.com/ar/insights/2026/11/bis-interim-final-rule-targets-remote-access-to-advanced-semiconductors-rescinds-ai-diffusion-rule); Federal Register text not read. The US, Dutch and Japanese equipment entries are from background knowledge and were not re-verified. China's mineral export controls do not fit the "what" enum and are under `current_shocks`.
- `state_of_play_nov_2026` — LOW/MEDIUM. Model names and dates come from aggregator sites (https://www.respan.ai/articles/best-frontier-ai-models, https://www.demandsphere.com/research/demandsphere-radar/ai-frontier-model-tracker/), not lab announcements. The US–China gap estimate and the China H200 import block are from a newsletter and a news blog.

## current_shocks — MEDIUM
- Hormuz, blockade: hormuz.now, Wikipedia, EIA (above). Brent and demand: IEA Oil Market Report Nov 2026 via press summaries (https://www.5paisa.com/blog/brent-crude-slips-below-92-iea-q4-oil-surplus-view, https://www.newsquawk.com/headlines/iea-oil-market-report--november-2026-); the IEA page itself returned 403.
- Qatar LNG: Bloomberg/Kpler, 26 Nov 2026 (https://www.bloomberg.com/news/articles/2026-11-26/qatar-has-boosted-lng-exports-to-their-highest-since-february). No late-November TTF/JKM price was found.
- Red Sea: MARAD advisory 2026-013 (https://www.maritime.dot.gov/msci/2026-013-red-sea-bab-el-mandeb-strait-gulf-aden-arabian-sea-and-somali-basin-houthi-attacks), Al Jazeera 13 Sep 2026, SeaVantage 25 Nov 2026.
- Fertilizer: S&P Global, Argus, Kpler; early-Nov urea price from a reposted market report (LOW).
- Ukraine grain capacity: Reuters via Ukrainska Pravda, 15 Jul 2026; no November update found. Russian ports: Reuters via energynews.pro and Maritime Executive, Nov 2026.
- El Niño, Panama: Reuters/S&P Aug–Sep 2026; Hunger Hotspots 27 Nov 2026.
- Memory shortage: TrendForce, CSIS. China mineral controls: MOFCOM Announcements 58 and 59 of 2026 as reported by secondary sites (conflicting coverage on the rare-earth part; LOW). Cobalt, nickel: S&P Global, Argus.

## Null or weak fields
- Null: `oil_share_pct` and `lng_share_pct` for taiwan_strait; `trade_share_pct` for turkish_straits, danish_straits, cape_of_good_hope; `grain_share_pct` for bab_el_mandeb, suez, taiwan_strait, danish_straits, cape_of_good_hope.
- LOW: chips.advanced_logic_share, chips.equipment_share, memory CHN, grain_share_pct (all), fertilizer IRN and JOR, oil net exports for NGA/LBY/AGO/GUY, status of taiwan_strait/malacca/panama for November, ai.state_of_play model names.
