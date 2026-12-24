import type { PushSubscriptionInput } from '@ashlar/shared';
import { api } from './api.ts';

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function sameKey(current: ArrayBuffer | null, publicKey: string): boolean {
  if (!current) return false;
  const bytes = new Uint8Array(current);
  const expected = base64UrlToBytes(publicKey);
  return bytes.length === expected.length && bytes.every((byte, i) => byte === expected[i]);
}

export type PushSupport = 'ok' | 'insecure' | 'install' | 'unsupported';

export function pushSupport(): PushSupport {
  if (!window.isSecureContext) return 'insecure';
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    // iPadOS presents itself as a Mac.
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
  // iOS only offers push to apps added to the home screen.
  if (ios && !window.matchMedia('(display-mode: standalone)').matches) return 'install';
  const supported = 'serviceWorker' in navigator && 'PushManager' in window;
  return supported && 'Notification' in window ? 'ok' : 'unsupported';
}

async function pushManager(): Promise<PushManager> {
  // `ready` never settles without a registration, as happens in development.
  if (!(await navigator.serviceWorker.getRegistration())) {
    throw new Error('Service worker not registered');
  }
  return (await navigator.serviceWorker.ready).pushManager;
}

function register(subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON();
  const body = { endpoint, keys } as PushSubscriptionInput;
  return api('/notifications/subscriptions', 'POST', body);
}

const forget = (endpoint: string) => api('/notifications/unsubscribe', 'POST', { endpoint });

/** Subscribes this device, replacing a subscription made with another server key. */
export async function subscribeDevice(publicKey: string): Promise<void> {
  const manager = await pushManager();
  let subscription = await manager.getSubscription();
  if (subscription && !sameKey(subscription.options.applicationServerKey, publicKey)) {
    await forget(subscription.endpoint);
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await manager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: base64UrlToBytes(publicKey),
  });
  try {
    await register(subscription);
  } catch (error) {
    // Otherwise the browser would look subscribed while the server knows nothing.
    await subscription.unsubscribe();
    throw error;
  }
}

export async function unsubscribeDevice(): Promise<void> {
  const subscription = await (await pushManager()).getSubscription();
  if (!subscription) return;
  await forget(subscription.endpoint);
  await subscription.unsubscribe();
}

/** Whether this device is subscribed; refreshes the subscription on the server. */
export async function syncDevice(publicKey: string): Promise<boolean> {
  if (Notification.permission !== 'granted') return false;
  if (!(await navigator.serviceWorker.getRegistration())) return false;
  if (!(await (await pushManager()).getSubscription())) return false;
  await subscribeDevice(publicKey);
  return true;
}

/** For logging out: does nothing on devices that were never subscribed. */
export async function leaveDevice(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  if (await registration?.pushManager?.getSubscription()) await unsubscribeDevice();
}
