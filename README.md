# FitSpark

FitSpark is a responsive fitness web app built to the supplied Product Specification and Updated Mobile/Desktop Project Guide. The React/TypeScript client runs on desktop and mobile browsers, can be installed as a PWA, and is configured to share its web client with native Android/iOS shells through Capacitor.

## Run locally

Requires Node.js 22 or newer. Start the API from the project root in one terminal:

```powershell
node services/api/server.mjs
```

Then start the web app from `apps/web` in another terminal:

```powershell
npm install
npm run dev
```

Open the Vite URL printed in the second terminal. The development server proxies `/api` to the local API. The API keeps local development accounts and activities in `data/dev-store.json`; do not expose it to public traffic or use it as production storage.

## Mobile builds

The same responsive client is configured for Capacitor:

```powershell
cd apps/web
npm run android:add
npm run cap:sync
npm run android:open
```

Android builds require Android Studio and the Android SDK. iOS builds require macOS, Xcode, and Apple signing configuration; use `npm run ios:add`, `npm run cap:sync`, and `npm run ios:open` on macOS. The generated shells use the same React/TypeScript application as the website.

## Included experience

- Sign up, sign in, sign out, and account-owned profile/activity APIs.
- Guided assessment following the supplied screenshot sequence and choice labels.
- Personalized seven-day starter schedule with warm-up, workout, and stretch phases.
- Day-by-day workout overviews with compact exercise rows and independent video previews.
- A dedicated guided workout tab with ready countdown, one-movement focus, set-by-set progression, timed holds, pause/resume, active rest, skip/previous controls, exit confirmation, and saved completion summaries.
- One persistent exercise-video database shared by Exercise Library, Training Plan, guided sessions, and home workout previews. Lookups use exercise-specific exact-name searches, are cached between sessions, and lazy-loaded; new matches are marked pending review until an administrator approves them. No exercise video IDs or thumbnails are fabricated.
- Search and filter over all 1,014 exercise catalog entries imported from the PDF, retaining repeated names. The PDF contains names/categories rather than reviewed instructions or media; the interface states that limitation.
- Activity and strength logging based on user-entered sessions; no fabricated progress stats.
- At-home movement collections, nutrition planning notes, and an honest empty state for gym listings until a verified data source is configured.
- Responsive desktop/mobile navigation, installable PWA shell, keyboard focus states, large touch controls, and reduced-motion support.

### Enable real exercise demonstrations

Video search is optional and stays disabled until a backend key is configured. Enable YouTube Data API v3 in a Google Cloud project, copy `services/api/.env.example` to `services/api/.env`, and add the server-side `FITSPARK_YOUTUBE_API_KEY`. Restart FitSpark with `Open-FitSpark.bat`. The key stays in the local API process and is never sent to the browser. FitSpark searches for embeddable, externally playable public/unlisted results, then rejects titles that do not closely match the requested movement. If an exact result is not available, the interface says so instead of substituting a different exercise. YouTube’s published search and player interfaces document the embeddable filter and iframe playback requirements: [Search: list](https://developers.google.com/youtube/data/reference/rest/v3/search/list), [YouTube embedded player parameters](https://developers.google.com/youtube/player_parameters).

## Production work still required

The bundled API is explicitly a local development adapter that stores data in a JSON file. A production deployment still needs the Java 21/Spring Boot and MySQL services described in the guide, security review and migrations, HTTPS hosting, email delivery for password resets, and verified gym/exercise instruction providers. Native build tooling is not bundled with this repository.

## Checks

### Adaptive training and recovery

Navigation keeps the app shell in place and loads feature bundles on demand. On supported connections, pointer and keyboard intent can fetch the next route’s code early. Home Workout requests only its selected focus, while exercise video metadata is cached briefly and refreshed after edits. Guided sessions prepare the next thumbnail without mounting another player. Rest timers use an absolute deadline while running and retain the remaining seconds when paused. Reduced-motion preferences disable transition effects.

Training Plan displays Monday–Sunday in the browser’s local timezone. Each saved week has dated workout instances. Moving an instance preserves its identity, and finishing near midnight records both the originally scheduled date and the actual completion date. Previous weeks are read-only. Older logged activities with valid timestamps remain visible as historical records. Where they lack a saved schedule link, FitSpark displays them separately from weekly completion totals.

Open the optional readiness check-in from Overview. Sleep and 1–5 ratings are stored per account and local calendar date. The rule checks short sleep, low positive ratings and high stress, fatigue or soreness. Missing responses stay unknown. The result is a self-reported check-in, with the contributing factors shown in the recommendation.

Training Plan generation uses recent completed sessions, feedback and a recent readiness entry. Reported discomfort takes priority. Repeated complete, easy workouts with comparable recorded exercise entries can produce a suggestion to add one repetition at the same load. New plans keep a steady prescribed dose until the user chooses to adjust. The existing move and lighter-session controls support schedule changes, and a planned day can be skipped. Guided Workout keeps rest state when reloaded in the same tab and lets the user extend rest by 30 seconds.

### Nutrition and progress

Nutrition keeps the existing Indian meal catalog, dietary checks, substitutions and water logs. It adds preferences for an optional snack, an egg-inclusive diet and pausing targets. The seven-day view uses manually saved meal ideas and combines repeated shopping ingredients by meal count. Food logs accept editable user-entered estimates. Daily nutrition and hydration totals appear on Overview. Progress adds exercise-chart date filters and one editable weekly workout-days goal.

The existing adult energy estimate uses [Mifflin–St Jeor](https://pubmed.ncbi.nlm.nih.gov/2305711/) with app-selected activity factors and small goal adjustments. Meal macros are existing recipe approximations. A source-validated ingredient database, gram-level grocery totals and individualized medical nutrition planning remain outside this implementation.

### Storage and provider limits

The React/Vite interface uses the existing Node HTTP API and local JSON store. Readiness, goals, meals and preferences are account-scoped and reuse atomic store writes. In-progress guided sessions use browser-tab storage. Keep API keys in the local server configuration. A public hosted deployment would require a production storage and security review.

Gym search preserves Bengaluru bounds, strict PIN matching and the existing distinction between straight-line and driving distances. When the provider omits locality components, an exact formatted-address segment may confirm a locality. Pagination remains available after pages whose results are filtered out. Coverage still depends on providers and their quotas.

```powershell
cd apps/web
npm run build
cd ../..
node --test services/api/server.test.mjs
```

### Shared exercise-video records and review

The Library, Training Plan, home workouts and guided sessions resolve saved demonstrations from `data/exercise-video-db.json`. The API validates a supplied catalog ID against its exercise name and returns assignments by exercise reference and phase. Existing plans continue to resolve by name and phase. Public lookups read local data without calling YouTube.

The current demonstration remains available while candidates are researched or reviewed. A rejected candidate keeps its own review status and reason. An approved replacement saves the previous demonstration as an alternative. Professional approvals require 30–45 seconds for warm-ups, 30–90 seconds for main workouts, and 30–60 seconds for stretches. The checklist uses available duration and browser playback evidence and keeps content checks pending until reviewed. The strictest range applies when a movement is used across phases. Archived demonstrations can be restored as legacy after confirming the exact movement and embedded playback. Use **Check archived video** in the protected review screen to retrieve fresh metadata for an archived URL.

For protected human review, set a long random `FITSPARK_VIDEO_REVIEW_TOKEN` in `services/api/.env` and restart FitSpark. The review token stays server-side. Run `node scripts/review-exercise-videos.mjs` from the project root to inspect the candidate URLs, refresh metadata for a specific exercise when needed (one targeted YouTube lookup uses quota), and record pass/fail review results. The tool can skip exercises and does not approve automatically. For a protected coverage snapshot, call `GET /api/admin/exercise-videos`; to refresh metadata in a quota-sized batch, use `POST /api/admin/exercise-videos` with 1–12 exact catalog exercise names. Generate the full CSV and JSON reports with `node scripts/exercise-video-coverage.mjs`; outputs are in `reports/`. The report keeps unverified content as pending and does not infer music or narration results from metadata.

To research the remaining catalog in quota-visible runs, use `node scripts/research-exercise-videos.mjs`. It submits one exercise per request and saves each result immediately; saved candidates and approved records are skipped on the next run. Each uncached lookup uses one search request and up to one metadata request. The protected 80-search daily cap resets at midnight Pacific Time. A run defaults to 80 exercises; set `FITSPARK_RESEARCH_MAX_EXERCISES` to a lower value when needed. The runner never marks candidates approved.

The protected **Exercise video review** screen supports previous and next navigation, archived candidate playback, saved decisions, and filters by assignment or review status. Legacy publication requires reviewed movement, equipment, technique, and playback. Professional publication also requires the audio, instructor, duration and other professional checks.

Generate the protected archive queue from a current coverage report with `node scripts/prepare-exercise-video-archive.mjs`. Archive metadata can be refreshed through the protected API using an `archived` array of up to 50 exercise-name and video-ID pairs. This uses a video metadata request and leaves the daily search count unchanged. Refresh old provider metadata before relying on it for publication.

### Continue a protected review

1. Check that `services/api/.env` has a private `FITSPARK_VIDEO_REVIEW_TOKEN` and a configured YouTube API key. Restart FitSpark after changing its configuration.
2. Sign in to FitSpark, open `http://localhost:5173/admin/exercise-videos`, enter the review token, and select **Open review queue**.
3. Select **Missing** or **Pending review**, then choose **Training Plan priority** or **Home Workout priority**. Use **Previous** and **Next**, or press **K** and **J**, to move between exercises. Use **[** and **]** to move between candidates. Shortcuts are disabled while editing fields.
4. Play the candidate and confirm the movement, equipment, technique and actual embedded playback. Select **Restore legacy demo** for an exercise without a current demo. Use **Approve video** only after every professional check passes. To reject a candidate, enter a specific reason and select **Reject**. Saved decisions advance to the next eligible candidate or exercise.
5. **Search next 12 missing** picks up due exercises that lack a viable saved lead. Completed searches, including empty results, are reused for seven days. The queue and cooldown are reconstructed from saved records after restart. The optional background mode uses the same queue when `FITSPARK_AUTO_DISCOVER_EXERCISE_VIDEOS=1` is set before launching FitSpark and checks for a reset while the API is running.

Review priority gives extra weight to saved plan occurrences, then uses the existing generator with the available assessment profiles and representative gym and home configurations. Home priority uses the same selector as the app across category, equipment and optional cardio combinations. The priority counters describe those inputs and sample configurations.

### Phase 4 review queues

Use **Missing · archive motion review** for archived clips or **Missing · new search queued** to view due search work. **Legacy · professional review** lists assigned legacy videos. Use the Training Plan or Home Workout priority filter to focus the review.

When the Pacific-day search budget has reset, open the protected review screen and select **Search next 12 missing**. FitSpark reuses viable saved leads and existing search results, then applies its daily cap to dispatched searches. The prepared CSV lists the exact queries used by the search code.

### Phase 5 review queues

Open the protected review page and use **Missing · archive motion review** or **Missing · saved candidate review** to inspect demonstrations with stored leads. The exercise and candidate links are also in the human motion queue report.

Use **Legacy · professional review** for the installed demo and **Legacy · professional replacement** when its duration fails the phase limit. Record each check as **Pass**, **Fail**, or **Pending**, then select **Save review checks** to resume later. Select the installed video or an alternative from the candidate picker. **Approve video** requires all professional checks and eligible metadata. A saved draft leaves the installed video active.

Expand **Equivalent exercise mappings** to see the saved pair decisions. Reopen or reload the review page after the midnight Pacific quota reset and select **Search next 12 missing** to resume the missing-video search queue.

### Video discovery and review

Set the optional `FITSPARK_TRUSTED_YOUTUBE_CHANNEL_IDS` in the local API environment to a comma-separated list of verified source channel IDs. FitSpark checks a bounded page of recent public uploads from those channels before spending a search request. Upload and video metadata are cached in memory. Saved leads, rejection decisions, search timestamps and the last query strategy survive a restart.

The protected review screen shows the remaining search allowance and puts measured or reused checks in a collapsible section. A saved check can still be corrected. Full professional approval requires every check to pass.
