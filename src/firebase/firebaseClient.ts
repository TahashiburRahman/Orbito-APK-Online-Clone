import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface FirebaseAuthUserSummary {
  uid: string;
  displayName: string | null;
  email: string | null;
  emailVerified: boolean;
}

const hasValidFirebaseConfig = Boolean(
  firebaseConfig &&
    typeof firebaseConfig.projectId === 'string' &&
    firebaseConfig.projectId.trim().length > 0 &&
    firebaseConfig.projectId !== 'remixed-project-id' &&
    typeof firebaseConfig.apiKey === 'string' &&
    firebaseConfig.apiKey.trim().length > 0 &&
    typeof firebaseConfig.firestoreDatabaseId === 'string' &&
    firebaseConfig.firestoreDatabaseId.trim().length > 0
);

let app: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;
let googleProvider: GoogleAuthProvider | null = null;

if (hasValidFirebaseConfig) {
  app = initializeApp(firebaseConfig);
  dbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  authInstance = getAuth(app);
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });
}

export const isFirebaseConfigured = Boolean(app && dbInstance && authInstance);
export const db = dbInstance;
export const auth = authInstance;

export async function testConnection(): Promise<void> {
  if (!dbInstance) return;
  try {
    await getDocFromServer(doc(dbInstance, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = authInstance?.currentUser ?? null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isPermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const msg = error instanceof Error ? error.message : String(error);
  return (
    code === 'permission-denied' ||
    code === 'firestore/permission-denied' ||
    /missing or insufficient permissions|permission[-_]denied/i.test(msg)
  );
}

export function formatFirebaseError(
  error: unknown,
  fallback = 'Firebase Mini Server request failed. Check your connection and try again.'
): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';

  if (/quota exceeded/i.test(raw) || code === 'resource-exhausted') {
    const upgradeUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
    return `Firebase free-tier daily quota reached. It resets tomorrow, or upgrade your Firestore Spark plan (${upgradeUrl}) or switch to a Dedicated Server in Settings.`;
  }

  if (code === 'auth/popup-closed-by-user' || /popup-closed-by-user/i.test(raw)) {
    return 'Google sign-in popup was closed before finishing. Tap Sign in with Google to try again.';
  }

  if (code === 'auth/popup-blocked' || /popup-blocked/i.test(raw)) {
    return 'Sign-in popup was blocked by your browser or WebView. Allow popups or switch to a Dedicated Node Server in Settings.';
  }

  if (
    code === 'auth/unauthorized-domain' ||
    /unauthorized-domain/i.test(raw)
  ) {
    return 'This domain is not authorized for Firebase Google Sign-In yet. Open the official App URL or switch to Dedicated Server in Settings.';
  }

  if (
    code === 'unavailable' ||
    /client is offline|network-request-failed|failed to get document because the client is offline/i.test(
      raw
    )
  ) {
    return 'Could not reach Firebase Firestore. Check your Wi-Fi or mobile data connection and tap Retry.';
  }

  if (isPermissionDeniedError(error)) {
    return 'Permission denied by Firestore rules. Verify you are signed in with a verified Google account and refresh the room.';
  }

  if (raw && !raw.startsWith('{') && raw.length < 180) {
    return raw;
  }

  return fallback;
}

export function toAuthUserSummary(
  user: User | null
): FirebaseAuthUserSummary | null {
  if (!user) return null;
  return {
    uid: user.uid,
    displayName: user.displayName,
    email: user.email,
    emailVerified: user.emailVerified,
  };
}

export async function signInFirebaseWithGoogle(): Promise<FirebaseAuthUserSummary> {
  if (!authInstance || !googleProvider) {
    throw new Error('Firebase is not configured in this build.');
  }
  const cred = await signInWithPopup(authInstance, googleProvider);
  const summary = toAuthUserSummary(cred.user);
  if (!summary) {
    throw new Error('Google sign-in did not return an account.');
  }
  return summary;
}

export async function signOutFirebaseUser(): Promise<void> {
  if (!authInstance) return;
  await signOut(authInstance);
}

export function subscribeFirebaseAuth(
  cb: (user: FirebaseAuthUserSummary | null) => void
): () => void {
  if (!authInstance) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(authInstance, (user) => {
    cb(toAuthUserSummary(user));
  });
}

export function getFirebaseProjectSummary(): {
  projectId: string;
  databaseId: string;
} {
  return {
    projectId: firebaseConfig.projectId,
    databaseId: firebaseConfig.firestoreDatabaseId,
  };
}
