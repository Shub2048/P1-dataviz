import { mountTimelineChart, yearsLabel, isActive } from "./timeline-chart.js";
import { CHARTS as COUNTRY_CHARTS, POINT_CHARTS, BAR_CHART, NITROGEN_CHART, PEOPLE_CHART, bubbleCharts } from "./charts.js";
import { mountBarChart, topCrops as barCrops } from "./bar-chart.js";
import { buildCropColors, cropColor } from "./colors.js";

/** One colour per country across the whole story (validated together for colour-blind separation). */
const COUNTRY_COLORS = {
  Brazil: "#1baf7a",
  "China (mainland)": "#eb6834",
  India: "#2a78d6",
};
const COUNTRY_ORDER = ["Brazil", "China (mainland)", "India"];
const DETAIL_FIELDS = [
  ["happened", "What happened"],
  ["why", "Why"],
  ["hardships", "Hardships"],
  ["economy", "What it meant for the economy"],
];
const MAX_END_LABELS = 6;
/** Dot charts: each country also gets a shape, so identity never rests on colour alone. */
const COUNTRY_SHAPES = { Brazil: "circle", "China (mainland)": "square", India: "triangle" };
/** "Onions and shallots, dry (excluding dehydrated)" -> "Onions and shallots" */
const shortCrop = (name) =>
  name
    .replace(/\s*\(.*?\)/g, "")
    .replace(/,?\s*n\.e\.c\./, "")
    .replace(/, (fresh|dry|in shell|unginned|green|excluding shelled)$/, "")
    .trim();

/** 45,912,000 -> "45.9M t"; 281,563 -> "282k ha" (panel lists). */
const compactAmount = (v, unit) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M ${unit}` : `${Math.round(v / 1e3)}k ${unit}`);

/** Small inline SVG of a country's marker, for the legend and the panel. */
function markerIcon(country) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("class", "legend-marker");
  svg.setAttribute("aria-hidden", "true");
  const shape = COUNTRY_SHAPES[country];
  const m = document.createElementNS(ns, shape === "square" ? "rect" : shape === "triangle" ? "polygon" : "circle");
  const attrs =
    shape === "square" ? { x: 3, y: 3.5, width: 10, height: 10 } : shape === "triangle" ? { points: "8,2.5 14,13.5 2,13.5" } : { cx: 8, cy: 8.5, r: 5.5 };
  for (const [k, v] of Object.entries(attrs)) m.setAttribute(k, String(v));
  m.setAttribute("fill", COUNTRY_COLORS[country]);
  svg.append(m);
  return svg;
}

const $ = (selector) => document.querySelector(selector);
const shortName = (country) => country.replace(" (mainland)", "");

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

const [data, events, cropData, cropShares, cropColorFile, bubbleData, nitrogenData, peopleData] = await Promise.all(
  ["./data/gpin.json", "./data/events.json", "./data/crops-by-country.json", "./data/crop-shares.json", "./data/crop-colors.json", "./data/area-yield-export.json", "./data/nitrogen.json", "./data/people.json"].map(async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to load ${url} (${response.status})`);
    return response.json();
  }),
).catch((error) => {
  const box = document.getElementById("chart-status");
  if (box) {
    box.textContent = `The chart data couldn't be loaded (${error.message}). Reload the page.`;
    box.classList.add("is-error");
  }
  throw error;
});

// Some events run past the data, so the timeline extends to the last event year
// and every data series is padded with "no data" for the missing years.
const lastEventYear = Math.max(...events.map((e) => e.end), data.years.at(-1));
const years = [];
for (let y = data.years[0]; y <= lastEventYear; y++) years.push(y);
const alignTo = (sourceYears, values) => years.map((y) => values[sourceYears.indexOf(y)] ?? null);
for (const key of ["gpin", "gpinPerCapita", "population"]) {
  if (!data[key]) continue;
  for (const country of data.countries) data[key][country] = alignTo(data.years, data[key][country]);
}
const countries = COUNTRY_ORDER.filter((c) => data.countries.includes(c));

// Bubble charts: where two crops share a colour, the lower-ranked one gets a dashed outline.
for (const crops of Object.values(bubbleData.countries)) {
  const seen = new Set();
  for (const crop of crops) {
    if (!crop.plottable) continue;
    crop.dashed = seen.has(crop.color);
    seen.add(crop.color);
  }
}
const bubbleRange = [bubbleData.years[0], bubbleData.years.at(-1)];

// Nitrogen: align every item to the timeline (data ends in 2023).
for (const items of Object.values(nitrogenData.countries)) {
  for (const item of Object.keys(items)) items[item] = alignTo(nitrogenData.years, items[item]);
}
const viewStateOf = new Map(); // chart id -> selected view key
/**
 * A three-country chart with a measure switch (def.views): values, axis title, method and stat label
 * follow the selected view. Getters keep them live when the view changes.
 */
function nitrogenChart(config) {
  const view = () => config.views.find((v) => v.key === viewStateOf.get(config.id)) ?? config.views[0];
  const sum = (country, names, i) => names.reduce((total, name) => total + (nitrogenData.countries[country]?.[name]?.[i] ?? NaN), 0);
  return {
    ...config,
    kind: "countries",
    range: [nitrogenData.years[0], nitrogenData.years.at(-1)],
    values: (_, country) =>
      years.map((_, i) => {
        const v = sum(country, view().add, i) - (view().minus ? sum(country, view().minus, i) : 0);
        return Number.isFinite(v) ? v : null;
      }),
    get yTitle() {
      return view().yTitle;
    },
    get method() {
      return view().method;
    },
    get statLabel() {
      return view().statLabel;
    },
    get currentView() {
      return view().key;
    },
  };
}

// People in agriculture: align every table to the timeline.
for (const key of ["workers", "indiaBySex", "valuePerWorker"]) {
  const t = peopleData[key];
  for (const name of Object.keys(t.series)) t.series[name] = alignTo(t.years, t.series[name]);
}
/** First and last timeline year with a value in any of these series. */
function dataYears(seriesList) {
  const has = years.filter((_, i) => seriesList.some((s) => s[i] != null));
  return [has[0], has.at(-1)];
}
/** "People working in agriculture": each view reads one people.json table; units, axis and years follow it. */
function peopleChart(config) {
  const view = () => config.views.find((v) => v.key === viewStateOf.get(config.id)) ?? config.views[0];
  const table = () => peopleData[view().table];
  return {
    ...config,
    kind: "countries",
    values: (_, country) => table().series[country] ?? years.map(() => null),
    get range() {
      return dataYears(Object.values(table().series));
    },
    get format() {
      return view().format;
    },
    get yTitle() {
      return view().yTitle;
    },
    get method() {
      return view().method;
    },
    get statLabel() {
      return view().statLabel;
    },
    get annotations() {
      return view().annotations;
    },
    get currentView() {
      return view().key;
    },
  };
}

const CHARTS = [
  ...COUNTRY_CHARTS.map((c) => ({ ...c, kind: "countries" })),
  nitrogenChart(NITROGEN_CHART),
  peopleChart(PEOPLE_CHART),
  { ...BAR_CHART, range: [cropData.yearMin, cropData.yearMax] },
  ...POINT_CHARTS.map((c) => ({ ...c, range: [cropData.yearMin, cropData.yearMax] })),
  ...bubbleCharts(
    { countries: Object.fromEntries(COUNTRY_ORDER.filter((c) => bubbleData.countries[c]).map((c) => [c, bubbleData.countries[c]])) },
    shortName,
  ).map((c) => ({ ...c, range: bubbleRange })),
];

/** Export value is in thousands of US dollars: 42,941,655 -> "$42.9bn". */
function formatUsd(thousands) {
  if (thousands == null) return "–";
  const usd = thousands * 1000;
  const trim = (v) => v.toFixed(1).replace(/\.0$/, "");
  if (usd >= 1e9) return `$${trim(usd / 1e9)}bn`;
  if (usd >= 1e6) return `$${trim(usd / 1e6)}M`;
  if (usd >= 1e3) return `$${trim(usd / 1e3)}k`;
  return `$${Math.round(usd)}`;
}

/** Bubble chart crops switched off in its legend, per chart. */
const hiddenCropSets = new Map();
function hiddenCrops(def) {
  if (!hiddenCropSets.has(def.id)) hiddenCropSets.set(def.id, new Set());
  return hiddenCropSets.get(def.id);
}

const BUBBLE_R_MAX = 16; // px radius of the country's largest export value in any year
/** Bubble charts: one bubble per crop per year, yield up the side, area = export value. */
function bubblePointsFor(def) {
  const plotted = def.crops.filter((c) => c.plottable);
  const maxExport = Math.max(1, ...plotted.flatMap((c) => c.exportValue.filter((v) => v > 0)));
  const out = [];
  for (const crop of plotted) {
    bubbleData.years.forEach((year, i) => {
      const index = years.indexOf(year);
      const value = crop.yield[i];
      if (index < 0 || !(value > 0)) return;
      const exp = crop.exportValue[i] ?? 0;
      out.push({
        key: crop.name,
        crop: crop.name,
        trace: `${def.country}|${crop.name}`,
        index,
        value,
        r: exp > 0 ? Math.max(1.8, Math.sqrt(exp / maxExport) * BUBBLE_R_MAX) : 1.5,
        color: crop.color,
        dashed: crop.dashed,
        shape: "circle",
        label: shortCrop(crop.name),
        sub: `#${crop.rank} by exports`,
        note: `Exports ${exp > 0 ? formatUsd(exp) : "none"} · area ${Math.round(crop.area[i] ?? 0).toLocaleString("en-US")} ha`,
        events: eventsForCrop(def.country, crop.name),
      });
    });
  }
  return out;
}
const cropColors = buildCropColors(cropData.cropOrder, cropColorFile);
/** Charts with no time axis: drawn above a timeline-only strip whose dotted line picks their year. */
const isSnapshot = (def) => def.kind === "bars";

/** One country's top-20 list for a year and measure: [{ crop, value, rank }]. */
function topCrops(measure, year, country) {
  return (cropData.series[measure]?.[String(year)]?.[country] ?? [])
    .map(([crop, value], i) => ({ crop, value, rank: i + 1 }))
    .filter((c) => c.value > 0);
}

// ---------- crops mentioned in the event panels ----------
// A crop's dots show, at the top of their tooltip, the events in that country whose title, text or
// figures mention the crop. Names are matched as whole words, singular or plural, plus a few synonyms.
const CROP_WORDS = {
  "Soya beans": ["soybean", "soy", "soya bean"],
  "Maize (corn)": ["maize", "corn"],
  "Seed cotton": ["cotton"],
  "Seed cotton, unginned": ["cotton"],
  "Cotton lint, ginned": ["cotton"],
  "Sugar cane": ["sugar cane", "sugarcane"],
  "Rape or colza seed": ["rapeseed"],
  "Chick peas, dry": ["chickpea"],
  "Green garlic": ["garlic"],
  "Tea leaves": ["tea"],
  "Coffee, green": ["coffee"],
  "Unmanufactured tobacco": ["tobacco"],
  "Groundnuts, excluding shelled": ["groundnut"],
  "Millet": ["millet"],
  "Rice": ["rice"],
};
const SKIP_CROPS = /^Other /; // catch-all groups ("Other vegetables") match nothing
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** "potatoes" -> /\bpotato(es|s)?\b/ ; "beans" (dry beans) must not match "soya beans" or "soybeans". */
function cropPattern(crop) {
  if (SKIP_CROPS.test(crop)) return null;
  const words = CROP_WORDS[crop] ?? [shortCrop(crop).split(",")[0].toLowerCase()];
  const parts = words.map((w) => {
    const stem = w.replace(/ies$/, "y").replace(/oes$/, "o").replace(/s$/, "");
    return escapeRe(stem) + (stem.endsWith("y") ? "(?:ies|y)" : "(?:es|s)?");
  });
  const notSoy = crop.startsWith("Beans") ? "(?<!soya |soy)" : "";
  return new RegExp(`${notSoy}\\b(?:${parts.join("|")})\\b`, "i");
}
const OTHER_COUNTRY = {
  Brazil: /\b(China|Chinese|India|Indian)\b/,
  "China (mainland)": /\b(Brazil|Brazilian|India|Indian)\b/,
  India: /\b(Brazil|Brazilian|China|Chinese)\b/,
};
/** An event's sentences (title, text, figures), minus any that are about one of the other two countries
 *  ("The same oil shock pushed Brazil to start making fuel from sugar cane" is not about India's cane). */
function eventSentences(e, country) {
  const sentences = [e.title, ...e.description.split(/(?<=[.!?])\s+/), ...(e.numbers ?? [])];
  return sentences.filter((s) => !OTHER_COUNTRY[country].test(s));
}
const relatedCache = new Map();
/** The events in `country` that mention `crop`: [{ label, title, start, end }], oldest first. */
function eventsForCrop(country, crop) {
  const key = `${country}|${crop}`;
  if (!relatedCache.has(key)) {
    const re = cropPattern(crop);
    relatedCache.set(
      key,
      re
        ? events
            .filter((e) => e.country === country && eventSentences(e, country).some((s) => re.test(s)))
            .map((e) => ({ label: e.label, title: e.title, start: e.start, end: e.end }))
        : [],
    );
  }
  return relatedCache.get(key);
}

/** Dot charts: every crop of every country in every year, one dot each. */
function pointsFor(def) {
  const out = [];
  for (const country of countries) {
    for (let y = cropData.yearMin; y <= cropData.yearMax; y++) {
      const index = years.indexOf(y);
      if (index < 0) continue;
      for (const { crop, value, rank } of topCrops(def.measure, y, country)) {
        out.push({
          key: country,
          crop,
          trace: `${country}|${crop}`,
          index,
          value,
          color: COUNTRY_COLORS[country],
          shape: COUNTRY_SHAPES[country],
          label: shortCrop(crop),
          sub: `${shortName(country)} · #${rank}`,
          events: eventsForCrop(country, crop),
        });
      }
    }
  }
  return out;
}

const state = {
  chart: CHARTS[0],
  country: countries[0],
  year: years[0],
  hidden: new Set(), // hidden countries
  search: "", // crop search on the dot charts (kept when switching between them)
  picked: null, // a crop clicked in the panel: matched exactly while the search box shows its name
  bars: { metric: "production", topN: 10 }, // Top crops bar chart
};
/** The panel's country: fixed on one-country charts, otherwise the country switch. */
const panelCountry = () => state.chart.country ?? state.country;
let bars = null; // the stacked bar chart, only while it is the selected chart
const barView = () => ({ ...state.bars, year: state.year, hiddenCountries: state.hidden });

// ---------- crop search (dot charts) ----------
// Typing picks out every crop whose name contains the text, in every visible country.

/** Every crop that is ever in a top 20, per measure, sorted by name. */
const cropNames = (measure) => {
  const names = new Set();
  for (const byCountry of Object.values(cropData.series[measure] ?? {})) {
    for (const list of Object.values(byCountry)) for (const [crop] of list) names.add(crop);
  }
  return [...names].sort((a, b) => shortCrop(a).localeCompare(shortCrop(b)));
};
const normalize = (text) => text.toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "").trim();
/** Charts with crop search, click-to-pick and a crop trace: the crop scatterplots and the bubble charts. */
const isDotChart = (def) => def.kind === "points" || def.kind === "bubbles";
/** The crops a dot chart can show, sorted by name. */
const chartCropNames = (def) =>
  def.kind === "bubbles"
    ? def.crops.filter((c) => c.plottable).map((c) => c.name).sort((a, b) => shortCrop(a).localeCompare(shortCrop(b)))
    : cropNames(def.measure);
/** Crops matching the search text at the start of a word ("bean" finds Soya beans, "wheat" not Buckwheat). */
function matchingCrops(def, text) {
  const q = normalize(text);
  if (!q) return null;
  // A crop clicked in the panel: just that crop, not every crop sharing a word with it.
  if (state.picked && text === shortCrop(state.picked)) return [state.picked];
  const startsWord = new RegExp(`(^|[^a-z])${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
  return chartCropNames(def).filter((crop) => startsWord.test(normalize(crop)));
}

function applySearch() {
  const def = state.chart;
  const box = $("#crop-search");
  box.hidden = !isDotChart(def);
  if (!isDotChart(def)) return;
  const input = $("#crop-search-input");
  if (input.value !== state.search) input.value = state.search;
  // Suggestions: this chart's crop names.
  const list = $("#crop-names");
  if (list.dataset.chart !== def.id) {
    list.replaceChildren(...chartCropNames(def).map((crop) => new Option(shortCrop(crop))));
    list.dataset.chart = def.id;
  }
  const crops = matchingCrops(def, state.search);
  const note = $("#crop-search-note");
  if (!crops) {
    chart?.setMatches(null);
    note.textContent = "";
    renderPanel();
    return;
  }
  const matched = new Set(crops);
  const shown = def.country ? [def.country] : countries.filter((c) => !state.hidden.has(c));
  chart?.setMatches(shown.flatMap((c) => crops.map((crop) => `${c}|${crop}`)));
  const label = crops.length === 1 ? shortCrop(crops[0]) : `${crops.length} crops`;
  const examples = crops.length > 1 ? ` (${crops.slice(0, 4).map(shortCrop).join(", ")}${crops.length > 4 ? "…" : ""})` : "";
  if (def.kind === "bubbles") {
    const name = shortName(def.country);
    const off = crops.filter((c) => hiddenCrops(def).has(c)).length;
    note.textContent = !crops.length
      ? `No crop in ${name}’s top 20 exports matches “${state.search.trim()}”.`
      : `${label}: in ${name}’s top 20 exports${examples}${off ? ` (turned off in the legend: ${off})` : ""}`;
  } else {
    // Say where the match appears, so an empty chart is never a mystery.
    const where = shown.filter((c) => Object.values(cropData.series[def.measure]).some((byCountry) => byCountry[c]?.some(([crop]) => matched.has(crop))));
    note.textContent = !crops.length
      ? `No crop in any top 20 matches “${state.search.trim()}”.`
      : `${label}: in the top 20 of ${where.length ? where.map(shortName).join(", ") : "no country shown"}${examples}`;
  }
  renderPanel();
}

$("#crop-search-input").addEventListener("input", (event) => {
  state.search = event.target.value;
  state.picked = null; // typing switches back to a normal search
  applySearch();
});

/** Click a crop in the panel's top-20 list to pick it out on the chart; click it again to clear. */
function pickCrop(crop) {
  const again = state.picked === crop && state.search === shortCrop(crop);
  state.picked = again ? null : crop;
  state.search = again ? "" : shortCrop(crop);
  applySearch();
}
$("#panel-stat-list").addEventListener("click", (event) => {
  const row = event.target.closest(".stat-row[data-crop]");
  if (row) pickCrop(row.dataset.crop);
});
// Clicking anywhere else deselects a crop picked in the panel. Clicks that work the chart (the chart
// and timeline, play controls, legend, country switch, chart menu, search box) keep it, so the
// year can still be moved while a crop is picked out.
const KEEPS_PICK = "#panel-stat-list, #chart, .timeline-play, #chart-legend, #country-switch, #chart-select, #crop-search, #bubble-controls";
document.addEventListener("click", (event) => {
  if (!state.picked || state.search !== shortCrop(state.picked)) return;
  // Use the path at click time: the row clicked may already have been redrawn (and removed).
  if (event.composedPath().some((node) => node instanceof Element && node.matches(KEEPS_PICK))) return;
  state.picked = null;
  state.search = "";
  applySearch();
});
$("#panel-stat-list").addEventListener("keydown", (event) => {
  const row = event.target.closest(".stat-row[data-crop]");
  if (!row || (event.key !== "Enter" && event.key !== " ")) return;
  event.preventDefault();
  pickCrop(row.dataset.crop);
  // The list is redrawn; keep keyboard focus on the same crop.
  document.querySelector(`#panel-stat-list .stat-row[data-crop="${CSS.escape(row.dataset.crop)}"]`)?.focus();
});
let chart = null;

function seriesFor(def) {
  return countries.map((country) => ({
    key: country,
    group: country,
    label: shortName(country),
    color: COUNTRY_COLORS[country],
    values: def.values ? def.values(data, country) : [], // dot and bar charts have no line values
    endLabel: shortName(country),
  }));
}

// ---------- chart dropdown (top left) ----------

const select = $("#chart-select");
const groups = [
  ["Brazil, China and India over time", CHARTS.filter((c) => c.kind === "countries")],
  ["Crops, 1961–2024", CHARTS.filter((c) => c.kind === "bars" || c.kind === "points")],
];
for (const [label, list] of groups) {
  const group = document.createElement("optgroup");
  group.label = label;
  for (const c of list) group.append(new Option(c.label, c.id));
  select.append(group);
}
// The three bubble charts share one menu entry; the country toggle picks which one is shown.
const BUBBLE_OPTION = "bubbles";
select.querySelector("optgroup:last-of-type").append(new Option("Yield and exports, by country", BUBBLE_OPTION));
const bubbleChartFor = (country) => CHARTS.find((c) => c.kind === "bubbles" && c.country === country);

function showChart(def) {
  state.chart = def;
  renderLegend();
  mountChart();
  renderPanel();
  renderAbout();
}
select.addEventListener("change", () => {
  showChart(select.value === BUBBLE_OPTION ? bubbleChartFor(state.country) : CHARTS.find((c) => c.id === select.value));
});

/** Bubble charts: switch country (from the toggle or the panel's country switch). */
function setBubbleCountry(country) {
  state.country = country; // the other charts' panel follows, too
  if (state.chart.kind === "bubbles" && state.chart.country !== country) showChart(bubbleChartFor(country));
}
$("#bubble-controls").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-bubble-country]");
  if (button) setBubbleCountry(button.dataset.bubbleCountry);
});

// ---------- chart + timeline + draggable year line ----------

const dataRange = (def) => def.range ?? [data.years[0], data.years.at(-1)];

function mountChart() {
  const def = state.chart;
  const range = dataRange(def);
  state.year = Math.min(range[1], Math.max(range[0], state.year));
  const root = $("#chart");
  chart?.destroy();
  bars?.destroy();
  bars = null;
  root.replaceChildren();

  // Snapshot charts (no time axis): the chart on top, then a timeline-only strip whose line picks the year.
  let timelineRoot = root;
  if (isSnapshot(def)) {
    bars = mountBarChart(root, cropData, cropColors, { countries, shortName, shares: cropShares });
    timelineRoot = el("div", "timeline-strip");
    root.append(timelineRoot);
  }

  chart = mountTimelineChart(timelineRoot, {
    years,
    series: isDotChart(def) || isSnapshot(def) ? [] : seriesFor(def),
    points: def.kind === "points" ? pointsFor(def) : def.kind === "bubbles" ? bubblePointsFor(def) : undefined,
    onPointClick: (point) => pickCrop(point.crop), // click a dot: pick that crop in every country
    // One-country charts show only that country's event row.
    rows: (def.country ? [def.country] : countries).map((country) => ({ key: country, label: shortName(country) })),
    events: events.map((e) => ({ ...e, row: e.country, color: COUNTRY_COLORS[e.country] })),
    yTitle: def.yTitle,
    formatValue: def.format,
    annotations: def.annotations, // notes pinned to a point on a line (e.g. COVID-19 on farm workers)
    maxEndLabels: MAX_END_LABELS,
    ariaLabel: def.country
      ? `${def.label}, ${years[0]} to ${years.at(-1)}, with a timeline of events in ${shortName(def.country)}`
      : `${def.label} for Brazil, China and India, ${years[0]} to ${years.at(-1)}, with a timeline of events per country`,
    initialYear: state.year,
    yearRange: range,
    onYearChange: (year) => {
      state.year = year;
      if (bars) renderBars();
      renderPanel();
    },
  });
  chart.setFocusRow(panelCountry());
  applyHidden();
  renderViewControls(def);
  // Crop scatterplots (production and area): slightly lighter dots by default (see .is-softer-dots).
  root.classList.toggle("is-softer-dots", def.kind === "points");
  $("#bar-controls").hidden = def.kind !== "bars";
  $("#bubble-controls").hidden = def.kind !== "bubbles";
  for (const b of document.querySelectorAll("#bubble-controls button")) b.setAttribute("aria-pressed", String(b.dataset.bubbleCountry === def.country));
  $("#bar-key").hidden = def.kind !== "bars";
  if (bars) renderBars();
  else $("#chart-method").textContent = def.method;

  // The layout sizes the chart column from this so chart + panel fit the screen height.
  const boxes = [...root.querySelectorAll("svg")].map((s) => s.viewBox.baseVal).filter((b) => b.width);
  const width = boxes[0].width;
  const height = boxes.reduce((sum, b) => sum + b.height, 0);
  $(".viz-inner").style.setProperty("--chart-aspect", String(width / height));
}

// ---------- charts with a measure switch (def.views), e.g. nitrogen ----------

function renderViewControls(def) {
  const box = $("#view-controls");
  box.hidden = !def.views;
  if (!def.views) return;
  const group = el("div", "seg");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Measure");
  for (const view of def.views) {
    const button = el("button", "seg-btn", view.button);
    button.type = "button";
    button.dataset.view = view.key;
    button.setAttribute("aria-pressed", String(view.key === def.currentView));
    group.append(button);
  }
  box.replaceChildren(group);
}

$("#view-controls").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-view]");
  const def = state.chart;
  if (!button || !def.views || def.currentView === button.dataset.view) return;
  viewStateOf.set(def.id, button.dataset.view);
  mountChart(); // redraws the lines for the new measure, keeping the year
  renderPanel();
});

// ---------- Top crops bar chart: bars, crop key, measure and top-N switches ----------

function renderBars() {
  const view = barView();
  const shared = bars.render(view);
  $("#chart-method").textContent = state.chart.method(view);
  // Key: the crops found in every bar shown; hovering one picks it out in the bars.
  const key = $("#bar-key");
  key.replaceChildren(
    ...shared.map((crop) => {
      const item = el("li", "legend-item");
      item.tabIndex = 0;
      item.dataset.crop = crop;
      const swatch = el("span", "legend-swatch");
      swatch.style.background = cropColor(crop, cropColors);
      item.append(swatch, shortCrop(crop));
      item.title = crop;
      return item;
    }),
  );
  if (!shared.length) key.append(el("li", "legend-note", "No crop is in every bar this year; hover a block to name it."));
}

for (const [on, off] of [["mouseover", "mouseleave"], ["focusin", "focusout"]]) {
  $("#bar-key").addEventListener(on, (event) => bars?.highlight(event.target.closest(".legend-item")?.dataset.crop ?? null));
  $("#bar-key").addEventListener(off, () => bars?.highlight(null));
}

$("#bar-controls").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-metric], button[data-top-n]");
  if (!button) return;
  if (button.dataset.metric) state.bars.metric = button.dataset.metric;
  if (button.dataset.topN) state.bars.topN = Number(button.dataset.topN);
  for (const b of button.parentElement.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b === button));
  renderBars();
  renderPanel();
});

// ---------- legend: show/hide buttons (a hidden country loses its line and its row greys out) ----------

const EYE_OFF_ICON =
  '<svg class="legend-hidden-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
  '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><line x1="3" y1="3" x2="21" y2="21"/></svg>';

function renderLegend() {
  const legend = $("#chart-legend");
  const def = state.chart;
  legend.classList.toggle("is-crops", def.kind === "bubbles");
  legend.setAttribute("aria-label", def.kind === "bubbles" ? "Crops, ranked by export value" : "Countries");
  if (def.kind === "bubbles") {
    // One show/hide button per plotted crop, in export rank order, with its colour as a dot.
    legend.replaceChildren(
      ...def.crops
        .filter((c) => c.plottable)
        .map((c) => {
          const item = el("li");
          const button = el("button", "legend-toggle");
          button.type = "button";
          button.dataset.key = c.name;
          button.dataset.name = c.name;
          const dot = el("span", `legend-dot${c.dashed ? " is-dashed" : ""}`);
          dot.style.setProperty("--dot", c.color);
          button.append(el("span", "legend-rank", String(c.rank)), dot, el("span", "legend-name", shortCrop(c.name)));
          button.insertAdjacentHTML("beforeend", EYE_OFF_ICON);
          item.append(button);
          return item;
        }),
    );
    return;
  }
  legend.replaceChildren(
    ...seriesFor(state.chart).map((s) => {
      const item = el("li");
      const button = el("button", "legend-toggle");
      button.type = "button";
      button.dataset.key = s.key;
      button.dataset.name = s.label;
      // Line charts: a line key; dot charts: the country's marker; bars are coloured by crop, so no key.
      let key = null;
      if (state.chart.kind === "points") key = markerIcon(s.key);
      else if (state.chart.kind !== "bars") {
        key = el("span", "legend-line");
        key.style.borderTopColor = s.color;
      }
      if (key) button.append(key);
      button.append(el("span", "legend-name", s.label));
      button.insertAdjacentHTML("beforeend", EYE_OFF_ICON);
      item.append(button);
      return item;
    }),
  );
}

$("#chart-legend").addEventListener("click", (event) => {
  const button = event.target.closest(".legend-toggle");
  if (!button) return;
  const { key } = button.dataset;
  // Bubble charts: the buttons are crops (this chart only); elsewhere they are countries.
  const hidden = state.chart.kind === "bubbles" ? hiddenCrops(state.chart) : state.hidden;
  if (hidden.has(key)) hidden.delete(key);
  else hidden.add(key);
  applyHidden();
  renderPanel();
});

function applyHidden() {
  const def = state.chart;
  const hidden = def.kind === "bubbles" ? hiddenCrops(def) : state.hidden;
  for (const button of document.querySelectorAll(".legend-toggle")) {
    const off = hidden.has(button.dataset.key);
    button.setAttribute("aria-pressed", String(!off));
    button.title = `${off ? "Show" : "Hide"} ${button.dataset.name}`;
  }
  if (def.kind === "bubbles") {
    chart?.setVisible(def.crops.filter((c) => c.plottable && !hidden.has(c.name)).map((c) => c.name));
    chart?.setMutedRows([]);
  } else {
    chart?.setVisible(countries.filter((c) => !state.hidden.has(c)));
    chart?.setMutedRows([...state.hidden]);
  }
  if (bars) renderBars(); // a hidden country loses its bar
  applySearch(); // the search follows which countries are shown
}

// ---------- right panel ----------

const switcher = $("#country-switch");
switcher.replaceChildren(
  ...countries.map((country) => {
    const button = el("button", "country-btn");
    button.type = "button";
    button.dataset.country = country;
    button.setAttribute("role", "tab");
    const swatch = el("span", "swatch");
    swatch.style.background = COUNTRY_COLORS[country];
    button.append(swatch, shortName(country));
    return button;
  }),
);
switcher.addEventListener("click", (event) => {
  const button = event.target.closest(".country-btn");
  if (!button) return;
  // Bubble charts: the panel's switch changes the chart's country, like the toggle above the chart.
  if (state.chart.kind === "bubbles") return setBubbleCountry(button.dataset.country);
  if (state.chart.country) return;
  state.country = button.dataset.country;
  chart.setFocusRow(state.country);
  renderPanel();
});

function renderPanel() {
  const def = state.chart;
  const country = panelCountry();
  const { year } = state;
  const i = years.indexOf(year);

  $("#panel-year").textContent = String(year);
  // One-country charts: the country's name in place of the switch.
  const single = Boolean(def.country) && def.kind !== "bubbles"; // bubble charts keep the switch
  switcher.hidden = single;
  const fixed = $("#panel-country");
  fixed.hidden = !single;
  if (single) {
    const swatch = el("span", "swatch");
    swatch.style.background = COUNTRY_COLORS[country];
    fixed.replaceChildren(swatch, shortName(country));
  }
  for (const button of switcher.children) button.setAttribute("aria-selected", String(button.dataset.country === country));

  const statList = $("#panel-stat-list");
  if (def.kind === "bubbles") {
    // This year's bubbles, biggest export value first; click a crop to pick it out.
    const yi = bubbleData.years.indexOf(year);
    const off = hiddenCrops(def);
    const searchedList = matchingCrops(def, state.search);
    const searched = searchedList ? new Set(searchedList) : null;
    const shown = def.crops
      .filter((c) => c.plottable && !off.has(c.name) && c.yield[yi] > 0)
      .sort((a, b) => (b.exportValue[yi] ?? 0) - (a.exportValue[yi] ?? 0));
    $("#panel-stat-label").textContent = `${shortName(country)} · export value in ${year}`;
    $("#panel-stat-value").hidden = true;
    statList.hidden = false;
    statList.replaceChildren(
      ...shown.map((c) => {
        const row = el("li", "stat-row is-pickable");
        const on = Boolean(searched?.has(c.name));
        if (on) row.classList.add("is-match");
        row.dataset.crop = c.name;
        row.tabIndex = 0;
        row.setAttribute("role", "button");
        row.setAttribute("aria-pressed", String(on));
        row.title = `${c.name}: yield ${Math.round(c.yield[yi]).toLocaleString("en-US")} kg/ha. ${on ? "Click to clear" : "Click to pick it out on the chart"}`;
        const dot = el("span", `legend-dot${c.dashed ? " is-dashed" : ""}`);
        dot.style.setProperty("--dot", c.color);
        row.append(el("span", "stat-rank", String(c.rank)), dot, el("span", "stat-name", shortCrop(c.name)), el("span", "stat-value", formatUsd(c.exportValue[yi])));
        return row;
      }),
    );
    const missing = def.crops.filter((c) => !c.plottable).map((c) => shortCrop(c.name));
    $("#panel-stat-note").textContent = !shown.length
      ? off.size ? "No crops shown. Turn some back on in the legend." : `No data for ${year}.`
      : missing.length ? `Also among the top exports, but with no yield of their own: ${missing.join(", ")}.` : "";
  } else if (def.kind === "bars") {
    // The selected country's bar: its top 10 or 20 crops this year, biggest first, with their colours.
    const { metric, topN } = state.bars;
    const unit = metric === "area" ? "ha" : "t";
    const crops = barCrops(cropData, barView(), country);
    const share = cropShares[metric]?.[String(year)]?.[country]?.[String(topN)];
    $("#panel-stat-label").textContent = `${shortName(country)} · top ${topN} by ${metric === "area" ? "area harvested" : "production"}`;
    $("#panel-stat-value").hidden = true;
    statList.hidden = false;
    statList.replaceChildren(
      ...crops.map((c, i) => {
        const row = el("li", "stat-row");
        row.title = c.crop;
        const swatch = el("span", "legend-swatch");
        swatch.style.background = cropColor(c.crop, cropColors);
        row.append(el("span", "stat-rank", String(i + 1)), swatch, el("span", "stat-name", shortCrop(c.crop)), el("span", "stat-value", compactAmount(c.value, unit)));
        return row;
      }),
    );
    $("#panel-stat-note").textContent = !crops.length
      ? `No crop data for ${year}.`
      : share ? `These ${topN} crops are ${(share * 100).toFixed(1)}% of ${shortName(country)}’s total ${metric === "area" ? "area harvested" : "production"}.` : "";
  } else if (def.kind === "points") {
    // The country's top 20 crops this year, in rank order.
    const crops = topCrops(def.measure, year, country);
    const searchedList = matchingCrops(def, state.search);
    const searched = searchedList ? new Set(searchedList) : null;
    $("#panel-stat-label").textContent = `${shortName(country)} · ${def.statLabel}`;
    $("#panel-stat-value").hidden = true;
    statList.hidden = false;
    statList.replaceChildren(
      ...crops.map((c) => {
        const row = el("li", "stat-row");
        const on = Boolean(searched?.has(c.crop));
        row.classList.add("is-pickable");
        if (on) row.classList.add("is-match");
        row.dataset.crop = c.crop;
        row.tabIndex = 0;
        row.setAttribute("role", "button");
        row.setAttribute("aria-pressed", String(on));
        row.title = on ? `${c.crop}: click to clear` : `${c.crop}: click to pick it out on the chart`;
        row.append(el("span", "stat-rank", String(c.rank)), markerIcon(country), el("span", "stat-name", shortCrop(c.crop)), el("span", "stat-value", compactAmount(c.value, def.measure === "area" ? "ha" : "t")));
        return row;
      }),
    );
    $("#panel-stat-note").textContent = state.hidden.has(country)
      ? `${shortName(country)} is hidden on the chart; turn it back on with its button.`
      : crops.length ? "" : `No data for ${year}.`;
  } else {
    const v = def.values(data, country)[i];
    $("#panel-stat-label").textContent = `${shortName(country)} · ${def.statLabel}`;
    $("#panel-stat-value").hidden = false;
    statList.hidden = true;
    $("#panel-stat-value").textContent = v == null ? "–" : def.format(v);
    $("#panel-stat-note").textContent = v == null ? `No data for ${year} yet.` : "";
    // Nitrogen: where this country's nitrogen came from and went that year.
    const items = def.id === "nitrogen" ? nitrogenData.countries[country] : null;
    if (items && v != null) {
      const groups = [
        ["Added", [["Mineral fertilizers", "Mineral fertilizer"], ["Manure applied", "Manure"], ["Biological fixation", "Fixed by crops from the air"], ["Atmospheric deposition", "Rain and dust"], ["Seed", "Seed"]]],
        ["Taken away by crops", [["Crop harvest removal", "Harvest"], ["Crop residue removal", "Crop residues"]]],
        ["Lost from the surplus", [["Leaching", "Washed into water"], ["Volatilisation", "Escaped into the air"]]],
      ];
      const rows = [];
      for (const [heading, list] of groups) {
        rows.push(el("li", "stat-group", heading));
        for (const [item, label] of list) {
          const value = items[item]?.[i];
          const row = el("li", "stat-row");
          // Empty rank and key columns keep the name and value in the panel's usual columns.
          row.append(el("span", "stat-rank", ""), el("span"), el("span", "stat-name", label), el("span", "stat-value", value == null ? "–" : def.format(value)));
          rows.push(row);
        }
      }
      statList.replaceChildren(...rows);
      statList.hidden = false;
    }
    // Farm workers, India: the same number split into men and women.
    const bySex = def.id === "farm-workers" && def.currentView === "workers" && country === "India" ? peopleData.indiaBySex.series : null;
    if (bySex && v != null) {
      const rows = [el("li", "stat-group", "By sex")];
      for (const [name, label] of [["Men", "Men"], ["Women", "Women"]]) {
        const value = bySex[name]?.[i];
        const row = el("li", "stat-row");
        const share = value != null ? ` (${Math.round((value / v) * 100)}%)` : "";
        row.append(el("span", "stat-rank", ""), el("span"), el("span", "stat-name", `${label}${share}`), el("span", "stat-value", value == null ? "–" : def.format(value)));
        rows.push(row);
      }
      statList.replaceChildren(...rows);
      statList.hidden = false;
    }
  }

  // Events the dotted line crosses in this country's row.
  const active = events.filter((e) => e.country === country && isActive(e, year));
  $("#panel-events-title").textContent = active.length ? `Events in ${year}` : "Events";
  const list = $("#panel-events");
  if (!active.length) {
    list.replaceChildren(el("p", "panel-empty", `No events marked for ${shortName(country)} in ${year}. Drag the line onto a point or period in the ${shortName(country)} row.`));
    return;
  }
  list.replaceChildren(
    ...active.map((e) => {
      const card = el("article", "event-card");
      card.style.borderLeftColor = COUNTRY_COLORS[country];
      card.append(el("p", "event-years", yearsLabel(e)), el("h4", "event-title", e.title));
      if (e.description) card.append(el("p", "event-text", e.description));
      // The figures from the report's text for this event, under their own heading.
      if (e.numbers?.length) {
        const box = el("div", "event-numbers");
        const ul = el("ul");
        // "Cotton output: 4.6 (2002) → 7.3 Mt (2003), +59%": the measure in bold, then its figures.
        for (const line of e.numbers) {
          const li = el("li");
          const cut = line.indexOf(": ");
          if (cut > 0 && cut < 60) li.append(el("strong", null, line.slice(0, cut + 1)), ` ${line.slice(cut + 2)}`);
          else li.textContent = line;
          ul.append(li);
        }
        box.append(el("p", "event-numbers-label", "What followed"), ul);
        card.append(box);
      }
      const details = DETAIL_FIELDS.filter(([key]) => e[key]);
      if (details.length) {
        const dl = el("dl", "event-details");
        for (const [key, label] of details) dl.append(el("dt", null, label), el("dd", null, e[key]));
        card.append(dl);
      }
      return card;
    }),
  );
}

// ---------- about this chart (below the chart) ----------

function renderAbout() {
  const def = state.chart;
  $("#chart-about-title").textContent = def.label;
  $("#chart-about-body").replaceChildren(
    ...def.about.map(({ heading, html, steps, note, lead, caveat }) => {
      // The lead is the opening paragraph: larger, no visible heading.
      if (lead) {
        const p = el("p", "chart-about-lead");
        p.innerHTML = html; // trusted copy from charts.js
        return p;
      }
      // Every other block is one row: heading on the left, text on the right.
      const row = el("section", `chart-about-row${caveat ? " is-caveat" : ""}`);
      const body = el("div", "chart-about-text");
      const text = el("p");
      text.innerHTML = html;
      body.append(text);
      if (steps?.length) {
        const list = el("ol", "about-steps");
        for (const step of steps) {
          const item = el("li");
          item.innerHTML = step;
          list.append(item);
        }
        body.append(list);
      }
      if (note) {
        const p = el("p", "about-note");
        p.innerHTML = note;
        body.append(p);
      }
      row.append(el("h4", "chart-about-heading", heading), body);
      return row;
    }),
  );
}

renderLegend();
mountChart();
renderPanel();
renderAbout();
window.__vizReady = true;
