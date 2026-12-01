//! Cross-check dump: solves a postflop spot with postflop-solver and prints
//! per-combo strategies at the root (OOP) and after an OOP check (IP).
use postflop_solver::*;
use std::io::Read;

fn sizes(s: &str, r: &str) -> BetSizeOptions { BetSizeOptions::try_from((s, r)).unwrap() }

fn dump(game: &mut PostFlopGame, player: usize) -> serde_json::Value {
    game.cache_normalized_weights();
    let acts: Vec<String> = game.available_actions().iter().map(|a| format!("{a:?}")).collect();
    let cards = game.private_cards(player).to_vec();
    let n = cards.len();
    let strat = game.strategy();
    let w = game.normalized_weights(player).to_vec();
    let ev = game.expected_values(player);
    let mut hands = serde_json::Map::new();
    for (h, &(a, b)) in cards.iter().enumerate() {
        if w[h] <= 0.0 { continue; }
        let key = format!("{}{}", card_to_string(a).unwrap(), card_to_string(b).unwrap());
        let s: Vec<f32> = (0..acts.len()).map(|k| strat[k * n + h]).collect();
        hands.insert(key, serde_json::json!({"w": w[h], "s": s, "ev": ev[h]}));
    }
    serde_json::json!({"actions": acts, "hands": hands})
}

fn main() {
    let mut s = String::new();
    std::io::stdin().read_to_string(&mut s).unwrap();
    let q: serde_json::Value = serde_json::from_str(&s).unwrap();
    let b = q["board"].as_str().unwrap();
    let flop = flop_from_str(&b[0..6]).unwrap();
    let turn = if b.len() >= 8 { card_from_str(&b[6..8]).unwrap() } else { NOT_DEALT };
    let river = if b.len() >= 10 { card_from_str(&b[8..10]).unwrap() } else { NOT_DEALT };
    let initial_state = if river != NOT_DEALT { BoardState::River } else if turn != NOT_DEALT { BoardState::Turn } else { BoardState::Flop };
    let card_config = CardConfig {
        range: [q["oop"].as_str().unwrap().parse().unwrap(), q["ip"].as_str().unwrap().parse().unwrap()],
        flop, turn, river,
    };
    let bet = q["bet"].as_str().unwrap();
    let raise = q["raise"].as_str().unwrap();
    let sz = sizes(bet, raise);
    let tree_config = TreeConfig {
        initial_state,
        starting_pot: q["pot"].as_i64().unwrap() as i32,
        effective_stack: q["stack"].as_i64().unwrap() as i32,
        rake_rate: 0.0, rake_cap: 0.0,
        flop_bet_sizes: [sz.clone(), sz.clone()],
        turn_bet_sizes: [sz.clone(), sz.clone()],
        river_bet_sizes: [sz.clone(), sz],
        turn_donk_sizes: None, river_donk_sizes: None,
        add_allin_threshold: 0.0, force_allin_threshold: 0.0, merging_threshold: 0.0,
    };
    let tree = ActionTree::new(tree_config).unwrap();
    let mut game = PostFlopGame::with_config(card_config, tree).unwrap();
    game.allocate_memory(false);
    let t = std::time::Instant::now();
    let target = q["pot"].as_f64().unwrap() as f32 * q["target_pct"].as_f64().unwrap_or(0.1) as f32 / 100.0;
    let expl = solve(&mut game, q["max_iter"].as_u64().unwrap_or(1000) as u32, target, false);
    let ms = t.elapsed().as_millis();
    game.back_to_root();
    let root = dump(&mut game, 0);
    let check = game.available_actions().iter().position(|a| *a == Action::Check).unwrap();
    game.play(check);
    let after_check = dump(&mut game, 1);
    println!("{}", serde_json::json!({
        "engine": "postflop-solver", "exploitability_pct": expl / q["pot"].as_f64().unwrap() as f32 * 100.0,
        "ms": ms, "root": root, "after_check": after_check
    }));
}
