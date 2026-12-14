import { displayName, type Factory, type Station } from "../factory";

type Stroke = Extract<Station, { type: "doodle" }>;
export function sketch(f: Factory, selected?: string) {
  const ink = f.nodes.filter((n): n is Stroke => n.type === "doodle");
  const seed = ink.find((n) => n.id === selected) ?? ink.at(-1);
  if (!seed) return;
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  const strokes: Stroke[] = [];
  function add(n: Stroke) {
    strokes.push(n);
    for (const [x, y] of n.points) {
      left = Math.min(left, n.x + x);
      right = Math.max(right, n.x + x);
      top = Math.min(top, n.y + y);
      bottom = Math.max(bottom, n.y + y);
    }
  }
  add(seed);
  // Include nearby lettering and arrows, even when drawn in separate strokes.
  for (const n of ink.reverse()) {
    if (n === seed || strokes.length >= 64) continue;
    if (
      n.points.some(
        ([x, y]) =>
          x + n.x >= left - 110 &&
          x + n.x <= right + 110 &&
          y + n.y >= top - 110 &&
          y + n.y <= bottom + 110,
      )
    )
      add(n);
  }
  // Use the largest closed stroke for placement. The bounding box also
  // contains the arrow and often a handwritten label well outside the loop.
  const loop = strokes
    .filter((n) => {
      const [x, y] = n.points[0],
        last = n.points[n.points.length - 1];
      return (
        n.points.length >= 6 &&
        Math.hypot(x - last[0], y - last[1]) <
          Math.max(16, Math.hypot(x, y) * 0.65)
      );
    })
    .sort((a, b) => Math.hypot(...b.points[0]) - Math.hypot(...a.points[0]))[0];
  const x = loop?.x ?? (left + right) / 2,
    y = loop?.y ?? (top + bottom) / 2;
  const distance = (n: Station) => Math.hypot(n.x - x, n.y - y);
  const nearest = f.nodes
    .filter(
      (n) => n.type === "agent" || n.type === "channel" || n.type === "text",
    )
    .sort((a, b) => distance(a) - distance(b))
    .slice(0, 6)
    .map((n) => ({
      id: n.id,
      x: n.x,
      y: n.y,
      type: n.type,
      label: "text" in n ? n.text : displayName(n),
    }));
  return { strokes, info: { left, right, top, bottom, x, y, nearest } };
}

export function renderSketch(drawing: NonNullable<ReturnType<typeof sketch>>) {
  const box = drawing.info;
  const nearby = box.nearest.filter(
    (n) =>
      n.x > box.left - 240 &&
      n.x < box.right + 240 &&
      n.y > box.top - 200 &&
      n.y < box.bottom + 200,
  );
  const left = Math.min(box.left, ...nearby.map((n) => n.x - 100)),
    right = Math.max(box.right, ...nearby.map((n) => n.x + 100));
  const top = Math.min(box.top, ...nearby.map((n) => n.y - 38)),
    bottom = Math.max(box.bottom, ...nearby.map((n) => n.y + 38));
  const scale = Math.min(3, 800 / Math.max(right - left, bottom - top, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((right - left) * scale) + 40;
  canvas.height = Math.ceil((bottom - top) * scale) + 40;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#0f4c9c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = "bold 17px monospace";
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffb347";
  ctx.strokeStyle = "#ffb347";
  for (const n of nearby) {
    const x = 20 + (n.x - left) * scale,
      y = 20 + (n.y - top) * scale;
    ctx.strokeRect(x - 90 * scale, y - 21 * scale, 180 * scale, 42 * scale);
    ctx.fillText(n.type + " " + n.label, x, y + 5, 172 * scale);
  }
  ctx.strokeStyle = "white";
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1.5, 2.5 * scale);
  for (const n of drawing.strokes) {
    ctx.beginPath();
    for (const [x, y] of n.points)
      ctx.lineTo(20 + (n.x + x - left) * scale, 20 + (n.y + y - top) * scale);
    ctx.stroke();
  }
  return canvas.toDataURL("image/png");
}
