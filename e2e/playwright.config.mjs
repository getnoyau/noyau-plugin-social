import { defineConfig } from "@playwright/test";

export default defineConfig({ testDir: ".", testMatch: "*.spec.mjs", workers: 1, fullyParallel: false, timeout: 90_000, reporter: "line", outputDir: process.env.SOCIAL_OUTPUT || "/tmp/noyau-social-e2e", use: { actionTimeout: 15_000, ignoreHTTPSErrors: true, locale: "en-GB", serviceWorkers: "block" } });
