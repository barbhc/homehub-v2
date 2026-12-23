/**
 * Which browsers read Firestore over long polling (firestore.ts). A miss here
 * is an endless "Loading…" on that browser, so each one is named.
 */
import { describe, expect, it } from "vitest"
import { isWebKit } from "./webkit"

const IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)"
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"

describe("isWebKit", () => {
  it.each([
    ["the iPhone app's web view", `${IOS} Mobile/15E148`],
    ["Safari on an iPhone", `${IOS} Version/26.4 Mobile/15E148 Safari/604.1`],
    ["Chrome on an iPhone", `${IOS} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`],
    ["Safari on a Mac (and an iPad asking for desktop pages)", `${MAC} AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Safari/605.1.15`],
  ])("yes: %s", (_, ua) => expect(isWebKit(ua)).toBe(true))

  it.each([
    ["Chrome on a Mac", `${MAC} AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36`],
    ["Edge", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0"],
    ["Chrome on Android", "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36"],
    ["Firefox", `${MAC.replace("10_15_7", "10.15; rv:146.0")} Gecko/20100101 Firefox/146.0`],
    ["Node", "Node.js/22"],
  ])("no: %s", (_, ua) => expect(isWebKit(ua)).toBe(false))
})
