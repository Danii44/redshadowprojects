/**
 * Helper utilities for browser notifications.
 */

export type NotifPermissionResult =
  | NotificationPermission
  | "unsupported"
  | "insecure";

/** True when the page can use the Notifications API (HTTPS or localhost). */
export function canUseNotifications(): boolean {
  if (typeof window === "undefined") return false;
  if (!("Notification" in window)) return false;
  // Notifications require a secure context (https / localhost)
  if (!window.isSecureContext) return false;
  return true;
}

export function getNotificationPermission(): NotifPermissionResult {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  if (!window.isSecureContext) return "insecure";
  return Notification.permission;
}

/**
 * Must be called from a direct user gesture (button click).
 * Do NOT call this on page load — browsers will ignore or auto-deny it.
 */
export async function requestBrowserNotificationPermission(): Promise<NotifPermissionResult> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }

  if (!window.isSecureContext) {
    return "insecure";
  }

  if (Notification.permission === "granted") {
    return "granted";
  }

  // Already blocked — browser will not show the prompt again
  if (Notification.permission === "denied") {
    return "denied";
  }

  try {
    // Modern browsers return a Promise; some older ones need a callback
    const result = await new Promise<NotificationPermission>((resolve) => {
      const maybePromise = Notification.requestPermission((perm) => {
        // Legacy callback path
        resolve(perm);
      });

      // Modern path: requestPermission returns a Promise
      if (maybePromise && typeof (maybePromise as Promise<NotificationPermission>).then === "function") {
        (maybePromise as Promise<NotificationPermission>).then(resolve).catch(() => {
          resolve(Notification.permission);
        });
      }
    });

    return result;
  } catch (err) {
    console.error("Failed to request notification permission:", err);
    return Notification.permission;
  }
}

const RECENT_NOTIFICATIONS_KEY = "rs_recent_notifications";
const DEDUPE_WINDOW_MS = 60 * 60 * 1000; // 1 hour cooldown per tag/signature
let lastAudioSoundTime = 0;

function isNotificationRecentlySent(key: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.sessionStorage.getItem(RECENT_NOTIFICATIONS_KEY);
    if (!raw) return false;
    const records: Record<string, number> = JSON.parse(raw);
    const lastSent = records[key];
    if (lastSent && Date.now() - lastSent < DEDUPE_WINDOW_MS) {
      return true;
    }
  } catch {
    /* ignore storage errors */
  }
  return false;
}

function markNotificationSent(key: string): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.sessionStorage.getItem(RECENT_NOTIFICATIONS_KEY);
    const records: Record<string, number> = raw ? JSON.parse(raw) : {};
    records[key] = Date.now();
    // Prune entries older than 24 hours
    const now = Date.now();
    for (const [k, time] of Object.entries(records)) {
      if (now - time > 24 * 60 * 60 * 1000) delete records[k];
    }
    window.sessionStorage.setItem(RECENT_NOTIFICATIONS_KEY, JSON.stringify(records));
  } catch {
    /* ignore storage errors */
  }
}

function playNotificationSound() {
  if (typeof window === "undefined") return;

  const now = Date.now();
  if (now - lastAudioSoundTime < 3000) return;
  lastAudioSoundTime = now;

  try {
    const AudioCtor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;

    const audioContext = new AudioCtor();
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, audioContext.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(1320, audioContext.currentTime + 0.12);

    gainNode.gain.setValueAtTime(0.0001, audioContext.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.14, audioContext.currentTime + 0.01);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.35);

    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);

    oscillator.start();
    oscillator.stop(audioContext.currentTime + 0.38);
  } catch {
    // Ignore sound errors silently so the notification still works if audio is blocked.
  }
}

export function sendBrowserNotification(
  title: string,
  options?: {
    body?: string;
    icon?: string;
    tag?: string;
    url?: string;
  },
) {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return null;
  }

  if (Notification.permission !== "granted") {
    return null;
  }

  const dedupeKey = options?.tag || `${title}:${options?.body ?? ""}`;
  if (isNotificationRecentlySent(dedupeKey)) {
    // Already delivered recently; suppress duplicate popup and chime
    return null;
  }
  markNotificationSent(dedupeKey);

  try {
    const notification = new Notification(title, {
      body: options?.body,
      icon: options?.icon || "/favicon.svg",
      tag: dedupeKey,
      requireInteraction: false,
    });

    playNotificationSound();

    notification.onclick = () => {
      try {
        window.focus();
        if (options?.url) {
          window.location.href = options.url;
        }
      } catch {
        /* ignore */
      }
      notification.close();
    };

    return notification;
  } catch (err) {
    console.error("Error launching browser notification:", err);
    return null;
  }
}
