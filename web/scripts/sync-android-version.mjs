/**
 * Keeps Android versionName / versionCode in sync with web/package.json.
 *
 * Default versionCode = major*1_000_000 + minor*1000 + patch, matching the
 * scheme already used by iOS when no CI build number is supplied. Set
 * ANDROID_VERSION_CODE when a store/CI track needs a specific monotonic code.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.join(__dirname, "..");
const pkgPath = path.join(webRoot, "package.json");
const gradlePath = path.join(webRoot, "android", "app", "build.gradle");

const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
const version = String(pkg.version || "0.0.0").trim();
const parts = version.split(".").map((x) => parseInt(x, 10));
const maj = Number.isFinite(parts[0]) ? parts[0] : 0;
const min = Number.isFinite(parts[1]) ? parts[1] : 0;
const pat = Number.isFinite(parts[2]) ? parts[2] : 0;
const envCode = process.env.ANDROID_VERSION_CODE?.trim();
const versionCode = envCode && /^\d+$/.test(envCode)
  ? envCode
  : String(maj * 1_000_000 + min * 1000 + pat);

let gradle = fs.readFileSync(gradlePath, "utf8");
const next = gradle
  .replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
  .replace(/versionName\s+"[^"]+"/, `versionName "${version}"`);

if (next === gradle) {
  console.log(`sync-android-version: already versionName=${version}, versionCode=${versionCode}`);
} else {
  fs.writeFileSync(gradlePath, next);
  console.log(`sync-android-version: versionName=${version}, versionCode=${versionCode}`);
}
