// Department notes feature (omni-plan §7.10: Unit/IC baseline with HtmlRenderer + Responder extras).
export { NoteCard, type NoteCardProps } from './components/note-card';
export { notesNav } from './nav';
export { noteDetail, noteList, noteRoutes } from './routes';
export { default as NoteDetailScreen, type NoteDetailScreenProps } from './screens/note-detail';
export { default as NoteListScreen } from './screens/note-list';

// Deleting a note: confirmation, delete and toast, for any screen that lists notes
export { canDeleteNote, type DeleteNoteFlow, useDeleteNote } from './hooks/use-delete-note';
