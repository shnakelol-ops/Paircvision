import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// EXPERIMENTAL Goal View (src/experimental/goal-view/sequenceGoalView.tsx).
// Rollback: delete this block, the `define` entry and `selfDestroying` below.
//
// - goalViewBranchPreview: Vercel says this is a PREVIEW build of the
//   experimental branch. Goal View is then always available (any URL of that
//   preview, no query needed), and the PWA service worker is replaced by a
//   self-destroying one on that preview only, so phones never keep serving a
//   stale cached build of the experiment.
// - goalViewPreviewEligible: false for Vercel production builds and previews of
//   any other branch, which compiles Goal View out of those bundles entirely.
//   (True when Vercel's variables are absent, e.g. a local build; the runtime
//   then still requires the experimental preview's exact host.)
const GOAL_VIEW_EXPERIMENT_BRANCH = "claude/paircvision-goal-view-audit-uaecv4";
const vercelEnv = process.env.VERCEL_ENV ?? process.env.VITE_VERCEL_ENV;
const vercelBranch = process.env.VERCEL_GIT_COMMIT_REF ?? process.env.VITE_VERCEL_GIT_COMMIT_REF;
const goalViewBranchPreview = vercelEnv === "preview" && vercelBranch === GOAL_VIEW_EXPERIMENT_BRANCH;
const goalViewPreviewEligible =
  vercelEnv !== "production" && (!vercelBranch || vercelBranch === GOAL_VIEW_EXPERIMENT_BRANCH);

// PRIVATE PREVIEW ONLY (Tactical Player Stage 4). Vercel Preview builds of the development branch
// build with VITE_GOAL_VIEW_PLAYERS=true so the owner can test on real devices, with no change to any
// Vercel environment variable. Never true for production builds or other branches; an explicit
// VITE_GOAL_VIEW_PLAYERS value (e.g. the "false" kill switch) always wins. REMOVE before any merge.
const TACTICAL_PLAYER_PREVIEW_BRANCH = "claude/intelligent-rubin-4n6u6l";
if (
  vercelEnv === "preview" &&
  vercelBranch === TACTICAL_PLAYER_PREVIEW_BRANCH &&
  process.env.VITE_GOAL_VIEW_PLAYERS === undefined
) {
  process.env.VITE_GOAL_VIEW_PLAYERS = "true";
}

// Tactical Player sprite atlases (public/tactical-player, ~600 KiB). Precached only in builds that
// include the feature (VITE_GOAL_VIEW_PLAYERS=true, the experimental branch preview or an internal
// testing build), so a flag-off public build installs exactly what it did before.
const tacticalPlayerPrecache =
  process.env.VITE_GOAL_VIEW_PLAYERS === "true" ||
  process.env.VITE_EXPERIMENTAL_GOAL_VIEW === "true" ||
  goalViewBranchPreview;

export default defineConfig({
  define: {
    __GOAL_VIEW_PREVIEW_ELIGIBLE__: JSON.stringify(goalViewPreviewEligible),
    __GOAL_VIEW_BRANCH_PREVIEW__: JSON.stringify(goalViewBranchPreview),
  },
  plugins: [
    react(),
    VitePWA({
      filename: "sw.js",
      injectRegister: null,
      selfDestroying: goalViewBranchPreview,
      manifest: false,
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        skipWaiting: false,
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//, /\/[^/?]+\.[^/]+$/],
        // woff2: the bundled PDF font (Inter) must be available offline for PDF export.
        globPatterns: [
          "**/*.{js,css,html,svg,json,webmanifest,woff2}",
          ...(tacticalPlayerPrecache ? ["tactical-player/*.{webp,png}"] : []),
        ],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
      },
    }),
  ],
});
