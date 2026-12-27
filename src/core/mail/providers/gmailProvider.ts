// MashOS Mail — Gmail API Provider Adapter (routes through /api/mail/*)
import { getFirebaseIdToken } from '../../firebase.ts';
import type {
  MailComposePayload,
  MailFolderId,
  MailLabel,
  MailListResult,
  MailMessageDetail,
  MailMessageSummary,
  MailProviderAdapter,
  MailSyncResult,
  MailThread
} from '../types.ts';

export class MailApiError extends Error {
  public status: number;
  public code: string;
  constructor(status: number, message: string, code = 'MAIL_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function buildAuthHeaders(accessToken: string, hasJsonBody = false): Promise<HeadersInit> {
  const firebaseToken = await getFirebaseIdToken();
  const headers: Record<string, string> = {
    'X-Gmail-Access-Token': accessToken
  };
  if (firebaseToken) {
    headers['Authorization'] = `Bearer ${firebaseToken}`;
  }
  if (hasJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

async function mailRequest<T>(accessToken: string, path: string, init: RequestInit = {}): Promise<T> {
  const hasJsonBody = Boolean(init.body && typeof init.body === 'string');
  const headers = await buildAuthHeaders(accessToken, hasJsonBody);
  const resp = await fetch(`/api/mail${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...headers,
      ...(init.headers || {})
    }
  });

  if (!resp.ok) {
    let errBody: any = null;
    try {
      errBody = await resp.json();
    } catch {
      errBody = null;
    }
    const msg = errBody?.error || `Mail request failed (${resp.status}).`;
    const code = errBody?.code || (resp.status === 401 ? 'GMAIL_TOKEN_EXPIRED' : 'MAIL_ERROR');
    throw new MailApiError(resp.status, msg, code);
  }

  return resp.json() as Promise<T>;
}

export const gmailProvider: MailProviderAdapter = {
  id: 'gmail',
  name: 'Gmail',
  supported: true,

  getProfile(accessToken) {
    return mailRequest(accessToken, '/profile');
  },

  async listLabels(accessToken, refresh = false) {
    const resp = await mailRequest<{ labels: MailLabel[] }>(accessToken, `/labels${refresh ? '?refresh=1' : ''}`);
    return Array.isArray(resp.labels) ? resp.labels : [];
  },

  createLabel(accessToken, name) {
    return mailRequest<MailLabel>(accessToken, '/labels', {
      method: 'POST',
      body: JSON.stringify({ name })
    });
  },

  async deleteLabel(accessToken, labelId) {
    await mailRequest(accessToken, `/labels/${encodeURIComponent(labelId)}`, { method: 'DELETE' });
  },

  listMessages(accessToken, opts: { folder: MailFolderId; q?: string; pageToken?: string | null; maxResults?: number; refresh?: boolean }) {
    const params = new URLSearchParams();
    params.set('folder', opts.folder);
    if (opts.q?.trim()) params.set('q', opts.q.trim());
    if (opts.pageToken) params.set('pageToken', opts.pageToken);
    if (opts.maxResults) params.set('maxResults', String(opts.maxResults));
    if (opts.refresh) params.set('refresh', '1');
    return mailRequest<MailListResult>(accessToken, `/messages?${params.toString()}`);
  },

  async listDrafts(accessToken, refresh = false) {
    const resp = await mailRequest<{ drafts: MailMessageSummary[] }>(accessToken, `/drafts${refresh ? '?refresh=1' : ''}`);
    return Array.isArray(resp.drafts) ? resp.drafts : [];
  },

  getMessage(accessToken, messageId) {
    return mailRequest<MailMessageDetail>(accessToken, `/messages/${encodeURIComponent(messageId)}`);
  },

  getThread(accessToken, threadId) {
    return mailRequest<MailThread>(accessToken, `/threads/${encodeURIComponent(threadId)}`);
  },

  getDraft(accessToken, draftId) {
    return mailRequest<MailMessageDetail>(accessToken, `/drafts/${encodeURIComponent(draftId)}`);
  },

  saveDraft(accessToken, payload: MailComposePayload) {
    if (payload.draftId) {
      return mailRequest(accessToken, `/drafts/${encodeURIComponent(payload.draftId)}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
    }
    return mailRequest(accessToken, '/drafts', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  async deleteDraft(accessToken, draftId) {
    await mailRequest(accessToken, `/drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' });
  },

  sendDraft(accessToken, draftId) {
    return mailRequest(accessToken, `/drafts/${encodeURIComponent(draftId)}/send`, { method: 'POST' });
  },

  sendMessage(accessToken, payload: MailComposePayload) {
    return mailRequest(accessToken, '/send', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  modifyMessage(accessToken, messageId, addLabelIds, removeLabelIds) {
    return mailRequest(accessToken, `/messages/${encodeURIComponent(messageId)}/modify`, {
      method: 'POST',
      body: JSON.stringify({ addLabelIds, removeLabelIds })
    });
  },

  async batchModify(accessToken, ids, addLabelIds, removeLabelIds) {
    await mailRequest(accessToken, '/messages/batch-modify', {
      method: 'POST',
      body: JSON.stringify({ ids, addLabelIds, removeLabelIds })
    });
  },

  async trashMessage(accessToken, messageId) {
    await mailRequest(accessToken, `/messages/${encodeURIComponent(messageId)}/trash`, { method: 'POST' });
  },

  async untrashMessage(accessToken, messageId) {
    await mailRequest(accessToken, `/messages/${encodeURIComponent(messageId)}/untrash`, { method: 'POST' });
  },

  async downloadAttachment(accessToken, messageId, attachmentId, filename, mimeType) {
    const headers = await buildAuthHeaders(accessToken);
    const params = new URLSearchParams({ filename, mimeType });
    const resp = await fetch(
      `/api/mail/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}?${params.toString()}`,
      { credentials: 'include', headers }
    );
    if (!resp.ok) {
      let msg = `Failed to download attachment (${resp.status}).`;
      try {
        const j = await resp.json();
        if (j?.error) msg = j.error;
      } catch { /* ignore */ }
      throw new MailApiError(resp.status, msg);
    }
    return resp.blob();
  },

  syncHistory(accessToken, startHistoryId?: string) {
    return mailRequest<MailSyncResult>(accessToken, '/sync', {
      method: 'POST',
      body: JSON.stringify({ startHistoryId: startHistoryId || '' })
    });
  }
};
