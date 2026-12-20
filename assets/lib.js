// PLASMA — чистая логика (без DOM): деньги, статусы, демо-состояния.
// Импортируется и в браузере (assets/app.js), и в тестах (tests/*.test.mjs).

export const DEFAULT_STATE = 'matching';

/** Шкала обработки заявки (глазами покупателя). */
export const PROCESS_STEPS = [
  {
    code: 'received',
    title: 'Заявка получена',
    summary: 'Заявка поступила в обработку. Подбор товаров ещё не начат.',
    next: 'Начнём подбирать товары у поставщиков и сформируем предложение.',
    action: null,
  },
  {
    code: 'matching',
    title: 'Подбираем товары',
    summary: 'Подбираем товары поставщиков: часть позиций уже подобрана, остальные в работе.',
    next: 'Подберём оставшиеся позиции, затем пришлём готовое предложение и счёт.',
    action: null,
  },
  {
    code: 'offer_ready',
    title: 'Предложение готово',
    summary: 'Все позиции подобраны, предложение и счёт сформированы.',
    next: 'После оплаты передадим заказ на отгрузку.',
    action: 'Проверьте позиции и оплатите счёт.',
  },
  {
    code: 'paid',
    title: 'Оплачено, готовим к отгрузке',
    summary: 'Оплата получена. Заказ собирается и будет отгружен в сроки, указанные в позициях.',
    next: 'Отгрузим заказ и сообщим номер отправления.',
    action: null,
  },
];

export const PROCESS_CODES = PROCESS_STEPS.map((s) => s.code);

/** Отдельная шкала оплаты — не смешивается с обработкой заявки. */
export const PAYMENT_STATES = {
  unpaid: {
    code: 'unpaid',
    title: 'Не оплачено',
    note: 'Счёт предварительный — оплата не требуется, пока подбор не завершён.',
  },
  awaiting: {
    code: 'awaiting',
    title: 'Ожидает оплаты',
    note: 'Счёт готов — проверьте позиции и оплатите.',
  },
  paid: {
    code: 'paid',
    title: 'Оплачено',
    note: 'Оплата получена, заказ передан на отгрузку.',
  },
};

/** Демо-данные для 10-й позиции в состояниях offer_ready/paid (явно помечаются в UI). */
export const DEMO_PENDING_FILL = {
  supplierName: 'Тройник ПВХ для наружной канализации DN160/110, 45°',
  supplierSku: 'DEMO-010',
  unitPriceKopecks: 124000,
  lineTotalKopecks: 496000,
  shippingEta: '2-3 рабочих дня после оплаты',
};

/** ?state= — только из белого списка, иначе дефолт. */
export function resolveState(raw) {
  return PROCESS_CODES.includes(raw) ? raw : DEFAULT_STATE;
}

/** Копейки (int) → строка в рублях. Никаких float в расчётах. */
export function formatKopecks(kopecks, { exact = false } = {}) {
  if (!Number.isInteger(kopecks)) return '—';
  const hasFraction = Math.abs(kopecks) % 100 !== 0;
  const digits = exact || hasFraction ? 2 : 0;
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(kopecks / 100);
}

/** Количество с единицей измерения: «8 шт.», для некорректных данных — «—». */
export function formatQuantity(quantity, unit) {
  if (!Number.isInteger(quantity) || !unit) return '—';
  return `${quantity} ${unit}`;
}

/** Цена/сумма позиции: всегда с копейками; null (pending) — «—», а не «0 ₽». */
export function formatPrice(kopecks) {
  return Number.isInteger(kopecks) ? formatKopecks(kopecks, { exact: true }) : '—';
}

/** Сводка подбора: «Подобрано 9 из 10 позиций». */
export function selectionSummary(processedCount, totalCount) {
  const noun = totalCount % 10 === 1 && totalCount % 100 !== 11 ? 'позиции' : 'позиций';
  return `Подобрано ${processedCount} из ${totalCount} ${noun}`;
}

/** Подпись итога: предварительный / окончательный / не рассчитан. */
export function totalCaption(vm) {
  if (vm.state === 'received') return 'Итог не рассчитан';
  return vm.totalFinal ? 'Итог окончательный' : 'Предварительный итог';
}

/** Пояснение к итогу: почему он предварительный или окончательный. */
export function totalNote(vm) {
  if (vm.state === 'received') return 'Подбор ещё не начат — итог появится после подбора позиций.';
  if (vm.totalFinal) return `Итог окончательный по ${vm.totalCount} подобранным позициям.`;
  return `Предварительный итог по ${vm.processedCount} оценённым позициям. Изменится после подбора оставшейся позиции.`;
}

/** Подпись кнопки счёта: в matching счёт предварительный. */
export function invoiceButtonLabel(vm) {
  return vm.totalFinal ? 'Скачать счёт (PDF)' : 'Скачать предварительный счёт (PDF)';
}

/** Пояснение для позиции без предложения поставщика. */
export function pendingItemNote(state) {
  if (state === 'received') {
    return 'Подбор ещё не начат — предложение появится после подбора позиций.';
  }
  return 'Позиция не включена в итог и счёт. Менеджер подберёт товар и обновит предложение.';
}

/** Проверка формы данных заявки (граница доверия — статический JSON). */
export function validateOrder(order) {
  if (!order || typeof order !== 'object') throw new Error('Некорректный формат заявки');
  if (!Array.isArray(order.items)) throw new Error('В заявке нет списка позиций');
  if (!Number.isInteger(order.totalKopecks)) throw new Error('Некорректный итог заявки');
  return order;
}

/** Итог считается только по оценённым (matched) позициям; pending не равен нулю. */
export function computeTotals(items) {
  const totalCount = items.length;
  let processedCount = 0;
  let totalKopecks = 0;
  for (const item of items) {
    if (item.status === 'matched' && Number.isInteger(item.lineTotalKopecks)) {
      processedCount += 1;
      totalKopecks += item.lineTotalKopecks;
    }
  }
  return {
    totalCount,
    processedCount,
    totalKopecks,
    allMatched: totalCount > 0 && processedCount === totalCount,
  };
}

/** Модель экрана для выбранного демо-состояния. */
export function buildViewModel(order, rawState) {
  const state = resolveState(rawState);
  const stepIndex = PROCESS_CODES.indexOf(state);
  const current = PROCESS_STEPS[stepIndex];

  let items;
  let isDemoData = false;

  if (state === 'received') {
    // Подбор ещё не начат: показываем только исходные позиции заявки.
    items = order.items.map((item) => ({
      id: item.id,
      clientName: item.clientName,
      quantity: item.quantity,
      unit: item.unit,
      supplierName: null,
      supplierSku: null,
      unitPriceKopecks: null,
      lineTotalKopecks: null,
      shippingEta: null,
      status: 'pending',
    }));
  } else if (state === 'matching') {
    items = order.items;
  } else {
    // offer_ready / paid: все позиции подобраны, 10-я — демо-данные (isDemo для пометки в UI).
    items = order.items.map((item) =>
      item.status === 'pending'
        ? { ...item, ...DEMO_PENDING_FILL, status: 'matched', isDemo: true }
        : item,
    );
    isDemoData = true;
  }

  const totals = computeTotals(items);
  const totalFinal = state === 'offer_ready' || state === 'paid';

  const paymentCode = state === 'offer_ready' ? 'awaiting' : state === 'paid' ? 'paid' : 'unpaid';

  return {
    state,
    stepIndex,
    steps: PROCESS_STEPS.map((step, index) => ({
      ...step,
      status: index < stepIndex ? 'done' : index === stepIndex ? 'current' : 'todo',
    })),
    current,
    payment: PAYMENT_STATES[paymentCode],
    items,
    ...totals,
    totalFinal,
    isDemoData,
    invoiceAvailable: state !== 'received',
    invoice: {
      number: order.invoice.number,
      filename: order.invoice.filename,
      url: 'invoice-demo.pdf',
      isTraining: order.invoice.isTraining,
      note: order.invoice.note,
    },
    number: order.number,
    payer: order.payer,
    currency: order.currency,
  };
}
