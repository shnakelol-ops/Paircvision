
// ------------------------------------------------------------ scene: flat board (left/top) + Goal View (right/bottom), one Pixi app, both read the SAME store
const flatRoot = new Container(), flatPitch = new Graphics(), flatTokens = new Container(), flatDbg = new Graphics();
flatRoot.addChild(flatPitch, flatTokens, flatDbg);
const gvRoot = new Container(), gvMask = new Graphics(), pitchLayer = new Container(), goalG = new Graphics(), routeG = new Graphics(), playersLayer = new Container(), dbgG = new Graphics();
playersLayer.sortableChildren = true;
const sky = (() => { const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#0b1712'); gr.addColorStop(1, '#25392e'); g.fillStyle = gr; g.fillRect(0, 0, 4, 256); return new Sprite(Texture.from(c)); })();
gvRoot.addChild(sky, pitchLayer, goalG, routeG, playersLayer, dbgG, gvMask); gvRoot.mask = gvMask;
app.stage.addChild(flatRoot, gvRoot);
const refreshDiag = () => {};
