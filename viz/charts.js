/**
 * The charts offered in the top-left dropdown.
 * Each one picks a value series per country from the loaded data, and carries the
 * "About this chart" text shown under the chart (`about`: blocks of { heading, html }).
 * Numbers inside the text are wrapped in <span class="num"> so they render in the sans.
 * To add a chart: add an entry here (and its data file in ../data if new).
 *
 * "About this chart" order, most important first:
 *   lead (no heading)  -> what the chart measures, in one or two sentences
 *   reading blocks      -> how to read it, then what it shows
 *   method blocks       -> how it is calculated (optional numbered `steps` and a `note`)
 *   caveat (last)       -> what it doesn't show, set small and muted
 * Block options: `lead: true`, `caveat: true`, `steps: [...]`, `note`.
 */
const index = (v, { axis } = {}) => (axis ? String(Math.round(v)) : v.toFixed(1));
const n = (text) => `<span class="num">${text}</span>`;
/** 1,200,000 -> "1.2M" (axis) or "1.2 million t" (value). */
function amount(unit) {
  const short = (v) => {
    const a = Math.abs(v);
    const trim = (x) => String(+x.toFixed(a >= 1e7 && a < 1e9 ? 0 : 1));
    if (a >= 1e9) return [trim(v / 1e9), "B", "billion"];
    if (a >= 1e6) return [trim(v / 1e6), "M", "million"];
    if (a >= 1e3) return [trim(v / 1e3), "k", "thousand"];
    return [trim(v), "", ""];
  };
  return (v, { axis } = {}) => {
    if (axis) {
      const [num, suffix] = short(v);
      return `${num}${suffix}`;
    }
    const m = Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)} million` : Math.round(v).toLocaleString("en-US");
    return `${m} ${unit}`;
  };
}

/**
 * "Nitrogen on cropland": three-country line chart from data/nitrogen.json (FAOSTAT cropland nutrient
 * budget, kg of nitrogen per hectare of cropland, 1961–2023). `views` switch the measure; app.js adds up
 * each view's `add` items and takes away its `minus` items.
 */
const NITROGEN_ADDED = ["Mineral fertilizers", "Manure applied", "Biological fixation", "Atmospheric deposition", "Seed"];
const NITROGEN_REMOVED = ["Crop harvest removal", "Crop residue removal"];
const kgN = (v, { axis } = {}) => (axis ? String(Math.round(v)) : `${v.toFixed(1)} kg/ha`);
export const NITROGEN_CHART = {
  id: "nitrogen",
  label: "Nitrogen on cropland (fertilizer use)",
  format: kgN,
  views: [
    {
      key: "mineral",
      button: "Mineral fertilizer",
      add: ["Mineral fertilizers"],
      yTitle: "kg of nitrogen per hectare of cropland",
      method: "Nitrogen applied as mineral (chemical) fertilizer, kg per hectare of cropland",
      statLabel: "mineral fertilizer nitrogen",
    },
    {
      key: "added",
      button: "All nitrogen added",
      add: NITROGEN_ADDED,
      yTitle: "kg of nitrogen per hectare of cropland",
      method: "All nitrogen added to cropland: fertilizer, manure, fixation by crops, rain and dust, seed (kg/ha)",
      statLabel: "nitrogen added, all sources",
    },
    {
      key: "surplus",
      button: "Left in the soil",
      add: NITROGEN_ADDED,
      minus: NITROGEN_REMOVED,
      yTitle: "kg of nitrogen per hectare of cropland",
      method: "Nitrogen added minus what harvests and crop residues take away: the surplus left in the soil (kg/ha)",
      statLabel: "nitrogen left in the soil",
    },
  ],
  about: [
    {
      lead: true,
      heading: "What it measures",
      html: `How much nitrogen goes onto each hectare of farmland in a year. Nitrogen is the nutrient crops
        need most, and <strong>mineral fertilizer</strong> such as urea is the main way farmers add it. The
        switch also shows all the nitrogen added from every source, and how much is
        <strong>left in the soil</strong> after the harvest.`,
    },
    {
      heading: "How to read it",
      html: `Each line is kilograms of nitrogen per hectare of cropland, so countries of very different
        sizes compare directly. In 1961 all three used almost no fertilizer: ${n("1.6 kg")} per hectare in
        India and Brazil, ${n("6.8")} in China. By 2023 India used ${n("109 kg")} and Brazil
        ${n("87")}. China peaked at ${n("232 kg")} in 2013 and has since cut back to ${n("199")}, after
        its 2015 plan for zero growth in fertilizer use.`,
    },
    {
      heading: "Where the nitrogen comes from",
      html: `Besides fertilizer, nitrogen comes from manure, from crops like soybeans and beans whose roots
        pull it out of the air (fixation), from rain and dust, and from seed. Brazil adds much of its
        nitrogen through fixation: ${n("191 kg")} per hectare in 2023, more than twice its fertilizer,
        thanks to its soybeans. The panel shows the full breakdown for the selected country and year.`,
    },
    {
      heading: "Left in the soil",
      html: `This view takes away what the harvest and crop residues carry off. What remains is a surplus:
        some stays in the soil, but much washes into rivers and groundwater or escapes into the air, where
        it pollutes water and adds to climate change. A small surplus keeps soils fertile; a large one
        means fertilizer is being wasted.`,
    },
    {
      caveat: true,
      heading: "What it doesn’t show",
      html: `These are national averages from FAOSTAT’s cropland nutrient budget. Use varies hugely between
        regions and crops: irrigated rice and wheat fields in north-west India get far more than rain-fed
        land. Phosphorus and potassium, the other main nutrients, are not shown here.`,
    },
  ],
};

/**
 * "People working in agriculture": three-country line chart from data/people.json (FAOSTAT). `views`
 * switch between the number of farm workers (2000–2023) and output per worker (1991–2024); each view
 * names its `table` in people.json and has its own format.
 */
const millionsOf = (v, { axis } = {}) => (axis ? String(Math.round(v)) : `${v.toFixed(1)} million`);
const usd = (v, { axis } = {}) => (axis ? `$${Math.round(v).toLocaleString("en-US")}` : `$${Math.round(v).toLocaleString("en-US")}`);
export const PEOPLE_CHART = {
  id: "farm-workers",
  label: "People working in agriculture",
  views: [
    {
      key: "workers",
      button: "Farm workers",
      table: "workers",
      format: millionsOf,
      yTitle: "people working in agriculture (millions)",
      method: "People working in agriculture itself (crops, livestock, fishing, forestry), millions, 2000–2023",
      statLabel: "people working in agriculture",
      // On the chart: India's 2020 jump, when COVID-19 lockdowns sent city workers back to their villages.
      annotations: [{ series: "India", year: 2020, lines: ["COVID-19: +17 million", "back to villages and farms"], dx: -14, dy: 104 }],
    },
    {
      key: "output",
      button: "Output per worker",
      table: "valuePerWorker",
      format: usd,
      yTitle: "value added per worker (US$, 2015 prices)",
      method: "Agricultural value added per worker, constant 2015 US dollars, 1991–2024",
      statLabel: "value added per farm worker",
    },
  ],
  about: [
    {
      lead: true,
      heading: "What it shows",
      html: `How many people work in farming itself in each country, and how much each of them produces.
        As countries grow richer, people usually leave the land for factory and city jobs, while the
        farmers who stay produce more each.`,
    },
    {
      heading: "How to read it",
      html: `On <strong>Farm workers</strong>, each line is millions of people. China’s farm workforce
        halved, from ${n("360 million")} in 2000 to ${n("170 million")} in 2023, as people moved to the
        cities and land was rented to bigger farms. India’s slipped to ${n("202 million")} in 2019, then jumped to
        ${n("219 million")} in 2020 and reached ${n("246 million")} by 2023.
        Brazil’s is far smaller, ${n("10")} to ${n("8 million")}, so its line runs along the bottom.`,
    },
    {
      heading: "India and COVID-19",
      html: `When India locked down in March 2020, factories, building sites and city shops closed overnight,
        and millions of migrant workers walked, cycled or rode trucks hundreds of kilometres back to their
        home villages. With no other work, many turned to the family farm: the number of people working in
        agriculture rose by ${n("17 million")} in a single year, from ${n("202 million")} in 2019 to
        ${n("219 million")} in 2020, reversing two decades of people leaving farming. Output per worker
        fell at the same time, from ${n("$2,122")} to ${n("$2,033")}, because more people were sharing the
        same land. Many did not go back to the cities, and by 2023 farming employed ${n("246 million")}.`,
    },
    {
      heading: "Output per worker",
      html: `This view divides the value farming adds to the economy by the number of farm workers, at
        2015 prices so inflation is taken out. Between 1991 and 2024 it rose from ${n("$2,900")} to
        ${n("$12,800")} in Brazil and from ${n("$950")} to ${n("$8,400")} in China, but only from
        ${n("$955")} to ${n("$2,100")} in India, where farms are small and many people share the work.`,
    },
    {
      heading: "India’s women farmers",
      html: `Select India in the panel to see workers by sex. Women working in farming fell from
        ${n("78 million")} in 2000 to about ${n("61 million")} in the late 2010s, then rose to
        ${n("96 million")} by 2023, while the number of men stayed between ${n("137")} and
        ${n("150 million")}.`,
    },
    {
      caveat: true,
      heading: "What it doesn’t show",
      html: `People working in agriculture are counted from FAOSTAT’s agrifood-system employment, minus
        food processing, trade, transport and services. It counts people whose main job is farming, so
        family members who help part-time may be missed, especially women.`,
    },
  ],
};

/**
 * "Top crops": one stacked bar per country for the year on the dotted line, top 10 or top 20 crops by
 * production or area harvested (data/crops-by-country.json), biggest crop at the bottom.
 * kind "bars" = no time axis: drawn above a timeline-only strip.
 */
export const BAR_CHART = {
  id: "top-crops",
  kind: "bars",
  label: "Top crops, by production or area",
  method: ({ metric, topN, year }) =>
    `Each country’s top ${topN} crops by ${metric === "area" ? "area harvested (hectares)" : "production (tonnes)"}, ${year}`,
  about: [
    {
      lead: true,
      heading: "What it shows",
      html: `What each country grows most, in the year on the dotted line: one bar per country, made of its
        top ${n("10")} or top ${n("20")} crops stacked from the biggest at the bottom to the smallest at the
        top. Switch between <strong>production</strong> (tonnes) and <strong>area harvested</strong>
        (hectares).`,
    },
    {
      heading: "How to read it",
      html: `A taller bar means more in total, and a thicker block means a bigger crop. Beside each country’s
        name is how much of its <strong>whole</strong> harvest the bar covers: in 2024 Brazil’s top
        ${n("20")} crops made up ${n("98.2%")} of its production, China’s only ${n("82.3%")}, because China
        grows a much wider mix. Hover a block to see the country’s full ranked list.`,
    },
    {
      heading: "Using the chart",
      html: `Drag the dotted line or press play to change the year. The legend lists the crops found in all
        three bars; hover one to pick it out in every bar.`,
    },
    {
      caveat: true,
      heading: "What it doesn’t show",
      html: `Tonnes favour heavy, watery crops: Brazil’s sugar cane outweighs all its grains together, though
        grains feed far more people per tonne. Rice is weighed as harvested (paddy).`,
    },
  ],
};

/**
 * "Yield and exports (Country)": one chart per country from data/area-yield-export.json (the country's
 * top 20 export crops). kind "bubbles" = years along the bottom (shared with the event timeline),
 * yield up the side (linear, from 0), one bubble per crop per year sized by export value (1000 USD).
 */
const BUBBLE_STORIES = {
  Brazil: `Brazil’s soybeans earned ${n("$6.9 million")} from exports in 1961 and ${n("$42.9 billion")} in
    2024, while their yield rose from ${n("1,127")} to ${n("3,147 kg")} per hectare: the biggest bubble on
    the chart grew from almost nothing.`,
  "China (mainland)": `China’s biggest export crop is <strong>garlic</strong> (${n("$3.2 billion")} in 2024),
    followed by tea and mandarins. Its staples, rice, wheat and maize, mostly stay at home to feed its
    people, so they are small or missing here.`,
  India: `India’s top raw export crops in 2024 were tobacco (${n("$1.4 billion")}), dried chillies
    (${n("$1.3 billion")}) and coffee (${n("$1.1 billion")}), alongside spices and tea: high-value crops
    grown on small areas.`,
};
const BUBBLE_GAPS = {
  India: ` India’s rice is missing: it is exported milled, which counts as a processed product.`,
};
const kgPerHa = (v, { axis } = {}) => (axis ? Math.round(v).toLocaleString("en-US") : `${Math.round(v).toLocaleString("en-US")} kg/ha`);

export function bubbleCharts(bubbleData, shortName) {
  return Object.entries(bubbleData.countries).map(([country, crops]) => {
    const name = shortName(country);
    const missing = crops.filter((c) => !c.plottable).map((c) => c.name);
    return {
      id: `bubbles-${name.toLowerCase()}`,
      kind: "bubbles",
      country,
      crops,
      label: `Yield and exports: ${name}`, // shown as the "About this chart" title
      method: `${name}’s top 20 export crops, every year 1961–2024: yield up the side, bubble size = export value`,
      yTitle: "yield (kg per hectare)",
      statLabel: "export value, top crops",
      format: kgPerHa,
      about: [
        {
          lead: true,
          heading: "What it shows",
          html: `${name}’s top ${n("20")} export crops, every year from 1961 to 2024. Each bubble is one crop
            in one year: <strong>higher</strong> means more harvested from each hectare (yield), and a
            <strong>bigger</strong> bubble means the crop earned more from exports that year. Use the
            Brazil / China / India toggle to switch country.`,
        },
        {
          heading: "How to read it",
          html: `The bubbles in the year on the dotted line are drawn solid; the other years stay faint so the
            whole history shows at once. Bubble <strong>area</strong> grows with export value, measured in
            US dollars of each year, so it is not adjusted for inflation. Hover a bubble for its figures
            and to trace that crop across the years; click one, or a crop in the panel, to pick it out.`,
        },
        { heading: `${name} in brief`, html: BUBBLE_STORIES[country] ?? "" },
        {
          caveat: true,
          heading: "What it doesn’t show",
          html: `${missing.length ? `Some top exports are processed products with no yield of their own, so they
            cannot be placed on the chart: ${missing.join(", ")}.` : "Every top export crop has yield data."}${BUBBLE_GAPS[country] ?? ""}
            Yields differ hugely by crop: fruit and vegetables weigh far more per hectare than grains or spices,
            so compare a crop with itself over time rather than with other crops.`,
        },
      ],
    };
  });
}

/**
 * Scatterplots over time: one dot per crop per country per year, from the top-20 tables in
 * data/crops-by-country.json. kind "points" = years along the bottom (shared with the event
 * timeline), value up the side on a log scale; the panel lists the year's top 20 for one country.
 */
export const POINT_CHARTS = [
  {
    id: "production-scatter",
    kind: "points",
    measure: "production",
    label: "Crop production, top 20 crops",
    method: "Production of each country’s top 20 crops, every year 1961–2024 (tonnes)",
    yTitle: "production (tonnes)",
    statLabel: "top 20 crops by production",
    format: amount("t"),
    about: [
      {
        lead: true,
        heading: "What it shows",
        html: `How many tonnes of each of its <strong>top 20 crops</strong> a country harvested, every
          year from 1961 to 2024. Each dot is one crop in one year; Brazil’s are circles, China’s squares
          and India’s triangles.`,
      },
      {
        heading: "How to read it",
        html: `Further up means more tonnes. The dots in the year on the dotted line are drawn strong; the
          other years stay faint so you can see the whole history at once. Hover a dot to see the crop
          and to trace it across every year.`,
      },
      {
        heading: "The biggest crops set the scale",
        html: `The scale starts at ${n("0")}, so heights compare directly: a dot twice as high is twice the
          tonnes. The biggest crops tower over the rest: Brazil grew about ${n("782 million tonnes")} of
          sugar cane in 2023, while most crops are under ${n("50 million")} and sit near the bottom. Search
          for a crop, or click one in the panel, to pick it out.`,
      },
      {
        caveat: true,
        heading: "What it doesn’t show",
        html: `Only each country’s top 20 crops of that year are plotted, so a crop can appear or vanish as
          it enters or leaves the top 20. Heavy, watery crops such as sugar cane weigh far more than grains
          for the same land. Rice is weighed as harvested (paddy).`,
      },
    ],
  },
  {
    id: "area-scatter",
    kind: "points",
    measure: "area",
    label: "Area harvested, top 20 crops",
    method: "Area harvested for each country’s top 20 crops, every year 1961–2024 (hectares)",
    yTitle: "area harvested (hectares)",
    statLabel: "top 20 crops by area harvested",
    format: amount("ha"),
    about: [
      {
        lead: true,
        heading: "What it shows",
        html: `How much land each of its <strong>top 20 crops</strong> was harvested from, every year from
          1961 to 2024. Each dot is one crop in one year; Brazil’s are circles, China’s squares and India’s
          triangles.`,
      },
      {
        heading: "How to read it",
        html: `Further up means more hectares. The dots in the year on the dotted line are drawn strong;
          the other years stay faint so you can see the whole history at once. Hover a dot to see the crop
          and to trace it across every year.`,
      },
      {
        heading: "The biggest crops set the scale",
        html: `The scale starts at ${n("0")}, so heights compare directly: a dot twice as high is twice the
          land. A few staple crops cover most of the land: India’s rice covered
          ${n("50.5 million hectares")} in 2024, while a country’s 20th crop can cover well under
          ${n("1 million")} and sits near the bottom. Search for a crop, or click one in the panel, to pick it out.`,
      },
      {
        caveat: true,
        heading: "What it doesn’t show",
        html: `Only each country’s top 20 crops of that year are plotted, so a crop can appear or vanish as
          it enters or leaves the top 20. Land that carries two harvests in one year is counted twice.`,
      },
    ],
  },
];

export const CHARTS = [
  {
    id: "gpin-pc",
    label: "Production per person (GPIN per capita)",
    method: "Gross Production Index Number per capita, agriculture (2014–2016 = 100)",
    yTitle: "index (2014–2016 = 100)",
    statLabel: "GPIN per capita",
    values: (data, country) => data.gpinPerCapita[country],
    format: index,
    about: [
      {
        lead: true,
        heading: "What it measures",
        html: `How much food and farm produce a country grows <strong>for each person</strong> living
          there, and how that has changed since 1961. It counts everything the farms produce: grain,
          fruit, vegetables, cotton, milk, meat, eggs and so on. It is a <strong>price-weighted
          index</strong>: each product is valued at fixed world prices, and the result is shown against
          a base of ${n("100")}.`,
      },
      {
        heading: "How to read it",
        html: `Each country’s average for 2014–2016 is set to ${n("100")}. A value of ${n("50")} means
          the country produced half as much per person as it did then; ${n("120")} means a fifth more.
          Each country is compared only with itself, so the lines show how fast each one
          <strong>grew</strong>, not which one produces more: India and Brazil both reaching
          ${n("100")} does not mean they produce the same amount.`,
      },
      {
        heading: "Why per capita",
        html: `A country’s total harvest can grow a lot while each person gets little more, if the
          population grows almost as fast. Dividing by the number of people shows how much is really
          produced <strong>for each person</strong>, which makes countries of very different sizes
          easier to compare. Between 1961 and 2024 India’s farm output grew ${n("6.2×")}, but its
          population more than tripled, so output per person grew only ${n("1.9×")}. Brazil’s grew
          ${n("2.9×")} per person (${n("8.3×")} in total) and China’s ${n("4.8×")}
          (${n("10.5×")} in total).`,
      },
      {
        heading: "How it is calculated",
        html: `The Food and Agriculture Organization works it out in four steps:`,
        steps: [
          `Take how many tonnes of each product the country produced that year.`,
          `Multiply each one by its average world price in 2014–2016, turning tonnes into money
            (tonnes × price).`,
          `Add them all up and divide the total by the population.`,
          `Compare the result with the country’s 2014–2016 average, set to ${n("100")}.`,
        ],
        note: `<strong>Why prices?</strong> Tonnes of rice and tonnes of milk can’t be added together,
          but once each is turned into money, they can. This also means a tonne of coffee counts for
          more than a tonne of potatoes. The 2014–2016 (average) prices are used for all years, 1961
          to 2024, so the total only rises when farms produce more, not when prices go up due to
          inflation.`,
      },
      {
        caveat: true,
        heading: "What it doesn’t show",
        html: `It measures what is grown, not what people eat. Food that is exported, wasted or fed to
          animals is still counted.`,
      },
    ],
  },
];
