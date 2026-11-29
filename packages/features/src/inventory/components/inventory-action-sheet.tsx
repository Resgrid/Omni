import { useAuthStore } from '@resgrid/auth';
import { generateDataId, type InventoryWriteOutcome, useInventoryStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { InventoryAssetStatus, type InventoryIssuance, type InventoryLocation } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, CustomBottomSheet, HStack, Input, InputField, Pressable, ScrollView, showToast, Text, Textarea, TextareaInput, VStack } from '@resgrid/ui';
import React, { useEffect, useMemo, useState } from 'react';

import { inventoryErrorKey, parseQuantityText } from '../lib/count';
import { locationName, quantityProblem, remainingQuantity, searchLocations } from '../lib/member';

/** Record usage of a consumable at a location, take (issue to me) from a location, or return an issuance. */
export type InventoryAction =
  | { kind: 'usage'; itemId: string; itemName: string; locationId: string; locationName: string; available: number | null; unitOfMeasure?: string | null; controlled?: boolean; lotId?: string | null }
  | { kind: 'issue'; itemId: string; itemName: string; locationId: string; locationName: string; available: number | null; assetId?: string | null; controlled?: boolean }
  | { kind: 'return'; issuance: InventoryIssuance; itemName: string };

/** No return locations given (a constant, so the sheet's reset effect does not run on every render). */
const NO_LOCATIONS: readonly InventoryLocation[] = [];

/** Conditions a member may return gear in (`InventoryAssetStatus`). */
const RETURN_CONDITIONS = [InventoryAssetStatus.InService, InventoryAssetStatus.Damaged, InventoryAssetStatus.OutForRepair] as const;

/** Return destinations listed at once; a search reaches the rest. */
export const RETURN_LOCATIONS_SHOWN = 30;

/**
 * An attempt that got no answer, or failed on the server, may have been recorded. Its retry must send the same entry under
 * the same request id: the server answers that with the first result, and refuses a different entry under it.
 */
const mayHaveBeenRecorded = (outcome: Extract<InventoryWriteOutcome, { ok: false }>): boolean => outcome.error.code === 'network' || outcome.error.code === 'timeout' || outcome.error.code === 'server';

export interface InventoryActionSheetProps {
  action: InventoryAction | null;
  /** Where gear can go back to (returns). */
  locations?: readonly InventoryLocation[];
  onClose: () => void;
  /** After the server took it (re-read what the screen shows). */
  onDone?: () => void;
}

/** The toast for a refused or unsent member write: the server's reason when it has one of ours, else why it did not go. */
export function inventoryWriteMessage(t: (key: string, options?: Record<string, string | number>) => string, outcome: Extract<InventoryWriteOutcome, { ok: false }>): string {
  if (outcome.error.code === 'network' || outcome.error.code === 'timeout') return t('inventory.member.needs_connection');

  return t(inventoryErrorKey(outcome.error), { defaultValue: t('inventory.errors.rejected') });
}

/**
 * One member inventory write, online (Industrial ERT G5 M4): the quantity (whole for serialized items, at most what is
 * there or still out), an optional note, and for a return where it goes back and in what condition. The request id is made
 * once per opened sheet and kept across retries, so a resend after a lost answer posts once; after an attempt that may have
 * been recorded, the entry is held as sent until an answer comes. A controlled item says a second person witnesses it on
 * the web; the server answers 403 / 409 when the member may not, and the sheet says why.
 */
export const InventoryActionSheet: React.FC<InventoryActionSheetProps> = ({ action, locations = NO_LOCATIONS, onClose, onDone }) => {
  const { t } = useTranslation();
  const userId = useAuthStore((state) => state.userId);
  const [requestId, setRequestId] = useState('');
  const [quantityText, setQuantityText] = useState('1');
  const [note, setNote] = useState('');
  const [condition, setCondition] = useState<number>(InventoryAssetStatus.InService);
  const [targetLocation, setTargetLocation] = useState('');
  const [locationQuery, setLocationQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [unresolved, setUnresolved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A new entry per opened action only: the locations list refreshing while the sheet is open keeps the entry and its request id.
  useEffect(() => {
    if (!action) return;
    setRequestId(generateDataId());
    setQuantityText(action.kind === 'return' ? String(remainingQuantity(action.issuance)) : '1');
    setNote('');
    setCondition(InventoryAssetStatus.InService);
    setTargetLocation(action.kind === 'return' ? (action.issuance.LocationId ?? '') : '');
    setLocationQuery('');
    setUnresolved(false);
    setError(null);
  }, [action]);

  // A return with no place chosen goes back to the first location, once the locations are there.
  useEffect(() => {
    if (action?.kind !== 'return') return;
    setTargetLocation((current) => current || (locations[0]?.Id ?? ''));
  }, [action, locations]);

  const fixedQuantity = action?.kind === 'issue' && !!action.assetId;
  const serialized = !!(action?.kind === 'return' ? action.issuance.AssetId : action?.kind === 'issue' ? action.assetId : false);
  const max = action?.kind === 'return' ? remainingQuantity(action.issuance) : (action?.available ?? null);
  const quantity = fixedQuantity ? 1 : parseQuantityText(quantityText);
  const problem = action ? quantityProblem(quantity, { serialized, max }) : null;
  const unnamedLocation = t('inventory.unnamedLocation');
  const matchingLocations = useMemo(() => searchLocations(locationQuery, locations, unnamedLocation), [locationQuery, locations, unnamedLocation]);

  const shownLocations = useMemo(() => {
    const shown = matchingLocations.slice(0, RETURN_LOCATIONS_SHOWN);
    const selected = locations.find((location) => location.Id === targetLocation);

    return selected && !shown.some((location) => location.Id === selected.Id) ? [selected, ...shown] : shown;
  }, [matchingLocations, locations, targetLocation]);

  if (!action) return null;
  const title = action.kind === 'usage' ? t('inventory.member.usage_title') : action.kind === 'issue' ? t('inventory.member.issue_title') : t('inventory.member.return_title');
  const canSend = !busy && problem === null && (action.kind !== 'return' || targetLocation !== '') && (action.kind !== 'issue' || !!userId);
  // While an attempt may have been recorded, the entry stays as it was sent (and while one is sending).
  const frozen = busy || unresolved;
  const hiddenLocations = Math.max(0, matchingLocations.length - RETURN_LOCATIONS_SHOWN);

  const submit = async () => {
    if (!canSend || quantity === null) return;
    setBusy(true);
    setError(null);
    const store = useInventoryStore.getState();
    const trimmed = note.trim() || null;
    let outcome: InventoryWriteOutcome;

    if (action.kind === 'usage') outcome = await store.recordUsage({ requestId, itemId: action.itemId, locationId: action.locationId, quantity, lotId: action.lotId ?? null, note: trimmed });
    else if (action.kind === 'issue')
      outcome = await store.issue({ RequestId: requestId, ItemId: action.itemId, AssetId: action.assetId ?? null, FromLocationId: action.locationId, Quantity: quantity, UserId: userId, Note: trimmed });
    else
      outcome = await store.returnIssuance({
        RequestId: requestId,
        IssuanceId: action.issuance.Id,
        Revision: action.issuance.Revision,
        ToLocationId: targetLocation,
        Quantity: quantity,
        Condition: condition,
        Note: trimmed,
      });
    setBusy(false);

    if (!outcome.ok) {
      setError(inventoryWriteMessage(t, outcome));
      setUnresolved(mayHaveBeenRecorded(outcome));

      return;
    }

    showToast(
      outcome.awaitingWitness ? 'info' : 'success',
      outcome.awaitingWitness
        ? t('inventory.member.awaiting_witness')
        : action.kind === 'usage'
          ? t('inventory.member.usage_done')
          : action.kind === 'issue'
            ? t('inventory.member.issue_done')
            : t('inventory.member.return_done')
    );
    onDone?.();
    onClose();
  };

  return (
    <CustomBottomSheet isOpen onClose={busy ? () => undefined : onClose} snapPoints={[75]} testID="inventory-action-sheet">
      <ScrollView keyboardShouldPersistTaps="handled">
        <VStack space="md" className="pb-6">
          <Text className="text-lg font-bold text-typography-900" accessibilityRole="header">
            {title}
          </Text>
          <VStack space="xs">
            <Text className="font-semibold text-typography-900">{action.itemName}</Text>
            {action.kind === 'return' ? null : <Text className="text-typography-600">{t('inventory.member.at_location', { name: action.locationName })}</Text>}
            {action.kind !== 'return' && action.available !== null ? <Text className="text-sm text-typography-500">{t('inventory.member.available', { quantity: action.available })}</Text> : null}
            {action.kind !== 'return' && action.controlled ? <Text className="text-sm text-warning-700">{t('inventory.member.controlled')}</Text> : null}
          </VStack>

          {fixedQuantity ? null : (
            <VStack space="xs">
              <Text className="text-sm font-semibold text-typography-700">{t('inventory.member.quantity')}</Text>
              <Input isDisabled={frozen}>
                <InputField value={quantityText} onChangeText={setQuantityText} keyboardType="decimal-pad" accessibilityLabel={t('inventory.member.quantity')} testID="inventory-action-quantity" />
              </Input>
              {problem && quantityText.trim() !== '' ? (
                <Text className="text-sm text-error-600" testID="inventory-action-quantity-problem">
                  {t(`inventory.member.quantity_${problem}`, { max: max ?? 0 })}
                </Text>
              ) : null}
            </VStack>
          )}

          {action.kind === 'return' ? (
            <>
              <VStack space="xs">
                <Text className="text-sm font-semibold text-typography-700">{t('inventory.member.return_to')}</Text>
                {locations.length === 0 ? <Text className="text-sm text-typography-500">{t('inventory.member.no_locations')}</Text> : null}
                {locations.length > RETURN_LOCATIONS_SHOWN ? (
                  <Input isDisabled={frozen}>
                    <InputField
                      value={locationQuery}
                      onChangeText={setLocationQuery}
                      placeholder={t('inventory.member.return_search')}
                      accessibilityLabel={t('inventory.member.return_search')}
                      testID="inventory-return-location-search"
                    />
                  </Input>
                ) : null}
                {shownLocations.map((location) => {
                  const selected = location.Id === targetLocation;

                  return (
                    <Pressable
                      key={location.Id}
                      onPress={() => setTargetLocation(location.Id)}
                      disabled={frozen}
                      accessibilityRole="radio"
                      accessibilityState={{ selected, disabled: frozen }}
                      className={`rounded-lg border px-3 py-3 ${selected ? 'border-primary-500 bg-primary-50' : 'border-outline-200'}`}
                      testID={`inventory-return-location-${location.Id}`}
                    >
                      <Text className={selected ? 'font-semibold text-primary-700' : 'text-typography-900'}>{locationName(location, unnamedLocation)}</Text>
                    </Pressable>
                  );
                })}
                {hiddenLocations > 0 ? (
                  <Text className="text-sm text-typography-500" testID="inventory-return-location-more">
                    {t('inventory.member.return_more', { number: hiddenLocations })}
                  </Text>
                ) : null}
              </VStack>
              <VStack space="xs">
                <Text className="text-sm font-semibold text-typography-700">{t('inventory.member.condition')}</Text>
                <HStack space="sm" className="flex-wrap">
                  {RETURN_CONDITIONS.map((value) => (
                    <Button
                      key={value}
                      size="sm"
                      variant={condition === value ? 'solid' : 'outline'}
                      onPress={() => setCondition(value)}
                      isDisabled={frozen}
                      className="mb-2"
                      testID={`inventory-return-condition-${value}`}
                    >
                      <ButtonText>{t(`inventory.assetStatus.${value}`)}</ButtonText>
                    </Button>
                  ))}
                </HStack>
              </VStack>
            </>
          ) : null}

          <VStack space="xs">
            <Text className="text-sm font-semibold text-typography-700">{t('inventory.member.note')}</Text>
            <Textarea isDisabled={frozen}>
              <TextareaInput value={note} onChangeText={setNote} placeholder={t('inventory.member.note_placeholder')} accessibilityLabel={t('inventory.member.note')} testID="inventory-action-note" />
            </Textarea>
          </VStack>

          {error ? (
            <Text accessibilityRole="alert" className="text-error-600" testID="inventory-action-error">
              {error}
            </Text>
          ) : null}
          {unresolved ? (
            <Text className="text-sm text-typography-600" testID="inventory-action-retry-unchanged">
              {t('inventory.member.retry_unchanged')}
            </Text>
          ) : null}

          <HStack space="sm" className="justify-end">
            <Button variant="outline" action="secondary" onPress={onClose} isDisabled={busy} testID="inventory-action-cancel">
              <ButtonText>{t('common.cancel')}</ButtonText>
            </Button>
            <Button onPress={() => void submit()} isDisabled={!canSend} testID="inventory-action-submit">
              {busy ? (
                <ButtonSpinner />
              ) : (
                <ButtonText>{action.kind === 'usage' ? t('inventory.member.usage_submit') : action.kind === 'issue' ? t('inventory.member.issue_submit') : t('inventory.member.return_submit')}</ButtonText>
              )}
            </Button>
          </HStack>
        </VStack>
      </ScrollView>
    </CustomBottomSheet>
  );
};
