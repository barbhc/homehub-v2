import { describe, it, expect } from "vitest"
import { labelOffer } from "./labelOffer"

describe("labelOffer: what a photo on the item page offers", () => {
  it("a brand and a model, with the serial when read", () => {
    expect(labelOffer({ brand: " Bosch ", model: "SHPM65Z55N", serialNumber: "FD 9907" })).toEqual({ brand: "Bosch", model: "SHPM65Z55N", serial: "FD 9907" })
  })
  it("nothing for a model with no maker, a photo of the thing itself, or a receipt", () => {
    expect(labelOffer({ model: "SHPM65Z55N" })).toBeNull()
    expect(labelOffer({})).toBeNull()
    expect(labelOffer({ brand: "Bosch", model: "SHPM65Z55N", docType: "receipt" })).toBeNull()
  })
})

