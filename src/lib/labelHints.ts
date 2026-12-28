import { kindOf, type CareKind, type KindInput } from "../../shared/care/library"

/**
 * Where the maker's label usually is, by kind (Sonia, 2026-12-14, looked for it
 * on every side of her dishwasher). "Usually", because makers differ: this
 * says where to look first, never that it is there.
 */
const HINTS: Record<CareKind, string> = {
  dishwasher: "The label is usually on the inside edge of the door.",
  washer: "The label is usually inside the door rim, or on the back.",
  dryer: "The label is usually inside the door frame.",
  refrigerator: "The label is usually inside, on a side wall near the top.",
  microwave: "The label is usually inside the door frame.",
  oven_range: "The label is usually behind the bottom drawer or on the door frame.",
  range_hood: "The label is usually underneath, behind the filters.",
  coffee_machine: "The label is usually on the bottom or the back.",
  air_purifier: "The label is usually on the back or the bottom.",
  food_recycler: "The label is usually on the back or the bottom.",
  smoke_alarm: "The label is usually on the back, once it's off its mount.",
  ceiling_fan: "The label is usually on top of the motor.",
  water_heater: "The label is usually on the side of the tank.",
  furnace: "The label is usually just inside the front panel.",
  hvac: "The label is usually on the side of the outdoor unit.",
}

export const labelHint = (item: KindInput): string => {
  const kind = kindOf(item)
  return kind ? HINTS[kind] : "The label is usually inside the door or around the back."
}
