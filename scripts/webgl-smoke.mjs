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
  await command('Page.addScriptToEvaluateOnNewDocument', {
    source: 'window.__POLY_MILITIA_AAA_DEBUG__ = true;'
  });
  // Exercise the adaptive downsample path used by high-DPI desktop and mobile displays.
  await command('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 720, deviceScaleFactor: 2, mobile: false
  });
  await command('Page.navigate', { url: 'http://127.0.0.1:' + port + '/game/index.html' });
  await delay(2200);

  const mapCountResult = await command('Runtime.evaluate', {
    expression: "document.getElementById('mapPick') ? document.getElementById('mapPick').children.length : 0",
    returnByValue: true
  });
  const mapCount = Number(mapCountResult.result?.value || 0);
  const expectedMapNames = [
    'SKYLINE RIDGE', 'CRIMSON CANYON', 'BONE CATACOMBS',
    'SUNKEN CRYPT', 'NEON CITY', 'FROZEN PEAKS', 'MOLTEN FORGE'
  ];
  if (mapCount !== expectedMapNames.length) {
    throw new Error('Expected seven maps, found ' + mapCount + '.');
  }
  await mkdir('artifacts/render-smoke', { recursive: true });
  const mapCoverage = [];

  // Start a real short seven-bot match on every map, verify the compositor
  // stays active at DPR 2, and capture the live game view rather than its menu.
  for (let index = 0; index < mapCount; index++) {
    const matchResult = await command('Runtime.evaluate', {
      expression: "(async () => { const button=document.getElementById('mapPick').children[" + index + "]; if(!button)throw new Error('Map picker option missing.'); button.click(); settings.bots=7; settings.playerName='CI_RENDER'; document.getElementById('playerName').value='CI_RENDER'; startMatch(); await new Promise(resolve=>setTimeout(resolve,550)); const renderer=window.__POLY_MILITIA_AAA__; return {map:World.name,state,fighterCount:fighters.length,bots:settings.bots,rendererActive:!!(renderer&&renderer.active),artPassActive:window.__POLY_MILITIA_ART_PASS_ACTIVE__===true,rendererFrames:renderer&&renderer.frameCount,initErrors:renderer&&renderer.initErrors,frameErrors:renderer&&renderer.frameErrors}; })()",
      awaitPromise: true,
      returnByValue: true
    });
    if (matchResult.exceptionDetails) {
      throw new Error('Could not start map ' + expectedMapNames[index] + ': ' + matchResult.exceptionDetails.text);
    }
    const sample = matchResult.result?.value || null;
    console.log('MAP RENDER CHECK', JSON.stringify(sample));
    if (!sample || sample.map !== expectedMapNames[index] || sample.state !== 'playing' ||
        sample.fighterCount !== 8 || sample.bots !== 7 || sample.rendererActive !== true || sample.artPassActive !== true ||
        !Array.isArray(sample.initErrors) || sample.initErrors.length !== 0 ||
        !Array.isArray(sample.frameErrors) || sample.frameErrors.length !== 0) {
      throw new Error('Live rendering failed on ' + expectedMapNames[index] + ': ' + JSON.stringify(sample));
    }
    mapCoverage.push(sample);

    const screenshot = await command('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false
    });
    await writeFile(
      'artifacts/render-smoke/map-' + String(index + 1).padStart(2, '0') + '.png',
      Buffer.from(screenshot.data, 'base64')
    );

    await command('Runtime.evaluate', {
      expression: 'showMenu(); true;',
      returnByValue: true
    });
    await delay(100);
  }

  const evaluation = await command('Runtime.evaluate', {
    expression: "({postDisplay:document.getElementById('gamePost').style.display,rendererActive:!!(window.__POLY_MILITIA_AAA__&&window.__POLY_MILITIA_AAA__.active),artPassActive:window.__POLY_MILITIA_ART_PASS_ACTIVE__===true,rendererError:window.__POLY_MILITIA_AAA__&&window.__POLY_MILITIA_AAA__.error,frameCount:window.__POLY_MILITIA_AAA__&&window.__POLY_MILITIA_AAA__.frameCount,webglVersion:document.getElementById('gamePost').getContext('webgl2').getParameter(document.getElementById('gamePost').getContext('webgl2').VERSION),devicePixelRatio,sourceWidth:document.getElementById('game').width,sourceHeight:document.getElementById('game').height,outputWidth:document.getElementById('gamePost').width,outputHeight:document.getElementById('gamePost').height})",
    returnByValue: true
  });
  const diagnostics = evaluation.result?.value || null;
  console.log(JSON.stringify({ diagnostics, runtimeExceptions, mapCoverage }, null, 2));

  if (!diagnostics || diagnostics.rendererActive !== true || diagnostics.artPassActive !== true ||
      diagnostics.postDisplay !== 'block' ||
      !String(diagnostics.webglVersion || '').includes('WebGL 2') ||
      diagnostics.devicePixelRatio !== 2 ||
      !(diagnostics.outputWidth < diagnostics.sourceWidth) ||
      Number(diagnostics.frameCount || 0) < 3) {
    throw new Error('WebGL2 renderer or adaptive DPR-2 downsampling failed.');
  }
  if (runtimeExceptions.length) {
    throw new Error('JavaScript runtime exceptions: ' + runtimeExceptions.join(' | '));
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
