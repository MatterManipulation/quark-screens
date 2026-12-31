import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts", "test/**/*.test.tsx"],
    // Here and in every quark a test runs, designs are locked, so code that changes one in
    // place throws, and each check an edit skips is really run, so a wrong skip throws too
    // (src/model/passed.ts).
    env: { SCREENS_LOCK_DESIGNS: "1" },
    setupFiles: ["test/setup-motion-worker.ts"],
  },
});
