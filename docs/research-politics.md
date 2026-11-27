# research-politics: sources and verification notes

World state as of 27 November 2026. Companion to `research-politics.json` (141 governments, 32 flashpoints, 40 insurgencies, 8 trends).

## How to read the data

- Leaders and offices were checked against Wikipedia's "List of current heads of state and government" (fetched 27 Nov 2026), then cross-checked for the larger or recently changed countries against election and office pages.
- `nationalism`, `econ`, `religious` and `populist` are my judgement calls against the anchors in the brief. They are not taken from a dataset.
- `family` follows V-Dem "Regimes of the World" logic where I had it (closed/electoral autocracy mapped to `personalist_autocracy`, `one_party`, `military_junta`, `absolute_monarchy`, `theocracy` or `hybrid`). I did not open the V-Dem country table itself, so individual classifications are my mapping, not V-Dem's published label, except for the US downgrade, which V-Dem's press release states.
- Executive monarchies with elected governments (Morocco, Jordan) are coded `hybrid`; Gulf monarchies, Brunei, Eswatini and Kuwait (parliament suspended) are `absolute_monarchy`.
- Flashpoint `backers` keys are ISO codes only. For Sudan the RSF's backer (UAE) is in the name, since the RSF has no ISO code. Western Sahara uses `ESH` for the Polisario/SADR.
- Insurgency death figures are Wikipedia's running 2026 tallies in "List of ongoing armed conflicts"; treat them as rough.

## Sources by section

### Governments
- Leaders, all countries: https://en.wikipedia.org/wiki/List_of_current_heads_of_state_and_government
- 2026 chronology (elections, coups, leadership changes): https://en.wikipedia.org/wiki/2026
- Election dates: https://en.wikipedia.org/wiki/2026_national_electoral_calendar and https://en.wikipedia.org/wiki/List_of_elections_in_2026
- Last week's events: https://en.wikipedia.org/wiki/Portal:Current_events and https://en.wikipedia.org/wiki/Portal:Current_events/October_2026
- USA midterms: https://en.wikipedia.org/wiki/2026_United_States_elections
- UK: https://en.wikipedia.org/wiki/Andy_Burnham
- Japan: https://en.wikipedia.org/wiki/2026_Japanese_general_election
- Canada: https://en.wikipedia.org/wiki/Premiership_of_Mark_Carney
- Spain: https://en.wikipedia.org/wiki/2026_Spanish_general_election ; polls https://www.thestar.com.my/news/world/2026/11/09/spain039s-right-well-ahead-in-polls-for-november-29-election and https://en.ara.cat/politics/what-do-the-polls-for-the-spanish-elections-of-november-29-say_1_5874100.html
- Sweden: https://en.wikipedia.org/wiki/2026_Swedish_general_election ; https://www.riksdagen.se/en/news/articles/2026/nov/3/no-to-elisabeth-thand-ringqvist-cen-as-prime_cms6afacb7c-be00-432a-b75e-37e169872323en/
- Israel: https://en.wikipedia.org/wiki/2026_Israeli_legislative_election ; https://aljazeera.com/news/2026/11/8/israels-president-tasks-eisenkot-to-form-new-coalition-government ; https://www.aljazeera.com/news/2026/11/15/can-netanyahu-and-eisenkot-form-a-unity-government-in-israel
- Serbia: https://en.wikipedia.org/wiki/2026_Serbian_parliamentary_election
- New Zealand: https://en.wikipedia.org/wiki/2026_New_Zealand_general_election
- Hungary: https://en.wikipedia.org/wiki/2026_Hungarian_parliamentary_election
- Bulgaria: https://en.wikipedia.org/wiki/2026_Bulgarian_parliamentary_election
- Denmark: https://en.wikipedia.org/wiki/2026_Danish_general_election
- Netherlands: https://en.wikipedia.org/wiki/Jetten_cabinet
- Slovenia: https://en.wikipedia.org/wiki/2026_Slovenian_parliamentary_election ; https://www.gov.si/en/news/2026-06-05-national-assembly-confirms-new-government-cabinet/
- Romania: https://en.wikipedia.org/wiki/Luca_Niculescu ; https://www.euronews.com/2026/10/21/new-romanian-prime-minister-luca-niculescu-and-cabinet-members-sworn-in
- Poland: https://aljazeera.com/news/2026/11/1/polish-president-holds-crisis-talks-in-court-standoff
- Latvia: https://en.wikipedia.org/wiki/2026_Latvian_parliamentary_election
- Lithuania: https://en.wikipedia.org/wiki/Prime_Minister_of_Lithuania
- Moldova: https://en.wikipedia.org/wiki/Prime_Minister_of_Moldova
- Ukraine: https://en.wikipedia.org/wiki/Prime_Minister_of_Ukraine
- Bosnia: https://en.wikipedia.org/wiki/2026_Bosnian_general_election
- Colombia: https://en.wikipedia.org/wiki/Abelardo_de_la_Espriella
- Peru: https://en.wikipedia.org/wiki/2026_Peruvian_general_election
- Paraguay: https://en.wikipedia.org/wiki/Pedro_Alliana
- Venezuela: https://en.wikipedia.org/wiki/2026_United_States_intervention_in_Venezuela
- Cuba: https://en.wikipedia.org/wiki/2026_Cuban_crisis
- Bangladesh: https://en.wikipedia.org/wiki/2026_Bangladeshi_general_election
- Thailand: https://en.wikipedia.org/wiki/2026_Thai_general_election
- Iraq: https://en.wikipedia.org/wiki/Ali_al-Zaidi
- Syria: https://en.wikipedia.org/wiki/Syrian_transitional_government
- Lebanon: https://en.wikipedia.org/wiki/Next_Lebanese_general_election
- Senegal: https://en.wikipedia.org/wiki/Prime_Minister_of_Senegal
- Somalia: https://www.aljazeera.com/news/2026/10/15/somalia-says-it-will-hold-elections-in-2027 ; https://english.ahram.org.eg/News/581802.aspx
- Coups: https://en.wikipedia.org/wiki/List_of_coups_and_coup_attempts_since_2010

### Flashpoints
- Iran war, Hormuz, Gulf: https://en.wikipedia.org/wiki/2026_Iran_war
- Ukraine: https://www.aljazeera.com/amp/news/2026/11/17/ukraine-holds-peace-talks-with-us-europe-as-conflict-escalates ; https://en.wikipedia.org/wiki/Russo-Ukrainian_war_(2022%E2%80%93present)
- Yemen / Red Sea: https://en.wikipedia.org/wiki/Yemeni_civil_war_(2014%E2%80%93present)
- Lebanon / Levant: https://en.wikipedia.org/wiki/2026_Lebanon_war
- Gaza: https://en.wikipedia.org/wiki/Gaza_peace_plan
- Afghanistan-Pakistan: https://en.wikipedia.org/wiki/2026_Afghanistan%E2%80%93Pakistan_war
- Sahel: https://en.wikipedia.org/wiki/2026_Mali_offensives
- Horn of Africa: https://allafrica.com/stories/202611180081.html ; https://adf-magazine.com/2026/10/tensions-along-eritrea-ethiopia-border-risk-erupting-into-war/
- GERD / Egypt-Ethiopia: https://egyptianstreets.com/2026/10/02/egypt-expels-ethiopian-diplomat-in-reciprocal-move/ ; https://www.al-monitor.com/originals/2026/10/why-are-egypt-and-ethiopia-clashing-over-tigray-somalia-and-nile
- Sudan: https://en.wikipedia.org/wiki/Sudanese_civil_war_(2023%E2%80%93present)
- Great Lakes: https://en.wikipedia.org/wiki/M23_campaign_(2022%E2%80%93present) ; https://www.washingtontimes.com/news/2026/jan/19/congolese-soldiers-reenter-key-eastern-city-m23-rebels-withdrawal/
- Taiwan Strait: https://tsm.schar.gmu.edu/creeping-closer-timeline-and-analysis-of-the-justice-mission-2025-joint-exercise/
- Korea: https://www.koreatimes.co.kr/southkorea/defense/20261001/president-keeps-nk-dialogue-push-amid-dmz-mine-dispute
- South China Sea: https://news.usni.org/2026/10/09/philippine-and-chinese-incidents-spike-in-south-china-sea-luzon-strait
- East China Sea: https://en.wikipedia.org/wiki/2025%E2%80%932026_China%E2%80%93Japan_diplomatic_crisis ; https://thedefensepost.com/2026/07/07/japan-china-face-off/
- China-India: https://www.defensenews.com/global/asia-pacific/2026/09/17/india-says-china-has-scaled-back-troop-numbers-along-their-border/
- Baltic: https://www.euronews.com/2026/11/11/a-restless-and-difficult-night-in-the-baltics-as-nato-fighter-jets-fail-to-shoot-down-dron ; https://www.aljazeera.com/news/longform/2026/6/10/baltic-states-fear-russia-ukraine-war-spillover-after-drone-incursions
- Transnistria: https://www.themoscowtimes.com/2026/08/05/tensions-rise-between-moldova-and-russia-as-transnistria-fears-electricity-collapse
- South Caucasus: https://eurasianet.org/assessing-armenian-azerbaijani-peace-deal-one-year-later
- Cyprus: https://en.protothema.gr/2026/08/26/cyprus-issue-christodoulides-and-erhurman-agree-on-weekly-meetings/
- Western Sahara: https://www.africanews.com/2026/02/23/us-hosts-new-western-sahara-talks-amid-deep-divergences/
- Essequibo: https://www.jamaicaobserver.com/2026/05/11/venezuela-reiterates-position-icj-no-jurisdiction-border-dispute-guyana/
- Thailand-Cambodia: https://www.nationthailand.com/news/40073279 ; https://www.npr.org/2025/12/27/g-s1-103785/thailand-cambodia-new-ceasefire-agreement
- Arctic / Greenland: https://en.wikipedia.org/wiki/Greenland_crisis
- Haiti: https://www.africanews.com/2026/10/31/2000-salvadoran-troops-deploy-to-haiti-to-help-fight-gangs/ ; https://aljazeera.com/news/2026/11/5/el-salvadors-bukele-touts-military-intervention-in-haiti

### Insurgencies
- Master list and 2025/2026 death tallies: https://en.wikipedia.org/wiki/List_of_ongoing_armed_conflicts
- Recent incidents: https://en.wikipedia.org/wiki/Portal:Current_events
- Country pages listed under Flashpoints above.

### Ideological trends
- V-Dem Democracy Report 2026: https://v-dem.net/news/press-release-democratic-backsliding-reaches-western-democracies-with-us-decline-unprecedented/ (PDF: https://www.v-dem.net/documents/75/V-Dem_Institute_Democracy_Report_2026_lowres.pdf, not opened)
- Freedom in the World 2026: https://freedomhouse.org/article/new-report-global-freedom-declined-20th-consecutive-year-2025
- EIU Democracy Index 2025: https://www.democracywithoutborders.org/42392/democracy-stabilizes-globally-after-eight-years-of-decline-eiu-says/
- European populist right: https://thenationalnews.com/news/europe/2026/11/13/has-europe-reached-peak-right-wing-populism ; https://www.thelocal.fr/20260926/breakthroughs-for-the-radical-and-far-right-in-europe

## Sources I wanted but could not use
- Crisis Group CrisisWatch: returned HTTP 403, so no CrisisWatch trend arrows are behind the `trend` field.
- ACLED, ParlGov, and the V-Dem / EIU primary PDFs: not opened. Figures come from press releases and secondary coverage.

## Entries I could not verify

### Government not settled (scores describe the likely outcome)
- **ESP**: election is on 29 Nov 2026, two days after the start date. Scores describe the Sanchez government; the note gives numbers for a PP-Vox government, which final polls make likely.
- **SWE**: nothing found after 10 Nov. Scored as a Kristersson centre-right government with Centre support; a new election or a different PM is possible.
- **ISR**: Eisenkot holds the mandate until about 6 Dec. Scored as an Eisenkot-led centre-right or unity government; Netanyahu numbers are in the note.
- **NZL**: hung parliament; scored as National-led continuing with Opportunity Party support, on seat arithmetic alone.
- **SRB**: no PM-designate named; the Student List's positions on EU, Russia and Kosovo were not found.

### Leader or date details not confirmed
- **ROU**: which parties back the Niculescu cabinet.
- **BGR**: month Radev was sworn in (set to 2026-05).
- **LVA**: when Kulbergs first became PM (`since` is the date of his post-election cabinet).
- **LTU**: coalition partners of the Sinkevicius government and why Ruginiene left.
- **SEN**: why Sonko left the premiership.
- **CUB**: nothing found after 26 Sep 2026; leadership and blockade status in November unconfirmed.
- **XKX**: whether a new Kurti cabinet was formally confirmed after the June 2026 election.
- **BIH**: result of the Republika Srpska presidential race; new Council of Ministers.
- **MDG**, **CAF**, **GIN**, **GAB**: transition timetables and exact next-election dates.

### `next_election` values that are my estimates, not confirmed dates
NGA (early 2027), KAZ, KGZ, SLV, SOM (2027, disputed), KOR, GBR, IRL, ITA, EGY, PRT, NZL, SVN, XKX, CAF, GIN, GAB. I did not check any `next_election` value for countries without a 2025-2026 change; they are computed from term lengths.

### Flashpoints with a weak or dated last incident
- **taiwan_strait**: last verified major drill is Dec 2025; found nothing for autumn 2026.
- **kashmir_loc**: no verified LoC exchange in 2026; tension is a judgement call.
- **great_lakes**: M23 front lines and the state of the Washington/Doha deals in late 2026 not found.
- **kosovo_serbia**, **bosnia_rs**: no specific security incident found for autumn 2026.
- **levant**: last dated item is July 2026.
- **thailand_cambodia**: no clash found in 2026, but I could not confirm there were none.
- **south_caucasus**: latest source is around August 2026.
- **afghanistan_pakistan**: latest dated strike is 1 Oct 2026.
- **transnistria**: outcome of any pre-election tension before the 13 Dec "presidential" vote not checked.

### Not included
- Mongolia: president announced his resignation 17 Nov 2026; I could not confirm the PM's start date, so I left the country out.
- Smaller states under roughly USD 100bn GDP with no special regime or conflict (Luxembourg, Iceland, Cyprus, Jamaica as a government, Republic of the Congo, Djibouti, and others).
