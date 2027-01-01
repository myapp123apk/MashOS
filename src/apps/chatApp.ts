import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, isSafeImageUrl } from '../core/utils.ts';
import { authManager } from '../core/auth.ts';
import { chatEngine } from '../core/chatEngine.ts';
import { getVmSandboxOs, isVmSandboxMode } from '../core/vmSandbox.ts';

// WhatsApp-style Data Models
export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderEmoji?: string;
  senderPhoto?: string;
  recipientId: string; // userId or groupId
  text?: string;
  timestamp: number;
  status: 'sent' | 'delivered' | 'read'; // ✓, ✓✓, ✓✓ (yellow)
  replyTo?: {
    id: string;
    senderName: string;
    text: string;
  };
  mediaType?: 'image' | 'audio' | 'document' | 'location';
  mediaUrl?: string;
  mediaName?: string;
  mediaSize?: string;
  audioDuration?: number;
  reactions?: Record<string, string[]>; // emoji -> array of userIds
  isStarred?: boolean;
  isDeleted?: boolean;
  deletedForUsers?: string[];
}

export interface ChatContact {
  id: string; // unique contact id or MOxxxx
  userId: string; // 6-digit MOxxxx format
  name: string;
  email?: string;
  phone?: string;
  emoji?: string;
  photoURL?: string;
  bio?: string;
  isGroup?: boolean;
  groupMembers?: string[]; // userIds
  isSelf?: boolean;
  unreadCount: number;
  lastMessage?: string;
  lastMessageTime?: number;
  isOnline?: boolean;
  isTyping?: boolean;
}

export interface UserStatusStory {
  id: string;
  userId: string;
  userName: string;
  userEmoji?: string;
  userPhoto?: string;
  content: string;
  type: 'text' | 'image';
  bgColor?: string;
  timestamp: number;
}

export const chatApp: AppDefinition = {
  id: 'chat',
  name: 'Chat',
  icon: 'message-square',
  width: '840px',
  height: '580px',
  render() {
    // Ensure MashChatCtrl is always ready when buttons render
    if (chatEngine) {
      chatEngine.getController();
    }
    const inVm = isVmSandboxMode();
    const vmOs = inVm ? getVmSandboxOs() : 'default';
    const vmName = vmOs === 'win11' ? 'Windows 11 Guest' : vmOs === 'macos' ? 'macOS Guest' : 'Guest User';
    const user: import('../core/types.ts').UserAccount = inVm
      ? {
          uid: 'vm-sandbox-guest',
          username: 'guest',
          cleanUsername: 'guest',
          fullname: vmName,
          userId: '',
          email: '',
          createdAt: Date.now(),
          photoURL: undefined,
          emoji: vmOs === 'win11' ? '🪟' : vmOs === 'macos' ? '🍎' : '🖥️'
        }
      : (authManager.getDisplayUser() || {
          uid: 'guest',
          username: 'guest',
          cleanUsername: 'guest',
          fullname: 'Current User',
          userId: 'MO----',
          email: 'user@mashos.cloud',
          createdAt: Date.now(),
          photoURL: undefined,
          emoji: '💬'
        });

    const sidebarMeta = inVm
      ? 'Guest VM • Isolated Sandbox'
      : `${user.userId || 'MO----'} • ${user.fullname}`;

    return `
      <div class="flex h-full bg-[#FAF9F5] text-gray-800 select-none overflow-hidden font-sans relative" id="mashchat-app-root">
        <!-- LEFT SIDEBAR: Tabs, Search & Chat List -->
        <div id="chat-sidebar-pane" class="w-full md:w-80 flex flex-col bg-white border-r border-amber-200/60 shadow-xs shrink-0">
          <!-- App Header -->
          <div class="p-3.5 bg-gradient-to-r from-amber-400 via-amber-300 to-yellow-300 text-amber-950 flex items-center justify-between shadow-xs">
            <div class="flex items-center space-x-2.5">
              <div class="w-9 h-9 rounded-full bg-white text-amber-600 flex items-center justify-center font-bold text-lg shadow-sm">
                ${user.photoURL && isSafeImageUrl(user.photoURL) ? `<img src="${escapeHTML(user.photoURL)}" class="w-full h-full object-cover rounded-full" alt="avatar" />` : escapeHTML(user.emoji || '💬')}
              </div>
              <div class="leading-tight">
                <h3 class="font-extrabold text-sm tracking-tight flex items-center space-x-1">
                  <span>Chat</span>
                  <span class="text-[9px] px-1.5 py-0.2 bg-amber-900/10 rounded font-mono font-bold text-amber-900">v2.0</span>
                </h3>
                <p id="chat-sidebar-user-meta" class="text-[10px] text-amber-900/80 font-mono font-semibold">${escapeHTML(sidebarMeta)}</p>
              </div>
            </div>

            <!-- Header Actions -->
            <div class="flex items-center space-x-1">
              <button type="button" onclick="window.MashChatCtrl.forceCloudResync()"
                id="mashchat-cloud-badge"
                title="Chat Cloud Storage: Synced with Firestore (Click to Force Cloud Backup)"
                class="px-2 py-1 rounded-full bg-amber-900/10 hover:bg-amber-900/20 text-amber-950 flex items-center space-x-1 text-[10px] font-semibold transition cursor-pointer">
                <i data-lucide="cloud" class="w-3.5 h-3.5 text-emerald-700"></i>
                <span class="hidden sm:inline">Cloud Storage</span>
                <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
              </button>
              <button type="button" onclick="window.MashChatCtrl.openNewChatModal()"
                title="New Chat (Add by MO ID)"
                class="w-7 h-7 rounded-full hover:bg-white/30 text-amber-950 flex items-center justify-center transition cursor-pointer">
                <i data-lucide="message-square-plus" class="w-4 h-4"></i>
              </button>
              <button type="button" onclick="window.MashChatCtrl.openNewGroupModal()"
                title="New Group Chat"
                class="w-7 h-7 rounded-full hover:bg-white/30 text-amber-950 flex items-center justify-center transition cursor-pointer">
                <i data-lucide="users" class="w-4 h-4"></i>
              </button>
              <button type="button" onclick="window.MashChatCtrl.openMyProfileModal()"
                title="My Profile & Settings"
                class="w-7 h-7 rounded-full hover:bg-white/30 text-amber-950 flex items-center justify-center transition cursor-pointer">
                <i data-lucide="more-vertical" class="w-4 h-4"></i>
              </button>
            </div>
          </div>

          <!-- Navigation Tabs: Chats & Status -->
          <div class="flex border-b border-gray-150 bg-gray-50/70 text-xs font-semibold text-gray-600">
            <button onclick="window.MashChatCtrl.switchSidebarTab('chats')"
              id="chat-tab-chats-btn"
              class="flex-1 py-2 text-center text-amber-700 border-b-2 border-amber-500 bg-amber-50/50 transition cursor-pointer flex items-center justify-center space-x-1.5">
              <i data-lucide="messages-square" class="w-3.5 h-3.5"></i>
              <span>Chats</span>
              <span id="chat-total-unread-badge" class="hidden px-1.5 py-0.2 rounded-full bg-amber-500 text-white text-[10px] font-bold">0</span>
            </button>
            <button onclick="window.MashChatCtrl.switchSidebarTab('status')"
              id="chat-tab-status-btn"
              class="flex-1 py-2 text-center hover:text-gray-900 border-b-2 border-transparent transition cursor-pointer flex items-center justify-center space-x-1.5">
              <i data-lucide="circle-dot" class="w-3.5 h-3.5"></i>
              <span>Status</span>
              <span class="w-2 h-2 rounded-full bg-amber-400"></span>
            </button>
          </div>

          <!-- TAB 1: CHATS LIST -->
          <div id="chat-sidebar-pane-chats" class="flex-1 flex flex-col min-h-0">
            <!-- Search & Filter Bar -->
            <div class="p-2.5 border-b border-gray-150 bg-white">
              <div class="relative flex items-center">
                <i data-lucide="search" class="w-3.5 h-3.5 text-gray-400 absolute left-3 pointer-events-none"></i>
                <input type="text" id="chat-search-input" oninput="window.MashChatCtrl.handleSearchChats(this.value)"
                  placeholder="Search chats, contacts, or MO ID..."
                  class="w-full pl-8 pr-3 py-1.5 text-xs bg-gray-100/80 hover:bg-gray-100 focus:bg-white border border-transparent focus:border-amber-400 rounded-xl outline-none transition" />
              </div>
            </div>

            <!-- Chat Items Scrollable -->
            <div class="flex-1 overflow-y-auto divide-y divide-gray-100" id="chat-contacts-container">
              <!-- Dynamically populated -->
            </div>
          </div>

          <!-- TAB 2: STATUS STORIES -->
          <div id="chat-sidebar-pane-status" class="hidden flex-1 flex flex-col min-h-0 bg-white p-3 space-y-4 overflow-y-auto">
            <!-- My Status Item -->
            <div class="flex items-center justify-between p-2 rounded-2xl bg-amber-50/60 border border-amber-200/60">
              <div class="flex items-center space-x-3 cursor-pointer" onclick="window.MashChatCtrl.openStatusStory('my_status')">
                <div class="relative w-11 h-11 rounded-full p-0.5 bg-gradient-to-tr from-amber-400 to-yellow-500">
                  <div class="w-full h-full rounded-full bg-white flex items-center justify-center text-lg">
                    ${user.photoURL && isSafeImageUrl(user.photoURL) ? `<img src="${escapeHTML(user.photoURL)}" class="w-full h-full object-cover rounded-full" alt="avatar" />` : escapeHTML(user.emoji || '🧬')}
                  </div>
                </div>
                <div class="leading-tight">
                  <h4 class="font-bold text-xs text-gray-900">My Status</h4>
                  <p class="text-[10px] text-gray-500" id="chat-my-status-time">Tap to add or view update</p>
                </div>
              </div>
              <button onclick="window.MashChatCtrl.openNewStatusModal()"
                title="Post New Status"
                class="w-8 h-8 rounded-full bg-amber-400 hover:bg-amber-500 text-amber-950 flex items-center justify-center transition shadow-xs cursor-pointer">
                <i data-lucide="plus" class="w-4 h-4"></i>
              </button>
            </div>

            <div class="text-[11px] font-bold text-gray-400 uppercase tracking-wider px-1">Recent Updates</div>
            <div class="space-y-2" id="chat-contacts-status-container">
              <!-- Rendered dynamically -->
            </div>
          </div>
        </div>

        <!-- RIGHT MAIN AREA: ACTIVE CHAT OR EMPTY CONVERSATION PLACEHOLDER -->
        <div class="hidden md:flex flex-1 flex-col bg-[#FDFBF7] relative min-w-0" id="chat-main-area">
          <!-- 1. EMPTY STATE (When no conversation is active) -->
          <div id="chat-empty-state" class="flex-1 flex flex-col items-center justify-center p-8 text-center bg-gradient-to-b from-amber-50/20 via-white to-amber-50/30">
            <div class="w-24 h-24 rounded-3xl bg-amber-100/90 border border-amber-300/80 flex items-center justify-center text-amber-600 mb-4 shadow-lg animate-pop">
              <span class="text-5xl">💬</span>
            </div>
            <h3 class="text-xl font-extrabold text-gray-900 tracking-tight">Welcome to Chat</h3>
            <p class="text-xs text-gray-500 max-w-sm mt-1.5 leading-relaxed">
              WhatsApp-grade real-time messaging on MashOS. No random people or bots. Message yourself or connect with contacts using their MO User ID (e.g. MO4912).
            </p>

            <div class="mt-6 flex flex-wrap gap-2.5 justify-center">
              <button type="button" onclick="window.MashChatCtrl.openChat('global_mass_chat')"
                class="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-md transition cursor-pointer flex items-center space-x-1.5 active:scale-95">
                <i data-lucide="globe" class="w-4 h-4"></i>
                <span>Open Global Mass Chat</span>
              </button>
              <button type="button" onclick="window.MashChatCtrl.openNewChatModal()"
                class="px-4 py-2 bg-amber-400 hover:bg-amber-500 text-amber-950 font-bold text-xs rounded-xl shadow-md transition cursor-pointer flex items-center space-x-1.5 active:scale-95">
                <i data-lucide="user-plus" class="w-4 h-4"></i>
                <span>Start New Chat</span>
              </button>
              <button type="button" onclick="window.MashChatCtrl.startSelfChat()"
                class="px-4 py-2 bg-white hover:bg-amber-50 text-amber-900 border border-amber-300 font-semibold text-xs rounded-xl shadow-xs transition cursor-pointer flex items-center space-x-1.5">
                <i data-lucide="bookmark" class="w-4 h-4 text-amber-600"></i>
                <span>Message Yourself</span>
              </button>
              <button type="button" onclick="window.MashChatCtrl.openNewGroupModal()"
                class="px-4 py-2 bg-white hover:bg-amber-50 text-gray-700 border border-gray-200 font-semibold text-xs rounded-xl shadow-xs transition cursor-pointer flex items-center space-x-1.5">
                <i data-lucide="users" class="w-4 h-4 text-gray-500"></i>
                <span>Create Group</span>
              </button>
            </div>

            <!-- Feature Pills -->
            <div class="mt-8 pt-6 border-t border-amber-200/40 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-gray-600 font-medium">
              <span class="flex items-center justify-center space-x-1 bg-white px-2.5 py-1.5 rounded-lg border border-gray-150 shadow-2xs">
                <span>🎙️</span><span>Voice Notes</span>
              </span>
              <span class="flex items-center justify-center space-x-1 bg-white px-2.5 py-1.5 rounded-lg border border-gray-150 shadow-2xs">
                <span>📁</span><span>Documents & Media</span>
              </span>
              <span class="flex items-center justify-center space-x-1 bg-white px-2.5 py-1.5 rounded-lg border border-gray-150 shadow-2xs">
                <span>⚡</span><span>Real-Time Sync</span>
              </span>
              <span class="flex items-center justify-center space-x-1 bg-white px-2.5 py-1.5 rounded-lg border border-gray-150 shadow-2xs">
                <span>💬</span><span>Instant Messaging</span>
              </span>
            </div>
          </div>

          <!-- 2. ACTIVE CONVERSATION PANE (Hidden until a chat is selected) -->
          <div id="chat-conversation-pane" class="hidden flex-1 flex flex-col h-full min-h-0">
            <!-- Chat Header -->
            <div class="px-4 py-2.5 bg-white border-b border-amber-200/50 flex items-center justify-between shadow-xs shrink-0 z-10">
              <div class="flex items-center space-x-2.5">
                <button type="button" id="chat-mobile-back-btn" onclick="window.MashChatCtrl.showMobileList()" title="Back to Chats"
                  class="hidden p-1.5 -ml-1 rounded-xl hover:bg-amber-100/70 text-amber-900 transition cursor-pointer shrink-0">
                  <i data-lucide="arrow-left" class="w-4 h-4"></i>
                </button>
                <div class="flex items-center space-x-3 cursor-pointer group" onclick="window.MashChatCtrl.toggleChatInfoDrawer()">
                  <div class="w-10 h-10 rounded-full bg-gradient-to-tr from-amber-400 to-amber-600 text-white font-bold flex items-center justify-center text-lg shadow-sm" id="chat-active-avatar">
                    👤
                  </div>
                <div>
                  <h4 class="font-bold text-xs text-gray-900 group-hover:text-amber-600 transition flex items-center space-x-1.5">
                    <span id="chat-active-name">Contact Name</span>
                    <span class="px-1.5 py-0.2 bg-amber-100 text-amber-800 text-[10px] font-mono font-bold rounded" id="chat-active-id-pill">GUEST</span>
                  </h4>
                  <div class="text-[11px] text-gray-400 flex items-center space-x-1.5" id="chat-active-status">
                    <span class="w-2 h-2 rounded-full bg-emerald-500"></span>
                    <span>Online</span>
                  </div>
                </div>
                </div>
              </div>

              <!-- Header Actions: Search In Chat, Info -->
              <div class="flex items-center space-x-1 text-gray-600">
                <button onclick="window.MashChatCtrl.toggleInChatSearch()"
                  title="Search in Conversation"
                  class="p-2 rounded-xl hover:bg-amber-100/60 text-gray-700 hover:text-amber-800 transition cursor-pointer">
                  <i data-lucide="search" class="w-4 h-4"></i>
                </button>
                <button onclick="window.MashChatCtrl.toggleChatInfoDrawer()"
                  title="Contact Information"
                  class="p-2 rounded-xl hover:bg-amber-100/60 text-gray-700 hover:text-amber-800 transition cursor-pointer">
                  <i data-lucide="info" class="w-4 h-4"></i>
                </button>
                <button id="chat-header-delete-btn" onclick="window.MashChatCtrl.deleteChat()"
                  title="Delete Chat"
                  class="p-2 rounded-xl hover:bg-red-100 text-gray-500 hover:text-red-600 transition cursor-pointer">
                  <i data-lucide="trash-2" class="w-4 h-4"></i>
                </button>
              </div>
            </div>

            <!-- In-Chat Search Bar (Toggleable) -->
            <div id="chat-in-search-bar" class="hidden px-4 py-2 bg-amber-50/80 border-b border-amber-200/50 flex items-center justify-between text-xs animate-pop">
              <div class="flex items-center space-x-2 flex-1">
                <i data-lucide="search" class="w-3.5 h-3.5 text-amber-700"></i>
                <input type="text" id="chat-in-search-input" oninput="window.MashChatCtrl.searchMessagesInChat(this.value)"
                  placeholder="Search in this chat..."
                  class="flex-1 bg-white px-3 py-1 border border-amber-300 rounded-lg outline-none text-xs" />
                <span id="chat-search-matches-count" class="text-[11px] text-amber-900 font-semibold">0 matches</span>
              </div>
              <button onclick="window.MashChatCtrl.toggleInChatSearch()" class="ml-2 text-gray-400 hover:text-gray-700 text-sm font-bold">&times;</button>
            </div>

            <!-- Messages Stream Area -->
            <div class="flex-1 overflow-y-auto p-4 space-y-3 bg-[#FCFBF7] relative" id="chat-messages-container"
              style="background-image: radial-gradient(rgba(245, 158, 11, 0.05) 1px, transparent 1px); background-size: 20px 20px;">
              <!-- Dynamic Messages Rendered Here -->
            </div>

            <!-- Quoted / Reply Preview Bar (when replying to a message) -->
            <div id="chat-reply-banner" class="hidden px-4 py-2 bg-amber-100/80 border-t border-amber-300/60 flex items-center justify-between text-xs animate-pop">
              <div class="flex items-center space-x-2 overflow-hidden">
                <div class="w-1 h-8 bg-amber-500 rounded-full"></div>
                <div class="text-left truncate">
                  <span class="font-bold text-amber-950 block text-[11px]" id="chat-reply-sender">Replying to Contact</span>
                  <span class="text-gray-600 text-[11px] truncate block" id="chat-reply-text">Original message preview</span>
                </div>
              </div>
              <button onclick="window.MashChatCtrl.cancelReply()" class="w-6 h-6 rounded-full hover:bg-amber-200/80 text-amber-900 flex items-center justify-center font-bold text-xs cursor-pointer">
                &times;
              </button>
            </div>

            <!-- Live Voice Recording Bar (When mic is recording) -->
            <div id="chat-recording-bar" class="hidden px-4 py-2.5 bg-amber-100/90 border-t border-amber-300 flex items-center justify-between text-xs animate-pop">
              <div class="flex items-center space-x-3">
                <span class="w-3 h-3 rounded-full bg-red-500 animate-ping"></span>
                <span class="font-bold text-amber-950 font-mono text-sm" id="chat-recording-timer">0:00</span>
                <span class="text-amber-800 text-xs">Recording Voice Note...</span>
              </div>
              <div class="flex items-center space-x-2">
                <button onclick="window.MashChatCtrl.cancelVoiceRecording()"
                  class="px-3 py-1.5 bg-white hover:bg-red-50 text-red-600 rounded-xl text-xs font-semibold border border-red-200 cursor-pointer flex items-center space-x-1">
                  <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                  <span>Cancel</span>
                </button>
                <button onclick="window.MashChatCtrl.sendVoiceRecording()"
                  class="px-4 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center space-x-1">
                  <i data-lucide="send" class="w-3.5 h-3.5"></i>
                  <span>Send</span>
                </button>
              </div>
            </div>

            <!-- Input Bar & Action Buttons -->
            <div id="chat-standard-input-bar" class="p-3 bg-white border-t border-amber-200/50 flex items-center space-x-2 shrink-0">
              <!-- Emoji Picker Toggle -->
              <button type="button" onclick="window.MashChatCtrl.toggleEmojiPicker()"
                title="Emoji & Reactions"
                class="p-2 text-gray-500 hover:text-amber-600 hover:bg-amber-50 rounded-xl transition cursor-pointer">
                <i data-lucide="smile" class="w-5 h-5"></i>
              </button>

              <!-- Attachment Menu Toggle -->
              <div class="relative">
                <button type="button" onclick="window.MashChatCtrl.toggleAttachmentMenu()"
                  title="Attach Media or Document"
                  class="p-2 text-gray-500 hover:text-amber-600 hover:bg-amber-50 rounded-xl transition cursor-pointer">
                  <i data-lucide="paperclip" class="w-5 h-5"></i>
                </button>

                <!-- Attachment Popover Menu -->
                <div id="chat-attachment-popover" class="hidden absolute bottom-12 left-0 w-48 bg-white rounded-2xl shadow-xl border border-gray-200 p-2 space-y-1 z-30 text-xs animate-pop">
                  <label class="w-full px-3 py-2 hover:bg-amber-50 rounded-xl flex items-center space-x-2.5 text-gray-700 cursor-pointer">
                    <i data-lucide="image" class="w-4 h-4 text-amber-500"></i>
                    <span>Photo / Image</span>
                    <input type="file" accept="image/*" class="hidden" onchange="window.MashChatCtrl.handleMediaUpload(this, 'image')" />
                  </label>
                  <label class="w-full px-3 py-2 hover:bg-amber-50 rounded-xl flex items-center space-x-2.5 text-gray-700 cursor-pointer">
                    <i data-lucide="file-text" class="w-4 h-4 text-indigo-500"></i>
                    <span>Document / File</span>
                    <input type="file" class="hidden" onchange="window.MashChatCtrl.handleMediaUpload(this, 'document')" />
                  </label>
                  <button type="button" onclick="window.MashChatCtrl.shareLocation()" class="w-full text-left px-3 py-2 hover:bg-amber-50 rounded-xl flex items-center space-x-2.5 text-gray-700 cursor-pointer">
                    <i data-lucide="map-pin" class="w-4 h-4 text-emerald-500"></i>
                    <span>Share Location</span>
                  </button>
                </div>
              </div>

              <!-- Main Text Input -->
              <div class="flex-1 relative">
                <input type="text" id="chat-msg-input"
                  onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault(); window.MashChatCtrl.sendMessage();}"
                  oninput="window.MashChatCtrl.handleTyping()"
                  placeholder="Type a message..."
                  class="w-full px-4 py-2.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 focus:border-amber-400 rounded-2xl outline-none transition shadow-2xs" />
              </div>

              <!-- Mic Button / Send Button -->
              <button type="button" onclick="window.MashChatCtrl.handleMicOrSend()"
                id="chat-send-or-mic-btn"
                title="Record Voice Note"
                class="w-10 h-10 rounded-2xl bg-amber-400 hover:bg-amber-500 text-amber-950 flex items-center justify-center transition shadow-md cursor-pointer active:scale-95 shrink-0">
                <i data-lucide="mic" class="w-4 h-4" id="chat-send-or-mic-icon"></i>
              </button>
            </div>

            <!-- Emoji Picker Flyout -->
            <div id="chat-emoji-flyout" class="hidden border-t border-gray-200 bg-white p-3 shadow-lg z-20 animate-pop">
              <div class="flex items-center justify-between pb-2 mb-2 border-b border-gray-150 text-xs font-bold text-gray-600">
                <span>Frequently Used Emojis</span>
                <button type="button" onclick="window.MashChatCtrl.toggleEmojiPicker()" class="text-gray-400 hover:text-gray-700 text-sm cursor-pointer">&times;</button>
              </div>
              <div class="flex flex-wrap gap-2 max-h-36 overflow-y-auto">
                ${['😀', '😂', '😍', '🥰', '😎', '👍', '❤️', '🔥', '🎉', '🙏', '👏', '🚀', '⚡', '💯', '✨', '☕', '💡', '🌟', '🙌', '🤝', '😉', '🥳', '🤔', '👀', '💻', '🎮', '🍕'].map(em => `
                  <button type="button" onclick="window.MashChatCtrl.insertEmoji('${em}')"
                    class="w-8 h-8 rounded-lg hover:bg-amber-100 flex items-center justify-center text-lg transition cursor-pointer active:scale-95">
                    ${em}
                  </button>
                `).join('')}
              </div>
            </div>
          </div>
        </div>

        <!-- RIGHT SLIDE-OUT: CONTACT / GROUP INFO DRAWER -->
        <div id="chat-info-drawer" class="hidden w-72 bg-white border-l border-amber-200/60 shadow-xl flex flex-col min-h-0 z-20 animate-slide-left">
          <div class="p-4 border-b border-gray-150 flex items-center justify-between bg-amber-50/50">
            <h4 class="font-bold text-xs text-gray-800">Contact Info</h4>
            <button onclick="window.MashChatCtrl.toggleChatInfoDrawer()" class="w-6 h-6 rounded-full hover:bg-gray-200 text-gray-500 flex items-center justify-center text-sm font-bold cursor-pointer">
              &times;
            </button>
          </div>
          <div class="flex-1 overflow-y-auto p-4 space-y-5 text-center">
            <div class="w-20 h-20 rounded-full mx-auto bg-gradient-to-tr from-amber-400 to-amber-600 text-white font-bold text-3xl flex items-center justify-center shadow-md" id="drawer-avatar">
              👤
            </div>
            <div>
              <h3 class="font-bold text-sm text-gray-900" id="drawer-name">Contact Name</h3>
              <p class="text-xs text-amber-700 font-mono font-bold mt-0.5" id="drawer-userid">GUEST</p>
              <p class="text-[11px] text-gray-500 mt-1" id="drawer-bio">Available</p>
            </div>

            <div class="pt-2 border-t border-gray-150 text-left space-y-3 text-xs">
              <div>
                <span class="text-gray-400 block text-[10px] font-bold uppercase tracking-wider">Email</span>
                <span class="text-gray-800" id="drawer-email">-</span>
              </div>
              <div>
                <span class="text-gray-400 block text-[10px] font-bold uppercase tracking-wider">Starred Messages</span>
                <button onclick="window.MashChatCtrl.viewStarredMessages()" class="text-amber-600 hover:underline text-xs font-semibold">
                  View Starred Messages ⭐
                </button>
              </div>
              <div id="chat-drawer-delete-wrap" class="pt-2 space-y-2">
                <button onclick="window.MashChatCtrl.deleteChat()" class="w-full py-2 px-3 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-semibold transition cursor-pointer flex items-center justify-center space-x-1.5 shadow-xs">
                  <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                  <span>Delete Chat</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- MODAL 1: NEW CHAT MODAL (Add Contact by MO ID) -->
        <div id="chat-modal-new-chat" onclick="if(event.target===this)this.classList.add('hidden')" class="hidden absolute inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div class="bg-white rounded-3xl p-6 shadow-2xl max-w-sm w-full space-y-4 text-xs border border-amber-200 animate-pop">
            <div class="flex items-center justify-between pb-2 border-b border-gray-150">
              <h4 class="font-extrabold text-sm text-gray-900 flex items-center space-x-1.5">
                <i data-lucide="user-plus" class="w-4 h-4 text-amber-500"></i>
                <span>Start New Chat</span>
              </h4>
              <button type="button" onclick="document.getElementById('chat-modal-new-chat').classList.add('hidden')" class="w-6 h-6 rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-700 text-sm font-bold cursor-pointer">&times;</button>
            </div>

            <p class="text-[11px] text-gray-500">
              Enter your contact's name (optional) and their MO User ID (format: <strong>MOxxxx</strong>).
            </p>

            <div class="space-y-3">
              <div>
                <label class="block text-gray-700 font-semibold mb-1">Contact Name (Optional)</label>
                <input type="text" id="newchat-input-name" placeholder="e.g. Alex Rivera"
                  onkeydown="if(event.key==='Enter'){event.preventDefault();window.MashChatCtrl.createContactFromModal();}"
                  class="w-full px-3 py-2 border border-gray-200 rounded-xl outline-none focus:ring-1 focus:ring-amber-400 bg-gray-50/50" />
              </div>
              <div>
                <label class="block text-gray-700 font-semibold mb-1">User ID (MO + 4 digits, e.g. MO4912)</label>
                <input type="text" id="newchat-input-userid" maxlength="6" placeholder="e.g. MO4912"
                  onkeydown="if(event.key==='Enter'){event.preventDefault();window.MashChatCtrl.createContactFromModal();}"
                  class="w-full px-3 py-2 border border-gray-200 rounded-xl outline-none uppercase font-mono font-bold text-amber-900 focus:ring-1 focus:ring-amber-400 bg-amber-50/40" />
              </div>
              <div>
                <label class="block text-gray-700 font-semibold mb-1">Avatar Emoji (Optional)</label>
                <input type="text" id="newchat-input-emoji" maxlength="2" placeholder="e.g. 🚀"
                  onkeydown="if(event.key==='Enter'){event.preventDefault();window.MashChatCtrl.createContactFromModal();}"
                  class="w-full px-3 py-2 border border-gray-200 rounded-xl outline-none focus:ring-1 focus:ring-amber-400 bg-gray-50/50" />
              </div>
            </div>

            <div id="newchat-error" class="hidden text-xs py-1 px-2.5 rounded bg-red-100 text-red-800 font-medium"></div>

            <div class="flex justify-end space-x-2 pt-2">
              <button type="button" onclick="document.getElementById('chat-modal-new-chat').classList.add('hidden')"
                class="px-3.5 py-1.5 rounded-xl border border-gray-200 hover:bg-gray-100 font-semibold transition cursor-pointer">
                Cancel
              </button>
              <button type="button" onclick="window.MashChatCtrl.createContactFromModal()"
                class="px-4 py-1.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl shadow-xs transition cursor-pointer">
                Add & Open Chat
              </button>
            </div>
          </div>
        </div>

        <!-- MODAL 2: NEW GROUP MODAL -->
        <div id="chat-modal-new-group" onclick="if(event.target===this)this.classList.add('hidden')" class="hidden absolute inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div class="bg-white rounded-3xl p-6 shadow-2xl max-w-sm w-full space-y-4 text-xs border border-amber-200 animate-pop">
            <div class="flex items-center justify-between pb-2 border-b border-gray-150">
              <h4 class="font-extrabold text-sm text-gray-900 flex items-center space-x-1.5">
                <i data-lucide="users" class="w-4 h-4 text-amber-500"></i>
                <span>Create Group Chat</span>
              </h4>
              <button type="button" onclick="document.getElementById('chat-modal-new-group').classList.add('hidden')" class="w-6 h-6 rounded-full hover:bg-gray-100 text-gray-400 text-sm font-bold cursor-pointer">&times;</button>
            </div>

            <div class="space-y-3">
              <div>
                <label class="block text-gray-700 font-semibold mb-1">Group Subject</label>
                <input type="text" id="newgroup-input-name" placeholder="e.g. MashOS Core Devs"
                  onkeydown="if(event.key==='Enter'){event.preventDefault();window.MashChatCtrl.createGroupFromModal();}"
                  class="w-full px-3 py-2 border border-gray-200 rounded-xl outline-none focus:ring-1 focus:ring-amber-400 bg-gray-50/50" />
              </div>
              <div>
                <label class="block text-gray-700 font-semibold mb-1">Group Emoji</label>
                <input type="text" id="newgroup-input-emoji" maxlength="2" value="👥"
                  onkeydown="if(event.key==='Enter'){event.preventDefault();window.MashChatCtrl.createGroupFromModal();}"
                  class="w-full px-3 py-2 border border-gray-200 rounded-xl outline-none text-lg text-center focus:ring-1 focus:ring-amber-400 bg-amber-50/40" />
              </div>
            </div>

            <div class="flex justify-end space-x-2 pt-2">
              <button type="button" onclick="document.getElementById('chat-modal-new-group').classList.add('hidden')"
                class="px-3.5 py-1.5 rounded-xl border border-gray-200 hover:bg-gray-100 font-semibold transition cursor-pointer">
                Cancel
              </button>
              <button type="button" onclick="window.MashChatCtrl.createGroupFromModal()"
                class="px-4 py-1.5 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl shadow-xs transition cursor-pointer">
                Create Group
              </button>
            </div>
          </div>
        </div>

        <!-- MODAL 3: LIGHTBOX PHOTO VIEWER -->
        <div id="chat-lightbox-modal" onclick="if(event.target===this)this.classList.add('hidden')" class="hidden absolute inset-0 z-[60] bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-pop">
          <button type="button" onclick="document.getElementById('chat-lightbox-modal').classList.add('hidden')"
            class="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center text-lg font-bold cursor-pointer">
            &times;
          </button>
          <img id="chat-lightbox-img" src="" class="max-w-[90vw] max-h-[85vh] object-contain rounded-2xl shadow-2xl border border-white/20" alt="Full Preview" />
        </div>
      </div>
    `;
  },
  onMount() {
    chatEngine.mount();
  }
};
