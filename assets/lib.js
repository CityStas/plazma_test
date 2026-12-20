// PLASMA - чистая логика (без DOM): деньги, статусы, демо-состояния.
// Импортируется и в браузере (assets/app.js), и в тестах (tests/*.test.mjs).

export const DEFAULT_STATE = 'matching';

/** Шкала обработки заявки (глазами покупателя) - полный жизненный цикл. */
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

/**
 * Демо-состояния переключателя. Только те, что не выходят за данные учебной заявки
 * (9 из 10 подобраны, итог 131 786 ₽): offer_ready/paid в демо не показываем,
 * чтобы не выдумывать цену 10-й позиции и не спорить с учебным PDF.
 */
export const DEMO_STATES = [
  { code: 'received', label: 'Получена' },
  { code: 'matching', label: 'Подбор' },
  { code: 'clarification', label: 'Нужно действие' },
];

export const DEMO_CODES = DEMO_STATES.map((s) => s.code);

/** Отдельная шкала оплаты - не смешивается с обработкой заявки. */
export const PAYMENT_STATES = {
  unpaid: {
    code: 'unpaid',
    title: 'Не оплачено',
    note: 'Счёт предварительный - оплата не требуется, пока подбор не завершён.',
  },
  awaiting: {
    code: 'awaiting',
    title: 'Ожидает оплаты',
    note: 'Счёт готов - проверьте позиции и оплатите.',
  },
  paid: {
    code: 'paid',
    title: 'Оплачено',
    note: 'Оплата получена, заказ передан на отгрузку.',
  },
};

/** ?state= - только из белого списка демо-состояний, иначе дефолт. */
export function resolveState(raw) {
  return DEMO_CODES.includes(raw) ? raw : DEFAULT_STATE;
}

/** Копейки (int) → строка в рублях. Никаких float в расчётах. */
export function formatKopecks(kopecks, { exact = false } = {}) {
  if (!Number.isInteger(kopecks)) return '-';
  const hasFraction = Math.abs(kopecks) % 100 !== 0;
  const digits = exact || hasFraction ? 2 : 0;
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(kopecks / 100);
}

/** Количество с единицей измерения: «8 шт.», для некорректных данных - «-». */
export function formatQuantity(quantity, unit) {
  if (!Number.isInteger(quantity) || !unit) return '-';
  return `${quantity} ${unit}`;
}

/** Цена/сумма позиции: всегда с копейками; null (pending) - «-», а не «0 ₽». */
export function formatPrice(kopecks) {
  return Number.isInteger(kopecks) ? formatKopecks(kopecks, { exact: true }) : '-';
}

/** Сводка подбора: «Подобрано 9 из 10 позиций». */
export function selectionSummary(processedCount, totalCount) {
  const noun = totalCount % 10 === 1 && totalCount % 100 !== 11 ? 'позиции' : 'позиций';
  return `Подобрано ${processedCount} из ${totalCount} ${noun}`;
}

/** Подпись итога: предварительный / не рассчитан. */
export function totalCaption(vm) {
  if (vm.state === 'received') return 'Итог не рассчитан';
  return 'Предварительный итог';
}

/** Пояснение к итогу: почему он предварительный. */
export function totalNote(vm) {
  if (vm.state === 'received') return 'Подбор ещё не начат - итог появится после подбора позиций.';
  return `Предварительный итог по ${vm.processedCount} оценённым позициям. Изменится после подбора оставшейся позиции.`;
}

/** Подпись кнопки счёта: счёт всегда предварительный (подбор не завершён). */
export function invoiceButtonLabel() {
  return 'Скачать предварительный счёт (PDF)';
}

/** Пояснение для позиции без предложения поставщика. */
export function pendingItemNote(state) {
  if (state === 'received') {
    return 'Подбор ещё не начат - предложение появится после подбора позиций.';
  }
  if (state === 'clarification') {
    return 'Позиция не включена в итог и счёт. Нужно ваше подтверждение: можно ли подобрать аналог. После подбора итоговая сумма изменится.';
  }
  return 'Позиция не включена в итог и счёт. Менеджер подберёт товар и обновит предложение - итоговая сумма изменится после подбора этой позиции.';
}

/** Проверка формы данных заявки (граница доверия - статический JSON). */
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
  const stepIndex = state === 'received' ? 0 : 1;

  let items;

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
  } else {
    // matching / clarification: данные учебной заявки как есть (9 из 10, pending не в итоге).
    items = order.items;
  }

  const totals = computeTotals(items);

  let current = PROCESS_STEPS[stepIndex];
  if (state === 'clarification') {
    const pending = items.find((item) => item.status === 'pending');
    const pendingId = pending ? pending.id : null;
    current = {
      code: 'clarification',
      title: 'Нужно ваше подтверждение',
      summary: `Подбираем товары: ${totals.processedCount} из ${totals.totalCount} позиций подобраны, по одной позиции нужно ваше подтверждение.`,
      next: 'После вашего подтверждения подберём аналог и пришлём готовое предложение и счёт.',
      action: pendingId
        ? `Подтвердите, пожалуйста, что по позиции ${pendingId} можно подобрать аналог.`
        : 'Проверьте позиции заявки и подтвердите подбор аналога.',
    };
  }

  const payment =
    state === 'received'
      ? { ...PAYMENT_STATES.unpaid, note: 'Счёт ещё не сформирован - оплата не требуется.' }
      : PAYMENT_STATES[order.paymentStatus] || PAYMENT_STATES.unpaid;

  return {
    state,
    stepIndex,
    steps: PROCESS_STEPS.map((step, index) => ({
      ...step,
      status: index < stepIndex ? 'done' : index === stepIndex ? 'current' : 'todo',
    })),
    current,
    payment,
    items,
    ...totals,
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
