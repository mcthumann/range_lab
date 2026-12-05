# RangeLab · Probability-first NLHE cash game trainer

RangeLab teaches No-Limit Hold'em cash games at a **6-max table** by default, with support for 2 to 10 players. Its live action distribution shows how cards, bets, position, stack depth, and ranges change the strategy mix.

Play at the [standalone RangeLab website](https://mcthumann.github.io/range_lab/). See the [GitHub Pages and accounts setup](docs/github-pages.md) to deploy it or connect Supabase.

> **About the numbers.** The strategy panel labels its source. Built-in play uses preflop chart estimates, a limited postflop DCFR subgame, and a live WebAssembly solver for eligible heads-up turn and river spots. Multiway postflop uses an approximation. Simulator opponents use separate rules. Matching PioSolver, GTO+, or TexasSolver data can be loaded through a [solver dataset](docs/SOLVER_DATA.md).

## The table

Every training room is played at an overhead poker table: seats around an oval, your seat always at the bottom, the dealer button, bet chips in front of each seat, the board and the pot in the middle.

- **Table size.** 2 to 10 players (heads-up, 6-max, full ring and so on), set in **Settings**. Positions follow the table size: `UTG, UTG+1, UTG+2, MP, LJ, HJ, CO, BTN, SB, BB` at 10-handed, down to `BTN, BB` heads-up (the button posts the small blind).
- **Opponents.** Every opponent uses the **Balanced** simulator profile by default. Change styles for the whole table in Settings or click a seat to change it individually.
- **Card colors.** The four-color deck is the default, with blue diamonds and green clubs so suits are easier to distinguish at a glance. You can switch to the traditional two-color deck in Settings.
- **Player summary.** See possible leaks, strengths, and drills alongside the sample sizes and recorded table settings. Generate an AI explanation on a supported browser or through a configured coaching endpoint.
- **Pre-action questions.** RangeLab asks one question at most. It prioritizes equity when a call closes the action or the postflop price is close to estimated equity. Otherwise a voluntary opponent action can prompt a range read. Both questions use the simulated player's line, wager sizes and style as evidence. Each question type can be switched off in Settings.
- **Review, then resume.** Read the review for your action, then continue to watch the table respond. In Full Hand, after a missed action or sizing you can keep your choice or play the recommendation. Your original choice counts toward your training results.
- **Opponent actions.** Watch each seat light up with its action and wager before the pot moves or the next card is dealt. **Speed** in Settings adjusts the pace. Press Space to skip a replay and N for a new hand.
- **New hands.** Each deal gives you fresh hole cards and a random seat.
- **Feel.** Cards are dealt around the table, chips slide out for bets and get swept into the pot at the end of each street, folded hands are mucked, and the pot is pushed to the winner. After each decision a verdict (Good, In the mix, Mistake) pops over the felt. The corner of the table shows your current streak of in-strategy decisions, your best streak, and your accuracy this session.
- **Keys and sound.** Press 1–4 to take an action, N (or Enter once a hand is over) for a new hand, and Space to skip the replay. Quiet table sounds (cards, chips, verdicts) can be switched off with the speaker button.

## Rooms

| Room | What happens |
| --- | --- |
| **Preflop Room** | Simple on purpose. You get a random seat and hand, the players before you act, and you make one preflop decision. You're graded against the live distribution, and the room shows the rest of the preflop action. |
| **Postflop Room** | You watch the preflop action play out with your seat taking the model's best line (assumed optimal, marked *optimal* in the log), then you take over from the flop to the end of the hand. |
| **Full-Hand Room** | A full random hand from your first preflop decision to showdown. Every one of your decisions is graded. |
| **Coach** | A Socratic tutor that knows your game. It opens with your biggest leak and a hand from your own play, asks what you were thinking before it shows anything, works out the numbers with you, then shows the strategy, the range and where the spot sits on the decision map. No timers or scores. It replaces the Decision Graph tab; the full map opens from the Coach. See [docs/COACH.md](docs/COACH.md). |
| **Player Profile** | First visits start with hand-history import from PokerStars, GGPoker, ACR, Ignition, 888, PartyPoker or PokerNow. Files are parsed locally. Imported hands can suggest a 50/50 drill and show the hands that prompted it. Practice first and a separate sample session are also available. |

The **Action distribution** shows frequency, EV, and the change from the previous decision. **Why this strategy** explains the action trade-off. Expand **Decision factors** to inspect context and tested shifts. **Edit scenario** opens a live preview for changing cards, bets, or ranges. **Similar spot** repeats the situation with a nearby hand and names the card that changed. **50/50 mix** blends the original pattern and lookalikes whose best line or size changes. **Compare the change** opens a comparison from the same strategy source when one flips the most-used action. The [training review](docs/POKER_TRAINING_REVIEW.md) records playtest findings and follow-up priorities.

During play, the distribution, coaching, ranges, and scenario editor open after the decision is committed. **Continue hand** closes that review before the next decision.

**Raise** opens an empty raise-to control. The review reveals the best tested size, the difference in big blinds, and the estimated EV gap after the player confirms.

Postflop decisions in multiway pots are estimated against the main opponent (the last aggressor, or the player with the most chips in front). That is an approximation.

## Run it

Use Node 24 to match the deployment and test environment. There are no dependencies to install.

```bash
npm start            # serves the app at http://127.0.0.1:4173
npm run build        # copies the static site into dist/
node --test tests/*.test.mjs   # runs the test suite
```

The app is plain ES modules, so you can also open it from any static file server. Use `?room=preflop|postflop|hand|coach|profile` to open a room (`graph` still opens the full decision map). Add `&speed=0` for instant replay in the opening room.

## Project layout

```
index.html, manifest.webmanifest, sw.js  App shell, PWA manifest, offline service worker
styles.css                               Design tokens (:root), base layout, sidebar, Player Profile
explorer.css                             Scenario Editor modal, 13×13 range matrix, Decision Graph
table.css                                Overhead table, container-query (cqw) cards/chips/seats, Map view
training.css                             Action frequency bars, coaching copy, decision factor disclosures
app-shell.css                            Mobile/PWA touch ergonomics, iOS safe areas, 5-tab bottom bar
polish.css                               Unified type scale & fixed-rect table geometry across device tiers
coach.css                                Coach tab: chat, inline cards, Your game panel
src/
  app.js                                 Main controller, state S, live simulator playback, event delegator
  ranges.js                              13×13 hand grid, 2–10 seat action order, seat-adjusted presets
  spots.js                               Bundled library of 14 canonical preflop & postflop spots
  game.js                                Spot schema validation, legal actions, immutable street transitions
  strategy.js                            Equity Monte Carlo, solver dispatch, force reasons, sizing curves
  preflop-gto.js                         Exact 169×169 preflop Nash solver tables (RFI, vs-open, vs-3bet/4bet)
  cfr-solver.js                          In-browser heads-up postflop Discounted CFR (DCFR) subgame solver
  real-solver.js                         Async Web Worker client for the Rust/WASM postflop-solver engine
  solver-worker.js                       Web Worker hosting solver/rangelab_solver.wasm
  sizing-stops.js                        Standard pot-% bet stops & Ganzfried–Sandholm action translation
  simulation.js                          Multi-way table simulator, seeded deals, 6 opponent archetypes
  table.js                               Overhead table & hand-log renderer (diff-driven card/chip animations)
  ui.js                                  Pure HTML renderers for sidebar, headers, distribution, coaching
  explorer.js                            Scenario Editor modal, Range Matrix tab, Decision Graph Study/My play
  graph.js                               Decision map (opened from the Coach) & mini-map renderer
  knowledge-graph.js                     30-node NLHE curriculum graph, edges, personal hand-history overlay
  practice.js                            Lookalike drill generator & 50/50 mixed-practice queue builder
  profile-practice.js                    Personal leak-targeted drill selector for imported hand histories
  coach-profile.js                       Coach: player profile (leaks, strengths, trends, lesson history)
  coach-curriculum.js                    Coach: idea, ways of reasoning and Socratic replies per spot
  coach-lessons.js                       Coach: next lesson, teaching hand, solver facts, lesson state machine
  coach-voice.js                         Coach: plug-in point for model voices and the number check
  coach-ui.js                            Coach tab renderer
  pre-act-questions.js                   Pre-decision range & pot-odds/equity prompts and grading
  range-recap.js                         End-of-hand street-by-street range narrowing recap
  verdict.js                             On-felt verdict burst badge & compact coaching verdict card
  hand-history.js                        Multi-site hand-history parser (7 sites) & statistical leak detector
  profile-ui.js                          Player Profile dashboard, upload gate, KPI rings, drill launcher
  sound.js                               Synthesized WebAudio table sound effects (zero audio asset files)
  pwa.js                                 Service worker registration & standalone PWA install prompt
data/
  spot-template.json                     JSON spot template
  solver-examples/                       Example solver node exports + a converted dataset (illustrative)
  sample-hands/                          Sample hand history for the Player Profile room
tools/solver-import.mjs                  Converts solver node exports into a RangeLab dataset
tests/                                   node:test suites for every engine layer
docs/                                    Architecture, spot schema, solver data, extension guide
```

## Multi-device & iPhone / iOS app readiness

RangeLab is built as a zero-dependency, offline-capable ES module web application that adapts across four responsive tiers (`app-shell.css`, `polish.css`) and is ready for standalone iOS Home Screen installation or native iPhone/iPad packaging via Capacitor / `WKWebView`:

- **Portrait Phones (`<= 760px`)**: Compact top brand bar, fixed 5-tab bottom navigation bar respecting `env(safe-area-inset-bottom)`, and bottom-sheet raise sizing controls.
- **Sideways Landscape Phones (`orientation: landscape` and `max-height: 560px`)**: 60px left icon rail, full-height table on the left, and action controls stacked on the right.
- **Tablets (`761px–1099px`)**: 44px touch-safe targets and a 2-column post-hand analysis modal.
- **Laptops & Desktops (`>= 921px × 561px` and `>= 1100px`)**: Fullscreen borderless table (`100dvh`-fitted) with floating corner HUD/log and a 3-column non-scrolling `Hand Analysis` modal.
- **iOS WebKit & Native WebView Compatibility**: Uses `viewport-fit=cover`, `100dvh` dynamic viewport sizing, user-activation-gated WebAudio (`src/sound.js`), `ArrayBuffer`-based WASM instantiation (`src/solver-worker.js`), and `try/catch`-guarded `localStorage` persistence.

## iPhone and iPad app

The App Store app is this same web app, bundled with Capacitor so it runs offline and collects no data. See [docs/IOS.md](docs/IOS.md) to build it (needs a Mac with Xcode) and [docs/PRIVACY.md](docs/PRIVACY.md) for how hand privacy is enforced and how to check it yourself.

## Solver

Heads-up **turn and river** decisions are solved live by [postflop-solver](https://github.com/b-inary/postflop-solver) (Wataru Inariba, discounted CFR, no card abstraction), compiled to WebAssembly (`solver/rangelab_solver.wasm`, 1.5 MB) and run in a background worker (`src/solver-worker.js`). A turn solve takes about a second, a river well under one. Grading, the probability bar and the bet/raise size guide read its output through `solverProvider` (`src/real-solver.js`). If you act before a solve finishes, grading waits up to 8 s for it.

Not solved live, so the built-in engine answers: **flops** (about a minute and 350 MB even with one bet size, too big for a browser), **preflop** (169-hand charts) and **multiway pots** (the solver is heads-up only). The subgame starts at the beginning of the current street and replays the street's line exactly; ranges are the seats' position/profile ranges and are not narrowed by earlier streets. An imported PioSolver/GTO+/TexasSolver dataset still wins where it matches.

Rebuild the WebAssembly file (needs Rust): `cd solver && cargo build --release --lib --target wasm32-unknown-unknown`, then copy `target/wasm32-unknown-unknown/release/rangelab_solver.wasm` to `solver/`.

## License

RangeLab is licensed under the **GNU Affero General Public License v3 or later** (see `LICENSE`), because it includes postflop-solver, which is AGPL-3.0-or-later. What that means when the app is hosted publicly:

- The static build includes a source archive with the app, build scripts, and Rust solver wrapper. The Settings dialog links to that archive. The pinned upstream solver is declared in `solver/Cargo.toml`.
- Keep the license and copyright notices (`LICENSE`, `solver/LICENSE`, the headers in `solver/src/lib.rs`, `src/real-solver.js`, `src/solver-worker.js`).
- Changes you host must be published too. It does not have to be non-commercial, but it has to stay open source.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the layers, how data flows between them, and the module contracts.
- [docs/SPOT_TEMPLATE.md](docs/SPOT_TEMPLATE.md): every field of the JSON spot template, with validation rules and examples.
- [docs/SOLVER_DATA.md](docs/SOLVER_DATA.md): plugging in PioSolver / GTO+ outputs and a live LLM coaching endpoint.
- [docs/IOS.md](docs/IOS.md): the App Store build, release steps, and open decisions.
- [docs/PRIVACY.md](docs/PRIVACY.md): the hand-privacy promise, how it is enforced, and how to verify it.
- [docs/EXTENDING.md](docs/EXTENDING.md): recipes for adding opponent profiles, spots, solver datasets, actions and UI panels.
- [COLLABORATION.md](COLLABORATION.md): who owns which files while several agents work in this folder.
