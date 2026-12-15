import { BaseV4Request } from '../baseV4Request';
import type { LaborRuleFindingData } from '../laborRules/laborRules';

/** Result of every Shifts POST. `ErrorCode` is set (with `Status: "failure"`) when the server refused it. */
export class ShiftActionResult extends BaseV4Request {
  public Id: string = '';
  public ApprovalPending: boolean = false;
  public ErrorCode: string = '';
  /**
   * Labor rules (Shifts SM4): send the action again with `LaborRuleReason` to go ahead (`ErrorCode` `requires_reason`). Absent from
   * servers that predate labor rules.
   */
  public RequiresReason?: boolean = false;
  /**
   * Labor rules (Shifts SM4; sign-up, assignment, finishing and approving a trade): why the action was refused, or the Warn / Info
   * findings of one that went ahead. Absent from servers that predate labor rules.
   */
  public LaborRuleFindings?: LaborRuleFindingData[] = [];
}
