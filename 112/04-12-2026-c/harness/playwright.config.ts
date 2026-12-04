import { defineConfig } from "@playwright/test";
const S = "/Users/amypellegrini/Documents/GitHub/JazzJam/.scratch/qa-112-c";
export default defineConfig({
  testDir: S + "/qa/specs",
  outputDir: S + "/pw/qa-results",
  workers: 3,
  fullyParallel: false,
  retries: 0,
  timeout: 120_000,
  reporter: [["list"], ["json", { outputFile: S + "/pw/qa-report.json" }]],
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        launchOptions: {
          args: ["--mute-audio", "--disable-audio-output", "--host-resolver-rules=MAP plausible.io ~NOTFOUND, MAP jazzjam.app ~NOTFOUND, MAP www.jazzjam.app ~NOTFOUND"],
        },
      },
    },
    { name: "webkit", grep: /@webkit/, use: { browserName: "webkit" } },
  ],
});
