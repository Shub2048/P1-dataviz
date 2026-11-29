const SVG_NS = "http://www.w3.org/2000/svg";
const WIDTH = 900;
const BASE_MARGIN = { top: 40, right: 96, bottom: 12, left: 84 };
const PLOT_H = 340; // line chart height
const AXIS_GAP = 44; // room for the year labels under the line chart
const TIMELINE_TOP = PLOT_H + AXIS_GAP + 12; // first event row, in plot coordinates
const LANE_H = 18; // one lane of events inside a country row
const ROW_PAD = 7; // space above and below the lanes in a row
const RANGE_WIDTH = 10; // stroke of a range event ("thick line")
const POINT_R = 7; // radius of a point event (zero-length line)
const HIT_PAD = 8; // extra px around event marks for hovering
const END_LABEL_GAP = 20;

function svgEl(name, attrs = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** Nice axis from 0 to just above `maxValue`, 4–7 ticks. */
function axisScale(maxValue) {
  if (!(maxValue > 0)) return { max: 100, ticks: [0, 25, 50, 75, 100] };
  const magnitude = 10 ** Math.floor(Math.log10(maxValue));
  let step = magnitude;
  let bestScore = Infinity;
  for (const factor of [0.1, 0.2, 0.25, 0.5, 1, 2]) {
    const candidate = factor * magnitude;
    const count = Math.ceil(maxValue / candidate);
    if (count < 4 || count > 7) continue;
    const score = Math.abs(count - 5);
    if (score < bestScore) [step, bestScore] = [candidate, score];
  }
  const max = Math.ceil((maxValue * 1.02) / step) * step;
  const ticks = [];
  for (let v = 0; v <= max + step * 1e-3; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return { max, ticks };
}

function linePath(values, x, y) {
  let d = "";
  let pen = false;
  values.forEach((v, i) => {
    if (v == null) return void (pen = false);
    d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    pen = true;
  });
  return d;
}

/** Log-scale ticks at 1, 2 and 5 of each power of ten between min and max (fewer if crowded). */
function logScale(min, max) {
  const lo = Math.floor(Math.log10(min));
  const hi = Math.ceil(Math.log10(max));
  let ticks = [];
  for (let p = lo; p <= hi; p++) for (const m of [1, 2, 5]) ticks.push(m * 10 ** p);
  ticks = ticks.filter((t) => t >= min * 0.999 && t <= max * 1.001);
  if (ticks.length > 9) ticks = ticks.filter((t) => String(t)[0] !== "2");
  return { lo: Math.log10(min), hi: Math.log10(max), ticks };
}

/** A small country marker (circle / square / triangle) centred on (x, y). */
function markerEl(shape, cx, cy, s) {
  if (shape === "square") return svgEl("rect", { x: cx - s * 0.85, y: cy - s * 0.85, width: s * 1.7, height: s * 1.7 });
  if (shape === "triangle") return svgEl("polygon", { points: `${cx},${cy - s * 1.1} ${cx + s * 1.05},${cy + s * 0.75} ${cx - s * 1.05},${cy + s * 0.75}` });
  return svgEl("circle", { cx, cy, r: s });
}

function spreadLabels(items, gap, minY, maxY) {
  items.sort((a, b) => a.y - b.y);
  for (let i = 1; i < items.length; i++) items[i].y = Math.max(items[i].y, items[i - 1].y + gap);
  const overflow = items.length ? items[items.length - 1].y - maxY : 0;
  if (overflow > 0) for (const item of items) item.y -= overflow;
  for (const item of items) item.y = Math.max(minY, item.y);
  return items;
}

/** Play-through: at 1× the line crosses the whole data range in this long; speed cycles 1× → 2× → 0.5×. */
const PLAY_DURATION_MS = 20000;
const SPEEDS = [1, 2, 0.5];
let playSpeed = 1; // shared by every timeline, so the chosen speed survives switching charts
const PLAY_ICON = '<svg viewBox="0 0 16 16" width="7" height="7" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 16 16" width="7" height="7" aria-hidden="true"><rect x="3.5" y="2.5" width="3" height="11" rx="0.8" fill="currentColor"/><rect x="9.5" y="2.5" width="3" height="11" rx="0.8" fill="currentColor"/></svg>';

export const yearsLabel =(event) => event.label ?? (event.start === event.end ? String(event.start) : `${event.start}–${event.end}`);

/** Put overlapping events of one row on separate lanes (first free lane, in start order). */
function assignLanes(rowEvents) {
  const laneEnds = [];
  for (const event of [...rowEvents].sort((a, b) => a.start - b.start || b.end - a.end)) {
    let lane = laneEnds.findIndex((end) => end < event.start);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = event.end;
    event._lane = lane;
  }
  return Math.max(1, laneEnds.length);
}
export const isActive = (event, year) => event.start <= year && year <= event.end;

/**
 * Line chart with an event timeline underneath, sharing one x axis.
 *
 * series: [{ key, group, label, color, values, dashed?, opacity?, endLabel? }]
 *   Only the first visible series of each `group` draws its endLabel.
 * rows:   [{ key, label }]  one timeline row per entry (events match on `event.row`).
 * events: [{ row, title, start, end, description?, color }]  start === end draws a point.
 *
 * A dotted "selected year" line is always visible. Click or drag anywhere on the
 * chart or timeline to move it (arrow keys when focused); onYearChange(year) fires.
 * Hovering shows a tooltip: every visible value over the chart, event details over a mark.
 *
 * Options: annotations ([{ series, year, lines, dx?, dy? }]: a note pinned to one point of a line),
 * marginRight (room for end labels), maxEndLabels (skip end labels when more
 * lines than this are visible, so they don't pile up; the legend and tooltip still name them).
 *
 * Dot mode (opts.points instead of series): a scatterplot over time, linear y axis from 0
 * (opts.logScale: true for a log axis).
 *   points: [{ key, index, value, color, shape, label, sub, r?, note?, dashed? }]  key = what setVisible toggles
 *   (r = bubble radius in px for bubble charts; note = an extra tooltip line)
 *   (e.g. the country); index = position in `years`. Dots in the selected year are drawn strong,
 *   the rest light. Hovering a dot shows its label, year and value, and traces every dot with the
 *   same `trace` id (e.g. that crop in that country) across the years. opts.onPointClick(point)
 *   fires when a dot is clicked (the year line stays put).
 */
export function mountTimelineChart(root, opts) {
  let { events } = opts;
  const { years, series = [], rows, yTitle, formatValue, ariaLabel, initialYear, onYearChange } = opts;
  const points = opts.points ?? [];
  const pointMode = points.length > 0;
  const MARGIN = { ...BASE_MARGIN, right: opts.marginRight ?? BASE_MARGIN.right };
  const maxEndLabels = opts.maxEndLabels ?? Infinity;
  // No series = timeline only (the chart above is drawn by someone else, e.g. a bar chart):
  // no line plot, the year labels sit under the rows, and the dotted line spans only the rows.
  const timelineOnly = !series.length && !pointMode;
  const plotH = timelineOnly ? 0 : PLOT_H;
  const timelineTop = timelineOnly ? 0 : TIMELINE_TOP;
  const YEAR_AXIS_H = timelineOnly ? 34 : 0;
  const plotW = WIDTH - MARGIN.left - MARGIN.right;
  const first = years[0];
  const last = years.at(-1);
  const xYear = (year) => ((year - first) / (last - first)) * plotW;
  const x = (i) => xYear(years[i]);
  const clampIndex = (i) => Math.min(years.length - 1, Math.max(0, i));
  const indexAt = (px) => clampIndex(Math.round((px / plotW) * (years.length - 1)));
  // The dotted line can only sit on years that have data (opts.yearRange = [from, to]).
  const [rangeFrom, rangeTo] = opts.yearRange ?? [first, last];
  const minSel = Math.max(0, years.indexOf(rangeFrom));
  const maxSel = years.indexOf(rangeTo) === -1 ? years.length - 1 : years.indexOf(rangeTo);
  const clampSelected = (i) => Math.min(maxSel, Math.max(minSel, i));
  // Rows grow to fit however many lanes their overlapping events need.
  events = events.filter((event) => rows.some((row) => row.key === event.row));
  const rowHeights = rows.map((row) => assignLanes(events.filter((e) => e.row === row.key)) * LANE_H + 2 * ROW_PAD);
  const rowTops = rowHeights.reduce((tops, h) => [...tops, tops.at(-1) + h], [timelineTop]);
  const rowTop = (r) => rowTops[r];
  const rowIndexOf = (key) => rows.findIndex((row) => row.key === key);
  const eventY = (event) => rowTop(rowIndexOf(event.row)) + ROW_PAD + event._lane * LANE_H + LANE_H / 2;
  const clampYear = (year) => Math.min(last, Math.max(first, year));
  const timelineBottom = rowTop(rows.length);
  const height = MARGIN.top + timelineBottom + YEAR_AXIS_H + MARGIN.bottom;

  const svg = svgEl("svg", { viewBox: `0 0 ${WIDTH} ${height}`, role: "img", "aria-label": ariaLabel, tabindex: 0 });
  const plot = svgEl("g", { transform: `translate(${MARGIN.left},${MARGIN.top})` });
  svg.appendChild(plot);

  if (!timelineOnly) {
    const yMid = MARGIN.top + plotH / 2;
    const yAxisTitle = svgEl("text", { class: "axis-title", x: 18, y: yMid, transform: `rotate(-90, 18, ${yMid})`, "text-anchor": "middle" });
    yAxisTitle.textContent = yTitle;
    svg.appendChild(yAxisTitle);
  }

  const tip = el("div", "line-tip");
  tip.hidden = true;
  root.append(svg, tip);

  // Layers, bottom to top.
  const chrome = svgEl("g");
  const timeline = svgEl("g", { class: "timeline" });
  const lines = svgEl("g");
  const labels = svgEl("g");
  const hover = svgEl("g", { visibility: "hidden" });
  const hoverLine = svgEl("line", { class: "hover-line", y1: 0, y2: timelineBottom });
  hover.appendChild(hoverLine);
  const dots = svgEl("g");
  hover.appendChild(dots);
  const selected = svgEl("g", { class: "selected-year" });
  const capture = svgEl("rect", {
    class: "capture",
    x: -10,
    y: -MARGIN.top,
    width: plotW + 20,
    height: timelineBottom + MARGIN.top,
    fill: "transparent",
  });
  const searchLayer = svgEl("g", { class: "search-traces" }); // dot mode: trend lines of searched crops
  // Dot mode, search on: washes out every dot that isn't the searched crop.
  const overlay = svgEl("rect", { class: "search-overlay", x: -6, y: -6, width: plotW + 12, height: plotH + 12 });
  plot.append(chrome, timeline, searchLayer, lines, labels, hover, selected, capture);

  let visible = new Set(pointMode ? points.map((p) => p.key) : series.map((s) => s.key));
  // Dot mode: a linear y scale from 0, fixed over every dot, so dots don't jump when a country is hidden.
  // (opts.logScale: true switches to a log scale instead.)
  const pointMax = pointMode ? Math.max(...points.map((p) => p.value)) : 0;
  const pointScale = !pointMode ? null : opts.logScale ? logScale(Math.min(...points.map((p) => p.value)), pointMax) : axisScale(pointMax);
  const yLog = opts.logScale
    ? (v) => plotH - ((Math.log10(v) - pointScale.lo) / (pointScale.hi - pointScale.lo)) * plotH
    : (v) => plotH - (v / pointScale.max) * plotH;
  let pointNodes = []; // [{ point, node }] for the visible dots
  let matchTraces = null; // search: Set of trace ids to pick out, or null
  let y = () => 0;
  let selectedIndex = clampSelected(years.indexOf(initialYear ?? last));
  let hoverState = null; // { index } | { event, row }
  let dragging = false;

  const shown = () => series.filter((s) => visible.has(s.key));

  // ----- static: x axis labels + timeline rows + events -----

  function drawTimeline() {
    const decadeTicks = years.map((year, i) => [year, i]).filter(([year, i]) => year % 10 === 0 || i === 0);
    const axisLabels = decadeTicks.map(([year, i]) => {
      const label = svgEl("text", { class: "tick", x: x(i), y: timelineOnly ? rowTops.at(-1) + 24 : PLOT_H + 28, "text-anchor": "middle" });
      label.textContent = String(year);
      return label;
    });

    const rowNodes = rows.flatMap((row, r) => {
      const top = rowTop(r);
      const h = rowHeights[r];
      const band = svgEl("rect", { class: "row-band", x: 0, y: top + 3, width: plotW, height: h - 6, rx: 4 });
      const label = svgEl("text", { class: "row-label", x: -12, y: top + h / 2, "text-anchor": "end", "dominant-baseline": "middle" });
      label.textContent = row.label;
      const guides = decadeTicks.map(([, i]) => svgEl("line", { class: "row-guide", x1: x(i), x2: x(i), y1: top + 3, y2: top + h - 3 }));
      label.dataset.row = row.key;
      band.dataset.row = row.key;
      // "Hidden" icon (eye with a slash), shown by setMutedRows when the country's line is off.
      const icon = svgEl("g", { class: "row-hidden-icon", visibility: "hidden", "data-for": row.key, "aria-hidden": "true" });
      icon.append(
        svgEl("path", { d: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" }),
        svgEl("circle", { cx: 12, cy: 12, r: 3 }),
        svgEl("line", { x1: 3, y1: 3, x2: 21, y2: 21 }),
      );
      return [band, ...guides, label, icon];
    });

    const marks = events.map((event) => {
      const cy = eventY(event);
      const x1 = xYear(clampYear(event.start));
      const x2 = xYear(clampYear(event.end));
      const node =
        event.start === event.end
          ? svgEl("circle", { cx: x1, cy, r: POINT_R, fill: event.color })
          : svgEl("line", { x1, x2, y1: cy, y2: cy, stroke: event.color, "stroke-width": RANGE_WIDTH, "stroke-linecap": "round" });
      node.classList.add("event-mark");
      node.dataset.row = event.row;
      event._node = node;
      return node;
    });

    // Years outside the data range (the line can't go there): a light shade with a "No data" note.
    const zones = [];
    const halfStep = plotW / (years.length - 1) / 2;
    for (const [from, to] of [
      [0, minSel > 0 ? x(minSel) - halfStep : 0],
      [maxSel < years.length - 1 ? x(maxSel) + halfStep : plotW, plotW],
    ]) {
      if (to - from < 1) continue;
      zones.push(svgEl("rect", { class: "no-data-zone", x: from, y: -8, width: to - from, height: rowTops.at(-1) + 8 }));
      if (to - from < 14) continue; // too thin for the vertical label (it would hit end labels)
      // Vertical, inside the zone (it is only a couple of years wide).
      const cx = (from + to) / 2;
      const cy = (rowTops.at(-1) - 8) / 2;
      const note = svgEl("text", { class: "no-data-label", x: cx, y: cy, "text-anchor": "middle", "dominant-baseline": "central", transform: `rotate(-90, ${cx}, ${cy})` });
      note.textContent = "No data";
      zones.push(note);
    }

    timeline.replaceChildren(...axisLabels, ...rowNodes, ...zones, ...marks);
  }

  // ----- data-dependent: y axis, lines, end labels -----

  function renderPoints() {
    y = yLog;
    chrome.replaceChildren();
    for (const tick of pointScale.ticks) {
      const yy = y(tick);
      chrome.appendChild(svgEl("line", { class: "grid", x1: 0, x2: plotW, y1: yy, y2: yy }));
      const label = svgEl("text", { class: "tick", x: -10, y: yy + 5, "text-anchor": "end" });
      label.textContent = formatValue(tick, { axis: true });
      chrome.appendChild(label);
    }
    chrome.appendChild(svgEl("line", { class: "axis", x1: 0, x2: plotW, y1: plotH, y2: plotH }));
    pointNodes = points
      .filter((p) => visible.has(p.key))
      .sort((a, b) => (b.r ?? 0) - (a.r ?? 0)) // bubbles: big ones first, so small ones stay on top
      .map((point) => {
        const node = markerEl(point.shape, x(point.index), y(point.value), point.r ?? 2.6);
        node.setAttribute("class", `time-dot${point.r ? " is-bubble" : ""}${point.dashed ? " is-dashed" : ""}`);
        node.setAttribute("fill", point.color);
        node.setAttribute("stroke", point.color);
        return { point, node };
      });
    lines.replaceChildren(...pointNodes.map((d) => d.node));
    labels.replaceChildren();
    applyMatches();
    drawSelected();
    if (hoverState) showHover(hoverState);
  }

  /** Search: pick out the matching dots, join each match's dots into a trend line, fade the rest. */
  function applyMatches() {
    plot.classList.toggle("is-searching", Boolean(matchTraces));
    const byTrace = new Map();
    for (const d of pointNodes) {
      const hit = Boolean(matchTraces?.has(d.point.trace));
      d.node.classList.toggle("is-match", hit);
      if (hit) {
        if (!byTrace.has(d.point.trace)) byTrace.set(d.point.trace, []);
        byTrace.get(d.point.trace).push(d);
      }
    }
    searchLayer.replaceChildren(
      ...[...byTrace.values()].map((list) => {
        list.sort((a, b) => a.point.index - b.point.index);
        // Break the line where the crop drops out of the top 20 for a year or more.
        let d = "";
        list.forEach((p, i) => {
          const joined = i > 0 && p.point.index - list[i - 1].point.index === 1;
          d += `${joined ? "L" : "M"}${x(p.point.index).toFixed(1)},${y(p.point.value).toFixed(1)}`;
        });
        return svgEl("path", { class: "search-trace", d, stroke: list[0].point.color });
      }),
    );
    raiseMatches();
  }

  /** Search on: a pale overlay over every other dot, then the trend lines and matching dots on top. */
  function raiseMatches() {
    if (!matchTraces) {
      overlay.remove();
      plot.insertBefore(searchLayer, lines);
      return;
    }
    lines.append(overlay, searchLayer);
    for (const d of pointNodes) if (d.node.classList.contains("is-match")) lines.appendChild(d.node);
  }

  function render() {
    if (timelineOnly) {
      drawSelected();
      return;
    }
    if (pointMode) return renderPoints();
    const active = shown();
    const max = Math.max(0, ...active.flatMap((s) => s.values.filter((v) => v != null)));
    const scale = axisScale(max);
    y = (v) => plotH - (v / scale.max) * plotH;

    chrome.replaceChildren();
    for (const tick of scale.ticks) {
      const yy = y(tick);
      chrome.appendChild(svgEl("line", { class: "grid", x1: 0, x2: plotW, y1: yy, y2: yy }));
      const label = svgEl("text", { class: "tick", x: -10, y: yy + 5, "text-anchor": "end" });
      label.textContent = formatValue(tick, { axis: true });
      chrome.appendChild(label);
    }
    chrome.appendChild(svgEl("line", { class: "axis", x1: 0, x2: plotW, y1: plotH, y2: plotH }));

    lines.replaceChildren(
      ...active.map((s) =>
        svgEl("path", {
          class: "series-line",
          d: linePath(s.values, x, y),
          stroke: s.color,
          "stroke-opacity": s.opacity ?? 1,
          "stroke-dasharray": s.dashed ? "7 5" : "none",
        }),
      ),
    );

    const labelled = new Set();
    const ends = [];
    for (const s of active) {
      if (!s.endLabel || labelled.has(s.group)) continue;
      labelled.add(s.group);
      const lastIndex = s.values.findLastIndex((v) => v != null);
      if (lastIndex >= 0) ends.push({ text: s.endLabel, x: x(lastIndex) + 10, y: y(s.values[lastIndex]) });
    }
    if (ends.length > maxEndLabels) ends.length = 0;
    labels.replaceChildren(
      ...spreadLabels(ends, END_LABEL_GAP, 8, plotH).map((item) => {
        const text = svgEl("text", { class: "end-label", x: item.x, y: item.y, "dominant-baseline": "middle" });
        text.textContent = item.text;
        return text;
      }),
    );
    // Notes pinned to a point on a line (opts.annotations: [{ series, year, lines: [...], dx?, dy? }]):
    // a ring on the point, a short leader and one or two lines of text. Hidden with their series.
    for (const note of opts.annotations ?? []) {
      const s = active.find((t) => t.key === note.series);
      const i = years.indexOf(note.year);
      const v = s?.values[i];
      if (v == null) continue;
      const px = x(i);
      const py = y(v);
      const tx = px + (note.dx ?? -16);
      const ty = py + (note.dy ?? -46);
      const g = svgEl("g", { class: "chart-note" });
      // Leader from the ring to the nearest edge of the text block (above or below the point).
      const below = ty > py;
      const textTop = ty - (note.lines.length - 1) * 16 - 12;
      g.append(
        svgEl("circle", { class: "chart-note-ring", cx: px, cy: py, r: 6, stroke: s.color }),
        svgEl("line", { class: "chart-note-leader", x1: px, y1: below ? py + 6 : py - 6, x2: tx, y2: below ? textTop - 2 : ty + 6 }),
      );
      note.lines.forEach((line, k) => {
        const t = svgEl("text", { class: `chart-note-text${k === 0 ? " is-head" : ""}`, x: tx, y: ty - (note.lines.length - 1 - k) * 16, "text-anchor": "end" });
        t.textContent = line;
        g.append(t);
      });
      labels.append(g);
    }

    drawSelected();
    if (hoverState) showHover(hoverState);
  }

  // ----- selected year (dotted line, always visible) -----

  function drawSelected() {
    const px = x(selectedIndex);
    const year = years[selectedIndex];
    const handleW = 52;
    const handle = svgEl("rect", { class: "selected-handle", x: px - handleW / 2, y: -MARGIN.top + 6, width: handleW, height: 24, rx: 12 });
    const handleText = svgEl("text", { class: "selected-handle-text", x: px, y: -MARGIN.top + 18, "text-anchor": "middle", "dominant-baseline": "central" });
    handleText.textContent = String(year);
    selected.replaceChildren(svgEl("line", { class: "selected-line", x1: px, x2: px, y1: -MARGIN.top + 30, y2: timelineBottom }), handle, handleText);
    for (const event of events) event._node?.classList.toggle("is-active", isActive(event, year));
    // Dot mode: the selected year's dots are drawn strong and on top.
    if (pointMode) {
      for (const { point, node } of pointNodes) {
        const current = point.index === selectedIndex;
        if (current !== node.classList.contains("is-current")) {
          node.classList.toggle("is-current", current);
          if (current) lines.appendChild(node);
        }
      }
      if (matchTraces) raiseMatches(); // keep the overlay over the newly raised year
    }
  }

  function setSelected(index) {
    index = clampSelected(index);
    if (index === selectedIndex) return;
    selectedIndex = index;
    drawSelected();
    onYearChange?.(years[index]);
  }

  // ----- hover tooltip -----

  function positionTip(px, topPx) {
    const pad = 14;
    const rootRect = root.getBoundingClientRect();
    const scale = rootRect.width / WIDTH;
    const cursorX = (MARGIN.left + px) * scale;
    const tipRect = tip.getBoundingClientRect();
    const fitsRight = cursorX + pad + tipRect.width + pad <= rootRect.width;
    tip.style.left = `${Math.max(pad, fitsRight ? cursorX + pad : cursorX - pad - tipRect.width)}px`;
    tip.style.top = `${typeof topPx === "function" ? topPx(scale, tipRect) : topPx * scale}px`;
  }

  function valuesTip(index) {
    const px = x(index);
    dots.replaceChildren();
    const rowsBox = el("div", "line-tip-rows");
    tip.replaceChildren(el("div", "line-tip-year", String(years[index])), rowsBox);
    let any = false;
    for (const s of shown()) {
      const v = s.values[index];
      if (v == null) continue;
      any = true;
      dots.appendChild(svgEl("circle", { class: "hover-dot", cx: px, cy: y(v), r: 4.5, fill: s.color, "fill-opacity": s.opacity ?? 1 }));
      const row = el("div", "line-tip-row");
      const key = el("span", "line-key");
      key.style.borderTopColor = s.color;
      key.style.borderTopStyle = s.dashed ? "dashed" : "solid";
      key.style.opacity = s.opacity ?? 1;
      row.append(key, el("strong", "line-tip-value", formatValue(v)), el("span", "line-tip-label", s.label));
      rowsBox.append(row);
    }
    if (!any) rowsBox.append(el("div", "line-tip-label", "No series selected"));
    // Many lines (e.g. 20 crops): lay the rows out in two compact columns so the popup stays short.
    tip.classList.toggle("is-dense", tip.querySelectorAll(".line-tip-row").length > 8);
    tip.hidden = false;
    positionTip(px, MARGIN.top);
  }

  function eventTip(event, r) {
    dots.replaceChildren();
    tip.replaceChildren(
      el("div", "line-tip-year", `${rows[r].label} · ${yearsLabel(event)}`),
      el("div", "event-tip-title", event.title),
    );
    const summary = event.description ?? event.happened;
    if (summary) tip.append(el("div", "event-tip-text", summary));
    tip.hidden = false;
    const anchor = xYear(clampYear(event.start));
    positionTip(anchor, (scale, tipRect) => (MARGIN.top + eventY(event) - LANE_H) * scale - tipRect.height);
  }

  /** Dot mode: one dot's label, year and value; its whole trace (same crop and country) is picked out. */
  // Hovering a dot: the same pale overlay as a search, with the hovered crop's dots raised above it
  // (and a searched crop's, if any). Moving off puts the hovered dots back underneath.
  let hoverRaised = [];
  function raiseHover(traceNodes) {
    if (matchTraces) raiseMatches();
    else lines.append(overlay);
    for (const d of traceNodes) lines.appendChild(d.node);
    hoverRaised = traceNodes;
  }
  function dropHover() {
    if (overlay.parentNode === lines) {
      for (const d of hoverRaised) if (!d.node.classList.contains("is-match")) lines.insertBefore(d.node, overlay);
    }
    hoverRaised = [];
    if (!matchTraces) overlay.remove();
  }

  function pointTip(point) {
    dots.replaceChildren();
    const trace = pointNodes.filter((d) => d.point.trace === point.trace).sort((a, b) => a.point.index - b.point.index);
    if (trace.length > 1) {
      dots.appendChild(
        svgEl("path", {
          class: "time-dot-trace",
          d: trace.map((d, i) => `${i ? "L" : "M"}${x(d.point.index).toFixed(1)},${y(d.point.value).toFixed(1)}`).join(""),
          stroke: point.color,
        }),
      );
    }
    const ring = markerEl(point.shape, x(point.index), y(point.value), Math.max(5, (point.r ?? 0) + 2));
    ring.setAttribute("class", "time-dot-hover");
    ring.setAttribute("fill", point.color);
    dots.appendChild(ring);
    plot.classList.add("is-tracing");
    raiseHover(trace);
    tip.replaceChildren();
    // Events that mention this crop: those covering this year, or else the most recent earlier one.
    const year = years[point.index];
    const related = point.events ?? [];
    let shownEvents = related.filter((e) => isActive(e, year));
    let earlier = false;
    if (!shownEvents.length) {
      const before = related.filter((e) => e.end < year).sort((a, b) => b.end - a.end || b.start - a.start);
      if (before.length) [shownEvents, earlier] = [[before[0]], true];
    }
    if (shownEvents.length) {
      const box = el("div", "tip-events");
      for (const e of shownEvents.slice(0, 2)) {
        const row = el("div", "tip-event");
        row.append(el("span", "tip-event-when", `${earlier ? "Earlier · " : ""}${yearsLabel(e)}`), el("span", "tip-event-title", e.title));
        box.append(row);
      }
      if (shownEvents.length > 2) box.append(el("div", "tip-event-more", `+${shownEvents.length - 2} more in the panel`));
      tip.append(box);
    }
    tip.append(
      el("div", "line-tip-year", `${point.sub} · ${year}`),
      el("div", "event-tip-title", point.label),
      el("div", "line-tip-value", formatValue(point.value)),
    );
    if (point.note) tip.append(el("div", "line-tip-label", point.note)); // e.g. the export value of a bubble
    tip.hidden = false;
    positionTip(x(point.index), (scale, tipRect) => Math.max(0, (MARGIN.top + y(point.value) - 14) * scale - tipRect.height));
  }

  /** Nearest visible dot within reach of plot point p, or null. */
  function pointAt(p) {
    // Inside a bubble counts as a hit; the closest centre wins (so a small bubble on a big one is reachable).
    // While a crop is searched or picked, its dots win over others in reach (on a linear scale small
    // crops can sit on top of each other).
    const nearest = (list) => {
      let best = null;
      let bestD = Infinity;
      for (const d of list) {
        const dx = x(d.point.index) - p.x;
        const dy = y(d.point.value) - p.y;
        const dist = dx * dx + dy * dy;
        const reach = Math.max(9, d.point.r ?? 0);
        if (dist <= reach * reach && dist < bestD) [best, bestD] = [d.point, dist];
      }
      return best;
    };
    if (matchTraces) {
      const hit = nearest(pointNodes.filter((d) => matchTraces.has(d.point.trace)));
      if (hit) return hit;
    }
    return nearest(pointNodes);
  }

  function showHover(state) {
    hoverState = state;
    plot.classList.remove("is-tracing");
    if (pointMode) dropHover();
    if (state.point) {
      hover.setAttribute("visibility", "visible");
      hoverLine.setAttribute("visibility", "hidden");
      pointTip(state.point);
      return;
    }
    if (state.event) {
      hover.setAttribute("visibility", "visible");
      hoverLine.setAttribute("visibility", "hidden");
      eventTip(state.event, state.row);
      return;
    }
    const px = x(state.index);
    hoverLine.setAttribute("x1", px);
    hoverLine.setAttribute("x2", px);
    hoverLine.setAttribute("visibility", state.index === selectedIndex ? "hidden" : "visible");
    hover.setAttribute("visibility", "visible");
    if (state.noTip || timelineOnly || pointMode) {
      dots.replaceChildren();
      tip.hidden = true;
    } else valuesTip(state.index);
  }

  function hideHover() {
    hoverState = null;
    plot.classList.remove("is-tracing");
    if (pointMode) dropHover();
    hover.setAttribute("visibility", "hidden");
    tip.hidden = true;
  }

  // ----- pointer: hit-testing in plot coordinates -----

  function toPlot(event) {
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(plot.getScreenCTM().inverse());
  }

  function eventAt(p) {
    const r = rowTops.findIndex((top, i) => i < rows.length && p.y >= top && p.y < rowTops[i + 1]);
    if (r < 0) return null;
    let best = null;
    for (const event of events) {
      if (event.row !== rows[r].key) continue;
      const dy = Math.abs(p.y - eventY(event));
      if (dy > LANE_H / 2) continue; // stay within this event's lane
      const reach = (event.start === event.end ? POINT_R : RANGE_WIDTH / 2) + HIT_PAD;
      const dx = Math.max(xYear(clampYear(event.start)) - p.x, 0, p.x - xYear(clampYear(event.end)));
      if (dx <= reach && (!best || dx < best.dx)) best = { event, row: r, dx };
    }
    return best;
  }

  function onMove(event) {
    const p = toPlot(event);
    const index = indexAt(p.x);
    if (dragging) {
      setSelected(index);
      capture.style.cursor = "ew-resize";
      showHover({ index });
      return;
    }
    const hit = eventAt(p);
    const dot = pointMode && !hit && p.y <= plotH + 6 ? pointAt(p) : null;
    const nearLine = Math.abs(p.x - x(selectedIndex)) <= 8;
    capture.style.cursor = hit || dot ? "pointer" : nearLine ? "ew-resize" : "crosshair";
    if (hit) showHover(hit);
    else if (dot) showHover({ point: dot });
    else showHover({ index, noTip: timelineOnly || p.y > PLOT_H + AXIS_GAP / 2 });
  }

  capture.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const p = toPlot(event);
    const hit = eventAt(p);
    // Dot mode: clicking a dot hands it to opts.onPointClick (e.g. pick that crop) instead of moving the year.
    if (pointMode && !hit && p.y <= plotH + 6 && opts.onPointClick) {
      const dot = pointAt(p);
      if (dot) {
        opts.onPointClick(dot);
        return;
      }
    }
    let index = indexAt(p.x);
    // Clicking an event outside its span (e.g. on a round cap) jumps to its start.
    if (hit && !isActive(hit.event, years[index])) index = years.indexOf(hit.event.start);
    dragging = true;
    capture.setPointerCapture(event.pointerId);
    setSelected(index);
    showHover({ index });
  });
  capture.addEventListener("pointermove", onMove);
  const endDrag = () => (dragging = false);
  capture.addEventListener("pointerup", endDrag);
  capture.addEventListener("pointercancel", endDrag);
  capture.addEventListener("pointerleave", () => {
    if (!dragging) hideHover();
  });

  // Keyboard: arrows move the selected year (Shift = 10 years), Home/End jump.
  svg.addEventListener("focus", () => showHover({ index: selectedIndex }));
  svg.addEventListener("blur", hideHover);
  svg.addEventListener("keydown", (event) => {
    const moves = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity };
    if (!(event.key in moves)) return;
    event.preventDefault();
    stopPlay(); // taking control by keyboard pauses playback
    const step = moves[event.key] * (event.shiftKey ? 10 : 1);
    setSelected(Number.isFinite(step) ? selectedIndex + step : step < 0 ? minSel : maxSel);
    showHover({ index: selectedIndex });
  });

  // ----- play button + speed toggle (below the timeline, under the row labels) -----
  // Play moves the dotted line one year at a time from the current year (or the start, if it is at
  // the end) to the last year with data. At 1× the whole range takes PLAY_DURATION_MS.
  const controls = el("div", "timeline-play");
  const playBtn = el("button", "play-btn");
  playBtn.type = "button";
  const speedBtn = el("button", "speed-btn");
  speedBtn.type = "button";
  controls.append(playBtn, speedBtn);
  controls.style.width = `${(MARGIN.left / WIDTH) * 100}%`; // the left margin column, under the row labels
  root.appendChild(controls);

  let playing = false;
  let raf = 0;
  let lastTick = 0;
  let carry = 0;
  const stepMs = () => PLAY_DURATION_MS / Math.max(1, maxSel - minSel) / playSpeed;

  function paintControls() {
    playBtn.innerHTML = playing ? PAUSE_ICON : PLAY_ICON;
    playBtn.setAttribute("aria-label", playing ? "Pause the timeline" : "Play the timeline");
    playBtn.title = playing ? "Pause" : "Play through the years";
    playBtn.classList.toggle("is-playing", playing);
    speedBtn.textContent = `${playSpeed}×`;
    speedBtn.setAttribute("aria-label", `Playback speed ${playSpeed}×. Click to change.`);
    speedBtn.title = "Change speed: 1× → 2× → 0.5×";
  }

  function tick(now) {
    if (!playing) return;
    carry += now - lastTick;
    lastTick = now;
    while (carry >= stepMs()) {
      carry -= stepMs();
      if (selectedIndex >= maxSel) return stopPlay();
      setSelected(selectedIndex + 1);
      if (selectedIndex >= maxSel) return stopPlay();
    }
    raf = requestAnimationFrame(tick);
  }

  function startPlay() {
    if (selectedIndex >= maxSel) setSelected(minSel);
    playing = true;
    carry = 0;
    lastTick = performance.now();
    hideHover();
    paintControls();
    raf = requestAnimationFrame(tick);
  }

  function stopPlay() {
    if (!playing) return;
    playing = false;
    cancelAnimationFrame(raf);
    paintControls();
  }

  playBtn.addEventListener("click", () => (playing ? stopPlay() : startPlay()));
  speedBtn.addEventListener("click", () => {
    playSpeed = SPEEDS[(SPEEDS.indexOf(playSpeed) + 1) % SPEEDS.length];
    paintControls();
  });
  // Grabbing the line pauses playback.
  capture.addEventListener("pointerdown", stopPlay);
  paintControls();

  drawTimeline();
  render();

  return {
    setVisible(keys) {
      visible = new Set(keys);
      render();
    },
    /** Dot mode: pick out these traces (e.g. one crop in every country); null clears the search. */
    setMatches(traces) {
      matchTraces = traces ? new Set(traces) : null;
      if (pointMode) {
        applyMatches();
        drawSelected();
      }
    },
    get year() {
      return years[selectedIndex];
    },
    /** Grey out the timeline rows whose keys are given and mark each with a "hidden" icon. */
    setMutedRows(keys) {
      const muted = new Set(keys);
      for (const node of timeline.querySelectorAll("[data-row]")) node.classList.toggle("is-muted", muted.has(node.dataset.row));
      for (const icon of timeline.querySelectorAll(".row-hidden-icon")) {
        const label = timeline.querySelector(`.row-label[data-row="${CSS.escape(icon.dataset.for)}"]`);
        const show = muted.has(icon.dataset.for);
        icon.setAttribute("visibility", show ? "visible" : "hidden");
        if (show) {
          const left = -12 - label.getComputedTextLength() - 6 - 16; // icon sits just left of the label
          icon.setAttribute("transform", `translate(${left},${Number(label.getAttribute("y")) - 8}) scale(${16 / 24})`);
        }
      }
    },
    /** Emphasise one timeline row (the country shown in the panel). */
    setFocusRow(key) {
      for (const node of timeline.querySelectorAll("[data-row]")) node.classList.toggle("is-focus", node.dataset.row === key);
      svg.classList.toggle("has-focus-row", key != null);
    },
    destroy() {
      stopPlay();
      root.replaceChildren();
    },
  };
}
