import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts", "test/**/*.test.tsx"],
    // A design is never changed in place: designs are locked here and in every quark a
    // test runs, so code that changes one throws (src/model/passed.ts).
    env: { SCREENS_LOCK_DESIGNS: "1" },
    setupFiles: ["test/setup-motion-worker.ts"],
  },
});
