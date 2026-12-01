//! Solve a preflop game and export every heads-up raising line for RangeLab.
//!
//!     cargo run --release --example rangelab_export -- GAME.json ITERATIONS TARGET_GAP OUT.json
//!
//! Exports each action node reached by a line with no calls and at most two
//! raisers (first in, facing an open, facing a 3-bet, facing a 4-bet, ...).
//! For every hand class: the average-strategy frequency of each action and
//! its EV in bb (counterfactual value over the opponents' reach mass).
use std::{sync::Arc, time::Instant};

use serde_json::{json, Value};
use solver::preflop::{equity::{class_label, EquityTable}, PreflopConfig, PreflopSolver};

const NUM_CLASSES: usize = 169;

fn round(v: f64, places: i32) -> f64 {
    let m = 10f64.powi(places);
    (v * m).round() / m
}

fn main() -> Result<(), String> {
    let a: Vec<String> = std::env::args().collect();
    if a.len() < 5 {
        return Err("usage: rangelab_export GAME.json ITERATIONS TARGET_GAP_BB OUT.json".into());
    }
    let text = std::fs::read_to_string(&a[1]).map_err(|e| e.to_string())?;
    let iterations: u32 = a[2].parse().map_err(|_| "ITERATIONS must be a number")?;
    let target: f64 = a[3].parse().map_err(|_| "TARGET_GAP_BB must be a number")?;
    let cfg: PreflopConfig = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let eq = Arc::new(EquityTable::load_or_build("cache/preflop_eq169.bin", 20000));
    let mut s = PreflopSolver::new(cfg.clone(), eq)?;
    let t0 = Instant::now();
    let mut done = 0;
    let mut gaps: Vec<f64> = vec![];
    while done < iterations {
        for _ in 0..50 {
            s.iterate();
        }
        done += 50;
        gaps = s.br_gaps();
        let total: f64 = gaps.iter().sum();
        eprintln!("it {done}: summed gap {total:.5} bb ({:.0}s)", t0.elapsed().as_secs_f64());
        if done % 100 == 0 || total < target {
            export(&s, &cfg, &gaps, t0.elapsed().as_secs_f64(), &a[4])?;
        }
        if total < target {
            break;
        }
    }
    Ok(())
}

fn export(s: &PreflopSolver, cfg: &PreflopConfig, gaps: &[f64], seconds: f64, out_path: &str) -> Result<(), String> {
    let evs = s.evs();

    let names: Vec<String> = (0..NUM_CLASSES).map(class_label).collect();
    let mut nodes: Vec<Value> = Vec::new();
    // (path, raisers so far)
    let mut stack: Vec<(Vec<usize>, Vec<(String, f64)>)> = vec![(vec![], vec![])];
    while let Some((path, raisers)) = stack.pop() {
        let view = s.node_view(&path)?;
        if view.kind != "action" || view.strategy.is_none() {
            continue;
        }
        let actor = view.actor_pos.clone().unwrap_or_default();
        let raiser_names: Vec<&String> = raisers.iter().map(|(p, _)| p).collect();
        // Only lines with at most two voluntary players, and only their own decisions once two have raised.
        if raisers.len() >= 2 && !raiser_names.contains(&&actor) {
            // a third player facing two raises: export nothing, but folds continue the line
        } else {
            let strategy = view.strategy.clone().unwrap();
            let (_, values) = s.action_values(&path)?;
            let na = view.actions.len();
            let mut hands = serde_json::Map::new();
            for h in 0..NUM_CLASSES {
                let freq: Vec<f64> = (0..na).map(|i| round(100.0 * strategy[i * NUM_CLASSES + h] as f64, 1)).collect();
                let ev: Vec<f64> = (0..na).map(|i| round(values[i][h], 3)).collect();
                hands.insert(names[h].clone(), json!({ "f": freq, "ev": ev }));
            }
            let me = view.positions.iter().position(|p| *p == actor).unwrap();
            let faced = view.invested.iter().cloned().fold(0f64, f64::max);
            nodes.push(json!({
                "actor": actor,
                "raisers": raisers.iter().map(|(p, to)| json!({ "position": p, "to": to })).collect::<Vec<_>>(),
                "pot": round(view.pot, 2),
                "invested": round(view.invested[me], 2),
                "toCall": round(faced - view.invested[me], 2),
                "actions": view.actions.iter().map(|x| json!({ "kind": x.kind, "to": round(x.to, 2), "frequency": round(100.0 * x.freq as f64, 2) })).collect::<Vec<_>>(),
                "hands": hands,
            }));
        }
        for (i, act) in view.actions.iter().enumerate() {
            let mut next = path.clone();
            next.push(i);
            match act.kind.as_str() {
                "fold" | "check" => stack.push((next, raisers.clone())),
                "raise" | "jam" => {
                    let distinct: std::collections::BTreeSet<&String> = raiser_names.iter().cloned().chain([&actor]).collect();
                    if distinct.len() <= 2 {
                        let mut r = raisers.clone();
                        r.push((actor.clone(), act.to));
                        stack.push((next, r));
                    }
                }
                _ => {} // calls make the pot multiway or end preflop
            }
        }
    }
    let out = json!({
        "engine": "GTOpen preflop solver",
        "config": cfg,
        "iterations": s.iteration,
        "seconds": round(seconds, 1),
        "brGapBB": gaps.iter().map(|g| round(*g, 5)).collect::<Vec<_>>(),
        "evBB": evs.iter().map(|g| round(*g, 4)).collect::<Vec<_>>(),
        "nodes": nodes,
    });
    std::fs::write(out_path, serde_json::to_string(&out).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    eprintln!("wrote {} nodes to {}", out["nodes"].as_array().unwrap().len(), out_path);
    Ok(())
}
