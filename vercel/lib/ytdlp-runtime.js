'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const os = require('node:os');
const crypto = require('node:crypto');

const YOUTUBE_WATCH_URL = 'https://www.youtube.com/watch?v=';
let ytDlpModulePromise;

function getYtDlpBinaryPath() {
  const candidates = [
    process.env.YTDLP_PATH,
    path.resolve(__dirname, '..', 'bin', 'yt-dlp-nightly'),
    path.resolve(process.cwd(), 'bin', 'yt-dlp-nightly')
  ].filter(Boolean);
  const binaryPath = candidates.find(candidate => fs.existsSync(candidate));
  if (!binaryPath) {
    const error = new Error('O executável yt-dlp nightly não está disponível. Execute npm run postinstall.');
    error.code = 'YTDLP_UNAVAILABLE';
    throw error;
  }
  return binaryPath;
}

function createYtDlpAuth() {
  const encoded = String(process.env.YTDLP_COOKIES_BASE64 || '').trim();
  if (!encoded) return { args: [], cleanup() {} };
  if (encoded.length > 1_500_000 || !/^[A-Za-z0-9+/=\s]+$/.test(encoded)) {
    const error = new Error('O segredo YTDLP_COOKIES_BASE64 não contém Base64 válido.');
    error.code = 'YTDLP_COOKIES_INVALID';
    throw error;
  }
  const contents = Buffer.from(encoded.replace(/\s/g, ''), 'base64').toString('utf8');
  if (!contents.startsWith('# Netscape HTTP Cookie File') || contents.includes('\0') || !contents.includes('\t')) {
    const error = new Error('Exporte os cookies no formato Netscape antes de gerar YTDLP_COOKIES_BASE64.');
    error.code = 'YTDLP_COOKIES_INVALID';
    throw error;
  }
  const cookiePath = path.join(os.tmpdir(), `dubai-youtube-${process.pid}-${crypto.randomUUID()}.txt`);
  fs.writeFileSync(cookiePath, contents, { mode: 0o600, flag: 'wx' });
  let removed = false;
  return {
    args: ['--cookies', cookiePath],
    cleanup() {
      if (removed) return;
      removed = true;
      try { fs.unlinkSync(cookiePath); } catch (_) {}
    }
  };
}

function getYtDlpModule() {
  if (!ytDlpModulePromise) {
    ytDlpModulePromise = Promise.resolve().then(() => {
      const binaryPath = getYtDlpBinaryPath();
      return {
        spawnYtDlp: args => {
          const auth = createYtDlpAuth();
          const child = spawn(binaryPath, [...auth.args, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
          child.once('error', auth.cleanup);
          child.once('close', auth.cleanup);
          return child;
        }
      };
    }).catch(error => {
      ytDlpModulePromise = null;
      throw error;
    });
  }
  return ytDlpModulePromise;
}

function runYtDlpCapture(args, options = {}) {
  return getYtDlpModule().then(({ spawnYtDlp }) => new Promise((resolve, reject) => {
    const signal = options.signal;
    if (signal && signal.aborted) {
      reject(signal.reason || Object.assign(new Error('A consulta foi cancelada.'), { name: 'AbortError' }));
      return;
    }

    let child;
    try {
      child = spawnYtDlp(args);
    } catch (error) {
      reject(error);
      return;
    }

    const stdout = [];
    let stdoutBytes = 0;
    let stderr = '';
    let abortError = null;
    let outputLimitError = null;
    let settled = false;
    let killTimer;

    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (killTimer) clearTimeout(killTimer);
    };
    const killChild = () => {
      if (child.exitCode === null && child.signalCode === null) {
        try { child.kill('SIGTERM'); } catch (_) {}
        killTimer = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) {
            try { child.kill('SIGKILL'); } catch (_) {}
          }
        }, 1500);
        if (typeof killTimer.unref === 'function') killTimer.unref();
      }
    };
    const onAbort = () => {
      abortError = signal.reason || Object.assign(new Error('A consulta ao yt-dlp foi cancelada.'), {
        name: 'AbortError',
        code: 'ABORT_ERR'
      });
      killChild();
    };
    const fail = error => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', chunk => {
      if (settled) return;
      const buffer = Buffer.from(chunk);
      stdoutBytes += buffer.length;
      if (stdoutBytes > (options.maxOutputBytes || 8 * 1024 * 1024)) {
        outputLimitError = Object.assign(new Error('A resposta do yt-dlp excedeu o limite seguro.'), {
          code: 'YTDLP_OUTPUT_TOO_LARGE'
        });
        killChild();
        return;
      }
      stdout.push(buffer);
    });
    child.stderr.on('data', chunk => {
      if (settled) return;
      stderr = (stderr + Buffer.from(chunk).toString('utf8')).slice(-12000);
    });
    child.once('error', fail);
    child.once('close', code => {
      if (settled) return;
      settled = true;
      cleanup();
      if (abortError) {
        reject(abortError);
      } else if (outputLimitError) {
        reject(outputLimitError);
      } else if (code !== 0) {
        const error = new Error('yt-dlp não conseguiu consultar este vídeo.');
        error.code = 'YTDLP_FAILED';
        error.stderr = stderr;
        reject(error);
      } else {
        resolve(Buffer.concat(stdout).toString('utf8'));
      }
    });
  }));
}

async function getYoutubeVideoInfoWithYtDlp(videoId, signal) {
  const stdout = await runYtDlpCapture([
    '--no-warnings',
    '--js-runtimes',
    `node:${process.execPath}`,
    '--no-playlist',
    '--no-cache-dir',
    '--skip-download',
    '--dump-single-json',
    '--socket-timeout',
    '15',
    `${YOUTUBE_WATCH_URL}${encodeURIComponent(videoId)}`
  ], { signal, maxOutputBytes: 8 * 1024 * 1024 });

  try {
    return JSON.parse(stdout);
  } catch (error) {
    error.code = 'YTDLP_INVALID_JSON';
    throw error;
  }
}

async function spawnYoutubeMp4DownloadWithYtDlp(videoId, formatId) {
  const { spawnYtDlp } = await getYtDlpModule();
  const args = [
    '--no-warnings',
    '--js-runtimes',
    `node:${process.execPath}`,
    '--no-playlist',
    '--no-progress',
    '--quiet',
    '--no-cache-dir',
    '--socket-timeout',
    '20',
    '--format',
    String(formatId)
  ];
  const ffmpegPath = getFfmpegPath();
  if (ffmpegPath) args.push('--ffmpeg-location', ffmpegPath, '--merge-output-format', 'mp4');
  args.push('--output', '-', `${YOUTUBE_WATCH_URL}${encodeURIComponent(videoId)}`);
  return spawnYtDlp(args);
}

let cachedFfmpegPath;
function getFfmpegPath() {
  if (cachedFfmpegPath !== undefined) return cachedFfmpegPath;
  try {
    const candidate = process.env.FFMPEG_PATH || require('ffmpeg-static');
    cachedFfmpegPath = candidate && require('node:fs').existsSync(candidate) ? candidate : null;
  } catch (_) {
    cachedFfmpegPath = null;
  }
  return cachedFfmpegPath;
}

async function spawnYoutubeSourceMp4WithYtDlp(videoId) {
  const { spawnYtDlp } = await getYtDlpModule();
  const ffmpegPath = getFfmpegPath();
  if (!ffmpegPath) {
    const error = new Error('FFmpeg não está disponível para unir vídeo e áudio.');
    error.code = 'FFMPEG_UNAVAILABLE';
    throw error;
  }
  return spawnYtDlp([
    '--no-warnings',
    '--js-runtimes',
    `node:${process.execPath}`,
    '--no-playlist',
    '--no-progress',
    '--quiet',
    '--no-cache-dir',
    '--socket-timeout',
    '25',
    '--ffmpeg-location',
    ffmpegPath,
    '--format',
    'bestvideo[height<=720][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a]/best[ext=mp4][vcodec^=avc1]/bestvideo[ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a]',
    '--merge-output-format',
    'mp4',
    '--postprocessor-args',
    'Merger+ffmpeg_o:-movflags frag_keyframe+empty_moov',
    '--output',
    '-',
    `${YOUTUBE_WATCH_URL}${encodeURIComponent(videoId)}`
  ]);
}

async function spawnSupportedVideoDownloadWithYtDlp(videoUrl, signal) {
  const { spawnYtDlp } = await getYtDlpModule();
  if (signal && signal.aborted) {
    throw signal.reason || Object.assign(new Error('O download foi cancelado.'), {
      name: 'AbortError',
      code: 'ABORT_ERR'
    });
  }

  return spawnYtDlp([
    '--no-warnings',
    '--js-runtimes',
    `node:${process.execPath}`,
    '--no-playlist',
    '--no-progress',
    '--quiet',
    '--no-cache-dir',
    '--socket-timeout',
    '30',
    '--format',
    'best[ext=mp4][vcodec!=none][acodec!=none]',
    '--output',
    '-',
    videoUrl
  ]);
}

const spawnDouyinMp4DownloadWithYtDlp = spawnSupportedVideoDownloadWithYtDlp;

module.exports = {
  getYoutubeVideoInfoWithYtDlp,
  spawnYoutubeMp4DownloadWithYtDlp,
  spawnYoutubeSourceMp4WithYtDlp,
  spawnDouyinMp4DownloadWithYtDlp,
  spawnSupportedVideoDownloadWithYtDlp
};
