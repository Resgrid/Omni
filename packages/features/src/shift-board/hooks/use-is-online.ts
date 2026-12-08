import { useNetInfo } from '@react-native-community/netinfo';
import { isNetInfoOnline } from '@resgrid/offline';

/** True unless NetInfo positively reports no connection (the outbox's rule). Local copy: features share hooks only through their index. */
export function useIsOnline(): boolean {
  return isNetInfoOnline(useNetInfo());
}
