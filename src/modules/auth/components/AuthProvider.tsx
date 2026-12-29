import { createContext, useCallback, useContext, useEffect, useState } from "react"
import { clearCachedHome } from "@/lib/homeCache"
import { markBoot } from "@/lib/bootTiming"
import { ensureNativePushToken } from "@/lib/nativePush"
import { syncTimeZone } from "@/lib/timeZone"
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  updatePassword as fbUpdatePassword,
  signOut as fbSignOut,
  OAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  getAdditionalUserInfo,
  type UserCredential,
  type User as FirebaseUser,
} from "firebase/auth"
import { auth } from "@/integrations/firebase"
import { clearDraft } from "@/modules/home/services/firstMinuteDraft"
import { reportAuthFailure } from "@/modules/home/services/firstMinuteTelemetry"
import { isNativePlatform } from "@/lib/native"
import { clearPersistedSwrCache } from "@/lib/swrPersist"
import { parkDoneQueue, writeAllDonesNow } from "@/components/home/tasks/doneQueue"
import { track, identifyUser, resetAnalyticsIdentity } from "@/lib/analytics"
import type { AuthUser } from "@/modules/auth/types/auth"
import { withChunkRetry } from "@/lib/chunkRetry"

type AuthState = {
  user: AuthUser | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>
  signOut: () => Promise<void>
  signUp: (email: string, password: string, name?: string) => Promise<{ error: Error | null }>
  signInWithApple: () => Promise<{ error: Error | null }>
  resetPassword: (email: string) => Promise<{ error: Error | null }>
  updatePassword: (password: string) => Promise<{ error: Error | null }>
}

const AuthContext = createContext<AuthState | null>(null)

/** An Apple sign-in via redirect (the native shell — WKWebView blocks popups) reports
 *  failures only on the return page load. Stash the message so SignInForm can show it. */
export const APPLE_REDIRECT_ERROR_KEY = "homehub:appleRedirectError"
/** Fired once the stashed message is there: the return load usually renders
 *  the screen BEFORE getRedirectResult settles, so a read on mount misses it. */
export const APPLE_REDIRECT_ERROR_EVENT = "homehub:appleRedirectError"

/** Firebase user → the app's minimal AuthUser (id = uid). */
function toAuthUser(u: FirebaseUser | null): AuthUser | null {
  if (!u) return null
  return { id: u.uid, email: u.email, user_metadata: { full_name: u.displayName } }
}

/** Normalize a thrown Firebase auth error into a plain Error with a readable message. */
function toError(err: unknown): Error {
  if (err instanceof Error) return err
  return new Error(typeof err === "string" ? err : "Authentication failed")
}

/** Funnel: fire sign_up only for a NEW account (email-link/Apple also sign in
 *  returning users through the same credential calls). */
function trackSignUpIfNew(cred: UserCredential, method: string): void {
  if (getAdditionalUserInfo(cred)?.isNewUser) track("sign_up", { method })
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    /* Magic-link arrival handling removed 2026-08-28. Email-link sign-in was
       never switched on for this Firebase project — it is a checkbox inside the
       Email/Password provider, not a provider of its own, and it was off. So
       the button offering it failed with auth/operation-not-allowed for every
       user who pressed it, including the owner. She chose to remove the path
       rather than enable it; with nothing able to send a link, nothing needs to
       complete one. */

    // Complete a pending Apple sign-in that used the redirect flow (native shell).
    // The happy path lands via onAuthStateChanged below; getRedirectResult here
    // surfaces errors across the full-page round-trip + the new-account signal.
    void getRedirectResult(auth)
      .then((cred) => {
        if (cred) trackSignUpIfNew(cred, "apple")
      })
      .catch((err) => {
        reportAuthFailure("apple", toError(err), "sign-in")
        window.sessionStorage.setItem(APPLE_REDIRECT_ERROR_KEY, toError(err).message)
        window.dispatchEvent(new Event(APPLE_REDIRECT_ERROR_EVENT))
      })

    let lastUid: string | null = null
    const unsub = onAuthStateChanged(
      auth,
      (u) => {
        // Tie analytics to the uid; reset only on a real sign-out (not the initial
        // signed-out emission, which would churn the anonymous id every cold load).
        if (u) identifyUser(u.uid)
        else if (lastUid) resetAnalyticsIdentity()
        lastUid = u?.uid ?? null
        markBoot("auth")
        setUser(toAuthUser(u))
        setLoading(false)
        // Recover a missing APNs registration. "Permission granted" was being
        // treated as "set up", so a device whose token had been dropped never
        // re-registered and stayed silently unreachable. No-op on web, no-op
        // when a token already exists, and never prompts.
        if (u) void ensureNativePushToken(u.uid)
        // Reminders run on the person's own clock (src/lib/timeZone.ts).
        if (u) void syncTimeZone(u.uid)
      },
      // Without this third argument the observer's error path is unhandled, so
      // setLoading(false) never runs and EVERY authenticated screen sits on
      // "Loading..." forever with no way out — the app-wide version of the
      // missing .catch on the item page. Auth can fail to resolve for dull
      // reasons: blocked IndexedDB persistence, a private-mode browser, a flaky
      // first request in the iOS WebView.
      //
      // Treat "we could not determine who you are" as signed out rather than as
      // limbo: AuthGate then sends them to sign-in, which is somewhere they can
      // act, instead of a spinner they can only force-quit.
      () => {
        markBoot("auth")
        setUser(null)
        setLoading(false)
      },
    )
    return () => unsub()
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      await signInWithEmailAndPassword(auth, email, password)
      return { error: null }
    } catch (err) {
      return { error: toError(err) }
    }
  }, [])

  const signOut = useCallback(async () => {
    // Drop the persisted Home / Items / Tasks snapshots so the next account on
    // this device never briefly sees the previous user's home.
    clearPersistedSwrCache()
    clearCachedHome()
    // An unsaved first-minute list is this person's; the next account on this
    // device must never inherit it (design/account-after-list.md).
    clearDraft()
    // A Done tapped just before signing out said "Done": write it while this
    // account is still signed in (bounded — sign-out never hangs). One that
    // could not be sent (offline) is NOT dropped: it stays on this device,
    // keyed by this account, and is sent at this account's next sign-in. The
    // next account never sees "Couldn't mark X done" for it, or writes it as
    // itself (Codex review D6; doneQueue.ts).
    await writeAllDonesNow()
    parkDoneQueue()
    await fbSignOut(auth)
  }, [])

  const signUp = useCallback(async (email: string, password: string, name?: string) => {
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password)
      track("sign_up", { method: "password" })
      if (name?.trim()) await updateProfile(cred.user, { displayName: name.trim() })
      // Re-emit so the freshly-set displayName reaches consumers.
      setUser(toAuthUser(cred.user))
      return { error: null }
    } catch (err) {
      return { error: toError(err) }
    }
  }, [])

  const signInWithApple = useCallback(async () => {
    const provider = new OAuthProvider("apple.com")
    provider.addScope("email")
    provider.addScope("name")
    try {
      // Native iOS/Android: use the OS-native Apple sheet (no Safari bounce), then
      // exchange the identity token for a Firebase session. If the native plugin
      // isn't in this build yet (pre-rebuild), fall back to the web redirect so
      // sign-in still works.
      if (isNativePlatform()) {
        try {
          const { signInWithAppleNative, AppleNativeUnavailable, AppleNativeCancelled } =
            await withChunkRetry(() => import("@/lib/nativeAppleAuth"), "native Apple sign-in")
          try {
            await signInWithAppleNative()
            return { error: null }
          } catch (nativeErr) {
            if (nativeErr instanceof AppleNativeCancelled) return { error: new Error(nativeErr.message) }
            if (!(nativeErr instanceof AppleNativeUnavailable)) throw nativeErr
            // plugin not synced into this build yet → graceful fallback below
          }
        } catch (importErr) {
          // A stale chunk after a deploy reloads once inside withChunkRetry and
          // never reaches here; anything else (module/plugin unavailable) falls
          // through to the web redirect.
          void importErr
        }
        await signInWithRedirect(auth, provider)
        return { error: null } // completes on the return load via getRedirectResult
      }
      try {
        const cred = await signInWithPopup(auth, provider)
        trackSignUpIfNew(cred, "apple")
        return { error: null }
      } catch (err) {
        const code = (err as { code?: string })?.code
        if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
          await signInWithRedirect(auth, provider)
          return { error: null }
        }
        throw err
      }
    } catch (err) {
      return { error: toError(err) }
    }
  }, [])

  const resetPassword = useCallback(async (email: string) => {
    try {
      await sendPasswordResetEmail(auth, email, { url: `${window.location.origin}/reset-password` })
      return { error: null }
    } catch (err) {
      return { error: toError(err) }
    }
  }, [])

  const updatePassword = useCallback(async (password: string) => {
    try {
      if (!auth.currentUser) throw new Error("Not signed in.")
      await fbUpdatePassword(auth.currentUser, password)
      return { error: null }
    } catch (err) {
      const e = toError(err)
      // Firebase requires a recent login to change credentials. Surface a clear,
      // actionable message; the reauth prompt is a UI concern for the caller.
      if ((err as { code?: string })?.code === "auth/requires-recent-login") {
        return { error: new Error("Please sign in again, then retry changing your password.") }
      }
      return { error: e }
    }
  }, [])

  const value: AuthState = { user, loading, signIn, signOut, signUp, signInWithApple, resetPassword, updatePassword }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used within AuthProvider")
  return ctx
}
