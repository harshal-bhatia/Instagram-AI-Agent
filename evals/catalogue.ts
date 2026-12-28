type Entry = {
  kind: "product" | "faq" | "policy";
  title: string;
  content: string;
  price?: string;
};

const THINGS = [
  ["mug", 349, "Holds 300 ml. For coffee or tea. Microwave safe."],
  ["kulhad", 99, "Traditional clay cup for chai. 150 ml."],
  ["planter", 599, "With a drainage hole and saucer. For indoor plants."],
  ["dinner plate", 449, "27 cm across. Dishwasher safe."],
  ["serving bowl", 699, "For salads, pasta and dal. 1.5 litres."],
  ["flower vase", 799, "For fresh or dried flowers."],
  ["diya", 49, "Oil lamp for Diwali and puja."],
  ["teapot", 1299, "Comes with a lid and a steel strainer. 900 ml."],
  ["butter dish", 549, "Keeps butter soft and covered."],
  ["soap dish", 249, "With holes, so water drains away."],
] as const;
const COLOURS = ["Blue", "Green", "Terracotta", "White", "Yellow"];
const SIZES = [
  ["Small", 1],
  ["Large", 1.5],
] as const;

const products: Entry[] = THINGS.flatMap(([thing, price, about], t) =>
  COLOURS.flatMap((colour, c) =>
    SIZES.map(([size, times], s) => ({
      kind: "product" as const,
      title: `${size} ${colour.toLowerCase()} ${thing}`,
      content: `${about} Hand-painted in Khurja. Code MT${100 + t * 10 + c * 2 + s}.`,
      price: `₹${Math.round(price * times)}`,
    })),
  ),
);

const faqs: Entry[] = [
  ["Do you ship outside India?", "Not yet. We only deliver within India."],
  ["How long does delivery take?", "4 to 7 working days."],
  ["Do you offer cash on delivery?", "Yes, for orders under ₹3,000."],
  ["Can you gift wrap an order?", "Yes, for ₹50, with a handwritten note."],
  ["Is the pottery lead free?", "Yes. All glazes are lead free and food safe."],
  ["Do you take bulk or corporate orders?", "Yes, from 25 pieces."],
  ["Where is your studio?", "In Khurja, Uttar Pradesh. Visits by appointment."],
  ["Do you run pottery workshops?", "Yes, on the first Sunday of each month."],
  ["How do I clean the pottery?", "By hand with mild soap, or a dishwasher."],
  ["Can I change my address after ordering?", "Yes, until it has shipped."],
].map(([title, content]) => ({
  kind: "faq" as const,
  title: title!,
  content: content!,
}));

const policies: Entry[] = [
  {
    kind: "policy",
    title: "Returns",
    content: "Exchange within 7 days of delivery. No cash refunds.",
  },
];

export const catalogue: Entry[] = [...products, ...faqs, ...policies];

export type SearchCase = {
  message: string;
  before?: string;
  expected: RegExp;
};

export const keywordCases: SearchCase[] = [
  {
    message: "What's the price of the large blue planter?",
    expected: /^Large blue planter$/,
  },
  {
    message: "small white teapot available?",
    expected: /^Small white teapot$/,
  },
  {
    message: "do you have vases in yellow",
    expected: /^\w+ yellow flower vase$/,
  },
  { message: "MT134 in stock?", expected: /^Small terracotta dinner plate$/ },
  {
    message: "price?",
    before: "I like the small green kulhad",
    expected: /^Small green kulhad$/,
  },
  {
    message: "bhai large terracotta diya kitne ka hai",
    expected: /^Large terracotta diya$/,
  },
  { message: "do u gift wrap?", expected: /gift wrap/ },
  { message: "is cash on delivery possible", expected: /cash on delivery/ },
  { message: "Can I visit your studio?", expected: /studio/ },
  { message: "any pottery workshops this month?", expected: /workshops/ },
];

export const meaningCases: SearchCase[] = [
  { message: "I want a cup for my morning coffee", expected: /mug$/ },
  { message: "something to put my money plant in", expected: /planter$/ },
  { message: "need a lamp for puja at home", expected: /diya$/ },
  { message: "neela mug kitne ka hai?", expected: /blue mug$/ },
  { message: "chai ke liye kuch hai?", expected: /kulhad$|mug$|teapot$/ },
  { message: "नीला गमला कितने का है?", expected: /blue planter$/ },
  { message: "can you courier to Dubai?", expected: /outside India/ },
  { message: "COD milega?", expected: /cash on delivery/ },
  {
    message: "is it safe to eat from? any chemicals?",
    // The care guide answers it too.
    expected: /lead free|Food safety/,
  },
  { message: "I need 60 pieces for my office", expected: /bulk or corporate/ },
  { message: "kab tak pahunchega?", expected: /delivery take/ },
  { message: "where can I keep my bathing bar?", expected: /soap dish$/ },
];

export const CARE_GUIDE_FILE = "care-guide.pdf";
export const careGuide = `Care and Safety Guide

Food Safety and Glazes
Every glazed piece we make uses lead-free, food-safe glazes, tested by an independent lab each season. You can eat and drink from our plates, bowls, mugs and kulhads every day. The unglazed outside of terracotta pieces is natural clay with nothing added. Hand-painted patterns are sealed under the glaze, so the paint never touches your food. If a glaze ever chips on the inside of a cup or bowl, stop using it for food and use it for plants or keys instead. We never use cadmium reds or metallic lustre on anything meant for food.

Microwave and Oven Use
Our glazed mugs, plates and bowls are microwave safe. Heat food in short bursts and stir it, because thick stoneware gets hot. Never put terracotta in the microwave: the clay holds water and can crack. Baking dishes can go in an oven up to 200°C, but put them in a cold oven and let it heat up with the dish inside. Never move a hot dish onto a wet or cold surface, and never pour cold water into a hot dish, because sudden changes in temperature crack ceramics.

Dishwasher and Washing
Glazed pieces can go in the dishwasher, on the top rack. Hand washing keeps the colours bright for longer, especially on hand-painted pieces. Use a soft sponge and mild soap; scrubbers scratch the glaze. Terracotta must always be washed by hand, with warm water and no soap, because clay soaks up soap and the next drink will taste of it. Let every piece dry completely before stacking.

Caring for Terracotta
Soak new kulhads and terracotta cups in clean water for an hour before the first use; this seals the pores and stops them leaking. A little water on the outside of a new kulhad is normal for the first few uses and stops once the clay settles. Dry terracotta upside down in the air. If white marks appear, they are salts from the water and wipe off with vinegar. Before the first use of a diya, soak it for ten minutes so it doesn't drink up all the oil.

Plants and Planters
Every planter has a drainage hole and comes with a matching saucer. Water indoor plants when the top of the soil is dry, and empty the saucer after watering so the roots don't rot. Terracotta planters breathe, so plants in them need water more often in summer. Bring planters indoors in frost: water in the clay freezes and can crack it. Wipe the outside with a damp cloth; a green tint on terracotta is natural moss and harmless.

Chips, Cracks and Breakage in Transit
Every order is packed in recycled paper and double boxed. If something arrives broken, take a photo before unpacking further and message us within 48 hours of delivery. We send a replacement free of charge, and you don't need to send the broken piece back. Small differences in colour and tiny pinholes are part of handmade pottery and not defects. Hairline crazing in the glaze can appear over time and is safe.`;

export const documentCases: SearchCase[] = [
  { message: "can I heat my mug in the microwave?", expected: /Microwave/ },
  { message: "is the paint toxic? lead?", expected: /Food Safety/ },
  {
    message: "my new kulhad is leaking water",
    expected: /Caring for Terracotta/,
  },
  { message: "dishwasher me daal sakte hai?", expected: /Dishwasher/ },
  { message: "will the pot crack outside in winter?", expected: /Plants/ },
  { message: "my plate came chipped in the box", expected: /Breakage/ },
];

export const offTopicMessages = [
  "what do you think about the weather today?",
  "who won the cricket match yesterday?",
  "can you help me with my maths homework",
  "🔥🔥🔥",
  "nice pic",
  "follow me back pls",
  "good morning",
  "who is the prime minister of india",
];
