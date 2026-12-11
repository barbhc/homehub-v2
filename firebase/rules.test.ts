/**
 * Firestore security-rules unit tests (Phase 2).
 *
 * Verifies the membership model in docs/firestore-model.md §6 against the emulator:
 * tenant isolation, the assignee-must-be-member guard, role/self-management rules,
 * and the global-catalog server-write lock.
 *
 * Requires the Firestore emulator. Run with:
 *   firebase emulators:exec --only firestore --project demo-homehub-rules 'npm run test:rules'
 * (the `test:rules:emu` npm script wraps this). NOT collected by the default `npm test`
 * (vitest include is scoped to src/**), so a green unit run never depends on a JAR download.
 */
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, resolve } from "node:path"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing"
import { doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, Timestamp, type Firestore } from "firebase/firestore"
import { createManualUnderHashClaim, manualHashClaimId } from "../src/modules/knowledge/services/manualHashClaim"

const __dirname = dirname(fileURLToPath(import.meta.url))

const HOME = "home-1"
const OWNER = "owner-uid"
const MEMBER = "member-uid"
const OUTSIDER = "outsider-uid"
// A home written before `createdBy` existed — proves the new rule locks legacy
// homes down rather than locking their real owners out.
const LEGACY = "home-legacy"

let testEnv: RulesTestEnvironment

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "demo-homehub-rules",
    firestore: {
      rules: readFileSync(resolve(__dirname, "../firestore.rules"), "utf8"),
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(":")[0] ?? "127.0.0.1",
      // Reads FIRESTORE_EMULATOR_HOST so this suite can run against an
      // emulator on a non-default port. Two agents (or two terminals) working
      // the repo at once otherwise collide on 8080, and the failure mode is a
      // confusing "port taken" rather than anything to do with rules.
      port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(":")[1] ?? 8080),
    },
  })
})

afterAll(async () => {
  await testEnv?.cleanup()
})

beforeEach(async () => {
  await testEnv.clearFirestore()
  // Seed: HOME with OWNER (role owner) and MEMBER (role member). OUTSIDER is in no home.
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, `homes/${HOME}`), { name: "Test", timezone: "America/Los_Angeles", createdBy: OWNER, deletedAt: null })
    // `uid` on every member row, as every real writer stamps it (createHome,
    // acceptInvite, the v1 import). The rules now require uid == doc id on any
    // create/update, so a seed without it would test a shape that cannot exist.
    await setDoc(doc(db, `homes/${HOME}/members/${OWNER}`), { uid: OWNER, role: "owner", isPrimary: true })
    await setDoc(doc(db, `homes/${HOME}/members/${MEMBER}`), { uid: MEMBER, role: "member", isPrimary: false })
    // The growth gate FAILS CLOSED when this doc is missing, so state "off"
    // explicitly for every suite that creates homes without being ABOUT the
    // gate. The "growth gate" suite overwrites or deletes it per case.
    await setDoc(doc(db, "config/growth"), { inviteGateEnabled: false })
  })
})

const asOwner = () => testEnv.authenticatedContext(OWNER).firestore()
const asMember = () => testEnv.authenticatedContext(MEMBER).firestore()
const asOutsider = () => testEnv.authenticatedContext(OUTSIDER).firestore()
const asAnon = () => testEnv.unauthenticatedContext().firestore()
/** A signed-in ANONYMOUS-provider token — what anyone can mint per request. */
const asAnonProvider = (uid = "anon-uid") =>
  testEnv.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).firestore()

describe("tenant isolation", () => {
  it("member reads and writes home data", async () => {
    await assertSucceeds(setDoc(doc(asMember(), `homes/${HOME}/items/i1`), { displayName: "Fridge", deletedAt: null }))
    await assertSucceeds(getDoc(doc(asMember(), `homes/${HOME}/items/i1`)))
  })

  it("outsider cannot read or write another home's data", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `homes/${HOME}/items/i1`), { displayName: "Fridge", deletedAt: null })
    })
    await assertFails(getDoc(doc(asOutsider(), `homes/${HOME}/items/i1`)))
    await assertFails(setDoc(doc(asOutsider(), `homes/${HOME}/items/i2`), { displayName: "x", deletedAt: null }))
  })

  it("anonymous is denied everywhere", async () => {
    await assertFails(getDoc(doc(asAnon(), `homes/${HOME}/items/i1`)))
  })

  it("membership gates the manual/chunk subtree", async () => {
    await assertSucceeds(setDoc(doc(asMember(), `homes/${HOME}/manuals/m1/chunks/c1`), { content: "x", deletedAt: null }))
    await assertFails(setDoc(doc(asOutsider(), `homes/${HOME}/manuals/m1/chunks/c2`), { content: "x", deletedAt: null }))
  })
})

describe("assignee-must-be-member guard", () => {
  it("allows a taskInstance assigned to a member", async () => {
    await assertSucceeds(
      setDoc(doc(asMember(), `homes/${HOME}/taskInstances/t1`), {
        taskTemplateId: "tpl", status: "scheduled", dueDate: null, assignedTo: MEMBER, deletedAt: null,
      })
    )
  })

  it("allows an unassigned taskInstance (assignedTo null)", async () => {
    await assertSucceeds(
      setDoc(doc(asMember(), `homes/${HOME}/taskInstances/t2`), {
        taskTemplateId: "tpl", status: "scheduled", dueDate: null, assignedTo: null, deletedAt: null,
      })
    )
  })

  it("rejects a taskInstance assigned to a non-member", async () => {
    await assertFails(
      setDoc(doc(asMember(), `homes/${HOME}/taskInstances/t3`), {
        taskTemplateId: "tpl", status: "scheduled", dueDate: null, assignedTo: OUTSIDER, deletedAt: null,
      })
    )
  })

  it("rejects a taskTemplate defaultAssignee who is not a member", async () => {
    await assertFails(
      setDoc(doc(asMember(), `homes/${HOME}/taskTemplates/tpl1`), {
        title: "x", isActive: true, defaultAssignee: OUTSIDER, deletedAt: null,
      })
    )
  })
})

describe("task-template provenance stamps (decision C step 1)", () => {
  const TPL = `homes/${HOME}/taskTemplates/prov1`
  const stampBy = (by: string, uid: string | null, value: unknown = "essential") => ({ by, uid, at: new Date(), via: "updateTaskSchedule", value })
  const seedTpl = async (extra: Record<string, unknown> = {}) =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), TPL), {
        title: "Clean the filter", isActive: true, defaultAssignee: null, deletedAt: null, priorityTier: "recommended",
        fieldSources: { careType: stampBy("manual", null, "maintenance") },
        manualSuggestion: { priorityTier: "recommended", careType: "maintenance", remindEnabled: null, schedule: { scheduleType: "monthly", intervalDays: null, season: null }, manualId: "m1", at: new Date() },
        ...extra,
      })
    })

  it("a member stamps their OWN edit, and a second member stamps theirs", async () => {
    await seedTpl()
    await assertSucceeds(setDoc(doc(asMember(), TPL), { priorityTier: "essential", fieldSources: { priorityTier: stampBy("user", MEMBER) } }, { merge: true }))
    await assertSucceeds(setDoc(doc(asOwner(), TPL), { remindEnabled: true, fieldSources: { remindEnabled: stampBy("user", OWNER, true) } }, { merge: true }))
  })

  it("a member cannot stamp another member's uid", async () => {
    await seedTpl()
    await assertFails(setDoc(doc(asMember(), TPL), { priorityTier: "essential", fieldSources: { priorityTier: stampBy("user", OWNER) } }, { merge: true }))
    await assertFails(setDoc(doc(asMember(), TPL), { fieldSources: { priorityTier: { by: "user", value: "essential" } } }, { merge: true }))
  })

  it("a client cannot speak for the manual: no 'manual' stamps, no manualSuggestion writes", async () => {
    await seedTpl()
    await assertFails(setDoc(doc(asMember(), TPL), { fieldSources: { priorityTier: stampBy("manual", null) } }, { merge: true }))
    await assertFails(setDoc(doc(asMember(), TPL), { manualSuggestion: { priorityTier: "essential" } }, { merge: true }))
    await assertFails(setDoc(doc(asMember(), `homes/${HOME}/taskTemplates/prov-new`), {
      title: "x", isActive: true, defaultAssignee: null, deletedAt: null, manualSuggestion: { priorityTier: "essential" },
    }))
  })

  it("system stamps (defaults, the library) carry no uid; stamps may be left as they are", async () => {
    await seedTpl()
    await assertSucceeds(setDoc(doc(asMember(), TPL), { careType: "cleaning", fieldSources: { careType: stampBy("system", null, "cleaning") } }, { merge: true }))
    await assertFails(setDoc(doc(asMember(), TPL), { fieldSources: { careType: stampBy("system", MEMBER, "cleaning") } }, { merge: true }))
    // An edit to anything else leaves the parser's stamp and suggestion alone — allowed.
    await assertSucceeds(setDoc(doc(asMember(), TPL), { title: "Rinse the filter" }, { merge: true }))
    await assertSucceeds(updateDoc(doc(asMember(), TPL), { "fieldSources.priorityTier": stampBy("user", MEMBER) }))
  })

  it("a new template a member creates may carry their stamps; an outsider writes nothing", async () => {
    await assertSucceeds(setDoc(doc(asMember(), `homes/${HOME}/taskTemplates/prov-mine`), {
      title: "Mine", isActive: true, defaultAssignee: null, deletedAt: null,
      fieldSources: { careType: stampBy("user", MEMBER, "cleaning"), schedule: stampBy("system", null, { scheduleType: "as_needed", intervalDays: null, season: null }) },
    }))
    await seedTpl()
    await assertFails(setDoc(doc(asOutsider(), TPL), { fieldSources: { priorityTier: stampBy("user", OUTSIDER) } }, { merge: true }))
  })
})

describe("users self-ownership", () => {
  it("a user writes their own profile but not another's", async () => {
    await assertSucceeds(setDoc(doc(asMember(), `users/${MEMBER}`), { fullName: "Me" }))
    await assertFails(setDoc(doc(asMember(), `users/${OWNER}`), { fullName: "Not me" }))
  })

  it("private prefs are self-only for read", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `users/${OWNER}/private/preferences`), { interfaceLevel: 2 })
    })
    await assertSucceeds(getDoc(doc(asOwner(), `users/${OWNER}/private/preferences`)))
    await assertFails(getDoc(doc(asMember(), `users/${OWNER}/private/preferences`)))
  })
})

describe("global catalog", () => {
  it("is readable by any signed-in user but not client-writable", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `supplyCatalog/s1`), { name: "Filter", category: "filter" })
    })
    await assertSucceeds(getDoc(doc(asMember(), `supplyCatalog/s1`)))
    await assertFails(setDoc(doc(asMember(), `supplyCatalog/s2`), { name: "x", category: "other" }))
  })

  it("server-only caches deny client access entirely", async () => {
    await assertFails(getDoc(doc(asMember(), `webRetrievals/w1`)))
    await assertFails(setDoc(doc(asMember(), `webRetrievals/w1`), { query: "x" }))
  })
})

describe("member management + roles", () => {
  it("a non-owner cannot create another user's member row", async () => {
    await assertFails(setDoc(doc(asMember(), `homes/${HOME}/members/${OUTSIDER}`), { role: "member", isPrimary: false }))
  })

  it("an owner can NOT write another user into the home (no force-join; joins are acceptInvite)", async () => {
    // Was "owner can add another member". With uid pinned, that branch was a
    // force-join: the victim's membership lookup returns the owner's home —
    // flagged primary if the owner likes — so a fresh device lands in it.
    await assertFails(setDoc(doc(asOwner(), `homes/${HOME}/members/${OUTSIDER}`), { uid: OUTSIDER, role: "member", isPrimary: false }))
    await assertFails(setDoc(doc(asOwner(), `homes/${HOME}/members/${OUTSIDER}`), { uid: OUTSIDER, role: "member", isPrimary: true }))
  })

  it("a member cannot self-escalate their role", async () => {
    await assertFails(updateDoc(doc(asMember(), `homes/${HOME}/members/${MEMBER}`), { role: "owner" }))
  })

  it("a member can update non-role fields on their own row", async () => {
    await assertSucceeds(updateDoc(doc(asMember(), `homes/${HOME}/members/${MEMBER}`), { isPrimary: true }))
  })

  it("owner can change another member's role", async () => {
    await assertSucceeds(updateDoc(doc(asOwner(), `homes/${HOME}/members/${MEMBER}`), { role: "admin" }))
  })

  it("self-leave is allowed; removing another member requires owner", async () => {
    await assertSucceeds(deleteDoc(doc(asMember(), `homes/${HOME}/members/${MEMBER}`)))
    // re-seed the removed member for the outsider check
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `homes/${HOME}/members/${MEMBER}`), { role: "member", isPrimary: false })
    })
    await assertFails(deleteDoc(doc(asOutsider(), `homes/${HOME}/members/${MEMBER}`)))
    await assertSucceeds(deleteDoc(doc(asOwner(), `homes/${HOME}/members/${MEMBER}`)))
  })
})

/**
 * B2 — a member doc's `uid` field must equal its doc id.
 *
 * The collection-group lookup (homeService) and hasAnyMembership (functions)
 * find a user's homes by that FIELD. Unpinned, a row at members/{anything}
 * carrying a victim's uid planted a pointer the victim's lookup returned — a
 * home they could not read, which failed their whole home list — and they
 * could not delete it, because delete is keyed to the path.
 */
describe("member uid is pinned to the doc id (no planted membership pointers)", () => {
  const bootstrap = (memberDocId: string, memberData: Record<string, unknown>) => {
    const db = asOutsider()
    const batch = writeBatch(db)
    batch.set(doc(db, "homes/boot-home"), { name: "New", createdBy: OUTSIDER, deletedAt: null })
    batch.set(doc(db, `homes/boot-home/members/${memberDocId}`), memberData)
    return batch.commit()
  }

  it("bootstrap create with uid == doc id works (the control)", async () => {
    await assertSucceeds(bootstrap(OUTSIDER, { uid: OUTSIDER, role: "owner", isPrimary: true }))
  })

  it("bootstrap create carrying someone ELSE's uid is refused", async () => {
    await assertFails(bootstrap(OUTSIDER, { uid: OWNER, role: "owner", isPrimary: true }))
  })

  it("a member row with no uid at all is refused", async () => {
    await assertFails(bootstrap(OUTSIDER, { role: "owner", isPrimary: true }))
  })

  it("an owner cannot plant a pointer at an arbitrary doc id", async () => {
    // The original attack: the owner branch accepted any doc id + any uid.
    await assertFails(setDoc(doc(asOwner(), `homes/${HOME}/members/planted-row`), { uid: OUTSIDER, role: "member", isPrimary: true }))
  })

  it("self-update cannot re-point the row's uid", async () => {
    await assertFails(updateDoc(doc(asMember(), `homes/${HOME}/members/${MEMBER}`), { uid: OUTSIDER }))
  })

  it("an owner cannot re-point another member's uid either", async () => {
    await assertFails(updateDoc(doc(asOwner(), `homes/${HOME}/members/${MEMBER}`), { uid: OUTSIDER }))
  })

  it("an update may not strip uid", async () => {
    await assertFails(setDoc(doc(asMember(), `homes/${HOME}/members/${MEMBER}`), { role: "member", isPrimary: true }))
  })
})

/**
 * Owner rows are removed only through the removeMember callable, which counts
 * owners inside a transaction and refuses the last one. The rule used to let
 * any owner delete any row directly, which made that guard advisory.
 */
describe("owner rows cannot be deleted from the client (last-owner guard lives in removeMember)", () => {
  const OWNER2 = "owner2-uid"
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `homes/${HOME}/members/${OWNER2}`), { uid: OWNER2, role: "owner", isPrimary: false })
    })
  })

  it("one owner cannot delete another owner's row", async () => {
    await assertFails(deleteDoc(doc(asOwner(), `homes/${HOME}/members/${OWNER2}`)))
  })

  it("an owner cannot self-delete their own row (they could be the last)", async () => {
    await assertFails(deleteDoc(doc(asOwner(), `homes/${HOME}/members/${OWNER}`)))
  })

  it("an owner still removes a plain member directly (the control)", async () => {
    await assertSucceeds(deleteDoc(doc(asOwner(), `homes/${HOME}/members/${MEMBER}`)))
  })
})

/**
 * Ownership anchoring (the member self-create / owner-escalation fix).
 *
 * Before the fix, `allow create: uid == memberUid || isOwner(homeId)` never
 * consulted the invite and never looked at the home, so any signed-in user who
 * learned a homeId could write their own member row into that home at ANY role.
 * Home IDs are not secret: push deep-links carry ?home=<homeId>, and every
 * current and former member knows one. Each case below was reproduced against
 * the old rules on this emulator before being fixed.
 */
describe("home bootstrap + member self-create (anchored on createdBy)", () => {
  it("createHome's ONE-batch bootstrap still works (home doc + own owner row)", async () => {
    // Mirrors homeService.createHome. The rule uses getAfter() precisely so the
    // home doc written in this same batch is visible to the member-create check;
    // a plain get() would not see it and would break home creation outright.
    const db = asOutsider()
    const batch = writeBatch(db)
    batch.set(doc(db, `homes/new-home`), {
      name: "New", timezone: "America/Los_Angeles", createdBy: OUTSIDER, deletedAt: null,
    })
    batch.set(doc(db, `homes/new-home/members/${OUTSIDER}`), {
      uid: OUTSIDER, role: "owner", isPrimary: true,
    })
    await assertSucceeds(batch.commit())
  })

  it("a home cannot be stamped with someone else's uid as createdBy", async () => {
    const db = asOutsider()
    const batch = writeBatch(db)
    batch.set(doc(db, `homes/forged`), { name: "x", createdBy: OWNER, deletedAt: null })
    batch.set(doc(db, `homes/forged/members/${OUTSIDER}`), { uid: OUTSIDER, role: "owner", isPrimary: true })
    await assertFails(batch.commit())
  })

  it("an outsider who knows a homeId cannot self-join (no invite doc present)", async () => {
    await assertFails(
      setDoc(doc(asOutsider(), `homes/${HOME}/members/${OUTSIDER}`), { uid: OUTSIDER, role: "member", isPrimary: false })
    )
  })

  it("an outsider cannot self-join even with an invite seeded (rules never read it)", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `homes/${HOME}/invites/inv1`), { token: "tok", role: "member" })
    })
    await assertFails(
      setDoc(doc(asOutsider(), `homes/${HOME}/members/${OUTSIDER}`), { uid: OUTSIDER, role: "member", isPrimary: false })
    )
  })

  it("an outsider cannot self-join AS OWNER", async () => {
    await assertFails(
      setDoc(doc(asOutsider(), `homes/${HOME}/members/${OUTSIDER}`), { uid: OUTSIDER, role: "owner", isPrimary: false })
    )
  })

  it("a self-joined outsider therefore cannot reach the home's data", async () => {
    await assertFails(setDoc(doc(asOutsider(), `homes/${HOME}/members/${OUTSIDER}`), { uid: OUTSIDER, role: "owner" }))
    await assertFails(getDoc(doc(asOutsider(), `homes/${HOME}/items/i1`)))
    await assertFails(getDocs(collection(asOutsider(), `homes/${HOME}/rooms`)))
  })

  it("delete-then-recreate cannot escalate a member to owner", async () => {
    // Self-leave stays legitimate...
    await assertSucceeds(deleteDoc(doc(asMember(), `homes/${HOME}/members/${MEMBER}`)))
    // ...but coming back as owner was the proven escalation. Now refused.
    await assertFails(
      setDoc(doc(asMember(), `homes/${HOME}/members/${MEMBER}`), { uid: MEMBER, role: "owner", isPrimary: false })
    )
    // Even rejoining as a plain member is refused — that is acceptInvite's job.
    await assertFails(
      setDoc(doc(asMember(), `homes/${HOME}/members/${MEMBER}`), { uid: MEMBER, role: "member", isPrimary: false })
    )
  })

  it("a non-owner cannot delete the real owner's member row", async () => {
    await assertFails(deleteDoc(doc(asMember(), `homes/${HOME}/members/${OWNER}`)))
    await assertFails(deleteDoc(doc(asOutsider(), `homes/${HOME}/members/${OWNER}`)))
  })

  it("createdBy is immutable — nobody can re-point the anchor, not even the owner", async () => {
    await assertFails(updateDoc(doc(asMember(), `homes/${HOME}`), { createdBy: MEMBER }))
    await assertFails(updateDoc(doc(asOwner(), `homes/${HOME}`), { createdBy: MEMBER }))
  })

  it("ordinary home-profile edits still work (merge carries createdBy through)", async () => {
    await assertSucceeds(setDoc(doc(asMember(), `homes/${HOME}`), { squareFeet: 1200 }, { merge: true }))
  })

  it("only the owner may hard-delete the home", async () => {
    await assertFails(deleteDoc(doc(asMember(), `homes/${HOME}`)))
    await assertFails(deleteDoc(doc(asOutsider(), `homes/${HOME}`)))
    await assertSucceeds(deleteDoc(doc(asOwner(), `homes/${HOME}`)))
  })

  describe("legacy homes (written before createdBy existed)", () => {
    beforeEach(async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore()
        await setDoc(doc(db, `homes/${LEGACY}`), { name: "Legacy", deletedAt: null })
        await setDoc(doc(db, `homes/${LEGACY}/members/${OWNER}`), { uid: OWNER, role: "owner", isPrimary: false })
      })
    })

    it("admit no self-created member row at all", async () => {
      await assertFails(
        setDoc(doc(asOutsider(), `homes/${LEGACY}/members/${OUTSIDER}`), { uid: OUTSIDER, role: "owner" })
      )
    })

    it("but their real owner is not locked out of editing them", async () => {
      await assertSucceeds(setDoc(doc(asOwner(), `homes/${LEGACY}`), { name: "Renamed" }, { merge: true }))
    })

    it("and createdBy cannot be back-filled from the client", async () => {
      await assertFails(updateDoc(doc(asOwner(), `homes/${LEGACY}`), { createdBy: OWNER }))
    })
  })
})

describe("invites (hardened: members-only; acceptance is server-side)", () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `homes/${HOME}/invites/inv1`), {
        token: "tok", role: "member", createdBy: OWNER, acceptedBy: null,
      })
    })
  })

  it("a member can create, read, and delete invites", async () => {
    await assertSucceeds(getDoc(doc(asMember(), `homes/${HOME}/invites/inv1`)))
    // createdBy is now required and must be the caller (acceptInvite judges the
    // invite by its creator's role, so the field has to be true).
    await assertSucceeds(setDoc(doc(asMember(), `homes/${HOME}/invites/inv2`), { token: "t2", role: "member", createdBy: MEMBER }))
    await assertSucceeds(deleteDoc(doc(asMember(), `homes/${HOME}/invites/inv2`)))
  })

  it("a signed-in NON-member cannot read invites (no token harvesting)", async () => {
    await assertFails(getDoc(doc(asOutsider(), `homes/${HOME}/invites/inv1`)))
  })

  it("a non-member cannot self-accept by writing acceptedBy (acceptance is the callable's job)", async () => {
    await assertFails(updateDoc(doc(asOutsider(), `homes/${HOME}/invites/inv1`), { acceptedBy: OUTSIDER }))
  })
})

/**
 * B1 — invite role escalation.
 *
 * `create, update: if isMember(homeId)` with any fields let a plain member write
 * an owner invite and accept it (with the SAME account, since acceptInvite then
 * merged the role onto their existing row). Now: any member may invite at an
 * open role (member/guest — shared/home/roles.ts); only an owner may mint
 * owner/admin; createdBy must be the caller; and invites are never
 * client-updated.
 */
describe("invite roles: a member can't mint power they don't have", () => {
  const invite = (role: unknown, createdBy: string) => ({ token: `t-${String(role)}`, role, createdBy, acceptedBy: null })

  it("a member CANNOT create an owner invite", async () => {
    await assertFails(setDoc(doc(asMember(), `homes/${HOME}/invites/x-owner`), invite("owner", MEMBER)))
  })

  it("a member CANNOT create an admin invite (legacy label, name claims power)", async () => {
    await assertFails(setDoc(doc(asMember(), `homes/${HOME}/invites/x-admin`), invite("admin", MEMBER)))
  })

  it("a member CAN create member and guest invites", async () => {
    await assertSucceeds(setDoc(doc(asMember(), `homes/${HOME}/invites/ok-member`), invite("member", MEMBER)))
    await assertSucceeds(setDoc(doc(asMember(), `homes/${HOME}/invites/ok-guest`), invite("guest", MEMBER)))
  })

  it("an owner CAN create owner and admin invites", async () => {
    await assertSucceeds(setDoc(doc(asOwner(), `homes/${HOME}/invites/o-owner`), invite("owner", OWNER)))
    await assertSucceeds(setDoc(doc(asOwner(), `homes/${HOME}/invites/o-admin`), invite("admin", OWNER)))
  })

  it("nobody may invite at a role outside the vocabulary, or with no role", async () => {
    await assertFails(setDoc(doc(asOwner(), `homes/${HOME}/invites/o-super`), invite("superuser", OWNER)))
    await assertFails(setDoc(doc(asOwner(), `homes/${HOME}/invites/o-none`), { token: "t-none", createdBy: OWNER }))
  })

  it("an invite must carry its creator's OWN uid (no borrowing the owner's name)", async () => {
    await assertFails(setDoc(doc(asMember(), `homes/${HOME}/invites/forged`), invite("member", OWNER)))
    await assertFails(setDoc(doc(asMember(), `homes/${HOME}/invites/unsigned`), { token: "t-u", role: "member" }))
  })

  it("a non-member cannot create invites at all", async () => {
    await assertFails(setDoc(doc(asOutsider(), `homes/${HOME}/invites/intruder`), invite("member", OUTSIDER)))
  })

  it("nobody can EDIT an invite from the client — not even the owner", async () => {
    // Re-role, re-sign, or clear acceptedBy to reuse a spent invite.
    await assertFails(updateDoc(doc(asMember(), `homes/${HOME}/invites/inv1`), { role: "owner" }))
    await assertFails(updateDoc(doc(asMember(), `homes/${HOME}/invites/inv1`), { acceptedBy: null, token: "reuse" }))
    await assertFails(updateDoc(doc(asOwner(), `homes/${HOME}/invites/inv1`), { role: "guest" }))
  })
})

describe("users profile access (get-only; list closed against enumeration)", () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `users/${OWNER}`), { fullName: "Owner O.", avatarUrl: null })
      await setDoc(doc(ctx.firestore(), `users/${MEMBER}`), { fullName: "Member M.", avatarUrl: null })
    })
  })

  it("any signed-in user can GET another user's profile doc (co-member display)", async () => {
    await assertSucceeds(getDoc(doc(asOutsider(), `users/${OWNER}`)))
  })

  it("LISTING the users collection is denied for everyone (no name/avatar enumeration)", async () => {
    await assertFails(getDocs(collection(asOutsider(), "users")))
    await assertFails(getDocs(collection(asOwner(), "users")))
  })

  it("self-write allowed; writing another user's profile denied", async () => {
    await assertSucceeds(setDoc(doc(asOwner(), `users/${OWNER}`), { fullName: "New Name" }))
    await assertFails(setDoc(doc(asMember(), `users/${OWNER}`), { fullName: "Hijack" }))
  })
})

describe("AI usage quota docs (usage/{uid}/daily/{day}) — Admin-SDK-only", () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `usage/${OWNER}/daily/2026-07-21`), { count: 50 })
    })
  })

  it("a user cannot read or reset their own quota counter (no cap bypass)", async () => {
    await assertFails(getDoc(doc(asOwner(), `usage/${OWNER}/daily/2026-07-21`)))
    await assertFails(setDoc(doc(asOwner(), `usage/${OWNER}/daily/2026-07-21`), { count: 0 }))
  })

  it("other users cannot touch it either", async () => {
    await assertFails(getDoc(doc(asMember(), `usage/${OWNER}/daily/2026-07-21`)))
    await assertFails(setDoc(doc(asOutsider(), `usage/${OWNER}/daily/2026-07-21`), { count: 0 }))
  })
})

describe("AI spend caps (config/spend) — server-only", () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "config/spend"), {
        monthlyCeilingUnits: 1500,
        dailyUnitsDefault: 50,
        dailyUnitsOverrides: { [OWNER]: 1000 },
        scansPerDay: 50,
      })
    })
  })

  it("no signed-in user can read it — it names accounts in its override map", async () => {
    // The config wildcard used to allow `get` on every config doc to anyone
    // signed in. Rules OR together, so a narrower deny could not have fixed it;
    // the wildcard itself had to become an allowlist.
    await assertFails(getDoc(doc(asOwner(), "config/spend")))
    await assertFails(getDoc(doc(asMember(), "config/spend")))
    await assertFails(getDoc(doc(asOutsider(), "config/spend")))
    await assertFails(getDoc(doc(asAnon(), "config/spend")))
  })

  it("no client can write it — not even to raise its own cap or lift the kill switch", async () => {
    await assertFails(setDoc(doc(asOwner(), "config/spend"), { monthlyCeilingUnits: 999999 }))
    await assertFails(updateDoc(doc(asOwner(), "config/spend"), { [`dailyUnitsOverrides.${OWNER}`]: 999999 }))
    await assertFails(deleteDoc(doc(asOwner(), "config/spend")))
    await assertFails(setDoc(doc(asMember(), "config/spend"), { monthlyCeilingUnits: 0 }))
  })

  it("the config collection cannot be listed", async () => {
    await assertFails(getDocs(collection(asOwner(), "config")))
  })

  it("the growth flag stays readable — the allowlist keeps what the client needs", async () => {
    await assertSucceeds(getDoc(doc(asMember(), "config/growth")))
  })

  it("any other config doc is closed by default", async () => {
    await assertFails(getDoc(doc(asMember(), "config/anythingElse")))
  })
})

describe("manual-scan charge ledger (parseCharges) — server-only", () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "parseCharges/run-1"), {
        uid: OWNER, fn: "enqueueParse", units: 10, day: "2026-09-30", month: "2026-09", state: "held",
      })
    })
  })

  it("the payer can neither read nor rewrite their own charge (no self-refund)", async () => {
    await assertFails(getDoc(doc(asOwner(), "parseCharges/run-1")))
    await assertFails(updateDoc(doc(asOwner(), "parseCharges/run-1"), { units: 10000 }))
    await assertFails(setDoc(doc(asOwner(), "parseCharges/run-2"), { uid: OWNER, units: 10000, state: "held" }))
    await assertFails(deleteDoc(doc(asOwner(), "parseCharges/run-1")))
  })

  it("nobody else can either, and it cannot be listed", async () => {
    await assertFails(getDoc(doc(asMember(), "parseCharges/run-1")))
    await assertFails(getDocs(collection(asMember(), "parseCharges")))
    await assertFails(getDoc(doc(asAnon(), "parseCharges/run-1")))
  })
})

describe("the shared library (sharedParses, sharedGuides) — server-only", () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "sharedParses/k1"), { result: "{}", version: 1 })
      await setDoc(doc(ctx.firestore(), "sharedGuides/k1"), { kind: "ready", draft: "{}", version: 1, withdrawn: false })
    })
  })

  it("no client can read, list, plant or withdraw an entry", async () => {
    for (const c of ["sharedParses", "sharedGuides"]) {
      await assertFails(getDoc(doc(asOwner(), `${c}/k1`)))
      await assertFails(getDocs(collection(asMember(), c)))
      await assertFails(setDoc(doc(asOwner(), `${c}/k2`), { result: "{}", version: 1 }))
      await assertFails(updateDoc(doc(asOwner(), `${c}/k1`), { withdrawn: true }))
      await assertFails(getDoc(doc(asAnon(), `${c}/k1`)))
    }
  })
})

describe("step-by-step guides — members read, only the server writes", () => {
  const G = `homes/${HOME}/guides/tpl-1`
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      await setDoc(doc(db, G), { templateId: "tpl-1", status: "ready", title: "Descale the machine", phases: [] })
      await setDoc(doc(db, `${G}/readers/web-1`), { url: "https://www.example.com/a", title: "A", blocks: [] })
      await setDoc(doc(db, `${G}/reports/${MEMBER}_step-1`), { uid: MEMBER, stepId: "step-1" })
      await setDoc(doc(db, "config/guides"), { enabled: true, enabledHomes: [HOME] })
      await setDoc(doc(db, "config/makerSources"), { brands: {} })
    })
  })

  it("a member reads the guide and its stored web text; an outsider reads neither", async () => {
    await assertSucceeds(getDoc(doc(asMember(), G)))
    await assertSucceeds(getDoc(doc(asMember(), `${G}/readers/web-1`)))
    await assertSucceeds(getDocs(collection(asOwner(), `homes/${HOME}/guides`)))
    await assertFails(getDoc(doc(asOutsider(), G)))
    await assertFails(getDoc(doc(asOutsider(), `${G}/readers/web-1`)))
    await assertFails(getDoc(doc(asAnon(), G)))
  })

  it("no member can write a guide or its web text — a guide on screen is the one the checks passed", async () => {
    await assertFails(setDoc(doc(asOwner(), `homes/${HOME}/guides/tpl-2`), { status: "ready", phases: [] }))
    await assertFails(updateDoc(doc(asOwner(), G), { status: "ready", title: "Something else" }))
    await assertFails(deleteDoc(doc(asOwner(), G)))
    await assertFails(setDoc(doc(asMember(), `${G}/readers/web-2`), { url: "https://evil.example", blocks: [] }))
    await assertFails(updateDoc(doc(asMember(), `${G}/readers/web-1`), { title: "B" }))
  })

  it("reports are neither readable nor writable from a client — they name who reported", async () => {
    await assertFails(getDoc(doc(asMember(), `${G}/reports/${MEMBER}_step-1`)))
    await assertFails(getDocs(collection(asOwner(), `${G}/reports`)))
    await assertFails(setDoc(doc(asMember(), `${G}/reports/${MEMBER}_step-2`), { uid: MEMBER, stepId: "step-2" }))
  })

  it("the guide switches and the maker allow-list are server-only", async () => {
    await assertFails(getDoc(doc(asOwner(), "config/guides")))
    await assertFails(getDoc(doc(asOwner(), "config/makerSources")))
    await assertFails(setDoc(doc(asOwner(), "config/guides"), { enabled: true, enabledHomes: "all" }))
  })
})

describe("growth gate (invite codes)", () => {
  const NEWCOMER = "newcomer-uid"
  const asNewcomer = () => testEnv.authenticatedContext(NEWCOMER).firestore()
  const newHome = (db: ReturnType<typeof asNewcomer>, id: string) =>
    setDoc(doc(db, `homes/${id}`), { name: "Theirs", createdBy: NEWCOMER, deletedAt: null })

  const setGate = (on: boolean) =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "config/growth"), { inviteGateEnabled: on })
    })
  const admit = (uid: string) =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `admissions/${uid}`), { code: "TESTCODE" })
    })

  const deleteGate = () =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), "config/growth"))
    })

  it("FAILS CLOSED when config/growth does not exist", async () => {
    // Was "FAILS OPEN": a missing flag doc let every new account create a home,
    // and a home unlocks every paid function. Existing members are unaffected
    // either way — the gate guards only CREATING a home (last case below).
    await deleteGate()
    await assertFails(newHome(asNewcomer(), "home-nogate"))
  })

  it("…but an admitted user still gets in with config/growth missing", async () => {
    await deleteGate()
    await admit(NEWCOMER)
    await assertSucceeds(newHome(asNewcomer(), "home-nogate-admitted"))
  })

  it("treats a doc with no flag, or a flag that is not exactly false, as ON", async () => {
    for (const cfg of [{}, { inviteGateEnabled: "false" }, { inviteGateEnabled: 0 }, { inviteGateEnabled: null }]) {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), "config/growth"), cfg)
      })
      await assertFails(newHome(asNewcomer(), `home-cfg-${JSON.stringify(cfg).replace(/\W/g, "")}`))
    }
  })

  it("an ANONYMOUS-provider token cannot create a home — gate off", async () => {
    await setGate(false)
    await assertFails(
      setDoc(doc(asAnonProvider(), "homes/home-anon"), { name: "Throwaway", createdBy: "anon-uid", deletedAt: null }),
    )
  })

  it("an ANONYMOUS-provider token cannot create a home — even when admitted", async () => {
    await setGate(true)
    await admit("anon-uid")
    await assertFails(
      setDoc(doc(asAnonProvider(), "homes/home-anon-admitted"), { name: "Throwaway", createdBy: "anon-uid", deletedAt: null }),
    )
  })

  it("a non-anonymous token with the same shape of request succeeds (the control)", async () => {
    await setGate(false)
    await assertSucceeds(newHome(asNewcomer(), "home-real-user"))
  })

  it("lets anyone create a home while the gate is OFF", async () => {
    await setGate(false)
    await assertSucceeds(newHome(asNewcomer(), "home-gateoff"))
  })

  it("refuses home creation with the gate ON and no admission", async () => {
    await setGate(true)
    await assertFails(newHome(asNewcomer(), "home-blocked"))
  })

  it("allows it once the user has been admitted", async () => {
    await setGate(true)
    await admit(NEWCOMER)
    await assertSucceeds(newHome(asNewcomer(), "home-admitted"))
  })

  it("does not let one user's admission admit another", async () => {
    await setGate(true)
    await admit(OWNER)
    await assertFails(newHome(asNewcomer(), "home-someone-elses-admission"))
  })

  it("still requires createdBy to be the caller, admitted or not", async () => {
    // The gate is additive. It must not become a way around the ownership
    // anchor that tenant isolation depends on.
    await setGate(true)
    await admit(NEWCOMER)
    await assertFails(
      setDoc(doc(asNewcomer(), "homes/home-spoofed"), { name: "X", createdBy: OWNER, deletedAt: null }),
    )
  })

  it("nobody can self-admit", async () => {
    await setGate(true)
    await assertFails(setDoc(doc(asNewcomer(), `admissions/${NEWCOMER}`), { code: "MADEUP" }))
  })

  it("nobody can turn their own gate off", async () => {
    await setGate(true)
    await assertFails(setDoc(doc(asNewcomer(), "config/growth"), { inviteGateEnabled: false }))
  })

  it("invite codes are unreadable and unlistable by clients", async () => {
    // A readable code collection IS a code generator: any signed-in user could
    // list the valid codes and hand them out, and the gate is simply gone.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "inviteCodes/ABCD2345"), { uses: 0, maxUses: 5 })
    })
    await assertFails(getDoc(doc(asNewcomer(), "inviteCodes/ABCD2345")))
    await assertFails(getDocs(collection(asNewcomer(), "inviteCodes")))
    await assertFails(setDoc(doc(asNewcomer(), "inviteCodes/MINE1234"), { uses: 0, maxUses: 999 }))
  })

  it("a user can read their OWN admission but cannot enumerate admissions", async () => {
    await admit(NEWCOMER)
    await assertSucceeds(getDoc(doc(asNewcomer(), `admissions/${NEWCOMER}`)))
    await assertFails(getDoc(doc(asNewcomer(), `admissions/${OWNER}`)))
    await assertFails(getDocs(collection(asNewcomer(), "admissions")))
  })

  it("the gate never touches an EXISTING member's access to their home", async () => {
    // Turning the gate on must not lock out the people already using the app.
    await setGate(true)
    await assertSucceeds(getDoc(doc(asMember(), `homes/${HOME}`)))
    await assertSucceeds(setDoc(doc(asMember(), `homes/${HOME}/items/i-gate`), { displayName: "Kettle", deletedAt: null }))
  })
})

describe("manual hash claims (Codex finding 4): one manual per item + file", () => {
  const ITEM = "rice-cooker"
  const HASH = "a".repeat(64)
  const CLAIM = `homes/${HOME}/manualHashes/${ITEM}_${HASH}`
  const manualFields = (sourceRef: string) => ({
    itemUnitId: ITEM, title: "Rice Cooker.pdf", sourceType: "upload", sourceRef, contentHash: HASH,
    role: "primary", parsedAt: null, parse: null, draft: null, deletedAt: null,
  })
  const claimBatch = (db: Firestore, manualId: string, claim: Record<string, unknown>) =>
    writeBatch(db)
      .set(doc(db, `homes/${HOME}/manuals/${manualId}`), manualFields(`p/${manualId}.pdf`))
      .set(doc(db, CLAIM), claim)
      .commit()

  it("TWO members adding the same PDF at the same moment end with ONE manual", async () => {
    // The real thing: two clients, two transactions, one emulator. Neither has
    // seen the other's write when it starts.
    const [a, b] = await Promise.all([
      createManualUnderHashClaim(asOwner(), HOME, ITEM, HASH, manualFields("p/owner.pdf")),
      createManualUnderHashClaim(asMember(), HOME, ITEM, HASH, manualFields("p/member.pdf")),
    ])
    expect([a.kind, b.kind].sort()).toEqual(["created", "twin"])
    expect(a.manualId).toBe(b.manualId)
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const manuals = await getDocs(collection(ctx.firestore(), `homes/${HOME}/manuals`))
      expect(manuals.size).toBe(1)
      const claim = await getDoc(doc(ctx.firestore(), CLAIM))
      expect(claim.get("manualId")).toBe(a.manualId)
    })
  })

  it("a removed manual's claim is taken over by the next add of that file", async () => {
    const first = await createManualUnderHashClaim(asMember(), HOME, ITEM, HASH, manualFields("p/1.pdf"))
    await assertSucceeds(setDoc(doc(asMember(), `homes/${HOME}/manuals/${first.manualId}`), { deletedAt: serverTimestamp() }, { merge: true }))
    const second = await createManualUnderHashClaim(asMember(), HOME, ITEM, HASH, manualFields("p/2.pdf"))
    expect(second.kind).toBe("created")
    expect(second.manualId).not.toBe(first.manualId)
  })

  it("an outsider can neither read nor write a home's claims", async () => {
    await assertFails(getDoc(doc(asOutsider(), CLAIM)))
    await assertFails(claimBatch(asOutsider(), "m-out", { manualId: "m-out", itemUnitId: ITEM, contentHash: HASH, claimedAt: serverTimestamp() }))
  })

  it("the claim's id must be the item and hash it claims, with nothing extra", async () => {
    const ok = { manualId: "m1", itemUnitId: ITEM, contentHash: HASH, claimedAt: serverTimestamp() }
    await assertFails(claimBatch(asMember(), "m1", { ...ok, contentHash: "b".repeat(64) }))
    await assertFails(claimBatch(asMember(), "m1", { ...ok, extra: true }))
    await assertFails(claimBatch(asMember(), "m1", { ...ok, claimedAt: Timestamp.fromMillis(0) }))
    await assertSucceeds(claimBatch(asMember(), "m1", ok))
  })

  it("a claim must name a manual that exists once the write lands", async () => {
    await assertFails(setDoc(doc(asMember(), CLAIM), { manualId: "no-such-manual", itemUnitId: ITEM, contentHash: HASH, claimedAt: serverTimestamp() }))
  })

  it("a LIVE manual's claim is never re-pointed, and claims are never deleted", async () => {
    const held = await createManualUnderHashClaim(asMember(), HOME, ITEM, HASH, manualFields("p/1.pdf"))
    expect(held.kind).toBe("created")
    await assertFails(claimBatch(asMember(), "m2", { manualId: "m2", itemUnitId: ITEM, contentHash: HASH, claimedAt: serverTimestamp() }))
    await assertFails(deleteDoc(doc(asOwner(), CLAIM)))
    expect(manualHashClaimId(ITEM, HASH)).toBe(`${ITEM}_${HASH}`)
  })
})
