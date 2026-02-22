import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
   apiKey: "AIzaSyDxPMgw_V787hMeZSU4W3deuo07Fy8455E",
  authDomain: "prokash-publisher-d18b2.firebaseapp.com",
  projectId: "prokash-publisher-d18b2",
  storageBucket: "prokash-publisher-d18b2.firebasestorage.app",
  messagingSenderId: "740159186137",
  appId: "1:740159186137:web:ce1591baed15efdf650ac8"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const storage = getStorage(app);