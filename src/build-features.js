// Features a build can switch off. The App Store build (scripts/build.mjs --ios) rewrites this file.
// liveSolver: run b-inary/postflop-solver (AGPL-3.0) in a worker for heads-up turn and river spots.
// The iOS app leaves it out, and those spots fall back to precomputed packs and training estimates.
export const buildFeatures = { liveSolver: true };
