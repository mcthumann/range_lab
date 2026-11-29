//! RangeLab solver wrapper. Copyright (C) 2026 RangeLab contributors.
//! Licensed under the GNU AGPL v3 or later. Built on postflop-solver
//! (C) 2022 Wataru Inariba, AGPL-3.0-or-later.
//!
//! One JSON request in, one JSON response out. The subgame is rooted at the
//! start of the current street; `line` replays the actions taken so far on
//! this street, and the hero's node is the node reached after the line.
use postflop_solver::*;
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Clone)]
pub struct Act {
    pub a: String,
    #[serde(default)]
    pub to: i32,
}

#[derive(Deserialize)]
pub struct Sizes {
    pub flop: (String, String),
    pub turn: (String, String),
    pub river: (String, String),
}

#[derive(Deserialize)]
pub struct Request {
    pub board: String,
    pub ranges: (String, String),
    pub pot: i32,
    pub stack: i32,
    pub sizes: Sizes,
    #[serde(default)]
    pub line: Vec<Act>,
    pub hero_player: usize,
    pub hero_hand: String,
    #[serde(default)]
    pub hero_actions: Vec<Act>,
    #[serde(default = "default_iter")]
    pub max_iter: u32,
    #[serde(default = "default_target")]
    pub target_pct: f32,
    #[serde(default)]
    pub compress: bool,
    #[serde(default)]
    pub max_memory_mb: u64,
}
fn default_iter() -> u32 { 300 }
fn default_target() -> f32 { 0.5 }

#[derive(Serialize, Default)]
pub struct Response {
    pub ok: bool,
    pub error: Option<String>,
    pub actions: Vec<(String, i32)>,
    pub strategy: Vec<f32>,
    pub ev: Vec<f32>,
    pub range_strategy: Vec<f32>,
    pub equity: f32,
    pub hand_ev: f32,
    pub exploitability_pct: f32,
    pub iterations: u32,
    pub memory_mb: f64,
}

fn to_action(a: &Act, stack: i32) -> Result<Action, String> {
    Ok(match a.a.as_str() {
        "fold" => Action::Fold,
        "check" => Action::Check,
        "call" => Action::Call,
        "bet" => Action::Bet(a.to),
        "raise" => Action::Raise(a.to),
        "allin" => Action::AllIn(if a.to > 0 { a.to } else { stack }),
        other => return Err(format!("unknown action {other}")),
    })
}

fn name(a: &Action) -> (String, i32) {
    match *a {
        Action::Fold => ("fold".into(), 0),
        Action::Check => ("check".into(), 0),
        Action::Call => ("call".into(), 0),
        Action::Bet(x) => ("bet".into(), x),
        Action::Raise(x) => ("raise".into(), x),
        Action::AllIn(x) => ("allin".into(), x),
        _ => ("other".into(), 0),
    }
}

/// Finds `want` among `have`: exact kind, and for sized actions the closest amount.
/// An all-in request matches the AllIn action whatever its amount.
fn find(have: &[Action], want: &Action) -> Option<usize> {
    let mut best: Option<(usize, i32)> = None;
    for (i, h) in have.iter().enumerate() {
        let d = match (h, want) {
            (Action::Fold, Action::Fold) | (Action::Check, Action::Check) | (Action::Call, Action::Call) => 0,
            (Action::AllIn(_), Action::AllIn(_)) => 0,
            (Action::Bet(x), Action::Bet(y)) | (Action::Raise(x), Action::Raise(y)) => (x - y).abs(),
            (Action::AllIn(x), Action::Bet(y)) | (Action::AllIn(x), Action::Raise(y)) if x == y => 0,
            _ => continue,
        };
        if best.map_or(true, |(_, bd)| d < bd) { best = Some((i, d)); }
    }
    best.map(|(i, _)| i)
}

fn sizes(pair: &(String, String)) -> Result<BetSizeOptions, String> {
    BetSizeOptions::try_from((pair.0.as_str(), pair.1.as_str()))
}

pub fn run(req: &Request) -> Result<Response, String> {
    let b = req.board.as_str();
    if b.len() < 6 || b.len() % 2 != 0 { return Err("board must have 3 to 5 cards".into()); }
    let flop = flop_from_str(&b[0..6])?;
    let turn = if b.len() >= 8 { card_from_str(&b[6..8])? } else { NOT_DEALT };
    let river = if b.len() >= 10 { card_from_str(&b[8..10])? } else { NOT_DEALT };
    let initial_state = if river != NOT_DEALT { BoardState::River } else if turn != NOT_DEALT { BoardState::Turn } else { BoardState::Flop };
    let card_config = CardConfig {
        range: [req.ranges.0.parse()?, req.ranges.1.parse()?],
        flop, turn, river,
    };
    let f = sizes(&req.sizes.flop)?; let t = sizes(&req.sizes.turn)?; let r = sizes(&req.sizes.river)?;
    let tree_config = TreeConfig {
        initial_state,
        starting_pot: req.pot,
        effective_stack: req.stack,
        rake_rate: 0.0,
        rake_cap: 0.0,
        flop_bet_sizes: [f.clone(), f],
        turn_bet_sizes: [t.clone(), t],
        river_bet_sizes: [r.clone(), r],
        turn_donk_sizes: None,
        river_donk_sizes: None,
        add_allin_threshold: 1.5,
        force_allin_threshold: 0.15,
        merging_threshold: 0.1,
    };
    let mut tree = ActionTree::new(tree_config)?;

    // Replay the street so far, adding any action the generic tree lacks.
    let mut line: Vec<Action> = Vec::new();
    for a in &req.line {
        let want = to_action(a, req.stack)?;
        let have = tree.available_actions().to_vec();
        let act = match find(&have, &want) {
            Some(i) if matches!(want, Action::Fold | Action::Check | Action::Call | Action::AllIn(_)) => have[i],
            Some(i) if have[i] == want => have[i],
            _ => { tree.add_action(want)?; want }
        };
        tree.play(act)?;
        line.push(act);
    }
    // Make the hero's node offer exactly the app's actions.
    if !req.hero_actions.is_empty() {
        let wanted: Vec<Action> = req.hero_actions.iter().map(|a| to_action(a, req.stack)).collect::<Result<_, _>>()?;
        let have = tree.available_actions().to_vec();
        for w in &wanted {
            let exists = match w { Action::AllIn(_) => have.iter().any(|h| matches!(h, Action::AllIn(_))), _ => have.contains(w) };
            if !exists { tree.add_action(*w)?; }
        }
        let have = tree.available_actions().to_vec();
        for h in &have {
            let keep = wanted.iter().any(|w| match (w, h) { (Action::AllIn(_), Action::AllIn(_)) => true, _ => w == h });
            if !keep { tree.remove_action(*h)?; }
        }
    }
    tree.back_to_root();

    let mut game = PostFlopGame::with_config(card_config, tree)?;
    let (mem, mem_c) = game.memory_usage();
    let bytes = if req.compress { mem_c } else { mem };
    let memory_mb = bytes as f64 / 1048576.0;
    if req.max_memory_mb > 0 && memory_mb > req.max_memory_mb as f64 {
        return Err(format!("tree needs {memory_mb:.0} MB, limit {} MB", req.max_memory_mb));
    }
    let hero_idx = {
        let hand = req.hero_hand.as_str();
        if hand.len() != 4 { return Err("hero hand must be 4 chars".into()); }
        let c1 = card_from_str(&hand[0..2])?; let c2 = card_from_str(&hand[2..4])?;
        let (lo, hi) = if c1 < c2 { (c1, c2) } else { (c2, c1) };
        game.private_cards(req.hero_player).iter().position(|&(a, b)| (a, b) == (lo, hi))
            .ok_or_else(|| "hero hand is not in hero range (or blocked by board)".to_string())?
    };
    game.allocate_memory(req.compress);

    let target = req.pot as f32 * req.target_pct / 100.0;
    let mut expl = compute_exploitability(&game);
    let mut iters = 0;
    while iters < req.max_iter && expl > target {
        solve_step(&game, iters);
        iters += 1;
        if iters % 10 == 0 || iters == req.max_iter { expl = compute_exploitability(&game); }
    }
    finalize(&mut game);

    // Walk to the hero's node.
    for act in &line {
        let have = game.available_actions();
        let i = have.iter().position(|h| h == act).ok_or("line not found after solve")?;
        game.play(i);
    }
    if game.current_player() != req.hero_player || game.is_terminal_node() || game.is_chance_node() {
        return Err("line does not end at a hero decision".into());
    }
    game.cache_normalized_weights();
    let actions = game.available_actions();
    let n = game.private_cards(req.hero_player).len();
    let strat = game.strategy();
    let evd = game.expected_values_detail(req.hero_player);
    let w = game.normalized_weights(req.hero_player).to_vec();
    let wsum: f32 = w.iter().sum();
    let range_strategy = (0..actions.len()).map(|k| {
        if wsum <= 0.0 { 0.0 } else { (0..n).map(|h| strat[k * n + h] * w[h]).sum::<f32>() / wsum }
    }).collect();
    Ok(Response {
        ok: true,
        error: None,
        actions: actions.iter().map(name).collect(),
        strategy: (0..actions.len()).map(|k| strat[k * n + hero_idx]).collect(),
        ev: (0..actions.len()).map(|k| evd[k * n + hero_idx]).collect(),
        range_strategy,
        equity: game.equity(req.hero_player)[hero_idx],
        hand_ev: game.expected_values(req.hero_player)[hero_idx],
        exploitability_pct: expl / req.pot as f32 * 100.0,
        iterations: iters,
        memory_mb,
    })
}

pub fn run_json(input: &str) -> String {
    let resp = match serde_json::from_str::<Request>(input) {
        Err(e) => Response { error: Some(format!("bad request: {e}")), ..Default::default() },
        Ok(req) => run(&req).unwrap_or_else(|e| Response { error: Some(e), ..Default::default() }),
    };
    serde_json::to_string(&resp).unwrap()
}

// ---- WebAssembly ABI: alloc a buffer, write UTF-8 JSON, call solve, read result ----
static mut OUT: Vec<u8> = Vec::new();

#[no_mangle]
pub extern "C" fn rl_alloc(len: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(len);
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

#[no_mangle]
pub unsafe extern "C" fn rl_free(ptr: *mut u8, len: usize) {
    drop(Vec::from_raw_parts(ptr, 0, len));
}

/// Solves the request at (ptr, len). Returns a pointer to the JSON result; its length is `rl_out_len()`.
#[no_mangle]
pub unsafe extern "C" fn rl_solve(ptr: *const u8, len: usize) -> *const u8 {
    let input = std::str::from_utf8(std::slice::from_raw_parts(ptr, len)).unwrap_or("");
    let out = run_json(input).into_bytes();
    let o = &mut *std::ptr::addr_of_mut!(OUT);
    *o = out;
    o.as_ptr()
}

#[no_mangle]
pub unsafe extern "C" fn rl_out_len() -> usize { (*std::ptr::addr_of!(OUT)).len() }
