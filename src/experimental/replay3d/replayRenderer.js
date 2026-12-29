/* EXPERIMENTAL founder-only 3D replay renderer. Raw WebGL2, no library.
   Ported from the founder's kickout demonstration (same geometry, shaders and procedural poses),
   generalised for two teams with their own kits and numbers.
   Figures are posed purely from (take, t): legs follow distance covered, kicks and catches follow the ball log.
   Metres: pitch x -> X (centre 0), pitch y -> Z (kickout endline 0, play goes towards +Z), Y up. */
export function createReplayRenderer(cv, X, E) { // X: { pitch, players }, E: { DT }
  const gl = cv.getContext('webgl2', { antialias: true, stencil: true, alpha: false, preserveDrawingBuffer: false });
  if (!gl) return null;
  const GX = X.pitch.goalX, DT = E.DT, H = Math.hypot, sin = Math.sin, cos = Math.cos, PI = Math.PI, PL = X.pitch.length, PW = X.pitch.width, PLAYER = new Map(X.players.map(p => [p.id, p])), isKeeper = id => !!PLAYER.get(id)?.keeper; let SCALE = 1.35;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, k) => a + (b - a) * k, ease = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };

  /* ---------- matrices (column-major) ---------- */
  function mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; }
  function trs(x, y, z, rx, ry, rz, s) { // T * Ry * Rx * Rz * S
    const a = cos(rx || 0), b = sin(rx || 0), c = cos(ry || 0), d = sin(ry || 0), e = cos(rz || 0), f = sin(rz || 0), k = s || 1;
    return new Float32Array([(c * e + d * b * f) * k, a * f * k, (-d * e + c * b * f) * k, 0, (-c * f + d * b * e) * k, a * e * k, (d * f + c * b * e) * k, 0, d * a * k, -b * k, c * a * k, 0, x, y, z, 1]);
  }
  const tp = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
  const persp = (f, a, n, r) => { const t = 1 / Math.tan(f / 2); return new Float32Array([t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (r + n) / (n - r), -1, 0, 0, 2 * r * n / (n - r), 0]); };
  const norm = v => { const l = H(...v) || 1; return v.map(q => q / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  function look(e, t) { const z = norm([e[0] - t[0], e[1] - t[1], e[2] - t[2]]), x = norm(cross([0, 1, 0], z)), y = cross(z, x); return { m: new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]), right: x, up: y }; }

  /* ---------- geometry ---------- */
  function lathe(prof, o) { // prof: [radius, y] from top to bottom
    o = o || {}; const n = o.n || 12, sx = o.sx || 1, sz = o.sz || 1, at = o.at || [0, 0, 0], v = [], q = [];
    prof.forEach((p, i) => { const a = prof[Math.max(0, i - 1)], b = prof[Math.min(prof.length - 1, i + 1)], ny = b[0] - a[0], nr = a[1] - b[1];
      for (let j = 0; j <= n; j++) { const t = j / n * PI * 2, c = cos(t), s = sin(t), m = norm([c * nr / sx, ny, s * nr / sz]); v.push(c * p[0] * sx + at[0], p[1] + at[1], s * p[0] * sz + at[2], ...m); } });
    for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j, b = a + n + 1; q.push(a, a + 1, b, b, a + 1, b + 1); }
    return { v, q };
  }
  const ball = (r, o) => { const p = [], k = (o && o.k) || 8; for (let i = 0; i <= k; i++) p.push([Math.max(0.0001, sin(i / k * PI) * r), cos(i / k * PI) * r * ((o && o.sy) || 1)]); return lathe(p, o); };
  const limb = (a, b, len, o) => lathe([[0.0001, a * 0.7], [a * 0.75, a * 0.5], [a, 0], [lerp(a, b, 0.35) * 1.06, -len * 0.35], [b, -len], [b * 0.7, -len - b * 0.5], [0.0001, -len - b * 0.7]], o);
  const join = gs => { const v = [], q = []; gs.forEach(g => { const b = v.length / 6; v.push(...g.v); g.q.forEach(i => q.push(i + b)); }); return { v, q }; };
  const GEO = {
    torso: lathe([[0.075, 0.535], [0.13, 0.52], [0.2, 0.475], [0.218, 0.42], [0.212, 0.32], [0.185, 0.16], [0.172, 0.03], [0.178, -0.05]], { sz: 0.62, n: 16 }),
    band: lathe([[0.2065, 0.335], [0.2155, 0.33], [0.202, 0.225], [0.193, 0.22]], { sz: 0.62, n: 16 }), band2: lathe([[0.18, 0.125], [0.187, 0.12], [0.1795, 0.04], [0.17, 0.035]], { sz: 0.62, n: 16 }),
    sash: (() => { const v = [], q = [], n = 48, R0 = y => { const p = [[-0.05, 0.178], [0.03, 0.172], [0.16, 0.185], [0.32, 0.212], [0.42, 0.218], [0.475, 0.2], [0.52, 0.13]]; let i = 0; while (i < p.length - 2 && y > p[i + 1][0]) i++; const k = clamp((y - p[i][0]) / (p[i + 1][0] - p[i][0]), 0, 1); return lerp(p[i][1], p[i + 1][1], k) * 1.025; };
      for (let j = 0; j <= n; j++) { const a = j / n * PI * 2; for (let r = 0; r < 5; r++) { let y = 0.25; for (let i = 0; i < 6; i++) y = clamp(0.25 + 0.95 * R0(y) * cos(a) + (r - 2) * 0.034, -0.045, 0.5); const d = R0(y), m = norm([cos(a), 0.05, sin(a) / 0.62]); v.push(cos(a) * d, y, sin(a) * d * 0.62, ...m); } }
      for (let j = 0; j < n; j++) for (let r = 0; r < 4; r++) { const a = j * 5 + r, b = a + 5; q.push(a, a + 1, b, b, a + 1, b + 1); } return { v, q }; })(),
    collar: lathe([[0.066, 0.565], [0.082, 0.55], [0.086, 0.53]], { sz: 0.9 }),
    hips: lathe([[0.168, 0.09], [0.185, 0], [0.19, -0.08], [0.15, -0.14], [0.0001, -0.16]], { sz: 0.68, n: 14 }),
    short: lathe([[0.0001, 0.05], [0.1, 0.03], [0.115, -0.06], [0.122, -0.27], [0.105, -0.27]], { sz: 1 }),
    thigh: limb(0.085, 0.058, 0.44), sock: lathe([[0.0001, 0.03], [0.055, 0], [0.066, -0.12], [0.056, -0.26], [0.04, -0.39], [0.0001, -0.42]]), cuff: lathe([[0.056, -0.01], [0.063, -0.03], [0.064, -0.065], [0.058, -0.075]]),
    boot: join([ball(0.055, { sx: 0.85, sz: 2.35, sy: 0.72, at: [0, -0.035, 0.062], k: 6 })]),
    head: join([lathe([[0.052, 0.14], [0.056, 0.05], [0.07, 0]], {}), ball(0.105, { sx: 0.88, sz: 1, sy: 1.22, at: [0, 0.225, 0.012], n: 14 }), ball(0.018, { at: [0, 0.215, 0.122], k: 4, n: 6 }), ball(0.024, { sx: 0.5, at: [0.092, 0.22, 0], k: 4, n: 6 }), ball(0.024, { sx: 0.5, at: [-0.092, 0.22, 0], k: 4, n: 6 })]),
    hair: lathe([[0.0001, 0.372], [0.05, 0.362], [0.088, 0.325], [0.104, 0.275], [0.1, 0.235], [0.08, 0.2]], { sx: 0.95, sz: 1.06, at: [0, 0, -0.012], n: 14 }),
    face: join([ball(0.0105, { at: [0.036, 0.243, 0.107], k: 4, n: 6 }), ball(0.0105, { at: [-0.036, 0.243, 0.107], k: 4, n: 6 })]),
    sleeve: lathe([[0.0001, 0.06], [0.05, 0.048], [0.066, 0], [0.066, -0.12], [0.07, -0.2], [0.05, -0.2]]),
    upper: limb(0.045, 0.036, 0.28), fore: join([limb(0.038, 0.027, 0.24), ball(0.043, { sx: 0.7, sy: 1.3, at: [0, -0.3, 0.005], k: 6, n: 8 })]),
    ball: ball(0.175, { n: 20, k: 12 }), dot: ball(0.105, { k: 5, n: 7 }), tube: lathe([[1, 1], [1, 0]], { n: 10 }), cone: lathe([[0.03, 0.55], [0.18, 0.04], [0.26, 0.03], [0.26, 0]], { n: 10 }),
    tree: join([lathe([[0.0001, 5.6], [1.2, 5.1], [2.2, 3.9], [2.5, 2.6], [1.9, 1.3], [0.6, 0.7]], { n: 8 }), lathe([[0.25, 1.2], [0.3, 0]], { n: 5 })])
  };

  /* ---------- programs ---------- */
  function prog(vs, fs) { const p = gl.createProgram();[[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([t, s]) => { const h = gl.createShader(t); gl.shaderSource(h, '#version 300 es\nprecision highp float;\n' + s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p)); const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); } return { p, u }; }
  const SUN = norm([-0.5, 0.95, 0.42]), FOG = 'vec3 fog(vec3 c,float d){return mix(c,vec3(.72,.83,.84),clamp((d-140.)/420.,0.,.4));}';
  const mesh = prog(`layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec4 a;layout(location=3) in vec4 b;layout(location=4) in vec4 c;layout(location=5) in vec4 d;layout(location=6) in vec3 k;
    uniform mat4 V;uniform vec3 S;uniform float sh;out vec3 N,C,W;void main(){mat4 M=mat4(a,b,c,d);vec4 w=M*vec4(p,1.);if(sh>.5){w.xyz-=S*(w.y/S.y);w.y=.02;}N=mat3(M)*n;C=k;W=w.xyz;gl_Position=V*w;}`,
    `in vec3 N,C,W;uniform vec3 S,E;uniform float sh;out vec4 o;${FOG}void main(){if(sh>.5){o=vec4(0.,.06,.02,.36);return;}vec3 n=normalize(N),v=normalize(E-W);float d=max(dot(n,S),0.),h=n.y*.5+.5,r=pow(1.-max(dot(n,v),0.),3.);
    vec3 c=C*(mix(vec3(.4,.47,.38),vec3(.66,.72,.8),h)+vec3(.62,.58,.5)*d)+r*.1+pow(max(dot(n,normalize(S+v)),0.),32.)*.1;o=vec4(fog(c,distance(E,W)),1.);}`);
  const tex = prog(`layout(location=0) in vec3 p;layout(location=1) in vec2 t;uniform mat4 V;out vec2 T;out vec3 W;void main(){T=t;W=p;gl_Position=V*vec4(p,1.);}`, `in vec2 T;in vec3 W;uniform sampler2D s;uniform vec3 E;uniform float f;out vec4 o;${FOG}void main(){o=texture(s,T);if(o.a<.02)discard;if(f>.5)o.rgb=fog(o.rgb,distance(E,W));}`);
  const col = prog(`layout(location=0) in vec3 p;layout(location=1) in vec4 c;uniform mat4 V;out vec4 C;void main(){C=c;gl_Position=V*vec4(p,1.);}`, `in vec4 C;out vec4 o;void main(){o=C;}`);

  const parts = {};
  for (const k in GEO) {
    const g = GEO[k], vao = gl.createVertexArray(), ib = gl.createBuffer(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g.v), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.q), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, ib); for (let i = 0; i < 5; i++) { gl.enableVertexAttribArray(2 + i); gl.vertexAttribPointer(2 + i, i < 4 ? 4 : 3, gl.FLOAT, false, 76, i * 16); gl.vertexAttribDivisor(2 + i, 1); }
    parts[k] = { vao, ib, n: g.q.length, d: [] };
  }
  const put0 = (k, m, c) => { const d = parts[k].d; for (let i = 0; i < 16; i++) d.push(m[i]); d.push(c[0], c[1], c[2]); };
  const put = put0;
  function dyn(attrs, stride) { const vao = gl.createVertexArray(), b = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b); let o = 0; attrs.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride, o); o += n * 4; }); return { vao, b, set(d) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.DYNAMIC_DRAW); } }; }
  const texBuf = dyn([3, 2], 20), colBuf = dyn([3, 4], 28), gndBuf = dyn([3, 2], 20), skyBuf = dyn([3, 2], 20), netBuf = dyn([3, 4], 28), markBuf = dyn([3, 4], 28);
  const hex = (h, a) => { let s = h.slice(1); if (s.length < 6) s = [...s].map(c => c + c).join(''); const v = i => parseInt(s.slice(i, i + 2), 16) / 255; return [v(0), v(2), v(4), a != null ? a : s.length > 6 ? v(6) : 1]; };
  function texture(c, mip) { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); const x = mip && gl.getExtension('EXT_texture_filter_anisotropic'); if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(x.MAX_TEXTURE_MAX_ANISOTROPY_EXT))); return t; }
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
  let seed = 5; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  /* ---------- ground ---------- */
  const small = Math.min(screen.width, screen.height) < 700, GS = Math.min(small ? 1024 : 2048, gl.getParameter(gl.MAX_TEXTURE_SIZE)), G0 = [-15, -20], GW = 185;
  const ground = (() => { // one 20m tile of mown grass, repeated
    const [c, g] = canvas(GS, GS), k = GS / 20; g.scale(k, k); g.fillStyle = '#4b9a4c'; g.fillRect(0, 0, 20, 20); g.fillStyle = '#57a655'; g.fillRect(0, 0, 20, 10);
    for (let i = 0; i < 9000; i++) { g.fillStyle = R() < 0.5 ? 'rgba(18,64,24,.10)' : 'rgba(196,232,146,.08)'; g.fillRect(R() * 20, R() * 20, 0.03 + R() * 0.06, 0.08 + R() * 0.2); }
    const t = texture(c, true); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT); return t;
  })();
  const plain = (() => { const [c, g] = canvas(4, 4); g.fillStyle = '#4f9a4e'; g.fillRect(0, 0, 4, 4); return texture(c); })();
  { const x0 = G0[0] - GX, z0 = G0[1], x1 = x0 + 120, z1 = z0 + GW, B = 520, q = (a, b, c, d, y, u, v) => [a, y, b, 0, 0, c, y, b, u, 0, a, y, d, 0, v, a, y, d, 0, v, c, y, b, u, 0, c, y, d, u, v]; gndBuf.set([...q(-B, -B, B, B, -0.02, 1, 1), ...q(x0, z0, x1, z1, 0, 6, GW / 20)]); }
  /* ---------- sky, clouds, hills ---------- */
  const sky = (() => {
    const [c, g] = canvas(2048, 512), s = g.createLinearGradient(0, 0, 0, 512); s.addColorStop(0, '#4f94cf'); s.addColorStop(0.6, '#a9cfe6'); s.addColorStop(0.86, '#dcebee'); g.fillStyle = s; g.fillRect(0, 0, 2048, 512);
    for (let i = 0; i < 42; i++) { const x = R() * 2048, y = 90 + R() * 260, w = 60 + R() * 130; for (let j = 0; j < 9; j++) { g.fillStyle = 'rgba(255,255,255,.17)'; const q = [x + (R() - 0.5) * w * 1.5, y + (R() - 0.5) * 18, w * (0.2 + R() * 0.3), 9 + R() * 13]; for (const o of [-2048, 0, 2048]) { g.beginPath(); g.ellipse(q[0] + o, q[1], q[2], q[3], 0, 0, 7); g.fill(); } } }
    [['#8fb0b8', 395, 38, 3], ['#6f9a86', 425, 24, 5], ['#4f8558', 450, 13, 9]].forEach(([f, y, a, n]) => { g.fillStyle = f; g.beginPath(); g.moveTo(0, 512); for (let x = 0; x <= 2048; x += 8) { const u = x / 2048 * PI * 2; g.lineTo(x, y - a * (sin(u * n) * 0.5 + sin(u * (n + 2) + 1.3) * 0.4 + sin(u * (n * 3 + 1)) * 0.16)); } g.lineTo(2048, 512); g.fill(); });
    return texture(c);
  })();
  { const v = [], n = 48, r = 420; for (let i = 0; i < n; i++) { const a = i / n * PI * 2, b = (i + 1) / n * PI * 2, A = [cos(a) * r, sin(a) * r], C = [cos(b) * r, sin(b) * r], t = 1304, m = -26; v.push(A[0], t, A[1], i / n, -4, C[0], t, C[1], (i + 1) / n, -4, A[0], m, A[1], i / n, 1, A[0], m, A[1], i / n, 1, C[0], t, C[1], (i + 1) / n, -4, C[0], m, C[1], (i + 1) / n, 1); } skyBuf.set(v); }
  const trees = []; for (let i = 0; i < 110; i++) { const a = i / 110 * PI * 2 + R() * 0.05, r = 1 + R() * 0.12; trees.push([trs(cos(a) * r * 82, -0.2, PL / 2 + sin(a) * r * 112, 0, R() * 6, 0, 0.9 + R() * 0.8), [0.2 + R() * 0.08, 0.38 + R() * 0.1, 0.19]]); }
  /* ---------- goal net ---------- */
  let netN = 0; { const v = [], w = [1, 1, 1, 0.55], l = (a, b) => { v.push(...a, ...w, ...b, ...w, a[0], a[1], PL - a[2], ...w, b[0], b[1], PL - b[2], ...w); netN += 4; }, W = 3.25, D = -1.9, T = 2.5; for (let i = 0; i <= 16; i++) { const x = -W + i * W / 8; l([x, T, 0], [x, T * 0.92, D]); l([x, T * 0.92, D], [x, 0, D - 0.3]); } for (let j = 0; j <= 6; j++) { const y = j / 6 * T; l([-W, y * 0.92, D - 0.3 * (1 - j / 6)], [W, y * 0.92, D - 0.3 * (1 - j / 6)]); [-W, W].forEach(x => { l([x, y, 0], [x, y * 0.92, D - 0.3 * (1 - j / 6)]); }); } for (let j = 1; j < 5; j++) [-W, W].forEach(x => l([x, 0, D * j / 5], [x, T * (1 - 0.08 * j / 5), D * j / 5])); netBuf.set(v); }

  /* ---------- numbers: tags above heads and on jerseys ---------- */
  const cell = {}, CW = 8, CH = 8, light = h => { const c = hex(h); return c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 > 0.6; }, inkOn = h => light(h) ? '#111' : '#fff';
  function paintNumbers() {
    const [c, g] = canvas(1024, 1024); g.textAlign = 'center'; g.textBaseline = 'middle';
    X.players.slice(0, 32).forEach((p, i) => { const n = String(p.number), x = i % 8 * 128 + 64, y = (i >> 3) * 128 + 64, kt = p.kit; cell[p.id] = i;
      g.beginPath(); g.arc(x, y, 54, 0, 7); g.fillStyle = kt.jersey; g.fill(); g.lineWidth = 8; g.strokeStyle = light(kt.jersey) ? '#222' : '#fff'; g.stroke();
      g.lineJoin = 'round'; g.strokeStyle = '#111'; g.lineWidth = 14; g.fillStyle = '#fff'; g.font = '800 70px system-ui,sans-serif'; g.strokeText(n, x, y + 5); g.fillText(n, x, y + 5);
      g.font = '800 96px system-ui,sans-serif'; g.lineWidth = 18; g.strokeText(n, x, y + 518); g.fillText(n, x, y + 518); }); return texture(c, true);
  }
  let atlas = paintNumbers();

  /* ---------- players: kits, kinematics, pose ---------- */
  const SKIN = ['#e9b793', '#dca27c', '#f0c5a5', '#c98d66', '#8a5a3c'], HAIR = ['#2a1c14', '#5a3a20', '#a5552a', '#14110f', '#b98d4e', '#3d2a1c'];
  const makeKit = () => Object.fromEntries(X.players.map((p, i) => { const k = p.kit, c = h => hex(h).slice(0, 3); return [p.id, { j: c(k.jersey), s: c(k.shorts), k: c(k.socks), t: c(k.trim), sash: k.style === 'sash', hoops: k.style === 'hoops' ? 2 : k.style === 'hoop' ? 1 : 0, skin: c(SKIN[(i * 7 + 2) % 5 === 4 && i % 3 ? 0 : (i * 7 + 2) % 5]), hair: c(HAIR[(i * 5 + 1) % 6]), boot: c(['#15171a', '#f4f4f4', '#ff6a2b', '#18b5a5'][(i * 3) % 4]), h: 0.97 + (i * 37 % 7) / 100 }]; }));
  let kit = makeKit();
  const KIN = new WeakMap();
  /* One pass over a take: heading, stride phase and speed per frame. After this, any t can be posed directly. */
  function kin(k) {
    if (KIN.has(k)) return KIN.get(k); const F = k.frames, N = F.length, at = (i, n) => { const q = F[i].p[n], d = k.nudge(k.ids[n], i * DT); return d ? [q[0] + d[0], q[1] + d[1]] : q; }, out = { p: [], own: new Float32Array(N), log: k.log };
    for (let i = 0, s = 0; i < N; i++) { if (i && F[i].o !== F[i - 1].o) s = i * DT; out.own[i] = s; }
    k.ids.forEach((id, n) => {
      const acts = []; k.log.forEach(l => { if (l.from === id && l.type !== 'spill' && l.type !== 'roll') { const j = Math.min(N - 1, Math.round(l.t1 / DT)); acts.push({ a: l.type === 'hand' ? 'hand' : 'kick', big: !!l.kickout, t: l.t0, x: F[j].b[0], y: F[j].b[1] }); } if (l.to === id && l.type !== 'turnover') acts.push({ a: 'catch', t: l.t1, x: l.x0, y: l.y0, d: l.t1 - l.t0 }); });
      const yaw = new Float32Array(N), ph = new Float32Array(N), v = new Float32Array(N), back = new Float32Array(N); const first = at(0, n); let cur = Math.atan2(GX - first[0], PL / 2 - first[1]);
      for (let i = 0; i < N; i++) {
        const a = at(Math.max(0, i - 6), n), b = at(Math.min(N - 1, i + 6), n), w = (Math.min(N - 1, i + 6) - Math.max(0, i - 6)) * DT || 1, dx = (b[0] - a[0]) / w, dy = (b[1] - a[1]) / w, s = H(dx, dy), q = at(i, n), t = i * DT, B = F[i].b;
        let to = cur; const has = F[i].o === id, jockey = false;
        const nk = isKeeper(id) && k.next(t); if (nk && nk.t0 - t < 7 && (has || F[i].b[2] < 0.3)) to = Math.atan2(nk.x1 - q[0], nk.y1 - q[1]); else if (isKeeper(id) || (s < 1.2 && !has)) to = Math.atan2(B[0] - q[0], B[1] - q[1]); else if (s > 1) to = Math.atan2(dx, dy);
        for (const c of acts) if (c.a === 'catch' ? t > c.t - Math.min(c.d, 0.6) && t < c.t + 0.05 : t > c.t - 0.45 && t < c.t + 0.3) to = Math.atan2(c.x - q[0], c.y - q[1]);
        let d = to - cur; d = Math.atan2(sin(d), cos(d)); cur += i ? clamp(d * 0.22, -0.3, 0.3) : d;
        const f = s > 0.3 ? (dx * sin(cur) + dy * cos(cur)) / s : 1; yaw[i] = cur; v[i] = s; back[i] = f; ph[i] = i ? ph[i - 1] + s * DT / (1.25 + s * 0.3) * PI * 2 * (f < -0.2 ? -1 : 1) : n * 1.7;
      }
      out.p.push({ yaw, ph, v, back, acts });
    });
    KIN.set(k, out); return out;
  }
  const kf = (u, ks) => { if (u <= ks[0][0]) return ks[0][1]; for (let i = 1; i < ks.length; i++) if (u <= ks[i][0]) return lerp(ks[i - 1][1], ks[i][1], ease((u - ks[i - 1][0]) / (ks[i][0] - ks[i - 1][0]))); return ks[ks.length - 1][1]; };
  const win = (u, a, b, f) => ease((u - a) / f) * ease((b - u) / f);

  function figure(k, K, i, t, pos, owner, ballPos, press) {
    const id = k.ids[i], c = kit[id], q = K.p[i], x = clamp(t / DT, 0, q.v.length - 1), a = Math.floor(x), b = Math.min(a + 1, q.v.length - 1), f = x - a, mix = r => lerp(r[a], r[b], f);
    const v = mix(q.v), ph = mix(q.ph), run = ease((v - 0.25) / 1.4), g = clamp(v / 7.2, 0, 1), has = owner === id, sw = sin(ph), cw = cos(ph), idle = sin(t * 1.7 + i) * 0.03;
    const jock = press ? 1 : 0, A = (0.3 + g * 0.62) * run, kn = (0.45 + g * 1.35) * run, bent = lerp(0.16 + jock * 0.34, 0.14, run * 0.6);
    let hR = -A * sw - bent * 0.6, hL = A * sw - bent * 0.6, kR = bent + kn * Math.max(0, cw), kL = bent + kn * Math.max(0, -cw), lean = 0.05 + g * 0.2 + jock * 0.16, twist = sw * 0.14 * run, side = 0;
    let sR = A * 0.95 * sw - 0.12, sL = -A * 0.95 * sw - 0.12, eR = -(0.35 + run * 1.05), eL = eR, zR = -0.12 - jock * 0.65, zL = 0.12 + jock * 0.65;
    if (jock) { sR -= 0.35; sL -= 0.35; }
    
    // solo run: ball dropped to the boot and back every second stride
    let solo = 0; const cyc = ((ph % (4 * PI)) + 4 * PI) % (4 * PI); if (has && v > 2.4 && cyc < 2 * PI && t - K.own[a] > 0.9) solo = sin(cyc / 2) * run;
    if (has) { const h = 1 - solo * 0.6; sR = lerp(sR, -0.5, h); sL = lerp(sL, -0.5, h); eR = lerp(eR, -1.25, h); eL = lerp(eL, -1.25, h); zR = 0.2 * h; zL = -0.2 * h; }
    if (solo) { sR = lerp(sR, -0.7, solo); eR = lerp(eR, -0.5, solo); }
    for (const e of q.acts) {
      const u = t - e.t;
      if (e.a === 'kick' && u > -0.45 && u < 0.6) { const w = win(u, -0.45, 0.6, 0.14), m = e.big ? 1.2 : 1;
        hR = lerp(hR, kf(u, [[-0.4, 0.1], [-0.14, 0.85 * m], [0, -0.45], [0.16, -1.35 * m], [0.55, -0.2]]), w); kR = lerp(kR, kf(u, [[-0.4, 0.3], [-0.12, 1.5], [0, 0.35], [0.16, 0.08], [0.55, 0.3]]), w); hL = lerp(hL, -0.18, w); kL = lerp(kL, 0.3, w);
        sL = lerp(sL, kf(u, [[-0.4, -0.5], [-0.1, -1.1], [0.2, -0.2]]), w); eL = lerp(eL, -0.3, w); zL = lerp(zL, 0.95, w); sR = lerp(sR, kf(u, [[-0.4, -0.6], [-0.1, -0.5], [0.2, 0.7]]), w); eR = lerp(eR, -0.3, w); lean = lerp(lean, kf(u, [[-0.2, 0.18], [0.2, -0.16]]), w); twist = lerp(twist, kf(u, [[-0.15, -0.3], [0.15, 0.35]]), w); }
      if (e.a === 'hand' && u > -0.35 && u < 0.4) { const w = win(u, -0.35, 0.4, 0.12); sR = lerp(sR, kf(u, [[-0.3, 0.2], [-0.1, 0.95], [0, -0.65], [0.15, -1.25], [0.4, -0.4]]), w); eR = lerp(eR, -0.35, w); sL = lerp(sL, -0.75, w); eL = lerp(eL, -0.85, w); zR = lerp(zR, 0, w); zL = lerp(zL, -0.25, w); twist = lerp(twist, kf(u, [[-0.1, -0.35], [0.12, 0.3]]), w); lean = lerp(lean, 0.28, w); }
      if (e.a === 'catch') { const s = Math.min(0.5, e.d); if (u > -s && u < 0.25) { const w = win(u, -s, 0.25, 0.13), hi = e.d > 1; sR = lerp(sR, hi ? kf(u, [[-0.3, -1.9], [0, -1.15], [0.2, -0.5]]) : -1.05, w); sL = lerp(sL, hi ? kf(u, [[-0.3, -1.9], [0, -1.15], [0.2, -0.5]]) : -1.05, w); eR = lerp(eR, -0.6, w); eL = lerp(eL, -0.6, w); zR = lerp(zR, 0.12, w); zL = lerp(zL, -0.12, w); } }
    }
    // pelvis height keeps the standing foot on the grass
    const leg = (h, n) => 0.45 * cos(h) + 0.42 * cos(h + n) + 0.075, y = Math.max(leg(hR, kR), leg(hL, kL)) + 0.02 + Math.abs(cw) * 0.05 * g * run;
    const nd = k.nudge(id, t); if (nd) pos = [pos[0] + nd[0], pos[1] + nd[1]];
    const eyes = cam.name === 'eye' && id === cam.sel, put = eyes ? (n, m, c) => /fore|thigh|sock|cuff|boot|short/.test(n) && put0(n, m, c) : put0;
    const root = trs(pos[0] - GX, 0, pos[1], 0, mix(q.yaw), 0, SCALE * c.h), pel = mul(root, trs(0, y, 0, lean * 0.35, twist * -0.5 + idle * 0.4, 0)), sp = mul(pel, trs(0, 0.07, 0, lean + idle, twist, side));
    put('hips', pel, c.s); put('torso', sp, c.j); if (c.sash) put('sash', sp, c.t); if (c.hoops) put('band', sp, c.t); if (c.hoops > 1) put('band2', sp, c.t); put('collar', sp, c.t); const hd = mul(sp, trs(0, 0.53, 0, -lean * 0.9 - (has && v < 1 ? -0.12 : 0), -twist * 0.8, 0)); put('head', hd, c.skin); put('hair', hd, c.hair); put('face', hd, [0.1, 0.08, 0.08]);
    let foot;
    [[-1, hR, kR, sR, eR, zR], [1, hL, kL, sL, eL, zL]].forEach(([s, h, n, sh, el, z]) => {
      const th = mul(pel, trs(s * 0.095, -0.03, 0, h, 0, s * 0.03)); put('short', th, c.s); put('thigh', th, c.skin); const kne = mul(th, trs(0, -0.45, 0, n, 0, 0)); put('sock', kne, c.k); put('cuff', kne, c.t);
      const toe = clamp(-(h + n) * 0.85, -0.6, 0.9), an = mul(kne, trs(0, -0.42, 0, toe, 0, 0)); put('boot', an, c.boot); if (s < 0) foot = tp(an, 0, 0.02, 0.24);
      const up = mul(sp, trs(s * 0.232, 0.44, 0, sh, 0, z)); put('sleeve', up, c.j); put('upper', up, c.skin); put('fore', mul(up, trs(0, -0.28, 0, el, 0, 0)), c.skin);
    });
    return { id, root, sp, foot, hand: tp(sp, 0, 0.2, 0.36), solo, top: tp(sp, 0, 1.18, 0), eye: tp(hd, 0, 0.25, 0.1), yaw: mix(q.yaw), at: pos };
  }

  /* Ball: the engine decides where it is. In someone's possession it is drawn in their hands or on their boot. */
  const P3 = b => [b[0] - GX, b[2], b[1]], l3 = (a, b, k) => a.map((q, i) => lerp(q, b[i], k));
  function ballAt(k, K, f, t, figs) {
    const e = P3(f.b), fig = id => figs[k.ids.indexOf(id)], fl = k.log.find(l => l.type !== 'turnover' && t >= l.t0 && t < l.t1);
    if (f.o && !(fl && fl.t0 <= t && fl.from === f.o)) {
      const o = fig(f.o), nx = k.log.find(l => l.from === f.o && l.t0 >= t && l.type !== 'hand' && l.type !== 'spill'), u = nx ? nx.t0 - t : 9;
      let p = l3(o.hand, o.foot, u < 0.2 ? ease(1 - u / 0.2) : o.solo * 0.92); const s = K.own[Math.min(K.own.length - 1, Math.floor(t / DT))], c = 1; return p;
    }
    if (fl) { let p = e; if (fl.from && fig(fl.from)) p = l3(fl.type === 'hand' ? fig(fl.from).hand : fig(fl.from).foot, p, ease((t - fl.t0) / (fl.kickout ? 0.02 : 0.3))); const w = ease(1 - (fl.t1 - t) / 0.35); return w > 0 && fl.to ? l3(p, fig(fl.to).hand, w) : p; }
    const lg = k.log.filter(l => l.t1 <= t).pop(), o0 = K.own[Math.min(K.own.length - 1, Math.floor(t / DT))]; if (lg && lg.to && t - o0 < 0.7) return l3(fig(lg.to).hand, e, ease((t - o0) / 0.7)); // keeper puts it down
    return e;
  }

  /* ---------- flat overlays on the grass ---------- */
  let cd = []; const tri = (a, b, c, k) => cd.push(a[0] - GX, 0.03, a[1], ...k, b[0] - GX, 0.03, b[1], ...k, c[0] - GX, 0.03, c[1], ...k);
  function ribbon(pts, k, w, dash) { let run = 0; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], l = H(b[0] - a[0], b[1] - a[1]); if (l < 1e-4) continue; run += l; if (dash && run % (dash * 2) > dash) continue; const nx = -(b[1] - a[1]) / l * w, ny = (b[0] - a[0]) / l * w; tri([a[0] + nx, a[1] + ny], [a[0] - nx, a[1] - ny], [b[0] + nx, b[1] + ny], k); tri([b[0] + nx, b[1] + ny], [a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], k); } }
  const arc = (cx, cy, r, a, b, n) => Array.from({ length: (n || 60) + 1 }, (_, i) => { const q = a + (b - a) * i / (n || 60); return [cx + cos(q) * r, cy + sin(q) * r]; });
  const ring = (p, r, w, k) => { for (let i = 0; i < 40; i++) { const a = i / 20 * PI, b = (i + 1) / 20 * PI, q = (t, d) => [p[0] + cos(t) * d, p[1] + sin(t) * d]; tri(q(a, r - w), q(a, r + w), q(b, r - w), k); tri(q(b, r - w), q(a, r + w), q(b, r + w), k); } };
  const arrow = (pts, k, s) => { const b = pts[pts.length - 1]; let a = pts[0]; for (let i = pts.length - 1; i >= 0; i--) if (H(pts[i][0] - b[0], pts[i][1] - b[1]) > 0.6) { a = pts[i]; break; } const l = H(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; tri([b[0] + u[0] * s, b[1] + u[1] * s], [b[0] - u[1] * s * 0.7, b[1] + u[0] * s * 0.7], [b[0] + u[1] * s * 0.7, b[1] - u[0] * s * 0.7], k); };

  /* ---------- pitch markings, as geometry so they stay sharp up close ---------- */
  const markN = [];
  { const all = []; for (const w of [0.075, 0.16]) { cd = []; const c = [1, 1, 1, 0.92], L = (...p) => ribbon(p, c, w), M = p => PL - p, from = all.length / 7;
      L([-w, 0], [PW + w, 0]); L([-w, PL], [PW + w, PL]); L([0, 0], [0, PL]); L([PW, 0], [PW, PL]);
      for (const f of [q => q, M]) { [13, 20, 45, 65].forEach(y => L([0, f(y)], [PW, f(y)])); for (const [a, d] of [[7, 4.5], [9.5, 13]]) { L([GX - a, 0].map((q, i) => i ? f(q) : q), [GX - a, f(d)]); L([GX - a, f(d)], [GX + a, f(d)]); L([GX + a, f(d)], [GX + a, f(0)]); }
        L(...arc(GX, 20, 13, 0, PI, 70).map(q => [q[0], f(q[1])])); const a = Math.asin(0.5); L(...arc(GX, 0, 40, a, PI - a, 110).map(q => [q[0], f(q[1])])); ring([GX, f(11)], w, w, c); }
      L([GX - 5, PL / 2], [GX + 5, PL / 2]); for (const q of cd) all.push(q); markN.push([from, all.length / 7 - from]); }
    for (let i = 1; i < all.length; i += 7) all[i] = 0.012; markBuf.set(all); cd = []; }
  /* ---------- cameras ---------- */
  const cam = { eye: null, tgt: null, name: 'side', yaw: 0, pitch: 0, zoom: 1, sel: X.players[0].id, watch: true, fov: 0.8, head: null }; let W = 1, Hh = 1, VP = null, last = null;
  const FOV = { coach: 0.8, eye: 1.12, back: 0.9, side: 0.72, wide: 0.72, goal: 0.8, over: 0.72, free: 0.8, front: 0.8 };
  /* Returns [eye, target, rigid]. Rigid cameras sit on a player and never lag behind him. */
  function aim(b, figs, k, f, st) {
    const asp = W / Hh, wide = Math.max(1, 1.2 / asp), g = figs[Math.max(0, k.ids.indexOf(cam.sel))];
    if (cam.name === 'eye' || cam.name === 'back') {
      const e = g.eye, dx = b[0] - e[0], dz = b[2] - e[2], d = H(dx, dz), nk = k.next(st.t), own = f.o === cam.sel || (isKeeper(cam.sel) && f.b[2] < 0.3 && nk && nk.t0 - st.t < 40);
      let want = cam.watch && !own && d > 3 ? Math.atan2(dx, dz) : g.yaw; const tilt = cam.watch && !own && d > 3 ? clamp(Math.atan2(b[1] - e[1], d), -0.3, 0.2) : -0.05;
      if (!cam.head || st.snap || st.jump) cam.head = [want, tilt]; else { const q = 1 - Math.exp(-st.dt * 7), v = want - cam.head[0]; cam.head[0] += Math.atan2(sin(v), cos(v)) * q; cam.head[1] += (tilt - cam.head[1]) * q; const left = Math.abs(Math.atan2(sin(v), cos(v))); cam.turning = left > 0.01; }
      const a = cam.head[0] + cam.yaw, q = clamp(cam.head[1] - cam.pitch, -1.2, 1.2), dir = [sin(a) * cos(q), sin(q), cos(a) * cos(q)];
      if (cam.name === 'eye') return [e, [e[0] + dir[0] * 10, e[1] + dir[1] * 10, e[2] + dir[2] * 10], true];
      const r = 4.6 / cam.zoom, side = 1.05, p = [g.at[0] - GX, 0, g.at[1]], flat = clamp(q * 0.6, -0.9, 0.35); return [[p[0] - sin(a) * r - cos(a) * side, Math.max(0.7, 2.35 - Math.sin(flat) * r), p[2] - cos(a) * r + sin(a) * side], [p[0] + sin(a) * 9, 1.6 + Math.tan(flat) * 9, p[2] + cos(a) * 9], true];
    }
    let e, t; const bz = clamp(b[2], 24, 95);
    if (cam.name === 'coach') { const m = Math.sqrt(wide), z = clamp(b[2], 18, 100); t = [b[0] * 0.4, 0, z + 12]; e = [b[0] * 0.2, 30 * m, z - 34 * m]; }
    else if (cam.name === 'side') { t = [6, 0, bz + 4]; e = [74 + 8 * wide, 25 * wide, bz + 4]; }
    else if (cam.name === 'wide') { t = [0, 0, 62]; e = [0, 92 * wide, -34 * wide]; }
    else if (cam.name === 'goal') { t = [b[0] * 0.25, 0, 46]; e = [0, 15, -17]; }
    else if (cam.name === 'over') { const y = Math.max(PL / 2 / Math.tan(cam.fov / 2), PW / 2 / Math.tan(cam.fov / 2) / asp) * 1.12; t = [0, 0, PL / 2]; e = [0, y, PL / 2 + 0.6]; }
    else if (cam.name === 'front') { t = [b[0] * 0.6, 0.5, b[2] - 6]; e = [b[0] * 0.45, 11 * wide, b[2] + 24 * wide]; }
    else { t = [b[0] * 0.8, 0.5, b[2]]; e = [t[0] - 14 * wide, 13 * wide, b[2] - 22 * wide]; }
    const o = [e[0] - t[0], e[1] - t[1], e[2] - t[2]], r = H(...o) / cam.zoom, th = Math.atan2(o[0], o[2]) + cam.yaw, ph = clamp(Math.asin(o[1] / H(...o)) + cam.pitch, 0.04, 1.567); return [[t[0] + r * sin(th) * cos(ph), Math.max(0.8, t[1] + r * sin(ph)), t[2] + r * cos(th) * cos(ph)], t, false];
  }
  function flat(b, p, mode, n, off) { if (off) p = off; gl.bindVertexArray(b.vao); gl.drawArrays(mode, p, n); }

  /* st: {take, t, f, layers, ov, dt, snap}. ov is the overlay list shared with the 2D view. Returns true while the camera is still moving. */
  function draw(st) {
    const k = st.take, t = st.t, f = st.f, K = kin(k); SCALE = { eye: 1, back: 1, over: 4.6, wide: 3, side: 2, coach: 1.8 }[cam.name] || 1.35; cam.fov = FOV[cam.name]; for (const n in parts) parts[n].d.length = 0;
    const figs = k.ids.map((id, i) => figure(k, K, i, t, f.p[i], f.o, f.b, false));
    const b = ballAt(k, K, f, t, figs), spin = t * 7; last = { figs, f, k, b };
    put('ball', trs(b[0], Math.max(b[1], 0.13 * SCALE), b[2], f.o ? 0 : f.b[2] > 0.2 ? spin : 0, 0.4, 0, Math.max(SCALE / 1.35, cam.eye ? H(b[0] - cam.eye[0], b[1] - cam.eye[1], b[2] - cam.eye[2]) * Math.tan(cam.fov / 2) * 2 * 4 / Hh / 0.175 : 0)), [1, 1, 1]);
    const post = [0.97, 0.97, 0.97], tube = (x, y, z, r, h, rz) => { const m = trs(x, y, z, 0, 0, rz || 0); for (let i = 0; i < 3; i++) { m[i] *= r; m[4 + i] *= h; m[8 + i] *= r; } put('tube', m, post); };
    for (const z of [0, PL]) { tube(-3.25, 0, z, 0.07, 8, 0); tube(3.25, 0, z, 0.07, 8, 0); tube(3.25, 2.5, z, 0.07, 6.5, PI / 2); }
    for (const x of [0, PW]) for (const y of [0, 45, PL / 2, PL - 45, PL]) { tube(x - GX, 0, y, 0.025, 1.5, 0); }
    // flight paths as dots along the real trajectory
    for (const l of st.ov.flights) { const n = Math.max(4, Math.round(H(l.to[0] - l.a[0], l.to[1] - l.a[1]) / 1.4)), c = hex(l.c); for (let i = 1; i < n; i++) { const u = i / n; put('dot', trs(lerp(l.a[0], l.to[0], u) - GX, lerp(l.h0, l.h1, u) + l.apex * 4 * u * (1 - u), lerp(l.a[1], l.to[1], u), 0, 0, 0, SCALE / 1.35), c); } }
    // camera
    const [e, g, rigid] = aim(b, figs, k, f, st), s = !cam.eye || st.snap || rigid ? 1 : 1 - Math.exp(-st.dt * 5); cam.eye = cam.eye ? l3(cam.eye, e, s) : e; cam.tgt = cam.tgt ? l3(cam.tgt, g, s) : g; const moving = H(e[0] - cam.eye[0], e[1] - cam.eye[1], e[2] - cam.eye[2]) + H(g[0] - cam.tgt[0], g[1] - cam.tgt[1], g[2] - cam.tgt[2]) > 0.03 || (rigid && cam.turning);
    const lk = look(cam.eye, cam.tgt); VP = mul(persp(cam.fov, W / Hh, cam.name === 'eye' ? 0.12 : 0.4, 1200), lk.m);
    gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0.78, 0.86, 0.9, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(tex.p); gl.uniformMatrix4fv(tex.u.V, false, VP); gl.uniform3fv(tex.u.E, cam.eye); gl.uniform1f(tex.u.f, 0); gl.bindTexture(gl.TEXTURE_2D, sky); flat(skyBuf, 0, gl.TRIANGLES, 288);
    gl.uniform1f(tex.u.f, 1); gl.bindTexture(gl.TEXTURE_2D, plain); flat(gndBuf, 0, gl.TRIANGLES, 6); gl.bindTexture(gl.TEXTURE_2D, ground); flat(gndBuf, 6, gl.TRIANGLES, 6);
    gl.useProgram(col.p); gl.uniformMatrix4fv(col.u.V, false, VP); flat(markBuf, 0, gl.TRIANGLES, markN[cam.name === 'over' || cam.name === 'wide' ? 1 : 0][1], markN[cam.name === 'over' || cam.name === 'wide' ? 1 : 0][0]);
    // overlays
    cd = []; const Y = hex('#ffe240');
    for (const p of st.ov.polys) { for (let i = 2; i < p.pts.length; i++) tri(p.pts[0], p.pts[i - 1], p.pts[i], hex(p.c)); }
    for (const l of st.ov.lines) { { const u = SCALE / 1.35; ribbon(l.pts, hex(l.c), l.w * 0.045 * u, l.dash ? 1.2 : 0); if (l.head) arrow(l.pts, hex(l.c), l.w * 0.24 * u); } }
    for (const l of st.ov.flights) { const c = hex(l.c); ring(l.to, 1.1, 0.12, c); }
    figs.forEach(g => { const u = SCALE / 1.35; if (st.layers.highlight && g.id === cam.sel && cam.name !== 'eye') { ring(g.at, 1.15 * u, 0.14 * u, Y); } });
    colBuf.set(cd); gl.useProgram(col.p); gl.uniformMatrix4fv(col.u.V, false, VP); flat(colBuf, 0, gl.TRIANGLES, cd.length / 7);
    // meshes: flat sun shadows first (stencil stops overlaps doubling), then lit
    for (const n in parts) { gl.bindBuffer(gl.ARRAY_BUFFER, parts[n].ib); if (n === 'tree') trees.forEach(q => put('tree', q[0], q[1])); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(parts[n].d), gl.DYNAMIC_DRAW); }
    gl.useProgram(mesh.p); gl.uniformMatrix4fv(mesh.u.V, false, VP); gl.uniform3fv(mesh.u.S, SUN); gl.uniform3fv(mesh.u.E, cam.eye);
    const all = skip => { for (const n in parts) { const q = parts[n], c = q.d.length / 19; if (!c || skip.includes(n)) continue; gl.bindVertexArray(q.vao); gl.drawElementsInstanced(gl.TRIANGLES, q.n, gl.UNSIGNED_SHORT, 0, c); } };
    gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR); gl.uniform1f(mesh.u.sh, 1); all(['dot', 'sash', 'band', 'band2', 'face', 'collar', 'cuff', 'hair']); gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.DEPTH_TEST); gl.uniform1f(mesh.u.sh, 0); all([]);
    gl.useProgram(col.p); flat(netBuf, 0, gl.LINES, netN);
    // jersey numbers, then tags facing the camera
    const q = [], quad = (id, row, p) => { const n = cell[id], u = n % 8 / CW, v = ((n >> 3) + row) / CH, U = u + 1 / CW, Q = v + 1 / CH; q.push(...p[0], u, v, ...p[1], U, v, ...p[2], u, Q, ...p[2], u, Q, ...p[1], U, v, ...p[3], U, Q); };
    figs.forEach(g => { const z = -0.147, w = 0.135; quad(g.id, CH / 2, [tp(g.sp, w, 0.43, z + 0.012), tp(g.sp, -w, 0.43, z + 0.012), tp(g.sp, w, 0.14, z), tp(g.sp, -w, 0.14, z)]); quad(g.id, CH / 2, [tp(g.sp, -0.075, 0.4, 0.148), tp(g.sp, 0.075, 0.4, 0.148), tp(g.sp, -0.075, 0.25, 0.146), tp(g.sp, 0.075, 0.25, 0.146)]); }); const nj = q.length / 5;
    if (st.layers.tags) figs.filter(g => (cam.name !== 'eye' && cam.name !== 'back') || g.id !== cam.sel).map(g => [g, H(g.top[0] - cam.eye[0], g.top[1] - cam.eye[1], g.top[2] - cam.eye[2])]).sort((a, c) => c[1] - a[1]).forEach(([g, d]) => { const h = Math.max(0.2, d * Math.tan(cam.fov / 2) * 2 * 10.5 / Hh), c = [g.top[0], g.top[1] + h * 0.8 - 0.1, g.top[2]], at = (x, y) => c.map((n, i) => n + lk.right[i] * x * h + lk.up[i] * y * h); quad(g.id, 0, [at(-1, 1), at(1, 1), at(-1, -1), at(1, -1)]); });
    texBuf.set(q); gl.useProgram(tex.p); gl.uniform1f(tex.u.f, 0); gl.bindTexture(gl.TEXTURE_2D, atlas); flat(texBuf, 0, gl.TRIANGLES, nj); if (q.length / 5 > nj) { gl.disable(gl.DEPTH_TEST); flat(texBuf, nj, gl.TRIANGLES, q.length / 5 - nj); }
    return moving;
  }
  function screenOf(p) { const w = VP[3] * p[0] + VP[7] * p[1] + VP[11] * p[2] + VP[15]; if (w <= 0) return null; return [((VP[0] * p[0] + VP[4] * p[1] + VP[8] * p[2] + VP[12]) / w + 1) * W / 2, (1 - (VP[1] * p[0] + VP[5] * p[1] + VP[9] * p[2] + VP[13]) / w) * Hh / 2]; }
  return {
    destroy() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
    kits() { kit = makeKit(); gl.deleteTexture(atlas); atlas = paintNumbers(); },
    draw, cam, screenOf, last: () => last,
    size(w, h, d) { W = w; Hh = h; cv.width = Math.round(w * d); cv.height = Math.round(h * d); },
    set(name, sel) { const p = cam.name; if (sel) cam.sel = sel; cam.name = name; cam.head = null; cam.yaw = cam.pitch = 0; cam.zoom = 1; if (/eye|back/.test(p) || /eye|back/.test(name)) cam.eye = cam.tgt = null; },
    orbit(dx, dy) { const me = /eye|back/.test(cam.name); cam.yaw += (me ? dx : -dx) * (me ? 0.0055 : 0.007); cam.pitch = clamp(cam.pitch + (me ? -dy : dy) * 0.005, -1.4, 1.4); },
    zoom(q) { cam.zoom = clamp(cam.zoom * q, 0.4, 6); }, reset() { cam.yaw = cam.pitch = 0; cam.zoom = 1; },
    pick(x, y) { if (!last) return null; let b = null, m = 34; last.figs.forEach(g => [g.top, tp(g.root, 0, 0.9, 0)].forEach(p => { const s = screenOf(p); if (s) { const d = H(s[0] - x, s[1] - y); if (d < m) { m = d; b = g.id; } } })); return b; }
  };
}
