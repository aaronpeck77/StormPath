# Android Play Console setup worksheet

Use this while creating the Google Play, AdMob, and RevenueCat records. It is a worksheet, not a store submission. Do not put passwords or key files in this file.

## Fixed app facts

| Field | Value |
|---|---|
| App name | StormPath |
| Package / application ID | `com.aaronpeck.stormpath` |
| Current versionName | `4.22.2` |
| Current versionCode | `4022002` |
| Developer / seller | PeckTech LLC |
| Privacy policy | https://stormpath2.netlify.app/privacy.html |
| Terms | https://stormpath2.netlify.app/terms.html |
| Support | https://stormpath2.netlify.app/support.html |
| Privacy contact | pecktech1@yahoo.com |
| Support contact | stormpath@yahoo.com |
| Android artifact | `web/android/app/build/outputs/bundle/release/app-release.aab` |
| Local signing config | ignored `web/android/keystore.properties` |

## 1. Google Play Console account

- [ ] Create or verify the Google Play Console developer account.
- [ ] Pay the one-time $25 registration fee.
- [ ] Complete identity/organization verification exactly as PeckTech LLC if that is the intended seller name.
- [ ] Save the developer account ID somewhere safe: `____________________________`
- [ ] Decide whether the public developer name should be `PeckTech LLC` or another display name: `____________________________`

## 2. Create the Play app record

Suggested initial answers:

| Play field | Suggested value |
|---|---|
| App name | StormPath |
| Default language | English (United States) |
| App or game | App |
| Free or paid | Free |
| Category | Maps & Navigation |
| Store presence | Phone only initially; do not enable Android Auto, Wear, TV, or tablets as a separate target until tested |

Fill in:

- [ ] Play app created
- [ ] Play package name accepted as `com.aaronpeck.stormpath`
- [ ] Internal testing track created
- [ ] Tester list/group name: `____________________________`

## 3. Upload signing key

Play App Signing should be enabled. Still back up the upload key.

Recommended local generation command after deciding where passwords live:

```bash
keytool -genkeypair -v \
  -keystore stormpath-upload.keystore \
  -alias stormpath-upload \
  -keyalg RSA -keysize 4096 -validity 10000
```

Custody decisions:

- [ ] Keystore file stored at: `____________________________`
- [ ] Keystore backup stored at: `____________________________`
- [ ] Store password stored in: `____________________________`
- [ ] Key password stored in: `____________________________`
- [ ] Play App Signing enabled
- [ ] Google-generated app signing key accepted
- [ ] Upload key certificate downloaded/backed up

For local release builds, create ignored `web/android/keystore.properties` like this, using forward slashes:

```properties
storeFile=C:/path/to/stormpath-upload.keystore
storePassword=REPLACE_ME
keyAlias=stormpath-upload
keyPassword=REPLACE_ME
```

Do not type the real passwords into chat, git, screenshots, or this worksheet.

## 4. AdMob

- [ ] Create/verify the AdMob account.
- [ ] Add Android app manually using package `com.aaronpeck.stormpath` until the Play listing exists.
- [ ] AdMob Android app ID (`ca-app-pub-...`): `____________________________`
- [ ] Create one banner ad unit for the Basic free tier.
- [ ] Banner unit ID (`ca-app-pub-.../....`): `____________________________`
- [ ] Put the app ID in `ADMOB_APPLICATION_ID_ANDROID` for Android release/CI configuration.
- [ ] Put the banner unit in `VITE_ADMOB_BANNER_UNIT_ID_ANDROID`.
- [ ] Keep debug/test ads in emulator builds; use the real unit only for real Android release builds.

## 5. RevenueCat and Play Billing

- [ ] Create/verify the RevenueCat project/app for Android.
- [ ] Connect RevenueCat to Google Play using the Play service-account JSON flow.
- [ ] RevenueCat Android public API key: `____________________________`
- [ ] Put that key in `VITE_REVENUECAT_API_KEY_ANDROID`.
- [ ] Create or import the Android Plus subscription product(s).
- [ ] Attach the product(s) to entitlement exactly named: `plus`
- [ ] Attach the product(s) to the current offering.
- [ ] Add at least one license tester in Play Console before purchase testing.
- [ ] Test purchase result with a real Android phone before launch.

Subscription notes:

- Do not rename the entitlement; the app expects `plus`.
- Play product IDs do not have to match Apple's product IDs, but keeping names aligned will reduce confusion.

## 6. Draft store listing copy

Short description draft, 80 characters or less:

```text
Multi-route driving navigation with live weather, hazards, and traffic.
```

Full description draft:

```text
StormPath is a driving-first route command center. Compare routes before you go, follow live traffic-aware guidance, and see weather, radar, and road hazards along the route ahead.

StormPath is built for drivers who want the route decision before the turn-by-turn noise: practical route comparison, live conditions, saved destinations, trip planning, and clear advisories while driving.

The free Basic tier includes ads. StormPath Plus removes ads and unlocks premium features where available.

Navigation, weather, radar, traffic, and road-condition information can change quickly. Always obey posted signs, local laws, and safe-driving requirements.
```

Review/edit before submission:

- [ ] Short description final: `____________________________`
- [ ] Full description final reviewed
- [ ] Screenshots captured from a real Android phone or emulator at Play-required sizes
- [ ] Feature graphic created
- [ ] App icon uploaded/confirmed

## 7. Draft data-safety answers

These are draft answers only. Bill must review them honestly against the final release build.

| Data-safety area | Draft answer |
|---|---|
| Precise location | Collected; required for navigation/routing; not used for advertising; processed with Mapbox/weather/alert providers as needed |
| Approximate location | Collected or derived where used for weather/radar/provider requests |
| Search history / destination queries | Sent to Mapbox to resolve places and routes; frequent-route learning stays on-device unless diagnostics are manually shared |
| App activity / route interactions | Used locally for app function and optional diagnostics; do not over-declare if not transmitted automatically |
| Crash logs / diagnostics | Collected through Sentry for reliability/support |
| Device or other IDs | AdMob may collect/use identifiers for ad delivery and measurement in the free tier |
| Purchase history | RevenueCat/Play Billing processes subscription status and purchase history |
| Audio | Microphone input is transcribed for Stormy voice commands; microphone audio is not continuously streamed |
| Data encrypted in transit | Yes, HTTPS/TLS for network service requests |
| Data deletion | Users can clear local learning/trail data in the app; account/server deletion answer depends on final RevenueCat/Sentry configuration |

Before submitting:

- [ ] Confirm the Android-aware privacy-page wording has deployed to the live Netlify privacy URL.
- [ ] Confirm Android launch keeps the current non-personalized AdMob behavior (`npa: true`) or update the privacy/data-safety answers if that changes.
- [ ] Confirm exact Sentry/RevenueCat data-sharing answers.
- [ ] Confirm whether location is ever shared for ads. Current intent: **no**.
- [ ] Complete Play's target audience/content rating forms.
- [ ] Complete news/health/financial/other special-category declarations honestly.

## 8. Permissions declaration cross-check

The merged Android manifest currently includes or merges:

- precise and coarse location
- foreground location service for active navigation
- notifications
- microphone for voice input
- activity recognition for drive detection
- network/ad-related SDK permissions

Play declarations must match that list. Removing unused permissions before launch is preferable to broad declarations.

## 9. First internal-test release checklist

- [ ] Real upload key exists and is backed up.
- [ ] `web/android/keystore.properties` exists locally and remains untracked.
- [ ] `./gradlew assembleDebug bundleRelease` passes.
- [ ] Release AAB is signed.
- [ ] Real AdMob Android IDs are in the intended release environment.
- [ ] Real RevenueCat Android key is in the intended release environment.
- [ ] Offline-trip-pack limitation is either fixed or intentionally accepted for the first internal test.
- [ ] Real Android phone smoke test completed.
- [ ] Internal tester email(s) added.
- [ ] Internal release uploaded and rolled out.
