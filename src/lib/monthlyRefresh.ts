/**
 * When Home's "This month at your home" card is due (design/day-one-home.md,
 * release D). Pure, so the calendar rules are tested on their own.
 */
import { localDateString } from "../../shared/dates/calendar"

export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/**
 * Due when this month has not been answered for the home (Add or Not now) and
 * the home was created in an EARLIER month — onboarding just showed this
 * month's list. A home with no recorded creation date counts as an older one.
 *
 * Both months are on the device's calendar. `createdAt` is a UTC instant, and
 * its UTC month is the wrong one west of UTC: a home made at 6 pm Pacific on
 * 30 November is a December home in UTC, so on that evening the card took
 * Home's next-step slot from "What's in your home?" minutes after onboarding.
 *
 * "Earlier", not "different": a creation month LATER than today means the
 * device's clock is behind the server's. The home was just made, onboarding
 * just showed the device's month, and the card would repeat that list — and,
 * having no tour halt, let the first-run tour open over a brand-new Home.
 */
export function monthlyRefreshDue(args: { today: string; createdAt: string | null; answeredMonth: string | null }): boolean {
  const month = args.today.slice(0, 7)
  if (args.answeredMonth === month) return false
  const created = createdMonth(args.createdAt)
  return created === null || created < month
}

/** `YYYY-MM` of the creation instant on this device's calendar; null when unknown. */
function createdMonth(createdAt: string | null): string | null {
  if (!createdAt) return null
  const d = new Date(createdAt)
  return Number.isNaN(d.getTime()) ? null : localDateString(d).slice(0, 7)
}
