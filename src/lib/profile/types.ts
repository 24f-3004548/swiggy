/**
 * Student profile shared contract. Worker B owns these definitions.
 *
 * Profile identity is separate from operational roles: nothing here can grant
 * an admin, moderator, vendor or staff role. Account mode only; the browser
 * demo keeps its own local copy and never writes to an account.
 *
 * Routes:
 *   GET   /api/profile                  → StudentProfile
 *   PATCH /api/profile  ProfilePatch    → StudentProfile (partial update)
 *         409 stale_version → { error, current: StudentProfile } so the UI can merge and retry
 *   PUT   /api/preferences also accepts optional `language` and `theme` (same stored values).
 * Social discovery settings stay at /api/social/settings.
 */
import type { DietaryPreference } from "@/lib/demo/preferences";

export type PreferredLanguage = "en" | "hi" | "hinglish";
export type ThemePreference = "light" | "dark" | "system";

export const LANGUAGES: readonly PreferredLanguage[] = ["en", "hi", "hinglish"];
export const THEMES: readonly ThemePreference[] = ["light", "dark", "system"];

/** "avatar-0" … "avatar-11", matching the frontend character list. */
export const AVATAR_COUNT = 12;
export const avatarId = (index: number) => `avatar-${index}`;

export type NotificationPreferences = {
  reservationUpdates: boolean;
  orderUpdates: boolean;
  routineReminders: boolean;
};

export type StudentProfile = {
  /** Set only by the student. Never derived from email or sign-up metadata. */
  displayName: string | null;
  avatarId: string | null;
  institutionId: string | null;
  campusId: string | null;
  hubId: string | null;
  dietary: DietaryPreference | null;
  budgetPaise: number | null;
  language: PreferredLanguage;
  theme: ThemePreference;
  notifications: NotificationPreferences;
  /** 0 before the first save. */
  version: number;
  updatedAt: string | null;
};

export type ProfilePatch = Partial<
  Pick<StudentProfile, "displayName" | "avatarId" | "campusId" | "hubId" | "dietary" | "budgetPaise" | "language" | "theme">
> & {
  notifications?: Partial<NotificationPreferences>;
  version: number;
  requestId: string;
};

export type ProfileConflict = { error: { code: "stale_version"; message: string }; current: StudentProfile };

export const DISPLAY_NAME_MAX = 40;
