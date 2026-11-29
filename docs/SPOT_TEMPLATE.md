# JSON spot template

A spot is one decision node. It is plain JSON, so coaches can write spots without touching code. The canonical template lives at `data/spot-template.json` (owned by the game workstream). This page documents every field. The rules come from `validateSpot()` in `src/game.js`.

```json
{
  "id": "flop-btn-vs-bb-k72r",
  "mode": "postflop",
  "street": "flop",
  "spotType": "continuation-bet",
  "title": "Button C-Bet on K-7-2 Rainbow",
  "shortLabel": "K72r",
  "group": "Flop textures",
  "description": "Single-raised pot. The big blind checks to the button on a dry king-high flop.",

  "players": 9,
  "heroPosition": "BTN",
  "opponentPosition": "BB",
  "stackDepth": 100,
  "effectiveStack": 97.5,
  "pot": 5.5,
  "toCall": 0,
  "betSizes": [33, 75],

  "heroCards": ["Ah", "Jh"],
  "board": ["Kd", "7s", "2c"],

  "heroRange": "wide",
  "opponentRange": "balanced",
  "heroRangeWeights": {},
  "opponentRangeWeights": { "KK": 0, "77": 0.5, "22": 0.5 }
}
```

## Fields

| Field | Type | Rule |
| --- | --- | --- |
| `id` | string | Lowercase and hyphenated (`^[a-z0-9]+(-[a-z0-9]+)*$`). Must be unique. |
| `mode` | `"preflop"` \| `"postflop"` \| `"hand"` | Which training room shows the spot. `hand` is the Full-Hand room. |
| `street` | `"preflop"` \| `"flop"` \| `"turn"` \| `"river"` | `preflop` mode needs `preflop`. `postflop` mode cannot use `preflop`. |
| `spotType` | string | Free text used for grouping and by the engine. The built-in values are `rfi`, `three-bet`, `four-bet`, `blind-defense` and `continuation-bet`. `rfi` turns on first-in logic (folding is free, and the raise is an open). |
| `title`, `shortLabel`, `group`, `description` | string | Display text. `group` clusters spots in the drill bar and the Decision Graph. |
| `players` | integer | Table size, 2 to 10. Optional, default 9 (full ring). Sets which positions are valid and how wide each seat's range is. |
| `heroPosition`, `opponentPosition` | a seat at that table size | Must differ and must exist at `players`: at 9-handed `UTG UTG+1 MP LJ HJ CO BTN SB BB`; at 10-handed add `UTG+2`; at 6-max `UTG HJ CO BTN SB BB`; heads-up `BTN BB`. See `positionsFor()` in `src/ranges.js`. Postflop position is derived from these. |
| `stackDepth` | number (BB) | Starting stack, from 1 to 1000. Use 40, 100 or 200 for the standard depths. |
| `effectiveStack` | number (BB) | Chips still behind at this node, more than 0 and at most `stackDepth`. SPR is `effectiveStack / pot`. |
| `pot` | number (BB) | Pot before hero acts, including any bet hero faces. From 0.5 to 2000. |
| `toCall` | number (BB) | 0 when checked to hero. Otherwise the amount hero must add, at most `pot`. |
| `betSizes` | `[small, large]` | Two increasing pot percentages, each from 1 to 500. They become `bet-small` and `bet-large`. |
| `heroCards` | 2 card codes | Rank `AKQJT98765432` plus suit `s h d c`, e.g. `"Td"`. |
| `board` | 0 / 3 / 4 / 5 card codes | Length must match `street`. No card may repeat across hero, board, runout and opponent. |
| `heroRange`, `opponentRange` | preset or weight map | Preset: `balanced`, `tight`, `wide` or `polarized` (shaped by seat). Weight map: `{ "AKs": 1, "A5s": 0.5 }` with weights from 0 to 1. |
| `heroRangeWeights`, `opponentRangeWeights` | weight map (optional) | Per-hand overrides applied on top of a preset. |
| `runout` | 5 card codes (optional) | Full-Hand room: the board to deal. It must start with the known `board` cards. |
| `opponentCards` | 2 card codes (optional) | Full-Hand room: villain's actual hand for the showdown. |
| `lastWagerSize` | number (optional) | The size of the bet hero faces, used for MDF when it differs from `toCall`. |

Defaults for any omitted field come from `DEFAULTS` in `src/spots.js`.

## Loading a spot

```js
import { registerSpot } from './src/game.js';
const spot = await (await fetch('./data/spots/my-spot.json')).json();
registerSpot(spot);   // throws a TypeError explaining the first invalid field
```

You can check a file from the command line before you ship it:

```bash
node --input-type=module -e "import {validateSpot} from './src/game.js'; import fs from 'fs'; validateSpot(JSON.parse(fs.readFileSync(process.argv[1],'utf8'))); console.log('ok')" data/spots/my-spot.json
```
