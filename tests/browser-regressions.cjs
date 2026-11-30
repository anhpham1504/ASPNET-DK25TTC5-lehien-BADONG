'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdir, readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { extname, join, resolve, sep } = require('node:path');
const { test, before, after } = require('node:test');
const { chromium } = require('playwright');

assert.ok(process.argv[2], 'Pass the Release publish wwwroot directory.');
const webRoot = resolve(process.argv[2]);
const diagnosticsPath = resolve(process.argv[3] || 'artifacts/browser-regressions');
const pagesBase = '/ASPNET-DK25TTC5-lehien-BADONG/';
const mediaTypes = {
  '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg',
  '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webp': 'image/webp',
};

let server;
let browser;
let origin;

before(async () => {
  const shell = await readFile(resolve(webRoot, 'index.html'), 'utf8');
  const fallback = await readFile(resolve(webRoot, '404.html'), 'utf8');
  assert.ok(shell.includes('<base href="/" />'), 'Use freshly published wwwroot.');
  assert.ok(fallback.includes('__SITE_BASE__'), 'Expected the GitHub Pages 404 template.');

  // Mirror the Pages build and 404 response using the published HTML templates.
  const pagesShell = shell.replace('<base href="/" />', '<base href="' + pagesBase + '" />');
  const pagesFallback = fallback.replaceAll('__SITE_BASE__', pagesBase);
  server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    const isPages = path.startsWith(pagesBase);
    const asset = isPages ? path.slice(pagesBase.length) : path.slice(1);
    const file = resolve(webRoot, asset || 'index.html');

    if (!file.startsWith(webRoot + sep)) {
      response.writeHead(400).end();
      return;
    }

    if (!asset || asset === 'index.html' || !extname(asset)) {
      const usePagesFallback = isPages && asset && asset !== 'index.html';
      response.writeHead(usePagesFallback ? 404 : 200, { 'content-type': mediaTypes['.html'] })
        .end(usePagesFallback ? pagesFallback : isPages ? pagesShell : shell);
      return;
    }

    try {
      const body = await readFile(file);
      response.writeHead(200, {
        'content-type': mediaTypes[extname(file)] || 'application/octet-stream',
      }).end(body);
    } catch (error) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
    }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ chromiumSandbox: true });
  console.log('Chromium ' + browser.version() + ' · ' + webRoot);
});

after(async () => {
  try {
    await browser?.close();
  } finally {
    if (server) await new Promise((done) => server.close(done));
  }
});

function browserTest(name, viewport, run, deviceScaleFactor = 1) {
  test(name, { timeout: 45000 }, async (t) => {
    const context = await browser.newContext({ viewport, deviceScaleFactor, reducedMotion: 'reduce' });
    await context.route('https://anhpham1504.github.io/**', (route) => route.abort('blockedbyclient'));
    await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const failures = [];
    const expectedFallback = origin + pagesBase + 'cam-nang?release=1';
    page.on('pageerror', (error) => failures.push(error.message));
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      if (message.location().url === expectedFallback + '#chuan-bi' &&
          /^Failed to load resource: .*\b404\b/.test(message.text())) return;
      failures.push(message.text() + ' ' + message.location().url);
    });
    page.on('requestfailed', (request) => {
      failures.push(request.url() + ' ' + request.failure().errorText);
    });
    page.on('response', (response) => {
      // Pages serves its intentional fallback as an HTTP 404 document.
      if (response.status() === 404 && response.request().isNavigationRequest() &&
          response.url() === expectedFallback) return;
      if (response.status() >= 400) failures.push(response.status() + ' ' + response.url());
    });

    let failed = false;
    try {
      await run(page);
      assert.deepEqual(failures, [], 'Browser errors and failed requests');
    } catch (error) {
      failed = true;
      await mkdir(diagnosticsPath, { recursive: true });
      const namePart = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '');
      await page.screenshot({ path: join(diagnosticsPath, namePart + '.png'), timeout: 3000 }).catch(() => {});
      await context.tracing.stop({ path: join(diagnosticsPath, namePart + '.zip') });
      throw error;
    } finally {
      if (!failed) await context.tracing.stop();
      t.diagnostic('Browser errors and failed requests: ' + JSON.stringify(failures));
      await context.close();
    }
  });
}

const desktop = { width: 1280, height: 720 };


const guideIds = ['thoi-diem', 'chuan-bi', 'di-chuyen', 'van-hoa', 'gia-dinh', 'faq'];
const guideToc = (page) => page.getByRole('navigation', { name: 'Mục lục cẩm nang' });
const guideLink = (page, id) => guideToc(page).locator('a[href$="#' + id + '"]');

async function expectFragment(page, route, id) {
  assert.equal(page.url(), origin + route + '#' + id);
  await page.waitForFunction((targetId) => {
    const target = document.getElementById(targetId);
    const header = document.querySelector('.site-header');
    if (!target || !header) return false;
    const top = target.getBoundingClientRect().top;
    const headerBottom = header.getBoundingClientRect().bottom;
    return document.activeElement === target && top >= headerBottom - 1 && top < innerHeight;
  }, id, { timeout: 4000 });
}

for (const input of ['mouse', 'keyboard']) {
  browserTest('Guide TOC keeps route and focuses all six sections (' + input + ')', desktop, async (page) => {
    const route = '/cam-nang?release=1';
    await page.goto(origin + route);
    await guideToc(page).waitFor();
    assert.equal(await guideToc(page).getByRole('link').count(), guideIds.length);
    const started = await page.evaluate(() => performance.timeOrigin);
    for (const id of guideIds) {
      const link = guideLink(page, id);
      if (input === 'mouse') await link.click();
      else await link.press('Enter');
      await expectFragment(page, route, id);
    }
    assert.equal(await page.evaluate(() => performance.timeOrigin), started);
  });
}

browserTest('Back and Forward restore the guide fragment and its focus', desktop, async (page) => {
  const route = '/cam-nang?release=1';
  await page.goto(origin + route);
  await guideToc(page).waitFor();
  const started = await page.evaluate(() => performance.timeOrigin);
  await guideLink(page, 'chuan-bi').press('Enter');
  await expectFragment(page, route, 'chuan-bi');
  await guideLink(page, 'faq').click();
  await expectFragment(page, route, 'faq');
  await page.goBack();
  await expectFragment(page, route, 'chuan-bi');
  await page.goForward();
  await expectFragment(page, route, 'faq');
  assert.equal(await page.evaluate(() => performance.timeOrigin), started);
});

async function activateSkipLink(page, route) {
  const skip = page.getByRole('link', { name: 'Bỏ qua đến nội dung' });
  const startsAtBody = await page.evaluate(() => document.activeElement === document.body);
  await page.keyboard.press(startsAtBody ? 'Tab' : 'Shift+Tab');
  // Blazor can focus the route heading during initial render.
  for (let step = 0; !startsAtBody && step < 20; step++) {
    if (await skip.evaluate((element) => document.activeElement === element)) break;
    await page.keyboard.press('Shift+Tab');
  }
  await skip.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  assert.ok(await skip.evaluate((element) => document.activeElement === element &&
    element.getBoundingClientRect().top >= 0 && getComputedStyle(element).outlineStyle !== 'none'));
  await page.keyboard.press('Enter');
  assert.equal(page.url(), origin + route + '#main-content');
  await page.waitForFunction(() => document.activeElement?.matches('main#main-content'), null, { timeout: 3000 });
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.closest('main')?.id), 'main-content');
}

for (const route of [
  '/', '/gioi-thieu', '/kham-pha', '/kham-pha/bien-ba-dong', '/am-thuc', '/am-thuc/dua-sap',
  '/thu-vien', '/cam-nang', '/lich-trinh', '/lien-he', '/kham-pha/khong-ton-tai', '/duong-dan-khong-ton-tai',
]) {
  browserTest('Keyboard skip link preserves ' + route, desktop, async (page) => {
    const url = route + '?release=1';
    await page.goto(origin + url);
    await page.locator('main h1').waitFor();
    const started = await page.evaluate(() => performance.timeOrigin);
    await activateSkipLink(page, url);
    assert.equal(await page.evaluate(() => performance.timeOrigin), started);
  });
}

for (const route of ['/gioi-thieu', '/lien-he']) {
  browserTest('Travel link from ' + route + ' focuses the guide section', desktop, async (page) => {
    await page.goto(origin + route);
    const link = page.locator('main a[href="cam-nang#di-chuyen"]');
    await link.waitFor();
    const started = await page.evaluate(() => performance.timeOrigin);
    await link.click();
    await page.waitForURL(origin + '/cam-nang#di-chuyen');
    await expectFragment(page, '/cam-nang', 'di-chuyen');
    await page.goBack();
    await page.waitForURL(origin + route);
    await page.goForward();
    await expectFragment(page, '/cam-nang', 'di-chuyen');
    assert.equal(await page.evaluate(() => performance.timeOrigin), started);
  });
}

browserTest('Pages base path preserves fragment, query, focus and history through the 404 fallback', desktop, async (page) => {
  const route = pagesBase + 'cam-nang?release=1';
  const deepLink = origin + route + '#chuan-bi';
  const response = await page.goto(deepLink, { waitUntil: 'commit' });
  assert.equal(response.status(), 404, 'The direct request uses the Pages fallback document.');
  await page.waitForURL(deepLink);
  await expectFragment(page, route, 'chuan-bi');
  await guideLink(page, 'faq').click();
  await expectFragment(page, route, 'faq');
  await page.goBack();
  await expectFragment(page, route, 'chuan-bi');
  await page.goForward();
  await expectFragment(page, route, 'faq');

  await page.goto(origin + pagesBase);
  await page.locator('main h1').waitFor();
  await activateSkipLink(page, pagesBase);
  await page.locator('.desktop-nav a[href="gioi-thieu"]').click();
  await page.waitForURL(origin + pagesBase + 'gioi-thieu');
  await page.waitForFunction(() => document.activeElement?.matches('main h1'));
  await activateSkipLink(page, pagesBase + 'gioi-thieu');
});

browserTest('Mobile menu traps focus and restores it on Escape', { width: 390, height: 844 }, async (page) => {
  await page.goto(origin + '/cam-nang');
  const menu = page.getByRole('button', { name: 'Mở menu' });
  await menu.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await page.waitForFunction(() => document.activeElement?.matches('.mobile-menu__close'));
  await page.keyboard.press('Shift+Tab');
  assert.ok(await dialog.evaluate((element) => element.contains(document.activeElement)));
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.matches('.menu-toggle'));
});

browserTest('Guide FAQ expands from its fragment with keyboard focus intact', desktop, async (page) => {
  await page.goto(origin + '/cam-nang#faq');
  await expectFragment(page, '/cam-nang', 'faq');
  const toggle = page.locator('#faq button[aria-expanded]').first();
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  await page.keyboard.press('Tab');
  assert.ok(await toggle.evaluate((element) => element === document.activeElement));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-expanded') === 'true');
});

browserTest('Itinerary tab retains arrow-key navigation', desktop, async (page) => {
  await page.goto(origin + '/lich-trinh');
  const tabs = page.getByRole('tab');
  await tabs.first().press('ArrowRight');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-selected') === 'true');
  assert.ok(await tabs.nth(1).evaluate((tab) => tab === document.activeElement));
  await page.getByRole('tabpanel').waitFor();
});


const viewportMatrix = [
  [320, 568], [375, 667], [390, 844], [768, 1024], [844, 390], [1024, 768],
  [1280, 720], [1366, 768], [1440, 900], [1676, 871], [1920, 1080],
];

async function heroMetrics(page) {
  const heading = page.locator('.hero h1');
  await heading.waitFor();
  await page.evaluate(() => document.fonts.ready);
  return heading.evaluate((h1) => {
    const hero = h1.closest('.hero');
    const eyebrow = hero.querySelector('.eyebrow');
    const description = hero.querySelector('.hero__content > p:not(.eyebrow)');
    const image = hero.querySelector('img');
    const phrase = h1.querySelector('em').firstChild;
    const range = document.createRange();
    const start = phrase.textContent.indexOf('miền Tây.');
    range.setStart(phrase, start);
    range.setEnd(phrase, phrase.textContent.length);
    return {
      heroHeight: hero.offsetHeight,
      headingFont: getComputedStyle(h1).fontSize,
      headingLine: getComputedStyle(h1).lineHeight,
      eyebrowFont: getComputedStyle(eyebrow).fontSize,
      eyebrowColor: getComputedStyle(eyebrow).color,
      descriptionFont: getComputedStyle(description).fontSize,
      descriptionColor: getComputedStyle(description).color,
      phraseLines: range.getClientRects().length,
      ctaBottom: Math.max(...Array.from(hero.querySelectorAll('.button'), (link) => link.getBoundingClientRect().bottom)),
      headerBottom: document.querySelector('.site-header').getBoundingClientRect().bottom,
      overflow: document.documentElement.scrollWidth - innerWidth,
      coverWidth: Math.round(Math.max(image.offsetWidth, image.offsetHeight * 16 / 9)),
      source: new URL(image.currentSrc).pathname,
    };
  });
}

if (process.env.BA_DONG_VISUAL_QA === '1') {
  for (const [width, height] of viewportMatrix) {
    const viewport = { width, height };
    const size = width + 'x' + height;
    browserTest('Visual home ' + size, viewport, async (page) => {
      await page.goto(origin);
      const metrics = await heroMetrics(page);
      await mkdir(diagnosticsPath, { recursive: true });
      await page.screenshot({ path: join(diagnosticsPath, 'home-' + size + '.png'), animations: 'disabled' });
      console.log('HOME ' + size + ' ' + JSON.stringify(metrics));

      if (![320, 375, 390, 844, 1280, 1676].includes(width)) return;
      const colors = await page.locator('.hero').evaluate((hero) => {
        const samples = [
          ['h1', '.hero h1', '#ffffff', true],
          ['em', '.hero h1 em', getComputedStyle(hero).getPropertyValue('--sand-200'), true],
          ['eyebrow', '.hero .eyebrow', null, false],
          ['description', '.hero__content > p:not(.eyebrow)', null, false],
          ['meta', '.hero__meta', null, false],
          ['cta-primary', '.hero .button--primary', null, false],
          ['cta-secondary', '.hero .button--ghost', null, false],
        ];
        return samples.map(([name, selector, color, large]) => {
          const element = hero.querySelector(selector);
          const range = document.createRange();
          if (name === 'h1') range.selectNode(element.firstChild);
          else range.selectNodeContents(element);
          return { name, color: color || getComputedStyle(element).color, large,
            rects: Array.from(range.getClientRects(), ({ x, y, width, height }) => ({ x, y, width, height })) };
        });
      });
      console.log('CONTRAST ' + size + ' ' + JSON.stringify(colors));
      await page.evaluate(() => {
        for (const text of document.querySelectorAll('.hero h1, .hero h1 em, .hero__content > p, .hero__meta, .hero .button')) {
          text.style.setProperty('color', 'transparent', 'important');
          text.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
          text.style.setProperty('text-shadow', 'none', 'important');
        }
        document.querySelector('.hero h1 em').style.setProperty('background', 'none', 'important');
      });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      await page.screenshot({ path: join(diagnosticsPath, 'background-' + size + '.png'), animations: 'disabled' });
    });
  }

  for (const [route, label, selector] of [
    ['/cam-nang', 'guide', '.toc-layout'],
    ['/gioi-thieu', 'about', '.page-hero'],
    ['/gioi-thieu', 'about-photography', '.sensory-grid'],
    ['/gioi-thieu', 'about-location', '.location-card__map'],
    ['/lich-trinh', 'itinerary', '.page-hero'],
    ['/lich-trinh', 'itinerary-timeline', '.timeline-card'],
    ['/kham-pha', 'explore', '.card-grid'],
    ['/kham-pha/bien-ba-dong', 'detail', '.detail-hero'],
    ['/kham-pha/hang-duong-ven-bien', 'detail-illustrative', '.detail-hero'],
  ]) {
    for (const [width, height] of [[390, 844], [768, 1024], [1280, 720]]) {
      browserTest('Visual ' + label + ' ' + width + 'x' + height, { width, height }, async (page) => {
        await page.goto(origin + route);
        await page.locator('main h1').waitFor();
        await page.evaluate(() => document.fonts.ready);
        const section = page.locator(selector).first();
        if (label !== 'detail' && label !== 'detail-illustrative') {
          await section.evaluate((element) => {
            const header = document.querySelector('.site-header');
            scrollTo(0, Math.max(0, element.getBoundingClientRect().top + scrollY - header.offsetHeight));
          });
          await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        }
        await section.locator('img').evaluateAll((images) => Promise.all(images.map((image) => {
          image.loading = 'eager';
          return image.decode();
        })));
        await mkdir(diagnosticsPath, { recursive: true });
        await page.screenshot({
          path: join(diagnosticsPath, label + '-' + width + 'x' + height + '.png'),
          animations: 'disabled',
        });
        console.log('PAGE ' + label + ' ' + width + 'x' + height + ' ' + JSON.stringify(
          await page.evaluate(() => ({
            overflow: document.documentElement.scrollWidth - innerWidth,
            detailCtaBottom: Array.from(document.querySelectorAll('.detail-hero .button'), (item) => item.getBoundingClientRect().bottom),
          }))));
      });
    }
  }

  browserTest('Visual mobile menu and keyboard focus', { width: 390, height: 844 }, async (page) => {
    await page.goto(origin + '/cam-nang');
    await page.getByRole('button', { name: 'Mở menu' }).press('Enter');
    await page.waitForFunction(() => document.activeElement?.matches('.mobile-menu__close'));
    await mkdir(diagnosticsPath, { recursive: true });
    await page.screenshot({ path: join(diagnosticsPath, 'mobile-menu-390x844.png') });
  });

  browserTest('Visual guide fragment and focus at 390x844', { width: 390, height: 844 }, async (page) => {
    await page.goto(origin + '/cam-nang#di-chuyen');
    await guideToc(page).waitFor();
    await mkdir(diagnosticsPath, { recursive: true });
    await page.screenshot({ path: join(diagnosticsPath, 'guide-fragment-390x844.png') });
    console.log('GUIDE FOCUS ' + await page.evaluate(() => document.activeElement.id));
  });
}


for (const [width, height] of viewportMatrix) {
  browserTest('Home fits its viewport at ' + width + 'x' + height, { width, height }, async (page) => {
    await page.goto(origin);
    const metrics = await heroMetrics(page);
    assert.equal(metrics.overflow, 0, JSON.stringify(metrics));
    assert.ok(metrics.ctaBottom <= height, JSON.stringify(metrics));
    assert.notEqual(metrics.eyebrowFont, metrics.descriptionFont, 'Eyebrow keeps its own typography');
    if (width >= 1676) assert.equal(metrics.phraseLines, 1, '“miền Tây.” remains on one line');
  });
}

browserTest('Destination CTAs remain visible on a short desktop', desktop, async (page) => {
  await page.goto(origin + '/kham-pha/bien-ba-dong');
  const actions = page.locator('.detail-hero .button');
  await actions.last().waitFor();
  assert.equal(await actions.count(), 2);
  await page.evaluate(() => document.fonts.ready);
  const bottoms = await actions.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().bottom));
  assert.ok(bottoms.every((bottom) => bottom <= desktop.height), JSON.stringify(bottoms));
});

for (const [width, height, dpr, variant] of [
  [375, 667, 1, 1280], [375, 667, 2, 1600],
  [390, 844, 1, 1600], [390, 844, 2, 1600],
  [768, 1024, 1, 1600], [768, 1024, 2, 1600],
  [844, 390, 1, 800], [844, 390, 2, 1600],
]) {
  browserTest('Hero preload and currentSrc at ' + width + 'x' + height + ' DPR ' + dpr,
    { width, height }, async (page) => {
      const requests = [];
      page.on('request', (request) => {
        if (request.resourceType() === 'image' && /ba-dong-beach-\d+\.jpg$/.test(request.url())) {
          requests.push(request.url());
        }
      });
      await page.goto(origin);
      const image = page.locator('.hero__image');
      await image.waitFor();
      const selected = await image.evaluate(async (element) => {
        await element.decode();
        return { src: element.currentSrc, dpr: window.devicePixelRatio };
      });
      const expected = origin + '/images/locations/ba-dong-beach-' + variant + '.jpg';
      assert.equal(selected.dpr, dpr);
      assert.equal(selected.src, expected);
      assert.equal(requests[0], expected, 'The preload should request the same hero variant');
    }, dpr);
}

browserTest('Current destination and gallery images load and label illustrative scope', desktop, async (page) => {
  await page.goto(origin + '/kham-pha');
  const cards = page.locator('.destination-card');
  await cards.first().waitFor();
  assert.equal(await cards.count(), 9);
  assert.equal(await page.locator('.destination-card__image .image-credit', { hasText: 'Ảnh minh họa' }).count(), 5);

  for (const route of ['/kham-pha', '/gioi-thieu', '/lich-trinh', '/am-thuc', '/thu-vien']) {
    await page.goto(origin + route);
    const images = page.locator('main img');
    await images.first().waitFor();
    const broken = await images.evaluateAll(async (items) => {
      const results = await Promise.all(items.map(async (item) => {
        item.loading = 'eager';
        try {
          await item.decode();
          return null;
        } catch {
          return item.currentSrc || item.src;
        }
      }));
      return results.filter(Boolean);
    });
    assert.deepEqual(broken, [], route);
    await page.evaluate(() => document.fonts.ready);
  }

  await page.goto(origin + '/kham-pha/hang-duong-ven-bien');
  const credit = page.locator('.detail-hero__image .image-credit');
  await credit.waitFor();
  assert.match(await credit.innerText(), /Ảnh minh họa.*Queensland.*Ethel Aardvark/s);
  await page.evaluate(() => document.fonts.ready);
});


const locationViewports = [
  { width: 320, height: 568 }, { width: 390, height: 844 },
  { width: 768, height: 1024 }, { width: 1280, height: 720 },
];

function contrastRatio(foreground, background) {
  const luminance = (rgb) => rgb.slice(0, 3).map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  }).reduce((value, channel, index) => value + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

async function locationCtaContrast(page, link) {
  await link.scrollIntoViewIfNeeded();
  const text = await link.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const box = element.getBoundingClientRect();
    const css = getComputedStyle(element);
    return {
      color: css.color.match(/[\d.]+/g).map(Number),
      outline: css.outlineColor.match(/[\d.]+/g).map(Number),
      card: getComputedStyle(element.closest('.location-card')).backgroundColor.match(/[\d.]+/g).map(Number),
      keyboardFocus: element === document.activeElement && element.matches(':focus-visible'),
      outlineVisible: css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) >= 2,
      width: box.width, height: box.height,
      rects: Array.from(range.getClientRects(), (rect) => ({
        x: rect.left - box.left, y: rect.top - box.top, w: rect.width, h: rect.height,
      })),
    };
  });
  // Hide only the glyphs. Chromium still paints gradients, transparency and any hover overlay.
  const background = await link.screenshot({
    animations: 'disabled',
    style: '.location-card .button { -webkit-text-fill-color: transparent !important; text-shadow: none !important; }',
  });
  const colors = await page.evaluate(async ({ base64, width, height, rects }) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + base64;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, image.width, image.height);
    const unique = new Set();
    for (const rect of rects) {
      const left = Math.max(0, Math.ceil((rect.x + 1) * image.width / width));
      const top = Math.max(0, Math.ceil((rect.y + 1) * image.height / height));
      const right = Math.min(image.width, Math.floor((rect.x + rect.w - 1) * image.width / width));
      const bottom = Math.min(image.height, Math.floor((rect.y + rect.h - 1) * image.height / height));
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
          const i = (y * image.width + x) * 4;
          unique.add(data[i] * 65536 + data[i + 1] * 256 + data[i + 2]);
        }
      }
    }
    return [...unique].map((rgb) => [rgb >> 16, (rgb >> 8) & 255, rgb & 255]);
  }, { base64: background.toString('base64'), ...text });
  assert.ok(colors.length, 'There must be visible background under the CTA text');
  const alpha = text.color[3] ?? 1;
  const min = Math.min(...colors.map((bg) => contrastRatio(
    bg.map((channel, i) => alpha * text.color[i] + (1 - alpha) * channel), bg)));
  return { min, keyboardFocus: text.keyboardFocus, outlineVisible: text.outlineVisible,
    outlineContrast: contrastRatio(text.outline, text.card) };
}

async function saveTargetedEvidence(page, name) {
  if (process.env.BA_DONG_TARGETED_EVIDENCE !== '1') return;
  await mkdir(diagnosticsPath, { recursive: true });
  await page.screenshot({ path: join(diagnosticsPath, name + '.png'), animations: 'disabled' });
}

for (const route of ['/gioi-thieu', '/lien-he']) {
  for (const viewport of locationViewports) {
    browserTest('FIX-09 location CTA contrast ' + route + ' at ' + viewport.width, viewport, async (page) => {
      await page.goto(origin + route);
      const links = page.locator('.location-card .button-row a');
      await links.last().waitFor();
      assert.equal(await links.count(), 2);
      await page.evaluate(() => document.fonts.ready);

      const readings = [];
      for (const [index, link] of (await links.all()).entries()) {
        await page.mouse.move(0, 0);
        await link.evaluate((element) => element.blur());
        const label = (await link.innerText()).trim();
        readings.push({ label, state: 'normal', ...await locationCtaContrast(page, link) });
        await link.hover();
        assert.ok(await link.evaluate((element) => element.matches(':hover')));
        readings.push({ label, state: 'hover', ...await locationCtaContrast(page, link) });

        await page.mouse.move(0, 0);
        await link.focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        readings.push({ label, state: 'focus', ...await locationCtaContrast(page, link) });
        if (index === 1) await saveTargetedEvidence(page, 'location-cta-' + route.slice(1) + '-' + viewport.width);
      }

      console.log('FIX-09 ' + route + ' ' + viewport.width + ' ' + JSON.stringify(readings));
      assert.ok(readings.every(({ min }) => min >= 4.5), JSON.stringify(readings));
      assert.ok(readings.filter(({ state }) => state === 'focus').every(
        ({ keyboardFocus, outlineVisible, outlineContrast }) => keyboardFocus && outlineVisible && outlineContrast >= 3),
      'Both CTAs must keep a visible, contrasting keyboard outline');
    });
  }

  browserTest('FIX-10 location diagram exposes equivalent text on ' + route, { width: 320, height: 568 }, async (page) => {
    await page.goto(origin + route);
    const diagram = page.getByRole('img', { name: 'Sơ đồ định vị Biển Ba Động', exact: true });
    await diagram.waitFor();
    await diagram.scrollIntoViewIfNeeded();
    await saveTargetedEvidence(page, 'location-diagram-' + route.slice(1));

    const session = await page.context().newCDPSession(page);
    try {
      const { nodes } = await session.send('Accessibility.getFullAXTree');
      const diagrams = nodes.filter((node) => node.role?.value === 'image'
        && node.name?.value === 'Sơ đồ định vị Biển Ba Động');
      assert.equal(diagrams.length, 1);
      const description = diagrams[0].description?.value;
      console.log('FIX-10 ' + route + ' ' + JSON.stringify({ name: diagrams[0].name.value, description }));
      assert.match(description || '', /9°40′25″ N · 106°34′12″ E/);
      assert.match(description, /không theo tỉ lệ/i);
    } finally {
      await session.detach();
    }

    const search = page.getByRole('link', { name: 'Xem địa điểm trên Google Maps', exact: true });
    const url = new URL(await search.getAttribute('href'));
    assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/search/');
    assert.equal(url.searchParams.get('api'), '1');
    assert.match(url.searchParams.get('query'), /Biển Ba Động/);
    await search.focus();
    await page.keyboard.press('Tab');
    const travelLink = page.getByRole('link', { name: 'Xem cẩm nang di chuyển', exact: true });
    assert.ok(await travelLink.evaluate((link) => link === document.activeElement));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  });
}

const itineraryLicenseUrls = {
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
  'CC BY-SA 3.0': 'https://creativecommons.org/licenses/by-sa/3.0/',
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
};

for (const id of ['one-day', 'two-days', 'three-days']) {
  browserTest('FIX-11 itinerary credits follow every image on ' + id, { width: 390, height: 844 }, async (page) => {
    const [itineraries, manifest] = await Promise.all(
      ['itineraries', 'image-manifest'].map(async (file) =>
        JSON.parse(await readFile(join(webRoot, 'data', file + '.json'), 'utf8'))));
    const itinerary = itineraries.find((entry) => entry.id === id);
    assert.ok(itinerary);
    await page.goto(origin + '/lich-trinh');
    const tab = page.locator('#itinerary-tab-' + id);
    await tab.click();
    await page.waitForFunction((id) => document.getElementById('itinerary-tab-' + id)?.getAttribute('aria-selected') === 'true', id);
    const figures = page.getByRole('tabpanel').locator('figure.timeline-card__figure');
    assert.equal(await figures.count(), itinerary.stops.length);
    if (process.env.BA_DONG_TARGETED_EVIDENCE === '1') {
      const preview = figures.nth(1);
      await preview.locator('img').evaluate(async (element) => { element.loading = 'eager'; await element.decode(); });
      await preview.scrollIntoViewIfNeeded();
      await saveTargetedEvidence(page, 'itinerary-attribution-' + id);
    }

    for (const [index, stop] of itinerary.stops.entries()) {
      const figure = figures.nth(index);
      const image = figure.locator('img');
      assert.equal(await image.getAttribute('src'), stop.image);
      assert.equal(await image.getAttribute('alt'), stop.imageAlt);
      await image.evaluate(async (element) => { element.loading = 'eager'; await element.decode(); });
      const source = manifest.find((entry) => entry.filename === stop.image || entry.responsiveVariants.includes(stop.image));
      assert.ok(source, stop.image);
      const caption = figure.locator('figcaption');
      assert.equal(await caption.count(), 1, stop.image);
      const attribution = await caption.innerText();
      assert.ok(attribution.includes(source.title) && attribution.includes(source.photographer), attribution);
      assert.equal(attribution.includes('Ảnh minh họa'), source.verificationStatus === 'VERIFIED_SUBJECT', attribution);
      assert.match(attribution, /đổi kích thước/i);
      const sourceLink = caption.getByRole('link', { name: 'Nguồn ảnh', exact: true });
      const license = caption.getByRole('link', { name: source.license, exact: true });
      assert.equal(await sourceLink.getAttribute('href'), source.sourceUrl);
      assert.equal(source.licenseUrl, itineraryLicenseUrls[source.license]);
      assert.equal(await license.getAttribute('href'), source.licenseUrl);
      await sourceLink.focus();
      await page.keyboard.press('Tab');
      assert.ok(await license.evaluate((link) => link === document.activeElement));
      console.log('FIX-11 ' + id + ' ' + stop.image + ' ' + source.license);
    }
  });
}
