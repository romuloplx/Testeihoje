'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const VERSION = '2026.12.02.233149';
const prepare = fs.readFileSync('vercel/scripts/prepare-ytdlp.js', 'utf8');
const runtime = fs.readFileSync('vercel/lib/ytdlp-runtime.js', 'utf8');
const socialHandler = fs.readFileSync('vercel/lib/social-video-download-handler.js', 'utf8');
const vercelConfig = JSON.parse(fs.readFileSync('vercel/vercel.json', 'utf8'));

test('YouTube acquisition uses the verified nightly and the Vercel Node JS runtime', () => {
  assert.match(prepare, new RegExp(VERSION.replaceAll('.', '\\.')));
  assert.match(prepare, /23ca93c70cc3448bbe90149ce3c09244aa826bf314fc033203880b2617b27e53/);
  assert.match(prepare, /SHA-256 mismatch/);
  assert.match(runtime, /require\('node:child_process'\)/);
  assert.match(runtime, /`node:\$\{process\.execPath\}`/);
  assert.doesNotMatch(runtime, /@involvex\/yt-dlp/);
  assert.equal(vercelConfig.functions['api/clips.js'].includeFiles, '{bin/yt-dlp-nightly,node_modules/ffmpeg-static/**}');
});

test('one-click YouTube video_download no longer falls back to the obsolete ytdl-core route', () => {
  assert.match(socialHandler, /spawnSupportedVideoDownloadWithYtDlp\(videoUrl, controller\.signal\)/);
  assert.doesNotMatch(socialHandler, /preferProgressive|handleYoutubeDownload/);
  assert.match(runtime, /best\[ext=mp4\]\[vcodec!=none\]\[acodec!=none\]/);
});

test('postinstall produces an executable standalone yt-dlp with the pinned version', () => {
  const binary = path.join(process.cwd(), 'bin', 'yt-dlp-nightly');
  assert.equal(fs.existsSync(binary), true, 'Run npm run postinstall before the test suite');
  const result = spawnSync(binary, ['--version'], { encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), VERSION);
});

test('legacy @involvex downloader was removed from both install manifests', () => {
  for (const manifest of ['package.json', 'vercel/package.json', 'package-lock.json', 'vercel/package-lock.json']) {
    assert.doesNotMatch(fs.readFileSync(manifest, 'utf8'), /@involvex\/yt-dlp|yt-dlp-binary-linux/);
  }
});
