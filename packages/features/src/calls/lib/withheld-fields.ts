import type { UpdateCallRequest } from '@resgrid/api';
import { isFieldRedacted, type ProtectedFieldId, ProtectedFieldIds, REDACTION_VALUE } from '@resgrid/auth';
import type { CallResultData } from '@resgrid/models';

/** The edit form's text fields that Advanced Data Protection can withhold. */
export type WithheldEditField = 'name' | 'nature' | 'note' | 'address' | 'coordinates' | 'what3words' | 'contactName' | 'contactInfo';

/** Each protected edit field, its ADP field id and where the call holds it. */
export const PROTECTED_EDIT_FIELDS = [
  { key: 'name', fieldId: ProtectedFieldIds.callName, stored: (call: CallResultData) => call.Name },
  { key: 'nature', fieldId: ProtectedFieldIds.callNature, stored: (call: CallResultData) => call.Nature },
  { key: 'note', fieldId: ProtectedFieldIds.callNotes, stored: (call: CallResultData) => call.Note },
  { key: 'address', fieldId: ProtectedFieldIds.callAddress, stored: (call: CallResultData) => call.Address },
  { key: 'coordinates', fieldId: ProtectedFieldIds.callGeolocation, stored: (call: CallResultData) => call.Geolocation },
  { key: 'what3words', fieldId: ProtectedFieldIds.callWhat3Words, stored: (call: CallResultData) => call.What3Words },
  { key: 'contactName', fieldId: ProtectedFieldIds.callContactName, stored: (call: CallResultData) => call.ContactName },
  { key: 'contactInfo', fieldId: ProtectedFieldIds.callContactNumber, stored: (call: CallResultData) => call.ContactInfo },
] as const satisfies readonly { key: WithheldEditField; fieldId: ProtectedFieldId; stored: (call: CallResultData) => string | null | undefined }[];

/**
 * Edit: the fields ADP withheld from the call as loaded. The form shows them locked (never the REDACTED sentinel as
 * text to edit) and the save leaves them as the call stores them; a reveal re-reads the call and unlocks them.
 */
export const withheldEditFields = (call: CallResultData): ReadonlySet<WithheldEditField> =>
  new Set(PROTECTED_EDIT_FIELDS.flatMap(({ key, fieldId, stored }) => (isFieldRedacted(call.RedactedFields, fieldId, stored(call)) ? [key] : [])));

/**
 * Leaves every field ADP withheld exactly as the call stores it. The form never held its value, so what it holds for
 * the field is not the dispatcher's choice:
 * - name and nature go up as the REDACTED sentinel: EditCall overwrites both unconditionally, and Core restores the
 *   stored value for a round-tripped sentinel;
 * - the other text fields go up blank, which EditCall reads as "keep the stored value" (a sentinel address would read
 *   as a new address and drop the call's point);
 * - no point is posted for a withheld location, so the stored one stays.
 */
export function keepWithheldEditFieldsUnchanged(request: UpdateCallRequest, call: CallResultData): UpdateCallRequest {
  const withheld = withheldEditFields(call);
  const next: UpdateCallRequest = { ...request };

  if (withheld.has('name')) next.name = REDACTION_VALUE;

  if (withheld.has('nature')) next.nature = REDACTION_VALUE;

  if (withheld.has('note')) next.note = '';

  if (withheld.has('address')) next.address = '';

  if (withheld.has('coordinates')) {
    next.latitude = undefined;
    next.longitude = undefined;
  }

  if (withheld.has('what3words')) next.what3words = '';

  if (withheld.has('contactName')) next.contactName = '';

  if (withheld.has('contactInfo')) next.contactInfo = '';

  return next;
}
