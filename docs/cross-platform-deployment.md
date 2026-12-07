# FitSpark cross-platform deployment

The React/Vite client is shared by desktop browsers, mobile browsers, the PWA and both checked-in Capacitor 8 projects. The Node service serves the production web build and the API at one HTTPS origin. Local development continues to read the local JSON account store.

```mermaid
flowchart LR
    Web["Desktop and mobile browsers / installed PWA"]
    Native["Android and iOS Capacitor shells"]
    API["Render Free • Node HTTP service + React bundle"]
    Data[("Neon Free • PostgreSQL account state")]
    Catalog["Checked-in catalog and video mappings"]
    Providers["Gym data and YouTube"]
    Web -->|HTTPS • session cookie| API
    Native -->|HTTPS • bearer session| API
    API -->|TLS| Data
    API --> Catalog
    API --> Providers
    Web -->|Embedded playback| Providers
    Native -->|Embedded playback| Providers
```

## Render and Neon

1. Create a fresh **Free** Neon project. Singapore is preferred when available to pair with the Render region. Leave existing local stores and backups in place. Copy the fresh project's pooled PostgreSQL connection string.
2. Use an empty **private** GitHub repository and push the isolated branch named in the Blueprint. Grant the GitHub Render app access to that single repository.
3. In Render select **New → Blueprint**, the private repository, branch codex/cross-platform and the root render.yaml. Confirm one **Free** web service in Singapore. Supply the Neon connection string in the dashboard's DATABASE_URL prompt. No Render-managed database, trial, paid disk or card entry is part of the configuration.
4. After the deploy succeeds, load the web URL and the /api/health endpoint. Health should show postgresql. Sign up with a dedicated test account, enter a workout, then sign in through a separate client. Verify that the entry appears and remains after a service restart. Confirm that a different account cannot read the test account's records.
5. Publish the operator's contact address in the privacy notice before wider registration. Password reset remains unavailable until the operator configures email delivery. Set any optional provider credentials via Render's secret environment editor.

Render provides public TLS and serves the SPA and API under a single domain. Its free service spins down after inactivity, has a monthly allowance of 750 instance hours per workspace, and counts bandwidth and build minutes against workspace allowances. Its disk is ephemeral and its free PostgreSQL service expires. The selected Neon database persists outside that disk. Neon currently lists 100 compute-unit hours per project per month and 1 GB per project on Free. Review provider usage before public promotion. Free capacity and response times suit a small preview. [Render Free](https://render.com/docs/free) · [Neon Free](https://neon.com/pricing)

The hosted account adapter preserves the complete account document in PostgreSQL and tracks a revision to reject writes from a stale process. Run one application instance. A database write failure forces a restart so the process reloads the last committed state. Account capacity and write throughput need reassessment before scaling. Catalog files supply the original assignments, URLs, and review status. The hosted preview disables administrative video writes because its filesystem is ephemeral. Keep local review operations on the existing protected workflow.

## Daily Training Plan and Gym Finder

Training Plan opens on the device’s local date. The arrows move by one calendar day, **Today** returns to the current date, and the date picker can jump across weeks. FitSpark reads the saved weekly schedule underneath the daily view. Rest days show recovery guidance without workout controls. Dated history remains linked to the original scheduled instance. Current-week adjustments and next-week generation are under **Training plan settings**.

The hosted Gym Finder uses OpenStreetMap via the Asia Overpass instance for locality, name and PIN searches. Name matching and suggestions do not require the optional Google provider. Exact PIN searches require a matching mapped postcode. Locality mapping depends on available place tags and geocoder bounds. Ratings, hours and images appear where the active provider supplies them. OpenStreetMap results arrive in one response. The existing Google integration retains pagination when configured.

## Android

The FitSpark 1.1 APK uses package com.fitspark.app (version code 2). Its installation floor is Android 7.0 (API 24), and it targets API 36. It ships no ABI-specific shared libraries. Phone and tablet models are supported if their Android System WebView can run the shared web bundle, which targets Chromium 111 or newer. Location hardware is optional. Manual area and PIN searches work without granting location permission.

To update the earlier installation, open the signed APK in Files, allow that source if prompted, and select **Update**. Android accepts in-place updates when the installed and replacement packages share the same signing certificate. USB debugging is only needed when using ADB to install from a computer. The linked release APK uses a test signing identity and is distributed separately from the private repository.


Install Node 22, JDK 21, and Android SDK API 36 with build tools, or use Android Studio. From apps/web, install with npm ci, set VITE_API_BASE_URL to the public HTTPS origin, and run npm run cap:sync. In the android project, run gradlew.bat :app:assembleDebug. The result is app/build/outputs/apk/debug/app-debug.apk. Save a copy in release/android and verify it with apksigner. On a test device open the APK from Files and allow that source to install it, or run adb install with USB debugging enabled. Use the same account as the website.

A store release needs a privately held upload key and a signed bundle from bundleRelease or Android Studio's **Generate Signed Bundle or APK** flow. There is no upload key in this repository. Store enrolment and publication require separate approval.

## iPhone and iPad

On macOS, install the Xcode version required by Capacitor 8 and its command-line tools. With Node 22 and dependencies installed, set VITE_API_BASE_URL to the same HTTPS origin, run npm run cap:sync, and open the checked-in iOS project with npm run ios:open. Resolve Swift packages and build the App scheme. Choose an iPhone or iPad simulator first. For device testing select a signing team under **Signing & Capabilities**, enable automatic signing, select the device, and run. A free Apple Account Personal Team supports time-limited installations on personal test devices and may require a bundle identifier available to that account. An unsigned simulator build can also run on a macOS CI runner within the account's included minutes if authorized. TestFlight and App Store distribution require Apple Developer Program membership, distribution signing and an App Store Connect record. [Capacitor setup](https://capacitorjs.com/docs/getting-started/environment-setup) · [Apple accounts](https://developer.apple.com/help/account/basics/about-your-developer-account) · [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

## Install the PWA

On Android, open the public HTTPS URL in Chrome. Open the browser menu and choose **Add to Home screen** or **Install app**, then confirm. On an iPhone or iPad, open the URL in Safari, tap **Share → Add to Home Screen**, enable **Open as Web App** if shown, and tap **Add**. Open FitSpark from the Home Screen. When disconnected, the installed site's service worker provides an offline page. Account data and app code load from the network. An already open guided session can retain its draft and let you retry a save after reconnecting. Native and browser drafts live on their own device. Completed records synchronize through the API.

## Security and data handling

The preview uses same-origin Secure, HttpOnly, SameSite Strict cookies for browser sessions. When enabled, native requests use bearer sessions held in WebView memory and exact Capacitor origin matching for CORS. Restarting the native process requires sign-in again. The server stores hashed session tokens and uses scrypt for passwords. The service worker caches only the static offline document. Device workout drafts contain training data and remain on the device until submission or local storage is cleared. Hosting and database credentials belong in provider secret settings. See the [privacy notice](../apps/web/public/privacy.html).

Before broader rollout, verify TLS, registration and login throttling under the public proxy, secret configuration, hosted CORS and signed-out access, database backups and restore, gym provider quotas, and real-device video playback. Render's free plan is subject to cold starts. Device acceptance should include capture of representative Android and iPhone screens, lock/unlock and rest-timer checks, denied location and manual PIN search, offline save retry, and synchronization after a backend restart.
