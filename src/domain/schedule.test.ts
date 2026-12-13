import { describe, expect, it } from "vitest"
import { sourceById } from "./sources"
import { isSenior, peeIntervalHours, planNext24Hours } from "./schedule"
import type { Events, Pet, PlanItem, TimeWindow } from "./types"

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
    expect(items.some((item) => item.reason.includes("软地面") && item.reason.includes("楼梯"))).toBe(true)
    expect(items.some((item) => item.reason.includes("纽芬兰"))).toBe(true)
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
    expect(male.some((item) => item.reason.includes("6.9"))).toBe(true)
    expect(female.some((item) => item.reason.includes("6.9"))).toBe(false)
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
    expect(high.some((item) => item.reason.includes("没有统一的加时公式"))).toBe(true)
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
    expect(sized.some((item) => item.reason.includes("预期成年体型是小型"))).toBe(true)
    expect(unset.some((item) => item.reason.includes("预期成年体型是小型"))).toBe(false)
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
})
