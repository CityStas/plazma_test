# PLAN.md — чек-листы выполнения

Легенда: `[ ]` — не сделано, `[x]` — сделано и проверено. Порядок — сверху вниз.

**Статус: шаги 1–8 выполнены, все пункты закрыты; тесты unit/static/e2e — 46/46. Демо: https://plazma-beryl.vercel.app, репозиторий: https://github.com/CityStas/plazma_test (ветка `main`). Тест-политика: red→green на каждый пункт (см. `AGENTS.md` §11); для шагов 1–2 тесты добавлены после кода — отмечено честно.**

---

## 0. Подготовка (выполнено)

- [x] **0.1** Изучены `materials/brief.md`, `order.json`, `positions.csv`, `invoice-demo.pdf`; проверены суммы: 10 позиций, 9 matched + 1 pending, итог `13178600` коп. = `131 786 ₽`, `unitPrice * qty == lineTotal` для всех 9, CSV совпадает с JSON.
- [x] **0.2** Проверка на промпт-инъекции и вредоносное содержимое: в `brief.md`, `order.json`, `positions.csv`, `references/security.md`, `security.md` — инъекций/скрытых инструкций/секретов нет; `invoice-demo.pdf` — без JavaScript, встроенных файлов, авто-действий, внешних ссылок; текст PDF соответствует учебному счёту.
- [x] **0.3** Создан `AGENTS.md` (контекст, стек, структура, команды, инварианты, DoD, аудит skills/MCP).
- [x] **0.4** Создан `SPEC.md` (данные и эталон, статусы обработки и оплаты, 4 демо-состояния, блоки страницы, техтребования, приёмка).
- [x] **0.5** Адаптирован `security.md` под статический прототип на Vercel (на основе формата `EXPIM/security.md`); `references/security.md` оставлен как общий справочник.
- [x] **0.6** Аудит skills/MCP: релевантные установлены (`unslop`, `ui-taste`, `ui-ux-pro-max`, `frontend-design`, `static-site-verify-harness`, `web-screenshot-playwright`, `web-app-security`, `ai-code-review-gate`, `windows-console-utf8`, MCP `playwright`, `workbuddy-pdf`); пробел — нет skill/CLI под деплой Vercel (`vercel`/`gh` не установлены глобально), решается `npx vercel@latest`/REST API; новые skills не требуются.
- [x] **0.7** Проверен репозиторий `CityStas/plazma_test`: публичный, пустой, ветка `main`; токен Vercel принят к сведению, в файлы не записан.
- [x] **0.8** Инициализирован git-репозиторий (ветка `main`), `.gitignore` (`.vercel/`, `.workbuddy-ai/`, `.env*`, `node_modules/`, `*.log`, `.DS_Store`, `Thumbs.db`).

---

## 1. Данные и каркас проекта

- [x] **1.1** `materials/order.json` → `data/order.json`, `materials/invoice-demo.pdf` → `invoice-demo.pdf` (md5 совпадают с исходниками).
- [x] **1.2** Каркас `index.html` (семантика, `lang="ru"`, favicon data-URI, подключение `assets/styles.css`, `assets/app.js` как ES-модуль, контейнеры блоков `status/payer/summary/items/invoice`).
- [x] **1.3** `assets/app.js`: загрузка `data/order.json` с валидацией формы, `formatKopecks` (копейки → `131 786 ₽`, `Intl.NumberFormat('ru-RU')`), безопасный DOM-хелпер `h()` на `textContent`/`createElement`, показ ошибки загрузки текстом; шапка выводит `№853933`.
- [x] **1.4** Проверка: `python -m http.server 4173` — `/`, `/assets/styles.css`, `/assets/app.js`, `/data/order.json`, `/invoice-demo.pdf` отдают 200 с корректными типами; Playwright: `№853933` отрисован, `orderLoaded=true`, консоль без ошибок, 4xx/5xx нет; `node --check` по `app.js` — ок.
- [x] **1.5** Автотесты (без браузера, `node --test`): `assets/lib.js` — чистая логика (деньги, валидация, статусы, модель состояний); `tests/lib.test.mjs` — 12 тестов (данные 9/10 и `131 786 ₽`, `unit*qty==line`, pending=null, формат копеек, белый список состояний, модель всех 4 состояний, отсутствие мутаций); `tests/static.test.mjs` — 5 тестов (файлы, разметка/ids, запрет `innerHTML/eval/document.write`, отсутствие внешних URL и секретов, PDF без активного контента). Честно: для шага 1 тесты добавлены после его кода, но до кода шага 2; с шага 3 действует test-first (см. §11 AGENTS.md).
- [x] **1.6** E2E-контур: `tests/e2e.test.mjs` — `node:test` + `playwright-core` (1.66.1, pinned, devDependency), сам поднимает статический сервер и запускает Chromium из кэша (`CHROMIUM_PATH` для переопределения). 7 тестов: загрузка/консоль/same-origin, дефолт `matching`, клики по 4 состояниям + URL, deep-link и мусорный `?state=`, мобильный 360 px (скролл, выравнивание, кнопки 2×2), десктоп 1280 px, PDF 200/`application/pdf`/`%PDF`. Скрипты: `test:unit`, `test:e2e`, `test`. Мутационная проверка: поломка сетки на 3 колонки → e2e-тест 5 краснеет (проверено, откачено). Итог: 24/24 pass.

---

## 2. Статусы и демо-состояния

- [x] **2.1** Шкала обработки `received → matching → offer_ready → paid` в `assets/lib.js` (`PROCESS_STEPS`: коды, названия, «что сейчас / что дальше / действие покупателя»).
- [x] **2.2** Отдельная шкала оплаты `unpaid → awaiting → paid` (`PAYMENT_STATES`), не смешивается с обработкой; в `matching` — «Не оплачено» + пояснение про предварительный счёт.
- [x] **2.3** Степпер статусов: `ol` с `aria-current="step"`, пройдено (✓, «Пройдено») / текущий («Сейчас») / впереди («Впереди»); на ≤860 px — вертикальный.
- [x] **2.4** Демо-переключатель в шапке (`#demo-switcher`, `aria-pressed`) + синхронизация с `?state=` (`history.replaceState`); `resolveState` — белый список, неизвестное → `matching`.
- [x] **2.5** Данные состояний в `buildViewModel`: `received` — 0 из 10, без цен, счёт недоступен; `matching` — `order.json` как есть; `offer_ready`/`paid` — 10-я позиция из `DEMO_PENDING_FILL` (4 × 1 240 ₽ = 4 960 ₽, итог 136 746 ₽), `isDemoData=true`, исходный объект не мутируется.
- [x] **2.6** Проверка: `node --test` 17/17; Playwright — дефолт `matching` («Подбираем товары», «Не оплачено»), клики по всем 4 кнопкам меняют шаг/оплату/действие и `?state=`, deep-link `?state=offer_ready` работает, `?state=<script>…` → `matching`; консоль 0 ошибок, 4xx/5xx нет; скриншоты 1280 и 360 px — без обрезки и горизонтального скролла (поправлена шапка на мобильном: колонка).

---

## 3. Блоки страницы (выполнено)

**Правило раздела: каждый блок — сначала падающий тест (red), потом код (green).** Тесты: unit/static (`tests/lib.test.mjs`, `tests/static.test.mjs`) + e2e (`tests/e2e.test.mjs`, реальный Chromium). Для каждого пункта в скобках указано, каким тестом закрывается.

- [x] **3.0 (red)** До вёрстки блоков добавлены падающие тесты: e2e — наличие реквизитов (наименование, ИНН `0000000000`, КПП `000000000`, адрес, email, пометка «учебные»), сводки «Подобрано 9 из 10» и итога `131 786 ₽` + подписи «предварительный», 10 строк позиций с исходной и предложенной позициями/SKU/кол-во/ценой/суммой/сроком (сверка с `data/order.json`), pending-строки («Ожидает подбора», `4 шт.`, без цены и без `0 ₽`), блока счёта с кнопкой `invoice-demo.pdf`, отсутствия цен/итога/кнопки счёта в `received`; unit — `formatQuantity`, `formatPrice`, `selectionSummary`, `totalCaption`, `totalNote`, `invoiceButtonLabel`, `pendingItemNote`, `isDemo`; static — id шапки `header-status`/`header-actions`, дисклеймер в подвале, запрет захардкоженных сумм/товаров в `index.html`. **Red зафиксирован до кода:** `lib.test.mjs` — SyntaxError (нет новых экспортов), `static.test.mjs` — нет `#header-status`, e2e — 6 новых тестов падали (проверено прогоном). После реализации — зелёные.
- [x] **3.1** Шапка: «Заявка №853933», статус-бейдж (`#header-status`, цвет по состоянию), кнопка скачивания счёта (`#header-invoice`, скрыта в `received`). (e2e: `matching`, `received`, `paid`, `скачивание счёта`; static: `index.html` id шапки)
- [x] **3.2** Блок «Статус»: степпер + «Что сейчас» + «Что дальше» + плашка действия (только когда нужно) + строка оплаты. (покрыт e2e-тестами шага 2 + `matching`/`offer_ready`/`paid`)
- [x] **3.3** Реквизиты плательщика: наименование, ИНН, КПП, адрес, email + чип «Учебные (вымышленные) реквизиты» и пометка «Не для реальных платежей». (e2e: `matching`, `received`; unit: `vm.payer`)
- [x] **3.4** Сводка подбора и итог: «Подобрано 9 из 10 позиций», прогресс-бар, итог `131 786 ₽`, подпись «Предварительный итог» + пояснение; в `offer_ready`/`paid` — «Итог окончательный» `136 746 ₽` и чип «Демо-данные состояния»; в `received` — «Итог не рассчитан» без суммы. (unit: `selectionSummary`, `totalCaption`, `totalNote`; e2e: все 4 состояния)
- [x] **3.5** Товарные позиции (desktop): таблица — №, «Заказано» → «Подобрано» (наименование + SKU), кол-во + ед., цена, сумма, срок отгрузки; демо-строка 10 помечена чипом «Демо». (e2e: `matching` — каждая matched-строка сверена с `data/order.json`; `offer_ready` — строка 10)
- [x] **3.6** Pending-позиция: «Ожидает подбора», `4 шт.`, без цены/суммы/срока (`—` через `formatPrice(null)`, не `0 ₽`), пояснение «не включена в итог и счёт»; в `received` — одна общая плашка «Подбор ещё не начат» + чипы. (unit: `formatPrice(null)==='—'`, `pendingItemNote`; e2e: `matching`, `received`; мутационная проверка: `formatPrice(null)→0,00 ₽` валит unit и e2e — откачено)
- [x] **3.7** Товарные позиции (mobile): таблица превращается в карточки (≤900 px), подписи полей видимы, длинные названия переносятся (`overflow-wrap: anywhere`), без горизонтального скролла. (e2e: `мобильный 360px: позиции — карточки…` + `все 4 состояния 360 px без скролла/выхода за экран`)
- [x] **3.8** Блок счёта: номер `DEMO-853933`, статус оплаты, пометка «Учебный счёт. Не для реальных платежей», кнопка «Скачать предварительный счёт (PDF)» в `matching` / «Скачать счёт (PDF)» в `offer_ready`/`paid` → `invoice-demo.pdf`; в `received` — «Счёт ещё не сформирован» без кнопки. (e2e: `matching`/`offer_ready`/`paid`/`received`, `скачивание счёта`; unit: `invoice.note`, `invoiceButtonLabel`)
- [x] **3.9** Подвал: дисклеймер «Все реквизиты и документы учебные. Счёт не предназначен для оплаты.». (static: `index.html: подвал…`; e2e: `matching`, `received`) — 20.12 по решению владельца дисклеймер и «демо-данные» из подвала убраны, оставлено «Прототип кабинета покупателя» (+ оригинальный логотип); тесты обновлены (red→green: static «index.html: подвал — только…», e2e `matching`/`received`), SPEC §5.7 обновлён.
- [x] **3.10** `npm test` целиком — 37/37 (unit/static 23 + e2e 14); скриншоты 360/1280 всех 4 состояний сняты и просмотрены (полные и поблочные), консоль 0 ошибок, `scrollW == clientW`.

---

## 4. Визуальное оформление и адаптив (выполнено)

- [x] **4.1** Дизайн-направление в духе `plazma-online.ru`: палитра (белый/`#f5f5f5`, красный `#ff0719` для линий/прогресса, `--red-strong #d90515` для плашек с белым текстом, `#222`/`#555`/`#6b6b6b`), Inter self-hosted (`assets/fonts/`), карточки 12 px, кнопки/чипы/бейджи 8 px, статусы цветными чипами. Применено ко всем блокам (шапка, демо-переключатель, статус, реквизиты, сводка, позиции, счёт, подвал). (static: `styles.css` без градиентов/`transition: all`/анимации `width`/CAPS; e2e: `типографика и форма` — Inter загружен, радиусы 8 px, нет CAPS, нет цветной тени)
- [x] **4.2** Прогон через `unslop`/`ui-taste`: убраны CAPS-лейблы с трекингом (sentence case), цветные тени/свечения, `transition: width`; выровнены отступы по 4 px; на десктопе реквизиты (5 колонок) и сводка (7 колонок) в одной строке с выравниванием высоты; сегментированный прогресс из 10 сегментов (0/9/10/10); компактная сетка реквизитов (Адрес + Email в одной строке); кнопка в шапке на планшете не на всю ширину. (red→green: e2e `десктоп 1440px…`, `типографика и форма`, `сегменты прогресса…`, `контраст текста…`)
- [x] **4.3** Адаптив 360 / 768 / 1440 px; `prefers-reduced-motion`; фокус и контраст: `--ink-faint #6b6b6b` (≥4.5:1 на белом/`#f5f5f5`), белый текст на `--red-strong #d90515` (5.28:1), `:focus-visible` — тёмная обводка 2 px с отступом 2 px; мобильные кнопки демо 2×2 равной высоты, тап-зона ≥40 px. (e2e: `768px…`, `мобильный 360px… все 4 состояния`, `контраст текста ≥ 4.5:1`, `prefers-reduced-motion и видимый фокус`)
- [x] **4.4** Проверка Playwright: скриншоты 360/768/1440 всех 4 состояний сняты и просмотрены (полные и поблочные), горизонтального скролла нет (`scrollW == clientW`), консоль без ошибок. `npm test` — 44/44 (unit/static 24 + e2e 20).

---

## 5. Счёт (PDF)

- [x] **5.0 (red)** E2E-тест на реальное скачивание: клик по кнопке → `download` event, suggested filename `invoice-demo.pdf`, файл сохранён, начинается с `%PDF-`, размер 79 481 байт; в `received` кнопки нет/неактивна с пояснением. (Red-фаза закрыта в 3.0 тестом «скачивание счёта: кнопки в шапке и в блоке счёта отдают invoice-demo.pdf» до реализации кнопок; в `received` отсутствие кнопки и пояснение проверяет тест `received`. Тест зелёный в составе 37/37.)
- [x] **5.1** Проверить в браузере реальное скачивание: файл `invoice-demo.pdf` сохранён, открывается, 9 позиций, `131 786,00 руб.` (e2e `5.0` + ручной просмотр PDF). — Сделано: e2e «скачивание счёта…» зелёный (44/44); ручной прогон в Chromium с `python -m http.server 4173`: `#header-invoice` и `#invoice-download` в `matching` и `offer_ready` скачивают `invoice-demo.pdf` (79 481 байт, md5 `0ec9c181cbeeb0a4fd5b6ba8eb6d32f2` = файл в репозитории), консоль без ошибок. Текст скачанного PDF извлечён и сверен: 9 строк таблицы (позиции 1–9), у каждой `цена × кол-во = сумма`, сумма строк = `131 786,00 руб.`, строка «Итого к оплате: 131 786,00 руб.», позиция 10 явно вынесена («ожидает подбора, в счёт и итог не включена»).
- [x] **5.2** Проверить `Content-Type: application/pdf`, HTTP 200 и идентичность файла на задеплоенном домене (curl/Playwright на прод-URL). — Закрыто после деплоя (8.2) на `https://plazma-beryl.vercel.app/invoice-demo.pdf`: HTTP 200, `Content-Type: application/pdf`, `Content-Disposition: inline; filename="invoice-demo.pdf"`, `Content-Length: 79481`, ETag `"0ec9c181cbeeb0a4fd5b6ba8eb6d32f2"`; md5 тела = `0ec9c181cbeeb0a4fd5b6ba8eb6d32f2` (идентичен `invoice-demo.pdf` в репозитории), сигнатура `%PDF-`. Playwright с прода: обе кнопки скачивают 79 481 байт с тем же md5. До деплоя была пройдена локальная проверка (`python -m http.server 4173`: 200, `application/pdf`, 79 481 байт, md5 совпадает).

---

## 6. Безопасность и качество

- [x] **6.1** Пройти чек-лист `security.md` (XSS/экранирование, отсутствие секретов, целостность денег, CSP/headers, внешние ресурсы, PDF). — Пройдено: рендер только `createElement`/`textContent` (`innerHTML`/`eval`/`document.write` запрещены static-тестом); `?state=` — белый список (unit+e2e); деньги — целые копейки, `pending=null` не в итоге (unit+e2e); `data/order.json` идентичен `materials/order.json`, `invoice-demo.pdf` идентичен `materials/invoice-demo.pdf`; внешних ресурсов нет; PDF без активного контента; форм/ввода/бэкенда нет; зависимость только dev `playwright-core@1.66.1` (pinned), `npm audit` — 0 уязвимостей; консоль в e2e без ошибок; LLM в рантайме не вызывается.
- [x] **6.2 (red→green)** Тесты на `vercel.json`: файл существует, содержит CSP (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'none'`, без `unsafe-inline`/`unsafe-eval`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, правило `Content-Type: application/pdf` для `/invoice-demo.pdf`; тест написан до создания `vercel.json`. — Red: `tests/static.test.mjs` тест 8 упал с «нет vercel.json» (7/8 pass). Создан `vercel.json` (CSP, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, X-Frame-Options, Cross-Origin-Opener-Policy, PDF-заголовки, `cleanUrls`). Green: 9/9 static.
- [x] **6.3** Проверить `.gitignore`, `git status` — секретов и мусора нет (static-тест на отсутствие `vcp_`-токенов и внешних URL уже есть; дополнить при появлении новых файлов). — `.gitignore`: `.vercel/`, `.workbuddy-ai/`, `.playwright-mcp/`, `.env`, `.env.*`, `node_modules/`, `*.log`, `.DS_Store`, `Thumbs.db`. В индекс попали только 26 файлов проекта (без `node_modules/`, `.vercel/`, `.env*`, временных файлов); поиск `vcp_` по репозиторию — 0 совпадений; static-тест проверяет `index.html`, `styles.css`, `app.js`, `lib.js`, `vercel.json`, `README.md`, `package.json`, `.gitignore`, `data/order.json`.
- [x] **6.4** Финальное ревью (`ai-code-review-gate` / `web-app-security`) + `npm test` целиком. — Ревью по чек-листу `security.md` выполнено вручную (изменений по итогам не потребовалось); `npm test` — 46/46 (unit/static 26 + e2e 20).

---

## 7. README и документация

- [x] **7.1 (red→green)** static-тест на обязательные разделы README (стек, локальный запуск, шаги публикации, ограничения, использование AI, статусы/переходы) — сначала падает, потом пишется README. — Red: `tests/static.test.mjs` тест 9 упал с «нет README.md» (8/9 pass). Green после написания README: 9/9 static.
- [x] **7.2** `README.md`: описание, стек и обоснование, статусы и переходы, локальный запуск (PowerShell), воспроизводимые шаги деплоя на Vercel, ограничения прототипа, использование AI. — Написано; ссылка на демо подставляется после деплоя (8.2).
- [x] **7.3** Опционально: предложение архитектуры бэкенда (хранение заявок, API, права доступа, счета) — отдельный раздел README. — Добавлен раздел «Предложение архитектуры бэкенда (не реализовано)».
- [x] **7.4** Актуализировать `SPEC.md`/`PLAN.md` при отклонениях. — `PLAN.md` обновлён по факту шагов 5–7; отклонений от `SPEC.md` нет.

---

## 8. Публикация и сдача

- [x] **8.1** `git init` → commit → push в `https://github.com/CityStas/plazma_test` (ветка `main`), проверить, что репозиторий публичный и код виден (и в git нет `node_modules/`, `.vercel/`, `.env*`). — Commit `8e31558` («feat: buyer order cabinet prototype»), 26 файлов, ветка `main` запушена с upstream. GitHub API: `private: false`, `default_branch: main`, в корне видны `index.html`, `assets`, `data`, `invoice-demo.pdf`, `vercel.json`, `tests` и доки; `node_modules/`, `.vercel/`, `.env*`, `.workbuddy-ai/` в коммит не попали.
- [x] **8.2** Деплой на Vercel: `npx vercel@latest deploy --prod --yes --token $env:VERCEL_TOKEN` (или REST API); зафиксировать прод-URL. — Задеплоено через Vercel CLI 69.6.0 (токен только в env сессии): прод-алиас `https://plazma-beryl.vercel.app`, деплой `https://plazma-oof6g2t9k-citystas-projects.vercel.app`, сборка 7 с. Локальный `.vercel/` в `.gitignore`.
- [x] **8.3** Проверить прод (тот же e2e-сценарий против прод-URL + curl): HTTPS открывается без входа, все 4 состояния, PDF скачивается (200, `application/pdf`, 79 481 байт, md5 `0ec9c181cbeeb0a4fd5b6ba8eb6d32f2`), консоль без ошибок, заголовки безопасности на месте. — Playwright против `https://plazma-beryl.vercel.app`: все 4 состояния (`received`/`matching`/`offer_ready`/`paid`) — статусы в шапке, итоги `131 786 ₽` / `136 746 ₽`, 10 строк, кнопка счёта только когда доступна, без горизонтального скролла на 1280; скачивание обеими кнопками — `invoice-demo.pdf`, 79 481 байт, md5 совпадает, `%PDF-`; `fetch` PDF — 200, `application/pdf`, `inline; filename="invoice-demo.pdf"`; заголовки `/` — CSP, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options: DENY`, COOP, HSTS; консоль 0 ошибок, 4xx/5xx 0, единственный хост — `plazma-beryl.vercel.app`. curl: `HEAD /` и `HEAD /invoice-demo.pdf` — 200.
- [x] **8.4** Финальная сверка с `SPEC.md` §8 и `AGENTS.md` §9 (DoD); `npm test` зелёный. — Все пункты DoD выполнены (test-first red→green зафиксирован в PLAN для 6.2/7.1 и ранее; эталон 9/10, `131 786 ₽`; 4 состояния; PDF скачивается; адаптив 360/1440; чек-лист `security.md`; PLAN/README актуальны; секретов в git нет; демо на HTTPS, репозиторий публичный). `npm test` — 46/46.
- [x] **8.5** Сдать: URL демо, URL репозитория, README. Рекомендовать владельцу отозвать/перевыпустить токен Vercel после сдачи. — Демо: `https://plazma-beryl.vercel.app`; репозиторий: `https://github.com/CityStas/plazma_test`; README содержит стек, статусы, запуск, публикацию, ограничения, AI и предложение по бэкенду. Токен в файлы/коммиты/логи не записан; рекомендация отозвать — в README и итоговом сообщении.

---

## 9. Правка после финальной сверки с брифом (20.12)

Причина: бриф фиксирует снимок «идёт подбор» (9 из 10, итог `131 786 ₽`, учебный PDF со статусом «не оплачено»). Состояния `offer_ready`/`paid` с демо-ценой 10-й позиции (`DEMO_PENDING_FILL`, итог `136 746 ₽`) и статусом «Оплачено» противоречили учебному PDF и выходили за данные ТЗ — риск под пунктом «корректность данных и сумм». Решение: убрать выдуманные суммы, оставить демо-состояния в рамках данных заявки.

- [x] **9.1** `assets/lib.js`: удалены `DEMO_PENDING_FILL`, `isDemoData`, `totalFinal`; добавлены `DEMO_STATES`/`DEMO_CODES` (`received`, `matching`, `clarification`), `resolveState` — белый список только демо-состояний (`offer_ready`/`paid` → `matching`); состояние `clarification` — шаг 2 «Подбираем товары» + плашка действия «Подтвердите, пожалуйста, что по позиции 10 можно подобрать аналог»; `totalCaption`/`totalNote`/`invoiceButtonLabel` упрощены (итог всегда предварительный, счёт предварительный); `pendingItemNote('matching')` дополнен «- итоговая сумма изменится после подбора этой позиции», `pendingItemNote('clarification')` — про подтверждение и изменение итоговой суммы.
- [x] **9.2** `assets/app.js`: переключатель рендерит 3 кнопки из `DEMO_STATES` («Получена», «Подбор», «Нужно действие»); убраны чип «Демо-данные состояния», чип «Демо» у позиции 10 и сноска про демо-PDF. `assets/styles.css`: `.status-badge--clarification`, удалены неиспользуемые `.chip--demo`, `.chip--xs`, `.invoice-demo-note`, `.status-badge--offer_ready/--paid`; на ≤640 px демо-кнопки в один ряд из 3 колонок.
- [x] **9.3** Тесты: `tests/lib.test.mjs` — `clarification` вместо `offer_ready`/`paid`, инвариант «во всех демо-состояниях нет выдуманных сумм и демо-позиций», обновлены `resolveState`, `totalCaption`/`totalNote`, `pendingItemNote`; `tests/e2e.test.mjs` — клики по 3 кнопкам, deep-link `clarification`, `offer_ready` → `matching`, состояния `received`/`matching`/`clarification` на 360/768, контраст `clarification`, сегменты 0/9/9, тест «нет выдуманных сумм, демо-позиций и статуса „Оплачено“», проверка текста pending-пояснения про изменение итоговой суммы. Прогон: unit/static 26/26, e2e 21/21.
- [x] **9.4** Документы: `README.md` (статусы, таблица демо-состояний, ограничения), `SPEC.md` (§4.2, §4.3, §5.4–5.6, §8, §8.1), `AGENTS.md` (инварианты 4 и 9, белый список `?state=`). Скриншоты 1440/360 всех состояний проверены.
- [x] **9.5** По решению владельца (20.12) из блока счёта убрана строка «Учебный счёт. Не для реальных платежей.» (чип «Учебный счёт» в шапке карточки оставлен): `assets/app.js` больше не рендерит `invoice.note`, удалён неиспользуемый CSS `.invoice-note`, e2e-тест проверяет отсутствие строки, `SPEC.md` §5.6 обновлён. `npm test` — 47/47 (unit/static 26 + e2e 21).
- [x] **9.6** Чистка README от служебных заметок: убрана строка про токен («в репозиторий не записывался; рекомендуется отозвать и перевыпустить»), убраны пояснения про env-токен из таблицы стека и раздела публикации, исправлено «модель 4 состояний» → «модель демо-состояний»; из `SPEC.md` убраны пометки «решение владельца». `npm run test:unit` — 26/26.
- [x] **9.7** Формулировки по итогу (20.12): пояснение к pending-строке — «Позиция не включена в итог и счёт. После подбора позиции менеджером - итоговая сумма изменится.» (в `clarification` + фраза про подтверждение аналога); подпись итога — «Предварительный итог по 9 оценённым позициям», пояснение — «Может измениться после подбора оставшейся позиции.»; сумма 9 позиций сверена по строкам = 131 786,00 ₽. Тесты и доки обновлены, `npm test` — 47/47.
