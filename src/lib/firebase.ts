import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-380422cf-992e-4d06-824a-e895014f0551';
export const db = getFirestore(app, firestoreDatabaseId);
export const auth = getAuth(app);

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
];

const googleProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  googleProvider.addScope(scope);
}

// Keep OAuth access token strictly in memory (never localStorage/sessionStorage)
let cachedWorkspaceAccessToken: string | null = null;
let isSigningIn = false;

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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firestore client is offline. Periksa konfigurasi Firebase.');
    }
  }
}

export function subscribeFirebaseAuth(
  onUserChange: (user: User | null, accessToken: string | null) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedWorkspaceAccessToken = null;
    } else {
      void testFirestoreConnection();
    }
    if (!isSigningIn) {
      onUserChange(user, cachedWorkspaceAccessToken);
    }
  });
}

export async function signInWithGoogleWorkspace(): Promise<{
  user: User;
  idToken: string;
  accessToken: string | null;
}> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedWorkspaceAccessToken = credential?.accessToken ?? null;
    const idToken = await result.user.getIdToken();
    return {
      user: result.user,
      idToken,
      accessToken: cachedWorkspaceAccessToken,
    };
  } catch (error: unknown) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';
    if (code === 'auth/unauthorized-domain') {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'domain ini';
      throw new Error(
        `Domain "${host}" belum terdaftar di Firebase Authorized Domains. Tambahkan "${host}" pada Firebase Console → Authentication → Settings → Authorized domains (atau login memakai Username & Password).`
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Jendela login Google ditutup sebelum selesai.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Pop-up login Google diblokir browser. Izinkan pop-up lalu coba kembali.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error('Provider Login Google belum diaktifkan di Firebase Authentication Console.');
    }
    throw error;
  } finally {
    isSigningIn = false;
  }
}

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceAccessToken;
}

export async function signOutFirebase(): Promise<void> {
  cachedWorkspaceAccessToken = null;
  await signOut(auth);
}

export async function syncSchoolProfileToFirestore(profile: {
  name: string;
  npsn: string;
  nss: string;
  address: string;
  village: string;
  district: string;
  city: string;
  province: string;
  postalCode: string;
  phone: string;
  email: string;
  principalName: string;
  treasurerName: string;
  activeAcademicYear: string;
  activeSemester: 'Ganjil' | 'Genap';
}): Promise<void> {
  if (!auth.currentUser) return;
  const path = 'school_profile/default';
  try {
    await setDoc(doc(db, 'school_profile', 'default'), {
      name: profile.name.slice(0, 160),
      npsn: profile.npsn.slice(0, 32),
      nss: profile.nss.slice(0, 32),
      address: profile.address.slice(0, 300),
      village: profile.village.slice(0, 100),
      district: profile.district.slice(0, 100),
      city: profile.city.slice(0, 100),
      province: profile.province.slice(0, 100),
      postalCode: profile.postalCode.slice(0, 16),
      phone: profile.phone.slice(0, 32),
      email: profile.email.slice(0, 120),
      principalName: profile.principalName.slice(0, 120),
      treasurerName: profile.treasurerName.slice(0, 120),
      activeAcademicYear: profile.activeAcademicYear.slice(0, 32),
      activeSemester: profile.activeSemester,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
