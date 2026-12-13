import { planNext24Hours } from "./domain/schedule"
import { GRADE_LABEL, sourceById } from "./domain/sources"
import type { MealEvent, Purpose, WalkEvent, WaterEvent } from "./domain/types"
import "./style.css"
import { isAdultSize, isEnergy, isSex, loadState, petReady, saveState } from "./store"

const PURPOSE_LABEL: Record<Purpose, string> = {
  pee: "撒尿",
  poop: "拉屎",
  exercise: "活动",
}

const app = document.querySelector<HTMLDivElement>("#app")
if (!app) throw new Error("找不到页面根节点")

let state = loadState()

render()

function render(): void {
  app!.innerHTML = `
    <main>
      <header>
        <p class="eyebrow">接下来 24 小时</p>
        <h1>遛狗日程</h1>
        <p class="lede">记下狗的资料、你能出门的时段，以及吃饭、喝水和遛狗。页面会按当前时间重算安排，每条都带上依据。</p>
      </header>
      ${petSection()}
      ${windowSection()}
      ${logSection()}
      <section>
        <h2>安排</h2>
        <div id="plan"></div>
      </section>
      <footer>
        这是家庭日程，不能代替兽医。排尿排便突然变勤、费力或带血，需要看兽医。体重和品种会记下来，计算不用它们去编造分钟数。
      </footer>
    </main>
  `
  bind()
  refreshPlan()
}

function petSection(): string {
  const pet = state.pet
  return `
    <section>
      <h2>这只狗</h2>
      <div class="grid">
        ${field("name", "名字", `<input id="name" value="${esc(pet.name)}" autocomplete="off" />`)}
        ${field("ageYears", "几岁", `<input id="ageYears" type="number" min="0" max="25" value="${pet.ageYears}" />`)}
        ${field("ageMonths", "还几个月", `<input id="ageMonths" type="number" min="0" max="11" value="${pet.ageMonths}" />`)}
        ${field("weightKg", "体重（公斤）", `<input id="weightKg" type="number" min="0" step="0.1" value="${pet.weightKg || ""}" />`)}
        ${field("sex", "性别", `<select id="sex">
          <option value="female" ${pet.sex === "female" ? "selected" : ""}>母</option>
          <option value="male" ${pet.sex === "male" ? "selected" : ""}>公</option>
        </select>`)}
        ${field("breed", "品种", `<input id="breed" value="${esc(pet.breed)}" placeholder="例如 柯基" />`)}
        ${field("energy", "精力", `<select id="energy">
          <option value="low" ${pet.energy === "low" ? "selected" : ""}>偏低</option>
          <option value="normal" ${pet.energy === "normal" ? "selected" : ""}>普通</option>
          <option value="high" ${pet.energy === "high" ? "selected" : ""}>偏高</option>
        </select>`)}
        ${field("lifespanYears", "预期寿命（岁，可选）", `<input id="lifespanYears" type="number" min="1" max="25" value="${pet.lifespanYears ?? ""}" />`)}
        ${field("adultSize", "预期成年体型（可选）", `<select id="adultSize">
          <option value="">先不填</option>
          <option value="small" ${pet.adultSize === "small" ? "selected" : ""}>小型</option>
          <option value="medium" ${pet.adultSize === "medium" ? "selected" : ""}>中型</option>
          <option value="large" ${pet.adultSize === "large" ? "selected" : ""}>大型</option>
          <option value="giant" ${pet.adultSize === "giant" ? "selected" : ""}>巨型</option>
        </select>`)}
      </div>
      <label class="check"><input id="housetraining" type="checkbox" ${pet.housetraining ? "checked" : ""} />正在如厕训练</label>
    </section>
  `
}

function windowSection(): string {
  const rows = state.windows
    .map(
      (window, index) => `
        <div class="window-row">
          <input data-window="${index}" data-part="start" type="time" value="${esc(window.start)}" />
          <span>到</span>
          <input data-window="${index}" data-part="end" type="time" value="${esc(window.end)}" />
          <button class="warn" type="button" data-remove-window="${index}">删除</button>
        </div>
      `,
    )
    .join("")
  return `
    <section>
      <h2>你能出门的时段</h2>
      <p class="hint">这些钟点每天重复。理想时间落在外面时，会挪到最近的一端；挪完会超过时限，就标成需要额外出门。</p>
      <div class="windows">${rows}</div>
      <div class="actions">
        <button class="ghost" id="add-window" type="button">加一段</button>
      </div>
    </section>
  `
}

function logSection(): string {
  const nowValue = toLocalInput(new Date())
  return `
    <section>
      <h2>记录</h2>
      <div class="add-row">
        <label>吃饭<input id="meal-at" type="datetime-local" value="${nowValue}" /></label>
        <button class="primary" id="add-meal" type="button">记下吃饭</button>
      </div>
      <div class="add-row">
        <label>喝水<input id="water-at" type="datetime-local" value="${nowValue}" /></label>
        <button class="primary" id="add-water" type="button">记下喝水</button>
      </div>
      <div class="add-row">
        <label>遛狗<input id="walk-at" type="datetime-local" value="${nowValue}" /></label>
        <label>时长（分钟，可选）<input id="walk-duration" type="number" min="1" step="1" /></label>
        <label class="check"><input id="walk-poop" type="checkbox" />拉了</label>
        <label class="check"><input id="walk-pee" type="checkbox" />尿了</label>
        <button class="primary" id="add-walk" type="button">记下这次遛狗</button>
      </div>
      <div class="records">${recordList()}</div>
    </section>
  `
}

function recordList(): string {
  const rows = allRecords()
  if (rows.length === 0) return `<p class="empty">还没有记录。时长只留在这里，排程不拿它算分钟数。</p>`
  return rows
    .map(
      (row) => `
        <article class="record">
          <div>
            <strong>${esc(row.label)}</strong>
            <div class="hint">${esc(formatWhen(row.at))}</div>
          </div>
          <button class="warn" type="button" data-remove-record="${esc(row.kind)}:${esc(row.id)}">删除</button>
        </article>
      `,
    )
    .join("")
}

function refreshPlan(): void {
  const plan = document.querySelector("#plan")
  if (!plan) return
  if (!petReady(state.pet)) {
    plan.innerHTML = `<p class="empty">先写下名字、年龄、体重、性别、品种和精力。预期寿命和成年体型可以先空着，对应的规则先不启用。</p>`
    return
  }
  const now = new Date()
  const items = planNext24Hours(now, state.pet, state.windows, state.events)
  const until = formatWhen(new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString())
  if (items.length === 0) {
    plan.innerHTML = `<p class="empty">从现在到 ${esc(until)} 没有排出安排。检查一下出门时段是否晚于现在。</p>`
    return
  }
  plan.innerHTML = `<p class="hint">从现在到 ${esc(until)}。打开页面或改完资料后会按此刻重算。</p>${items
    .map((item) => {
      const sources = item.ruleIds
        .map((id) => sourceById(id))
        .filter((source) => source != undefined)
      return `
        <article class="card">
          <div class="when">
            <strong class="time">${esc(formatWhen(item.at))}</strong>
            <div class="badges">
              ${item.purposes.map((purpose) => `<span class="badge">${PURPOSE_LABEL[purpose]}</span>`).join("")}
              ${item.outsideWindow ? `<span class="badge warn">需要额外出门</span>` : ""}
              ${item.priorityPoopCheck ? `<span class="badge warn">优先确认排便</span>` : ""}
            </div>
          </div>
          <p class="reason">${esc(item.reason)}</p>
          ${sources
            .map(
              (source) => `
                <p class="source-line">
                  <span class="grade ${source.grade}">${GRADE_LABEL[source.grade]}</span>
                  ${esc(source.title)}。${esc(source.detail)}
                </p>
              `,
            )
            .join("")}
        </article>
      `
    })
    .join("")}`
}

function bind(): void {
  listen("name", () => {
    state.pet.name = value("name")
  })
  listen("breed", () => {
    state.pet.breed = value("breed")
  })
  listen("ageYears", () => {
    state.pet.ageYears = numberValue("ageYears")
  })
  listen("ageMonths", () => {
    state.pet.ageMonths = numberValue("ageMonths")
  })
  listen("weightKg", () => {
    state.pet.weightKg = numberValue("weightKg")
  })
  listen("lifespanYears", () => {
    const raw = value("lifespanYears")
    state.pet.lifespanYears = raw === "" ? null : Number(raw)
  })
  on("sex", "change", () => {
    const next = value("sex")
    if (isSex(next)) state.pet.sex = next
    commit(false)
  })
  on("energy", "change", () => {
    const next = value("energy")
    if (isEnergy(next)) state.pet.energy = next
    commit(false)
  })
  on("adultSize", "change", () => {
    const next = value("adultSize")
    state.pet.adultSize = isAdultSize(next) ? next : null
    commit(false)
  })
  on("housetraining", "change", () => {
    state.pet.housetraining = checked("housetraining")
    commit(false)
  })

  document.querySelectorAll<HTMLInputElement>("[data-window]").forEach((input) => {
    input.addEventListener("change", () => {
      const index = Number(input.dataset.window)
      const part = input.dataset.part
      const window = state.windows[index]
      if (!window || (part !== "start" && part !== "end")) return
      window[part] = input.value
      commit(false)
    })
  })

  document.querySelectorAll<HTMLButtonElement>("[data-remove-window]").forEach((button) => {
    button.addEventListener("click", () => {
      const index = Number(button.dataset.removeWindow)
      state.windows = state.windows.filter((_, item) => item !== index)
      commit(true)
    })
  })

  document.querySelector("#add-window")?.addEventListener("click", () => {
    state.windows = [...state.windows, { start: "15:00", end: "16:00" }]
    commit(true)
  })

  document.querySelector("#add-meal")?.addEventListener("click", () => {
    const at = fromLocalInput(value("meal-at"))
    if (!at) return
    state.events.meals = [...state.events.meals, { id: crypto.randomUUID(), at }]
    commit(true)
  })
  document.querySelector("#add-water")?.addEventListener("click", () => {
    const at = fromLocalInput(value("water-at"))
    if (!at) return
    state.events.waters = [...state.events.waters, { id: crypto.randomUUID(), at }]
    commit(true)
  })
  document.querySelector("#add-walk")?.addEventListener("click", () => {
    const at = fromLocalInput(value("walk-at"))
    if (!at) return
    const durationRaw = value("walk-duration")
    state.events.walks = [
      ...state.events.walks,
      {
        id: crypto.randomUUID(),
        at,
        durationMin: durationRaw === "" ? null : Number(durationRaw),
        pooped: checked("walk-poop"),
        peed: checked("walk-pee"),
      },
    ]
    commit(true)
  })

  document.querySelectorAll<HTMLButtonElement>("[data-remove-record]").forEach((button) => {
    button.addEventListener("click", () => {
      const [kind, id] = (button.dataset.removeRecord ?? "").split(":")
      if (kind === "meal") state.events.meals = state.events.meals.filter((item) => item.id !== id)
      if (kind === "water") state.events.waters = state.events.waters.filter((item) => item.id !== id)
      if (kind === "walk") state.events.walks = state.events.walks.filter((item) => item.id !== id)
      commit(true)
    })
  })
}

function listen(id: string, apply: () => void): void {
  on(id, "input", () => {
    apply()
    commit(false)
  })
}

function on(id: string, type: string, handler: () => void): void {
  document.getElementById(id)?.addEventListener(type, handler)
}

function commit(rerender: boolean): void {
  saveState(state)
  if (rerender) render()
  else refreshPlan()
}

function value(id: string): string {
  const element = document.getElementById(id)
  return element instanceof HTMLInputElement || element instanceof HTMLSelectElement ? element.value : ""
}

function checked(id: string): boolean {
  const element = document.getElementById(id)
  return element instanceof HTMLInputElement ? element.checked : false
}

function numberValue(id: string): number {
  const raw = value(id)
  if (raw === "") return 0
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : 0
}

function field(id: string, label: string, control: string): string {
  return `<label for="${id}">${label}${control}</label>`
}

type RecordRow = { kind: "meal" | "water" | "walk"; id: string; at: string; label: string }

function allRecords(): RecordRow[] {
  const meals: RecordRow[] = state.events.meals.map((meal: MealEvent) => ({
    kind: "meal",
    id: meal.id,
    at: meal.at,
    label: "吃饭",
  }))
  const waters: RecordRow[] = state.events.waters.map((water: WaterEvent) => ({
    kind: "water",
    id: water.id,
    at: water.at,
    label: "喝水",
  }))
  const walks: RecordRow[] = state.events.walks.map((walk: WalkEvent) => ({
    kind: "walk",
    id: walk.id,
    at: walk.at,
    label: walkLabel(walk),
  }))
  return [...meals, ...waters, ...walks].sort((a, b) => b.at.localeCompare(a.at))
}

function walkLabel(walk: WalkEvent): string {
  const parts = ["遛狗"]
  if (walk.durationMin != null && Number.isFinite(walk.durationMin)) parts.push(`${walk.durationMin} 分钟`)
  parts.push(walk.pooped ? "拉了" : "没拉")
  parts.push(walk.peed ? "尿了" : "没尿")
  return parts.join(" · ")
}

function formatWhen(iso: string): string {
  const date = new Date(iso)
  const week = "日一二三四五六"[date.getDay()] ?? ""
  const minute = String(date.getMinutes()).padStart(2, "0")
  const hour = String(date.getHours()).padStart(2, "0")
  return `${date.getMonth() + 1}月${date.getDate()}日 周${week} ${hour}:${minute}`
}

function toLocalInput(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  const hour = String(date.getHours()).padStart(2, "0")
  const minute = String(date.getMinutes()).padStart(2, "0")
  return `${date.getFullYear()}-${month}-${day}T${hour}:${minute}`
}

function fromLocalInput(value: string): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }
    return map[char] ?? char
  })
}
