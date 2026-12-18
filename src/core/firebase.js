import { initializeApp, getApps } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { getDatabase } from 'firebase/database';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim(),
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim(),
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL?.trim(),
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim(),
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim(),
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim(),
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim(),
};

export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.databaseURL &&
      firebaseConfig.projectId &&
      firebaseConfig.appId
  );
}

let appInstance = null;
let authInstance = null;
let dbInstance = null;
let authPromise = null;

export function getFirebaseServices() {
  if (!isFirebaseConfigured()) {
    return null;
  }

  if (!appInstance) {
    appInstance = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    authInstance = getAuth(appInstance);
    dbInstance = getDatabase(appInstance);
  }

  return { app: appInstance, auth: authInstance, db: dbInstance };
}

/**
 * Ensures the browser session has an Anonymous Firebase Auth UID.
 * Returns the authenticated User object or throws if Firebase is unavailable.
 */
export function ensureAnonymousUser() {
  const services = getFirebaseServices();
  if (!services) {
    return Promise.reject(new Error('FIREBASE_NOT_CONFIGURED'));
  }

  const { auth } = services;
  if (auth.currentUser) {
    return Promise.resolve(auth.currentUser);
  }

  if (!authPromise) {
    authPromise = new Promise((resolve, reject) => {
      const unsubscribe = onAuthStateChanged(
        auth,
        async (user) => {
          if (user) {
            unsubscribe();
            resolve(user);
            return;
          }
          try {
            const cred = await signInAnonymously(auth);
            unsubscribe();
            resolve(cred.user);
          } catch (err) {
            unsubscribe();
            authPromise = null;
            reject(err);
          }
        },
        (err) => {
          unsubscribe();
          authPromise = null;
          reject(err);
        }
      );
    });
  }

  return authPromise;
}
