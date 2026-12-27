import { describe, it, expect } from 'vitest'
import {
  RATES,
  countMapInc,
  countMapDec,
  formatDate,
  getDateRange,
  shiftPeriod,
  groupTransactions,
  capitalize,
  unionStart,
  toDateInputValue,
  toTimeInputValue,
  shiftDateInputValue,
  shiftTimeInputValue,
  getTransactionTimestamp,
} from '../js/utils.js'

describe('RATES', () => {
  it('содержит ключи waste, ok, good', () => {
    expect(RATES.has('waste')).toBe(true)
    expect(RATES.has('ok')).toBe(true)
    expect(RATES.has('good')).toBe(true)
  })

  it('каждый тип имеет метку и цвет', () => {
    RATES.forEach((value) => {
      expect(Array.isArray(value)).toBe(true)
      expect(value).toHaveLength(2)
      expect(typeof value[0]).toBe('string') // метка
      expect(typeof value[1]).toBe('string') // цвет
    })
  })

  it('метки начинаются с заглавной буквы', () => {
    expect(RATES.get('waste')[0]).toBe('Плохая')
    expect(RATES.get('ok')[0]).toBe('Ок')
    expect(RATES.get('good')[0]).toBe('Осознанная')
  })
})

describe('countMapInc', () => {
  it('создаёт новую запись со счётчиком 1', () => {
    const map = new Map()
    countMapInc(map, 'food')
    expect(map.get('food')).toBe(1)
  })

  it('увеличивает существующий счётчик', () => {
    const map = new Map([['food', 3]])
    countMapInc(map, 'food')
    expect(map.get('food')).toBe(4)
  })

  it('не затрагивает другие ключи', () => {
    const map = new Map([['food', 1], ['transport', 5]])
    countMapInc(map, 'food')
    expect(map.get('transport')).toBe(5)
  })
})

describe('countMapDec', () => {
  it('уменьшает счётчик больше 1', () => {
    const map = new Map([['food', 3]])
    countMapDec(map, 'food')
    expect(map.get('food')).toBe(2)
  })

  it('удаляет ключ когда счётчик равен 1', () => {
    const map = new Map([['food', 1]])
    countMapDec(map, 'food')
    expect(map.has('food')).toBe(false)
  })

  it('не падает при отсутствующем ключе', () => {
    const map = new Map()
    expect(() => countMapDec(map, 'missing')).not.toThrow()
  })
})

describe('formatDate', () => {
  it('возвращает ГГГГ.ММ.ДД без флага day', () => {
    const date = new Date(2024, 0, 5) // 5 янв 2024
    expect(formatDate(date)).toBe('2024.01.05')
  })

  it('возвращает ДД.ММ ЧЧ:ММ с флагом day=true', () => {
    const date = new Date(2024, 2, 15, 9, 3) // 15 мар 2024, 09:03
    expect(formatDate(date, true)).toBe('15.03 09:03')
  })

  it('добавляет ведущий ноль к дням и месяцам', () => {
    const date = new Date(2024, 0, 1) // 1 янв 2024
    expect(formatDate(date)).toBe('2024.01.01')
  })

  it('добавляет ведущий ноль к часам и минутам', () => {
    const date = new Date(2024, 0, 1, 5, 7) // 05:07
    expect(formatDate(date, true)).toBe('01.01 05:07')
  })

  it('корректно форматирует двузначные значения', () => {
    const date = new Date(2024, 11, 31, 23, 59) // 31 дек 2024, 23:59
    expect(formatDate(date)).toBe('2024.12.31')
    expect(formatDate(date, true)).toBe('31.12 23:59')
  })
})

describe('getDateRange', () => {
  it('day: начало и конец текущего дня', () => {
    const now = new Date(2024, 3, 10, 15, 30, 0)
    const { start, end } = getDateRange('day', now)
    expect(start.getHours()).toBe(0)
    expect(start.getMinutes()).toBe(0)
    expect(start.getSeconds()).toBe(0)
    expect(end.getHours()).toBe(23)
    expect(end.getMinutes()).toBe(59)
    expect(end.getSeconds()).toBe(59)
    expect(end.getMilliseconds()).toBe(999)
    expect(start.getDate()).toBe(10)
    expect(end.getDate()).toBe(10)
  })

  it('week: от понедельника до воскресенья', () => {
    const wednesday = new Date(2024, 3, 10) // среда
    const { start, end } = getDateRange('week', wednesday)
    expect(start.getDay()).toBe(1) // понедельник
    expect(end.getDay()).toBe(0) // воскресенье
    expect(end.getTime() - start.getTime()).toBeGreaterThanOrEqual(6 * 24 * 60 * 60 * 1000)
  })

  it('week: воскресенье переходит на прошлый понедельник', () => {
    const sunday = new Date(2024, 3, 7) // воскресенье
    const { start } = getDateRange('week', sunday)
    expect(start.getDay()).toBe(1)
  })

  it('month: с первого по последний день месяца', () => {
    const date = new Date(2024, 1, 15) // февраль 2024
    const { start, end } = getDateRange('month', date)
    expect(start.getDate()).toBe(1)
    expect(start.getMonth()).toBe(1)
    expect(end.getMonth()).toBe(1)
    expect(end.getDate()).toBe(29) // 2024 — високосный год
    expect(end.getHours()).toBe(23)
  })

  it('year: с 1 января по 31 декабря', () => {
    const date = new Date(2024, 5, 15)
    const { start, end } = getDateRange('year', date)
    expect(start.getMonth()).toBe(0)
    expect(start.getDate()).toBe(1)
    expect(end.getMonth()).toBe(11)
    expect(end.getDate()).toBe(31)
    expect(end.getHours()).toBe(23)
  })

  it('custom: парсит произвольные начало и конец', () => {
    const { start, end } = getDateRange('custom', new Date(), '2024-03-01', '2024-03-31')
    expect(start.getFullYear()).toBe(2024)
    expect(start.getMonth()).toBe(2)
    expect(start.getDate()).toBe(1)
    expect(end.getFullYear()).toBe(2024)
    expect(end.getMonth()).toBe(2)
    expect(end.getDate()).toBe(31)
    expect(end.getHours()).toBe(23)
  })

  it('custom без параметров не меняет start и end', () => {
    const now = new Date(2024, 3, 10)
    const { start, end } = getDateRange('custom', now)
    expect(start.getTime()).toBe(now.getTime())
    expect(end.getTime()).toBe(now.getTime())
  })
})

describe('shiftPeriod', () => {
  it.each([
    ['day', new Date(2024, 2, 1), '2024-02-29', '2024-02-29'],
    ['week', new Date(2025, 0, 12), '2024-12-30', '2025-01-05'],
    ['month', new Date(2024, 2, 31), '2024-02-01', '2024-02-29'],
    ['year', new Date(2025, 0, 1), '2024-01-01', '2024-12-31'],
  ])('%s: предыдущий период и обратный переход', (limit, date, start, end) => {
    const current = getDateRange(limit, date)
    const previous = shiftPeriod(limit, current, -1)
    expect(toDateInputValue(previous.start)).toBe(start)
    expect(toDateInputValue(previous.end)).toBe(end)
    expect(+previous.end + 1).toBe(+current.start)
    expect(shiftPeriod(limit, previous, 1)).toEqual(getDateRange(limit, date))
  })

  it('сдвигает произвольный период на целые календарные дни при смене времени', () => {
    const current = getDateRange('custom', new Date(), '2024-03-09', '2024-03-11')
    const next = shiftPeriod('custom', current, 1)
    expect(next.start).toEqual(new Date(2024, 2, 12))
    expect(next.end).toEqual(new Date(2024, 2, 14, 23, 59, 59, 999))
    expect(shiftPeriod('custom', next, -1)).toEqual(current)
  })
})

describe('groupTransactions', () => {
  const txs = [
    { description: 'A', amount: 100, category: 'Food', rate: 'ok', tags: ['lunch', 'cafe'] },
    { description: 'B', amount: 200, category: 'Food', rate: 'waste', tags: ['dinner'] },
    { description: 'C', amount: 50, category: 'Transport', rate: 'ok', tags: [] },
  ]

  it('группирует по категории', () => {
    const result = groupTransactions(txs, 'category')
    expect(result['Food']).toBe(300)
    expect(result['Transport']).toBe(50)
  })

  it('группирует по рейтингу', () => {
    const result = groupTransactions(txs, 'rate')
    expect(result['ok']).toBe(150)
    expect(result['waste']).toBe(200)
  })

  it('группирует по тегам', () => {
    const result = groupTransactions(txs, 'tags')
    expect(result['lunch']).toBe(100)
    expect(result['cafe']).toBe(100)
    expect(result['dinner']).toBe(200)
    expect(result['Transport']).toBeUndefined()
  })

  it('не включает транзакции без тегов в результат', () => {
    const result = groupTransactions(txs, 'tags')
    const keys = Object.keys(result)
    expect(keys).not.toContain(undefined)
    expect(keys).not.toContain('')
  })

  it('возвращает пустой объект для пустого массива', () => {
    expect(groupTransactions([], 'category')).toEqual({})
  })
})

describe('capitalize', () => {
  it('делает первую букву заглавной, остальные строчными', () => {
    expect(capitalize('hello')).toBe('Hello')
  })

  it('приводит верхний регистр к смешанному', () => {
    expect(capitalize('HELLO')).toBe('Hello')
  })

  it('возвращает пустую строку для пустого ввода', () => {
    expect(capitalize('')).toBe('')
    expect(capitalize(null)).toBe('')
    expect(capitalize(undefined)).toBe('')
  })

  it('обрабатывает одиночный символ', () => {
    expect(capitalize('a')).toBe('A')
  })
})

describe('unionStart', () => {
  it('возвращает длину совпавшего префикса', () => {
    expect(unionStart('Gr', 'Grocery')).toBe(2)
    expect(unionStart('foo', 'foobar')).toBe(3)
  })

  it('возвращает -1 при несовпадении', () => {
    expect(unionStart('Foo', 'Grocery')).toBe(-1)
    expect(unionStart('abc', 'xyz')).toBe(-1)
  })

  it('возвращает -1 для пустого ввода', () => {
    expect(unionStart('', 'Grocery')).toBe(-1)
  })

  it('возвращает -1 если ввод равен src', () => {
    expect(unionStart('Grocery', 'Grocery')).toBe(-1)
  })

  it('возвращает -1 если ввод длиннее src', () => {
    expect(unionStart('GroceryShop', 'Grocery')).toBe(-1)
  })

  it('чувствителен к регистру', () => {
    expect(unionStart('gr', 'Grocery')).toBe(-1)
    expect(unionStart('Gr', 'Grocery')).toBe(2)
  })
})

describe('toDateInputValue', () => {
  it('форматирует дату как YYYY-MM-DD с ведущими нулями', () => {
    expect(toDateInputValue(new Date(2026, 5, 9))).toBe('2026-06-09')
    expect(toDateInputValue(new Date(2026, 11, 31))).toBe('2026-12-31')
  })
})

describe('toTimeInputValue', () => {
  it('форматирует время как HH:MM с ведущими нулями', () => {
    expect(toTimeInputValue(new Date(2026, 5, 9, 8, 5))).toBe('08:05')
    expect(toTimeInputValue(new Date(2026, 5, 9, 23, 59))).toBe('23:59')
  })
})

describe('shiftDateInputValue', () => {
  it('сдвигает дату на -1 день', () => {
    expect(shiftDateInputValue('2026-06-09', -1)).toBe('2026-06-08')
  })

  it('сдвигает дату на +1 день', () => {
    expect(shiftDateInputValue('2026-06-09', 1)).toBe('2026-06-10')
  })

  it('переходит через границу месяца', () => {
    expect(shiftDateInputValue('2026-06-01', -1)).toBe('2026-05-31')
    expect(shiftDateInputValue('2026-06-30', 1)).toBe('2026-07-01')
  })

  it('переходит через границу года', () => {
    expect(shiftDateInputValue('2026-01-01', -1)).toBe('2025-12-31')
  })

  it('при пустом значении отталкивается от сегодня', () => {
    const today = new Date(2026, 5, 12)
    expect(shiftDateInputValue('', -1, today)).toBe('2026-06-11')
    expect(shiftDateInputValue('', 1, today)).toBe('2026-06-13')
  })
})

describe('shiftTimeInputValue', () => {
  it('сдвигает время на -1 час, сохраняя минуты', () => {
    expect(shiftTimeInputValue('14:30', -1)).toBe('13:30')
  })

  it('сдвигает время на +1 час, сохраняя минуты', () => {
    expect(shiftTimeInputValue('14:30', 1)).toBe('15:30')
  })

  it('циклически переходит через полночь, не выходя за сутки', () => {
    expect(shiftTimeInputValue('00:15', -1)).toBe('23:15')
    expect(shiftTimeInputValue('23:45', 1)).toBe('00:45')
  })

  it('добавляет ведущие нули', () => {
    expect(shiftTimeInputValue('10:05', -1)).toBe('09:05')
  })

  it('при пустом значении отталкивается от текущего момента', () => {
    const now = new Date(2026, 5, 12, 14, 30)
    expect(shiftTimeInputValue('', -1, now)).toBe('13:30')
    expect(shiftTimeInputValue('', 1, now)).toBe('15:30')
  })
})

describe('getTransactionTimestamp', () => {
  const now = new Date(2026, 5, 12, 14, 30, 45, 123)

  it('возвращает текущий момент при пустых дате и времени', () => {
    expect(getTransactionTimestamp('', '', now)).toBe(now.getTime())
  })

  it('дата без времени: выбранный день, текущее время суток', () => {
    const ts = getTransactionTimestamp('2026-06-09', '', now)
    expect(ts).toBe(new Date(2026, 5, 9, 14, 30, 45, 123).getTime())
  })

  it('время без даты: сегодняшний день, выбранное время', () => {
    const ts = getTransactionTimestamp('', '08:15', now)
    expect(ts).toBe(new Date(2026, 5, 12, 8, 15, 0, 0).getTime())
  })

  it('дата и время вместе', () => {
    const ts = getTransactionTimestamp('2026-06-09', '08:15', now)
    expect(ts).toBe(new Date(2026, 5, 9, 8, 15, 0, 0).getTime())
  })

  it('не сдвигает день из-за часового пояса (локальный разбор даты)', () => {
    const ts = getTransactionTimestamp('2026-06-09', '00:00', now)
    const d = new Date(ts)
    expect(d.getDate()).toBe(9)
    expect(d.getHours()).toBe(0)
  })
})
