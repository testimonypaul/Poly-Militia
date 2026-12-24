import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';

const root = resolve('dist');
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const filePath = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!filePath.startsWith(root + sep) && filePath !== resolve(root, 'index.html')) {
      response.writeHead(403).end('Forbidden');
      return;
    }
    const body = await readFile(filePath);
    response.writeHead(200, {
      'Content-Type': mime[extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    response.end(body);
  } catch {
    response.writeHead(404).end('Not found');
  }
});

function delay(ms) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
}

async function waitFor(readiness, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const value = await readiness();
      if (value) return value;
    } catch {}
    await delay(250);
  }
  throw new Error('Timed out waiting for ' + label);
}

const port = await new Promise((resolveListen, rejectListen) => {
  server.once('error', rejectListen);
  server.listen(0, '127.0.0.1', () => resolveListen(server.address().port));
});

const candidates = ['/usr/bin/google-chrome', '/usr/bin/chromium', 'google-chrome', 'chromium'];
const chrome = candidates.find((candidate) => {
  if (candidate.startsWith('/')) return existsSync(candidate);
  return spawnSync('which', [candidate], { stdio: 'ignore' }).status === 0;
});
if (!chrome) {
  server.close();
  throw new Error('Chrome/Chromium was not found on this runner.');
}

const profile = '/tmp/poly-militia-webgl-smoke-' + process.pid;
const browser = spawn(chrome, [
  '--headless=new',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--disable-gpu-sandbox',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--remote-allow-origins=*',
  '--remote-debugging-address=127.0.0.1',
  '--remote-debugging-port=9222',
  '--user-data-dir=' + profile,
  '--window-size=1280,720',
  'about:blank'
], { stdio: 'ignore' });

let socket;
try {
  await waitFor(async () => {
    const response = await fetch('http://127.0.0.1:9222/json/version');
    return response.ok ? response.json() : null;
  }, 30000, 'Chrome DevTools endpoint');

  const pageTargetResponse = await fetch('http://127.0.0.1:9222/json/new?about:blank', { method: 'PUT' });
  if (!pageTargetResponse.ok) throw new Error('Could not create a Chrome tab: ' + pageTargetResponse.status);
  const pageTarget = await pageTargetResponse.json();

  socket = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolveOpen, rejectOpen) => {
    socket.addEventListener('open', resolveOpen, { once: true });
    socket.addEventListener('error', rejectOpen, { once: true });
  });

  let nextId = 0;
  const pending = new Map();
  const runtimeExceptions = [];
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      runtimeExceptions.push(message.params.exceptionDetails?.text || 'JavaScript runtime exception');
    }
    if (message.id && pending.has(message.id)) {
      const entry = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message));
      else entry.resolve(message.result || {});
    }
  });

  function command(method, params) {
    const id = ++nextId;
    return new Promise((resolveCommand, rejectCommand) => {
      pending.set(id, { resolve: resolveCommand, reject: rejectCommand });
      socket.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }

  await command('Runtime.enable');
  await command('Page.enable');
  await command('Page.navigate', { url: 'http://127.0.0.1:' + port + '/game/index.html' });
  await delay(2200);

  const mapCountResult = await command('Runtime.evaluate', {
    expression: "document.getElementById('mapPick') ? document.getElementById('mapPick').children.length : 0",
    returnByValue: true
  });
  const mapCount = Number(mapCountResult.result?.value || 0);
  await mkdir('artifacts/render-smoke', { recursive: true });

  // Visit every existing map from the game's own map picker and capture the
  // fully composited frame so the same shader stack is exercised across themes.
  for (let index = 0; index < mapCount; index++) {
    await command('Runtime.evaluate', {
      expression: "document.getElementById('mapPick').children[" + index + "].click(); true;",
      returnByValue: true
    });
    await delay(450);
    const screenshot = await command('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false
    });
    await writeFile(
      'artifacts/render-smoke/map-' + String(index + 1).padStart(2, '0') + '.png',
      Buffer.from(screenshot.data, 'base64')
    );
  }

  const evaluation = await command('Runtime.evaluate', {
    expression: "new Promise(resolve => setTimeout(() => { const c=document.getElementById('gamePost'); const g=c&&c.getContext('webgl2'); const r=window.__POLY_MILITIA_AAA__; resolve({postDisplay:c&&c.style.display, rendererActive:!!(r&&r.active), rendererError:r&&r.error, frameCount:r&&r.frameCount, webglVersion:g&&g.getParameter(g.VERSION), width:c&&c.width, height:c&&c.height, mapCount:document.getElementById('mapPick')&&document.getElementById('mapPick').children.length}); }, 350))",
    awaitPromise: true,
    returnByValue: true
  });

  const diagnostics = evaluation.result?.value || null;
  console.log(JSON.stringify({ diagnostics, runtimeExceptions, screenshotMaps: mapCount }, null, 2));

  if (mapCount !== 7) {
    throw new Error('Expected seven maps, found ' + mapCount + '.');
  }
  if (!diagnostics || diagnostics.rendererActive !== true ||
      diagnostics.postDisplay !== 'block' ||
      !String(diagnostics.webglVersion || '').includes('WebGL 2') ||
      Number(diagnostics.frameCount || 0) < 3) {
    throw new Error('WebGL2 renderer did not stay active across all seven maps.');
  }
  if (runtimeExceptions.length) {
    throw new Error('JavaScript runtime exceptions: ' + runtimeExceptions.join(' | '));
  }
  console.log('WebGL2 renderer smoke test passed.');
} finally {
  if (socket) socket.close();
  browser.kill('SIGTERM');
  server.close();
}
