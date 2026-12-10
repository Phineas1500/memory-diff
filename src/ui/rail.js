import { glyph } from "./icons.js";

const NS = "http://www.w3.org/2000/svg";
let observer;

// Draws one line per column of claims, converging on the node above the decision.
// lanes: [{ color, state }] in claim order; state is open, chosen, passed or pending.
export function drawRail(rail, grid, lanes, state) {
  observer?.disconnect();
  const node = document.createElement("span");
  node.className = `rail-node ${state}`;
  node.append(glyph(state, 18));
  const canvas = document.createElementNS(NS, "svg");
  canvas.setAttribute("aria-hidden", "true");
  rail.replaceChildren(canvas, node);

  const draw = () => {
    const width = rail.clientWidth;
    const height = rail.clientHeight;
    if (!width || !height) return;
    const style = getComputedStyle(grid);
    const tracks = style.gridTemplateColumns.split(" ").map(parseFloat).filter(Number.isFinite);
    const gap = parseFloat(style.columnGap) || 0;
    canvas.setAttribute("viewBox", `0 0 ${width} ${height}`);
    canvas.replaceChildren();
    const middle = width / 2;
    const bend = Math.round(height * 0.45);
    const add = (d, className, color) => {
      const line = document.createElementNS(NS, "path");
      line.setAttribute("d", d);
      line.setAttribute("class", className);
      if (className.includes("chosen")) line.setAttribute("pathLength", "1");
      if (color) line.style.setProperty("--lane", color);
      canvas.append(line);
    };
    let left = 0;
    for (const [column, track] of tracks.entries()) {
      const inColumn = lanes.filter((_, index) => index % tracks.length === column);
      const lane = inColumn.find((entry) => entry.state === "chosen") ?? inColumn[0];
      const x = left + track / 2;
      left += track + gap;
      if (!lane) continue;
      const side = Math.sign(middle - x);
      const turn = Math.min(14, Math.abs(middle - x) / 2, bend);
      add(Math.abs(middle - x) < 1
        ? `M${middle} 0V${bend}`
        : `M${x} 0V${bend - turn}Q${x} ${bend} ${x + side * turn} ${bend}H${middle}`, lane.state, lane.color);
    }
    // The stem carries the merged result down into the decision.
    const settled = state === "published" || state === "match";
    add(`M${middle} ${bend}V${height}`, settled ? "stem chosen" : "stem");
  };

  observer = new ResizeObserver(draw);
  observer.observe(grid);
  draw();
}
