// Opens web pages in the real iPhone Safari, inside Apple's iPhone simulator, and
// takes photos of what it shows. Runs on a Mac with Xcode. No packages needed.
//
//   node iphone-check/check.mjs https://example.com "/" "/#about"
//
// Set IPHONE to choose a model. The default is iPhone 11.

import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const MAX_PHOTOS_PER_PAGE = 6;
const TRIES_PER_PAGE = 3;
// In seconds. One request to a working Safari takes well under a minute, even on
// a slow Mac. Starting Safari has its own limits inside safaridriver, and this has
// to be longer than those: a dropped request leaves Safari tied to it.
const ANSWER_LIMIT = 120;
const START_LIMIT = 290;
// Right after the iPhone starts it is busy, and the first tries often fail.
const CONNECT_LIMIT = 600;
const photos = join(dirname(fileURLToPath(import.meta.url)), 'photos');

const [address, ...paths] = process.argv.slice(2);
const model = process.env.IPHONE || 'iPhone 11';
const site = checkAddress(address);
const pages = paths.length ? paths : ['/'];

function checkAddress(text) {
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`"${text}" is not a web address. It has to start with https://`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Only http and https addresses work.');
  }
  return url;
}

// The time limits are long on purpose. GitHub's Intel Macs are slow, and a new
// iPhone's first start alone can take over 5 minutes there. The workflow has its
// own limit for a run that is really stuck.
const simctl = (...args) =>
  execFileSync('xcrun', ['simctl', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 20 * 60_000,
  });

const started = Date.now();
const log = (text) => console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(4)}s  ${text}`);

/** Makes a new iPhone of the chosen model, on the newest iOS that model can run. */
function makePhone() {
  const { runtimes } = JSON.parse(simctl('list', 'runtimes', '--json'));
  const usable = runtimes
    .filter((runtime) => runtime.isAvailable && runtime.platform === 'iOS')
    .sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }));
  for (const runtime of usable) {
    const type = runtime.supportedDeviceTypes.find((device) => device.name === model);
    if (type) {
      const id = simctl('create', 'iphone-check', type.identifier, runtime.identifier).trim();
      return { id, ios: runtime.version };
    }
  }
  const names = usable.flatMap((runtime) => runtime.supportedDeviceTypes.map((d) => d.name));
  throw new Error(`No simulator for "${model}". This Mac has: ${[...new Set(names)].join(', ')}`);
}

async function webdriver(method, path, body, seconds = ANSWER_LIMIT) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(seconds * 1000),
  });
  const { value } = await response.json();
  if (value?.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
}

let driver;
let port = 4554;

/** Starts safaridriver and waits until it answers, which can take a while on a slow Mac. */
async function startDriver() {
  for (let attempt = 1; ; attempt += 1) {
    // A new port each time, because the last one can stay busy after a freeze.
    port += 1;
    driver = spawn('safaridriver', ['--port', String(port)], { stdio: 'inherit' });
    const end = Date.now() + ANSWER_LIMIT * 1000;
    while (Date.now() < end) {
      try {
        await webdriver('GET', '/status', undefined, 10);
        return;
      } catch {
        await sleep(1000);
      }
    }
    await stopDriver();
    if (attempt === 3) throw new Error('safaridriver did not start in 3 tries');
    log('safaridriver did not start. Trying again.');
  }
}

async function stopDriver() {
  if (!driver) return;
  if (driver.exitCode === null && driver.signalCode === null) {
    const gone = once(driver, 'exit');
    driver.kill();
    await Promise.race([gone, sleep(10_000, undefined, { ref: false })]);
    driver.kill('SIGKILL');
  }
  driver = undefined;
}

/** Closes Safari after a problem, so that it can be opened from scratch. */
async function closeSafari(phone, session) {
  await webdriver('DELETE', session, undefined, 20).catch(() => {});
  await stopDriver();
  try {
    simctl('terminate', phone.id, 'com.apple.mobilesafari');
  } catch {
    // It was closed already.
  }
}

async function openSafari(phone) {
  await startDriver();
  try {
    simctl('launch', phone.id, 'com.apple.mobilesafari');
  } catch {
    // safaridriver opens Safari itself if this did not.
  }
  const end = Date.now() + CONNECT_LIMIT * 1000;
  for (;;) {
    try {
      const capabilities = {
        alwaysMatch: {
          browserName: 'Safari',
          platformName: 'iOS',
          'safari:useSimulator': true,
          'safari:deviceUDID': phone.id,
        },
      };
      const { sessionId } = await webdriver('POST', '/session', { capabilities }, START_LIMIT);
      return `/session/${sessionId}`;
    } catch (error) {
      if (Date.now() > end) throw error;
      log(`Safari was not ready (${error.message}). Trying again.`);
      await sleep(5000);
    }
  }
}

/** Runs inside the page. */
const LOOK = `
  const root = document.documentElement;
  return {
    title: document.title,
    screen: innerWidth,
    width: root.scrollWidth,
    height: root.scrollHeight,
    view: innerHeight,
    brokenPictures: [...document.images]
      .filter((image) => image.complete && image.naturalWidth === 0 && image.currentSrc)
      .map((image) => image.currentSrc),
  };`;

async function checkPage(session, phone, path, number) {
  const url = new URL(path, site).href;
  log(`Opening ${url}`);
  await webdriver('POST', `${session}/url`, { url });
  await sleep(2500);
  const run = (script, ...args) => webdriver('POST', `${session}/execute/sync`, { script, args });
  const page = await run(LOOK);

  const steps = Math.min(MAX_PHOTOS_PER_PAGE, Math.ceil(page.height / page.view));
  // One photo of the whole phone. A new iPhone shows a Safari tip over part of it.
  simctl('io', phone.id, 'screenshot', join(photos, `page-${number}-whole-phone.png`));
  // Then the page from top to bottom, without Safari's bars or tips.
  for (let step = 0; step < steps; step += 1) {
    await run('scrollTo(0, arguments[0])', step * page.view);
    await sleep(700);
    const png = await webdriver('GET', `${session}/screenshot`);
    writeFileSync(join(photos, `page-${number}-part-${step + 1}.png`), Buffer.from(png, 'base64'));
  }

  const problems = [];
  if (page.width > page.screen + 1) {
    problems.push(`can be dragged sideways: ${page.width} wide on a ${page.screen} wide screen`);
  }
  for (const picture of page.brokenPictures) problems.push(`broken picture: ${picture}`);
  return { url, title: page.title, photos: steps + 1, problems };
}

rmSync(photos, { recursive: true, force: true });
mkdirSync(photos, { recursive: true });

const phone = makePhone();
log(`Starting ${model} with iOS ${phone.ios}`);
const results = [];
try {
  simctl('bootstatus', phone.id, '-b');
  log('The iPhone is on. Opening Safari');
  let session = await openSafari(phone);
  for (const [index, path] of pages.entries()) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        results.push(await checkPage(session, phone, path, index + 1));
        break;
      } catch (error) {
        if (attempt === TRIES_PER_PAGE) {
          throw new Error(`Safari could not finish ${path} in ${attempt} tries. The last problem: ${error.message}`);
        }
        log(`Safari had a problem (${error.message}). Opening it again.`);
        await closeSafari(phone, session);
        session = await openSafari(phone);
      }
    }
  }
} finally {
  await stopDriver();
  simctl('delete', phone.id);
}

const failed = results.some((result) => result.problems.length > 0);
const report = [
  `## ${failed ? 'Problems found' : 'Looks fine'}: ${model}, iOS ${phone.ios}, Safari`,
  ...results.flatMap(({ url, title, photos: count, problems }, index) => [
    `- Page ${index + 1}, ${url} ("${title}"): ${count} photo(s)`,
    ...problems.map((problem) => `  - ${problem}`),
  ]),
].join('\n');
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
process.exitCode = failed ? 1 : 0;
