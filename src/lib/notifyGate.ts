/**
 * Should we ask for notification permission, and is it worth asking yet?
 *
 * Round 18. The permission ask lived on Home as a soft nudge card
 * (PushOptInNudge, removed 2026-12-22 after Sonia's test), which is a fine acquisition surface and a poor teaching
 * one: it appears when someone happens to look at Home, describing a benefit in
 * the abstract. iOS shows its permission dialog EXACTLY ONCE per install — a
 * "no" there is permanent until the user finds it in Settings — so an abstract
 * ask spends the only chance the app gets.
 *
 * The moment it is not abstract is the moment someone saves tasks that want to
 * reach them. Then it can be asked with the specific tasks named, which is the
 * difference between a considered yes and a reflexive dismissal.
 *
 * This module is only the DECISION. It deliberately does no asking and no
 * subscribing: those already exist, on both the web and native paths, and
 * duplicating them is how two code paths drift apart.
 */
import type { PreviewTask } from "@/modules/knowledge/types/previewTypes"
import { notifiesPhone } from "../../shared/tasks/reviewBuckets"
import { settingsPane } from "@/lib/settingsPaths"

/**
 * Where "Turn on in Settings" goes: the app's own Notifications page.
 * There is no native hook in the app that opens the phone's Settings page for
 * Homehub, so this is the one door the app has — and that page says where
 * the switch is (notificationsRefusedHelp).
 */
export const NOTIFICATION_SETTINGS_PATH = settingsPane("notifications")

/**
 * What Settings' Notifications section says when this device has refused
 * notifications (owner, #228 review). The fix is outside the app, so the
 * sentence names where it is. The native shell is the iPhone app; the web
 * gets the browser's equivalent rather than a phone's menu it does not have.
 * A native deep link into the phone's Settings is a separate follow-up.
 *
 * `platform` is Capacitor's: "ios" | "android" | "web".
 */
export function notificationsRefusedHelp(platform: string): string {
  return platform === "web"
    ? "Notifications are off for Homehub in this browser. Turn them on in the browser’s site settings."
    : "Notifications are off for Homehub on this phone. Open iPhone Settings → Homehub → Notifications."
}

/** Tasks in this save that are set to notify. The ones worth naming in the ask.
 *  Everything a manual yields is item-scoped, so its cleaning never notifies
 *  (the push sweep skips what the agenda skips) — whatever its switch says. */
export function tasksWantingNotification(tasks: PreviewTask[]): PreviewTask[] {
  return tasks.filter((t) =>
    notifiesPhone({
      care_type: t.care_type,
      priority_tier: t.priority_tier,
      schedule_type: t.schedule_type,
      // Left unset on purpose. `keep_as_task` is the user's override, and a
      // PreviewTask does not carry one — the review maps its own row kind at the
      // save boundary. Absent means the strict rule applies, which is the same
      // default `reviewBucketFor` uses.
      risk_level: t.risk_level,
      remind_enabled: (t as { remind_enabled?: boolean | null }).remind_enabled ?? null,
    }, "item_unit"),
  )
}

/**
 * Ask only when all three are true:
 *
 *  - something in this save actually wants to notify. Her Sharp saves eleven
 *    tasks and none of them do; a permission prompt there is a prompt about
 *    nothing.
 *  - the platform can deliver one at all.
 *  - we have not already been answered. `"denied"` is deliberately NOT a reason
 *    to ask again — the OS will not re-prompt, so a sheet promising to turn
 *    notifications on would be a button that cannot work.
 */
export function shouldAskForNotifications(args: {
  wanting: number
  supported: boolean
  permission: NotificationPermission | "unsupported"
  alreadySubscribed: boolean
}): boolean {
  const { wanting, supported, permission, alreadySubscribed } = args
  if (wanting < 1) return false
  if (!supported) return false
  if (alreadySubscribed) return false
  return permission === "default"
}

/**
 * What the screen must say when permission was refused: the tasks still saved
 * and still come back in Tasks — only the buzz is missing. Drawing a bell we
 * cannot ring would be the same class of lie as the copy this round removed.
 */
export function notificationsBlocked(args: {
  permission: NotificationPermission | "unsupported"
  alreadySubscribed: boolean
}): boolean {
  return !args.alreadySubscribed && (args.permission === "denied" || args.permission === "unsupported")
}

/**
 * Everything turning notifications on sends, by default (audit 2026-10-15).
 * The Home nudge once promised pings "only when an Essential task is due"
 * while the same switch also turned on the Sunday digest and the buy-ahead
 * pushes (DEFAULT_NOTIFICATION_PREFS in shared/notifications/preferences.ts;
 * the three lanes in firebase/functions/src/push/lanes.ts). Every place that
 * asks for permission names all three, from here.
 */
export const WHAT_NOTIFICATIONS_SEND = [
  // The morning lane sends deadlines of any tier and every task whose bell is
  // on, not only Essentials (composeMorning in push/lanes.ts).
  "Reminders for Essential tasks, deadlines and any task you turn on",
  "A Sunday summary of your week",
  "A heads-up when a part should be bought ahead",
] as const

/** The same three as one sentence, for Settings' Enable line. */
export const WHAT_NOTIFICATIONS_SEND_SENTENCE =
  "Get reminders for Essential tasks, deadlines and any task you turn on, a Sunday summary of your week, and a heads-up when a part should be bought ahead."

/** Settings' line once notifications are on. The switches below can turn
 *  each kind off, so it says what is on by default. */
export const WHAT_NOTIFICATIONS_SEND_ON =
  "On by default: reminders for Essential tasks, deadlines and any task you turn on, a Sunday summary, and buy-ahead heads-ups."

/**
 * The reminder ask after a Mark done (design/day-one-home.md, release C).
 * Asked once per device, at the moment the value is concrete: an Essential
 * task was just done, and its next one will come due. Never when the answer
 * is already known — on, refused (iOS will not prompt again), turned off on
 * this phone in Settings, or this ask or Home's nudge was declined here.
 */
export function shouldAskAfterDone(args: {
  essential: boolean
  /** "prompt" = never asked; the web's "default" means the same. */
  permission: "granted" | "denied" | "prompt" | "unsupported"
  alreadyOn: boolean
  turnedOffHere: boolean
  declinedHere: boolean
}): boolean {
  if (!args.essential) return false
  if (args.alreadyOn || args.turnedOffHere || args.declinedHere) return false
  return args.permission === "prompt"
}

/** The morning push for one task, word for word (composeMorning in
 *  firebase/functions/src/push/lanes.ts) — the reminder ask previews exactly
 *  what would arrive. */
export function sampleReminder(t: { title: string; itemName: string | null }): { title: string; body: string } {
  return { title: t.title, body: ["Due today", t.itemName].filter(Boolean).join(" · ") }
}
