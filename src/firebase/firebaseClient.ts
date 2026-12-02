import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInAnonymously,
  signInWithCredential,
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
  isAnonymous: boolean;
  guestId: string | null;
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
    return 'Free cloud server daily quota reached. It resets tomorrow — please try again later.';
  }

  if (
    code === 'auth/admin-restricted-operation' ||
    code === 'auth/operation-not-allowed' ||
    /admin-restricted-operation|operation-not-allowed|anonymous.*disabled/i.test(raw)
  ) {
    return 'Anonymous Guest Play is turned off on this Firebase project. To let players challenge friends without login: enable Authentication -> Sign-in method -> Anonymous in Firebase Console, or publish the shared server URL (or tap Use Google ID).';
  }

  if (
    /requested action is invalid/i.test(raw) ||
    code === 'auth/operation-not-supported-in-this-environment'
  ) {
    return 'Google sign-in popup cannot complete inside an embedded WebView. Play as Guest (no account needed) or rebuild the Android APK.';
  }

  if (
    /credential[-_ ]?cancellation|canceled|cancelled|16:|GetCredentialCancellationException/i.test(
      raw
    )
  ) {
    return 'Google sign-in was canceled. Tap Sign in with Google to try again.';
  }

  if (
    /10:|DEVELOPER_ERROR|developer error|No credentials available|NoCredentialException|GetCredentialProviderConfigurationException|default_web_client_id/i.test(
      raw
    )
  ) {
    return 'Android Google Sign-In requires this APK SHA-1 fingerprint registered in Firebase Project Settings (com.orbito3d.app).';
  }

  if (code === 'auth/popup-closed-by-user' || /popup-closed-by-user/i.test(raw)) {
    return 'Google sign-in popup was closed before finishing. Tap Sign in with Google to try again.';
  }

  if (code === 'auth/popup-blocked' || /popup-blocked/i.test(raw)) {
    return 'Sign-in popup was blocked by your browser or device. Allow popups in site settings and tap Retry.';
  }

  if (
    code === 'auth/unauthorized-domain' ||
    /unauthorized-domain/i.test(raw)
  ) {
    return 'This app domain is not authorized for Google Sign-In yet. Open the published app URL and try again.';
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
    return 'Permission denied by Firestore rules. Try rejoining as Guest or signing in with Google ID.';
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
    isAnonymous: Boolean(user.isAnonymous),
    guestId: user.isAnonymous
      ? `Guest #${user.uid.slice(0, 4).toUpperCase()}`
      : null,
  };
}

export async function signInFirebaseAsGuest(): Promise<FirebaseAuthUserSummary> {
  if (!authInstance) {
    throw new Error('Firebase is not configured in this build.');
  }
  if (authInstance.currentUser) {
    const existing = toAuthUserSummary(authInstance.currentUser);
    if (existing) return existing;
  }
  const cred = await signInAnonymously(authInstance);
  const summary = toAuthUserSummary(cred.user);
  if (!summary) {
    throw new Error('Could not initialize a Guest ID session.');
  }
  return summary;
}

export async function signInFirebaseWithGoogle(): Promise<FirebaseAuthUserSummary> {
  if (!authInstance || !googleProvider) {
    throw new Error('Firebase is not configured in this build.');
  }

  if (Capacitor.isNativePlatform()) {
    const result = await FirebaseAuthentication.signInWithGoogle({
      skipNativeAuth: true,
    });
    const idToken = result.credential?.idToken;
    if (!idToken) {
      throw new Error('Google sign-in did not return an ID token.');
    }
    const credential = GoogleAuthProvider.credential(idToken);
    const cred = await signInWithCredential(authInstance, credential);
    const summary = toAuthUserSummary(cred.user);
    if (!summary) {
      throw new Error('Google sign-in did not return an account.');
    }
    return summary;
  }

  const cred = await signInWithPopup(authInstance, googleProvider);
  const summary = toAuthUserSummary(cred.user);
  if (!summary) {
    throw new Error('Google sign-in did not return an account.');
  }
  return summary;
}

export async function signOutFirebaseUser(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await FirebaseAuthentication.signOut().catch(() => {
      // Ignore native credential state clearing errors
    });
  }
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
