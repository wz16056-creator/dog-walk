import type { Events, Pet, PlanItem, Purpose, TimeWindow } from "./types"

type Interval = { start: Date; end: Date }

type Raw = {
  at: Date
  idealAt: Date
  purposes: Purpose[]
  reason: string
  ruleIds: string[]
  outsideWindow: boolean
  priorityPoopCheck: boolean
}

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

export function ageInMonths(pet: Pet): number {
  return pet.ageYears * 12 + pet.ageMonths
}

export function peeIntervalHours(pet: Pet): number {
  if (pet.housetraining) return 1
  return Math.min(Math.max(ageInMonths(pet), 1), 4)
}

export function isSenior(pet: Pet): boolean {
  if (pet.lifespanYears == null || pet.lifespanYears <= 0) return false
  const age = pet.ageYears + pet.ageMonths / 12
  return age >= 0.75 * pet.lifespanYears
}

export function overnightMaxHours(pet: Pet): number {
  const interval = peeIntervalHours(pet)
  if (interval < 4) return interval
  if (isSenior(pet)) return 4
  return 8
}

export function planNext24Hours(
  now: Date,
  pet: Pet,
  windows: TimeWindow[],
  events: Events,
): PlanItem[] {
  const horizon = new Date(now.getTime() + DAY)
  const spans = materializeWindows(windows, now, horizon)
  const gaps = nightGaps(spans)
  const raw: Raw[] = []

  raw.push(...peeItems(now, horizon, pet, events, spans, gaps))
  raw.push(...waterItems(now, horizon, pet, events, spans))
  raw.push(...poopItems(now, horizon, events, spans))
  raw.push(...exerciseItems(now, horizon, pet, spans))
  markMissingPoop(now, events, raw)

  return finalize(raw)
    .filter((item) => item.at.getTime() >= now.getTime() && item.at.getTime() <= horizon.getTime())
    .map(toPlan)
}

function peeItems(
  now: Date,
  horizon: Date,
  pet: Pet,
  events: Events,
  spans: Interval[],
  gaps: Interval[],
): Raw[] {
  const intervalMs = peeIntervalHours(pet) * HOUR
  const nightMaxMs = overnightMaxHours(pet) * HOUR
  const items: Raw[] = []
  let prev: Date | null = lastPee(events, now)
  let safety = 0

  if (prev && prev.getTime() + intervalMs <= now.getTime()) {
    items.push(peeRaw(now, now, !contains(now, spans), pet, false))
    prev = new Date(now)
  }

  if (!prev) {
    const slot = firstSlot(now, horizon, spans)
    if (!slot) return items
    items.push(peeRaw(slot, slot, false, pet, false))
    prev = slot
  }

  while (prev && safety++ < 48) {
    const dueFrom = prev
    const nextDue: Date = new Date(dueFrom.getTime() + intervalMs)
    if (nextDue.getTime() > horizon.getTime()) break

    const gap: Interval | undefined = gaps.find(
      (span) => nextDue.getTime() > span.start.getTime() && nextDue.getTime() < span.end.getTime(),
    )
    if (gap) {
      const morning: Date = gap.end
      if (morning.getTime() - prev.getTime() <= nightMaxMs + 1000) {
        if (morning.getTime() > horizon.getTime()) break
        if (morning.getTime() > now.getTime()) {
          items.push(peeRaw(morning, morning, false, pet, false))
          prev = morning
          continue
        }
        break
      }
      const extra: Date = new Date(dueFrom.getTime() + nightMaxMs)
      if (extra.getTime() >= morning.getTime() || extra.getTime() > horizon.getTime()) break
      if (extra.getTime() > now.getTime()) {
        items.push(peeRaw(extra, extra, true, pet, true))
      }
      prev = extra.getTime() > prev.getTime() ? extra : new Date(prev.getTime() + nightMaxMs)
      continue
    }

    if (nextDue.getTime() <= now.getTime()) {
      items.push(peeRaw(now, now, !contains(now, spans), pet, false))
      prev = new Date(now)
      continue
    }

    const snapped = snap(nextDue, spans, now)
    const waited = snapped.at.getTime() - prev.getTime()
    if (!snapped.outside && waited <= intervalMs + 60_000) {
      items.push(peeRaw(snapped.at, nextDue, false, pet, false))
      prev = snapped.at
    } else {
      items.push(peeRaw(nextDue, nextDue, true, pet, false))
      prev = nextDue
    }
  }

  return items
}

function waterItems(
  now: Date,
  horizon: Date,
  pet: Pet,
  events: Events,
  spans: Interval[],
): Raw[] {
  const items: Raw[] = []
  for (const water of events.waters) {
    const drunk = new Date(water.at)
    const opening = nextWindowStart(drunk, spans, now, horizon)
    if (!opening) continue
    items.push({
      at: opening,
      idealAt: opening,
      purposes: ["pee"],
      outsideWindow: false,
      priorityPoopCheck: false,
      ruleIds: ["water-after", peeRule(pet)],
      reason: `${peeCore(pet)}喝过水之后，在下一次空档再给一次撒尿机会（OSU、AKC、VCA）。记录里没有体积，次数不改变小时间隔。多尿通常要看每天是否超过约 45 ml/kg（Osborne, 2014）。${maleNote(pet)}`,
    })
  }
  return items
}

function poopItems(now: Date, horizon: Date, events: Events, spans: Interval[]): Raw[] {
  const meals = upcomingMeals(events, now, horizon)
  const items: Raw[] = []

  if (meals.length === 0) {
    for (const slot of genericSlots(spans, now, horizon, 2)) {
      items.push(poopRaw(slot, slot, false, "none"))
    }
    return items
  }

  for (const meal of meals) {
    const placed = placeAfterMeal(meal, spans, now, horizon)
    if (placed) items.push(poopRaw(placed.at, placed.ideal, placed.outside, "meal"))
  }

  if (meals.length === 1 && items.length === 1) {
    const taken = items[0]?.at
    const extra = genericSlots(spans, now, horizon, 4).find(
      (slot) => !taken || Math.abs(slot.getTime() - taken.getTime()) > 20 * 60 * 1000,
    )
    if (extra) items.push(poopRaw(extra, extra, false, "second"))
  }

  return items
}

function exerciseItems(now: Date, horizon: Date, pet: Pet, spans: Interval[]): Raw[] {
  const count = pet.energy === "high" ? 3 : 2
  const future = spans.filter(
    (span) => span.end.getTime() > now.getTime() && span.start.getTime() <= horizon.getTime(),
  )
  const chosen = spread(future, count)
  const items: Raw[] = []
  for (const span of chosen) {
    const at = now.getTime() >= span.start.getTime() && now.getTime() <= span.end.getTime()
      ? new Date(now)
      : span.start
    if (at.getTime() < now.getTime() || at.getTime() > horizon.getTime()) continue
    items.push(exerciseRaw(at, at, false, pet))
  }
  let guard = 0
  while (items.length < count && guard++ < count) {
    const at = new Date(now.getTime() + (items.length + 1) * 4 * HOUR)
    if (at.getTime() > horizon.getTime()) break
    items.push(exerciseRaw(at, at, true, pet))
  }
  return items
}

function markMissingPoop(now: Date, events: Events, items: Raw[]): void {
  const since = now.getTime() - DAY
  const recent = events.walks.filter((walk) => {
    const time = new Date(walk.at).getTime()
    return time <= now.getTime() && time >= since
  })
  if (recent.length === 0 || recent.some((walk) => walk.pooped)) return
  const earliest = items
    .filter((item) => item.purposes.includes("poop"))
    .sort((a, b) => a.at.getTime() - b.at.getTime())[0]
  if (!earliest) return
  earliest.priorityPoopCheck = true
  earliest.ruleIds.push("poop-priority")
  earliest.reason =
    "最近 24 小时的遛狗记录里没有成功排便，这一趟优先确认是否排便。这是观察提示，不是诊断。" +
    earliest.reason
}

function peeRaw(at: Date, ideal: Date, outside: boolean, pet: Pet, night: boolean): Raw {
  const ruleIds = [peeRule(pet)]
  if (pet.sex === "male") ruleIds.push("male-marking")
  if (outside) ruleIds.push(night ? nightRule(pet) : "snap-window")
  else if (at.getTime() !== ideal.getTime()) ruleIds.push("snap-window")

  let reason = peeCore(pet) + maleNote(pet)
  if (night && outside) {
    const hours = overnightMaxHours(pet)
    reason =
      `需要额外出门。理想时间 ${hm(ideal)}。晚上最后一档到早上第一档超过了可以等待的 ${hours} 小时。` +
      reason
  } else if (outside) {
    reason = `需要额外出门。理想时间 ${hm(ideal)}。下一段空档会超过这一档的排泄间隔。` + reason
  } else if (at.getTime() !== ideal.getTime()) {
    reason = `理想时间 ${hm(ideal)}，不在空档里，已挪到最近且仍在未来的空档端点。` + reason
  }
  return {
    at,
    idealAt: ideal,
    purposes: ["pee"],
    reason,
    ruleIds,
    outsideWindow: outside,
    priorityPoopCheck: false,
  }
}

function poopRaw(at: Date, ideal: Date, outside: boolean, kind: "meal" | "none" | "second"): Raw {
  const ruleIds = ["poop-frequency"]
  let reason =
    "健康成年犬一天大约排便 1–3 次，这里安排约 2 次（Stetina 等, Veterinary Dermatology, 2015）。"
  if (kind === "meal") {
    ruleIds.push("poop-post-meal-2h", "meal-clock-assumption")
    reason +=
      "这一次放在饭后 2 小时内：实验室犬有 33% 的排便发生在饭后前 2 小时（Neurogastroenterology & Motility, 1993）。吃饭钟点沿用最近一天的记录，这是日程假设。"
  } else if (kind === "second") {
    ruleIds.push("poop-no-meal")
    reason += "一天大约 2 次里的另一次。没有第二个吃饭钟点可以对齐饭后 2 小时。"
  } else {
    ruleIds.push("poop-no-meal")
    reason += "无法对齐饭后 2 小时。没有吃饭记录，所以放在空档里。不编造固定饭点。"
  }
  if (outside) {
    ruleIds.push("snap-window")
    reason = `需要额外出门。理想时间 ${hm(ideal)}。这段饭后 2 小时里没有你的空档。` + reason
  }
  return {
    at,
    idealAt: ideal,
    purposes: ["poop"],
    reason,
    ruleIds,
    outsideWindow: outside,
    priorityPoopCheck: false,
  }
}

function exerciseRaw(at: Date, ideal: Date, outside: boolean, pet: Pet): Raw {
  const ruleIds = ["exercise-walks", "exercise-no-minutes"]
  const parts = [
    "多数狗每天至少 1–2 次散步，拆开比一次走完更合适（PDSA）。没有可靠的单次分钟数，所以不写走多久。",
  ]
  if (pet.energy === "high") {
    ruleIds.push("exercise-high-energy")
    parts.push("精力偏高，所以在两次之外再加一次活动性外出。工作犬通常需要更多，但没有统一的加时公式（PDSA）。")
  }
  if (isSenior(pet)) {
    ruleIds.push("senior-exercise")
    parts.push("已经进入预期寿命的最后 25%（AAHA 2019）。这一趟改成短一些、勤一些、走熟悉的路，按狗自己的步伐（PDSA）。")
  }
  const months = ageInMonths(pet)
  if (months < 3) {
    ruleIds.push("puppy-soft-ground")
    parts.push(
      "未满约 3 月龄：选软地面，让狗自己决定节奏，不要爬楼梯，不要强迫奔跑。这条队列证据来自纽芬兰、拉布拉多、兰波格和爱尔兰猎狼犬（Krontveit 等, 2012）。VCA 也建议所有幼犬在骨骼成熟前避免长时间慢跑、爬山、跳跃和竞技敏捷。",
    )
  }
  if (pet.adultSize === "small" && months < 7) {
    ruleIds.push("puppy-size-maturity")
    parts.push("预期成年体型是小型，大约 6 个月出头之前避免剧烈的强迫运动（VCA）。")
  }
  if (pet.adultSize === "giant" && months < 18) {
    ruleIds.push("puppy-size-maturity")
    parts.push("预期成年体型是巨型，接近 1 岁半之前避免剧烈的强迫运动（VCA）。")
  }
  let reason = parts.join("")
  if (outside) {
    ruleIds.push("snap-window")
    reason = `需要额外出门。理想时间 ${hm(ideal)}。现有空档不够安排这次活动。` + reason
  }
  return {
    at,
    idealAt: ideal,
    purposes: ["exercise"],
    reason,
    ruleIds,
    outsideWindow: outside,
    priorityPoopCheck: false,
  }
}

function peeRule(pet: Pet): string {
  if (pet.housetraining) return "pee-housetraining-hourly"
  if (peeIntervalHours(pet) < 4) return "pee-hour-per-month"
  return "pee-adult-4h"
}

function nightRule(pet: Pet): string {
  if (peeIntervalHours(pet) < 4) return "pee-hour-per-month"
  if (isSenior(pet)) return "pee-senior-overnight-4h"
  return "pee-overnight-8h"
}

function peeCore(pet: Pet): string {
  if (pet.housetraining) {
    return "正在如厕训练：在家时大约每小时带出去一次（OSU Herron），这一段不用月龄小时数。"
  }
  const hours = peeIntervalHours(pet)
  if (hours < 4) {
    return `幼犬两次出门的间隔大约是月龄小时数，这里是 ${hours} 小时。OSU 兽医医学中心、OSU Indoor Pet 和 VCA 都是这个写法。AKC 另有 16 周后按月龄加 1 小时的说法，这里采用更短的月龄小时数。`
  }
  return "大约每 4 小时给一次撒尿机会（OSU Indoor Pet：能安排时大约每 4 小时外出）。月龄小时数如果更长，也停在 4 小时，不按最大憋尿时间拉长。"
}

function maleNote(pet: Pet): string {
  if (pet.sex !== "male") return ""
  return "公狗同一次出门常会多次短暂停下：10 分钟草地散步里，正常公狗平均 6.9 次尝试，母狗多为 1–2 次（Atalan 等, 1999）。这不改变出门间隔。"
}

const PHYSIOLOGY =
  "作为对照：健康成犬每天尿量约 20–40 ml/kg（Osborne, 2014），雄性比格 12 月龄膀胱容量约 10 ml/kg、24 月龄约 12.9 ml/kg（Porato 等, 2021, n=6）。按这两个数，灌到测得容量往往要数小时到十余小时，所以这里用的是更勤的机会间隔。"

function lastPee(events: Events, now: Date): Date | null {
  let best: Date | null = null
  for (const walk of events.walks) {
    if (!walk.peed) continue
    const time = new Date(walk.at)
    if (time.getTime() > now.getTime()) continue
    if (!best || time.getTime() > best.getTime()) best = time
  }
  return best
}

function upcomingMeals(events: Events, now: Date, horizon: Date): Date[] {
  const past = events.meals
    .map((meal) => new Date(meal.at))
    .filter((time) => time.getTime() <= now.getTime())
    .sort((a, b) => b.getTime() - a.getTime())
  const found: Date[] = []
  const seen = new Set<number>()
  const add = (time: Date) => {
    const key = time.getTime()
    if (seen.has(key) || time.getTime() > horizon.getTime()) return
    seen.add(key)
    found.push(time)
  }

  for (const meal of past) {
    if (meal.getTime() + 2 * HOUR > now.getTime()) add(meal)
  }
  if (past.length === 0) return found

  const latestKey = dayKey(past[0]!)
  const clocks = new Map<string, { h: number; m: number }>()
  for (const meal of past) {
    if (dayKey(meal) !== latestKey) continue
    clocks.set(`${meal.getHours()}:${meal.getMinutes()}`, {
      h: meal.getHours(),
      m: meal.getMinutes(),
    })
  }
  for (const clock of clocks.values()) {
    const next = nextClock(clock, now, horizon)
    if (next) add(next)
  }
  return found.sort((a, b) => a.getTime() - b.getTime())
}

function nextClock(clock: { h: number; m: number }, now: Date, horizon: Date): Date | null {
  const occurrence = new Date(now.getFullYear(), now.getMonth(), now.getDate(), clock.h, clock.m, 0, 0)
  if (occurrence.getTime() <= now.getTime()) occurrence.setDate(occurrence.getDate() + 1)
  if (occurrence.getTime() > horizon.getTime()) return null
  return occurrence
}

function placeAfterMeal(
  meal: Date,
  spans: Interval[],
  now: Date,
  horizon: Date,
): { at: Date; ideal: Date; outside: boolean } | null {
  const open = meal.getTime()
  const close = meal.getTime() + 2 * HOUR
  let best: number | null = null
  for (const span of spans) {
    const slot = Math.max(span.start.getTime(), open, now.getTime())
    if (slot <= span.end.getTime() && slot <= close && slot <= horizon.getTime() && slot >= now.getTime()) {
      if (best == null || slot < best) best = slot
    }
  }
  if (best != null) return { at: new Date(best), ideal: new Date(best), outside: false }
  const ideal = new Date(Math.min(close, horizon.getTime()))
  if (ideal.getTime() <= now.getTime()) return null
  return { at: ideal, ideal, outside: true }
}

function genericSlots(spans: Interval[], now: Date, horizon: Date, limit: number): Date[] {
  const slots: Date[] = []
  for (const span of spans) {
    if (span.end.getTime() <= now.getTime() || span.start.getTime() > horizon.getTime()) continue
    const slot = now.getTime() >= span.start.getTime() && now.getTime() <= span.end.getTime()
      ? new Date(now)
      : span.start
    if (slot.getTime() < now.getTime() || slot.getTime() > horizon.getTime()) continue
    if (slots.some((existing) => Math.abs(existing.getTime() - slot.getTime()) <= 20 * 60 * 1000)) continue
    slots.push(slot)
    if (slots.length >= limit) break
  }
  return slots
}

function firstSlot(now: Date, horizon: Date, spans: Interval[]): Date | null {
  if (contains(now, spans)) return new Date(now)
  const next = spans.find((span) => span.start.getTime() > now.getTime() && span.start.getTime() <= horizon.getTime())
  return next ? new Date(next.start) : null
}

function nextWindowStart(after: Date, spans: Interval[], now: Date, horizon: Date): Date | null {
  const starts = spans
    .map((span) => span.start)
    .filter((start) => start.getTime() >= after.getTime() && start.getTime() >= now.getTime() && start.getTime() <= horizon.getTime())
    .sort((a, b) => a.getTime() - b.getTime())
  return starts[0] ? new Date(starts[0]) : null
}

function snap(ideal: Date, spans: Interval[], now: Date): { at: Date; outside: boolean } {
  if (contains(ideal, spans) && ideal.getTime() > now.getTime()) return { at: ideal, outside: false }
  const edges: Date[] = []
  for (const span of spans) {
    if (span.start.getTime() > now.getTime()) edges.push(span.start)
    if (span.end.getTime() > now.getTime()) edges.push(span.end)
  }
  if (edges.length === 0) return { at: ideal, outside: true }
  edges.sort(
    (a, b) =>
      Math.abs(a.getTime() - ideal.getTime()) - Math.abs(b.getTime() - ideal.getTime()) ||
      a.getTime() - b.getTime(),
  )
  return { at: edges[0]!, outside: false }
}

function contains(time: Date, spans: Interval[]): boolean {
  return spans.some(
    (span) => time.getTime() >= span.start.getTime() && time.getTime() <= span.end.getTime(),
  )
}

function spread(spans: Interval[], count: number): Interval[] {
  if (spans.length === 0 || count <= 0) return []
  if (spans.length === 1 || count === 1) return [spans[0]!]
  if (count === 2 || spans.length < 3) return [spans[0]!, spans[spans.length - 1]!]
  const mid = spans[Math.floor((spans.length - 1) / 2)]!
  const picked = [spans[0]!, mid, spans[spans.length - 1]!]
  const seen = new Set<number>()
  return picked.filter((span) => {
    if (seen.has(span.start.getTime())) return false
    seen.add(span.start.getTime())
    return true
  })
}

function materializeWindows(windows: TimeWindow[], now: Date, horizon: Date): Interval[] {
  const spans: Interval[] = []
  for (const day of eachDay(addDays(now, -1), addDays(horizon, 1))) {
    for (const window of windows) {
      const startClock = parseClock(window.start)
      const endClock = parseClock(window.end)
      if (!startClock || !endClock) continue
      const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), startClock.h, startClock.m, 0, 0)
      const end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), endClock.h, endClock.m, 0, 0)
      if (end > start) spans.push({ start, end })
    }
  }
  spans.sort((a, b) => a.start.getTime() - b.start.getTime())
  return spans
}

function nightGaps(spans: Interval[]): Interval[] {
  const byDay = new Map<string, Interval[]>()
  for (const span of spans) {
    const key = dayKey(span.start)
    const list = byDay.get(key) ?? []
    list.push(span)
    byDay.set(key, list)
  }
  const days = [...byDay.keys()].sort()
  const gaps: Interval[] = []
  for (let index = 0; index < days.length - 1; index++) {
    const today = byDay.get(days[index]!)!
    const tomorrow = byDay.get(days[index + 1]!)!
    const todayDate = today[0]!.start
    const tomorrowDate = tomorrow[0]!.start
    if (!isNextDay(todayDate, tomorrowDate)) continue
    const last = today.reduce((best, span) => (span.end > best.end ? span : best))
    const first = tomorrow.reduce((best, span) => (span.start < best.start ? span : best))
    if (first.start > last.end) gaps.push({ start: last.end, end: first.start })
  }
  return gaps
}

function finalize(items: Raw[]): Raw[] {
  const sorted = [...items].sort((a, b) => a.at.getTime() - b.at.getTime() || a.idealAt.getTime() - b.idealAt.getTime())
  const merged: Raw[] = []
  for (const item of sorted) {
    const previous = merged[merged.length - 1]
    if (previous && item.at.getTime() - previous.at.getTime() <= 20 * 60 * 1000) {
      previous.purposes = uniquePurposes([...previous.purposes, ...item.purposes])
      previous.ruleIds = unique([...previous.ruleIds, ...item.ruleIds, "merge-20"])
      const mergeNote = previous.reason.includes("合成一次出门")
        ? ""
        : "两条相距不到 20 分钟，合成一次出门。这是为了避免时刻叠在一起，不是生理常数。"
      previous.reason = `${previous.reason}${item.reason}${mergeNote}`
      previous.outsideWindow = previous.outsideWindow || item.outsideWindow
      previous.priorityPoopCheck = previous.priorityPoopCheck || item.priorityPoopCheck
      if (item.idealAt < previous.idealAt) previous.idealAt = item.idealAt
    } else {
      merged.push({
        ...item,
        purposes: [...item.purposes],
        ruleIds: [...item.ruleIds],
      })
    }
  }

  const firstPee = merged.find((item) => item.purposes.includes("pee"))
  if (firstPee) {
    firstPee.reason += PHYSIOLOGY
    firstPee.ruleIds = unique([...firstPee.ruleIds, "pee-physiology"])
  }

  for (const item of merged) {
    if (item.purposes.includes("pee") || item.purposes.includes("poop")) {
      item.reason += "到了排泄地点给 2–3 分钟（OSU Herron）。这不是整趟散步的长度。"
      item.ruleIds = unique([...item.ruleIds, "potty-dwell"])
    }
    item.purposes = uniquePurposes(item.purposes)
    item.ruleIds = unique(item.ruleIds)
  }
  return merged
}

function toPlan(item: Raw): PlanItem {
  return {
    at: item.at.toISOString(),
    idealAt: item.idealAt.toISOString(),
    purposes: item.purposes,
    reason: item.reason,
    ruleIds: item.ruleIds,
    outsideWindow: item.outsideWindow,
    priorityPoopCheck: item.priorityPoopCheck,
  }
}

function uniquePurposes(purposes: Purpose[]): Purpose[] {
  const order: Purpose[] = ["pee", "poop", "exercise"]
  return order.filter((purpose) => purposes.includes(purpose))
}

function unique(values: string[]): string[] {
  return [...new Set(values)]
}

function hm(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function isNextDay(today: Date, tomorrow: Date): boolean {
  const next = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
  return (
    next.getFullYear() === tomorrow.getFullYear() &&
    next.getMonth() === tomorrow.getMonth() &&
    next.getDate() === tomorrow.getDate()
  )
}

function eachDay(from: Date, to: Date): Date[] {
  const days: Date[] = []
  const cursor = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate())
  while (cursor <= end) {
    days.push(new Date(cursor))
    cursor.setDate(cursor.getDate() + 1)
  }
  return days
}

function parseClock(value: string): { h: number; m: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return null
  const h = Number(match[1])
  const m = Number(match[2])
  if (h > 23 || m > 59) return null
  return { h, m }
}
