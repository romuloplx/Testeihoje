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

test('Vercel cookie secret is passed through a private temporary file and removed', async () => {
  const tempDir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'dubai-cookie-test-'));
  const fakeBinary = path.join(tempDir, 'fake-ytdlp');
  const observationPath = path.join(tempDir, 'observation.json');
  const cookieText = '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tTEST_COOKIE\tdummy-value\n';
  fs.writeFileSync(fakeBinary, `#!${process.execPath}\nconst fs=require('node:fs');const a=process.argv.slice(2);const i=a.indexOf('--cookies');const p=a[i+1];fs.writeFileSync(process.env.COOKIE_OBSERVATION,JSON.stringify({args:a,mode:(fs.statSync(p).mode&0o777).toString(8),contents:fs.readFileSync(p,'utf8')}));console.log('{}');`, { mode: 0o700 });
  const previous = {
    binary: process.env.YTDLP_PATH,
    cookies: process.env.YTDLP_COOKIES_BASE64,
    observation: process.env.COOKIE_OBSERVATION
  };
  try {
    process.env.YTDLP_PATH = fakeBinary;
    process.env.YTDLP_COOKIES_BASE64 = Buffer.from(cookieText).toString('base64');
    process.env.COOKIE_OBSERVATION = observationPath;
    const runtimePath = require.resolve('../vercel/lib/ytdlp-runtime');
    delete require.cache[runtimePath];
    await require(runtimePath).getYoutubeVideoInfoWithYtDlp('jNQXAC9IVRw');
    const observation = JSON.parse(fs.readFileSync(observationPath, 'utf8'));
    assert.equal(observation.contents, cookieText);
    assert.equal(observation.mode, '600');
    assert.equal(fs.existsSync(observation.args[observation.args.indexOf('--cookies') + 1]), false);
  } finally {
    for (const [key, value] of Object.entries({ YTDLP_PATH: previous.binary, YTDLP_COOKIES_BASE64: previous.cookies, COOKIE_OBSERVATION: previous.observation })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('mobile cookie helper converts locally and has no network or third-party converter', () => {
  const helper = fs.readFileSync('public/youtube-cookies.html', 'utf8');
  assert.equal(helper, fs.readFileSync('vercel/youtube-cookies.html', 'utf8'));
  assert.match(helper, /YTDLP_COOKIES_BASE64/);
  assert.match(helper, /file\.arrayBuffer\(\)/);
  assert.match(helper, /btoa\(binary\)/);
  assert.match(helper, /connect-src 'none'/);
  assert.match(helper, /default-src 'none'/);
  assert.doesNotMatch(helper, /fetch\s*\(|XMLHttpRequest|sendBeacon|<script[^>]+src=/i);
});

test('invalid cookie secret is rejected without exposing its contents', async () => {
  const runtimePath = require.resolve('../vercel/lib/ytdlp-runtime');
  delete require.cache[runtimePath];
  const previous = process.env.YTDLP_COOKIES_BASE64;
  process.env.YTDLP_COOKIES_BASE64 = 'not base64!';
  try {
    await assert.rejects(
      require(runtimePath).getYoutubeVideoInfoWithYtDlp('jNQXAC9IVRw'),
      error => error.code === 'YTDLP_COOKIES_INVALID' && !String(error.message).includes('not base64!')
    );
  } finally {
    if (previous === undefined) delete process.env.YTDLP_COOKIES_BASE64; else process.env.YTDLP_COOKIES_BASE64 = previous;
  }
});
