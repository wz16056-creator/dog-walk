import { describe, expect, it } from "vitest"
import { sourceById } from "./sources"
import {
  dailyEnergyKcal,
  dailyWaterMl,
  estimateKcalPerKg,
  gramsForKcal,
  loggedMealGrams,
  loggedWaterMl,
  mealsPerDay,
  remainingMealGrams,
  servingOf,
  suggestedMealGrams,
  suggestedWaterMl,
} from "./care"
import { isSenior, peeIntervalHours, planNext24Hours } from "./schedule"
import type { Events, Food, Pet, PlanItem, TimeWindow } from "./types"

function local(year: number, month: number, day: number, hour: number, minute = 0): Date {
  return new Date(year, month - 1, day, hour, minute, 0, 0)
}

function pet(overrides: Partial<Pet> = {}): Pet {
  return {
    name: "豆豆",
    ageYears: 3,
    ageMonths: 0,
    weightKg: 12,
    sex: "female",
    breed: "混合",
    energy: "normal",
    lifespanYears: null,
    adultSize: null,
    housetraining: false,
    neutered: null,
    body: null,
    mealsPerDay: null,
    ...overrides,
  }
}

function empty(): Events {
  return { meals: [], waters: [], walks: [] }
}

function hoursOf(items: PlanItem[], purpose: "pee" | "poop" | "exercise", outside = false): number[] {
  return items
    .filter((item) => item.purposes.includes(purpose) && item.outsideWindow === outside)
    .map((item) => new Date(item.at).getHours())
}

const dayGrid: TimeWindow[] = [
  { start: "07:00", end: "08:00" },
  { start: "11:00", end: "12:00" },
  { start: "15:00", end: "16:00" },
  { start: "19:00", end: "20:00" },
  { start: "23:00", end: "23:30" },
]

describe("peeIntervalHours", () => {
  it("uses one hour per month for a 2-month-old", () => {
    expect(peeIntervalHours(pet({ ageYears: 0, ageMonths: 2 }))).toBe(2)
  })

  it("does not stretch an 8-month-old past 4 hours", () => {
    expect(peeIntervalHours(pet({ ageYears: 0, ageMonths: 8 }))).toBe(4)
  })

  it("uses hourly outings during housetraining", () => {
    expect(peeIntervalHours(pet({ ageYears: 0, ageMonths: 8, housetraining: true }))).toBe(1)
  })

  it("does not treat a 12-year-old as senior without a lifespan", () => {
    expect(isSenior(pet({ ageYears: 12 }))).toBe(false)
    expect(isSenior(pet({ ageYears: 12, lifespanYears: 12 }))).toBe(true)
  })
})

describe("planNext24Hours", () => {
  const now = local(2026, 6, 15, 7, 0)

  it("places adult daytime pee opportunities every 4 hours and allows an 8-hour night", () => {
    const items = planNext24Hours(now, pet(), dayGrid, empty())
    expect(hoursOf(items, "pee", false)).toEqual([7, 11, 15, 19, 23, 7])
    expect(items.some((item) => item.outsideWindow && item.purposes.includes("pee"))).toBe(false)
    expect(items.some((item) => item.ruleIds.includes("pee-adult-4h"))).toBe(true)
  })

  it("flags an extra outing when the night gap is longer than 8 hours", () => {
    const windows = dayGrid.filter((window) => window.start !== "23:00")
    const items = planNext24Hours(now, pet(), windows, empty())
    const extra = items.find((item) => item.outsideWindow && item.purposes.includes("pee"))
    expect(extra).toBeDefined()
    expect(new Date(extra!.at).getHours()).toBe(3)
    expect(extra!.reason).toContain("需要额外出门")
    expect(extra!.reason).toContain("8 小时")
  })

  it("uses a 4-hour night cap only after lifespan marks the dog senior", () => {
    const older = pet({ ageYears: 12, weightKg: 20 })
    const withoutLifespan = planNext24Hours(now, older, dayGrid, empty())
    const senior = planNext24Hours(now, { ...older, lifespanYears: 12 }, dayGrid, empty())

    expect(withoutLifespan.some((item) => item.outsideWindow && item.purposes.includes("pee"))).toBe(false)
    expect(withoutLifespan.some((item) => item.reason.includes("熟悉的路"))).toBe(false)

    const extra = senior.find((item) => item.outsideWindow && item.purposes.includes("pee"))
    expect(new Date(extra!.at).getHours()).toBe(3)
    expect(senior.some((item) => item.reason.includes("熟悉的路"))).toBe(true)
    expect(senior.some((item) => item.ruleIds.includes("pee-senior-overnight-4h"))).toBe(true)
  })

  it("keeps a 2-month-old on a 2-hour rhythm", () => {
    const windows: TimeWindow[] = [7, 9, 11, 13, 15, 17, 19, 21].map((hour) => ({
      start: `${String(hour).padStart(2, "0")}:00`,
      end: `${String(hour + 1).padStart(2, "0")}:00`,
    }))
    const puppy = pet({ ageYears: 0, ageMonths: 2, weightKg: 3 })
    const items = planNext24Hours(now, puppy, windows, empty())
    const daytime = items.filter((item) => {
      const time = new Date(item.at)
      return item.purposes.includes("pee") && !item.outsideWindow && time.getDate() === 15
    })
    expect(daytime.map((item) => new Date(item.at).getHours())).toEqual([7, 9, 11, 13, 15, 17, 19, 21])
    expect(items.some((item) => item.reason.includes("2 小时"))).toBe(true)
    expect(JSON.stringify(items)).not.toContain("月龄 × 5")
    expect(JSON.stringify(items)).not.toContain("5 分钟")
    expect(items.some((item) => item.ruleIds.includes("puppy-soft-ground"))).toBe(true)
  })

  it("puts a post-meal poop inside the 2-hour window, not at a fixed 30 minutes", () => {
    const atNine = local(2026, 6, 15, 9, 0)
    const windows: TimeWindow[] = [
      { start: "09:00", end: "10:00" },
      { start: "13:30", end: "14:30" },
      { start: "16:00", end: "17:00" },
      { start: "20:00", end: "21:00" },
    ]
    const events: Events = {
      ...empty(),
      meals: [{ id: "m", at: local(2026, 6, 14, 12, 0).toISOString() }],
    }
    const items = planNext24Hours(atNine, pet(), windows, events)
    const poop = items.find((item) => {
      const time = new Date(item.at)
      return item.purposes.includes("poop") && time.getHours() === 13 && time.getMinutes() === 30
    })
    expect(poop).toBeDefined()
    expect(poop!.outsideWindow).toBe(false)
    expect(poop!.ruleIds).toContain("poop-post-meal-2h")
    expect(poop!.ruleIds).toContain("meal-clock-assumption")
    expect(sourceById("meal-clock-assumption")?.grade).toBe("assumption")
    expect(sourceById("poop-post-meal-2h")?.grade).toBe("study")
    expect(JSON.stringify(items)).not.toContain("饭后 30")
  })

  it("marks the poop outside when no window overlaps the 2 hours after a meal", () => {
    const atNine = local(2026, 6, 15, 9, 0)
    const windows: TimeWindow[] = [
      { start: "16:00", end: "17:00" },
      { start: "20:00", end: "21:00" },
    ]
    const events: Events = {
      ...empty(),
      meals: [{ id: "m", at: local(2026, 6, 14, 12, 0).toISOString() }],
    }
    const items = planNext24Hours(atNine, pet(), windows, events)
    const poop = items.find((item) => item.purposes.includes("poop") && item.outsideWindow)
    expect(new Date(poop!.at).getHours()).toBe(14)
    expect(poop!.reason).toContain("需要额外出门")
  })

  it("does not invent 8:00 or 18:00 meals when none were logged", () => {
    const atNine = local(2026, 6, 15, 9, 0)
    const windows: TimeWindow[] = [
      { start: "09:00", end: "10:00" },
      { start: "14:00", end: "15:00" },
      { start: "19:00", end: "20:00" },
    ]
    const items = planNext24Hours(atNine, pet(), windows, empty())
    const text = items.map((item) => item.reason).join("\n")
    expect(text).toContain("无法对齐饭后")
    expect(text).not.toMatch(/8:00/)
    expect(text).not.toMatch(/18:00/)
    expect(items.filter((item) => item.purposes.includes("poop")).length).toBeGreaterThanOrEqual(2)
    expect(items.some((item) => item.ruleIds.includes("meal-clock-assumption"))).toBe(false)
  })

  it("does not shorten the interval after three water logs or for a male dog", () => {
    const female = planNext24Hours(now, pet(), dayGrid, empty())
    const male = planNext24Hours(now, pet({ sex: "male" }), dayGrid, empty())
    const watered = planNext24Hours(now, pet(), dayGrid, {
      ...empty(),
      waters: [6, 5, 4].map((hour) => ({ id: `w${hour}`, at: local(2026, 6, 15, hour).toISOString() })),
    })

    expect(male.map((item) => item.at)).toEqual(female.map((item) => item.at))
    expect(watered.map((item) => item.at)).toEqual(female.map((item) => item.at))
    expect(male.some((item) => item.ruleIds.includes("male-marking"))).toBe(true)
    expect(female.some((item) => item.ruleIds.includes("male-marking"))).toBe(false)
    expect(JSON.stringify(watered)).not.toContain("缩短")
    expect(peeIntervalHours(pet({ sex: "male" }))).toBe(peeIntervalHours(pet()))
  })

  it("ignores weight when placing times", () => {
    const light = planNext24Hours(now, pet({ weightKg: 5 }), dayGrid, empty())
    const heavy = planNext24Hours(now, pet({ weightKg: 40 }), dayGrid, empty())
    expect(light.map((item) => item.at)).toEqual(heavy.map((item) => item.at))
  })

  it("adds a third activity outing only when energy is high", () => {
    const normal = planNext24Hours(now, pet(), dayGrid, empty())
    const high = planNext24Hours(now, pet({ energy: "high" }), dayGrid, empty())
    expect(normal.filter((item) => item.purposes.includes("exercise"))).toHaveLength(2)
    expect(high.filter((item) => item.purposes.includes("exercise"))).toHaveLength(3)
    expect(high.some((item) => item.ruleIds.includes("exercise-high-energy"))).toBe(true)
  })

  it("asks for a poop check when recent walks recorded none", () => {
    const atNine = local(2026, 6, 15, 9, 0)
    const events: Events = {
      ...empty(),
      walks: [{ id: "walk", at: local(2026, 6, 15, 8, 0).toISOString(), durationMin: 15, pooped: false, peed: false }],
    }
    const items = planNext24Hours(atNine, pet(), dayGrid, events)
    const flagged = items.find((item) => item.priorityPoopCheck)
    expect(flagged).toBeDefined()
    expect(flagged!.reason).toContain("优先确认是否排便")
  })

  it("adds the small-dog maturity note only when adult size is set", () => {
    const young = pet({ ageYears: 0, ageMonths: 4, weightKg: 2 })
    const sized = planNext24Hours(now, { ...young, adultSize: "small" }, dayGrid, empty())
    const unset = planNext24Hours(now, young, dayGrid, empty())
    expect(sized.some((item) => item.ruleIds.includes("puppy-size-maturity"))).toBe(true)
    expect(unset.some((item) => item.ruleIds.includes("puppy-size-maturity"))).toBe(false)
  })

  it("cites a source for every rule id it emits", () => {
    const items = planNext24Hours(now, pet({ sex: "male", energy: "high" }), dayGrid, {
      meals: [{ id: "m", at: local(2026, 6, 14, 12, 0).toISOString() }],
      waters: [{ id: "w", at: local(2026, 6, 15, 6, 0).toISOString() }],
      walks: [],
    })
    for (const item of items) {
      expect(item.ruleIds.length).toBeGreaterThan(0)
      for (const id of item.ruleIds) {
        expect(sourceById(id), id).toBeDefined()
      }
    }
    expect(JSON.stringify(items)).not.toContain("5 分钟")
  })

  it("puts meals and water on the timetable with amounts from weight", () => {
    const items = planNext24Hours(now, pet({ weightKg: 12 }), dayGrid, empty())
    const meals = items.filter((item) => item.purposes.includes("meal"))
    const waters = items.filter((item) => item.purposes.includes("water"))
    expect(mealsPerDay(pet())).toBe(2)
    expect(meals.length).toBeGreaterThanOrEqual(2)
    expect(waters.length).toBeGreaterThanOrEqual(2)
    expect(meals[0]!.reason).toMatch(/千卡/)
    expect(waters[0]!.reason).toMatch(/毫升/)
    expect(items.some((item) => item.purposes.includes("meal") && item.purposes.includes("pee"))).toBe(true)
    expect(JSON.stringify(items)).not.toMatch(/8:00/)
    expect(items.some((item) => item.ruleIds.includes("meal-rer"))).toBe(true)
    expect(items.some((item) => item.ruleIds.includes("water-ml-kg"))).toBe(true)
    expect(sourceById("meal-rer")?.grade).toBe("guideline")
  })

  it("uses logged meal clocks for feeding instead of inventing 8:00", () => {
    const atNine = local(2026, 6, 15, 9, 0)
    const events: Events = {
      ...empty(),
      meals: [{ id: "m", at: local(2026, 6, 14, 12, 0).toISOString() }],
    }
    const items = planNext24Hours(atNine, pet({ weightKg: 12 }), dayGrid, events)
    const meals = items.filter((item) => item.purposes.includes("meal"))
    expect(meals.some((item) => new Date(item.at).getHours() === 12)).toBe(true)
    expect(meals.some((item) => item.ruleIds.includes("meal-clock-assumption"))).toBe(true)
  })

  it("converts a meal into grams only after the bag lists metabolizable energy", () => {
    const bag: Food = {
      name: "试验粮",
      kcalPerKg: 3500,
      proteinPct: 26,
      fatPct: 16,
      fiberPct: 3,
      moisturePct: 10,
    }
    const without = planNext24Hours(now, pet({ weightKg: 12 }), dayGrid, empty())
    const withBag = planNext24Hours(now, pet({ weightKg: 12 }), dayGrid, empty(), bag)
    const leaner = planNext24Hours(now, pet({ weightKg: 12 }), dayGrid, empty(), { ...bag, proteinPct: 40 })
    const meal = withBag.find((item) => item.purposes.includes("meal"))
    expect(without.find((item) => item.purposes.includes("meal"))!.reason).toMatch(/千卡/)
    expect(without.find((item) => item.purposes.includes("meal"))!.reason).not.toMatch(/\d+\s*克/)
    expect(meal!.reason).toMatch(/\d+\s*克/)
    expect(meal!.reason).toContain("试验粮")
    expect(meal!.ruleIds).toContain("meal-grams-from-label")
    expect(leaner.find((item) => item.purposes.includes("meal"))!.reason).toBe(meal!.reason)
    const serving = servingOf(dailyEnergyKcal(pet({ weightKg: 12 }))!, 2)
    const grams = gramsForKcal(serving, 3500)!
    expect(meal!.reason).toContain(`${grams.low}`)
  })

  it("estimates bag energy from guaranteed analysis when the label has no kcal", () => {
    const bag: Food = {
      name: "肆点",
      kcalPerKg: null,
      proteinPct: 42,
      fatPct: 16,
      fiberPct: 5,
      moisturePct: 10,
      ashPct: 8,
    }
    const nfe = 100 - (42 + 16 + 5 + 10 + 8)
    expect(nfe).toBe(19)
    expect(estimateKcalPerKg(bag)).toBe(Math.round((3.5 * 42 + 8.5 * 16 + 3.5 * 19) * 10))
    expect(estimateKcalPerKg({ ...bag, ashPct: null })).toBeNull()
    const items = planNext24Hours(now, pet({ weightKg: 3.4, ageYears: 0, ageMonths: 7 }), dayGrid, empty(), bag)
    const meal = items.find((item) => item.purposes.includes("meal"))
    expect(meal!.reason).toMatch(/\d+\s*克/)
    expect(meal!.reason).toContain("按成分估算")
    expect(meal!.ruleIds).toContain("meal-me-atwater")
    expect(sourceById("meal-me-atwater")?.grade).toBe("guideline")
    const labeled = planNext24Hours(now, pet({ weightKg: 12 }), dayGrid, empty(), { ...bag, kcalPerKg: 3500 })
    expect(labeled.find((item) => item.purposes.includes("meal"))!.ruleIds).not.toContain("meal-me-atwater")
  })

  it("splits adult energy into two servings using AAHA coefficients", () => {
    const energy = dailyEnergyKcal(pet({ weightKg: 12 }))
    const water = dailyWaterMl(pet({ weightKg: 12 }))
    expect(energy!.low).toBeCloseTo(70 * 12 ** 0.75 * 1.4)
    expect(energy!.high).toBeCloseTo(70 * 12 ** 0.75 * 1.6)
    expect(water).toEqual({ low: 600, high: 720 })
    const serving = servingOf(energy!, 2)
    expect(serving.low).toBeGreaterThan(300)
    expect(serving.high).toBeLessThan(400)
  })

  it("sums logged meal grams and water milliliters inside the last day", () => {
    const meals = [
      { id: "a", at: local(2026, 6, 15, 7, 0).toISOString(), grams: 110 },
      { id: "b", at: local(2026, 6, 14, 6, 0).toISOString(), grams: 90 },
      { id: "c", at: local(2026, 6, 15, 13, 30).toISOString(), grams: null },
    ]
    const waters = [
      { id: "w1", at: local(2026, 6, 15, 8, 0).toISOString(), ml: 200 },
      { id: "w2", at: local(2026, 6, 15, 12, 0).toISOString(), ml: null },
    ]
    expect(loggedMealGrams(meals, local(2026, 6, 14, 7, 0), local(2026, 6, 15, 15, 0))).toEqual({
      grams: 110,
      missing: 1,
    })
    expect(loggedWaterMl(waters, local(2026, 6, 14, 7, 0), local(2026, 6, 15, 15, 0))).toEqual({
      ml: 200,
      missing: 1,
    })
    expect(suggestedWaterMl(pet({ weightKg: 12 }))).toBe(330)
    expect(
      suggestedMealGrams(pet({ weightKg: 12 }), {
        name: "试验粮",
        kcalPerKg: 3500,
        proteinPct: null,
        fatPct: null,
        fiberPct: null,
        moisturePct: null,
      }),
    ).toBeGreaterThan(80)
  })

  it("keeps one outing inside the late window and skips a 4am trip when morning is close", () => {
    const late = local(2026, 6, 15, 21, 50)
    const windows: TimeWindow[] = [
      { start: "07:00", end: "08:30" },
      { start: "12:00", end: "13:00" },
      { start: "18:00", end: "20:00" },
      { start: "21:30", end: "22:30" },
    ]
    const items = planNext24Hours(late, pet(), windows, empty())
    const tonight = items.filter((item) => {
      const time = new Date(item.at)
      return time.getDate() === 15 && time.getHours() >= 21
    })
    expect(tonight).toHaveLength(1)
    expect(new Date(tonight[0]!.at).getHours()).toBe(21)
    expect(new Date(tonight[0]!.at).getMinutes()).toBe(50)
    expect(items.some((item) => new Date(item.at).getHours() === 4)).toBe(false)
    expect(items.some((item) => item.reason.includes("夜里略长于 8 小时"))).toBe(true)
  })

  it("drops the just-finished pee, poop, and one walk after those are logged", () => {
    const at = local(2026, 12, 14, 11, 20)
    const windows: TimeWindow[] = [
      { start: "07:00", end: "08:30" },
      { start: "12:00", end: "13:00" },
      { start: "18:00", end: "20:00" },
      { start: "21:30", end: "22:30" },
    ]
    const dog = pet({ ageYears: 0, ageMonths: 7, weightKg: 3.4, sex: "male", breed: "" })
    const items = planNext24Hours(at, dog, windows, {
      meals: [{ id: "m", at: local(2026, 12, 14, 11, 0).toISOString(), grams: 55 }],
      waters: [{ id: "w", at: local(2026, 12, 14, 11, 5).toISOString(), ml: 80 }],
      walks: [{ id: "k", at: local(2026, 12, 14, 11, 10).toISOString(), durationMin: 15, pooped: true, peed: true }],
    })
    const noon = items.filter((item) => {
      const time = new Date(item.at)
      return time.getDate() === 14 && time.getHours() === 12
    })
    expect(noon.some((item) => item.purposes.includes("pee") || item.purposes.includes("poop"))).toBe(false)
    expect(items.filter((item) => item.purposes.includes("exercise") && new Date(item.at).getDate() === 14)).toHaveLength(1)
    expect(
      items.some((item) => new Date(item.at).getDate() === 14 && item.reason.includes("饭后 2 小时内")),
    ).toBe(false)
  })

  it("puts the leftover grams on the meals still ahead today", () => {
    const at = local(2026, 12, 14, 11, 20)
    const dog = pet({ ageYears: 0, ageMonths: 7, weightKg: 3.4, neutered: null })
    const bag: Food = {
      name: "肆点",
      kcalPerKg: null,
      proteinPct: 42,
      fatPct: 16,
      fiberPct: 5,
      moisturePct: 10,
      ashPct: 10,
    }
    const events: Events = {
      ...empty(),
      meals: [{ id: "m", at: local(2026, 12, 14, 11, 0).toISOString(), grams: 55 }],
    }
    const items = planNext24Hours(at, dog, dayGrid, events, bag)
    const todayMeal = items.find((item) => item.purposes.includes("meal") && new Date(item.at).getDate() === 14)
    expect(todayMeal).toBeDefined()
    expect(todayMeal!.reason).toMatch(/还剩/)
    expect(todayMeal!.reason).not.toMatch(/这一顿大约 55/)
    expect(remainingMealGrams(dog, bag, events.meals, [], at)).toBeLessThan(55)
  })

  it("writes later water from the milliliters still left today", () => {
    const at = local(2026, 6, 15, 9, 0)
    const dog = pet({ weightKg: 12 })
    const items = planNext24Hours(at, dog, dayGrid, {
      ...empty(),
      waters: [{ id: "w", at: local(2026, 6, 15, 8, 0).toISOString(), ml: 200 }],
    })
    const todayWater = items.find((item) => item.purposes.includes("water") && new Date(item.at).getDate() === 15)
    expect(todayWater).toBeDefined()
    expect(todayWater!.reason).toMatch(/还剩/)
    expect(todayWater!.reason).not.toMatch(/这一次大约按全天水量拆开/)
    expect(todayWater!.reason).not.toContain("碗里保持有清水")
  })

  it("subtracts snack grams from the meals still ahead today", () => {
    const at = local(2026, 12, 14, 11, 20)
    const dog = pet({ ageYears: 0, ageMonths: 7, weightKg: 3.4, neutered: null })
    const bag: Food = {
      name: "肆点",
      kcalPerKg: null,
      proteinPct: 42,
      fatPct: 16,
      fiberPct: 5,
      moisturePct: 10,
      ashPct: 10,
    }
    const meals = [{ id: "m", at: local(2026, 12, 14, 11, 0).toISOString(), grams: 55 }]
    const snacks = [{ id: "s", at: local(2026, 12, 14, 11, 12).toISOString(), grams: 10 }]
    const withoutSnack = remainingMealGrams(dog, bag, meals, [], at)
    const withSnack = remainingMealGrams(dog, bag, meals, snacks, at)
    expect(withSnack).toBeLessThan(withoutSnack!)
    const items = planNext24Hours(at, dog, dayGrid, { ...empty(), meals, snacks }, bag)
    const todayMeal = items.find((item) => item.purposes.includes("meal") && new Date(item.at).getDate() === 14)
    expect(todayMeal!.reason).toContain(`还剩大约 ${withSnack} 克`)
  })

  it("stops scheduling today's water once the logged amount reaches the daily high", () => {
    const at = local(2026, 6, 15, 9, 0)
    const dog = pet({ weightKg: 12 })
    const items = planNext24Hours(at, dog, dayGrid, {
      ...empty(),
      waters: [{ id: "w", at: local(2026, 6, 15, 8, 0).toISOString(), ml: 720 }],
    })
    const todayWater = items.filter((item) => item.purposes.includes("water") && new Date(item.at).getDate() === 15)
    expect(todayWater).toHaveLength(0)
  })

  it("keeps a deferred in-window outing on the next window after the clock moves", () => {
    const windows: TimeWindow[] = [
      { start: "07:00", end: "08:30" },
      { start: "12:00", end: "13:00" },
      { start: "18:00", end: "20:00" },
      { start: "21:30", end: "22:30" },
    ]
    const at = local(2026, 12, 14, 18, 10)
    const first = planNext24Hours(at, pet(), windows, empty())[0]!
    const later = new Date(at.getTime() + 60_000)
    const items = planNext24Hours(later, pet(), windows, empty(), null, [first.idealAt])
    expect(items.some((item) => item.reason.includes("这一档先不做"))).toBe(true)
    expect(items.some((item) => {
      const time = new Date(item.at)
      return time.getDate() === 14 && time.getHours() === 18
    })).toBe(false)
    expect(items.filter((item) => item.reason.includes("这一档先不做")).every((item) => item.reason.split("这一档先不做").length === 2)).toBe(true)
  })

  it("moves a deferred outing to the next window and says the gap grew", () => {
    const windows: TimeWindow[] = [
      { start: "07:00", end: "08:30" },
      { start: "12:00", end: "13:00" },
      { start: "18:00", end: "20:00" },
      { start: "21:30", end: "22:30" },
    ]
    const base = planNext24Hours(now, pet(), windows, empty())
    const first = base[0]!
    const items = planNext24Hours(now, pet(), windows, empty(), null, [first.idealAt])
    expect(items.some((item) => item.idealAt === first.idealAt && item.at === first.at)).toBe(false)
    expect(items.some((item) => item.reason.includes("这一档先不做"))).toBe(true)
  })

  it("does not add a window breakfast beside a logged 11:00 meal clock", () => {
    const at = local(2026, 12, 14, 6, 30)
    const windows: TimeWindow[] = [
      { start: "07:00", end: "08:30" },
      { start: "12:00", end: "13:00" },
      { start: "18:00", end: "20:00" },
      { start: "21:30", end: "22:30" },
    ]
    const items = planNext24Hours(
      at,
      pet({ ageYears: 0, ageMonths: 7, weightKg: 3.4 }),
      windows,
      { ...empty(), meals: [{ id: "m", at: local(2026, 12, 13, 11, 0).toISOString(), grams: 55 }] },
    )
    const today = items.filter((item) => item.purposes.includes("meal") && new Date(item.at).getDate() === 14)
    const hours = today.map((item) => new Date(item.at).getHours())
    expect(hours).toContain(11)
    expect(hours).not.toContain(7)
  })
})
