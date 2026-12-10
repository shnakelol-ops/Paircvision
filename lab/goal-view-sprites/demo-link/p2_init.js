// ---------------------------------------------------------------- Pixi app
const stageEl = $('#stage');
const app = new Application();
const dprNow = () => Math.min(window.devicePixelRatio || 1, S.dprCap);
await app.init({ width: stageEl.clientWidth, height: stageEl.clientHeight, resolution: dprNow(), autoDensity: true, background: 0x0b1712, antialias: true, preference: 'webgl', autoStart: false, sharedTicker: false, powerPreference: 'high-performance' });
app.ticker.stop(); stageEl.appendChild(app.canvas);
const gl = app.renderer.gl;
if (!gl) { $('#spl').textContent = 'WebGL is not available in this browser/view. Open the link in Chrome or Samsung Internet (not an embedded preview).'; throw new Error('no webgl'); }
app.canvas.addEventListener('webglcontextlost', () => { log.ctxLost++; refreshDiag(); });
app.canvas.addEventListener('webglcontextrestored', () => { log.ctxRestored++; setTimeout(() => rebuildTextObjects(), 300); refreshDiag(); });
const dbg = gl.getExtension('WEBGL_debug_renderer_info');
const GLINFO = { renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR), maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE), version: gl.getParameter(gl.VERSION) };

