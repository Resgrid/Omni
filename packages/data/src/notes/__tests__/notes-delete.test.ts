import * as api from '@resgrid/api';
import { DeleteNoteResult, type NoteResultData, NotesResult } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, httpError } from '../../__tests__/helpers';
import { useNotesStore } from '../notes-store';

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  deleteNote: jest.fn(),
  getAllNotes: jest.fn(),
  invalidateEndpoint: jest.fn(async () => undefined),
}));

const mockDelete = jest.mocked(api.deleteNote);
const mockGetAll = jest.mocked(api.getAllNotes);
const mockInvalidate = jest.mocked(api.invalidateEndpoint);

const note = (NoteId: string): NoteResultData => ({ NoteId, UserId: '', Title: `Note ${NoteId}`, Body: '', Color: '', Category: 'Access', ExpiresOn: '', AddedOn: '', CanDelete: true });

const deleted = (status = 'success'): DeleteNoteResult => Object.assign(new DeleteNoteResult(), { Id: '1', Status: status });

const listed = (notes: NoteResultData[]): NotesResult => Object.assign(new NotesResult(), { Data: notes, Status: 'success' });

const ids = (notes: NoteResultData[]): string[] => notes.map((entry) => entry.NoteId);

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime();
  await defaultResetRegistry.getStoreResets().get('data.notes')?.('logout');
  useNotesStore.setState({ notes: [note('1'), note('2')], dispatchNotes: [note('1')], notesByCategory: { Access: [note('1'), note('2')] } });
});

describe('deleteNote', () => {
  it('drops the note from every list and the cached reads once the server deleted it', async () => {
    mockDelete.mockResolvedValue(deleted());
    expect(await useNotesStore.getState().deleteNote('1')).toBe(true);

    const state = useNotesStore.getState();
    expect(mockDelete).toHaveBeenCalledWith(expect.anything(), { noteId: '1' });
    expect(ids(state.notes)).toEqual(['2']);
    expect(state.dispatchNotes).toEqual([]);
    expect(ids(state.notesByCategory.Access ?? [])).toEqual(['2']);
    expect(mockInvalidate.mock.calls.map(([, endpoint]) => endpoint.path)).toEqual(['/Notes/GetAllNotes', '/Notes/GetDispatchNote', '/Notes/GetNoteCategories']);
  });

  it('treats a note the server no longer has as deleted', async () => {
    mockDelete.mockResolvedValue(deleted('not_found'));
    expect(await useNotesStore.getState().deleteNote('1')).toBe(true);
    expect(ids(useNotesStore.getState().notes)).toEqual(['2']);
  });

  it.each([
    ['a refusal (403)', () => mockDelete.mockRejectedValue(httpError(403))],
    ['a failure envelope', () => mockDelete.mockResolvedValue(deleted('failure'))],
  ])('keeps the note after %s', async (_name, arrange) => {
    arrange();
    expect(await useNotesStore.getState().deleteNote('1')).toBe(false);

    const state = useNotesStore.getState();
    expect(ids(state.notes)).toEqual(['1', '2']);
    expect(ids(state.dispatchNotes)).toEqual(['1']);
    expect(state.deleteError).not.toBeNull();
    expect(mockInvalidate).not.toHaveBeenCalled();
  });

  it('does not bring the note back when a list read that started before the delete answers after it', async () => {
    let answer: (value: NotesResult) => void = () => undefined;
    mockGetAll.mockReturnValue(new Promise<NotesResult>((resolve) => (answer = resolve)));
    const reading = useNotesStore.getState().fetchNotes();
    mockDelete.mockResolvedValue(deleted());
    await useNotesStore.getState().deleteNote('1');
    answer(listed([note('1'), note('2'), note('3')]));
    await reading;
    expect(ids(useNotesStore.getState().notes)).toEqual(['2', '3']);
  });
});
