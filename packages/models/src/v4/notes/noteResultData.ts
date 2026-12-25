export class NoteResultData {
  public NoteId: string = '';
  public UserId: string = '';
  public Title: string = '';
  public Body: string = '';
  public Color: string = '';
  public Category: string = '';
  public ExpiresOn: string = '';
  public AddedOn: string = '';
  /** Whether the signed-in member may delete this note (admins, or its author). Older servers omit it: treat missing as false. */
  public CanDelete?: boolean;
}
