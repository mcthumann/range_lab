use std::io::Read;
fn main() {
    let mut s = String::new();
    std::io::stdin().read_to_string(&mut s).unwrap();
    let t = std::time::Instant::now();
    let out = rangelab_solver::run_json(&s);
    eprintln!("ms={}", t.elapsed().as_millis());
    println!("{out}");
}
