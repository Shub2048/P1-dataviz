import { cropColor } from "./colors.js";

/**
 * "Top crops": one stacked bar per country, its top 10 or top 20 crops for a year,
 * by harvested area or production. The biggest crop sits at the bottom of each bar.
 * Under each bar: the country name with the share of the country's total that its top N make up
 * (from data/crop-shares.json). Sized to sit above the event timeline (same 900px viewBox width).
 */
const SVG_NS = "http://www.w3.org/2000/svg";
const WIDTH = 900;
const HEIGHT = 420;
// Left/right match the timeline below (timeline-chart.js BASE_MARGIN) so the bars span exactly its width.
const MARGIN = { top: 16, right: 96, bottom: 40, left: 84 };
const BAR_GAP = 40;
const MIN_LABEL_HEIGHT = 24;
const MIN_LABEL_WIDTH = 48;
const LABEL_FONT_PX = 15;

function svgEl(name, attrs = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

function niceStep(maxValue) {
  const magnitude = 10 ** Math.floor(Math.log10(maxValue));
  let best = 2 * magnitude;
  let bestScore = Infinity;
  for (const factor of [0.1, 0.2, 0.25, 0.5, 1, 2]) {
    const step = factor * magnitude;
    const count = Math.ceil(maxValue / step);
    if (count < 4 || count > 7) continue;
    const score = Math.abs(count - 5);
    if (score < bestScore) [best, bestScore] = [step, score];
  }
  return best;
}

function axisScale(maxValue) {
  if (!(maxValue > 0)) return { max: 1, ticks: [0, 1] };
  const step = niceStep(maxValue);
  const max = Math.max(step, Math.ceil((maxValue * 1.04) / step) * step);
  const ticks = [];
  for (let value = 0; value <= max + step * 0.001; value += step) ticks.push(Math.round(value * 1000) / 1000);
  return { max, ticks };
}

const trimNumber = (value) => value.toFixed(1).replace(/\.0$/, "");
export function formatTick(value) {
  const absolute = Math.abs(value);
  if (absolute >= 1e6) return `${trimNumber(value / 1e6)}M`;
  if (absolute >= 1e3) return `${trimNumber(value / 1e3)}k`;
  return trimNumber(value);
}
export const formatValue = (value) => Math.round(value).toLocaleString("en-US");

function formatShare(fraction) {
  if (!(fraction > 0)) return null;
  const pct = fraction * 100;
  return `${pct >= 10 ? pct.toFixed(1) : pct.toFixed(2)}% of total`;
}

/** Dark or light ink depending on fill luminance. */
function labelInk(fill) {
  const hex = String(fill).replace("#", "");
  if (hex.length !== 6) return "#ffffff";
  const n = Number.parseInt(hex, 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.52 ? "#1a1a1a" : "#ffffff";
}

function truncateLabel(crop, barWidth) {
  const maxChars = Math.floor((barWidth - 8) / (LABEL_FONT_PX * 0.55));
  if (crop.length <= maxChars) return crop;
  return maxChars < 5 ? "" : `${crop.slice(0, maxChars - 1)}…`;
}

/** Top-N crops of one country in one year: [{ crop, value }], rank order. */
export function topCrops(dataset, { metric, topN, year }, country) {
  return (dataset.series[metric]?.[String(year)]?.[country] ?? [])
    .slice(0, topN)
    .map(([crop, value]) => ({ crop, value }))
    .filter((s) => s.value > 0);
}

export function mountBarChart(root, dataset, colorMap, { countries, shortName, shares }) {
  const tip = document.createElement("div");
  tip.className = "crop-list-tip";
  tip.hidden = true;

  const svg = svgEl("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: "img", "aria-label": "Stacked bar chart of the most harvested crops by country" });
  const wrap = document.createElement("div");
  wrap.className = "bar-chart";
  wrap.append(svg, tip);
  root.append(wrap);

  const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const plot = svgEl("g", { transform: `translate(${MARGIN.left},${MARGIN.top})` });
  svg.appendChild(plot);

  const yMid = MARGIN.top + plotHeight / 2;
  const yAxisTitle = svgEl("text", { class: "axis-title", x: 18, y: yMid, transform: `rotate(-90, 18, ${yMid})`, "text-anchor": "middle" });
  svg.appendChild(yAxisTitle);

  // ----- tooltip: the bar's full ranked list, hovered crop in bold at its rank -----

  let hideTimer = null;

  function positionTip(clientX, clientY) {
    const pad = 12;
    const rect = wrap.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const cursorX = clientX - rect.left;
    const fitsRight = cursorX + pad + tipRect.width + pad <= rect.width;
    const left = Math.max(pad, fitsRight ? cursorX + pad : cursorX - pad - tipRect.width);
    const top = Math.min(Math.max(pad, clientY - rect.top + pad), Math.max(pad, rect.height - tipRect.height - pad));
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  function tipHtml(country, segments, hoverCrop) {
    const color = cropColor(hoverCrop, colorMap);
    const hover = segments.find((s) => s.crop === hoverCrop);
    const rest = segments
      .map((s, i) => {
        const active = s.crop === hoverCrop ? ' class="is-hovered"' : "";
        return `<li${active}><span>${i + 1}. ${escapeHtml(s.crop)}</span><span class="val">${formatValue(s.value)}</span></li>`;
      })
      .join("");
    return `
      <div class="crop-list-country">${escapeHtml(shortName(country))}</div>
      <div class="crop-list-featured">
        <span class="name"><span class="crop-list-swatch" style="background:${color}"></span>${escapeHtml(hoverCrop)}</span>
        <span class="val">${formatValue(hover.value)}</span>
      </div>
      <hr class="crop-list-divider" />
      <ul class="crop-list-rest">${rest}</ul>`;
  }

  function attachTip(rect, country, segments, crop) {
    rect.addEventListener("mouseenter", (event) => {
      clearTimeout(hideTimer);
      tip.innerHTML = tipHtml(country, segments, crop);
      tip.hidden = false;
      positionTip(event.clientX, event.clientY);
    });
    rect.addEventListener("mousemove", (event) => positionTip(event.clientX, event.clientY));
    rect.addEventListener("mouseleave", () => {
      hideTimer = setTimeout(() => (tip.hidden = true), 60);
    });
  }

  // ----- render -----

  /** Draws the bars; returns the crops shared by every bar (for the legend). */
  function render(view) {
    const { metric, topN, year, hiddenCountries = new Set() } = view;
    plot.replaceChildren();
    tip.hidden = true;

    const bars = countries
      .filter((country) => !hiddenCountries.has(country))
      .map((country) => {
        const segments = topCrops(dataset, view, country);
        return { country, segments, total: segments.reduce((sum, s) => sum + s.value, 0) };
      });
    const hasData = bars.some((b) => b.segments.length);

    const scale = axisScale(Math.max(0, ...bars.map((b) => b.total)));
    const y = (v) => plotHeight - (v / scale.max) * plotHeight;
    yAxisTitle.textContent = metric === "area" ? "harvested area (ha)" : "production (t)";

    for (const tick of scale.ticks) {
      const yy = y(tick);
      plot.appendChild(svgEl("line", { class: "grid", x1: 0, x2: plotWidth, y1: yy, y2: yy }));
      const label = svgEl("text", { class: "tick", x: -10, y: yy + 5, "text-anchor": "end" });
      label.textContent = hasData ? formatTick(tick) : "";
      plot.appendChild(label);
    }
    plot.appendChild(svgEl("line", { class: "axis", x1: 0, x2: plotWidth, y1: plotHeight, y2: plotHeight }));

    if (!hasData) {
      const note = svgEl("text", { class: "bar-empty", x: plotWidth / 2, y: plotHeight / 2, "text-anchor": "middle" });
      note.textContent = bars.length ? `No crop data for ${year} yet` : "No countries shown";
      plot.appendChild(note);
      return [];
    }

    const barWidth = (plotWidth - BAR_GAP * (bars.length - 1)) / bars.length;
    bars.forEach(({ country, segments }, index) => {
      const x = index * (barWidth + BAR_GAP);
      let base = 0;
      for (const segment of segments) {
        const yTop = y(base + segment.value);
        const height = Math.max(0, y(base) - yTop);
        const fill = cropColor(segment.crop, colorMap);
        const rect = svgEl("rect", { class: "stack-segment", x, y: yTop, width: barWidth, height, fill, "data-crop": segment.crop });
        attachTip(rect, country, segments, segment.crop);
        plot.appendChild(rect);

        const text = height >= MIN_LABEL_HEIGHT && barWidth >= MIN_LABEL_WIDTH ? truncateLabel(segment.crop, barWidth) : "";
        if (text) {
          const label = svgEl("text", {
            class: "stack-segment-label",
            "data-crop": segment.crop,
            x: x + barWidth / 2,
            y: yTop + height / 2,
            "text-anchor": "middle",
            "dominant-baseline": "middle",
            fill: labelInk(fill),
          });
          label.textContent = text;
          plot.appendChild(label);
        }
        base += segment.value;
      }

      // Country name, with the share its top N make up beside it: "Brazil  98.2% of total".
      const share = formatShare((shares ?? dataset.shareOfTotal)?.[metric]?.[String(year)]?.[country]?.[String(topN)]);
      const name = svgEl("text", { class: "bar-country", x: x + barWidth / 2, y: plotHeight + 24, "text-anchor": "middle" });
      name.textContent = shortName(country);
      if (share) {
        const sub = svgEl("tspan", { class: "bar-share", dx: 8 });
        sub.textContent = share;
        name.appendChild(sub);
      }
      plot.appendChild(name);
    });

    const [firstBar, ...others] = bars.map((b) => b.segments.map((s) => s.crop));
    return (firstBar ?? []).filter((crop) => others.every((crops) => crops.includes(crop)));
  }

  function highlight(crop) {
    plot.classList.toggle("is-highlighting", Boolean(crop));
    for (const node of plot.querySelectorAll("[data-crop]")) node.classList.toggle("is-active", node.dataset.crop === crop);
  }

  return {
    render,
    highlight,
    get aspectHeight() {
      return HEIGHT;
    },
    destroy() {
      clearTimeout(hideTimer);
      wrap.remove();
    },
  };
}
