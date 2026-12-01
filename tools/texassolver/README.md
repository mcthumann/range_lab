# TexasSolver cross-check

RangeLab solves live turn and river spots with b-inary/postflop-solver
(compiled to WebAssembly in `solver/`). This tool solves the same spots with
[TexasSolver](https://github.com/bupticybee/TexasSolver) (AGPL-3.0, console
branch, rev 02c8021) and compares the strategies, so a bug or convergence
problem in either engine shows up as a disagreement.

TexasSolver stays offline. It is a native C++ program, so it is used as a
reference to check postflop-solver, not shipped to the browser.

## Latest result (2026-12-01)

Both engines solved each spot to 0.1% of the pot. Trees: bets of 50% and
100% pot plus all-in, raises all-in only, on every street.

| Spot | OOP first action, largest range gap | IP after check, largest range gap | Average per-combo difference |
| --- | --- | --- | --- |
| River, dry Q-J-2-7-3 | 0.0 pts | 1.8 pts | 0.0% / 2.2% |
| River, flush completes | 1.1 pts | 0.5 pts | 3.7% / 2.0% |
| River, paired board | 0.4 pts | 1.7 pts | 5.3% / 3.2% |
| Turn, dry Q-J-2-7 | 0.0 pts | 0.6 pts | 0.0% / 2.2% |
| Turn, monotone draw | 2.4 pts | 0.3 pts | 2.9% / 4.2% |

"Range gap" is the largest difference in how often the whole range takes one
action, in percentage points. "Per-combo difference" is half the summed
absolute difference between the two strategies for each combo, weighted by
reach. Differences of a few percent are expected: at 0.1% exploitability a hand
that is indifferent between two actions can mix them in different ratios. Full
numbers are in `report.json`.

## Rerun

```sh
# TexasSolver console build (the CMake build also needs submodules; this does not)
git clone --depth 1 -b console https://github.com/bupticybee/TexasSolver ts
find ts/src -name '*.cpp' ! -path '*pybind*' ! -path '*experimental*' ! -name CfrSolver.cpp ! -name console.cpp > srcs.txt
g++ -std=c++17 -O3 -fopenmp -w -Its/include -Its/ext/fmt/include $(cat srcs.txt) ts/src/console.cpp \
  ts/ext/fmt/src/format.cc ts/ext/fmt/src/os.cc -o console_solver

# postflop-solver dump
(cd solver && cargo build --release --example crosscheck)

node tools/texassolver/crosscheck.mjs tools/texassolver/spots.json \
  solver/target/release/examples/crosscheck ./console_solver ts/resources /tmp/xc > tools/texassolver/report.json
```

Pass TexasSolver's `resources` folder explicitly. Without
`resources/compairer`, TexasSolver does not fail: it scores every showdown as a
tie and returns a meaningless strategy. The script refuses to run without it.
