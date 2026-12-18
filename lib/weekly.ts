// Shared by the Next.js API, portable launcher and browser. No DB driver here.
export const snapshotId = "india-weekly";
export const reportingYears = ["2020", "2021", "2022", "2023"];

export function reportingYear(params: URLSearchParams) {
  if (params.size === 0) return "";
  const year = params.get("year");
  return params.size === 1 && year && reportingYears.includes(year)
    ? year
    : null;
}

export type WeeklyData = {
  driver: "Prisma" | "Node SQLite";
  id: string;
  countryCode: string;
  country: string;
  region: string;
  sha256: string;
  firstDate: string;
  lastDate: string;
  weekCount: number;
  weeks: { date: string; cases: number; deaths: number }[];
};
