/**
 * The whole push sweep against the Firestore emulator, with a fake sender.
 *
 * FCM has no emulator, so the SEND is faked; everything else is real — the
 * collection-group query, the template join, the shopping-list coverage, the
 * per-user prefs read, the dedupe state written back. What this proves that
 * lanes.test cannot: the data plumbing between them.
 *
 * Run via `npm run test:worker:emu` (compiles first; FIRESTORE_EMULATOR_HOST set).
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { getApps, initializeApp } from "firebase-admin/app"
import { getFirestore } from "firebase-admin/firestore"
import { runPushSweep } from "../lib/firebase/functions/src/push/sweep.js"

assert.ok(process.env.FIRESTORE_EMULATOR_HOST, "FIRESTORE_EMULATOR_HOST must be set (run via emulators:exec)")
if (getApps().length === 0) initializeApp({ projectId: "demo-homehub" })
const db = getFirestore()

let n = 0
const fresh = () => `sweep-${Date.now()}-${n++}`

/** A home with one member, one curated task due in 3 days with a buy-ahead part,
 *  one null-flag Recommended task due today, and one deadline due today. */
async function seedHome({ homeId, uid, prefs }) {
  const home = `homes/${homeId}`
  await db.doc(home).set({ name: "Sweep home" })
  await db.doc(`${home}/members/${uid}`).set({ role: "owner" })
  if (prefs) await db.doc(`users/${uid}/private/preferences`).set({ notifications: prefs })

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date("2026-09-07T16:00:00Z")) // Mon Sep 7, 9am PDT
  const plus = (d) => { const x = new Date(`${today}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10) }

  await db.doc(`${home}/taskTemplates/tpl-filter`).set({
    title: "Replace the furnace filter", priorityTier: "recommended", remindEnabled: true, isActive: true, deletedAt: null,
    supplies: [{ name: "Furnace filter", category: "filter", partNumber: "FPR10", url: "https://filterbuy.com/x", size: "16x25x1", buyAhead: true }],
  })
  await db.doc(`${home}/taskTemplates/tpl-flush`).set({ title: "Flush the water heater", priorityTier: "recommended", remindEnabled: null, isActive: true, deletedAt: null })
  await db.doc(`${home}/taskTemplates/tpl-warranty`).set({ title: "Warranty claim closes", priorityTier: "essential", remindEnabled: null, isActive: true, deletedAt: null })

  const inst = (id, tpl, title, dueDate, extra = {}) =>
    db.doc(`${home}/taskInstances/${id}`).set({
      taskTemplateId: tpl, title, dueDate, status: "scheduled", deletedAt: null, careType: "maintenance", scopeType: "item_unit",
      itemUnitId: "furnace", itemName: "Furnace", priorityTier: "recommended", scheduleType: "monthly", isSafetyCritical: false, ...extra,
    })
  await inst("inst-filter", "tpl-filter", "Replace the furnace filter", plus(3))
  await inst("inst-flush", "tpl-flush", "Flush the water heater", today)
  await inst("inst-warranty", "tpl-warranty", "Warranty claim closes", today, { scheduleType: "as_needed", priorityTier: "essential" })
  return { home, today }
}

function fakeSender() {
  const sent = []
  const send = async (_db, uid, notification, data) => { sent.push({ uid, ...notification, url: data?.url }); return { sent: 1, failed: 0 } }
  return { sent, send }
}

test("Monday 9am, default mode: the deadline pushes, the null-flag Recommended does not, buy-ahead names the part", async () => {
  const homeId = fresh(), uid = fresh()
  await seedHome({ homeId, uid, prefs: { push_mode: "curated+essential" } })
  const { sent, send } = fakeSender()

  const report = await runPushSweep(db, new Date("2026-09-07T16:00:00Z"), send) // 09:00 PDT Monday
  const mine = sent.filter((s) => s.uid === uid)

  const morning = mine.find((s) => s.title === "Warranty claim closes")
  assert.ok(morning, `expected the deadline push, got ${JSON.stringify(mine)}`)
  assert.match(morning.body, /^Deadline today/) // "Flush" is null-flag Recommended → not by default
  assert.equal(morning.url, `/tasks/inst-warranty?home=${homeId}`)

  const buy = mine.find((s) => /^Order this week/.test(s.title))
  assert.ok(buy, "expected a buy-ahead push")
  assert.equal(buy.title, "Order this week: Furnace filter · 16x25x1")
  assert.equal(buy.url, `/items/furnace?task=tpl-filter&home=${homeId}`)

  assert.equal(mine.some((s) => /^This week:/.test(s.title)), false, "Monday 9am is not the digest hour")
  assert.ok(report.pushesSent >= 2)

  // dedupe state was written, so the next tick is silent
  const again = fakeSender()
  await runPushSweep(db, new Date("2026-09-07T17:00:00Z"), again.send)
  assert.equal(again.sent.filter((s) => s.uid === uid).length, 0, "second tick must not repeat the morning or buy-ahead pushes")
})

test("Sunday 5pm: the digest fires for the user's chosen hour and lands on /week", async () => {
  const homeId = fresh(), uid = fresh()
  await seedHome({ homeId, uid, prefs: { push_mode: "curated", weekly_digest: { enabled: true, day: 0, hour: 17 } } })
  const { sent, send } = fakeSender()
  await runPushSweep(db, new Date("2026-09-07T00:00:00Z"), send) // Sunday Sep 6, 17:00 PDT
  const digest = sent.find((s) => s.uid === uid && /^This week:/.test(s.title))
  assert.ok(digest, `expected the digest, got ${JSON.stringify(sent.filter((s) => s.uid === uid))}`)
  assert.match(digest.body, /Replace the furnace filter/)
  assert.match(digest.body, /Order first: Furnace filter · 16x25x1\./)
  assert.equal(digest.url, `/week?home=${homeId}`)
})

test("'I have one' on the shopping list removes the part from both the digest and buy-ahead", async () => {
  const homeId = fresh(), uid = fresh()
  const { home } = await seedHome({ homeId, uid, prefs: { push_mode: "curated" } })
  await db.collection(`${home}/shoppingList`).add({ name: "Furnace filter", status: "have", sourceTaskInstanceId: "inst-filter", deletedAt: null })
  const { sent, send } = fakeSender()
  await runPushSweep(db, new Date("2026-09-07T16:00:00Z"), send)
  assert.equal(sent.some((s) => s.uid === uid && /^Order this week/.test(s.title)), false, "covered part must not push")
  // The digest side, through the sweep itself at the user's digest hour. (This
  // used to go through composeDigestForUser, which existed only for the
  // deleted previewDigest callable.)
  const sunday = fakeSender()
  await runPushSweep(db, new Date("2026-09-07T00:00:00Z"), sunday.send) // Sunday Sep 6, 17:00 PDT
  const digest = sunday.sent.find((s) => s.uid === uid && /^This week:/.test(s.title))
  assert.ok(digest, "the digest still goes — the part is covered, the reminder is not")
  assert.doesNotMatch(digest.body, /Order/, "a covered part is not counted as something to buy")
})

test("a user with the task-reminders switch OFF gets no morning push, but their digest still arrives", async () => {
  // Default mode, where the seeded deadline WOULD push — so its absence is the switch's doing.
  const homeId = fresh(), uid = fresh()
  await seedHome({ homeId, uid, prefs: { push_mode: "curated+essential", events: { task_reminders: { push: false } }, weekly_digest: { enabled: true, day: 0, hour: 17 } } })
  const a = fakeSender()
  await runPushSweep(db, new Date("2026-09-07T16:00:00Z"), a.send)
  assert.equal(a.sent.some((s) => s.uid === uid && s.title === "Warranty claim closes"), false)
  const b = fakeSender()
  await runPushSweep(db, new Date("2026-09-07T00:00:00Z"), b.send)
  assert.ok(b.sent.some((s) => s.uid === uid && /^This week:/.test(s.title)))
})

test("a user with NO prefs doc gets today's defaults: Essentials remind, the digest is Sunday 5 PM", async () => {
  const homeId = fresh(), uid = fresh()
  await seedHome({ homeId, uid, prefs: null })
  const { sent, send } = fakeSender()
  await runPushSweep(db, new Date("2026-09-07T16:00:00Z"), send)
  const morning = sent.find((s) => s.uid === uid && s.title === "Warranty claim closes")
  assert.ok(morning, "defaults must still deliver a deadline")
})

// ─── C8: decide who is due first; read candidates only for their homes ──────

const MONDAY_9AM = new Date("2026-09-07T16:00:00Z") // Mon Sep 7, 09:00 PDT → local date 2026-09-07
const daysBefore = (dateStr, n) => {
  const d = new Date(`${dateStr}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}
const deadline = (home, id, title, dueDate) =>
  db.doc(`${home}/taskInstances/${id}`).set({
    taskTemplateId: null, title, dueDate, status: "scheduled", deletedAt: null, careType: "maintenance", scopeType: "item_unit",
    itemUnitId: "furnace", itemName: "Furnace", priorityTier: "essential", scheduleType: "as_needed", isSafetyCritical: false,
  })

test("the lower bound: a deadline overdue by more than 60 days no longer rides the morning push", async () => {
  const homeId = fresh(), uid = fresh()
  const home = `homes/${homeId}`
  await db.doc(home).set({ name: "Old deadlines" })
  await db.doc(`${home}/members/${uid}`).set({ role: "owner", uid })
  await deadline(home, "d61", "Register the warranty (61 days ago)", daysBefore("2026-09-07", 61))
  await deadline(home, "d60", "Renew the permit (60 days ago)", daysBefore("2026-09-07", 60))
  await deadline(home, "d59", "Warranty claim closes (59 days ago)", daysBefore("2026-09-07", 59))

  const { sent, send } = fakeSender()
  await runPushSweep(db, MONDAY_9AM, send)
  const morning = sent.find((s) => s.uid === uid && /deadline/i.test(s.title))
  assert.ok(morning, `expected a deadline push, got ${JSON.stringify(sent.filter((s) => s.uid === uid))}`)
  assert.equal(morning.title, "2 deadlines today", "exactly the two inside the 60-day window")
  assert.doesNotMatch(morning.body, /61 days ago/, "past the lower bound")
  assert.match(morning.body, /60 days ago/, "the bound itself is inclusive")
  assert.match(morning.body, /59 days ago/)
})

test("snooze: a deadline snoozed past today stays silent; one whose snooze ended today pushes as due today", async () => {
  // Backlog "Snooze doesn't stick": the sweep read `scheduled` only, so a
  // snoozed task never reminded anyone again. shared/tasks/snooze decides now.
  const homeId = fresh(), uid = fresh()
  const home = `homes/${homeId}`
  await db.doc(home).set({ name: "Snoozed deadlines" })
  await db.doc(`${home}/members/${uid}`).set({ role: "owner", uid })
  await deadline(home, "away", "Snoozed until next week", "2026-09-07")
  await db.doc(`${home}/taskInstances/away`).set({ status: "snoozed", snoozedUntil: "2026-09-14" }, { merge: true })
  // Overdue by ten days and snoozed until today: back, and due TODAY.
  await deadline(home, "back", "Snooze ended today", daysBefore("2026-09-07", 10))
  await db.doc(`${home}/taskInstances/back`).set({ status: "snoozed", snoozedUntil: "2026-09-07" }, { merge: true })

  const { sent, send } = fakeSender()
  await runPushSweep(db, MONDAY_9AM, send)
  const mine = sent.filter((s) => s.uid === uid)
  // Back today, due today: the morning push names it, linked to the task.
  const morning = mine.find((s) => /Snooze ended today/.test(`${s.title} ${s.body}`))
  assert.ok(morning, `expected a morning push for the task whose snooze ended, got ${JSON.stringify(mine)}`)
  assert.equal(morning.url, `/tasks/back?home=${homeId}`)
  // Still snoozed: not named anywhere.
  assert.doesNotMatch(JSON.stringify(mine), /Snoozed until next week/)
})

test("a tick where nobody is due reads memberships and user docs — and not one task, template or shopping row", async () => {
  // 03:00 PDT on a Monday: before every morning lane, and nobody's digest hour.
  const homeId = fresh(), uid = fresh()
  await seedHome({ homeId, uid, prefs: { push_mode: "curated" } })
  const { sent, send } = fakeSender()
  const report = await runPushSweep(db, new Date("2026-09-07T10:00:00Z"), send)
  assert.equal(report.homesDue, 0)
  assert.equal(report.reads.instances, 0)
  assert.equal(report.reads.templates, 0)
  assert.equal(report.reads.shopping, 0)
  assert.equal(report.reads.userDocs, 2 * report.usersChecked, "prefs + push state, per user")
  assert.equal(report.docsRead, report.reads.members + report.reads.userDocs, "docsRead is the logged total")
  assert.equal(sent.filter((s) => s.uid === uid).length, 0)
})

test("only the homes of due members are read — a home whose members are not due is skipped", async () => {
  // Wednesday 04:00 PDT: before the morning lane for everyone, and the digest
  // hour of exactly one seeded user.
  const WED_4AM = new Date("2026-09-09T11:00:00Z")
  const dueHome = fresh(), dueUid = fresh()
  const idleHome = fresh(), idleUid = fresh()
  await seedHome({ homeId: dueHome, uid: dueUid, prefs: { push_mode: "curated", weekly_digest: { enabled: true, day: 3, hour: 4 } } })
  await seedHome({ homeId: idleHome, uid: idleUid, prefs: { push_mode: "curated" } })

  const { sent, send } = fakeSender()
  const report = await runPushSweep(db, WED_4AM, send)
  assert.equal(report.usersDue, 1, "only the user whose digest hour this is")
  assert.equal(report.homesDue, 1, "so only their home's tasks are read")
  assert.equal(report.digest, 1)
  assert.ok(sent.some((s) => s.uid === dueUid && /^This week:/.test(s.title)))
  assert.equal(sent.some((s) => s.uid === idleUid), false)
})

test("a user in two homes still gets ONE morning push, for the home the old query reached first", async () => {
  // The old sweep visited homes in the order of their earliest eligible
  // instance (dueDate, then path) and re-read push state between them, so the
  // morning lane fired for the first home only. Candidates are now read per
  // home; the order and the single push must survive that.
  const uid = fresh()
  const first = fresh(), second = fresh()
  for (const h of [first, second]) {
    await db.doc(`homes/${h}`).set({ name: h })
    await db.doc(`homes/${h}/members/${uid}`).set({ role: "owner", uid })
  }
  await deadline(`homes/${second}`, "later", "Warranty registration due", "2026-09-07")
  await deadline(`homes/${first}`, "earlier", "Warranty claim closes", "2026-09-06")

  const { sent, send } = fakeSender()
  await runPushSweep(db, MONDAY_9AM, send)
  const mornings = sent.filter((s) => s.uid === uid && /deadline/i.test(`${s.title} ${s.body}`))
  assert.equal(mornings.length, 1, `one morning push, got ${JSON.stringify(mornings)}`)
  assert.match(mornings[0].url, new RegExp(`home=${first}`), "the home with the earliest eligible instance")
})

// ─── Off wins, no exceptions (owner decision 2026-10-28) ────────────────────

/** One task per case, each with its own template so the switch is real data. */
async function seedOffHome({ homeId, uid, mode, freezeRisk }) {
  const home = `homes/${homeId}`
  await db.doc(home).set({ name: "Off home", ...(freezeRisk === undefined ? {} : { freezeRisk }) })
  await db.doc(`${home}/members/${uid}`).set({ role: "owner" })
  await db.doc(`users/${uid}/private/preferences`).set({
    notifications: { push_mode: mode, weekly_digest: { enabled: true, day: 0, hour: 17 } },
  })
  const task = async (id, { title, remindEnabled, dueDate, scheduleType = "monthly", isSafetyCritical = false, tier = "recommended" }) => {
    await db.doc(`${home}/taskTemplates/tpl-${id}`).set({ title, priorityTier: tier, remindEnabled, isActive: true, deletedAt: null })
    await db.doc(`${home}/taskInstances/inst-${id}`).set({
      taskTemplateId: `tpl-${id}`, title, dueDate, status: "scheduled", deletedAt: null, careType: "maintenance", scopeType: "home",
      itemUnitId: null, itemName: null, priorityTier: tier, scheduleType, isSafetyCritical,
    })
  }
  return { home, task }
}

test("'Everything on a schedule': a task switched Off gets no push — ordinary, deadline or lapsed safety; never chose still does", async () => {
  const homeId = fresh(), uid = fresh()
  const { task } = await seedOffHome({ homeId, uid, mode: "all" })
  await task("seal-off", { title: "Wipe the dryer door seal", remindEnabled: false, dueDate: "2026-09-07" })
  await task("deadline-off", { title: "Warranty claim closes", remindEnabled: false, dueDate: "2026-09-07", scheduleType: "as_needed", tier: "essential" })
  await task("deadline-never", { title: "Warranty registration due", remindEnabled: null, dueDate: "2026-09-07", scheduleType: "as_needed" })
  // Lapsed: due a month ago, safety-critical, semiannual (safetyPhrase fires).
  await task("smoke-off", { title: "Test smoke & CO detectors", remindEnabled: false, dueDate: "2026-08-01", scheduleType: "semiannual", isSafetyCritical: true, tier: "essential" })
  await task("co-never", { title: "Test the CO alarm in the garage", remindEnabled: null, dueDate: "2026-08-01", scheduleType: "semiannual", isSafetyCritical: true, tier: "essential" })

  const morning = fakeSender()
  await runPushSweep(db, MONDAY_9AM, morning.send)
  const mine = morning.sent.filter((s) => s.uid === uid)
  const m = mine.find((s) => /deadline/i.test(`${s.title} ${s.body}`))
  assert.ok(m, `expected the never-chose deadline, got ${JSON.stringify(mine)}`)
  assert.equal(m.body, "Deadline today")
  assert.doesNotMatch(`${m.title} ${m.body}`, /Warranty claim closes|dryer door seal/, "Off tasks must not be named")
  assert.equal(m.title, "Warranty registration due")

  const sunday = fakeSender()
  await runPushSweep(db, new Date("2026-09-07T00:00:00Z"), sunday.send) // Sunday Sep 6, 17:00 PDT
  const digest = sunday.sent.find((s) => s.uid === uid && /^This week:/.test(s.title))
  assert.ok(digest, "the digest still goes for the never-chose tasks")
  assert.match(digest.body, /Test the CO alarm in the garage/)
  assert.match(digest.body, /Test the CO alarm in the garage overdue/)
  assert.doesNotMatch(digest.body, /Test smoke & CO detectors|dryer door seal|Warranty claim closes/, "Off tasks must not be named")
})

test("'Just my list' is ONLY what was switched On: a never-chose deadline and lapsed safety work stay silent; an On task still pushes", async () => {
  const homeId = fresh(), uid = fresh()
  const { task } = await seedOffHome({ homeId, uid, mode: "curated" })
  await task("deadline-never", { title: "Warranty registration due", remindEnabled: null, dueDate: "2026-09-07", scheduleType: "as_needed", tier: "essential" })
  await task("smoke-never", { title: "Test smoke & CO detectors", remindEnabled: null, dueDate: "2026-08-01", scheduleType: "semiannual", isSafetyCritical: true, tier: "essential" })
  await task("filter-on", { title: "Replace the furnace filter", remindEnabled: true, dueDate: "2026-09-07" })

  const morning = fakeSender()
  await runPushSweep(db, MONDAY_9AM, morning.send)
  const m = morning.sent.filter((s) => s.uid === uid)
  assert.equal(m.length, 1, `one morning push, for the On task only — got ${JSON.stringify(m)}`)
  assert.equal(m[0].title, "Replace the furnace filter")

  const sunday = fakeSender()
  await runPushSweep(db, new Date("2026-09-07T00:00:00Z"), sunday.send) // Sunday Sep 6, 17:00 PDT
  const digest = sunday.sent.find((s) => s.uid === uid && /^This week:/.test(s.title))
  assert.ok(digest, "the digest goes for the On task")
  assert.equal(digest.body, "Replace the furnace filter tomorrow.")
})

test("'Just my list' and the default: a lapsed safety task or a deadline switched Off is silent too", async () => {
  for (const mode of ["curated", "curated+essential"]) {
    const homeId = fresh(), uid = fresh()
    const { task } = await seedOffHome({ homeId, uid, mode })
    await task("deadline-off", { title: "Warranty claim closes", remindEnabled: false, dueDate: "2026-09-07", scheduleType: "as_needed", tier: "essential" })
    await task("smoke-off", { title: "Test smoke & CO detectors", remindEnabled: false, dueDate: "2026-08-01", scheduleType: "semiannual", isSafetyCritical: true, tier: "essential" })
    const morning = fakeSender()
    await runPushSweep(db, MONDAY_9AM, morning.send)
    assert.equal(morning.sent.filter((s) => s.uid === uid).length, 0, `${mode}: no morning push for Off tasks`)
    const sunday = fakeSender()
    await runPushSweep(db, new Date("2026-09-07T00:00:00Z"), sunday.send)
    assert.equal(sunday.sent.filter((s) => s.uid === uid).length, 0, `${mode}: no digest when every task is Off`)
  }
})

test("cold storage: a home that said it doesn't freeze is never pushed its as-needed winterizing — Home hides it too", async () => {
  // HH-166's rule (shared/tasks/houseRules isAsNeededColdStorageRow) — Home's
  // dated lists and Tasks' week agenda applied it; the sweep did not, so the
  // phone could name a task the app had hidden.
  const winterize = { title: "Winterize the washer for cold storage", remindEnabled: null, dueDate: "2026-09-07", scheduleType: "seasonal" }

  const freeHome = fresh(), freeUid = fresh()
  const free = await seedOffHome({ homeId: freeHome, uid: freeUid, mode: "all", freezeRisk: false })
  await free.task("winterize", winterize)

  // Control: a home that hasn't said (no freezeRisk) and one that freezes keep it.
  const unsaidHome = fresh(), unsaidUid = fresh()
  const unsaid = await seedOffHome({ homeId: unsaidHome, uid: unsaidUid, mode: "all" })
  await unsaid.task("winterize", winterize)
  const coldHome = fresh(), coldUid = fresh()
  const cold = await seedOffHome({ homeId: coldHome, uid: coldUid, mode: "all", freezeRisk: true })
  await cold.task("winterize", winterize)

  const { sent, send } = fakeSender()
  const report = await runPushSweep(db, MONDAY_9AM, send)
  assert.equal(sent.some((s) => s.uid === freeUid), false, "freeze-free home: no push for as-needed cold storage")
  for (const uid of [unsaidUid, coldUid]) {
    const m = sent.find((s) => s.uid === uid)
    assert.ok(m, "a home that freezes, or hasn't said, keeps its winterizing")
    assert.equal(m.title, "Winterize the washer for cold storage")
  }
  assert.ok(report.reads.homes >= 3, "each due home's document is read once, for its freeze answer")
})

// ─── each person's own clock (2026-11-19) ─────────────────────────────────────

test("a person in New York gets the morning push at 8am New York time; one with no zone stays on Pacific", async () => {
  const nyHome = fresh(), ny = fresh(), laHome = fresh(), la = fresh()
  await seedHome({ homeId: nyHome, uid: ny, prefs: { push_mode: "curated+essential" } })
  await db.doc(`users/${ny}/private/preferences`).set({ time_zone: "America/New_York" }, { merge: true })
  await seedHome({ homeId: laHome, uid: la, prefs: { push_mode: "curated+essential" } })

  // 12:00Z Monday Sep 7 = 08:00 EDT, 05:00 PDT.
  const early = fakeSender()
  await runPushSweep(db, new Date("2026-09-07T12:00:00Z"), early.send)
  assert.ok(early.sent.some((s) => s.uid === ny && s.title === "Warranty claim closes"), `New York at 8am: ${JSON.stringify(early.sent.filter((s) => s.uid === ny))}`)
  assert.equal(early.sent.filter((s) => s.uid === la && s.title === "Warranty claim closes").length, 0, "Pacific at 5am: not yet")

  // 15:00Z = 08:00 PDT: now Pacific; New York already had today's.
  const later = fakeSender()
  await runPushSweep(db, new Date("2026-09-07T15:00:00Z"), later.send)
  assert.ok(later.sent.some((s) => s.uid === la && s.title === "Warranty claim closes"))
  assert.equal(later.sent.filter((s) => s.uid === ny && s.title === "Warranty claim closes").length, 0, "one morning push a day")
})

test("a stored zone the runtime does not know is ignored, never a crash", async () => {
  const homeId = fresh(), uid = fresh()
  await seedHome({ homeId, uid, prefs: { push_mode: "curated+essential" } })
  await db.doc(`users/${uid}/private/preferences`).set({ time_zone: "Mars/Olympus_Mons" }, { merge: true })
  const { sent, send } = fakeSender()
  await runPushSweep(db, new Date("2026-09-07T16:00:00Z"), send) // 09:00 PDT
  assert.ok(sent.some((s) => s.uid === uid && s.title === "Warranty claim closes"))
})
