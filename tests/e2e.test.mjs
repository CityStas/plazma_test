// E2E-тесты в реальном Chromium (playwright-core + локальный статический сервер).
// Запуск: npm run test:e2e (или node --test tests/e2e.test.mjs).
// Браузер берётся из кэша Playwright (ms-playwright) или из переменной CHROMIUM_PATH.

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/') rel = '/index.html';
      const filePath = path.resolve(ROOT, '.' + rel);
      if (!filePath.startsWith(ROOT)) {
        res.writeHead(403).end();
        return;
      }
      const info = await stat(filePath).catch(() => null);
      if (!info || !info.isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
        return;
      }
      const data = await readFile(filePath);
      res.writeHead(200, {
        'content-type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'content-length': data.length,
      });
      res.end(data);
    } catch {
      res.writeHead(500).end();
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
  });
}

async function findChromium() {
  if (process.env.CHROMIUM_PATH && existsSync(process.env.CHROMIUM_PATH)) {
    return process.env.CHROMIUM_PATH;
  }
  const cacheDirs = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
  ].filter(Boolean);
  for (const dir of cacheDirs) {
    if (!existsSync(dir)) continue;
    const entries = await readdir(dir).catch(() => []);
    const chromiumDirs = entries.filter((e) => e.startsWith('chromium-')).sort().reverse();
    for (const name of chromiumDirs) {
      for (const rel of [
        ['chrome-win64', 'chrome.exe'],
        ['chrome-win', 'chrome.exe'],
        ['chrome-linux', 'chrome'],
        ['chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'],
      ]) {
        const candidate = path.join(dir, name, ...rel);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

let server;
let base;
let browser;
let page;
const consoleErrors = [];
const failedResponses = [];
const requests = [];

before(async () => {
  ({ server, base } = await startServer());
  const executablePath = await findChromium();
  if (!executablePath) {
    throw new Error(
      'Chromium не найден. Установите браузер Playwright или задайте CHROMIUM_PATH (см. README).',
    );
  }
  browser = await chromium.launch({ executablePath, headless: true });
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 400) failedResponses.push(`${r.status()} ${r.url()}`);
  });
  page.on('request', (r) => requests.push(r.url()));
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => server?.close(resolve));
});

async function open(query = '', viewport = { width: 1280, height: 900 }) {
  await page.setViewportSize(viewport);
  consoleErrors.length = 0;
  failedResponses.length = 0;
  requests.length = 0;
  await page.goto(`${base}/${query}`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.documentElement.dataset.orderLoaded === 'true');
}

async function stateInfo() {
  return page.evaluate(() => ({
    state: document.documentElement.dataset.state,
    search: location.search,
    currentStep: document.querySelector('[aria-current="step"] .step__title')?.textContent ?? null,
    currentCount: document.querySelectorAll('[aria-current="step"]').length,
    payment: document.querySelector('.payment__badge')?.textContent ?? null,
    action: document.querySelector('.action__text')?.textContent ?? null,
    pressed: Array.from(document.querySelectorAll('.demo__btn[aria-pressed="true"]')).map(
      (b) => b.textContent,
    ),
    steps: Array.from(document.querySelectorAll('.step')).map((li) => ({
      title: li.querySelector('.step__title')?.textContent,
      cls: li.className,
    })),
  }));
}

/** Нормализация пробелов (включая NBSP/узкий NBSP из Intl.NumberFormat). */
const clean = (s) => (s ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();

/** Точный денежный формат UI: «2 038,00 ₽». */
function moneyExact(kopecks) {
  return clean(
    new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency: 'RUB',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(kopecks / 100),
  );
}

/** Проверка, что ни один видимый элемент не выходит за левую/правую границу окна. */
async function collectOverflow() {
  return page.evaluate(() => {
    const overflow = [];
    document.querySelectorAll('body *').forEach((el) => {
      if (el.classList.contains('skip-link')) return;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > innerWidth + 0.5 || r.left < -0.5)) {
        overflow.push(el.className || el.tagName);
      }
    });
    return [...new Set(overflow)];
  });
}

/** Контраст текста элементов по WCAG 2.x (с учётом прозрачности и фона предков). */
async function contrastReport(selectors) {
  return page.evaluate((sels) => {
    const parse = (c) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(',').map((x) => parseFloat(x));
      return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 };
    };
    const lum = ({ r, g, b }) => {
      const f = (v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const blend = (fg, bg) => ({
      r: fg.r * fg.a + bg.r * (1 - fg.a),
      g: fg.g * fg.a + bg.g * (1 - fg.a),
      b: fg.b * fg.a + bg.b * (1 - fg.a),
      a: 1,
    });
    const bgOf = (el) => {
      const stack = [];
      let node = el;
      while (node) {
        const c = parse(getComputedStyle(node).backgroundColor);
        if (c && c.a > 0) stack.push(c);
        if (c && c.a === 1) break;
        node = node.parentElement;
      }
      let bg = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = stack.length - 1; i >= 0; i -= 1) bg = blend(stack[i], bg);
      return bg;
    };
    return sels.map((sel) => {
      const el = document.querySelector(sel);
      if (!el) return { sel, missing: true };
      const cs = getComputedStyle(el);
      const bg = bgOf(el);
      const fg = parse(cs.color);
      const opacity = parseFloat(cs.opacity);
      if (Number.isFinite(opacity)) fg.a *= opacity;
      const fgOnBg = fg.a < 1 ? blend(fg, bg) : fg;
      const l1 = lum(fgOnBg);
      const l2 = lum(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const fontSize = parseFloat(cs.fontSize);
      const weight = parseInt(cs.fontWeight, 10) || 400;
      const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
      return { sel, ratio: Math.round(ratio * 100) / 100, large, text: el.textContent.trim().slice(0, 30) };
    });
  }, selectors);
}

test('загрузка: номер заявки, данные, консоль, только same-origin', async () => {
  await open();
  assert.equal(await page.title(), 'Заявка №853933 - кабинет покупателя Плазма Онлайн');
  assert.equal(await page.locator('#order-number').textContent(), '№853933');
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(failedResponses, []);
  const external = requests.filter((u) => !u.startsWith(base));
  assert.deepEqual(external, [], 'никаких внешних запросов');
});

test('дефолт matching: шаг, оплата, отсутствие действия', async () => {
  await open();
  const s = await stateInfo();
  assert.equal(s.state, 'matching');
  assert.equal(s.currentStep, 'Подбираем товары');
  assert.equal(s.currentCount, 1);
  assert.equal(s.payment, 'Не оплачено');
  assert.equal(s.action, null);
  assert.deepEqual(s.pressed, ['Подбор']);
  assert.deepEqual(
    s.steps.map((x) => x.cls.includes('done') || x.cls.includes('current') || x.cls.includes('todo')),
    [true, true, true, true],
  );
  assert.ok(s.steps[0].cls.includes('done'));
  assert.ok(s.steps[1].cls.includes('current'));
  assert.ok(s.steps[2].cls.includes('todo'));
});

test('клики по демо-состояниям меняют шаг, оплату, действие и URL', async () => {
  await open();

  await page.getByRole('button', { name: 'Получена', exact: true }).click();
  let s = await stateInfo();
  assert.equal(s.state, 'received');
  assert.equal(s.currentStep, 'Заявка получена');
  assert.equal(s.payment, 'Не оплачено');
  assert.equal(s.action, null);
  assert.equal(s.search, '?state=received');
  assert.deepEqual(s.pressed, ['Получена']);

  await page.getByRole('button', { name: 'Нужно действие', exact: true }).click();
  s = await stateInfo();
  assert.equal(s.state, 'clarification');
  assert.equal(s.currentStep, 'Подбираем товары');
  assert.equal(s.payment, 'Не оплачено');
  assert.equal(s.action, 'Подтвердите, пожалуйста, что по позиции 10 можно подобрать аналог.');
  assert.equal(s.search, '?state=clarification');
  assert.deepEqual(s.pressed, ['Нужно действие']);

  await page.getByRole('button', { name: 'Подбор', exact: true }).click();
  s = await stateInfo();
  assert.equal(s.state, 'matching');
  assert.equal(s.search, '?state=matching');
  assert.deepEqual(consoleErrors, []);
});

test('deep-link ?state=clarification и мусорный/неизвестный state → matching', async () => {
  await open('?state=clarification');
  let s = await stateInfo();
  assert.equal(s.state, 'clarification');
  assert.equal(s.currentStep, 'Подбираем товары');
  assert.equal(clean(await page.locator('#header-status').innerText()), 'Нужно ваше подтверждение');

  await open('?state=offer_ready');
  s = await stateInfo();
  assert.equal(s.state, 'matching');
  assert.equal(s.payment, 'Не оплачено');

  await open('?state=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
  s = await stateInfo();
  assert.equal(s.state, 'matching');
  assert.equal(s.payment, 'Не оплачено');
  assert.deepEqual(consoleErrors, []);
});

test('мобильный 360px: нет горизонтального скролла, всё выровнено, кнопки в ряд равные', async () => {
  await open('?state=matching', { width: 360, height: 800 });
  const m = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('.demo__btn')).map((b) => {
      const r = b.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), top: Math.round(r.top) };
    });
    const left = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().left);
    const overflow = [];
    document.querySelectorAll('body *').forEach((el) => {
      if (el.classList.contains('skip-link')) return;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > innerWidth + 0.5 || r.left < -0.5)) {
        overflow.push(el.className || el.tagName);
      }
    });
    return {
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      btns,
      lefts: [left('.brand'), left('.order-id'), left('.demo'), left('.status-card')],
      overflow: [...new Set(overflow)],
    };
  });
  assert.equal(m.scrollW, m.clientW);
  assert.equal(m.overflow.length, 0, `выходят за экран: ${m.overflow.join(', ')}`);
  assert.deepEqual(new Set(m.lefts).size, 1, 'все блоки по одной левой линии');
  assert.equal(m.btns.length, 3);
  assert.equal(new Set(m.btns.map((b) => b.w)).size, 1, 'кнопки одинаковой ширины');
  assert.equal(new Set(m.btns.map((b) => b.h)).size, 1, 'кнопки одинаковой высоты');
  assert.equal(new Set(m.btns.map((b) => b.top)).size, 1, 'кнопки в один ряд');
  assert.deepEqual(consoleErrors, []);
});

test('десктоп 1280px: нет скролла, переключатель в одну строку', async () => {
  await open('?state=matching', { width: 1280, height: 900 });
  const m = await page.evaluate(() => {
    const tops = Array.from(document.querySelectorAll('.demo__btn')).map((b) =>
      Math.round(b.getBoundingClientRect().top),
    );
    return {
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      tops,
    };
  });
  assert.equal(m.scrollW, m.clientW);
  assert.equal(new Set(m.tops).size, 1, 'кнопки в одну строку');
  assert.deepEqual(consoleErrors, []);
});

test('PDF счёта доступен по same-origin: 200, application/pdf, сигнатура %PDF', async () => {
  await open();
  const res = await page.request.get(`${base}/invoice-demo.pdf`);
  assert.equal(res.status(), 200);
  assert.match(res.headers()['content-type'], /application\/pdf/);
  const body = await res.body();
  assert.equal(body.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.equal(body.length, 79481);
});

/* ---------- Шаг 3: блоки страницы (red до вёрстки) ---------- */

test('matching: шапка, реквизиты, сводка 9 из 10, итог 131 786 ₽, 10 позиций, pending, счёт, подвал', async () => {
  await open('?state=matching');
  const order = JSON.parse(await readFile(path.join(ROOT, 'data/order.json'), 'utf8'));

  // Шапка: бейдж статуса и кнопка скачивания счёта
  assert.equal(clean(await page.locator('#header-status').innerText()), 'Подбираем товары');
  assert.equal(await page.locator('#header-invoice').getAttribute('href'), 'invoice-demo.pdf');
  assert.equal(await page.locator('#header-invoice').getAttribute('download'), 'invoice-demo.pdf');

  // Реквизиты плательщика
  const payer = clean(await page.locator('#payer-root').innerText());
  for (const s of [
    'ООО Учебный покупатель',
    '0000000000',
    '000000000',
    'Учебный адрес, дом 0',
    'buyer@example.com',
  ]) {
    assert.ok(payer.includes(s), `в реквизитах нет «${s}»: ${payer}`);
  }
  for (const s of ['инн', 'кпп', 'адрес', 'email', 'учебн', 'не для реальных платежей']) {
    assert.ok(payer.toLowerCase().includes(s), `в реквизитах нет «${s}»: ${payer}`);
  }

  // Сводка подбора и предварительный итог
  const summary = clean(await page.locator('#summary-root').innerText());
  assert.ok(summary.includes('Подобрано 9 из 10 позиций'), summary);
  assert.ok(summary.includes('131 786 ₽'), summary);
  assert.match(summary.toLowerCase(), /предварительн/);
  assert.ok(!summary.includes('Итог окончательный'), summary);
  assert.equal(clean(await page.locator('#total-value').innerText()), '131 786 ₽');
  assert.equal(
    clean(await page.locator('#total-caption').textContent()),
    'Предварительный итог по 9 оценённым позициям',
  );
  assert.ok(summary.includes('Сумма изменится после подбора оставшейся позиции.'), summary);

  // Товарные позиции: desktop-таблица, 9 matched + 1 pending
  assert.equal(
    await page.locator('.items-table').evaluate((el) => getComputedStyle(el).display),
    'table',
  );
  assert.equal(await page.locator('.item-row').count(), 10);
  assert.equal(await page.locator('.item-row--matched').count(), 9);
  assert.equal(await page.locator('.item-row--pending').count(), 1);
  assert.equal(await page.locator('.item-row').first().locator('td').count(), 6);
  assert.equal(await page.locator('.item-row--pending').locator('td').count(), 6);

  for (const item of order.items.filter((i) => i.status === 'matched')) {
    const t = clean(await page.locator(`.item-row[data-item-id="${item.id}"]`).innerText());
    for (const expected of [
      item.clientName,
      item.supplierName,
      item.supplierSku,
      `${item.quantity} ${item.unit}`,
      moneyExact(item.unitPriceKopecks),
      moneyExact(item.lineTotalKopecks),
      item.shippingEta,
    ]) {
      assert.ok(t.includes(expected), `строка ${item.id}: нет «${expected}» - ${t}`);
    }
  }

  // Pending-позиция: «Ожидает подбора», 4 шт., без цены/суммы/срока и без 0 ₽
  const pending = clean(await page.locator('.item-row--pending').innerText());
  assert.ok(pending.includes('Тройник DN160/110 45°'), pending);
  assert.ok(pending.includes('Ожидает подбора'), pending);
  assert.ok(pending.includes('4 шт.'), pending);
  assert.ok(pending.includes('не включена в итог и счёт'), pending);
  assert.ok(pending.includes('После подбора позиции менеджером - итоговая сумма изменится'), pending);
  assert.ok(!pending.includes('₽'), `в pending-строке не должно быть цены: ${pending}`);
  assert.ok(!pending.includes('0 ₽'));
  assert.ok(!pending.includes('рабочих дн'));
  assert.equal(clean(await page.locator('.item-row--pending .cell--price').innerText()), '-');
  assert.equal(clean(await page.locator('.item-row--pending .cell--sum').innerText()), '-');
  assert.equal(clean(await page.locator('.item-row--pending .cell--eta').innerText()), '-');

  // Блок счёта
  const invoice = clean(await page.locator('#invoice-root').innerText());
  assert.ok(invoice.includes('DEMO-853933'), invoice);
  assert.ok(invoice.includes('Учебный счёт'), invoice);
  assert.ok(!invoice.includes('Не для реальных платежей'), invoice);
  const invLink = page.locator('#invoice-download');
  assert.equal(await invLink.getAttribute('href'), 'invoice-demo.pdf');
  assert.equal(await invLink.getAttribute('download'), 'invoice-demo.pdf');
  assert.equal(clean(await invLink.innerText()), 'Скачать предварительный счёт (PDF)');

  // Подвал
  const footer = clean(await page.locator('footer.site-footer').innerText());
  assert.ok(footer.includes('Прототип кабинета покупателя'), footer);
  assert.ok(!footer.includes('Все реквизиты'), footer);
  assert.ok(!footer.includes('демо-данные'), footer);

  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(failedResponses, []);
});

test('received: только исходные позиции, без цен/итога/счёта, «Счёт ещё не сформирован»', async () => {
  await open('?state=received');
  assert.equal(clean(await page.locator('#header-status').innerText()), 'Заявка получена');
  assert.equal(await page.locator('#header-invoice').count(), 0);

  // Реквизиты и подвал остаются
  assert.ok(
    clean(await page.locator('#payer-root').innerText()).includes('ООО Учебный покупатель'),
  );
  assert.ok(
    clean(await page.locator('footer.site-footer').innerText()).includes('Прототип кабинета покупателя'),
  );

  // Сводка: 0 из 10, без сумм
  const summary = clean(await page.locator('#summary-root').innerText());
  assert.ok(summary.includes('Подобрано 0 из 10 позиций'), summary);
  assert.ok(!summary.includes('₽'), `в received не должно быть сумм: ${summary}`);
  assert.ok(!summary.includes('131 786'));
  assert.equal(await page.locator('#total-value').count(), 0);

  // Позиции: 10 исходных, ни одного предложения и ни одной цены
  assert.equal(await page.locator('.item-row').count(), 10);
  assert.equal(await page.locator('.item-row--matched').count(), 0);
  assert.equal(await page.locator('.item-row--pending').count(), 10);
  const items = clean(await page.locator('#items-root').innerText());
  assert.ok(!items.includes('₽'), `в позициях received не должно быть цен: ${items}`);
  assert.ok(!items.includes('DEMO-00'), 'в received нет предложений поставщика');
  assert.ok(items.includes('Тройник DN160/110 45°'));
  assert.ok(items.includes('4 шт.'));
  assert.ok(items.includes('Подбор ещё не начат'));

  // Счёт недоступен
  const invoice = clean(await page.locator('#invoice-root').innerText());
  assert.ok(invoice.includes('Счёт ещё не сформирован'), invoice);
  assert.equal(await page.locator('#invoice-download').count(), 0);
  assert.equal(await page.locator('#invoice-root a').count(), 0);

  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(failedResponses, []);
});

test('clarification: те же 9 из 10 и 131 786 ₽, плашка действия, счёт предварительный', async () => {
  await open('?state=clarification');
  assert.equal(clean(await page.locator('#header-status').innerText()), 'Нужно ваше подтверждение');

  const summary = clean(await page.locator('#summary-root').innerText());
  assert.ok(summary.includes('Подобрано 9 из 10 позиций'), summary);
  assert.ok(summary.includes('131 786 ₽'), summary);
  assert.ok(summary.includes('Предварительный итог'), summary);
  assert.ok(!summary.includes('Итог окончательный'), summary);
  assert.equal(clean(await page.locator('#total-value').innerText()), '131 786 ₽');

  // Плашка действия покупателя
  assert.equal(
    clean(await page.locator('.action__label').innerText()),
    'Требуется ваше действие',
  );
  assert.equal(
    clean(await page.locator('.action__text').innerText()),
    'Подтвердите, пожалуйста, что по позиции 10 можно подобрать аналог.',
  );

  // Позиции: 9 подобранных + 1 pending с пояснением про подтверждение
  assert.equal(await page.locator('.item-row--matched').count(), 9);
  assert.equal(await page.locator('.item-row--pending').count(), 1);
  const pending = clean(await page.locator('.item-row--pending').innerText());
  assert.ok(pending.includes('Ожидает подбора'), pending);
  assert.ok(pending.includes('Нужно ваше подтверждение: можно ли подобрать аналог.'), pending);
  assert.ok(pending.includes('После подбора позиции менеджером - итоговая сумма изменится'), pending);
  assert.ok(!pending.includes('₽'), pending);

  // Счёт тот же предварительный, без демо-пометок
  assert.equal(
    clean(await page.locator('#invoice-download').innerText()),
    'Скачать предварительный счёт (PDF)',
  );
  const invoice = clean(await page.locator('#invoice-root').innerText());
  assert.ok(invoice.includes('DEMO-853933'), invoice);
  assert.ok(invoice.includes('Не оплачено'), invoice);
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(failedResponses, []);
});

test('во всех демо-состояниях нет выдуманных сумм, демо-позиций и статуса «Оплачено»', async () => {
  for (const state of ['received', 'matching', 'clarification']) {
    await open(`?state=${state}`);
    const body = clean(await page.locator('body').innerText());
    for (const forbidden of ['136 746', '4 960', 'Демо-данные', 'DEMO-010', 'Итог окончательный']) {
      assert.ok(!body.includes(forbidden), `${state}: найдено «${forbidden}»`);
    }
    assert.ok(!body.includes('Оплачено (учебный)'), `${state}: счёт не должен быть помечен оплаченным`);
    assert.equal(clean(await page.locator('.payment__badge').innerText()), 'Не оплачено');
    assert.ok(
      body.includes('131 786 ₽') || state === 'received',
      `${state}: итог должен быть 131 786 ₽ или не рассчитан`,
    );
  }
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(failedResponses, []);
});

test('скачивание счёта: кнопки в шапке и в блоке счёта отдают invoice-demo.pdf', async () => {
  await open('?state=matching');

  for (const selector of ['#header-invoice', '#invoice-download']) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator(selector).click(),
    ]);
    assert.equal(download.suggestedFilename(), 'invoice-demo.pdf', selector);
    const filePath = await download.path();
    assert.ok(filePath, `${selector}: файл сохранён`);
    const buf = await readFile(filePath);
    assert.equal(buf.subarray(0, 5).toString('latin1'), '%PDF-', selector);
    assert.equal(buf.length, 79481, `${selector}: размер файла`);
  }
  assert.deepEqual(consoleErrors, []);
});

test('мобильный 360px: позиции - карточки, длинные названия переносятся, без скролла и обрезки', async () => {
  await open('?state=matching', { width: 360, height: 800 });
  const m = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.item-row')).map((tr) => {
      const r = tr.getBoundingClientRect();
      return { w: Math.round(r.width), right: Math.round(r.right), left: Math.round(r.left) };
    });
    const names = Array.from(
      document.querySelectorAll('.item-row .item-client, .item-row .item-supplier'),
    ).map((el) => {
      const cs = getComputedStyle(el);
      return {
        text: el.textContent,
        h: Math.round(el.getBoundingClientRect().height),
        scrollW: el.scrollWidth,
        clientW: el.clientWidth,
        overflow: cs.overflow,
        whiteSpace: cs.whiteSpace,
      };
    });
    const thead = document.querySelector('.items-table thead');
    return {
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      tableDisplay: getComputedStyle(document.querySelector('.items-table')).display,
      theadHidden: getComputedStyle(thead).display === 'none',
      rows,
      names,
    };
  });
  const overflow = await collectOverflow();

  assert.equal(m.scrollW, m.clientW);
  assert.deepEqual(overflow, [], `выходят за экран: ${overflow.join(', ')}`);
  assert.equal(m.tableDisplay, 'block', 'таблица превращается в карточки');
  assert.equal(m.theadHidden, true, 'шапка таблицы скрыта на мобильном');
  assert.equal(m.rows.length, 10);
  for (const r of m.rows) {
    assert.ok(r.left >= 0 && r.right <= 360, `карточка выходит за экран: ${JSON.stringify(r)}`);
    assert.ok(r.w > 280, `карточка слишком узкая: ${JSON.stringify(r)}`);
  }

  const first = m.names.find((n) =>
    n.text.startsWith('Труба НПВХ для наружной канализации SN4 Ду110, 3 м'),
  );
  assert.ok(first, 'длинное название заказчика на месте');
  assert.ok(first.h >= 36, `длинное название переносится (высота ${first.h}px)`);
  for (const n of m.names) {
    assert.ok(n.scrollW <= n.clientW + 1, `текст обрезан: ${n.text}`);
    assert.notEqual(n.whiteSpace, 'nowrap', `nowrap у ${n.text}`);
    assert.notEqual(n.overflow, 'hidden', `overflow:hidden у ${n.text}`);
  }
  assert.deepEqual(consoleErrors, []);
});

test('мобильный 360px: все 3 состояния без горизонтального скролла и выхода за экран', async () => {
  for (const state of ['received', 'matching', 'clarification']) {
    await open(`?state=${state}`, { width: 360, height: 800 });
    const m = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
    }));
    const overflow = await collectOverflow();
    assert.equal(m.scrollW, m.clientW, `${state}: горизонтальный скролл`);
    assert.deepEqual(overflow, [], `${state}: выход за экран - ${overflow.join(', ')}`);
  }
  assert.deepEqual(consoleErrors, []);
});

/* ---------- Шаг 4: визуальное оформление и адаптив (red до правок) ---------- */

test('десктоп 1440px: контейнер по центру, реквизиты и сводка в одной строке, прогресс из 10 сегментов', async () => {
  await open('?state=matching', { width: 1440, height: 900 });
  const m = await page.evaluate(() => {
    const rect = (sel) => {
      const r = document.querySelector(sel).getBoundingClientRect();
      return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), bottom: Math.round(r.bottom) };
    };
    return {
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      page: rect('.page'),
      payer: rect('#payer-root'),
      summary: rect('#summary-root'),
      tableDisplay: getComputedStyle(document.querySelector('.items-table')).display,
      segs: document.querySelectorAll('.progress__seg').length,
      filled: document.querySelectorAll('.progress__seg--filled').length,
    };
  });
  assert.equal(m.scrollW, m.clientW);
  assert.ok(m.page.width <= 1160, `ширина контейнера ${m.page.width}`);
  assert.ok(Math.abs(m.page.left - (1440 - m.page.width) / 2) <= 1, 'контейнер по центру');
  assert.equal(m.payer.top, m.summary.top, 'реквизиты и сводка в одной строке на десктопе');
  assert.ok(m.payer.left + m.payer.width < m.summary.left, 'сводка справа от реквизитов');
  assert.equal(m.tableDisplay, 'table');
  assert.equal(m.segs, 10, 'прогресс - 10 сегментов по числу позиций');
  assert.equal(m.filled, 9, 'в matching заполнено 9 из 10 сегментов');
  assert.deepEqual(await collectOverflow(), []);
  assert.deepEqual(consoleErrors, []);
});

test('768px: все 3 состояния без скролла и выхода за экран, позиции карточками', async () => {
  for (const state of ['received', 'matching', 'clarification']) {
    await open(`?state=${state}`, { width: 768, height: 1024 });
    const m = await page.evaluate(() => {
      const payer = document.querySelector('#payer-root').getBoundingClientRect();
      const summary = document.querySelector('#summary-root').getBoundingClientRect();
      return {
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        tableDisplay: getComputedStyle(document.querySelector('.items-table')).display,
        stacked: summary.top >= payer.bottom - 1,
      };
    });
    const overflow = await collectOverflow();
    assert.equal(m.scrollW, m.clientW, `${state}: горизонтальный скролл`);
    assert.deepEqual(overflow, [], `${state}: выход за экран - ${overflow.join(', ')}`);
    assert.equal(m.tableDisplay, 'block', `${state}: позиции карточками на 768`);
    assert.equal(m.stacked, true, `${state}: реквизиты и сводка друг под другом`);
  }
  assert.deepEqual(consoleErrors, []);
});

test('типографика и форма: без CAPS-лейблов, чипы/бейджи/кнопки 8px, Inter загружен', async () => {
  await open('?state=matching', { width: 1280, height: 900 });
  const m = await page.evaluate(() => {
    const cs = (sel) => getComputedStyle(document.querySelector(sel));
    const labels = [
      '.payer-row__label',
      '.total__label',
      '.item-tag',
      '.items-table th',
      '.demo__label',
      '.payment__label',
      '.status-col__label',
      '.cell__label',
    ];
    return {
      font: cs('body').fontFamily,
      interLoaded: document.fonts.check('16px Inter'),
      transforms: labels.map((sel) => ({ sel, tt: cs(sel).textTransform })),
      chipRadius: cs('.chip').borderRadius,
      badgeRadius: cs('.status-badge').borderRadius,
      orderIdRadius: cs('.order-id').borderRadius,
      btnRadius: cs('.btn--primary').borderRadius,
      shadow: cs('.btn--primary').boxShadow,
    };
  });
  assert.ok(m.interLoaded, 'Inter загружен');
  assert.match(m.font, /^Inter/);
  for (const { sel, tt } of m.transforms) assert.equal(tt, 'none', `${sel}: text-transform=${tt}`);
  assert.equal(m.chipRadius, '8px');
  assert.equal(m.badgeRadius, '8px');
  assert.equal(m.orderIdRadius, '8px');
  assert.equal(m.btnRadius, '8px');
  assert.ok(!/rgb\(255,\s*7,\s*25\)/.test(m.shadow), `у кнопки цветная тень: ${m.shadow}`);
  assert.deepEqual(consoleErrors, []);
});

test('контраст текста ≥ 4.5:1 на ключевых элементах (matching, clarification)', async () => {
  await open('?state=matching');
  const selectors = [
    '.order-id__label',
    '.demo__label',
    '.status-badge',
    '.step--done .step__flag',
    '.step--current .step__flag',
    '.step--todo .step__flag',
    '.status-col__label',
    '.payment__label',
    '.payment--unpaid .payment__badge',
    '.payer-row__label',
    '.payer-note',
    '.chip--training',
    '.progress__pct',
    '.total__label',
    '.total__note',
    '.items-table th',
    '.item-tag',
    '.item-tag--supplier',
    '.item-client',
    '.item-sku',
    '.cell--num',
    '.cell--eta',
    '.item-pending-note',
    '.chip--pending',
    '.chip--pay-unpaid',
    '.invoice-file',
    '.btn--primary',
    '.site-footer__meta',
  ];
  for (const r of await contrastReport(selectors)) {
    assert.ok(!r.missing, `нет элемента ${r.sel}`);
    const min = r.large ? 3 : 4.5;
    assert.ok(r.ratio >= min, `${r.sel}: контраст ${r.ratio} < ${min} («${r.text}»)`);
  }

  await open('?state=clarification');
  const clarificationSelectors = [
    '.action__label',
    '.action__text',
    '.status-badge--clarification',
    '.payment--unpaid .payment__badge',
    '.chip--pay-unpaid',
  ];
  for (const r of await contrastReport(clarificationSelectors)) {
    assert.ok(!r.missing, `нет элемента ${r.sel}`);
    const min = r.large ? 3 : 4.5;
    assert.ok(r.ratio >= min, `${r.sel}: контраст ${r.ratio} < ${min} («${r.text}»)`);
  }
  assert.deepEqual(consoleErrors, []);
});

test('сегменты прогресса по состояниям: 0 / 9 / 9 заполнено', async () => {
  const expected = { received: 0, matching: 9, clarification: 9 };
  for (const [state, filled] of Object.entries(expected)) {
    await open(`?state=${state}`);
    const m = await page.evaluate(() => ({
      total: document.querySelectorAll('.progress__seg').length,
      filled: document.querySelectorAll('.progress__seg--filled').length,
    }));
    assert.equal(m.total, 10, `${state}: всего сегментов`);
    assert.equal(m.filled, filled, `${state}: заполнено`);
  }
  assert.deepEqual(consoleErrors, []);
});

test('prefers-reduced-motion и видимый фокус', async () => {
  await open('?state=matching');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const motion = await page.evaluate(() => {
    const dur = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el);
      const parse = (v) => v.split(',').map((s) => parseFloat(s) || 0);
      return Math.max(...parse(cs.transitionDuration), ...parse(cs.animationDuration));
    };
    return { demo: dur('.demo__btn'), btn: dur('.btn--primary'), seg: dur('.progress__seg') };
  });
  for (const [name, value] of Object.entries(motion)) {
    assert.notEqual(value, null, `${name}: элемент не найден`);
    assert.ok(value <= 0.001, `${name}: длительность ${value}s при reduced motion`);
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  let reached = false;
  for (let i = 0; i < 12 && !reached; i += 1) {
    await page.keyboard.press('Tab');
    reached = await page.evaluate(() => document.activeElement?.id === 'header-invoice');
  }
  assert.ok(reached, 'кнопка скачивания в шапке достижима с клавиатуры');
  const focus = await page.evaluate(() => {
    const cs = getComputedStyle(document.activeElement);
    return {
      id: document.activeElement.id,
      outlineStyle: cs.outlineStyle,
      outlineWidth: parseFloat(cs.outlineWidth),
      outlineOffset: parseFloat(cs.outlineOffset),
    };
  });
  assert.equal(focus.id, 'header-invoice');
  assert.notEqual(focus.outlineStyle, 'none', 'у кнопки в фокусе есть обводка');
  assert.ok(focus.outlineWidth >= 2, `ширина обводки ${focus.outlineWidth}px`);
  assert.ok(focus.outlineOffset >= 2, `отступ обводки ${focus.outlineOffset}px`);
  assert.deepEqual(consoleErrors, []);
});

test('шапка: подпись «Кабинет покупателя» отцентрована по тексту логотипа', async () => {
  await open('?state=matching', { width: 1440, height: 900 });
  const m = await page.evaluate(() => {
    const logo = document.querySelector('.brand__logo').getBoundingClientRect();
    const subEl = document.querySelector('.brand__sub');
    const sub = subEl.getBoundingClientRect();
    // центр текста «ПЛАЗМА ОНЛАЙН» внутри логотипа 259x50 (строки 14..37 -> центр 25.5)
    const textCenter = logo.top + (25.5 / 50) * logo.height;
    return { delta: sub.top + sub.height / 2 - textCenter, text: subEl.textContent };
  });
  assert.equal(m.text, 'Кабинет покупателя');
  assert.ok(
    m.delta >= 1 && m.delta <= 4,
    `подпись должна быть чуть ниже центра текста логотипа (сейчас ${m.delta.toFixed(1)}px)`,
  );
  assert.deepEqual(consoleErrors, []);
});
