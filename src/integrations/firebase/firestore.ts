import {
  getFirestore,
  initializeFirestore,
  connectFirestoreEmulator,
  collection,
  doc,
  type CollectionReference,
  type DocumentReference,
  type DocumentData,
} from "firebase/firestore"
import { firebaseApp, USE_EMULATORS, EMULATOR_PORTS } from "./app"
import { isWebKit } from "./webkit"

/**
 * WebKit reads Firestore over long polling; everything else keeps the default.
 *
 * Since 26.4 WebKit can hold back the end of a streamed reply until the server
 * sends more, up to 30 seconds later (firebase-js-sdk#9789). A read that had
 * been answered then sat on "Loading…": 34 of 180 page loads in WebKit against
 * the emulators, and 0 of 210 with this setting (2026-12-23). Long polling
 * ends each reply, so there is nothing to hold back. Remove it once that issue
 * is fixed on the iOS versions people have.
 */
export const db = typeof navigator !== "undefined" && isWebKit(navigator.userAgent)
  ? initializeFirestore(firebaseApp, { experimentalForceLongPolling: true })
  : getFirestore(firebaseApp)

if (USE_EMULATORS) {
  connectFirestoreEmulator(db, "127.0.0.1", EMULATOR_PORTS.firestore)
}

/**
 * Typed ref helpers. Path shapes follow docs/firestore-model.md (Phase 2 is the
 * authority for collection layout); the generic parameter is one of the curated
 * types from "@/integrations/types" so call sites keep v1's type names.
 *
 * NOTE: these are thin casts, not converters — Timestamp↔string conversion is
 * handled in the service layer during the Phase 5 swap, where each service
 * decides its date representation (v1 services traffic in ISO strings).
 */
export function collRef<T = DocumentData>(path: string, ...segments: string[]): CollectionReference<T> {
  return collection(db, path, ...segments) as CollectionReference<T>
}

export function docRef<T = DocumentData>(path: string, ...segments: string[]): DocumentReference<T> {
  return doc(db, path, ...segments) as DocumentReference<T>
}
