import { BaseV4Request } from '../baseV4Request';

/** A department announcement the member still has to close (`Announcements/GetActive`), oldest first. */
export interface ActiveAnnouncementResultData {
  AnnouncementId: string;
  /** Sent back when the member closes it. A higher revision of the same announcement is shown again. */
  Revision: number;
  Title: string;
  /** Plain text with line breaks, never markup. */
  Body: string;
  /** UTC. */
  StartsOn: string;
  /** UTC time it stops showing; null until it is withdrawn. */
  EndsOn: string | null;
}

export class GetActiveAnnouncementsResult extends BaseV4Request {
  public Data: ActiveAnnouncementResultData[] = [];
}

export interface AcknowledgeAnnouncementInput {
  AnnouncementId: number;
  Revision: number;
  /** When the member closed it (ISO 8601 UTC), also when it is sent much later. */
  AcknowledgedOn: string;
}

export interface AnnouncementActionResultData {
  Success: boolean;
  AnnouncementId: string;
  /** Empty on success; `not_found` when the department no longer has that announcement. */
  ErrorCode: string;
}

export class AnnouncementActionResult extends BaseV4Request {
  public Data: AnnouncementActionResultData | null = null;
}
