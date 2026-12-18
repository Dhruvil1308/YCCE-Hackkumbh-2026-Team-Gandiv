-- CreateTable
CREATE TABLE "Dataset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sha256" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "firstDate" TEXT NOT NULL,
    "lastDate" TEXT NOT NULL,
    "weekCount" INTEGER NOT NULL
);

-- CreateTable
CREATE TABLE "WeeklyReport" (
    "datasetId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "cases" INTEGER NOT NULL,
    "deaths" INTEGER NOT NULL,
    "cumulativeCases" INTEGER NOT NULL,
    "cumulativeDeaths" INTEGER NOT NULL,

    PRIMARY KEY ("datasetId", "date"),
    CONSTRAINT "WeeklyReport_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
