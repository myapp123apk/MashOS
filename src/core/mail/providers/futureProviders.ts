// MashOS Mail — Extensible Provider Registry for Future Outlook & Yahoo Support
import type { MailProviderAdapter, MailProviderCapabilities, MailProviderId } from '../types.ts';
import { gmailProvider } from './gmailProvider.ts';

function createPlannedAdapter(id: MailProviderId, name: string): MailProviderAdapter {
  const unsupported = async (): Promise<never> => {
    throw new Error(`${name} integration is planned for a future update. Connect a Gmail account to use Mail now.`);
  };
  return {
    id,
    name,
    supported: false,
    getProfile: unsupported,
    listLabels: unsupported,
    createLabel: unsupported,
    deleteLabel: unsupported,
    listMessages: unsupported,
    listDrafts: unsupported,
    getMessage: unsupported,
    getThread: unsupported,
    getDraft: unsupported,
    saveDraft: unsupported,
    deleteDraft: unsupported,
    sendDraft: unsupported,
    sendMessage: unsupported,
    modifyMessage: unsupported,
    batchModify: unsupported,
    trashMessage: unsupported,
    untrashMessage: unsupported,
    downloadAttachment: unsupported,
    syncHistory: unsupported
  };
}

export const outlookProvider = createPlannedAdapter('outlook', 'Outlook / Microsoft 365');
export const yahooProvider = createPlannedAdapter('yahoo', 'Yahoo Mail');

export const MAIL_PROVIDERS: Record<MailProviderId, MailProviderAdapter> = {
  gmail: gmailProvider,
  outlook: outlookProvider,
  yahoo: yahooProvider
};

export const MAIL_PROVIDER_CAPABILITIES: MailProviderCapabilities[] = [
  {
    id: 'gmail',
    name: 'Gmail',
    supported: true,
    statusLabel: 'Ready',
    description: 'Full send, receive, drafts, labels, search, attachments, and history sync.'
  },
  {
    id: 'outlook',
    name: 'Outlook / Microsoft 365',
    supported: false,
    statusLabel: 'Coming soon',
    description: 'Architecture ready for Microsoft Graph OAuth mail adapter.'
  },
  {
    id: 'yahoo',
    name: 'Yahoo Mail',
    supported: false,
    statusLabel: 'Coming soon',
    description: 'Architecture ready for Yahoo Mail OAuth adapter.'
  }
];
