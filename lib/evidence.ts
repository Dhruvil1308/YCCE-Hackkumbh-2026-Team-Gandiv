const symptoms = {
  title: "Symptoms of COVID-19",
  publisher: "CDC",
  year: 2025,
  url: "https://www.cdc.gov/covid/signs-symptoms/index.html",
};
const longCovid = {
  title: "Long COVID signs and symptoms",
  publisher: "CDC",
  year: 2026,
  url: "https://www.cdc.gov/long-covid/signs-symptoms/index.html",
};
const pneumonia = {
  title:
    "Understanding the pathophysiology of typical acute respiratory distress syndrome and severe COVID-19",
  publisher: "PubMed Central",
  year: 2022,
  url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC9115784/",
};
const cohort = {
  title:
    "Abnormal liver tests in COVID-19: A retrospective observational cohort study of 1,827 patients in a major U.S. hospital network",
  publisher: "Hundt et al.",
  year: 2020,
  url: "https://pubmed.ncbi.nlm.nih.gov/32725890/",
};
export const organs = {
  lungs: {
    name: "Lungs",
    system: "Respiratory system",
    image: "0% 0%",
    // Names the shapes the illustrative 3D model draws, not a clinical finding.
    parts: "Trachea, bronchial tree and both lungs",
    summary:
      "COVID-19 can cause coughing and shortness of breath. In severe cases, inflammation in the lungs can interfere with oxygen exchange.",
    detail:
      "The CDC describes symptoms across a range of illness severities. The review below focuses specifically on severe pneumonia and respiratory distress. Its findings cannot be generalized to every infection.",
    sources: [symptoms, pneumonia],
  },
  brain: {
    name: "Brain",
    system: "Nervous system",
    image: "50% 0%",
    parts: "Cerebral hemispheres with surface gyri",
    summary:
      "Some people with Long COVID report brain fog, headaches or difficulty concentrating. These symptoms can change over time.",
    detail:
      "The CDC describes these symptoms in people with Long COVID. A report of cognitive difficulties alone cannot establish the location or cause of an injury.",
    sources: [longCovid],
  },
  nasal: {
    name: "Nasal cavity",
    system: "Upper respiratory tract",
    image: "50% 100%",
    parts: "Nasal cavity above the upper airway",
    summary:
      "Nasal congestion, a runny nose and changes in smell have been reported with COVID-19. Symptoms vary between individuals.",
    detail:
      "The CDC lists these among many possible symptoms. Nasal symptoms can occur with other illnesses and cannot identify a specific variant.",
    sources: [symptoms],
  },
  liver: {
    name: "Liver",
    system: "Hepatobiliary system",
    image: "100% 0%",
    parts: "Liver lobe under the right rib cage",
    summary:
      "A study of 1,827 hospitalized patients with COVID-19 found that abnormal liver test results were common at admission.",
    detail:
      "Some patients already had abnormal tests before hospitalization. This retrospective hospital cohort cannot establish the cause of those results or estimate risk for the general population.",
    sources: [cohort],
  },
  gut: {
    name: "Gut",
    system: "Digestive system",
    image: "0% 100%",
    parts: "Small intestine with the surrounding colon",
    summary:
      "Nausea, vomiting and diarrhea can occur during COVID-19. Digestive symptoms have also been reported in people with Long COVID.",
    detail:
      "These reports cover both acute and longer-term symptoms. They describe patient experiences and cannot establish direct infection of the intestinal tract.",
    sources: [symptoms, longCovid],
  },
};
export type Organ = keyof typeof organs;
export const organKeys = Object.keys(organs) as Organ[];
const early =
  "https://www.who.int/docs/default-source/coronaviruse/situation-reports/20210622_weekly_epi_update_45.pdf#page=5";
// The date WHO classified each variant of concern. First detection may have
// been earlier. The dashboard marks these dates; the library lists them.
export const classifications = [
  { name: "Alpha", lineage: "B.1.1.7", date: "2020-12-18", url: early },
  { name: "Beta", lineage: "B.1.351", date: "2020-12-18", url: early },
  { name: "Gamma", lineage: "P.1", date: "2021-01-11", url: early },
  { name: "Delta", lineage: "B.1.617.2", date: "2021-05-11", url: early },
  {
    name: "Omicron",
    lineage: "B.1.1.529",
    date: "2021-11-26",
    url: "https://www.who.int/news/item/26-11-2021-classification-of-omicron-(b.1.1.529)-sars-cov-2-variant-of-concern",
  },
];
const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
// Formatted here rather than by locale, so every machine prints one spelling.
export function readableDate(date: string) {
  const [year, month, day] = date.split("-");
  return Number(day) + " " + months[Number(month) - 1] + " " + year;
}
export const timeline = classifications.map(
  (v) => [v.name, v.lineage, readableDate(v.date), v.url] as const,
);
