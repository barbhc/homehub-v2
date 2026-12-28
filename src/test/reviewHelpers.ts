import { fireEvent, screen } from "@testing-library/react"

/** Open the closed "What saving does" line at the top of the manual review. */
export const openSaving = () => fireEvent.click(screen.getByRole("button", { name: "What saving does" }))

/** Pick a cadence from the opened task's Repeats menu. */
export function pickRepeats(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: /^Repeats:/ }), { key: "Enter" })
  fireEvent.click(screen.getByRole("menuitemradio", { name }))
}

/** Pick one of the opened task's three "How often?" answers. */
export const pickHowOften = (name: "On a schedule" | "After each use" | "When needed") =>
  fireEvent.click(screen.getByRole("radio", { name }))
