import type { AdultSize, Energy, Events, Pet, Sex, TimeWindow } from "./domain/types"

export type AppState = {
  pet: Pet
  windows: TimeWindow[]
  events: Events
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
    },
    windows: [
      { start: "07:00", end: "08:30" },
      { start: "12:00", end: "13:00" },
      { start: "18:00", end: "20:00" },
      { start: "21:30", end: "22:30" },
    ],
    events: { meals: [], waters: [], walks: [] },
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
      windows: parsed.windows?.length ? parsed.windows : fallback.windows,
      events: {
        meals: parsed.events?.meals ?? [],
        waters: parsed.events?.waters ?? [],
        walks: parsed.events?.walks ?? [],
      },
    }
  } catch {
    return fallback
  }
}

export function saveState(state: AppState): void {
  localStorage.setItem(KEY, JSON.stringify(state))
}

export function petReady(pet: Pet): boolean {
  return (
    pet.name.trim() !== "" &&
    pet.breed.trim() !== "" &&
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
