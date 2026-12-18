import { defineConfig } from "@playwright/test";
const baseURL = process.env.BASE_URL || "http://127.0.0.1:3127";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  use: {
    baseURL,
    channel: process.env.CHROME_CHANNEL,
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  webServer: process.env.BASE_URL
    ? undefined
    : { command: "npm start -- -p 3127 -H 127.0.0.1", url: baseURL },
});
