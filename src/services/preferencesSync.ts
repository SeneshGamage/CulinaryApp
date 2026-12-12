import { supabase } from './supabase';
import { getCachedUser } from './auth';
import {
  getPreferences,
  markPreferencesSynced,
  normalizeSkillLevel,
  replacePreferencesFromRemote,
  samePreferences,
} from '../db/preferencesRepository';

let syncing = false;

export type SyncResult = 'pushed' | 'pulled' | 'skipped' | 'failed';

/**
 * Offline-first sync. Unsynced local edits are pushed. Otherwise the server's copy is pulled in.
 * Local edits are never overwritten by the server.
 */
export async function syncPreferences(): Promise<SyncResult> {
  if (syncing) return 'skipped';
  syncing = true;
  try {
    const user = await getCachedUser();
    if (!user) return 'skipped';

    const { dirty, ...local } = await getPreferences();

    if (dirty) {
      const { error } = await supabase.from('profiles').upsert({
        id: user.id,
        display_name: local.displayName,
        skill_level: local.skillLevel,
        dietary: local.dietary,
        cook_reminders: local.cookReminders,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;

      // Only mark clean if nothing changed while the request was in flight.
      const { dirty: _stillDirty, ...after } = await getPreferences();
      if (samePreferences(local, after)) await markPreferencesSynced();
      return 'pushed';
    }

    const { data, error } = await supabase
      .from('profiles')
      .select('display_name, skill_level, dietary, cook_reminders')
      .eq('id', user.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return 'skipped';

    // Re-check: an edit may have landed while we were fetching.
    if ((await getPreferences()).dirty) return 'skipped';

    await replacePreferencesFromRemote({
      displayName: data.display_name ?? '',
      skillLevel: normalizeSkillLevel(data.skill_level ?? ''),
      dietary: Array.isArray(data.dietary) ? data.dietary : [],
      cookReminders: data.cook_reminders ?? true,
    });
    return 'pulled';
  } catch (e) {
    console.warn('Preferences sync failed:', e);
    return 'failed';
  } finally {
    syncing = false;
  }
}
