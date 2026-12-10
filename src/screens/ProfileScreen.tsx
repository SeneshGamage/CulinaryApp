import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  TextInput,
  Switch,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import PrimaryButton from '../components/PrimaryButton.js';
import { colors, spacing, radius } from '../theme/colors.js';
import { useAppStore } from '../store/useAppStore.js';
import { useIsOnline } from '../hooks/useIsOnline.js';
import { signOut } from '../services/auth.js';
import { syncPreferences } from '../services/preferencesSync.js';
import {
  DEFAULT_PREFERENCES,
  DIETARY_OPTIONS,
  SKILL_LEVELS,
  UserPreferences,
  clearPreferences,
  getPreferences,
  savePreferences,
} from '../db/preferencesRepository.js';

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

function ActionRow({
  label,
  onPress,
  highlight,
}: {
  label: string;
  onPress: () => void;
  highlight?: boolean;
}) {
  return (
    <Pressable style={styles.row} onPress={onPress}>
      <Text style={[styles.rowLabel, highlight && { color: colors.orangeDeep, fontWeight: '600' }]}>
        {label}
      </Text>
      <Text style={styles.rowValue}>›</Text>
    </Pressable>
  );
}

export default function ProfileScreen({ navigation }: any) {
  const role = useAppStore((s) => s.role);
  const setRole = useAppStore((s) => s.setRole);
  const setAuthenticated = useAppStore((s) => s.setAuthenticated);
  const setChefApplicationStatus = useAppStore((s) => s.setChefApplicationStatus);
  const isOnline = useIsOnline();

  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [pendingSync, setPendingSync] = useState(false);
  const [edited, setEdited] = useState(false);
  const editedRef = useRef(false);

  const loadLocal = useCallback(async () => {
    if (editedRef.current) return; // don't clobber unsaved form edits
    const { dirty, ...saved } = await getPreferences();
    setPrefs(saved);
    setPendingSync(dirty);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadLocal().catch((e) => console.error('Loading preferences failed:', e));
    }, [loadLocal]),
  );

  // Whenever we're online: push pending edits, or pull the latest from the server
  useEffect(() => {
    if (!isOnline) return;
    syncPreferences()
      .then(() => loadLocal())
      .catch((e) => console.error('Preferences sync failed:', e));
  }, [isOnline, loadLocal]);

  const update = (patch: Partial<UserPreferences>) => {
    setPrefs((p) => ({ ...p, ...patch }));
    editedRef.current = true;
    setEdited(true);
  };

  const toggleDietary = (option: string) => {
    const has = prefs.dietary.includes(option);
    update({
      dietary: has ? prefs.dietary.filter((d) => d !== option) : [...prefs.dietary, option],
    });
  };

  const onSave = async () => {
    try {
      await savePreferences(prefs);
    } catch (e) {
      console.error('Saving preferences failed:', e);
      Alert.alert('Could not save', 'Your changes could not be saved. Please try again.');
      return;
    }
    editedRef.current = false;
    setEdited(false);
    setPendingSync(true);
    if (isOnline) {
      const result = await syncPreferences();
      if (result === 'pushed') setPendingSync(false);
    }
  };

  const doLogout = async () => {
    try {
      await clearPreferences(); // so the next account on this device doesn't inherit these
      await signOut();
    } catch (e) {
      console.error('Log out cleanup failed:', e);
    } finally {
      // Always leave the signed-in UI, even if cleanup failed.
      setChefApplicationStatus('none');
      setRole('user');
      setAuthenticated(false);
    }
  };

  const onLogout = async () => {
    if (isOnline) await syncPreferences(); // best effort, so pending edits aren't lost
    const { dirty } = await getPreferences();
    if (dirty) {
      Alert.alert(
        'Unsynced changes',
        'Some profile changes have not synced yet. Logging out now will discard them.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Log out anyway', style: 'destructive', onPress: doLogout },
        ],
      );
      return;
    }
    await doLogout();
  };

  const statusText = edited
    ? 'You have unsaved changes'
    : pendingSync
      ? 'Saved on this device · not synced yet'
      : 'All changes saved';

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={{ padding: spacing.md }}>
        <View style={styles.avatar} />
        <Text style={styles.name}>{prefs.displayName || 'Your name'}</Text>
        <Text style={styles.sub}>{prefs.skillLevel} cook</Text>

        <Text style={styles.label}>Display name</Text>
        <TextInput
          style={styles.field}
          value={prefs.displayName}
          onChangeText={(t) => update({ displayName: t })}
          placeholder="Your name"
          placeholderTextColor={colors.inkSoft}
        />

        <Text style={styles.label}>Skill level</Text>
        <View style={styles.chipRow}>
          {SKILL_LEVELS.map((level) => (
            <Chip
              key={level}
              label={level}
              active={prefs.skillLevel === level}
              onPress={() => update({ skillLevel: level })}
            />
          ))}
        </View>

        <Text style={styles.label}>Dietary preferences</Text>
        <View style={styles.chipRow}>
          {DIETARY_OPTIONS.map((option) => (
            <Chip
              key={option}
              label={option}
              active={prefs.dietary.includes(option)}
              onPress={() => toggleDietary(option)}
            />
          ))}
        </View>

        <View style={styles.switchRow}>
          <Text style={styles.rowLabel}>Cook timer reminders</Text>
          <Switch
            value={prefs.cookReminders}
            onValueChange={(v) => update({ cookReminders: v })}
            trackColor={{ false: colors.line, true: colors.orange }}
            thumbColor={colors.white}
          />
        </View>

        <Text style={[styles.status, edited && { color: colors.pending }]}>{statusText}</Text>
        {edited && <PrimaryButton label="Save changes" onPress={onSave} />}

        <View style={{ height: spacing.lg }} />

        {role === 'user' && (
          <ActionRow
            label="Become a Chef"
            highlight
            onPress={() => navigation.navigate('BecomeChef')}
          />
        )}
        {role === 'chef' && (
          <ActionRow
            label="My Kitchen (Chef Dashboard)"
            highlight
            onPress={() => navigation.navigate('ChefDashboard')}
          />
        )}
        <ActionRow label="Log out" onPress={onLogout} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.white },
  avatar: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: colors.orange,
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },
  name: { fontSize: 17, fontWeight: '700', textAlign: 'center', color: colors.ink },
  sub: { fontSize: 12, color: colors.inkSoft, textAlign: 'center', marginBottom: spacing.lg },
  label: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSoft,
    textTransform: 'uppercase',
    marginBottom: spacing.sm,
  },
  field: {
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.cream,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
    color: colors.ink,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.cream,
    borderWidth: 1,
    borderColor: colors.line,
  },
  chipActive: { backgroundColor: colors.orange, borderColor: colors.orange },
  chipText: { fontSize: 12, color: colors.inkSoft },
  chipTextActive: { color: colors.white, fontWeight: '600' },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  status: { fontSize: 11, color: colors.inkSoft, marginVertical: spacing.sm },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm + 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  rowLabel: { fontSize: 13, color: colors.ink },
  rowValue: { fontSize: 13, color: colors.inkSoft },
});