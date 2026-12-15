export class DepartmentRightsResultData {
  public DepartmentName: string = '';
  public DepartmentCode: string = '';
  /**
   * Novu subscriberHash for this user's Responder app inbox ({DepartmentCode}_User_{userId}; BigBoard reads it too).
   * Passed to NovuProvider with the subscriber id; required once the Novu environment enforces HMAC.
   * Null when the server has no Novu configured or predates the field.
   */
  public NovuSubscriberHash?: string | null = null;
  /** Novu subscriberHash for this user's IC app inbox ({DepartmentCode}_IC_User_{userId}). */
  public NovuICSubscriberHash?: string | null = null;
  /**
   * Novu subscriberHash for this user's Dispatch app inbox ({DepartmentCode}_Dispatch_User_{userId}). Null when the
   * server has no Novu secret; left out (no default here, so undefined) by a server that predates the Dispatch app's own
   * subscriber, which still files Dispatch devices on {DepartmentCode}_User_{userId} — the Dispatch inbox stays there then.
   */
  public NovuDispatchSubscriberHash?: string | null;
  public FullName: string = '';
  public EmailAddress: string = '';
  public DepartmentId: string = '';
  public IsAdmin: boolean = false; // Is Department Admin
  public CanViewPII: boolean = false; // Can View PII
  public CanCreateCalls: boolean = false; // Can Create Calls
  /**
   * Whether this user may close calls: the Create Call right and the Close Call permission together (department-wide;
   * a permission locked to the user's group can still refuse a call that group was not dispatched to). Undefined from
   * servers that predate the field, where CanCreateCalls is all the app knows.
   */
  public CanCloseCalls?: boolean;
  /** Whether this user may delete calls: the Create Call right and the Delete Call permission together (as CanCloseCalls). */
  public CanDeleteCalls?: boolean;
  public CanAddNote: boolean = false; // Can Add a Note
  public CanCreateMessage: boolean = false; // Can Add a Message
  /**
   * Whether this user may use the Dispatch app at all. Dispatch surfaces private command, unit and
   * responder traffic, so departments can restrict it; defaults to true for everyone when the
   * permission has never been configured.
   */
  public CanLoginToDispatchApp: boolean = true;
  /**
   * Whether this user may work incident command: read command boards and act on them. A dispatcher
   * assisting an incident needs this in addition to Dispatch access. Defaults to true for everyone
   * when the department has never configured the permission.
   */
  public CanLoginToCommandApp: boolean = true;
  /**
   * Whether this user may read every command board in the department (View Command Boards). Without it they still read
   * the boards of incidents they are on. Undefined from servers that predate the field, where CanLoginToCommandApp decided.
   */
  public CanViewCommandBoards?: boolean;
  /**
   * Workforce Pro Tasks is offered to the department (Workforce.Pro and Workforce.Tasks on): the Tasks module is shown. Each
   * task's actions still come from its own `Can` flags (Tasks/GetTask). Undefined from servers that predate the field.
   */
  public TasksOffered?: boolean;
  /** The member holds a Workforce Pro seat (shifts plan §12.4 rule 7). Undefined from servers that predate the field. */
  public HoldsWorkforceProSeat?: boolean;
  /**
   * Licensed (not read-only), seated and the Manage tasks permission: the board, assigning to others, verifying. Navigation
   * only; the server checks every action. Undefined from servers that predate the field.
   */
  public CanManageTasks?: boolean;
  /**
   * Shifts SM4: the user may decide time off (department admins and Approve Time Off holders; Core also counts time-off policy
   * approvers) while the department's Shifts.TimeOff flag is on. Navigation only: policy approvers who hold neither still get
   * requests in the approval queue, so the app also shows the queue when it has rows. Undefined from servers that predate it.
   */
  public CanApproveTimeOff?: boolean;
  /**
   * Shifts SM5: the user may start emergency recalls and read their consoles (Start Recall 151 or a department admin) while the
   * department's Shifts.Recall flag is on. Navigation only: every member answers their own recalls without it, and the server checks
   * every call. Undefined from servers that predate it.
   */
  public CanStartRecall?: boolean;
  /**
   * Shifts SM5: the user may open and cancel vacancies and run callbacks (Manage Shifts for the department or a group, or a
   * department admin) while the department's Shifts.Vacancies flag is on. Navigation only: every member answers their own offers
   * without it. Undefined from servers that predate it.
   */
  public CanManageVacancies?: boolean;
  /**
   * Workforce Pro SM6: the Hiring Assistant is offered (Workforce.Pro and Workforce.HiringAssistant on) and, separately, licensed (the
   * add-on is in force; lists are read-only when it lapses). Undefined from servers that predate them.
   */
  public HiringAssistantOffered?: boolean;
  public HiringAssistantLicensed?: boolean;
  /**
   * Workforce Pro SM6: the user may read (and, holding a seat while licensed, change) the department's ranking lists (Manage Callback
   * Lists 153 or a department admin). Navigation only: every member reads their own place without them, and the server checks every
   * call. Undefined from servers that predate them.
   */
  public CanViewCallbackLists?: boolean;
  public CanManageCallbackLists?: boolean;
  public Groups: GroupRightResultData[] = []; // Group Rights
}

export class GroupRightResultData {
  public GroupId: number = 0; // Group Id
  public IsGroupAdmin: boolean = false; // Is Group Admin
}
