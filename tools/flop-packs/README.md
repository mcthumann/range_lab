# Flop packs

Flops are too large to solve live in a browser, so RangeLab's flop drill boards are solved
ahead of time with the same engine the live turn and river solver uses:
[b-inary/postflop-solver](https://github.com/b-inary/postflop-solver) (AGPL-3.0-or-later),
through `solver/examples/flop_pack.rs`. `src/flop-packs.js` serves the result,
`data/solver-packs/flop-srp-6max-100bb.json`, to the solver router.

## What it covers

The four flop c-bet drills (dry, connected, paired and monotone boards), 6-max, 100 BB,
zero rake. Ranges, pot, stack and bet sizes come from the app itself, exactly as the live
solver would build them, so a drill decision matches a record. Each record stores every
combo's strategy and EV at two decisions: the out-of-position player's first action and the
in-position player's action after a check. A board with the same ranks and a different suit
pattern that maps onto a solved board also matches.

Tree: flop bets of 33% and 75% pot (RangeLab's default buttons), raises of 65% pot, one 60%
bet on the turn and one 75% bet on the river, each with a 65% raise, and all-in where the
solver adds it. Every board was solved to at most 0.2% of the pot in exploitability, so a
match grades at three bars.

| Drill | Board | Players | Exploitability | Iterations |
| --- | --- | --- | --- | --- |
| Dry flop | Qd 7s 2c | CO vs BB | 0.189% | 230 |
| Connected flop | Jd Td 9c | BTN vs BB | 0.195% | 320 |
| Paired flop | 8s 8d 3c | BTN vs BB | 0.198% | 330 |
| Monotone flop | Js 8s 3s | BTN vs BB | 0.195% | 240 |

Anything else on the flop (other boards, other pots or ranges, a bet already made, multiway
pots) falls back to the sampled in-browser estimate.

## Rebuilding

```sh
(cd solver && cargo build --release --features native --example flop_pack)
node tools/flop-packs/build.mjs solver/target/release/examples/flop_pack data/solver-packs/flop-srp-6max-100bb.json
```

Each board takes about 6 to 9 GB of memory and 6 to 20 minutes on four cores. Pass spot ids
after the output path to solve other drill spots.
