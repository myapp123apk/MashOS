// MashChat Core Engine - WhatsApp-Style Real-Time Messaging Architecture
// Features: Real-Time Firestore Synchronization & OnSnapshot Listeners, BroadcastChannel sync,
// Voice notes recording & playback, Media/Doc attachments, Status Stories, Message Reactions,
// Quotes/Replies, Double Checks (✓, ✓✓, ✓✓), and WhatsApp Yellow & White Aesthetic.

import { authManager, generateRandomUserId, isValidMoId } from './auth.ts';
import { db, auth, storage } from './firebase.ts';
import {
  collection,
  query,
  orderBy,
  onSnapshot,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  arrayUnion,
  where,
  limit,
  type Unsubscribe
} from 'firebase/firestore';
import { ref as storageRef, uploadString, getDownloadURL } from 'firebase/storage';
import { notifications } from './notifications.ts';
import { weatherService } from './weatherService.ts';
import { escapeHTML, isSafeHttpUrl, isSafeImageUrl, refreshIcons } from './utils.ts';
import { osConfirm, osPrompt } from './osDialog.ts';
import { CLOUD_APP_STATE_EVENT, userCloudSync } from './userCloudSync.ts';
import { isVmSandboxMode } from './vmSandbox.ts';
import type { ChatMessage, ChatContact, UserStatusStory } from '../apps/chatApp.ts';

export class ChatEngine {
  private contacts: ChatContact[] = [];
  private messages: Record<string, ChatMessage[]> = {}; // chatId -> messages
  private activeChatId: string | null = null;
  private channel: BroadcastChannel | null = null;
  private replyingTo: ChatMessage | null = null;

  // Real-time Firestore Listeners
  private activeMessagesUnsub: Unsubscribe | null = null;
  private conversationsUnsub: Unsubscribe | null = null;
  private globalMassUnsub: Unsubscribe | null = null;
  private isFirestoreSyncActive: boolean = false;
  private lastCloudChatUpdatedAt: number = 0;

  // Audio recording state
  private mediaRecorder: MediaRecorder | null = null;
  private audioChunks: Blob[] = [];
  private recordingInterval: any = null;
  private recordingSeconds: number = 0;

  // Status Stories
  private statusStories: UserStatusStory[] = [];
  private deletedMessageIds: Set<string> = new Set();

  private loadDeletedTombstones() {
    const saved = userCloudSync.getAppState<{ ids?: string[] }>('chat_tombstones', { ids: [] });
    this.deletedMessageIds = new Set(Array.isArray(saved.ids) ? saved.ids : []);
  }

  private saveDeletedTombstones() {
    userCloudSync.setAppState('chat_tombstones', { ids: Array.from(this.deletedMessageIds).slice(-500) }, true);
  }

  constructor() {
    this.initRealtimeChannel();
    this.loadPersistedData();
    this.bindWindowController();
    this.initFirestoreSync();
    if (typeof window !== 'undefined') {
      setInterval(() => {
        if (navigator.onLine && auth?.currentUser) {
          void this.refreshCloudSilent();
        }
      }, 60_000);
      window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
        const detail = (ev as CustomEvent).detail;
        if (!detail || detail.appId === 'chat_tombstones') {
          this.loadDeletedTombstones();
          for (const cid of Object.keys(this.messages)) {
            this.messages[cid] = (this.messages[cid] || []).filter(m => !this.deletedMessageIds.has(m.id));
          }
          if (this.activeChatId) this.renderMessages();
        }
      });
    }
    authManager.onUserChange((user) => {
      if (this.activeMessagesUnsub) {
        this.activeMessagesUnsub();
        this.activeMessagesUnsub = null;
      }
      if (this.conversationsUnsub) {
        this.conversationsUnsub();
        this.conversationsUnsub = null;
      }
      if (this.globalMassUnsub) {
        this.globalMassUnsub();
        this.globalMassUnsub = null;
      }
      Object.values(this.activeAudios).forEach(a => {
        try { a.pause(); a.src = ''; } catch { /* ignore */ }
      });
      this.activeAudios = {};
      this.isFirestoreSyncActive = false;
      this.activeChatId = null;
      this.replyingTo = null;
      this.contacts = [];
      this.messages = {};
      this.statusStories = [];
      this.deletedMessageIds = new Set();
      this.loadPersistedData();
      this.renderContactsList();
      this.renderStatusStories();
      if (this.activeChatId) {
        this.openChat(this.activeChatId);
      }
      if (user && auth?.currentUser && isValidMoId(user.userId)) {
        this.initFirestoreSync(true);
        this.loadCloudChatData();
      }
    });
  }

  private initRealtimeChannel() {
    if (isVmSandboxMode()) return;
    try {
      this.channel = new BroadcastChannel('mashchat_realtime_sync');
      this.channel.onmessage = (event) => {
        this.handleRemoteBroadcast(event.data);
      };
    } catch (e) {
      console.warn("BroadcastChannel not supported in this context:", e);
    }
  }

  private loadPersistedData() {
    this.loadDeletedTombstones();
    this.contacts = [];

    // 🌍 Global Mass Chat - real-time Firestore synchronized channel for all users
    const globalMassChat: ChatContact = {
      id: 'global_mass_chat',
      userId: 'MASS_CHAT',
      name: '🌍 Global Mass Chat',
      emoji: '🌐',
      bio: 'Real-time multi-user community chat synced across all devices via Firestore',
      isGroup: true,
      unreadCount: 0,
      isOnline: true,
      lastMessage: 'Welcome to MashOS Global Mass Chat! Real-time Firestore sync enabled.'
    };

    this.contacts.unshift(globalMassChat);

    if (!this.activeChatId) {
      this.activeChatId = 'global_mass_chat';
    }

    this.messages = {};
    this.statusStories = [];
  }

  private saveLocalOnly() {
    // Session cache lives strictly in memory; persistent state syncs to Firestore
  }

  private saveData() {
    this.saveLocalOnly();

    // Sync to Cloud Storage in Firestore when authenticated
    if (auth?.currentUser) {
      this.syncCloudChatData();
    }
  }

  public async syncCloudChatData(): Promise<boolean> {
    if (!db || !auth?.currentUser) return false;
    try {
      const uid = auth.currentUser.uid;
      const userKey = uid.replace(/[^a-zA-Z0-9_-]/g, '_');

      // 1. Sync contacts list
      const contactsPayload = {
        contacts: this.contacts,
        ownerId: userKey,
        ownerUid: uid,
        updatedAt: Date.now()
      };
      await setDoc(doc(db, 'users', userKey, 'chats', 'contacts_list'), contactsPayload, { merge: true });
      await setDoc(doc(db, 'mashos_cloud', `chat_contacts_${userKey}`), contactsPayload, { merge: true });

      // 2. Full chat backup: messages, conversations, and status stories
      const sanitizedMessages: Record<string, ChatMessage[]> = {};
      for (const [chatId, msgs] of Object.entries(this.messages)) {
        const sliced = (msgs || []).slice(-150);
        const processed: ChatMessage[] = [];
        for (const m of sliced) {
          let mediaUrl = m.mediaUrl;
          if (mediaUrl && mediaUrl.startsWith('data:') && mediaUrl.length > 80000) {
            if (storage) {
              try {
                const safeId = m.id.replace(/[^a-zA-Z0-9_-]/g, '_');
                const ref = storageRef(storage, `users/${uid}/chat/${safeId}`);
                await uploadString(ref, mediaUrl, 'data_url');
                mediaUrl = await getDownloadURL(ref);
                m.mediaUrl = mediaUrl;
              } catch {
                mediaUrl = undefined;
              }
            } else {
              mediaUrl = undefined;
            }
          }
          const copy: ChatMessage = { ...m };
          if (mediaUrl) copy.mediaUrl = mediaUrl;
          else delete copy.mediaUrl;
          processed.push(copy);
        }
        sanitizedMessages[chatId] = processed;
      }

      const backupPayload = {
        contacts: this.contacts,
        messages: sanitizedMessages,
        statusStories: this.statusStories,
        totalConversations: Object.keys(this.messages).length,
        totalContacts: this.contacts.length,
        ownerId: userKey,
        ownerUid: uid,
        updatedAt: Date.now()
      };
      await setDoc(doc(db, 'users', userKey, 'chats', 'backup'), backupPayload, { merge: true });
      await setDoc(doc(db, 'mashos_cloud', `chat_backup_${userKey}`), backupPayload, { merge: true });

      this.updateCloudStatusBadge('Cloud Synced');
      return true;
    } catch (e) {
      console.warn("Failed to sync chat cloud storage data:", e);
      this.updateCloudStatusBadge('Error');
      return false;
    }
  }

  public async loadCloudChatData(silent: boolean = false): Promise<boolean> {
    if (!db || !auth?.currentUser) return false;
    try {
      const userKey = auth.currentUser.uid.replace(/[^a-zA-Z0-9_-]/g, '_');
      if (!silent) {
        this.updateCloudStatusBadge('Syncing...');
      }

      // Check full backup document first
      const backupSnap = await getDoc(doc(db, 'users', userKey, 'chats', 'backup'));
      let backupData = backupSnap.exists() ? backupSnap.data() : null;

      if (!backupData) {
        const altBackupSnap = await getDoc(doc(db, 'mashos_cloud', `chat_backup_${userKey}`));
        if (altBackupSnap.exists()) backupData = altBackupSnap.data();
      }

      if (backupData) {
        const remoteUpdatedAt = Number(backupData.updatedAt || 0);
        if (silent && remoteUpdatedAt > 0 && remoteUpdatedAt <= this.lastCloudChatUpdatedAt) {
          return true;
        }

        let changed = false;

        // 1. Merge Contacts
        if (Array.isArray(backupData.contacts)) {
          for (const rc of backupData.contacts) {
            if (rc.id === 'c1' || rc.id === 'c2' || rc.name === 'Sarah Connor' || rc.name === 'Alex Rivera') continue;
            const idx = this.contacts.findIndex(c => c.id === rc.id || (rc.userId && c.userId === rc.userId));
            if (idx === -1) {
              this.contacts.push(rc);
              changed = true;
            } else if (JSON.stringify(this.contacts[idx]) !== JSON.stringify({ ...this.contacts[idx], ...rc })) {
              this.contacts[idx] = { ...this.contacts[idx], ...rc };
              changed = true;
            }
          }
        }

        // 2. Merge Messages
        if (backupData.messages && typeof backupData.messages === 'object') {
          for (const [chatId, remoteMsgs] of Object.entries(backupData.messages as Record<string, ChatMessage[]>)) {
            const validRemote = (remoteMsgs || []).filter(rm => rm && !this.deletedMessageIds.has(rm.id));
            if (!this.messages[chatId]) {
              this.messages[chatId] = validRemote;
              changed = true;
            } else {
              const existingMap = new Map(this.messages[chatId].filter(m => !this.deletedMessageIds.has(m.id)).map(m => [m.id, m]));
              let chatChanged = false;
              for (const rm of validRemote) {
                if (!existingMap.has(rm.id)) {
                  existingMap.set(rm.id, rm);
                  chatChanged = true;
                } else {
                  const loc = existingMap.get(rm.id)!;
                  if (rm.isDeleted && !loc.isDeleted) {
                    existingMap.set(rm.id, { ...loc, ...rm });
                    chatChanged = true;
                  }
                }
              }
              if (chatChanged) {
                this.messages[chatId] = Array.from(existingMap.values()).sort((a, b) => a.timestamp - b.timestamp);
                changed = true;
              }
            }
          }
        }

        // 3. Merge Stories
        if (Array.isArray(backupData.statusStories)) {
          const storyMap = new Map(this.statusStories.map(s => [s.id, s]));
          for (const s of backupData.statusStories) {
            if (!storyMap.has(s.id)) {
              storyMap.set(s.id, s);
              changed = true;
            }
          }
          if (changed) {
            this.statusStories = Array.from(storyMap.values());
          }
        }

        if (remoteUpdatedAt > this.lastCloudChatUpdatedAt) {
          this.lastCloudChatUpdatedAt = remoteUpdatedAt;
        }

        if (changed) {
          this.saveLocalOnly();
          this.renderContactsList();
          if (!silent || !this.isUserTypingInChat()) {
            this.renderMessages();
          }
          this.renderStatusStories();
        }
      } else {
        // Fallback to legacy contacts_list doc
        const snap = await getDoc(doc(db, 'users', userKey, 'chats', 'contacts_list'));
        if (snap.exists() && snap.data()?.contacts) {
          const remoteContacts = snap.data().contacts;
          let changed = false;
          for (const rc of remoteContacts) {
            if (rc.id === 'c1' || rc.id === 'c2' || rc.name === 'Sarah Connor' || rc.name === 'Alex Rivera') continue;
            const idx = this.contacts.findIndex(c => c.id === rc.id || (rc.userId && c.userId === rc.userId));
            if (idx === -1) {
              this.contacts.push(rc);
              changed = true;
            } else if (JSON.stringify(this.contacts[idx]) !== JSON.stringify({ ...this.contacts[idx], ...rc })) {
              this.contacts[idx] = { ...this.contacts[idx], ...rc };
              changed = true;
            }
          }
          if (changed) {
            this.saveLocalOnly();
            this.renderContactsList();
          }
        }
      }

      if (!silent) {
        this.updateCloudStatusBadge('Cloud Synced');
      }
      return true;
    } catch (e) {
      if (!silent) {
        console.warn("Failed to load chat cloud storage data:", e);
        this.updateCloudStatusBadge('Error');
      }
      return false;
    }
  }

  private isUserTypingInChat(): boolean {
    const active = document.activeElement as HTMLElement | null;
    const chatBody = document.getElementById('win-body-chat');
    if (chatBody && active && chatBody.contains(active)) {
      const tag = active.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || active.isContentEditable) return true;
    }
    return false;
  }

  public async refreshCloudSilent(): Promise<boolean> {
    if (!db || !auth?.currentUser || !navigator.onLine) return false;
    await this.syncCloudChatData();
    return await this.loadCloudChatData(true);
  }

  public updateCloudStatusBadge(status: string) {
    const badge = document.getElementById('mashchat-cloud-badge');
    if (!badge) return;
    if (status === 'Syncing...') {
      badge.innerHTML = `<i data-lucide="refresh-cw" class="w-3 h-3 text-amber-800 animate-spin"></i><span class="hidden sm:inline">Syncing...</span>`;
    } else if (status === 'Cloud Synced') {
      badge.innerHTML = `<i data-lucide="cloud" class="w-3.5 h-3.5 text-emerald-700"></i><span class="hidden sm:inline">Cloud Storage</span><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>`;
    } else {
      badge.innerHTML = `<i data-lucide="cloud-off" class="w-3.5 h-3.5 text-amber-800"></i><span class="hidden sm:inline">Cloud</span>`;
    }
    refreshIcons(badge);
  }

  public syncFromContactsApp(phonebook: any[]) {
    if (!Array.isArray(phonebook) || phonebook.length === 0) return;
    let modified = false;

    for (const c of phonebook) {
      if (!c.name) continue;
      const existing = this.contacts.find(tc =>
        (c.id && tc.id === c.id) ||
        (c.email && tc.email && tc.email.toLowerCase() === c.email.toLowerCase()) ||
        (c.phone && tc.phone && tc.phone === c.phone) ||
        (c.name && tc.name.toLowerCase() === c.name.toLowerCase())
      );

      if (existing) {
        if (existing.name !== c.name || (c.email && existing.email !== c.email) || (c.phone && existing.phone !== c.phone)) {
          existing.name = c.name;
          if (c.email) existing.email = c.email;
          if (c.phone) existing.phone = c.phone;
          modified = true;
        }
      } else {
        const newChatContact: ChatContact = {
          id: c.id || ('contact_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)),
          userId: c.userId || generateRandomUserId(),
          name: c.name,
          email: c.email,
          phone: c.phone,
          emoji: c.emoji || '👤',
          unreadCount: 0,
          isOnline: true,
          bio: c.company || c.notes || 'Contact synced from Contacts App',
          lastMessage: 'Contact synced from Contacts App',
          lastMessageTime: Date.now()
        };
        this.contacts.push(newChatContact);
        modified = true;
      }
    }

    if (modified) {
      this.saveData();
      this.renderContactsList();
    }
  }

  public startChatWithContact(contact: any) {
    if (!contact) return;
    let target = this.contacts.find(c =>
      (contact.id && c.id === contact.id) ||
      (contact.email && c.email && c.email.toLowerCase() === contact.email.toLowerCase()) ||
      (contact.name && c.name.toLowerCase() === contact.name.toLowerCase())
    );

    if (!target) {
      target = {
        id: contact.id || ('contact_' + Date.now()),
        userId: contact.userId || generateRandomUserId(),
        name: contact.name,
        email: contact.email,
        phone: contact.phone,
        emoji: '👤',
        unreadCount: 0,
        isOnline: true,
        bio: contact.company || contact.notes || 'Synced contact',
        lastMessage: 'Started chat',
        lastMessageTime: Date.now()
      };
      this.contacts.unshift(target);
      this.saveData();
      this.renderContactsList();
    }

    this.activeChatId = target.id;
    this.openChat(target.id);
  }

  public async forceCloudResync() {
    this.updateCloudStatusBadge('Syncing...');
    await this.syncCloudChatData();
    await this.loadCloudChatData();
    const phonebook = (window as any).MashContactsCtrl?.contacts;
    if (phonebook) {
      this.syncFromContactsApp(phonebook);
    }
    this.updateCloudStatusBadge('Cloud Synced');
  }

  // --- Real-Time Sync Handlers ---
  private broadcastEvent(type: string, payload: any) {
    if (this.channel) {
      try {
        this.channel.postMessage({ type, payload, senderTabTime: Date.now() });
      } catch { /* ignore */ }
    }
  }

  private handleRemoteBroadcast(msg: any) {
    if (!msg || !msg.type) return;

    if (msg.type === 'NEW_MESSAGE') {
      const incoming: ChatMessage = msg.payload;
      const chatId = incoming.recipientId === this.getCurrentUserId() ? incoming.senderId : incoming.recipientId;

      if (!this.messages[chatId]) this.messages[chatId] = [];
      // avoid duplicates
      if (!this.messages[chatId].some(m => m.id === incoming.id)) {
        this.messages[chatId].push(incoming);

        // Update contact last message
        const contact = this.contacts.find(c => c.id === chatId || c.userId === incoming.senderId);
        if (contact) {
          contact.lastMessage = incoming.text || (incoming.mediaType ? `[${incoming.mediaType}]` : 'New message');
          contact.lastMessageTime = incoming.timestamp;
          if (this.activeChatId !== chatId) {
            contact.unreadCount = (contact.unreadCount || 0) + 1;
          }
        }
        this.saveData();
        this.playPopSound();

        if (this.activeChatId === chatId) {
          this.renderMessages();
          this.markChatAsRead(chatId);
        }
        this.renderContactsList();
      }
    } else if (msg.type === 'STATUS_UPDATE') {
      const { chatId, messageId, status } = msg.payload;
      if (this.messages[chatId]) {
        const target = this.messages[chatId].find(m => m.id === messageId);
        if (target) {
          target.status = status;
          this.saveData();
          if (this.activeChatId === chatId) this.renderMessages();
        }
      }
    } else if (msg.type === 'REACTION_UPDATE') {
      const { chatId, messageId, emoji, userId } = msg.payload;
      if (this.messages[chatId]) {
        const target = this.messages[chatId].find(m => m.id === messageId);
        if (target) {
          if (!target.reactions) target.reactions = {};
          if (!target.reactions[emoji]) target.reactions[emoji] = [];
          if (!target.reactions[emoji].includes(userId)) target.reactions[emoji].push(userId);
          this.saveData();
          if (this.activeChatId === chatId) this.renderMessages();
        }
      }
    } else if (msg.type === 'DELETE_MESSAGE') {
      const { chatId, messageId, mode } = msg.payload;
      if (this.messages[chatId]) {
        const target = this.messages[chatId].find(m => m.id === messageId);
        if (target) {
          if (!mode || mode === 'everyone') {
            target.isDeleted = true;
            target.text = 'This message was deleted';
            delete target.mediaUrl;
            delete target.mediaType;
            delete target.mediaName;
            delete target.mediaSize;
            delete target.audioDuration;
            this.saveData();
            if (this.activeChatId === chatId) this.renderMessages();
          }
        }
      }
    }
  }

  public mount() {
    this.bindWindowController();
    this.initFirestoreSync();
    this.renderContactsList();
    this.renderStatusStories();
    if (!this.activeChatId) {
      this.activeChatId = 'global_mass_chat';
    }
    this.openChat(this.activeChatId);
    const msgsContainer = document.getElementById('chat-messages-container');
    if (msgsContainer && !(msgsContainer as any)._popoverCloseBound) {
      (msgsContainer as any)._popoverCloseBound = true;
      msgsContainer.addEventListener('click', () => {
        document.getElementById('chat-attachment-popover')?.classList.add('hidden');
        document.getElementById('chat-emoji-flyout')?.classList.add('hidden');
      });
    }
    refreshIcons(document.getElementById('mashchat-app-root'));
  }

  public getConversationId(chatId: string): string {
    if (chatId === 'global_mass_chat' || chatId === 'mass_chat' || chatId === 'MASS_CHAT' || chatId === 'ALL_USERS') {
      return 'global_mass_chat';
    }
    const myId = this.getCurrentUserId();
    const contact = this.contacts.find(c => c.id === chatId || c.userId === chatId);
    const targetId = contact?.userId || chatId;

    if (contact?.isGroup || chatId.startsWith('group_')) {
      return `grp_${chatId.replace(/[^a-zA-Z0-9_]/g, '')}`;
    }
    if (contact?.isSelf || targetId === myId) {
      return `self_${myId}`;
    }

    // Alphabetical canonical order so both users meet in the exact same Firestore document
    return [myId, targetId].sort().join('__');
  }

  public initFirestoreSync(force: boolean = false) {
    if (!db || !auth?.currentUser) return;
    const myId = this.getCurrentUserId();
    const user = authManager.getCurrentUser();
    if (!user || !isValidMoId(myId)) return;

    if (this.isFirestoreSyncActive && !force) return;
    if (force && this.conversationsUnsub) {
      this.conversationsUnsub();
      this.conversationsUnsub = null;
    }
    if (force && this.globalMassUnsub) {
      this.globalMassUnsub();
      this.globalMassUnsub = null;
    }
    this.isFirestoreSyncActive = true;

    const uid = auth.currentUser.uid;

    // 1. Publish/update my presence and zero-PII public directory profile in Firestore
    try {
      setDoc(doc(db, 'public_profiles', myId), {
        userId: myId,
        ownerUid: uid,
        name: user.fullname || user.username || myId,
        emoji: user.emoji || '💬',
        photoURL: user.photoURL && isSafeImageUrl(user.photoURL) ? user.photoURL : null,
        lastSeen: Date.now(),
        isOnline: true
      }, { merge: true }).catch(() => {});

      setDoc(doc(db, 'presence', myId), {
        userId: myId,
        ownerUid: uid,
        isOnline: true,
        lastActive: Date.now()
      }, { merge: true }).catch(() => {});
    } catch { /* ignore */ }

    // 2. Real-time listener for incoming conversations involving current Firebase UID
    try {
      const convsCol = collection(db, 'conversations');
      const q = query(convsCol, where('participantUids', 'array-contains', uid));

      this.conversationsUnsub = onSnapshot(q, (snapshot) => {
        snapshot.forEach(docSnap => {
          const conv = docSnap.data();
          if (conv.id === 'global_mass_chat') return;
          const rawOther = (conv.participants || []).find((p: string) => p !== myId)
            || (conv.lastSenderId && conv.lastSenderId !== myId ? conv.lastSenderId : '');
          const otherUserId = rawOther ? String(rawOther).trim().toUpperCase() : '';
          if (!otherUserId) return;

          const nextTs = Number(conv.lastMessageTime || conv.updatedAt || Date.now());
          const isIncomingFromOther = Boolean(conv.lastSenderId && conv.lastSenderId.toUpperCase() !== myId.toUpperCase());

          let contact = this.contacts.find(
            c => c.userId?.toUpperCase() === otherUserId || c.id?.toUpperCase() === otherUserId
          );
          if (!contact) {
            contact = {
              id: otherUserId,
              userId: otherUserId,
              name: conv.lastSenderId?.toUpperCase() === otherUserId
                ? (conv.lastSenderName || `User ${otherUserId}`)
                : `User ${otherUserId}`,
              emoji: '👤',
              unreadCount: (this.activeChatId !== otherUserId && isIncomingFromOther) ? 1 : 0,
              lastMessage: conv.lastMessage || 'New message',
              lastMessageTime: nextTs,
              isOnline: true
            };
            const globalIdx = this.contacts.findIndex(c => c.id === 'global_mass_chat');
            if (globalIdx === 0) {
              this.contacts.splice(1, 0, contact);
            } else {
              this.contacts.unshift(contact);
            }
            if (this.activeChatId !== contact.id && isIncomingFromOther) {
              this.playPopSound();
              notifications.add(`New message from ${contact.name}`, conv.lastMessage || 'New message', 'info', { appId: 'chat', channel: 'notification' });
            }
            this.saveLocalOnly();
            this.renderContactsList();

            getDoc(doc(db!, 'public_profiles', otherUserId)).then(snap => {
              if (snap.exists()) {
                const p = snap.data();
                if (contact) {
                  contact.name = p.name || contact.name;
                  contact.emoji = p.emoji || contact.emoji;
                  if (p.photoURL && isSafeImageUrl(p.photoURL)) {
                    contact.photoURL = p.photoURL;
                  }
                  (contact as any).uid = p.ownerUid || (contact as any).uid;
                  this.saveLocalOnly();
                  this.renderContactsList();
                  if (this.activeChatId === contact.id) {
                    const nameEl = document.getElementById('chat-active-name');
                    if (nameEl) nameEl.innerText = contact.name;
                  }
                }
              }
            }).catch(() => {});
          } else {
            const prevTs = Number(contact.lastMessageTime || 0);
            contact.lastMessage = conv.lastMessage || contact.lastMessage;
            contact.lastMessageTime = Math.max(prevTs, nextTs);
            if (nextTs > prevTs && this.activeChatId !== contact.id && isIncomingFromOther) {
              contact.unreadCount = (contact.unreadCount || 0) + 1;
              this.playPopSound();
              notifications.add(`New message from ${contact.name}`, conv.lastMessage || 'Sent attachment', 'info', { appId: 'chat', channel: 'notification' });
            }
            this.saveLocalOnly();
            this.renderContactsList();
          }
        });
      }, (err) => {
        console.warn("Firestore conversations sync notice:", err.message);
      });
    } catch (e) {
      console.warn("Failed to set up Firestore conversations listener:", e);
    }

    // 3. Real-time listener for Global Mass Chat conversation metadata
    try {
      this.globalMassUnsub = onSnapshot(doc(db, 'conversations', 'global_mass_chat'), (docSnap) => {
        if (docSnap.exists()) {
          const conv = docSnap.data();
          const gChat = this.contacts.find(c => c.id === 'global_mass_chat');
          if (gChat && conv.lastMessage) {
            gChat.lastMessage = conv.lastMessage;
            if (conv.lastMessageTime) gChat.lastMessageTime = conv.lastMessageTime;
            this.saveData();
            this.renderContactsList();
          }
        }
      }, () => {});
    } catch { /* ignore */ }
  }

  public subscribeToMessages(chatId: string) {
    if (this.activeMessagesUnsub) {
      this.activeMessagesUnsub();
      this.activeMessagesUnsub = null;
    }

    if (!db || !auth?.currentUser) return;

    try {
      const convId = this.getConversationId(chatId);
      const msgsCol = collection(db, 'conversations', convId, 'messages');
      const q = query(msgsCol, orderBy('timestamp', 'asc'), limit(250));

      this.activeMessagesUnsub = onSnapshot(q, (snapshot) => {
        const remoteMsgs: ChatMessage[] = [];
        snapshot.forEach(docSnap => {
          const d = docSnap.data();
          remoteMsgs.push({
            id: d.id || docSnap.id,
            senderId: d.senderId,
            senderName: d.senderName,
            senderEmoji: d.senderEmoji,
            senderPhoto: d.senderPhoto,
            recipientId: d.recipientId || chatId,
            text: d.text,
            timestamp: d.timestamp || Date.now(),
            status: d.status || 'delivered',
            replyTo: d.replyTo,
            mediaType: d.mediaType,
            mediaUrl: d.mediaUrl,
            mediaName: d.mediaName,
            mediaSize: d.mediaSize,
            audioDuration: d.audioDuration,
            reactions: d.reactions,
            isStarred: d.isStarred,
            isDeleted: d.isDeleted,
            deletedForUsers: d.deletedForUsers || []
          });
        });

        if (remoteMsgs.length > 0) {
          const myId = this.getCurrentUserId();
          const existing = (this.messages[chatId] || []).filter(m => !this.deletedMessageIds.has(m.id));
          const map = new Map<string, ChatMessage>();
          for (const m of existing) map.set(m.id, m);
          for (const rm of remoteMsgs) {
            if (this.deletedMessageIds.has(rm.id)) continue;
            map.set(rm.id, rm);
          }
          const merged = Array.from(map.values()).sort((a, b) => a.timestamp - b.timestamp);
          this.messages[chatId] = merged;
          this.saveData();

          // Update contact last message & unread
          const contact = this.contacts.find(c => c.id === chatId);
          if (contact && merged.length > 0) {
            const last = merged[merged.length - 1];
            contact.lastMessage = last.text || (last.mediaType ? `[${last.mediaType}]` : 'Attachment');
            contact.lastMessageTime = last.timestamp;
            if (this.activeChatId !== chatId && last.senderId !== myId) {
              contact.unreadCount = (contact.unreadCount || 0) + 1;
            }
          }

          if (this.activeChatId === chatId) {
            this.renderMessages();
            this.markChatAsRead(chatId);
          }
          this.renderContactsList();
        }
      }, (err) => {
        console.warn("Firestore messages onSnapshot notice:", err.message);
      });
    } catch (e) {
      console.warn("Failed to subscribe to active messages:", e);
    }
  }

  private getCurrentUserId(): string {
    const user = authManager.getCurrentUser() || (window as any).currentUserAccount;
    if (isValidMoId(user?.userId)) return user!.userId!.trim().toUpperCase();
    if (user?.userId) return String(user.userId).trim();
    if (user?.uid) return String(user.uid);
    if (auth?.currentUser?.uid) return auth.currentUser.uid;
    if (user?.username) return String(user.username).trim();
    return 'local_user';
  }

  private getCurrentUserName(): string {
    const user = authManager.getCurrentUser();
    return user?.fullname || 'MashOS User';
  }

  // --- Contacts & Group Management ---
  public addContact(name: string, userId: string, emoji?: string): ChatContact {
    const trimmedId = userId.trim().toUpperCase();
    let contact = this.contacts.find(c => c.userId?.toUpperCase() === trimmedId || c.id?.toUpperCase() === trimmedId);
    if (!contact) {
      contact = {
        id: trimmedId,
        userId: trimmedId,
        name: name.trim() || trimmedId,
        emoji: emoji || '👤',
        unreadCount: 0,
        isOnline: true,
        bio: 'Hey there! I am using Chat.'
      };
      const globalIdx = this.contacts.findIndex(c => c.id === 'global_mass_chat');
      if (globalIdx === 0) {
        this.contacts.splice(1, 0, contact);
      } else {
        this.contacts.unshift(contact);
      }
      this.saveData();

      // Check Firestore public directory for actual registered user profile
      if (db && auth?.currentUser) {
        getDoc(doc(db, 'public_profiles', trimmedId)).then(snap => {
          if (snap.exists()) {
            const p = snap.data();
            if (contact) {
              if (!name.trim() || contact.name === trimmedId) {
                contact.name = p.name || contact.name;
              }
              contact.emoji = p.emoji || contact.emoji;
              if (p.photoURL && isSafeImageUrl(p.photoURL)) {
                contact.photoURL = p.photoURL;
              }
              (contact as any).uid = p.ownerUid || (contact as any).uid;
              this.saveData();
              this.renderContactsList();
              if (this.activeChatId === contact.id) {
                const nameEl = document.getElementById('chat-active-name');
                const avatarEl = document.getElementById('chat-active-avatar');
                if (nameEl) nameEl.innerText = contact.name;
                if (avatarEl) {
                  if (contact.photoURL && isSafeImageUrl(contact.photoURL)) {
                    avatarEl.innerHTML = `<img src="${escapeHTML(contact.photoURL)}" class="w-full h-full object-cover rounded-full" alt="avatar" />`;
                  } else {
                    avatarEl.innerText = contact.emoji || '👤';
                  }
                }
              }
            }
          }
        }).catch(() => {});
      }
    }
    this.renderContactsList();
    this.openChat(contact.id);
    return contact;
  }

  public createGroup(name: string, emoji: string = '👥'): ChatContact {
    const randBytes = new Uint16Array(1);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(randBytes);
    else randBytes[0] = Math.floor(Math.random() * 9000);
    const group: ChatContact = {
      id: 'group_' + Date.now().toString(36),
      userId: 'GROUP_' + (1000 + (randBytes[0] % 9000)),
      name: name.trim() || 'New Group',
      emoji: emoji || '👥',
      isGroup: true,
      unreadCount: 0,
      bio: 'MashOS Group Conversation',
      isOnline: true
    };
    this.contacts.unshift(group);
    this.saveData();
    this.renderContactsList();
    this.openChat(group.id);
    return group;
  }

  public startSelfChat() {
    const user = authManager.getCurrentUser();
    const myId = this.getCurrentUserId();
    let self = this.contacts.find(c => c.isSelf);
    if (!self) {
      self = {
        id: 'self_' + myId,
        userId: myId,
        name: `${user?.fullname || 'You'} (Message Yourself)`,
        emoji: '📌',
        isSelf: true,
        unreadCount: 0,
        bio: 'Private notes, saved media & bookmarks'
      };
      this.contacts.unshift(self);
      this.saveData();
    }
    this.renderContactsList();
    this.openChat(self.id);
  }

  // --- Rendering UI Lists ---
  public renderContactsList(filterQuery: string = '') {
    const container = document.getElementById('chat-contacts-container');
    if (!container) return;

    const q = filterQuery.toLowerCase().trim();
    const filtered = this.contacts.filter(c => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.userId.toLowerCase().includes(q) ||
        (c.lastMessage && c.lastMessage.toLowerCase().includes(q))
      );
    });

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="p-6 text-center text-gray-400 space-y-2">
          <div class="text-3xl">📭</div>
          <p class="text-xs font-semibold text-gray-500">No chats yet</p>
          <p class="text-[11px] text-gray-400">Click "+" at the top to start a chat with any MO ID (e.g. MO4912).</p>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map(c => {
      const isActive = this.activeChatId === c.id;
      const timeStr = c.lastMessageTime ? this.formatTime(c.lastMessageTime) : '';
      const safeAvatar = c.photoURL && isSafeImageUrl(c.photoURL) ? c.photoURL : '';

      return `
        <div data-chat-id="${escapeHTML(c.id)}" onclick="window.MashChatCtrl.openChat(this.dataset.chatId)"
          class="group relative flex items-center space-x-3 p-3 hover:bg-amber-50/70 transition cursor-pointer select-none ${isActive ? 'bg-amber-100/60 border-l-4 border-amber-500' : ''}">
          <!-- Contact Avatar -->
          <div class="relative shrink-0">
            <div class="w-11 h-11 rounded-full bg-gradient-to-tr from-amber-400 to-amber-600 text-white font-bold flex items-center justify-center text-lg shadow-sm overflow-hidden">
              ${safeAvatar ? `<img src="${escapeHTML(safeAvatar)}" class="w-full h-full object-cover rounded-full" alt="avatar" />` : escapeHTML(c.emoji || '👤')}
            </div>
            ${c.isOnline ? `<span class="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white"></span>` : ''}
          </div>

          <!-- Name & Preview -->
          <div class="flex-1 min-w-0">
            <div class="flex items-center justify-between">
              <h4 class="font-bold text-xs text-gray-900 truncate flex items-center space-x-1.5">
                <span>${escapeHTML(c.name)}</span>
                ${c.id === 'global_mass_chat' ? `<span class="text-[9px] px-1.5 py-0.2 bg-emerald-100 text-emerald-800 rounded font-bold font-mono">LIVE SYNC</span>` : (c.isGroup ? `<span class="text-[9px] px-1 py-0.2 bg-amber-200 text-amber-900 rounded font-semibold">Group</span>` : '')}
              </h4>
              <div class="flex items-center gap-1 shrink-0 ml-1">
                <span class="text-[10px] text-gray-400 font-mono">${escapeHTML(timeStr)}</span>
                ${c.id === 'global_mass_chat' ? '' : `
                <button type="button" data-chat-id="${escapeHTML(c.id)}" onclick="event.stopPropagation(); window.MashChatCtrl.deleteChat(this.dataset.chatId)"
                  title="Delete Chat"
                  class="opacity-0 group-hover:opacity-100 p-1 rounded-md hover:bg-red-100 text-gray-400 hover:text-red-600 transition cursor-pointer">
                  <i data-lucide="trash-2" class="w-3 h-3"></i>
                </button>`}
              </div>
            </div>
            <div class="flex items-center justify-between mt-0.5">
              <p class="text-xs text-gray-500 truncate text-left pr-2">
                ${c.isTyping ? `<span class="text-emerald-600 font-semibold italic">typing...</span>` : escapeHTML(c.lastMessage || c.bio || 'Tap to chat')}
              </p>
              ${c.unreadCount > 0 ? `
                <span class="px-1.5 py-0.2 rounded-full bg-amber-500 text-white text-[10px] font-bold shrink-0 shadow-xs">
                  ${c.unreadCount}
                </span>
              ` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');

    // Update total unread badge
    const totalUnread = this.contacts.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
    const badge = document.getElementById('chat-total-unread-badge');
    if (badge) {
      if (totalUnread > 0) {
        badge.innerText = String(totalUnread);
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }

    refreshIcons(container);
  }

  // --- Open Conversation ---
  public openChat(chatId: string) {
    this.activeChatId = chatId;
    const contact = this.contacts.find(c => c.id === chatId);
    if (!contact) return;

    // Responsive sidebar / conversation pane toggle on narrow windows or mobile screens
    const rootEl = document.getElementById('mashchat-app-root');
    const sidebarPane = document.getElementById('chat-sidebar-pane');
    const mainArea = document.getElementById('chat-main-area');
    const backBtn = document.getElementById('chat-mobile-back-btn');
    const isNarrow = (rootEl ? rootEl.clientWidth > 0 && rootEl.clientWidth < 680 : false) || window.innerWidth < 768;

    if (isNarrow) {
      sidebarPane?.classList.add('hidden');
      mainArea?.classList.remove('hidden');
      mainArea?.classList.add('flex');
      backBtn?.classList.remove('hidden');
    } else {
      sidebarPane?.classList.remove('hidden');
      mainArea?.classList.remove('hidden');
      mainArea?.classList.add('flex');
      backBtn?.classList.add('hidden');
    }

    // Show conversation pane, hide empty placeholder
    document.getElementById('chat-empty-state')?.classList.add('hidden');
    document.getElementById('chat-conversation-pane')?.classList.remove('hidden');

    // Subscribe to real-time Firestore messages for this chat!
    this.subscribeToMessages(chatId);

    // Update Header
    const nameEl = document.getElementById('chat-active-name');
    const avatarEl = document.getElementById('chat-active-avatar');
    const idPill = document.getElementById('chat-active-id-pill');
    const statusEl = document.getElementById('chat-active-status');

    if (nameEl) nameEl.innerText = contact.name;
    if (idPill) idPill.innerText = contact.id === 'global_mass_chat' ? 'PUBLIC' : contact.userId;
    if (avatarEl) {
      if (contact.photoURL && isSafeImageUrl(contact.photoURL)) {
        avatarEl.innerHTML = `<img src="${escapeHTML(contact.photoURL)}" class="w-full h-full object-cover rounded-full" alt="avatar" />`;
      } else {
        avatarEl.innerText = contact.emoji || '👤';
      }
    }
    if (statusEl) {
      if (contact.id === 'global_mass_chat') {
        statusEl.innerHTML = `
          <span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
          <span class="text-emerald-700 font-semibold text-[10px]">Real-Time Firestore Sync • Active</span>
        `;
      } else {
        statusEl.innerHTML = `
          <span class="w-2 h-2 rounded-full ${contact.isOnline ? 'bg-emerald-500' : 'bg-gray-400'}"></span>
          <span>${contact.isOnline ? 'Online' : 'Offline'}</span>
        `;
      }
    }

    // Hide delete controls for the protected Global Mass Chat channel
    const isGlobal = chatId === 'global_mass_chat';
    document.getElementById('chat-header-delete-btn')?.classList.toggle('hidden', isGlobal);
    document.getElementById('chat-drawer-delete-wrap')?.classList.toggle('hidden', isGlobal);

    // Mark messages as read
    this.markChatAsRead(chatId);
    this.renderContactsList();
    this.renderMessages();

    // Focus input
    const input = document.getElementById('chat-msg-input') as HTMLInputElement | null;
    input?.focus();

    refreshIcons(document.getElementById('mashchat-app-root'));
  }

  public showMobileList() {
    const sidebarPane = document.getElementById('chat-sidebar-pane');
    const mainArea = document.getElementById('chat-main-area');
    const backBtn = document.getElementById('chat-mobile-back-btn');
    sidebarPane?.classList.remove('hidden');
    mainArea?.classList.add('hidden');
    mainArea?.classList.remove('flex');
    backBtn?.classList.add('hidden');
  }

  private markChatAsRead(chatId: string) {
    const contact = this.contacts.find(c => c.id === chatId);
    if (contact) {
      contact.unreadCount = 0;
    }
    if (this.messages[chatId]) {
      this.messages[chatId].forEach(m => {
        if (m.recipientId === this.getCurrentUserId() && m.status !== 'read') {
          m.status = 'read';
          this.broadcastEvent('STATUS_UPDATE', { chatId, messageId: m.id, status: 'read' });
        }
      });
    }
    this.saveData();
  }

  // --- Render Messages Stream ---
  public renderMessages(filterQuery: string = '') {
    const container = document.getElementById('chat-messages-container');
    if (!container || !this.activeChatId) return;

    const list = this.messages[this.activeChatId] || [];
    const myId = this.getCurrentUserId();
    const myUid = auth?.currentUser?.uid;

    // Filter out messages that the current user deleted for themselves
    const visibleList = list.filter(m => {
      if (!m.deletedForUsers || m.deletedForUsers.length === 0) return true;
      if (myId && m.deletedForUsers.includes(myId)) return false;
      if (myUid && m.deletedForUsers.includes(myUid)) return false;
      return true;
    });

    const q = filterQuery.toLowerCase().trim();
    const filtered = q ? visibleList.filter(m => (m.text && m.text.toLowerCase().includes(q))) : visibleList;

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="flex flex-col items-center justify-center h-full text-center p-6 space-y-2">
          <div class="px-3 py-1.5 rounded-full bg-amber-100/80 text-amber-900 text-[11px] font-semibold border border-amber-200">
            🔒 Messages are encrypted and stored on MashOS. No random strangers.
          </div>
          <p class="text-xs text-gray-400 mt-2">Send a greeting, voice note, photo, or file to start the conversation!</p>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map(m => {
      const isMe = m.senderId === myId;
      const timeStr = this.formatTime(m.timestamp);

      // Status checkmark: sent (✓), delivered (✓✓), read (✓✓ yellow)
      let statusIcon = '';
      if (isMe) {
        if (m.status === 'read') {
          statusIcon = `<span class="text-amber-500 font-bold ml-1 text-[11px]" title="Read">✓✓</span>`;
        } else if (m.status === 'delivered') {
          statusIcon = `<span class="text-gray-400 font-semibold ml-1 text-[11px]" title="Delivered">✓✓</span>`;
        } else {
          statusIcon = `<span class="text-gray-400 font-semibold ml-1 text-[11px]" title="Sent">✓</span>`;
        }
      }

      // Reactions count pill
      const safeMsgId = escapeHTML(m.id);
      let reactionsHtml = '';
      if (m.reactions && Object.keys(m.reactions).length > 0) {
        reactionsHtml = `
          <div class="absolute -bottom-2.5 ${isMe ? 'right-2' : 'left-2'} flex items-center space-x-1 bg-white px-2 py-0.5 rounded-full border border-gray-200 shadow-xs text-xs">
            ${Object.entries(m.reactions).map(([emoji, uids]) => `
              <span class="cursor-pointer" data-msg-id="${safeMsgId}" data-emoji="${escapeHTML(emoji)}" onclick="window.MashChatCtrl.addReaction(this.dataset.msgId, this.dataset.emoji)">${escapeHTML(emoji)} <span class="text-[10px] text-gray-500">${uids.length > 1 ? uids.length : ''}</span></span>
            `).join('')}
          </div>
        `;
      }

      // Star icon
      const starIcon = m.isStarred ? `<span class="text-amber-500 text-[11px] mr-1">⭐</span>` : '';

      return `
        <div class="flex ${isMe ? 'justify-end' : 'justify-start'} group relative message-bubble-row pt-2" id="msg-row-${m.id}" oncontextmenu="window.MashChatCtrl?.showMsgContextMenu(event, '${safeMsgId}')">
          <!-- Message Bubble -->
          <div class="relative max-w-[80%] sm:max-w-[70%] rounded-2xl p-3 shadow-xs select-text ${
            isMe
              ? 'bg-[#FEF08A] text-amber-950 border border-amber-300/80 rounded-tr-xs'
              : 'bg-white text-gray-800 border border-gray-200/80 rounded-tl-xs'
          }">

            <!-- Hover Floating Action Bar (Reactions, Reply, Star, Delete) -->
            <div class="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition pointer-events-none group-hover:pointer-events-auto focus-within:pointer-events-auto absolute -top-4 ${isMe ? 'right-2' : 'left-2'} flex items-center space-x-1 bg-white/95 backdrop-blur-md px-2 py-0.5 rounded-full border border-gray-200 shadow-md z-10 text-xs">
              <button type="button" data-msg-id="${safeMsgId}" onclick="window.MashChatCtrl.addReaction(this.dataset.msgId, '👍')" class="hover:scale-125 transition cursor-pointer" title="Thumbs Up">👍</button>
              <button type="button" data-msg-id="${safeMsgId}" onclick="window.MashChatCtrl.addReaction(this.dataset.msgId, '❤️')" class="hover:scale-125 transition cursor-pointer" title="Heart">❤️</button>
              <button type="button" data-msg-id="${safeMsgId}" onclick="window.MashChatCtrl.addReaction(this.dataset.msgId, '😂')" class="hover:scale-125 transition cursor-pointer" title="Laugh">😂</button>
              <button type="button" data-msg-id="${safeMsgId}" onclick="window.MashChatCtrl.replyToMessage(this.dataset.msgId)" class="p-1 hover:text-amber-600 transition cursor-pointer" title="Reply">
                <i data-lucide="reply" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" data-msg-id="${safeMsgId}" onclick="window.MashChatCtrl.toggleStarMessage(this.dataset.msgId)" class="p-1 hover:text-amber-600 transition cursor-pointer" title="Star Message">
                <i data-lucide="star" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" data-msg-id="${safeMsgId}" onclick="window.MashChatCtrl.deleteMessage(this.dataset.msgId)" class="p-1 hover:text-red-600 transition cursor-pointer" title="Delete">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            </div>

            <!-- Quoted / Reply Preview if attached -->
            ${m.replyTo ? `
              <div class="mb-2 p-2 rounded-xl bg-black/5 border-l-4 border-amber-500 text-xs">
                <span class="font-bold text-[10px] text-amber-900 block">${escapeHTML(m.replyTo.senderName)}</span>
                <span class="text-gray-600 text-[11px] truncate block">${escapeHTML(m.replyTo.text)}</span>
              </div>
            ` : ''}

            <!-- Sender Name if group and not me -->
            ${!isMe && this.contacts.find(c => c.id === this.activeChatId)?.isGroup ? `
              <div class="text-[10px] font-bold text-amber-800 mb-1">${escapeHTML(m.senderName)}</div>
            ` : ''}

            <!-- Deleted Message State -->
            ${m.isDeleted ? `
              <div class="italic text-gray-400 text-xs flex items-center space-x-1.5 py-1">
                <i data-lucide="ban" class="w-3.5 h-3.5"></i>
                <span>This message was deleted</span>
              </div>
            ` : `
              <!-- Media Content (Image / Audio / Document / Location) -->
              ${this.renderMediaContent(m)}

              <!-- Main Text Content -->
              ${m.text ? `
                <div class="text-xs sm:text-[13px] leading-relaxed break-words whitespace-pre-wrap">${escapeHTML(m.text)}</div>
              ` : ''}
            `}

            <!-- Footer: Timestamp + Status Checks -->
            <div class="flex items-center justify-end space-x-1 mt-1 text-[10px] text-gray-500 select-none">
              ${starIcon}
              <span>${timeStr}</span>
              ${statusIcon}
            </div>

            <!-- Reactions Badge -->
            ${reactionsHtml}
          </div>
        </div>
      `;
    }).join('');

    // Auto-scroll to bottom
    container.scrollTop = container.scrollHeight;

    refreshIcons(container);
  }

  private isSafeAudioUrl(url: string): boolean {
    const trimmed = (url || '').trim();
    if (/^data:audio\/(webm|ogg|mp4|mpeg|wav|aac);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) return true;
    return isSafeHttpUrl(trimmed);
  }

  private isSafeDocumentUrl(url: string): boolean {
    const trimmed = (url || '').trim();
    if (/^data:(text\/plain|text\/csv|text\/markdown|application\/pdf|application\/json|application\/zip|application\/octet-stream|image\/(?:png|jpe?g|gif|webp));base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) {
      return true;
    }
    return isSafeHttpUrl(trimmed);
  }

  public openMessageMedia(msgId: string) {
    if (!this.activeChatId) return;
    const msg = (this.messages[this.activeChatId] || []).find(m => m.id === msgId);
    if (!msg?.mediaUrl || !isSafeImageUrl(msg.mediaUrl)) return;
    (window as any).MashChatCtrl?.openLightbox?.(msg.mediaUrl);
  }

  public toggleAudioById(msgId: string) {
    if (!this.activeChatId) return;
    const msg = (this.messages[this.activeChatId] || []).find(m => m.id === msgId);
    if (!msg?.mediaUrl || !this.isSafeAudioUrl(msg.mediaUrl)) return;
    this.toggleAudioPlayback(msg.id, msg.mediaUrl);
  }

  // --- Render Media Content ---
  private renderMediaContent(m: ChatMessage): string {
    if (!m.mediaType || !m.mediaUrl) return '';
    const safeMsgId = escapeHTML(m.id);

    if (m.mediaType === 'image') {
      if (!isSafeImageUrl(m.mediaUrl)) {
        return `<div class="text-[11px] text-amber-700 italic mb-1">[Blocked unsafe image URL]</div>`;
      }
      return `
        <div class="mb-2 rounded-xl overflow-hidden cursor-pointer group" data-msg-id="${safeMsgId}" onclick="window.MashChatEngine.openMessageMedia(this.dataset.msgId)">
          <img src="${escapeHTML(m.mediaUrl)}" class="max-w-full max-h-60 rounded-xl object-cover hover:scale-102 transition duration-200" alt="Attachment" />
        </div>
      `;
    } else if (m.mediaType === 'audio') {
      if (!this.isSafeAudioUrl(m.mediaUrl)) {
        return `<div class="text-[11px] text-amber-700 italic mb-1">[Blocked unsafe audio URL]</div>`;
      }
      return `
        <div class="flex items-center space-x-3 p-2 bg-black/5 rounded-2xl mb-2 w-64">
          <button data-msg-id="${safeMsgId}" onclick="window.MashChatEngine.toggleAudioById(this.dataset.msgId)"
            id="audio-btn-${safeMsgId}"
            class="w-9 h-9 rounded-full bg-amber-500 hover:bg-amber-600 text-white flex items-center justify-center shadow-xs transition cursor-pointer shrink-0">
            <i data-lucide="play" class="w-4 h-4 ml-0.5"></i>
          </button>
          <div class="flex-1">
            <div class="h-2 bg-gray-200 rounded-full overflow-hidden relative">
              <div id="audio-progress-${safeMsgId}" class="h-full bg-amber-500 w-0 transition-all"></div>
            </div>
            <div class="flex justify-between items-center text-[10px] text-gray-500 mt-1 font-mono">
              <span id="audio-time-${safeMsgId}">0:00</span>
              <span>${m.audioDuration ? `0:${m.audioDuration.toString().padStart(2, '0')}` : '0:05'}</span>
            </div>
          </div>
          <button data-msg-id="${safeMsgId}" onclick="window.MashChatCtrl.cyclePlaybackSpeed(this.dataset.msgId)"
            id="audio-speed-${safeMsgId}"
            class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-black/10 text-gray-700 hover:bg-black/20 transition cursor-pointer">
            1x
          </button>
        </div>
      `;
    } else if (m.mediaType === 'document') {
      const safeDocUrl = this.isSafeDocumentUrl(m.mediaUrl) ? m.mediaUrl : '#';
      const safeFileName = escapeHTML((m.mediaName || 'download').replace(/[/\\]/g, '_'));
      return `
        <div class="flex items-center space-x-3 p-3 bg-black/5 rounded-2xl mb-2">
          <div class="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <i data-lucide="file-text" class="w-5 h-5"></i>
          </div>
          <div class="flex-1 min-w-0">
            <span class="font-bold text-xs truncate block text-gray-900">${escapeHTML(m.mediaName || 'Document')}</span>
            <span class="text-[10px] text-gray-500">${escapeHTML(m.mediaSize || 'Attachment')}</span>
          </div>
          ${safeDocUrl !== '#' ? `
            <a href="${escapeHTML(safeDocUrl)}" download="${safeFileName}" rel="noopener noreferrer"
              class="w-8 h-8 rounded-full bg-white hover:bg-gray-100 border border-gray-200 text-gray-700 flex items-center justify-center shadow-xs transition">
              <i data-lucide="download" class="w-4 h-4"></i>
            </a>
          ` : `<span class="text-[10px] text-rose-500 font-semibold">Blocked</span>`}
        </div>
      `;
    } else if (m.mediaType === 'location') {
      return `
        <div class="p-2.5 bg-black/5 rounded-2xl mb-2 flex items-center space-x-3">
          <div class="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 text-xl">
            📍
          </div>
          <div>
            <span class="font-bold text-xs text-gray-900 block">Current Location</span>
            <span class="text-[11px] text-gray-600 block">${escapeHTML(m.text || '')}</span>
          </div>
        </div>
      `;
    }
    return '';
  }

  // --- Send Message ---
  public sendMessage(customText?: string, mediaOptions?: Partial<ChatMessage>) {
    if (!this.activeChatId) return;

    const input = document.getElementById('chat-msg-input') as HTMLInputElement | null;
    const text = (customText !== undefined ? customText : input?.value || '').trim();

    if (!text && !mediaOptions?.mediaUrl) return;

    const myId = this.getCurrentUserId();
    const myName = this.getCurrentUserName();
    const user = authManager.getCurrentUser();

    const msgId = 'msg_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 6);

    const message: ChatMessage = {
      id: msgId,
      senderId: myId,
      senderName: myName,
      senderEmoji: user?.emoji,
      senderPhoto: user?.photoURL,
      recipientId: this.activeChatId,
      text: text,
      timestamp: Date.now(),
      status: 'delivered', // starts delivered, becomes read when other user views
      ...mediaOptions
    };

    // Attach reply reference if active
    if (this.replyingTo) {
      message.replyTo = {
        id: this.replyingTo.id,
        senderName: this.replyingTo.senderName,
        text: this.replyingTo.text || (this.replyingTo.mediaType ? `[${this.replyingTo.mediaType}]` : '')
      };
      this.cancelReply();
    }

    if (!this.messages[this.activeChatId]) {
      this.messages[this.activeChatId] = [];
    }
    this.messages[this.activeChatId].push(message);

    // Update Contact last message
    const contact = this.contacts.find(c => c.id === this.activeChatId);
    if (contact) {
      contact.lastMessage = text || (message.mediaType ? `[${message.mediaType}]` : 'Sent attachment');
      contact.lastMessageTime = message.timestamp;
    }

    // Persist & Broadcast real-time
    this.saveData();
    this.broadcastEvent('NEW_MESSAGE', message);
    this.playSendSound();

    // Firestore real-time sync across devices and users
    if (db && auth?.currentUser) {
      const uid = auth.currentUser.uid;
      const targetChatId = this.activeChatId;
      const convId = this.getConversationId(targetChatId);
      const msgDocRef = doc(collection(db, 'conversations', convId, 'messages'), message.id);

      const dispatchMessage = async () => {
        let remoteMediaUrl = message.mediaUrl;
        if (remoteMediaUrl && remoteMediaUrl.startsWith('data:') && remoteMediaUrl.length > 600000) {
          if (storage) {
            try {
              const safeId = message.id.replace(/[^a-zA-Z0-9_-]/g, '_');
              const ref = storageRef(storage, `users/${uid}/chat/${safeId}`);
              await uploadString(ref, remoteMediaUrl, 'data_url');
              remoteMediaUrl = await getDownloadURL(ref);
              message.mediaUrl = remoteMediaUrl;
              this.saveLocalOnly();
            } catch {
              remoteMediaUrl = undefined;
            }
          } else {
            remoteMediaUrl = undefined;
          }
        }

        // Resolve recipient Firebase UID before writing conversation so participantUids ALWAYS contains both parties
        let recipientUid = (contact as any)?.uid && typeof (contact as any).uid === 'string'
          ? (contact as any).uid
          : '';
        const targetMoId = String(contact?.userId || targetChatId).trim().toUpperCase();
        if (!recipientUid && !contact?.isGroup && !contact?.isSelf && targetChatId !== 'global_mass_chat' && /^MO\d{4}$/.test(targetMoId)) {
          try {
            const profSnap = await getDoc(doc(db!, 'public_profiles', targetMoId));
            if (profSnap.exists()) {
              const p = profSnap.data();
              if (typeof p.ownerUid === 'string' && p.ownerUid) {
                recipientUid = p.ownerUid;
                if (contact) {
                  (contact as any).uid = recipientUid;
                  if (p.name && contact.name === targetMoId) contact.name = p.name;
                  if (p.emoji) contact.emoji = p.emoji;
                  if (p.photoURL && isSafeImageUrl(p.photoURL)) contact.photoURL = p.photoURL;
                  this.saveLocalOnly();
                }
              }
            }
          } catch { /* ignore */ }
        }

        // 1. Write / update conversation parent document FIRST (required by Firestore security rule canAccessConversation)
        const convDocRef = doc(db!, 'conversations', convId);
        const participantIds = contact?.isGroup || targetChatId === 'global_mass_chat'
          ? [myId]
          : Array.from(new Set([myId, targetMoId]));
        const participantUids = recipientUid ? Array.from(new Set([uid, recipientUid])) : [uid];

        const convPayload: any = {
          id: convId,
          chatId: targetChatId,
          isPublic: convId === 'global_mass_chat',
          lastMessage: message.text || (message.mediaType ? `[${message.mediaType}]` : 'Sent attachment'),
          lastMessageTime: message.timestamp,
          lastSenderId: myId,
          lastSenderUid: uid,
          lastSenderName: myName,
          participants: arrayUnion(...participantIds),
          participantUids: arrayUnion(...participantUids),
          updatedAt: Date.now()
        };
        if (contact?.isGroup) convPayload.groupName = contact.name;

        await setDoc(convDocRef, convPayload, { merge: true });

        // 2. Now create message document inside conversations/{convId}/messages/{msgId}
        const firestorePayload: any = {
          id: message.id,
          senderId: message.senderId,
          senderUid: uid,
          senderName: message.senderName,
          recipientId: message.recipientId,
          text: message.text || '',
          timestamp: message.timestamp,
          status: message.status || 'delivered'
        };
        if (message.senderEmoji) firestorePayload.senderEmoji = message.senderEmoji;
        if (message.senderPhoto && isSafeImageUrl(message.senderPhoto)) firestorePayload.senderPhoto = message.senderPhoto;
        if (message.mediaType) firestorePayload.mediaType = message.mediaType;
        if (remoteMediaUrl) firestorePayload.mediaUrl = remoteMediaUrl;
        if (message.mediaName) firestorePayload.mediaName = message.mediaName;
        if (message.mediaSize) firestorePayload.mediaSize = message.mediaSize;
        if (message.audioDuration) firestorePayload.audioDuration = message.audioDuration;
        if (message.replyTo) firestorePayload.replyTo = message.replyTo;

        await setDoc(msgDocRef, firestorePayload);
      };

      dispatchMessage().catch(err => {
        console.warn("Firestore message dispatch error:", err);
      });
    }

    // Reset input & switch Send icon back to Mic
    if (input) input.value = '';
    (window as any).MashChatCtrl?.handleTyping?.();
    this.renderMessages();
    this.renderContactsList();
  }

  // --- Voice Note Recording ---
  public async startVoiceRecording() {
    this.audioChunks = [];
    this.recordingSeconds = 0;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      notifications.add("Microphone Unavailable", "Voice recording requires browser microphone support.", "warning");
      return;
    }

    const recordBar = document.getElementById('chat-recording-bar');
    const inputBar = document.getElementById('chat-standard-input-bar');
    const timerEl = document.getElementById('chat-recording-timer');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (recordBar) recordBar.classList.remove('hidden');
      if (inputBar) inputBar.classList.add('hidden');

      this.recordingInterval = setInterval(() => {
        this.recordingSeconds++;
        if (timerEl) {
          const mins = Math.floor(this.recordingSeconds / 60);
          const secs = (this.recordingSeconds % 60).toString().padStart(2, '0');
          timerEl.innerText = `${mins}:${secs}`;
        }
      }, 1000);

      this.mediaRecorder = new MediaRecorder(stream);
      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) this.audioChunks.push(e.data);
      };
      this.mediaRecorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
      };
      this.mediaRecorder.start();
    } catch {
      notifications.add("Microphone Permission Required", "Allow microphone access to record and send voice notes.", "warning");
      this.cancelVoiceRecording();
    }
  }

  public cancelVoiceRecording() {
    if (this.recordingInterval) {
      clearInterval(this.recordingInterval);
      this.recordingInterval = null;
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.onstop = () => {
          this.mediaRecorder?.stream?.getTracks?.().forEach(t => t.stop());
        };
        this.mediaRecorder.stop();
      } catch { /* ignore */ }
    }
    this.mediaRecorder = null;
    this.audioChunks = [];
    document.getElementById('chat-recording-bar')?.classList.add('hidden');
    document.getElementById('chat-standard-input-bar')?.classList.remove('hidden');
  }

  public async sendVoiceRecording() {
    if (this.recordingInterval) {
      clearInterval(this.recordingInterval);
      this.recordingInterval = null;
    }
    const duration = Math.max(1, this.recordingSeconds);

    document.getElementById('chat-recording-bar')?.classList.add('hidden');
    document.getElementById('chat-standard-input-bar')?.classList.remove('hidden');

    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      const recorder = this.mediaRecorder;
      this.mediaRecorder = null;
      recorder.onstop = () => {
        try {
          recorder.stream?.getTracks?.().forEach(t => t.stop());
        } catch { /* ignore */ }
        const audioBlob = new Blob(this.audioChunks, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          const base64Audio = reader.result as string;
          if (base64Audio) {
            this.sendMessage('', {
              mediaType: 'audio',
              mediaUrl: base64Audio,
              audioDuration: duration
            });
          }
        };
        reader.readAsDataURL(audioBlob);
      };
      recorder.stop();
    } else {
      notifications.add("No Recording Captured", "Start recording with microphone access enabled to send voice notes.", "warning");
    }
  }

  // --- Audio Playback Controls ---
  private activeAudios: Record<string, HTMLAudioElement> = {};

  public toggleAudioPlayback(msgId: string, url: string) {
    let audio = this.activeAudios[msgId];
    const btn = document.getElementById(`audio-btn-${msgId}`);
    const progress = document.getElementById(`audio-progress-${msgId}`);
    const timeEl = document.getElementById(`audio-time-${msgId}`);

    if (!audio) {
      audio = new Audio(url);
      this.activeAudios[msgId] = audio;

      audio.ontimeupdate = () => {
        if (progress && audio.duration) {
          const pct = (audio.currentTime / audio.duration) * 100;
          progress.style.width = `${pct}%`;
        }
        if (timeEl) {
          const s = Math.floor(audio.currentTime);
          timeEl.innerText = `0:${s.toString().padStart(2, '0')}`;
        }
      };

      audio.onended = () => {
        if (btn) btn.innerHTML = `<i data-lucide="play" class="w-4 h-4 ml-0.5"></i>`;
        if (progress) progress.style.width = '0%';
        refreshIcons(btn);
      };
    }

    if (audio.paused) {
      audio.play().catch(() => {});
      if (btn) btn.innerHTML = `<i data-lucide="pause" class="w-4 h-4"></i>`;
    } else {
      audio.pause();
      if (btn) btn.innerHTML = `<i data-lucide="play" class="w-4 h-4 ml-0.5"></i>`;
    }

    refreshIcons(btn);
  }

  public cyclePlaybackSpeed(msgId: string) {
    const audio = this.activeAudios[msgId];
    const btn = document.getElementById(`audio-speed-${msgId}`);
    if (!audio || !btn) return;

    if (audio.playbackRate === 1) {
      audio.playbackRate = 1.5;
      btn.innerText = '1.5x';
    } else if (audio.playbackRate === 1.5) {
      audio.playbackRate = 2;
      btn.innerText = '2x';
    } else {
      audio.playbackRate = 1;
      btn.innerText = '1x';
    }
  }

  // --- File & Media Attachments ---
  public handleMediaUpload(input: HTMLInputElement, type: 'image' | 'document') {
    const file = input.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      const sizeStr = file.size > 1048576
        ? `${(file.size / 1048576).toFixed(1)} MB`
        : `${Math.round(file.size / 1024)} KB`;

      this.sendMessage(type === 'image' ? '' : file.name, {
        mediaType: type,
        mediaUrl: dataUrl,
        mediaName: file.name,
        mediaSize: sizeStr
      });

      document.getElementById('chat-attachment-popover')?.classList.add('hidden');
    };
    reader.readAsDataURL(file);
    input.value = '';
  }

  public async shareLocation() {
    const loc = await weatherService.requestLocationPermission();
    const city = loc ? `${loc.cityName}, ${loc.countryName}` : 'Detected Location';
    const coords = loc?.latitude && loc?.longitude ? `Lat ${loc.latitude.toFixed(2)}, Lon ${loc.longitude.toFixed(2)}` : 'MashOS Protected Geo';

    this.sendMessage(`${city} (${coords})`, {
      mediaType: 'location',
      mediaUrl: 'geo://detected',
      text: `${city} • ${coords}`
    });

    document.getElementById('chat-attachment-popover')?.classList.add('hidden');
  }

  // --- Reactions ---
  public addReaction(msgId: string, emoji: string) {
    if (!this.activeChatId) return;
    const list = this.messages[this.activeChatId] || [];
    const target = list.find(m => m.id === msgId);
    if (!target) return;

    const myId = this.getCurrentUserId();
    if (!target.reactions) target.reactions = {};
    if (!target.reactions[emoji]) target.reactions[emoji] = [];

    const index = target.reactions[emoji].indexOf(myId);
    if (index > -1) {
      target.reactions[emoji].splice(index, 1);
      if (target.reactions[emoji].length === 0) delete target.reactions[emoji];
    } else {
      target.reactions[emoji].push(myId);
    }

    this.saveData();
    this.broadcastEvent('REACTION_UPDATE', { chatId: this.activeChatId, messageId: msgId, emoji, userId: myId });
    if (db && auth?.currentUser) {
      const convId = this.getConversationId(this.activeChatId);
      updateDoc(doc(db, 'conversations', convId, 'messages', msgId), {
        reactions: target.reactions
      }).catch(() => {});
    }
    this.renderMessages();
  }

  // --- Quoting & Replying ---
  public replyToMessage(msgId: string) {
    if (!this.activeChatId) return;
    const list = this.messages[this.activeChatId] || [];
    const target = list.find(m => m.id === msgId);
    if (!target) return;

    this.replyingTo = target;
    const banner = document.getElementById('chat-reply-banner');
    const sender = document.getElementById('chat-reply-sender');
    const text = document.getElementById('chat-reply-text');

    if (banner && sender && text) {
      sender.innerText = `Replying to ${target.senderName}`;
      text.innerText = target.text || (target.mediaType ? `[${target.mediaType}]` : 'Attachment');
      banner.classList.remove('hidden');
    }

    document.getElementById('chat-msg-input')?.focus();
  }

  public cancelReply() {
    this.replyingTo = null;
    document.getElementById('chat-reply-banner')?.classList.add('hidden');
  }

  // --- Star & Delete ---
  public toggleStarMessage(msgId: string) {
    if (!this.activeChatId) return;
    const list = this.messages[this.activeChatId] || [];
    const target = list.find(m => m.id === msgId);
    if (!target) return;

    target.isStarred = !target.isStarred;
    this.saveData();
    if (db && auth?.currentUser) {
      const convId = this.getConversationId(this.activeChatId);
      updateDoc(doc(db, 'conversations', convId, 'messages', msgId), { isStarred: target.isStarred }).catch(() => {});
    }
    this.renderMessages();
  }

  public promptDeleteMessage(msgId: string) {
    if (!this.activeChatId) return;
    const list = this.messages[this.activeChatId] || [];
    const target = list.find(m => m.id === msgId);
    if (!target) return;

    const myId = this.getCurrentUserId();
    const myUid = auth?.currentUser?.uid;
    const isMyMessage = (target.senderId === myId) || (Boolean(myUid) && (target.senderId === myUid || (target as any).senderUid === myUid));
    const isAlreadyDeleted = Boolean(target.isDeleted);

    // Remove any existing modal
    document.getElementById('chat-msg-delete-modal')?.remove();

    const modal = document.createElement('div');
    modal.id = 'chat-msg-delete-modal';
    modal.className = 'fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150';
    modal.innerHTML = `
      <div class="bg-white rounded-2xl shadow-2xl border border-gray-200/80 max-w-sm w-full p-5 space-y-4 animate-in zoom-in-95 duration-150" onclick="event.stopPropagation()">
        <div class="flex items-center space-x-3">
          <div class="w-10 h-10 rounded-full bg-red-100 text-red-600 flex items-center justify-center font-bold text-lg shrink-0">
            🗑️
          </div>
          <div>
            <h3 class="text-sm font-bold text-gray-900">Delete message?</h3>
            <p class="text-xs text-gray-500">${isAlreadyDeleted ? 'Permanently remove this message from your chat view.' : isMyMessage ? 'Choose how you want to delete this message.' : 'You can delete this message for yourself.'}</p>
          </div>
        </div>

        <div class="space-y-2 pt-1">
          ${isAlreadyDeleted ? `
            <button id="chat-modal-del-me-btn" type="button" class="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold border border-red-200/70 transition text-left cursor-pointer group">
              <div>
                <div class="font-bold flex items-center gap-1.5 text-red-800">
                  <span>Permanently Remove from View</span>
                </div>
                <div class="text-[11px] text-red-600/80 font-normal mt-0.5">Completely removes this deleted message placeholder</div>
              </div>
              <span class="text-base group-hover:scale-110 transition">🗑️</span>
            </button>
          ` : `
            ${isMyMessage ? `
              <button id="chat-modal-del-everyone-btn" type="button" class="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold border border-red-200/70 transition text-left cursor-pointer group">
                <div>
                  <div class="font-bold flex items-center gap-1.5 text-red-800">
                    <span>Delete for Everyone</span>
                    <span class="text-[10px] px-1.5 py-0.2 rounded-full bg-red-200/80 text-red-800 font-normal">All members</span>
                  </div>
                  <div class="text-[11px] text-red-600/80 font-normal mt-0.5">Removes message text and media for everyone</div>
                </div>
                <span class="text-base group-hover:scale-110 transition">🌐</span>
              </button>
            ` : ''}

            <button id="chat-modal-del-me-btn" type="button" class="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-gray-50 hover:bg-gray-100 text-gray-800 text-xs font-semibold border border-gray-200 transition text-left cursor-pointer group">
              <div>
                <div class="font-bold flex items-center gap-1.5 text-gray-800">
                  <span>Delete for Me</span>
                  <span class="text-[10px] px-1.5 py-0.2 rounded-full bg-gray-200 text-gray-700 font-normal">This device</span>
                </div>
                <div class="text-[11px] text-gray-500 font-normal mt-0.5">Removes message completely from your conversation</div>
              </div>
              <span class="text-base group-hover:scale-110 transition">👤</span>
            </button>
          `}
        </div>

        <div class="flex justify-end pt-1">
          <button id="chat-modal-del-cancel-btn" type="button" class="px-4 py-2 text-xs font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition cursor-pointer">
            Cancel
          </button>
        </div>
      </div>
    `;

    const closeModal = () => modal.remove();
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    document.body.appendChild(modal);

    modal.querySelector('#chat-modal-del-cancel-btn')?.addEventListener('click', closeModal);

    const delEveryoneBtn = modal.querySelector('#chat-modal-del-everyone-btn');
    if (delEveryoneBtn) {
      delEveryoneBtn.addEventListener('click', () => {
        closeModal();
        this.deleteForEveryone(msgId);
      });
    }

    const delMeBtn = modal.querySelector('#chat-modal-del-me-btn');
    if (delMeBtn) {
      delMeBtn.addEventListener('click', () => {
        closeModal();
        this.deleteForMe(msgId);
      });
    }
  }

  public deleteForEveryone(msgId: string) {
    if (!this.activeChatId) return;
    const list = this.messages[this.activeChatId] || [];
    const target = list.find(m => m.id === msgId);
    if (!target) return;

    target.isDeleted = true;
    target.text = 'This message was deleted';
    delete target.mediaUrl;
    delete target.mediaType;
    delete target.mediaName;
    delete target.mediaSize;
    delete target.audioDuration;
    this.saveData();
    void this.syncCloudChatData();
    this.broadcastEvent('DELETE_MESSAGE', { chatId: this.activeChatId, messageId: msgId, mode: 'everyone' });

    if (db && auth?.currentUser) {
      const convId = this.getConversationId(this.activeChatId);
      updateDoc(doc(db, 'conversations', convId, 'messages', msgId), {
        isDeleted: true,
        text: 'This message was deleted',
        mediaUrl: null,
        mediaType: null,
        mediaName: null,
        mediaSize: null,
        audioDuration: null
      }).catch(() => {});
    }
    this.renderMessages();
  }

  public deleteForMe(msgId: string) {
    if (!this.activeChatId) return;
    this.deletedMessageIds.add(msgId);
    this.saveDeletedTombstones();

    const list = this.messages[this.activeChatId] || [];
    this.messages[this.activeChatId] = list.filter(m => m.id !== msgId);
    this.saveData();
    void this.syncCloudChatData();

    const myId = this.getCurrentUserId();
    const myUid = auth?.currentUser?.uid;

    if (db && auth?.currentUser) {
      const convId = this.getConversationId(this.activeChatId);
      const toAdd: string[] = [];
      if (myId) toAdd.push(myId);
      if (myUid && myUid !== myId) toAdd.push(myUid);
      if (toAdd.length > 0) {
        updateDoc(doc(db, 'conversations', convId, 'messages', msgId), {
          deletedForUsers: arrayUnion(...toAdd)
        }).catch(() => {});
      }
    }
    this.renderMessages();
  }

  public deleteMessage(msgId: string) {
    this.promptDeleteMessage(msgId);
  }

  public showMsgContextMenu(e: MouseEvent, msgId: string) {
    e.preventDefault();
    e.stopPropagation();
    document.getElementById('chat-msg-context-menu')?.remove();

    const list = this.messages[this.activeChatId || ''] || [];
    const msg = list.find(m => m.id === msgId);
    if (!msg) return;

    const menu = document.createElement('div');
    menu.id = 'chat-msg-context-menu';
    menu.className = 'fixed z-[9999] bg-white rounded-xl shadow-2xl border border-gray-200 py-1.5 min-w-[170px] text-xs font-medium text-gray-700 animate-in fade-in zoom-in-95 duration-100 select-none';

    const x = Math.min(e.clientX, window.innerWidth - 180);
    const y = Math.min(e.clientY, window.innerHeight - 200);
    menu.style.left = `${Math.max(10, x)}px`;
    menu.style.top = `${Math.max(10, y)}px`;

    menu.innerHTML = `
      <div class="flex items-center justify-around px-2 py-1.5 border-b border-gray-100 bg-gray-50/80 mb-1">
        <button type="button" data-reaction="👍" class="hover:scale-125 transition cursor-pointer">👍</button>
        <button type="button" data-reaction="❤️" class="hover:scale-125 transition cursor-pointer">❤️</button>
        <button type="button" data-reaction="😂" class="hover:scale-125 transition cursor-pointer">😂</button>
        <button type="button" data-reaction="🔥" class="hover:scale-125 transition cursor-pointer">🔥</button>
      </div>
      ${msg.text && !msg.isDeleted ? `
        <button type="button" data-action="copy" class="w-full flex items-center space-x-2 px-3 py-1.5 hover:bg-amber-50 hover:text-amber-800 transition cursor-pointer text-left">
          <i data-lucide="copy" class="w-3.5 h-3.5"></i>
          <span>Copy text</span>
        </button>
      ` : ''}
      <button type="button" data-action="reply" class="w-full flex items-center space-x-2 px-3 py-1.5 hover:bg-amber-50 hover:text-amber-800 transition cursor-pointer text-left">
        <i data-lucide="reply" class="w-3.5 h-3.5"></i>
        <span>Reply</span>
      </button>
      <button type="button" data-action="star" class="w-full flex items-center space-x-2 px-3 py-1.5 hover:bg-amber-50 hover:text-amber-800 transition cursor-pointer text-left">
        <i data-lucide="star" class="w-3.5 h-3.5 ${msg.isStarred ? 'fill-amber-400 text-amber-500' : ''}"></i>
        <span>${msg.isStarred ? 'Unstar message' : 'Star message'}</span>
      </button>
      <div class="h-px bg-gray-100 my-1"></div>
      <button type="button" data-action="delete" class="w-full flex items-center space-x-2 px-3 py-1.5 hover:bg-red-50 text-red-600 transition cursor-pointer text-left font-semibold">
        <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
        <span>Delete message...</span>
      </button>
    `;

    menu.querySelectorAll<HTMLButtonElement>('[data-reaction]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const emoji = btn.dataset.reaction || '';
        if (emoji) this.addReaction(msgId, emoji);
        menu.remove();
      });
    });
    menu.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        if (action === 'copy' && msg.text) {
          navigator.clipboard?.writeText?.(msg.text);
          notifications.add('Chat', 'Message copied to clipboard', 'info');
        } else if (action === 'reply') {
          this.replyToMessage(msgId);
        } else if (action === 'star') {
          this.toggleStarMessage(msgId);
        } else if (action === 'delete') {
          this.promptDeleteMessage(msgId);
        }
        menu.remove();
      });
    });

    document.body.appendChild(menu);
    refreshIcons(menu);

    const closeMenu = (ev: MouseEvent) => {
      if (!menu.contains(ev.target as Node)) {
        menu.remove();
        document.removeEventListener('click', closeMenu);
        document.removeEventListener('contextmenu', closeMenu);
      }
    };
    setTimeout(() => {
      document.addEventListener('click', closeMenu);
      document.addEventListener('contextmenu', closeMenu);
    }, 20);
  }

  public async deleteChat(chatId?: string) {
    const targetId = chatId || this.activeChatId;
    if (!targetId) return;

    if (targetId === 'global_mass_chat') {
      notifications.add('Protected Channel', 'Global Mass Chat cannot be deleted.', 'warning');
      return;
    }

    const contact = this.contacts.find((c) => c.id === targetId);
    const displayName = contact?.name || 'this conversation';

    const confirmed = await osConfirm({
      title: 'Delete Chat',
      message: `Delete chat with "${displayName}"? All messages in this conversation will be permanently removed.`,
      confirmText: 'Delete Chat',
      danger: true
    });
    if (!confirmed) return;

    const existing = this.messages[targetId] || [];
    for (const m of existing) {
      if (m?.id) this.deletedMessageIds.add(m.id);
    }
    this.saveDeletedTombstones();
    delete this.messages[targetId];
    this.contacts = this.contacts.filter((c) => c.id !== targetId);

    if (this.activeChatId === targetId) {
      this.activeChatId = null;
      document.getElementById('chat-empty-state')?.classList.remove('hidden');
      document.getElementById('chat-conversation-pane')?.classList.add('hidden');
      document.getElementById('chat-info-drawer')?.classList.add('hidden');
    }

    this.saveData();
    void this.syncCloudChatData();
    this.renderContactsList();
    this.renderMessages();
    notifications.add('Chat Deleted', `Deleted conversation with "${displayName}".`, 'info');
  }

  // --- Status Stories ---
  public renderStatusStories() {
    const container = document.getElementById('chat-contacts-status-container');
    if (!container) return;

    if (this.statusStories.length === 0) {
      container.innerHTML = `
        <div class="p-4 text-center text-gray-400 text-xs">
          <p>No recent status updates from your contacts.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = this.statusStories.map(s => `
      <div data-story-id="${escapeHTML(s.id)}" onclick="window.MashChatCtrl.viewStatusStory(this.dataset.storyId)"
        class="flex items-center space-x-3 p-2 rounded-2xl hover:bg-amber-50 cursor-pointer transition">
        <div class="w-11 h-11 rounded-full p-0.5 bg-gradient-to-tr from-amber-400 to-yellow-500">
          <div class="w-full h-full rounded-full bg-white flex items-center justify-center text-lg">
            ${escapeHTML(s.userEmoji || '✨')}
          </div>
        </div>
        <div class="leading-tight">
          <h4 class="font-bold text-xs text-gray-900">${escapeHTML(s.userName)}</h4>
          <p class="text-[10px] text-gray-400">${escapeHTML(this.formatTime(s.timestamp))}</p>
        </div>
      </div>
    `).join('');
  }

  // --- Sound Effects Synthesizer (Web Audio API) ---
  private playSendSound() {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.01, ctx.currentTime + 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.08);
    } catch { /* ignore */ }
  }

  private playPopSound() {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(750, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(450, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.01, ctx.currentTime + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.12);
    } catch { /* ignore */ }
  }

  // --- Utility Formatting ---
  private formatTime(ts: number): string {
    const date = new Date(ts);
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();

    const hours = date.getHours();
    const minutes = date.getMinutes().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const hour12 = hours % 12 || 12;

    if (isToday) {
      return `${hour12}:${minutes} ${ampm}`;
    }
    return `${date.getMonth() + 1}/${date.getDate()}`;
  }

  // --- Global Window Controller Binding ---
  private bindWindowController() {
    const ctrl = {
      openChat: (id: string) => this.openChat(id),
      showMobileList: () => this.showMobileList(),

      switchSidebarTab: (tab: 'chats' | 'status') => {
        const chatsPane = document.getElementById('chat-sidebar-pane-chats');
        const statusPane = document.getElementById('chat-sidebar-pane-status');
        const chatsBtn = document.getElementById('chat-tab-chats-btn');
        const statusBtn = document.getElementById('chat-tab-status-btn');

        if (tab === 'chats') {
          chatsPane?.classList.remove('hidden');
          statusPane?.classList.add('hidden');
          if (chatsBtn) chatsBtn.className = "flex-1 py-2 text-center text-amber-700 border-b-2 border-amber-500 bg-amber-50/50 transition cursor-pointer flex items-center justify-center space-x-1.5";
          if (statusBtn) statusBtn.className = "flex-1 py-2 text-center hover:text-gray-900 border-b-2 border-transparent transition cursor-pointer flex items-center justify-center space-x-1.5";
        } else {
          chatsPane?.classList.add('hidden');
          statusPane?.classList.remove('hidden');
          if (statusBtn) statusBtn.className = "flex-1 py-2 text-center text-amber-700 border-b-2 border-amber-500 bg-amber-50/50 transition cursor-pointer flex items-center justify-center space-x-1.5";
          if (chatsBtn) chatsBtn.className = "flex-1 py-2 text-center hover:text-gray-900 border-b-2 border-transparent transition cursor-pointer flex items-center justify-center space-x-1.5";
          this.renderStatusStories();
        }
        refreshIcons(document.getElementById('mashchat-app-root'));
      },

      handleSearchChats: (val: string) => {
        this.renderContactsList(val);
      },

      toggleInChatSearch: () => {
        const bar = document.getElementById('chat-in-search-bar');
        const searchInput = document.getElementById('chat-in-search-input') as HTMLInputElement | null;
        const countEl = document.getElementById('chat-search-matches-count');
        bar?.classList.toggle('hidden');
        if (!bar?.classList.contains('hidden')) {
          searchInput?.focus();
        } else {
          if (searchInput) searchInput.value = '';
          if (countEl) countEl.innerText = '0 matches';
          this.renderMessages();
        }
      },

      searchMessagesInChat: (val: string) => {
        this.renderMessages(val);
        const list = this.messages[this.activeChatId || ''] || [];
        const count = val ? list.filter(m => m.text?.toLowerCase().includes(val.toLowerCase())).length : list.length;
        const countEl = document.getElementById('chat-search-matches-count');
        if (countEl) countEl.innerText = `${count} matches`;
      },

      openNewChatModal: () => {
        const err = document.getElementById('newchat-error');
        const nameInput = document.getElementById('newchat-input-name') as HTMLInputElement | null;
        const idInput = document.getElementById('newchat-input-userid') as HTMLInputElement | null;
        const emojiInput = document.getElementById('newchat-input-emoji') as HTMLInputElement | null;
        if (err) {
          err.innerText = '';
          err.classList.add('hidden');
        }
        if (nameInput) nameInput.value = '';
        if (idInput) idInput.value = '';
        if (emojiInput) emojiInput.value = '';
        document.getElementById('chat-modal-new-chat')?.classList.remove('hidden');
        (idInput || nameInput)?.focus();
      },

      createContactFromModal: () => {
        const name = (document.getElementById('newchat-input-name') as HTMLInputElement)?.value.trim();
        const userid = (document.getElementById('newchat-input-userid') as HTMLInputElement)?.value.trim().toUpperCase();
        const emoji = (document.getElementById('newchat-input-emoji') as HTMLInputElement)?.value.trim();
        const err = document.getElementById('newchat-error');

        if (!userid || !/^MO\d{4}$/.test(userid)) {
          if (err) {
            err.innerText = "User ID must be in format MOxxxx with 4 digits (e.g. MO1234)";
            err.classList.remove('hidden');
          }
          return;
        }

        if (err) err.classList.add('hidden');
        this.addContact(name || '', userid, emoji || '👤');
        document.getElementById('chat-modal-new-chat')?.classList.add('hidden');
      },

      openNewGroupModal: () => {
        const nameInput = document.getElementById('newgroup-input-name') as HTMLInputElement | null;
        const emojiInput = document.getElementById('newgroup-input-emoji') as HTMLInputElement | null;
        if (nameInput) nameInput.value = '';
        if (emojiInput) emojiInput.value = '👥';
        document.getElementById('chat-modal-new-group')?.classList.remove('hidden');
        nameInput?.focus();
      },

      createGroupFromModal: () => {
        const name = (document.getElementById('newgroup-input-name') as HTMLInputElement)?.value.trim();
        const emoji = (document.getElementById('newgroup-input-emoji') as HTMLInputElement)?.value.trim();
        if (name) {
          this.createGroup(name, emoji || '👥');
          document.getElementById('chat-modal-new-group')?.classList.add('hidden');
        }
      },

      startSelfChat: () => this.startSelfChat(),

      sendMessage: () => this.sendMessage(),

      handleTyping: () => {
        const input = document.getElementById('chat-msg-input') as HTMLInputElement | null;
        const btn = document.getElementById('chat-send-or-mic-btn');
        if (btn) {
          const hasText = Boolean(input && input.value.trim().length > 0);
          btn.setAttribute('title', hasText ? 'Send Message' : 'Record Voice Note');
          btn.innerHTML = `<i data-lucide="${hasText ? 'send' : 'mic'}" class="w-4 h-4" id="chat-send-or-mic-icon"></i>`;
          refreshIcons(btn);
        }
      },

      handleMicOrSend: () => {
        const input = document.getElementById('chat-msg-input') as HTMLInputElement | null;
        if (input && input.value.trim().length > 0) {
          this.sendMessage();
        } else {
          this.startVoiceRecording();
        }
      },

      cancelVoiceRecording: () => this.cancelVoiceRecording(),
      sendVoiceRecording: () => this.sendVoiceRecording(),
      toggleAudioPlayback: (id: string, url: string) => this.toggleAudioPlayback(id, url),
      cyclePlaybackSpeed: (id: string) => this.cyclePlaybackSpeed(id),

      toggleEmojiPicker: () => {
        document.getElementById('chat-attachment-popover')?.classList.add('hidden');
        document.getElementById('chat-emoji-flyout')?.classList.toggle('hidden');
      },

      insertEmoji: (emoji: string) => {
        const input = document.getElementById('chat-msg-input') as HTMLInputElement | null;
        if (input) {
          input.value += emoji;
          input.focus();
          (window as any).MashChatCtrl?.handleTyping?.();
        }
      },

      toggleAttachmentMenu: () => {
        document.getElementById('chat-emoji-flyout')?.classList.add('hidden');
        document.getElementById('chat-attachment-popover')?.classList.toggle('hidden');
      },

      handleMediaUpload: (input: HTMLInputElement, type: 'image' | 'document') => {
        this.handleMediaUpload(input, type);
      },

      shareLocation: () => this.shareLocation(),

      openLightbox: (url: string) => {
        if (!isSafeImageUrl(url)) return;
        const modal = document.getElementById('chat-lightbox-modal');
        const img = document.getElementById('chat-lightbox-img') as HTMLImageElement | null;
        if (modal && img) {
          img.src = url;
          modal.classList.remove('hidden');
        }
      },

      addReaction: (msgId: string, emoji: string) => this.addReaction(msgId, emoji),
      replyToMessage: (msgId: string) => this.replyToMessage(msgId),
      cancelReply: () => this.cancelReply(),
      toggleStarMessage: (msgId: string) => this.toggleStarMessage(msgId),
      promptDeleteMessage: (msgId: string) => this.promptDeleteMessage(msgId),
      deleteForEveryone: (msgId: string) => this.deleteForEveryone(msgId),
      deleteForMe: (msgId: string) => this.deleteForMe(msgId),
      deleteMessage: (msgId: string) => this.deleteMessage(msgId),

      toggleChatInfoDrawer: () => {
        const drawer = document.getElementById('chat-info-drawer');
        if (!drawer) return;
        drawer.classList.toggle('hidden');

        if (!drawer.classList.contains('hidden') && this.activeChatId) {
          const contact = this.contacts.find(c => c.id === this.activeChatId);
          if (contact) {
            const avatar = document.getElementById('drawer-avatar');
            const name = document.getElementById('drawer-name');
            const idEl = document.getElementById('drawer-userid');
            const bio = document.getElementById('drawer-bio');
            const email = document.getElementById('drawer-email');

            if (avatar) {
              if (contact.photoURL && isSafeImageUrl(contact.photoURL)) {
                avatar.innerHTML = `<img src="${escapeHTML(contact.photoURL)}" class="w-full h-full object-cover rounded-full" alt="avatar" />`;
              } else {
                avatar.innerText = contact.emoji || '👤';
              }
            }
            if (name) name.innerText = contact.name;
            if (idEl) idEl.innerText = contact.userId;
            if (bio) bio.innerText = contact.bio || 'Available';
            if (email) email.innerText = contact.email || `${contact.userId.toLowerCase()}@mashos.cloud`;
            document.getElementById('chat-drawer-delete-wrap')?.classList.toggle('hidden', contact.id === 'global_mass_chat');
          }
        }
      },

      clearChatHistory: () => {
        if (!this.activeChatId) return;
        if (this.activeChatId === 'global_mass_chat') {
          notifications.add('Protected Channel', 'Global Mass Chat history cannot be cleared or deleted.', 'warning');
          return;
        }
        const existing = this.messages[this.activeChatId] || [];
        for (const m of existing) {
          if (m?.id) this.deletedMessageIds.add(m.id);
        }
        this.saveDeletedTombstones();
        this.messages[this.activeChatId] = [];
        const contact = this.contacts.find(c => c.id === this.activeChatId);
        if (contact) {
          contact.lastMessage = undefined;
          contact.lastMessageTime = undefined;
        }
        this.saveData();
        void this.syncCloudChatData();
        this.renderMessages();
        this.renderContactsList();
        document.getElementById('chat-info-drawer')?.classList.add('hidden');
      },
      deleteChat: (chatId?: string) => this.deleteChat(chatId),

      viewStarredMessages: () => {
        if (!this.activeChatId) return;
        const starred = (this.messages[this.activeChatId] || []).filter(m => m.isStarred);
        (window as any).MashCore?.notifications?.add(
          "Starred Messages",
          `Found ${starred.length} starred message(s) in this chat.`
        );
      },


      openMyProfileModal: () => {
        (window as any).MashCore?.apps?.open('settings');
        setTimeout(() => {
          (window as any).MashSettingsAppCtrl?.switchTab('account');
        }, 100);
      },

      openNewStatusModal: async () => {
        const text = await osPrompt({
          title: 'New Status Update',
          message: "What's on your mind? (Enter status update):",
          placeholder: 'Share an update...'
        });
        if (text && text.trim()) {
          this.postStatus(text.trim());
        }
      },

      openStatusStory: async (storyId: string) => {
        if (storyId === 'my_status') {
          const text = await osPrompt({
            title: 'Post Status Story',
            message: 'Post new status story update:',
            placeholder: 'Write your status...'
          });
          if (text && text.trim()) {
            this.postStatus(text.trim());
          }
        } else {
          const story = this.statusStories.find(s => s.id === storyId);
          if (story) {
            (window as any).MashCore?.notifications?.add(
              `Status from ${story.userName}`,
              story.content,
              'info'
            );
          }
        }
      },

      viewStatusStory: (storyId: string) => {
        const story = this.statusStories.find(s => s.id === storyId);
        if (story) {
          (window as any).MashCore?.notifications?.add(
            `Status from ${story.userName}`,
            story.content,
            'info'
          );
        }
      },

      syncContactsFromPhonebook: (phonebook: any[]) => this.syncFromContactsApp(phonebook),
      startChatWithContact: (contact: any) => this.startChatWithContact(contact),
      forceCloudResync: () => this.forceCloudResync(),
      refreshCloudSilent: () => this.refreshCloudSilent()
    };

    if ((window as any).MashChatCtrl) {
      Object.assign((window as any).MashChatCtrl, ctrl);
    } else {
      (window as any).MashChatCtrl = ctrl;
    }
  }

  public postStatus(content: string) {
    const user = authManager.getCurrentUser();
    const newStory: UserStatusStory = {
      id: 'story_' + Date.now(),
      userId: isValidMoId(user?.userId) ? user!.userId! : 'MO----',
      userName: user?.fullname || 'My Status',
      userEmoji: user?.emoji || '🧬',
      userPhoto: user?.photoURL,
      content,
      type: 'text',
      timestamp: Date.now()
    };
    this.statusStories.unshift(newStory);
    this.saveData();
    this.renderStatusStories();
    const timeEl = document.getElementById('chat-my-status-time');
    if (timeEl) timeEl.innerText = 'Just now';
  }

  public getContactsSummary() {
    return this.contacts.map(c => ({ id: c.id, name: c.name, userId: c.userId, lastMessage: c.lastMessage }));
  }

  public getActiveChatId() {
    return this.activeChatId;
  }

  public findChatMatch(recipient: string) {
    const low = recipient.toLowerCase();
    const m = this.contacts.find(c =>
      c.id === recipient || c.userId.toLowerCase() === low || c.name.toLowerCase().includes(low)
    );
    return m ? { id: m.id, name: m.name } : undefined;
  }

  public getRecentMessages(chatId: string, limit = 12) {
    return (this.messages[chatId] || []).slice(-limit).map(m => ({ from: m.senderName, text: m.text, time: m.timestamp }));
  }

  public getController() {
    this.bindWindowController();
    return (window as any).MashChatCtrl;
  }
}

export const chatEngine = new ChatEngine();
(window as any).MashChatEngine = chatEngine;
(window as any).MashChatCtrl = chatEngine.getController();
