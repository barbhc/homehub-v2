/** An item's photo over its icon in the Items lists (owner, 2026-12-28). */
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import type { ItemUnit } from "@/integrations/types"

const storageUrl = vi.hoisted(() => ({ value: null as string | null }))
vi.mock("@/hooks/useStorageUrl", () => ({ useStorageUrl: () => storageUrl.value }))
const { ItemRowPhoto } = await import("./ItemRowPhoto")
const item = { item_unit_id: "i1", photo_storage_ref: "p" } as ItemUnit

describe("ItemRowPhoto", () => {
  it("keeps the icon when there is no photo", () => {
    storageUrl.value = null
    render(<ItemRowPhoto item={item}><i data-testid="icon" /></ItemRowPhoto>)
    expect(screen.getByTestId("icon")).toBeTruthy()
    expect(screen.queryByTestId("item-row-photo")).toBeNull()
  })

  it("keeps the icon until the photo has loaded, then shows the photo alone", () => {
    storageUrl.value = "blob:p"
    render(<ItemRowPhoto item={item}><i data-testid="icon" /></ItemRowPhoto>)
    expect(screen.getByTestId("icon")).toBeTruthy()
    fireEvent.load(screen.getByTestId("item-row-photo"))
    expect(screen.queryByTestId("icon")).toBeNull()
  })
})
