# Personal FlixTor TV client

## Live browser mode

Run `npm ci` then `npm start`, and open the displayed loopback URL. Browser development now uses live catalogue, account, pairing, artwork and stream requests through a local Vite bridge, with real HTML video/HLS playback. `npm run start:fixtures` explicitly selects the separate offline demo used by UI tests. Demo profiles/history and live browser storage are isolated.

Sign in under Settings → Account. Browser service cookies stay in the local server's memory, isolated per browser session; they survive page reloads but require signing in again after restarting the server. Android continues using its encrypted native session. Server-side VIP, capacity and access restrictions still apply; live mode never substitutes fixture data when a request fails.

## Metadata sources

TMDB remains configured by the app build (`TV_TMDB_TOKEN`); the app does not currently support TMDB account sign-in. Movie and TV browsing falls back from TMDB to the existing catalogue, then Cinemeta, configured Trakt trending results, and saved results. On Android, a Trakt client ID can optionally refine popular-title ordering and an OMDb API key can fill missing metadata. Add or remove them under **Settings → Metadata**. They are encrypted with Android Keystore and stay on that device; they are not included in browser storage, logs, or build configuration. Trakt/OMDb settings are unavailable in browser preview. These are API credentials, not TMDB account credentials.

`npm run typecheck`, `npm test`, `npm run build`, and `npm run test:e2e` cover live transport, cookie isolation/sign-out, media URL rewriting, real browser video playback, and the explicit fixture test mode. The production Android bundle excludes both browser adapters and fixture payloads.

Native Kotlin / Compose for TV app. Sky-inspired blue glass surfaces, seven household profiles with optional PINs, catalogue/search, seasons, phone QR pairing, email/password sign-in, profile-specific My List and Continue Watching, autoplay of the next episode, IntroDB skip segments with manual marking and contribution, an in-player episode list with watched progress, and Media3 HLS playback with custom remote controls. No WebView.

Targets ONN **Android/Google TV** devices and Chromecast **with Google TV** on Android 10+. ONN Roku TVs and classic cast-only Chromecast devices cannot run this APK. Sky IP061 (Sky Stream) has no supported APK sideloading path.

## Build

Install JDK 17 and Android SDK platform/build-tools 34. Create untracked `local.properties` containing `sdk.dir=/absolute/path/to/Android/Sdk`.

Run `npm ci` once in the repository root first: every Android build runs `npm run build` to bundle the web app, and fails with a missing-vite error if node_modules is absent. Run Gradle from the `android/` folder (`cd android`). The Gradle web-build task calls `npm` directly, so build on macOS or Linux.

```sh
cd android
./gradlew :app:assembleDebug :app:testDebugUnitTest :app:lintDebug
python3 ../tools/build_release.py
```

Set `JAVA_HOME` to JDK 17 if your default Java differs. The Android Gradle wrapper detects JDK 17 automatically on common Linux, macOS and Windows installations and rejects JDK 25 with an explicit error instead of starting a broken Gradle process. `JAVA_HOME_17` may be used to specify JDK 17 directly. The release helper creates a private signing key and config in `~/.local/share/flixtor-tv/`. Keep a secure backup: updates need the same key. Signing keys and passwords never belong in Git. Advanced builds can supply `TV_KEYSTORE`, `TV_STORE_PASSWORD`, `TV_KEY_ALIAS`, and `TV_KEY_PASSWORD` directly to Gradle.

Optional build settings are listed in the tracked template `.env.example`. Copy it to the untracked `.env` and fill in only what you need. Gradle reads these from the environment, so export them before building:

```sh
cp .env.example .env
set -a; . ./.env; set +a
```

Blank entries are treated as unset, so an incomplete `.env` builds normally. Every variable has a working default: `TV_VERSION_NAME` and `TV_VERSION_CODE` fall back to the values in `app/build.gradle.kts`, a missing `TV_KEYSTORE` leaves the release build unsigned, and an empty `TV_REPORT_URL` or `TV_INTRODB_API_KEY` simply disables that feature.

## Anime

Open **Anime** in the navigation rail to browse popular titles or search HiAnime. If the provider changes domains, update its HTTPS origin under **Settings → Anime → Anime source URL**; clear the field or choose **Reset Anime source URL** to restore the default. Details, My List and Continue Watching use the existing profile library. Every manual start/resume asks for **English dub** or **Japanese with subtitles**, including episode selection inside the player. Unavailable versions are disabled. Autoplay and the still-watching confirmation retain the selected version; an unavailable next episode stops at the chooser rather than changing audio silently. Back cancels the chooser and restores the initiating screen or episode drawer.

The built-in native adapter resolves streams afresh and uses source-specific media/caption headers. It has no backend or extension runtime and never receives the FlixTor cookie jar. Source access, supported embed servers, caption availability and audio versions depend on the provider. V1 supports its ZokoAnime embed. Profile viewing progress and local skip marks are version-specific. AniSkip supplies anime opening, ending, recap and mixed ranges using explicit MAL/episode mappings from supported embeds. Missing mappings can be entered in Skip segments; no title-name or HiAnime-id guesses are made.

`AnimeTest` covers parsing, specials/order, source identities, storage compatibility, page eviction, missing versions, fresh resolution and cancellation. `AnimeIntegrationTest` is opt-in and restricted to QA emulators. Run its isolated offline UI/playback scenario with `-e animeQA true`; add `-e liveAnime true` for the separate live native Media3 probe. It captures Anime browse, detail, chooser and playback screenshots at the actual device resolution. Fixtures and brief live playback do not establish sustained ONN/Chromecast hardware acceptance.

## Install and update

Download the signed APK from [GitHub Releases](https://github.com/FancyFlush/flixtor-tv/releases). Existing installations need one manual signed upgrade to introduce the updater and main-push feed. Stable releases and successful `main` builds are checked on launch, every six hours while the app runs, manually from Settings, and after structural failures. Downloads verify checksum, package ID, increasing version code, compatible Android version, and the installed signing certificate. Updates install in place after leaving playback; Android may require allowing this app to install packages and confirming installation. Cancellation keeps the current app and data.

Enable developer options and debugging on your own TV. Use its displayed debugging/pairing settings; exact screens vary by device and Android version. For wireless debugging use `adb pair IP:PAIRING_PORT` and then `adb connect IP:DEBUG_PORT`. Install with:

```sh
adb -s DEVICE_SERIAL install -r app/build/outputs/apk/release/flixtor.apk
```

Open **FlixTor TV · Personal** from the TV launcher. Debug and personal-release keys differ: switching from debug to release requires uninstalling the debug build and removes its local data. Release updates reuse the personal key and preserve data.

The in-app updater and tools/install_tv.sh read GitHub Releases. If this repository is private, the in-app updater cannot download releases (it makes unauthenticated requests) and will show 'Update status unavailable'; install builds over adb instead, or use tools/install_tv.sh, which authenticates through the GitHub CLI.

## Account and playback

On macOS, a crash report naming `qemu-system-aarch64` and `libgfxstream_backend` identifies an emulator graphics crash rather than an Android app exception. Close the affected emulator, then cold-start it with an explicit software renderer:

```sh
"$ANDROID_HOME/emulator/emulator" -avd test_bot -gpu swiftshader -feature -Vulkan -no-snapshot-load
```

This keeps the AVD's app data. Software rendering is a diagnostic workaround, not proof that VIP playback works on physical hardware. Capture Android exceptions separately with `adb -s DEVICE_SERIAL logcat -d -b crash`. See [Android emulator graphics configuration](https://developer.android.com/studio/run/emulator-acceleration).

Account → Sign in using your phone displays the service's pairing QR. Scan on your phone, sign into the website and approve the TV. The app polls for up to three minutes. Pairing stops on leaving the screen or backgrounding. Email/password fallback submits directly to `https://flixtor.to`; passwords are never persisted. Session cookies are encrypted with an Android Keystore key, scoped by domain/path/expiry, and excluded from backup. Session cookies without server expiry are retained for at most 30 days. Sign out clears the app's local session.

All access and VIP decisions remain on the server. Before showing a FlixTor stream-loading or player error, the app silently refreshes account status and resolves a fresh stream once. Recovery keeps the selected episode, current position, pause intent and still-watching attendance. Another failure before 30 seconds of continuous healthy playback shows the existing retry/sign-in controls. After that healthy interval, recovery is available again for later stream expiry, including HTTP 401 responses. Pausing, buffering, seeking and background time do not count toward that interval. Explicit Retry and the next episode each allow another recovery attempt immediately. HiAnime does not use the FlixTor account fallback. Network/VPN IP changes can invalidate a stream. Captions and resolution depend on the returned stream and the device decoder. No 4K/HDR guarantee. The app pauses in the background; use Play to resume on return.

Cold launch asks who's watching. Add, rename, choose an avatar, switch, or delete profiles from Profiles. Up to seven profiles share one encrypted service session. Optional four digit PINs protect individual profiles; Manage → Edit sets, changes, or removes one, and the digits are stored only as a salted SHA-256 digest scoped to the profile. A locked profile shows PIN protected and opens a remote keypad instead of the profile. Existing library data migrates once to the default profile. My List (up to 200 titles) and viewing history (up to 100 entries) stay separate per profile. Deletion removes only that profile's library; sign-out affects the shared login. Website Sync Codes are not integrated. Image cache is bounded to 24 MB memory and 80 MB disk. Browse/search load automatically within two rows of the end. Pages are stored on disk for the active query, with up to eight decoded pages retained in memory. Stable title keys preserve focus; query/filter changes reset the grid, while returning from details restores its position. Pagination failures keep loaded titles and offer Retry.

Back on Home or the profile chooser asks for confirmation. Stay is focused by default; Back dismisses the dialog. Back inside profile management/editing and playback closes the current layer first. Exit app closes the task while retaining profiles, the encrypted session and saved viewing progress. Automatic installation waits while the exit dialog or screen-fit editor is open.

Settings offers Refresh account status. Sign-in is confirmed on `/home`; signed-in accounts then check `/account` for the service's entitlement badge. Only confirmed entitlement shows VIP active. Otherwise Signed in remains distinct, with an explanation and refresh recovery.

`PlaybackRecoveryTest` uses isolated storage, service fixtures and intercepted offline HLS to check silent recovery, the shared retry limit, autoplay/movies/guest access, cancellation, attendance, identical stream URLs and paused/background playback. Run on a disposable QA emulator with `./gradlew :app:connectedDebugAndroidTest -Pandroid.testInstrumentationRunnerArguments.class=dev.personal.flixtortv.PlaybackRecoveryTest`. These checks do not establish sustained playback on physical TV hardware.

Settings → Display → Screen fit adjusts device-wide horizontal and vertical safe margins from 0–10%, defaulting to 5%. Preview changes apply only after Save; Cancel/Back discards them. Background artwork and video stay full-screen. Captions and controls remain within safe margins.

Settings → Playback stores maximum quality, Autoplay next episode and Normal/Larger buffering for the active profile. Player Settings opens on Video quality with separate audio, subtitle, autoplay, skip and buffering pages. Timeline Left/Right previews a ten-second seek; holding accelerates after 0.5, 1.5, 3 and 5 seconds, up to ten-minute jumps on long media. Releasing and pressing again restores fine control. Select commits the preview; Back cancels.

Episodes opens on the current season, scrolls the currently playing episode into view and focuses it. Closing restores Episodes focus; reopening returns to the current episode even after browsing another season. Next episode appears during ordinary credits/ending ranges and counts down five seconds while playback continues. It can advance before post-credit scenes; Cancel or Back keeps watching and suppresses automatic advancement for the rest of that playback. Pause, buffering, backgrounding, seeking and overlays suspend countdown time. Mixed endings do not trigger it. Without credits timestamps, media end remains the fallback. Autoplay off offers Play next without countdown; movies and finales have no next prompt. Attendance confirmation still waits until the current episode ends.

Buffer ahead pauses the current video and builds up to 90 seconds of buffer. Play now resumes explicitly; Cancel restores prior playback state. The buffer target is bounded to the lesser of 96 MiB or one quarter of the app heap, with small loading-chunk overshoot. High-bitrate media may hit the byte limit sooner. A stalled buffer offers Retry and Play now. Backgrounding clears resume intent. This is an in-memory current-video buffer, not a download or next-episode preload.

TV show details list one season at a time through a season picker that opens on the season still being watched. For FlixTor TV, the highlighted episode's synopsis and available air date/rating details appear beside the episode list. Each episode is a compact row showing its number, title, a watched progress track and the remaining or watched state, so progress is visible without scrolling the whole show.

## Skip regions (IntroDB and AniSkip)

IntroDB supplies film/TV intro, recap, credits and post-credits ranges using IMDb IDs. AniSkip supplies anime openings, endings, recaps and mixed openings/endings using MAL IDs and episode numbers. Reads use no service login. Source/version identity and real video duration guard asynchronous results. Invalid ranges are rejected; lookup failure keeps local editing usable.

Regions appear as lighter timeline bands. Show Skip button is the default; Auto-skip and Off are available per type. Preferences resolve from an explicit region action, then this show's override for the active profile, then that profile's default. Auto-skip offers a five-second Undo action; used region IDs cannot immediately skip again. Credits auto-skips retain the next-episode countdown through the seek. Local ranges and custom type names are shared on the device, while preferences remain profile-specific and anime Dub/Sub ranges remain separate.

Choose Edit regions from the timeline-region transport icon or Player Settings → Skip segments. Add a region, scrub the Start and End handles while paused video previews the requested position, choose type/action, and Save. Single presses adjust one second; holding accelerates. Full-video and 60-second zoom views support remote input, pointer dragging and wheel scrolling. Boundaries must be forward and within the video. Save/Cancel restore the original position, play state and transport focus. Regions support repeated types; custom types such as BTS can be created or renamed without changing their IDs. Deleting a local edit restores matching community data.

IMDb IDs are remembered per title when absent from the watch page. Anime mappings use explicit source MAL paths; manual MAL IDs and episode corrections are remembered when needed. Specials without verified numbering require explicit mapping.

Contributing supported built-in film/TV ranges needs a build-supplied IntroDB key through TV_INTRODB_API_KEY. Keyless builds still read, edit and skip normally. Anime, mixed ranges and custom types are local-only contributions. The compiled key is extractable from the APK; retain the existing dedicated-key policy.

PlayerRegionsTest provides opt-in isolated offline checks for remote editing, current-episode focus, buffer-ahead and credits countdown. Run its instrumented fixture only on a QA emulator with playerRegionsQA=true. Existing ProfileStorageTest covers legacy marks, custom types, action isolation, version mappings and buffering persistence.

Access errors distinguish required sign-in, expired sessions, VIP restrictions, denied access, temporary service outages, unsupported decoding, and unknown response structure. Recognized access failures are not treated as broken parsers. Sign-in launched from playback retains the selected title and episode. Guest playback remains available when authorized by the service.

## Releases and problem reports

GitHub Actions verifies unit tests, lint, debug builds, and notification tests. A successful push to `main` builds with the existing release key and updates the `main-latest` prerelease for the in-app updater. Stable `vMAJOR.MINOR.PATCH` tags publish `flixtor.apk`, the `app-release.apk` compatibility alias, and `release.json`; metadata targets the alias so older 1.0 updaters can install it. CI version codes are `1000 + GITHUB_RUN_NUMBER`; commit SHA is embedded in the APK. Configure repository secrets `TV_KEYSTORE_BASE64`, `TV_STORE_PASSWORD`, `TV_KEY_PASSWORD`, and `TV_KEY_ALIAS`. CI maps `TMDB_READ_ACCESS_TOKEN` to `TV_TMDB_TOKEN`, falling back to `TMBD_API_KEY`, then the legacy `TV_TMDB_TOKEN` secret. Optionally set `TV_INTRODB_API_KEY` to enable contributing skip timestamps from release builds. Keys never belong in the source tree. Keep the original private key backed up.

After a successful `main` push, the updater checks both the latest stable release and `main-latest`, and offers the newer compatible build. Stable release tags continue to publish separately. Updates use the same release signing key, so existing release installations update in place without uninstalling; Android still requires the user to confirm installation.

Maintain `incidents.json` with explicit `pending` entries containing `fingerprint`, `minVersionCode`, and `maxVersionCode`; fingerprints use the operation plus `.response-v1`, for example `player.response-v1`. A structural failure checks releases first, then this feed. Available updates take priority; an explicit matching incident shows a pending fix. Otherwise Notify Dylan sends a bounded diagnostic report with no credentials, account identifiers, viewing history, raw responses, or media URLs. An unsuccessful check says status is unavailable.

The dedicated relay lives in `notifications/`; its README covers Vercel deployment, rate limits, Resend secrets, and delivery tests. Repository variable `TV_REPORT_URL` is enabled only after deployment verification. Missing configuration displays reporting as unavailable. Personal recipient is configured server-side, never in the public APK/source. The public relay uses fixed recipients, strict payload validation, native-compatible firewall rate limits, and Resend idempotency.

## Unofficial service adapter

`FlixtorClient` owns request headers, cookies, CSRF, login and pairing. `SiteParser` owns HTML selectors and the public player response encoding. This is an unofficial integration, not an API supported by the service. Website changes may require client updates.

Observed flows:

- `GET /home`: bootstrap cookie/CSRF, shelves and account state.
- `GET /account`: authenticated entitlement badge (`.acct-status`), observed on the physical TV without exporting account identifiers or response bodies.
- `GET /show/{movies|tvshows}?ajax=1&page=...&sort=...`: catalogue HTML fragments.
- `GET /search/{query}?ajax=1&page=...`: search result HTML.
- `GET /watch/{movie|tv}/{id}/{slug}`: metadata and episode rows.
- `GET /ajax/info/e/{id}/{season}/{episode}`: the highlighted episode's HTML details.
- `POST /ajax/viplogin`: the website's JSON text body with `uname` and `passw`.
- `POST /ajax/pair/new`, `/ajax/pair/poll`: cookie-bound device pairing.
- `GET /ajax/v4/m/{id}` or `/ajax/v4/e/{id}/{season}/{episode}`: media URL and tracks after server authorization.

Do not commit network captures with passwords, cookies, CSRF tokens, pairing codes or signed media URLs. The isolated live guest contract check reproduced the service’s full-screen page. This is classified as a free-access capacity restriction with sign-in/retry recovery, not a structural failure. Account status distinguishes guest, signed-in with unverified VIP, explicitly verified VIP, expired, checking and unavailable states; marketing alone never proves entitlement. Catalogue/parser fixtures and public HLS playback were verified in a landscape Android 13 emulator. Caption selection was exercised; physical-device caption rendering remains unverified. Source discovery and a successful build do not establish VIP playback compatibility.

Automated coverage includes transport decoding, recognized restrictions, optional invalid captions, release metadata, profile migration/isolation/limits/deletion/quality, on-device APK checksum/version/signer rejection, and redacted report validation/provider failures. Generated candidate APKs for the on-device verifier live only under `app/build/update-test-assets/`. An in-place debug upgrade preserved profile, library, and encrypted session files. This evidence does not establish physical ONN/Chromecast installer, VIP, or sustained-playback acceptance.

`HeroNavigationTest` uses isolated storage and service fixtures to check rail navigation, detail rendering with and without artwork, loading/retry/cancellation, episode selection before show playback, immediate movie resume, and full Home hero visibility after remote scrolling and returning from details. Run on the disposable QA emulator with `./gradlew :app:connectedDebugAndroidTest -Pandroid.testInstrumentationRunnerArguments.class=dev.personal.flixtortv.HeroNavigationTest -Pandroid.testInstrumentationRunnerArguments.navigationQA=true -Pandroid.testInstrumentationRunnerArguments.captureSize=1080` (or `720` after configuring that emulator resolution). Playback deliberately returns a fixture error; this checks navigation and request routing, not live media compatibility.

`RemoteControlsTest` uses isolated storage, generated offline HLS/audio/captions and catalogue fixtures to check nested settings, selected-choice focus/scrolling, cancellation, changing/unavailable options, quality/autoplay persistence, season selection, screen-fit return, avatar drafts/Save, sorting and profile isolation. Run on the disposable QA emulator with `./gradlew :app:connectedDebugAndroidTest -Pandroid.testInstrumentationRunnerArguments.class=dev.personal.flixtortv.RemoteControlsTest -Pandroid.testInstrumentationRunnerArguments.remoteQA=true -Pandroid.testInstrumentationRunnerArguments.captureSize=1080` (or `720` at that resolution). `settingsOnly=true` skips the playback portion for targeted app-settings rechecks; omit it for full coverage. Captures stay outside Git. These checks establish emulator interaction and layout, not physical-device playback acceptance.

`WatchingPromptTest` uses isolated storage, offline HLS, a shortened attendance threshold and a controllable clock to verify end-of-episode confirmation before fetching the next stream, Continue/Stop/Back, focus, remote/pointer input, timeout, background/resume, recreated views, saved completion, ordinary autoplay and movie/finale/autoplay-off exclusions. Run on the disposable QA emulator only with `-e class dev.personal.flixtortv.WatchingPromptTest -e watchingQA true -e captureSize 1080` (or `720`) through the instrumentation runner. Captures stay outside Git. `WatchingSessionTest` checks the real three-episode/90-minute thresholds and playing-time accounting.

The same-key signed updater was also exercised on the disposable QA emulator: it downloaded the published release and opened Android's installer confirmation. Cancel preserved the old app and data; confirming upgraded version code 9 to 105. `SignedUpgradeTest` verified a named profile, quality preference, My List, viewing progress and a decryptable fixture session before and after installation. Run this opt-in test only on disposable QA data, with `-e signedUpgradeQA true -e phase seed` before and `-e phase verify -e expectedVersionCode CODE` after. The instrumentation APK must use the same signing key as its target app.

## Device acceptance checklist

On both an ONN Google TV device and Chromecast with Google TV: browse, search, open details, return to prior focus, navigate episodes, pair VIP account, relaunch and verify session, play/seek/subtitles/quality, background/resume, watch for 30 minutes, disconnect/reconnect, and sign out. Verify invalid/expired VIP and pairing timeout. Actual hardware acceptance remains required. Optional GuestAccessTest (-e liveService true) uses a separate encrypted guest session. Optional VisualQaTest (-e visualQA true -e captureSize 1080, or 720) captures layouts using public sample media; run it only on the separate QA emulator. Screenshots are saved under the test app’s external files directory and kept outside Git.

`ExitNavigationTest` (`-e exitQA true -e captureSize 720` or `1080`) uses disposable-emulator UI fixtures to verify root confirmation, default Stay, dismissal, nested Back and deliberate exit. `AccountEvidenceTest` (`-e accountEvidence true -e expectedAccountStatus VIP`) is an explicit live account check using the device's existing session. It emits only the status category; use the expected state appropriate to the test account. Fixture captures do not establish upgraded physical-TV VIP acceptance.

## Discovery and voice search

Movie discovery uses TMDB for credits, studios, trending/rated movies, and recommendations. Configure `TV_TMDB_TOKEN` in ignored `.env` with a free personal API key or Read Access Token. The native host and loopback development bridge attach the credential only to TMDB API calls. It never enters frontend bundles; a dedicated revocable credential is appropriate because APK configuration can be extracted. About includes required attribution and the unmodified official logo.

`tools/build_release.py` reads local `TV_` settings automatically. Direct Gradle invocations still require exported environment variables. The current local build defaults to version `1.0.5` / code `1005`; the earlier emulator update test used `1.0.1` / code `1001`, and projector acceptance remains separate.

Details support cast, directors, production studios, and related movies. People search separates acting from directing credits. Discovery titles resolve FlixTor availability independently; metadata failures do not block already resolved provider titles. Movie sorting learns wire values from provider controls. The current guest response is a capacity notice, so live VIP ordering must still be checked with an authenticated device.

Voice search uses the Android system recognition activity and device speech language. The microphone button appears when a compatible activity is installed. Recognition fills the current search mode; selecting the search field opens the Android TV system keyboard, whose Search/Go action loads the results. Search uses a compact multi-row landscape grid beside a selected-title description; the remote moves through and scrolls the results. The app does not override system assistant buttons, continuously listen, or require a paid speech service.

Automatic next episode requires a valid credits marker, at least 90% elapsed, and no more than 90 seconds remaining; otherwise it waits for native completion. Future post-credits content blocks early advancement. Early ending markers cannot automatically seek forward. Manual Next and explicit skipping remain available.

Regression coverage includes distinct sort fixtures, metadata identity/role matching, cancellation, safe autoplay, speech result retirement, and rapid remote navigation at 720p/1080p/4K. Browser fixtures and emulator integration do not establish physical projector microphone/remote acceptance.
