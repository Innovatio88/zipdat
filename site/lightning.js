"use strict";
// Purple lightning behind the app. strike() can be called for a bolt on demand.
const strike = (() => {
  const c = document.getElementById("sky"), g = c.getContext("2d"), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let bolts = [], running = false;
  const size = () => { const d = Math.min(devicePixelRatio || 1, 2); c.width = innerWidth * d; c.height = innerHeight * d; };
  addEventListener("resize", size); size();
  function path(x, y, x2, y2, rough) {
    let p = [[x, y], [x2, y2]];
    for (; rough > 3; rough /= 2) p = p.flatMap((a, i) => i ? [[(a[0] + p[i - 1][0]) / 2 + (Math.random() - .5) * rough, (a[1] + p[i - 1][1]) / 2 + (Math.random() - .5) * rough * .4], a] : [a]);
    return p;
  }
  function draw() {
    g.clearRect(0, 0, c.width, c.height);
    for (const b of bolts) {
      b.life -= .035; const a = Math.max(0, b.life) * (Math.random() < .15 ? .4 : 1);
      for (const [p, w] of b.paths) for (const [color, k] of [["#8A2BFF", 7], ["#C98BFF", 3], ["#FFFFFF", 1]]) {
        g.globalAlpha = a * (k === 7 ? .25 : k === 3 ? .5 : .9); g.strokeStyle = color; g.lineWidth = w * k; g.lineJoin = "round";
        g.beginPath(); p.forEach(q => g.lineTo(q[0], q[1])); g.stroke();
      }
    }
    g.globalAlpha = 1; bolts = bolts.filter(b => b.life > 0);
    if (bolts.length) requestAnimationFrame(draw); else { g.clearRect(0, 0, c.width, c.height); running = false; }
  }
  function strike() {
    if (calm || document.hidden) return;
    const W = c.width, H = c.height, s = W / 400, x = W * (.05 + Math.random() * .9), main = path(x, -10, x + (Math.random() - .5) * W * .6, H * (.5 + Math.random() * .4), W * .35), paths = [[main, 1.6 * s]];
    for (let i = 0; i < 3; i++) { const o = main[Math.floor(main.length * (.2 + Math.random() * .6))]; paths.push([path(o[0], o[1], o[0] + (Math.random() - .5) * W * .6, o[1] + H * .18, W * .12), .7 * s]); }
    bolts.push({ life: 1, paths }); if (!running) { running = true; requestAnimationFrame(draw); }
  }
  (function again() { setTimeout(() => { strike(); again(); }, 5000 + Math.random() * 5000); })();
  setTimeout(strike, 500);
  return strike;
})();
