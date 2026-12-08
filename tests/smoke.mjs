// ROTTA CI: synthetic-only browser smoke test; no user trips or credentials.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { chromium } from 'playwright';

const files = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/styles.css', 'styles.css'],
  ['/app.js', 'app.js'],
  ['/service-worker.js', 'service-worker.js'],
  ['/manifest.webmanifest', 'manifest.webmanifest'],
  ['/favicon.svg', 'favicon.svg'],
  ['/icon-192.png', 'icon-192.png'],
  ['/icon-512.png', 'icon-512.png'],
]);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  const filename = req.method === 'GET' ? files.get(pathname) : undefined;
  if (!filename) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  try {
    const data = await readFile(join(process.cwd(), filename));
    const extension = filename.slice(filename.lastIndexOf('.'));
    res.writeHead(200, {
      'Content-Type': types[extension] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  } catch (error) {
    res.writeHead(500);
    res.end('Test asset unavailable');
  }
});

let browser;
try {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  await page.goto(`http://127.0.0.1:${address.port}/`, {
    waitUntil: 'domcontentloaded',
  });
  await page.locator('#vault-title').waitFor({ state: 'visible', timeout: 15000 });
  assert.match(await page.locator('#vault-title').textContent(), /Proteggi i tuoi viaggi/);

  // This is a fixed synthetic test value, NOT a real password.
  const passphrase = 'ROTTA-CI-synthetic-only-passphrase';
  await page.locator('#vault-password').fill(passphrase);
  await page.locator('#vault-confirm').fill(passphrase);
  await page.locator('#vault-submit').click();
  await page.locator('#app').waitFor({ state: 'visible', timeout: 30000 });
  await page.locator('#page [data-nav="settings"]').waitFor({ state: 'visible' });
  await page.locator('#page [data-nav="settings"]').click();
  await page.locator('#page [data-action="import"]').waitFor({ state: 'visible' });

  const vault = await page.evaluate(() => localStorage.getItem('rotta_vault_v2'));
  assert.ok(vault, 'Encrypted vault must exist');
  assert.ok(!vault.includes('Buenos Aires'), 'Vault must not store demo trip in cleartext');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#vault-title').waitFor({ state: 'visible', timeout: 15000 });
  assert.match(await page.locator('#vault-title').textContent(), /Sblocca ROTTA/);
  await page.locator('#vault-password').fill('incorrect-passphrase');
  await page.locator('#vault-submit').click();
  await page.waitForFunction(
    () => document.querySelector('#vault-error')?.textContent?.includes('Passphrase errata'),
    null,
    { timeout: 15000 },
  );
  await page.locator('#vault-password').fill(passphrase);
  await page.locator('#vault-submit').click();
  await page.locator('#app').waitFor({ state: 'visible', timeout: 30000 });
  await page.locator('#page [data-nav="settings"]').waitFor({ state: 'visible' });

  assert.deepEqual(errors, [], 'Browser must not emit uncaught JavaScript errors');
  console.log('PASS: startup, vault, persistence, wrong passphrase and settings');
} finally {
  if (browser) await browser.close();
  if (server.listening) await new Promise(resolve => server.close(resolve));
}
