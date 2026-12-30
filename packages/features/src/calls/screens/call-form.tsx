import { isApiError } from '@resgrid/api';
import { REDACTION_VALUE, useFeatureFlag } from '@resgrid/auth';
import { useCapability } from '@resgrid/config';
import { useCallDetailStore, useCallsStore, useCustomMapsStore, usePoisStore, useRoutesStore, useRunCardsStore } from '@resgrid/data';
import { useUnsavedChanges } from '@resgrid/features/auth-ui/hooks/use-unsaved-changes';
import { goBackOr, homeHref } from '@resgrid/features/auth-ui/lib/navigation';
import { ProtectedLabel, ProtectedRevealBar } from '@resgrid/features/data-protection';
import { useDepartmentTimeZone } from '@resgrid/features/department-config';
import { AiDestinationAdviceCard } from '@resgrid/features/pois/components/ai-destination-advice-card';
import { type DestinationFillState, pickedDestinationByHand } from '@resgrid/features/pois/lib/destination-fill';
import { useTranslation } from '@resgrid/i18n';
import { type CallQuickTemplateResultData, type CallRoutePlanResultData, type NewCallFieldKey, NewCallFieldKeys, type PoiResultData, type UdfFieldValueInput } from '@resgrid/models';
import {
  Button,
  ButtonText,
  DateTimeField,
  Input,
  InputField,
  KeyboardAwareScrollView,
  Loading,
  Pressable,
  ScreenHeader,
  Spinner,
  Switch,
  Text,
  Textarea,
  TextareaInput,
  useFormFactor,
  useThemeColors,
  useToast,
  ZeroState,
} from '@resgrid/ui';
import { useRouter } from 'expo-router';
import { Building2, ChevronDown, LocateFixed, MapPin, Search, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CallContactPicker } from '../components/call-form/contact-picker';
import { CallDestinationFields } from '../components/call-form/destination-fields';
import { destinationPoiLabel, DestinationPoiPicker } from '../components/call-form/destination-poi-picker';
import { CallTemplatesModal, LinkedCallModal, ProtocolSelectorModal } from '../components/call-form/form-pickers';
import { IndoorLocationPicker } from '../components/call-form/indoor-location-picker';
import { LocationPoiPicker } from '../components/call-form/location-poi-picker';
import { RoutePlanField } from '../components/call-form/route-plan-picker';
import { UdfFields } from '../components/call-form/udf-fields';
import { DispatchSelectionModal, summarizeDispatchSelection } from '../components/dispatch-selection';
import { OfflineCallBanner } from '../components/offline-call-banner';
import { OptionChips } from '../components/option-chips';
import { QueuedCallBadge } from '../components/queued-call-badge';
import { type ContactPickerProps, useCallFormHookPoints } from '../hook-points';
import { useCallTemplates, useDispatchRecipients, useNewCallFieldPolicy } from '../hooks/use-call-form-data';
import { useCallPermissions } from '../hooks/use-call-permissions';
import { CALL_SHORTCUTS_AVAILABLE, useCallShortcuts } from '../hooks/use-call-shortcuts';
import { useCallUdfFields } from '../hooks/use-call-udf-fields';
import { useIsOnline } from '../hooks/use-connectivity';
import { useDispatchBoardOverlay } from '../hooks/use-dispatch-board-overlay';
import { useSectionScroll } from '../hooks/use-section-scroll';
import {
  applyCallTemplate,
  applyIndoorLocation,
  applyLocationPoi,
  applyRoutePlan,
  callDispatchSelection,
  type CallFormEditContext,
  type CallFormErrorKey,
  type CallFormPickers,
  type CallFormValues,
  callToFormValues,
  coordinateFieldErrors,
  createRequestToFormValues,
  effectiveLocationPoi,
  emptyCallFormValues,
  fieldsHoldPoint,
  firstErrorSection,
  freeDestinationPoint,
  hasFreeDestination,
  isUdfFieldShown,
  locationLookupKey,
  type LocationPoiRef,
  NO_INDOOR_LOCATION,
  parseCoordinateFields,
  parseCoordinates,
  parseLatitude,
  parseLongitude,
  type PickedIndoorLocation,
  syncWithheldEditFields,
  toCoordinateFields,
  toCreateCallRequest,
  toDestinationFields,
  toUpdateCallRequest,
  validateCallForm,
  withDestinationPoi,
  type WithheldEditField,
  withheldEditFields,
  withheldFormFields,
} from '../lib/call-form';
import { type GeocodeLookup, isWhat3WordsFormat, lookupAddress, lookupAddressAt, lookupPlusCode, lookupWhat3Words } from '../lib/call-geocoding';
import { defaultPriorityId, priorityOptions } from '../lib/call-priority';
import { callHasRoute } from '../lib/call-route';
import { MIN_DISPATCH_LEAD_MINUTES } from '../lib/call-schedule';
import { CallState } from '../lib/call-time';
import { shownDispatchLists } from '../lib/dispatch-selection';
import { areAllDispatchListsHidden, describeCallFields } from '../lib/field-policy';
import { type IndoorLocationNames, indoorLocationNames } from '../lib/indoor-location';
import { getMissingCallFieldsFromRefusal } from '../lib/server-refusal';
import { PENDING_CALLS_ROUTE } from '../routes';

export interface CallFormLocation {
  latitude: number;
  longitude: number;
}

export interface CallFormScreenProps {
  mode: 'create' | 'edit';
  /** Edit: the server call id. */
  callId?: string;
  /** Create: correct this rejected queued call (client GUID) instead of creating a new one. */
  correctLocalId?: string;
  /** Replaces the map preview of the location section (default: the app's `StaticLocationMap` hook point). */
  mapSlot?: (location: CallFormLocation | null, onPick: (location: CallFormLocation) => void) => React.ReactNode;
  /** After a successful save (default: navigate back; a call saved as Pending opens the pending queue). */
  onDone?: () => void;
  /** Create: what the blank form starts with (a call started from a dispatcher desk conversation: its text and sender). */
  prefill?: Partial<CallFormValues>;
  /** Create: told once the new call is saved (`callId` when it reached the server, null while it waits offline). */
  onCreated?: (created: CallFormCreated) => void;
}

/** A call the create form saved: the outbox id, and the server's call id once it was sent. */
export interface CallFormCreated {
  localId: string;
  callId: string | null;
  outcome: 'sent' | 'queued';
}

const NO_WITHHELD_FIELDS = new Set<WithheldEditField>();

/** Fields a quick create shows even when the policy does not require them. */
const QUICK_FIELDS = new Set<NewCallFieldKey>([NewCallFieldKeys.Address, NewCallFieldKeys.Geolocation, NewCallFieldKeys.Note]);

/** The errors the latitude and longitude fields show: each value's own, and the department's "location required". */
const COORDINATE_ERROR_KEYS: readonly CallFormErrorKey[] = ['latitude', 'longitude', NewCallFieldKeys.Geolocation];

/** The errors a destination picked on the map or from a route fixes. */
const DESTINATION_ERROR_KEYS: readonly CallFormErrorKey[] = ['destinationLatitude', 'destinationLongitude', NewCallFieldKeys.DestinationPoi];

type LookupKind = 'address' | 'what3words' | 'plusCode' | 'reverse';

/** Starting values from `initial`, with what the form already holds for a field kept. */
const mergeUdfValues = (initial: readonly UdfFieldValueInput[], current: readonly UdfFieldValueInput[]): UdfFieldValueInput[] => [
  ...initial.filter((value) => !current.some((entry) => entry.UdfFieldId === value.UdfFieldId)),
  ...current,
];

/**
 * Create / edit a call for every variant (omni-plan §7.10, Dispatch baseline + Unit location fields): templates, contact
 * picker, linked call, protocols, custom fields, run-card recommendation (`calls.runCards`), server geocoding of an
 * address, what3words or plus code, coordinate entry, a map picker, POI destination, scheduling and pending
 * (`calls.queues`; the dispatch time also where the policy requires one), honouring the department's new-call field policy — which also holds the save back until it has
 * loaded. `calls.create` `quick` shows the core fields plus whatever the policy requires; `full` shows everything the
 * policy allows. An edit adds protocols and a linked call (EditCall keeps the ones the call has), resends only a newly
 * picked dispatch time, can tell resources taken off the call, and leaves the fields the policy hides as stored. The
 * policy can hide each recipient list of Dispatch To; with all four hidden the form offers only an optional All Call
 * (off: create pages nobody, edit keeps the recipients; on: everyone).
 *
 * Offline (plan §8.5): creating goes through the outbox — the call is saved on the device as "Queued — not dispatched
 * yet" (no number, nobody paged) and sent on reconnect; a refused call stays in Pending sync and opens here for
 * correction under the same client GUID. Editing and the location lookups need a connection.
 */
export default function CallFormScreen({ mode, callId, correctLocalId, mapSlot, onDone, prefill, onCreated }: CallFormScreenProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const colors = useThemeColors();
  const timeZone = useDepartmentTimeZone();
  const calls = useCapability('calls');
  const runCardsFlag = useFeatureFlag('Dispatch.RunCards');
  const runCardPreview = useRunCardsStore((state) => state.recommendation);
  const { isDesktop } = useFormFactor();
  const isOnline = useIsOnline();
  const policy = useNewCallFieldPolicy();
  const hookPoints = useCallFormHookPoints();
  const isEdit = mode === 'edit';
  const isFull = isEdit || calls.create === 'full';
  const { templates } = useCallTemplates(!isEdit && isFull);
  const { recipients } = useDispatchRecipients(isFull || policy.isRequired(NewCallFieldKeys.DispatchList));
  const udf = useCallUdfFields(isFull, isEdit ? callId : undefined);

  const callPriorities = useCallsStore((state) => state.callPriorities);
  const callTypes = useCallsStore((state) => state.callTypes);
  const destinationPois = useCallsStore((state) => state.destinationPois);
  const isDestinationPoi = useCallback((poiId: number) => destinationPois.some((poi) => poi.PoiId === poiId), [destinationPois]);
  // Core M0322: any of the department's POIs can be the call location; the routes a call may run.
  const allPois = usePoisStore((state) => state.pois);
  const allPoisLoading = usePoisStore((state) => state.loading.pois === true);
  const allPoisFailed = usePoisStore((state) => !!state.errors.pois);
  const callRoutePlans = useRoutesStore((state) => state.callRoutePlans);
  const hasFacilityMaps = useCustomMapsStore((state) => state.customMaps.length > 0 || state.indoorMaps.length > 0);
  const fetchCallFormData = useCallsStore((state) => state.fetchCallFormData);
  const createCall = useCallsStore((state) => state.createCall);
  const correctQueuedCall = useCallsStore((state) => state.correctQueuedCall);
  const [correctingId, setCorrectingId] = useState<string | undefined>(correctLocalId);
  const queuedCall = useCallsStore((state) => (correctingId ? state.queuedCalls[correctingId] : undefined));
  const detail = useCallDetailStore((state) => (callId ? state.details[callId] : undefined));
  const permissions = useCallPermissions(isEdit ? detail?.call : null);
  const fetchCallDetail = useCallDetailStore((state) => state.fetchCallDetail);
  const updateCall = useCallDetailStore((state) => state.updateCall);

  const priorities = useMemo(() => priorityOptions(callPriorities), [callPriorities]);
  const [values, setValues] = useState<CallFormValues>(() => ({ ...emptyCallFormValues(defaultPriorityId(callPriorities)), ...(mode === 'create' ? prefill : undefined) }));
  // A prefilled name or nature is not the dispatcher's own typing: the department's default priority still applies.
  const prefilledText = useRef({ name: mode === 'create' ? (prefill?.name ?? '') : '', nature: mode === 'create' ? (prefill?.nature ?? '') : '' });
  // A priority the prefill brought, the dispatcher picked or a template set is kept: a later read of the priorities never
  // puts the department default back over it.
  const priorityChosen = useRef(mode === 'create' && prefill?.priority !== undefined && prefill.priority !== null);
  // The save button is at the bottom of a form several screens long: a refused save scrolls up to the first field to fix.
  const { scrollRef, trackSection, scrollToSection } = useSectionScroll();
  const [errors, setErrors] = useState<Partial<Record<CallFormErrorKey, string>>>({});
  const [missingUdf, setMissingUdf] = useState<string[]>([]);
  // "Suggest and fill" for this form's session: kept here, so a pick or clear by hand outlives the destination field
  // (switching the destination kind, or the field hidden and shown again, remounts it).
  const destinationFill = useRef<DestinationFillState | null>(null);
  // The form's latest values, read when a lookup answers (a pick, a clear or an edit may have come first).
  const latestValues = useRef(values);

  useEffect(() => {
    latestValues.current = values;
  }, [values]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lookup, setLookup] = useState<LookupKind | null>(null);
  const [open, setOpen] = useState<null | 'dispatch' | 'templates' | 'linked' | 'protocols' | 'contact' | 'location' | 'destination' | 'locationPoi' | 'destinationMap' | 'indoor'>(null);
  // Set once the form holds what it starts from (the call, the refused request, or a blank form).
  const [startedFrom, setStartedFrom] = useState<'blank' | 'source' | null>(() => (!isEdit && !correctLocalId ? 'blank' : null));
  const [initialDispatchOnUtc, setInitialDispatchOnUtc] = useState('');
  const [udfApplied, setUdfApplied] = useState(false);
  // Edit: set once this screen's own read of the call has finished, so the form never starts from a cached copy. A read
  // that failed leaves that copy in the store: saving from it would undo what others changed, so it offers a retry.
  const [detailRead, setDetailRead] = useState(false);
  const [detailReadFailed, setDetailReadFailed] = useState(false);
  // The primary contact picked here, so the form can name it (an edit names the call's own from the call).
  const [pickedContact, setPickedContact] = useState<{ contactId: string; name: string } | null>(null);

  const readDetail = useCallback(
    async (options?: { bypassCache?: boolean }) => {
      if (!callId) return;
      setDetailRead(false);
      setDetailReadFailed(false);

      try {
        await fetchCallDetail(callId, options);
        // The store reports a failed read in its slice; it never throws one.
        setDetailReadFailed(!!useCallDetailStore.getState().errors.detail);
      } finally {
        setDetailRead(true);
      }
    },
    [callId, fetchCallDetail]
  );

  useEffect(() => {
    void fetchCallFormData();
    // Cached copies answer at once (both stores persist them); the Location POI and Route pickers show once they have entries.
    void usePoisStore.getState().fetchPois();
    void useRoutesStore.getState().fetchCallRoutePlans();

    if (isEdit) void readDetail();
  }, [fetchCallFormData, isEdit, readDetail]);

  // Start from the call (edit, hidden fields included) or the refused request (correction) once it is available. An
  // edit waits for the call's dispatches: the form saves its selection as the call's dispatch list, so a form started
  // without them would un-dispatch everyone on save.
  useEffect(() => {
    if (startedFrom === 'source') return;

    if (isEdit && detailRead && !detailReadFailed && detail?.call && detail.extraData) {
      const start = callToFormValues(detail.call, detail.extraData.Dispatches ?? [], { types: callTypes });

      setValues(start);
      setInitialDispatchOnUtc(start.dispatchOnUtc);
      setStartedFrom('source');
    } else if (!isEdit && queuedCall) {
      setValues(createRequestToFormValues(queuedCall.request));
      setStartedFrom('source');
    } else if (startedFrom === 'blank' && callPriorities.length > 0 && !priorityChosen.current) {
      setValues((current) =>
        (current.name && current.name !== prefilledText.current.name) || (current.nature && current.nature !== prefilledText.current.nature) ? current : { ...current, priority: defaultPriorityId(callPriorities) }
      );
    }
  }, [callPriorities, callTypes, detail, detailRead, detailReadFailed, isEdit, queuedCall, startedFrom]);

  // Edit: the fields ADP withheld from the call as last read show locked. A reveal, a conceal or the grant running out
  // re-reads the call (reveal bar) and the form follows: newly readable fields fill in, newly withheld ones empty again.
  const detailCall = detail?.call;
  const withheld = useMemo(() => (isEdit && detailCall ? withheldEditFields(detailCall) : NO_WITHHELD_FIELDS), [detailCall, isEdit]);
  const isWithheld = (key: keyof CallFormValues): boolean => [...withheld].some((field) => withheldFormFields(field).some((formField) => formField === key));
  const formWithheld = useRef<ReadonlySet<WithheldEditField> | null>(null);

  useEffect(() => {
    if (!isEdit || startedFrom !== 'source' || !detailRead || !detailCall) return;
    const previous = formWithheld.current ?? withheld;

    formWithheld.current = withheld;
    setValues((current) => syncWithheldEditFields(current, detailCall, previous));
  }, [detailCall, detailRead, isEdit, startedFrom, withheld]);

  // Custom fields start at their defaults (or, on an edit, what the call stores) once the form has its values.
  useEffect(() => {
    if (udfApplied || !startedFrom || !udf.initialValues) return;
    const initial = udf.initialValues;

    setValues((current) => ({ ...current, udfValues: mergeUdfValues(initial, current.udfValues) }));
    setUdfApplied(true);
  }, [startedFrom, udf.initialValues, udfApplied]);

  /** A change the dispatcher made (typed, picked or looked up), unlike what the form fills in by itself: leaving then asks. */
  const [isEdited, setIsEdited] = useState(false);
  const unsaved = useUnsavedChanges(isEdited);

  const edit = useCallback((change: CallFormValues | ((current: CallFormValues) => CallFormValues)) => {
    setIsEdited(true);
    setValues(change);
  }, []);

  const set = useCallback(
    <K extends keyof CallFormValues>(key: K, value: CallFormValues[K]) => {
      edit((current) => ({ ...current, [key]: value }));
      setErrors((current) => {
        if (!(key in current)) return current;
        const next = { ...current };

        delete next[key as CallFormErrorKey];

        return next;
      });
    },
    [edit]
  );

  /** Drops the errors of fields the form or the dispatcher has just filled in. */
  const clearErrors = useCallback((keys: readonly CallFormErrorKey[]) => {
    setErrors((current) => {
      if (!keys.some((key) => key in current)) return current;
      const next = { ...current };

      for (const key of keys) delete next[key];

      return next;
    });
  }, []);

  /** A point the form filled in itself (map, lookup, contact) is a valid one: the coordinate errors no longer apply. */
  const clearCoordinateErrors = useCallback(() => clearErrors(COORDINATE_ERROR_KEYS), [clearErrors]);

  const show = (key: NewCallFieldKey): boolean => policy.isVisible(key) && (isFull || QUICK_FIELDS.has(key) || policy.isRequired(key));
  // A hide-only field (a switch, one recipient list) is never required, so it never gets a marker.
  const req = (key: NewCallFieldKey): string => (policy.isRequired(key) ? ' *' : '');
  const showContactFields = show(NewCallFieldKeys.ContactName) || show(NewCallFieldKeys.ContactInfo);
  const showContactPicker = show(NewCallFieldKeys.PrimaryContact);
  // The recipient lists the department shows; with none, the form offers only an optional All Call (any variant, any
  // create mode: the call must never go up blank, which Core reads as "everyone").
  const dispatchLists = useMemo(() => shownDispatchLists(policy.isVisible), [policy]);
  const allCall = areAllDispatchListsHidden(policy);
  // Core M0322: the Location POI picker follows the location fields (never while ADP withholds the location) and shows once
  // the department has POIs or the call has one; `destinationPoi` governs the whole Destination section; the Route picker
  // has no policy key and shows when the department has a route a call may run (or the call runs one).
  // An edit keeps the pickers of what the call has, so clearing one is sent even when no list has loaded.
  const callHadLocationPoi = isEdit && (detailCall?.LocationPoiId ?? 0) > 0;
  const callHadRoute = isEdit && callHasRoute(detailCall);

  const locationPoiShown =
    (show(NewCallFieldKeys.Address) || show(NewCallFieldKeys.Geolocation)) && !isWithheld('address') && !isWithheld('latitude') && (allPois.length > 0 || values.locationPoi !== null || callHadLocationPoi);

  const destinationShown = show(NewCallFieldKeys.DestinationPoi);
  const routeShown = isFull && (callRoutePlans.length > 0 || values.routePlanId !== null || callHadRoute);
  // The indoor location (a room of an indoor map or a region of a custom map) follows the policy, and shows once the
  // department has facility maps, the call has one, or the department requires it.
  const indoorAllowed = show(NewCallFieldKeys.IndoorLocation);
  const indoorShown = indoorAllowed && (hasFacilityMaps || values.indoorMapZoneId !== null || (isEdit && !!detailCall?.IndoorMapZoneId) || policy.isRequired(NewCallFieldKeys.IndoorLocation));

  const pickers: CallFormPickers = {
    protocols: show(NewCallFieldKeys.Protocols),
    linkedCall: show(NewCallFieldKeys.LinkedCall),
    udf: isFull && udf.fields !== null && udfApplied,
    contact: showContactPicker,
    dispatchList: show(NewCallFieldKeys.DispatchList),
    mapPage: show(NewCallFieldKeys.MapPage),
    allCall,
    locationPoi: locationPoiShown,
    freeDestination: destinationShown,
    route: routeShown,
    indoorLocation: indoorShown,
  };

  // The department's facility maps are read when the form may offer the indoor location (cached copies answer at once).
  useEffect(() => {
    if (!indoorAllowed) return;
    const store = useCustomMapsStore.getState();

    void store.fetchCustomMaps();
    void store.fetchIndoorMaps();
  }, [indoorAllowed]);

  // A stored indoor location is named from the department's maps: its floor's (or custom map layer's) zones.
  const indoorSnapshot = {
    floorById: useCustomMapsStore((state) => state.floorById),
    indoorMapById: useCustomMapsStore((state) => state.indoorMapById),
    customMapById: useCustomMapsStore((state) => state.customMapById),
    customMapLayerById: useCustomMapsStore((state) => state.customMapLayerById),
    indoorMaps: useCustomMapsStore((state) => state.indoorMaps),
    customMaps: useCustomMapsStore((state) => state.customMaps),
  };

  const storedIndoorNames = values.indoorMapZoneId && !values.indoorLocationName ? indoorLocationNames(indoorSnapshot, values.indoorMapZoneId, values.indoorMapFloorId) : null;
  const indoorToName = indoorShown && values.indoorMapZoneId && !values.indoorLocationName && !storedIndoorNames ? (values.indoorMapFloorId ?? '') : '';

  useEffect(() => {
    if (!indoorToName || !isOnline) return;

    void (async () => {
      await useCustomMapsStore.getState().fetchIndoorFloor(indoorToName);

      // Not an indoor floor: a custom map layer, whose regions are the zones.
      if (!useCustomMapsStore.getState().floorById[indoorToName]) await useCustomMapsStore.getState().fetchCustomMapLayer(indoorToName);
    })();
  }, [indoorToName, isOnline]);

  const formatIndoorName = useCallback(({ zone, map }: IndoorLocationNames): string => (map ? t('maps.facility.feature_address', { name: zone || t('maps.zone'), map }) : zone || t('maps.zone')), [t]);
  const indoorLabel = values.indoorLocationName || (storedIndoorNames ? formatIndoorName(storedIndoorNames) : values.indoorMapZoneId ? t('calls.indoor_location_unnamed') : '');

  // The point the latitude and longitude fields give (what the save sends).
  const location = useMemo<CallFormLocation | null>(() => {
    const parsed = parseCoordinateFields(values.latitude, values.longitude);

    return parsed.ok ? { latitude: parsed.latitude, longitude: parsed.longitude } : null;
  }, [values.latitude, values.longitude]);

  // Typed coordinates reach the map when the dispatcher places them: while they type, the map holds the point it showed.
  // A point from a lookup, the map picker, a contact or the call itself goes on the map at once (nothing held).
  const [heldMapPoint, setHeldMapPoint] = useState<{ point: CallFormLocation | null } | null>(null);
  const coordinatesBlank = !values.latitude.trim() && !values.longitude.trim();
  const mapLocation = coordinatesBlank ? null : heldMapPoint ? heldMapPoint.point : location;
  // Dispatch's nearest-unit board on the location picker's map (asked for only while the picker is open).
  const boardOverlay = useDispatchBoardOverlay(location, recipients.groups, open === 'location');

  /**
   * Fills a blank address for a point (Dispatch: a typed or picked point never overwrites the address the caller gave); the
   * call's address, or the free destination's.
   */
  const fillBlankAddress = useCallback(
    async (point: CallFormLocation, key: 'address' | 'destinationAddress' = 'address') => {
      if (!isOnline) return;
      // "Looking up the address" and the held lookups belong to the call's location; a destination's runs quietly.
      const isCallAddress = key === 'address';

      if (isCallAddress) setLookup('reverse');

      try {
        const address = await lookupAddressAt(point.latitude, point.longitude);

        // The answer is this point's: it fills the address only while the form still holds that point (a point picked
        // meanwhile has its own lookup) and the address is still blank.
        const holdsPoint = (current: CallFormValues): boolean =>
          key === 'address' ? fieldsHoldPoint(current.latitude, current.longitude, point) : fieldsHoldPoint(current.destinationLatitude, current.destinationLongitude, point);

        if (address) setValues((current) => (current[key].trim() || !holdsPoint(current) ? current : { ...current, [key]: address }));
      } catch {
        // The point is kept either way; the address stays as typed.
      } finally {
        if (isCallAddress) setLookup(null);
      }
    },
    [isOnline]
  );

  /** A spot picked on the map for the free destination: its address only fills a blank one. */
  const pickDestination = useCallback(
    (picked: CallFormLocation & { address?: string }) => {
      edit((current) => ({ ...current, ...toDestinationFields(picked.latitude, picked.longitude), destinationAddress: current.destinationAddress || picked.address || '' }));
      clearErrors(DESTINATION_ERROR_KEYS);

      if (!picked.address) void fillBlankAddress(picked, 'destinationAddress');
    },
    [edit, clearErrors, fillBlankAddress]
  );

  /** A POI picked as the call location: its point and address replace the form's, as a lookup's do. */
  const pickLocationPoi = (poi: PoiResultData) => {
    edit((current) => applyLocationPoi(current, poi));
    clearErrors([...COORDINATE_ERROR_KEYS, NewCallFieldKeys.Address]);
    setHeldMapPoint(null);
    setOpen(null);
  };

  /**
   * A route picked (or cleared): its start fills a blank call location (the address looked up as for a picked point) and its
   * end a missing destination, as the server does on save; what the form holds is never replaced, and clearing the route
   * leaves them.
   */
  const pickRoute = (plan: CallRoutePlanResultData | null) => {
    const applied = applyRoutePlan(values, plan, { location: show(NewCallFieldKeys.Geolocation) && !isWithheld('latitude') && !isWithheld('address'), destination: destinationShown });

    edit(applied.values);

    if (applied.filledLocation) {
      clearCoordinateErrors();
      setHeldMapPoint(null);
      void fillBlankAddress(applied.filledLocation);
    }

    if (applied.filledDestination) clearErrors(DESTINATION_ERROR_KEYS);
  };

  /** A spot picked on the map: its address only fills a blank one. */
  const pickLocation = useCallback(
    (picked: CallFormLocation & { address?: string }) => {
      edit((current) => ({ ...current, ...toCoordinateFields(picked.latitude, picked.longitude), address: current.address || picked.address || '' }));
      clearCoordinateErrors();
      setHeldMapPoint(null);

      if (!picked.address) void fillBlankAddress(picked);
    },
    [edit, clearCoordinateErrors, fillBlankAddress]
  );

  /** A room picked (search or map): the call's indoor location, and the call goes to the room. */
  const pickIndoorLocation = useCallback(
    (picked: PickedIndoorLocation) => {
      edit((current) => applyIndoorLocation(current, picked));
      clearErrors([...COORDINATE_ERROR_KEYS, NewCallFieldKeys.Address, NewCallFieldKeys.IndoorLocation]);
      setHeldMapPoint(null);
    },
    [edit, clearErrors]
  );

  /** An address, what3words or plus code lookup: the place it found replaces the address, as the dispatcher asked. */
  const runLookup = async (kind: Exclude<LookupKind, 'reverse'>) => {
    const text = (kind === 'address' ? values.address : kind === 'what3words' ? values.what3words : values.plusCode).trim();

    const messages = {
      address: { required: 'calls.address_required', found: 'calls.address_found', notFound: 'calls.address_not_found', failed: 'calls.geocoding_error' },
      what3words: { required: 'calls.what3words_required', found: 'calls.what3words_found', notFound: 'calls.what3words_not_found', failed: 'calls.what3words_geocoding_error' },
      plusCode: { required: 'calls.plus_code_required', found: 'calls.plus_code_found', notFound: 'calls.plus_code_not_found', failed: 'calls.plus_code_geocoding_error' },
    }[kind];

    if (!text) {
      toast.warning(t(messages.required));

      return;
    }

    if (kind === 'what3words' && !isWhat3WordsFormat(text)) {
      toast.warning(t('calls.what3words_invalid_format'));

      return;
    }

    setLookup(kind);
    const asked = locationLookupKey(values);

    try {
      const result: GeocodeLookup = await (kind === 'address' ? lookupAddress(text) : kind === 'what3words' ? lookupWhat3Words(text) : lookupPlusCode(text));
      const place = result.place;

      // The dispatcher changed the location meanwhile (a map pick, a POI, an edit): the answer is for one no longer there.
      if (locationLookupKey(latestValues.current) !== asked) return;

      if (place) {
        edit((current) => (locationLookupKey(current) === asked ? { ...current, ...toCoordinateFields(place.latitude, place.longitude), address: place.address || current.address } : current));
        clearCoordinateErrors();
        setHeldMapPoint(null);
        toast.success(t(messages.found));
      } else {
        toast.error(t(result.succeeded ? messages.notFound : messages.failed));
      }
    } catch {
      toast.error(t(messages.failed));
    } finally {
      setLookup(null);
    }
  };

  /** A latitude or longitude being typed: the map keeps its point until they are placed; a pasted "lat, lon" fills both. */
  const editCoordinate = (key: 'latitude' | 'longitude', text: string) => {
    const pasted = parseCoordinates(text);

    setHeldMapPoint((held) => held ?? { point: mapLocation });

    if (pasted.ok) {
      edit((current) => ({ ...current, ...toCoordinateFields(pasted.latitude, pasted.longitude) }));
      clearCoordinateErrors();
    } else {
      set(key, text);
    }
  };

  /** Leaving a coordinate field: a value that is not decimal degrees in range says so (the other field may still be blank). */
  const checkCoordinate = (key: 'latitude' | 'longitude') => {
    const parse = key === 'latitude' ? parseLatitude(values.latitude) : parseLongitude(values.longitude);
    const error = !parse.ok && parse.reason !== 'empty' ? (key === 'latitude' ? 'calls.latitude_invalid' : 'calls.longitude_invalid') : undefined;

    setErrors((current) => ({ ...current, [key]: error }));
  };

  /** Places the typed point on the map, and looks up its address only when the dispatcher has not given one. */
  const placeOnMap = () => {
    const fieldErrors = coordinateFieldErrors(values.latitude, values.longitude);

    setErrors((current) => ({ ...current, latitude: fieldErrors.latitude, longitude: fieldErrors.longitude }));

    if (!location) return;
    setHeldMapPoint(null);

    if (!values.address.trim()) void fillBlankAddress(location);
  };

  const applyTemplate = (template: CallQuickTemplateResultData) => {
    if (priorities.some((priority) => priority.id === template.CallPriority)) priorityChosen.current = true;
    edit((current) =>
      applyCallTemplate(
        current,
        template,
        priorities.map((priority) => priority.id)
      )
    );
    toast.success(t('calls.templates.applied'));
  };

  // Cancel, Escape and a save go back to where the form was opened from. Opened with no history (a deep link or a web
  // reload — New Call is a Dispatch menu entry, so the app bar shows the menu, not back), they go home, not nowhere.
  const leave = () => goBackOr(homeHref());

  const done = (outcome: 'saved' | 'pending' = 'saved') => {
    unsaved.release();

    if (onDone) onDone();
    // Saved for later: show the queue it now waits in (Dispatch).
    else if (outcome === 'pending' && calls.queues) router.replace(PENDING_CALLS_ROUTE);
    else leave();
  };

  const editContext = useMemo<CallFormEditContext | null>(
    () => (isEdit && detail?.call ? { call: detail.call, storedProtocolCount: detail.extraData ? (detail.extraData.Protocols?.length ?? 0) : null, initialDispatchOnUtc } : null),
    [detail, initialDispatchOnUtc, isEdit]
  );

  const udfLabel = (fieldId: string): string => {
    const field = udf.fields?.find((entry) => entry.UdfFieldId === fieldId);

    return field ? field.Label || field.Name : fieldId;
  };

  const submit = async () => {
    if (isSubmitting) return;

    if (isEdit && !isOnline) {
      toast.error(t('calls.edit.offline'));

      return;
    }

    // The policy reads as "nothing required" until it lands; hold the save back rather than skip every requirement.
    if (!policy.isLoaded) {
      toast.error(t('calls.field_policy_loading'));

      return;
    }

    const validation = validateCallForm(values, {
      policy,
      udfFields: pickers.udf ? udf.fields : null,
      validPriorityIds: priorities.map((priority) => priority.id),
      validTypeNames: callTypes.map((type) => type.Name),
      edit: editContext,
    });

    setErrors(validation.errors);
    setMissingUdf(validation.missingUdfFields);

    if (!validation.isValid) {
      const missing = [...validation.missingPolicyFields, ...validation.missingUdfFields.map(udfLabel)];

      if (missing.length > 0) toast.error(t(isEdit ? 'calls.required_fields_missing_edit' : 'calls.required_fields_missing', { fields: describeCallFields(missing, t) }));
      else if (validation.dispatchTooSoon) toast.error(t('calls.dispatch_on_too_soon', { minutes: MIN_DISPATCH_LEAD_MINUTES }));
      else toast.error(t('calls.validation.fix_errors'));

      scrollToSection(firstErrorSection(validation.errors));

      return;
    }

    setIsSubmitting(true);

    try {
      if (isEdit && callId && editContext) {
        await updateCall(toUpdateCallRequest(callId, values, pickers, { edit: editContext, isVisible: policy.isVisible }));
        toast.success(t('call_detail.update_call_success'));
        done();

        return;
      }

      const request = toCreateCallRequest(values, pickers);

      if (correctingId) {
        const result = await correctQueuedCall(correctingId, request);

        if (result?.outcome === 'rejected') {
          // Refused again: the form stays open on it, as after the first refusal.
          toast.error(t('calls.queued.rejected_on_create'));
        } else if (result) {
          toast.success(t('calls.queued.resubmitted'));
          // The corrected call is the one this form created (a desk item links it through this, as after a direct create).
          const syncedCallId = useCallsStore.getState().syncedCalls[correctingId]?.callId ?? null;
          onCreated?.({ localId: correctingId, callId: syncedCallId, outcome: syncedCallId ? 'sent' : 'queued' });
          done();
        } else {
          toast.error(t('calls.queued.correction_failed'));
        }

        return;
      }

      const result = await createCall(request);

      if (result.outcome === 'sent') {
        toast.success(t(values.isPending ? 'calls.pending_saved' : 'calls.create_success'));
        onCreated?.({ localId: result.id, callId: useCallsStore.getState().syncedCalls[result.id]?.callId ?? null, outcome: 'sent' });
        done(values.isPending ? 'pending' : 'saved');
      } else if (result.outcome === 'queued') {
        toast.info(t('calls.queued.created_offline'));
        onCreated?.({ localId: result.id, callId: null, outcome: 'queued' });
        done();
      } else {
        // Refused: it stays in Pending sync; keep the form open on it for correction.
        setStartedFrom('source');
        setCorrectingId(result.id);
        toast.error(t('calls.queued.rejected_on_create'));
      }
    } catch (error) {
      // The server refuses an edit that would leave a required field blank and names the fields (it also sees what this
      // form cannot, such as the links already on the call).
      const missingOnServer = isApiError(error) ? getMissingCallFieldsFromRefusal(error) : null;

      if (missingOnServer) toast.error(t(isEdit ? 'calls.required_fields_missing_edit' : 'calls.required_fields_missing', { fields: describeCallFields(missingOnServer, t) }));
      else toast.error(isEdit ? t('call_detail.update_call_error') : t('calls.create_error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  useCallShortcuts({
    onBack: () => {
      if (open === null) leave();
    },
    onSubmit: () => {
      if (open === null) void submit();
    },
  });

  if (!isEdit && !permissions.canCreate) {
    return <ZeroState isError heading={t('calls.create_not_allowed')} description={t('calls.create_not_allowed_description')} testID="call-form-not-allowed" />;
  }

  if (isEdit && startedFrom !== 'source') {
    return detailRead && (detailReadFailed || !(detail?.call && detail.extraData)) ? (
      <ZeroState isError heading={t('calls.edit_load_error')} onRetry={() => readDetail({ bypassCache: true })} retryTestID="call-form-load-retry" testID="call-form-load-error" />
    ) : (
      <Loading text={t('call_detail.loading')} />
    );
  }

  // Opened from a link or a stale screen: the server would refuse the edit (rights, someone else's call, a closed call).
  if (isEdit && !permissions.canEdit) {
    return <ZeroState isError heading={t('calls.edit_not_allowed')} description={t('calls.edit_not_allowed_description')} testID="call-form-edit-not-allowed" />;
  }

  const title = isEdit ? t('calls.edit_call') : correctingId ? t('calls.queued.correct_title') : t('calls.new_call');
  const runCardsAvailable = calls.runCards && runCardsFlag && !!hookPoints.RunCardRecommendation;
  const selectedDestination = values.destinationPoiId === null ? undefined : destinationPois.find((poi) => poi.PoiId === values.destinationPoiId);
  // A destination no longer on the department's list still shows what the call stores.
  const destinationLabel = values.destinationPoiId === null ? null : selectedDestination ? destinationPoiLabel(selectedDestination) : detail?.call?.DestinationName || `#${values.destinationPoiId}`;
  // The location POI the save links (null once the point moved off it), named from the department's list when known.
  const linkedLocationPoi = effectiveLocationPoi(values);

  const locationPoiName = (poi: LocationPoiRef): string => {
    const listed = allPois.find((entry) => entry.PoiId === poi.poiId);

    return (listed ? destinationPoiLabel(listed) : '') || poi.name || `#${poi.poiId}`;
  };

  const ContactPicker: React.ComponentType<ContactPickerProps> = hookPoints.ContactPicker ?? CallContactPicker;
  const RunCardRecommendation = hookPoints.RunCardRecommendation;
  const { LocationPicker, StaticLocationMap } = hookPoints;
  const isPendingCall = isEdit ? detail?.call?.State === CallState.Pending : values.isPending;
  // Like "Everyone", All Call is not offered for a pending call: the dispatcher who sends it picks its recipients.
  const allCallOffered = allCall && !isPendingCall;
  const canSchedule = calls.queues && isFull;
  const pendingSwitchShown = canSchedule && !isEdit && policy.isVisible(NewCallFieldKeys.PendingCall);
  // An app without the queues offers no scheduling, except where the policy requires a dispatch time: hidden, no call could be saved.
  const scheduleShown = isEdit ? canSchedule && policy.isVisible(NewCallFieldKeys.DispatchOn) : canSchedule ? show(NewCallFieldKeys.DispatchOn) : policy.isRequired(NewCallFieldKeys.DispatchOn);
  const storedContactName = isEdit && values.contactId ? detail?.call?.Contacts?.find((contact) => contact.ContactId === values.contactId)?.Name : undefined;

  const linkedContactName = !values.contactId
    ? null
    : storedContactName === REDACTION_VALUE
      ? // Withheld as last read (a conceal re-read the call): the name picked while revealed must not stay on screen.
        t('data_protection.protected_value')
      : pickedContact?.contactId === values.contactId
        ? pickedContact.name
        : storedContactName || null;

  const attachedProtocols = isEdit ? (detail?.extraData?.Protocols ?? []) : [];
  const submitLabel = isEdit ? t('common.save') : correctingId ? t('calls.queued.resubmit') : values.isPending ? t('calls.save_pending_call') : t('calls.create');

  const lookupButton = (kind: Exclude<LookupKind, 'reverse'>, label: string, value: string, testID: string) => (
    <Button
      variant="outline"
      size="sm"
      className="ml-2"
      onPress={() => void runLookup(kind)}
      isDisabled={!isOnline || lookup !== null || !value.trim()}
      accessibilityLabel={label}
      accessibilityState={{ busy: lookup === kind }}
      testID={testID}
    >
      {lookup === kind ? (
        <Spinner size="small" />
      ) : (
        <View>
          <Search size={16} color={colors.icon} />
        </View>
      )}
    </Button>
  );

  const textField = (
    key: keyof CallFormValues,
    label: string,
    options: {
      placeholder?: string;
      errorKey?: CallFormErrorKey;
      multiline?: boolean;
      testID: string;
      keyboardType?: 'default' | 'numbers-and-punctuation';
      /** Enter (and, unless `commitOnBlur` is false, leaving the field). */
      onCommit?: () => void;
      commitOnBlur?: boolean;
      /** Enter, in place of `onCommit`. */
      onSubmit?: () => void;
      /** Replaces setting the value as typed. */
      onChange?: (text: string) => void;
      action?: React.ReactNode;
    }
  ) => {
    // Withheld by ADP: locked until revealed, never the sentinel as text to edit (the save keeps the stored value).
    if (isWithheld(key)) {
      return (
        <View style={styles.field} testID={`${options.testID}-protected`}>
          <Text size="sm" className="mb-1 text-typography-700">
            {label}
          </Text>
          <View className="rounded border border-outline-200 bg-background-50 px-3 py-2" accessible accessibilityLabel={`${label}: ${t('data_protection.protected_value')}`}>
            <ProtectedLabel size="sm" testID={`${options.testID}-protected-label`} />
          </View>
        </View>
      );
    }

    const raw = values[key];
    const value = typeof raw === 'string' ? raw : '';
    const error = options.errorKey ? errors[options.errorKey] : undefined;

    return (
      <View style={styles.field}>
        <Text size="sm" className="mb-1 text-typography-700">
          {label}
        </Text>
        {options.multiline ? (
          <Textarea size="md" isInvalid={!!error}>
            <TextareaInput value={value} onChangeText={(text: string) => set(key, text as CallFormValues[typeof key])} placeholder={options.placeholder} accessibilityLabel={label} testID={options.testID} />
          </Textarea>
        ) : (
          <View style={styles.inputRow}>
            <Input variant="outline" isInvalid={!!error} className="flex-1">
              <InputField
                value={value}
                onChangeText={(text: string) => (options.onChange ? options.onChange(text) : set(key, text as CallFormValues[typeof key]))}
                onBlur={options.commitOnBlur === false ? undefined : options.onCommit}
                onSubmitEditing={options.onSubmit ?? options.onCommit}
                placeholder={options.placeholder}
                keyboardType={options.keyboardType ?? 'default'}
                accessibilityLabel={label}
                testID={options.testID}
              />
            </Input>
            {options.action}
          </View>
        )}
        {error ? (
          <Text size="xs" className="mt-1 text-error-600" testID={`${options.testID}-error`}>
            {t(error, { minutes: MIN_DISPATCH_LEAD_MINUTES })}
          </Text>
        ) : null}
      </View>
    );
  };

  const section = (titleKey: string, children: React.ReactNode, testID: string) => (
    <View style={styles.section} className="bg-background-0" onLayout={(event) => trackSection(testID, event)} testID={testID}>
      <Text className="mb-2 font-semibold text-typography-900" accessibilityRole="header">
        {t(titleKey)}
      </Text>
      {children}
    </View>
  );

  return (
    <View style={styles.screen} className="bg-background-50" testID="call-form-screen">
      {unsaved.dialog}
      <ScreenHeader title={title} onBack={leave} />
      {!isOnline ? isEdit ? <Text className="mx-3 my-2 text-warning-700">{t('calls.edit.offline')}</Text> : <OfflineCallBanner context="form" /> : null}
      {isEdit ? <ProtectedRevealBar onRefresh={() => readDetail({ bypassCache: true })} testID="call-form-reveal-bar" /> : null}
      <KeyboardAwareScrollView ref={scrollRef} contentContainerStyle={StyleSheet.flatten([styles.content, isDesktop ? styles.desktop : null])} keyboardShouldPersistTaps="handled">
        {queuedCall ? (
          <View style={styles.section} className="bg-background-0" testID="call-form-correction">
            <QueuedCallBadge marker={{ localId: queuedCall.localId, state: queuedCall.state }} />
            <Text size="sm" className="mt-2 text-typography-700">
              {queuedCall.state === 'rejected' ? t('calls.queued.rejected_explainer') : t('calls.queued.queued_explainer')}
            </Text>
          </View>
        ) : null}

        {!isEdit && isFull && templates.length > 0
          ? section(
              'calls.templates.title',
              <Button variant="outline" size="sm" className="self-start" onPress={() => setOpen('templates')} accessibilityLabel={t('calls.templates.select')} testID="call-form-templates">
                <ButtonText>{t('calls.templates.select')}</ButtonText>
              </Button>,
              'call-form-templates-section'
            )
          : null}

        {section(
          'calls.call_details',
          <>
            {textField('name', `${t('calls.name')} *`, { placeholder: t('calls.name_placeholder'), errorKey: 'name', testID: 'call-form-name' })}
            {textField('nature', `${t('calls.nature')} *`, { placeholder: t('calls.nature_placeholder'), errorKey: 'nature', multiline: true, testID: 'call-form-nature' })}
            <View style={styles.field}>
              <Text size="sm" className="mb-1 text-typography-700">
                {`${t('calls.priority')} *`}
              </Text>
              <OptionChips
                options={priorities.map((priority) => ({ value: priority.id, label: priority.isLabelKey ? t(priority.label) : priority.label, color: priority.color }))}
                selected={values.priority === null ? [] : [values.priority]}
                onToggle={(id) => {
                  priorityChosen.current = true;
                  set('priority', id);
                }}
                accessibilityLabel={t('calls.priority')}
                testID="call-form-priority"
              />
              {errors.priority ? (
                <Text size="xs" className="text-error-600">
                  {t(errors.priority)}
                </Text>
              ) : null}
            </View>
            {callTypes.length > 0 ? (
              <View style={styles.field}>
                <Text size="sm" className="mb-1 text-typography-700">
                  {`${t('calls.type')} *`}
                </Text>
                <OptionChips
                  options={callTypes.map((type) => ({ value: type.Name, label: type.Name }))}
                  selected={values.type ? [values.type] : []}
                  onToggle={(name) => set('type', values.type === name ? '' : name)}
                  accessibilityLabel={t('calls.type')}
                  testID="call-form-type"
                />
                {errors.type ? (
                  <Text size="xs" className="text-error-600" testID="call-form-type-error">
                    {t(errors.type)}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </>,
          'call-form-basics'
        )}

        {section(
          'calls.call_location',
          <>
            {locationPoiShown ? (
              <View style={styles.field} testID="call-form-location-poi-field">
                <Text size="sm" className="mb-1 text-typography-700">
                  {t('calls.location_poi')}
                </Text>
                <View style={styles.inputRow}>
                  <Pressable
                    onPress={() => setOpen('locationPoi')}
                    accessibilityRole="button"
                    accessibilityLabel={linkedLocationPoi ? `${t('calls.location_poi')}: ${locationPoiName(linkedLocationPoi)}` : t('calls.location_poi_select')}
                    testID="call-form-location-poi"
                    className="flex-1 flex-row items-center rounded border border-outline-300 px-3 py-2"
                  >
                    <Text className={linkedLocationPoi ? 'flex-1 text-typography-900' : 'flex-1 text-typography-500'} numberOfLines={1}>
                      {linkedLocationPoi ? locationPoiName(linkedLocationPoi) : t('calls.location_poi_select')}
                    </Text>
                    <View>
                      <ChevronDown size={16} color={colors.icon} />
                    </View>
                  </Pressable>
                  {values.locationPoi ? (
                    <Button variant="outline" size="sm" className="ml-2" onPress={() => set('locationPoi', null)} accessibilityLabel={t('calls.location_poi_clear')} testID="call-form-location-poi-clear">
                      <View>
                        <X size={16} color={colors.icon} />
                      </View>
                    </Button>
                  ) : null}
                </View>
                {values.locationPoi && !linkedLocationPoi ? (
                  // The point was moved off the POI: the save no longer links the call to it.
                  <Text size="xs" className="mt-1 text-warning-700" testID="call-form-location-poi-moved">
                    {t('calls.location_poi_moved', { name: locationPoiName(values.locationPoi) })}
                  </Text>
                ) : null}
              </View>
            ) : null}
            {show(NewCallFieldKeys.Address)
              ? textField('address', `${t('calls.address')}${req(NewCallFieldKeys.Address)}`, {
                  placeholder: t('calls.address_placeholder'),
                  errorKey: NewCallFieldKeys.Address,
                  testID: 'call-form-address',
                  // Enter searches the address (Dispatch web); leaving the field does not.
                  onCommit: () => (values.address.trim() && isOnline && lookup === null ? void runLookup('address') : undefined),
                  commitOnBlur: false,
                  action: lookupButton('address', t('calls.search_address'), values.address, 'call-form-address-search'),
                })
              : null}
            {show(NewCallFieldKeys.Geolocation) ? (
              <>
                <View style={styles.coordinateRow}>
                  <View style={styles.coordinateCell}>
                    {textField('latitude', `${t('calls.latitude')}${req(NewCallFieldKeys.Geolocation)}`, {
                      placeholder: t('calls.latitude_placeholder'),
                      errorKey: errors.latitude ? 'latitude' : NewCallFieldKeys.Geolocation,
                      keyboardType: 'numbers-and-punctuation',
                      testID: 'call-form-latitude',
                      onChange: (text) => editCoordinate('latitude', text),
                      onCommit: () => checkCoordinate('latitude'),
                    })}
                  </View>
                  <View style={styles.coordinateCellLast}>
                    {textField('longitude', `${t('calls.longitude')}${req(NewCallFieldKeys.Geolocation)}`, {
                      placeholder: t('calls.longitude_placeholder'),
                      errorKey: 'longitude',
                      keyboardType: 'numbers-and-punctuation',
                      testID: 'call-form-longitude',
                      onChange: (text) => editCoordinate('longitude', text),
                      onCommit: () => checkCoordinate('longitude'),
                      onSubmit: placeOnMap,
                    })}
                  </View>
                </View>
                {isWithheld('latitude') ? null : (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mb-2 self-start"
                    onPress={placeOnMap}
                    isDisabled={!values.latitude.trim() || !values.longitude.trim() || lookup === 'reverse'}
                    accessibilityLabel={t('calls.place_on_map')}
                    testID="call-form-place-on-map"
                  >
                    <View style={styles.buttonIcon}>
                      <LocateFixed size={16} color={colors.primary} />
                    </View>
                    <ButtonText>{t('calls.place_on_map')}</ButtonText>
                  </Button>
                )}
              </>
            ) : null}
            {lookup === 'reverse' ? (
              <Text size="xs" className="mb-2 text-typography-500" testID="call-form-looking-up-address">
                {t('calls.looking_up_address')}
              </Text>
            ) : null}
            {show(NewCallFieldKeys.What3Words)
              ? textField('what3words', `${t('calls.what3words')}${req(NewCallFieldKeys.What3Words)}`, {
                  placeholder: t('calls.what3words_placeholder'),
                  errorKey: NewCallFieldKeys.What3Words,
                  testID: 'call-form-w3w',
                  action: lookupButton('what3words', t('calls.search_what3words'), values.what3words, 'call-form-w3w-search'),
                })
              : null}
            {show(NewCallFieldKeys.PlusCode)
              ? textField('plusCode', t('calls.plus_code'), {
                  placeholder: t('calls.plus_code_placeholder'),
                  testID: 'call-form-plus-code',
                  action: lookupButton('plusCode', t('calls.search_plus_code'), values.plusCode, 'call-form-plus-code-search'),
                })
              : null}
            {show(NewCallFieldKeys.Geolocation) && !isWithheld('latitude') ? (
              <>
                {mapSlot ? (
                  <View style={styles.map} testID="call-form-map-slot">
                    {mapSlot(mapLocation, pickLocation)}
                  </View>
                ) : mapLocation && StaticLocationMap ? (
                  <View style={styles.map} testID="call-form-map-preview">
                    <StaticLocationMap
                      latitude={mapLocation.latitude}
                      longitude={mapLocation.longitude}
                      address={values.address || undefined}
                      height={200}
                      onPress={LocationPicker ? () => setOpen('location') : undefined}
                    />
                  </View>
                ) : null}
                {LocationPicker ? (
                  <Button variant="outline" size="sm" className="mb-2 self-start" onPress={() => setOpen('location')} accessibilityLabel={t('calls.select_location')} testID="call-form-pick-location">
                    <View style={styles.buttonIcon}>
                      <MapPin size={16} color={colors.primary} />
                    </View>
                    <ButtonText>{t('calls.select_location')}</ButtonText>
                  </Button>
                ) : null}
              </>
            ) : null}
            {show(NewCallFieldKeys.MapPage) ? textField('mapPage', `${t('calls.map_page')}${req(NewCallFieldKeys.MapPage)}`, { errorKey: NewCallFieldKeys.MapPage, testID: 'call-form-map-page' }) : null}
            {indoorShown ? (
              <View style={styles.field} testID="call-form-indoor-location-field">
                <Text size="sm" className="mb-1 text-typography-700">
                  {`${t('calls.indoor_location')}${req(NewCallFieldKeys.IndoorLocation)}`}
                </Text>
                <View style={styles.inputRow}>
                  <Pressable
                    onPress={() => setOpen('indoor')}
                    accessibilityRole="button"
                    accessibilityLabel={indoorLabel ? `${t('calls.indoor_location')}: ${indoorLabel}` : t('calls.indoor_location_select')}
                    testID="call-form-indoor-location"
                    className="flex-1 flex-row items-center rounded border border-outline-300 px-3 py-2"
                  >
                    <Text className={indoorLabel ? 'flex-1 text-typography-900' : 'flex-1 text-typography-500'} numberOfLines={1}>
                      {indoorLabel || t('calls.indoor_location_select')}
                    </Text>
                    <View>
                      <Search size={16} color={colors.icon} />
                    </View>
                  </Pressable>
                  {LocationPicker && !isWithheld('latitude') ? (
                    <Button variant="outline" size="sm" className="ml-2" onPress={() => setOpen('location')} accessibilityLabel={t('calls.indoor_location_pick_on_map')} testID="call-form-indoor-location-map">
                      <View>
                        <Building2 size={16} color={colors.icon} />
                      </View>
                    </Button>
                  ) : null}
                  {values.indoorMapZoneId ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="ml-2"
                      onPress={() => edit((current) => ({ ...current, ...NO_INDOOR_LOCATION }))}
                      accessibilityLabel={t('calls.indoor_location_clear')}
                      testID="call-form-indoor-location-clear"
                    >
                      <View>
                        <X size={16} color={colors.icon} />
                      </View>
                    </Button>
                  ) : null}
                </View>
                {errors[NewCallFieldKeys.IndoorLocation] ? (
                  <Text size="xs" className="mt-1 text-error-600" testID="call-form-indoor-location-error">
                    {t('calls.validation.required')}
                  </Text>
                ) : null}
              </View>
            ) : null}
            {!isOnline ? (
              <Text size="xs" className="text-typography-500">
                {t('calls.offline.no_geocoding')}
              </Text>
            ) : null}
          </>,
          'call-form-location'
        )}

        {destinationShown
          ? section(
              'calls.destination',
              <>
                <CallDestinationFields
                  values={values}
                  update={(change) => {
                    edit(change);
                    clearErrors([NewCallFieldKeys.DestinationPoi]);
                  }}
                  poisAvailable={destinationPois.length > 0}
                  poiLabel={destinationLabel}
                  required={policy.isRequired(NewCallFieldKeys.DestinationPoi)}
                  errors={errors}
                  clearErrors={clearErrors}
                  isOnline={isOnline}
                  onOpenPoiPicker={() => setOpen('destination')}
                  onOpenMapPicker={LocationPicker ? () => setOpen('destinationMap') : null}
                  callId={isEdit ? (callId ?? null) : null}
                  canFillDestination={!isEdit}
                  isDestinationPoi={isDestinationPoi}
                  destinationFill={destinationFill}
                />
                {isEdit && callId ? (
                  // Enhanced AI destination advice for the call being edited (as the web's Update Call): Apply sets the call's
                  // destination on the server and in this form, so saving the form keeps it (a POI replaces a free destination).
                  <AiDestinationAdviceCard
                    callId={callId}
                    canAct={permissions.canEdit}
                    hasFreeDestination={hasFreeDestination(values)}
                    selectedPoiId={values.destinationPoiId}
                    onApplied={(poiId) => {
                      edit((current) => withDestinationPoi(current, poiId));
                      clearErrors(DESTINATION_ERROR_KEYS);
                    }}
                    testID="call-form-ai-advice"
                  />
                ) : null}
              </>,
              'call-form-destination-section'
            )
          : null}

        {routeShown
          ? section(
              'calls.route_section',
              <RoutePlanField
                plans={callRoutePlans}
                selectedId={values.routePlanId}
                fallbackName={isEdit ? detail?.call?.RoutePlanName : null}
                onChange={pickRoute}
                label={t('calls.route')}
                hint={t('calls.route_hint')}
                testID="call-form-route"
              />,
              'call-form-route-section'
            )
          : null}

        {showContactPicker || showContactFields || show(NewCallFieldKeys.ExternalId) || show(NewCallFieldKeys.IncidentId) || show(NewCallFieldKeys.ReferenceId)
          ? section(
              'call_detail.tabs.contact',
              <>
                {showContactPicker ? (
                  <View style={styles.field}>
                    <Button variant="outline" size="sm" className="self-start" onPress={() => setOpen('contact')} accessibilityLabel={t('calls.contact_picker.select')} testID="call-form-contact-picker">
                      <ButtonText>{`${t('calls.contact_picker.select')}${req(NewCallFieldKeys.PrimaryContact)}`}</ButtonText>
                    </Button>
                    {linkedContactName ? (
                      <Text size="xs" className="mt-1 text-typography-500" testID="call-form-linked-contact">
                        {t('calls.contact_picker.linked', { name: linkedContactName })}
                      </Text>
                    ) : null}
                    {errors[NewCallFieldKeys.PrimaryContact] ? (
                      <Text size="xs" className="mt-1 text-error-600" testID="call-form-contact-picker-error">
                        {t('calls.validation.required')}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                {show(NewCallFieldKeys.ContactName)
                  ? textField('contactName', `${t('calls.contact_name')}${req(NewCallFieldKeys.ContactName)}`, {
                      placeholder: t('calls.contact_name_placeholder'),
                      errorKey: NewCallFieldKeys.ContactName,
                      testID: 'call-form-contact-name',
                    })
                  : null}
                {show(NewCallFieldKeys.ContactInfo)
                  ? textField('contactInfo', `${t('calls.contact_info')}${req(NewCallFieldKeys.ContactInfo)}`, {
                      placeholder: t('calls.contact_info_placeholder'),
                      errorKey: NewCallFieldKeys.ContactInfo,
                      testID: 'call-form-contact-info',
                    })
                  : null}
                {show(NewCallFieldKeys.IncidentId)
                  ? textField('incidentId', `${t('calls.incident_id')}${req(NewCallFieldKeys.IncidentId)}`, { errorKey: NewCallFieldKeys.IncidentId, testID: 'call-form-incident-id' })
                  : null}
                {show(NewCallFieldKeys.ExternalId)
                  ? textField('externalId', `${t('call_detail.external_id')}${req(NewCallFieldKeys.ExternalId)}`, { errorKey: NewCallFieldKeys.ExternalId, testID: 'call-form-external-id' })
                  : null}
                {show(NewCallFieldKeys.ReferenceId)
                  ? textField('referenceId', `${t('call_detail.reference_id')}${req(NewCallFieldKeys.ReferenceId)}`, { errorKey: NewCallFieldKeys.ReferenceId, testID: 'call-form-reference-id' })
                  : null}
              </>,
              'call-form-contact'
            )
          : null}

        {show(NewCallFieldKeys.Note)
          ? section(
              'calls.note',
              textField('note', `${t('calls.note')}${req(NewCallFieldKeys.Note)}`, { placeholder: t('calls.note_placeholder'), errorKey: NewCallFieldKeys.Note, multiline: true, testID: 'call-form-note' }),
              'call-form-note-section'
            )
          : null}

        {pickers.protocols || pickers.linkedCall
          ? section(
              'calls.related',
              <>
                {pickers.protocols ? (
                  <Pressable
                    onPress={() => setOpen('protocols')}
                    accessibilityRole="button"
                    accessibilityLabel={isEdit ? t('calls.protocols.add') : t('calls.protocols.select')}
                    className="mb-2 rounded-lg border border-outline-200 p-3"
                    testID="call-form-protocols"
                  >
                    <Text className="text-typography-900">{`${t('call_detail.tabs.protocols')}${req(NewCallFieldKeys.Protocols)}`}</Text>
                    {attachedProtocols.length > 0 ? (
                      <Text size="xs" className="text-typography-500" testID="call-form-protocols-attached">
                        {t('calls.protocols.attached', { names: attachedProtocols.map((protocol) => protocol.Name).join(', ') })}
                      </Text>
                    ) : null}
                    <Text size="xs" className="text-typography-500">
                      {values.protocolIds.length > 0 ? t('calls.protocols.selected_count', { count: values.protocolIds.length }) : isEdit ? t('calls.protocols.add') : t('common.none')}
                    </Text>
                  </Pressable>
                ) : null}
                {pickers.linkedCall ? (
                  <Pressable onPress={() => setOpen('linked')} accessibilityRole="button" accessibilityLabel={t('calls.linked_call')} className="rounded-lg border border-outline-200 p-3" testID="call-form-linked">
                    <Text className="text-typography-900">{`${t('calls.linked_call')}${req(NewCallFieldKeys.LinkedCall)}`}</Text>
                    {isEdit ? (
                      <Text size="xs" className="text-typography-500">
                        {t('calls.linked_calls.edit_hint')}
                      </Text>
                    ) : null}
                    <Text size="xs" className="text-typography-500">
                      {values.linkedCall ? `#${values.linkedCall.number} ${values.linkedCall.name}` : t('common.none')}
                    </Text>
                  </Pressable>
                ) : null}
                {errors.protocols || errors.linkedCall ? (
                  <Text size="xs" className="mt-1 text-error-600">
                    {t('calls.validation.required')}
                  </Text>
                ) : null}
              </>,
              'call-form-related'
            )
          : null}

        {show(NewCallFieldKeys.DispatchList)
          ? section(
              'calls.dispatch_to',
              <>
                {!isEdit && runCardsAvailable && RunCardRecommendation ? (
                  <View style={styles.field} testID="call-form-run-card">
                    <RunCardRecommendation
                      call={{ type: values.type, priority: values.priority, latitude: location?.latitude, longitude: location?.longitude, address: values.address }}
                      selection={values.dispatch}
                      onApply={(selection, decision) => edit((current) => ({ ...current, dispatch: selection, runCardOutcomeNodeKey: decision.outcomeNodeKey ?? '', unitResponseCodes: decision.unitResponseCodes ?? '' }))}
                    />
                  </View>
                ) : null}
                <Pressable
                  onPress={() => setOpen('dispatch')}
                  accessibilityRole="button"
                  accessibilityLabel={t('calls.select_dispatch_recipients')}
                  className="rounded-lg border border-outline-200 p-3"
                  testID="call-form-dispatch"
                >
                  <Text className="text-typography-900">{`${t('calls.select_recipients')}${isPendingCall ? '' : req(NewCallFieldKeys.DispatchList)}`}</Text>
                  <Text size="xs" className="text-typography-500" testID="call-form-dispatch-summary">
                    {summarizeDispatchSelection(callDispatchSelection(values), recipients, { everyone: t('calls.everyone'), none: isPendingCall ? t('common.none') : t('calls.dispatch.none_pages_nobody') })}
                  </Text>
                </Pressable>
                {errors.dispatchList ? (
                  <Text size="xs" className="mt-1 text-error-600">
                    {t('calls.validation.required')}
                  </Text>
                ) : null}
                {isEdit ? (
                  <View style={StyleSheet.flatten([styles.switchRow, styles.switchTop])}>
                    <View style={styles.switchText}>
                      <Text className="text-typography-900">{t('calls.notify_cancelled_entities')}</Text>
                      <Text size="xs" className="text-typography-500">
                        {t('calls.notify_cancelled_entities_description')}
                      </Text>
                    </View>
                    <Switch
                      value={values.notifyCancelledEntities}
                      onValueChange={(notify: boolean) => set('notifyCancelledEntities', notify)}
                      accessibilityLabel={t('calls.notify_cancelled_entities')}
                      testID="call-form-notify-cancelled"
                    />
                  </View>
                ) : null}
              </>,
              'call-form-dispatch-section'
            )
          : allCallOffered
            ? section(
                'calls.dispatch_to',
                <View style={styles.switchRow} testID="call-form-all-call-row">
                  <View style={styles.switchText}>
                    <Text className="text-typography-900">{t('calls.all_call_dispatch_everyone')}</Text>
                    <Text size="xs" className="text-typography-500">
                      {t(isEdit ? 'calls.all_call_edit_help' : 'calls.all_call_help')}
                    </Text>
                  </View>
                  <Switch value={values.dispatch.everyone} onValueChange={(everyone: boolean) => set('dispatch', { ...values.dispatch, everyone })} accessibilityLabel={t('calls.all_call')} testID="call-form-all-call" />
                </View>,
                'call-form-dispatch-section'
              )
            : null}

        {pendingSwitchShown || scheduleShown
          ? section(
              'calls.scheduling.title',
              <>
                {pendingSwitchShown ? (
                  <View style={styles.switchRow}>
                    <View style={styles.switchText}>
                      <Text className="text-typography-900">{t('calls.scheduling.pending')}</Text>
                      <Text size="xs" className="text-typography-500">
                        {t('calls.scheduling.pending_hint')}
                      </Text>
                    </View>
                    <Switch value={values.isPending} onValueChange={(pending: boolean) => set('isPending', pending)} accessibilityLabel={t('calls.scheduling.pending')} testID="call-form-pending" />
                  </View>
                ) : null}
                {!values.isPending && scheduleShown ? (
                  <View style={styles.field}>
                    <DateTimeField
                      mode="datetime"
                      label={`${t('calls.dispatch_on')}${isEdit ? '' : req(NewCallFieldKeys.DispatchOn)}`}
                      value={values.dispatchOnUtc}
                      onChange={(value) => set('dispatchOnUtc', value)}
                      // Picked as department time, the time the scheduled queue and the call show.
                      timeZone={timeZone}
                      // A scheduled call's time can be moved but not cleared (EditCall cannot remove a schedule).
                      clearable={!isEdit || !initialDispatchOnUtc}
                      testID="call-form-dispatch-on"
                    />
                    <Text size="xs" className="mt-1 text-typography-500">
                      {isEdit ? t('calls.scheduled_on_edit_hint') : t('calls.scheduled_on_helper', { minutes: MIN_DISPATCH_LEAD_MINUTES })}
                    </Text>
                    {errors.dispatchOnUtc ? (
                      <Text size="xs" className="mt-1 text-error-600" testID="call-form-dispatch-on-error">
                        {t(errors.dispatchOnUtc, { minutes: MIN_DISPATCH_LEAD_MINUTES })}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </>,
              'call-form-scheduling'
            )
          : null}

        {pickers.udf && udf.fields?.some(isUdfFieldShown)
          ? section('calls.custom_fields', <UdfFields fields={udf.fields} values={values.udfValues} onChange={(udfValues) => set('udfValues', udfValues)} missingFieldIds={missingUdf} />, 'call-form-udf')
          : null}

        <View style={styles.actions}>
          <Button variant="outline" className="mr-2 flex-1" onPress={leave} isDisabled={isSubmitting} accessibilityLabel={t('common.cancel')} testID="call-form-cancel">
            <ButtonText>{t('common.cancel')}</ButtonText>
          </Button>
          <Button className="flex-1" onPress={() => void submit()} isDisabled={isSubmitting || !policy.isLoaded} accessibilityLabel={submitLabel} testID="call-form-submit">
            <ButtonText>{isSubmitting ? t('common.submitting') : submitLabel}</ButtonText>
          </Button>
        </View>
        {CALL_SHORTCUTS_AVAILABLE && isDesktop ? (
          <Text size="xs" className="mt-2 text-center text-typography-500" testID="call-form-shortcuts-hint">
            {isEdit ? t('calls.edit_keyboard_shortcuts') : t('calls.keyboard_shortcuts')}
          </Text>
        ) : null}
      </KeyboardAwareScrollView>

      <DispatchSelectionModal
        isOpen={open === 'dispatch'}
        onClose={() => setOpen(null)}
        recipients={recipients}
        value={values.dispatch}
        allowEveryone={!isPendingCall}
        lists={dispatchLists}
        callLocation={location}
        recommended={
          !isEdit && runCardsAvailable && runCardPreview
            ? { units: (runCardPreview.Units ?? []).map((unit) => String(unit.UnitId)), users: (runCardPreview.Personnel ?? []).flatMap((person) => (person.UserId ? [person.UserId] : [])) }
            : null
        }
        onConfirm={(selection) => {
          set('dispatch', selection);
          setOpen(null);
        }}
      />
      <CallTemplatesModal isOpen={open === 'templates'} onClose={() => setOpen(null)} templates={templates} onSelect={applyTemplate} />
      {pickers.linkedCall ? (
        <LinkedCallModal isOpen={open === 'linked'} onClose={() => setOpen(null)} selectedCallId={values.linkedCall?.callId} excludeCallId={callId} onSelect={(linked) => set('linkedCall', linked)} />
      ) : null}
      {pickers.protocols ? <ProtocolSelectorModal isOpen={open === 'protocols'} onClose={() => setOpen(null)} selected={values.protocolIds} onConfirm={(ids) => set('protocolIds', ids)} /> : null}
      {showContactPicker ? (
        <ContactPicker
          isOpen={open === 'contact'}
          onClose={() => setOpen(null)}
          onSelect={(contact) => {
            // The contact's name and reach fill the contact text fields the department shows (a hidden one is not this form's).
            const fillName = policy.isVisible(NewCallFieldKeys.ContactName);
            const fillInfo = policy.isVisible(NewCallFieldKeys.ContactInfo);

            edit((current) => {
              const next = {
                ...current,
                contactId: contact.contactId,
                contactName: fillName ? contact.name : current.contactName,
                contactInfo: fillInfo ? (contact.info ?? current.contactInfo) : current.contactInfo,
                address: current.address || contact.address || '',
              };

              const hasPoint = !!current.latitude.trim() || !!current.longitude.trim();

              // The contact's point fills blank coordinates only, as its address fills a blank address.
              return hasPoint || contact.latitude === undefined || contact.longitude === undefined ? next : { ...next, ...toCoordinateFields(contact.latitude, contact.longitude) };
            });
            setPickedContact({ contactId: contact.contactId, name: contact.name });
            setErrors((current) => {
              if (!(NewCallFieldKeys.PrimaryContact in current)) return current;
              const next = { ...current };

              delete next[NewCallFieldKeys.PrimaryContact];

              return next;
            });

            if (coordinatesBlank && contact.latitude !== undefined && contact.longitude !== undefined) clearCoordinateErrors();
            setHeldMapPoint(null);
            setOpen(null);
          }}
        />
      ) : null}
      <DestinationPoiPicker
        isOpen={open === 'destination'}
        onClose={() => setOpen(null)}
        pois={destinationPois}
        origin={location}
        selectedId={values.destinationPoiId}
        onSelect={(poiId) => {
          // A pick by hand is the dispatcher's, even of the POI "Suggest and fill" put there: the next suggestion keeps it.
          destinationFill.current = pickedDestinationByHand();
          edit((current) => withDestinationPoi(current, poiId));
          clearErrors([NewCallFieldKeys.DestinationPoi]);
          setOpen(null);
        }}
      />
      {locationPoiShown ? (
        <LocationPoiPicker
          isOpen={open === 'locationPoi'}
          onClose={() => setOpen(null)}
          pois={allPois}
          selectedId={linkedLocationPoi?.poiId ?? null}
          onSelect={pickLocationPoi}
          isLoading={allPoisLoading}
          loadFailed={allPoisFailed}
          onRetry={() => void usePoisStore.getState().fetchPois({ bypassCache: true })}
        />
      ) : null}
      {indoorShown ? (
        <IndoorLocationPicker
          isOpen={open === 'indoor'}
          onClose={() => setOpen(null)}
          selectedZoneId={values.indoorMapZoneId}
          isOnline={isOnline}
          formatName={formatIndoorName}
          onSelect={(picked) => {
            pickIndoorLocation(picked);
            setOpen(null);
          }}
        />
      ) : null}
      {LocationPicker ? (
        // One map picker: the call location (with Dispatch's nearest-unit board and the department's facility maps, whose
        // rooms set the indoor location) or the free destination.
        <LocationPicker
          isOpen={open === 'location' || open === 'destinationMap'}
          onClose={() => setOpen(null)}
          initial={open === 'destinationMap' ? (freeDestinationPoint(values) ?? location) : location}
          overlay={open === 'destinationMap' ? null : boardOverlay}
          facilityMaps={open === 'location'}
          initialIndoor={open === 'location' && values.indoorMapZoneId ? { zoneId: values.indoorMapZoneId, floorId: values.indoorMapFloorId } : null}
          onSelect={(picked) => {
            if (open === 'destinationMap') pickDestination(picked);
            else if (picked.indoor && indoorShown) pickIndoorLocation({ ...picked.indoor, point: picked });
            else pickLocation(picked);
            setOpen(null);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 12, paddingBottom: 32 },
  desktop: { maxWidth: 960, alignSelf: 'center', width: '100%' },
  section: { borderRadius: 12, padding: 12, marginBottom: 12 },
  field: { marginBottom: 10 },
  inputRow: { flexDirection: 'row', alignItems: 'center' },
  coordinateRow: { flexDirection: 'row', alignItems: 'flex-start' },
  coordinateCell: { flex: 1, marginRight: 8 },
  coordinateCellLast: { flex: 1 },
  map: { height: 200, borderRadius: 8, overflow: 'hidden', marginBottom: 10 },
  buttonIcon: { marginRight: 4 },
  switchRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  switchTop: { marginTop: 12 },
  switchText: { flex: 1, marginRight: 8 },
  actions: { flexDirection: 'row', marginTop: 8 },
});
