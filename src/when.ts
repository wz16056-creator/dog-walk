const WEEK = ["日", "一", "二", "三", "四", "五", "六"]

type Mode = "datetime" | "time"

type OpenState = {
  input: HTMLInputElement
  face: HTMLButtonElement
  mode: Mode
  view: Date
}

let open: OpenState | null = null
let pop: HTMLElement | null = null

export function enhanceWhen(): void {
  document.querySelectorAll<HTMLInputElement>("input[data-when]").forEach(enhanceInput)
}

export function refreshWhen(id: string): void {
  const input = document.getElementById(id)
  if (!(input instanceof HTMLInputElement)) return
  const face = input.parentElement?.querySelector<HTMLButtonElement>(".when-face")
  if (face) face.textContent = labelOf(input.value, modeOf(input))
}

function modeOf(input: HTMLInputElement): Mode {
  return input.dataset.when === "time" ? "time" : "datetime"
}

function enhanceInput(input: HTMLInputElement): void {
  if (input.dataset.whenReady) return
  input.dataset.whenReady = "1"
  input.classList.add("when-src")
  input.tabIndex = -1
  const face = document.createElement("button")
  face.type = "button"
  face.className = "when-face"
  face.setAttribute("aria-haspopup", "dialog")
  face.textContent = labelOf(input.value, modeOf(input))
  input.insertAdjacentElement("afterend", face)
  face.addEventListener("click", (event) => {
    event.preventDefault()
    if (open?.input === input) closeWhen()
    else openWhen(input, face)
  })
}

function openWhen(input: HTMLInputElement, face: HTMLButtonElement): void {
  const mode = modeOf(input)
  const current = parseValue(input.value, mode) ?? new Date()
  open = { input, face, mode, view: new Date(current.getFullYear(), current.getMonth(), 1) }
  face.setAttribute("aria-expanded", "true")
  ensurePop()
  renderPop(current)
  placePop(face)
}

function closeWhen(): void {
  if (!open) return
  open.face.setAttribute("aria-expanded", "false")
  open.face.textContent = labelOf(open.input.value, open.mode)
  pop?.setAttribute("hidden", "")
  open = null
}

function ensurePop(): void {
  if (pop) return
  pop = document.createElement("div")
  pop.className = "cal"
  pop.setAttribute("role", "dialog")
  pop.setAttribute("aria-label", "选择时间")
  document.body.append(pop)
  document.addEventListener("pointerdown", (event) => {
    if (!open || !pop) return
    const target = event.target
    if (!(target instanceof Node)) return
    if (pop.contains(target) || open.face.contains(target)) return
    closeWhen()
  })
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeWhen()
  })
  pop.addEventListener("click", onPopClick)
  pop.addEventListener("change", onPopChange)
}

function onPopClick(event: Event): void {
  if (!open || !(event.target instanceof Element)) return
  const day = event.target.closest<HTMLButtonElement>("button[data-day]")
  if (day?.dataset.day) {
    const next = fromParts(open.input.value, open.mode, { date: day.dataset.day })
    write(next)
    renderPop(next)
    return
  }
  if (event.target.closest("[data-nav='prev']")) {
    open.view = new Date(open.view.getFullYear(), open.view.getMonth() - 1, 1)
    renderPop(parseValue(open.input.value, open.mode) ?? new Date())
    return
  }
  if (event.target.closest("[data-nav='next']")) {
    open.view = new Date(open.view.getFullYear(), open.view.getMonth() + 1, 1)
    renderPop(parseValue(open.input.value, open.mode) ?? new Date())
    return
  }
  if (event.target.closest("[data-nav='now']")) {
    const now = new Date()
    write(now)
    open.view = new Date(now.getFullYear(), now.getMonth(), 1)
    renderPop(now)
    return
  }
  if (event.target.closest("[data-nav='done']")) closeWhen()
}

function onPopChange(event: Event): void {
  if (!open || !(event.target instanceof HTMLSelectElement)) return
  const key = event.target.dataset.part
  if (key !== "hour" && key !== "minute") return
  const next = fromParts(open.input.value, open.mode, { [key]: event.target.value })
  write(next)
}

function write(date: Date): void {
  if (!open) return
  open.input.value = open.mode === "time" ? clockOf(date) : localOf(date)
  open.face.textContent = labelOf(open.input.value, open.mode)
  open.input.dispatchEvent(new Event("change", { bubbles: true }))
}

function renderPop(selected: Date): void {
  if (!open || !pop) return
  const view = open.view
  const title = `${view.getFullYear()}年${view.getMonth() + 1}月`
  const hours = options(24, selected.getHours())
  const minutes = options(60, selected.getMinutes())
  pop.innerHTML = `
    ${
      open.mode === "datetime"
        ? `<div class="cal-head">
            <button type="button" class="cal-nav" data-nav="prev" aria-label="上个月">‹</button>
            <p>${title}</p>
            <button type="button" class="cal-nav" data-nav="next" aria-label="下个月">›</button>
          </div>
          <div class="cal-week">${WEEK.map((day) => `<span>${day}</span>`).join("")}</div>
          <div class="cal-grid">${dayCells(view, selected)}</div>`
        : ""
    }
    <div class="cal-time">
      <select data-part="hour" aria-label="时">${hours}</select>
      <span>:</span>
      <select data-part="minute" aria-label="分">${minutes}</select>
    </div>
    <div class="cal-foot">
      <button type="button" data-nav="now">${open.mode === "time" ? "现在" : "今天"}</button>
      <button type="button" class="cal-done" data-nav="done">完成</button>
    </div>
  `
  pop.removeAttribute("hidden")
}

function dayCells(view: Date, selected: Date): string {
  const start = new Date(view.getFullYear(), view.getMonth(), 1)
  const skip = start.getDay()
  const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate()
  const today = new Date()
  const cells = []
  for (let i = 0; i < skip; i++) cells.push(`<span></span>`)
  for (let day = 1; day <= days; day++) {
    const stamp = `${view.getFullYear()}-${pad(view.getMonth() + 1)}-${pad(day)}`
    const on = sameDay(selected, view.getFullYear(), view.getMonth(), day)
    const now = sameDay(today, view.getFullYear(), view.getMonth(), day)
    cells.push(
      `<button type="button" data-day="${stamp}" class="${on ? "is-on" : now ? "is-today" : ""}">${day}</button>`,
    )
  }
  return cells.join("")
}

function options(count: number, current: number): string {
  return Array.from({ length: count }, (_, value) => {
    const label = pad(value)
    return `<option value="${label}" ${value === current ? "selected" : ""}>${label}</option>`
  }).join("")
}

function placePop(face: HTMLButtonElement): void {
  if (!pop) return
  const box = face.getBoundingClientRect()
  const width = Math.min(320, window.innerWidth - 24)
  let left = box.left
  if (left + width > window.innerWidth - 12) left = window.innerWidth - width - 12
  if (left < 12) left = 12
  const below = box.bottom + 8
  pop.style.width = `${width}px`
  pop.style.left = `${left}px`
  requestAnimationFrame(() => {
    if (!pop) return
    const height = pop.getBoundingClientRect().height
    const top = below + height > window.innerHeight - 12 ? Math.max(12, box.top - 8 - height) : below
    pop.style.top = `${top}px`
  })
}

function parseValue(raw: string, mode: Mode): Date | null {
  if (!raw) return null
  if (mode === "time") {
    const match = /^(\d{2}):(\d{2})$/.exec(raw)
    if (!match) return null
    const date = new Date()
    date.setHours(Number(match[1]), Number(match[2]), 0, 0)
    return date
  }
  const date = new Date(raw)
  return Number.isNaN(date.getTime()) ? null : date
}

function fromParts(
  raw: string,
  mode: Mode,
  patch: { date?: string; hour?: string; minute?: string },
): Date {
  const base = parseValue(raw, mode) ?? new Date()
  if (patch.date) {
    const [year, month, day] = patch.date.split("-").map(Number)
    base.setFullYear(year, month - 1, day)
  }
  if (patch.hour != null) base.setHours(Number(patch.hour))
  if (patch.minute != null) base.setMinutes(Number(patch.minute))
  base.setSeconds(0, 0)
  return base
}

function labelOf(raw: string, mode: Mode): string {
  const date = parseValue(raw, mode)
  if (!date) return mode === "time" ? "选择时间" : "选择日期和时间"
  if (mode === "time") return clockOf(date)
  const week = WEEK[date.getDay()] ?? ""
  return `${date.getMonth() + 1}月${date.getDate()}日 周${week} ${clockOf(date)}`
}

function localOf(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${clockOf(date)}`
}

function clockOf(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function sameDay(date: Date, year: number, month: number, day: number): boolean {
  return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day
}

function pad(value: number): string {
  return String(value).padStart(2, "0")
}
