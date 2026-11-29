import type { Language } from "../types";

export function circuitCopy(language: Language) {
  return language === "ru" ? {
    title: "Редактор схем", description: "Соберите электрическую схему на рабочем поле.",
    select: "Выбрать", rotate: "Повернуть", remove: "Удалить", zoomIn: "Увеличить",
    zoomOut: "Уменьшить", board: "Рабочее поле схемы", tools: "Компоненты и инструменты",
    terminal: "Вывод", showPoints: "Показать точки", cancelPoints: "Отменить соединение",
    sameNetPoint: "Точки принадлежат одному электрическому узлу. Выберите другой узел.",
    chooseTerminalPoint: "Для последовательной вставки выберите конкретный вывод элемента.",
    freeTerminalPoint: "Вывод свободен. Выберите второй конец соединения.",
    selectPointHandle: "Для соединения выберите две точки на схеме.",
    calculate: "Рассчитать эту схему", lineDemo: "Пример длинной линии",
    parameterLabels: { inductanceHenryM: "L′, H/m", capacitanceFaradM: "C′, F/m", conductanceSiemensM: "G′, S/m",
      initialVoltageLeftV: "U(0, 0⁻), V", initialVoltageRightV: "U(l, 0⁻), V",
      initialCurrentLeftA: "I(0, 0⁻), A", initialCurrentRightA: "I(l, 0⁻), A", contactOhm: "Rₛ, Ω", initial: "U₀ / I₀", saturationA: "Iₛ, A", ideality: "n", changeAtS: "tᵣ, s", nextOhm: "R₂, Ω", currentA: "I, A", resistanceOhm: "R, Ω", resistanceOhmM: "R′, Ω/m", onS: "tₒₙ, s", offS: "tₒff, s", atS: "tₛ, s", ohm: "Сопротивление, Ω", farad: "Ёмкость, F", henry: "Индуктивность, H", voltageV: "Напряжение, V", lengthM: "Длина, m", impedanceOhm: "Волновое сопротивление, Ω", velocityMS: "Скорость волны, m/s" },
    save: "Сохранить в браузере", exportFile: "Экспорт JSON", importFile: "Импорт JSON",
    fileError: "Не удалось прочитать или сохранить схему.", saved: "Схема сохранена в браузере.",
    parameter: "Номинал",
    invalidParameter: (id: string, parameter: string, value?: number) => value === undefined
      ? `${id} · ${parameter}. Введите допустимое конечное число.`
      : `${id} · ${parameter}. Значение ${value} вне допустимого диапазона. Сохранено прежнее значение.`,
    pin: "Зафиксировать положение", optimize: "Оптимизировать провода", arrange: "Оптимизировать схему", undo: "Отменить", redo: "Повторить", clear: "Очистить поле", confirm: "Удалить все компоненты и провода?",
    wire: "Провод", junction: "Узел", selectStart: "Выберите первый вывод или узел.", selectEnd: "Выберите второй вывод или узел.",
    routeError: "Не удалось провести провод. Выберите другие выводы или освободите место.",
    blank: "Выберите компонент и укажите место на поле.", collision: "Элементы пересекаются. Выберите другое место.",
    reversed: "Обратная полярность", closes: "Замкнуть при коммутации", closed: "Ключ замкнут", snap: "Привязка к сетке", grid: "Шаг сетки", showGrid: "Показать сетку", demo: "Пример RLC", zigzag: "Зигзаг резистора",
    kinds: { port: "Измерительный порт", "power-source": "Питающий источник", "power-line": "Линия", "power-transformer": "Трансформатор", "power-load": "Нагрузка", bridge: "Перемычка", open: "Обрыв", current: "Источник тока", switch: "Ключ", line: "Длинная линия", r: "Резистор", l: "Катушка", c: "Конденсатор", voltage: "Источник напряжения", diode: "Диод" },
  } : {
    title: "Редактор схем", description: "Зберіть електричну схему на робочому полі.",
    select: "Вибрати", rotate: "Повернути", remove: "Видалити", zoomIn: "Збільшити",
    zoomOut: "Зменшити", board: "Робоче поле схеми", tools: "Компоненти й інструменти",
    terminal: "Вивід", showPoints: "Показати точки", cancelPoints: "Скасувати з’єднання",
    sameNetPoint: "Точки належать одному електричному вузлу. Виберіть інший вузол.",
    chooseTerminalPoint: "Для послідовного вставлення виберіть конкретний вивід елемента.",
    freeTerminalPoint: "Вивід вільний. Виберіть другий кінець з’єднання.",
    selectPointHandle: "Для з’єднання виберіть дві точки на схемі.",
    calculate: "Розрахувати цю схему", lineDemo: "Приклад довгої лінії",
    parameterLabels: { inductanceHenryM: "L′, H/m", capacitanceFaradM: "C′, F/m", conductanceSiemensM: "G′, S/m",
      initialVoltageLeftV: "U(0, 0⁻), V", initialVoltageRightV: "U(l, 0⁻), V",
      initialCurrentLeftA: "I(0, 0⁻), A", initialCurrentRightA: "I(l, 0⁻), A", contactOhm: "Rₛ, Ω", initial: "U₀ / I₀", saturationA: "Iₛ, A", ideality: "n", changeAtS: "tᵣ, s", nextOhm: "R₂, Ω", currentA: "I, A", resistanceOhm: "R, Ω", resistanceOhmM: "R′, Ω/m", onS: "tₒₙ, s", offS: "tₒff, s", atS: "tₛ, s", ohm: "Опір, Ω", farad: "Ємність, F", henry: "Індуктивність, H", voltageV: "Напруга, V", lengthM: "Довжина, m", impedanceOhm: "Хвильовий опір, Ω", velocityMS: "Швидкість хвилі, m/s" },
    save: "Зберегти в браузері", exportFile: "Експорт JSON", importFile: "Імпорт JSON",
    fileError: "Не вдалося прочитати або зберегти схему.", saved: "Схему збережено в браузері.",
    parameter: "Номінал",
    invalidParameter: (id: string, parameter: string, value?: number) => value === undefined
      ? `${id} · ${parameter}. Введіть допустиме скінченне число.`
      : `${id} · ${parameter}. Значення ${value} поза допустимим діапазоном. Збережено попереднє значення.`,
    pin: "Зафіксувати положення", optimize: "Оптимізувати проводи", arrange: "Оптимізувати схему", undo: "Скасувати", redo: "Повторити", clear: "Очистити поле", confirm: "Видалити всі компоненти й проводи?",
    wire: "Провід", junction: "Вузол", selectStart: "Виберіть перший вивід або вузол.", selectEnd: "Виберіть другий вивід або вузол.",
    routeError: "Не вдалося прокласти провід. Виберіть інші виводи або звільніть місце.",
    blank: "Виберіть компонент і вкажіть місце на полі.", collision: "Елементи перетинаються. Виберіть інше місце.",
    reversed: "Зворотна полярність", closes: "Замкнути при комутації", closed: "Ключ замкнений", snap: "Прив’язка до сітки", grid: "Крок сітки", showGrid: "Показати сітку", demo: "Приклад RLC", zigzag: "Зигзаг резистора",
    kinds: { port: "Вимірювальний порт", "power-source": "Джерело живлення", "power-line": "Лінія", "power-transformer": "Трансформатор", "power-load": "Навантаження", bridge: "Перемичка", open: "Розрив", current: "Джерело струму", switch: "Ключ", line: "Довга лінія", r: "Резистор", l: "Котушка", c: "Конденсатор", voltage: "Джерело напруги", diode: "Діод" },
  };
}
