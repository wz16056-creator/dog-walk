import type {
  AdultSize,
  BodyCondition,
  Energy,
  Events,
  Food,
  KcalUnit,
  MealEvent,
  Pet,
  Sex,
  TimeWindow,
  WaterEvent,
} from "./domain/types"

export type AppState = {
  pet: Pet
  food: Food
  windows: TimeWindow[]
  events: Events
  skips: string[]
  exportedAt: string | null
}

const KEY = "dog-walk/v1"

export function defaultState(): AppState {
  return {
    pet: {
      name: "",
      ageYears: 0,
      ageMonths: 0,
      weightKg: 0,
      sex: "female",
      breed: "",
      energy: "normal",
      lifespanYears: null,
      adultSize: null,
      housetraining: false,
      neutered: null,
      body: null,
      mealsPerDay: null,
    },
    food: {
      name: "",
      kcalPerKg: null,
      proteinPct: null,
      fatPct: null,
      fiberPct: null,
      moisturePct: null,
      ashPct: null,
      kcalUnit: "kg",
    },
    windows: [
      { start: "07:00", end: "08:30" },
      { start: "12:00", end: "13:00" },
      { start: "18:00", end: "20:00" },
      { start: "21:30", end: "22:30" },
    ],
    events: { meals: [], waters: [], walks: [], snacks: [] },
    skips: [],
    exportedAt: null,
  }
}

export function loadState(): AppState {
  const fallback = defaultState()
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<AppState>
    return {
      pet: { ...fallback.pet, ...parsed.pet },
      food: { ...fallback.food, ...parsed.food },
      windows: parsed.windows?.length ? parsed.windows : fallback.windows,
      events: {
        meals: (parsed.events?.meals ?? []).map(readMeal),
        waters: (parsed.events?.waters ?? []).map(readWater),
        walks: parsed.events?.walks ?? [],
        snacks: (parsed.events?.snacks ?? []).filter((snack) => snack.grams > 0),
      },
      skips: Array.isArray(parsed.skips) ? parsed.skips.filter((item) => typeof item === "string") : [],
      exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : null,
    }
  } catch {
    return fallback
  }
}

export function saveState(state: AppState): void {
  localStorage.setItem(KEY, JSON.stringify(state))
}

function readMeal(raw: Partial<MealEvent>): MealEvent {
  return {
    id: String(raw.id ?? ""),
    at: String(raw.at ?? ""),
    grams: positiveOrNull(raw.grams),
  }
}

function readWater(raw: Partial<WaterEvent>): WaterEvent {
  return {
    id: String(raw.id ?? ""),
    at: String(raw.at ?? ""),
    ml: positiveOrNull(raw.ml),
  }
}

function positiveOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null
}

export function petReady(pet: Pet): boolean {
  return (
    pet.name.trim() !== "" &&
    pet.weightKg > 0 &&
    pet.ageYears >= 0 &&
    pet.ageMonths >= 0 &&
    pet.ageMonths <= 11 &&
    (pet.sex === "female" || pet.sex === "male")
  )
}

export function isSex(value: string): value is Sex {
  return value === "female" || value === "male"
}

export function isEnergy(value: string): value is Energy {
  return value === "low" || value === "normal" || value === "high"
}

export function isAdultSize(value: string): value is AdultSize {
  return value === "small" || value === "medium" || value === "large" || value === "giant"
}

export function isBody(value: string): value is BodyCondition {
  return value === "thin" || value === "ideal" || value === "heavy"
}

export function isKcalUnit(value: string): value is KcalUnit {
  return value === "kg" || value === "100g"
}

export function exportState(state: AppState): string {
  return JSON.stringify(state, null, 2)
}

export function importState(raw: string): AppState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<AppState>
    if (!parsed || typeof parsed !== "object") return null
    const fallback = defaultState()
    return {
      pet: { ...fallback.pet, ...parsed.pet },
      food: { ...fallback.food, ...parsed.food },
      windows: parsed.windows?.length ? parsed.windows : fallback.windows,
      events: {
        meals: (parsed.events?.meals ?? []).map(readMeal),
        waters: (parsed.events?.waters ?? []).map(readWater),
        walks: parsed.events?.walks ?? [],
        snacks: (parsed.events?.snacks ?? []).filter((snack) => snack.grams > 0),
      },
      skips: Array.isArray(parsed.skips) ? parsed.skips.filter((item) => typeof item === "string") : [],
      exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : null,
    }
  } catch {
    return null
  }
}
