# Miami Gardens Smash Night

Tournament site for a Smash Ultimate singles night: registration, live double-elimination bracket,
live standings with payouts, rules, and a TO console for check-in, payments, seeding and scores.

Plain HTML and JavaScript, no build step. Hosted on GitHub Pages. Live data lives in Firebase
(Firestore + Authentication, free Spark plan).

## Files

| File | What it does |
|---|---|
| `index.html` | Page layout and styles |
| `app.js` | Views: home, register, players, bracket, standings, rules, TO console |
| `bracket.js` | Double-elimination engine (byes, Grand Final reset, placements) |
| `store.js` | Data layer: Firebase when configured, demo mode otherwise |
| `config.js` | Event details, TO email, Firebase web config |
| `firestore.rules` | Who can read and write what |

## Demo mode

While `config.firebase` is `null`, the site runs in demo mode: everything is saved in the
visitor's own browser, and anyone can open the TO console. Good for trying it out, not for the event.

## Connecting Firebase

1. Open the [Firebase console](https://console.firebase.google.com) with the TO's Google account
   and create a project (Analytics not needed).
2. **Add a web app** (the `</>` icon). Copy the `firebaseConfig` object it shows into
   `config.js` as `firebase: { ... }`. This config is public by design; the rules protect the data.
3. **Firestore Database → Create database**, production mode, location `nam5` (US).
   Then **Rules**: paste `firestore.rules` and **Publish**.
4. **Authentication → Get started → Sign-in method**: enable **Anonymous** (player sign-ups)
   and **Google** (TO sign-in).
5. **Authentication → Settings → Authorized domains**: add `r3niman305.github.io`.
6. Commit and push `config.js`. GitHub Pages updates in about a minute.

The TO email in `config.js` and `firestore.rules` must be the Google account used to sign in
on the site's TO page (footer link "TO sign-in").

## Running it on the night

1. TO page: mark players **Here** and **Paid** as they arrive. Add walk-ins.
2. Tick **Only players marked Here**, order the seeds, **Start bracket** (closes registration).
3. **Call to station** puts a set on everyone's "Playing now" card. **Report** the winner and score.
   Fix a mistake by tapping the set on the Bracket page; later sets it affects are cleared.
4. When Grand Finals end, Standings shows the podium and the payout.
