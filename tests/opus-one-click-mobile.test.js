'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('public/index.html', 'utf8');

function readFunctions(startMarker, endMarker, globals = {}) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start);
  assert.notEqual(start, -1, `Missing start marker: ${startMarker}`);
  assert.notEqual(end, -1, `Missing end marker: ${endMarker}`);
  const context = { ...globals };
  vm.createContext(context);
  vm.runInContext(html.slice(start, end), context);
  return context;
}

test('OpusClip exposes a real YouTube URL input and one complete mobile flow', () => {
  assert.match(html, /id="opusYoutubeUrl" type="url"/);
  assert.match(html, /Cortar, legendar e preparar vídeo/);
  assert.match(html, /autoPrepareOpusClipExports\(\)/);
  assert.match(html, /Salvar na Galeria/);
  assert.match(html, /YTDLnis/);
  assert.match(html, /2 minutos/);
  assert.doesNotMatch(html, /generateOpusDemoVideo|loadOpusProjectP3102218/);
  assert.match(fs.readFileSync('vercel/lib/ai-shorts-highlights.js', 'utf8'), /AI-Youtube-Shorts-Generator/);
});

test('one-click requires a source instead of silently generating a demo', async () => {
  let focused = false;
  let analyses = 0;
  const input = { value: '', focus: () => { focused = true; } };
  const context = readFunctions('async function handleOpusOneClickBtn(){', '\n// Abre ou fecha a gaveta', {
    opusState: { oneClickRunning: false, file: null, ytEmbedMode: false },
    document: { getElementById: id => id === 'opusYoutubeUrl' ? input : null },
    toast: () => {},
    runOpusClipAnalysis: async () => { analyses++; }
  });

  await context.handleOpusOneClickBtn();
  assert.equal(focused, true);
  assert.equal(analyses, 0);

  input.value = 'https://youtu.be/dQw4w9WgXcQ';
  await context.handleOpusOneClickBtn();
  assert.equal(analyses, 1);
  assert.equal(context.opusState.autoPrepareExports, true);
  assert.equal(context.opusState.oneClickRunning, false);
});

test('per-clip export cache reuses the right file and expires when captions change', () => {
  const context = readFunctions('function getOpusClipExportSignature(clip){', '\nlet opusExportWakeLock', {
    document: { getElementById: () => null },
    Date
  });
  const clip = { id: 'clip-1', startSec: 1, endSec: 31, captionText: 'fala original' };
  const blob = new Blob(['mp4'], { type: 'video/mp4' });
  context.cacheOpusClipExport(clip, blob, 'corte-1.mp4');
  assert.equal(context.getCachedOpusClipExport(clip).blob, blob);

  clip.captionText = 'fala corrigida';
  assert.equal(context.getCachedOpusClipExport(clip), null);

  const otherClip = { id: 'clip-2', startSec: 40, endSec: 70, captionText: 'outro corte' };
  assert.equal(context.getCachedOpusClipExport(otherClip), null);
});

test('MediaRecorder keeps the actual WebM MIME instead of disguising it as MP4', () => {
  const start = html.indexOf('async function recordCanvasVideo(');
  const end = html.indexOf('\nfunction wrapText', start);
  const recorder = html.slice(start, end);
  assert.match(recorder, /const output = new Blob\(chunks, \{ type: outType \}\)/);
  assert.match(recorder, /output\.dubaiMediaDescription/);
  assert.doesNotMatch(recorder, /'video\/mp4',\s*'video\/webm/);
  assert.doesNotMatch(recorder, /new Blob\(\[outBlob\].*video\/mp4/);
});

test('acoustic analysis rejects 119-second sources instead of reducing the clip span', async () => {
  const context = readFunctions('async function scanVideoAcousticEnergyPeaks(', '\n// Detecta a posição horizontal', {
    opusState: { mono12k: null },
    console
  });
  await assert.rejects(
    context.scanVideoAcousticEnergyPeaks(null, 119, 4, '120', () => {}),
    /pelo menos 2 minutos/
  );
});

test('real-source export has no thumbnail, synthetic speech or undefined segment fallback', () => {
  const start = html.indexOf('async function exportSelectedOpusClipMp4(');
  const end = html.indexOf('\nasync function shareOpusClipToGallery', start);
  const exporter = html.slice(start, end);
  assert.doesNotMatch(exporter, /ytSegBlob|synthesizeAvatarSpeech|_thumbBitmap|_forceStudioRender/);
  assert.match(exporter, /clipDur < 119\.9/);
  assert.match(exporter, /acquireOpusExportWakeLock/);
});

test('gallery sharing uses the selected clip cache and never claims a silent gallery write', () => {
  const start = html.indexOf('async function shareOpusClipToGallery(){');
  const end = html.indexOf('\nfunction downloadSelectedOpusClipSrt', start);
  const share = html.slice(start, end);
  assert.match(share, /getCachedOpusClipExport\(clip\)/);
  assert.match(share, /navigator\.share/);
  assert.match(share, /Salvar Vídeo/);
  assert.doesNotMatch(share, /Vídeo salvo na pasta de Downloads \/ Galeria/);
});
