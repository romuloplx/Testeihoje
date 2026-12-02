'use strict';

const fs = require('node:fs');
const path = require('node:path');

// The yt-dlp binary package is published without executable mode bits. Restore them at install time
// so the Linux serverless function can spawn the platform binary after it is bundled by Vercel.
const binaryPackages = [
  'yt-dlp-binary-linux-x64',
  'yt-dlp-binary-linux-arm64',
  'yt-dlp-binary-linux-musl-x64'
];

for (const packageName of binaryPackages) {
  const binaryPath = path.join(process.cwd(), 'node_modules', '@involvex', packageName, 'yt-dlp');
  if (!fs.existsSync(binaryPath)) continue;
  fs.chmodSync(binaryPath, 0o755);
  console.log(`[yt-dlp] executable permissions set for ${packageName}`);
}

// ytdl-core's isolated player needs this no-op lifecycle hook added by recent YouTube players.
// Keep the installation reproducible without forking the dependency; fail loudly when its layout changes.
const playerWorker = path.join(process.cwd(), 'node_modules', '@distube', 'ytdl-core', 'dist', 'solver', 'worker.js');
if (fs.existsSync(playerWorker)) {
  const source = fs.readFileSync(playerWorker, 'utf8');
  const anchor = 'var document = Object.create(null), navigator = Object.create(null), self = globalThis, window = globalThis;';
  const shim = 'if (!Object.prototype.addOnDisposeCallback) Object.prototype.addOnDisposeCallback = function () {};';
  if (!source.includes(shim)) {
    if (!source.includes(anchor)) throw new Error('[ytdl-core] player worker layout changed; review the compatibility shim.');
    fs.writeFileSync(playerWorker, source.replace(anchor, `${anchor}\n${shim}`));
    console.log('[ytdl-core] current-player compatibility hook installed');
  }
}

const ffmpegPath = path.join(process.cwd(), 'node_modules', 'ffmpeg-static', 'ffmpeg');
if (fs.existsSync(ffmpegPath)) {
  fs.chmodSync(ffmpegPath, 0o755);
  console.log('[ffmpeg] executable permissions set');
}
