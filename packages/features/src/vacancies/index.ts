// @resgrid/features/vacancies — Shifts SM5 vacancies and first-come callbacks (Shifts.Vacancies, under the Shifts module): My offers
// (Accept / Decline, by offer id or the `VO:{token}` push), the manager board and a vacancy's detail (start a callback after its preview,
// stop it, cancel the vacancy), and "Open vacancy" on a shift day. Online only; filling by hand, the offer log, metrics and the delivery
// policy stay on the website. Route files:
//   export { VacanciesScreen as default } from '@resgrid/features/vacancies';
// Re-exported through one statement.
import { CampaignPreviewSheet, type CampaignPreviewSheetProps } from './components/campaign-preview-sheet';
import { ShiftChoiceChips, type ShiftChoiceChipsProps, type ShiftChoiceOption } from './components/choice-chips';
import { BatchOfferGroup, type BatchOfferGroupProps, type OfferAnswering, OfferCard, type OfferCardProps, TokenOfferCard, type TokenOfferCardProps } from './components/offer-card';
import { ReasonSheet, type ReasonSheetProps, type VacancyReasonAction } from './components/reason-sheet';
import { ShiftDayVacancyAction, type ShiftDayVacancyActionProps } from './components/shift-day-vacancy';
import { VacanciesGate, type VacanciesGateProps } from './components/vacancies-gate';
import { VacancyList, type VacancyListProps } from './components/vacancy-list';
import { VacancyRow, type VacancyRowProps } from './components/vacancy-row';
import { useVacanciesVisibility, type VacanciesVisibility, vacanciesVisibility, type VacanciesVisibilityInput } from './hooks/use-vacancies-visibility';
import {
  campaignStatusKey,
  formatVacancyMoment,
  formatVacancyWindow,
  groupOffers,
  labelOr,
  type OfferAnswerMode,
  offerAnswerMode,
  type OfferGroup,
  offerOutcomeKey,
  offerStatusKey,
  reasonCodeKey,
  seatLabel,
  skipReasonKey,
  VACANCY_CAUSES,
  VACANCY_REASONS,
  VACANCY_STATUS_FILTERS,
  vacancyActions,
  vacancyCauseKey,
  vacancyErrorKey,
  vacancySourceKey,
  vacancyStatusAction,
  vacancyStatusKey,
} from './lib/vacancy-format';
import { vacanciesNav } from './nav';
import { OFFER_TOKEN, readOfferTokenParam, readVacancyParam, type VacanciesTab, VACANCY_ROUTE_PATTERNS, vacancyRoutes } from './routes';
import VacanciesScreen from './screens/vacancies';
import VacancyDetailScreen, { type VacancyDetailScreenProps } from './screens/vacancy-detail';

export {
  BatchOfferGroup,
  type BatchOfferGroupProps,
  CampaignPreviewSheet,
  type CampaignPreviewSheetProps,
  campaignStatusKey,
  formatVacancyMoment,
  formatVacancyWindow,
  groupOffers,
  labelOr,
  OFFER_TOKEN,
  type OfferAnswering,
  type OfferAnswerMode,
  offerAnswerMode,
  OfferCard,
  type OfferCardProps,
  type OfferGroup,
  offerOutcomeKey,
  offerStatusKey,
  readOfferTokenParam,
  readVacancyParam,
  reasonCodeKey,
  ReasonSheet,
  type ReasonSheetProps,
  seatLabel,
  ShiftChoiceChips,
  type ShiftChoiceChipsProps,
  type ShiftChoiceOption,
  ShiftDayVacancyAction,
  type ShiftDayVacancyActionProps,
  skipReasonKey,
  TokenOfferCard,
  type TokenOfferCardProps,
  useVacanciesVisibility,
  VacanciesGate,
  type VacanciesGateProps,
  vacanciesNav,
  VacanciesScreen,
  type VacanciesTab,
  type VacanciesVisibility,
  vacanciesVisibility,
  type VacanciesVisibilityInput,
  VACANCY_CAUSES,
  VACANCY_REASONS,
  VACANCY_ROUTE_PATTERNS,
  VACANCY_STATUS_FILTERS,
  vacancyActions,
  vacancyCauseKey,
  VacancyDetailScreen,
  type VacancyDetailScreenProps,
  vacancyErrorKey,
  VacancyList,
  type VacancyListProps,
  type VacancyReasonAction,
  vacancyRoutes,
  VacancyRow,
  type VacancyRowProps,
  vacancySourceKey,
  vacancyStatusAction,
  vacancyStatusKey,
};
