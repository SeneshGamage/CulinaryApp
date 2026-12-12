import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

const TIMER_CHANNEL_ID = 'cook-timers';

// Show the alert even if the app is open when the timer fires.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(TIMER_CHANNEL_ID, {
    name: 'Cooking timers',
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
  });
}

/** Asks for permission if we haven't yet. Returns true only if notifications are allowed. */
export async function ensureNotificationPermission(): Promise<boolean> {
  await ensureAndroidChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.granted;
}

export async function scheduleTimerNotification(
  recipeTitle: string,
  stepNumber: number,
  seconds: number,
): Promise<string> {
  return Notifications.scheduleNotificationAsync({
    content: {
      title: 'Timer done',
      body: `${recipeTitle}: step ${stepNumber} is ready.`,
      sound: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds,
      channelId: TIMER_CHANNEL_ID,
    },
  });
}

export async function cancelTimerNotification(id: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(id);
}
