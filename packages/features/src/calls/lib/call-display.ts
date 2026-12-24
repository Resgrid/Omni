import { isFieldRedacted, isRedactedValue, ProtectedFieldIds } from '@resgrid/auth';
import { richTextToPlain } from '@resgrid/ui';

/** The call text fields Advanced Data Protection can withhold that screens show as a call's title and summary. */
const CALL_TEXT_FIELD_IDS = { Name: ProtectedFieldIds.callName, Nature: ProtectedFieldIds.callNature, Address: ProtectedFieldIds.callAddress } as const;

export type CallTextField = keyof typeof CALL_TEXT_FIELD_IDS;

/** Any call-shaped record: the full call, a location-history match, a queue row. */
export type CallTextFields = { readonly [K in CallTextField]?: string | null } & { readonly RedactedFields?: readonly (string | null)[] | null };

/**
 * The field's value, or null when ADP withheld it — for places that must show nothing rather than a label (map pins,
 * notification text). An empty field stays '' so a missing value is never mistaken for a protected one.
 * Name and address are plain text and come back decoded (Core's sanitizer writes `Smith &amp; Sons` into the name).
 * Nature is the web's rich text and comes back as stored: render it with HtmlRenderer, or flatten it to text.
 */
export const revealedCallText = (call: CallTextFields, field: CallTextField): string | null => {
  const value = call[field] ?? '';

  if (isFieldRedacted(call.RedactedFields, CALL_TEXT_FIELD_IDS[field], value)) return null;

  return field === 'Nature' ? value : richTextToPlain(value);
};

/**
 * The field as a screen shows it, as text (a rich-text nature flattened, its line breaks kept): the localized protected
 * label (`t('data_protection.protected_value')`) when withheld, never the wire sentinel.
 */
export const callDisplayText = (call: CallTextFields, field: CallTextField, protectedLabel: string): string => {
  const value = revealedCallText(call, field);

  if (value === null) return protectedLabel;

  return field === 'Nature' ? richTextToPlain(value) : value;
};

/** The call's name as every list, card, header and accessibility label shows it. */
export const callDisplayName = (call: CallTextFields, protectedLabel: string): string => callDisplayText(call, 'Name', protectedLabel);

/** Text of a part of a call that carries no list of withheld fields (activity, attachments): the label in place of the sentinel. */
export const displayText = (text: string, protectedLabel: string): string => (isRedactedValue(text) ? protectedLabel : text);

/** An attachment's name, else its file name. */
export const attachmentName = (file: { readonly Name?: string | null; readonly FileName?: string | null }, protectedLabel: string): string => displayText(file.Name || file.FileName || '', protectedLabel);
