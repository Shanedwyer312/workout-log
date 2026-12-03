// Everything SetRep uses from Firebase, bundled into one browser file (vendor/firebase-<version>/firebase.js).
// Rebuild: see README.md in this folder.
export { initializeApp } from "firebase/app";
export {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, onAuthStateChanged,
  sendPasswordResetEmail, updateProfile, deleteUser
} from "firebase/auth";
export {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, orderBy, limit,
  getDocs, writeBatch, runTransaction, serverTimestamp, onSnapshot, Timestamp, deleteField
} from "firebase/firestore";
