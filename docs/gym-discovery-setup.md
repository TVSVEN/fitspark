# FitSpark gym discovery setup

FitSpark can use either Google's no-billing Maps Demo Key for prototype gym search or OpenStreetMap when no Google key is configured.

## Configure a Maps Demo Key

1. Generate a Maps Demo Key with a personal Google account at <https://developers.google.com/maps/demo-key>. Google Workspace accounts are not eligible. Do not use the Cloud Console's billing **Start free** flow.
2. Add the key only to `services/api/.env`:

   ```dotenv
   FITSPARK_GOOGLE_PLACES_SERVER_KEY=PASTE_YOUR_MAPS_DEMO_KEY_HERE
   ```

3. Keep that key private and do not put it in any `VITE_` variable or paste it into a chat. `services/api/.env` is ignored by Git.
4. Restart FitSpark with `Open-FitSpark.bat`. Gym discovery status should show **Google Maps Demo Key**.

The Maps Demo Key is intended for prototyping and has daily usage limits. Places Text Search returns up to 20 matches per page and up to 60 for one query area. FitSpark exposes pages through **Load more**, removes duplicate place IDs, then subdivides a saturated area into smaller rectangles and searches their pages as well. This can improve coverage in dense localities, but Google does not expose a total-count field, and its own per-query cap, cell caps, ranking and daily quota mean no app can promise every gym in Bangalore. The UI reports unique listings loaded and clearly warns if a dense cell remains capped. No fictional listings are added. These searches can use more of the Demo Key's daily quota.

The search radius choices are 1, 3, 5, 10 and 20 km. Gym type and amenity filters use provider-supplied categories and mapped tags only. Google's supported result fields include parking but do not reliably provide air conditioning, lockers, showers, personal trainers, membership prices, facility photos or review text; unavailable facts remain **Information unavailable**, and a filter is disabled when Google does not supply its data. Open-now filtering is available only when the provider returns current opening status. A no-billing Demo Key may omit ratings, review counts, photos and other fields. For OpenStreetMap, the independent community map can include mapped amenity tags but has uneven local coverage and no authoritative rating or review data.

Distance uses the browser's high-accuracy location permission or an address/map coordinate the user enters. The searched locality remains separate from the personal distance origin. FitSpark computes a separate straight-line distance from the selected origin to each gym with the Haversine formula and shows none if no origin is set. A user can request driving distance for one gym at a time; that uses the same server-side Demo Key with Routes API Compute Routes, so it consumes the key's daily quota. If the key is API-restricted, allow Routes API for that key as well. FitSpark makes no route requests until asked.

When the user enables browser location, FitSpark requests a fresh high-accuracy browser position (`maximumAge: 0`) and reverse-geocodes it to a locality using OpenStreetMap Nominatim. The browser's reported accuracy radius is shown, and the resulting address is explicitly approximate. Address entry is geocoded through Nominatim; a user can paste map coordinates to adjust their origin. The app requests location only after a button click. The feature needs HTTPS or localhost; browser and Windows location permissions must both be allowed. FitSpark displays OpenStreetMap attribution for the location lookup.

Google Maps result cards show Google Maps attribution. FitSpark does not persist place details in its local data store; only saved place IDs are kept as favourites.

## OpenStreetMap fallback

If the key is blank, FitSpark geocodes a typed Indian locality through Nominatim and searches mapped gym features with Overpass. Browser location search still works after the user grants permission. Radius is limited to 20 km; Overpass results are returned together in one request (there is no page token). OpenStreetMap coverage varies, community data may be incomplete or outdated, and public Nominatim/Overpass services are best-effort with usage limits. FitSpark displays contributor attribution and does not fabricate ratings, photos, amenities or quality scores.
