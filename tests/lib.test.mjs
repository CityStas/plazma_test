import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  PROCESS_CODES,
  PROCESS_STEPS,
  PAYMENT_STATES,
  DEFAULT_STATE,
  DEMO_PENDING_FILL,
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
  computeTotals,
  buildViewModel,
} from '../assets/lib.js';

const order = JSON.parse(
  readFileSync(fileURLToPath(new URL('../data/order.json', import.meta.url)), 'utf8'),
);
const clean = (s) => s.replace(/[\u00a0\u202f]/g, ' ');

test('данные заявки: 10 позиций, 9 подобраны, 1 ожидает, итог 131 786 ₽', () => {
  validateOrder(order);
  assert.equal(order.number, '853933');
  assert.equal(order.items.length, 10);
  assert.equal(order.items.filter((i) => i.status === 'matched').length, 9);
  assert.equal(order.items.filter((i) => i.status === 'pending').length, 1);
  assert.equal(order.totalKopecks, 13178600);
  assert.equal(order.paymentStatus, 'unpaid');
});

test('данные заявки: unitPrice * quantity === lineTotal для всех 9 оценённых позиций', () => {
  for (const item of order.items.filter((i) => i.status === 'matched')) {
    assert.ok(Number.isInteger(item.unitPriceKopecks), `unitPrice int, id=${item.id}`);
    assert.ok(Number.isInteger(item.lineTotalKopecks), `lineTotal int, id=${item.id}`);
    assert.equal(item.unitPriceKopecks * item.quantity, item.lineTotalKopecks, `id=${item.id}`);
  }
});

test('данные заявки: pending-позиция без цены/суммы/срока и не равна нулю', () => {
  const pending = order.items.find((i) => i.status === 'pending');
  assert.equal(pending.id, 10);
  assert.equal(pending.quantity, 4);
  assert.equal(pending.unit, 'шт.');
  assert.equal(pending.supplierName, null);
  assert.equal(pending.unitPriceKopecks, null);
  assert.equal(pending.lineTotalKopecks, null);
  assert.equal(pending.shippingEta, null);
});

test('computeTotals: pending не входит в итог', () => {
  const totals = computeTotals(order.items);
  assert.equal(totals.totalCount, 10);
  assert.equal(totals.processedCount, 9);
  assert.equal(totals.totalKopecks, 13178600);
  assert.equal(totals.allMatched, false);
});

test('formatKopecks: рубли и копейки без float-ошибок', () => {
  assert.equal(clean(formatKopecks(13178600)), '131 786 ₽');
  assert.equal(clean(formatKopecks(203800, { exact: true })), '2 038,00 ₽');
  assert.equal(clean(formatKopecks(90550)), '905,50 ₽');
  assert.equal(formatKopecks(null), '—');
  assert.equal(formatKopecks(13178600.5), '—');
});

test('resolveState: белый список, неизвестное → matching', () => {
  assert.equal(resolveState('received'), 'received');
  assert.equal(resolveState('matching'), 'matching');
  assert.equal(resolveState('offer_ready'), 'offer_ready');
  assert.equal(resolveState('paid'), 'paid');
  assert.equal(resolveState('hacked'), DEFAULT_STATE);
  assert.equal(resolveState('<script>'), DEFAULT_STATE);
  assert.equal(resolveState(null), DEFAULT_STATE);
  assert.equal(resolveState(''), DEFAULT_STATE);
});

test('шкала обработки: 4 шага, линейный порядок, оплата отдельно', () => {
  assert.deepEqual(PROCESS_CODES, ['received', 'matching', 'offer_ready', 'paid']);
  assert.equal(PROCESS_STEPS.length, 4);
  for (const step of PROCESS_STEPS) {
    assert.ok(step.title && step.summary && step.next, `поля шага ${step.code}`);
  }
  // действие покупателя требуется только в offer_ready
  assert.deepEqual(
    PROCESS_STEPS.filter((s) => s.action).map((s) => s.code),
    ['offer_ready'],
  );
  assert.deepEqual(Object.keys(PAYMENT_STATES), ['unpaid', 'awaiting', 'paid']);
});

test('состояние received: 0 из 10, без цен, счёт недоступен, оплата unpaid', () => {
  const vm = buildViewModel(order, 'received');
  assert.equal(vm.state, 'received');
  assert.equal(vm.stepIndex, 0);
  assert.equal(vm.processedCount, 0);
  assert.equal(vm.totalCount, 10);
  assert.equal(vm.totalKopecks, 0);
  assert.equal(vm.totalFinal, false);
  assert.equal(vm.invoiceAvailable, false);
  assert.equal(vm.payment.code, 'unpaid');
  assert.ok(vm.items.every((i) => i.status === 'pending' && i.unitPriceKopecks === null));
  assert.equal(vm.steps[0].status, 'current');
  assert.equal(vm.steps[1].status, 'todo');
  assert.equal(vm.current.action, null);
});

test('состояние matching (дефолт): 9 из 10, итог 131 786 ₽ предварительный, счёт доступен', () => {
  const vm = buildViewModel(order, undefined);
  assert.equal(vm.state, 'matching');
  assert.equal(vm.stepIndex, 1);
  assert.equal(vm.processedCount, 9);
  assert.equal(vm.totalKopecks, 13178600);
  assert.equal(vm.totalFinal, false);
  assert.equal(vm.isDemoData, false);
  assert.equal(vm.invoiceAvailable, true);
  assert.equal(vm.invoice.url, 'invoice-demo.pdf');
  assert.equal(vm.invoice.note, order.invoice.note);
  assert.equal(vm.payment.code, 'unpaid');
  assert.equal(vm.current.action, null);
  assert.equal(vm.items[9].status, 'pending');
  assert.equal(vm.steps[0].status, 'done');
  assert.equal(vm.steps[1].status, 'current');
});

test('состояние offer_ready: 10 из 10, демо-позиция 10, итог окончательный, ожидает оплаты', () => {
  const vm = buildViewModel(order, 'offer_ready');
  assert.equal(vm.state, 'offer_ready');
  assert.equal(vm.stepIndex, 2);
  assert.equal(vm.processedCount, 10);
  assert.equal(vm.totalCount, 10);
  assert.equal(vm.totalKopecks, 13178600 + DEMO_PENDING_FILL.lineTotalKopecks);
  assert.equal(vm.totalFinal, true);
  assert.equal(vm.isDemoData, true);
  assert.equal(vm.invoiceAvailable, true);
  assert.equal(vm.payment.code, 'awaiting');
  assert.ok(vm.current.action, 'в offer_ready есть действие покупателя');
  const tenth = vm.items[9];
  assert.equal(tenth.status, 'matched');
  assert.equal(tenth.supplierName, DEMO_PENDING_FILL.supplierName);
  assert.equal(tenth.unitPriceKopecks * tenth.quantity, tenth.lineTotalKopecks);
  // исходный объект заявки не мутирован
  assert.equal(order.items[9].status, 'pending');
  assert.equal(order.items[9].unitPriceKopecks, null);
});

test('состояние paid: 10 из 10, оплата paid, итог окончательный', () => {
  const vm = buildViewModel(order, 'paid');
  assert.equal(vm.state, 'paid');
  assert.equal(vm.stepIndex, 3);
  assert.equal(vm.processedCount, 10);
  assert.equal(vm.totalKopecks, 13178600 + DEMO_PENDING_FILL.lineTotalKopecks);
  assert.equal(vm.totalFinal, true);
  assert.equal(vm.payment.code, 'paid');
  assert.equal(vm.current.action, null);
  assert.ok(vm.steps.slice(0, 3).every((s) => s.status === 'done'));
  assert.equal(vm.steps[3].status, 'current');
});

test('неизвестное состояние не ломает модель', () => {
  const vm = buildViewModel(order, '"><img src=x onerror=alert(1)>');
  assert.equal(vm.state, 'matching');
  assert.equal(vm.totalKopecks, 13178600);
});

/* ---------- Шаг 3: тексты и форматы блоков страницы (red до реализации) ---------- */

test('форматы позиций: количество с единицей, цена/сумма с копейками, pending ≠ 0 ₽', () => {
  assert.equal(formatQuantity(8, 'шт.'), '8 шт.');
  assert.equal(formatQuantity(4, 'шт.'), '4 шт.');
  assert.equal(formatQuantity(null, 'шт.'), '—');
  assert.equal(formatQuantity(1, ''), '—');
  assert.equal(clean(formatPrice(203800)), '2 038,00 ₽');
  assert.equal(clean(formatPrice(1630400)), '16 304,00 ₽');
  assert.equal(formatPrice(null), '—');
  assert.equal(formatPrice(undefined), '—');
});

test('сводка подбора: «Подобрано 9 из 10 позиций»', () => {
  assert.equal(selectionSummary(9, 10), 'Подобрано 9 из 10 позиций');
  assert.equal(selectionSummary(0, 10), 'Подобрано 0 из 10 позиций');
  assert.equal(selectionSummary(10, 10), 'Подобрано 10 из 10 позиций');
  assert.equal(selectionSummary(0, 1), 'Подобрано 0 из 1 позиции');
});

test('итог: подпись, пояснение и подпись кнопки счёта по состояниям', () => {
  const matching = buildViewModel(order, 'matching');
  assert.equal(totalCaption(matching), 'Предварительный итог');
  assert.equal(
    totalNote(matching),
    'Предварительный итог по 9 оценённым позициям. Изменится после подбора оставшейся позиции.',
  );
  assert.equal(invoiceButtonLabel(matching), 'Скачать предварительный счёт (PDF)');

  const offer = buildViewModel(order, 'offer_ready');
  assert.equal(totalCaption(offer), 'Итог окончательный');
  assert.equal(totalNote(offer), 'Итог окончательный по 10 подобранным позициям.');
  assert.equal(invoiceButtonLabel(offer), 'Скачать счёт (PDF)');

  const paid = buildViewModel(order, 'paid');
  assert.equal(totalCaption(paid), 'Итог окончательный');
  assert.equal(invoiceButtonLabel(paid), 'Скачать счёт (PDF)');

  const received = buildViewModel(order, 'received');
  assert.equal(totalCaption(received), 'Итог не рассчитан');
  assert.match(totalNote(received), /^Подбор ещё не начат/);
});

test('pending-пояснение: в matching про итог и счёт, в received про начало подбора', () => {
  assert.equal(
    pendingItemNote('received'),
    'Подбор ещё не начат — предложение появится после подбора позиций.',
  );
  assert.equal(
    pendingItemNote('matching'),
    'Позиция не включена в итог и счёт. Менеджер подберёт товар и обновит предложение.',
  );
});

test('демо-позиция 10 помечена isDemo только в offer_ready/paid', () => {
  assert.equal(buildViewModel(order, 'received').items[9].isDemo, undefined);
  assert.equal(buildViewModel(order, 'matching').items[9].isDemo, undefined);
  assert.equal(buildViewModel(order, 'offer_ready').items[9].isDemo, true);
  assert.equal(buildViewModel(order, 'paid').items[9].isDemo, true);
  assert.equal(buildViewModel(order, 'offer_ready').items[0].isDemo, undefined);
});
