import { getDb } from './database';

export const SKILL_LEVELS = ['Beginner', 'Intermediate', 'Advanced'] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];

export const DIETARY_OPTIONS = ['Vegetarian', 'Vegan', 'Gluten-free', 'Dairy-free', 'Nut-free'];

export interface UserPreferences {
  displayName: string;
  skillLevel: SkillLevel;
  dietary: string[];
  cookReminders: boolean;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  displayName: '',
  skillLevel: 'Beginner',
  dietary: [],
  cookReminders: true,
};

interface PreferencesRow {
  display_name: string;
  skill_level: string;
  dietary: string;
  cook_reminders: number;
  dirty: number;
}

export function normalizeSkillLevel(value: string): SkillLevel {
  return (SKILL_LEVELS as readonly string[]).includes(value) ? (value as SkillLevel) : 'Beginner';
}

function parseDietary(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((d) => typeof d === 'string') : [];
  } catch {
    return [];
  }
}

export function samePreferences(a: UserPreferences, b: UserPreferences): boolean {
  return (
    a.displayName === b.displayName &&
    a.skillLevel === b.skillLevel &&
    a.cookReminders === b.cookReminders &&
    [...a.dietary].sort().join('|') === [...b.dietary].sort().join('|')
  );
}

/** `dirty` = saved on this device but not yet pushed to the server. */
export async function getPreferences(): Promise<UserPreferences & { dirty: boolean }> {
  const db = await getDb();
  const row = await db.getFirstAsync<PreferencesRow>(
    'SELECT display_name, skill_level, dietary, cook_reminders, dirty FROM user_preferences WHERE id = 1',
  );
  if (!row) return { ...DEFAULT_PREFERENCES, dirty: false };
  return {
    displayName: row.display_name,
    skillLevel: normalizeSkillLevel(row.skill_level),
    dietary: parseDietary(row.dietary),
    cookReminders: row.cook_reminders === 1,
    dirty: row.dirty === 1,
  };
}

async function writePreferences(prefs: UserPreferences, dirty: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO user_preferences (id, display_name, skill_level, dietary, cook_reminders, dirty)
     VALUES (1, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       display_name = excluded.display_name,
       skill_level = excluded.skill_level,
       dietary = excluded.dietary,
       cook_reminders = excluded.cook_reminders,
       dirty = excluded.dirty`,
    [
      prefs.displayName,
      prefs.skillLevel,
      JSON.stringify(prefs.dietary),
      prefs.cookReminders ? 1 : 0,
      dirty ? 1 : 0,
    ],
  );
}

/** A local edit: marks the row dirty so it gets pushed on the next sync. */
export const savePreferences = (prefs: UserPreferences) => writePreferences(prefs, true);

/** Server data written locally: clean, nothing to push. */
export const replacePreferencesFromRemote = (prefs: UserPreferences) =>
  writePreferences(prefs, false);

export async function markPreferencesSynced(): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE user_preferences SET dirty = 0 WHERE id = 1');
}

export async function clearPreferences(): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM user_preferences');
}
