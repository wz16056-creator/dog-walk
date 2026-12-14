import { describe, expect, it } from "vitest"
import { defaultState, petReady } from "./store"

describe("petReady", () => {
  it("starts a plan without a breed", () => {
    const pet = {
      ...defaultState().pet,
      name: "豆豆",
      weightKg: 8,
      breed: "",
    }
    expect(petReady(pet)).toBe(true)
  })
})
