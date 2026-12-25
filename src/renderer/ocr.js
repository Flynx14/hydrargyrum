// Turns the hit map of the text detection into single lines of text.

/** map: probability per pixel. Returns boxes { x, y, w, h, angle } around their centre, largest first. */
export function textBoxes(map, w, h, { least = 0.3, sure = 0.5 } = {}) {
  const seen = new Uint8Array(w * h);
  const boxes = [];
  const stack = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || map[start] < least) continue;
    let n = 0, sum = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    const members = [];
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop();
      const x = i % w, y = (i - x) / w;
      members.push(i);
      n++; sum += map[i]; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const j = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[j] || map[j] < least) continue;
        seen[j] = 1;
        stack.push(j);
      }
    }
    if (n < 40 || sum / n < sure) continue;
    const mx = sx / n, my = sy / n;
    const cxx = sxx / n - mx * mx, cyy = syy / n - my * my, cxy = sxy / n - mx * my;
    // Direction of the line. Almost round blobs count as horizontal.
    const angle = Math.max(cxx, cyy) > 3 * Math.min(cxx, cyy) || Math.abs(cxy) > 0.4 * Math.max(cxx, cyy) ? 0.5 * Math.atan2(2 * cxy, cxx - cyy) : 0;
    const c = Math.cos(angle), s = Math.sin(angle);
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const i of members) {
      const x = (i % w) - mx, y = Math.floor(i / w) - my;
      const a = x * c + y * s, b = y * c - x * s;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    const bw = a1 - a0 + 1, bh = b1 - b0 + 1;
    // The model only marks the core of the line, so the box is enlarged.
    const grow = (bw * bh * 1.6) / (2 * (bw + bh));
    const ma = (a0 + a1) / 2, mb = (b0 + b1) / 2;
    boxes.push({ x: mx + ma * c - mb * s, y: my + ma * s + mb * c, w: bw + 2 * grow, h: bh + 2 * grow, angle });
  }
  return boxes.sort((a, b) => b.w * b.h - a.w * a.h);
}
