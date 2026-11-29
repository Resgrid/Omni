import { useAuthStore } from '@resgrid/auth';
import { generateDataId, type InventoryState, type InventoryWriteOutcome, useInventoryStore } from '@resgrid/data';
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

/** A member write as it was sent (kept by the store until an answer settles it). */
type SentEntry = InventoryState['unresolvedWrites'][string];

/** What an action writes to: an entry that may have been recorded is found again by it when a sheet for the same thing opens. */
export const inventoryActionKey = (action: InventoryAction): string =>
  action.kind === 'usage'
    ? `usage:${action.itemId}:${action.locationId}:${action.lotId ?? ''}`
    : action.kind === 'issue'
      ? `issue:${action.itemId}:${action.locationId}:${action.assetId ?? ''}`
      : `return:${action.issuance.Id}`;

interface SentFields {
  requestId: string;
  quantity: number;
  note: string;
  condition: number | null;
  targetLocation: string | null;
}

/** The entry's own fields, to show it as it was sent. */
const sentFields = (entry: SentEntry): SentFields => {
  if (entry.kind === 'usage') return { requestId: entry.input.requestId, quantity: entry.input.quantity, note: entry.input.note ?? '', condition: null, targetLocation: null };

  if (entry.kind === 'issue') return { requestId: entry.input.RequestId, quantity: entry.input.Quantity, note: entry.input.Note ?? '', condition: null, targetLocation: null };

  return { requestId: entry.input.RequestId, quantity: entry.input.Quantity, note: entry.input.Note ?? '', condition: entry.input.Condition, targetLocation: entry.input.ToLocationId };
};

const send = (entry: SentEntry): Promise<InventoryWriteOutcome> => {
  const store = useInventoryStore.getState();

  if (entry.kind === 'usage') return store.recordUsage(entry.input);

  return entry.kind === 'issue' ? store.issue(entry.input) : store.returnIssuance(entry.input);
};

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
 * once per opened sheet and kept across retries, so a resend after a lost answer posts once. An attempt that may have been
 * recorded is kept by the store as it was sent, by what it acts on: until an answer settles it, a sheet opened for the same
 * thing (again, or after a restart) shows that entry and resends it under its request id. A controlled item says a second
 * person witnesses it on the web; the server answers 403 / 409 when the member may not, and the sheet says why.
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
  const [error, setError] = useState<string | null>(null);
  const actionKey = action ? inventoryActionKey(action) : null;
  // An earlier attempt for the same thing that may have been recorded: the entry stays as it was sent until an answer comes.
  const held = useInventoryStore((state) => (actionKey ? state.unresolvedWrites[actionKey] : undefined));
  const unresolved = held !== undefined;

  // A new entry per opened action only (the locations list refreshing while the sheet is open keeps the entry and its
  // request id), or the held one as it was sent.
  useEffect(() => {
    if (!action) return;
    const kept = useInventoryStore.getState().unresolvedWrites[inventoryActionKey(action)];
    const sent = kept ? sentFields(kept) : null;

    setRequestId(sent?.requestId ?? generateDataId());
    setQuantityText(sent ? String(sent.quantity) : action.kind === 'return' ? String(remainingQuantity(action.issuance)) : '1');
    setNote(sent?.note ?? '');
    setCondition(sent?.condition ?? InventoryAssetStatus.InService);
    setTargetLocation(sent?.targetLocation ?? (action.kind === 'return' ? (action.issuance.LocationId ?? '') : ''));
    setLocationQuery('');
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
  // A held entry was checked when it was sent: what is on hand now may already count it (a consume that went through).
  const problem = action && !unresolved ? quantityProblem(quantity, { serialized, max }) : null;
  const unnamedLocation = t('inventory.unnamedLocation');
  const matchingLocations = useMemo(() => searchLocations(locationQuery, locations, unnamedLocation), [locationQuery, locations, unnamedLocation]);

  const shownLocations = useMemo(() => {
    const shown = matchingLocations.slice(0, RETURN_LOCATIONS_SHOWN);
    const selected = locations.find((location) => location.Id === targetLocation);

    return selected && !shown.some((location) => location.Id === selected.Id) ? [selected, ...shown] : shown;
  }, [matchingLocations, locations, targetLocation]);

  if (!action) return null;
  const title = action.kind === 'usage' ? t('inventory.member.usage_title') : action.kind === 'issue' ? t('inventory.member.issue_title') : t('inventory.member.return_title');
  const canSend = !busy && (unresolved || (problem === null && (action.kind !== 'return' || targetLocation !== '') && (action.kind !== 'issue' || !!userId)));
  // While an attempt may have been recorded, the entry stays as it was sent (and while one is sending).
  const frozen = busy || unresolved;
  const hiddenLocations = Math.max(0, matchingLocations.length - RETURN_LOCATIONS_SHOWN);

  /** The entry on screen; a held one is resent exactly as it went (its revision and request id included). */
  const entryToSend = (sendQuantity: number): SentEntry => {
    if (held) return held;
    const trimmed = note.trim() || null;

    if (action.kind === 'usage') return { kind: 'usage', input: { requestId, itemId: action.itemId, locationId: action.locationId, quantity: sendQuantity, lotId: action.lotId ?? null, note: trimmed } };

    if (action.kind === 'issue')
      return { kind: 'issue', input: { RequestId: requestId, ItemId: action.itemId, AssetId: action.assetId ?? null, FromLocationId: action.locationId, Quantity: sendQuantity, UserId: userId, Note: trimmed } };

    return {
      kind: 'return',
      input: { RequestId: requestId, IssuanceId: action.issuance.Id, Revision: action.issuance.Revision, ToLocationId: targetLocation, Quantity: sendQuantity, Condition: condition, Note: trimmed },
    };
  };

  const submit = async () => {
    if (!canSend || quantity === null || actionKey === null) return;
    setBusy(true);
    setError(null);
    const entry = entryToSend(quantity);
    const outcome = await send(entry);
    const store = useInventoryStore.getState();

    setBusy(false);

    if (!outcome.ok) {
      setError(inventoryWriteMessage(t, outcome));

      if (mayHaveBeenRecorded(outcome)) store.holdUnresolvedWrite(actionKey, entry);
      else store.releaseUnresolvedWrite(actionKey);

      return;
    }

    store.releaseUnresolvedWrite(actionKey);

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
