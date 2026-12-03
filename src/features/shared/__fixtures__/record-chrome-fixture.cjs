// Records an animated canvas (+ optional oscillator audio) with Chromium's MediaRecorder,
// using the app's settings: captureStream(30), start(200).
const { chromium } = require('playwright');
const fs = require('fs');
const [,, mime='video/mp4', secs='6', w='746', h='1192', audio='0', out='out.mp4'] = process.argv;
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  await p.setContent(`<canvas id=c width=${w} height=${h}></canvas>`);
  const t0 = Date.now();
  const b64 = await p.evaluate(async ({mime, secs, audio}) => {
    const c = document.getElementById('c'); const g = c.getContext('2d'); const W=c.width,H=c.height;
    let start = performance.now(), frame = 0;
    const draw = () => { const t=(performance.now()-start)/1000; frame++; g.fillStyle='#062'; g.fillRect(0,0,W,H); g.fillStyle='#fff'; g.font=`${Math.round(W/6)}px sans-serif`; g.fillText(t.toFixed(2),W*0.1,H*0.4); g.beginPath(); g.arc(W/2+W*0.35*Math.sin(t*2),H*0.75,W*0.05,0,7); g.fill(); requestAnimationFrame(draw); };
    draw();
    const tracks = [...c.captureStream(30).getVideoTracks()];
    if (audio) { const ac = new AudioContext(); const o = ac.createOscillator(); const d = ac.createMediaStreamDestination(); o.connect(d); o.start(); tracks.push(...d.stream.getAudioTracks()); }
    const r = new MediaRecorder(new MediaStream(tracks), { mimeType: mime }); const ch = [];
    r.ondataavailable = e => e.data.size && ch.push(e.data);
    const done = new Promise(res => r.onstop = res);
    r.start(200); setTimeout(() => r.stop(), secs * 1000); await done;
    const buf = new Uint8Array(await new Blob(ch).arrayBuffer());
    let s=''; for (let i=0;i<buf.length;i+=0x8000) s+=String.fromCharCode.apply(null, buf.subarray(i,i+0x8000));
    return btoa(s);
  }, { mime, secs: +secs, audio: audio === '1' });
  fs.writeFileSync(out, Buffer.from(b64, 'base64'));
  await b.close();
})();
