/**
 * Notifikasi push browser (Notification API) yang memakai maskot dari
 * `image_to_motion.png` sebagai ikon, sama seperti toast di dalam aplikasi.
 */
import { notificationPermission } from './planReminder';
import { mascotIconUrl } from './motionIcon';
import { MOTION_ICON_FRAME, type MotionName } from './spriteFrames';

export function pushPermission(): NotificationPermission | 'unsupported' {
  return notificationPermission();
}

export async function sendPush(
  title: string,
  body: string,
  options: { tag?: string; motion?: MotionName; icon?: string } = {},
): Promise<boolean> {
  if (notificationPermission() !== 'granted') return false;
  const frameId = MOTION_ICON_FRAME[options.motion ?? 'happy'];
  const icon = options.icon ?? (await mascotIconUrl(frameId, 128));
  try {
    new Notification(title, {
      body,
      tag: options.tag,
      icon: icon || undefined,
      badge: icon || undefined,
    });
    return true;
  } catch {
    return false;
  }
}
