import { defineConfig } from "/Users/amypellegrini/Documents/GitHub/JazzJam/.scratch/autopilot-qa/qa-jazzjamweb-116/node_modules/@playwright/test/index.mjs";
export default defineConfig({
  testDir: "/Users/amypellegrini/Documents/GitHub/JazzJam/.scratch/autopilot-qa/qa-jazzjamweb-116/tests",
  testMatch: ["privacy-policy.spec.ts"],
  outputDir: "/Users/amypellegrini/Documents/GitHub/JazzJam/.scratch/autopilot-qa/scripts-116/pw-results",
  webServer: [{ command: "npx eleventy --serve --port=8081", port: 8081, reuseExistingServer: false, cwd: "/Users/amypellegrini/Documents/GitHub/JazzJam/.scratch/autopilot-qa/qa-jazzjamweb-116", timeout: 180000 }],
  use: { baseURL: "http://localhost:8081" },
  projects: [{ name: "chromium", use: { browserName: "chromium", launchOptions: { args: ["--host-resolver-rules=MAP plausible.io ~NOTFOUND", "--disable-audio-output"] } } }],
});
