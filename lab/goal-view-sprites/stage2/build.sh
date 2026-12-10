#!/bin/sh
# run from lab/goal-view-sprites ; bundles the production Slate surface + lens with a throw-away spike overlay
node_modules/.bin/esbuild stage2/harness.js --bundle --format=esm --alias:pixi.js=./node_modules/pixi.js --define:import.meta.env.DEV=false --define:import.meta.env.VITE_GOAL_VIEW_PUBLIC='"true"' --define:import.meta.env='{"DEV":false,"PROD":true,"MODE":"production","BASE_URL":"/"}' --loader:.png=dataurl --loader:.svg=dataurl --loader:.webp=dataurl --outfile=stage2/harness.bundle.js --log-level=warning
