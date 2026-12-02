const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const html = fs.readFileSync('public/index.html', 'utf8');
const vercelHtml = fs.readFileSync('vercel/index.html', 'utf8');
const vercelConfig = JSON.parse(fs.readFileSync('vercel/vercel.json', 'utf8'));

test('OpusClip falls back to the server yt-dlp stream when direct YouTube stream extraction fails', () => {
  assert.match(html, /action: 'video_download', url: `https:\/\/www\.youtube\.com\/watch\?v=\$\{encodeURIComponent\(ytId\)\}`/);
  assert.match(html, /const downloaded = await dlResp\.blob\(\)/);
  assert.match(html, /if\(downloaded\.size > 25000\)/);
  assert.equal(vercelConfig.functions['api/clips.js'].maxDuration, 300);
});

test('failed YouTube acquisition requests the real mobile file instead of presenting an embed as an exportable cut', () => {
  assert.match(html, /O YouTube não liberou o arquivo para este servidor/);
  assert.match(html, /Abrir \/ compartilhar no YTDLnis/);
  assert.match(html, /Nenhum corte foi gerado/);
  assert.doesNotMatch(html, /loadOpusProjectP3102218|generateOpusDemoVideo/);
});

test('large-file dubbing has a WebAudio capture path for browsers without HTMLMediaElement.captureStream', () => {
  assert.match(html, /const captureMethod = mediaEl\.captureStream \|\| mediaEl\.mozCaptureStream \|\| mediaEl\.webkitCaptureStream/);
  assert.match(html, /ctx\.createMediaElementSource\(mediaEl\)/);
  assert.match(html, /ctx\.createMediaStreamDestination\(\)/);
});

test('Vercel and public OpusClip pages stay identical', () => {
  assert.equal(vercelHtml, html);
});
