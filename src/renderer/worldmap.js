// Real world map from Natural Earth data, drawn in Mercator projection.
import { feature } from 'topojson-client';

const RAD = Math.PI / 180;
export const project = (lon, lat) => {
  const f = Math.min(84, Math.max(-84, lat)) * RAD;
  return [lon / 360 + 0.5, 0.5 - Math.log(Math.tan(Math.PI / 4 + f / 2)) / (2 * Math.PI)];
};

/** Countries as paths. Those crossing the date line continue on the right instead of across the whole map. */
function shapes(topology) {
  return feature(topology, topology.objects.countries).features.map((f) => {
    const path = new Path2D();
    const all = [Infinity, Infinity, -Infinity, -Infinity];
    let box = null, widest = 0;
    const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const rings of polygons) {
      rings.forEach((ring, r) => {
        const b = [Infinity, Infinity, -Infinity, -Infinity];
        let before = ring[0][0];
        ring.forEach(([raw, lat], i) => {
          const lon = raw + Math.round((before - raw) / 360) * 360;
          before = lon;
          const [x, y] = project(lon, lat);
          path[i ? 'lineTo' : 'moveTo'](x, y);
          b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
        });
        path.closePath();
        all[0] = Math.min(all[0], b[0]); all[1] = Math.min(all[1], b[1]); all[2] = Math.max(all[2], b[2]); all[3] = Math.max(all[3], b[3]);
        // The map section follows the largest area, otherwise overseas territories would stretch it.
        const size = (b[2] - b[0]) * (b[3] - b[1]);
        if (!r && size > widest) { widest = size; box = b; }
      });
    }
    return { id: f.id ?? f.properties.name, name: f.properties.name, path, box, all };
  });
}

export class WorldMap {
  /** coarse is enough for the world view and draws much faster, fine takes over when zooming in. */
  constructor(coarse, fine) {
    this.far = shapes(coarse);
    this.lands = shapes(fine);
    this.byId = new Map(this.lands.map((l) => [l.id, l]));
    this.probe = new OffscreenCanvas(1, 1).getContext('2d');
  }

  /** Camera { x, y, k }: centre and pixels per world width, fitted to a box. */
  frame(box, w, h, least = 0) {
    const bw = Math.max(box[2] - box[0], least), bh = Math.max(box[3] - box[1], least);
    return { x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, k: Math.min((w * 0.72) / bw, (h * 0.62) / bh) };
  }

  world(w, h) {
    return { x: 0.52, y: 0.42, k: Math.max(w / 0.98, h / 0.62) };
  }

  /** Encloses the main areas of several countries. */
  around(ids) {
    const boxes = ids.map((id) => this.byId.get(id)?.box).filter(Boolean);
    return [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
  }

  /** Which country does a point belong to? */
  at(lon, lat) {
    const [x, y] = project(lon, lat);
    return this.lands.find((l) => this.probe.isPointInPath(l.path, x, y, 'evenodd')) ?? null;
  }

  /** fill(id) returns the colour of a country. */
  draw(g, w, h, cam, fill) {
    const { x, y, k } = cam;
    g.fillStyle = '#06202c';
    g.fillRect(0, 0, w, h);
    const left = x - w / 2 / k, right = x + w / 2 / k, top = y - h / 2 / k, bottom = y + h / 2 / k;
    g.save();
    g.translate(w / 2 - x * k, h / 2 - y * k);
    g.scale(k, k);
    // Grid every 15 degrees
    g.strokeStyle = '#0d3140';
    g.lineWidth = 1 / k;
    g.beginPath();
    for (let lon = -180; lon <= 180; lon += 15) { const [gx] = project(lon, 0); g.moveTo(gx, top); g.lineTo(gx, bottom); }
    for (let lat = -75; lat <= 75; lat += 15) { const [, gy] = project(0, lat); g.moveTo(left, gy); g.lineTo(right, gy); }
    g.stroke();
    g.strokeStyle = '#06202c';
    for (const l of k < 3000 ? this.far : this.lands) {
      if (l.all[2] < left || l.all[0] > right || l.all[3] < top || l.all[1] > bottom) continue;
      g.fillStyle = fill(l.id);
      g.fill(l.path, 'evenodd');
      g.stroke(l.path);
    }
    g.restore();
  }

  /** Screen position of a point in world coordinates */
  screen([px, py], cam, w, h) {
    return { x: w / 2 + (px - cam.x) * cam.k, y: h / 2 + (py - cam.y) * cam.k };
  }
}

/** Camera move: the zoom runs evenly across powers of ten, the position follows to match. */
export function between(a, b, t) {
  const k = a.k * (b.k / a.k) ** t;
  const s = Math.abs(b.k / a.k - 1) < 0.01 ? t : (1 / a.k - 1 / k) / (1 / a.k - 1 / b.k);
  return { x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s, k };
}
