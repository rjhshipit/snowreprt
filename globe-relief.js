import {loadGrid} from './terrain-render.js';

// Use the same surveyed elevation grid as the 3D terrain view at close range.
export function createGlobeRelief(resorts, invalidate) {
  const cache = new Map();
  function load(id) {
    const entry = {};
    cache.set(id, entry);
    loadGrid(id).then(grid => {
      const canvas = document.createElement('canvas');
      const n = grid.n;
      canvas.width = canvas.height = n;
      const ctx = canvas.getContext('2d');
      const image = ctx.createImageData(n, n);
      for (let y = 0, i = 0; y < n; y++) {
        for (let x = 0; x < n; x++, i++) {
          const edge = Math.min(x, y, n - 1 - x, n - 1 - y);
          image.data[i * 4] = grid.rgb[i * 3];
          image.data[i * 4 + 1] = grid.rgb[i * 3 + 1];
          image.data[i * 4 + 2] = grid.rgb[i * 3 + 2];
          image.data[i * 4 + 3] = 255 * Math.min(1, edge / 15);
        }
      }
      ctx.putImageData(image, 0, 0);
      Object.assign(entry, {canvas, bounds: grid.bounds});
      invalidate();
    }).catch(() => { entry.retryAfter = Date.now() + 60000; });
  }
  return function draw(ctx, project, radius, w, h, moving) {
    // The packaged grids are 36 km squares, with the resort near their centre.
    const margin = radius * 0.009;
    for (const resort of resorts) {
      const p = project(resort.mapLat, resort.mapLon);
      if (p.z < 0.8 || p.x < -margin || p.x > w + margin || p.y < -margin || p.y > h + margin) continue;
      const entry = cache.get(resort.id);
      if (!entry || entry.retryAfter < Date.now()) {
        if (!moving) load(resort.id);
        continue;
      }
      if (!entry.canvas) continue;
      const [west, south, east, north] = entry.bounds;
      const a = project(north, west), b = project(north, east), c = project(south, west);
      const n = entry.canvas.width;
      ctx.save();
      ctx.transform((b.x-a.x)/n, (b.y-a.y)/n, (c.x-a.x)/n, (c.y-a.y)/n, a.x, a.y);
      ctx.drawImage(entry.canvas, 0, 0);
      ctx.restore();
    }
  };
}
