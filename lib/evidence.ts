export const organs = {
  lungs: {
    name: "Lungs",
    system: "Respiratory system",
    image: "0% 0%",
    // Names the shapes the illustrative 3D model draws, not a clinical finding.
    parts: "Trachea, bronchial tree and both lungs",
  },
  brain: {
    name: "Brain",
    system: "Nervous system",
    image: "50% 0%",
    parts: "Cerebrum, cerebellum and brainstem",
  },
  nasal: {
    name: "Nasal cavity",
    system: "Upper respiratory tract",
    image: "50% 100%",
    parts: "Nasal bones, cartilage and septum",
  },
  liver: {
    name: "Liver",
    system: "Hepatobiliary system",
    image: "100% 0%",
    parts: "Left and right lobes of the liver",
  },
  gut: {
    name: "Gut",
    system: "Digestive system",
    image: "0% 100%",
    parts: "Small intestine with the surrounding colon",
  },
};
export type Organ = keyof typeof organs;
export const organKeys = Object.keys(organs) as Organ[];
// Manually selected reading material. The file checker never selects a topic.
export const topics = {
  flu: {
    name: "Influenza virus",
    short: "Influenza",
    focus: "lungs",
    overview:
      "Seasonal flu is a respiratory illness. The CDC describes involvement of the nose and throat and, in some cases, the lungs.",
    historical:
      "In 1945 the United States licensed an inactivated flu vaccine for civilian use. In 2003 it licensed the first nasal spray flu vaccine.",
    years: [1945, 2003],
    sources: [
      {
        title: "About Influenza",
        publisher: "CDC",
        year: "2026",
        url: "https://www.cdc.gov/flu/about/index.html",
      },
      {
        title: "Influenza Historic Timeline, 1930 and Beyond",
        publisher: "CDC",
        year: "archive",
        url: "https://archive.cdc.gov/www_cdc_gov/flu/pandemic-resources/pandemic-timeline-1930-and-beyond.htm",
      },
    ],
  },
  hbv: {
    name: "Hepatitis B virus",
    short: "Hepatitis B",
    focus: "liver",
    overview:
      "Hepatitis B is a liver infection. It can be short term or chronic. Chronic infection can cause lasting liver damage.",
    historical:
      "In 1982 a US advisory committee issued its first hepatitis B vaccination recommendations. In 1991 it recommended a broader strategy that included all children.",
    years: [1982, 1991],
    sources: [
      {
        title: "Hepatitis B Basics",
        publisher: "CDC",
        year: "2026",
        url: "https://www.cdc.gov/hepatitis-b/about/index.html",
      },
      {
        title: "Hepatitis B Vaccination in the United States, 1982-2002",
        publisher: "CDC",
        year: "2002",
        url: "https://www.cdc.gov/mmwr/preview/mmwrhtml/mm5125a3.htm",
      },
    ],
  },
} as const;
export type Topic = keyof typeof topics;
export const topicKeys = Object.keys(topics) as Topic[];

export const concepts = [
  {
    name: "Host entry",
    question: "What does entry mean?",
    text: "Host entry describes how an infection begins in a host. Exposure alone does not tell us whether an infection occurred.",
  },
  {
    name: "Immune escape",
    question: "What does recognition mean?",
    text: "Immune escape means existing immune defenses may recognize an infectious agent less effectively. This term alone says nothing about illness severity.",
  },
  {
    name: "Tropism",
    question: "Why look at different organs?",
    text: "Tropism describes which cells or tissues an infectious agent can infect. A symptom in an organ does not establish infection of that organ.",
  },
] as const;

export function organEvidence(topic: Topic, organ: Organ) {
  const { overview, historical, sources } = topics[topic];
  const anatomy = organs[organ];
  const documented =
    topic === "flu"
      ? organ === "lungs" || organ === "nasal"
      : organ === "liver";
  return {
    ...anatomy,
    documented,
    summary: documented
      ? overview
      : "This region is shown for orientation. The selected CDC overview does not establish infection here.",
    detail: historical,
    sources: [...sources],
  };
}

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
