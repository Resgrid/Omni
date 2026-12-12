import { securityStore } from '@resgrid/auth';
import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { type OfferAnswerTarget, offerBatchKey, useVacanciesStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import type { MyOfferData } from '@resgrid/models';
import { SharedTabs, showToast, type TabItem, Text, useRouteTab, View } from '@resgrid/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { ShiftChoiceChips } from '../components/choice-chips';
import { BatchOfferGroup, type OfferAnswering, OfferCard, TokenOfferCard } from '../components/offer-card';
import { VacanciesGate } from '../components/vacancies-gate';
import { VacancyList } from '../components/vacancy-list';
import { VacancyRow } from '../components/vacancy-row';
import { groupOffers, labelOr, offerOutcomeKey, VACANCY_STATUS_FILTERS, vacancyStatusKey } from '../lib/vacancy-format';
import { readOfferTokenParam, type VacanciesTab, vacancyRoutes } from '../routes';

const ALL_TABS: readonly VacanciesTab[] = ['offers', 'vacancies'];
const MEMBER_TABS: readonly VacanciesTab[] = ['offers'];

const TAB_TITLES: Record<VacanciesTab, string> = { offers: 'vacancies.tab_offers', vacancies: 'vacancies.tab_vacancies' };

/** The offer being answered: its id, or the push's token. */
type AnswerKey = number | 'token';

const sameToken = (offer: MyOfferData, token: string): boolean => offer.Token.trim().toLowerCase() === token;

function VacanciesContent() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const token = readOfferTokenParam(params.token);
  const myOffers = useVacanciesStore((state) => state.myOffers);
  const vacancies = useVacanciesStore((state) => state.vacancies);
  const boardFilter = useVacanciesStore((state) => state.boardFilter);
  const loading = useVacanciesStore((state) => state.loading);
  const errors = useVacanciesStore((state) => state.errors);
  const canManage = securityStore((state) => state.rights?.CanManageVacancies === true);
  const tabs = canManage ? ALL_TABS : MEMBER_TABS;
  const tabKeys = useMemo(() => tabs.map((key) => ({ key })), [tabs]);
  const routeTab = useRouteTab(tabKeys);
  const tab = tabs[routeTab.activeIndex] ?? 'offers';
  const [answering, setAnswering] = useState<{ key: AnswerKey; accept: boolean } | null>(null);
  // The push's token once Core answered for it: its card goes away whatever the outcome.
  const [answeredToken, setAnsweredToken] = useState<string | null>(null);

  const loadOffers = useCallback(async () => {
    await useVacanciesStore.getState().fetchMyOffers({ bypassCache: true });
  }, []);

  const loadBoard = useCallback(async () => {
    await useVacanciesStore.getState().fetchVacancies(undefined, { bypassCache: true });
  }, []);

  // Every visit reads My offers again (offers end on their own; another member may have taken the seat).
  useFocusEffect(
    useCallback(() => {
      void loadOffers();
    }, [loadOffers])
  );

  useEffect(() => {
    if (tab === 'vacancies') void loadBoard();
  }, [tab, loadBoard]);

  const pushed = token && myOffers ? (myOffers.find((offer) => sameToken(offer, token)) ?? null) : null;
  // The pushed offer first, then the rest soonest first (as Core lists them).
  const offers = useMemo(() => (myOffers ? (pushed ? [pushed, ...myOffers.filter((offer) => offer !== pushed)] : myOffers) : []), [myOffers, pushed]);
  // A Workforce Pro batch's seats share one card (pick one seat), where its first seat stands.
  const groups = useMemo(() => groupOffers(offers), [offers]);
  const pushedBatch = pushed ? offerBatchKey(pushed) : null;

  // A push for one seat of a batch: read that batch's seats again so the member picks from every seat still open.
  useEffect(() => {
    if (pushedBatch) void useVacanciesStore.getState().fetchBatchOffers(pushedBatch);
  }, [pushedBatch]);

  const showTokenCard = token !== null && myOffers !== null && pushed === null && answeredToken !== token;

  const answer = async (target: OfferAnswerTarget, key: AnswerKey, accept: boolean) => {
    if (answering) return;
    setAnswering({ key, accept });
    const result = await useVacanciesStore.getState().respondToOffer(target, accept);

    setAnswering(null);

    if (key === 'token' && result.outcome !== 'network') setAnsweredToken(token);
    showToast(result.answered ? 'success' : 'error', t(offerOutcomeKey(result.outcome)));
  };

  const answeringFor = (key: AnswerKey): OfferAnswering => (answering?.key === key ? (answering.accept ? 'accept' : 'decline') : null);
  const answeringSeat = answering && answering.key !== 'token' ? { offerId: answering.key, accept: answering.accept } : null;
  const answerOffer = (target: MyOfferData, accept: boolean) => void answer({ offerId: target.VacancyOfferId }, target.VacancyOfferId, accept);

  const open = useCallback((staffingVacancyId: number) => pushRoutePath(router, vacancyRoutes.detail(staffingVacancyId)), [router]);

  const statusOptions = useMemo(
    () => VACANCY_STATUS_FILTERS.map((status) => ({ value: status === null ? 'all' : String(status), label: status === null ? t('vacancies.all_statuses') : labelOr(t, vacancyStatusKey(status)) })),
    [t]
  );

  const offersEmpty = offers.length === 0 && !showTokenCard;

  const offersPanel = (
    <VacancyList
      isEmpty={offersEmpty}
      isLoading={loading.offers === true || (myOffers === null && (errors.offers ?? null) === null)}
      loadFailed={(errors.offers ?? null) !== null}
      emptyText={t('vacancies.no_offers')}
      onRefresh={loadOffers}
      header={
        <Text size="sm" className="mb-3 text-typography-600">
          {t('vacancies.offers_help')}
        </Text>
      }
      testID="vacancies-offers"
    >
      {showTokenCard && token ? <TokenOfferCard answering={answeringFor('token')} isDisabled={answering !== null} onAnswer={(accept) => void answer({ token }, 'token', accept)} /> : null}
      {groups.map((group) =>
        group.kind === 'single' ? (
          <OfferCard
            key={group.offer.VacancyOfferId}
            offer={group.offer}
            highlighted={group.offer === pushed}
            answering={answeringFor(group.offer.VacancyOfferId)}
            isDisabled={answering !== null}
            onAnswer={answerOffer}
          />
        ) : (
          <BatchOfferGroup
            key={`batch-${group.batchKey}`}
            offers={group.offers}
            highlighted={pushed ? group.offers.includes(pushed) : false}
            answering={answeringSeat}
            isDisabled={answering !== null}
            onAnswer={answerOffer}
          />
        )
      )}
    </VacancyList>
  );

  const boardPanel = (
    <VacancyList
      isEmpty={(vacancies ?? []).length === 0}
      isLoading={loading.vacancies === true || (vacancies === null && (errors.vacancies ?? null) === null)}
      loadFailed={(errors.vacancies ?? null) !== null}
      emptyText={t('vacancies.no_vacancies')}
      onRefresh={loadBoard}
      header={
        <ShiftChoiceChips
          options={statusOptions}
          selected={[boardFilter.status === null ? 'all' : String(boardFilter.status)]}
          onToggle={(value) => void useVacanciesStore.getState().fetchVacancies({ status: value === 'all' ? null : Number(value) }, { bypassCache: true })}
          accessibilityLabel={t('vacancies.status_filter')}
          testID="vacancies-status"
        />
      }
      footer={
        <Text size="xs" className="mt-4 text-typography-500" testID="vacancies-web-note">
          {t('vacancies.manage_on_web')}
        </Text>
      }
      testID="vacancies-board"
    >
      {(vacancies ?? []).map((vacancy) => (
        <VacancyRow key={vacancy.StaffingVacancyId} vacancy={vacancy} onOpen={open} />
      ))}
    </VacancyList>
  );

  const items: TabItem[] = tabs.map((key) => ({
    key,
    title: TAB_TITLES[key],
    badge: key === 'offers' && offers.length > 0 ? offers.length : undefined,
    content: key === 'offers' ? offersPanel : boardPanel,
  }));

  return (
    <View style={styles.fill} className="bg-background-50" testID="vacancies-screen">
      <SharedTabs tabs={items} activeIndex={routeTab.activeIndex} onChange={routeTab.selectIndex} variant="pills" className="flex-1" tabStyle={styles.tab} />
    </View>
  );
}

/**
 * Callbacks (Shifts SM5 vacancies, Responder; `/shifts/vacancies`): My offers (open seats offered to the member, Accept / Decline; the
 * first to accept gets the seat, or list order on a Workforce Pro ranked callback; a posting takes a bid that list order awards when
 * bidding closes; a batch's seats share one card where the member picks one seat) and, for Manage Vacancies holders, the vacancies
 * board filtered by status. A `VO:{token}` push opens it with `?token=`: that offer comes first, or is answered by its token when it is
 * not listed. Online only; hidden while Shifts.Vacancies is off.
 */
export default function VacanciesScreen() {
  return (
    <VacanciesGate>
      <VacanciesContent />
    </VacanciesGate>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tab: { minHeight: 44 },
});
