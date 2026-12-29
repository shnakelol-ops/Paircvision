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

// Tactical Player sprite atlases (public/tactical-player, ~600 KiB). Precached only in builds that
// include the feature (VITE_GOAL_VIEW_PLAYERS=true, the experimental branch preview or an internal
// testing build), so a flag-off public build installs exactly what it did before.
const tacticalPlayerPrecache =
  process.env.VITE_GOAL_VIEW_PLAYERS === "true" ||
  process.env.VITE_EXPERIMENTAL_GOAL_VIEW === "true" ||
  goalViewBranchPreview;

// EXPERIMENTAL founder-only 3D replay (src/experimental/replay3d). Never in a production build,
// whatever the variables say. On in a preview of its own branch, or locally with VITE_REPLAY_3D=true.
const REPLAY_3D_BRANCH = "claude/laughing-euler-neymvo";
const replay3dBranchPreview = vercelEnv === "preview" && vercelBranch === REPLAY_3D_BRANCH;
const replay3dEnabled =
  vercelEnv !== "production" && (replay3dBranchPreview || process.env.VITE_REPLAY_3D === "true");

export default defineConfig({
  define: {
    __REPLAY_3D__: JSON.stringify(replay3dEnabled),
    __GOAL_VIEW_PREVIEW_ELIGIBLE__: JSON.stringify(goalViewPreviewEligible),
    __GOAL_VIEW_BRANCH_PREVIEW__: JSON.stringify(goalViewBranchPreview),
  },
  plugins: [
    react(),
    VitePWA({
      filename: "sw.js",
      injectRegister: null,
      // Preview phones must never keep a stale build of an experiment.
      selfDestroying: goalViewBranchPreview || replay3dBranchPreview,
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
  // Dependency pre-bundling scans only the app entry. Without this Vite crawls every *.html in the
  // repo, including laboratory demo pages under lab/ that import build outputs which are not
  // committed; that scan fails, pre-bundling is skipped, and the first page load of every
  // dev-server test pays for lazy dependency discovery. Dev server only; builds are unaffected.
  optimizeDeps: { entries: ["index.html"] },
});
