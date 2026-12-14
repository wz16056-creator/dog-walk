import {
  dailyEnergyKcal,
  dailyWaterMl,
  estimateKcalPerKg,
  foodEnergy,
  gramsForKcal,
  loggedMealGrams,
  loggedWaterMl,
  mealsPerDay,
  nextWaterMl,
  suggestedMealGrams,
  suggestedWaterMl,
} from "./domain/care"
import { planNext24Hours } from "./domain/schedule"
import { GRADE_LABEL, sourceById, type Source } from "./domain/sources"
import type { MealEvent, PlanItem, Purpose, SnackEvent, WalkEvent, WaterEvent } from "./domain/types"
import "./style.css"
import {
  exportState,
  importState,
  isAdultSize,
  isBody,
  isEnergy,
  isKcalUnit,
  isSex,
  loadState,
  petReady,
  saveState,
} from "./store"
import { enhanceWhen, refreshWhen } from "./when"

const PURPOSE_LABEL: Record<Purpose, string> = {
  meal: "吃饭",
  water: "喝水",
  pee: "撒尿",
  poop: "拉屎",
  exercise: "散步",
}

let state = loadState()
let editing: { kind: "meal" | "water" | "walk" | "snack"; id: string } | null = null
let notifiedKey = ""
let lastItems: PlanItem[] = []
let recordFilter: "all" | "meal" | "water" | "walk" | "snack" = "all"
let undo: { kind: "meal" | "water" | "walk" | "snack"; row: MealEvent | WaterEvent | WalkEvent | SnackEvent } | null = null
let openLogKey = ""

boot()
bind()
window.setInterval(() => refreshPlan(), 60_000)
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshPlan()
})

function boot(): void {
  fillPet()
  fillFood()
  fillWindows()
  stampLogTimes()
  enhanceWhen()
  fillRecords()
  refreshPlan()
}

function bind(): void {
  document.addEventListener("input", onInput)
  document.addEventListener("change", onChange)
  document.addEventListener("click", onClick)
  document.getElementById("import-backup")?.addEventListener("change", onImport)
}

function onInput(event: Event): void {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  if (target.id === "name") state.pet.name = target.value
  else if (target.id === "breed") state.pet.breed = target.value
  else if (target.id === "ageYears") state.pet.ageYears = numberFrom(target.value)
  else if (target.id === "ageMonths") state.pet.ageMonths = numberFrom(target.value)
  else if (target.id === "weightKg") state.pet.weightKg = numberFrom(target.value)
  else if (target.id === "lifespanYears") state.pet.lifespanYears = target.value === "" ? null : Number(target.value)
  else if (target.id === "foodName") state.food.name = target.value
  else if (target.id === "foodKcal") state.food.kcalPerKg = kcalFromInput(target.value)
  else if (target.id === "mealsPerDay") {
    const meals = optionalNumber(target.value)
    state.pet.mealsPerDay = meals != null && meals >= 1 && meals <= 6 ? Math.round(meals) : null
  }
  else if (target.id === "foodProtein") state.food.proteinPct = optionalNumber(target.value)
  else if (target.id === "foodFat") state.food.fatPct = optionalNumber(target.value)
  else if (target.id === "foodFiber") state.food.fiberPct = optionalNumber(target.value)
  else if (target.id === "foodMoisture") state.food.moisturePct = optionalNumber(target.value)
  else if (target.id === "foodAsh") state.food.ashPct = optionalNumber(target.value)
  else return
  saveState(state)
  refreshPlan()
}

function onChange(event: Event): void {
  const target = event.target
  if (target instanceof HTMLSelectElement) {
    if (target.id === "sex" && isSex(target.value)) state.pet.sex = target.value
    else if (target.id === "energy" && isEnergy(target.value)) state.pet.energy = target.value
    else if (target.id === "adultSize") state.pet.adultSize = isAdultSize(target.value) ? target.value : null
    else if (target.id === "neutered") state.pet.neutered = target.value === "" ? null : target.value === "yes"
    else if (target.id === "body") state.pet.body = isBody(target.value) ? target.value : null
    else if (target.id === "foodUnit" && isKcalUnit(target.value)) {
      const shown = optionalNumber(value("foodKcal"))
      state.food.kcalUnit = target.value
      state.food.kcalPerKg = shown == null ? null : target.value === "100g" ? shown * 10 : shown
    } else return
    saveState(state)
    refreshPlan()
    return
  }
  if (!(target instanceof HTMLInputElement)) return
  if (target.id === "housetraining") {
    state.pet.housetraining = target.checked
    saveState(state)
    refreshPlan()
    return
  }
  const index = target.dataset.window
  const part = target.dataset.part
  if (index == null || (part !== "start" && part !== "end")) return
  const window = state.windows[Number(index)]
  if (!window) return
  window[part] = target.value
  saveState(state)
  refreshPlan()
}

function onClick(event: Event): void {
  const target = event.target
  if (!(target instanceof Element)) return
  const link = target.closest("a.js-log-next")
  if (link instanceof HTMLAnchorElement) {
    prefillNext(link)
    return
  }
  const button = target.closest("button")
  if (!(button instanceof HTMLButtonElement)) return
  if (button.id === "export-backup") {
    downloadBackup()
    return
  }
  if (button.id === "defer-next") {
    const first = lastItems[0]
    if (first) deferItem(first)
    return
  }
  if (button.id === "add-next") {
    saveNextItem()
    return
  }
  if (button.id === "add-snack") {
    const at = fromLocalInput(value("snack-at"))
    const grams = optionalNumber(value("snack-grams"))
    if (!at) return
    if (grams == null || grams <= 0) {
      showLogError("snack-error", true)
      return
    }
    showLogError("snack-error", false)
    state.events.snacks = [...(state.events.snacks ?? []), { id: crypto.randomUUID(), at, grams }]
    saveState(state)
    setValue("snack-at", toLocalInput(new Date()))
    setValue("snack-grams", "")
    fillRecords()
    refreshPlan()
    return
  }
  if (button.id === "undo-delete") {
    restoreUndo()
    return
  }
  const filter = button.dataset.filter
  if (filter === "all" || filter === "meal" || filter === "water" || filter === "walk" || filter === "snack") {
    recordFilter = filter
    fillRecords()
    return
  }
  const deferIndex = button.dataset.deferItem
  if (deferIndex != null) {
    const item = lastItems[Number(deferIndex)]
    if (item) deferItem(item)
    return
  }
  const logIndex = button.dataset.logItem
  if (logIndex != null) {
    const item = lastItems[Number(logIndex)]
    if (item) openNextLog(item, true)
    return
  }
  if (button.id === "enable-notify") {
    void enableNotify()
    return
  }
  if (button.id === "add-window") {
    state.windows = [...state.windows, { start: "15:00", end: "16:00" }]
    saveState(state)
    fillWindows()
    enhanceWhen()
    refreshPlan()
    return
  }
  if (button.id === "add-meal") {
    const at = fromLocalInput(value("meal-at"))
    const grams = optionalNumber(value("meal-grams"))
    if (!at) return
    if (grams == null || grams <= 0) {
      showLogError("meal-error", true)
      return
    }
    showLogError("meal-error", false)
    state.events.meals = [...state.events.meals, { id: crypto.randomUUID(), at, grams }]
    saveState(state)
    setValue("meal-at", toLocalInput(new Date()))
    setValue("meal-grams", "")
    fillRecords()
    refreshPlan()
    prefillAmounts()
    return
  }
  if (button.id === "add-water") {
    const at = fromLocalInput(value("water-at"))
    const ml = optionalNumber(value("water-ml"))
    if (!at) return
    if (ml == null || ml <= 0) {
      showLogError("water-error", true)
      return
    }
    showLogError("water-error", false)
    state.events.waters = [...state.events.waters, { id: crypto.randomUUID(), at, ml }]
    saveState(state)
    setValue("water-at", toLocalInput(new Date()))
    setValue("water-ml", "")
    fillRecords()
    refreshPlan()
    prefillAmounts()
    return
  }
  if (button.id === "add-walk") {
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
    saveState(state)
    setValue("walk-at", toLocalInput(new Date()))
    setValue("walk-duration", "")
    setChecked("walk-poop", false)
    setChecked("walk-pee", false)
    fillRecords()
    refreshPlan()
    return
  }
  const removeWindow = button.dataset.removeWindow
  if (removeWindow != null) {
    const index = Number(removeWindow)
    state.windows = state.windows.filter((_, item) => item !== index)
    saveState(state)
    fillWindows()
    enhanceWhen()
    refreshPlan()
    return
  }
  const editRecord = button.dataset.editRecord
  if (editRecord) {
    const [kind, id] = editRecord.split(":")
    if ((kind === "meal" || kind === "water" || kind === "walk" || kind === "snack") && id) {
      editing = { kind, id }
      fillRecords()
      enhanceWhen()
    }
    return
  }
  if (button.dataset.cancelRecord != null) {
    editing = null
    fillRecords()
    return
  }
  if (button.dataset.saveRecord != null) {
    if (saveEditedRecord()) {
      editing = null
      fillRecords()
      refreshPlan()
    }
    return
  }
  const removeRecord = button.dataset.removeRecord
  if (removeRecord) {
    if (!window.confirm("删除这条记录？")) return
    const [kind, id] = removeRecord.split(":")
    if (kind === "meal") {
      const row = state.events.meals.find((item) => item.id === id)
      if (row) undo = { kind, row }
      state.events.meals = state.events.meals.filter((item) => item.id !== id)
    }
    if (kind === "water") {
      const row = state.events.waters.find((item) => item.id === id)
      if (row) undo = { kind, row }
      state.events.waters = state.events.waters.filter((item) => item.id !== id)
    }
    if (kind === "walk") {
      const row = state.events.walks.find((item) => item.id === id)
      if (row) undo = { kind, row }
      state.events.walks = state.events.walks.filter((item) => item.id !== id)
    }
    if (kind === "snack") {
      const row = (state.events.snacks ?? []).find((item) => item.id === id)
      if (row) undo = { kind, row }
      state.events.snacks = (state.events.snacks ?? []).filter((item) => item.id !== id)
    }
    if (editing?.id === id) editing = null
    saveState(state)
    fillRecords()
    refreshPlan()
  }
}

function prefillNext(link: HTMLAnchorElement): void {
  if (!link.dataset.at) return
  const at = toLocalInput(new Date(link.dataset.at))
  const kind = link.dataset.kind
  if (kind === "meal") {
    setValue("meal-at", at)
    const grams = suggestedMealGrams(state.pet, state.food, state.events.meals, state.events.snacks ?? [], new Date())
    if (grams != null) setValue("meal-grams", String(grams))
    return
  }
  if (kind === "water") {
    setValue("water-at", at)
    const ml = nextWaterMl(state.pet, state.events.waters, new Date(), todayWaterSlots())
    if (ml != null) setValue("water-ml", String(ml))
    return
  }
  setValue("walk-at", at)
  setChecked("walk-pee", link.dataset.pee === "1")
  setChecked("walk-poop", link.dataset.poop === "1")
}

function fillPet(): void {
  const pet = state.pet
  const mount = document.querySelector("#pet")
  if (!mount) return
  mount.innerHTML = `
    <div class="form">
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
      ${field("neutered", "是否绝育", `<select id="neutered">
        <option value="" ${pet.neutered == null ? "selected" : ""}>先不填</option>
        <option value="yes" ${pet.neutered === true ? "selected" : ""}>已绝育</option>
        <option value="no" ${pet.neutered === false ? "selected" : ""}>未绝育</option>
      </select>`)}
      ${field("body", "体况", `<select id="body">
        <option value="" ${pet.body == null ? "selected" : ""}>先不填</option>
        <option value="thin" ${pet.body === "thin" ? "selected" : ""}>偏瘦</option>
        <option value="ideal" ${pet.body === "ideal" ? "selected" : ""}>标准</option>
        <option value="heavy" ${pet.body === "heavy" ? "selected" : ""}>偏胖</option>
      </select>`)}
      ${field("mealsPerDay", "一天几顿（可选）", `<input id="mealsPerDay" type="number" min="1" max="6" step="1" value="${pet.mealsPerDay ?? ""}" placeholder="空着就按年龄" />`)}
      ${field("lifespanYears", "预期寿命（岁，可选）", `<input id="lifespanYears" type="number" min="1" max="25" value="${pet.lifespanYears ?? ""}" />`)}
      <label class="field field--full" for="adultSize">预期成年体型（可选）<select id="adultSize">
        <option value="">先不填</option>
        <option value="small" ${pet.adultSize === "small" ? "selected" : ""}>小型</option>
        <option value="medium" ${pet.adultSize === "medium" ? "selected" : ""}>中型</option>
        <option value="large" ${pet.adultSize === "large" ? "selected" : ""}>大型</option>
        <option value="giant" ${pet.adultSize === "giant" ? "selected" : ""}>巨型</option>
      </select></label>
      <label class="check field--full" for="housetraining"><input id="housetraining" type="checkbox" ${pet.housetraining ? "checked" : ""} />正在如厕训练</label>
      ${pet.body === "thin" || pet.body === "heavy" ? `<p class="hint field--full">体况不是标准时，喂量先按兽医给的目标，这里仍用维持量估算。</p>` : ""}
    </div>
  `
}

function fillFood(): void {
  const food = state.food
  const mount = document.querySelector("#food-form")
  if (!mount) return
  mount.innerHTML = `
    <div class="form">
      ${field("foodName", "名字或口味", `<input id="foodName" value="${esc(food.name)}" placeholder="例如 某品牌成犬粮" autocomplete="off" />`)}
      ${field("foodUnit", "代谢能单位", `<select id="foodUnit">
        <option value="kg" ${food.kcalUnit !== "100g" ? "selected" : ""}>千卡/公斤</option>
        <option value="100g" ${food.kcalUnit === "100g" ? "selected" : ""}>千卡/100克</option>
      </select>`)}
      ${field("foodKcal", "代谢能（可选）", `<input id="foodKcal" type="number" min="1" step="1" value="${kcalShown(food)}" />`)}
      ${field("foodProtein", "粗蛋白（%）", `<input id="foodProtein" type="number" min="0" max="100" step="0.1" value="${food.proteinPct ?? ""}" />`)}
      ${field("foodFat", "粗脂肪（%）", `<input id="foodFat" type="number" min="0" max="100" step="0.1" value="${food.fatPct ?? ""}" />`)}
      ${field("foodFiber", "粗纤维（%）", `<input id="foodFiber" type="number" min="0" max="100" step="0.1" value="${food.fiberPct ?? ""}" />`)}
      ${field("foodMoisture", "水分（%）", `<input id="foodMoisture" type="number" min="0" max="100" step="0.1" value="${food.moisturePct ?? ""}" />`)}
      ${field("foodAsh", "粗灰分（%）", `<input id="foodAsh" type="number" min="0" max="100" step="0.1" value="${food.ashPct ?? ""}" />`)}
    </div>
  `
  refreshFoodEnergy()
}

function fillWindows(): void {
  const mount = document.querySelector("#window-rows")
  if (!mount) return
  if (state.windows.length === 0) {
    mount.innerHTML = `<p class="empty">还没有时段。</p>`
    return
  }
  mount.innerHTML = state.windows
    .map(
      (window, index) => `
        <div class="window-row">
          <label class="field">开始<input data-window="${index}" data-part="start" data-when="time" value="${esc(window.start)}" /></label>
          <label class="field">结束<input data-window="${index}" data-part="end" data-when="time" value="${esc(window.end)}" /></label>
          <button class="btn btn--quiet" type="button" data-remove-window="${index}">删除这段</button>
        </div>
      `,
    )
    .join("")
}

function fillRecords(): void {
  const mount = document.querySelector("#records")
  if (!mount) return
  const rows = allRecords()
  const undoBar = document.querySelector("#undo-bar")
  if (undoBar instanceof HTMLElement) {
    undoBar.hidden = undo == null
    undoBar.innerHTML = undo == null ? "" : `刚删了一条。 <button class="btn btn--quiet" type="button" id="undo-delete">撤销</button>`
  }
  if (rows.length === 0) {
    mount.innerHTML = `<p class="empty">还没有记录。时长只留在这里，排程不拿它算分钟数。</p>`
    return
  }
  const groups = new Map<string, RecordRow[]>()
  for (const row of rows) {
    const key = dayLabel(row.at)
    const list = groups.get(key) ?? []
    list.push(row)
    groups.set(key, list)
  }
  mount.innerHTML = [...groups.entries()]
    .map(
      ([day, list]) => `
        <h4 class="day-label">${esc(day)}</h4>
        ${list.map((row) => (editing?.kind === row.kind && editing.id === row.id ? editRecordHtml(row) : recordHtml(row))).join("")}
      `,
    )
    .join("")
}

function recordHtml(row: RecordRow): string {
  return `
    <article class="record">
      <div>
        <strong>${esc(row.label)}</strong>
        <p>${esc(formatWhen(row.at))}</p>
      </div>
      <div class="record-actions">
        <button class="btn btn--quiet" type="button" data-edit-record="${esc(row.kind)}:${esc(row.id)}">${editLabel(row)}</button>
        <button class="btn btn--quiet" type="button" data-remove-record="${esc(row.kind)}:${esc(row.id)}">删除这条</button>
      </div>
    </article>
  `
}

function editRecordHtml(row: RecordRow): string {
  const at = toLocalInput(new Date(row.at))
  if (row.kind === "meal") {
    const meal = state.events.meals.find((item) => item.id === row.id)
    return `
      <article class="record record--edit">
        <div class="record-edit">
          <strong>${meal?.grams == null ? "补克重" : "修改吃饭"}</strong>
          <label class="field" for="edit-at">时间<input id="edit-at" data-when="datetime" value="${esc(at)}" /></label>
          <label class="field" for="edit-grams">克重<input id="edit-grams" type="number" min="1" step="1" value="${meal?.grams ?? ""}" /></label>
          <p id="edit-error" class="log-error" hidden>克重要写成大于 0 的数，或者留空。</p>
          <div class="record-actions">
            <button class="btn btn--quiet" type="button" data-save-record>保存</button>
            <button class="btn btn--quiet" type="button" data-cancel-record>取消</button>
          </div>
        </div>
      </article>
    `
  }
  if (row.kind === "water") {
    const water = state.events.waters.find((item) => item.id === row.id)
    return `
      <article class="record record--edit">
        <div class="record-edit">
          <strong>修改喝水</strong>
          <label class="field" for="edit-at">时间<input id="edit-at" data-when="datetime" value="${esc(at)}" /></label>
          <label class="field" for="edit-ml">毫升<input id="edit-ml" type="number" min="1" step="1" value="${water?.ml ?? ""}" /></label>
          <p id="edit-error" class="log-error" hidden>毫升要写成大于 0 的数，或者留空。</p>
          <div class="record-actions">
            <button class="btn btn--quiet" type="button" data-save-record>保存</button>
            <button class="btn btn--quiet" type="button" data-cancel-record>取消</button>
          </div>
        </div>
      </article>
    `
  }
  if (row.kind === "snack") {
    const snack = (state.events.snacks ?? []).find((item) => item.id === row.id)
    return `
      <article class="record record--edit">
        <div class="record-edit">
          <strong>修改零食</strong>
          <label class="field" for="edit-at">时间<input id="edit-at" data-when="datetime" value="${esc(at)}" /></label>
          <label class="field" for="edit-grams">克重<input id="edit-grams" type="number" min="1" step="1" value="${snack?.grams ?? ""}" /></label>
          <p id="edit-error" class="log-error" hidden>克重要写成大于 0 的数。</p>
          <div class="record-actions">
            <button class="btn btn--quiet" type="button" data-save-record>保存</button>
            <button class="btn btn--quiet" type="button" data-cancel-record>取消</button>
          </div>
        </div>
      </article>
    `
  }
  const walk = state.events.walks.find((item) => item.id === row.id)
  return `
    <article class="record record--edit">
      <div class="record-edit">
        <strong>修改遛狗</strong>
        <label class="field" for="edit-at">时间<input id="edit-at" data-when="datetime" value="${esc(at)}" /></label>
        <label class="field" for="edit-duration">时长（分钟，可选）<input id="edit-duration" type="number" min="1" step="1" value="${walk?.durationMin ?? ""}" /></label>
        <label class="check" for="edit-poop"><input id="edit-poop" type="checkbox" ${walk?.pooped ? "checked" : ""} />拉了</label>
        <label class="check" for="edit-pee"><input id="edit-pee" type="checkbox" ${walk?.peed ? "checked" : ""} />尿了</label>
        <p id="edit-error" class="log-error" hidden>时长要写成大于 0 的分钟数，或者留空。</p>
        <div class="record-actions">
          <button class="btn btn--quiet" type="button" data-save-record>保存</button>
          <button class="btn btn--quiet" type="button" data-cancel-record>取消</button>
        </div>
      </div>
    </article>
  `
}

function saveEditedRecord(): boolean {
  if (!editing) return false
  const at = fromLocalInput(value("edit-at"))
  if (!at) return false
  if (editing.kind === "meal") {
    const grams = optionalNumber(value("edit-grams"))
    const current = state.events.meals.find((item) => item.id === editing?.id)
    if (!current) return false
    if (grams != null && grams <= 0) {
      showLogError("edit-error", true)
      return false
    }
    state.events.meals = state.events.meals.map((item) =>
      item.id === editing?.id ? { ...item, at, grams: grams != null && grams > 0 ? grams : null } : item,
    )
    saveState(state)
    return true
  }
  if (editing.kind === "water") {
    const ml = optionalNumber(value("edit-ml"))
    const current = state.events.waters.find((item) => item.id === editing?.id)
    if (!current) return false
    if (ml != null && ml <= 0) {
      showLogError("edit-error", true)
      return false
    }
    state.events.waters = state.events.waters.map((item) =>
      item.id === editing?.id ? { ...item, at, ml: ml != null && ml > 0 ? ml : null } : item,
    )
    saveState(state)
    return true
  }
  if (editing.kind === "snack") {
    const grams = optionalNumber(value("edit-grams"))
    if (grams == null || grams <= 0) {
      showLogError("edit-error", true)
      return false
    }
    state.events.snacks = (state.events.snacks ?? []).map((item) =>
      item.id === editing?.id ? { ...item, at, grams } : item,
    )
    saveState(state)
    return true
  }
  const durationRaw = value("edit-duration")
  const duration = durationRaw === "" ? null : optionalNumber(durationRaw)
  if (durationRaw !== "" && (duration == null || duration <= 0)) {
    showLogError("edit-error", true)
    return false
  }
  state.events.walks = state.events.walks.map((item) =>
    item.id === editing?.id
      ? { ...item, at, durationMin: duration, pooped: checked("edit-poop"), peed: checked("edit-pee") }
      : item,
  )
  saveState(state)
  return true
}

function refreshPlan(): void {
  const sheet = document.querySelector("#plan-sheet")
  const range = document.querySelector("#plan-range")
  const next = document.querySelector("#next")
  const now = new Date()
  const until = formatWhen(new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString())
  const ready = petReady(state.pet)
  const windows = state.windows.filter((window) => window.end > window.start)
  const windowError = document.querySelector("#window-error")
  if (windowError instanceof HTMLElement) windowError.hidden = windows.length === state.windows.length
  const items = ready ? planNext24Hours(now, state.pet, windows, state.events, state.food, state.skips) : []
  lastItems = items
  const first = items[0]
  if (range) {
    range.textContent = ready
      ? `从现在到 ${until}，会跨到明天。必须出门的事先做。吃饭和喝水可以一起做。`
      : "先写下名字、年龄、体重和性别。"
  }
  const balance = document.querySelector("#today-balance")
  if (balance) balance.innerHTML = ready ? balanceHtml(now) : ""
  if (next) next.innerHTML = nextHtml(first, ready, now)
  const defer = document.querySelector("#defer-next")
  if (defer instanceof HTMLButtonElement) defer.hidden = !first || !isLate(first, now)
  const nudge = document.querySelector("#export-nudge")
  if (nudge instanceof HTMLElement) {
    const hasRecords = allRecords().length > 0
    nudge.hidden = !hasRecords || state.exportedAt != null
  }
  if (first) openNextLog(first, false)
  else {
    const nextLog = document.querySelector("#next-log")
    if (nextLog instanceof HTMLElement) nextLog.hidden = true
  }
  document.querySelectorAll<HTMLAnchorElement>("a.js-log-next").forEach((link) => {
    if (!ready) {
      link.href = "#settings"
      link.textContent = "去设置"
      delete link.dataset.at
      return
    }
    if (!first) {
      link.href = "#log"
      link.textContent = "去记录"
      delete link.dataset.at
      return
    }
    link.href = "#log"
    link.dataset.at = first.at
    link.dataset.kind = logKind(first)
    link.dataset.pee = first.purposes.includes("pee") ? "1" : ""
    link.dataset.poop = first.purposes.includes("poop") ? "1" : ""
    link.textContent = isLate(first, now) ? "现在做" : logLabel(first)
  })
  maybeNotify(first, now)
  refreshFoodEnergy()
  prefillAmounts()
  if (!sheet) return
  if (!ready) {
    sheet.innerHTML = `<p class="empty">先到设置里写下名字、年龄、体重和性别。品种只作记录。</p>`
    return
  }
  if (items.length === 0) {
    sheet.innerHTML = `<p class="empty">从现在到 ${esc(until)} 没有排出安排。检查一下出门时段是否晚于现在。</p>`
    return
  }
  sheet.innerHTML = planList(items)
}

function nextHtml(item: PlanItem | undefined, ready: boolean, now: Date): string {
  if (!item) {
    const title = document.querySelector("#hero-h")
    if (title) title.textContent = "下一件"
    const line = ready ? "从现在起 24 小时里没有安排。" : "先写下名字、年龄、体重和性别。"
    return `<p class="clock">—</p><p>${line}</p>`
  }
  const late = isLate(item, now)
  const what = actionLine(item)
  const clock = formatClock(item.at)
  const line = late ? `本应在 ${formatClock(item.idealAt)}，现在做。${what}` : what
  const title = document.querySelector("#hero-h")
  if (title) title.textContent = late ? "已过点" : "下一件"
  return `<p class="clock">${esc(clock)}</p><p>${esc(line)}</p>`
}

function planList(items: PlanItem[]): string {
  const rows = items
    .map((item) => {
      const what = actionLine(item)
      const late = isLate(item, new Date())
      const sources = sourcesFor(item.ruleIds)
      const basis = sources.length
        ? `<details class="basis"><summary>依据</summary><ul>${sources
            .map((source) => `<li>${esc(GRADE_LABEL[source.grade])} · ${esc(source.title)}</li>`)
            .join("")}</ul></details>`
        : ""
      const index = items.indexOf(item)
      const when = late ? `本应在 ${formatClock(item.idealAt)}，现在做` : formatWhen(item.at)
      return `<li class="plan-item${late ? " is-late" : ""}">
        <time datetime="${esc(item.at)}">${esc(when)}</time>
        <div>
          <strong>${esc(what)}</strong>
          ${item.reason ? `<p>${esc(shortReason(item.reason))}</p>` : ""}
          ${basis}
          <div class="record-actions">
            <button class="btn btn--quiet" type="button" data-log-item="${index}">记下</button>
            <button class="btn btn--quiet" type="button" data-defer-item="${index}">这档做不了</button>
          </div>
        </div>
      </li>`
    })
    .join("")
  return `<ul class="plan-list">${rows}</ul>`
}

function sourcesFor(ids: string[]): Source[] {
  return ids.flatMap((id) => {
    const source = sourceById(id)
    return source ? [source] : []
  })
}

function field(id: string, label: string, control: string): string {
  return `<label class="field" for="${id}">${label}${control}</label>`
}

type RecordRow = { kind: "meal" | "water" | "walk" | "snack"; id: string; at: string; label: string }

function allRecords(): RecordRow[] {
  const meals: RecordRow[] = state.events.meals.map((meal: MealEvent) => ({
    kind: "meal",
    id: meal.id,
    at: meal.at,
    label: mealLabel(meal),
  }))
  const waters: RecordRow[] = state.events.waters.map((water: WaterEvent) => ({
    kind: "water",
    id: water.id,
    at: water.at,
    label: waterLabel(water),
  }))
  const walks: RecordRow[] = state.events.walks.map((walk: WalkEvent) => ({
    kind: "walk",
    id: walk.id,
    at: walk.at,
    label: walkLabel(walk),
  }))
  const snacks: RecordRow[] = (state.events.snacks ?? []).map((snack: SnackEvent) => ({
    kind: "snack",
    id: snack.id,
    at: snack.at,
    label: `零食 · ${formatAmount(snack.grams)} 克`,
  }))
  const rows = [...meals, ...waters, ...walks, ...snacks].sort((a, b) => b.at.localeCompare(a.at))
  return recordFilter === "all" ? rows : rows.filter((row) => row.kind === recordFilter)
}

function mealLabel(meal: MealEvent): string {
  return meal.grams == null ? "吃饭 · 未记克重" : `吃饭 · ${formatAmount(meal.grams)} 克`
}

function waterLabel(water: WaterEvent): string {
  return water.ml == null ? "喝水 · 未记毫升" : `喝水 · ${formatAmount(water.ml)} 毫升`
}

function formatAmount(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 10) / 10)
}

function refreshFoodEnergy(): void {
  const note = document.querySelector("#food-energy")
  if (!(note instanceof HTMLElement)) return
  const density = foodEnergy(state.food)
  if (state.food.kcalPerKg != null && state.food.kcalPerKg > 0) {
    note.textContent = `用包装上的代谢能 ${Math.round(state.food.kcalPerKg)} 千卡/公斤换算克数。`
    return
  }
  const estimated = estimateKcalPerKg(state.food)
  if (estimated != null) {
    note.textContent = `包装没写代谢能。按粗蛋白、粗脂肪、粗纤维、水分和粗灰分估算大约 ${estimated} 千卡/公斤。保证值不是化验平均值，所以这是估算。`
    return
  }
  if (density) {
    note.textContent = ""
    return
  }
  note.textContent = "还不能换成克。包装有代谢能就填代谢能；没有的话，把粗蛋白、粗脂肪、粗纤维、水分和粗灰分都填上。"
}

function prefillAmounts(): void {
  if (value("meal-grams") === "") {
    const grams = suggestedMealGrams(state.pet, state.food, state.events.meals, state.events.snacks ?? [], new Date())
    if (grams != null) setValue("meal-grams", String(grams))
  }
  if (value("water-ml") === "") {
    const ml = nextWaterMl(state.pet, state.events.waters, new Date(), todayWaterSlots())
    if (ml != null) setValue("water-ml", String(ml))
    else {
      const fallback = suggestedWaterMl(state.pet)
      if (fallback != null) setValue("water-ml", String(fallback))
    }
  }
}

function todayWaterSlots(): number {
  const now = new Date()
  return lastItems.filter((item) => item.purposes.includes("water") && sameDay(new Date(item.at), now)).length
}

function sameDay(left: Date, right: Date): boolean {
  return left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate()
}

function editLabel(row: RecordRow): string {
  if (row.kind !== "meal") return "修改"
  const meal = state.events.meals.find((item) => item.id === row.id)
  return meal?.grams == null ? "补克重" : "修改"
}

function showLogError(id: string, on: boolean): void {
  const element = document.getElementById(id)
  if (element instanceof HTMLElement) element.hidden = !on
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

function formatClock(iso: string): string {
  const date = new Date(iso)
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
}

function stampLogTimes(): void {
  const now = toLocalInput(new Date())
  for (const id of ["meal-at", "water-at", "walk-at", "snack-at", "next-at"]) {
    const input = document.getElementById(id)
    if (input instanceof HTMLInputElement && input.value === "") {
      input.value = now
      refreshWhen(id)
    }
  }
}

function toLocalInput(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  const hour = String(date.getHours()).padStart(2, "0")
  const minute = String(date.getMinutes()).padStart(2, "0")
  return `${date.getFullYear()}-${month}-${day}T${hour}:${minute}`
}

function fromLocalInput(raw: string): string | null {
  if (!raw) return null
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

function value(id: string): string {
  const element = document.getElementById(id)
  return element instanceof HTMLInputElement || element instanceof HTMLSelectElement ? element.value : ""
}

function setValue(id: string, next: string): void {
  const element = document.getElementById(id)
  if (element instanceof HTMLInputElement) {
    element.value = next
    refreshWhen(id)
  }
}

function checked(id: string): boolean {
  const element = document.getElementById(id)
  return element instanceof HTMLInputElement ? element.checked : false
}

function setChecked(id: string, next: boolean): void {
  const element = document.getElementById(id)
  if (element instanceof HTMLInputElement) element.checked = next
}

function numberFrom(raw: string): number {
  if (raw === "") return 0
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : 0
}

function optionalNumber(raw: string): number | null {
  if (raw.trim() === "") return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? parsed : null
}

function kcalShown(food: { kcalPerKg: number | null; kcalUnit?: string }): string {
  if (food.kcalPerKg == null) return ""
  const shown = food.kcalUnit === "100g" ? food.kcalPerKg / 10 : food.kcalPerKg
  return String(shown)
}

function kcalFromInput(raw: string): number | null {
  const value = optionalNumber(raw)
  if (value == null) return null
  return state.food.kcalUnit === "100g" ? value * 10 : value
}

function dayLabel(iso: string): string {
  const date = new Date(iso)
  const week = "日一二三四五六"[date.getDay()] ?? ""
  return `${date.getMonth() + 1}月${date.getDate()}日 周${week}`
}

function isLate(item: PlanItem, now: Date): boolean {
  const idealLate = new Date(item.idealAt).getTime() < now.getTime() - 60_000
  const stillDueNow = new Date(item.at).getTime() <= now.getTime() + 60_000
  return idealLate && stillDueNow
}

function logKind(item: PlanItem): "meal" | "water" | "walk" {
  if (item.purposes.some((purpose) => purpose === "pee" || purpose === "poop" || purpose === "exercise")) return "walk"
  if (item.purposes.includes("meal")) return "meal"
  return "water"
}

function logLabel(item: PlanItem): string {
  const kind = logKind(item)
  if (kind === "meal") return "记下这一顿"
  if (kind === "water") return "记下这次喝水"
  return "记下这次出门"
}

function actionLine(item: PlanItem): string {
  const outing = item.purposes.filter((purpose) => purpose === "pee" || purpose === "poop" || purpose === "exercise")
  const care = item.purposes.filter((purpose) => purpose === "meal" || purpose === "water")
  const outingText = outing.map((purpose) => PURPOSE_LABEL[purpose]).join("、")
  const careText = care.map((purpose) => PURPOSE_LABEL[purpose]).join("、")
  if (outingText && careText) return `${outingText}。可以一起${careText}`
  return outingText || careText
}

function shortReason(reason: string): string {
  return reason.replace(/一天大约两次里的另一次。?/g, "").replace(/今天的一次散步。?/g, "").trim()
}

function snacksToday(now: Date): number {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return (state.events.snacks ?? []).reduce((sum, snack) => {
    const at = new Date(snack.at)
    return at >= start && at <= now ? sum + snack.grams : sum
  }, 0)
}

function balanceHtml(now: Date): string {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const meals = loggedMealGrams(state.events.meals, start, now)
  const waters = loggedWaterMl(state.events.waters, start, now)
  const energy = dailyEnergyKcal(state.pet)
  const density = foodEnergy(state.food)
  const water = dailyWaterMl(state.pet)
  const lines: string[] = []
  if (energy && density) {
    const grams = gramsForKcal(energy, density.kcalPerKg)
    if (grams) {
      const leftLow = Math.max(0, grams.low - meals.grams - snacksToday(now))
      const leftHigh = Math.max(0, grams.high - meals.grams - snacksToday(now))
      lines.push(
        `今天吃饭：建议 ${grams.low === grams.high ? grams.low : `${grams.low}–${grams.high}`} 克，已记 ${formatAmount(meals.grams)} 克，还剩大约 ${leftLow === leftHigh ? leftLow : `${leftLow}–${leftHigh}`} 克。`,
      )
    }
  } else if (energy) {
    lines.push(`今天吃饭：建议 ${Math.round(energy.low)}–${Math.round(energy.high)} 千卡，已记 ${formatAmount(meals.grams)} 克。补上狗粮代谢能后才能看还剩多少克。`)
  }
  if (meals.missing > 0) lines.push(`今天有 ${meals.missing} 顿还没记克重。`)
  if (water) {
    const leftLow = Math.max(0, water.low - waters.ml)
    const leftHigh = Math.max(0, water.high - waters.ml)
    lines.push(
      `今天喝水：全天建议 ${water.low}–${water.high} 毫升，已记 ${formatAmount(waters.ml)} 毫升，按记录还差大约 ${leftLow}–${leftHigh} 毫升。碗里保持有清水。`,
    )
  }
  const snacks = snacksToday(now)
  if (snacks > 0) lines.push(`今天零食已记 ${formatAmount(snacks)} 克，算进还剩的克数。`)
  if (state.pet.energy === "high") lines.push("精力偏高只多一次出门。喂量仍按维持量，体况变化时按兽医给的目标调整。")
  lines.push(`今天按 ${mealsPerDay(state.pet)} 顿安排。结余只算今天。`)
  return lines.map((line) => `<p>${esc(line)}</p>`).join("")
}

function downloadBackup(): void {
  const blob = new Blob([exportState(state)], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = "dog-walk-backup.json"
  link.click()
  URL.revokeObjectURL(url)
  state.exportedAt = new Date().toISOString()
  saveState(state)
  const note = document.querySelector("#backup-note")
  if (note) note.textContent = "备份已导出。"
  refreshPlan()
}

function onImport(event: Event): void {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || !input.files?.[0]) return
  const file = input.files[0]
  void file.text().then((raw) => {
    const next = importState(raw)
    const note = document.querySelector("#backup-note")
    if (!next) {
      if (note) note.textContent = "这份文件读不出来。"
      return
    }
    if (!window.confirm("导入会替换现在的资料和记录。继续？")) return
    state = next
    saveState(state)
    fillPet()
    fillFood()
    fillWindows()
    enhanceWhen()
    fillRecords()
    refreshPlan()
    if (note) note.textContent = "备份已导入。"
  })
  input.value = ""
}

async function enableNotify(): Promise<void> {
  const note = document.querySelector("#notify-note")
  if (!("Notification" in window)) {
    if (note) note.textContent = "这个浏览器不能发通知。过点的事情仍会留在首页。"
    return
  }
  const permission = await Notification.requestPermission()
  if (note) note.textContent = permission === "granted" ? "到点提醒已打开。" : "没有允许通知。过点的事情仍会留在首页。"
}

function maybeNotify(item: PlanItem | undefined, now: Date): void {
  if (!item || !("Notification" in window) || Notification.permission !== "granted") return
  if (!isLate(item, now)) return
  const key = `${item.idealAt}:${item.purposes.join(",")}`
  if (key === notifiedKey) return
  notifiedKey = key
  new Notification("今天的安排", { body: `已过点。${actionLine(item)}` })
}

function openNextLog(item: PlanItem, focus: boolean): void {
  const mount = document.querySelector("#next-log")
  if (!(mount instanceof HTMLElement)) return
  mount.hidden = false
  const key = `${item.at}:${item.purposes.join(",")}`
  const meal = item.purposes.includes("meal")
  const water = item.purposes.includes("water")
  const outing = item.purposes.some((purpose) => purpose === "pee" || purpose === "poop" || purpose === "exercise")
  showWrap("next-grams-wrap", meal)
  showWrap("next-ml-wrap", water)
  showWrap("next-poop-wrap", outing)
  showWrap("next-pee-wrap", outing)
  if (openLogKey !== key) {
    openLogKey = key
    setValue("next-at", toLocalInput(new Date()))
    const grams = suggestedMealGrams(state.pet, state.food, state.events.meals, state.events.snacks ?? [], new Date())
    if (meal && grams != null) setValue("next-grams", String(grams))
    const ml = nextWaterMl(state.pet, state.events.waters, new Date(), todayWaterSlots())
    if (water && ml != null) setValue("next-ml", String(ml))
    else if (water) {
      const fallback = suggestedWaterMl(state.pet)
      if (fallback != null) setValue("next-ml", String(fallback))
    }
    setChecked("next-pee", item.purposes.includes("pee"))
    setChecked("next-poop", item.purposes.includes("poop"))
  }
  if (focus) mount.scrollIntoView({ block: "start" })
}

function showWrap(id: string, on: boolean): void {
  const element = document.getElementById(id)
  if (element instanceof HTMLElement) element.hidden = !on
}

function saveNextItem(): void {
  const item = lastItems.find((entry) => `${entry.at}:${entry.purposes.join(",")}` === openLogKey) ?? lastItems[0]
  if (!item) return
  const at = fromLocalInput(value("next-at"))
  if (!at) return
  const meal = item.purposes.includes("meal")
  const water = item.purposes.includes("water")
  const outing = item.purposes.some((purpose) => purpose === "pee" || purpose === "poop" || purpose === "exercise")
  const grams = optionalNumber(value("next-grams"))
  const ml = optionalNumber(value("next-ml"))
  if ((meal && (grams == null || grams <= 0)) || (water && (ml == null || ml <= 0))) {
    showLogError("next-error", true)
    return
  }
  showLogError("next-error", false)
  if (meal && grams != null) state.events.meals = [...state.events.meals, { id: crypto.randomUUID(), at, grams }]
  if (water && ml != null) state.events.waters = [...state.events.waters, { id: crypto.randomUUID(), at, ml }]
  if (outing) {
    state.events.walks = [
      ...state.events.walks,
      { id: crypto.randomUUID(), at, durationMin: null, pooped: checked("next-poop"), peed: checked("next-pee") },
    ]
  }
  state.skips = state.skips.filter((skip) => skip !== item.idealAt)
  saveState(state)
  openLogKey = ""
  fillRecords()
  refreshPlan()
}

function deferItem(item: PlanItem): void {
  if (!state.skips.includes(item.idealAt)) state.skips = [...state.skips, item.idealAt]
  saveState(state)
  refreshPlan()
}

function restoreUndo(): void {
  if (!undo) return
  if (undo.kind === "meal") state.events.meals = [...state.events.meals, undo.row as MealEvent]
  if (undo.kind === "water") state.events.waters = [...state.events.waters, undo.row as WaterEvent]
  if (undo.kind === "walk") state.events.walks = [...state.events.walks, undo.row as WalkEvent]
  if (undo.kind === "snack") state.events.snacks = [...(state.events.snacks ?? []), undo.row as SnackEvent]
  undo = null
  saveState(state)
  fillRecords()
  refreshPlan()
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }
    return map[char] ?? char
  })
}
