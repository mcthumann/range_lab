//! Offline flop solve for RangeLab's flop packs. Reads one JSON spot on stdin and prints,
//! for each requested node, every combo's strategy and EV. Built with `--features native`
//! so it solves on all cores. Licensed under the GNU AGPL v3 or later, like postflop-solver.
use postflop_solver::*;
use serde::Deserialize;
use std::io::Read;

#[derive(Deserialize)]
struct Act { a: String, #[serde(default)] to: i32 }

#[derive(Deserialize)]
struct NodeReq { line: Vec<Act>, #[serde(default)] actions: Vec<Act> }

#[derive(Deserialize)]
struct Req {
    board: String,
    ranges: (String, String),
    pot: i32,
    stack: i32,
    sizes: [(String, String); 3],
    nodes: Vec<NodeReq>,
    max_iter: u32,
    target_pct: f32,
}

fn to_action(a: &Act, stack: i32) -> Action {
    match a.a.as_str() {
        "fold" => Action::Fold,
        "check" => Action::Check,
        "call" => Action::Call,
        "bet" => Action::Bet(a.to),
        "raise" => Action::Raise(a.to),
        "allin" => Action::AllIn(stack),
        other => panic!("unknown action {other}"),
    }
}

fn label(a: &Action) -> serde_json::Value {
    match *a {
        Action::Fold => serde_json::json!(["fold", 0]),
        Action::Check => serde_json::json!(["check", 0]),
        Action::Call => serde_json::json!(["call", 0]),
        Action::Bet(x) => serde_json::json!(["bet", x]),
        Action::Raise(x) => serde_json::json!(["raise", x]),
        Action::AllIn(x) => serde_json::json!(["allin", x]),
        _ => serde_json::json!(["other", 0]),
    }
}

fn main() {
    let mut s = String::new();
    std::io::stdin().read_to_string(&mut s).unwrap();
    let q: Req = serde_json::from_str(&s).unwrap();
    let b = q.board.as_str();
    let card_config = CardConfig {
        range: [q.ranges.0.parse().unwrap(), q.ranges.1.parse().unwrap()],
        flop: flop_from_str(&b[0..6]).unwrap(), turn: NOT_DEALT, river: NOT_DEALT,
    };
    let opt = |i: usize| BetSizeOptions::try_from((q.sizes[i].0.as_str(), q.sizes[i].1.as_str())).unwrap();
    let tree_config = TreeConfig {
        initial_state: BoardState::Flop,
        starting_pot: q.pot,
        effective_stack: q.stack,
        rake_rate: 0.0, rake_cap: 0.0,
        flop_bet_sizes: [opt(0), opt(0)],
        turn_bet_sizes: [opt(1), opt(1)],
        river_bet_sizes: [opt(2), opt(2)],
        turn_donk_sizes: None, river_donk_sizes: None,
        add_allin_threshold: 1.5, force_allin_threshold: 0.15, merging_threshold: 0.1,
    };
    let mut tree = ActionTree::new(tree_config).unwrap();
    // Give each requested node exactly the app's actions.
    for node in &q.nodes {
        tree.back_to_root();
        for a in &node.line { tree.play(to_action(a, q.stack)).unwrap(); }
        if node.actions.is_empty() { continue; }
        let wanted: Vec<Action> = node.actions.iter().map(|a| to_action(a, q.stack)).collect();
        for w in &wanted {
            let have = tree.available_actions().to_vec();
            let exists = match w { Action::AllIn(_) => have.iter().any(|h| matches!(h, Action::AllIn(_))), _ => have.contains(w) };
            if !exists { tree.add_action(*w).unwrap(); }
        }
        for h in tree.available_actions().to_vec() {
            let keep = wanted.iter().any(|w| match (w, &h) { (Action::AllIn(_), Action::AllIn(_)) => true, _ => *w == h });
            if !keep { tree.remove_action(h).unwrap(); }
        }
    }
    tree.back_to_root();
    let mut game = PostFlopGame::with_config(card_config, tree).unwrap();
    let (mem, _) = game.memory_usage();
    eprintln!("memory {:.0} MB", mem as f64 / 1048576.0);
    game.allocate_memory(false);
    let t = std::time::Instant::now();
    let target = q.pot as f32 * q.target_pct / 100.0;
    let mut expl = compute_exploitability(&game);
    let mut iters = 0;
    while iters < q.max_iter && expl > target {
        solve_step(&game, iters);
        iters += 1;
        if iters % 10 == 0 { expl = compute_exploitability(&game); eprintln!("it {iters}: {:.3}% of pot", expl / q.pot as f32 * 100.0); }
    }
    finalize(&mut game);
    let mut nodes = Vec::new();
    for node in &q.nodes {
        game.back_to_root();
        for a in &node.line {
            let want = to_action(a, q.stack);
            let i = game.available_actions().iter().position(|h| match (h, &want) { (Action::AllIn(_), Action::AllIn(_)) => true, _ => *h == want }).unwrap();
            game.play(i);
        }
        game.cache_normalized_weights();
        let player = game.current_player();
        let actions = game.available_actions();
        let cards = game.private_cards(player).to_vec();
        let n = cards.len();
        let strat = game.strategy();
        let evd = game.expected_values_detail(player);
        let w = game.normalized_weights(player).to_vec();
        let mut hands = serde_json::Map::new();
        for (h, &(c1, c2)) in cards.iter().enumerate() {
            if w[h] <= 0.0 { continue; }
            let key = format!("{}{}", card_to_string(c2).unwrap(), card_to_string(c1).unwrap());
            let f: Vec<f64> = (0..actions.len()).map(|k| (strat[k * n + h] as f64 * 1000.0).round() / 10.0).collect();
            let ev: Vec<f64> = (0..actions.len()).map(|k| (evd[k * n + h] as f64).round() / 100.0).collect();
            hands.insert(key, serde_json::json!({ "f": f, "ev": ev }));
        }
        nodes.push(serde_json::json!({ "player": player, "actions": actions.iter().map(label).collect::<Vec<_>>(), "hands": hands }));
    }
    println!("{}", serde_json::json!({
        "exploitabilityPct": ((expl / q.pot as f32 * 100.0) as f64 * 1000.0).round() / 1000.0,
        "iterations": iters, "seconds": t.elapsed().as_secs(), "nodes": nodes,
    }));
}
