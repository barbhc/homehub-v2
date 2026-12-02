# Homehub v2 — project notes for Claude

Firebase-native parallel rebuild of Homehub (v1: `barbhc/homehub`, React 19 + Vite 7 + Supabase —
kept running untouched until the Phase 7 switch). **The plan is law:** read
`docs/homehub-v2-implementation-plan.md` (phases, gates, invariants) with
`docs/homehub-v2-rebuild-plan.md` as background. Track progress in `MIGRATION_STATUS.md`.

## Stack
React 19 + Vite 7 + Tailwind 4 (UI tree ported from v1 — **recreate zero screens**) ·
Firebase: Auth, Firestore, Storage, Functions 2nd gen (Node 22), Cloud Tasks, Cloud Scheduler ·
Hosting: Firebase Hosting (default per plan; owner may revisit before cutover).

## Commands
```bash
npm run dev          # plain vite — Firebase config from VITE_FIREBASE_* in .env, else the demo config; NOT the emulators
npm run emu          # Firebase Emulator Suite (demo-homehub — no real project needed)
npm run dev:emu      # vite with VITE_USE_EMULATORS=true (run `npm run emu` first)
npm run seed:emu     # deterministic emulator seed: the e2e user and its E2E Test Home (items, tasks, manuals)
npm run build        # tsc -b && vite build  ← the gate; never just tsc --noEmit
npm run lint         # eslint, the WHOLE app (CI runs this; 0 errors) — eslint.config.js ignores only generated output
npm test             # vitest — src/, shared/, the eval scorer, scripts' pure halves (vitest.config.ts)
npx playwright test e2e/smoke/boot.spec.ts --project=smoke   # boot smoke (CI's first browser check)
npm run test:e2e:journey:emu   # walk the 5 core journeys with step screenshots
                               # (docs/user-journeys.md; /journey-smoke reviews the gallery)
```

## Layout
- `src/integrations/firebase/` — app/auth/firestore/storage/functions (+ emulator hookup)
- `src/integrations/types.ts` — **hand-curated** types, same exported names as v1. Never generate.
- `shared/parse/` — parsePrompt.ts + parseCore.ts, ported VERBATIM from v1
  `supabase/functions/_shared/`. Any drift from v1 is a review-blocker until v1 is archived.
- `firebase/functions/` — Functions workspace: the parse worker, the AI callables, push, the schedulers
- `firestore.rules` / `storage.rules` — membership rules (home members read and write their home's
  subtree; roles gate member management); `npm run test:rules:emu` pins them

## Product principles (apply to everything, not just tasks)

1. **Relevant, Useful, Timely** — every item surfaced anywhere must pass all three.
   Comprehensiveness is not a goal; noise the user learns to ignore is the failure.
2. **Suggest, never assume** — Homehub proposes, the homeowner decides. Personalize
   hard (home type, climate, owner/renter, what they own) but never conclude that the
   user *should* do something. Four tests: every default is **visible and reversible**;
   nothing is scheduled/notified without agreement to that class of thing; **never
   assert what we haven't verified** (silence beats a confident wrong answer, especially
   on safety); and "this isn't right" is **always one tap away**, carrying the
   corrections the user already made.

## Non-negotiables (full list + rationale in the implementation plan)
1. One matcher: `titleSimilarity`/`TITLE_MATCH_THRESHOLD` imported from `shared/parse/parseCore`.
2. Extraction = the `EXTRACTION_TOOL` call built by `buildExtractionRequest(model)` — always.
   `tool_choice` is FORCED on every model that accepts it (Haiku, and the retired Sonnet 5 default,
   with `samplingParamsFor(model)`). Models that 400 on forced tool use (`rejectsForcedToolChoice`;
   in production BOTH parse models since 2026-12: Sonnet 5.5, the default, and Opus 5.5, the
   gas/safety escalation) send the same tool with `tool_choice: "auto"` + a steering system line,
   and a reply without the tool call throws `NoToolCallError`. Either way the result must be the tool call's `input`, and it
   must pass the `chunks`/`tasks` array guard (`readExtraction`, called by `runParse`) before it
   is normalized; a reply that fails it throws `MalformedExtractionError`. An unusable reply of
   either kind gets ONE in-process retry (`MAX_EXTRACTION_CALLS`, in `parse/anthropic.ts`) —
   never a text-JSON fallback, and never a lenient parse of a string the model garbled. The tool
   schema stays permissive: `strict: true` (Sonnet 5, 2026-11-17) and structured outputs (Opus,
   2026-09-23) both answer "compiled grammar is too large" for the full extraction shape.
3. `planTaskReconciliation` stays pure; never delete completion-bearing tasks.
4. Never commit breadcrumb/`_error` drafts.
5. Prompt changes go through `scripts/parse-eval/run.ts` (unpiped) vs goldens BEFORE deploy.
6. Calm tiers — never alarmist red (Essential clay `#C2410C` / Recommended teal / Optional slate).
7. **Never test against a real Firebase project — the emulators exist for a reason.**
8. `isAllowedUrl`-style SSRF guard on any server-side fetch of user URLs.

## Design
- **Tokens:** `src/index.css` (the `@theme` block and the `--hh-*` / `--t-*` variables) is the only
  source of colours, fonts, sizes and radii. Docs and mockups point here and never copy values; a
  doc that lists values (`design/README.md`) is updated in the same PR. `src/test/themeContrast.test.ts`
  pins the text pairs.
- **Rules:** the design-rules skill (contrast 4.5:1 in both themes, 12px floor, 44pt targets, one
  icon set, no literal white surfaces). The project's own rules win where stricter (calm tiers,
  non-negotiable 6).
- **Check:** `npm run check:design` (`python3 scripts/design/check_design.py --root . --baseline
  .design-rules-baseline.json`) must pass; CI runs it right after lint. It fails only when a rule's
  count rises; when a PR pays debt down, lower the baseline in that PR (`--write-baseline`).
  Suppress a measured exception with `design-rules: allow <rule> (<reason>)` on the line or the line
  above. The skill's PostToolUse hook is not wired here: it lives in `.claude/settings.json`, and
  this repo gitignores `.claude/`.

## Claiming something is done

Seven rules, each written after a specific failure in this repo. They exist
because the same mechanism produces all of them: **evidence generated by the
same act as the change can only confirm the edit happened — never that the
requirement is met.**

1. **Write "done" claims from the diff, not from the design.** PR #167's body
   was a paraphrase of the approved mockup, so it said the first screen was two
   fields and nothing else. Two strings had changed; the disclosure, the stepper
   and the Back button were all still there. If a sentence cannot be pointed at
   a hunk of `git diff`, it does not go in the PR body or the chat summary.

2. **"Built to spec" requires the built artifact beside the spec.** A screenshot
   next to the mockup, before the claim. The offending screen was in a 29-shot
   gallery I had reviewed and passed — because the caption I wrote told me what
   to see. Review notes must quote the REQUIREMENT, never a summary of the
   change; reviewing against your own summary is self-confirming.

3. **Every "no X" requirement gets an explicit absence test**, and it must
   distinguish *not in the DOM* from *not visible*. `toHaveCount(0)` passed for
   a drop zone that was `display:none`, and failed for a disclosure that was
   merely `inert` — both times the assertion answered a different question than
   the one being claimed. Prefer `toBeHidden()` for "not shown" and
   `toHaveCount(0)` for "not rendered", and say which one the requirement means.

4. **Before deleting anything, find where its contents live.** Removing the
   add-flow's "Add more details" disclosure would have made `CategoryFields`
   (fuel type, filter type, installation date, service provider) unenterable
   anywhere in the app, and removed the ONLY editor an item's name has ever had.
   Both were caught by asking this question first; neither was in the design.

5. **Run every suite CI runs, not just the one you touched.** A copy rename was
   verified in the unit contract and the journey walk, and broke `e2e/emu` —
   twice, months apart, with a comment in the file describing the first time. CI
   runs `emu`, `a11y`, `device` and `journey` in one job; run all four locally
   before pushing:
   ```bash
   for c in emu a11y device journey; do npm run emu:clear && npm run seed:emu && \
     PW_WEB_PORT=5283 npx playwright test --config playwright.$c.config.ts || break; done
   ```

6. **When a prop controls behaviour the design depends on, make the SAFE value
   the default and grep every call site.** `TaskReviewSheet` takes
   `focus="maintenance"` for the consolidated review the owner approved. It has
   three callers; one passed it. The other two silently fell back to
   `focus="all"` and opened the pre-round-10 full review, so the approved design
   reached one door out of three — and the PR that added it was *truthful* about
   what it changed, which is why rule 1 does not catch this one. A default that
   fails safe would have. `grep -rn "<ComponentName" src` before claiming a
   behavioural change is in place.

7. **Design changes get MOCKED first, and the code is QA'd against the mock.**
   Not a description of the change — the screens. Each mockup carries the list
   of things that must be true of it, and that list becomes the assertions. A
   mockup nobody checked the build against is just a nicer version of claiming
   it is done.

## The add-item flow has a canonical spec

**`docs/add-item-flow.md` is the agreement.** It exists because this one flow has
been redesigned seven times and produced six separate reports of reaching a
screen a later redesign was supposed to replace — each fix landing on the screen
that was reported while the next report came from a door nobody had listed.

Two rules, both from the owner (2026-08-26):

1. **Check any add-item change against it before claiming the change is right.**
   It is part of the eval, alongside the suites. Every rule in it cites the
   report that established it, so "does this undo something she asked for?" is a
   question with an answer.
2. **Amend it in the SAME PR** when a redesign or fix changes what the flow is,
   and say in the PR body when a change supersedes an existing rule. A rule
   silently disappearing is the failure the file exists to prevent.

It covers `SmartAddItem`, `components/smart-add/`, `item-detail/ManualSection`,
`components/manuals/`, `RefinedItemDetail`, `wizardSession`, and the parse
worker — the same surface `retiredDesigns.test.ts` guards.

## Merging and deploying — standing authorization

**Owner, 2026-08-25: "please merge and deploy without me asking going forward."**
So: when a PR's CI is green, merge it and deploy hosting without stopping to
confirm. Report what landed and what the live bundle proves, not a request for
permission.

The rest of the workflow is unchanged — work still goes through a feature branch
and a PR, never a direct push to `main`, and every suite CI runs is still run
locally first (rule 5). What this removes is the per-instance "shall I?", not
any of the gates.

**Two things this does NOT cover, and neither is implied by it:**

- **Functions deploys still need explicit per-deploy approval.** They carry cost
  and blast radius the hosting bundle does not, and that rule predates this one.
- **Anything destructive** — deleting App Store Connect feedback, dropping data,
  force-pushing, rewriting history. Those stay owner-run.

**Deploy reality:** merging ships NOTHING. `ci.yml` is the only workflow — there
is no deploy job. Hosting is a manual
`npx firebase-tools deploy --only hosting --project homehub-2068d`, and the iOS
shell loads the live site, so that push is what reaches testers. The same command
also publishes the landing site, https://homehubapp.web.app (hosting target
`landing`, built from `public/beta.html` by `npm run build:landing`), so an edit
to `/beta` reaches both links in one deploy; `--only hosting:app` or
`--only hosting:landing` deploys one. Always verify
by fetching the production bundle and grepping it, never by the deploy's exit
code. The shell's build number never changes, so it is not evidence of anything.

**The deploy builds and checks itself (HH-162).** `firebase.json`'s hosting
`predeploy` runs `npm run build:hosting`: it refuses to build when the settings
Vite will inline don't name the target project (no production `.env` in this
checkout), builds, then refuses to upload a `dist/` that lacks that project's
config or carries the app's built-in test settings (`demo-api-key`). Without a
`.env`, `src/integrations/firebase/app.ts` silently falls back to those test
settings — that is how five deploys on 2026-09-30 broke every sign-in for 14.5
hours while the served-vs-built byte check stayed green. Never bypass the hook;
a deploy it stops is a deploy that would have locked testers out.

## Gotchas
- Playwright is pinned to v1's version (baseline comparability). Visual baselines are
  CI-runner-baked; re-bake via workflow, never commit local-platform pixels.
- CI runs the boot smoke, then all four emulator suites — `emu`, `a11y`, `device`, `journey`
  (`npm run test:e2e:all:emu`, reseeding between them) — plus the rules and worker suites.
- CI lints the whole app (`npm run lint`), so any new error fails the PR. An
  `// eslint-disable-next-line <rule> -- <reason>` must say why that line is the exception. To
  reset state when a prop changes, use `useDepsChanged` (`src/hooks/useDepsChanged.ts`) during
  render rather than `setState` in an effect (react-hooks/set-state-in-effect).
- Capacitor deps remain temporarily (3 `src/lib/native*` importers) — replaced by FCM in Phase 4.
- `.firebaserc`'s default is the owner's project, `homehub-2068d` (Blaze). A functions deploy
  still needs her approval every time (above).
