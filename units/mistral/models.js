/**
 * omelette-fleet :: units/mistral/models.js
 * The Mistral (Vibe) model catalog, its effort allowlist and the cheat-sheet —
 * the single source the unit renders into both Vibe homes (units/mistral/home.mjs).
 *
 * Ids are ours, Vibe aliases once prefixed (vibeAlias); `vendorName` is theirs.
 * Effort is Vibe's per-model `thinking`, so it is baked into the alias, as agy
 * bakes it into the id: one entry per (model, thinking level), grouped by
 * `family`, and `resolveAlias` (home.mjs) moves a call's `effort` within one.
 *
 * READ 2026-11-06 (Vibe 3.1.0, `export.json` → `config.models`, operator on
 * the plan, Keychain login): for Large 4, the two GLMs and Medium 3.5, vendor
 * names, display names, thinking levels and the prices below are Vibe's own
 * catalog entries — `priceIn` / `priceOut` are what Vibe prices a run at
 * ($/M tokens), 0 for Large 4 and GLM-5.3 Flash.
 * That catalog is server-pushed into a feature-flag cache, not a documented
 * file: a fresh `VIBE_HOME` does not have it, and Vibe then ran
 * `mistral-medium-3.5` in place of the requested Large 4 with one notice line
 * (probe 5). The homes therefore carry this list (probe 6), and Vibe's
 * ModelConfig defaults `input_price` / `output_price` to 0.0, so the rendered
 * entries carry the prices too — without them `--max-price` never trips on a
 * priced row. The same defaults
 * would run every entry at temperature 0.2 with no compaction threshold, so
 * each carries the server catalog's `temperature` (1.0) and, for Large 4 and
 * the two GLMs, its `auto_compact_threshold` (800000) — the configuration the
 * replay ran under (there `mistral-medium-3.5` collided with Vibe's built-in
 * default, whose values won; a prefixed alias collides with nothing).
 *
 * READ 2026-12-18 (Vibe 3.2.1, its model catalog cache): the two Mistral 5
 * rows, `mistral-5-0-flash` and `mistral-5-0-nano`, both preview — vendor
 * names, thinking levels (low | high | max), temperature 1.0 and
 * `auto_compact_threshold` 400000 are that catalog's. It carries no prices any
 * more, so their prices are the list's (docs.mistral.ai, inference pricing,
 * read 2026-12-18), and so is GLM-5.3's cached rate ($0.14, read again 2026-12-22 at
 * docs.mistral.ai/inference/pricing; the catalog cache still carries no price). The
 * replay's "Vibe est. $2.84" (0.40 M fresh, 8.00 M cached, 45 k out) was priced by the
 * catalog of its day, about $0.26 per 1M cached; at the rates rendered now it is $1.88.
 *
 * WHAT THE CAP MEASURES — `priceCached` is rendered as `cached_input_price` on
 * every priced row that has one (Vibe 3.2.1's ModelConfig reads the key; unset,
 * Vibe bills cached tokens at `input_price` — on GLM-5.3's replay, thinking
 * high, 8.00 M of its 8.40 M input tokens were cached). Vibe
 * prices each completion — fresh input at `input_price`, cached input at
 * `cached_input_price`, output at `output_price` — adds it to the run's total,
 * and starts no further completion once that total reaches `--max-price`; the
 * completion in flight finishes, so a run can end a little past the cap. The
 * cap thus measures what the run costs at these prices; `cost_usd` stays Vibe's
 * estimate, and the console's Usage page is the bill. Medium 3.5's cached rate
 * is the one in Vibe 3.2.1's built-in config (vibe_schema.py): the list has none.
 *
 * `onPlan`: true when a run of the row is on the plan — Large 4 and GLM-5.3
 * Flash at $0 in Vibe's catalog; GLM-5.3, Medium 3.5 and the two Mistral 5
 * rows drawing on the plan's monthly Vibe allowance (docs.mistral.ai,
 * subscriptions, read 2026-12-18) — null when unknown.
 *
 * Zero deps. Plain ESM (.js).
 */

/**
 * @typedef {Object} MistralModel
 * @property {string} id          the unit's model id; Vibe sees it behind a prefix (vibeAlias, home.mjs)
 * @property {string} label       rendered as `display_name`
 * @property {'large'|'flash-5'|'nano-5'|'glm-flash'|'glm'|'medium'} family
 * @property {'low'|'medium'|'high'|'max'|'off'} effort
 * @property {string} vendorName  rendered as `name`
 * @property {'low'|'medium'|'high'|'max'|'off'} thinking  rendered as `thinking` (omitted for off)
 * @property {number} priceIn     $/M input tokens, rendered as `input_price` (Vibe's catalog, else the list)
 * @property {number} priceOut    $/M output tokens, rendered as `output_price` (Vibe's catalog, else the list)
 * @property {number} [priceCached]  $/M cached input tokens, rendered as `cached_input_price` when set (the list, else Vibe's built-in config)
 * @property {true|false|null} onPlan
 * @property {number} temperature  rendered as `temperature`
 * @property {number} [autoCompactThreshold]  rendered as `auto_compact_threshold` when set
 * @property {string} tier        'balanced' | 'cheap' | 'named'
 * @property {string} useFor
 * @property {string} avoid
 */

const LARGE = {
  family: 'large', vendorName: 'mistral-large-4-0', priceIn: 0, priceOut: 0, onPlan: true, tier: 'balanced',
  temperature: 1.0, autoCompactThreshold: 800000,
};
const LARGE_PRICE = '$0 / $0 per 1M tokens on the plan (Vibe catalog, read 2026-11-06; list $0.70 in / $2.10 out).';
const LARGE_UNMEASURED =
  'Not measured on our task — the replay numbers are thinking high. Never a source of record: the session rules every finding.';

const FLASH = {
  family: 'glm-flash', vendorName: 'zai-glm-5-3-flash', priceIn: 0, priceOut: 0, onPlan: true, tier: 'cheap',
  temperature: 1.0, autoCompactThreshold: 800000,
};
const FLASH_PRICE = '$0 / $0 per 1M tokens on the plan (Vibe catalog, read 2026-11-06).';
const FLASH_AVOID =
  'Pointers drift, verify: 2 of its 4 pointers on the replay were off. Never a sole source for a security finding.';

/** What a priced row's run draws on, and what its `cost_usd` and `maxPrice` are. */
const ON_ALLOWANCE =
  'Its runs draw on the plan\'s monthly Vibe allowance (docs.mistral.ai, subscriptions, read 2026-12-18); `cost_usd` is Vibe\'s estimate at these prices, ' +
  'and `maxPrice` is a stop for a runaway run, not a bill; past the allowance, with pay-as-you-go on, a run is billed.';
/** A routing word in an entry is advice: the unit runs any catalog id a call or `mistral.model` names. */
const NOT_ENFORCED = 'a routing rule the code does not enforce: the unit runs it when `model` or `mistral.model` names it';

const MISTRAL5_LIST = '(docs.mistral.ai, read 2026-12-18; Vibe\'s catalog carries no price).';
const MISTRAL5_PREVIEW = 'A preview, measured by one run: every finding is a candidate until the session has checked it.';
const MISTRAL5_UNMEASURED = 'Not measured on our task at this level, and a preview: every finding is a candidate until the session has checked it.';
const FLASH5_MEASURED =
  'Measured on our task (the 2026-10-20 audit replayed on the 1.7.1 snapshot, read-only, one run, 2026-12-18): 7 findings, 3 of the 6 keys, ' +
  '0 wrong claims, 0 drifted pointers, 3.6 min, Vibe est. $0.18. ';
const NANO5_MEASURED =
  'Measured on our task (same replay, 2026-12-18): 5 findings, 2 of the 6 keys, 0 wrong claims, 1.8 min, Vibe est. $0.08. ';

const FLASH5_EVAL =
  'On the review evals (2026-12-18, 18 calls, thinking high): 6 of 8 public bugs, 4 of 22 key defects, 19 findings on the three controls, ' +
  `2 fabricated findings — so not the second security review (${NOT_ENFORCED}). `;
const NANO5_EVAL =
  'On the review evals (2026-12-18, 18 calls, thinking high): 4 of 8 public bugs, 3 of 22 key defects, 4 fabricated findings — so no security sweep. ';

const FLASH5 = {
  family: 'flash-5', vendorName: 'mistral-5-0-flash', priceIn: 0.21, priceCached: 0.025, priceOut: 0.6, onPlan: true, tier: 'cheap',
  temperature: 1.0, autoCompactThreshold: 400000,
};
const FLASH5_PRICE = '$0.21 in / $0.025 cached / $0.60 out per 1M tokens, the list ' + MISTRAL5_LIST + ' ' + ON_ALLOWANCE;
const FLASH5_ABOUT =
  'Mistral 5 Flash, preview: "Built for agentic and coding tasks, with a 1M-token context" (Vibe\'s catalog); ' +
  'Artificial Analysis Index v5.0.2 40.4, at max, the vendor\'s post (mistral.ai/news/mistral-5, 2026-12-17).';

const NANO5 = {
  family: 'nano-5', vendorName: 'mistral-5-0-nano', priceIn: 0.105, priceCached: 0.0125, priceOut: 0.3, onPlan: true, tier: 'cheap',
  temperature: 1.0, autoCompactThreshold: 400000,
};
const NANO5_PRICE = '$0.105 in / $0.0125 cached / $0.30 out per 1M tokens, the list ' + MISTRAL5_LIST + ' ' + ON_ALLOWANCE;
const NANO5_ABOUT =
  'Mistral 5 Nano, preview: "Built for high-volume, cost- and latency-sensitive tasks such as chat, classification and extraction" ' +
  '(Vibe\'s catalog); Artificial Analysis Index v5.0.2 35.6, at max, the vendor\'s post (mistral.ai/news/mistral-5, 2026-12-17).';
const NANO5_ALONE = `A security review or sweep — ${NOT_ENFORCED}. `;
const NANO5_AVOID = NANO5_ALONE + MISTRAL5_UNMEASURED;

const GLM = {
  family: 'glm', vendorName: 'zai-glm-5-3', priceIn: 1.4, priceCached: 0.14, priceOut: 4.4, onPlan: true, tier: 'named',
  temperature: 1.0, autoCompactThreshold: 800000,
};
const GLM_PRICE =
  '$1.40 in / $4.40 out per 1M tokens (Vibe catalog, read 2026-11-06), $0.14 cached (the list, docs.mistral.ai, read 2026-12-18). ' + ON_ALLOWANCE;
const GLM_AVOID =
  `A routine run: one of the two dearest rows on the allowance, with Medium 3.5 — a named route, ${NOT_ENFORCED}.`;

const MEDIUM = {
  family: 'medium', vendorName: 'mistral-vibe-cli-latest', priceIn: 1.5, priceCached: 0.15, priceOut: 7.5, onPlan: true, tier: 'named',
  temperature: 1.0,
};
const MEDIUM_PRICE =
  '$1.50 in / $7.50 out per 1M tokens (Vibe catalog, read 2026-11-06), $0.15 cached (Vibe 3.2.1\'s built-in config). ' +
  ON_ALLOWANCE;
const MEDIUM_AVOID =
  'A routine run: deprecated 2026-10-31, retires 2027-04-30, replacement Large 4 (Mistral\'s models overview) — a named route, ' +
  `${NOT_ENFORCED}.`;

/** @type {MistralModel[]} */
export const MISTRAL_MODELS = [
  {
    id: 'mistral-large-4-0-3',
    label: 'Mistral Large 4',
    ...LARGE,
    effort: 'high',
    thinking: 'high',
    useFor:
      'THE UNIT DEFAULT, thinking high: security review (`mistral_security_review`) and repro (`mistral_security_repro`). ' + LARGE_PRICE + ' ' +
      'Measured on our task (the 2026-10-20 audit replayed on the 1.7.1 snapshot, read-only tools, one run): 9 findings, 3 of the 6 keys, ' +
      '0 wrong claims, 0 drifted pointers, 12.6 min, 4.65 M tokens at $0 on the plan; with a sandboxed shell (probe 7) it confirmed key #6 by ' +
      'running it, which no read-only arm found.',
    avoid:
      'Taking a finding as ruled: on the replay 3 of its 9 findings were documented behaviour, and on the review evals of 2026-12-18 3 findings in 18 calls cited behaviour that is not in the code (5 of 8 public bugs found). Never a source of record — the session rules every finding.',
  },
  {
    id: 'mistral-large-4-0-3-medium',
    label: 'Mistral Large 4 (thinking medium)',
    ...LARGE,
    effort: 'medium',
    thinking: 'medium',
    useFor: 'Large 4 at thinking medium: a faster pass of the same review. ' + LARGE_PRICE,
    avoid: LARGE_UNMEASURED,
  },
  {
    id: 'mistral-large-4-0-3-low',
    label: 'Mistral Large 4 (thinking low)',
    ...LARGE,
    effort: 'low',
    thinking: 'low',
    useFor: 'Large 4 at thinking low: a quick sweep of one area. ' + LARGE_PRICE,
    avoid: LARGE_UNMEASURED,
  },
  {
    id: 'mistral-5-0-flash',
    label: 'Mistral 5 Flash (Preview)',
    ...FLASH5,
    effort: 'high',
    thinking: 'high',
    useFor: 'Sweeps over a large tree and a quick second opinion, thinking high. ' + FLASH5_MEASURED + FLASH5_EVAL + FLASH5_ABOUT + ' ' + FLASH5_PRICE,
    avoid: MISTRAL5_PREVIEW,
  },
  {
    id: 'mistral-5-0-flash-low',
    label: 'Mistral 5 Flash (Preview, thinking low)',
    ...FLASH5,
    effort: 'low',
    thinking: 'low',
    useFor: 'Mistral 5 Flash at thinking low: a quicker sweep over a large tree. ' + FLASH5_PRICE,
    avoid: MISTRAL5_UNMEASURED,
  },
  {
    id: 'mistral-5-0-flash-max',
    label: 'Mistral 5 Flash (Preview, thinking max)',
    ...FLASH5,
    effort: 'max',
    thinking: 'max',
    useFor: 'Mistral 5 Flash at thinking max, the level its Index was run at: a deeper second opinion. ' + FLASH5_ABOUT + ' ' + FLASH5_PRICE,
    avoid: MISTRAL5_UNMEASURED,
  },
  {
    id: 'mistral-5-0-nano',
    label: 'Mistral 5 Nano (Preview)',
    ...NANO5,
    effort: 'high',
    thinking: 'high',
    useFor: 'Extraction, classification and triage of many small files, thinking high. ' + NANO5_MEASURED + NANO5_EVAL + NANO5_ABOUT + ' ' + NANO5_PRICE,
    avoid: NANO5_ALONE + 'Pointers drift, verify: 2 of its 5 on the replay were a line off. ' + MISTRAL5_PREVIEW,
  },
  {
    id: 'mistral-5-0-nano-low',
    label: 'Mistral 5 Nano (Preview, thinking low)',
    ...NANO5,
    effort: 'low',
    thinking: 'low',
    useFor: 'Mistral 5 Nano at thinking low: the cheapest pass of extraction, classification and triage. ' + NANO5_PRICE,
    avoid: NANO5_AVOID,
  },
  {
    id: 'mistral-5-0-nano-max',
    label: 'Mistral 5 Nano (Preview, thinking max)',
    ...NANO5,
    effort: 'max',
    thinking: 'max',
    useFor: 'Mistral 5 Nano at thinking max, the level its Index was run at: deeper extraction, classification and triage. ' + NANO5_ABOUT + ' ' + NANO5_PRICE,
    avoid: NANO5_AVOID,
  },
  {
    id: 'zai-glm-5-3-flash',
    label: 'GLM-5.3 Flash',
    ...FLASH,
    effort: 'high',
    thinking: 'high',
    useFor:
      'The cheap sweep and second opinion, thinking high. ' + FLASH_PRICE + ' Measured on our task (same replay): 4 findings, 2 of the 6 keys, ' +
      '0 wrong claims, 18.6 min.',
    avoid: FLASH_AVOID,
  },
  {
    id: 'zai-glm-5-3-flash-low',
    label: 'GLM-5.3 Flash (thinking low)',
    ...FLASH,
    effort: 'low',
    thinking: 'low',
    useFor: 'GLM-5.3 Flash at thinking low: the cheapest sweep. ' + FLASH_PRICE,
    avoid: FLASH_AVOID,
  },
  {
    id: 'zai-glm-5-3-flash-max',
    label: 'GLM-5.3 Flash (thinking max)',
    ...FLASH,
    effort: 'max',
    thinking: 'max',
    useFor: 'GLM-5.3 Flash at thinking max: a deeper free second opinion. ' + FLASH_PRICE,
    avoid: FLASH_AVOID,
  },
  {
    id: 'glm-5-3',
    label: 'GLM-5.3',
    ...GLM,
    effort: 'high',
    thinking: 'high',
    useFor:
      'Named route: a second opinion, thinking high. ' + GLM_PRICE + ' Measured on our task (same replay): 6 findings, 3 of the 6 keys, ' +
      '0 wrong claims, 16.7 min, Vibe est. $2.84 (the console was not read).',
    avoid: GLM_AVOID,
  },
  {
    id: 'glm-5-3-low',
    label: 'GLM-5.3 (thinking low)',
    ...GLM,
    effort: 'low',
    thinking: 'low',
    useFor: 'Named route: GLM-5.3 at thinking low. ' + GLM_PRICE,
    avoid: GLM_AVOID,
  },
  {
    id: 'glm-5-3-max',
    label: 'GLM-5.3 (thinking max)',
    ...GLM,
    effort: 'max',
    thinking: 'max',
    useFor: 'Named route: GLM-5.3 at thinking max. ' + GLM_PRICE,
    avoid: GLM_AVOID,
  },
  {
    id: 'mistral-medium-3.5',
    label: 'Mistral Medium 3.5',
    ...MEDIUM,
    effort: 'high',
    thinking: 'high',
    useFor:
      'Named route, thinking high. ' + MEDIUM_PRICE + ' Vibe 3.1.0\'s own default and its SILENT FALLBACK TARGET: a home without the plan\'s ' +
      'catalog ran it in place of the requested Large 4 (probe 5).',
    avoid:
      MEDIUM_AVOID + ' An answer that reports this model when another was requested is the fallback, not an answer.',
  },
  {
    id: 'mistral-medium-3.5-off',
    label: 'Mistral Medium 3.5 (thinking off)',
    ...MEDIUM,
    effort: 'off',
    thinking: 'off',
    useFor: 'Named route: Mistral Medium 3.5 without thinking. ' + MEDIUM_PRICE,
    avoid: MEDIUM_AVOID,
  },
];

/**
 * The `effort` arg's allowlist: the thinking levels a call may ask for. `off`
 * is not one — it exists only as the named `mistral-medium-3.5-off` alias.
 */
export const EFFORTS = ['low', 'medium', 'high', 'max'];

export const GUIDE =
  'Pick by task, not by name; the routing below is advice — the unit runs any id here that a call or `mistral.model` names. ' +
  'mistral-large-4-0-3 (thinking high) = THE UNIT DEFAULT for security review and repro. ' +
  'Measured on our task (the 2026-10-20 audit replayed on the 1.7.1 snapshot, read-only tools, one run): 9 findings, 3 of 6 keys, ' +
  '0 wrong claims, 0 drifted pointers, 12.6 min, $0 on the plan. zai-glm-5-3-flash = a free sweep and second opinion whose pointers ' +
  'drift — verify them. mistral-5-0-flash = sweeps over a large tree and a quick second opinion; mistral-5-0-nano = ' +
  'extraction, classification and triage of many small files, not a review; both previews, on the same replay at thinking high: Flash 7 findings, 3 of 6 keys, 3.6 min, est. $0.18; ' +
  'Nano 5 findings, 2 of 6 keys, 2 pointers a line off, 1.8 min, est. $0.08 (Artificial Analysis Index v5.0.2 at max, the vendor\'s post: Flash 40.4, Nano 35.6). On the review evals of 2026-12-18 (18 calls each, thinking high): public bugs found, of 8 — Flash 6, Large 4 5, Nano 4; fabricated findings — 2, 3, 4. glm-5-3 and mistral-medium-3.5 are named ' +
  'routes; mistral-medium-3.5 is deprecated (retires 2027-04-30) and Vibe\'s silent fallback target. Billing: Large 4 and GLM-5.3 ' +
  'Flash were $0 in Vibe\'s catalog (read 2026-11-06); GLM-5.3, Medium 3.5 and the Mistral 5 rows draw on the plan\'s monthly Vibe allowance ' +
  '(docs.mistral.ai, read 2026-12-18), priced as each entry says, cached input at its own rate where one is published. `cost_usd` is Vibe\'s estimate at ' +
  'those prices and `maxPrice` a stop for a runaway run, not a bill; past the allowance, with pay-as-you-go on, a run is billed; the console\'s Usage page is the bill. Effort is baked into the ' +
  'alias: `effort` moves within the model\'s family to the levels it offers (Large 4 low | medium | high; the GLMs and Mistral 5 ' +
  'low | high | max); a level the family lacks keeps the alias. Omit `model` to keep the unit default.';
