(() => {
  'use strict';
  const canvas = document.getElementById('site-web');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.setAttribute('aria-hidden', 'true');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  let width = 1, height = 1, ratio = 1, webs = [];
  let scroll = window.scrollY, targetScroll = scroll;
  let bend = 0, lift = 0, targetBend = 0, targetLift = 0, ripple = 0, focusY = .5;
  let frame = 0, last = 0, resizeFrame = 0;

  function makeWeb(left, position, span, depth, phase) {
    const spokes = 7, layers = 5, geometry = [];
    for (let r = 0; r <= layers; r++) {
      const row = [];
      for (let s = 0; s <= spokes; s++) {
        const fraction = Math.pow(r / layers, 1.12);
        const angle = -1.38 + s / spokes * 2.76 + .038 * Math.sin(s * 2.1 + phase);
        const variation = 1 + .08 * Math.sin(s * 1.64 + phase);
        row.push({
          x: Math.cos(angle) * span * fraction * variation,
          y: Math.sin(angle) * depth * fraction * variation,
          flex: Math.sin(fraction * Math.PI) * (.45 + .55 * Math.sin(Math.PI * s / spokes))
        });
      }
      geometry.push(row);
    }
    return {left, position, depth, phase, geometry};
  }

  function draw() {
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,width,height);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const web of webs) {
      const direction = web.left ? 1 : -1;
      const anchorX = web.left ? -2 : width + 2;
      const travel = reduced.matches ? 0 : Math.sin(scroll / 370 + web.phase) * Math.min(22, height * .03);
      const anchorY = height * web.position + travel;
      const near = 1 - Math.min(.8, Math.abs(focusY - web.position));
      const rows = web.geometry.map(row => row.map(point => {
        const wave = Math.sin(point.y / web.depth * 2.1 + web.phase);
        return {
          x: anchorX + direction * point.x + (bend * near + ripple * wave * .4) * point.flex,
          y: anchorY + point.y + (lift * near + ripple * wave) * point.flex
        };
      }));
      ctx.beginPath();
      for (let s = 0; s < rows[0].length; s++) {
        ctx.moveTo(anchorX,anchorY);
        for (let r = 1; r < rows.length; r++) ctx.lineTo(rows[r][s].x,rows[r][s].y);
      }
      for (let r = 1; r < rows.length; r++) {
        const ring = rows[r];
        ctx.moveTo(ring[0].x,ring[0].y);
        for (let s = 1; s < ring.length; s++) {
          const a = ring[s - 1], b = ring[s];
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          ctx.quadraticCurveTo(mx + (anchorX - mx) * .115, my + (anchorY - my) * .115, b.x, b.y);
        }
      }
      // A darker filament under a silver highlight keeps the silk legible across sections.
      ctx.lineWidth = width < 600 ? 1.25 : 1.65;
      ctx.strokeStyle = 'rgba(38,52,63,.42)';
      ctx.stroke();
      ctx.lineWidth = width < 600 ? .58 : .82;
      ctx.strokeStyle = 'rgba(222,234,237,.76)';
      ctx.stroke();
    }
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
  }

  function tick(now) {
    frame = 0;
    if (document.hidden || reduced.matches) return;
    const delta = clamp(now - (last || now - 16), 8, 40);
    last = now;
    const ease = 1 - Math.exp(-delta / 88);
    scroll += (targetScroll - scroll) * ease;
    bend += (targetBend - bend) * ease;
    lift += (targetLift - lift) * ease;
    ripple *= Math.exp(-delta / 150);
    draw();
    const remaining = Math.abs(scroll - targetScroll) + Math.abs(bend - targetBend) + Math.abs(lift - targetLift) + Math.abs(ripple);
    if (remaining > .15) frame = requestAnimationFrame(tick);
    else last = 0;
  }

  function wake() {
    if (!frame && !document.hidden && !reduced.matches) frame = requestAnimationFrame(tick);
  }

  function measure() {
    resizeFrame = 0;
    width = Math.max(1, document.documentElement.clientWidth);
    height = Math.max(1, window.innerHeight);
    ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const boundary = document.querySelector('.feature-grid, .wrap')?.getBoundingClientRect().left;
    const gutter = clamp((boundary || width * .05) - 4, 12, 142);
    const depth = clamp(height * .23, 95, 215);
    const faintEdge = Math.min(gutter + 6, gutter * 1.2);
    webs = [
      makeWeb(false, .19, faintEdge, depth, .34),
      makeWeb(true, .64, gutter, depth * .91, 1.7),
      makeWeb(false, 1.01, gutter * .76, depth * .8, 3.45)
    ];
    draw();
  }

  window.addEventListener('resize', () => {
    if (!resizeFrame) resizeFrame = requestAnimationFrame(measure);
  }, {passive:true});
  window.addEventListener('pointermove', event => {
    if (reduced.matches || event.pointerType === 'touch') return;
    focusY = clamp(event.clientY / height,0,1);
    targetBend = (event.clientX / width - .5) * 14;
    targetLift = (focusY - .5) * 25;
    wake();
  }, {passive:true});
  function release() { targetBend = targetLift = 0; wake(); }
  document.documentElement.addEventListener('pointerleave', release, {passive:true});
  window.addEventListener('pointerdown', event => {
    if (reduced.matches) return;
    focusY = clamp(event.clientY / height,0,1);
    ripple += event.clientX < width / 2 ? 12 : -12;
    ripple = clamp(ripple,-24,24);
    wake();
  }, {passive:true});
  window.addEventListener('scroll', () => {
    const next = window.scrollY;
    if (!reduced.matches) ripple = clamp(ripple + (next - targetScroll) * .16,-20,20);
    targetScroll = next;
    wake();
  }, {passive:true});
  reduced.addEventListener('change', () => {
    stop();
    bend = lift = targetBend = targetLift = ripple = 0;
    scroll = targetScroll = window.scrollY;
    draw();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else { scroll = targetScroll = window.scrollY; draw(); wake(); }
  });
  measure();
})();
