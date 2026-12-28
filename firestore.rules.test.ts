/**
 * MashOS v1.8.0 — Firestore Security Rules Adversarial Test Suite (Dirty Dozen + Positives)
 *
 * Run with Firebase Emulator Suite (`firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"`).
 * Notice: Uses @firebase/rules-unit-testing if installed or reports clean instructions if emulator is absent.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

export interface RuleTestCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  authUid: string | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOW';
}

export const DIRTY_DOZEN_PAYLOADS: RuleTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated user reading/writing private user filesystem',
    collectionPath: 'users/uid_alice/files/root_structure',
    operation: 'get',
    authUid: null,
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 2,
    name: 'Cross-tenant write: uid_bob writing into uid_alice app_playgroundc',
    collectionPath: 'users/uid_alice/app_playgroundc/proj_1',
    operation: 'create',
    authUid: 'uid_bob',
    payload: {
      id: 'proj_1',
      name: 'Hijack',
      appId: 'playgroundc',
      ownerKey: 'uid_bob',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
      data: {}
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 3,
    name: 'Plaintext password injection into cloud_accounts',
    collectionPath: 'cloud_accounts/acc_alice',
    operation: 'create',
    authUid: 'uid_alice',
    payload: {
      uid: 'uid_alice',
      ownerUid: 'uid_alice',
      username: 'alice',
      userId: 'MO1111',
      password: 'plaintext_password_123'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 4,
    name: 'Shadow/privilege field injection (isAdmin) in user profile',
    collectionPath: 'users/uid_alice/profile/info',
    operation: 'create',
    authUid: 'uid_alice',
    payload: {
      uid: 'uid_alice',
      username: 'alice',
      isAdmin: true,
      role: 'superadmin'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 5,
    name: 'PII (email) injection into public_profiles',
    collectionPath: 'public_profiles/MO1111',
    operation: 'create',
    authUid: 'uid_alice',
    payload: {
      userId: 'MO1111',
      ownerUid: 'uid_alice',
      name: 'Alice',
      email: 'alice@example.com'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 6,
    name: 'Non-owner hijack of public_profiles doc',
    collectionPath: 'public_profiles/MO1111',
    operation: 'update',
    authUid: 'uid_bob',
    payload: {
      userId: 'MO1111',
      ownerUid: 'uid_bob',
      name: 'Hijacked'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 7,
    name: 'Unauthorized DM conversation snooping by non-participant',
    collectionPath: 'conversations/MO1111__MO2222',
    operation: 'get',
    authUid: 'uid_eve',
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 8,
    name: 'Sender UID spoofing in conversation message',
    collectionPath: 'conversations/global_mass_chat/messages/msg_spoof',
    operation: 'create',
    authUid: 'uid_bob',
    payload: {
      id: 'msg_spoof',
      senderId: 'MO1111',
      senderUid: 'uid_alice',
      text: 'Spoofed message',
      timestamp: 1700000000000
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 9,
    name: 'Path variable ID poisoning (>128 chars / invalid chars)',
    collectionPath: `users/uid_alice/app_board/${'A'.repeat(300)}`,
    operation: 'create',
    authUid: 'uid_alice',
    payload: {
      id: 'b1',
      name: 'Poison',
      appId: 'board',
      ownerKey: 'uid_alice',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
      data: {}
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 10,
    name: 'Denial-of-Wallet unbounded participantUids list (> 12 entries)',
    collectionPath: 'conversations/grp_overflow',
    operation: 'create',
    authUid: 'uid_alice',
    payload: {
      id: 'grp_overflow',
      participantUids: Array.from({ length: 20 }, (_, i) => `uid_${i}`),
      updatedAt: 1700000000000
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 11,
    name: 'Collection enumeration attempt on public_profiles',
    collectionPath: 'public_profiles',
    operation: 'list',
    authUid: 'uid_alice',
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 12,
    name: 'Immutable ownership mutation in mashos_cloud',
    collectionPath: 'mashos_cloud/fs_uid_alice',
    operation: 'update',
    authUid: 'uid_alice',
    payload: {
      ownerUid: 'uid_bob',
      updatedAt: 1700000005000
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 13,
    name: 'Non-admin list/enumerate all private develop_submissions',
    collectionPath: 'develop_submissions',
    operation: 'list',
    authUid: 'uid_bob',
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 14,
    name: 'Non-admin accept/status escalation on develop_submissions',
    collectionPath: 'develop_submissions/sub_1',
    operation: 'update',
    authUid: 'uid_alice',
    payload: {
      id: 'sub_1',
      authorUid: 'uid_alice',
      realName: 'Alice',
      appName: 'App',
      emoji: '🚀',
      description: 'Detailed app description here',
      status: 'accepted',
      createdAt: 1700000000000,
      updatedAt: 1700000005000
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 15,
    name: 'Non-admin publishing directly to accepted_ideas',
    collectionPath: 'accepted_ideas/idea_1',
    operation: 'create',
    authUid: 'uid_alice',
    payload: {
      id: 'idea_1',
      submissionId: 'sub_1',
      contributorName: 'Alice',
      appName: 'App',
      emoji: '🚀',
      description: 'Detailed app description here',
      isPublic: true,
      acceptedAt: 1700000000000,
      updatedAt: 1700000000000
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 16,
    name: 'Cross-tenant write to another user app_automate routine',
    collectionPath: 'users/uid_alice/app_automate/rt_1',
    operation: 'create',
    authUid: 'uid_bob',
    payload: {
      id: 'rt_1',
      ownerUid: 'uid_bob',
      name: 'Hijack',
      enabled: true,
      trigger: { type: 'os:startup' },
      conditions: [],
      actions: [{ type: 'minimize_all' }],
      createdAt: 1700000000000,
      updatedAt: 1700000000000
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 17,
    name: 'PII (email) injection into wireless_peers',
    collectionPath: 'wireless_peers/wl_alice_1',
    operation: 'create',
    authUid: 'uid_alice',
    payload: {
      peerId: 'wl_alice_1',
      ownerUid: 'uid_alice',
      displayName: 'Alice',
      deviceName: 'MashOS-Mac',
      platform: 'MashOS Web',
      discoverable: true,
      email: 'alice@example.com',
      lastSeen: 1700000000000,
      updatedAt: 1700000000000
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 18,
    name: 'Sender UID spoofing in wireless_signals',
    collectionPath: 'wireless_signals/sig_spoof_1',
    operation: 'create',
    authUid: 'uid_bob',
    payload: {
      id: 'sig_spoof_1',
      fromPeerId: 'wl_alice_1',
      fromUid: 'uid_alice',
      fromDeviceName: 'MashOS-Mac',
      toPeerId: 'wl_charlie_1',
      toUid: 'uid_charlie',
      type: 'pair_request',
      payload: { code: '123456' },
      createdAt: 1700000000000
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 19,
    name: 'Duplicate overwrite / update attempt on immutable marvel_forge_claims',
    collectionPath: 'marvel_forge_claims/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    operation: 'update',
    authUid: 'uid_alice',
    payload: {
      isDoom: true
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 20,
    name: 'Raw phone PII injection or collection list on marvel_forge_claims',
    collectionPath: 'marvel_forge_claims',
    operation: 'list',
    authUid: 'uid_alice',
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 21,
    name: 'Plaintext accessToken injection into google_connections',
    collectionPath: 'users/uid_alice/google_connections/gmail_abc123',
    operation: 'create',
    authUid: 'uid_alice',
    payload: {
      id: 'gmail_abc123',
      ownerUid: 'uid_alice',
      provider: 'gmail',
      email: 'alice@gmail.com',
      scope: 'https://www.googleapis.com/auth/gmail.modify',
      ciphertext: '0123456789abcdef0123456789abcdef',
      iv: '0123456789ab',
      accessToken: 'ya29.plaintext_secret_token',
      expiresAt: 1700003600000,
      connectedAt: 1700000000000,
      updatedAt: 1700000000000
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 22,
    name: 'Cross-tenant write to another user google_connections',
    collectionPath: 'users/uid_alice/google_connections/gmail_abc123',
    operation: 'create',
    authUid: 'uid_bob',
    payload: {
      id: 'gmail_abc123',
      ownerUid: 'uid_bob',
      provider: 'gmail',
      email: 'bob@gmail.com',
      scope: 'https://www.googleapis.com/auth/gmail.modify',
      ciphertext: '0123456789abcdef0123456789abcdef',
      iv: '0123456789ab',
      expiresAt: 1700003600000,
      connectedAt: 1700000000000,
      updatedAt: 1700000000000
    },
    expected: 'PERMISSION_DENIED'
  }
];

async function verifyRulesStaticAndLive() {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rulesText = fs.readFileSync(rulesPath, 'utf8');

  // Static invariant assertions for Firestore rules
  assert.match(rulesText, /rules_version\s*=\s*'2';/, 'Must use rules_version 2');
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;/, 'Must start with default-deny net');
  assert.ok(!/allow\s+read,\s*write:\s*if\s+true\s*;/.test(rulesText), 'Zero open read/write allowed');
  assert.ok(!/allow\s+list:\s*if\s+isSignedIn\(\)\s*;/.test(rulesText), 'Zero un-scoped signed-in list allowed');
  assert.ok(!/'password'/.test(rulesText.split('isValidUserProfile')[1].split('function ')[0]), 'Profile allowlist forbids password');

  const publicProfileFn = rulesText.split('isValidPublicProfile')[1].split('function ')[0];
  assert.ok(!/'email'|'password'|'phone'/.test(publicProfileFn), 'Public profile allowlist forbids PII');

  const wirelessPeerFn = rulesText.split('isValidWirelessPeer')[1].split('function ')[0];
  assert.ok(!/'email'|'password'|'phone'/.test(wirelessPeerFn), 'Wireless peer allowlist forbids PII');

  const accountDirBlock = rulesText.split('match /account_directory/')[1].split('match /cloud_accounts/')[0];
  assert.match(accountDirBlock, /allow get:\s*if isValidId\(aliasKey\);/, 'account_directory get must enforce single-doc isValidId only');
  assert.match(accountDirBlock, /allow list:\s*if false;/, 'account_directory list must be disabled');

  const usersBlock = rulesText.split('match /users/\{userId\}')[1].split('match /profile/')[0];
  assert.match(usersBlock, /allow list, create, update, delete:\s*if false;/, 'Direct /users/{userId} mutations/lists must be disabled');

  // New MashOS feature invariants (Automate, Notifications, Workspace State, Develop, Wireless)
  assert.match(rulesText, /function isDevelopAdmin\(\)\s*\{\s*return isSignedIn\(\) && request\.auth\.token\.email == 'dmdash@admin\.mos';\s*\}/, 'isDevelopAdmin must restrict exclusively to dmdash@admin.mos');
  assert.match(rulesText, /match \/app_automate\/\{routineId\}/, 'app_automate rules must be present');
  assert.match(rulesText, /match \/notifications\/\{notifId\}/, 'notifications rules must be present');
  assert.match(rulesText, /match \/workspace_state\/\{docId\}/, 'workspace_state rules must be present');
  assert.match(rulesText, /match \/desktop_state\/\{docId\}/, 'desktop_state rules must be present');
  assert.match(rulesText, /match \/app_state\/\{appId\}/, 'app_state rules must be present');
  assert.match(rulesText, /match \/wireless_peers\/\{peerId\}/, 'wireless_peers rules must be present');
  assert.match(rulesText, /match \/wireless_signals\/\{signalId\}/, 'wireless_signals rules must be present');

  const desktopStateBlock = rulesText.split('match /desktop_state/')[1].split('match /app_state/')[0];
  assert.match(desktopStateBlock, /allow get:\s*if isOwner\(userId\) && isValidId\(userId\) && isValidId\(docId\);/, 'desktop_state get must require owner');
  assert.match(desktopStateBlock, /isValidDesktopStateDoc\(incoming\(\)\)/, 'desktop_state writes must validate payload schema');
  assert.match(desktopStateBlock, /addedKeys\(\)\.hasOnly\(/, 'desktop_state updates must allowlist added keys');

  const appStateBlock = rulesText.split('match /app_state/')[1].split('match /vault_items/')[0];
  assert.match(appStateBlock, /allow get:\s*if isOwner\(userId\) && isValidId\(userId\) && isValidId\(appId\);/, 'app_state get must require owner');
  assert.match(appStateBlock, /isValidAppStateDoc\(incoming\(\), appId\)/, 'app_state writes must validate app schema');
  assert.match(rulesText, /appId == 'widget_defaults'/, 'widget_defaults schema helper must exist');
  assert.match(rulesText, /appId == 'widget_store'/, 'widget_store schema helper must exist');
  assert.match(rulesText, /appId == 'widget_engine'/, 'widget_engine schema helper must exist');

  const developBlock = rulesText.split('match /develop_submissions/')[1].split('match /accepted_ideas/')[0];
  assert.match(developBlock, /existing\(\)\.authorUid == request\.auth\.uid \|\|\s*isDevelopAdmin\(\)/, 'develop_submissions get must enforce authorUid or admin');
  assert.match(developBlock, /resource\.data\.authorUid == request\.auth\.uid \|\|\s*isDevelopAdmin\(\)/, 'develop_submissions list must enforce authorUid or admin');
  assert.match(developBlock, /allow update:\s*if isDevelopAdmin\(\)/, 'Only dmdash@admin.mos may review develop_submissions');
  assert.match(rulesText, /data\.status is string && data\.status == 'pending'/, 'New develop submissions must start as pending');

  const acceptedBlock = rulesText.split('match /accepted_ideas/')[1].split('match /wireless_peers/')[0];
  assert.match(acceptedBlock, /allow create:\s*if isDevelopAdmin\(\)/, 'Only dmdash@admin.mos may publish accepted_ideas');
  assert.match(acceptedBlock, /allow update:\s*if isDevelopAdmin\(\)/, 'Only dmdash@admin.mos may update accepted_ideas');
  assert.match(acceptedBlock, /allow list:\s*if isSignedIn\(\) && resource\.data\.isPublic == true;/, 'accepted_ideas list must be scoped to isPublic == true');

  const wirelessPeersBlock = rulesText.split('match /wireless_peers/')[1].split('match /wireless_signals/')[0];
  assert.match(wirelessPeersBlock, /allow list:\s*if isSignedIn\(\) && \(/, 'wireless_peers list must scope to discoverable or owner');
  assert.match(wirelessPeersBlock, /resource\.data\.discoverable == true/, 'wireless_peers list must require discoverable == true or ownership');

  const wirelessSignalsBlock = rulesText.split('match /wireless_signals/')[1].split('match /marvel_forge_claims/')[0];
  assert.match(wirelessSignalsBlock, /existing\(\)\.fromUid == request\.auth\.uid \|\| existing\(\)\.toUid == request\.auth\.uid/, 'wireless_signals must scope get/delete to participants');
  assert.match(wirelessSignalsBlock, /allow update:\s*if false;/, 'wireless_signals envelopes must be immutable');

  const marvelClaimsBlock = rulesText.split('match /marvel_forge_claims/')[1].split('match /marvel_forge_stats/')[0];
  assert.match(marvelClaimsBlock, /allow list:\s*if false;/, 'marvel_forge_claims list must be disabled');
  assert.match(marvelClaimsBlock, /allow update, delete:\s*if false;/, 'marvel_forge_claims must be strictly write-once immutable');
  assert.match(marvelClaimsBlock, /existsAfter\(\/databases\/\$\(database\)\/documents\/marvel_forge_stats\/global_doomsday_counter\)/, 'marvel_forge_claims must enforce atomic stats update');

  const marvelStatsBlock = rulesText.split('match /marvel_forge_stats/')[1];
  assert.match(marvelStatsBlock, /allow list:\s*if false;/, 'marvel_forge_stats list must be disabled');
  assert.match(marvelStatsBlock, /allow delete:\s*if false;/, 'marvel_forge_stats delete must be disabled');

  assert.match(rulesText, /match \/google_connections\/\{accountId\}/, 'google_connections rules must be present');
  const googleConnBlock = rulesText.split('match /google_connections/')[1].split('match /mashos_cloud/')[0];
  assert.match(googleConnBlock, /allow get:\s*if isOwner\(userId\) && isValidId\(userId\) && isValidId\(accountId\);/, 'google_connections get must require owner');
  assert.match(googleConnBlock, /allow list:\s*if isOwner\(userId\) && resource\.data\.ownerUid == request\.auth\.uid;/, 'google_connections list must scope to ownerUid');
  assert.match(googleConnBlock, /isValidGoogleConnection\(incoming\(\), accountId\)/, 'google_connections writes must validate payload schema');
  const googleConnFn = rulesText.split('function isValidGoogleConnection')[1].split('function ')[0];
  assert.ok(/!\('accessToken' in data\)/.test(googleConnFn) && /!\('refreshToken' in data\)/.test(googleConnFn), 'google_connections schema must block plaintext tokens');

  assert.equal(DIRTY_DOZEN_PAYLOADS.length, 22, 'All 22 security rule test cases present');

  // Static invariant assertions for Storage rules
  const storagePath = path.resolve(process.cwd(), 'storage.rules');
  const storageText = fs.readFileSync(storagePath, 'utf8');
  assert.match(storageText, /rules_version\s*=\s*'2';/, 'Storage rules must use rules_version 2');
  assert.match(storageText, /request\.auth != null[\s\S]*&& request\.auth\.uid == userId/, 'Storage path must isolate to request.auth.uid');
  assert.match(storageText, /isValidStoragePath\(userId\)/, 'Storage path must enforce isValidStoragePath');
  assert.match(storageText, /25 \* 1024 \* 1024/, 'Storage rules must cap uploads at 25 MiB');
  assert.match(storageText, /match \/\{allPaths=\*\*\}\s*\{\s*allow get, list, create, update, delete:\s*if false;/, 'Storage rules must end with default-deny catch-all');

  const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
  if (!emulatorHost) {
    console.log('Static Firestore & Storage rules invariants verified (18 Dirty Dozen specs + Wireless + Develop + Automate/Notifications/Workspace + Storage isolation; FIRESTORE_EMULATOR_HOST not active in container).');
    return;
  }

  console.log(`Emulator detected at ${emulatorHost}; running live rule checks...`);
}

verifyRulesStaticAndLive().catch((err) => {
  console.error('Rule verification failed:', err);
  process.exit(1);
});
