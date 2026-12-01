import {
  collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where,
  type Firestore, type QueryConstraint,
} from 'firebase/firestore';
import { deleteApp, initializeApp, type FirebaseOptions } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, deleteUser as deleteAuthUser, getAuth, sendPasswordResetEmail, signInWithEmailAndPassword, signOut, updatePassword } from 'firebase/auth';
import type { AppUser, Role } from '../types';
import { makeArtifactRepo, type ArtifactDb, type ArtifactQuery, type BaseRepo } from './artifactRepo';

/** What pages use; the Firebase-only extras are absent on the Claude artifact. */
export type Repo = BaseRepo & {
  getImage?: (id: string) => Promise<string>;
  createUser?: (u: Omit<AppUser, 'uid'>, password: string) => Promise<string>;
  /** Removes the user; resolves true when the sign-in account itself was deleted too. */
  deleteUser?: (uid: string) => Promise<boolean | void>;
  /** Emails the account a Firebase link where its owner sets a new password. */
  sendPasswordReset?: (email: string) => Promise<void>;
  /** Sign-in passwords the admin set in the app, by uid (admin-only collection userSecrets). */
  listPasswords?: () => Promise<Record<string, string>>;
  /**
   * Gives an account a new sign-in password and records it for the admin. Works on the free
   * plan: signs in as that account on a throwaway app instance with its current password.
   */
  setUserPassword?: (target: { uid: string; email: string }, current: string, next: string) => Promise<void>;
  importDocs?: (docs: { path: string; data: Record<string, unknown> }[], onProgress?: (done: number) => void) => Promise<void>;
};

/**
 * Firestore with the same document layout as the Claude artifact
 * (perMonth/YYYY-MM, lotMonth/YYYY-MM, … one document per month), so a year report
 * reads about a dozen documents and the artifact data can be copied over unchanged.
 * Every write is stamped with the signed-in uid (the rules check it).
 */
export function firestoreAdapter(db: Firestore, uid: () => string): ArtifactDb {
  const ref = (path: string) => doc(db, path);
  const q = (name: string, cs: QueryConstraint[]): ArtifactQuery => ({
    where: (f, op, v) => q(name, [...cs, where(f, op as '>=' | '<=' | '==', v)]),
    get: async () => ({
      docs: (await getDocs(query(collection(db, name), ...cs))).docs.map((d) => ({ id: d.id, exists: true, data: () => d.data() })),
    }),
  });
  return {
    doc: (path) => ({
      get: async () => { const s = await getDoc(ref(path)); return { id: s.id, exists: s.exists(), data: () => s.data() }; },
      set: (d) => setDoc(ref(path), { ...d, updatedBy: uid(), updatedAt: serverTimestamp() }),
      delete: () => deleteDoc(ref(path)),
    }),
    collection: (name) => q(name, []),
  };
}

/** Shrinks a photo to a JPEG data URL small enough for one Firestore document. */
export async function compressImage(f: Blob, max = 1280, quality = 0.7): Promise<string> {
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  let q = quality, url = c.toDataURL('image/jpeg', q);
  while (url.length > 700_000 && q > 0.3) { q -= 0.1; url = c.toDataURL('image/jpeg', q); }
  return url;
}

export const IMG_PREFIX = 'fsimg:';

/** Data access for one signed-in user on Firebase. */
export function makeRepo(db: Firestore, uid: () => string, options?: FirebaseOptions): Repo {
  const adapter = firestoreAdapter(db, uid);
  const uploadImage = async (f: Blob) => {
    const id = `img_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    await adapter.doc(`images/${id}`).set({ data: await compressImage(f) });
    return IMG_PREFIX + id;
  };
  const base = makeArtifactRepo(adapter, uploadImage);
  // Admin-readable copy of each sign-in password the admin sets (rules: admins only).
  const savePassword = (target: string, password: string) =>
    setDoc(doc(db, 'userSecrets', target), { password, updatedBy: uid(), updatedAt: serverTimestamp() });
  /** Runs `fn` on a second app instance so the admin's own session is untouched. */
  const onTmpApp = async <T,>(fn: (auth: ReturnType<typeof getAuth>) => Promise<T>): Promise<T> => {
    if (!options) throw new Error('no firebase options');
    const tmp = initializeApp(options, `tmp-${Date.now()}`);
    const emu = getAuth().emulatorConfig; // local testing: follow the main app onto the emulator
    if (emu) connectAuthEmulator(getAuth(tmp), `${emu.protocol}://${emu.host}${emu.port ? `:${emu.port}` : ''}`, { disableWarnings: true });
    try { return await fn(getAuth(tmp)); } finally { await signOut(getAuth(tmp)).catch(() => {}); await deleteApp(tmp); }
  };
  const saveUser = (u: AppUser) => setDoc(doc(db, 'users', u.uid), {
    name: u.name, email: u.email, role: u.role, ...(u.areas ? { areas: u.areas } : {}), updatedBy: uid(), updatedAt: serverTimestamp(),
  });
  return {
    ...base,
    getImage: async (id: string) => String((await getDoc(doc(db, 'images', id))).data()?.data ?? ''),
    listUsers: async () => (await getDocs(collection(db, 'users'))).docs.map((d) => ({ ...(d.data() as Omit<AppUser, 'uid'>), uid: d.id })),
    saveUser,
    saveUserRole: (target: string, role: Role, name: string, email: string) => saveUser({ uid: target, role, name, email }),
    /**
     * Deletes the sign-in account too, so the same email can be added again. On the free plan
     * only the account itself may delete it, so this signs in as it with the recorded password.
     */
    async deleteUser(target: string) {
      const email = String((await getDoc(doc(db, 'users', target))).data()?.email ?? '');
      const password = String((await getDoc(doc(db, 'userSecrets', target))).data()?.password ?? '');
      let authDeleted = false;
      if (email && password) {
        authDeleted = await onTmpApp(async (auth) => {
          const cred = await signInWithEmailAndPassword(auth, email, password);
          if (cred.user.uid !== target) return false;
          await deleteAuthUser(cred.user);
          return true;
        }).catch(() => false);
      }
      await deleteDoc(doc(db, 'users', target));
      await deleteDoc(doc(db, 'userSecrets', target));
      return authDeleted;
    },
    listPasswords: async () => Object.fromEntries((await getDocs(collection(db, 'userSecrets'))).docs
      .map((d) => [d.id, String(d.data().password ?? '')] as const).filter(([, p]) => p)),
    async setUserPassword(target, current, next) {
      await onTmpApp(async (auth) => {
        const cred = await signInWithEmailAndPassword(auth, target.email, current);
        if (cred.user.uid !== target.uid) throw Object.assign(new Error('uid mismatch'), { code: 'app/uid-mismatch' });
        if (next !== current) await updatePassword(cred.user, next);
      });
      await savePassword(target.uid, next);
    },
    async sendPasswordReset(email: string) {
      const auth = getAuth();
      auth.languageCode = 'th';
      await sendPasswordResetEmail(auth, email);
    },
    /**
     * Creates a sign-in account without signing the admin out: the account is made
     * on a throwaway second app instance, then the role document is written as the admin.
     */
    async createUser(u: Omit<AppUser, 'uid'>, password: string): Promise<string> {
      // An email already added in Firebase Console (or left by an earlier failed try) is taken
      // over when the admin types that account's password, instead of failing.
      const newUid = await onTmpApp(async (auth) => {
        try {
          return (await createUserWithEmailAndPassword(auth, u.email, password)).user.uid;
        } catch (e) {
          if (!String((e as { code?: string }).code).includes('email-already-in-use')) throw e;
          try {
            return (await signInWithEmailAndPassword(auth, u.email, password)).user.uid;
          } catch {
            throw Object.assign(new Error('account exists, password differs'), { code: 'app/exists-other-password' });
          }
        }
      });
      await saveUser({ ...u, uid: newUid });
      await savePassword(newUid, password);
      return newUid;
    },
    /** Copies documents exported from the Claude artifact ({path, data}[]) into Firestore. */
    async importDocs(docs: { path: string; data: Record<string, unknown> }[], onProgress?: (done: number) => void) {
      let n = 0;
      for (const d of docs) {
        const { updatedAt: _a, updatedBy: _b, ...data } = d.data;
        await adapter.doc(d.path).set(data);
        onProgress?.(++n);
      }
    },
  };
}
