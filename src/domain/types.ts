export type Sex = "male" | "female"
export type Energy = "low" | "normal" | "high"
export type BodyCondition = "thin" | "ideal" | "heavy"
export type KcalUnit = "kg" | "100g"
export type AdultSize = "small" | "medium" | "large" | "giant"
export type Purpose = "pee" | "poop" | "exercise" | "meal" | "water"
export type EvidenceGrade = "study" | "guideline" | "assumption"

export type Pet = {
  name: string
  ageYears: number
  ageMonths: number
  weightKg: number
  sex: Sex
  breed: string
  energy: Energy
  lifespanYears: number | null
  adultSize: AdultSize | null
  housetraining: boolean
  neutered: boolean | null
  body: BodyCondition | null
  mealsPerDay: number | null
}

export type TimeWindow = {
  start: string
  end: string
}

export type MealEvent = {
  id: string
  at: string
  grams?: number | null
}

export type WaterEvent = {
  id: string
  at: string
  ml?: number | null
}

export type SnackEvent = {
  id: string
  at: string
  grams: number
}

export type WalkEvent = {
  id: string
  at: string
  durationMin: number | null
  pooped: boolean
  peed: boolean
}

export type Events = {
  meals: MealEvent[]
  waters: WaterEvent[]
  walks: WalkEvent[]
  snacks?: SnackEvent[]
}

export type Food = {
  name: string
  kcalPerKg: number | null
  proteinPct: number | null
  fatPct: number | null
  fiberPct: number | null
  moisturePct: number | null
  ashPct?: number | null
  kcalUnit?: KcalUnit
}

export type PlanItem = {
  at: string
  idealAt: string
  purposes: Purpose[]
  reason: string
  ruleIds: string[]
  outsideWindow: boolean
  priorityPoopCheck: boolean
}
