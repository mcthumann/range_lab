# RangeLab on the App Store (iPhone and iPad)

RangeLab ships to iOS as the same open-source web app, packaged with [Capacitor](https://capacitorjs.com). The App Store build bundles the exact files from this repository inside the app, so it works offline, loads no code from a website, and can be checked against the source (see [PRIVACY.md](PRIVACY.md)).

## Why Capacitor

| Route | Verdict |
| --- | --- |
| **Capacitor wrapper (chosen)** | One codebase for web and iOS. The app is a plain `WKWebView` showing files bundled in the app, with no native plugins. Capacitor's iOS project is small, readable, and kept in this repo. |
| Home Screen web app only | Already works today, but it is not in the App Store and cannot be found there. |
| PWABuilder or similar generated wrapper | Produces a one-off Xcode project that is harder to rebuild and review from source. |
| React Native or SwiftUI rewrite | Months of work, two codebases to keep in step, and a second implementation of every privacy promise. |

Apple's guideline 4.2 rejects apps that are only a website in a frame. RangeLab is not: the whole trainer and all its data run from files inside the app with no network.

## Layout

```
capacitor.config.json        Wrapper settings: bundled files only, CapacitorHttp and cookies off
ios/App/App.xcodeproj        The Xcode project (open this in Xcode)
ios/App/App/Info.plist       App name, orientations, export-compliance answer, no permissions requested
ios/App/App/PrivacyInfo.xcprivacy  Apple privacy manifest: no tracking, no data collected
ios/App/App/Assets.xcassets  App icon (1024 px) and launch screen
ios/App/CapApp-SPM           Swift Package Manager glue that Capacitor manages (do not edit)
scripts/ios-config.mjs       iOS build rules (guest mode, account guardrails, build commit stamp)
tests/ios-privacy.test.mjs   Fails the test suite if the wrapper could load remote code or send data
```

`npm run build:ios` writes the web app to `dist-ios/` (ignored by git) and Capacitor copies it into `ios/App/App/public/` (also ignored). Every App Store build is made from committed source.

## Build and run (needs a Mac)

1. Install **Xcode 26 or later** from the Mac App Store. Since April 28, 2026, App Store uploads must be built with the iOS 26 SDK.
2. Install **Node 24** (Capacitor 9 requires it).
3. In this folder:
   ```bash
   npm ci              # installs the three pinned Capacitor packages from package-lock.json
   npm run ios         # builds dist-ios/, syncs it into ios/, opens Xcode
   ```
4. In Xcode, select the **App** target → **Signing & Capabilities**, choose your team, and keep **Automatically manage signing** on.
5. Pick an iPhone simulator or your plugged-in iPhone and press **Run**.

After any change to the web app, run `npm run build:ios` again (Xcode can stay open).

## Release to the App Store

1. Bump **Version** (`MARKETING_VERSION`) and **Build** (`CURRENT_PROJECT_VERSION`) on the App target's General tab.
2. Commit, so the build is stamped with a clean commit (the stamp ends in `-modified` otherwise).
3. Choose **Any iOS Device (arm64)**, then **Product → Archive**, then **Distribute App → App Store Connect**.
4. Test it through **TestFlight**, then submit it for review in App Store Connect.
5. Tag the commit (`git tag ios-1.0.0`) and push it, so anyone can rebuild and compare that release.

## Steps only Cole can do

- [ ] Join the [Apple Developer Program](https://developer.apple.com/programs/) ($99 a year). An individual account shows your name as the seller.
- [ ] Get a Mac with Xcode 26+ (any Apple silicon Mac works; a cloud Mac also works).
- [ ] Decide the bundle ID. The project uses `io.github.mcthumann.rangelab`. It cannot change after the first upload.
- [ ] In App Store Connect, create the app with that bundle ID, the name RangeLab, and primary category Education (secondary Games).
- [ ] **App Privacy:** answer **"Data Not Collected"**. This is true for the guest build (no accounts, no analytics, no network).
- [ ] **Privacy Policy URL:** use the public link to [docs/PRIVACY.md](PRIVACY.md) on GitHub.
- [ ] **Age rating:** answer the "Simulated Gambling" question honestly (poker without real money). Expect an 18+ rating under Apple's current age-rating system.
- [ ] Add screenshots for 6.9-inch iPhone and 13-inch iPad (the simulator's **File → Save Screen** works).

## Open decisions

**Solver license (decided: left out on iOS).** RangeLab's live turn and river solver is [postflop-solver](https://github.com/b-inary/postflop-solver), which is AGPL-3.0. Apple's standard App Store terms add usage limits that the GPL family does not allow, so the App Store build ships without it: no `rangelab_solver.wasm`, no solver wrapper source in the in-app source archive, and `src/build-features.js` is rewritten with `liveSolver: false`. Heads-up turn and river spots then use the bundled precomputed packs (solver output, not solver code) and the training estimates, as browsers without WebAssembly workers already do. The website keeps the live solver. `tests/ios-privacy.test.mjs` checks the solver stays out.

**Accounts.** The iOS build is guest-only for now, so the Daily leaderboard and settings sync are off in the app. Apple requires in-app account deletion (guideline 5.1.1(v)) for apps that create accounts, and Google sign-in would also require Sign in with Apple (guideline 4.8). `scripts/ios-config.mjs` refuses an iOS build with accounts until `RANGELAB_IOS_ACCOUNT_DELETION=true` is set, which should only happen once deletion exists. Turning accounts on also changes the App Privacy answer: username and Daily scores become "Data Linked to You" (never hands).
