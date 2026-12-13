export type Sex = "male" | "female"
export type Energy = "low" | "normal" | "high"
export type AdultSize = "small" | "medium" | "large" | "giant"
export type Purpose = "pee" | "poop" | "exercise"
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
}

export type TimeWindow = {
  start: string
  end: string
}

export type MealEvent = {
  id: string
  at: string
}

export type WaterEvent = {
  id: string
  at: string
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
