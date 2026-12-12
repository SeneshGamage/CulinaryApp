import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import PrimaryButton from '../components/PrimaryButton';
import { colors, spacing } from '../theme/colors';
import {
  getRecipeById,
  getCookProgress,
  saveCookProgress,
  clearCookProgress,
  FullRecipe,
} from '../db/recipeRepository';
import { getPreferences } from '../db/preferencesRepository';
import {
  ensureNotificationPermission,
  scheduleTimerNotification,
  cancelTimerNotification,
} from '../services/notifications';

function formatTime(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Treats null and 0 as "this step has no timer". */
function timerFor(steps: FullRecipe['steps'], index: number): number | null {
  const seconds = steps[index]?.timerSeconds;
  return seconds && seconds > 0 ? seconds : null;
}

export default function CookModeScreen({ route, navigation }: any) {
  const recipeId: string = route.params.recipeId;
  const [title, setTitle] = useState('');
  const [steps, setSteps] = useState<FullRecipe['steps']>([]);
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [remindersOn, setRemindersOn] = useState(true);
  const [notifBlocked, setNotifBlocked] = useState(false);

  // Wall-clock end time, so the countdown stays correct after the app is backgrounded.
  const endAtRef = useRef<number | null>(null);
  const notificationIdRef = useRef<string | null>(null);

  const clearScheduled = useCallback(async () => {
    const id = notificationIdRef.current;
    notificationIdRef.current = null;
    if (id) await cancelTimerNotification(id).catch(() => {});
  }, []);

  // Load recipe, saved progress and the reminders preference
  useEffect(() => {
    (async () => {
      setLoading(true);
      setLoadError(false);
      try {
        const [recipe, saved, prefs] = await Promise.all([
          getRecipeById(recipeId),
          getCookProgress(recipeId),
          getPreferences(),
        ]);
        const loadedSteps = recipe?.steps ?? [];
        setTitle(recipe?.title ?? '');
        setSteps(loadedSteps);
        setStep(Math.min(saved, Math.max(loadedSteps.length - 1, 0)));
        setRemindersOn(prefs.cookReminders);
      } catch (e) {
        console.error('Cook mode load failed:', e);
        setLoadError(true);
      } finally {
        setLoading(false);
      }
    })();
  }, [recipeId, reloadKey]);

  // New step: reset the timer and cancel any pending alert
  useEffect(() => {
    endAtRef.current = null;
    setRunning(false);
    setSecondsLeft(timerFor(steps, step));
    clearScheduled();
  }, [step, steps, clearScheduled]);

  // Leaving the screen cancels the alert (the timer UI goes away with it)
  useEffect(() => {
    return () => {
      clearScheduled();
    };
  }, [clearScheduled]);

  // Countdown, computed from the wall clock on every tick
  useEffect(() => {
    if (!running) return;
    const tick = () => {
      if (endAtRef.current === null) return;
      const remaining = Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) {
        endAtRef.current = null;
        notificationIdRef.current = null; // already delivered
        setRunning(false);
      }
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [running]);

  const startTimer = async () => {
    if (secondsLeft === null || secondsLeft <= 0) return;
    const seconds = secondsLeft;
    endAtRef.current = Date.now() + seconds * 1000;
    setRunning(true);

    if (!remindersOn) return;
    try {
      const granted = await ensureNotificationPermission();
      setNotifBlocked(!granted);
      if (!granted) return;

      const id = await scheduleTimerNotification(title, step + 1, seconds);
      if (endAtRef.current === null) {
        // Paused or changed step while we were scheduling
        await cancelTimerNotification(id).catch(() => {});
      } else {
        notificationIdRef.current = id;
      }
    } catch (e) {
      // The on-screen timer keeps working even if the alert can't be scheduled.
      console.warn('Could not schedule timer alert:', e);
      setNotifBlocked(true);
    }
  };

  const pauseTimer = async () => {
    endAtRef.current = null;
    setRunning(false);
    await clearScheduled();
  };

  const goTo = (next: number) => {
    setStep(next);
    saveCookProgress(recipeId, next).catch((e) => console.error('saveCookProgress failed:', e));
  };

  const finish = async () => {
    await clearScheduled();
    await clearCookProgress(recipeId).catch((e) => console.error('clearCookProgress failed:', e));
    navigation.goBack();
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <ActivityIndicator color={colors.orange} style={{ marginTop: spacing.xl }} />
      </SafeAreaView>
    );
  }

  if (loadError) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={styles.empty}>Could not load this recipe.</Text>
        <Pressable onPress={() => setReloadKey((k) => k + 1)}>
          <Text style={styles.retry}>Try again</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  if (steps.length === 0) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={styles.empty}>This recipe has no steps.</Text>
      </SafeAreaView>
    );
  }

  const isLast = step === steps.length - 1;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.progressRow}>
        {steps.map((_, i) => (
          <View key={i} style={[styles.progressSeg, i <= step && styles.progressDone]} />
        ))}
      </View>

      <View style={{ padding: spacing.md, flex: 1 }}>
        <Text style={styles.stepNum}>
          STEP {step + 1} OF {steps.length}
        </Text>
        <Text style={styles.stepText}>{steps[step].instruction}</Text>

        {secondsLeft !== null ? (
          <View style={{ alignItems: 'center' }}>
            <View style={[styles.timer, secondsLeft === 0 && { borderColor: colors.success }]}>
              <Text style={styles.timerText}>{formatTime(secondsLeft)}</Text>
            </View>
            <Pressable
              style={styles.timerBtn}
              onPress={() => {
                if (secondsLeft === 0) setSecondsLeft(timerFor(steps, step));
                else if (running) pauseTimer();
                else startTimer();
              }}
            >
              <Text style={styles.timerBtnText}>
                {secondsLeft === 0 ? 'Restart timer' : running ? 'Pause' : 'Start timer'}
              </Text>
            </Pressable>
            {notifBlocked && (
              <Text style={styles.hint}>
                Notifications are off, so you won't get an alert if the app is in the background.
                You can enable them in your phone's settings.
              </Text>
            )}
          </View>
        ) : (
          <Text style={styles.noTimer}>No timer for this step.</Text>
        )}
      </View>

      <View style={styles.footer}>
        <PrimaryButton
          label="Back"
          variant="ghost"
          style={{ flex: 1 }}
          onPress={() => (step > 0 ? goTo(step - 1) : navigation.goBack())}
        />
        <View style={{ width: spacing.sm }} />
        <PrimaryButton
          label={isLast ? 'Finish' : 'Next Step'}
          style={{ flex: 1 }}
          onPress={() => (isLast ? finish() : goTo(step + 1))}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.white },
  empty: { fontSize: 13, color: colors.inkSoft, textAlign: 'center', marginTop: spacing.xl },
  retry: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.orangeDeep,
    textAlign: 'center',
    marginTop: spacing.md,
  },
  progressRow: { flexDirection: 'row', gap: 4, padding: spacing.md, paddingBottom: 0 },
  progressSeg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.line },
  progressDone: { backgroundColor: colors.orange },
  stepNum: { fontSize: 12, color: colors.orangeDeep, fontWeight: '600', marginBottom: spacing.sm },
  stepText: { fontSize: 17, lineHeight: 24, color: colors.ink, marginBottom: spacing.lg },
  timer: {
    width: 110,
    height: 110,
    borderRadius: 55,
    borderWidth: 5,
    borderColor: colors.orange,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  timerText: { fontSize: 20, fontWeight: '700', color: colors.ink },
  timerBtn: {
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
  },
  timerBtnText: { fontSize: 12, fontWeight: '600', color: colors.orangeDeep },
  hint: {
    fontSize: 11,
    color: colors.pending,
    textAlign: 'center',
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
  },
  noTimer: { fontSize: 12, color: colors.inkSoft, textAlign: 'center' },
  footer: {
    flexDirection: 'row',
    padding: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
});
