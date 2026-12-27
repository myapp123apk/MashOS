// MashOS Mail — Provider-Agnostic Types & Adapter Contracts
// Designed so Gmail works end-to-end today and Outlook / Yahoo plug in cleanly later.

export type MailProviderId = 'gmail' | 'outlook' | 'yahoo';

export type MailFolderId =
  | 'inbox'
  | 'starred'
  | 'sent'
  | 'drafts'
  | 'archive'
  | 'spam'
  | 'trash'
  | 'all'
  | `label:${string}`;

export interface MailAccount {
  id: string; // provider:email
  provider: MailProviderId;
  email: string;
  displayName: string;
  picture?: string;
  historyId?: string;
  lastSyncedAt?: number;
  messagesTotal?: number;
  threadsTotal?: number;
  connectedInSession?: boolean;
  needsReconnect?: boolean;
}

export interface MailLabel {
  id: string;
  name: string;
  type: 'system' | 'user';
  messagesTotal: number;
  messagesUnread: number;
  threadsTotal?: number;
  threadsUnread?: number;
  color?: { textColor?: string; backgroundColor?: string };
}

export interface MailAttachmentMeta {
  attachmentId: string;
  partId: string;
  filename: string;
  mimeType: string;
  size: number;
  contentId?: string;
  inline?: boolean;
}

export interface MailAttachmentUpload {
  filename: string;
  mimeType: string;
  size: number;
  dataBase64: string;
}

export interface MailMessageSummary {
  id: string;
  threadId: string;
  historyId: string;
  snippet: string;
  internalDate: number;
  labelIds: string[];
  isUnread: boolean;
  isStarred: boolean;
  isDraft: boolean;
  isImportant: boolean;
  from: string;
  fromName: string;
  fromEmail: string;
  to: string;
  cc: string;
  subject: string;
  dateHeader: string;
  messageIdHeader: string;
  hasAttachments: boolean;
  sizeEstimate: number;
  draftId?: string;
}

export interface MailMessageDetail extends MailMessageSummary {
  bcc: string;
  replyTo: string;
  inReplyTo: string;
  references: string;
  listUnsubscribe?: string;
  textBody: string;
  htmlBody: string;
  attachments: MailAttachmentMeta[];
}

export interface MailThread {
  id: string;
  historyId: string;
  messages: MailMessageDetail[];
}

export interface MailListResult {
  messages: MailMessageSummary[];
  nextPageToken: string | null;
  resultSizeEstimate: number;
}

export interface MailComposePayload {
  draftId?: string;
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  threadId?: string;
  inReplyTo?: string;
  references?: string;
  senderName?: string;
  attachments?: MailAttachmentUpload[];
}

export interface MailSyncResult {
  mode: 'initial' | 'incremental' | 'recovery';
  resetRequired: boolean;
  historyId: string;
  addedMessageIds: string[];
  newMessages: MailMessageSummary[];
  changed: boolean;
}

export interface MailProviderCapabilities {
  id: MailProviderId;
  name: string;
  supported: boolean;
  statusLabel: string;
  description: string;
}

export interface MailProviderAdapter {
  readonly id: MailProviderId;
  readonly name: string;
  readonly supported: boolean;
  getProfile(accessToken: string): Promise<{
    email: string;
    displayName: string;
    picture: string;
    messagesTotal: number;
    threadsTotal: number;
    historyId: string;
  }>;
  listLabels(accessToken: string, refresh?: boolean): Promise<MailLabel[]>;
  createLabel(accessToken: string, name: string): Promise<MailLabel>;
  deleteLabel(accessToken: string, labelId: string): Promise<void>;
  listMessages(
    accessToken: string,
    opts: { folder: MailFolderId; q?: string; pageToken?: string | null; maxResults?: number; refresh?: boolean }
  ): Promise<MailListResult>;
  listDrafts(accessToken: string, refresh?: boolean): Promise<MailMessageSummary[]>;
  getMessage(accessToken: string, messageId: string): Promise<MailMessageDetail>;
  getThread(accessToken: string, threadId: string): Promise<MailThread>;
  getDraft(accessToken: string, draftId: string): Promise<MailMessageDetail>;
  saveDraft(accessToken: string, payload: MailComposePayload): Promise<{ draftId: string; messageId: string; threadId: string }>;
  deleteDraft(accessToken: string, draftId: string): Promise<void>;
  sendDraft(accessToken: string, draftId: string): Promise<{ id: string; threadId: string }>;
  sendMessage(accessToken: string, payload: MailComposePayload): Promise<{ id: string; threadId: string; from: string }>;
  modifyMessage(
    accessToken: string,
    messageId: string,
    addLabelIds: string[],
    removeLabelIds: string[]
  ): Promise<{ id: string; labelIds: string[] }>;
  batchModify(
    accessToken: string,
    ids: string[],
    addLabelIds: string[],
    removeLabelIds: string[]
  ): Promise<void>;
  trashMessage(accessToken: string, messageId: string): Promise<void>;
  untrashMessage(accessToken: string, messageId: string): Promise<void>;
  downloadAttachment(
    accessToken: string,
    messageId: string,
    attachmentId: string,
    filename: string,
    mimeType: string
  ): Promise<Blob>;
  syncHistory(accessToken: string, startHistoryId?: string): Promise<MailSyncResult>;
}
