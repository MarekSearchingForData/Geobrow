# Religious composition research notes

Data year: 2020 for all 176 countries (no country fell back to 2010 for the eight headline shares).

## Sources
- **Headline shares (all 176):** Pew Research Center, "How the Global Religious Landscape Changed From 2010 to 2020" (June 2025). Read directly from the data embedded in Pew's "Religious Composition by Country" page (https://www.pewresearch.org/religion/feature/religious-composition-by-country-2010-2020/, which now redirects to the 2010-2070 edition; its 2020 rows match the June 2025 estimates, cross-checked against the Our World in Data copy). Christian, Muslim, Hindu, Buddhist, Jewish, unaffiliated are Pew's figures unchanged.
- **folk vs other:** the 2020 release has a single "Other religions" category (folk religions included). It was split using each country's folk:other ratio in Pew's 2010 estimates ("Global Religious Landscape", 2012), taken from the 2023 revisions of Wikipedia's "Religions by country" continent tables (Wikipedia used as the route to Pew). Hand overrides: IND (Pew 2010 0.5 folk / 2.3 other, from memory, the Wikipedia row was wrong), ISR and LBN and MNE and COM (all to other: Druze etc.), COD, COG, GNB (all to folk).
- **catholic / protestant / orthodox:** Pew, "Global Christianity" (Dec 2011) table "Christian Population as Percentages of Total Population by Country" (2010 shares), fetched from pewresearch.org and rescaled to the 2020 Christian total. Protestant is Pew's broad definition (Anglican, independent, Pentecostal included); Orthodox includes Oriental Orthodox; Pew's "Other Christian" (Mormon, Jehovah's Witness) is not assigned to a branch.
- **sunni / shia:** Pew, "Mapping the Global Muslim Population" (Oct 2009), table of countries with more than 100,000 Shia, fetched from pewresearch.org. Shia = midpoint of Pew's range (percent of Muslims) x 2020 Muslim share; Sunni = remainder. Countries Pew does not list (Shia under 1% of Muslims) are all Sunni.
- **state_religion:** Wikipedia "State religion" list, plus own judgement on borderline cases.
- **fault lines:** web searches on 2026-11-28; each entry has its own URL.

## Treatment of sects
- Alevis (TUR), Alawites (SYR), Zaydis (YEM), Ismailis: counted as Shia, following Pew 2009.
- Ibadis (OMN): in neither branch. Oman's Muslims split about 47.5% Sunni / 45% Ibadi / 7.5% Shia (CIA World Factbook proportions for citizens, from memory), so sunni + shia is well below muslim.
- Druze: Pew 2020 puts them in "other" for LBN and ISR; for SYR they sit inside the Muslim total, so about 3 points were taken off Sunni there.
- Ahmadis, non-denominational Muslims: left in Sunni.

## Fallback sources (not Pew)
- LBN sunni 31.9 / shia 31.2: CIA World Factbook 2020 estimate (as quoted on Wikipedia "Shia Islam"); no census since 1932.
- ALB shia 4.8 (Bektashi): 2023 census figure, from memory. Note Pew's Muslim total for Albania (74.5%) is far above the 2023 census (about 51%).
- ARM: Pew 2011 gives 8.7% Catholic, which contradicts the census (under 1%); overridden to orthodox = 97.5% of Christians. Not verified against a fetched source.
- OMN Ibadi share: see above.

## Confidence
HIGH 102, MEDIUM 66, LOW 8 (PRK, ERI, SSD, SOM, AFG, YEM, SYR, LBN). MEDIUM = no reliable religion census, a Pew Shia range, or a large folk/other split.

## Not verified / caveats
- Branch splits are 2010 (Christian) and 2009 (Sunni/Shia) proportions applied to 2020 totals; Shia figures are midpoints of wide ranges (IRQ 65-70, BHR 65-75, AZE 65-75, LBN 45-55, YEM 35-40, KWT 20-25, SAU/PAK/IND/TUR/AFG 10-15% of Muslims).
- Gulf states: totals include migrant workers, so shares differ from citizen-only figures (e.g. Bahrain citizens are more Shia than the 51.8% shown).
- Pew 2020 measures formal identity: CHN is 89.6% unaffiliated with folk only 2.9% (Pew 2010 had 21.9% folk), VNM folk 0.9% (was 45.3%). Japan's Shinto falls mostly under unaffiliated/Buddhist; TWN folk 37.8 / other 13.9 (Taoism) depends on the 2010 ratio.
- Pew's "other" is unexpectedly high for LUX 5.7, LVA 4.7, NLD 4.2, GHA 4.5; left as published.
- PRK folk 12.3 / other 12.9 (Chondoism) is Pew's model estimate, not observed.
- state_religion: ISR entered as Judaism (Jewish nation-state, no formal establishment); GBR is England only; PNG's 2025 Christian-nation amendment and TUN (2022 constitution dropped Islam as state religion, entered null) were not checked beyond the Wikipedia list. Countries with a privileged but not established faith (ARG, GEO, ARM, THA, MMR, NOR, FIN, DOM) are null.
- Fault lines without a November 2026 source: Syria (latest March 2026), Lebanon (January 2026), Sahel (September 2026), Armenia-Azerbaijan (August 2026), Pakistan/Kurram (2026 events unconfirmed). Entries marked "not re-checked this session" (Iraq, China, Ethiopia, Sri Lanka, Northern Ireland, CAR, Egypt, Indonesia, Philippines, Sudan) are from background knowledge and their source URLs are general reference pages that were not fetched.
- Holy-site notes are from background knowledge, not fetched.
