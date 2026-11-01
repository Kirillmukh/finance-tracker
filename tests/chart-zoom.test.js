import { readFileSync } from 'node:fs'
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest'
import { setupBarChartZoom } from '../js/chart-zoom.js'

let chart, viewport, surface, controls, controller
const button = action => controls.querySelector(`[data-chart-zoom="${action}"]`)

function touch(type, points) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'touches', { value: points.map(([clientX, clientY]) => ({ clientX, clientY })) })
  viewport.dispatchEvent(event)
  return event
}

function pointer(type, x) {
  const event = new Event(type, { bubbles: true })
  Object.assign(event, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x })
  viewport.dispatchEvent(event)
}

beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = readFileSync('index.html', 'utf8')
  viewport = document.querySelector('.chart-viewport')
  surface = document.querySelector('.chart-surface')
  controls = document.getElementById('chart-zoom-controls')
  Object.defineProperty(viewport, 'clientWidth', { value: 260 })
  viewport.getBoundingClientRect = () => ({ left: 0 })
  chart = { data: { labels: ['a', 'b', 'c', 'd'] }, resize: vi.fn() }
  controller = setupBarChartZoom(chart)
})

afterEach(() => {
  controller?.destroy()
  vi.useRealTimers()
})

describe('масштаб столбчатого графика', () => {
  it('увеличивает с сохранением центра, ограничивает масштаб и сбрасывает прокрутку', () => {
    expect(controls.hidden).toBe(false)
    expect(button('out').disabled).toBe(true)
    button('in').click()
    expect(surface.style.width).toBe('150%')
    expect(viewport.scrollLeft).toBe(65)
    expect(chart.resize).toHaveBeenCalled()
    for (let i = 0; i < 10; i++) button('in').click()
    expect(surface.style.width).toBe('800%')
    expect(button('in').disabled).toBe(true)
    button('reset').click()
    expect(surface.style.width).toBe('100%')
    expect(viewport.scrollLeft).toBe(0)
    expect(button('reset').disabled).toBe(true)
  })

  it('приближает двумя пальцами и сохраняет точку под ними при сдвиге', () => {
    touch('touchstart', [[80, 50], [180, 50]])
    const move = touch('touchmove', [[40, 50], [240, 50]])
    expect(move.defaultPrevented).toBe(true)
    expect(surface.style.width).toBe('200%')
    expect(viewport.scrollLeft).toBe(120)
    touch('touchmove', [[20, 50], [220, 50]])
    expect(viewport.scrollLeft).toBe(140)
    touch('touchend', [])
    expect(controller.shouldSuppressClick()).toBe(true)
    vi.advanceTimersByTime(401)
    expect(controller.shouldSuppressClick()).toBe(false)
  })

  it('оставляет прокрутку одним пальцем браузеру и не принимает свайп за клик', () => {
    button('in').click()
    expect(touch('touchstart', [[180, 50]]).defaultPrevented).toBe(false)
    expect(touch('touchmove', [[80, 50]]).defaultPrevented).toBe(false)
    expect(controller.shouldSuppressClick()).toBe(true)
  })

  it('перетаскивает график мышью и подавляет нажатие после перетаскивания', () => {
    button('in').click()
    pointer('pointerdown', 130)
    pointer('pointermove', 100)
    expect(viewport.scrollLeft).toBe(95)
    pointer('pointerup', 100)
    expect(controller.shouldSuppressClick()).toBe(true)
    expect(viewport.classList.contains('chart-viewport--dragging')).toBe(false)
  })

  it('сохраняет обычный клик мышью для фильтрации', () => {
    button('in').click()
    pointer('pointerdown', 130)
    pointer('pointermove', 132)
    pointer('pointerup', 132)
    expect(controller.shouldSuppressClick()).toBe(false)
  })

  it('не перехватывает обычное колесо, но увеличивает с Ctrl', () => {
    const scroll = new WheelEvent('wheel', { deltaY: -100, cancelable: true })
    viewport.dispatchEvent(scroll)
    expect(scroll.defaultPrevented).toBe(false)
    expect(surface.style.width).toBe('100%')
    const zoom = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, clientX: 130, cancelable: true })
    viewport.dispatchEvent(zoom)
    expect(zoom.defaultPrevented).toBe(true)
    expect(parseFloat(surface.style.width)).toBeGreaterThan(100)
  })

  it('управляется с клавиатуры', () => {
    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: '+' }))
    expect(surface.style.width).toBe('150%')
    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: '0' }))
    expect(surface.style.width).toBe('100%')
  })

  it('сбрасывает масштаб и блокирует увеличение, когда все столбцы скрыты', () => {
    button('in').click()
    chart.data.labels = []
    controller.reset()
    expect(surface.style.width).toBe('100%')
    expect(viewport.scrollLeft).toBe(0)
    expect(button('in').disabled).toBe(true)
    expect(button('out').disabled).toBe(true)
  })

  it('очищает оформление и обработчики при смене графика', () => {
    button('in').click()
    controller.destroy()
    expect(controls.hidden).toBe(true)
    expect(surface.style.width).toBe('')
    expect(viewport.closest('.chart-container').classList.contains('chart-container--bar')).toBe(false)
    button('in').click()
    expect(surface.style.width).toBe('')
    controller = null
  })
})
