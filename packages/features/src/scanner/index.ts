// @resgrid/features/scanner — the camera label scanner and the `/r/<code>` resolver (Industrial ERT G5 M3; QR only).
// Route files: export { ScanScreen as default } from '@resgrid/features/scanner'. Re-exported through one statement.
import { LabelCamera, type LabelCameraProps } from './components/label-camera';
import { type ActiveRound, getLabelTargetRoutes, type LabelAction, labelAction, type LabelTargetRoutes, registerLabelTargetRoutes } from './lib/label-targets';
import { scannerNav } from './nav';
import { readScannerParam, SCANNER_ROUTE_PATTERNS, scannerRoutes } from './routes';
import { default as ScanScreen } from './screens/scan';

export {
  type ActiveRound,
  getLabelTargetRoutes,
  type LabelAction,
  labelAction,
  LabelCamera,
  type LabelCameraProps,
  type LabelTargetRoutes,
  readScannerParam,
  registerLabelTargetRoutes,
  SCANNER_ROUTE_PATTERNS,
  scannerNav,
  scannerRoutes,
  ScanScreen,
};
