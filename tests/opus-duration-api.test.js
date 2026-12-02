'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeViralClips } = require('../vercel/api/lib/ai');
const clipsHandler = require('../vercel/api/clips');

function responseMock() {
  return {
    statusCode: 0,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body) { this.body = body; }
  };
}

test('viral analysis rejects a short source with a specific machine-readable error', async () => {
  await assert.rejects(
    analyzeViralClips({ fileName: 'curto.mp4', durationSec: 119.9, desiredClipsCount: 4 }),
    error => error.code === 'SOURCE_TOO_SHORT_FOR_TWO_MINUTE_CLIPS' && /2 minutos/.test(error.message)
  );
});

test('POST /api/clips returns 422 instead of manufacturing clips for a short source', async () => {
  const res = responseMock();
  await clipsHandler({
    method: 'POST',
    body: { action: 'analyze_clips', fileName: 'curto.mp4', durationSec: 19, targetClipLength: '120' }
  }, res);
  assert.equal(res.statusCode, 422);
  const payload = JSON.parse(res.body);
  assert.equal(payload.code, 'SOURCE_TOO_SHORT_FOR_TWO_MINUTE_CLIPS');
  assert.match(payload.error, /não estica nem repete/);
});
