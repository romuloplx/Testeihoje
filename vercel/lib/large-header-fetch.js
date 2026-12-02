'use strict';

const http = require('node:http');
const https = require('node:https');

// YouTube occasionally sends a header block larger than undici's default 16 KiB limit.
// Keep the normal fetch path, but use Node's adjustable HTTP parser for that one case.
function nodeFetchWithLargeHeaders(input, init = {}, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    const target = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (!['https:', 'http:'].includes(target.protocol)) {
      reject(new Error('Protocolo não suportado na consulta ao YouTube.'));
      return;
    }
    const transport = target.protocol === 'https:' ? https : http;
    const headers = {};
    new Headers(init.headers || {}).forEach((value, key) => { headers[key] = value; });
    const req = transport.request(target, {
      method: init.method || 'GET',
      headers,
      maxHeaderSize: 128 * 1024
    }, res => {
      const status = res.statusCode || 500;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        if (redirectCount >= 5) {
          reject(new Error('Excesso de redirecionamentos na consulta ao YouTube.'));
          return;
        }
        const next = new URL(res.headers.location, target).toString();
        const redirectedMethod = status === 303 || ((status === 301 || status === 302) && String(init.method || 'GET').toUpperCase() === 'POST') ? 'GET' : init.method;
        resolve(nodeFetchWithLargeHeaders(next, {
          ...init,
          method: redirectedMethod,
          body: redirectedMethod === 'GET' ? undefined : init.body
        }, redirectCount + 1));
        return;
      }
      const chunks = [];
      let bytes = 0;
      res.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 32 * 1024 * 1024) {
          req.destroy(new Error('Resposta do YouTube excedeu o limite seguro.'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        const responseHeaders = new Headers();
        for (const [key, value] of Object.entries(res.headers)) {
          if (value === undefined) continue;
          responseHeaders.set(key, Array.isArray(value) ? value.join(', ') : value);
        }
        resolve(new Response(Buffer.concat(chunks), { status, headers: responseHeaders }));
      });
      res.on('error', reject);
    });
    const onAbort = () => req.destroy(init.signal.reason || new Error('Consulta cancelada.'));
    if (init.signal) {
      if (init.signal.aborted) return onAbort();
      init.signal.addEventListener('abort', onAbort, { once: true });
      resCleanup(req, () => init.signal.removeEventListener('abort', onAbort));
    }
    req.on('error', reject);
    if (init.body !== undefined && init.body !== null && String(init.method || 'GET').toUpperCase() !== 'GET') {
      req.write(init.body);
    }
    req.end();
  });
}

function resCleanup(req, cleanup) {
  req.once('close', cleanup);
}

async function fetchWithLargeHeaderFallback(input, init) {
  try {
    return await fetch(input, init);
  } catch (error) {
    if (error && error.cause && error.cause.code === 'UND_ERR_HEADERS_OVERFLOW') {
      return nodeFetchWithLargeHeaders(input, init);
    }
    throw error;
  }
}

module.exports = { fetchWithLargeHeaderFallback, nodeFetchWithLargeHeaders };
