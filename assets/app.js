// PLASMA - кабинет покупателя. Точка входа, загрузка данных, рендер блоков.
// Правило безопасности: данные в DOM попадают только через textContent/createElement.

import {
  PROCESS_STEPS,
  resolveState,
  formatKopecks,
  formatQuantity,
  formatPrice,
  selectionSummary,
  totalCaption,
  totalNote,
  invoiceButtonLabel,
  pendingItemNote,
  validateOrder,
  buildViewModel,
} from './lib.js';

const DATA_URL = 'data/order.json';

/** Безопасное создание элемента: текст - только текстовыми узлами. */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'text') el.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export { formatKopecks };

export async function loadOrder() {
  const res = await fetch(DATA_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Не удалось загрузить данные заявки (${res.status})`);
  return validateOrder(await res.json());
}

function showError(message) {
  const box = document.getElementById('app-error');
  if (!box) return;
  box.textContent = message;
  box.hidden = false;
}

/* ---------- Демо-состояние ---------- */

const STATE_LABELS = {
  received: 'Получена',
  matching: 'Подбор',
  offer_ready: 'Предложение готово',
  paid: 'Оплачено',
};

function readStateFromUrl() {
  return resolveState(new URLSearchParams(window.location.search).get('state'));
}

function writeStateToUrl(state) {
  const url = new URL(window.location.href);
  url.searchParams.set('state', state);
  window.history.replaceState(null, '', url);
}

/* ---------- Рендер: переключатель состояний ---------- */

function renderDemoSwitcher(vm, onSelect) {
  const root = document.getElementById('demo-switcher');
  if (!root) return;
  root.replaceChildren(
    h('span', { class: 'demo__label', text: 'Демо-режим' }),
    h(
      'div',
      { class: 'demo__options', role: 'group', 'aria-label': 'Состояние заявки' },
      PROCESS_STEPS.map((step) =>
        h('button', {
          type: 'button',
          class: 'demo__btn',
          'aria-pressed': String(step.code === vm.state),
          text: STATE_LABELS[step.code],
          onClick: () => onSelect(step.code),
        }),
      ),
    ),
  );
}

/* ---------- Рендер: статус и следующий шаг ---------- */

function renderStepper(vm) {
  return h(
    'ol',
    { class: 'stepper', 'aria-label': 'Этапы обработки заявки' },
    vm.steps.map((step, index) =>
      h(
        'li',
        {
          class: `step step--${step.status}`,
          'aria-current': step.status === 'current' ? 'step' : null,
        },
        h(
          'span',
          { class: 'step__marker', 'aria-hidden': 'true' },
          step.status === 'done' ? '✓' : String(index + 1),
        ),
        h(
          'span',
          { class: 'step__body' },
          h('span', { class: 'step__title', text: step.title }),
          h('span', {
            class: 'step__flag',
            text: step.status === 'done' ? 'Пройдено' : step.status === 'current' ? 'Сейчас' : 'Впереди',
          }),
        ),
      ),
    ),
  );
}

function renderStatus(vm) {
  const root = document.getElementById('status-root');
  if (!root) return;

  const children = [
    h('h1', { class: 'status-card__title', text: 'Статус заявки' }),
    renderStepper(vm),
    h(
      'div',
      { class: 'status-grid' },
      h(
        'div',
        { class: 'status-col' },
        h('h2', { class: 'status-col__label', text: 'Что сейчас' }),
        h('p', { class: 'status-col__text', text: vm.current.summary }),
      ),
      h(
        'div',
        { class: 'status-col' },
        h('h2', { class: 'status-col__label', text: 'Что дальше' }),
        h('p', { class: 'status-col__text', text: vm.current.next }),
      ),
    ),
  ];

  if (vm.current.action) {
    children.push(
      h(
        'div',
        { class: 'action', role: 'status' },
        h('span', { class: 'action__label', text: 'Требуется ваше действие' }),
        h('p', { class: 'action__text', text: vm.current.action }),
      ),
    );
  }

  children.push(
    h(
      'div',
      { class: `payment payment--${vm.payment.code}` },
      h('span', { class: 'payment__label', text: 'Оплата' }),
      h('span', { class: 'payment__badge', text: vm.payment.title }),
      h('span', { class: 'payment__note', text: vm.payment.note }),
    ),
  );

  root.replaceChildren(h('section', { class: 'card status-card' }, ...children));
}

/* ---------- Рендер: шапка заявки ---------- */

function renderHeader(vm) {
  const badge = document.getElementById('header-status');
  if (badge) {
    badge.textContent = vm.current.title;
    badge.className = `status-badge status-badge--${vm.state}`;
  }

  const actions = document.getElementById('header-actions');
  if (!actions) return;
  if (vm.invoiceAvailable) {
    actions.replaceChildren(
      h('a', {
        class: 'btn btn--primary btn--header',
        id: 'header-invoice',
        href: vm.invoice.url,
        download: vm.invoice.filename,
        type: 'application/pdf',
        text: 'Скачать счёт',
      }),
    );
  } else {
    actions.replaceChildren();
  }
}

/* ---------- Рендер: реквизиты плательщика ---------- */

function renderPayer(vm) {
  const root = document.getElementById('payer-root');
  if (!root) return;
  const p = vm.payer;
  const rows = [
    { label: 'Наименование', value: p.name, wide: true },
    { label: 'ИНН', value: p.inn },
    { label: 'КПП', value: p.kpp },
    { label: 'Адрес', value: p.address },
    { label: 'Email', value: p.email },
  ];

  root.replaceChildren(
    h(
      'section',
      { class: 'card payer-card' },
      h(
        'div',
        { class: 'card__head' },
        h('h2', { class: 'card__title', text: 'Покупатель и плательщик' }),
        p.isFictional
          ? h('span', {
              class: 'chip chip--training',
              text: 'Учебные (вымышленные) реквизиты',
            })
          : null,
      ),
      h(
        'dl',
        { class: 'payer-grid' },
        rows.map((row) =>
          h(
            'div',
            { class: `payer-row${row.wide ? ' payer-row--wide' : ''}` },
            h('dt', { class: 'payer-row__label', text: row.label }),
            h('dd', { class: 'payer-row__value', text: row.value }),
          ),
        ),
      ),
      p.note ? h('p', { class: 'payer-note', text: p.note }) : null,
    ),
  );
}

/* ---------- Рендер: прогресс подбора и итог ---------- */

function renderSummary(vm) {
  const root = document.getElementById('summary-root');
  if (!root) return;
  const pct =
    vm.totalCount > 0 ? Math.round((vm.processedCount / vm.totalCount) * 100) : 0;
  const totalModifier = vm.state === 'received' ? 'empty' : vm.totalFinal ? 'final' : 'preliminary';
  // Сегментированный прогресс: один сегмент = одна позиция заявки (9 из 10 видно сразу).
  const segments = Array.from({ length: vm.totalCount }, (_, index) =>
    h('span', {
      class: `progress__seg${index < vm.processedCount ? ' progress__seg--filled' : ''}`,
      'aria-hidden': 'true',
    }),
  );

  root.replaceChildren(
    h(
      'section',
      { class: 'card summary-card' },
      h(
        'div',
        { class: 'card__head' },
        h('h2', { class: 'card__title', text: 'Подбор и итог' }),
        vm.isDemoData
          ? h('span', { class: 'chip chip--demo', text: 'Демо-данные состояния' })
          : null,
      ),
      h(
        'div',
        { class: 'progress' },
        h(
          'div',
          { class: 'progress__head' },
          h('p', {
            class: 'progress__text',
            id: 'selection-summary',
            text: selectionSummary(vm.processedCount, vm.totalCount),
          }),
          h('span', { class: 'progress__pct', text: `${pct}%` }),
        ),
        h(
          'div',
          {
            class: 'progress__bar',
            role: 'progressbar',
            'aria-valuemin': '0',
            'aria-valuemax': String(vm.totalCount),
            'aria-valuenow': String(vm.processedCount),
            'aria-label': 'Подобрано позиций',
          },
          segments,
        ),
      ),
      h(
        'div',
        { class: `total total--${totalModifier}` },
        h(
          'div',
          { class: 'total__main' },
          h('span', { class: 'total__label', id: 'total-caption', text: totalCaption(vm) }),
          vm.state === 'received'
            ? null
            : h('span', {
                class: 'total__value',
                id: 'total-value',
                text: formatKopecks(vm.totalKopecks),
              }),
        ),
        h('p', { class: 'total__note', id: 'total-note', text: totalNote(vm) }),
      ),
    ),
  );
}

/* ---------- Рендер: товарные позиции ---------- */

/** Ячейка таблицы: подпись (видна в мобильных карточках) + значение. */
function cell(className, label, ...content) {
  return h(
    'td',
    { class: `cell ${className}` },
    h('span', { class: 'cell__label', text: label }),
    h('div', { class: 'cell__value' }, ...content),
  );
}

function renderMatchedRow(item) {
  return h(
    'tr',
    { class: 'item-row item-row--matched', dataset: { itemId: String(item.id) } },
    cell('cell--num', '№', String(item.id)),
    cell(
      'cell--item',
      'Позиция',
      h(
        'div',
        { class: 'item-pair' },
        h(
          'div',
          { class: 'item-pair__row' },
          h('span', { class: 'item-tag', text: 'Заказано' }),
          h('span', { class: 'item-client', text: item.clientName }),
        ),
        h(
          'div',
          { class: 'item-pair__row item-pair__row--supplier' },
          h('span', { class: 'item-tag item-tag--supplier', text: 'Подобрано' }),
          h('span', { class: 'item-supplier', text: item.supplierName }),
          item.isDemo ? h('span', { class: 'chip chip--demo chip--xs', text: 'Демо' }) : null,
          h('span', { class: 'item-sku', text: `Арт. ${item.supplierSku}` }),
        ),
      ),
    ),
    cell('cell--qty', 'Кол-во', formatQuantity(item.quantity, item.unit)),
    cell('cell--price', 'Цена', formatPrice(item.unitPriceKopecks)),
    cell('cell--sum', 'Сумма', formatPrice(item.lineTotalKopecks)),
    cell('cell--eta', 'Срок', item.shippingEta || '-'),
  );
}

function renderPendingRow(item, state) {
  return h(
    'tr',
    { class: 'item-row item-row--pending', dataset: { itemId: String(item.id) } },
    cell('cell--num', '№', String(item.id)),
    cell(
      'cell--item',
      'Позиция',
      h(
        'div',
        { class: 'item-pair' },
        h(
          'div',
          { class: 'item-pair__row' },
          h('span', { class: 'item-tag', text: 'Заказано' }),
          h('span', { class: 'item-client', text: item.clientName }),
        ),
        h(
          'div',
          { class: 'item-pair__row item-pair__row--pending' },
          h('span', { class: 'chip chip--pending', text: 'Ожидает подбора' }),
        ),
        state === 'received'
          ? null
          : h('p', { class: 'item-pending-note', text: pendingItemNote(state) }),
      ),
    ),
    cell('cell--qty', 'Кол-во', formatQuantity(item.quantity, item.unit)),
    cell('cell--price cell--empty', 'Цена', formatPrice(item.unitPriceKopecks)),
    cell('cell--sum cell--empty', 'Сумма', formatPrice(item.lineTotalKopecks)),
    cell('cell--eta cell--empty', 'Срок', item.shippingEta || '-'),
  );
}

function renderItems(vm) {
  const root = document.getElementById('items-root');
  if (!root) return;

  const rows = vm.items.map((item) =>
    item.status === 'matched' ? renderMatchedRow(item) : renderPendingRow(item, vm.state),
  );

  const table = h(
    'table',
    { class: 'items-table' },
    h('caption', { class: 'visually-hidden', text: 'Товарные позиции заявки' }),
    h(
      'thead',
      {},
      h(
        'tr',
        {},
        h('th', { scope: 'col', class: 'col-num', text: '№' }),
        h('th', { scope: 'col', class: 'col-item', text: 'Позиция заявки и предложение' }),
        h('th', { scope: 'col', class: 'col-qty', text: 'Кол-во' }),
        h('th', { scope: 'col', class: 'col-price', text: 'Цена за ед.' }),
        h('th', { scope: 'col', class: 'col-sum', text: 'Сумма' }),
        h('th', { scope: 'col', class: 'col-eta', text: 'Срок отгрузки' }),
      ),
    ),
    h('tbody', {}, rows),
  );

  root.replaceChildren(
    h(
      'section',
      { class: 'card items-card' },
      h(
        'div',
        { class: 'card__head' },
        h('h2', { class: 'card__title', text: 'Товарные позиции' }),
        h('span', {
          class: 'items-count',
          text: selectionSummary(vm.processedCount, vm.totalCount),
        }),
      ),
      vm.state === 'received'
        ? h('p', {
            class: 'items-notice',
            id: 'items-notice',
            text: pendingItemNote(vm.state),
          })
        : null,
      table,
    ),
  );
}

/* ---------- Рендер: счёт ---------- */

function renderInvoice(vm) {
  const root = document.getElementById('invoice-root');
  if (!root) return;
  const inv = vm.invoice;

  if (!vm.invoiceAvailable) {
    root.replaceChildren(
      h(
        'section',
        { class: 'card invoice-card invoice-card--empty' },
        h(
          'div',
          { class: 'card__head' },
          h('h2', { class: 'card__title', text: 'Счёт на оплату' }),
          h('span', { class: 'chip chip--muted', text: 'Не сформирован' }),
        ),
        h('p', {
          class: 'invoice-empty',
          id: 'invoice-empty',
          text: 'Счёт ещё не сформирован. Он появится после подбора позиций.',
        }),
        inv.note ? h('p', { class: 'invoice-note', text: inv.note }) : null,
      ),
    );
    return;
  }

  const paymentText = vm.payment.code === 'paid' ? 'Оплачено (учебный)' : vm.payment.title;

  root.replaceChildren(
    h(
      'section',
      { class: 'card invoice-card' },
      h(
        'div',
        { class: 'card__head' },
        h('h2', { class: 'card__title', text: 'Счёт на оплату' }),
        inv.isTraining ? h('span', { class: 'chip chip--training', text: 'Учебный счёт' }) : null,
      ),
      h(
        'div',
        { class: 'invoice-body' },
        h(
          'div',
          { class: 'invoice-info' },
          h('p', { class: 'invoice-number' }, 'Счёт ', h('strong', { text: `№${inv.number}` })),
          h(
            'p',
            { class: 'invoice-payment' },
            h('span', { class: 'invoice-payment__label', text: 'Статус оплаты:' }),
            h('span', {
              class: `chip chip--pay-${vm.payment.code}`,
              text: paymentText,
            }),
          ),
          h('p', { class: 'invoice-note', text: inv.note }),
          vm.isDemoData
            ? h('p', {
                class: 'invoice-demo-note',
                text: 'Демо-режим: PDF-файл учебный и не меняется при переключении состояний.',
              })
            : null,
        ),
        h(
          'div',
          { class: 'invoice-actions' },
          h('a', {
            class: 'btn btn--primary btn--invoice',
            id: 'invoice-download',
            href: inv.url,
            download: inv.filename,
            type: 'application/pdf',
            text: invoiceButtonLabel(vm),
          }),
          h('span', { class: 'invoice-file', text: `Файл: ${inv.filename}` }),
        ),
      ),
    ),
  );
}

/* ---------- Точка входа ---------- */

async function init() {
  try {
    const order = await loadOrder();
    const numberEl = document.getElementById('order-number');
    if (numberEl) numberEl.textContent = `№${order.number}`;

    let currentState = readStateFromUrl();

    const render = () => {
      const vm = buildViewModel(order, currentState);
      document.documentElement.dataset.state = vm.state;
      renderDemoSwitcher(vm, (next) => {
        currentState = resolveState(next);
        writeStateToUrl(currentState);
        render();
      });
      renderHeader(vm);
      renderStatus(vm);
      renderPayer(vm);
      renderSummary(vm);
      renderItems(vm);
      renderInvoice(vm);
    };

    render();
    document.documentElement.dataset.orderLoaded = 'true';
  } catch (err) {
    console.error(err);
    showError('Не удалось загрузить данные заявки. Обновите страницу или попробуйте позже.');
  }
}

init();
