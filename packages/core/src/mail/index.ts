export { createMailOutbox, defaultMailDeliveryPolicy, retryDelayMs } from './outbox.ts';
export type { MailDeliveryPolicy, MailEvent, MailOutbox, MailOutboxOptions } from './outbox.ts';
export { MailDeliveryError, mailKinds } from './ports.ts';
export type {
  AccountExistsMail,
  EmailChangedMail,
  EmailChangeNewMail,
  EmailChangeOldMail,
  EmailChangeTakenMail,
  EmailVerificationMail,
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
  QueuedMail,
  RecipientLimit,
  RenderedMail,
} from './ports.ts';
export { startMailWorker } from './worker.ts';
export type { MailWorker, MailWorkerOptions } from './worker.ts';
