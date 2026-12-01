# Android phone sideloading — simple Wi‑Fi-only path

This is the easiest way to put the current StormPath Android build on a phone before the Play Store listing exists. It does **not** require cell service, a SIM, Google Play, or a developer account on the phone.

## What Bill needs

- The Android phone, charged and connected to Wi‑Fi.
- A USB cable that supports data, not charge-only.
- Forge (this PC).
- The file `StormPath-android-debug.apk` in this PC's Downloads folder.

If the APK is not already in Downloads, double-click:

```text
web/PREPARE_ANDROID_PHONE_APK.bat
```

That copies the latest built debug APK to:

```text
C:\Users\ACCESS\Downloads\StormPath-android-debug.apk
```

## Copy the APK to the phone

1. Connect the phone to Forge with the USB cable.
2. Unlock the phone.
3. On the phone, look for a USB notification such as **Charging this device via USB**.
4. Tap it and choose **File transfer** / **File Transfer (MTP)** if asked.
5. On Windows, open File Explorer. The phone should appear as a device.
6. Open the phone's **Internal storage** → **Download** folder.
7. Copy `StormPath-android-debug.apk` from this PC's Downloads folder into the phone's Download folder.

## Install it on the phone

1. On the phone, open the **Files** app.
2. Go to **Downloads**.
3. Tap `StormPath-android-debug.apk`.
4. If Android asks whether this app may install unknown apps, allow it for the Files app.
5. Tap **Install**.
6. Open StormPath.

The phone does not need cell service. Weather, map tiles, routing, search, and traffic work over Wi‑Fi. GPS itself does not require cell service either, although the first outdoor location fix can take longer without a mobile network.

## If the phone has no Google account

A normal Android phone can often be set up on Wi‑Fi without a SIM. If setup offers a skip option for Google sign-in, skipping is fine for this debug install. StormPath itself does not require the user to sign in.

Some optional pieces may be limited without Google services or the Google app, especially speech recognition. Map, GPS, weather, routing, saved places, and navigation should still be testable.

## Updating the build later

When a newer debug APK is built:

1. Run `web/PREPARE_ANDROID_PHONE_APK.bat` again.
2. Copy the new APK to the phone.
3. Tap it and install over the old copy.

Because these debug builds are signed on Forge, they should normally update in place. If Android refuses because of a signature conflict, uninstall the old StormPath debug app first. Uninstalling clears app-local saved data.

The copy currently placed in Downloads is an arm64 Android build, which covers normal modern Android phones. If the phone is unusually old and Android says the app is incompatible, ask the dev side for a universal debug APK instead.

## Important limitations

- This is an internal debug/test build, not the Play Store release.
- It may say TestFlight/Plus internally because it uses the internal test web bundle.
- Ads are test ads, not real AdMob production ads.
- Do not distribute this APK publicly.
- The eventual Play Store release will use an AAB/signing process instead of this manual APK path.
