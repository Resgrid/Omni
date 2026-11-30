/**
 * How often a device sends its push registration to the server again, on every platform (native and web/Electron).
 *
 * A registration the server took is not proof that it still delivers: `Devices/RegisterDevice` answers `Queued` before
 * Core writes the token to Novu (a write that fails there is only logged), Core's native write replaces the subscriber's
 * token for that integration (another device on the same person or unit takes it over), and FCM/APNs rotate tokens. Core
 * restores a registration only when the client sends it again, so a device that registered once per launch and then
 * stayed running for days could stop receiving pushes with nothing on the device showing it.
 */

/** A registration older than this is sent again at the next check (foreground, reconnect, periodic, token change). */
export const PUSH_REGISTRATION_REFRESH_MS = 6 * 60 * 60 * 1000;

/** How often a signed-in app checks its registration while it is open (always-on screens never return to the foreground). */
export const PUSH_REGISTRATION_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Whether a registration made at `registeredAt` (epoch ms; 0 when none was confirmed) is due to be sent again. A clock
 * that went backwards past it counts as due, so a wrong clock never keeps an old registration from being refreshed.
 */
export const isRegistrationRefreshDue = (registeredAt: number, now: number = Date.now()): boolean => registeredAt <= 0 || now < registeredAt || now - registeredAt >= PUSH_REGISTRATION_REFRESH_MS;
