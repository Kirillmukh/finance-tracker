// Utils module - utility functions
export const RATES = new Map(
  Object.entries({
    waste: ["Плохая", "#f43f5e"],
    ok: ["Ок", "#f97316"],
    good: ["Осознанная", "#22c55e"],
  })
);

export function countMapInc(map, object) {
  if (!map.has(object)) {
    map.set(object, 1);
    return;
  }
  map.set(object, map.get(object) + 1);
}

export function countMapDec(map, object) {
  if (map.get(object) === 1) {
    map.delete(object);
    return;
  }
  map.set(object, map.get(object) - 1);
}

export function formatDate(date, day = false) {
  let dd = date.getDate();
  if (dd < 10) dd = "0" + dd;
  let mm = date.getMonth() + 1;
  if (mm < 10) mm = "0" + mm;
  if (day) {
    const hours = String(date.getHours()).padStart(2, "0");
    const minutes = String(date.getMinutes()).padStart(2, "0");
    return `${dd}.${mm} ${hours}:${minutes}`;
  }
  const yy = date.getFullYear();
  return yy + "." + mm + "." + dd;
}

export function getDateRange(period = "day", date = new Date(), customStart = null, customEnd = null) {
  const result = { start: new Date(date), end: new Date(date) };

  switch (period) {
    case "day":
      result.start.setHours(0, 0, 0, 0);
      result.end.setHours(23, 59, 59, 999);
      break;

    case "week":
      const day = date.getDay();
      const diffToMonday = day === 0 ? -6 : 1 - day;
      result.start.setDate(date.getDate() + diffToMonday);
      result.start.setHours(0, 0, 0, 0);
      result.end = new Date(result.start);
      result.end.setDate(result.start.getDate() + 6);
      result.end.setHours(23, 59, 59, 999);
      break;

    case "month":
      result.start = new Date(date.getFullYear(), date.getMonth(), 1);
      result.end = new Date(date.getFullYear(), date.getMonth() + 1, 0);
      result.end.setHours(23, 59, 59, 999);
      break;

    case "year":
      result.start = new Date(date.getFullYear(), 0, 1);
      result.end = new Date(date.getFullYear(), 11, 31);
      result.end.setHours(23, 59, 59, 999);
      break;

    case "custom":
      if (customStart && customEnd) {
        result.start = new Date(getTransactionTimestamp(customStart, "00:00"));
        result.end = new Date(getTransactionTimestamp(customEnd, "00:00"));
        result.end.setHours(23, 59, 59, 999);
      }
      break;
  }
  return result;
}

export function shiftPeriod(period, { start, end }, direction) {
  // The day just outside the range always belongs to the adjacent calendar period.
  if (period !== "custom") {
    const adjacent = new Date(direction < 0 ? start : end);
    adjacent.setDate(adjacent.getDate() + direction);
    return getDateRange(period, adjacent);
  }

  // Count calendar days independently of daylight saving transitions.
  const dayNumber = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
  const days = (dayNumber(end) - dayNumber(start) + 1) * direction;
  const nextStart = new Date(start);
  const nextEnd = new Date(end);
  nextStart.setDate(start.getDate() + days);
  nextEnd.setDate(end.getDate() + days);
  nextStart.setHours(0, 0, 0, 0);
  return { start: nextStart, end: nextEnd };
}

export function formatPeriod(period, { start, end }) {
  if (period === "year") return String(start.getFullYear());
  if (period === "month") {
    const month = start.toLocaleDateString("ru-RU", { month: "long" });
    return `${capitalize(month)} ${start.getFullYear()}`;
  }
  const dates = new Intl.DateTimeFormat("ru-RU", {
    day: "numeric", month: period === "day" ? "long" : "short", year: "numeric",
  });
  return dates.formatRange(start, end);
}

export function toDateInputValue(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function toTimeInputValue(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function shiftDateInputValue(value, days, today = new Date()) {
  let base;
  if (value) {
    // new Date("YYYY-MM-DD") парсится как UTC-полночь и может сдвинуть день,
    // поэтому собираем локальную дату из компонентов
    const [y, m, d] = value.split("-").map(Number);
    base = new Date(y, m - 1, d);
  } else {
    base = new Date(today);
  }
  base.setDate(base.getDate() + days);
  return toDateInputValue(base);
}

export function shiftTimeInputValue(value, hours, now = new Date()) {
  let h, min;
  if (value) {
    [h, min] = value.split(":").map(Number);
  } else {
    h = now.getHours();
    min = now.getMinutes();
  }
  // Часы циклически в пределах суток: дата остаётся нетронутой
  h = (((h + hours) % 24) + 24) % 24;
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(min)}`;
}

export function getTransactionTimestamp(dateValue, timeValue, now = new Date()) {
  if (!dateValue && !timeValue) return now.getTime();
  const result = new Date(now);
  if (dateValue) {
    const [y, m, d] = dateValue.split("-").map(Number);
    result.setFullYear(y, m - 1, d);
  }
  if (timeValue) {
    const [h, min] = timeValue.split(":").map(Number);
    result.setHours(h, min, 0, 0);
  }
  return result.getTime();
}

export function groupTransactions(transactions, target) {
  const result = {};
  transactions.forEach((t) => {
    if (Array.isArray(t[target])) {
      t[target].forEach((tag) => {
        if (!result[tag]) {
          result[tag] = 0;
        }
        result[tag] += t.amount;
      });
    } else {
      if (!result[t[target]]) {
        result[t[target]] = 0;
      }
      result[t[target]] += t.amount;
    }
  });
  return result;
}

export function capitalize(str) {
  if (!str) return "";
  return str[0].toUpperCase() + str.slice(1).toLowerCase();
}

export function unionStart(inputText, src) {
  if (inputText.length >= src.length || inputText.length == 0) {
    return -1;
  }
  let i = 0;
  while (i < inputText.length && i < src.length) {
    if (inputText[i] !== src[i]) {
      return -1;
    }
    i++;
  }
  return i;
}
