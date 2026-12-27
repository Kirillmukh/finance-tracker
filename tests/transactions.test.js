import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { IDBKeyRange } from 'fake-indexeddb'
import { toDateInputValue } from '../js/utils.js'

vi.mock('../js/storage.js', () => ({
  Storage: {
    loadCategories: vi.fn(() => null),
    loadTags: vi.fn(() => null),
    loadDescriptions: vi.fn(() => null),
    saveCategories: vi.fn(),
    saveTags: vi.fn(),
    saveDescriptions: vi.fn(),
    getLimit: vi.fn(() => 'all'),
    getChartTarget: vi.fn(() => 'category'),
    setLimit: vi.fn(),
    setChartTarget: vi.fn(),
    getDefaultTag: vi.fn(() => ''),
    getDefaultRate: vi.fn(() => ''),
    getDemoMode: vi.fn(() => false),
  },
}))

vi.mock('../js/chart.js', () => ({
  setLegendClickCallback: vi.fn(),
  setSliceClickCallback: vi.fn(),
  getHiddenCategories: vi.fn(() => new Set()),
  clearHiddenCategories: vi.fn(),
  updateCharts: vi.fn(),
  updateChartForRates: vi.fn(),
  updateChartForTags: vi.fn(),
}))

import { TransactionManager } from '../js/transactions.js'
import { UI } from '../js/ui.js'
import { Storage } from '../js/storage.js'
import { getHiddenCategories, updateCharts } from '../js/chart.js'

const sampleTransactions = [
  { id: 1, description: 'A', amount: 100, category: 'Food', rate: 'ok', tags: ['lunch', 'cafe'], date: 1000 },
  { id: 2, description: 'B', amount: 200, category: 'Food', rate: 'waste', tags: ['dinner'], date: 2000 },
  { id: 3, description: 'C', amount: 50, category: 'Transport', rate: 'ok', tags: [], date: 3000 },
]

function makeManager() {
  const db = { init: vi.fn(() => Promise.resolve()) }
  const ui = { clearTags: vi.fn(), clearTagsToRemove: vi.fn(), getTags: vi.fn(() => []), getTagsToRemove: vi.fn(() => new Set()) }
  const modal = { open: vi.fn(), close: vi.fn() }
  const navigation = { showPage: vi.fn() }
  return new TransactionManager(db, ui, modal, navigation)
}

beforeEach(() => {
  vi.clearAllMocks()
  Storage.loadCategories.mockReturnValue(null)
  Storage.loadTags.mockReturnValue(null)
  Storage.loadDescriptions.mockReturnValue(null)
  getHiddenCategories.mockReturnValue(new Set())
})

describe('TransactionManager.loadAllCategories', () => {
  it('строит Map категорий из транзакций', () => {
    const mgr = makeManager()
    mgr.loadAllCategories(sampleTransactions)
    expect(mgr.allCategories.get('Food')).toBe(2)
    expect(mgr.allCategories.get('Transport')).toBe(1)
  })

  it('сохраняет категории в Storage', () => {
    const mgr = makeManager()
    mgr.loadAllCategories(sampleTransactions)
    expect(Storage.saveCategories).toHaveBeenCalledWith(mgr.allCategories)
  })

  it('использует сохранённые категории если они есть', () => {
    const stored = new Map([['Food', 99]])
    Storage.loadCategories.mockReturnValue(stored)
    const mgr = makeManager()
    mgr.loadAllCategories(sampleTransactions)
    expect(mgr.allCategories).toBe(stored)
    expect(Storage.saveCategories).not.toHaveBeenCalled()
  })
})

describe('TransactionManager.loadAllDescriptions', () => {
  it('строит Map описаний из транзакций', () => {
    const mgr = makeManager()
    const txs = [...sampleTransactions, { id: 4, description: 'A', amount: 10, category: 'Food', rate: 'ok', tags: [], date: 4000 }]
    mgr.loadAllDescriptions(txs)
    expect(mgr.allDescriptions.get('A')).toBe(2)
    expect(mgr.allDescriptions.get('B')).toBe(1)
    expect(mgr.allDescriptions.get('C')).toBe(1)
  })

  it('сохраняет описания в Storage', () => {
    const mgr = makeManager()
    mgr.loadAllDescriptions(sampleTransactions)
    expect(Storage.saveDescriptions).toHaveBeenCalledWith(mgr.allDescriptions)
  })

  it('использует сохранённые описания если они есть', () => {
    const stored = new Map([['A', 99]])
    Storage.loadDescriptions.mockReturnValue(stored)
    const mgr = makeManager()
    mgr.loadAllDescriptions(sampleTransactions)
    expect(mgr.allDescriptions).toBe(stored)
    expect(Storage.saveDescriptions).not.toHaveBeenCalled()
  })

  it('возвращает наиболее частую категорию для описания', () => {
    const mgr = makeManager()
    mgr.loadAllDescriptions([
      { description: 'Кофе', category: 'Продукты' },
      { description: 'Кофе', category: 'Кафе' },
      { description: 'Кофе', category: 'Кафе' }
    ])

    expect(mgr.getCategoryForDescription('Кофе')).toBe('Кафе')
    expect(mgr.getCategoryForDescription('Неизвестно')).toBe('')
  })
})

describe('TransactionManager.loadAllTags', () => {
  it('строит Map тегов из транзакций', () => {
    const mgr = makeManager()
    mgr.loadAllTags(sampleTransactions)
    expect(mgr.allTags.get('lunch')).toBe(1)
    expect(mgr.allTags.get('cafe')).toBe(1)
    expect(mgr.allTags.get('dinner')).toBe(1)
  })

  it('не включает пустые теги', () => {
    const mgr = makeManager()
    mgr.loadAllTags(sampleTransactions)
    expect(mgr.allTags.has(undefined)).toBe(false)
    expect(mgr.allTags.has('')).toBe(false)
  })

  it('сохраняет теги в Storage', () => {
    const mgr = makeManager()
    mgr.loadAllTags(sampleTransactions)
    expect(Storage.saveTags).toHaveBeenCalledWith(mgr.allTags)
  })

  it('использует сохранённые теги если они есть', () => {
    const stored = new Map([['lunch', 88]])
    Storage.loadTags.mockReturnValue(stored)
    const mgr = makeManager()
    mgr.loadAllTags(sampleTransactions)
    expect(mgr.allTags).toBe(stored)
  })
})

describe('TransactionManager.updateBalanceWithHiddenCategories', () => {
  function setupDOM() {
    document.body.innerHTML = '<span id="balance"></span>'
  }

  it('суммирует все транзакции когда нет скрытых категорий', () => {
    setupDOM()
    const mgr = makeManager()
    mgr.currentTransactions = sampleTransactions
    mgr.chartTarget = 'category'
    getHiddenCategories.mockReturnValue(new Set())
    mgr.updateBalanceWithHiddenCategories()
    expect(document.getElementById('balance').textContent).toBe('350')
  })

  it('исключает скрытую категорию из суммы', () => {
    setupDOM()
    const mgr = makeManager()
    mgr.currentTransactions = sampleTransactions
    mgr.chartTarget = 'category'
    getHiddenCategories.mockReturnValue(new Set(['Food']))
    mgr.updateBalanceWithHiddenCategories()
    expect(document.getElementById('balance').textContent).toBe('50')
  })

  it('фильтрует по rate при chartTarget="rate"', () => {
    setupDOM()
    const mgr = makeManager()
    mgr.currentTransactions = sampleTransactions
    mgr.chartTarget = 'rate'
    // RATES.get('waste')[0] === 'Плохая'
    getHiddenCategories.mockReturnValue(new Set(['Плохая']))
    mgr.updateBalanceWithHiddenCategories()
    // Исключаем waste=200, остаётся ok=100+50=150
    expect(document.getElementById('balance').textContent).toBe('150')
  })

  it('фильтрует по тегу при chartTarget="tags"', () => {
    setupDOM()
    const mgr = makeManager()
    mgr.currentTransactions = sampleTransactions
    mgr.chartTarget = 'tags'
    // Скрываем lunch и cafe и dinner — transaction id=1 (теги lunch,cafe) и id=2 (dinner) исключены
    // Transaction id=3 имеет пустые теги — не попадает в скрытые
    getHiddenCategories.mockReturnValue(new Set(['lunch', 'cafe', 'dinner']))
    mgr.updateBalanceWithHiddenCategories()
    expect(document.getElementById('balance').textContent).toBe('50')
  })
})

// ─── UX-тесты ────────────────────────────────────────────────────────────────

describe('TransactionManager.loadTransactions — DOM рендеринг', () => {
  function setupListDOM() {
    document.body.innerHTML = `
      <ul id="transactions"></ul>
      <span id="balance"></span>
      <canvas id="chart"></canvas>
    `
  }

  it('отображает транзакции как элементы списка', () => {
    setupListDOM()
    const mgr = makeManager()
    mgr.loadTransactions([...sampleTransactions])
    expect(document.querySelectorAll('.transaction-li').length).toBe(3)
  })

  it('каждый элемент содержит описание и сумму транзакции', () => {
    setupListDOM()
    const mgr = makeManager()
    mgr.loadTransactions([...sampleTransactions])
    const list = document.getElementById('transactions')
    expect(list.innerHTML).toContain('A')
    expect(list.innerHTML).toContain('100')
  })

  it('баланс равен сумме всех транзакций', () => {
    setupListDOM()
    const mgr = makeManager()
    mgr.loadTransactions([...sampleTransactions])
    expect(document.getElementById('balance').textContent).toBe('350')
  })

  it('пустой массив очищает список и обнуляет баланс', () => {
    setupListDOM()
    const mgr = makeManager()
    mgr.loadTransactions([])
    expect(document.querySelectorAll('.transaction-li').length).toBe(0)
    expect(document.getElementById('balance').textContent).toBe('0')
  })

  it('при пустом списке и не-демо режиме показывает кнопку загрузки демо', () => {
    setupListDOM()
    Storage.getDemoMode.mockReturnValue(false)
    const mgr = makeManager()
    mgr.loadTransactions([])
    expect(document.getElementById('empty-state-demo-btn')).not.toBeNull()
  })

  it('при пустом списке в демо-режиме не показывает кнопку загрузки демо', () => {
    setupListDOM()
    Storage.getDemoMode.mockReturnValue(true)
    const mgr = makeManager()
    mgr.loadTransactions([])
    expect(document.getElementById('empty-state-demo-btn')).toBeNull()
  })

  it('при пустом списке с фильтром по периоду НЕ показывает кнопку демо (в базе могут быть данные)', () => {
    setupListDOM()
    Storage.getDemoMode.mockReturnValue(false)
    const mgr = makeManager()
    mgr.limit = 'day'
    mgr.loadTransactions([])
    expect(document.getElementById('empty-state-demo-btn')).toBeNull()
    expect(document.querySelector('.empty-state').textContent).toContain('Нет записей по выбранному фильтру')
  })

  it('при пустом списке с фильтром по дефолтному тегу НЕ показывает кнопку демо', () => {
    setupListDOM()
    Storage.getDemoMode.mockReturnValue(false)
    const mgr = makeManager()
    mgr.limit = 'default-tag'
    mgr.loadTransactions([])
    expect(document.getElementById('empty-state-demo-btn')).toBeNull()
  })

  it('при пустом списке с активным фильтром по категории НЕ показывает кнопку демо', () => {
    setupListDOM()
    Storage.getDemoMode.mockReturnValue(false)
    const mgr = makeManager()
    mgr.categoryFilter = 'Food'
    mgr.renderTransactionsList([])
    expect(document.getElementById('empty-state-demo-btn')).toBeNull()
    expect(document.querySelector('.empty-state').textContent).toContain('Нет записей по выбранному фильтру')
  })

  it('клик по кнопке демо вызывает window.loadDemo', () => {
    setupListDOM()
    Storage.getDemoMode.mockReturnValue(false)
    const loadDemo = vi.fn()
    window.loadDemo = loadDemo
    const mgr = makeManager()
    mgr.loadTransactions([])
    document.getElementById('empty-state-demo-btn').click()
    expect(loadDemo).toHaveBeenCalled()
    delete window.loadDemo
  })

  it('транзакции отсортированы от новейшей к старейшей', () => {
    setupListDOM()
    const mgr = makeManager()
    mgr.loadTransactions([...sampleTransactions])
    const items = document.querySelectorAll('.transaction-li')
    // sampleTransactions: dates 1000, 2000, 3000 → после сортировки: C, B, A
    expect(items[0].innerHTML).toContain('C')
    expect(items[2].innerHTML).toContain('A')
  })

  it('клик по элементу списка открывает модальное окно', () => {
    setupListDOM()
    const mgr = makeManager()
    mgr.loadTransactions([...sampleTransactions])
    const openModal = vi.spyOn(mgr, 'openTransactionModal').mockImplementation(() => {})
    document.querySelector('.transaction-li').click()
    expect(openModal).toHaveBeenCalled()
  })

  it('добавляет один разделитель когда все транзакции в один день', () => {
    setupListDOM()
    const mgr = makeManager()
    // sampleTransactions: даты 1000, 2000, 3000 — все попадают в 1 января 1970
    mgr.loadTransactions([...sampleTransactions])
    expect(document.querySelectorAll('.date-separator').length).toBe(1)
  })

  it('разделитель содержит сумму всех транзакций за этот день', () => {
    setupListDOM()
    const mgr = makeManager()
    mgr.loadTransactions([...sampleTransactions])
    const sum = document.querySelector('.date-separator-sum')
    expect(sum).not.toBeNull()
    expect(sum.textContent).toBe('350 ₽')
  })

  it('добавляет отдельный разделитель и сумму для каждого дня', () => {
    setupListDOM()
    const mgr = makeManager()
    const day1 = new Date(2024, 5, 10, 12, 0).getTime()
    const day2 = new Date(2024, 5, 11, 9, 0).getTime()
    const day2Later = new Date(2024, 5, 11, 18, 0).getTime()
    mgr.loadTransactions([
      { id: 1, description: 'A', amount: 100, category: 'X', rate: 'ok', tags: [], date: day1 },
      { id: 2, description: 'B', amount: 200, category: 'X', rate: 'ok', tags: [], date: day2 },
      { id: 3, description: 'C', amount: 50, category: 'X', rate: 'ok', tags: [], date: day2Later },
    ])
    const separators = document.querySelectorAll('.date-separator')
    expect(separators.length).toBe(2)
    const sums = document.querySelectorAll('.date-separator-sum')
    // Сортировка от новейшей к старейшей: сначала day2 (200+50=250), потом day1 (100)
    expect(sums[0].textContent).toBe('250 ₽')
    expect(sums[1].textContent).toBe('100 ₽')
  })

  it('сумма разделителя корректна для отрицательных значений', () => {
    setupListDOM()
    const mgr = makeManager()
    const day = new Date(2024, 5, 10, 12, 0).getTime()
    mgr.loadTransactions([
      { id: 1, description: 'A', amount: 300, category: 'X', rate: 'ok', tags: [], date: day },
      { id: 2, description: 'B', amount: -100, category: 'X', rate: 'ok', tags: [], date: day + 1000 },
    ])
    const sum = document.querySelector('.date-separator-sum')
    expect(sum.textContent).toBe('200 ₽')
  })

  it('пустой массив не создаёт разделителей', () => {
    setupListDOM()
    const mgr = makeManager()
    mgr.loadTransactions([])
    expect(document.querySelectorAll('.date-separator').length).toBe(0)
  })

  it('подпись даты и сумма в разделителе — отдельные элементы', () => {
    setupListDOM()
    const mgr = makeManager()
    mgr.loadTransactions([...sampleTransactions])
    const sep = document.querySelector('.date-separator')
    expect(sep.children.length).toBe(2)
    expect(sep.children[1].classList.contains('date-separator-sum')).toBe(true)
  })
})

describe('Поиск по транзакциям', () => {
  const rows = [
    { ...sampleTransactions[0], description: 'Зелёный чай', category: 'Кафе', tags: ['Утро', 'Работа'], amount: 125.5 },
    { ...sampleTransactions[1], description: 'Кофе', category: 'Кафе', tags: ['Утро'] },
    { ...sampleTransactions[2], description: 'Чай', category: 'Продукты', tags: [] },
  ]
  let mgr

  beforeEach(async () => {
    document.body.innerHTML = `
      <input id="transaction-search" type="search">
      <ul id="transactions"></ul><span id="balance"></span>`
    mgr = makeManager()
    mgr.db.readOnlyTransaction = vi.fn((callbacks, done) => {
      callbacks.forEach(fn => fn([...rows]))
      done?.()
    })
    await mgr.init()
  })

  function search(query) {
    const input = document.getElementById('transaction-search')
    input.value = query
    input.dispatchEvent(new Event('input'))
  }

  function descriptions() {
    return [...document.querySelectorAll('.transaction-li strong')].map(el => el.textContent)
  }

  it.each([' зелЕН ', 'работ', '125,5', '125.5', 'утр   чай КАФ'])('находит «%s»', query => {
    search(query)
    expect(descriptions()).toEqual(['Зелёный чай'])
  })

  it('обновляет список и суммы без повторного чтения базы и перестроения графика', () => {
    mgr.db.readOnlyTransaction.mockClear()
    updateCharts.mockClear()
    search('чаЙ')
    expect(descriptions()).toEqual(['Чай', 'Зелёный чай'])
    expect(document.getElementById('balance').textContent).toBe('175.5')
    expect(document.querySelector('.date-separator-sum').textContent).toBe('175.5 ₽')
    search('   ')
    expect(descriptions()).toEqual(['Чай', 'Кофе', 'Зелёный чай'])
    expect(document.getElementById('balance').textContent).toBe('375.5')
    expect(mgr.db.readOnlyTransaction).not.toHaveBeenCalled()
    expect(updateCharts).not.toHaveBeenCalled()
  })

  it('совмещает поиск с категорией и учитывает скрытые категории в балансе', () => {
    getHiddenCategories.mockReturnValue(new Set(['Продукты']))
    search('чай')
    expect(document.getElementById('balance').textContent).toBe('125.5')
    mgr.toggleCategoryFilter('Кафе')
    expect(descriptions()).toEqual(['Зелёный чай'])
    search('')
    expect(descriptions()).toEqual(['Кофе', 'Зелёный чай'])
  })

  it('сохраняет запрос при смене периода и снятии фильтра по тегу', () => {
    search('чай')
    mgr.limit = 'day'
    mgr.chartTarget = 'tags'
    mgr.loadTransactions(rows.slice(1))
    expect(descriptions()).toEqual(['Чай'])
    mgr.toggleTagFilter('Утро')
    expect(descriptions()).toEqual([])
    mgr.toggleTagFilter(null)
    expect(descriptions()).toEqual(['Чай'])
  })

  it('при отсутствии совпадений не предлагает загрузить демо', () => {
    search('нет такого описания')
    expect(document.querySelector('.empty-state').textContent).toContain('ничего не найдено')
    expect(document.getElementById('balance').textContent).toBe('0')
    expect(document.getElementById('empty-state-demo-btn')).toBeNull()
  })

  it('не показывает демо при очистке поиска до загрузки всех записей', () => {
    mgr.limit = 'day'
    mgr.loadTransactions([])
    search('чай')
    mgr.limit = 'all'
    search('')
    expect(document.getElementById('empty-state-demo-btn')).toBeNull()
    mgr.loadTransactions([])
    expect(document.getElementById('empty-state-demo-btn')).not.toBeNull()
  })
})

describe('TransactionManager.toggleCategoryFilter — фильтр по клику на сегмент графика', () => {
  function setupFilterDOM() {
    document.body.innerHTML = `
      <ul id="transactions"></ul>
      <span id="balance"></span>
      <canvas id="chart"></canvas>
      <div id="category-filter-indicator" style="display: none">
        <span id="category-filter-label"></span>
        <button id="category-filter-clear"></button>
      </div>
    `
  }

  function makeLoadedManager() {
    setupFilterDOM()
    const mgr = makeManager()
    mgr.loadTransactions([...sampleTransactions])
    return mgr
  }

  it('init регистрирует callback клика по сегменту', async () => {
    const { setSliceClickCallback } = await import('../js/chart.js')
    const mgr = makeManager()
    mgr.db.readOnlyTransaction = vi.fn((fns, done) => {
      fns.forEach((fn) => fn([]))
      done && done()
    })
    vi.spyOn(mgr, 'singleLoadTransactionsRender').mockImplementation(() => {})
    await mgr.init()
    expect(setSliceClickCallback).toHaveBeenCalledWith(expect.any(Function))
    // Зарегистрированный callback прокидывает label в toggleCategoryFilter
    const toggle = vi.spyOn(mgr, 'toggleCategoryFilter').mockImplementation(() => {})
    setSliceClickCallback.mock.calls.at(-1)[0]('Food')
    expect(toggle).toHaveBeenCalledWith('Food')
  })

  it('показывает только транзакции выбранной категории и их баланс', () => {
    const mgr = makeLoadedManager()
    mgr.toggleCategoryFilter('Food')
    expect(document.querySelectorAll('.transaction-li').length).toBe(2)
    expect(document.getElementById('balance').textContent).toBe('300')
  })

  it('показывает индикатор фильтра с названием категории', () => {
    const mgr = makeLoadedManager()
    mgr.toggleCategoryFilter('Food')
    expect(document.getElementById('category-filter-indicator').style.display).not.toBe('none')
    expect(document.getElementById('category-filter-label').textContent).toBe('Food')
  })

  it('повторный клик по той же категории снимает фильтр', () => {
    const mgr = makeLoadedManager()
    mgr.toggleCategoryFilter('Food')
    mgr.toggleCategoryFilter('Food')
    expect(document.querySelectorAll('.transaction-li').length).toBe(3)
    expect(document.getElementById('balance').textContent).toBe('350')
    expect(document.getElementById('category-filter-indicator').style.display).toBe('none')
  })

  it('клик по другой категории заменяет фильтр', () => {
    const mgr = makeLoadedManager()
    mgr.toggleCategoryFilter('Food')
    mgr.toggleCategoryFilter('Transport')
    expect(document.querySelectorAll('.transaction-li').length).toBe(1)
    expect(document.getElementById('category-filter-label').textContent).toBe('Transport')
  })

  it('клик мимо сегментов (null) снимает активный фильтр', () => {
    const mgr = makeLoadedManager()
    mgr.toggleCategoryFilter('Food')
    mgr.toggleCategoryFilter(null)
    expect(document.querySelectorAll('.transaction-li').length).toBe(3)
    expect(document.getElementById('category-filter-indicator').style.display).toBe('none')
  })

  it('клик мимо сегментов без активного фильтра не перерисовывает список', () => {
    const mgr = makeLoadedManager()
    const render = vi.spyOn(mgr, 'renderTransactionsList')
    mgr.toggleCategoryFilter(null)
    expect(render).not.toHaveBeenCalled()
  })

  it('кнопка × в индикаторе снимает фильтр', () => {
    const mgr = makeLoadedManager()
    mgr.toggleCategoryFilter('Food')
    document.getElementById('category-filter-clear').click()
    expect(mgr.categoryFilter).toBe(null)
    expect(document.querySelectorAll('.transaction-li').length).toBe(3)
  })

  it('не фильтрует при chartTarget !== "category"', () => {
    const mgr = makeLoadedManager()
    mgr.chartTarget = 'rate'
    mgr.toggleCategoryFilter('Food')
    expect(mgr.categoryFilter).toBe(null)
    expect(document.querySelectorAll('.transaction-li').length).toBe(3)
  })

  it('фильтрация не перестраивает график', async () => {
    const { updateCharts } = await import('../js/chart.js')
    const mgr = makeLoadedManager()
    updateCharts.mockClear()
    mgr.toggleCategoryFilter('Food')
    expect(updateCharts).not.toHaveBeenCalled()
  })

  it('loadTransactions сбрасывает активный фильтр', () => {
    const mgr = makeLoadedManager()
    mgr.toggleCategoryFilter('Food')
    mgr.loadTransactions([...sampleTransactions])
    expect(mgr.categoryFilter).toBe(null)
    expect(document.querySelectorAll('.transaction-li').length).toBe(3)
    expect(document.getElementById('category-filter-indicator').style.display).toBe('none')
  })

  it('снятие фильтра не возвращает скрытые в легенде категории в баланс', () => {
    const mgr = makeLoadedManager()
    getHiddenCategories.mockReturnValue(new Set(['Transport']))
    mgr.toggleCategoryFilter('Food')
    mgr.toggleCategoryFilter('Food')
    // Список показывает всё, но баланс исключает скрытую Transport (50)
    expect(document.querySelectorAll('.transaction-li').length).toBe(3)
    expect(document.getElementById('balance').textContent).toBe('300')
  })

  it('updateBalanceWithHiddenCategories учитывает активный фильтр', () => {
    const mgr = makeLoadedManager()
    mgr.toggleCategoryFilter('Food')
    getHiddenCategories.mockReturnValue(new Set(['Transport']))
    mgr.updateBalanceWithHiddenCategories()
    // Фильтр по Food (100+200), скрытая Transport и так не входит
    expect(document.getElementById('balance').textContent).toBe('300')
  })

  it('работает без элемента индикатора в DOM', () => {
    document.body.innerHTML = `
      <ul id="transactions"></ul>
      <span id="balance"></span>
      <canvas id="chart"></canvas>
    `
    const mgr = makeManager()
    mgr.loadTransactions([...sampleTransactions])
    expect(() => mgr.toggleCategoryFilter('Food')).not.toThrow()
    expect(document.querySelectorAll('.transaction-li').length).toBe(2)
  })
})

describe('TransactionManager.toggleTagFilter — фильтр по клику на столбец тега', () => {
  function makeLoadedManager() {
    document.body.innerHTML = `
      <ul id="transactions"></ul><span id="balance"></span><canvas id="chart"></canvas>
      <div id="category-filter-indicator" style="display:none">
        <span id="category-filter-type"></span><span id="category-filter-label"></span>
        <button id="category-filter-clear"></button>
      </div>`
    const mgr = makeManager()
    mgr.chartTarget = 'tags'
    mgr.loadTransactions([...sampleTransactions])
    return mgr
  }

  it('показывает только транзакции с выбранным тегом', () => {
    const mgr = makeLoadedManager()
    mgr.toggleTagFilter('lunch')
    expect(document.querySelectorAll('.transaction-li')).toHaveLength(1)
    expect(document.getElementById('balance').textContent).toBe('100')
    expect(document.getElementById('category-filter-type').textContent).toBe('Тег')
    expect(document.getElementById('category-filter-label').textContent).toBe('lunch')
  })

  it('повторный клик и кнопка сброса снимают фильтр', () => {
    const mgr = makeLoadedManager()
    mgr.toggleTagFilter('lunch')
    document.getElementById('category-filter-clear').click()
    expect(mgr.tagFilter).toBe(null)
    expect(document.querySelectorAll('.transaction-li')).toHaveLength(3)
  })

  it('убирает тег по умолчанию из данных графика при соответствующем фильтре', async () => {
    const { updateCharts } = await import('../js/chart.js')
    Storage.getDefaultTag.mockReturnValue('lunch')
    const mgr = makeLoadedManager()
    updateCharts.mockClear()
    mgr.limit = 'default-tag'
    mgr.loadTransactions([...sampleTransactions])
    expect(updateCharts).toHaveBeenCalledWith({ cafe: 100, dinner: 200 }, 'bar', true)
  })
})

describe('TransactionManager.openTransactionModal — открытие модального окна', () => {
  const transaction = {
    id: 1,
    description: 'Кофе',
    amount: 150,
    category: 'Food',
    rate: 'ok',
    tags: [],
    date: new Date(2024, 2, 15, 10, 30).getTime(),
  }

  function makeManagerForModal() {
    const db = {
      init: vi.fn(() => Promise.resolve()),
      updateTransaction: vi.fn((_tx, cb) => cb()),
    }
    const realUI = new UI(null)
    const modal = {
      open: vi.fn((_title, content) => {
        document.getElementById('modal-body').innerHTML = content
      }),
      close: vi.fn(),
    }
    const navigation = { showPage: vi.fn() }
    const mgr = new TransactionManager(db, realUI, modal, navigation)
    mgr.allCategories = new Map()
    mgr.allTags = new Map()
    mgr.allDescriptions = new Map()
    return mgr
  }

  beforeEach(() => {
    document.body.innerHTML = '<div id="modal-body"></div>'
  })

  it('открывает модальное окно с именем транзакции', () => {
    const mgr = makeManagerForModal()
    mgr.openTransactionModal(transaction)
    expect(mgr.modal.open).toHaveBeenCalledWith('Кофе', expect.any(String))
  })

  it('поле даты заполнено корректно в формате YYYY-MM-DD', () => {
    const mgr = makeManagerForModal()
    mgr.openTransactionModal(transaction)
    expect(document.getElementById('modal-date-input').value).toBe('2024-03-15')
  })

  it('поле времени заполнено корректно в формате HH:MM', () => {
    const mgr = makeManagerForModal()
    mgr.openTransactionModal(transaction)
    expect(document.getElementById('modal-time-input').value).toBe('10:30')
  })

  it.each([
    ['2024-03-01', 'modal-date-minus', '2024-02-29'],
    ['2026-01-01', 'modal-date-minus', '2025-12-31'],
    ['2026-12-31', 'modal-date-plus', '2027-01-01'],
  ])('сдвигает дату %s кнопкой %s до %s, сохраняя время', (initial, buttonId, expected) => {
    const mgr = makeManagerForModal()
    mgr.openTransactionModal(transaction)
    const dateInput = document.getElementById('modal-date-input')
    dateInput.value = initial

    document.getElementById(buttonId).click()

    expect(dateInput.value).toBe(expected)
    expect(document.getElementById('modal-time-input').value).toBe('10:30')
  })

  it.each([
    ['23:45', 'modal-time-plus', '00:45'],
    ['00:15', 'modal-time-minus', '23:15'],
    ['10:05', 'modal-time-plus', '11:05'],
  ])('сдвигает время %s кнопкой %s до %s, сохраняя дату', (initial, buttonId, expected) => {
    const mgr = makeManagerForModal()
    mgr.openTransactionModal(transaction)
    const timeInput = document.getElementById('modal-time-input')
    timeInput.value = initial

    document.getElementById(buttonId).click()

    expect(timeInput.value).toBe(expected)
    expect(document.getElementById('modal-date-input').value).toBe('2024-03-15')
  })

  it.each([
    ['modal-date-input', 'modal-date-minus', '2026-06-11'],
    ['modal-date-input', 'modal-date-plus', '2026-06-13'],
    ['modal-time-input', 'modal-time-minus', '13:30'],
    ['modal-time-input', 'modal-time-plus', '15:30'],
  ])('при пустом поле %s кнопка %s использует текущий момент', (inputId, buttonId, expected) => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date(2026, 5, 12, 14, 30))
      const mgr = makeManagerForModal()
      mgr.openTransactionModal(transaction)
      document.getElementById(inputId).value = ''

      document.getElementById(buttonId).click()

      expect(document.getElementById(inputId).value).toBe(expected)
    } finally {
      vi.useRealTimers()
    }
  })

  it('кнопки модалки не меняют форму добавления и не сохраняют транзакцию', () => {
    document.body.insertAdjacentHTML('afterbegin', `
      <input type="date" id="date-input" value="2026-06-09">
      <input type="time" id="time-input" value="14:30">
    `)
    const mgr = makeManagerForModal()
    const tx = { ...transaction, tags: [] }
    mgr.openTransactionModal(tx)

    document.getElementById('modal-date-plus').click()
    document.getElementById('modal-time-minus').click()

    expect(document.getElementById('date-input').value).toBe('2026-06-09')
    expect(document.getElementById('time-input').value).toBe('14:30')
    expect(tx).toEqual(transaction)
    expect(mgr.db.updateTransaction).not.toHaveBeenCalled()
  })

  it('сохраняет дату и время после нажатия кнопок и корректно открывается повторно', () => {
    const mgr = makeManagerForModal()
    vi.spyOn(mgr, 'singleLoadTransactionsRender').mockImplementation(() => {})
    const tx = { ...transaction, tags: [], date: new Date(2024, 2, 15, 23, 45, 17).getTime() }
    mgr.openTransactionModal(tx)

    document.getElementById('modal-date-minus').click()
    document.getElementById('modal-time-plus').click()
    document.getElementById('modal-save-btn').click()

    expect(mgr.db.updateTransaction).toHaveBeenCalledOnce()
    expect(mgr.db.updateTransaction).toHaveBeenCalledWith(expect.objectContaining({
      date: new Date(2024, 2, 14, 0, 45, 17).getTime(),
    }), expect.any(Function))
    expect(mgr.modal.close).toHaveBeenCalledOnce()

    mgr.openTransactionModal(tx)
    expect(document.getElementById('modal-date-input').value).toBe('2024-03-14')
    expect(document.getElementById('modal-time-input').value).toBe('00:45')
    document.getElementById('modal-date-plus').click()
    expect(document.getElementById('modal-date-input').value).toBe('2024-03-15')
  })

  it('select рейтинга установлен в значение транзакции', () => {
    const mgr = makeManagerForModal()
    mgr.openTransactionModal(transaction)
    expect(document.getElementById('modal-rate-select').value).toBe('ok')
  })

  it('открытие модального окна очищает теги формы для использования модалкой', () => {
    const mgr = makeManagerForModal()
    mgr.ui.tags.push('дефолт')
    mgr.openTransactionModal(transaction)
    expect(mgr.ui.tags).toHaveLength(0)
  })

  it('после открытия устанавливает modal.onClose', () => {
    const mgr = makeManagerForModal()
    mgr.openTransactionModal(transaction)
    expect(mgr.modal.onClose).toBeTypeOf('function')
  })

  it('вызов modal.onClose восстанавливает теги формы (включая дефолтный тег)', () => {
    const mgr = makeManagerForModal()
    mgr.ui.tags.push('дефолт')
    mgr.openTransactionModal(transaction)
    // Теги очищены для нужд модалки
    expect(mgr.ui.tags).toHaveLength(0)
    // Симулируем закрытие через X-кнопку или клик по фону
    mgr.modal.onClose()
    expect(mgr.ui.tags).toEqual(['дефолт'])
  })

  it('вызов modal.onClose с несколькими тегами восстанавливает все', () => {
    const mgr = makeManagerForModal()
    mgr.ui.tags.push('дефолт', 'продукты')
    mgr.openTransactionModal(transaction)
    mgr.modal.onClose()
    expect(mgr.ui.tags).toEqual(['дефолт', 'продукты'])
  })

  it('вызов modal.onClose без предыдущих тегов оставляет массив пустым', () => {
    const mgr = makeManagerForModal()
    mgr.openTransactionModal(transaction)
    mgr.modal.onClose()
    expect(mgr.ui.tags).toHaveLength(0)
  })
})

describe('TransactionManager.saveTransaction — сохранение изменений', () => {
  const transaction = {
    id: 1,
    description: 'Кофе',
    amount: 150,
    category: 'Food',
    rate: 'ok',
    tags: [],
    date: new Date(2024, 2, 15, 10, 30).getTime(),
  }

  function setupSaveDOM(tx) {
    document.body.innerHTML = `
      <input id="modal-description-input" value="${tx.description}">
      <input id="modal-amount-input" type="number" value="${tx.amount}">
      <input id="modal-category-input" value="${tx.category}">
      <select id="modal-rate-select">
        <option value="waste">Плохая</option>
        <option value="ok" selected>Ок</option>
        <option value="good">Осознанная</option>
      </select>
      <input type="date" id="modal-date-input" value="2024-03-15">
      <input type="time" id="modal-time-input" value="10:30">
    `
  }

  function makeManagerForSave() {
    const db = {
      init: vi.fn(() => Promise.resolve()),
      updateTransaction: vi.fn((_tx, cb) => cb && cb()),
    }
    const ui = {
      clearTags: vi.fn(),
      clearTagsToRemove: vi.fn(),
      getTags: vi.fn(() => []),
      getTagsToRemove: vi.fn(() => new Set()),
    }
    const modal = { open: vi.fn(), close: vi.fn() }
    const navigation = { showPage: vi.fn() }
    const mgr = new TransactionManager(db, ui, modal, navigation)
    mgr.allCategories = new Map([['Food', 2]])
    mgr.allTags = new Map()
    mgr.allDescriptions = new Map([['Кофе', 1]])
    vi.spyOn(mgr, 'singleLoadTransactionsRender').mockImplementation(() => {})
    return mgr
  }

  it('вызывает db.updateTransaction с обновлёнными данными', () => {
    setupSaveDOM(transaction)
    const mgr = makeManagerForSave()
    mgr.saveTransaction({ ...transaction })
    expect(mgr.db.updateTransaction).toHaveBeenCalled()
  })

  it('закрывает модальное окно после сохранения', () => {
    setupSaveDOM(transaction)
    const mgr = makeManagerForSave()
    mgr.saveTransaction({ ...transaction })
    expect(mgr.modal.close).toHaveBeenCalled()
  })

  it('перезагружает список транзакций после сохранения', () => {
    setupSaveDOM(transaction)
    const mgr = makeManagerForSave()
    mgr.saveTransaction({ ...transaction })
    expect(mgr.singleLoadTransactionsRender).toHaveBeenCalled()
  })

  it('изменение описания обновляет кэш описаний', () => {
    setupSaveDOM(transaction)
    document.getElementById('modal-description-input').value = 'Чай'
    const mgr = makeManagerForSave()
    mgr.saveTransaction({ ...transaction })
    expect(mgr.allDescriptions.has('Кофе')).toBe(false)
    expect(mgr.allDescriptions.get('Чай')).toBe(1)
    expect(Storage.saveDescriptions).toHaveBeenCalledWith(mgr.allDescriptions)
  })

  it('без изменения описания кэш описаний не сохраняется заново', () => {
    setupSaveDOM(transaction)
    const mgr = makeManagerForSave()
    mgr.saveTransaction({ ...transaction })
    expect(mgr.allDescriptions.get('Кофе')).toBe(1)
    expect(Storage.saveDescriptions).not.toHaveBeenCalled()
  })

  it('обрезает пробелы в описании и категории при сохранении', () => {
    setupSaveDOM(transaction)
    document.getElementById('modal-description-input').value = '  Чай  '
    document.getElementById('modal-category-input').value = ' Cafe '
    const mgr = makeManagerForSave()
    mgr.saveTransaction({ ...transaction })
    const [tx] = mgr.db.updateTransaction.mock.calls[0]
    expect(tx.description).toBe('Чай')
    expect(tx.category).toBe('Cafe')
    expect(mgr.allDescriptions.get('Чай')).toBe(1)
    expect(mgr.allCategories.get('Cafe')).toBe(1)
  })

  it('значение, отличающееся только пробелами, не считается изменением', () => {
    setupSaveDOM(transaction)
    document.getElementById('modal-description-input').value = '  Кофе  '
    document.getElementById('modal-category-input').value = ' Food '
    const mgr = makeManagerForSave()
    mgr.saveTransaction({ ...transaction })
    expect(mgr.allDescriptions.get('Кофе')).toBe(1)
    expect(mgr.allCategories.get('Food')).toBe(2)
    expect(Storage.saveDescriptions).not.toHaveBeenCalled()
    expect(Storage.saveCategories).not.toHaveBeenCalled()
  })
})

describe('TransactionManager.deleteTransaction — удаление транзакции', () => {
  const transaction = {
    id: 42,
    description: 'Обед',
    amount: 300,
    category: 'Food',
    rate: 'ok',
    tags: ['lunch'],
  }

  function makeManagerForDelete() {
    const db = {
      init: vi.fn(() => Promise.resolve()),
      deleteTransaction: vi.fn((_id, cb) => cb && cb()),
    }
    const ui = {
      clearTags: vi.fn(),
      clearTagsToRemove: vi.fn(),
      getTags: vi.fn(() => []),
      getTagsToRemove: vi.fn(() => new Set()),
    }
    const modal = { open: vi.fn(), close: vi.fn() }
    const navigation = { showPage: vi.fn() }
    const mgr = new TransactionManager(db, ui, modal, navigation)
    mgr.allCategories = new Map([['Food', 2]])
    mgr.allTags = new Map([['lunch', 1]])
    mgr.allDescriptions = new Map([['Обед', 1]])
    vi.spyOn(mgr, 'singleLoadTransactionsRender').mockImplementation(() => {})
    return mgr
  }

  it('вызывает db.deleteTransaction с id транзакции', () => {
    const mgr = makeManagerForDelete()
    mgr.deleteTransaction(transaction)
    expect(mgr.db.deleteTransaction).toHaveBeenCalledWith(42, expect.any(Function))
  })

  it('закрывает модальное окно после удаления', () => {
    const mgr = makeManagerForDelete()
    mgr.deleteTransaction(transaction)
    expect(mgr.modal.close).toHaveBeenCalled()
  })

  it('перезагружает список транзакций после удаления', () => {
    const mgr = makeManagerForDelete()
    mgr.deleteTransaction(transaction)
    expect(mgr.singleLoadTransactionsRender).toHaveBeenCalled()
  })

  it('уменьшает счётчик описания в кэше', () => {
    const mgr = makeManagerForDelete()
    mgr.deleteTransaction(transaction)
    expect(mgr.allDescriptions.has('Обед')).toBe(false)
    expect(Storage.saveDescriptions).toHaveBeenCalledWith(mgr.allDescriptions)
  })
})

describe('TransactionManager.duplicateTransaction — дублирование транзакции', () => {
  const transaction = {
    id: 7,
    description: 'Завтрак',
    amount: 200,
    category: 'Food',
    rate: 'good',
    tags: ['breakfast'],
  }

  function makeManagerForDuplicate() {
    const db = {
      init: vi.fn(() => Promise.resolve()),
      addTransaction: vi.fn((_tx, cb) => cb && cb()),
    }
    const ui = {
      clearTags: vi.fn(),
      clearTagsToRemove: vi.fn(),
      getTags: vi.fn(() => []),
      getTagsToRemove: vi.fn(() => new Set()),
    }
    const modal = { open: vi.fn(), close: vi.fn() }
    const navigation = { showPage: vi.fn() }
    const mgr = new TransactionManager(db, ui, modal, navigation)
    mgr.allCategories = new Map([['Food', 1]])
    mgr.allTags = new Map([['breakfast', 1]])
    mgr.allDescriptions = new Map([['Завтрак', 1]])
    vi.spyOn(mgr, 'singleLoadTransactionsRender').mockImplementation(() => {})
    return mgr
  }

  it('вызывает db.addTransaction без id (создаёт новую запись)', () => {
    const mgr = makeManagerForDuplicate()
    mgr.duplicateTransaction(transaction)
    expect(mgr.db.addTransaction).toHaveBeenCalled()
    const [added] = mgr.db.addTransaction.mock.calls[0]
    expect(added.id).toBeUndefined()
  })

  it('дублированная транзакция получает новую дату', () => {
    const mgr = makeManagerForDuplicate()
    const before = Date.now()
    mgr.duplicateTransaction(transaction)
    const [added] = mgr.db.addTransaction.mock.calls[0]
    expect(added.date).toBeGreaterThanOrEqual(before)
  })

  it('закрывает модальное окно после дублирования', () => {
    const mgr = makeManagerForDuplicate()
    mgr.duplicateTransaction(transaction)
    expect(mgr.modal.close).toHaveBeenCalled()
  })

  it('увеличивает счётчик описания в кэше', () => {
    const mgr = makeManagerForDuplicate()
    mgr.duplicateTransaction(transaction)
    expect(mgr.allDescriptions.get('Завтрак')).toBe(2)
    expect(Storage.saveDescriptions).toHaveBeenCalledWith(mgr.allDescriptions)
  })
})

describe('TransactionManager.setupTransactionForm — форма добавления', () => {
  function setupFormDOM() {
    document.body.innerHTML = `
      <form id="transaction-form">
        <input id="description" value="Кофе">
        <input id="amount" type="number" value="150">
        <input id="category-input" value="Food">
        <select id="rate-select">
          <option value="waste">Плохая</option>
          <option value="ok" selected>Ок</option>
          <option value="good">Осознанная</option>
        </select>
        <div id="tags-container"></div>
        <input id="tag-input" value="">
        <div id="tag-suggestion" style="display: none"></div>
        <button id="add-tag">+</button>
        <button type="button" id="date-minus">−1</button>
        <input id="date-input" type="date">
        <button type="button" id="date-plus">+1</button>
        <button type="button" id="time-minus">−1</button>
        <input id="time-input" type="time">
        <button type="button" id="time-plus">+1</button>
      </form>
    `
  }

  function makeManagerForForm() {
    const db = {
      init: vi.fn(() => Promise.resolve()),
      addTransaction: vi.fn((_tx, cb) => cb && cb()),
    }
    const ui = {
      clearTags: vi.fn(),
      clearTagsToRemove: vi.fn(),
      getTags: vi.fn(() => []),
      getTagsToRemove: vi.fn(() => new Set()),
      renderTags: vi.fn(),
      initDefaultTag: vi.fn(),
    }
    const modal = { open: vi.fn(), close: vi.fn() }
    const navigation = { showPage: vi.fn() }
    const mgr = new TransactionManager(db, ui, modal, navigation)
    mgr.allCategories = new Map()
    mgr.allTags = new Map()
    mgr.allDescriptions = new Map()
    vi.spyOn(mgr, 'singleLoadTransactionsRender').mockImplementation(() => {})
    return mgr
  }

  it('submit формы создаёт транзакцию с данными из полей', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    expect(mgr.db.addTransaction).toHaveBeenCalled()
    const [tx] = mgr.db.addTransaction.mock.calls[0]
    expect(tx.description).toBe('Кофе')
    expect(tx.amount).toBe(150)
    expect(tx.category).toBe('Food')
  })

  it('submit обрезает пробелы в описании и категории', () => {
    setupFormDOM()
    document.getElementById('description').value = '  Кофе  '
    document.getElementById('category-input').value = ' Food '
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    const [tx] = mgr.db.addTransaction.mock.calls[0]
    expect(tx.description).toBe('Кофе')
    expect(tx.category).toBe('Food')
    expect(mgr.allDescriptions.get('Кофе')).toBe(1)
    expect(mgr.allCategories.get('Food')).toBe(1)
  })

  it('показывает уведомление при совпадении категории и суммы с последней транзакцией', () => {
    setupFormDOM()
    document.body.insertAdjacentHTML('beforeend', '<div id="similar-transaction-notice"><span class="intent-notice-message"></span></div>')
    const mgr = makeManagerForForm()
    mgr.db.readLatestTransaction = vi.fn((cb) => cb({ category: 'Food', amount: 150 }))
    mgr.setupTransactionForm()

    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))

    expect(document.getElementById('similar-transaction-notice').classList.contains('is-visible')).toBe(true)
    expect(document.querySelector('.intent-notice-message').textContent).toBe(
      'Добавленная транзакция похожа на предыдущую: совпадают категория «Food» и сумма 150 ₽.'
    )
  })

  it('не показывает уведомление, если категория или сумма отличаются', () => {
    setupFormDOM()
    document.body.insertAdjacentHTML('beforeend', '<div id="similar-transaction-notice"></div>')
    const mgr = makeManagerForForm()
    mgr.db.readLatestTransaction = vi.fn((cb) => cb({ category: 'Food', amount: 151 }))
    mgr.setupTransactionForm()

    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))

    expect(document.getElementById('similar-transaction-notice').classList.contains('is-visible')).toBe(false)
  })

  it('после submit происходит переход на главную страницу', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    expect(mgr.navigation.showPage).toHaveBeenCalledWith('home')
  })

  it('submit увеличивает счётчик описания в кэше', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    expect(mgr.allDescriptions.get('Кофе')).toBe(1)
    expect(Storage.saveDescriptions).toHaveBeenCalledWith(mgr.allDescriptions)
  })

  it('после submit очищаются теги', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    expect(mgr.ui.clearTags).toHaveBeenCalled()
  })

  it('после submit вызывается initDefaultTag с текущим дефолтным тегом', () => {
    setupFormDOM()
    Storage.getDefaultTag.mockReturnValue('еда')
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    expect(mgr.ui.initDefaultTag).toHaveBeenCalledWith('еда')
  })

  it('после submit с defaultRate восстанавливает rate-select в значение по умолчанию', () => {
    setupFormDOM()
    Storage.getDefaultRate.mockReturnValue('waste')
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('rate-select').value = 'good'
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    expect(document.getElementById('rate-select').value).toBe('waste')
  })

  it('после submit без defaultRate rate-select возвращается к значению "ok"', () => {
    setupFormDOM()
    Storage.getDefaultRate.mockReturnValue('')
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('rate-select').value = 'good'
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    expect(document.getElementById('rate-select').value).toBe('ok')
  })

  it('при наличии текста в поле тега кнопка "+" нажимается автоматически', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    const addTagSpy = vi.fn()
    document.getElementById('add-tag').addEventListener('click', addTagSpy)
    document.getElementById('tag-input').value = 'snack'
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    expect(addTagSpy).toHaveBeenCalled()
  })

  it('при пустых дате и времени транзакция получает текущий момент', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    const before = Date.now()
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    const after = Date.now()
    const [tx] = mgr.db.addTransaction.mock.calls[0]
    expect(tx.date).toBeGreaterThanOrEqual(before)
    expect(tx.date).toBeLessThanOrEqual(after)
  })

  it('заполненная дата используется в транзакции (время — текущее)', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('date-input').value = '2026-06-09'
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    const [tx] = mgr.db.addTransaction.mock.calls[0]
    const d = new Date(tx.date)
    expect(d.getFullYear()).toBe(2026)
    expect(d.getMonth()).toBe(5)
    expect(d.getDate()).toBe(9)
  })

  it('заполненные дата и время используются в транзакции', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('date-input').value = '2026-06-09'
    document.getElementById('time-input').value = '14:30'
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    const [tx] = mgr.db.addTransaction.mock.calls[0]
    expect(tx.date).toBe(new Date(2026, 5, 9, 14, 30, 0, 0).getTime())
  })

  it('заполненное только время даёт сегодняшнюю дату с этим временем', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('time-input').value = '08:15'
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    const [tx] = mgr.db.addTransaction.mock.calls[0]
    const d = new Date(tx.date)
    const today = new Date()
    expect(d.getDate()).toBe(today.getDate())
    expect(d.getHours()).toBe(8)
    expect(d.getMinutes()).toBe(15)
  })

  it('кнопка −1 при пустой дате ставит вчерашний день', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('date-minus').dispatchEvent(new Event('click'))
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    const pad = (n) => String(n).padStart(2, '0')
    const expected = `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`
    expect(document.getElementById('date-input').value).toBe(expected)
  })

  it('кнопки −1/+1 сдвигают уже выбранную дату на день', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    const dateInput = document.getElementById('date-input')
    dateInput.value = '2026-06-01'
    document.getElementById('date-minus').dispatchEvent(new Event('click'))
    expect(dateInput.value).toBe('2026-05-31')
    document.getElementById('date-plus').dispatchEvent(new Event('click'))
    document.getElementById('date-plus').dispatchEvent(new Event('click'))
    expect(dateInput.value).toBe('2026-06-02')
  })

  it('кнопки −1/+1 сдвигают уже выбранное время на час, не трогая дату', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    const timeInput = document.getElementById('time-input')
    document.getElementById('date-input').value = '2026-06-09'
    timeInput.value = '14:30'
    document.getElementById('time-minus').dispatchEvent(new Event('click'))
    expect(timeInput.value).toBe('13:30')
    document.getElementById('time-plus').dispatchEvent(new Event('click'))
    document.getElementById('time-plus').dispatchEvent(new Event('click'))
    expect(timeInput.value).toBe('15:30')
    expect(document.getElementById('date-input').value).toBe('2026-06-09')
  })

  it('кнопки времени через полночь не меняют дату', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    const timeInput = document.getElementById('time-input')
    document.getElementById('date-input').value = '2026-06-09'
    timeInput.value = '23:45'
    document.getElementById('time-plus').dispatchEvent(new Event('click'))
    expect(timeInput.value).toBe('00:45')
    expect(document.getElementById('date-input').value).toBe('2026-06-09')
  })

  it('кнопка −1 времени при пустом значении отталкивается от текущего момента', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('time-minus').dispatchEvent(new Event('click'))
    expect(document.getElementById('time-input').value).toMatch(/^\d{2}:\d{2}$/)
  })

  it('после submit поля даты и времени заполняются текущим моментом', () => {
    setupFormDOM()
    const mgr = makeManagerForForm()
    mgr.setupTransactionForm()
    document.getElementById('date-input').value = '2026-06-09'
    document.getElementById('time-input').value = '14:30'
    document.getElementById('transaction-form').dispatchEvent(new Event('submit', { cancelable: true }))
    const now = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    expect(document.getElementById('date-input').value)
      .toBe(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`)
    expect(document.getElementById('time-input').value).toMatch(/^\d{2}:\d{2}$/)
  })
})

describe('TransactionManager.setupLimitSelect — выбор периода', () => {
  const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8')
  const home = new DOMParser().parseFromString(html, 'text/html').getElementById('home-page')

  function setupLimitDOM() {
    document.body.replaceChildren(home.cloneNode(true))
  }

  function makeManagerForLimit(limit = 'all') {
    Storage.getLimit.mockReturnValue(limit)
    const db = { init: vi.fn(() => Promise.resolve()) }
    const ui = {
      clearTags: vi.fn(),
      clearTagsToRemove: vi.fn(),
      getTags: vi.fn(() => []),
      getTagsToRemove: vi.fn(() => new Set()),
    }
    const modal = { open: vi.fn(), close: vi.fn() }
    const navigation = { showPage: vi.fn() }
    const mgr = new TransactionManager(db, ui, modal, navigation)
    vi.spyOn(mgr, 'singleLoadTransactionsRender').mockImplementation(() => {})
    return mgr
  }

  it('устанавливает начальное значение select из Storage', () => {
    setupLimitDOM()
    const mgr = makeManagerForLimit('month')
    mgr.setupLimitSelect()
    expect(document.getElementById('transactions-limit').value).toBe('month')
  })

  it('при начальном значении "custom" блок с датами виден сразу', () => {
    setupLimitDOM()
    const mgr = makeManagerForLimit('custom')
    mgr.setupLimitSelect()
    expect(document.getElementById('custom-period-inputs').style.display).toBe('flex')
  })

  it('изменение периода сохраняется в Storage', () => {
    setupLimitDOM()
    const mgr = makeManagerForLimit()
    mgr.setupLimitSelect()
    const select = document.getElementById('transactions-limit')
    select.value = 'week'
    select.dispatchEvent(new Event('change'))
    expect(Storage.setLimit).toHaveBeenCalledWith('week')
  })

  it('выбор "custom" показывает блок с датами', () => {
    setupLimitDOM()
    const mgr = makeManagerForLimit()
    mgr.setupLimitSelect()
    const select = document.getElementById('transactions-limit')
    select.value = 'custom'
    select.dispatchEvent(new Event('change'))
    expect(document.getElementById('custom-period-inputs').style.display).toBe('flex')
  })

  it('переключение с "custom" на другой период скрывает блок с датами', () => {
    setupLimitDOM()
    const mgr = makeManagerForLimit('custom')
    mgr.setupLimitSelect()
    const select = document.getElementById('transactions-limit')
    select.value = 'month'
    select.dispatchEvent(new Event('change'))
    expect(document.getElementById('custom-period-inputs').style.display).toBe('none')
  })

  it('изменение периода (не custom) перезагружает список транзакций', () => {
    setupLimitDOM()
    const mgr = makeManagerForLimit()
    mgr.setupLimitSelect()
    const select = document.getElementById('transactions-limit')
    select.value = 'week'
    select.dispatchEvent(new Event('change'))
    expect(mgr.singleLoadTransactionsRender).toHaveBeenCalled()
  })

  it('при наличии default tag добавляется опция с его именем', () => {
    setupLimitDOM()
    Storage.getDefaultTag.mockReturnValue('еда')
    const mgr = makeManagerForLimit()
    mgr.setupLimitSelect()
    const option = document.getElementById('transactions-limit').querySelector('option[value="default-tag"]')
    expect(option).not.toBeNull()
    expect(option.textContent).toBe('еда')
  })

  it('опция default-tag вставляется перед опцией custom', () => {
    setupLimitDOM()
    Storage.getDefaultTag.mockReturnValue('еда')
    const mgr = makeManagerForLimit()
    mgr.setupLimitSelect()
    const options = Array.from(document.getElementById('transactions-limit').options).map(o => o.value)
    expect(options.indexOf('default-tag')).toBeLessThan(options.indexOf('custom'))
  })

  it('без default tag опция default-tag не добавляется', () => {
    setupLimitDOM()
    Storage.getDefaultTag.mockReturnValue('')
    const mgr = makeManagerForLimit()
    mgr.setupLimitSelect()
    expect(document.getElementById('transactions-limit').querySelector('option[value="default-tag"]')).toBeNull()
  })

  it('выбор "custom" заполняет поле конечной даты сегодняшним числом если оно пустое', () => {
    setupLimitDOM()
    const mgr = makeManagerForLimit()
    mgr.setupLimitSelect()
    const select = document.getElementById('transactions-limit')
    select.value = 'custom'
    select.dispatchEvent(new Event('change'))
    const today = toDateInputValue(new Date())
    expect(document.getElementById('custom-end-date').value).toBe(today)
  })

  it('выбор "custom" не перезаписывает конечную дату если она уже задана', () => {
    setupLimitDOM()
    document.getElementById('custom-end-date').value = '2024-01-15'
    const mgr = makeManagerForLimit()
    mgr.setupLimitSelect()
    const select = document.getElementById('transactions-limit')
    select.value = 'custom'
    select.dispatchEvent(new Event('change'))
    expect(document.getElementById('custom-end-date').value).toBe('2024-01-15')
  })

  it('при начальном значении "custom" и пустой конечной дате — заполняет сегодняшней датой', () => {
    setupLimitDOM()
    const mgr = makeManagerForLimit('custom')
    mgr.setupLimitSelect()
    const today = toDateInputValue(new Date())
    expect(document.getElementById('custom-end-date').value).toBe(today)
  })

  it('при начальном значении "custom" и уже заполненной конечной дате — не меняет её', () => {
    setupLimitDOM()
    document.getElementById('custom-end-date').value = '2024-06-01'
    const mgr = makeManagerForLimit('custom')
    mgr.setupLimitSelect()
    expect(document.getElementById('custom-end-date').value).toBe('2024-06-01')
  })

  it('если лимит "default-tag" но тег не задан — сбрасывается на "all"', () => {
    setupLimitDOM()
    Storage.getDefaultTag.mockReturnValue('')
    const mgr = makeManagerForLimit('default-tag')
    mgr.setupLimitSelect()
    expect(mgr.limit).toBe('all')
    expect(Storage.setLimit).toHaveBeenCalledWith('all')
  })
  describe('листание периодов', () => {
    const byId = id => document.getElementById(id)
    const change = (id, value) => {
      byId(id).value = value
      byId(id).dispatchEvent(new Event('change'))
    }
    let mgr

    beforeEach(() => {
      setupLimitDOM()
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2024, 2, 31, 0, 30))
      vi.stubGlobal('IDBKeyRange', IDBKeyRange)
      Storage.getLimit.mockReturnValue('month')
      Storage.getDefaultTag.mockReturnValue('lunch')
      Storage.getChartTarget.mockReturnValue('category')
      const rows = [
        { ...sampleTransactions[0], date: +new Date(2024, 1, 1) },
        { ...sampleTransactions[1], date: +new Date(2024, 2, 1) - 1 },
        { ...sampleTransactions[2], date: +new Date(2024, 2, 1) },
      ]
      mgr = makeManager()
      mgr.db.readOnlyTransaction = ([cb]) => cb([...rows])
      mgr.db.readOnlyTransactionByDate = ([cb], range) => cb(rows.filter(t => range.includes(t.date)))
      mgr.singleLoadTransactionsRender()
      mgr.setupLimitSelect()
      mgr.setupChartTargetSelect()
    })

    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
      document.body.replaceChildren()
    })

    function touch(target, type, points, ended = []) {
      const touches = list => list.map(([clientX, clientY], identifier) => ({ clientX, clientY, identifier }))
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.assign(event, { touches: touches(points), changedTouches: touches(ended) })
      target.dispatchEvent(event)
      return event
    }

    function swipe(target, dx, dy = 0) {
      touch(target, 'touchstart', [[160, 200]])
      const end = [[160 + dx, 200 + dy]]
      touch(target, 'touchmove', end)
      return touch(target, 'touchend', [], end)
    }

    it('свайп вправо по записи открывает предыдущий месяц, влево по графику — следующий', () => {
      const row = document.querySelector('.transaction-li strong')
      expect(swipe(row, 100, 8).defaultPrevented).toBe(true)
      expect(byId('period-label').textContent).toBe('Февраль 2024')
      expect(byId('balance').textContent).toBe('300')
      expect(swipe(byId('chart'), -120).defaultPrevented).toBe(true)
      expect(byId('period-label').textContent).toBe('Март 2024')
      expect(byId('balance').textContent).toBe('50')
    })

    describe('анимация смены периода', () => {
      let animations
      beforeEach(() => {
        animations = []
        Element.prototype.animate = function (frames, options) {
          const animation = { target: this, frames, options, cancel: vi.fn() }
          animations.push(animation)
          return animation
        }
        vi.stubGlobal('matchMedia', () => ({ matches: false }))
      })

      afterEach(() => {
        delete Element.prototype.animate
      })

      it.each([
        ['свайп вправо', () => swipe(byId('period-label'), 100), 1, 'Февраль 2024', '300'],
        ['стрелка назад', () => byId('period-prev').click(), 1, 'Февраль 2024', '300'],
        ['свайп влево', () => swipe(byId('period-label'), -100), -1, 'Апрель 2024', '0'],
        ['стрелка вперёд', () => byId('period-next').click(), -1, 'Апрель 2024', '0'],
      ])(
        '%s — старый период уходит, новый входит с другой стороны',
        (_, move, sign, label, amount) => {
          move()
          expect(animations.map(a => a.target)).toEqual([
            document.querySelector('.balance'), byId('period-label').parentElement, byId('period-results'),
          ])
          expect(byId('period-label').textContent).toBe('Март 2024')
          expect(byId('balance').textContent).toBe('50')
          for (const { frames, options } of animations) {
            expect(options.duration).toBe(100)
            expect(frames[1].transform).toBe(`translateX(${sign * 24}px)`)
            expect(frames[1].opacity).toBe(0)
          }
          animations[0].onfinish()
          expect(byId('period-label').textContent).toBe(label)
          expect(byId('balance').textContent).toBe(amount)
          expect(updateCharts).toHaveBeenLastCalledWith(expect.any(Object), 'pie', false)
          expect(animations).toHaveLength(6)
          for (const { frames, options } of animations.slice(3)) {
            expect(options.duration).toBe(210)
            expect(frames[0].transform).toBe(`translateX(${-sign * 32}px)`)
            expect(frames[1]).toEqual({ transform: 'translateX(0)', opacity: 1 })
          }
        }
      )

      it('повторный свайп отменяет прежний переход, стрелка прерывает появление', () => {
        swipe(byId('period-label'), 100)
        swipe(byId('period-label'), 100)
        expect(animations[0].cancel).toHaveBeenCalled()
        animations[0].onfinish()
        expect(byId('period-label').textContent).toBe('Март 2024')
        animations[3].onfinish()
        expect(byId('period-label').textContent).toBe('Январь 2024')
        byId('period-next').click()
        expect(animations[6].cancel).toHaveBeenCalled()
        expect(byId('period-label').textContent).toBe('Январь 2024')
        animations[9].onfinish()
        expect(byId('period-label').textContent).toBe('Февраль 2024')
        expect(animations).toHaveLength(15)
      })

      it('два быстрых нажатия стрелки не дают первому переходу подменить второй', () => {
        byId('period-prev').click()
        byId('period-prev').click()
        expect(animations[0].cancel).toHaveBeenCalled()
        animations[3].onfinish()
        animations[0].onfinish()
        expect(byId('period-label').textContent).toBe('Январь 2024')
        expect(byId('balance').textContent).toBe('0')
      })

      it('ждёт данные до начала анимации и игнорирует запоздавший ответ после смены направления', () => {
        const reads = []
        mgr.db.readOnlyTransactionByDate = ([cb]) => reads.push(cb)
        byId('period-prev').click()
        swipe(byId('period-label'), -100)
        expect(animations).toHaveLength(0)
        expect(byId('balance').textContent).toBe('50')
        reads[1]([sampleTransactions[2]])
        reads[0](sampleTransactions.slice(0, 2))
        expect(animations).toHaveLength(3)
        animations[0].onfinish()
        expect(byId('period-label').textContent).toBe('Март 2024')
        expect(byId('balance').textContent).toBe('50')
        expect(byId('period-current').hidden).toBe(true)
      })

      it('смена фильтра во время анимации отменяет переход и сохраняет новую выборку', () => {
        byId('period-prev').click()
        change('transactions-limit', 'all')
        expect(animations.every(animation => animation.cancel.mock.calls.length === 1)).toBe(true)
        animations[0].onfinish()
        expect(animations).toHaveLength(3)
        expect(byId('period-navigation').hidden).toBe(true)
        expect(byId('balance').textContent).toBe('350')
        expect(document.querySelectorAll('.transaction-li')).toHaveLength(3)
      })

      it('при уменьшении движения переключает сразу, без анимации страницы и графика', () => {
        vi.stubGlobal('matchMedia', query => ({ matches: query === '(prefers-reduced-motion: reduce)' }))
        swipe(byId('period-label'), 100)
        expect(animations).toHaveLength(0)
        expect(byId('period-label').textContent).toBe('Февраль 2024')
        expect(updateCharts).toHaveBeenLastCalledWith({ Food: 300 }, 'pie', false)
        byId('period-next').click()
        expect(animations).toHaveLength(0)
        expect(byId('period-label').textContent).toBe('Март 2024')
        expect(updateCharts).toHaveBeenLastCalledWith({ Transport: 50 }, 'pie', false)
      })
    })

    it('свайп по подписи сдвигает произвольный период на его длину', () => {
      change('transactions-limit', 'custom')
      change('custom-start-date', '2024-03-30')
      swipe(byId('period-label'), -90)
      expect(byId('custom-start-date').value).toBe('2024-04-01')
      expect(byId('custom-end-date').value).toBe('2024-04-02')
    })

    it('не перехватывает нажатия, диагональные движения, прокрутку, отмену и мультитач', () => {
      const page = byId('home-page')
      for (const [dx, dy] of [[0, 0], [24, 2], [80, 75], [12, 100]]) {
        expect(swipe(page, dx, dy).defaultPrevented).toBe(false)
      }
      touch(page, 'touchstart', [[100, 100]])
      expect(touch(page, 'touchmove', [[105, 130]]).defaultPrevented).toBe(false)
      touch(page, 'touchend', [], [[210, 135]])
      touch(page, 'touchstart', [[100, 100]])
      touch(page, 'touchcancel', [])
      touch(page, 'touchend', [], [[200, 100]])
      touch(page, 'touchstart', [[100, 100]])
      touch(page, 'touchstart', [[100, 100], [150, 100]])
      touch(page, 'touchend', [[100, 100]], [[150, 100]])
      touch(page, 'touchend', [], [[200, 100]])
      expect(byId('period-label').textContent).toBe('Март 2024')
      expect(updateCharts).toHaveBeenCalledTimes(1)
    })

    it('оставляет жесты увеличенному графику, элементам управления и фильтрам без дат', () => {
      document.querySelector('.chart-viewport').classList.add('chart-viewport--zoomed')
      for (const id of ['chart', 'transactions-limit', 'period-prev']) {
        expect(swipe(byId(id), 100).defaultPrevented).toBe(false)
      }
      expect(byId('period-label').textContent).toBe('Март 2024')
      for (const limit of ['all', 'default-tag', 'custom']) {
        change('transactions-limit', limit)
        expect(swipe(byId('home-page'), -100).defaultPrevented).toBe(false)
      }
    })

    it('включает обе границы месяца в список, сумму, график и выборку для экспорта', () => {
      expect(byId('period-label').textContent).toBe('Март 2024')
      expect(byId('period-current').hidden).toBe(true)
      byId('period-prev').click()
      expect(byId('period-label').textContent).toBe('Февраль 2024')
      expect(byId('period-current').hidden).toBe(false)
      expect(byId('balance').textContent).toBe('300')
      expect(document.querySelectorAll('.transaction-li')).toHaveLength(2)
      expect(updateCharts).toHaveBeenLastCalledWith({ Food: 300 }, 'pie', false)
      change('chart-target', 'rate')
      expect(byId('balance').textContent).toBe('300')
      const exported = vi.fn()
      mgr.readTransactionsForCurrentLimit(exported)
      expect(exported.mock.calls[0][0].map(t => t.id)).toEqual([1, 2])
      byId('period-next').click()
      expect(byId('period-current').hidden).toBe(true)
      expect(byId('balance').textContent).toBe('50')
    })

    it('при быстром листании запоздавший ответ не заменяет выбранный период', () => {
      const pending = []
      mgr.db.readOnlyTransactionByDate = ([cb]) => pending.push(cb)
      byId('period-prev').click()
      byId('period-prev').click()
      pending[1]([])
      pending[0](sampleTransactions)
      expect(byId('period-label').textContent).toBe('Январь 2024')
      expect(byId('balance').textContent).toBe('0')
      expect(byId('transactions').textContent).toContain('Нет записей по выбранному фильтру')
    })

    it('возвращается из пустого будущего периода и сбрасывает сдвиг при смене фильтра', () => {
      byId('period-next').click()
      expect(byId('period-label').textContent).toBe('Апрель 2024')
      expect(byId('empty-state-demo-btn')).toBeNull()
      byId('period-current').click()
      expect(byId('balance').textContent).toBe('50')
      byId('period-prev').click()
      change('transactions-limit', 'day')
      expect(byId('period-label').textContent).toContain('31 марта')
      for (const limit of ['all', 'default-tag']) {
        change('transactions-limit', limit)
        expect(byId('period-navigation').hidden).toBe(true)
      }
    })

    it('сдвигает обе произвольные даты на длину диапазона и скрывает стрелки при ошибке', () => {
      change('transactions-limit', 'custom')
      expect(byId('period-navigation').hidden).toBe(true)
      expect(byId('custom-end-date').value).toBe('2024-03-31')
      change('custom-start-date', '2024-03-01')
      change('custom-end-date', '2024-03-03')
      expect(byId('period-navigation').hidden).toBe(false)
      byId('period-prev').click()
      expect(byId('custom-start-date').value).toBe('2024-02-27')
      expect(byId('custom-end-date').value).toBe('2024-02-29')
      expect(byId('balance').textContent).toBe('200')
      byId('period-next').click()
      expect(byId('balance').textContent).toBe('50')
      change('custom-end-date', '2024-02-28')
      expect(byId('period-error').hidden).toBe(false)
      expect(byId('period-navigation').hidden).toBe(true)
      change('custom-end-date', '2024-03-01')
      expect(byId('period-error').hidden).toBe(true)
      expect(byId('period-navigation').hidden).toBe(false)
    })
  })

})

describe('TransactionManager.singleLoadTransactionsRender — фильтр по default tag', () => {
  function makeManagerForRender(limit, defaultTag = '') {
    Storage.getLimit.mockReturnValue(limit)
    Storage.getDefaultTag.mockReturnValue(defaultTag)
    const db = {
      init: vi.fn(() => Promise.resolve()),
      readOnlyTransaction: vi.fn((callbacks) => { callbacks[0](sampleTransactions) }),
      readOnlyTransactionByDate: vi.fn(),
    }
    const ui = {
      clearTags: vi.fn(),
      clearTagsToRemove: vi.fn(),
      getTags: vi.fn(() => []),
      getTagsToRemove: vi.fn(() => new Set()),
    }
    const mgr = new TransactionManager(db, ui, { open: vi.fn(), close: vi.fn() }, { showPage: vi.fn() })
    vi.spyOn(mgr, 'loadTransactions').mockImplementation(() => {})
    return mgr
  }

  it('при лимите "default-tag" вызывает readOnlyTransaction, а не readOnlyTransactionByDate', () => {
    const mgr = makeManagerForRender('default-tag', 'lunch')
    mgr.singleLoadTransactionsRender()
    expect(mgr.db.readOnlyTransaction).toHaveBeenCalled()
    expect(mgr.db.readOnlyTransactionByDate).not.toHaveBeenCalled()
  })

  it('при лимите "default-tag" передаёт в loadTransactions только транзакции с нужным тегом', () => {
    const mgr = makeManagerForRender('default-tag', 'lunch')
    mgr.singleLoadTransactionsRender()
    const [filtered] = mgr.loadTransactions.mock.calls[0]
    // sampleTransactions: id=1 имеет ['lunch','cafe'], id=2 — ['dinner'], id=3 — []
    expect(filtered).toHaveLength(1)
    expect(filtered[0].id).toBe(1)
  })

  it('при лимите "default-tag" и теге "dinner" возвращает правильную транзакцию', () => {
    const mgr = makeManagerForRender('default-tag', 'dinner')
    mgr.singleLoadTransactionsRender()
    const [filtered] = mgr.loadTransactions.mock.calls[0]
    expect(filtered).toHaveLength(1)
    expect(filtered[0].id).toBe(2)
  })

  it('если тег не задан и лимит "default-tag" — сбрасывает лимит на "all"', () => {
    const mgr = makeManagerForRender('default-tag', '')
    mgr.singleLoadTransactionsRender()
    expect(mgr.limit).toBe('all')
    expect(Storage.setLimit).toHaveBeenCalledWith('all')
  })

  it('если тег не задан и лимит "default-tag" — всё равно загружает транзакции (через "all")', () => {
    const mgr = makeManagerForRender('default-tag', '')
    mgr.singleLoadTransactionsRender()
    expect(mgr.db.readOnlyTransaction).toHaveBeenCalled()
  })
})

describe('TransactionManager.readTransactionsForCurrentLimit — выборка без рендера', () => {
  function makeManager(limit, defaultTag = '') {
    Storage.getLimit.mockReturnValue(limit)
    Storage.getDefaultTag.mockReturnValue(defaultTag)
    const db = {
      init: vi.fn(() => Promise.resolve()),
      readOnlyTransaction: vi.fn((callbacks) => { callbacks[0](sampleTransactions) }),
      readOnlyTransactionByDate: vi.fn((callbacks) => { callbacks[0](sampleTransactions) }),
    }
    const mgr = new TransactionManager(db, {}, { open: vi.fn(), close: vi.fn() }, { showPage: vi.fn() })
    vi.spyOn(mgr, 'loadTransactions').mockImplementation(() => {})
    return mgr
  }

  it('передаёт транзакции в колбэк и НЕ вызывает loadTransactions', () => {
    const mgr = makeManager('all')
    const cb = vi.fn()
    mgr.readTransactionsForCurrentLimit(cb)
    expect(cb).toHaveBeenCalledWith(sampleTransactions)
    expect(mgr.loadTransactions).not.toHaveBeenCalled()
  })

  it('при лимите-периоде читает через readOnlyTransactionByDate', () => {
    vi.stubGlobal('IDBKeyRange', { bound: vi.fn(() => ({})) })
    const mgr = makeManager('day')
    const cb = vi.fn()
    mgr.readTransactionsForCurrentLimit(cb)
    expect(mgr.db.readOnlyTransactionByDate).toHaveBeenCalled()
    expect(cb).toHaveBeenCalledWith(sampleTransactions)
    vi.unstubAllGlobals()
  })

  it('при лимите "default-tag" фильтрует по тегу', () => {
    const mgr = makeManager('default-tag', 'lunch')
    const cb = vi.fn()
    mgr.readTransactionsForCurrentLimit(cb)
    const [filtered] = cb.mock.calls[0]
    expect(filtered).toHaveLength(1)
    expect(filtered[0].id).toBe(1)
  })

  it('при лимите "default-tag" без тега сбрасывает лимит на "all" до вызова колбэка', () => {
    const mgr = makeManager('default-tag', '')
    let limitInCallback = null
    mgr.readTransactionsForCurrentLimit(() => { limitInCallback = mgr.limit })
    expect(limitInCallback).toBe('all')
    expect(Storage.setLimit).toHaveBeenCalledWith('all')
  })
})

describe('TransactionManager.getTagStats — статистика по тегу', () => {
  const statsTransactions = [
    { id: 1, description: 'A', amount: 100, category: 'Food', rate: 'ok', tags: ['lunch', 'cafe'], date: 1000 },
    { id: 2, description: 'B', amount: 200, category: 'Food', rate: 'waste', tags: ['dinner'], date: 2000 },
    { id: 3, description: 'C', amount: 50, category: 'Transport', rate: 'ok', tags: ['lunch'], date: 3000 },
    { id: 4, description: 'D', amount: 80, category: 'Food', rate: 'ok', tags: [], date: 4000 },
  ]

  function makeManagerForStats(txs) {
    const db = {
      init: vi.fn(() => Promise.resolve()),
      readOnlyTransaction: vi.fn((callbacks) => callbacks[0](txs)),
    }
    const ui = { clearTags: vi.fn(), clearTagsToRemove: vi.fn(), getTags: vi.fn(() => []), getTagsToRemove: vi.fn(() => new Set()) }
    return new TransactionManager(db, ui, { open: vi.fn(), close: vi.fn() }, { showPage: vi.fn() })
  }

  it('возвращает правильное количество транзакций с тегом', () => {
    const mgr = makeManagerForStats(statsTransactions)
    let count
    mgr.getTagStats('lunch', (c) => { count = c })
    expect(count).toBe(2)
  })

  it('возвращает правильную сумму транзакций с тегом', () => {
    const mgr = makeManagerForStats(statsTransactions)
    let total
    mgr.getTagStats('lunch', (_, t) => { total = t })
    expect(total).toBe(150) // 100 + 50
  })

  it('работает корректно для тега с одной транзакцией', () => {
    const mgr = makeManagerForStats(statsTransactions)
    let count, total
    mgr.getTagStats('dinner', (c, t) => { count = c; total = t })
    expect(count).toBe(1)
    expect(total).toBe(200)
  })

  it('возвращает 0 и 0 для несуществующего тега', () => {
    const mgr = makeManagerForStats(statsTransactions)
    let count, total
    mgr.getTagStats('нет', (c, t) => { count = c; total = t })
    expect(count).toBe(0)
    expect(total).toBe(0)
  })

  it('не учитывает транзакции без совпадающего тега', () => {
    const mgr = makeManagerForStats(statsTransactions)
    let count
    mgr.getTagStats('cafe', (c) => { count = c })
    expect(count).toBe(1)
  })
})

describe('TransactionManager.renameTag — переименование тега', () => {
  const renameTransactions = [
    { id: 1, description: 'A', amount: 100, category: 'Food', rate: 'ok', tags: ['lunch', 'cafe'], date: 1000 },
    { id: 2, description: 'B', amount: 200, category: 'Food', rate: 'waste', tags: ['dinner'], date: 2000 },
    { id: 3, description: 'C', amount: 50, category: 'Transport', rate: 'ok', tags: ['lunch'], date: 3000 },
  ]

  function makeManagerForRename(txs) {
    const db = {
      init: vi.fn(() => Promise.resolve()),
      readOnlyTransaction: vi.fn((callbacks) => callbacks[0](txs)),
      updateTransaction: vi.fn((_tx, cb) => cb && cb()),
    }
    const ui = { clearTags: vi.fn(), clearTagsToRemove: vi.fn(), getTags: vi.fn(() => []), getTagsToRemove: vi.fn(() => new Set()) }
    const mgr = new TransactionManager(db, ui, { open: vi.fn(), close: vi.fn() }, { showPage: vi.fn() })
    mgr.allTags = new Map([['lunch', 2], ['cafe', 1], ['dinner', 1]])
    vi.spyOn(mgr, 'singleLoadTransactionsRender').mockImplementation(() => {})
    return mgr
  }

  it('вызывает updateTransaction для каждой транзакции с тегом', () => {
    const mgr = makeManagerForRename(renameTransactions)
    mgr.renameTag('lunch', 'brunch', vi.fn())
    expect(mgr.db.updateTransaction).toHaveBeenCalledTimes(2)
  })

  it('не трогает транзакции без переименовываемого тега', () => {
    const mgr = makeManagerForRename(renameTransactions)
    mgr.renameTag('dinner', 'supper', vi.fn())
    expect(mgr.db.updateTransaction).toHaveBeenCalledTimes(1)
    const [updated] = mgr.db.updateTransaction.mock.calls[0]
    expect(updated.id).toBe(2)
  })

  it('заменяет старый тег на новый в массиве тегов', () => {
    const mgr = makeManagerForRename(renameTransactions)
    mgr.renameTag('lunch', 'brunch', vi.fn())
    const allUpdatedTags = mgr.db.updateTransaction.mock.calls.map(([tx]) => tx.tags)
    allUpdatedTags.forEach(tags => {
      expect(tags).toContain('brunch')
      expect(tags).not.toContain('lunch')
    })
  })

  it('сохраняет остальные теги транзакции нетронутыми', () => {
    const mgr = makeManagerForRename(renameTransactions)
    mgr.renameTag('lunch', 'brunch', vi.fn())
    const tx1 = mgr.db.updateTransaction.mock.calls.find(([tx]) => tx.id === 1)?.[0]
    expect(tx1.tags).toContain('cafe')
  })

  it('удаляет старый тег из allTags', () => {
    const mgr = makeManagerForRename(renameTransactions)
    mgr.renameTag('lunch', 'brunch', vi.fn())
    expect(mgr.allTags.has('lunch')).toBe(false)
  })

  it('добавляет новый тег в allTags с корректным счётчиком', () => {
    const mgr = makeManagerForRename(renameTransactions)
    mgr.renameTag('lunch', 'brunch', vi.fn())
    expect(mgr.allTags.get('brunch')).toBe(2)
  })

  it('при слиянии с существующим тегом суммирует счётчики', () => {
    const mgr = makeManagerForRename(renameTransactions)
    mgr.renameTag('lunch', 'cafe', vi.fn())
    expect(mgr.allTags.get('cafe')).toBe(3) // 1 (cafe) + 2 (lunch)
    expect(mgr.allTags.has('lunch')).toBe(false)
  })

  it('дедуплицирует теги если транзакция уже содержала новый тег', () => {
    const txWithBoth = [{ id: 1, description: 'A', amount: 100, category: 'Food', rate: 'ok', tags: ['lunch', 'cafe'], date: 1000 }]
    const mgr = makeManagerForRename(txWithBoth)
    mgr.allTags = new Map([['lunch', 1], ['cafe', 1]])
    mgr.renameTag('lunch', 'cafe', vi.fn())
    const [updated] = mgr.db.updateTransaction.mock.calls[0]
    expect(updated.tags.filter(t => t === 'cafe').length).toBe(1)
  })

  it('сохраняет обновлённые теги в Storage', () => {
    const mgr = makeManagerForRename(renameTransactions)
    mgr.renameTag('lunch', 'brunch', vi.fn())
    expect(Storage.saveTags).toHaveBeenCalledWith(mgr.allTags)
  })

  it('вызывает singleLoadTransactionsRender после всех обновлений', () => {
    const mgr = makeManagerForRename(renameTransactions)
    mgr.renameTag('lunch', 'brunch', vi.fn())
    expect(mgr.singleLoadTransactionsRender).toHaveBeenCalledTimes(1)
  })

  it('вызывает onComplete после завершения всех обновлений', () => {
    const mgr = makeManagerForRename(renameTransactions)
    const onComplete = vi.fn()
    mgr.renameTag('lunch', 'brunch', onComplete)
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('сразу вызывает onComplete если нет транзакций с указанным тегом', () => {
    const mgr = makeManagerForRename(renameTransactions)
    const onComplete = vi.fn()
    mgr.renameTag('несуществующий', 'новый', onComplete)
    expect(mgr.db.updateTransaction).not.toHaveBeenCalled()
    expect(onComplete).toHaveBeenCalled()
  })

  it('не вызывает singleLoadTransactionsRender если нечего обновлять', () => {
    const mgr = makeManagerForRename(renameTransactions)
    mgr.renameTag('несуществующий', 'новый', vi.fn())
    expect(mgr.singleLoadTransactionsRender).not.toHaveBeenCalled()
  })
})

describe('TransactionManager.setupChartTargetSelect — выбор разбивки графика', () => {
  function setupChartTargetDOM() {
    document.body.innerHTML = `
      <select id="chart-target">
        <option value="category">Категория</option>
        <option value="rate">Рейтинг</option>
        <option value="tags">Теги</option>
      </select>
    `
  }

  function makeManagerForChartTarget(chartTarget = 'category') {
    Storage.getChartTarget.mockReturnValue(chartTarget)
    const db = { init: vi.fn(() => Promise.resolve()) }
    const ui = {
      clearTags: vi.fn(),
      clearTagsToRemove: vi.fn(),
      getTags: vi.fn(() => []),
      getTagsToRemove: vi.fn(() => new Set()),
    }
    const modal = { open: vi.fn(), close: vi.fn() }
    const navigation = { showPage: vi.fn() }
    const mgr = new TransactionManager(db, ui, modal, navigation)
    vi.spyOn(mgr, 'singleLoadTransactionsRender').mockImplementation(() => {})
    return mgr
  }

  it('устанавливает начальное значение select из Storage', () => {
    setupChartTargetDOM()
    const mgr = makeManagerForChartTarget('rate')
    mgr.setupChartTargetSelect()
    expect(document.getElementById('chart-target').value).toBe('rate')
  })

  it('изменение цели сохраняется в Storage', () => {
    setupChartTargetDOM()
    const mgr = makeManagerForChartTarget()
    mgr.setupChartTargetSelect()
    const select = document.getElementById('chart-target')
    select.value = 'tags'
    select.dispatchEvent(new Event('change'))
    expect(Storage.setChartTarget).toHaveBeenCalledWith('tags')
  })

  it('изменение цели перезагружает список транзакций', () => {
    setupChartTargetDOM()
    const mgr = makeManagerForChartTarget()
    mgr.setupChartTargetSelect()
    const select = document.getElementById('chart-target')
    select.value = 'rate'
    select.dispatchEvent(new Event('change'))
    expect(mgr.singleLoadTransactionsRender).toHaveBeenCalled()
  })
})

describe('TransactionManager.getAllCategories / getAllTags', () => {
  it('getAllCategories возвращает allCategories', () => {
    const mgr = makeManager()
    mgr.loadAllCategories(sampleTransactions)
    expect(mgr.getAllCategories()).toBe(mgr.allCategories)
  })

  it('getAllTags возвращает allTags', () => {
    const mgr = makeManager()
    mgr.loadAllTags(sampleTransactions)
    expect(mgr.getAllTags()).toBe(mgr.allTags)
  })
})
