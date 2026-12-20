import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  PROCESS_CODES,
  PROCESS_STEPS,
  PAYMENT_STATES,
  DEFAULT_STATE,
  DEMO_STATES,
  DEMO_CODES,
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
  assert.equal(formatKopecks(null), '-');
  assert.equal(formatKopecks(13178600.5), '-');
});

test('resolveState: белый список демо-состояний, неизвестное → matching', () => {
  assert.deepEqual(DEMO_CODES, ['received', 'matching', 'clarification']);
  assert.equal(DEMO_STATES.length, 3);
  for (const { code, label } of DEMO_STATES) {
    assert.ok(label, `подпись ${code}`);
    assert.equal(resolveState(code), code);
  }
  // состояния вне данных учебной заявки в демо не показываем
  assert.equal(resolveState('offer_ready'), DEFAULT_STATE);
  assert.equal(resolveState('paid'), DEFAULT_STATE);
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
  // в шкале обработки действие покупателя предусмотрено на шаге offer_ready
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
  assert.equal(vm.invoiceAvailable, true);
  assert.equal(vm.invoice.url, 'invoice-demo.pdf');
  assert.equal(vm.invoice.note, order.invoice.note);
  assert.equal(vm.payment.code, 'unpaid');
  assert.equal(vm.current.action, null);
  assert.equal(vm.items[9].status, 'pending');
  assert.equal(vm.steps[0].status, 'done');
  assert.equal(vm.steps[1].status, 'current');
  assert.equal(vm.steps[2].status, 'todo');
});

test('состояние clarification: те же данные ТЗ (9 из 10, 131 786 ₽), требуется действие покупателя', () => {
  const vm = buildViewModel(order, 'clarification');
  assert.equal(vm.state, 'clarification');
  assert.equal(vm.stepIndex, 1);
  assert.equal(vm.processedCount, 9);
  assert.equal(vm.totalCount, 10);
  assert.equal(vm.totalKopecks, 13178600);
  assert.equal(vm.invoiceAvailable, true);
  assert.equal(vm.payment.code, 'unpaid');
  assert.equal(vm.current.title, 'Нужно ваше подтверждение');
  assert.match(vm.current.action, /позиции 10/);
  assert.equal(vm.items[9].status, 'pending');
  assert.equal(vm.items[9].unitPriceKopecks, null);
  assert.equal(vm.items[9].lineTotalKopecks, null);
  assert.equal(vm.steps[0].status, 'done');
  assert.equal(vm.steps[1].status, 'current');
  assert.equal(vm.steps[2].status, 'todo');
  // исходный объект заявки не мутирован
  assert.equal(order.items[9].status, 'pending');
  assert.equal(order.items[9].unitPriceKopecks, null);
});

test('во всех демо-состояниях нет выдуманных сумм и демо-позиций', () => {
  for (const { code } of DEMO_STATES) {
    const vm = buildViewModel(order, code);
    assert.ok(
      vm.totalKopecks === 0 || vm.totalKopecks === order.totalKopecks,
      `${code}: итог ${vm.totalKopecks} не из order.json`,
    );
    assert.equal(vm.items.length, 10, `${code}: 10 позиций`);
    const pending = vm.items.filter((i) => i.status === 'pending');
    assert.equal(pending.length, code === 'received' ? 10 : 1, `${code}: pending`);
    for (const item of vm.items) {
      assert.equal(item.isDemo, undefined, `${code}: позиция ${item.id} помечена isDemo`);
      if (item.status === 'pending') {
        assert.equal(item.unitPriceKopecks, null, `${code}: pending без цены`);
        assert.equal(item.lineTotalKopecks, null, `${code}: pending без суммы`);
      }
    }
  }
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
  assert.equal(formatQuantity(null, 'шт.'), '-');
  assert.equal(formatQuantity(1, ''), '-');
  assert.equal(clean(formatPrice(203800)), '2 038,00 ₽');
  assert.equal(clean(formatPrice(1630400)), '16 304,00 ₽');
  assert.equal(formatPrice(null), '-');
  assert.equal(formatPrice(undefined), '-');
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

  const clarification = buildViewModel(order, 'clarification');
  assert.equal(totalCaption(clarification), 'Предварительный итог');
  assert.equal(
    totalNote(clarification),
    'Предварительный итог по 9 оценённым позициям. Изменится после подбора оставшейся позиции.',
  );
  assert.equal(invoiceButtonLabel(clarification), 'Скачать предварительный счёт (PDF)');

  const received = buildViewModel(order, 'received');
  assert.equal(totalCaption(received), 'Итог не рассчитан');
  assert.match(totalNote(received), /^Подбор ещё не начат/);
});

test('pending-пояснение: matching про итог и счёт, clarification про подтверждение, received про начало', () => {
  assert.equal(
    pendingItemNote('received'),
    'Подбор ещё не начат - предложение появится после подбора позиций.',
  );
  assert.equal(
    pendingItemNote('matching'),
    'Позиция не включена в итог и счёт. Менеджер подберёт товар и обновит предложение - итоговая сумма изменится после подбора этой позиции.',
  );
  assert.equal(
    pendingItemNote('clarification'),
    'Позиция не включена в итог и счёт. Нужно ваше подтверждение: можно ли подобрать аналог. После подбора итоговая сумма изменится.',
  );
});
