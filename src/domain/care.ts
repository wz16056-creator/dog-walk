import type { Food, MealEvent, Pet, SnackEvent, WaterEvent } from "./types"

export function restEnergyKcal(weightKg: number): number {
  return 70 * weightKg ** 0.75
}

export function mealsPerDay(pet: Pet): number {
  if (pet.mealsPerDay != null && pet.mealsPerDay >= 1 && pet.mealsPerDay <= 6) return Math.round(pet.mealsPerDay)
  const months = pet.ageYears * 12 + pet.ageMonths
  return months < 6 ? 3 : 2
}

export function dailyEnergyKcal(pet: Pet): { low: number; high: number } | null {
  if (pet.weightKg <= 0) return null
  const rest = restEnergyKcal(pet.weightKg)
  const months = pet.ageYears * 12 + pet.ageMonths
  if (months < 4) return { low: 3 * rest, high: 3 * rest }
  if (months < 12) return { low: 2 * rest, high: 2 * rest }
  if (pet.neutered === true) return { low: 1.4 * rest, high: 1.4 * rest }
  if (pet.neutered === false) return { low: 1.6 * rest, high: 1.6 * rest }
  return { low: 1.4 * rest, high: 1.6 * rest }
}

export function dailyWaterMl(pet: Pet): { low: number; high: number } | null {
  if (pet.weightKg <= 0) return null
  return { low: 50 * pet.weightKg, high: 60 * pet.weightKg }
}

export function servingOf(daily: { low: number; high: number }, servings: number): { low: number; high: number } {
  const n = Math.max(servings, 1)
  return { low: roundTen(daily.low / n), high: roundTen(daily.high / n) }
}

export function formatRange(range: { low: number; high: number }, unit: string): string {
  return `大约 ${formatSpan(range)} ${unit}`
}

export function formatSpan(range: { low: number; high: number }): string {
  if (range.low === range.high) return String(range.low)
  const low = Math.min(range.low, range.high)
  const high = Math.max(range.low, range.high)
  return `${low}–${high}`
}

export type FoodEnergy = {
  kcalPerKg: number
  source: "label" | "estimate"
}

export function foodEnergy(food: Food | null | undefined): FoodEnergy | null {
  if (food == null) return null
  if (food.kcalPerKg != null && food.kcalPerKg > 0) return { kcalPerKg: food.kcalPerKg, source: "label" }
  const estimated = estimateKcalPerKg(food)
  if (estimated == null) return null
  return { kcalPerKg: estimated, source: "estimate" }
}

export function foodEnergyReady(food: Food | null | undefined): boolean {
  return foodEnergy(food) != null
}

export function estimateKcalPerKg(food: Food): number | null {
  const protein = food.proteinPct
  const fat = food.fatPct
  const fiber = food.fiberPct
  const moisture = food.moisturePct
  const ash = food.ashPct ?? null
  if (protein == null || fat == null || fiber == null || moisture == null || ash == null) return null
  if ([protein, fat, fiber, moisture, ash].some((value) => value < 0)) return null
  const nfe = 100 - (protein + fat + fiber + moisture + ash)
  if (nfe < 0) return null
  return Math.round((3.5 * protein + 8.5 * fat + 3.5 * nfe) * 10)
}

export function gramsForKcal(
  kcal: { low: number; high: number },
  kcalPerKg: number,
): { low: number; high: number } | null {
  if (kcalPerKg <= 0) return null
  return {
    low: roundFive((kcal.low * 1000) / kcalPerKg),
    high: roundFive((kcal.high * 1000) / kcalPerKg),
  }
}

function roundTen(value: number): number {
  return Math.max(10, Math.round(value / 10) * 10)
}

function roundFive(value: number): number {
  return Math.max(5, Math.round(value / 5) * 5)
}

export function suggestedMealGrams(
  pet: Pet,
  food: Food,
  meals: MealEvent[] = [],
  snacks: SnackEvent[] = [],
  now: Date = new Date(),
): number | null {
  const left = remainingMealGrams(pet, food, meals, snacks, now)
  if (left != null) return left
  const energy = dailyEnergyKcal(pet)
  const density = foodEnergy(food)
  if (!energy || !density) return null
  const grams = gramsForKcal(servingOf(energy, mealsPerDay(pet)), density.kcalPerKg)
  if (!grams) return null
  return Math.round((grams.low + grams.high) / 2)
}

export function remainingMealGrams(
  pet: Pet,
  food: Food,
  meals: MealEvent[],
  snacks: SnackEvent[],
  now: Date,
): number | null {
  const energy = dailyEnergyKcal(pet)
  const density = foodEnergy(food)
  if (!energy || !density) return null
  const daily = gramsForKcal(energy, density.kcalPerKg)
  if (!daily) return null
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const eaten = loggedMealGrams(meals, start, now)
  const snackGrams = snacks.reduce((sum, snack) => {
    const at = new Date(snack.at).getTime()
    if (at < start.getTime() || at > now.getTime()) return sum
    return sum + snack.grams
  }, 0)
  const eatenToday = meals.filter((meal) => {
    const at = new Date(meal.at)
    return at >= start && at <= now
  }).length
  const leftMeals = Math.max(0, mealsPerDay(pet) - eatenToday)
  if (leftMeals === 0) return 0
  const left = Math.max(0, daily.high - eaten.grams - snackGrams)
  return Math.max(1, Math.round(left / leftMeals))
}

export function suggestedWaterMl(pet: Pet): number | null {
  const water = dailyWaterMl(pet)
  if (!water) return null
  const serving = servingOf(water, mealsPerDay(pet))
  return Math.round((serving.low + serving.high) / 2)
}

export function remainingWaterRange(
  pet: Pet,
  waters: WaterEvent[],
  now: Date,
): { low: number; high: number } | null {
  const water = dailyWaterMl(pet)
  if (!water) return null
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const logged = loggedWaterMl(waters, start, now).ml
  return {
    low: Math.max(0, water.low - logged),
    high: Math.max(0, water.high - logged),
  }
}

export function nextWaterMl(pet: Pet, waters: WaterEvent[], now: Date, slotsLeft = 1): number | null {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const logged = loggedWaterMl(waters, start, now).ml
  if (logged <= 0) return suggestedWaterMl(pet)
  const left = remainingWaterRange(pet, waters, now)
  if (!left || left.high <= 0) return null
  const slots = Math.max(1, slotsLeft)
  return Math.max(1, Math.round((left.low + left.high) / 2 / slots))
}

export function loggedMealGrams(meals: MealEvent[], since: Date, until: Date): { grams: number; missing: number } {
  let grams = 0
  let missing = 0
  for (const meal of meals) {
    const at = new Date(meal.at).getTime()
    if (at < since.getTime() || at > until.getTime()) continue
    if (meal.grams == null) missing += 1
    else grams += meal.grams
  }
  return { grams, missing }
}

export function loggedWaterMl(waters: WaterEvent[], since: Date, until: Date): { ml: number; missing: number } {
  let ml = 0
  let missing = 0
  for (const water of waters) {
    const at = new Date(water.at).getTime()
    if (at < since.getTime() || at > until.getTime()) continue
    if (water.ml == null) missing += 1
    else ml += water.ml
  }
  return { ml, missing }
}
