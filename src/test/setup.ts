import "@testing-library/jest-dom/vitest";
import { configure } from "@testing-library/react";

// findBy*/waitFor give up after 1 s by default. The first time a test opens a lazily loaded dialog, its code
// (charts included) is transformed and loaded, which on a busy CI runner can take longer than that, ~3× local
// speed (see testTimeout in vite.config.ts). A missing element still fails, just after 5 s.
configure({ asyncUtilTimeout: 5_000 });
