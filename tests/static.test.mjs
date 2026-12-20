import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(fileURLToPath(new URL(rel, root)), 'utf8');

const html = read('index.html');
const css = read('assets/styles.css');
const app = read('assets/app.js');
const lib = read('assets/lib.js');

test('обязательные файлы на месте', () => {
  for (const rel of [
    'index.html',
    'assets/styles.css',
    'assets/app.js',
    'assets/lib.js',
    'data/order.json',
    'invoice-demo.pdf',
    '.gitignore',
  ]) {
    assert.ok(existsSync(fileURLToPath(new URL(rel, root))), `нет файла ${rel}`);
  }
});

test('index.html: язык, viewport, модуль, контейнеры блоков', () => {
  assert.match(html, /<html lang="ru">/);
  assert.match(html, /name="viewport"/);
  assert.match(html, /<script type="module" src="assets\/app\.js">/);
  for (const id of [
    'order-number',
    'header-status',
    'header-actions',
    'demo-switcher',
    'status-root',
    'payer-root',
    'summary-root',
    'items-root',
    'invoice-root',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `нет #${id}`);
  }
});

test('без длинных тире в разметке и скриптах; подпись в шапке «Кабинет покупателя»', () => {
  for (const [name, src] of [['index.html', html], ['app.js', app], ['lib.js', lib], ['styles.css', css]]) {
    assert.ok(!src.includes('\u2014'), `${name}: длинное тире (-)`);
    assert.ok(!src.includes('\u2013'), `${name}: среднее тире (–)`);
  }
  assert.match(html, /<span class="brand__sub">Кабинет покупателя<\/span>/);
});

test('index.html: подвал - только «Прототип кабинета покупателя», без дисклеймера и «демо-данные»', () => {
  assert.ok(
    html.includes('Прототип кабинета покупателя'),
    'в подвале нет подписи «Прототип кабинета покупателя»',
  );
  assert.ok(
    !html.includes('Все реквизиты и документы учебные'),
    'в подвале остался дисклеймер',
  );
  assert.ok(!html.includes('демо-данные'), 'в подвале остались «демо-данные»');
  assert.doesNotMatch(html, /131\s*786/);
  assert.doesNotMatch(html, /13178600/);
  assert.doesNotMatch(html, /2\s*038/);
  assert.doesNotMatch(html, /Тройник|Труба НПВХ|Заглушка/);
});

test('безопасность: данные в DOM не через innerHTML/eval/document.write', () => {
  for (const [name, src] of [['app.js', app], ['lib.js', lib]]) {
    assert.doesNotMatch(src, /\.innerHTML\b/, `${name}: innerHTML`);
    assert.doesNotMatch(src, /insertAdjacentHTML/, `${name}: insertAdjacentHTML`);
    assert.doesNotMatch(src, /document\.write/, `${name}: document.write`);
    assert.doesNotMatch(src, /\beval\s*\(/, `${name}: eval`);
    assert.doesNotMatch(src, /new Function/, `${name}: new Function`);
  }
});

test('безопасность: никаких внешних ресурсов и секретов', () => {
  const withoutInlineData = html.replace(/data:image\/svg\+xml,[^"]+/g, '');
  for (const [name, src] of [['index.html', withoutInlineData], ['styles.css', css], ['app.js', app], ['lib.js', lib]]) {
    assert.doesNotMatch(src, /https?:\/\//, `${name}: внешний URL`);
    assert.doesNotMatch(src, /vcp_[A-Za-z0-9]+/, `${name}: токен Vercel`);
  }
  for (const rel of ['.gitignore', 'vercel.json', 'package.json', 'README.md', 'data/order.json']) {
    const p = fileURLToPath(new URL(rel, root));
    if (!existsSync(p)) continue;
    assert.doesNotMatch(read(rel), /vcp_[A-Za-z0-9]+/, `${rel}: токен Vercel`);
  }
  assert.match(read('.gitignore'), /^\.vercel\/$/m);
  assert.match(read('.gitignore'), /^\.env$/m);
});

test('styles.css: без градиентов, transition: all и анимации width; reduced-motion на месте', () => {
  assert.doesNotMatch(css, /linear-gradient|radial-gradient|conic-gradient/);
  assert.doesNotMatch(css, /transition:\s*all/);
  assert.doesNotMatch(css, /transition:[^;]*\bwidth\b/);
  assert.doesNotMatch(css, /text-transform:\s*uppercase/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test('invoice-demo.pdf - настоящий PDF и не содержит активного контента', () => {
  const pdf = readFileSync(fileURLToPath(new URL('invoice-demo.pdf', root)));
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  for (const marker of ['/JavaScript', '/JS', '/OpenAction', '/Launch', '/EmbeddedFile', '/URI']) {
    assert.ok(!pdf.includes(Buffer.from(marker)), `PDF содержит ${marker}`);
  }
});

test('vercel.json: CSP и заголовки безопасности, PDF отдаётся как application/pdf', () => {
  const vercelPath = fileURLToPath(new URL('vercel.json', root));
  assert.ok(existsSync(vercelPath), 'нет vercel.json');
  const vercelRaw = readFileSync(vercelPath, 'utf8');
  assert.doesNotMatch(vercelRaw, /vcp_[A-Za-z0-9]+/, 'в vercel.json токен');
  const vercel = JSON.parse(vercelRaw);
  const rules = Array.isArray(vercel.headers) ? vercel.headers : [];
  const all = rules.flatMap((r) => (Array.isArray(r.headers) ? r.headers : []));
  const get = (key) => all.find((h) => String(h.key).toLowerCase() === key)?.value || '';
  const csp = get('content-security-policy');
  for (const directive of [
    "default-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ]) {
    assert.ok(csp.includes(directive), `CSP без «${directive}»: ${csp}`);
  }
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  assert.equal(get('x-content-type-options'), 'nosniff');
  assert.ok(get('referrer-policy'), 'нет Referrer-Policy');
  assert.ok(get('permissions-policy'), 'нет Permissions-Policy');
  const pdfRule = rules.find((r) => r.source === '/invoice-demo.pdf');
  assert.ok(pdfRule, 'нет правила заголовков для /invoice-demo.pdf');
  const pdfHeaders = Object.fromEntries(
    pdfRule.headers.map((h) => [String(h.key).toLowerCase(), h.value]),
  );
  assert.match(pdfHeaders['content-type'] || '', /^application\/pdf\b/);
});

test('README.md: обязательные разделы (стек, статусы, запуск, публикация, ограничения, AI)', () => {
  const readmePath = fileURLToPath(new URL('README.md', root));
  assert.ok(existsSync(readmePath), 'нет README.md');
  const readme = readFileSync(readmePath, 'utf8');
  const headings = [...readme.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1].trim());
  const has = (re) => headings.some((h) => re.test(h));
  assert.ok(has(/стек/i), `нет раздела «Стек»: ${headings.join(' | ')}`);
  assert.ok(has(/статус/i), 'нет раздела «Статусы и переходы»');
  assert.ok(has(/запуск/i), 'нет раздела «Локальный запуск»');
  assert.ok(has(/публикац|деплой/i), 'нет раздела «Публикация»');
  assert.ok(has(/ограничен/i), 'нет раздела «Ограничения»');
  assert.ok(has(/AI/i), 'нет раздела «Использование AI»');
  assert.ok(readme.includes('npm test'), 'нет команды npm test');
  assert.ok(readme.includes('http.server'), 'нет команды локального сервера');
  assert.ok(/vercel/i.test(readme), 'нет шагов публикации на Vercel');
});
