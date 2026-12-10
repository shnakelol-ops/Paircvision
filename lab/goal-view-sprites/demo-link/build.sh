#!/bin/sh
# Run from lab/goal-view-sprites. Composes demo-link/app.js from parts (core pieces are extracted verbatim from demo/app.js), bundles, copies assets.
set -e
cd demo-link
D=../demo/app.js
cat p1_head.js p2_init.js p2b_scene.js > app.src.js
sed -n 69,96p $D >> app.src.js; sed -n 98,136p $D >> app.src.js; sed -n 143,158p $D >> app.src.js
sed -n 171,199p $D | sed 's/return { ok: true, spriteH:/return { ok: true, yi, spriteH:/' >> app.src.js
cat p3_main.js p4_ui.js >> app.src.js
cd ..
npx esbuild demo-link/app.src.js --alias:pixi.js=./node_modules/pixi.js --bundle --format=esm --target=es2022 --loader:.ts=ts --minify --outfile=demo-link/site/app.js
cp demo-link/index.html demo-link/site/index.html; rm -rf demo-link/site/data; cp -r demo/data demo-link/site/data
