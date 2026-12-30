import '../../status/__tests__/test-setup';

import { ProtectedFieldIds } from '@resgrid/auth';
import { useContactsStore } from '@resgrid/data';
import { type ContactNoteResultData, type ContactResultData, ContactType } from '@resgrid/models';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { Linking, StyleSheet } from 'react-native';

import { ContactField } from '../components/contact-field';
import { contactActionUrl, contactDisplayName, htmlToText, parseCoordinates } from '../lib/contact-format';
import { defaultNavigationUrl, NavigationHandoffProvider } from '../navigation-handoff';
import ContactDetailScreen from '../screens/contact-detail';
import ContactsListScreen from '../screens/contacts-list';

interface RevealStub {
  refresh: (() => void | Promise<void>) | null;
}

const mockReveal: RevealStub = { refresh: null };

jest.mock('@resgrid/features/data-protection', () => ({
  ...jest.requireActual('@resgrid/features/data-protection'),
  // The screen's contract with the bar: a reveal, a conceal and the grant running out all call `onRefresh`.
  ProtectedRevealBar: ({ onRefresh }: { onRefresh: () => void | Promise<void> }) => {
    mockReveal.refresh = onRefresh;

    return null;
  },
}));

const contact = (ContactId: string, extra: Partial<ContactResultData> = {}): ContactResultData => ({
  ContactId,
  ContactType: ContactType.Person,
  IsDeleted: false,
  AddedOnUtc: '',
  FirstName: 'Pat',
  LastName: ContactId,
  ...extra,
});

const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);

beforeEach(() => {
  openURL.mockClear();
  (router.push as jest.Mock).mockClear();
  useContactsStore.setState({
    contacts: [],
    categories: [],
    detailsById: {},
    notesByContact: {},
    preplansByContact: {},
    hazardsByContact: {},
    filesByContact: {},
    loading: {},
    errors: {},
    fetchContacts: jest.fn(async () => undefined),
    fetchCategories: jest.fn(async () => undefined),
    fetchContactDetails: jest.fn(async () => undefined),
    fetchContactNotes: jest.fn(async () => undefined),
    fetchFiles: jest.fn(async () => undefined),
    fetchPreplan: jest.fn(async () => undefined),
  });
});

describe('contact format', () => {
  it('builds only safe action URLs', () => {
    expect(contactActionUrl('phone', '(555) 123-4567')).toBe('tel:5551234567');
    expect(contactActionUrl('email', 'a@b.org')).toBe('mailto:a@b.org');
    expect(contactActionUrl('website', 'resgrid.com')).toBe('https://resgrid.com');
    expect(contactActionUrl('website', 'javascript:alert(1)')).toBeNull();
    expect(parseCoordinates('39.5, -104.9')).toEqual({ latitude: 39.5, longitude: -104.9 });
    expect(parseCoordinates('200,0')).toBeNull();
    expect(htmlToText('<p>Gate <b>1</b></p><script>x()</script>')).toBe('Gate 1');
  });

  it('never builds a name out of withheld parts', () => {
    expect(contactDisplayName(contact('1', { FirstName: 'REDACTED', LastName: 'REDACTED' }))).toBe('REDACTED');
    expect(contactDisplayName(contact('1', { ContactType: ContactType.Company, CompanyName: 'Acme' }))).toBe('Acme');
  });

  it('hands coordinates to the platform default navigation app', () => {
    expect(defaultNavigationUrl({ latitude: 1, longitude: 2 }, 'android')).toBe('google.navigation:q=1,2');
    expect(defaultNavigationUrl({ address: '1 Main St' }, 'web')).toBe('https://www.google.com/maps/dir/?api=1&destination=1%20Main%20St');
  });
});

describe('ContactField', () => {
  it('dials a phone number on tap', async () => {
    await render(<ContactField label="Cell" value="555-0100" action="phone" testID="cell" />);
    await fireEvent.press(screen.getByTestId('cell'));
    await waitFor(() => expect(openURL).toHaveBeenCalledWith('tel:5550100'));
  });

  it('shows a withheld value as protected and never dials it', async () => {
    await render(<ContactField label="Cell" value="REDACTED" action="phone" fieldId={ProtectedFieldIds.contactCellPhone} redactedFields={[ProtectedFieldIds.contactCellPhone]} testID="cell" />);
    expect(screen.queryByText('REDACTED')).toBeNull();
    expect(screen.getByTestId('cell-protected')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('cell'));
    expect(openURL).not.toHaveBeenCalled();
  });

  it('hands coordinates to the navigation hand-off', async () => {
    const navigateTo = jest.fn(async () => true);
    await render(
      <NavigationHandoffProvider value={{ navigateTo }}>
        <ContactField label="Entrance" value="39.1,-104.2" action="coordinates" testID="entrance" />
      </NavigationHandoffProvider>
    );
    await fireEvent.press(screen.getByTestId('entrance'));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith({ latitude: 39.1, longitude: -104.2, label: 'Entrance' }));
  });
});

describe('ContactsListScreen', () => {
  it('searches, filters by category and opens the detail route', async () => {
    useContactsStore.setState({
      contacts: [contact('a', { FirstName: 'Alex', ContactCategoryId: 'c1' }), contact('b', { FirstName: 'Blair', ContactCategoryId: 'c2', IsImportant: true }), contact('c', { FirstName: 'Gone', IsDeleted: true })],
      categories: [{ ContactCategoryId: 'c1', Name: 'Vendors' } as never, { ContactCategoryId: 'c2', Name: 'Hospitals' } as never],
    });
    await render(<ContactsListScreen />);

    expect(screen.queryByTestId('contact-card-c')).toBeNull();
    await fireEvent.press(screen.getByTestId('contacts-category-c1'));
    expect(screen.queryByTestId('contact-card-b')).toBeNull();
    await fireEvent.press(screen.getByTestId('contacts-category-all'));
    await fireEvent.changeText(screen.getByTestId('contacts-search'), 'blair');
    expect(screen.queryByTestId('contact-card-a')).toBeNull();
    await fireEvent.press(screen.getByTestId('contact-card-b'));
    expect(router.push).toHaveBeenCalledWith('/contacts/b');
  });

  it('keeps the category chips on screen when a category is empty so the user can switch back', async () => {
    useContactsStore.setState({
      contacts: [contact('a', { FirstName: 'Alex', ContactCategoryId: 'c1' })],
      categories: [{ ContactCategoryId: 'c1', Name: 'Vendors' } as never, { ContactCategoryId: 'c3', Name: 'Utilities' } as never],
    });
    await render(<ContactsListScreen />);
    // The empty state fills the screen; a shrinkable chip bar would be squeezed to zero height above it.
    expect(StyleSheet.flatten(screen.getByTestId('contacts-categories').props.style)).toMatchObject({ flexGrow: 0, flexShrink: 0 });

    await fireEvent.press(screen.getByTestId('contacts-category-c3'));
    expect(screen.getByTestId('contacts-empty')).toBeTruthy();
    expect(screen.queryByTestId('contacts-list')).toBeNull();

    await fireEvent.press(screen.getByTestId('contacts-category-all'));
    expect(screen.queryByTestId('contacts-empty')).toBeNull();
    expect(screen.getByTestId('contact-card-a')).toBeTruthy();
  });
});

describe('ContactDetailScreen', () => {
  it('rejects an unsafe route id', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValueOnce({ id: '../settings' });
    await render(<ContactDetailScreen />);
    expect(screen.getByTestId('contact-detail-missing')).toBeTruthy();
    expect(useContactsStore.getState().fetchContactDetails).not.toHaveBeenCalled();
  });

  it('shows protected values as labels and switches to the pre-plan tab', async () => {
    useContactsStore.setState({
      detailsById: { a: contact('a', { Email: 'REDACTED', CellPhoneNumber: '555-0100', RedactedFields: [ProtectedFieldIds.contactEmail] }) },
      preplansByContact: { a: null },
    });
    await render(<ContactDetailScreen contactId="a" />);

    expect(screen.queryByText('REDACTED')).toBeNull();
    expect(screen.getByTestId('contact-field-email-protected')).toBeTruthy();
    expect(screen.getByText('555-0100')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('contact-tab-preplan'));
    expect(screen.getByText('contacts.preplan.none')).toBeTruthy();
  });

  // The server's own string ("11/23/2026 19:30:21") is one fixed format; every other date follows the device's.
  it('writes when a contact was added and edited like every other date', async () => {
    useContactsStore.setState({
      detailsById: {
        a: contact('a', {
          AddedOnUtc: '2026-11-23T19:30:21Z',
          AddedOn: '11/23/2026 19:30:21',
          AddedByUserName: 'Dana',
          EditedOnUtc: '2026-12-15T18:45:52Z',
          EditedOn: '12/15/2026 18:45:52',
          EditedByUserName: 'Robin',
        }),
      },
    });
    await render(<ContactDetailScreen contactId="a" />);

    expect(screen.queryByText(/19:30:21|18:45:52/)).toBeNull();
    expect(screen.getByText(/Nov 2\d, 2026.* • Dana$/)).toBeTruthy();
    expect(screen.getByText(/Dec 1\d, 2026.* • Robin$/)).toBeTruthy();
  });

  it('never reports a failed read as "none", and marks a saved copy it could not refresh', async () => {
    const failure = { code: 'network' as const, messageKey: 'errors.data.network' };
    useContactsStore.setState({ detailsById: { a: contact('a') }, errors: { preplan: failure, notes: failure, files: failure } });
    await render(<ContactDetailScreen contactId="a" initialTab="preplan" />);
    expect(screen.getByTestId('contact-preplan-error')).toBeTruthy();
    expect(screen.queryByText('contacts.preplan.none')).toBeNull();
    await fireEvent.press(screen.getByTestId('contact-tab-notes'));
    expect(screen.getByTestId('contact-notes-error')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('contact-tab-files'));
    expect(screen.getByTestId('contact-files-error')).toBeTruthy();

    await act(() => useContactsStore.setState({ preplansByContact: { a: null } }));
    await fireEvent.press(screen.getByTestId('contact-tab-preplan'));
    expect(screen.getByText('contacts.preplan.none')).toBeTruthy();
    expect(screen.getByTestId('contact-preplan-saved-copy')).toHaveTextContent(/contacts\.saved_copy/);
    jest.mocked(useContactsStore.getState().fetchPreplan).mockClear();
    await fireEvent.press(screen.getByTestId('contact-preplan-saved-copy-retry'));
    expect(useContactsStore.getState().fetchPreplan).toHaveBeenCalledWith('a', { bypassCache: true });
  });

  it('reads the open tab again after a reveal, a conceal or an expired grant', async () => {
    // SAFETY: a test double: it carries only the fields the notes list reads.
    useContactsStore.setState({ detailsById: { a: contact('a') }, notesByContact: { a: [{ ContactNoteId: 'n1', Note: 'REDACTED' } as ContactNoteResultData] } });
    await render(<ContactDetailScreen contactId="a" initialTab="notes" />);
    expect(screen.getByTestId('contact-note-n1')).toBeTruthy();
    jest.mocked(useContactsStore.getState().fetchContactNotes).mockClear();
    await act(async () => mockReveal.refresh?.());
    // The stored copy stays until the server answers: offline, a reveal or conceal must not empty the tab.
    expect(useContactsStore.getState().notesByContact.a).toHaveLength(1);
    expect(useContactsStore.getState().fetchContactNotes).toHaveBeenCalledWith('a', { bypassCache: true });
    // Not answered by a read still out with the grant as it was before.
    expect(useContactsStore.getState().fetchContactDetails).toHaveBeenLastCalledWith('a', { bypassCache: true });
    // Never opened here, so not read.
    expect(useContactsStore.getState().fetchPreplan).not.toHaveBeenCalled();
  });
});
