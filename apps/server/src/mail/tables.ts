import type { Id } from '@zukumi/model';
import type { Generated } from 'kysely';

export interface MailTables {
  /** Waits to be sent. What it says and to whom is only read at the moment of sending. */
  outgoing_mail: {
    /** Of the mail alone. It appears in its header. */
    id: Id;
    notification_id: Id;
    created_at: Date;
    next_attempt_at: Date;
    attempts: Generated<number>;
  };
  /** For the limits of a person. Neither address nor text. */
  sent_mail: {
    mail_id: Id;
    person_id: Id;
    board_id: Id;
    /** `null` while the place is only taken. */
    sent_at: Date | null;
  };
}
