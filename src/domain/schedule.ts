import {
  dailyEnergyKcal,
  dailyWaterMl,
  foodEnergy,
  formatRange,
  formatSpan,
  gramsForKcal,
  loggedWaterMl,
  mealsPerDay,
  remainingMealGrams,
  remainingWaterRange,
  servingOf,
} from "./care"
import type { Events, Food, Pet, PlanItem, Purpose, TimeWindow } from "./types"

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
  food: Food | null = null,
  skips: string[] = [],
): PlanItem[] {
  const horizon = new Date(now.getTime() + DAY)
  const spans = materializeWindows(windows, now, horizon)
  const gaps = nightGaps(spans)
  const raw: Raw[] = []

  raw.push(...peeItems(now, horizon, pet, events, spans, gaps))
  raw.push(...waterItems(now, horizon, pet, events, spans))
  raw.push(...careItems(now, horizon, pet, events, spans, food))
  raw.push(...poopItems(now, horizon, events, spans))
  raw.push(...exerciseItems(now, horizon, pet, events, spans))
  markMissingPoop(now, events, raw)
  const planned = finalize(raw, spans)
  deferSkipped(planned, skips, spans, now, horizon)

  return planned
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
    const due = new Date(prev.getTime() + intervalMs)
    items.push(peeRaw(now, due, !contains(now, spans), pet, false))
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
      const evening = nextEveningWindow(dueFrom, gap, spans, now, horizon)
      if (evening) {
        items.push(peeRaw(evening, nextDue, false, pet, false))
        prev = evening
        continue
      }
      const morning: Date = gap.end
      if (nightCanWaitUntilMorning(pet, gap)) {
        if (morning.getTime() > horizon.getTime()) break
        if (morning.getTime() > now.getTime()) {
          const morningPee = peeRaw(morning, morning, false, pet, false)
          if (nightIsABitLong(pet, gap)) {
            morningPee.reason = "夜里略长于 8 小时。"
            morningPee.ruleIds.push("pee-night-grace")
          }
          items.push(morningPee)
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
      items.push(peeRaw(now, nextDue, !contains(now, spans), pet, false))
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
    if (peedBetween(events, drunk, opening)) continue
    items.push({
      at: opening,
      idealAt: opening,
      purposes: ["pee"],
      outsideWindow: false,
      priorityPoopCheck: false,
      ruleIds: ["water-after", peeRule(pet)],
      reason: "喝过水之后，下一档再撒尿。",
    })
  }
  return items
}

function poopItems(now: Date, horizon: Date, events: Events, spans: Interval[]): Raw[] {
  const meals = upcomingMeals(events, now, horizon)
  const items: Raw[] = []
  const poopsToday = events.walks.filter((walk) => {
    const time = new Date(walk.at)
    return walk.pooped && time.getTime() <= now.getTime() && time.getTime() >= now.getTime() - DAY
  }).length
  if (poopsToday >= 2) return items

  if (meals.length === 0) {
    for (const slot of genericSlots(spans, now, horizon, 2 - poopsToday)) {
      items.push(poopRaw(slot, slot, false, "none"))
    }
    return items
  }

  for (const meal of meals) {
    if (poopedAfter(events, meal, now)) continue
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

function exerciseItems(now: Date, horizon: Date, pet: Pet, events: Events, spans: Interval[]): Raw[] {
  const target = pet.energy === "high" ? 3 : 2
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const walked = events.walks.filter((walk) => {
    const time = new Date(walk.at)
    return time.getTime() >= start.getTime() && time.getTime() <= now.getTime()
  }).length
  const count = Math.max(0, target - walked)
  if (count === 0) return []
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
    items.push(exerciseRaw(at, span.start, false, pet))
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
  earliest.reason = `优先确认是否排便。${earliest.reason}`
}

function mealLine(
  mealServing: { low: number; high: number } | null,
  grams: { low: number; high: number } | null,
  food: Food | null,
  leftover: number | null,
): string {
  if (!mealServing) return "先写下体重，才能估算这一顿的能量。"
  const kcal = formatRange(mealServing, "千卡")
  if (!grams) return `这一顿${kcal}。包装有代谢能，或补上粗灰分后，可以换成克。`
  const bag = food?.name.trim() ? `${food.name.trim()}，` : ""
  const estimated = foodEnergy(food)?.source === "estimate" ? "按成分估算，" : ""
  if (leftover != null) {
    return `${bag}${estimated}今天还剩大约 ${leftover} 克，这一顿大约 ${leftover} 克（${formatSpan(mealServing)} 千卡）。`
  }
  return `${bag}${estimated}这一顿大约 ${formatSpan(grams)} 克（${formatSpan(mealServing)} 千卡）。`
}

function waterLine(
  waterServing: { low: number; high: number } | null,
  waterLeft: { low: number; high: number } | null,
  waterLogged: number,
  todaySlot: boolean,
  todayWaterSlots: number,
): string {
  if (!waterServing || !waterLeft) return "先写下体重，才能估算这一次的水量。"
  if (!todaySlot || waterLogged <= 0) return `这一次大约按全天水量拆开，${formatRange(waterServing, "毫升")}。`
  const slots = Math.max(1, todayWaterSlots)
  const low = Math.round(waterLeft.low / slots)
  const high = Math.round(waterLeft.high / slots)
  const each = low === high ? String(low) : `${Math.min(low, high)}–${Math.max(low, high)}`
  return `今天还剩大约 ${formatSpan(waterLeft)} 毫升，这一次大约 ${each} 毫升。`
}

function careItems(now: Date, horizon: Date, pet: Pet, events: Events, spans: Interval[], food: Food | null): Raw[] {
  const times = mealTimes(now, horizon, pet, events, spans)
  const servings = mealsPerDay(pet)
  const energy = dailyEnergyKcal(pet)
  const water = dailyWaterMl(pet)
  const mealServing = energy ? servingOf(energy, servings) : null
  const waterServing = water ? servingOf(water, servings) : null
  const density = foodEnergy(food)
  const grams = mealServing && density ? gramsForKcal(mealServing, density.kcalPerKg) : null
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const eatenToday = events.meals.filter((meal) => {
    const time = new Date(meal.at)
    return time.getTime() >= start.getTime() && time.getTime() <= now.getTime()
  }).length
  const leftover = eatenToday > 0 && food ? remainingMealGrams(pet, food, events.meals, events.snacks ?? [], now) : null
  const waterLogged = loggedWaterMl(events.waters, start, now).ml
  const waterDone = water != null && waterLogged >= water.high
  const waterLeft = remainingWaterRange(pet, events.waters, now)
  const drinksToday = (slotAt: Date) =>
    events.waters.some((waterEvent) => {
      const drunk = new Date(waterEvent.at).getTime()
      return drunk <= slotAt.getTime() && slotAt.getTime() - drunk <= 90 * 60 * 1000 && drunk <= now.getTime()
    })
  const todayWaterSlots = times.filter(
    (slot) => sameCalendarDay(slot.at, now) && !waterDone && !drinksToday(slot.at),
  ).length
  const items: Raw[] = []
  for (const slot of times) {
    const clockIds = slot.fromLog ? (["meal-clock-assumption"] as const) : (["meal-on-window"] as const)
    const ruleIds = ["meal-rer", "meal-mer", "meals-per-day", ...clockIds]
    if (grams) ruleIds.push("meal-grams-from-label")
    if (grams && density?.source === "estimate") ruleIds.push("meal-me-atwater")
    const todaySlot = sameCalendarDay(slot.at, now)
    items.push({
      at: slot.at,
      idealAt: slot.ideal,
      purposes: ["meal"],
      outsideWindow: false,
      priorityPoopCheck: false,
      ruleIds,
      reason: mealLine(mealServing, grams, food, todaySlot ? leftover : null),
    })
    if (todaySlot && waterDone) continue
    if (drinksToday(slot.at)) continue
    items.push({
      at: slot.at,
      idealAt: slot.ideal,
      purposes: ["water"],
      outsideWindow: false,
      priorityPoopCheck: false,
      ruleIds: ["water-ml-kg", "meals-per-day"],
      reason: waterLine(waterServing, waterLeft, waterLogged, todaySlot, todayWaterSlots),
    })
  }
  return items
}

function mealTimes(
  now: Date,
  horizon: Date,
  pet: Pet,
  events: Events,
  spans: Interval[],
): { at: Date; ideal: Date; fromLog: boolean }[] {
  const logged = upcomingMeals(events, now, horizon)
    .filter((time) => time.getTime() >= now.getTime())
    .map((time) => ({ at: time, ideal: time, fromLog: true }))
  const count = mealsPerDay(pet)
  const eatenToday = events.meals.filter((meal) => {
    const time = new Date(meal.at)
    return sameCalendarDay(time, now) && time.getTime() <= now.getTime()
  }).length
  const remainingToday = Math.max(0, count - eatenToday)
  const slots: { at: Date; ideal: Date; fromLog: boolean }[] = []
  for (const slot of logged) {
    if (sameCalendarDay(slot.at, now) && slots.filter((item) => sameCalendarDay(item.at, now)).length >= remainingToday) {
      continue
    }
    slots.push(slot)
  }
  if (slots.filter((item) => sameCalendarDay(item.at, now)).length >= remainingToday && slots.length > 0) {
    const later = slots.filter((item) => !sameCalendarDay(item.at, now))
    if (later.length > 0 || remainingToday === 0) return slots.sort((a, b) => a.at.getTime() - b.at.getTime())
  }

  const days = eachDay(now, horizon)
  for (const day of days) {
    const ofDay = spans.filter(
      (span) =>
        span.start.getFullYear() === day.getFullYear() &&
        span.start.getMonth() === day.getMonth() &&
        span.start.getDate() === day.getDate() &&
        span.start.getHours() < 21,
    )
    const pool = ofDay.length >= count ? ofDay : spans.filter((span) => sameCalendarDay(span.start, day))
    const candidates = pool
      .map((span) => {
        const at =
          now.getTime() >= span.start.getTime() && now.getTime() <= span.end.getTime()
            ? new Date(now)
            : new Date(span.start)
        return { at, ideal: new Date(span.start), fromLog: false }
      })
      .filter((slot) => slot.at.getTime() >= now.getTime() && slot.at.getTime() <= horizon.getTime())
    const loggedThatDay = slots.some((item) => sameCalendarDay(item.at, day) && item.fromLog)
    const ordered = loggedThatDay ? farthestFirst(candidates, slots, day) : spreadSlots(candidates, pool, count)
    for (const slot of ordered) {
      if (slots.some((item) => Math.abs(item.at.getTime() - slot.at.getTime()) < 90 * 60 * 1000)) continue
      if (sameCalendarDay(slot.at, now) && slots.filter((item) => sameCalendarDay(item.at, now)).length >= remainingToday) {
        continue
      }
      const dayCount = slots.filter((item) => sameCalendarDay(item.at, slot.at)).length
      const need = sameCalendarDay(slot.at, now) ? remainingToday : count
      if (dayCount >= need) continue
      slots.push(slot)
    }
  }
  return slots.sort((a, b) => a.at.getTime() - b.at.getTime())
}

function sameCalendarDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  )
}

function peeRaw(at: Date, ideal: Date, outside: boolean, pet: Pet, night: boolean): Raw {
  const ruleIds = [peeRule(pet)]
  if (pet.sex === "male") ruleIds.push("male-marking")
  if (outside) ruleIds.push(night ? nightRule(pet) : "snap-window")
  else if (at.getTime() !== ideal.getTime()) ruleIds.push("snap-window")

  let reason = peeCore(pet)
  if (night && outside) {
    const hours = overnightMaxHours(pet)
    reason = `需要额外出门。夜里到早上超过大约 ${hours} 小时。`
  } else if (outside) {
    reason = "需要额外出门。"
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
  let reason = "一天大约两次拉屎。"
  if (kind === "meal") {
    ruleIds.push("poop-post-meal-2h", "meal-clock-assumption")
    reason = "饭后 2 小时内。"
  } else if (kind === "second") {
    ruleIds.push("poop-no-meal")
    reason = "一天大约两次里的另一次。"
  } else {
    ruleIds.push("poop-no-meal")
    reason = "无法对齐饭后。"
  }
  if (outside) {
    ruleIds.push("snap-window")
    reason = `需要额外出门。${reason}`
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
  let reason = "今天的一次散步。"
  if (pet.energy === "high") {
    ruleIds.push("exercise-high-energy")
    reason = "精力偏高，今天多一次散步。"
  }
  if (isSenior(pet)) {
    ruleIds.push("senior-exercise")
    reason = `${reason}走熟悉的路。`
  }
  const months = ageInMonths(pet)
  if (months < 3) ruleIds.push("puppy-soft-ground")
  if (pet.adultSize === "small" && months < 7) ruleIds.push("puppy-size-maturity")
  if (pet.adultSize === "giant" && months < 18) ruleIds.push("puppy-size-maturity")
  if (outside) {
    ruleIds.push("snap-window")
    reason = `需要额外出门。${reason}`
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
  if (pet.housetraining) return "如厕训练期间大约每小时一次。"
  const hours = peeIntervalHours(pet)
  if (hours < 4) return `大约每 ${hours} 小时一次。`
  return "大约每 4 小时一次。"
}

function nightCanWaitUntilMorning(pet: Pet, gap: Interval): boolean {
  const gapMs = gap.end.getTime() - gap.start.getTime()
  if (peeIntervalHours(pet) >= 4 && !isSenior(pet)) return gapMs <= 9 * HOUR + 1000
  return gapMs <= overnightMaxHours(pet) * HOUR + 1000
}

function nightIsABitLong(pet: Pet, gap: Interval): boolean {
  if (peeIntervalHours(pet) < 4 || isSenior(pet)) return false
  const gapMs = gap.end.getTime() - gap.start.getTime()
  return gapMs > 8 * HOUR + 1000 && gapMs <= 9 * HOUR + 1000
}

function nextEveningWindow(
  prev: Date,
  gap: Interval,
  spans: Interval[],
  now: Date,
  horizon: Date,
): Date | null {
  const span = spans.find(
    (item) =>
      item.start.getTime() > prev.getTime() &&
      item.end.getTime() <= gap.start.getTime() + 1000 &&
      item.end.getTime() > now.getTime() &&
      item.start.getTime() <= horizon.getTime(),
  )
  if (!span) return null
  const slot =
    now.getTime() >= span.start.getTime() && now.getTime() <= span.end.getTime()
      ? new Date(now)
      : new Date(span.start)
  if (slot.getTime() < now.getTime() || slot.getTime() > horizon.getTime() || slot.getTime() <= prev.getTime()) {
    return null
  }
  return slot
}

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
  const later = edges.filter((edge) => edge.getTime() >= ideal.getTime())
  const pool = later.length > 0 ? later : edges
  pool.sort(
    (a, b) =>
      Math.abs(a.getTime() - ideal.getTime()) - Math.abs(b.getTime() - ideal.getTime()) ||
      a.getTime() - b.getTime(),
  )
  return { at: pool[0]!, outside: false }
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

function peedBetween(events: Events, from: Date, until: Date): boolean {
  return events.walks.some((walk) => {
    if (!walk.peed) return false
    const time = new Date(walk.at).getTime()
    return time >= from.getTime() && time <= until.getTime()
  })
}

function poopedAfter(events: Events, meal: Date, now: Date): boolean {
  return events.walks.some((walk) => {
    if (!walk.pooped) return false
    const time = new Date(walk.at).getTime()
    return time >= meal.getTime() && time <= now.getTime()
  })
}

function spreadSlots(
  candidates: { at: Date; ideal: Date; fromLog: boolean }[],
  pool: Interval[],
  count: number,
): { at: Date; ideal: Date; fromLog: boolean }[] {
  const picked = new Set(spread(pool, count).map((span) => span.start.getTime()))
  const chosen = candidates.filter((slot) => picked.has(slot.ideal.getTime()) || picked.has(slot.at.getTime()))
  return chosen.length > 0 ? chosen : candidates
}

function farthestFirst(
  candidates: { at: Date; ideal: Date; fromLog: boolean }[],
  slots: { at: Date }[],
  day: Date,
): { at: Date; ideal: Date; fromLog: boolean }[] {
  const anchors = slots.filter((slot) => sameCalendarDay(slot.at, day)).map((slot) => slot.at.getTime())
  if (anchors.length === 0) return candidates
  return [...candidates].sort((left, right) => {
    const leftGap = Math.min(...anchors.map((anchor) => Math.abs(anchor - left.at.getTime())))
    const rightGap = Math.min(...anchors.map((anchor) => Math.abs(anchor - right.at.getTime())))
    return rightGap - leftGap || left.at.getTime() - right.at.getTime()
  })
}

function sameDeferredSlot(item: Raw, skippedAt: Date, spans: Interval[]): boolean {
  if (Number.isNaN(skippedAt.getTime())) return false
  if (item.idealAt.getTime() === skippedAt.getTime() || item.at.getTime() === skippedAt.getTime()) return true
  return shareWindow(item.at, skippedAt, spans) || shareWindow(item.idealAt, skippedAt, spans)
}

function deferSkipped(items: Raw[], skips: string[], spans: Interval[], now: Date, horizon: Date): void {
  if (skips.length === 0) return
  for (const item of items) {
    const hit = skips.some((skip) => sameDeferredSlot(item, new Date(skip), spans))
    if (!hit) continue
    const next = spans
      .map((span) => span.start)
      .filter(
        (start) =>
          start.getTime() > item.idealAt.getTime() &&
          start.getTime() > item.at.getTime() &&
          start.getTime() >= now.getTime() &&
          start.getTime() <= horizon.getTime(),
      )
      .sort((a, b) => a.getTime() - b.getTime())[0]
    if (!next) continue
    item.at = new Date(next)
    item.outsideWindow = false
    item.ruleIds = unique([...item.ruleIds, "slot-deferred"])
    item.reason = `这一档先不做，改到下一档。间隔比原来长。${item.reason}`
  }
}

function finalize(items: Raw[], spans: Interval[]): Raw[] {
  const sorted = [...items].sort((a, b) => a.at.getTime() - b.at.getTime() || a.idealAt.getTime() - b.idealAt.getTime())
  const merged: Raw[] = []
  for (const item of sorted) {
    const previous = merged[merged.length - 1]
    const close = previous != null && item.at.getTime() - previous.at.getTime() <= 20 * 60 * 1000
    const care = hasCare(item) || (previous != null && hasCare(previous))
    const sameWindow = previous != null && !care && shareWindow(previous.at, item.at, spans)
    if (previous && (close || sameWindow)) {
      previous.purposes = uniquePurposes([...previous.purposes, ...item.purposes])
      previous.ruleIds = unique([
        ...previous.ruleIds,
        ...item.ruleIds,
        close ? "merge-20" : "merge-window",
      ])
      previous.reason = joinReasons(previous.reason, item.reason)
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
  if (firstPee) firstPee.ruleIds = unique([...firstPee.ruleIds, "pee-physiology"])

  for (const item of merged) {
    if (item.purposes.includes("pee") || item.purposes.includes("poop")) {
      item.ruleIds = unique([...item.ruleIds, "potty-dwell"])
    }
    item.purposes = uniquePurposes(item.purposes)
    item.ruleIds = unique(item.ruleIds)
  }
  return merged
}

function hasCare(item: Raw): boolean {
  return item.purposes.includes("meal") || item.purposes.includes("water")
}

function shareWindow(left: Date, right: Date, spans: Interval[]): boolean {
  return spans.some(
    (span) =>
      left.getTime() >= span.start.getTime() &&
      left.getTime() <= span.end.getTime() &&
      right.getTime() >= span.start.getTime() &&
      right.getTime() <= span.end.getTime(),
  )
}

function joinReasons(current: string, next: string): string {
  if (next === "" || current.includes(next)) return current
  if (current === "" || next.includes(current)) return next
  return `${current}${next}`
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
  const order: Purpose[] = ["meal", "water", "pee", "poop", "exercise"]
  return order.filter((purpose) => purposes.includes(purpose))
}

function unique(values: string[]): string[] {
  return [...new Set(values)]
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
