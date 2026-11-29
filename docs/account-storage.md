# RangeLab account storage

The standalone website uses Supabase for accounts. See [GitHub Pages setup](github-pages.md) for its build, authentication, and database deployment. The original Sites deployment uses the account storage described below.

RangeLab uses Hosted Sites sign-in so an authenticated user can open their hand history on another device. Sites supplies the stable user ID for this Site. RangeLab uses that ID for every database read and write. The browser can send its expected account ID to detect an account switch between tabs. Sites access settings control who can visit the Site.

Hand history exports are parsed in the browser. The database stores accepted hand records, file labels, and onboarding progress. File contents and poker site credentials stay on the device. Local training and sample data remain separate from the account’s imported hands. Deleting the hand history removes imported records and file labels while retaining onboarding preferences.

First-run setup starts with why imported hands matter to leak review, then asks about experience and lets players choose every room they have played. The upload control sits above the room checklist so it stays within reach on short phone screens. The uploader and each selected room’s export guide stay available after the first upload, with counts by room and a profile link next to the result. The player can also choose casino or home games, or start with practice if they have no history. The optional basics course covers positions, hand rankings, and legal actions, with feedback and a retry for missed questions. Saving completion to the account keeps setup from repeating across devices.

Hand records use a room and hand ID together because different rooms can issue the same ID. File labels also include the room because exports can share a filename. PokerNow’s display name applies to PokerNow CSV files, so a mixed upload can use the screen names recorded in each room’s export.

Guest imports belong to the browser. Signing in opens the account’s own history. A player can explicitly copy this browser’s existing hands into the signed-in account. Authenticated uploads are sent as deduplicated batches. A failed upload can be retried from the same tab, and preference updates merge without replacing choices saved on another device.

The browser uses uncached POST requests for account reads as well as uploads. Earlier versions of the installed PWA cache GET requests, so this protects account data during the service worker upgrade too.

## Hosting

Keep the existing Site project and audience when moving it from static hosting to the Worker. Set the checkout’s `.openai/hosting.json` to the following shape, substituting the existing Site project ID.

```json
{
  "project_id": "<existing Site project ID>",
  "d1": "DB",
  "r2": null
}
```

Run `node scripts/build.mjs --site` to replace `dist/` with a Worker build. The build embeds RangeLab’s existing static resources in the Worker so the app, solver binary, and downloadable source still share the Site’s origin. The build includes the D1 migrations under `dist/.openai/drizzle/`. Sites provisions the database and applies migrations during deployment. Publish the archive built from the same source revision as the Site version.

`node scripts/build.mjs` builds the static guest version for local use. `node --test tests/account-worker.test.mjs` tests the Worker against SQLite with the same migrations and simulated Sites identities.
