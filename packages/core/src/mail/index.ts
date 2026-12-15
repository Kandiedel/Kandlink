export { createMailOutbox, defaultMailDeliveryPolicy, retryDelayMs } from './outbox.ts';
export type { MailDeliveryPolicy, MailEvent, MailOutbox, MailOutboxOptions } from './outbox.ts';
export { linkMailKinds, MailDeliveryError, mailKinds } from './ports.ts';
export type {
  AccountDeletedMail,
  AccountExistsMail,
  AccountlessMailKind,
  AccountlessMailRequest,
  AccountMailKind,
  AccountMailRequest,
  ApiKeyCreatedMail,
  EmailChangedMail,
  EmailChangeNewMail,
  EmailChangeOldMail,
  EmailChangeTakenMail,
  EmailVerificationMail,
  LinkBlockedMail,
  LinkUnblockedMail,
  Mailer,
  MailContent,
  MailKind,
  MailOutboxRepository,
  MailPreparers,
  MailQueue,
  MailRecipients,
  MailRenderer,
  MailRequest,
  OutgoingMail,
  PasswordChangedMail,
  PasswordResetMail,
  QueuedAccountMail,
  QueuedMail,
  RecipientLimit,
  RenderedMail,
} from './ports.ts';
export { startMailWorker } from './worker.ts';
export type { MailWorker, MailWorkerOptions } from './worker.ts';
