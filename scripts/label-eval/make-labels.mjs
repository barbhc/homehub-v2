/**
 * Draws the label eval's photos (labels/*.jpg) and where each word is
 * (words.json, the shape Google Vision's words are read into). Synthetic: no
 * photo of anyone's home is committed. Re-run only when a label is added.
 *
 *   node scripts/label-eval/make-labels.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const here = dirname(fileURLToPath(import.meta.url))
/** Rows of a label: [text, style]. `t:` a table of name/value pairs, `v:` name above value. */
const LABELS = {
  "printer-x2d": { tilt: -2, bg: "#1d1f21", ink: "#f2f2f2", rows: ["b:Bambu Lab", "Product name: 3D Printer", "Model: X2D", "P/N: PF004-A-US", "S/N: 03W09C481200417", "Input: 100-120V~ 50/60Hz 10A 1100W", "Shenzhen Tuozhu Technology Co., Ltd.", "MADE IN CHINA"] },
  "printer-no-model-word": { tilt: 1.5, bg: "#1d1f21", ink: "#f2f2f2", rows: ["b:Bambu Lab", "3D Printer   X2D", "PF004-A-US", "S/N: 03W09C481200417", "Input: 100-120V~ 50/60Hz 10A 1100W", "MADE IN CHINA"] },
  "dryer-above": { tilt: 1, bg: "#e9e7e1", ink: "#222", rows: ["b:LG Electronics", "Household Clothes Dryer", "v:MODEL NO.|SERIAL NO.", "DLGX3901B      210KWRT4K118", "120V 60Hz 15A", "Part No. MEZ66854101"] },
  "dishwasher-enr": { tilt: -1, bg: "#dcdcdc", ink: "#1a1a1a", rows: ["b:BOSCH", "E-Nr: SHPM78Z55N/01", "FD 9911   No. 00427", "Type: S6M3B", "120 V 60 Hz 12 A", "BSH Home Appliances Corp. Irvine CA"] },
  "purifier": { tilt: 0, bg: "#fafafa", ink: "#333", rows: ["b:COWAY", "Air Purifier", "MODEL NAME AP-1512HH(W)", "RATED VOLTAGE 120V~ 60Hz", "S/N 32031ABB2250417731", "MADE IN KOREA"] },
  "heater-catalog": { tilt: 2, bg: "#fffbe8", ink: "#111", rows: ["b:Rheem", "Water Heater", "MODEL: XG40T06EC36U1", "CATALOG NO: 653215", "SERIAL: M382214907", "CAP. U.S. GALS 40   INPUT BTU/HR 36000", "MFG DATE 21SEP2022"] },
  "vacuum-two": { tilt: -1.5, bg: "#efefef", ink: "#222", rows: ["b:Miele", "HS21   SHAE5", "11 334 890", "Nr. 0147722913", "120 V~ 60 Hz 1200 W", "Made in Germany"] },
  "microwave": { tilt: 1, bg: "#d9dde0", ink: "#161616", rows: ["b:SHARP", "MICROWAVE OVEN", "MODEL R-21LCFS", "FCC ID: APYDMR0147", "SERIAL NO. 048122", "MANUFACTURED AUG 2023", "2450MHz 1000W"] },
  "furnace-lot": { tilt: 0.5, bg: "#ffffff", ink: "#111", rows: ["b:YORK", "Gas Furnace", "Model No.  TG9S080B12MP11", "Serial No.  W1K8447102", "Code: TG9S-US-A", "Input MBH 80   Output MBH 77"] },
  "receipt": { tilt: 0, bg: "#ffffff", ink: "#222", rows: ["b:BEST BUY #0482", "11/28/2026  14:02", "SAMSUNG 27CU FRIDGE", "RF27T5501SR/AA     1,799.99", "SKU 6401712", "TAX                 170.99", "TOTAL             1,970.98"] },
}
const row = (r) => (r.startsWith("b:") ? `<div class="b">${r.slice(2)}</div>` : r.startsWith("v:") ? `<div class="v">${r.slice(2).split("|").map((x) => `<span>${x}</span>`).join("")}</div>` : `<div>${r.replace(/ {2,}/g, (s) => `<i style="width:${s.length * 9}px"></i>`)}</div>`)

mkdirSync(join(here, "labels"), { recursive: true })
const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {})
const page = await browser.newPage({ viewport: { width: 1000, height: 700 } })
const all = {}
for (const [id, l] of Object.entries(LABELS)) {
  await page.setContent(`<style>body{margin:0;height:700px;display:grid;place-items:center;background:linear-gradient(140deg,#6b6f73,#3f4346)}
    #l{transform:rotate(${l.tilt}deg);background:${l.bg};color:${l.ink};font:26px/1.55 Arial,Helvetica,sans-serif;padding:34px 44px;border-radius:8px;min-width:640px}
    .b{font-size:46px;font-weight:700;line-height:1.3}.v{display:flex;gap:70px;font-size:18px}i{display:inline-block}</style><div id="l">${l.rows.map(row).join("")}</div>`)
  await page.screenshot({ path: join(here, "labels", `${id}.jpg`), type: "jpeg", quality: 72 })
  all[id] = await page.evaluate(() => {
    const out = [], walk = document.createTreeWalker(document.getElementById("l"), NodeFilter.SHOW_TEXT)
    const f = (n, of) => Math.round((n / of) * 1e4) / 1e4
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      for (const m of n.data.matchAll(/\S+/g)) {
        const r = document.createRange()
        r.setStart(n, m.index)
        r.setEnd(n, m.index + m[0].length)
        const b = r.getBoundingClientRect()
        out.push({ text: m[0], x0: f(b.left, innerWidth), y0: f(b.top, innerHeight), x1: f(b.right, innerWidth), y1: f(b.bottom, innerHeight) })
      }
    }
    return out
  })
}
await browser.close()
writeFileSync(join(here, "words.json"), `{\n${Object.entries(all).map(([id, w]) => `  ${JSON.stringify(id)}: [\n${w.map((x) => `    ${JSON.stringify(x)}`).join(",\n")}\n  ]`).join(",\n")}\n}\n`)
