const FALLBACK = "#5c574f";

/** Golden-angle hues for crops missing from crop-colors.json. */
function goldenColor(index) {
  return `hsl(${((index * 137.508) % 360).toFixed(1)} 48% 36%)`;
}

/** @param {string[]} cropOrder @param {Record<string, string>} fromFile */
export function buildCropColors(cropOrder, fromFile = {}) {
  return new Map(cropOrder.map((crop, index) => [crop, fromFile[crop] ?? goldenColor(index)]));
}

export function cropColor(crop, colorMap) {
  return colorMap.get(crop) ?? FALLBACK;
}
