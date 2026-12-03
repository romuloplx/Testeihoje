'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const YTDLP_VERSION = '2026.12.02.233149';
const RELEASE_BASE = `https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/download/${YTDLP_VERSION}`;
const YTDLP_BINARIES = {
  'linux-x64-glibc': {
    asset: 'yt-dlp_linux',
    sha256: '23ca93c70cc3448bbe90149ce3c09244aa826bf314fc033203880b2617b27e53'
  },
  'linux-arm64-glibc': {
    asset: 'yt-dlp_linux_aarch64',
    sha256: 'a36fd168316d6b080d9043b007e56685ea141a160d13e0e1e75b961d8be812ca'
  },
  'linux-x64-musl': {
    asset: 'yt-dlp_musllinux',
    sha256: '54a10f20171ebf376e235d1ecf5b13f444140298b4e75d9f918303706ec55827'
  }
};

function getTarget() {
  if (process.platform !== 'linux' || !['x64', 'arm64'].includes(process.arch)) return null;
  let libc = 'musl';
  try {
    if (process.report.getReport().header.glibcVersionRuntime) libc = 'glibc';
  } catch (_) {}
  // Vercel currently uses x64 glibc. An arm64 musl build can be added when needed.
  if (process.arch === 'arm64' && libc === 'musl') return null;
  return `${process.platform}-${process.arch}-${libc}`;
}

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

async function prepareYtDlp() {
  const target = getTarget();
  if (!target || !YTDLP_BINARIES[target]) {
    console.warn(`[yt-dlp] no pinned standalone binary for ${process.platform}-${process.arch}; YouTube requires Linux x64/arm64.`);
    return;
  }

  const { asset, sha256: expectedHash } = YTDLP_BINARIES[target];
  const destination = path.join(process.cwd(), 'bin', 'yt-dlp-nightly');
  if (fs.existsSync(destination) && sha256(destination) === expectedHash) {
    fs.chmodSync(destination, 0o755);
    console.log(`[yt-dlp] ${YTDLP_VERSION} already verified`);
    return;
  }

  const response = await fetch(`${RELEASE_BASE}/${asset}`, {
    redirect: 'follow',
    headers: { 'User-Agent': 'dubai-pro-ytdlp-setup' },
    signal: AbortSignal.timeout(120000)
  });
  if (!response.ok) throw new Error(`[yt-dlp] download failed with HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 1000000 || bytes.length > 60 * 1024 * 1024) {
    throw new Error(`[yt-dlp] unexpected binary size: ${bytes.length}`);
  }
  const actualHash = crypto.createHash('sha256').update(bytes).digest('hex');
  if (actualHash !== expectedHash) {
    throw new Error(`[yt-dlp] SHA-256 mismatch: expected ${expectedHash}, got ${actualHash}`);
  }

  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, bytes, { mode: 0o755 });
  fs.chmodSync(temporary, 0o755);
  fs.renameSync(temporary, destination);
  console.log(`[yt-dlp] installed and verified nightly ${YTDLP_VERSION} (${target})`);
}

async function main() {
  await prepareYtDlp();

  // ytdl-core's isolated player needs this no-op lifecycle hook added by recent YouTube players.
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
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
