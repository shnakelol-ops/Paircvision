/**
 * EXPERIMENTAL founder-only 3D replay. Decided at build time in vite.config.ts:
 * never on in a Vercel production build; on in a preview of the experiment branch,
 * or in a local build with VITE_REPLAY_3D=true. With it off the Slate is unchanged.
 */
declare const __REPLAY_3D__: boolean;

export const REPLAY_3D_ENABLED: boolean = typeof __REPLAY_3D__ !== "undefined" && __REPLAY_3D__;
