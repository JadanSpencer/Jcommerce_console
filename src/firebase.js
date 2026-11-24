// src/firebase.js
// Replace these values with your Firebase project config
import { initializeApp } from 'firebase/app';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator } from 'firebase/firestore';
import { getAuth, connectAuthEmulator } from 'firebase/auth';

const firebaseConfig = {
  apiKey: "AIzaSyDymahr1CYeQnCNhFRPqGm-pexD0stg_fE",
  authDomain: "jcommerce-64ff7.firebaseapp.com",
  projectId: "jcommerce-64ff7",
  storageBucket: "jcommerce-64ff7.firebasestorage.app",
  messagingSenderId: "125201304945",
  appId: "1:125201304945:web:caa4d52448a32ab8e83ad0"
};

const app = initializeApp(firebaseConfig);
// Every save is written to this Mac first (IndexedDB) and sent when online, so
// nothing typed and saved is lost to a dropped connection or a quit before the
// server answers. It also means the console opens with the last data offline.
export const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
export const auth = getAuth(app);

// Local testing only: REACT_APP_FIRESTORE_EMULATOR=localhost:8080 npm start
if (process.env.REACT_APP_FIRESTORE_EMULATOR) {
  const [host, port] = process.env.REACT_APP_FIRESTORE_EMULATOR.split(':');
  connectFirestoreEmulator(db, host, Number(port));
}
// Local testing only: REACT_APP_AUTH_EMULATOR=http://localhost:9099
if (process.env.REACT_APP_AUTH_EMULATOR) {
  connectAuthEmulator(auth, process.env.REACT_APP_AUTH_EMULATOR, { disableWarnings: true });
}
