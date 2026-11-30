/**
 * Generate Android launcher icons and splash images from the existing StormPath artwork.
 * Keeps Android assets reproducible without adding a one-off asset pipeline dependency.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const masterPath = path.join(webRoot, "assets", "stormpath-app-icon-1024.png");
const resRoot = path.join(webRoot, "android", "app", "src", "main", "res");
const ICON_BG = "#5EB8E8";

const launcherDensities = {
  "mipmap-mdpi": { launcher: 48, foreground: 108 },
  "mipmap-hdpi": { launcher: 72, foreground: 162 },
  "mipmap-xhdpi": { launcher: 96, foreground: 216 },
  "mipmap-xxhdpi": { launcher: 144, foreground: 324 },
  "mipmap-xxxhdpi": { launcher: 192, foreground: 432 },
};

const splashSizes = {
  drawable: [480, 320],
  "drawable-land-mdpi": [480, 320],
  "drawable-land-hdpi": [800, 480],
  "drawable-land-xhdpi": [1280, 720],
  "drawable-land-xxhdpi": [1600, 960],
  "drawable-land-xxxhdpi": [1920, 1280],
  "drawable-port-mdpi": [320, 480],
  "drawable-port-hdpi": [480, 800],
  "drawable-port-xhdpi": [720, 1280],
  "drawable-port-xxhdpi": [960, 1600],
  "drawable-port-xxxhdpi": [1280, 1920],
};

async function softTile(source, size) {
  const inset = Math.max(2, Math.round(size * 0.025));
  const radius = Math.round(size * 0.16);
  const blur = Math.max(3, Math.round(size * 0.025));
  const mask = Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">
      <filter id="soft"><feGaussianBlur stdDeviation="${blur}"/></filter>
      <rect x="${inset}" y="${inset}" width="${size - inset * 2}" height="${size - inset * 2}" rx="${radius}" fill="#fff" filter="url(#soft)"/>
    </svg>`,
  );
  return sharp(source)
    .resize(size, size)
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
}

async function circularIcon(master, size) {
  const circle = Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`,
  );
  return sharp(master)
    .resize(size, size)
    .composite([{ input: circle, blend: "dest-in" }])
    .png()
    .toBuffer();
}

async function writeLauncherIcons(master) {
  for (const [dirName, sizes] of Object.entries(launcherDensities)) {
    const dir = path.join(resRoot, dirName);
    fs.mkdirSync(dir, { recursive: true });

    const launcher = await sharp(master)
      .resize(sizes.launcher, sizes.launcher)
      .png({ compressionLevel: 9 })
      .toBuffer();
    fs.writeFileSync(path.join(dir, "ic_launcher.png"), launcher);
    fs.writeFileSync(path.join(dir, "ic_launcher_round.png"), await circularIcon(master, sizes.launcher));

    const artWidth = Math.round(sizes.foreground * 0.72);
    const art = await softTile(master, artWidth);
    const artMeta = await sharp(art).metadata();
    const foreground = await sharp({
      create: {
        width: sizes.foreground,
        height: sizes.foreground,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([
        {
          input: art,
          left: Math.round((sizes.foreground - artWidth) / 2),
          top: Math.round((sizes.foreground - (artMeta.height ?? artWidth)) / 2),
        },
      ])
      .png({ compressionLevel: 9 })
      .toBuffer();
    fs.writeFileSync(path.join(dir, "ic_launcher_foreground.png"), foreground);
  }
}

async function writeSplashImages(master) {
  for (const [dirName, [width, height]] of Object.entries(splashSizes)) {
    const dir = path.join(resRoot, dirName);
    fs.mkdirSync(dir, { recursive: true });

    const artWidth = Math.round(Math.min(width, height) * 0.56);
    const art = await softTile(master, artWidth);
    const artMeta = await sharp(art).metadata();
    const artHeight = artMeta.height ?? artWidth;
    const splash = await sharp({
      create: {
        width,
        height,
        channels: 4,
        background: ICON_BG,
      },
    })
      .composite([
        {
          input: art,
          left: Math.round((width - artWidth) / 2),
          top: Math.round((height - artHeight) / 2),
        },
      ])
      .png({ compressionLevel: 9 })
      .toBuffer();
    fs.writeFileSync(path.join(dir, "splash.png"), splash);
  }
}

const master = await sharp(masterPath).png().toBuffer();
await writeLauncherIcons(master);
await writeSplashImages(master);
console.log("Android launcher icons and splash images generated.");
