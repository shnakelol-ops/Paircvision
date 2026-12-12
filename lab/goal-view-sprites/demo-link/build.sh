#!/bin/sh
# Run from lab/goal-view-sprites. Composes demo-link/app.js from parts (core pieces are extracted verbatim from demo/app.js), bundles, copies assets.
set -e
cd demo-link
D=../demo/app.js
cat p1_head.js p2_init.js p2b_scene.js > app.src.js
sed -n 69,96p $D >> app.src.js; sed -n 98,136p $D >> app.src.js; sed -n 143,158p $D >> app.src.js
sed -n 171,199p $D | sed 's/return { ok: true, spriteH:/return { ok: true, yi, topPx: top, left, s, fr4: fr_[4], fr5: fr_[5], spriteH:/; s/s = (pxPerM \/ PPM) \* scale;/s = (pxPerM \/ PPM) * scale * (S.hlaw === "smooth" ? hkOf(kind, fr_[5], E) : 1);/' >> app.src.js
cat p3_main.js p4_ui.js >> app.src.js
python3 - <<'PY'
s=open('app.src.js').read()
s=s.replace("uniform vec3 uP; uniform vec3 uS; uniform vec3 uSh; uniform vec3 uSo; uniform vec3 uG;","uniform vec3 uP; uniform vec3 uS; uniform vec3 uSh; uniform vec3 uSo; uniform vec3 uG; uniform float uNum;")
s=s.replace("c = mix(c, a.rgb / max(a.a, 0.001) * shade, a.a);","c = mix(c, a.rgb / max(a.a, 0.001) * shade, a.a * uNum);")
s=s.replace("uG: u(k.gloves) }","uG: u(k.gloves), uNum: { value: S.numbers ? 1 : 0, type: 'f32' } }")
assert s.count("uNum")==3, s.count("uNum")
open('app.src.js','w').write(s)
PY
cd ..
npx esbuild demo-link/app.src.js --alias:pixi.js=./node_modules/pixi.js --bundle --format=esm --target=es2022 --loader:.ts=ts --minify --outfile=demo-link/site/app.js
cp demo-link/index.html demo-link/site/index.html; rm -rf demo-link/site/data; cp -r demo/data demo-link/site/data
