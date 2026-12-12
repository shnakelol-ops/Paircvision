#!/bin/sh
# builds demo/site (publishable static folder). Run from lab/goal-view-sprites.
set -e
npx esbuild demo/app.js --bundle --format=esm --target=es2022 --loader:.ts=ts --minify --outfile=demo/site/app.js
cp demo/index.html demo/site/index.html; rm -rf demo/site/data; cp -r demo/data demo/site/data
